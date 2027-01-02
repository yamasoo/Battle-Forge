import { describe, expect, it } from 'vitest';
import { TurnEngine } from '@battle-forge/turnkit';
import { runAiPhase } from '@battle-forge/rtk-rules';
import {
  type SrpgPack,
  createSrpgBattle,
  currentChapter,
  finishChapter,
  newSave,
  nextChapterIndex,
  srpgOf,
  suggestDeployment,
  validatePack,
} from '@battle-forge/srpg-rules';
import { DEMO_PACK } from '../src/srpg/demo.ts';
import { autoPlay } from './srpg-helpers.ts';

function packWith(edit: (p: SrpgPack) => void): SrpgPack {
  const p = structuredClone(DEMO_PACK);
  edit(p);
  return p;
}
const play = (pack: SrpgPack) => {
  const save = newSave(pack);
  const ch = currentChapter(pack, save)!;
  return { save, b: createSrpgBattle(pack, save, ch, suggestDeployment(save, ch), ch.seed) };
};

describe('srpg chapter events and branches', () => {
  it('turn events change the weather, talk and set flags once', () => {
    const pack = packWith((p) => {
      p.chapters[0].events = [{ id: 'storm', on: { kind: 'turn', turn: 2 }, weather: 'rain', lines: [{ speaker: '', text: '大雨傾盆' }], setFlag: 'storm' }];
    });
    const { b } = play(pack);
    const x = () => srpgOf(b.engine.state);
    expect(x().fired).toEqual([]);
    runAiPhase(b.ctx, b.engine); // player turn 1
    runAiPhase(b.ctx, b.engine); // enemy turn 1 -> player turn 2 starts
    expect(x().fired).toEqual(['storm']);
    expect(b.engine.state.extra.weather).toBe('rain');
    expect(x().script.some((l) => l.text === '大雨傾盆')).toBe(true);
    expect(x().flags).toEqual(['storm']);
  });

  it('a defeated trigger fires when that enemy is knocked out; enter fires on reaching an area', () => {
    const first = DEMO_PACK.chapters[0];
    const foe = first.enemies[0];
    const pack = packWith((p) => {
      p.chapters[0].events = [
        { id: 'down', on: { kind: 'defeated', unit: foe.id }, setFlag: 'foe_down' },
        { id: 'arrive', on: { kind: 'enter', hex: first.starts[0], radius: 0 }, setFlag: 'arrived' },
      ];
    });
    const { b } = play(pack);
    // Someone starts on start hex 0 already: entering is checked after every command.
    b.engine.dispatch({ kind: 'wait', unitId: b.engine.state.units.find((u) => u.side === 'player')!.id });
    expect(srpgOf(b.engine.state).flags).toContain('arrived');
    const u = b.engine.state.units.find((o) => o.id === foe.id)!;
    u.troops = 0;
    u.fate = 'fled';
    b.engine.dispatch({ kind: 'wait', unitId: b.engine.state.units.filter((o) => o.side === 'player')[1].id });
    expect(srpgOf(b.engine.state).flags).toContain('foe_down');
  });

  it('win flags and branches pick the next chapter; flags stay in the save', () => {
    const pack = packWith((p) => {
      p.chapters[0].winFlags = [{ flag: 'fast', withinTurns: 99 }, { flag: 'never', withinTurns: 0 }];
      p.chapters[0].next = [
        { chapter: p.chapters[3].id, ifFlag: 'fast' },
        { chapter: p.chapters[2].id },
      ];
    });
    expect(validatePack(pack)).toEqual([]);
    const { save, b } = play(pack);
    autoPlay(b);
    const r = finishChapter(pack, save, b);
    expect(r.report.result).toBe('win');
    expect(r.save.flags).toEqual(['fast']);
    expect(r.save.chapter).toBe(3);
    const ch = pack.chapters[0];
    expect(nextChapterIndex(pack, ch, 0, new Set())).toBe(2);
    expect(nextChapterIndex(pack, { ...ch, next: undefined }, 0, new Set())).toBe(1);
    expect(nextChapterIndex(pack, { ...ch, ending: true }, 0, new Set(['fast']))).toBe(pack.chapters.length);
  });

  it('bad branch targets and unknown event units are reported', () => {
    const pack = packWith((p) => {
      p.chapters[0].next = [{ chapter: 'nowhere' }];
      p.chapters[0].events = [{ id: 'x', on: { kind: 'defeated', unit: 'ghost' } }, { id: 'x', on: { kind: 'turn', turn: 1 } }];
    });
    const errs = validatePack(pack).join('\n');
    expect(errs).toContain('nowhere');
    expect(errs).toContain('ghost');
    expect(errs).toContain('重複');
  });

  it('battles with events replay exactly', () => {
    const pack = packWith((p) => {
      p.chapters[0].events = [{ id: 'storm', on: { kind: 'turn', turn: 2 }, weather: 'rain', setFlag: 's' }];
    });
    const { b } = play(pack);
    for (let i = 0; i < 6 && !b.engine.state.outcome; i++) runAiPhase(b.ctx, b.engine);
    const again = TurnEngine.replay(b.initial, b.rules, b.seed, b.engine.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(b.engine.snapshot()));
  });
});
