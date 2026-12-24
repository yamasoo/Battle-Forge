import type { CombatEvent, VisualCue } from '../types';

export type SfxKind = 'cannon' | 'torpedo' | 'explosion' | 'ricochet' | 'click';

export interface SfxEventLike {
  type: CombatEvent['type'];
  focusWeight?: number;
  severity?: number;
}

export interface SfxCueLabels {
  ricochet?: string;
  blocked?: string;
}

export interface SfxOptions {
  pan?: number;
  gain?: number;
}

export interface SfxCueOptions extends SfxOptions {
  labels?: SfxCueLabels;
}

const DEFAULT_VOLUME = 0.7;
const MAX_VOICES = 12;
const DEFAULT_RICOCHET_LABEL = '跳彈';
const DEFAULT_BLOCKED_LABEL = '受阻';
const MIN_GAIN = 0.0001;

type AudioContextCtor = new () => AudioContext;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveAudioContextCtor(): AudioContextCtor | null {
  const scope = globalThis as unknown as Record<string, unknown>;
  const ctor = scope['AudioContext'] ?? scope['webkitAudioContext'];
  return typeof ctor === 'function' ? (ctor as AudioContextCtor) : null;
}

/** Smooth attack/decay envelope that never touches zero so it stays click-free. */
function applyEnvelope(
  param: AudioParam,
  start: number,
  attack: number,
  peak: number,
  duration: number,
): void {
  const top = Math.max(MIN_GAIN * 2, peak);
  const hold = Math.max(0.002, attack);
  const end = Math.max(hold + 0.01, duration);
  param.setValueAtTime(MIN_GAIN, start);
  param.exponentialRampToValueAtTime(top, start + hold);
  param.exponentialRampToValueAtTime(MIN_GAIN, start + end);
}

export function classifyCombatEvent(event: SfxEventLike): SfxKind | null {
  switch (event.type) {
    case 'torpedo_launch':
      return 'torpedo';
    case 'unit_destroyed':
    case 'subsystem_destroyed':
    case 'subsystem_damaged':
      return 'explosion';
    case 'hit_penetrate':
    case 'charge_impact':
      return 'cannon';
    case 'hit_ricochet':
      return 'ricochet';
    default:
      return null;
  }
}

export function classifyVisualCue(cue: VisualCue, labels?: SfxCueLabels): SfxKind | null {
  if (cue.type === 'impact') {
    switch (cue.kind) {
      case 'explosion':
      case 'catastrophic':
        return 'explosion';
      case 'muzzle':
      case 'volley_smoke':
        return 'cannon';
      case 'shield_hit':
        return 'ricochet';
      case 'splash':
      case 'charge_clash':
      default:
        return null;
    }
  }
  if (cue.type === 'text') {
    const ricochet = labels?.ricochet ?? DEFAULT_RICOCHET_LABEL;
    const blocked = labels?.blocked ?? DEFAULT_BLOCKED_LABEL;
    const hit =
      (ricochet.length > 0 && cue.text.includes(ricochet)) ||
      (blocked.length > 0 && cue.text.includes(blocked));
    return hit ? 'ricochet' : null;
  }
  return null;
}

export class SfxEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = DEFAULT_VOLUME;
  private muted = false;
  private activeVoices = 0;
  private disposed = false;

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.volume = clamp(volume, 0, 1);
    this.syncMasterGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
  }

  getState(): { volume: number; muted: boolean } {
    return { volume: this.volume, muted: this.muted };
  }

  /** Must be called from a user gesture; lazily creates the AudioContext. */
  resume(): void {
    if (this.disposed) this.disposed = false;
    let ctx = this.ctx;
    if (!ctx) {
      const Ctor = resolveAudioContextCtor();
      if (!Ctor) return;
      try {
        ctx = new Ctor();
      } catch {
        return;
      }
      this.ctx = ctx;
      this.noiseBuffer = null;
      try {
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : this.volume;
        master.connect(ctx.destination);
        this.master = master;
      } catch {
        this.master = null;
      }
    }
    if (ctx.state !== 'running') {
      try {
        void ctx.resume().catch(() => {});
      } catch {
        /* browser refused to resume; stay silent */
      }
    }
  }

  playCombatEvent(event: SfxEventLike, opts: SfxOptions = {}): void {
    const kind = classifyCombatEvent(event);
    if (!kind) return;
    const focus =
      event.focusWeight === undefined || !Number.isFinite(event.focusWeight)
        ? 1
        : clamp(event.focusWeight / 100, 0.25, 1);
    const requested = opts.gain === undefined || !Number.isFinite(opts.gain) ? 1 : opts.gain;
    this.play(kind, { pan: opts.pan, gain: focus * requested });
  }

  playVisualCue(cue: VisualCue, opts: SfxCueOptions = {}): void {
    const kind = classifyVisualCue(cue, opts.labels);
    if (!kind) return;
    this.play(kind, { pan: opts.pan, gain: opts.gain });
  }

  playUiClick(): void {
    this.play('click');
  }

  dispose(): void {
    this.disposed = true;
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.activeVoices = 0;
    if (!ctx) return;
    try {
      void ctx.close().catch(() => {});
    } catch {
      /* already closed */
    }
  }

  private syncMasterGain(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const target = this.muted ? 0 : this.volume;
    try {
      master.gain.setTargetAtTime(target, ctx.currentTime, 0.015);
    } catch {
      master.gain.value = target;
    }
  }

  private play(kind: SfxKind, opts: SfxOptions = {}): void {
    if (this.disposed) return;
    if (this.muted || this.volume <= 0 || this.activeVoices >= MAX_VOICES) return;

    if (!this.ctx) this.resume();
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;

    if (ctx.state !== 'running') {
      try {
        void ctx.resume().catch(() => {});
      } catch {
        /* nothing to do while suspended */
      }
      return;
    }

    const requested =
      opts.gain === undefined || !Number.isFinite(opts.gain) ? 1 : clamp(opts.gain, 0, 1);
    if (requested <= 0) return;
    const pan =
      opts.pan === undefined || !Number.isFinite(opts.pan) ? 0 : clamp(opts.pan, -1, 1);
    const t0 = ctx.currentTime + 0.005;

    let voiceNodes: AudioNode[] = [];
    try {
      const opened = this.openVoice(ctx, master, requested, pan);
      voiceNodes = opened.nodes;
      const voice = this.buildVoice(ctx, opened.input, kind, t0);
      this.commit(ctx, opened.nodes, voice.sources, t0, voice.endTime);
    } catch {
      for (const node of voiceNodes) {
        try {
          node.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    }
  }

  private openVoice(
    ctx: AudioContext,
    master: GainNode,
    gainScale: number,
    pan: number,
  ): { input: GainNode; nodes: AudioNode[] } {
    const input = ctx.createGain();
    input.gain.value = gainScale;
    const nodes: AudioNode[] = [input];
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      input.connect(panner);
      panner.connect(master);
      nodes.push(panner);
    } else {
      input.connect(master);
    }
    return { input, nodes };
  }

  private commit(
    ctx: AudioContext,
    nodes: AudioNode[],
    sources: AudioScheduledSourceNode[],
    t0: number,
    endTime: number,
  ): void {
    this.activeVoices += 1;
    let pending = sources.length;
    let released = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const release = (): void => {
      if (released) return;
      released = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch {
          /* node already disconnected */
        }
      }
    };

    const oneDone = (): void => {
      pending -= 1;
      if (pending <= 0) release();
    };

    for (const source of sources) source.onended = oneDone;
    try {
      for (const source of sources) {
        source.start(t0);
        source.stop(endTime);
      }
    } catch {
      for (const source of sources) source.onended = null;
      release();
      return;
    }

    const ms = Math.max(0, (endTime - ctx.currentTime) * 1000) + 500;
    timer = setTimeout(release, ms);
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) return this.noiseBuffer;
    const length = Math.max(1, Math.floor(ctx.sampleRate));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    return buffer;
  }

  private buildVoice(
    ctx: AudioContext,
    out: GainNode,
    kind: SfxKind,
    t0: number,
  ): { sources: AudioScheduledSourceNode[]; endTime: number } {
    switch (kind) {
      case 'cannon':
        return this.buildCannon(ctx, out, t0);
      case 'torpedo':
        return this.buildTorpedo(ctx, out, t0);
      case 'explosion':
        return this.buildExplosion(ctx, out, t0);
      case 'ricochet':
        return this.buildRicochet(ctx, out, t0);
      case 'click':
      default:
        return this.buildClick(ctx, out, t0);
    }
  }

  private buildCannon(
    ctx: AudioContext,
    out: GainNode,
    t0: number,
  ): { sources: AudioScheduledSourceNode[]; endTime: number } {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, t0);
    osc.frequency.exponentialRampToValueAtTime(45, t0 + 0.26);
    const oscGain = ctx.createGain();
    applyEnvelope(oscGain.gain, t0, 0.006, 0.9, 0.28);
    osc.connect(oscGain);
    oscGain.connect(out);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, t0);
    filter.frequency.exponentialRampToValueAtTime(300, t0 + 0.12);
    const noiseGain = ctx.createGain();
    applyEnvelope(noiseGain.gain, t0, 0.004, 0.5, 0.14);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(out);

    return { sources: [osc, noise], endTime: t0 + 0.3 };
  }

  private buildTorpedo(
    ctx: AudioContext,
    out: GainNode,
    t0: number,
  ): { sources: AudioScheduledSourceNode[]; endTime: number } {
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.2, t0);
    filter.frequency.setValueAtTime(300, t0);
    filter.frequency.exponentialRampToValueAtTime(900, t0 + 0.45);
    const gain = ctx.createGain();
    applyEnvelope(gain.gain, t0, 0.04, 0.55, 0.55);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    return { sources: [noise], endTime: t0 + 0.56 };
  }

  private buildExplosion(
    ctx: AudioContext,
    out: GainNode,
    t0: number,
  ): { sources: AudioScheduledSourceNode[]; endTime: number } {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(60, t0);
    osc.frequency.exponentialRampToValueAtTime(34, t0 + 0.4);
    const oscGain = ctx.createGain();
    applyEnvelope(oscGain.gain, t0, 0.008, 0.95, 0.5);
    osc.connect(oscGain);
    oscGain.connect(out);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, t0);
    filter.frequency.exponentialRampToValueAtTime(180, t0 + 0.5);
    const noiseGain = ctx.createGain();
    applyEnvelope(noiseGain.gain, t0, 0.005, 0.75, 0.58);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(out);

    return { sources: [osc, noise], endTime: t0 + 0.62 };
  }

  private buildRicochet(
    ctx: AudioContext,
    out: GainNode,
    t0: number,
  ): { sources: AudioScheduledSourceNode[]; endTime: number } {
    const duration = 0.13;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, t0);
    osc.frequency.exponentialRampToValueAtTime(950, t0 + duration);
    const gain = ctx.createGain();
    applyEnvelope(gain.gain, t0, 0.004, 0.4, duration);
    osc.connect(gain);
    gain.connect(out);
    return { sources: [osc], endTime: t0 + duration + 0.01 };
  }

  private buildClick(
    ctx: AudioContext,
    out: GainNode,
    t0: number,
  ): { sources: AudioScheduledSourceNode[]; endTime: number } {
    const duration = 0.04;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(900, t0);
    const gain = ctx.createGain();
    applyEnvelope(gain.gain, t0, 0.002, 0.35, duration);
    osc.connect(gain);
    gain.connect(out);
    return { sources: [osc], endTime: t0 + duration + 0.005 };
  }
}
