import { describe, expect, it } from 'vitest';
import { createSrpgBattle, suggestDeployment } from '@battle-forge/srpg-rules';
import {
  SRPG_PLAYTEST_KEY,
  answer,
  at,
  balanceCheck,
  buildSkeleton,
  clearHex,
  exportBundle,
  loadPlaytestPack,
  newProject,
  nextQuestion,
  offsetOf,
  placeEnemy,
  placeStart,
  resizeMap,
  savesByChapter,
  toPack,
  validateProject,
  type SrpgProject,
} from '../src/srpg/studio/model.ts';
import { aiDialogue, aiEnemies, aiFromSource, aiOutline, sourcePrompt } from '../src/srpg/studio/ai.ts';
import { SOURCE_LIMIT, skeletonPrompt, sourceExcerpt } from '../src/rtk/studio/ai.ts';
import { SrpgProjectStore } from '../src/srpg/studio/store.ts';

function interview(values: Record<string, unknown>): SrpgProject {
  let p = newProject('t');
  for (let i = 0; i < 20; i++) {
    const q = nextQuestion(p);
    if (!q) break;
    p = answer(p, q.id, q.id in values ? values[q.id] : (q.suggest ?? q.options?.[0].value));
  }
  return buildSkeleton(p);
}

describe('戰棋工坊問答與骨架', () => {
  it('asks one question at a time; copying the demo stops after two', () => {
    let p = newProject('t');
    const order: string[] = [];
    for (let i = 0; i < 10; i++) {
      const q = nextQuestion(p);
      if (!q) break;
      order.push(q.id);
      p = answer(p, q.id, q.id === 'base' ? 'blank' : (q.suggest ?? q.options?.[0].value));
    }
    expect(order).toEqual(['title', 'base', 'chapterCount', 'story', 'lords', 'deployCap']);
    let d = answer(answer(newProject('d'), 'title', '示範改'), 'base', 'demo');
    expect(nextQuestion(d)).toBeNull();
    d = buildSkeleton(d);
    expect(d.content!.chapters).toHaveLength(5);
    expect(validateProject(d).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('a blank skeleton has playable chapters with the custom hero as lord', () => {
    const p = interview({ base: 'blank', chapterCount: 3, lords: 'custom', deployCap: 3 });
    expect(p.content!.chapters).toHaveLength(3);
    expect(p.content!.lords).toEqual(['hero']);
    expect(validateProject(p).filter((i) => i.level === 'error')).toEqual([]);
    expect(validateProject(p).some((i) => i.step === 'dialogue' && /範本/.test(i.text))).toBe(true);
    const pack = toPack(p);
    const saves = savesByChapter(pack);
    for (let i = 0; i < 3; i++) expect(() => createSrpgBattle(pack, saves[i], pack.chapters[i], suggestDeployment(saves[i], pack.chapters[i]))).not.toThrow();
  });

  it('saves per chapter include officers who joined earlier', () => {
    const p = interview({ base: 'demo' });
    const saves = savesByChapter(toPack(p));
    expect(saves[0].roster.map((r) => r.officerId)).not.toContain('jian_yong');
    expect(saves[1].roster.map((r) => r.officerId)).toContain('jian_yong');
  });
});

describe('地圖編輯', () => {
  const p = interview({ base: 'blank', chapterCount: 1 });
  const ch = p.content!.chapters[0];

  it('placing on a hex replaces what was there; clearing removes it', () => {
    const t = ch.starts[0];
    const withEnemy = placeEnemy(ch, t, { officerId: 'foe_soldier', classId: 'bandit', level: 2 }, []);
    expect(withEnemy.starts).toHaveLength(ch.starts.length - 1);
    expect(withEnemy.enemies.some((e) => e.pos === t || (e.pos[0] === t[0] && e.pos[1] === t[1]))).toBe(true);
    const cleared = clearHex(withEnemy, t);
    expect(cleared.enemies).toHaveLength(ch.enemies.length);
    expect(placeStart(cleared, t).starts.at(-1)).toEqual(t);
  });

  it('removing the boss also removes it from the objective', () => {
    const boss = ch.enemies[0];
    const c = clearHex(ch, boss.pos);
    expect(c.objective.kind === 'defeat' && c.objective.units.includes(boss.id)).toBe(false);
  });

  it('resize keeps the top-left and drops what falls outside', () => {
    const small = resizeMap(ch, 10, 8);
    expect(small.map.tiles).toHaveLength(80);
    expect(small.starts.every((s) => offsetOf(s).row < 8 && offsetOf(s).col < 10)).toBe(true);
    expect(small.map.tiles[0]).toBe(ch.map.tiles[0]);
    const big = resizeMap(ch, 20, 12);
    expect(big.map.tiles[19]).toBe('plain');
  });

  it('an enemy on a start hex or in a river is reported', () => {
    const bad = structuredClone(p);
    const c = bad.content!.chapters[0];
    c.enemies.push({ id: 'x_1', officerId: 'foe_soldier', classId: 'bandit', level: 2, pos: c.starts[0] });
    expect(validateProject(bad).some((i) => i.step === 'map' && i.level === 'error')).toBe(true);
  });
});

describe('平衡與交接', () => {
  it('balance check runs chapter by chapter', () => {
    const p = interview({ base: 'blank', chapterCount: 2, deployCap: 3 });
    const r = balanceCheck(toPack(p), 'normal', 2);
    expect(r[0].runs).toBe(2);
    expect(r[0].wins).toBeGreaterThan(0);
  }, 60_000);

  it('playtest bundle round-trips into a pack', () => {
    const p = interview({ base: 'demo' });
    const pack = loadPlaytestPack(JSON.stringify(exportBundle(p)));
    expect(pack!.chapters).toHaveLength(5);
    expect(pack!.id).toBe(`studio_${p.id}`);
    expect(loadPlaytestPack('{"format":"other"}')).toBeNull();
    expect(SRPG_PLAYTEST_KEY.startsWith('bf.srpg.')).toBe(true);
  });

  it('projects are stored under bf.srpg.*', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 } as Storage;
    const s = new SrpgProjectStore(storage);
    const p = s.create('甲');
    s.save(interview({ base: 'demo' }));
    expect(s.load(p.id)).not.toBeNull();
    expect([...mem.keys()].every((k) => k.startsWith('bf.srpg.'))).toBe(true);
  });
});

describe('AI 編劇', () => {
  const base = interview({ base: 'demo' });

  it('outline adds and renames chapters', async () => {
    const r = await aiOutline(base, '加一章', async () => JSON.stringify({ chapters: [{ id: 'daxingshan', title: '第一章　初陣' }, { id: 'new_one', title: '第六章　界橋', summary: '公孫瓚與袁紹交戰' }] }));
    expect(r.ok).toBe(true);
    const c = r.value!.project.content!.chapters;
    expect(c[0].title).toBe('第一章　初陣');
    expect(c).toHaveLength(6);
    expect(c[5].title).toBe('第六章　界橋');
    expect(base.content!.chapters).toHaveLength(5);
  });

  it('dialogue maps names to officer ids and keeps narration', async () => {
    const r = await aiDialogue(base, 0, '', async () =>
      JSON.stringify({ before: [{ speaker: '劉備', text: '出發！' }, { speaker: '', text: '旁白' }, { speaker: '路人', text: '？' }], talks: [{ turn: 2, lines: [{ speaker: 'zhang_fei', text: '殺！' }] }], after: [{ speaker: 'guan_yu', text: '勝了。' }] }),
    );
    expect(r.ok).toBe(true);
    const ch = r.value!.project.content!.chapters[0];
    expect(ch.before.map((l) => l.speaker)).toEqual(['liu_bei', '', '']);
    expect(ch.talks![0].turn).toBe(2);
  });

  it('enemy placement is checked against the real rules and repaired', async () => {
    const start = offsetOf(base.content!.chapters[0].starts[0]);
    const seen: string[][] = [];
    const r = await aiEnemies(base, 0, '重排', async (_p, errs, round) => {
      seen.push(errs);
      const bad = { enemies: [{ id: 'boss', officerId: 'cheng_yuanzhi', classId: 'bandit_leader', level: 4, col: start.col, row: start.row, boss: true }] };
      const good = { officers: [{ id: 'new_guy', name: '新敵將', lead: 50, war: 60 }], enemies: [{ id: 'boss', officerId: 'new_guy', classId: 'bandit_leader', level: 4, col: 8, row: 1, boss: true }, { officerId: 'hj_soldier', classId: 'bandit', level: 2, col: 6, row: 3 }] };
      return JSON.stringify(round === 1 ? bad : good);
    });
    expect(r.ok).toBe(true);
    expect(r.rounds).toBe(2);
    expect(seen[1].length).toBeGreaterThan(0);
    const ch = r.value!.project.content!.chapters[0];
    expect(ch.enemies).toHaveLength(2);
    expect(ch.objective).toEqual({ kind: 'defeat', units: ['boss'] });
    expect(r.value!.project.content!.officers.new_guy.name).toBe('新敵將');
    expect(at(8, 1)).toEqual(ch.enemies[0].pos);
  });
});

describe('AI 從原文', () => {
  it('keeps source text within the prompt budget, cutting at a sentence end', () => {
    expect(sourceExcerpt('短文。')).toEqual({ text: '短文。', cut: false });
    const long = '劉備起兵。'.repeat(3000);
    const r = sourceExcerpt(long);
    expect(r.cut).toBe(true);
    expect(r.text.length).toBeLessThanOrEqual(SOURCE_LIMIT);
    expect(r.text.endsWith('。')).toBe(true);
    expect(skeletonPrompt({ title: 'x', source: '第一回　宴桃園豪傑三結義' })).toContain('宴桃園');
    expect(skeletonPrompt({ title: 'x' })).not.toContain('原文');
  });

  it('turns source text into chapters, new people and dialogue', async () => {
    const p = interview({ base: 'blank', chapterCount: 1, deployCap: 3 });
    expect(sourcePrompt(p, '張角起事', '')).toContain('張角起事');
    const reply = JSON.stringify({
      officers: [{ id: 'zhang_jiao', name: '張角', lead: 80, war: 40, int: 90, pol: 70, cha: 95 }],
      chapters: [
        {
          id: 'ch_new',
          title: '第二章　黃巾之亂',
          summary: '張角起事',
          objectiveText: '勝利：擊破張角',
          before: [{ speaker: '張角', text: '蒼天已死，黃天當立！' }, { speaker: '', text: '黃巾四起。' }],
          after: [{ speaker: '', text: '黃巾退去。' }],
        },
      ],
    });
    const r = await aiFromSource(p, '張角起事……', '', async () => reply);
    expect(r.ok).toBe(true);
    const c = r.value!.project.content!;
    expect(c.chapters.at(-1)!.title).toBe('第二章　黃巾之亂');
    expect(c.chapters.at(-1)!.before[0].speaker).toBe('zhang_jiao');
    expect(Object.values(c.officers).some((o) => o.name === '張角')).toBe(true);
    expect(r.value!.summary).toContain('張角');
    // The original project is untouched until the user presses 套用.
    expect(p.content!.chapters).toHaveLength(1);
  });

  it('a reply without chapters is sent back for repair', async () => {
    const p = interview({ base: 'blank', chapterCount: 1, deployCap: 3 });
    let calls = 0;
    const r = await aiFromSource(p, '原文', '', async (_prompt, errors) => {
      calls++;
      return calls === 1 ? '{"officers":[]}' : JSON.stringify({ chapters: [{ id: p.content!.chapters[0].id, title: '改', summary: 's' }], errs: errors });
    });
    expect(calls).toBe(2);
    expect(r.ok).toBe(true);
  });
});

describe('兵種與道具 overrides', () => {
  it('edited and added classes, treasures and items reach the pack', () => {
    const p = interview({ base: 'demo' });
    const c = p.content!;
    c.classes = { light_cav: { ...toPack(p).classes.light_cav, attack: 30, spriteAssetId: 'sprite_land_cavalry' } };
    c.classes.white_horse = { ...c.classes.light_cav, id: 'white_horse', name: '白馬義從', upgradesTo: undefined, upgradeLevel: undefined };
    c.items = { salve: { id: 'salve', name: '傷藥', price: 10, effect: 'heal', amount: 0.5, text: '' } };
    const pack = toPack(p);
    expect(pack.classes.light_cav.attack).toBe(30);
    expect(pack.classes.white_horse.name).toBe('白馬義從');
    expect(pack.classes.heavy_cav).toBeDefined();
    expect(pack.items!.salve.amount).toBe(0.5);
    expect(pack.items!.beans).toBeDefined();
    expect(validateProject(p).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('a broken class edit is reported on the 兵種與道具 step', () => {
    const p = interview({ base: 'demo' });
    p.content!.classes = { light_cav: { ...toPack(p).classes.light_cav, upgradesTo: 'nowhere' } };
    const errs = validateProject(p).filter((i) => i.level === 'error');
    expect(errs.length).toBeGreaterThan(0);
    expect(errs[0].step).toBe('data');
  });
});
