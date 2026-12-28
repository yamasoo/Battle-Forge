import { it } from 'vitest';
import { runAiPhase } from '@battle-forge/rtk-rules';
import { createSrpgBattle, finishChapter, newSave, suggestDeployment, srpgOf, type SrpgSave } from '@battle-forge/srpg-rules';
import { DEMO_PACK as pack } from '../../src/srpg/demo.ts';

it('srpg demo balance', () => {
  // Chapter saves reached by the first winning run, so later chapters start from a realistic roster.
  let save: SrpgSave = newSave(pack);
  for (let c = 0; c < pack.chapters.length; c++) {
    const ch = pack.chapters[c];
    let wins = 0, turns = 0, lords = 0, nextSave: SrpgSave | null = null;
    const N = 20;
    for (let seed = 1; seed <= N; seed++) {
      const b = createSrpgBattle(pack, save, ch, suggestDeployment(save, ch), seed * 31);
      for (let i = 0; i < 200 && !b.engine.state.outcome; i++) runAiPhase(b.ctx, b.engine);
      const o = b.engine.state.outcome!;
      if (o.winner === 'player') { wins++; turns += b.engine.state.turn; if (!nextSave) nextSave = finishChapter(pack, save, b).save; }
      if (o.reason === 'lord_down') lords++;
      if (seed === 1) console.log(ch.id, 'levels', JSON.stringify(srpgOf(b.engine.state).levels), 'gained', JSON.stringify(srpgOf(b.engine.state).gained));
    }
    console.log(`${ch.id}: AI win ${wins}/${N}, avg turns ${(turns / Math.max(1, wins)).toFixed(1)}, lord down ${lords}`);
    if (nextSave) { save = nextSave; console.log('roster', save.roster.map((r) => `${r.officerId}:L${r.level}:${r.classId}`).join(' ')); }
  }
}, 120_000);
