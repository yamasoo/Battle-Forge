import { describe, expect, it } from 'vitest';
import { buildLoghAlliancePack } from '../src/data/loghAlliance';
import { fleetSlots, visibleShipCount } from '../src/render/skins/fleetLayout';

describe('fleet swarm layout', () => {
  const stances = Object.keys(buildLoghAlliancePack().formations);

  it('gives every LoGH formation its own layout that stays inside the unit footprint', () => {
    const shapes = new Set<string>();
    for (const id of stances) {
      const slots = fleetSlots(id);
      expect(slots.length).toBeGreaterThanOrEqual(35);
      expect(slots.length).toBeLessThanOrEqual(50);
      for (const s of slots) {
        expect(Math.abs(s.x), id).toBeLessThanOrEqual(0.5);
        expect(Math.abs(s.y), id).toBeLessThanOrEqual(0.5);
      }
      shapes.add(JSON.stringify(slots));
    }
    expect(shapes.size).toBe(stances.length);
  });

  it('falls back to a block for unknown stances', () => {
    expect(fleetSlots('no_such_stance')).toEqual(fleetSlots('square_line'));
  });

  it('thins the fleet with losses but never to nothing', () => {
    expect(visibleShipCount(42, 100, 100)).toBe(42);
    expect(visibleShipCount(42, 50, 100)).toBe(21);
    expect(visibleShipCount(42, 0, 100)).toBe(1);
    expect(visibleShipCount(42, 1, 0)).toBe(42);
  });
});
