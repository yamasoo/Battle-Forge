import { describe, expect, it } from 'vitest';
import { HexGrid, IMPASSABLE, hexKey, movementRange, parseHexKey } from '@battle-forge/hexgrid';
import { costOverrideFor, createFieldBattle, isActive, runAiPhase, unitTypeOf } from '@battle-forge/rtk-rules';
import { TurnEngine } from '@battle-forge/turnkit';
import { LAB_DATA, LAB_SCENARIOS, SIEGE_SCENARIO } from '../src/rtk/hexlab/scenarios.ts';

describe('Hex Lab demo scenarios', () => {
  for (const sc of LAB_SCENARIOS) {
    it(`${sc.name}: every unit starts on its own passable tile with a known officer`, () => {
      const b = createFieldBattle(sc, LAB_DATA);
      const seen = new Set<string>();
      for (const u of b.engine.state.units) {
        const h = parseHexKey(u.pos);
        expect(b.ctx.grid.moveCost(h, unitTypeOf(b.ctx, u).moveType)).toBeLessThan(IMPASSABLE);
        expect(seen.has(u.pos)).toBe(false);
        seen.add(u.pos);
      }
      expect(b.engine.state.units.filter((u) => u.commander).length).toBe(2);
    });

    it(`${sc.name}: AI vs AI reaches an outcome within 30 days and replays exactly`, () => {
      const b = createFieldBattle(sc, LAB_DATA);
      let guard = 0;
      while (!b.engine.state.outcome && guard++ < 70) runAiPhase(b.ctx, b.engine);
      expect(b.engine.state.outcome).not.toBeNull();
      expect(b.engine.state.turn).toBeLessThanOrEqual(31);
      for (const u of b.engine.state.units) if (!isActive(u)) expect(['captured', 'fled', 'retreated']).toContain(u.fate);
      const again = TurnEngine.replay(b.initial, b.rules, b.seed, b.engine.log);
      expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(b.engine.snapshot()));
    });
  }

  it('siege map: the castle and the gate are where the scenario says', () => {
    const grid = new HexGrid(SIEGE_SCENARIO.map, LAB_DATA.terrains);
    const b = createFieldBattle(SIEGE_SCENARIO, LAB_DATA);
    expect(grid.terrainIdAt(parseHexKey(b.engine.state.extra.castleKey!))).toBe('castle');
    const gateKey = Object.keys(b.engine.state.extra.gates)[0];
    expect(grid.terrainIdAt(parseHexKey(gateKey))).toBe('gate');
    // With the gate shut, no land unit can reach the castle from outside, however far it walks.
    const s = b.engine.state;
    const outside = parseHexKey(s.units.find((u) => u.id === 'liu_bei')!.pos);
    for (const moveType of ['foot', 'cavalry', 'archer']) {
      const shut = movementRange({ grid, origin: outside, move: 999, moveType, occupantAt: () => null, zoc: false, costOverride: costOverrideFor(s) });
      expect(shut.costs.has(s.extra.castleKey!)).toBe(false);
    }
    s.extra.gates[gateKey] = 0;
    const open = movementRange({ grid, origin: outside, move: 999, moveType: 'foot', occupantAt: () => null, zoc: false, costOverride: costOverrideFor(s) });
    expect(open.costs.has(s.extra.castleKey!)).toBe(true);
    expect(open.pathTo(parseHexKey(s.extra.castleKey!))!.map(hexKey)).toContain(gateKey);
  });
});
