import { type SrpgBattle, autoPlayBattle, carefulPlayerTurn } from '@battle-forge/srpg-rules';

export const cautiousPlayer = carefulPlayerTurn;
export function autoPlay(b: SrpgBattle, careful = true) {
  return autoPlayBattle(b, careful);
}
