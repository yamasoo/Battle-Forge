import { describe, expect, it } from 'vitest';
import { buildWeaponStatus, type WeaponStatusInput } from '../src/ui/inspectInfo';
import type { FormationEntity, WeaponMount, WeaponSpec } from '../src/types';

function unit(x: number, y: number, angleRad = 0, alive = true): FormationEntity {
  return {
    alive,
    transform: { x, y, angle: angleRad, vx: 0, vy: 0, angularVelocity: 0 },
  } as unknown as FormationEntity;
}

function spec(overrides: Partial<WeaponSpec> = {}): WeaponSpec {
  return {
    id: 'gun',
    name: '試作砲',
    kind: 'shell',
    caliberLabel: '280mm',
    range: 500,
    minRange: 100,
    reloadTime: 10,
    projectileSpeed: 100,
    salvoCount: 1,
    spreadDeg: 0,
    damage: 10,
    cohesionDamage: 5,
    penetration: 10,
    splashRadius: 0,
    subsystemChance: 0,
    ammoDefault: -1,
    ...overrides,
  };
}

function mount(overrides: Partial<WeaponMount> = {}): WeaponMount {
  return { weaponId: 'gun', mountArc: 'front', cooldown: 0, ammo: -1, ...overrides };
}

function inspect(overrides: Partial<WeaponStatusInput> = {}) {
  return buildWeaponStatus({
    shooter: unit(0, 0, 0),
    mount: mount(),
    spec: spec(),
    target: unit(300, 0, Math.PI),
    ...overrides,
  });
}

describe('buildWeaponStatus', () => {
  it('reports ready when target is in arc, within range, loaded and armed', () => {
    const status = inspect();
    expect(status.blocker).toBe('ready');
    expect(status.ready).toBe(true);
    expect(status.inArc).toBe(true);
    expect(status.inRange).toBe(true);
    expect(status.distance).toBe(300);
    expect(status.effectiveRange).toBe(500);
    expect(status.reloadPct).toBe(1);
    expect(status.ammoLabel).toBe('∞');
  });

  it('returns no_target with null arc/range checks when there is no live target', () => {
    for (const target of [null, unit(300, 0, Math.PI, false)]) {
      const status = inspect({ target });
      expect(status.blocker).toBe('no_target');
      expect(status.ready).toBe(false);
      expect(status.inArc).toBeNull();
      expect(status.inRange).toBeNull();
      expect(status.distance).toBeNull();
    }
  });

  it('reports hold_fire ahead of ammo and reload blockers', () => {
    const status = inspect({ holdFire: true, mount: mount({ ammo: 0, cooldown: 5 }) });
    expect(status.blocker).toBe('hold_fire');
    expect(status.ready).toBe(false);
  });

  it('reports no_ammo ahead of reload and formats finite ammo', () => {
    const status = inspect({ mount: mount({ ammo: 0, cooldown: 5 }) });
    expect(status.blocker).toBe('no_ammo');
    expect(status.ammoLabel).toBe('0');
    expect(inspect({ mount: mount({ ammo: 7 }) }).ammoLabel).toBe('7');
  });

  it('reports reloading while cooldown is running and keeps arc/range checks', () => {
    const status = inspect({ mount: mount({ cooldown: 5 }) });
    expect(status.blocker).toBe('reloading');
    expect(status.reloadPct).toBe(0.5);
    expect(status.inArc).toBe(true);
    expect(status.inRange).toBe(true);
  });

  it('reports out_of_arc when target sits outside the mount arc', () => {
    const status = inspect({ target: unit(-300, 0, 0) });
    expect(status.blocker).toBe('out_of_arc');
    expect(status.inArc).toBe(false);
    expect(status.inRange).toBe(true);
  });

  it('reports below_min_range inside the minimum range', () => {
    const status = inspect({ target: unit(50, 0, Math.PI) });
    expect(status.blocker).toBe('below_min_range');
    expect(status.inRange).toBe(false);
    expect(status.inArc).toBe(true);
  });

  it('reports out_of_range beyond the effective range', () => {
    const status = inspect({ target: unit(600, 0, Math.PI) });
    expect(status.blocker).toBe('out_of_range');
    expect(status.inRange).toBe(false);
  });

  it('applies terrain range bonus and honours the all-round arc', () => {
    const status = inspect({
      mount: mount({ mountArc: 'all' }),
      target: unit(-600, 0, 0),
      spec: spec({ minRange: 0, range: 500 }),
      rangeBonus: 0.5,
    });
    expect(status.effectiveRange).toBe(750);
    expect(status.inArc).toBe(true);
    expect(status.blocker).toBe('ready');
  });

  it('clamps reloadPct at both ends', () => {
    expect(inspect({ mount: mount({ cooldown: 0 }) }).reloadPct).toBe(1);
    expect(inspect({ mount: mount({ cooldown: 15 }) }).reloadPct).toBe(0);
    expect(inspect({ mount: mount({ cooldown: 2.5 }) }).reloadPct).toBeCloseTo(0.75);
  });
});
