import { describe, expect, it } from 'vitest';
import { runAiPhase } from '@battle-forge/rtk-rules';
import {
  SAVE_FORMAT_VERSION,
  checkSave,
  createSrpgBattle,
  currentChapter,
  newSave,
  resumeBattle,
  suggestDeployment,
  suspendBattle,
} from '@battle-forge/srpg-rules';
import { DEMO_PACK } from '../src/srpg/demo.ts';

const start = () => {
  const save = newSave(DEMO_PACK);
  const ch = currentChapter(DEMO_PACK, save)!;
  const deploy = suggestDeployment(save, ch);
  return { save, ch, deploy, b: createSrpgBattle(DEMO_PACK, save, ch, deploy, ch.seed) };
};

describe('srpg saves', () => {
  it('a suspended battle resumes exactly where it was left', () => {
    const { save, b } = start();
    for (let i = 0; i < 4 && !b.engine.state.outcome; i++) runAiPhase(b.ctx, b.engine);
    const rec = JSON.parse(JSON.stringify(suspendBattle(b, save, 2, 123)));
    expect(rec).toMatchObject({ slot: 2, packId: DEMO_PACK.id, formatVersion: SAVE_FORMAT_VERSION, turn: b.engine.state.turn });
    const again = resumeBattle(DEMO_PACK, rec)!;
    expect(JSON.stringify(again.engine.snapshot())).toBe(JSON.stringify(b.engine.snapshot()));
    // Playing on gives the same battle either way.
    runAiPhase(b.ctx, b.engine);
    runAiPhase(again.ctx, again.engine);
    expect(JSON.stringify(again.engine.snapshot())).toBe(JSON.stringify(b.engine.snapshot()));
  });

  it('a suspend record that no longer fits the pack is refused', () => {
    const { save, b } = start();
    runAiPhase(b.ctx, b.engine);
    const rec = suspendBattle(b, save, 1);
    expect(resumeBattle(DEMO_PACK, { ...rec, chapterId: 'gone' })).toBeNull();
    expect(resumeBattle(DEMO_PACK, { ...rec, log: [{ kind: 'move', unitId: 'nobody', to: '0,0' }] })).toBeNull();
    expect(resumeBattle(DEMO_PACK, { ...rec, packId: 'other' })).toBeNull();
  });

  it('old saves load; things the pack lost are skipped with a warning', () => {
    const save = newSave(DEMO_PACK);
    const old = structuredClone(save) as typeof save;
    delete old.formatVersion;
    old.inventory.push('lost_sword');
    old.roster.push({ officerId: 'ghost', classId: 'foot', level: 1, exp: 0, treasures: {}, status: 'ok' });
    old.roster[0].treasures.weapon = 'lost_spear';
    old.chapter = 99;
    const r = checkSave(DEMO_PACK, old);
    expect(r.save.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(r.save.inventory).not.toContain('lost_sword');
    expect(r.save.roster.some((x) => x.officerId === 'ghost')).toBe(false);
    expect(r.save.roster[0].treasures.weapon).toBeUndefined();
    expect(r.save.chapter).toBe(DEMO_PACK.chapters.length);
    expect(r.warnings).toHaveLength(3);
    expect(checkSave(DEMO_PACK, save).warnings).toEqual([]);
  });

  it('saves from another pack or a newer version are refused', () => {
    const save = newSave(DEMO_PACK);
    expect(() => checkSave(DEMO_PACK, { ...save, packId: 'x' })).toThrow();
    expect(() => checkSave(DEMO_PACK, { ...save, formatVersion: SAVE_FORMAT_VERSION + 1 })).toThrow();
  });
});
