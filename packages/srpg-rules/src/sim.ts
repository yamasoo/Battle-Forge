import { runAiPhase } from '@battle-forge/rtk-rules';
import { PLAYER, type SrpgBattle } from './battle.ts';

/**
 * Stand-in for a careful player, used by balance checks: the lords stay near their start and
 * everyone else holds a line for the first three turns (drawing the enemy in), then presses on.
 */
export function carefulPlayerTurn(b: SrpgBattle): void {
  const turn = b.engine.state.turn;
  for (const u of b.engine.state.units) {
    if (u.side !== PLAYER) continue;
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
