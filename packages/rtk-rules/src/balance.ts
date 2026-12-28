import { offsetToAxial, toTuple } from '@battle-forge/hexgrid';
import { runAiPhase } from './ai.ts';
import { DuelSession } from './duel.ts';
import { createFieldBattle, isActive } from './field.ts';
import type { FieldConfig, OfficerStats, RtkData } from './types.ts';

/** One side of a matchup: a unit type led by an officer with these abilities. */
export interface MatchupSide {
  unitType: string;
  stats: OfficerStats;
  troops: number;
}

export interface MatchupResult {
  runs: number;
  /** Wins for A (the side that moves first), B, and fights still undecided at the day limit. */
  winsA: number;
  winsB: number;
  draws: number;
  /** Average days per fight and average share of troops the winner kept (0..1). */
  avgDays: number;
  avgWinnerTroops: number;
}

const OPEN_FIELD = { cols: 9, rows: 5 };

/**
 * 「兩支部隊對打 N 次」: A and B meet on open plain and the computer plays both.
 * Each run uses its own seed (seed, seed+1, ...), so the whole report is reproducible.
 */
export function simulateMatchup(data: RtkData, a: MatchupSide, b: MatchupSide, runs = 1000, seed = 1, cfg: Partial<FieldConfig> = {}): MatchupResult {
  const map = {
    id: 'matchup',
    name: '平原',
    cols: OPEN_FIELD.cols,
    rows: OPEN_FIELD.rows,
    tiles: Array.from({ length: OPEN_FIELD.cols * OPEN_FIELD.rows }, () => 'plain'),
  };
  const officers = {
    ...data.officers,
    __sim_a: { id: '__sim_a', name: '甲', stats: a.stats },
    __sim_b: { id: '__sim_b', name: '乙', stats: b.stats },
  };
  const res: MatchupResult = { runs, winsA: 0, winsB: 0, draws: 0, avgDays: 0, avgWinnerTroops: 0 };
  let kept = 0;
  for (let i = 0; i < runs; i++) {
    const s = seed + i;
    const battle = createFieldBattle(
      {
        id: 'matchup',
        name: '對打',
        map,
        attacker: 'a',
        defender: 'b',
        sides: ['a', 'b'],
        units: [
          { officerId: '__sim_a', unitType: a.unitType, troops: a.troops, side: 'a', pos: toTuple(offsetToAxial(2, 2)), commander: true, behaviour: 'aggressive' },
          { officerId: '__sim_b', unitType: b.unitType, troops: b.troops, side: 'b', pos: toTuple(offsetToAxial(6, 2)), commander: true, behaviour: 'aggressive' },
        ],
        supplies: { a: 999999, b: 999999 },
        maxDays: 30,
        seed: s,
      },
      { ...data, officers },
      cfg,
      s,
    );
    let guard = 0;
    while (!battle.engine.state.outcome && guard++ < 80) runAiPhase(battle.ctx, battle.engine);
    const st = battle.engine.state;
    res.avgDays += st.turn;
    const [ua, ub] = st.units;
    // A timeout counts as undecided here (the field rules would hand it to the defender).
    const winner = st.outcome?.reason === 'timeout' || !st.outcome ? null : st.outcome.winner;
    if (winner === 'a') res.winsA++;
    else if (winner === 'b') res.winsB++;
    else res.draws++;
    const w = winner === 'a' ? ua : winner === 'b' ? ub : null;
    if (w) kept += (isActive(w) ? w.troops : 0) / w.maxTroops;
  }
  res.avgDays = Math.round((res.avgDays / runs) * 10) / 10;
  const decided = res.winsA + res.winsB;
  res.avgWinnerTroops = decided ? Math.round((kept / decided) * 100) / 100 : 0;
  return res;
}

export interface DuelOdds {
  runs: number;
  /** Of all challenges: refused, A won, B won, undecided (rounds ran out or someone retreated safely). */
  refused: number;
  winsA: number;
  winsB: number;
  draws: number;
  /** A's win rate among duels that were fought to a winner (0..1). */
  winRateA: number;
}

/** 「一騎討勝率」: A challenges B N times; both sides use the default duel AI. */
export function simulateDuels(warA: number, warB: number, runs = 1000, seed = 1): DuelOdds {
  const res: DuelOdds = { runs, refused: 0, winsA: 0, winsB: 0, draws: 0, winRateA: 0 };
  for (let i = 0; i < runs; i++) {
    const d = new DuelSession(seed + i, { id: 'a', name: '甲', war: warA }, { id: 'b', name: '乙', war: warB });
    if (!d.accepted) {
      res.refused++;
      continue;
    }
    const r = d.autoPlay();
    if (r.winner === 'a') res.winsA++;
    else if (r.winner === 'b') res.winsB++;
    else res.draws++;
  }
  const decided = res.winsA + res.winsB;
  res.winRateA = decided ? Math.round((res.winsA / decided) * 1000) / 1000 : 0;
  return res;
}
