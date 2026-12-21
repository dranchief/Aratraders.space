import type { GiftAnimationStyle } from '../types';

const MUTE_KEY = 'aratraders_gift_sound_muted';
const VOL_KEY = 'aratraders_gift_sound_vol';

interface PlayGiftSoundOptions {
  effectKey?: string;
  animationStyle?: GiftAnimationStyle;
  soundAssetUrl?: string | null;
  priority?: number;
  comboCount?: number;
}

class GiftAudioEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private volume: number = 0.65;
  private activeCount = 0;
  private activePriority = 0;
  private lastBasicAt = 0;
  private activeHtmlAudio: HTMLAudioElement | null = null;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
      const savedVol = Number(localStorage.getItem(VOL_KEY));
      if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
        this.volume = savedVol;
      }
    } catch {
      // Ignore storage access failures in private iframes
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // ignore
    }
    if (muted && this.activeHtmlAudio) {
      this.activeHtmlAudio.pause();
      this.activeHtmlAudio = null;
    }
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.65));
    try {
      localStorage.setItem(VOL_KEY, String(this.volume));
    } catch {
      // ignore
    }
    if (this.activeHtmlAudio) {
      this.activeHtmlAudio.volume = this.volume;
    }
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

  play(opts: PlayGiftSoundOptions) {
    if (this.muted || this.volume <= 0.01) return;

    const priority = opts.priority ?? 20;
    const style = opts.animationStyle ?? 'basic';
    const effectKey = (opts.effectKey || '').toLowerCase();
    const nowMs = Date.now();

    // Prevent rapid basic spam from drowning out host voice
    if (style === 'basic' && nowMs - this.lastBasicAt < 180) {
      return;
    }
    if (style === 'basic') {
      this.lastBasicAt = nowMs;
    }

    // Concurrency cap: max 2 simultaneous SFX; higher priority preempts low priority
    if (this.activeCount >= 2 && priority <= this.activePriority) {
      return;
    }

    // Custom admin-uploaded sound asset takes priority if present
    if (opts.soundAssetUrl) {
      try {
        if (this.activeHtmlAudio) {
          this.activeHtmlAudio.pause();
          this.activeHtmlAudio = null;
        }
        const audio = new Audio(opts.soundAssetUrl);
        audio.volume = Math.max(0.05, Math.min(1, this.volume));
        this.activeHtmlAudio = audio;
        this.activeCount += 1;
        this.activePriority = priority;
        const cleanup = () => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          if (this.activeCount === 0) this.activePriority = 0;
          if (this.activeHtmlAudio === audio) this.activeHtmlAudio = null;
        };
        audio.onended = cleanup;
        audio.onerror = () => {
          cleanup();
          this.playProcedural(effectKey, style, priority, opts.comboCount || 1);
        };
        audio.play().catch(() => {
          cleanup();
        });
        return;
      } catch {
        // Fallback to procedural sound
      }
    }

    this.playProcedural(effectKey, style, priority, opts.comboCount || 1);
  }

  private playProcedural(
    effectKey: string,
    style: GiftAnimationStyle,
    priority: number,
    comboCount: number
  ) {
    const ctx = this.getContext();
    if (!ctx) return;

    const master = ctx.createGain();
    const baseGain = this.volume * (style === 'basic' ? 0.22 : style === 'premium' ? 0.3 : 0.36);
    master.gain.value = baseGain;
    master.connect(ctx.destination);

    const t = ctx.currentTime;
    this.activeCount += 1;
    this.activePriority = Math.max(this.activePriority, priority);

    let durationSec = 0.6;

    if (style === 'cosmic' || effectKey.includes('universe') || effectKey.includes('galaxy') || effectKey.includes('planet')) {
      // Ethereal cosmic synth chord + shimmer
      durationSec = 2.4;
      const freqs = [130.81, 196.0, 261.63, 329.63, 392.0, 523.25, 659.25];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx < 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f * 0.96, t + idx * 0.08);
        osc.frequency.exponentialRampToValueAtTime(f, t + idx * 0.08 + 0.35);
        g.gain.setValueAtTime(0.0001, t + idx * 0.08);
        g.gain.linearRampToValueAtTime(0.18 / Math.sqrt(idx + 1), t + idx * 0.08 + 0.28);
        g.gain.exponentialRampToValueAtTime(0.0001, t + durationSec);
        osc.connect(g);
        g.connect(master);
        osc.start(t + idx * 0.08);
        osc.stop(t + durationSec + 0.05);
      });
    } else if (effectKey.includes('car')) {
      // Sport engine rev + Doppler whoosh
      durationSec = 1.65;
      const engine = ctx.createOscillator();
      const eg = ctx.createGain();
      engine.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(240, t);
      filter.frequency.exponentialRampToValueAtTime(1600, t + 0.65);
      filter.frequency.exponentialRampToValueAtTime(320, t + 1.55);

      engine.frequency.setValueAtTime(72, t);
      engine.frequency.exponentialRampToValueAtTime(210, t + 0.52);
      engine.frequency.setValueAtTime(155, t + 0.58);
      engine.frequency.exponentialRampToValueAtTime(340, t + 1.1);
      engine.frequency.exponentialRampToValueAtTime(95, t + 1.58);

      eg.gain.setValueAtTime(0.001, t);
      eg.gain.linearRampToValueAtTime(0.32, t + 0.14);
      eg.gain.exponentialRampToValueAtTime(0.001, t + durationSec);

      engine.connect(filter);
      filter.connect(eg);
      eg.connect(master);
      engine.start(t);
      engine.stop(t + durationSec + 0.04);

      this.playNoiseBurst(ctx, master, t + 0.35, 0.9, 900, 0.22);
    } else if (effectKey.includes('rocket') || effectKey.includes('shuttle') || effectKey.includes('jet') || effectKey.includes('helicopter')) {
      // Ignition rumble + soaring thrust sweep
      durationSec = 1.9;
      this.playNoiseBurst(ctx, master, t, 1.75, 420, 0.34);
      const thrust = ctx.createOscillator();
      const tg = ctx.createGain();
      thrust.type = 'triangle';
      thrust.frequency.setValueAtTime(95, t);
      thrust.frequency.exponentialRampToValueAtTime(620, t + 1.45);
      tg.gain.setValueAtTime(0.001, t);
      tg.gain.linearRampToValueAtTime(0.24, t + 0.22);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 1.75);
      thrust.connect(tg);
      tg.connect(master);
      thrust.start(t);
      thrust.stop(t + 1.8);
    } else if (effectKey.includes('lion') || effectKey.includes('dragon') || effectKey.includes('phoenix')) {
      // Dramatic brass swell + deep roar harmonic
      durationSec = 1.9;
      const roarFreqs = [82.41, 123.47, 164.81, 246.94];
      roarFreqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx < 2 ? 'sawtooth' : 'triangle';
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(680, t);
        lpf.frequency.exponentialRampToValueAtTime(190, t + 1.7);
        osc.frequency.setValueAtTime(f * 1.15, t);
        osc.frequency.exponentialRampToValueAtTime(f * 0.78, t + 1.65);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.22 / (idx + 1), t + 0.25);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
        osc.connect(lpf);
        lpf.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 1.85);
      });
      this.playNoiseBurst(ctx, master, t + 0.08, 1.1, 320, 0.24);
    } else if (style === 'super' || effectKey.includes('castle') || effectKey.includes('palace') || effectKey.includes('mansion') || effectKey.includes('yacht')) {
      // Royal triumphant fanfare arpeggio
      durationSec = 1.7;
      const fanfare = [392.0, 523.25, 659.25, 783.99, 1046.5];
      fanfare.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const start = t + idx * 0.11;
        osc.frequency.setValueAtTime(f, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.24, start + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.78);
        osc.connect(g);
        g.connect(master);
        osc.start(start);
        osc.stop(start + 0.82);
      });
    } else if (style === 'premium') {
      // Sparkling crystal harp chime
      durationSec = 1.15;
      const notes = [587.33, 739.99, 880.0, 1174.66];
      notes.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const start = t + idx * 0.075;
        osc.frequency.setValueAtTime(f, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.24, start + 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.65);
        osc.connect(g);
        g.connect(master);
        osc.start(start);
        osc.stop(start + 0.7);
      });
    } else {
      // Basic gift — cheerful pop chime that rises gently in pitch with combos!
      durationSec = 0.45;
      const pitchBoost = Math.min(1.5, 1 + Math.min(comboCount - 1, 20) * 0.025);
      const notes = [523.25 * pitchBoost, 659.25 * pitchBoost, 783.99 * pitchBoost];
      notes.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const start = t + idx * 0.045;
        osc.frequency.setValueAtTime(f, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.22, start + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
        osc.connect(g);
        g.connect(master);
        osc.start(start);
        osc.stop(start + 0.28);
      });
    }

    window.setTimeout(() => {
      this.activeCount = Math.max(0, this.activeCount - 1);
      if (this.activeCount === 0) this.activePriority = 0;
    }, Math.round(durationSec * 1000));
  }

  private playNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    durationSec: number,
    cutoffHz: number,
    gainLevel: number
  ) {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, startTime);
    g.gain.linearRampToValueAtTime(gainLevel, startTime + Math.min(0.18, durationSec * 0.2));
    g.gain.exponentialRampToValueAtTime(0.001, startTime + durationSec);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(startTime);
    src.stop(startTime + durationSec + 0.02);
  }
}

export const giftAudio = new GiftAudioEngine();
