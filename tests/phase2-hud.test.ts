import { describe, expect, it } from 'vitest';
import {
  cohesionBar,
  displayedTroopCount,
  resolveUnitStatus,
  type StatusEntity,
  type StatusRules,
} from '../src/ui/phase2Info';

const rules: StatusRules = {
  labels: {
    statusHealthy: '整齊',
    statusLight: '受損',
    statusModerate: '動搖',
    statusHeavy: '危殆',
    statusDestroyed: '潰逃',
  },
};

function unit(overrides: Partial<StatusEntity> = {}): StatusEntity {
  return {
    alive: true,
    routing: false,
    wavering: 0,
    inMelee: false,
    stats: { integrity: 100, maxIntegrity: 100 },
    ...overrides,
  };
}

describe('resolveUnitStatus', () => {
  it('shows the routing label with err style for routing or dead units', () => {
    const routed = resolveUnitStatus(unit({ routing: true, alive: false }), rules);
    expect(routed).toEqual({ text: '潰逃', className: 'bf-status-badge err' });
    const dead = resolveUnitStatus(unit({ alive: false }), rules);
    expect(dead).toEqual({ text: '潰逃', className: 'bf-status-badge err' });
  });

  it('shows the wavering countdown ahead of hp-based status', () => {
    const steady = resolveUnitStatus(
      unit({ wavering: 1.46, stats: { integrity: 10, maxIntegrity: 100 } }),
      rules,
    );
    expect(steady.text).toBe('動搖 1.5s');
    expect(steady.className).toBe('bf-status-badge warn');
    const urgent = resolveUnitStatus(unit({ wavering: 0.46 }), rules);
    expect(urgent.text).toBe('動搖 0.5s');
    expect(urgent.className).toBe('bf-status-badge err');
  });

  it('keeps the label status for routed units even when cohesion is low', () => {
    const status = resolveUnitStatus(unit({ routing: true, wavering: 0.2 }), rules);
    expect(status.text).toBe('潰逃');
  });

  it('falls back to hp tiers while steady', () => {
    expect(resolveUnitStatus(unit(), rules)).toEqual({ text: '整齊', className: 'bf-status-badge' });
    expect(resolveUnitStatus(unit({ stats: { integrity: 80, maxIntegrity: 100 } }), rules)).toEqual({
      text: '受損',
      className: 'bf-status-badge warn',
    });
    expect(resolveUnitStatus(unit({ stats: { integrity: 50, maxIntegrity: 100 } }), rules)).toEqual({
      text: '動搖',
      className: 'bf-status-badge warn',
    });
    expect(resolveUnitStatus(unit({ stats: { integrity: 20, maxIntegrity: 100 } }), rules)).toEqual({
      text: '危殆',
      className: 'bf-status-badge err',
    });
  });
});

describe('cohesionBar', () => {
  it('clamps pct into 0..100', () => {
    expect(cohesionBar(-10, 100, 20).pct).toBe(0);
    expect(cohesionBar(150, 100, 20).pct).toBe(100);
    expect(cohesionBar(50, 100, 20).pct).toBe(50);
    expect(cohesionBar(45, 90, 20).pct).toBeCloseTo(50);
  });

  it('places the tick at threshold/max*100', () => {
    expect(cohesionBar(50, 100, 20).tickPct).toBeCloseTo(20);
    expect(cohesionBar(50, 90, 20).tickPct).toBeCloseTo(22.222, 2);
    expect(cohesionBar(50, 100, 150).tickPct).toBe(100);
    expect(cohesionBar(50, 100, -5).tickPct).toBe(0);
  });

  it('picks tone thresholds at >60 ok, >35 warn, else err', () => {
    expect(cohesionBar(61, 100, 20).tone).toBe('ok');
    expect(cohesionBar(60, 100, 20).tone).toBe('warn');
    expect(cohesionBar(36, 100, 20).tone).toBe('warn');
    expect(cohesionBar(35, 100, 20).tone).toBe('err');
  });

  it('guards a zero maxCohesion', () => {
    expect(cohesionBar(10, 0, 5)).toEqual({ pct: 100, tickPct: 100, tone: 'ok' });
  });
});

describe('displayedTroopCount', () => {
  it('reports 0 once a unit routes or dies', () => {
    expect(displayedTroopCount({ alive: false, routing: true, stats: { troopCount: 380 } })).toBe(0);
    expect(displayedTroopCount({ alive: false, routing: false, stats: { troopCount: 380 } })).toBe(0);
    expect(displayedTroopCount({ alive: true, routing: false, stats: { troopCount: 380 } })).toBe(380);
    expect(displayedTroopCount({ alive: true, routing: false, stats: {} })).toBeUndefined();
  });
});
