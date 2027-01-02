import { describe, expect, it } from 'vitest';
import { createSrpgBattle, suggestDeployment } from '@battle-forge/srpg-rules';
import { TERRAIN_TAGS, parseStory } from '@battle-forge/storykit';
import example from '../packages/storykit/schema/example.bf-story.json';
import { newProject, offsetOf, savesByChapter, toPack, validateProject } from '../src/srpg/studio/model.ts';
import { MAP_COLS, briefMap, contentToStory, projectFromStory } from '../src/srpg/studio/story.ts';

const story = parseStory(example).story!;

describe('bf-story → 戰棋作品', () => {
  it('builds a playable work: roster, joins, lords, branches, ambush', () => {
    const p = projectFromStory(newProject('s'), story, { deployCap: 4 });
    const c = p.content!;
    expect(p.name).toBe('長坂英雄傳');
    expect(c.lords).toEqual(['liu_bei']);
    expect(c.startRoster.map((r) => r.officerId)).toEqual(['liu_bei', 'zhao_yun']);
    expect(c.startRoster[0].classId).toBe('hero');
    expect(c.chapters[0].rewards.joins?.map((j) => j.officerId)).toEqual(['zhang_fei']);
    expect(c.chapters[0].objective.kind).toBe('reach');
    expect(c.chapters[0].winFlags).toEqual([{ flag: 'fast_escape', withinTurns: 10, survives: undefined }]);
    expect(c.chapters[1].enemies[0].officerId).toBe('xiahou_en');
    expect(c.chapters[1].objective).toEqual({ kind: 'defeat', units: [c.chapters[1].enemies[0].id] });
    expect(c.chapters[1].reinforcements?.[0].turn).toBe(3);
    expect(c.chapters[1].ending).toBe(true);
    expect(c.chapters[1].talks?.[0].lines[0].speaker).toBe('zhang_fei');
    expect(validateProject(p).filter((i) => i.level === 'error')).toEqual([]);
    const pack = toPack(p);
    const saves = savesByChapter(pack);
    pack.chapters.forEach((ch, i) => expect(() => createSrpgBattle(pack, saves[i], ch, suggestDeployment(saves[i], ch))).not.toThrow());
  });

  it('every terrain mix and objective gives a valid chapter', () => {
    const objectives = ['rout', 'defeat', 'reach', 'survive'] as const;
    for (let i = 0; i < 24; i++) {
      const terrain = TERRAIN_TAGS.filter((_, k) => (i >> k) % 2 === 1 || (i + k) % 5 === 0);
      const s = parseStory({
        ...example,
        chapters: [{ id: 'c1', title: '試', summary: 's', battle: { objective: objectives[i % 4], terrain, ambush: i % 3 === 0, difficulty: 1 + (i % 5), allies: i % 4 === 0 ? ['xu_shu'] : [] } }],
      }).story!;
      const p = projectFromStory(newProject(`t${i}`), s);
      const errs = validateProject(p).filter((x) => x.level === 'error');
      expect(errs, `${terrain.join(',')} ${objectives[i % 4]}`).toEqual([]);
    }
  });

  it('maps: rivers keep fords, passes keep a road, castles have a gate', () => {
    const river = briefMap({ objective: 'defeat', terrain: ['river'] }, 1);
    const row = Array.from({ length: MAP_COLS }, (_, c) => river.tiles[6 * MAP_COLS + c]);
    expect(row.filter((t) => t === 'river').length).toBe(MAP_COLS - 2);
    const pass = briefMap({ objective: 'defeat', terrain: ['pass'] }, 2);
    expect(pass.tiles[5 * MAP_COLS + 8]).not.toBe('mountain');
    const castle = briefMap({ objective: 'reach', terrain: ['castle'] }, 3);
    expect(castle.gates).toHaveLength(1);
    expect(castle.tiles[offsetOf(castle.goal).row * MAP_COLS + offsetOf(castle.goal).col]).toBe('castle');
    expect(briefMap({ objective: 'defeat', terrain: ['forest'] }, 9).tiles).toEqual(briefMap({ objective: 'defeat', terrain: ['forest'] }, 9).tiles);
  });

  it('round-trips through bf-story', () => {
    const p = projectFromStory(newProject('r'), story);
    const out = contentToStory(p);
    const again = parseStory(JSON.parse(JSON.stringify(out)));
    expect(again.issues.filter((i) => i.level === 'error')).toEqual([]);
    const s = again.story!;
    expect(s.premise).toBe(story.premise);
    expect(s.characters.find((c) => c.id === 'zhang_fei')!.joins).toBe('ch2');
    expect(s.characters.find((c) => c.id === 'liu_bei')!.role).toBe('lord');
    expect(s.chapters[1].battle!.ambush).toBe(true);
    expect(s.chapters[1].battle!.enemyLeaders?.[0]).toBe('xiahou_en');
    expect(s.chapters[0].flags?.[0].flag).toBe('fast_escape');
    expect(s.source?.tool).toMatch(/戰棋工坊/);
  });
});

import { answer, buildSkeleton, nextQuestion } from '../src/srpg/studio/model.ts';
import { aiStoryPlan, storyPlanPrompt } from '../src/srpg/studio/ai.ts';
import { rebuildFromBrief } from '../src/srpg/studio/story.ts';

describe('戰棋工坊新起手：寫新故事', () => {
  function plan(values: Record<string, unknown>) {
    let p = answer(newProject('p'), 'title', '長坂');
    p = answer(p, 'base', 'plan');
    const order: string[] = [];
    for (let i = 0; i < 12; i++) {
      const q = nextQuestion(p);
      if (!q) break;
      order.push(q.id);
      p = answer(p, q.id, q.id in values ? values[q.id] : (q.suggest ?? q.options?.[0].value));
    }
    return { p, order };
  }

  it('asks theme, era (history only), premise, tone, chapters, deploy cap', () => {
    expect(plan({ theme: 'history', setting: '日本戰國時代' }).order).toEqual(['theme', 'setting', 'premise', 'tone', 'chapterCount', 'deployCap']);
    const { p, order } = plan({ theme: 'original' });
    expect(order).toEqual(['theme', 'premise', 'tone', 'chapterCount', 'deployCap']);
    // empty skeleton without AI: original theme uses an original hero
    const b = buildSkeleton(p);
    expect(b.content!.lords).toEqual(['hero']);
    expect(buildSkeleton(plan({ theme: 'romance' }).p).content!.lords).toEqual(['liu_bei']);
    expect(nextQuestion(answer(answer(newProject('i'), 'title', 'x'), 'base', 'import'))).toBeNull();
  });

  it('the prompt asks for real names in history, rising tension and the bf-story format', () => {
    const { p } = plan({ theme: 'history', setting: '日本戰國時代', premise: '織田信長從桶狹間到上洛', chapterCount: 5 });
    const text = storyPlanPrompt({ ...p, answers: { ...p.answers, source: '永祿三年，今川義元率大軍上洛…' } }, '要有分支');
    expect(text).toMatch(/真實歷史「日本戰國時代」/);
    expect(text).toMatch(/不要改名/);
    expect(text).toMatch(/桶狹間/);
    expect(text).toMatch(/永祿三年/);
    expect(text).toMatch(/"format":"bf-story"/);
    expect(text).toMatch(/第 4～5 章是高潮/);
  });

  it('AI outline: repairs a bad first answer, then returns a story that builds', async () => {
    const { p } = plan({ theme: 'romance', chapterCount: 2 });
    const calls: string[][] = [];
    const call = async (_prompt: string, errors: string[]) => {
      calls.push(errors);
      return calls.length === 1 ? '{"title":"x","characters":[],"chapters":[]}' : JSON.stringify(example);
    };
    const r = await aiStoryPlan(p, '', call);
    expect(r.ok).toBe(true);
    expect(calls[1].length).toBeGreaterThan(0);
    expect(r.value!.story.title).toBe('長坂');
    expect(r.value!.story.setting?.theme).toBe('romance');
    const built = projectFromStory(p, r.value!.story, { deployCap: 4 });
    expect(validateProject(built).filter((i) => i.level === 'error')).toEqual([]);
    const fail = await aiStoryPlan(p, '', async () => 'not json');
    expect(fail.ok).toBe(false);
    const tooShort = await aiStoryPlan({ ...p, answers: { ...p.answers, chapterCount: 8 } }, '', async () => JSON.stringify(example));
    expect(tooShort.errors.join()).toMatch(/只有 2 章/);
  });

  it('rebuilding a chapter from its brief keeps the story and changes the layout', () => {
    const p = projectFromStory(newProject('b'), story);
    const brief = p.content!.story!.briefs!.ch2;
    const before = p.content!.chapters[1];
    const q = rebuildFromBrief(p, 1, { ...brief, terrain: ['castle', 'river'] }, 1);
    const after = q.content!.chapters[1];
    expect(after.before).toEqual(before.before);
    expect(after.ending).toBe(true);
    expect(after.gates?.length).toBe(1);
    expect(after.map.tiles).not.toEqual(before.map.tiles);
    expect(q.content!.story!.briefs!.ch2.terrain).toEqual(['castle', 'river']);
    expect(validateProject(q).filter((i) => i.level === 'error')).toEqual([]);
  });
});
