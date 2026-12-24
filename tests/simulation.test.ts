import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { BattleSimulation } from '../src/engine/simulation';
import { getHitArc } from '../src/engine/math';
import { getTerrainModifiersAt } from '../src/engine/terrain';

describe('Battle-Forge Headless Simulation Engine', () => {
  it('calculates Front / Flank / Rear hit arcs accurately', () => {
    const defender = { x: 0, y: 0 };
    const facingEast = 0;

    expect(getHitArc(defender, facingEast, { x: 100, y: 0 })).toBe('front');
    expect(getHitArc(defender, facingEast, { x: 0, y: 100 })).toBe('flank');
    expect(getHitArc(defender, facingEast, { x: 0, y: -100 })).toBe('flank');
    expect(getHitArc(defender, facingEast, { x: -100, y: 0 })).toBe('rear');
  });

  it('interpolates land formation geometry and sets isDisordered during transition', () => {
    const landPack = getDataPack('land');
    const sim = new BattleSimulation(landPack, 0, 42);
    const inf = sim.getEntity('l_b_inf1')!;
    for (const e of sim.entities) e.orders.holdFire = true; // nobody gets shot mid-drill
    expect(inf.stance.currentId).toBe('line');
    const lineWidth = inf.geometry.currentWidth;

    sim.setStanceOrder(inf.id, 'square');
    expect(inf.stance.isDisordered).toBe(true);
    expect(inf.stance.targetId).toBe('square');

    // Step halfway through transition
    for (let i = 0; i < 60; i++) sim.step(1 / 30);
    expect(inf.stance.isDisordered).toBe(true);
    expect(inf.geometry.currentWidth).toBeLessThan(lineWidth);

    // Finish transition
    for (let i = 0; i < 150; i++) sim.step(1 / 30);
    expect(inf.stance.isDisordered).toBe(false);
    expect(inf.stance.currentId).toBe('square');
  });

  it('evaluates land terrain patches (hill, forest, river)', () => {
    const landPack = getDataPack('land');
    const terrain = landPack.scenarios[0].terrain;

    const hill = getTerrainModifiersAt(landPack.rules, terrain, 1400, 1380);
    expect(hill.kind).toBe('hill');
    expect(hill.modifiers.rangeBonus).toBeGreaterThan(0);

    const forest = getTerrainModifiersAt(landPack.rules, terrain, 860, 1400);
    expect(forest.kind).toBe('forest');
    expect(forest.modifiers.cavalryPenalty).toBeGreaterThan(0);

    const river = getTerrainModifiersAt(landPack.rules, terrain, 2060, 1400);
    expect(river.kind).toBe('river');
    expect(river.modifiers.cohesionDrain).toBeGreaterThan(0);
  });

  it('runs naval fleet battle and emits combat events with focusWeight', () => {
    const navalPack = getDataPack('naval');
    const sim = new BattleSimulation(navalPack, 0, 2026);
    expect(sim.getCounts().blueAlive).toBe(8);
    expect(sim.getCounts().redAlive).toBe(8);

    // Advance 90 seconds of battle at 1/30s timestep
    for (let i = 0; i < 2700; i++) {
      sim.step(1 / 30);
    }

    const events = sim.getRecentEvents(30);
    expect(events.length).toBeGreaterThan(0);
    const highFocus = events.some((e) => e.focusWeight >= 45);
    expect(highFocus).toBe(true);
  });

  it('supports Newtonian inertia in space domain and speed multipliers', () => {
    const spacePack = getDataPack('space');
    const sim = new BattleSimulation(spacePack, 0, 99);
    const ship = sim.getEntity('s_b1')!;
    expect(ship.physics.dragMode).toBe('newtonian');

    sim.speed = 5;
    const steps = sim.advanceRealTime(0.05);
    expect(steps).toBeGreaterThanOrEqual(7);
    expect(Math.hypot(ship.transform.vx, ship.transform.vy)).toBeGreaterThan(0);
  });
});
