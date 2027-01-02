import { describe, expect, it } from 'vitest';
import { createCampaignState } from '@battle-forge/rtk-rules';
import {
  addRosterOfficer,
  answer,
  buildSkeleton,
  eventRefs,
  interviewRound,
  newProject,
  nextQuestions,
  quickSim,
  romanceRosterAvailable,
  rtkData,
  setLink,
  validateProject,
  type RtkProject,
} from '../src/rtk/studio/model.ts';
import { aiExpand, aiSkeleton, applyPatch, describeSummary, extractJson, normalizeSkeleton, skeletonPrompt } from '../src/rtk/studio/ai.ts';
import { RTK194 } from '../src/rtk/scenarios/rtk194.ts';

/** Answer every round-1 question with the given values (or the suggestion). */
function interview(values: Record<string, unknown>): RtkProject {
  let p = newProject('t1');
  for (let guard = 0; guard < 20; guard++) {
    const q = nextQuestions(p)[0];
    if (!q) break;
    const v = q.id in values ? values[q.id] : (q.suggest ?? q.options?.[0].value);
    p = answer(p, q.id, v);
  }
  return p;
}

const loads = (p: RtkProject) => createCampaignState(p.scenario!, rtkData(p));

describe('群雄劇本工坊問答', () => {
  it('asks round 1 one question at a time, top to bottom, then round 2 after the skeleton', () => {
    let p = newProject('t');
    expect(interviewRound(p)).toBe(1);
    const order: string[] = [];
    for (let i = 0; i < 20; i++) {
      const q = nextQuestions(p)[0];
      if (!q) break;
      order.push(q.id);
      p = answer(p, q.id, q.id === 'theme' ? 'romance' : q.id === 'region' ? 'central' : (q.suggest ?? q.options?.[0].value));
    }
    expect(order).toEqual(['title', 'theme', 'region', 'cityCount', 'factionCount', 'difficulty', 'lifespan']);
    expect(p.name).toBe('群雄割據');
    p = buildSkeleton(p);
    expect(interviewRound(p)).toBe(2);
    expect(nextQuestions(p)[0].id).toBe('playerFaction');
    p = answer(p, 'playerFaction', p.scenario!.factions[1].id);
    expect(p.scenario!.playerFaction).toBe(p.scenario!.factions[1].id);
    p = answer(p, 'keepEvents', false);
    expect(p.scenario!.events).toEqual([]);
    expect(interviewRound(p)).toBe('done');
  });

  it('original worlds skip the region question', () => {
    let p = newProject('t');
    p = answer(p, 'title', '架空');
    p = answer(p, 'theme', 'original');
    expect(nextQuestions(p)[0].id).toBe('cityCount');
  });

  it('difficulty and lifespan set the AI ratio and rules', () => {
    const p = interview({ difficulty: 'hard', lifespan: false });
    expect(p.ai.attackRatio).toBe(1.25);
    expect(p.rules.lifespan).toBe(false);
  });
});

describe('離線骨架', () => {
  for (const region of ['central', 'north', 'south', 'west'] as const) {
    it(`演義 ${region} region is connected and loads`, () => {
      const p = buildSkeleton(interview({ theme: 'romance', region, cityCount: 10, factionCount: 3 }));
      const s = p.scenario!;
      expect(s.cities).toHaveLength(10);
      expect(s.factions.length).toBeLessThanOrEqual(3);
      expect(s.factions.length).toBeGreaterThanOrEqual(2);
      // connected
      const seen = new Set([s.cities[0].id]);
      const stack = [s.cities[0].id];
      while (stack.length) {
        const cur = stack.pop();
        for (const n of s.cities.find((c) => c.id === cur)!.adjacent) if (!seen.has(n)) (seen.add(n), stack.push(n));
      }
      expect(seen.size).toBe(10);
      expect(() => loads(p)).not.toThrow();
      expect(validateProject(p).filter((i) => i.level === 'error')).toEqual([]);
      for (const c of s.cities) expect(p.positions[c.id]).toBeDefined();
    });
  }

  it('the central region keeps 曹操 and 劉備 and only events whose people are present', () => {
    const p = buildSkeleton(interview({ theme: 'romance', region: 'central', cityCount: 12, factionCount: 4 }));
    const fids = p.scenario!.factions.map((f) => f.id);
    expect(fids).toContain('cao');
    const oids = new Set(p.scenario!.officers.map((o) => o.id));
    for (const ev of p.scenario!.events ?? []) for (const o of eventRefs(ev).officers) expect(oids.has(o)).toBe(true);
  });

  it('whole country with all factions matches the 194 scenario size', () => {
    const p = buildSkeleton(interview({ theme: 'romance', region: 'all', cityCount: 28, factionCount: 14 }));
    expect(p.scenario!.cities).toHaveLength(RTK194.cities.length);
    expect(p.scenario!.factions).toHaveLength(RTK194.factions.length);
    expect(p.scenario!.events!.length).toBe(RTK194.events!.length);
    expect(() => loads(p)).not.toThrow();
  });

  it('original worlds are deterministic, connected and load', () => {
    const a = buildSkeleton(interview({ theme: 'original', cityCount: 14, factionCount: 5 }));
    const b = buildSkeleton(interview({ theme: 'original', cityCount: 14, factionCount: 5 }));
    expect(a.scenario).toEqual(b.scenario);
    expect(a.scenario!.cities).toHaveLength(14);
    expect(a.scenario!.factions).toHaveLength(5);
    expect(new Set(a.scenario!.cities.map((c) => c.name)).size).toBe(14);
    expect(() => loads(a)).not.toThrow();
    expect(validateProject(a).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('quick sim runs a skeleton for a few years', () => {
    const p = buildSkeleton(interview({ theme: 'romance', region: 'central', cityCount: 8, factionCount: 3 }));
    const r = quickSim(p, 3, 2);
    expect(r.holdings.reduce((n, h) => n + h.cities, 0)).toBeLessThanOrEqual(8);
    expect(r.holdings.length).toBeGreaterThan(0);
  });
});

describe('編輯與驗證', () => {
  it('validation points at the step that fixes the problem', () => {
    let p = buildSkeleton(interview({ theme: 'original', cityCount: 8, factionCount: 2 }));
    p = structuredClone(p);
    p.scenario!.cities.forEach((c) => (c.owner = c.owner === 'f2' ? 'f1' : c.owner));
    expect(validateProject(p).some((i) => i.step === 'factions' && i.level === 'error')).toBe(true);
    expect(validateProject(newProject('x'))[0].step).toBe('interview');
  });

  it('links stay two-way', () => {
    let p = buildSkeleton(interview({ theme: 'original', cityCount: 8, factionCount: 2 }));
    const [a, b] = p.scenario!.cities;
    p = setLink(p, a.id, b.id, true);
    expect(p.scenario!.cities[0].adjacent).toContain(b.id);
    expect(p.scenario!.cities[1].adjacent).toContain(a.id);
    p = setLink(p, a.id, b.id, false);
    expect(p.scenario!.cities[1].adjacent).not.toContain(a.id);
  });

  it('adds officers from the 194 roster', () => {
    let p = buildSkeleton(interview({ theme: 'romance', region: 'west', cityCount: 6, factionCount: 2 }));
    const pick = romanceRosterAvailable(p).find((o) => o.id === 'zhuge_liang')!;
    expect(pick).toBeDefined();
    const f = p.scenario!.factions[0];
    const city = p.scenario!.cities.find((c) => c.owner === f.id)!.id;
    p = addRosterOfficer(p, pick.id, f.id, city);
    expect(p.roster.zhuge_liang.name).toBe('諸葛亮');
    expect(() => loads(p)).not.toThrow();
  });
});

const SKELETON_JSON = {
  startYear: 200,
  factions: [
    { id: 'a', name: '甲軍', color: '#aa0000', ruler: 'a1' },
    { id: 'b', name: '乙軍', ruler: 'b1' },
  ],
  cities: [
    { id: 'x', name: '東城', owner: 'a', x: 20, y: 30, size: 3, troops: 12000, adjacent: ['y'] },
    { id: 'y', name: '西城', owner: 'b', x: 70, y: 40, size: 2, adjacent: ['z'] },
    { id: 'z', name: '南城', owner: null, x: 50, y: 80, size: 1 },
  ],
  officers: [
    { id: 'a1', name: '甲一', lead: 90, war: 80, int: 70, pol: 60, cha: 95, born: 160, death: 230, faction: 'a', city: 'x' },
    { id: 'a2', name: '甲二', lead: 70, war: 95, born: 170, faction: 'a', city: 'x' },
    { id: 'b1', name: '乙一', lead: 85, born: 165, faction: 'b', city: 'y' },
    { id: 'b2', name: '乙二', born: 172, faction: 'b', city: 'y' },
    { id: 'n1', name: '在野', born: 180, faction: null, city: 'z' },
  ],
};

describe('AI 骨架與擴充', () => {
  it('extracts JSON from chatty replies', () => {
    expect(extractJson('好的，這是結果：\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => extractJson('沒有')).toThrow();
  });

  it('normalizes a skeleton, makes links two-way and clamps stats', () => {
    const r = normalizeSkeleton({ ...SKELETON_JSON, officers: [...SKELETON_JSON.officers, { id: 'Bad ID!', war: 999, born: 170, faction: 'b', city: 'y' }] }, {});
    expect(r.scenario!.cities.find((c) => c.id === 'y')!.adjacent.sort()).toEqual(['x', 'z']);
    expect(r.roster.bad_id_.stats.war).toBe(100);
    expect(r.scenario!.cities.find((c) => c.id === 'z')!.troops).toBe(0);
    expect(r.positions.x).toEqual({ x: 20, y: 30 });
  });

  it('repairs: a broken first answer is retried with the errors', async () => {
    const p = answer(answer(newProject('ai'), 'title', 'AI 劇本'), 'theme', 'original');
    const seen: string[][] = [];
    const call = async (_prompt: string, errs: string[], round: number) => {
      seen.push(errs);
      if (round === 1) return '{"factions":[]}';
      if (round === 2) return JSON.stringify({ ...SKELETON_JSON, factions: [{ id: 'a', name: '甲', ruler: 'nobody' }, SKELETON_JSON.factions[1]] });
      return JSON.stringify(SKELETON_JSON);
    };
    const r = await aiSkeleton(p, call);
    expect(r.ok).toBe(true);
    expect(r.rounds).toBe(3);
    expect(seen[1][0]).toMatch(/陣列/);
    expect(seen[2].length).toBeGreaterThan(0);
    expect(r.value!.scenario!.factions).toHaveLength(2);
    expect(r.value!.name).toBe('AI 劇本');
  });

  it('gives up after three rounds without touching the project', async () => {
    const p = newProject('ai');
    const r = await aiSkeleton(p, async () => 'no json');
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/JSON/);
    expect(p.scenario).toBeNull();
  });

  it('expansion patches add and update, and are summarized', async () => {
    const base: RtkProject = { ...newProject('e'), ...normalizeSkeleton(SKELETON_JSON, {}) };
    const r = await aiExpand(base, 'officers', '幫甲軍加一個軍師', async () =>
      JSON.stringify({ officers: [{ id: 'a3', name: '甲軍師', int: 95, born: 175, faction: 'a', city: 'x' }, { id: 'a2', war: 99 }] }),
    );
    expect(r.ok).toBe(true);
    const { project, summary } = r.value!;
    expect(project.roster.a3.stats.int).toBe(95);
    expect(project.roster.a2.stats.war).toBe(99);
    expect(describeSummary(summary)).toBe('新增武將 1：甲軍師；修改武將 1：甲二');
    expect(base.roster.a3).toBeUndefined();
  });

  it('a patch that breaks loading is rejected', async () => {
    const base: RtkProject = { ...newProject('e'), ...normalizeSkeleton(SKELETON_JSON, {}) };
    const bad = applyPatch(base, { officers: [{ id: 'q', born: 170, faction: 'zzz', city: 'x' }] });
    expect(validateProject(bad.project).some((i) => i.level === 'error')).toBe(true);
    const r = await aiExpand(base, 'officers', 'x', async () => JSON.stringify({ officers: [{ id: 'q', born: 170, faction: 'zzz', city: 'x' }] }));
    expect(r.ok).toBe(false);
  });
});

describe('群雄劇本工坊儲存', () => {
  it('keeps its own bf.rtk.* keys apart from Studio projects', async () => {
    const { RtkProjectStore } = await import('../src/rtk/studio/store.ts');
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
      key: (i: number) => [...mem.keys()][i] ?? null,
      get length() {
        return mem.size;
      },
    } as Storage;
    const store = new RtkProjectStore(storage);
    const p = store.create('甲');
    const built = buildSkeleton(answer(answer(p, 'theme', 'original'), 'cityCount', 8));
    store.save(built);
    expect(store.load(p.id)!.scenario!.cities).toHaveLength(8);
    expect(store.list().map((m) => m.name)).toEqual(['甲']);
    expect([...mem.keys()].every((k) => k.startsWith('bf.rtk.'))).toBe(true);
    store.remove(p.id);
    expect(store.list()).toEqual([]);
    expect(store.load(p.id)).toBeNull();
  });
});

describe('其他歷史背景', () => {
  it('asks for the era and period, and the AI prompt asks for real names and dates', () => {
    let p = newProject('h1');
    p = answer(p, 'title', '信長崛起');
    p = answer(p, 'theme', 'history');
    const q = nextQuestions(p)[0];
    expect(q.id).toBe('setting');
    expect(q.allowText).toBe(true);
    expect(q.options!.some((o) => o.value === '日本戰國時代')).toBe(true);
    p = answer(p, 'setting', '日本戰國時代');
    expect(nextQuestions(p)[0].id).toBe('period');
    p = answer(p, 'period', '1560 年桶狹間之戰前');
    expect(nextQuestions(p)[0].id).toBe('cityCount');
    const prompt = skeletonPrompt({ ...p.answers, source: '織田信長，尾張大名。' });
    expect(prompt).toContain('日本戰國時代');
    expect(prompt).toContain('真實的歷史人物');
    expect(prompt).toContain('桶狹間');
    expect(prompt).toContain('織田信長');
  });

  it('keeps a 16th-century start year', () => {
    const raw = {
      startYear: 1560,
      factions: [{ id: 'oda', name: '織田家', ruler: 'nobunaga' }, { id: 'imagawa', name: '今川家', ruler: 'yoshimoto' }],
      cities: [
        { id: 'kiyosu', name: '清洲', owner: 'oda', x: 40, y: 50, size: 2, adjacent: ['sunpu'] },
        { id: 'sunpu', name: '駿府', owner: 'imagawa', x: 60, y: 55, size: 3, adjacent: ['kiyosu'] },
      ],
      officers: [
        { id: 'nobunaga', name: '織田信長', lead: 90, war: 80, int: 95, pol: 90, cha: 95, born: 1534, death: 1582, faction: 'oda', city: 'kiyosu' },
        { id: 'yoshimoto', name: '今川義元', lead: 80, war: 60, int: 80, pol: 85, cha: 80, born: 1519, death: 1560, faction: 'imagawa', city: 'sunpu' },
      ],
    };
    const built = normalizeSkeleton(raw, { title: '信長', theme: 'history', setting: '日本戰國時代' });
    expect(built.scenario!.startYear).toBe(1560);
    expect(built.scenario!.officers.find((o) => o.id === 'nobunaga')!.born).toBe(1534);
  });
});
