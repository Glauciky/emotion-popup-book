const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0.5;

const clampRange = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

const MINOR_CHORD_FREQS = [146.83, 220.0, 261.63, 329.63]; // Dm9 / Am7
const MAJOR_CHORD_FREQS = [130.81, 196.0, 246.94, 293.66]; // Cmaj9
const MINOR_SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
const LYDIAN_SCALE = [261.63, 293.66, 329.63, 369.99, 392.0, 493.88, 523.25, 587.33];

interface AudioContextConstructor {
  new (): AudioContext;
}

function getAudioContextConstructor(): AudioContextConstructor | null {
  try {
    const win = window as unknown as {
      AudioContext?: AudioContextConstructor;
      webkitAudioContext?: AudioContextConstructor;
    };
    return win.AudioContext ?? win.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

// Paul Kellet 近似粉红噪声，用于细雨、微风、木槌瞬态与卡纸摩擦底噪。
function createPinkNoiseBuffer(ctx: AudioContext, durationSec = 4): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const output = buffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
      b6 = white * 0.115926;
    }
  }

  return buffer;
}

// 程序化生成约 1.85s 的立体声去相关粉红噪声脉冲响应，模拟温暖木质画室混响。
function createWarmRoomImpulse(ctx: AudioContext, durationSec = 1.85): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * durationSec);
  const impulse = ctx.createBuffer(2, length, sr);
  const preDelaySamples = Math.floor(sr * 0.012);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let lpState = 0;

    for (let i = preDelaySamples; i < length; i += 1) {
      const t = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
      // 指数衰减包络配合极短起音淡入，避免脉冲头生硬
      const fadeIn = Math.min(1, (i - preDelaySamples) / (sr * 0.008));
      const decay = Math.pow(1 - t, 2.75) * fadeIn;

      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      const pink = (b0 + b1 + b2 + white * 0.12) * 1.45;

      // 逐样本一阶低通，削去金属高频尾巴
      lpState += (0.28 - t * 0.14) * (pink - lpState);
      data[i] = lpState * decay;
    }

    // 叠加几处轻微早期反射，增强小型木质空间轮廓感
    const reflections: Array<[number, number]> =
      ch === 0
        ? [
            [0.019, 0.24],
            [0.037, 0.16],
            [0.061, 0.1],
          ]
        : [
            [0.023, 0.22],
            [0.043, 0.15],
            [0.067, 0.09],
          ];
    for (const [delaySec, amp] of reflections) {
      const idx = Math.floor(delaySec * sr);
      if (idx < length) {
        data[idx] += amp;
      }
    }
  }

  return impulse;
}

export class HealingAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private wetFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private minorPadGain: GainNode | null = null;
  private majorPadGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private instrumentBus: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private chimeTimer: number | null = null;
  private suspendTimer: number | null = null;
  private oscillators: OscillatorNode[] = [];
  private nodesToDisconnect: AudioNode[] = [];

  private playing = false;
  private disposed = false;
  private generation = 0;
  private valence = 0.35;
  private arousal = 0.5;

  private ensureGraph(): boolean {
    if (this.disposed) return false;
    if (this.ctx) return true;

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.0001;
      masterGain.connect(ctx.destination);

      // 空间干湿总线：68% 干声 + 32% 经低通柔化的室内木质卷积混响
      const mixBus = ctx.createGain();
      mixBus.gain.value = 1.0;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.68;

      const reverbInput = ctx.createGain();
      reverbInput.gain.value = 1.0;

      const convolver = ctx.createConvolver();
      convolver.buffer = createWarmRoomImpulse(ctx, 1.85);

      const wetFilter = ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.value = 1950;
      wetFilter.Q.value = 0.45;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.32;

      mixBus.connect(dryGain);
      dryGain.connect(masterGain);

      mixBus.connect(reverbInput);
      reverbInput.connect(convolver);
      convolver.connect(wetFilter);
      wetFilter.connect(wetGain);
      wetGain.connect(masterGain);

      // 电钢/竖琴拨奏子总线（湿声更饱满一点，自然融入房间）
      const instrumentBus = ctx.createGain();
      instrumentBus.gain.value = 0.9;
      instrumentBus.connect(mixBus);

      const instrumentSend = ctx.createGain();
      instrumentSend.gain.value = 0.36;
      instrumentBus.connect(instrumentSend);
      instrumentSend.connect(reverbInput);

      // 细雨与暖风底噪
      const noiseBuffer = createPinkNoiseBuffer(ctx, 4);
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1480;
      rainFilter.Q.value = 0.65;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.14;

      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = 'lowpass';
      breezeFilter.frequency.value = 420;
      breezeFilter.Q.value = 0.85;
      const breezeGain = ctx.createGain();
      breezeGain.gain.value = 0.08;

      const breezeLfo = ctx.createOscillator();
      breezeLfo.type = 'sine';
      breezeLfo.frequency.value = 0.085;
      const breezeLfoDepth = ctx.createGain();
      breezeLfoDepth.gain.value = 135;
      breezeLfo.connect(breezeLfoDepth);
      breezeLfoDepth.connect(breezeFilter.frequency);
      breezeLfo.start();
      this.oscillators.push(breezeLfo);

      noiseSource.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(mixBus);

      noiseSource.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(mixBus);
      noiseSource.start();

      // 双层温暖和弦衬底：每个和弦音叠加 ±4 cents 轻微失谐合唱对
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 660;
      padFilter.Q.value = 0.5;
      padFilter.connect(mixBus);

      const minorPadGain = ctx.createGain();
      minorPadGain.gain.value = 0.16;
      minorPadGain.connect(padFilter);

      const majorPadGain = ctx.createGain();
      majorPadGain.gain.value = 0.06;
      majorPadGain.connect(padFilter);

      const buildChorusPad = (freqs: number[], targetGain: GainNode) => {
        const perVoice = 0.16 / (freqs.length * 2);
        freqs.forEach((freq) => {
          const detunePair = [-4, 4];
          detunePair.forEach((cents, pairIdx) => {
            const osc = ctx.createOscillator();
            osc.type = pairIdx === 0 ? 'sine' : 'triangle';
            osc.frequency.value = freq;
            osc.detune.value = cents;
            const voiceGain = ctx.createGain();
            voiceGain.gain.value = pairIdx === 0 ? perVoice * 1.15 : perVoice * 0.72;
            osc.connect(voiceGain);
            voiceGain.connect(targetGain);
            osc.start();
            this.oscillators.push(osc);
            this.nodesToDisconnect.push(voiceGain);
          });
        });
      };

      buildChorusPad(MINOR_CHORD_FREQS, minorPadGain);
      buildChorusPad(MAJOR_CHORD_FREQS, majorPadGain);

      this.ctx = ctx;
      this.noiseBuffer = noiseBuffer;
      this.masterGain = masterGain;
      this.convolver = convolver;
      this.wetFilter = wetFilter;
      this.rainGain = rainGain;
      this.breezeGain = breezeGain;
      this.breezeFilter = breezeFilter;
      this.minorPadGain = minorPadGain;
      this.majorPadGain = majorPadGain;
      this.padFilter = padFilter;
      this.instrumentBus = instrumentBus;
      this.noiseSource = noiseSource;
      this.nodesToDisconnect.push(
        mixBus,
        dryGain,
        reverbInput,
        convolver,
        wetFilter,
        wetGain,
        instrumentBus,
        instrumentSend,
        rainFilter,
        rainGain,
        breezeFilter,
        breezeGain,
        breezeLfoDepth,
        padFilter,
        minorPadGain,
        majorPadGain,
        masterGain,
      );
      return true;
    } catch {
      return false;
    }
  }

  private applyEmotionTargets(timeConstant = 0.6): void {
    const ctx = this.ctx;
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const v = this.valence;
      const a = this.arousal;

      const rainTarget = Math.max(0.01, (1 - v) * (0.24 + a * 0.11));
      const breezeTarget = 0.055 + v * 0.16 + a * 0.035;
      const breezeCutoff = 260 + v * 340 + a * 180;

      const minorWeight = Math.cos(v * Math.PI * 0.5);
      const majorWeight = Math.sin(v * Math.PI * 0.5);
      const padCutoff = 460 + v * 520 + a * 260;

      this.rainGain?.gain.setTargetAtTime(rainTarget, now, timeConstant);
      this.breezeGain?.gain.setTargetAtTime(breezeTarget, now, timeConstant);
      this.breezeFilter?.frequency.setTargetAtTime(breezeCutoff, now, timeConstant);
      this.minorPadGain?.gain.setTargetAtTime(0.025 + minorWeight * 0.22, now, timeConstant);
      this.majorPadGain?.gain.setTargetAtTime(0.025 + majorWeight * 0.22, now, timeConstant);
      this.padFilter?.frequency.setTargetAtTime(padCutoff, now, timeConstant);
    } catch {
      // 受限环境拒绝调度参数时静默跳过。
    }
  }

  // 双泛音柔和电钢/竖琴音色：基频正弦 + 轻柔二次泛音三角波 + 短促木槌起音 + 两段指数衰减。
  private playPluck(): void {
    const ctx = this.ctx;
    const bus = this.instrumentBus;
    if (!ctx || !bus || !this.playing || this.disposed) return;

    try {
      const now = ctx.currentTime;
      const scale = this.valence >= 0.48 ? LYDIAN_SCALE : MINOR_SCALE;
      const noteFreq = scale[Math.floor(Math.random() * scale.length)];
      const octaveFactor = this.valence > 0.68 && Math.random() > 0.58 ? 2 : 1;
      const freq = noteFreq * octaveFactor;

      const voiceOut = ctx.createGain();
      voiceOut.gain.value = 1;

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime((Math.random() - 0.5) * 0.46, now);
        voiceOut.connect(panner);
        panner.connect(bus);
      } else {
        voiceOut.connect(bus);
      }

      const toneFilter = ctx.createBiquadFilter();
      toneFilter.type = 'lowpass';
      toneFilter.frequency.setValueAtTime(1400 + this.valence * 1400, now);
      toneFilter.frequency.exponentialRampToValueAtTime(620 + this.valence * 500, now + 1.8);
      toneFilter.connect(voiceOut);

      // 基频正弦 + 轻微自然颤音感
      const fundamental = ctx.createOscillator();
      fundamental.type = 'sine';
      fundamental.frequency.setValueAtTime(freq, now);

      // 二次泛音三角波（电钢/竖琴木质暖色）
      const harmonic = ctx.createOscillator();
      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(freq * 2, now);
      harmonic.detune.setValueAtTime(2.5, now);

      const harmonicGain = ctx.createGain();
      harmonicGain.gain.setValueAtTime(0.18 + this.valence * 0.14, now);
      harmonicGain.gain.exponentialRampToValueAtTime(0.025, now + 0.7);

      const peak = 0.088 + this.arousal * 0.032;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      // 两段式指数衰减：柔和起音 -> 琴体共鸣初落 -> 长尾余韵
      env.gain.linearRampToValueAtTime(peak, now + 0.014);
      env.gain.exponentialRampToValueAtTime(peak * 0.42, now + 0.24);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 2.75);

      fundamental.connect(env);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(env);
      env.connect(toneFilter);

      fundamental.start(now);
      harmonic.start(now);
      fundamental.stop(now + 2.85);
      harmonic.stop(now + 2.85);

      // 极短毛毡木槌起音瞬态（约 18ms 窄带粉红噪声）
      if (this.noiseBuffer) {
        const transient = ctx.createBufferSource();
        transient.buffer = this.noiseBuffer;

        const malletFilter = ctx.createBiquadFilter();
        malletFilter.type = 'bandpass';
        malletFilter.frequency.setValueAtTime(clampRange(freq * 3.8, 1200, 4000), now);
        malletFilter.Q.setValueAtTime(2.0, now);

        const malletEnv = ctx.createGain();
        malletEnv.gain.setValueAtTime(0.0001, now);
        malletEnv.gain.linearRampToValueAtTime(0.036, now + 0.003);
        malletEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

        transient.connect(malletFilter);
        malletFilter.connect(malletEnv);
        malletEnv.connect(voiceOut);

        const maxOffset = Math.max(0, this.noiseBuffer.duration - 0.08);
        transient.start(now, maxOffset > 0 ? Math.random() * maxOffset : 0, 0.03);
      }
    } catch {
      // 忽略单次发声异常。
    }
  }

  private scheduleNextChime(): void {
    if (!this.playing || this.disposed) return;
    if (this.chimeTimer !== null) {
      window.clearTimeout(this.chimeTimer);
    }

    const baseMs = 3150 - this.arousal * 1900;
    const jitterMs = Math.random() * (1350 - this.arousal * 450);
    const delayMs = Math.max(900, baseMs + jitterMs);

    this.chimeTimer = window.setTimeout(() => {
      this.chimeTimer = null;
      if (!this.playing || this.disposed) return;
      this.playPluck();
      this.scheduleNextChime();
    }, delayMs);
  }

  // 约 270ms 扫频带通粉红噪声模拟厚卡纸翻页声，轻微接入室内混响总线。
  playPageTurnSound(): void {
    const ctx = this.ctx;
    const buffer = this.noiseBuffer;
    if (!ctx || !buffer || this.disposed || ctx.state !== 'running') return;

    try {
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.1, now);
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(2300, now + 0.11);
      filter.frequency.exponentialRampToValueAtTime(750, now + 0.26);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.105, now + 0.055);
      env.gain.linearRampToValueAtTime(0.058, now + 0.15);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

      const dryPath = ctx.createGain();
      dryPath.gain.value = 0.8;

      source.connect(filter);
      filter.connect(env);
      env.connect(dryPath);
      dryPath.connect(ctx.destination);

      if (this.convolver && this.wetFilter) {
        const wetSend = ctx.createGain();
        wetSend.gain.value = 0.22;
        env.connect(wetSend);
        wetSend.connect(this.convolver);
      }

      const maxOffset = Math.max(0, buffer.duration - 0.34);
      const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
      source.start(now, offset, 0.3);
    } catch {
      // 上下文未就绪或已释放时静默忽略。
    }
  }

  async start(valence: number, arousal: number): Promise<void> {
    if (this.disposed) return;
    this.valence = clamp01(valence);
    this.arousal = clamp01(arousal);
    this.generation += 1;

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (!this.ensureGraph() || !this.ctx || !this.masterGain) {
      return;
    }

    try {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      if (this.disposed) return;

      this.playing = true;
      this.applyEmotionTargets(0.25);

      const now = this.ctx.currentTime;
      const gainParam = this.masterGain.gain;
      gainParam.cancelScheduledValues(now);
      gainParam.setValueAtTime(Math.max(0.0001, gainParam.value), now);
      gainParam.linearRampToValueAtTime(0.26, now + 0.85);

      this.playPluck();
      this.scheduleNextChime();
    } catch {
      this.playing = false;
    }
  }

  stop(): void {
    this.generation += 1;
    const stopGen = this.generation;
    this.playing = false;

    if (this.chimeTimer !== null) {
      window.clearTimeout(this.chimeTimer);
      this.chimeTimer = null;
    }

    if (!this.ctx || !this.masterGain) return;

    try {
      const now = this.ctx.currentTime;
      const gainParam = this.masterGain.gain;
      gainParam.cancelScheduledValues(now);
      gainParam.setValueAtTime(Math.max(0.0001, gainParam.value), now);
      gainParam.linearRampToValueAtTime(0.0001, now + 0.4);

      if (this.suspendTimer !== null) {
        window.clearTimeout(this.suspendTimer);
      }
      this.suspendTimer = window.setTimeout(() => {
        this.suspendTimer = null;
        if (this.generation !== stopGen || this.disposed || !this.ctx) return;
        this.ctx.suspend().catch(() => {
          // 忽略挂起异常。
        });
      }, 450);
    } catch {
      // 忽略停止异常。
    }
  }

  setEmotionVA(valence: number, arousal: number): void {
    this.valence = clamp01(valence);
    this.arousal = clamp01(arousal);
    if (this.playing) {
      this.applyEmotionTargets(0.55);
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    this.generation += 1;

    if (this.chimeTimer !== null) {
      window.clearTimeout(this.chimeTimer);
      this.chimeTimer = null;
    }
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    try {
      this.noiseSource?.stop();
      this.noiseSource?.disconnect();
    } catch {
      // 已停止则跳过。
    }
    for (const osc of this.oscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // 已停止则跳过。
      }
    }
    this.oscillators = [];

    for (const node of this.nodesToDisconnect) {
      try {
        node.disconnect();
      } catch {
        // 忽略断开异常。
      }
    }
    this.nodesToDisconnect = [];

    if (this.convolver) {
      this.convolver.buffer = null;
    }

    if (this.ctx) {
      this.ctx.close().catch(() => {
        // 忽略关闭异常。
      });
    }

    this.ctx = null;
    this.noiseBuffer = null;
    this.masterGain = null;
    this.convolver = null;
    this.wetFilter = null;
    this.rainGain = null;
    this.breezeGain = null;
    this.breezeFilter = null;
    this.minorPadGain = null;
    this.majorPadGain = null;
    this.padFilter = null;
    this.instrumentBus = null;
    this.noiseSource = null;
  }
}
