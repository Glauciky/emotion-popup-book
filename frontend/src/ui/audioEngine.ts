const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0.5;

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

// Paul Kellet 近似粉红噪声，用来做细雨、微风和卡纸摩擦底噪。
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

export class HealingAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private minorPadGain: GainNode | null = null;
  private majorPadGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private chimeBus: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private chimeTimer: number | null = null;
  private suspendTimer: number | null = null;
  private oscillators: OscillatorNode[] = [];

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

      // 给钟琴加一段轻反馈延迟，听起来不那么干。
      const chimeBus = ctx.createGain();
      chimeBus.gain.value = 0.55;
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.42;
      const delayFilter = ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 1800;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.32;
      const wet = ctx.createGain();
      wet.gain.value = 0.28;

      chimeBus.connect(masterGain);
      chimeBus.connect(delay);
      delay.connect(delayFilter);
      delayFilter.connect(feedback);
      feedback.connect(delay);
      delayFilter.connect(wet);
      wet.connect(masterGain);

      const noiseBuffer = createPinkNoiseBuffer(ctx, 4);
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1450;
      rainFilter.Q.value = 0.65;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.14;

      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = 'lowpass';
      breezeFilter.frequency.value = 420;
      breezeFilter.Q.value = 0.9;
      const breezeGain = ctx.createGain();
      breezeGain.gain.value = 0.08;

      const breezeLfo = ctx.createOscillator();
      breezeLfo.type = 'sine';
      breezeLfo.frequency.value = 0.09;
      const breezeLfoDepth = ctx.createGain();
      breezeLfoDepth.gain.value = 140;
      breezeLfo.connect(breezeLfoDepth);
      breezeLfoDepth.connect(breezeFilter.frequency);
      breezeLfo.start();
      this.oscillators.push(breezeLfo);

      noiseSource.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(masterGain);

      noiseSource.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(masterGain);
      noiseSource.start();

      // 两组和弦按效价交叉淡化，避免音高跳变。
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 680;
      padFilter.Q.value = 0.5;
      padFilter.connect(masterGain);

      const minorPadGain = ctx.createGain();
      minorPadGain.gain.value = 0.16;
      minorPadGain.connect(padFilter);

      const majorPadGain = ctx.createGain();
      majorPadGain.gain.value = 0.06;
      majorPadGain.connect(padFilter);

      MINOR_CHORD_FREQS.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = (idx - 1.5) * 4;
        const voiceGain = ctx.createGain();
        voiceGain.gain.value = 0.18 / MINOR_CHORD_FREQS.length;
        osc.connect(voiceGain);
        voiceGain.connect(minorPadGain);
        osc.start();
        this.oscillators.push(osc);
      });

      MAJOR_CHORD_FREQS.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = (idx - 1.5) * 3.5;
        const voiceGain = ctx.createGain();
        voiceGain.gain.value = 0.18 / MAJOR_CHORD_FREQS.length;
        osc.connect(voiceGain);
        voiceGain.connect(majorPadGain);
        osc.start();
        this.oscillators.push(osc);
      });

      this.ctx = ctx;
      this.noiseBuffer = noiseBuffer;
      this.masterGain = masterGain;
      this.rainGain = rainGain;
      this.breezeGain = breezeGain;
      this.breezeFilter = breezeFilter;
      this.minorPadGain = minorPadGain;
      this.majorPadGain = majorPadGain;
      this.padFilter = padFilter;
      this.chimeBus = chimeBus;
      this.noiseSource = noiseSource;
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

      const rainTarget = Math.max(0.012, (1 - v) * (0.26 + a * 0.12));
      const breezeTarget = 0.06 + v * 0.18 + a * 0.04;
      const breezeCutoff = 260 + v * 340 + a * 180;

      const minorWeight = Math.cos(v * Math.PI * 0.5);
      const majorWeight = Math.sin(v * Math.PI * 0.5);
      const padCutoff = 480 + v * 520 + a * 260;

      this.rainGain?.gain.setTargetAtTime(rainTarget, now, timeConstant);
      this.breezeGain?.gain.setTargetAtTime(breezeTarget, now, timeConstant);
      this.breezeFilter?.frequency.setTargetAtTime(breezeCutoff, now, timeConstant);
      this.minorPadGain?.gain.setTargetAtTime(0.03 + minorWeight * 0.24, now, timeConstant);
      this.majorPadGain?.gain.setTargetAtTime(0.03 + majorWeight * 0.24, now, timeConstant);
      this.padFilter?.frequency.setTargetAtTime(padCutoff, now, timeConstant);
    } catch {
      // 部分受限环境会拒绝参数调度，直接跳过。
    }
  }

  private playChime(): void {
    const ctx = this.ctx;
    const bus = this.chimeBus;
    if (!ctx || !bus || !this.playing || this.disposed) return;

    try {
      const now = ctx.currentTime;
      const scale = this.valence >= 0.48 ? LYDIAN_SCALE : MINOR_SCALE;
      const noteFreq = scale[Math.floor(Math.random() * scale.length)];
      const octaveFactor = this.valence > 0.68 && Math.random() > 0.55 ? 2 : 1;
      const freq = noteFreq * octaveFactor;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const overtone = ctx.createOscillator();
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(freq * 2, now);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.045 + this.valence * 0.04, now);

      const env = ctx.createGain();
      const peak = 0.075 + this.arousal * 0.035;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.045);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);

      osc.connect(env);
      overtone.connect(overtoneGain);
      overtoneGain.connect(env);
      env.connect(bus);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + 2.5);
      overtone.stop(now + 2.5);
    } catch {
      // 忽略单次发声异常。
    }
  }

  private scheduleNextChime(): void {
    if (!this.playing || this.disposed) return;
    if (this.chimeTimer !== null) {
      window.clearTimeout(this.chimeTimer);
    }

    const baseMs = 3100 - this.arousal * 1950;
    const jitterMs = Math.random() * (1300 - this.arousal * 450);
    const delayMs = Math.max(850, baseMs + jitterMs);

    this.chimeTimer = window.setTimeout(() => {
      this.chimeTimer = null;
      if (!this.playing || this.disposed) return;
      this.playChime();
      this.scheduleNextChime();
    }, delayMs);
  }

  // 用约 260ms 的扫频带通粉红噪声模拟厚卡纸翻页沙沙声。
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
      env.gain.linearRampToValueAtTime(0.11, now + 0.055);
      env.gain.linearRampToValueAtTime(0.06, now + 0.15);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

      source.connect(filter);
      filter.connect(env);
      env.connect(ctx.destination);

      const maxOffset = Math.max(0, buffer.duration - 0.32);
      const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
      source.start(now, offset, 0.29);
    } catch {
      // 未激活或已释放上下文时静默忽略。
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
      gainParam.linearRampToValueAtTime(0.24, now + 0.8);

      this.playChime();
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

    if (this.ctx) {
      this.ctx.close().catch(() => {
        // 忽略关闭异常。
      });
    }

    this.ctx = null;
    this.noiseBuffer = null;
    this.masterGain = null;
    this.rainGain = null;
    this.breezeGain = null;
    this.breezeFilter = null;
    this.minorPadGain = null;
    this.majorPadGain = null;
    this.padFilter = null;
    this.chimeBus = null;
    this.noiseSource = null;
  }
}
