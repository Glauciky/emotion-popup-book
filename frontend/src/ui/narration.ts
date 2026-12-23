export class NarrationController {
  private speaking = false;

  private getSynthesis(): SpeechSynthesis | null {
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return null;
      }
      return window.speechSynthesis;
    } catch {
      return null;
    }
  }

  private pickChineseVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
    try {
      const voices = synth.getVoices();
      if (!voices || voices.length === 0) return null;
      return (
        voices.find((voice) => voice.lang.toLowerCase() === 'zh-cn') ??
        voices.find((voice) => voice.lang.toLowerCase().startsWith('zh-hans')) ??
        voices.find((voice) => voice.lang.toLowerCase().startsWith('zh')) ??
        null
      );
    } catch {
      return null;
    }
  }

  isSupported(): boolean {
    return this.getSynthesis() !== null && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  speak(text: string): void {
    const content = text.trim();
    if (!content) return;

    const synth = this.getSynthesis();
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;

    try {
      synth.cancel();

      const utterance = new SpeechSynthesisUtterance(content);
      utterance.lang = 'zh-CN';
      utterance.rate = 0.88;
      utterance.pitch = 1.02;

      const voice = this.pickChineseVoice(synth);
      if (voice) {
        utterance.voice = voice;
      }

      utterance.onstart = () => {
        this.speaking = true;
      };
      utterance.onend = () => {
        this.speaking = false;
      };
      utterance.onerror = () => {
        this.speaking = false;
      };

      this.speaking = true;
      synth.speak(utterance);
    } catch {
      this.speaking = false;
    }
  }

  cancel(): void {
    const synth = this.getSynthesis();
    this.speaking = false;
    if (!synth) return;

    try {
      synth.cancel();
    } catch {
      // Ignore speech cancellation errors
    }
  }

  isSpeaking(): boolean {
    const synth = this.getSynthesis();
    if (!synth) return false;
    try {
      return this.speaking || synth.speaking;
    } catch {
      return this.speaking;
    }
  }
}
