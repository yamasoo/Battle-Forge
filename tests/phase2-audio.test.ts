import { describe, expect, it } from 'vitest';
import {
  SfxEngine,
  classifyCombatEvent,
  classifyVisualCue,
  type SfxKind,
} from '../src/audio/sfx';
import type { CombatEventType, ImpactKind, VisualCue } from '../src/types';

function impactCue(kind: ImpactKind): VisualCue {
  return { type: 'impact', kind, x: 0, y: 0, radius: 12, angle: 0, duration: 0.5 };
}

function textCue(text: string): VisualCue {
  return { type: 'text', text, x: 0, y: 0, color: '#fff', scale: 1 };
}

describe('classifyCombatEvent', () => {
  const cases: Array<[CombatEventType, SfxKind | null]> = [
    ['torpedo_launch', 'torpedo'],
    ['unit_destroyed', 'explosion'],
    ['hit_penetrate', 'cannon'],
    ['subsystem_destroyed', 'explosion'],
    ['subsystem_damaged', 'explosion'],
    ['hit_ricochet', 'ricochet'],
    ['charge_impact', 'cannon'],
    ['order_issued', null],
    ['unit_wavering', null],
    ['unit_routing', null],
    ['flagship_succession', null],
    ['battle_ended', null],
    ['formation_change', null],
    ['melee_clash', null],
  ];

  it.each(cases)('maps %s to %s', (type, expected) => {
    expect(classifyCombatEvent({ type })).toBe(expected);
  });

  it('classifies by type regardless of focusWeight or severity', () => {
    expect(classifyCombatEvent({ type: 'hit_penetrate', focusWeight: 0, severity: 0.1 })).toBe('cannon');
    expect(classifyCombatEvent({ type: 'order_issued', focusWeight: 100, severity: 1 })).toBeNull();
  });
});

describe('classifyVisualCue', () => {
  const impactCases: Array<[ImpactKind, SfxKind | null]> = [
    ['explosion', 'explosion'],
    ['catastrophic', 'explosion'],
    ['muzzle', 'cannon'],
    ['volley_smoke', 'cannon'],
    ['shield_hit', 'ricochet'],
    ['splash', null],
    ['charge_clash', null],
  ];

  it.each(impactCases)('maps impact %s to %s', (kind, expected) => {
    expect(classifyVisualCue(impactCue(kind))).toBe(expected);
  });

  it('maps default ricochet and blocked text labels to ricochet', () => {
    expect(classifyVisualCue(textCue('跳彈'))).toBe('ricochet');
    expect(classifyVisualCue(textCue('敵艦跳彈！'))).toBe('ricochet');
    expect(classifyVisualCue(textCue('受阻'))).toBe('ricochet');
  });

  it('returns null for unrelated floating text', () => {
    expect(classifyVisualCue(textCue('擊穿'))).toBeNull();
    expect(classifyVisualCue(textCue(''))).toBeNull();
  });

  it('honours custom labels and drops the defaults they replace', () => {
    const labels = { ricochet: 'DEFLECT', blocked: 'BLOCKED' };
    expect(classifyVisualCue(textCue('DEFLECT!'), labels)).toBe('ricochet');
    expect(classifyVisualCue(textCue('BLOCKED'), labels)).toBe('ricochet');
    expect(classifyVisualCue(textCue('跳彈'), labels)).toBeNull();
  });

  it('keeps the default for a label that is not overridden', () => {
    expect(classifyVisualCue(textCue('跳彈'), { blocked: 'BLOCKED' })).toBe('ricochet');
    expect(classifyVisualCue(textCue('受阻'), { blocked: 'BLOCKED' })).toBeNull();
  });
});

describe('SfxEngine without AudioContext', () => {
  it('starts unmuted at the default volume and clamps setVolume to 0..1', () => {
    const engine = new SfxEngine();
    expect(engine.getState()).toEqual({ volume: 0.7, muted: false });
    engine.setVolume(0.35);
    expect(engine.getState().volume).toBe(0.35);
    engine.setVolume(1.8);
    expect(engine.getState().volume).toBe(1);
    engine.setVolume(-0.4);
    expect(engine.getState().volume).toBe(0);
    engine.setVolume(0.5);
    expect(engine.getState().volume).toBe(0.5);
    engine.setVolume(Number.NaN);
    expect(engine.getState().volume).toBe(0.5);
  });

  it('tracks mute state', () => {
    const engine = new SfxEngine();
    engine.setMuted(true);
    expect(engine.getState()).toEqual({ volume: 0.7, muted: true });
    engine.setMuted(false);
    expect(engine.getState().muted).toBe(false);
  });

  it('never throws from resume/play/dispose in a Node environment', () => {
    const engine = new SfxEngine();
    expect(() => engine.resume()).not.toThrow();
    expect(() => engine.playCombatEvent({ type: 'hit_penetrate' })).not.toThrow();
    expect(() =>
      engine.playCombatEvent({ type: 'unit_destroyed', focusWeight: 40 }, { pan: -0.8, gain: 0.5 }),
    ).not.toThrow();
    expect(() => engine.playCombatEvent({ type: 'order_issued' })).not.toThrow();
    expect(() => engine.playVisualCue(impactCue('explosion'), { pan: 0.6 })).not.toThrow();
    expect(() => engine.playVisualCue(textCue('跳彈'))).not.toThrow();
    expect(() => engine.playUiClick()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
    expect(() => engine.playUiClick()).not.toThrow();
  });

  it('stays silent without throwing when muted or at zero volume', () => {
    const engine = new SfxEngine();
    engine.setMuted(true);
    expect(() => engine.playCombatEvent({ type: 'torpedo_launch' })).not.toThrow();
    expect(() => engine.playUiClick()).not.toThrow();
    engine.setMuted(false);
    engine.setVolume(0);
    expect(() => engine.playVisualCue(impactCue('muzzle'))).not.toThrow();
    expect(() => engine.resume()).not.toThrow();
  });

  it('constructs without touching AudioContext (lazy creation)', () => {
    expect((globalThis as Record<string, unknown>)['AudioContext']).toBeUndefined();
    const engine = new SfxEngine();
    expect(engine.getState().volume).toBeGreaterThan(0);
  });
});
