import { describe, expect, it } from 'vitest';
import { type Command, TurnEngine, TurnRng, type TurnRules, type TurnState, type TurnUnit, trueHit2rn } from '../src/index.ts';

interface Soldier extends TurnUnit {
  troops: number;
}
interface Extra {
  log: string[];
}

/** Toy rules: positions are integers on a line, move up to 2, attack adjacent for 2RN 70% x 300 troops. */
const rules: TurnRules<Soldier, Extra> = {
  canMove: (s, u, to) => Math.abs(Number(to) - Number(u.pos)) <= 2 && !s.units.some((o) => o.alive && o.pos === to),
  canAct: (s, u, action, target) => {
    if (action !== 'attack') return false;
    const t = s.units.find((o) => o.id === target);
    return !!t && t.alive && t.side !== u.side && Math.abs(Number(t.pos) - Number(u.pos)) === 1;
  },
  applyAction: (s, u, _a, target, _d, rng) => {
    const t = s.units.find((o) => o.id === target)!;
    if (rng.chance(70)) {
      t.troops = Math.max(0, t.troops - 300);
      if (t.troops === 0) t.alive = false;
      s.extra.log.push(`${u.id} hits ${t.id}`);
    } else s.extra.log.push(`${u.id} misses ${t.id}`);
  },
  onPhaseStart: (s, side) => s.extra.log.push(`turn ${s.turn} ${side}`),
  checkOver: (s) => {
    for (const side of s.sides) {
      if (!s.units.some((u) => u.side === side && u.alive)) return { winner: s.sides.find((x) => x !== side) ?? null, reason: 'rout' };
    }
    return null;
  },
  maxTurns: 5,
  timeoutWinner: 'enemy',
};

function initial(): TurnState<Soldier, Extra> {
  return {
    turn: 1,
    sides: ['player', 'enemy'],
    activeSide: 0,
    units: [
      { id: 'liu', side: 'player', pos: '0', acted: false, alive: true, troops: 1000 },
      { id: 'guan', side: 'player', pos: '1', acted: false, alive: true, troops: 1000 },
      { id: 'hua', side: 'enemy', pos: '4', acted: false, alive: true, troops: 600 },
    ],
    pendingMove: null,
    outcome: null,
    rngState: 0,
    extra: { log: [] },
  };
}

describe('TurnRng', () => {
  it('matches the engine generator for the same seed', () => {
    const a = new TurnRng(42);
    const b = new TurnRng(42);
    for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next());
  });

  it('state can be saved and restored mid-stream', () => {
    const a = new TurnRng(7);
    a.next();
    const saved = a.getState();
    const x = [a.next(), a.next()];
    const b = new TurnRng();
    b.setState(saved);
    expect([b.next(), b.next()]).toEqual(x);
  });

  it('2RN makes high rates more reliable and low rates less', () => {
    expect(trueHit2rn(80)).toBeGreaterThan(0.8);
    expect(trueHit2rn(20)).toBeLessThan(0.2);
    expect(trueHit2rn(50)).toBeCloseTo(0.5, 1);
    const rng = new TurnRng(1);
    let hits = 0;
    for (let i = 0; i < 20000; i++) if (rng.chance2rn(80)) hits++;
    expect(hits / 20000).toBeCloseTo(trueHit2rn(80), 1);
  });
});

describe('TurnEngine', () => {
  it('moves once, can undo, then must act or wait', () => {
    const e = new TurnEngine(initial(), rules, 99);
    expect(e.dispatch({ kind: 'move', unitId: 'guan', to: '3' }).ok).toBe(true);
    expect(e.dispatch({ kind: 'move', unitId: 'guan', to: '2' })).toMatchObject({ ok: false });
    expect(e.dispatch({ kind: 'move', unitId: 'liu', to: '2' })).toMatchObject({ ok: false }); // guan must finish first
    expect(e.dispatch({ kind: 'undoMove', unitId: 'guan' }).ok).toBe(true);
    expect(e.unit('guan')!.pos).toBe('1');
    expect(e.dispatch({ kind: 'move', unitId: 'guan', to: '3' }).ok).toBe(true);
    expect(e.dispatch({ kind: 'wait', unitId: 'guan' }).ok).toBe(true);
    expect(e.dispatch({ kind: 'undoMove', unitId: 'guan' })).toMatchObject({ ok: false });
    expect(e.unit('guan')!.acted).toBe(true);
    expect(e.readyUnits().map((u) => u.id)).toEqual(['liu']);
  });

  it('rejects illegal moves, acting twice and acting for the other side', () => {
    const e = new TurnEngine(initial(), rules, 1);
    expect(e.dispatch({ kind: 'move', unitId: 'liu', to: '9' })).toMatchObject({ ok: false });
    expect(e.dispatch({ kind: 'move', unitId: 'hua', to: '3' })).toMatchObject({ ok: false });
    expect(e.dispatch({ kind: 'act', unitId: 'liu', action: 'attack', target: 'hua' })).toMatchObject({ ok: false }); // not adjacent
    expect(e.dispatch({ kind: 'wait', unitId: 'liu' }).ok).toBe(true);
    expect(e.dispatch({ kind: 'wait', unitId: 'liu' })).toMatchObject({ ok: false });
  });

  it('endPhase passes to the next side and wraps the turn counter', () => {
    const e = new TurnEngine(initial(), rules, 1);
    expect(e.activeSide).toBe('player');
    e.dispatch({ kind: 'endPhase' });
    expect(e.activeSide).toBe('enemy');
    expect(e.unit('hua')!.acted).toBe(false);
    e.dispatch({ kind: 'endPhase' });
    expect(e.activeSide).toBe('player');
    expect(e.state.turn).toBe(2);
    expect(e.unit('liu')!.acted).toBe(false);
    expect(e.state.extra.log).toEqual(['turn 1 player', 'turn 1 enemy', 'turn 2 player']);
  });

  it('times out after maxTurns with the configured winner', () => {
    const e = new TurnEngine(initial(), rules, 1);
    for (let i = 0; i < 10; i++) e.dispatch({ kind: 'endPhase' });
    expect(e.state.outcome).toEqual({ winner: 'enemy', reason: 'timeout' });
    expect(e.dispatch({ kind: 'endPhase' })).toMatchObject({ ok: false });
  });

  it('ends when one side is wiped out', () => {
    const e = new TurnEngine(initial(), rules, 3);
    e.dispatch({ kind: 'move', unitId: 'guan', to: '3' });
    e.dispatch({ kind: 'act', unitId: 'guan', action: 'attack', target: 'hua' });
    e.dispatch({ kind: 'move', unitId: 'liu', to: '2' });
    e.dispatch({ kind: 'wait', unitId: 'liu' });
    let guard = 0;
    while (!e.state.outcome && guard++ < 40) {
      e.dispatch({ kind: 'endPhase' });
      if (e.activeSide === 'player' && !e.state.outcome) {
        e.dispatch({ kind: 'act', unitId: 'guan', action: 'attack', target: 'hua' });
      }
    }
    expect(e.state.outcome?.winner === 'player' || e.state.outcome?.reason === 'timeout').toBe(true);
  });

  it('replaying the log from the same seed gives an identical state', () => {
    const play = (seed: number) => {
      const e = new TurnEngine(initial(), rules, seed);
      const cmds: Command[] = [
        { kind: 'move', unitId: 'guan', to: '3' },
        { kind: 'act', unitId: 'guan', action: 'attack', target: 'hua' },
        { kind: 'move', unitId: 'liu', to: '2' },
        { kind: 'undoMove', unitId: 'liu' },
        { kind: 'wait', unitId: 'liu' },
        { kind: 'endPhase' },
        { kind: 'endPhase' },
        { kind: 'act', unitId: 'guan', action: 'attack', target: 'hua' },
      ];
      for (const c of cmds) e.dispatch(c);
      return e;
    };
    const a = play(2026);
    const b = TurnEngine.replay(initial(), rules, 2026, a.log);
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(JSON.stringify(b.snapshot())).toBe(JSON.stringify(a.snapshot()));
  });

  it('does not mutate the initial state passed in', () => {
    const init = initial();
    const e = new TurnEngine(init, rules, 5);
    e.dispatch({ kind: 'move', unitId: 'guan', to: '3' });
    expect(init.units[1].pos).toBe('1');
  });

  it('replay throws on an invalid log', () => {
    expect(() => TurnEngine.replay(initial(), rules, 1, [{ kind: 'wait', unitId: 'nobody' }])).toThrow(/replay failed/);
  });
});
