import { describe, expect, it } from 'vitest';
import { resolveMapClick } from '../src/app/mapClick';
import { getDataPack } from '../src/data';
import { cloneDataPack } from '../src/engine/forgeStore';
import { BattleSimulation } from '../src/engine/simulation';

describe('Deployment phase', () => {
  it('freezes time, events and firing until the battle starts', () => {
    const sim = new BattleSimulation(cloneDataPack(getDataPack('naval')), 0, 11);
    sim.beginDeployment();
    expect(sim.phase).toBe('deployment');
    expect(sim.paused).toBe(true);

    expect(sim.advanceRealTime(2)).toBe(0);
    expect(sim.advanceRealTime(0.1)).toBe(0);
    sim.step(1 / 30);
    expect(sim.time).toBe(0);
    expect(sim.projectiles).toHaveLength(0);
    expect(sim.getRecentEvents(160)).toHaveLength(0);

    // Planning commands still work while time is frozen
    const blue = sim.entities.find((e) => e.faction === 'blue')!;
    sim.setWaypointOrder(blue.id, { x: 1234, y: 5678 }, false);
    expect(blue.orders.waypoints).toEqual([{ x: 1234, y: 5678 }]);

    sim.startBattle();
    expect(sim.phase).toBe('battle');
    expect(sim.paused).toBe(false);
    expect(sim.advanceRealTime(0.1)).toBeGreaterThan(0);
    expect(sim.time).toBeGreaterThan(0);
  });

  it('marks the battle ended once an outcome is decided', () => {
    const sim = new BattleSimulation(
      cloneDataPack(getDataPack('naval')),
      {
        id: 'duel',
        name: 'duel',
        description: '',
        domain: 'naval',
        terrain: [],
        units: [
          { id: 'b', name: 'b', faction: 'blue', templateId: 'bb', divisionId: 'db', divisionName: 'blue', x: 5000, y: 5000, angleDeg: 0 },
          { id: 'r', name: 'r', faction: 'red', templateId: 'dd', divisionId: 'dr', divisionName: 'red', x: 35000, y: 35000, angleDeg: 180 },
        ],
      },
      7,
    );
    for (const e of sim.entities) {
      e.orders.mode = 'manual';
      e.orders.holdFire = true;
    }
    sim.beginDeployment();
    sim.startBattle();
    sim.getEntity('r')!.stats.integrity = 0;
    sim.step();

    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.phase).toBe('ended');
    expect(sim.advanceRealTime(0.1)).toBe(0);
  });
});

describe('Map click resolution with append-waypoint mode', () => {
  const base = { appendMode: true, shiftKey: false, selectedId: 'b1' };

  it('selects a friendly unit even while append mode is on', () => {
    expect(resolveMapClick({ ...base, clicked: { id: 'b2', faction: 'blue' } })).toEqual({
      type: 'select',
      entityId: 'b2',
    });
  });

  it('never turns an enemy click into a waypoint', () => {
    expect(resolveMapClick({ ...base, clicked: { id: 'r1', faction: 'red' } })).toEqual({
      type: 'target',
      entityId: 'r1',
    });
    expect(resolveMapClick({ ...base, selectedId: null, clicked: { id: 'r1', faction: 'red' } })).toEqual({
      type: 'none',
    });
  });

  it('appends a waypoint only for an empty click with a selection', () => {
    expect(resolveMapClick({ ...base, clicked: null })).toEqual({ type: 'waypoint', append: true });
    expect(resolveMapClick({ ...base, appendMode: false, clicked: null })).toEqual({
      type: 'waypoint',
      append: false,
    });
    expect(resolveMapClick({ ...base, appendMode: false, shiftKey: true, clicked: null })).toEqual({
      type: 'waypoint',
      append: true,
    });
    expect(resolveMapClick({ ...base, selectedId: null, clicked: null })).toEqual({ type: 'none' });
  });
});
