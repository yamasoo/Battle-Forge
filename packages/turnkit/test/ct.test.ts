import { describe, expect, it } from 'vitest';
import { type TurnRules, type TurnState, type TurnUnit, TurnEngine } from '../src/index.ts';

type U = TurnUnit & { speed: number };
const unit = (id: string, side: string, speed: number): U => ({ id, side, pos: `${id}`, acted: false, alive: true, speed });

function make(units: U[], extra: Partial<TurnRules<U, unknown>> = {}) {
  const starts: string[] = [];
  const rules: TurnRules<U, unknown> = {
    canMove: () => true,
    canAct: () => true,
    applyAction: () => {},
    onPhaseStart: (_s, side) => starts.push(side),
    ctSpeed: (_s, u) => u.speed,
    ctTicksPerTurn: 10,
    maxTurns: 5,
    timeoutWinner: 'b',
    ...extra,
  };
  const initial: TurnState<U, unknown> = { turn: 1, sides: ['a', 'b'], activeSide: 0, units, pendingMove: null, outcome: null, rngState: 1, extra: null };
  return { e: new TurnEngine(initial, rules, 1), starts };
}

describe('CT 行動順序', () => {
  it('the fastest unit acts first and only the active unit is ready', () => {
    const { e } = make([unit('slow', 'a', 8), unit('fast', 'b', 12)]);
    expect(e.state.ct!.active).toBe('fast');
    expect(e.activeSide).toBe('b');
    expect(e.readyUnits().map((u) => u.id)).toEqual(['fast']);
    expect(e.dispatch({ kind: 'move', unitId: 'slow', to: 'x' }).ok).toBe(false);
  });

  it('holding back costs less CT: wait without moving comes round sooner than move + act', () => {
    const a = make([unit('p', 'a', 10), unit('q', 'b', 10)]).e;
    const first = a.state.ct!.active!;
    a.dispatch({ kind: 'move', unitId: first, to: 'z' });
    a.dispatch({ kind: 'act', unitId: first, action: 'hit' });
    a.dispatch({ kind: 'endPhase' });
    expect(a.state.ct!.values[first]).toBeLessThan(100);
    const b = make([unit('p', 'a', 10), unit('q', 'b', 10)]).e;
    const f2 = b.state.ct!.active!;
    b.dispatch({ kind: 'endPhase' }); // did nothing: keeps 40
    // the idle unit gets its next turn before the one that moved and acted would
    expect(b.ctForecast(4).filter((id) => id === f2).length).toBeGreaterThanOrEqual(a.ctForecast(4).filter((id) => id === first).length);
  });

  it('turns advance every ticksPerTurn ticks, running every side’s phase start, and time runs out', () => {
    const { e, starts } = make([unit('p', 'a', 10), unit('q', 'b', 10)]);
    expect(starts).toEqual(['a', 'b']);
    for (let i = 0; i < 40 && !e.state.outcome; i++) e.dispatch({ kind: 'endPhase' });
    expect(e.state.outcome).toEqual({ winner: 'b', reason: 'timeout' });
    expect(starts.length).toBeGreaterThanOrEqual(10);
  });

  it('replays exactly', () => {
    const { e } = make([unit('p', 'a', 9), unit('q', 'b', 11), unit('r', 'a', 13)]);
    for (let i = 0; i < 12; i++) {
      const id = e.state.ct!.active!;
      if (i % 3 === 0) e.dispatch({ kind: 'move', unitId: id, to: `m${i}` });
      if (i % 2 === 0) e.dispatch({ kind: 'act', unitId: id, action: 'x' });
      e.dispatch({ kind: 'endPhase' });
    }
    const r = make([unit('p', 'a', 9), unit('q', 'b', 11), unit('r', 'a', 13)]);
    for (const c of e.log) r.e.dispatch(c);
    expect(r.e.state).toEqual(e.state);
  });

  it('skips units the rules say cannot act', () => {
    const { e } = make([unit('p', 'a', 10), unit('q', 'b', 12)], { ctSkip: (_s, u) => u.id === 'q' });
    expect(e.state.ct!.active).toBe('p');
  });
});
