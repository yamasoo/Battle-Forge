import type { DataPack } from '../types';

export type BgmContext = 'menu' | 'deploy' | 'battle' | 'climax' | 'victory' | 'defeat';

interface ClassicalPattern {
  tempoMs: number;
  bass: number[]; // Hz
  melody: number[]; // Hz (0 = rest)
  loop: boolean;
}

// Public-domain inspired classical orchestral progressions (D minor / F major / D major)
const CLASSICAL_PATTERNS: Record<BgmContext, ClassicalPattern> = {
  menu: {
    tempoMs: 900,
    bass: [146.83, 146.83, 116.54, 130.81],
    melody: [293.66, 349.23, 440.0, 392.0],
    loop: true,
  },
  deploy: {
    // Solemn Mahler/Bruckner-style pre-battle brass & strings
    tempoMs: 920,
    bass: [146.83, 146.83, 110.0, 116.54, 130.81, 130.81, 110.0, 146.83],
    melody: [293.66, 0, 329.63, 349.23, 392.0, 349.23, 329.63, 293.66],
    loop: true,
  },
  battle: {
    // Classical symphonic march (D minor heroic motif)
    tempoMs: 480,
    bass: [146.83, 146.83, 220.0, 146.83, 116.54, 116.54, 130.81, 110.0],
    melody: [293.66, 349.23, 440.0, 440.0, 466.16, 440.0, 392.0, 329.63],
    loop: true,
  },
  climax: {
    // Urgent symphonic allegro
    tempoMs: 340,
    bass: [146.83, 220.0, 146.83, 220.0, 116.54, 174.61, 130.81, 196.0],
    melody: [440.0, 466.16, 523.25, 587.33, 523.25, 466.16, 440.0, 392.0],
    loop: true,
  },
  victory: {
    // Triumphant D major cadence
    tempoMs: 520,
    bass: [146.83, 196.0, 220.0, 146.83],
    melody: [293.66, 369.99, 440.0, 587.33],
    loop: false,
  },
  defeat: {
    // Elegiac minor cadence
    tempoMs: 780,
    bass: [146.83, 116.54, 110.0, 73.42],
    melody: [349.23, 329.63, 293.66, 220.0],
    loop: false,
  },
};

/**
 * Runtime BGM player:
 * 1) Plays bound external audio from `pack.presentation.bgm` & `pack.assets` when available.
 * 2) Automatically falls back to a built-in zero-dependency Classical Orchestral WebAudio synthesizer
 *    so standalone offline HTML & LoGH campaigns always have symphonic BGM.
 */
export class BgmPlayer {
  private audio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private synthTimer: number | null = null;
  private synthStep = 0;
  private currentContext: BgmContext | null = null;
  private currentUri = '';
  private volume = 0.45;
  private muted = false;

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.audio) this.audio.volume = this.muted ? 0 : this.volume * 0.6;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.audio) this.audio.volume = this.muted ? 0 : this.volume * 0.6;
  }

  public getCurrentContext(): BgmContext | null {
    return this.currentContext;
  }

  public resolveUri(pack: DataPack, context: BgmContext): string | null {
    const assetId = pack.presentation?.bgm?.[context];
    if (!assetId) return null;
    const asset = pack.assets?.[assetId];
    if (!asset?.uri) return null;
    return asset.uri;
  }

  public playForContext(pack: DataPack, context: BgmContext): void {
    if (this.currentContext === context && (this.audio || this.synthTimer !== null)) return;
    this.currentContext = context;
    const uri = this.resolveUri(pack, context);

    if (uri && typeof Audio !== 'undefined') {
      if (this.currentUri === uri && this.audio) {
        this.audio.volume = this.muted ? 0 : this.volume * 0.6;
        return;
      }
      this.stopTrackOnly();
      try {
        const el = new Audio(uri);
        el.loop = context !== 'victory' && context !== 'defeat';
        el.volume = this.muted ? 0 : this.volume * 0.6;
        this.audio = el;
        this.currentUri = uri;
        void el.play().catch(() => {
          this.startClassicalSynth(context);
        });
        return;
      } catch {
        this.audio = null;
        this.currentUri = '';
      }
    }

    // Fallback: built-in classical orchestral WebAudio synthesizer
    this.startClassicalSynth(context);
  }

  private startClassicalSynth(context: BgmContext): void {
    this.stopTrackOnly();
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor || typeof window === 'undefined') return;

    try {
      if (!this.audioCtx) this.audioCtx = new Ctor();
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
    } catch {
      return;
    }

    const pattern = CLASSICAL_PATTERNS[context];
    this.synthStep = 0;

    const playBeat = () => {
      if (!this.audioCtx || this.muted || this.volume <= 0.01) {
        this.synthStep++;
        return;
      }
      const idx = this.synthStep;
      if (!pattern.loop && idx >= pattern.melody.length) {
        this.stopTrackOnly();
        return;
      }
      const stepIdx = idx % pattern.melody.length;
      const now = this.audioCtx.currentTime;
      const dur = (pattern.tempoMs / 1000) * 0.92;
      const masterVol = this.volume * 0.09;

      const bassHz = pattern.bass[stepIdx % pattern.bass.length];
      if (bassHz > 0) {
        this.triggerVoice(this.audioCtx, 'triangle', bassHz, now, dur, masterVol * 1.15);
      }
      const melHz = pattern.melody[stepIdx];
      if (melHz > 0) {
        this.triggerVoice(this.audioCtx, 'sawtooth', melHz, now, dur * 0.85, masterVol * 0.55);
      }
      this.synthStep++;
    };

    playBeat();
    this.synthTimer = window.setInterval(playBeat, pattern.tempoMs);
  }

  private triggerVoice(
    ctx: AudioContext,
    type: OscillatorType,
    freq: number,
    startTime: number,
    duration: number,
    gainPeak: number,
  ): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(type === 'sawtooth' ? 1100 : 650, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.max(0.12, duration));

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  private stopTrackOnly(): void {
    if (this.synthTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
    this.audio = null;
    this.currentUri = '';
  }

  public stop(): void {
    this.stopTrackOnly();
    this.currentContext = null;
  }
}
