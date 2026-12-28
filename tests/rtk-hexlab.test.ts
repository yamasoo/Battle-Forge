import { describe, expect, it } from 'vitest';
import { IMPASSABLE, hexKey, parseHexKey } from '@battle-forge/hexgrid';
import { TurnEngine } from '@battle-forge/turnkit';
import { buildLabState, createLabEngine, dangerZone, destinationsFor, labRules, runEnemyPhase, targetsFrom } from '../src/rtk/hexlab/model.ts';

describe('Hex Lab demo battle', () => {
  it('starts with every unit on its own passable tile', () => {
    const { grid, engine } = createLabEngine();
    const seen = new Set<string>();
    for (const u of engine.state.units) {
      expect(grid.inBounds(parseHexKey(u.pos))).toBe(true);
      expect(grid.moveCost(parseHexKey(u.pos), u.moveType)).toBeLessThan(IMPASSABLE);
      expect(seen.has(u.pos)).toBe(false);
      seen.add(u.pos);
    }
  });

  it('player can move, undo and wait; river blocks land units', () => {
    const { grid, engine } = createLabEngine();
    const guan = engine.unit('guan_yu')!;
    const dests = destinationsFor(grid, engine.state, guan).destinations;
    expect(dests.length).toBeGreaterThan(5);
    for (const h of dests) expect(grid.terrainIdAt(h)).not.toBe('river');
    const to = hexKey(dests.find((h) => hexKey(h) !== guan.pos)!);
    expect(engine.dispatch({ kind: 'move', unitId: 'guan_yu', to }).ok).toBe(true);
    expect(engine.dispatch({ kind: 'undoMove', unitId: 'guan_yu' }).ok).toBe(true);
    expect(engine.unit('guan_yu')!.pos).toBe(guan.pos);
    expect(engine.dispatch({ kind: 'wait', unitId: 'guan_yu' }).ok).toBe(true);
  });

  it('archers cannot hit adjacent hexes', () => {
    const { grid, engine } = createLabEngine();
    const archer = engine.unit('jian_yong')!;
    const s = engine.state;
    // Put an enemy right next to the archer.
    const foe = s.units.find((u) => u.side === 'enemy')!;
    const next = parseHexKey(archer.pos);
    foe.pos = hexKey({ q: next.q + 1, r: next.r });
    expect(targetsFrom(grid, s, archer, parseHexKey(archer.pos))).not.toContain(foe);
  });

  it('danger zone is a sizeable area that does not reach the player start line', () => {
    const { grid, engine } = createLabEngine();
    const zone = dangerZone(grid, engine.state, 'player');
    expect(zone.size).toBeGreaterThan(20);
    expect(zone.has(engine.unit('zhang_fei')!.pos)).toBe(false);
  });

  it('a whole battle with the demo AI runs to an outcome and replays exactly', () => {
    const { grid, engine } = createLabEngine(194);
    let days = 0;
    while (!engine.state.outcome && days++ < 40) {
      // Player: every unit attacks something in reach, otherwise waits.
      for (const u of engine.readyUnits()) {
        const t = targetsFrom(grid, engine.state, u, parseHexKey(u.pos))[0];
        if (t) engine.dispatch({ kind: 'act', unitId: u.id, action: 'attack', target: t.id });
        else engine.dispatch({ kind: 'wait', unitId: u.id });
        if (engine.state.outcome) break;
      }
      if (engine.state.outcome) break;
      engine.dispatch({ kind: 'endPhase' });
      if (!engine.state.outcome) runEnemyPhase(grid, engine);
    }
    expect(engine.state.outcome).not.toBeNull();
    expect(engine.state.extra.messages.some((m) => m.includes('損兵'))).toBe(true);

    const again = TurnEngine.replay(buildLabState(), labRules(grid), 194, engine.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(engine.snapshot()));
  });
});
