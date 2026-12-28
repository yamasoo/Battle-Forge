import { it } from 'vitest';
import { autoPlay } from '../srpg-helpers.ts';
import { type Difficulty, createSrpgBattle, finishChapter, newSave, suggestDeployment, type SrpgSave } from '@battle-forge/srpg-rules';
import { DEMO_PACK as pack } from '../../src/srpg/demo.ts';

/** AI plays both sides, 20 seeds per chapter, per difficulty; later chapters start from a winning run's roster. */
it('srpg demo balance', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as Difficulty[]) {
    let save: SrpgSave = { ...newSave(pack, { difficulty }), strategist: 'jian_yong' };
    const line: string[] = [];
    for (const ch of pack.chapters) {
      let wins = 0, turns = 0, nextSave: SrpgSave | null = null;
      const N = 20;
      for (let seed = 1; seed <= N; seed++) {
        const b = createSrpgBattle(pack, save, ch, suggestDeployment(save, ch), seed * 31);
        autoPlay(b);
        if (b.engine.state.outcome!.winner === 'player') {
          wins++;
          turns += b.engine.state.turn;
          if (!nextSave) nextSave = finishChapter(pack, save, b).save;
        }
      }
      line.push(`${ch.id} ${wins}/${N} (${(turns / Math.max(1, wins)).toFixed(1)}t)`);
      if (!nextSave) break;
      save = nextSave;
    }
    console.log(`${difficulty}: ${line.join(' | ')} | roster ${save.roster.map((r) => `${r.officerId}:L${r.level}`).join(' ')}`);
  }
}, 600_000);
