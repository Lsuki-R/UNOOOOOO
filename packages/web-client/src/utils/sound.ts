// packages/web-client/src/utils/sound.ts
// 零静态资源 Web Audio API 轻量合成音效 + 安卓浏览器/原生 App 振动桥接

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Ignore audio restrictions
    }
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.12,
    delaySec = 0
  ): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    try {
      const now = this.ctx.currentTime + delaySec;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Ignore
    }
  }

  public playCard(): void {
    this.playTone(520, 0.08, 'triangle', 0.14);
    this.playTone(780, 0.09, 'sine', 0.1, 0.035);
  }

  public playDraw(): void {
    this.playTone(340, 0.07, 'sine', 0.1);
  }

  public playYourTurn(): void {
    this.playTone(587.33, 0.11, 'sine', 0.12, 0);
    this.playTone(880, 0.16, 'sine', 0.13, 0.09);
  }

  public playPenalty(): void {
    this.playTone(220, 0.16, 'sawtooth', 0.11, 0);
    this.playTone(165, 0.22, 'sawtooth', 0.11, 0.12);
  }

  public playUnoAlert(): void {
    this.playTone(659.25, 0.1, 'triangle', 0.16, 0);
    this.playTone(783.99, 0.1, 'triangle', 0.16, 0.09);
    this.playTone(1046.5, 0.22, 'triangle', 0.18, 0.18);
  }

  public playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.18, 'triangle', 0.15, idx * 0.1);
    });
  }
}

export const soundFX = new SoundManager();
