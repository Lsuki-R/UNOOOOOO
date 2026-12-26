/**
 * 零外部音频文件依赖的 Web Audio API 实时合成音效引擎 (Procedural Game SFX)
 *
 * 优势：
 * - 零 MP3/WAV 静态体积占用，Cloudflare Tunnel 公网穿透与安卓 WebView 毫秒级瞬时加载。
 * - 自动在用户首次触屏/点击时解锁 AudioContext，记忆静音开关状态。
 */

export type UnoSfxName =
  | 'tap'
  | 'play'
  | 'draw'
  | 'turn'
  | 'flip'
  | 'penalty'
  | 'uno'
  | 'eliminated'
  | 'win';

const MUTE_STORAGE_KEY = 'uno_party_sfx_muted';

class UnoProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.muted = localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(nextMuted: boolean): boolean {
    this.muted = nextMuted;
    if (typeof window !== 'undefined') {
      localStorage.setItem(MUTE_STORAGE_KEY, nextMuted ? '1' : '0');
    }
    return this.muted;
  }

  public toggleMute(): boolean {
    return this.setMuted(!this.muted);
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(params: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    startOffset?: number;
    duration: number;
    gain?: number;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const {
      freq,
      endFreq,
      type = 'sine',
      startOffset = 0,
      duration,
      gain = 0.14,
    } = params;

    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    amp.gain.setValueAtTime(0.001, now);
    amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.015, duration * 0.25));
    amp.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  public play(name: UnoSfxName, extraStackLevel: number = 0): void {
    if (this.muted) return;

    switch (name) {
      case 'tap':
        this.playTone({ freq: 520, endFreq: 680, type: 'triangle', duration: 0.055, gain: 0.08 });
        break;

      case 'play':
        this.playTone({ freq: 340, endFreq: 760, type: 'triangle', duration: 0.09, gain: 0.14 });
        this.playTone({ freq: 880, type: 'sine', startOffset: 0.04, duration: 0.08, gain: 0.08 });
        break;

      case 'draw':
        this.playTone({ freq: 280, endFreq: 210, type: 'sine', duration: 0.075, gain: 0.1 });
        break;

      case 'turn':
        // 清脆双音提醒：轮到你出牌
        this.playTone({ freq: 523.25, type: 'sine', startOffset: 0, duration: 0.11, gain: 0.13 });
        this.playTone({ freq: 783.99, type: 'sine', startOffset: 0.09, duration: 0.18, gain: 0.15 });
        break;

      case 'flip':
        // 双面翻转扫频和弦
        this.playTone({ freq: 220, endFreq: 587.33, type: 'sawtooth', duration: 0.26, gain: 0.09 });
        this.playTone({ freq: 440, endFreq: 880, type: 'triangle', startOffset: 0.06, duration: 0.24, gain: 0.11 });
        break;

      case 'penalty': {
        // 叠牌压迫音效：累计罚牌越多音高越紧迫
        const boost = Math.min(320, extraStackLevel * 18);
        this.playTone({ freq: 240 + boost, endFreq: 170 + boost, type: 'sawtooth', duration: 0.14, gain: 0.13 });
        this.playTone({ freq: 310 + boost, endFreq: 220 + boost, type: 'square', startOffset: 0.08, duration: 0.16, gain: 0.09 });
        break;
      }

      case 'uno':
        // UNO! 三连号角
        this.playTone({ freq: 659.25, type: 'triangle', startOffset: 0, duration: 0.1, gain: 0.15 });
        this.playTone({ freq: 783.99, type: 'triangle', startOffset: 0.09, duration: 0.1, gain: 0.15 });
        this.playTone({ freq: 1046.5, type: 'triangle', startOffset: 0.18, duration: 0.24, gain: 0.18 });
        break;

      case 'eliminated':
        // 25张爆牌淘汰低沉降调
        this.playTone({ freq: 300, endFreq: 75, type: 'sawtooth', duration: 0.42, gain: 0.16 });
        break;

      case 'win':
        // 胜利大三和弦琶音
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          this.playTone({
            freq: f,
            type: 'triangle',
            startOffset: idx * 0.085,
            duration: 0.28,
            gain: 0.15,
          });
        });
        break;
    }
  }
}

export const unoSfx = new UnoProceduralSoundEngine();
