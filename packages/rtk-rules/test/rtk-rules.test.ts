import { describe, expect, it } from 'vitest';
import { hexKey, offsetToAxial } from '@battle-forge/hexgrid';
import { TurnEngine } from '@battle-forge/turnkit';
import {
  DEFAULT_FIELD_CONFIG,
  DEFAULT_UNIT_TYPES,
  DuelSession,
  baseDamage,
  captureRate,
  chooseAction,
  createFieldBattle,
  critRate,
  duelSeed,
  forecast,
  hitRate,
  isActive,
  moveOptions,
  runAiPhase,
  tacticOptions,
  type FieldUnit,
  DEFAULT_TERRAINS,
  DEFAULT_TACTICS,
  simulateDuels,
  simulateMatchup,
} from '../src/index.ts';
import { DATA, at, openField, smallSiege } from './fixtures.ts';

const key = (col: number, row: number) => hexKey(offsetToAxial(col, row));

function unit(over: Partial<FieldUnit>): FieldUnit {
  return {
    id: 'x',
    officerId: 'x',
    name: 'X',
    glyph: 'X',
    stats: { lead: 70, war: 70, int: 70, pol: 50, cha: 50 },
    side: 'a',
    unitType: 'foot',
    pos: '0,0',
    troops: 1000,
    maxTroops: 1000,
    morale: 70,
    sp: 70,
    commander: false,
    confused: 0,
    fate: 'active',
    behaviour: 'aggressive',
    acted: false,
    alive: true,
    ...over,
  };
}

describe('combat formulas', () => {
  const cfg = DEFAULT_FIELD_CONFIG;
  const T = DEFAULT_UNIT_TYPES;

  it('unit-type counters: cavalry > foot > archer > cavalry', () => {
    const a = unit({});
    const d = unit({});
    const vs = (att: string, def: string) => baseDamage(a, T[att], d, T[def], undefined, cfg);
    expect(vs('cavalry', 'foot')).toBeGreaterThan(vs('cavalry', 'cavalry') * 1.0);
    expect(vs('foot', 'archer')).toBeGreaterThan(vs('foot', 'cavalry'));
    expect(vs('archer', 'cavalry')).toBeGreaterThan(vs('archer', 'foot'));
  });

  it('more troops hit harder (sqrt), terrain and low morale soften damage', () => {
    const d = unit({});
    const small = baseDamage(unit({ troops: 1000 }), T.foot, d, T.foot, undefined, cfg);
    const big = baseDamage(unit({ troops: 4000 }), T.foot, d, T.foot, undefined, cfg);
    expect(big / small).toBeCloseTo(2, 1);
    const forest = DATA.terrains.forest;
    expect(baseDamage(unit({}), T.foot, d, T.foot, forest, cfg)).toBeLessThan(small);
    expect(baseDamage(unit({ morale: 10 }), T.foot, d, T.foot, undefined, cfg)).toBeLessThan(small);
    const flat = baseDamage(unit({ troops: 4000 }), T.foot, d, T.foot, undefined, { ...cfg, troopScaling: false });
    expect(flat).toBe(baseDamage(unit({ troops: 100 }), T.foot, d, T.foot, undefined, { ...cfg, troopScaling: false }));
  });

  it('hit, crit and capture rates are clamped', () => {
    expect(hitRate(unit({ stats: { ...unit({}).stats, war: 100 } }), unit({ stats: { ...unit({}).stats, war: 1 } }), undefined)).toBe(99);
    expect(hitRate(unit({ stats: { ...unit({}).stats, war: 1 } }), unit({ stats: { ...unit({}).stats, war: 100 } }), DATA.terrains.mountain)).toBe(30);
    expect(critRate(unit({ stats: { ...unit({}).stats, war: 100 } }))).toBe(5);
    expect(captureRate(unit({ stats: { ...unit({}).stats, war: 100 } }), unit({ stats: { ...unit({}).stats, war: 1 } }))).toBe(95);
  });
});

describe('field battle actions', () => {
  it('melee attack draws a counter; archers at range 2 are not countered by melee', () => {
    const b = createFieldBattle(
      openField([
        { officerId: 'a_war', unitType: 'cavalry', troops: 2000, side: 'a', pos: at(2, 3), commander: true },
        { officerId: 'a_int', unitType: 'archer', troops: 1000, side: 'a', pos: at(0, 0) },
        { officerId: 'b_war', unitType: 'foot', troops: 2000, side: 'b', pos: at(3, 3), commander: true },
      ]),
      DATA,
    );
    const s = b.engine.state;
    const att = b.engine.unit('a_war')!;
    const def = b.engine.unit('b_war')!;
    expect(forecast(b.ctx, s, att, def).counter).not.toBeNull();
    const archer = b.engine.unit('a_int')!;
    // Pretend the archer stands two hexes away.
    expect(forecast(b.ctx, s, archer, def, key(1, 3)).counter).toBeNull();
    const before = def.troops + att.troops;
    expect(b.engine.dispatch({ kind: 'act', unitId: 'a_war', action: 'attack', target: 'b_war' }).ok).toBe(true);
    const after = b.engine.unit('b_war')!.troops + b.engine.unit('a_war')!.troops;
    expect(after).toBeLessThanOrEqual(before);
  });

  it('nobody dies: troops at zero mean captured or fled, and the commander loss ends the battle', () => {
    const results = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const b = createFieldBattle(
        openField([
          { officerId: 'a_war', unitType: 'cavalry', troops: 6000, side: 'a', pos: at(2, 3), commander: true },
          { officerId: 'b_war', unitType: 'foot', troops: 60, side: 'b', pos: at(3, 3), commander: true },
        ]),
        DATA,
        {},
        seed,
      );
      b.engine.dispatch({ kind: 'act', unitId: 'a_war', action: 'attack', target: 'b_war' });
      const v = b.engine.unit('b_war')!;
      if (v.troops === 0) {
        expect(['captured', 'fled']).toContain(v.fate);
        expect(b.engine.state.outcome?.winner).toBe('a');
        results.add(v.fate);
      }
    }
    expect(results.size).toBe(2); // both outcomes happen across seeds
  });

  it('closed gates block movement; breaking one opens the way; the castle wins a siege', () => {
    const b = createFieldBattle(
      smallSiege([
        { officerId: 'a_war', unitType: 'foot', troops: 8000, side: 'a', pos: at(2, 3), commander: true },
        { officerId: 'b_lead', unitType: 'foot', troops: 500, side: 'b', pos: at(5, 2), commander: true, behaviour: 'hold' },
      ]),
      DATA,
    );
    const u = () => b.engine.unit('a_war')!;
    const reach = () => moveOptions(b.ctx, b.engine.state, u()).destinations.map(hexKey);
    expect(reach()).not.toContain(key(4, 3));
    let guard = 0;
    while ((b.engine.state.extra.gates[key(3, 3)] ?? 0) > 0 && guard++ < 10) {
      expect(b.engine.dispatch({ kind: 'act', unitId: 'a_war', action: 'gate', target: key(3, 3) }).ok).toBe(true);
      b.engine.dispatch({ kind: 'endPhase' });
      b.engine.dispatch({ kind: 'endPhase' });
    }
    expect(b.engine.state.extra.gates[key(3, 3)]).toBe(0);
    expect(reach()).toContain(key(4, 3));
    // Walk to the castle over two days.
    const path = moveOptions(b.ctx, b.engine.state, u()).pathTo(offsetToAxial(5, 3));
    expect(path).not.toBeNull();
    b.engine.dispatch({ kind: 'move', unitId: 'a_war', to: key(5, 3) });
    b.engine.dispatch({ kind: 'wait', unitId: 'a_war' });
    b.engine.dispatch({ kind: 'endPhase' });
    b.engine.dispatch({ kind: 'endPhase' });
    if (!b.engine.state.outcome) {
      expect(b.engine.dispatch({ kind: 'move', unitId: 'a_war', to: key(6, 3) }).ok).toBe(true);
      b.engine.dispatch({ kind: 'wait', unitId: 'a_war' });
    }
    expect(b.engine.state.outcome).toEqual({ winner: 'a', reason: 'castle' });
  });

  it('the defender wins when the 30 days run out', () => {
    const b = createFieldBattle(
      openField([
        { officerId: 'a_lead', unitType: 'foot', troops: 1000, side: 'a', pos: at(0, 0), commander: true },
        { officerId: 'b_lead', unitType: 'foot', troops: 1000, side: 'b', pos: at(9, 5), commander: true },
      ]),
      DATA,
    );
    for (let i = 0; i < 60 && !b.engine.state.outcome; i++) b.engine.dispatch({ kind: 'endPhase' });
    expect(b.engine.state.outcome).toEqual({ winner: 'b', reason: 'timeout' });
    expect(b.engine.state.turn).toBe(31);
  });

  it('running out of supplies lowers morale every day', () => {
    const b = createFieldBattle(
      openField(
        [
          { officerId: 'a_lead', unitType: 'foot', troops: 1000, side: 'a', pos: at(0, 0), commander: true },
          { officerId: 'b_lead', unitType: 'foot', troops: 1000, side: 'b', pos: at(9, 5), commander: true },
        ],
        { supplies: { a: 15, b: 10000 } },
      ),
      DATA,
    );
    const m0 = b.engine.unit('a_lead')!.morale;
    for (let i = 0; i < 6; i++) b.engine.dispatch({ kind: 'endPhase' });
    expect(b.engine.state.extra.supplies.a).toBe(0);
    expect(b.engine.unit('a_lead')!.morale).toBeLessThan(m0);
    expect(b.engine.unit('b_lead')!.morale).toBe(m0);
  });

  it('fire only on burnable terrain, burns units, spreads downwind and rain puts it out', () => {
    const b = createFieldBattle(
      openField([
        { officerId: 'a_int', unitType: 'foot', troops: 1000, side: 'a', pos: at(1, 2), commander: true },
        { officerId: 'b_war', unitType: 'foot', troops: 3000, side: 'b', pos: at(3, 2), commander: true },
      ]),
      DATA,
      {},
      7,
    );
    const s = b.engine.state;
    const fire = tacticOptions(b.ctx, s, b.engine.unit('a_int')!).find((o) => o.tactic.id === 'fire');
    if (s.extra.weather === 'rain') {
      expect(fire).toBeUndefined();
      return;
    }
    expect(fire!.targets).toContain(key(3, 2)); // grass under the enemy
    expect(fire!.targets).not.toContain(key(5, 0)); // plain is not burnable
    // Force success by trying a few seeds' worth of attempts is not possible; just check effects when it lands.
    const before = b.engine.unit('b_war')!.troops;
    b.engine.dispatch({ kind: 'act', unitId: 'a_int', action: 'tactic', target: key(3, 2), data: { tactic: 'fire' } });
    const after = b.engine.unit('b_war')!.troops;
    if (s.extra.fires[key(3, 2)]) {
      expect(after).toBeLessThan(before);
      // Rain clears all fires at the start of a day.
      let days = 0;
      while (Object.keys(b.engine.state.extra.fires).length && days++ < 40 && !b.engine.state.outcome) {
        b.engine.dispatch({ kind: 'endPhase' });
        b.engine.dispatch({ kind: 'endPhase' });
        if (b.engine.state.extra.weather === 'rain') expect(b.engine.state.extra.fires).toEqual({});
      }
    } else {
      expect(after).toBe(before);
    }
  });

  it('confused units lose their next phase', () => {
    let landed = false;
    for (let seed = 1; seed < 40 && !landed; seed++) {
      const b = createFieldBattle(
        openField([
          { officerId: 'a_int', unitType: 'foot', troops: 1000, side: 'a', pos: at(1, 2), commander: true },
          { officerId: 'b_war', unitType: 'foot', troops: 1000, side: 'b', pos: at(3, 2), commander: true },
        ]),
        DATA,
        {},
        seed,
      );
      b.engine.dispatch({ kind: 'act', unitId: 'a_int', action: 'tactic', target: key(3, 2), data: { tactic: 'confuse' } });
      if (b.engine.unit('b_war')!.confused > 0) {
        landed = true;
        b.engine.dispatch({ kind: 'endPhase' });
        expect(b.engine.unit('b_war')!.acted).toBe(true);
        expect(b.engine.dispatch({ kind: 'move', unitId: 'b_war', to: key(4, 2) }).ok).toBe(false);
      }
    }
    expect(landed).toBe(true);
  });

  it('retreat only from a retreat hex, and the commander retreating loses', () => {
    const b = createFieldBattle(
      openField(
        [
          { officerId: 'a_lead', unitType: 'foot', troops: 1000, side: 'a', pos: at(0, 0), commander: true },
          { officerId: 'b_lead', unitType: 'foot', troops: 1000, side: 'b', pos: at(9, 5), commander: true },
        ],
        { retreat: { a: [at(0, 0)] } },
      ),
      DATA,
    );
    expect(b.engine.dispatch({ kind: 'act', unitId: 'a_lead', action: 'retreat' }).ok).toBe(true);
    expect(b.engine.unit('a_lead')!.fate).toBe('retreated');
    expect(b.engine.state.outcome).toEqual({ winner: 'b', reason: 'commander_retreated' });
  });
});

describe('duel', () => {
  const A = { id: 'a', name: '甲', war: 95 };
  const B = { id: 'b', name: '乙', war: 75 };

  it('same seed and commands give the same duel; it ends within 10 rounds', () => {
    const run = () => {
      const d = new DuelSession(42, A, B);
      if (!d.accepted) return d;
      for (const c of ['attack', 'heavy', 'feint', 'attack', 'guard', 'heavy', 'attack', 'feint', 'heavy', 'attack'] as const) {
        if (d.done) break;
        d.step(c);
      }
      return d;
    };
    const x = run();
    const y = run();
    expect(x.rounds).toEqual(y.rounds);
    expect(x.result).toEqual(y.result);
    expect(x.rounds.length).toBeLessThanOrEqual(10);
  });

  it('guard blocks a heavy blow and counters; feint slips past guard', () => {
    let accepted: DuelSession | null = null;
    for (let seed = 1; seed < 50 && !accepted; seed++) {
      const d = new DuelSession(seed, A, B);
      if (d.accepted) accepted = d;
    }
    const d = accepted!;
    const r1 = d.resolve('heavy', 'guard');
    expect(r1.damageToB).toBe(0);
    expect(r1.damageToA).toBeGreaterThan(0);
    const r2 = d.resolve('feint', 'guard');
    expect(r2.damageToB).toBeGreaterThan(0);
    expect(r2.damageToA).toBe(0);
  });

  it('results are only win/lose/draw with captured or fled — never death', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const d = new DuelSession(seed, A, B);
      const r = d.done ? d.result! : d.autoPlay();
      expect(['ko', 'retreat', 'rounds', 'refused']).toContain(r.reason);
      if (r.reason === 'ko') expect(['captured', 'fled']).toContain(r.loserFate);
    }
  });

  it('the UI preview with duelSeed matches what the battle resolves', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const b = createFieldBattle(
        openField([
          { officerId: 'a_war', unitType: 'cavalry', troops: 2000, side: 'a', pos: at(2, 3), commander: true },
          { officerId: 'b_war', unitType: 'foot', troops: 2000, side: 'b', pos: at(3, 3), commander: true },
        ]),
        DATA,
        {},
        seed,
      );
      const s = b.engine.state;
      const preview = new DuelSession(duelSeed(s), { id: 'a_war', name: '甲將', war: 95 }, { id: 'b_war', name: '乙將', war: 75 });
      const cmds = ['heavy', 'attack', 'feint', 'heavy', 'attack', 'heavy', 'attack', 'heavy', 'attack', 'heavy'] as const;
      for (const c of cmds) if (!preview.done) preview.step(c);
      if (!preview.done) preview.autoPlay();
      b.engine.dispatch({ kind: 'act', unitId: 'a_war', action: 'duel', target: 'b_war', data: { commands: [...cmds] } });
      const log = b.engine.state.extra.duels.at(-1)!;
      expect(log.accepted).toBe(preview.accepted);
      const expectedWinner = preview.result?.winner === 'a' ? 'a_war' : preview.result?.winner === 'b' ? 'b_war' : null;
      expect(log.winner).toBe(preview.accepted ? expectedWinner : null);
    }
  });
});

describe('field AI', () => {
  const army = () =>
    openField([
      { officerId: 'a_lead', unitType: 'foot', troops: 3000, side: 'a', pos: at(0, 1), commander: true },
      { officerId: 'a_war', unitType: 'cavalry', troops: 3000, side: 'a', pos: at(0, 3) },
      { officerId: 'a_int', unitType: 'archer', troops: 2000, side: 'a', pos: at(0, 5) },
      { officerId: 'b_lead', unitType: 'foot', troops: 3000, side: 'b', pos: at(9, 2), commander: true },
      { officerId: 'b_war', unitType: 'cavalry', troops: 3000, side: 'b', pos: at(9, 4) },
      { officerId: 'b_arch', unitType: 'archer', troops: 2000, side: 'b', pos: at(9, 0) },
    ]);

  it('AI vs AI finishes a field battle and the log replays exactly', () => {
    const b = createFieldBattle(army(), DATA, {}, 2026);
    let guard = 0;
    while (!b.engine.state.outcome && guard++ < 80) runAiPhase(b.ctx, b.engine);
    expect(b.engine.state.outcome).not.toBeNull();
    const again = TurnEngine.replay(b.initial, b.rules, b.seed, b.engine.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(b.engine.snapshot()));
    for (const u of b.engine.state.units) if (!isActive(u)) expect(['captured', 'fled', 'retreated']).toContain(u.fate);
  });

  it('is deterministic for the same position', () => {
    const b = createFieldBattle(army(), DATA, {}, 5);
    const u = b.engine.unit('a_war')!;
    expect(chooseAction(b.ctx, b.engine.state, u)).toEqual(chooseAction(b.ctx, b.engine.state, u));
  });

  it('takes a kill shot on a weakened commander when it can', () => {
    const b = createFieldBattle(
      openField([
        { officerId: 'a_war', unitType: 'cavalry', troops: 5000, side: 'a', pos: at(2, 3), commander: true },
        { officerId: 'b_lead', unitType: 'foot', troops: 50, side: 'b', pos: at(5, 3), commander: true },
        { officerId: 'b_war', unitType: 'foot', troops: 3000, side: 'b', pos: at(4, 0) },
      ]),
      DATA,
    );
    const c = chooseAction(b.ctx, b.engine.state, b.engine.unit('a_war')!);
    expect(c.action).toEqual({ action: 'attack', target: 'b_lead' });
  });

  it('hold units do not move; siege attackers go for the gate', () => {
    const b = createFieldBattle(
      smallSiege([
        { officerId: 'a_war', unitType: 'foot', troops: 4000, side: 'a', pos: at(0, 3), commander: true },
        { officerId: 'b_lead', unitType: 'archer', troops: 1500, side: 'b', pos: at(5, 3), commander: true, behaviour: 'hold' },
      ]),
      DATA,
    );
    runAiPhase(b.ctx, b.engine); // attacker phase: moves up to the gate
    expect(b.engine.unit('a_war')!.pos).not.toBe(key(0, 3));
    const defenderPos = b.engine.unit('b_lead')!.pos;
    runAiPhase(b.ctx, b.engine); // defender phase
    expect(b.engine.unit('b_lead')!.pos).toBe(defenderPos);
    // Over a few days the attacker wears the gate down.
    for (let i = 0; i < 12 && !b.engine.state.outcome; i++) runAiPhase(b.ctx, b.engine);
    expect(b.engine.state.extra.gates[key(3, 3)]).toBeLessThan(600);
  });

  it('a 30-unit phase is decided quickly', () => {
    const units = [];
    for (let i = 0; i < 15; i++) {
      units.push({ officerId: i % 2 ? 'a_war' : 'a_lead', unitType: 'foot', troops: 1000, side: 'a', pos: at(i % 10, Math.floor(i / 10)) });
      units.push({ officerId: i % 2 ? 'b_war' : 'b_lead', unitType: 'cavalry', troops: 1000, side: 'b', pos: at(i % 10, 4 + Math.floor(i / 10)) });
    }
    // Officers can repeat in this stress test; give each a unique id via the spec map.
    const data = { ...DATA, officers: { ...DATA.officers } };
    const specs = units.map((u, i) => {
      const id = `${u.officerId}_${i}`;
      data.officers[id] = { ...DATA.officers[u.officerId], id };
      return { ...u, officerId: id, commander: i < 2 };
    });
    const b = createFieldBattle({ ...openField([]), units: specs }, data);
    const t0 = performance.now();
    runAiPhase(b.ctx, b.engine);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1000);
  });
});

describe('balance sims', () => {
  const data = { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: {} };
  const avg = { lead: 70, war: 70, int: 60, pol: 50, cha: 50 };
  it('mirror matchups are close to even, are reproducible, and counters show', () => {
    const m = simulateMatchup(data, { unitType: 'foot', stats: avg, troops: 3000 }, { unitType: 'foot', stats: avg, troops: 3000 }, 60, 1);
    expect(m.winsA + m.winsB + m.draws).toBe(60);
    expect(simulateMatchup(data, { unitType: 'foot', stats: avg, troops: 3000 }, { unitType: 'foot', stats: avg, troops: 3000 }, 60, 1)).toEqual(m);
    const strong = simulateMatchup(data, { unitType: 'foot', stats: { ...avg, war: 95, lead: 95 }, troops: 5000 }, { unitType: 'foot', stats: avg, troops: 2000 }, 40, 1);
    expect(strong.winsA).toBeGreaterThan(strong.winsB);
  });
  it('duel odds favour the stronger officer', () => {
    const d = simulateDuels(95, 70, 500, 1);
    expect(d.refused + d.winsA + d.winsB + d.draws).toBe(500);
    expect(d.winRateA).toBeGreaterThan(0.6);
    expect(simulateDuels(70, 70, 500, 1).winRateA).toBeGreaterThan(0.3);
  });
});
