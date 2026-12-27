import type { Logh3AssetLoader } from '../assets/loader';

export type Logh3SfxKind = 'beam_volley' | 'fortress_gun' | 'explosion' | 'ui_confirm';

const SFX_PATHS: Record<Logh3SfxKind, string> = {
  beam_volley: '/assets/logh3/audio/sfx_beam_volley.ogg',
  fortress_gun: '/assets/logh3/audio/sfx_fortress_gun.ogg',
  explosion: '/assets/logh3/audio/sfx_explosion.ogg',
  ui_confirm: '/assets/logh3/audio/sfx_ui_confirm.ogg',
};

/**
 * Combat & UI sound effect player for LOGH3 mode.
 *
 * Plays drop-in custom audio files from `/assets/logh3/audio/sfx_*.ogg` when
 * available, and falls back to lightweight WebAudio procedural synth effects
 * (beam volley sweep, fortress cannon rumble, explosion burst, UI chime).
 */
export class Logh3SfxPlayer {
  private enabled = true;
  private volume = 0.45;
  private ctx: AudioContext | null = null;
  private customUrls = new Map<Logh3SfxKind, string>();
  private probed = false;

  public setEnabled(on: boolean): void {
    this.enabled = on;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  /** Probe custom drop-in SFX files once in the background. */
  public async preloadCustomSfx(loader: Logh3AssetLoader): Promise<number> {
    if (this.probed) return this.customUrls.size;
    this.probed = true;
    const entries = Object.entries(SFX_PATHS) as Array<[Logh3SfxKind, string]>;
    await Promise.all(
      entries.map(async ([kind, path]) => {
        const url = await loader.probeAudio(path);
        if (url) this.customUrls.set(kind, url);
      }),
    );
    return this.customUrls.size;
  }

  public play(kind: Logh3SfxKind): void {
    if (!this.enabled || this.volume <= 0) return;

    const customUrl = this.customUrls.get(kind);
    if (customUrl && typeof Audio !== 'undefined') {
      try {
        const el = new Audio(customUrl);
        el.volume = this.volume;
        void el.play().catch(() => {
          this.playSynth(kind);
        });
        return;
      } catch {
        // fall through to WebAudio synth
      }
    }
    this.playSynth(kind);
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playSynth(kind: Logh3SfxKind): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(this.volume * 0.35, now);
    master.connect(ctx.destination);

    if (kind === 'ui_confirm') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.exponentialRampToValueAtTime(1120, now + 0.08);
      master.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }

    if (kind === 'beam_volley') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.24);
      master.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.27);
      return;
    }

    if (kind === 'fortress_gun') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.75);
      master.gain.setValueAtTime(this.volume * 0.55, now);
      master.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.82);
      return;
    }

    // explosion
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.42);
    master.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(master);
    osc.start(now);
    osc.stop(now + 0.46);
  }
}
