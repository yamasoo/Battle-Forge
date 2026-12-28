import { fromTuple, hexDistance, hexKey } from '@battle-forge/hexgrid';
import { isActive, moveOptions, runAiPhase } from '@battle-forge/rtk-rules';
import { PLAYER, type SrpgBattle } from './battle.ts';

/**
 * Stand-in for a careful player, used by balance checks: the lords stay near their start and
 * everyone else holds a line for the first three turns (drawing the enemy in), then presses on.
 */
export function carefulPlayerTurn(b: SrpgBattle): void {
  const turn = b.engine.state.turn;
  const o = b.chapter.objective;
  const goal = o.kind === 'reach' ? fromTuple(o.hex) : null;
  for (const u of b.engine.state.units) {
    if (u.side !== PLAYER) continue;
    // 抵達: after the opening, the runners head for the goal (fighting whatever is near the way)
    if (goal && turn > 3 && isActive(u) && (o.kind === 'reach' && o.units ? o.units.includes(u.id) : !b.pack.rules.lords.includes(u.id))) {
      if (u.acted || b.engine.state.outcome) continue;
      const dests = moveOptions(b.ctx, b.engine.state, u).destinations;
      const best = dests.reduce((a, h) => (hexDistance(h, goal) < hexDistance(a, goal) ? h : a), dests[0] ?? goal);
      const to = hexKey(best);
      if (to !== u.pos && b.engine.dispatch({ kind: 'move', unitId: u.id, to }).ok && !b.engine.state.outcome) b.engine.dispatch({ kind: 'wait', unitId: u.id });
      continue;
    }
    if (b.pack.rules.lords.includes(u.id) || turn <= 3) {
      if (u.behaviour !== 'guard') {
        u.behaviour = 'guard';
        u.guardPos = u.pos;
      }
    } else u.behaviour = 'aggressive';
  }
}

/** Play to the end with the AI on both sides (the player side careful unless told otherwise). */
export function autoPlayBattle(b: SrpgBattle, careful = true, maxPhases = 3000) {
  for (let i = 0; i < maxPhases && !b.engine.state.outcome; i++) {
    if (careful && b.engine.activeSide === PLAYER) carefulPlayerTurn(b);
    runAiPhase(b.ctx, b.engine);
  }
  return b.engine.state.outcome;
}
