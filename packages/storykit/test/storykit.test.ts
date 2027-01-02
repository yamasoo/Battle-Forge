import { describe, expect, it } from 'vitest';
import example from '../schema/example.bf-story.json';
import schema from '../schema/bf-story.schema.json';
import { STORY_FORMAT, type BfStory, parseStory, parseStoryText, playerCastAt, storyId, storySummary, terrainTags } from '../src/index.ts';

describe('bf-story parsing', () => {
  it('reads the example without problems', () => {
    const r = parseStory(example);
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(r.story!.chapters.map((c) => c.id)).toEqual(['ch1', 'ch2']);
    expect(r.story!.chapters[1].battle!.ambush).toBe(true);
    expect(storySummary(r.story!)).toBe('2 章、6 名人物（我方 3）、1 個結局');
    expect(playerCastAt(r.story!, 'ch1').map((c) => c.id)).toEqual(['liu_bei', 'zhao_yun']);
    expect(playerCastAt(r.story!, 'ch2').map((c) => c.id)).toContain('zhang_fei');
  });

  it('fixes loose input: names as speakers, Chinese terrain words, missing lord, bad ids', () => {
    const r = parseStory({
      title: '測試',
      characters: [
        { id: 'Hero One', name: '阿明', side: 'player' },
        { name: '老王', side: 'enemy' },
        { name: '' },
        { id: 'x', name: '路人', side: 'martian' },
      ],
      chapters: [
        { id: '1', title: '序章', summary: '開始', battle: { objective: 'nope', terrain: '河川、森林，山' , enemyLeaders: ['老王', '不存在'] }, before: [{ speaker: '阿明', text: '出發！' }, { speaker: '誰', text: '嗯' }, { text: '' }] },
        { title: '二', next: [{ chapter: 'ghost' }] },
      ],
    });
    const s = r.story!;
    expect(s.format).toBe(STORY_FORMAT);
    expect(s.characters.map((c) => c.id)).toEqual(['hero_one', 'char2', 'x']);
    expect(s.characters[0].role).toBe('lord');
    expect(s.characters[2].side).toBe('enemy');
    const ch = s.chapters[0];
    expect(ch.id).toBe('ch1_1');
    expect(ch.battle!.objective).toBe('defeat');
    expect(ch.battle!.terrain).toEqual(['river', 'forest', 'mountain']);
    expect(ch.battle!.enemyLeaders).toEqual(['char2']);
    expect(ch.before).toEqual([{ speaker: 'hero_one', text: '出發！' }, { speaker: '', text: '嗯' }]);
    expect(r.issues.some((i) => i.level === 'error' && /ghost/.test(i.text))).toBe(true);
    expect(r.issues.some((i) => /沒有指定主角/.test(i.text))).toBe(true);
    expect(r.issues.some((i) => /第 3 位人物沒有名字/.test(i.text))).toBe(true);
  });

  it('rejects what cannot be played', () => {
    expect(parseStory(null).story).toBeNull();
    expect(parseStory({ title: 'x', characters: [], chapters: [] }).story).toBeNull();
    expect(parseStoryText('{oops').issues[0].text).toMatch(/JSON/);
    const noPlayer = parseStory({ title: 'x', characters: [{ name: 'a', side: 'enemy' }], chapters: [{ title: 'c' }] });
    expect(noPlayer.issues.some((i) => i.level === 'error' && /我方/.test(i.text))).toBe(true);
    const future = parseStory({ ...example, format: 'other', version: 9 });
    expect(future.issues.filter((i) => i.level === 'warning').length).toBeGreaterThanOrEqual(2);
  });

  it('drops joins that point nowhere and warns about unset branch flags', () => {
    const r = parseStory({
      title: 't',
      characters: [{ name: 'a', side: 'player', role: 'lord' }, { name: 'b', side: 'enemy', joins: 'ch9' }],
      chapters: [{ id: 'ch1', title: '1', summary: 's', next: [{ chapter: 'ch1', ifFlag: 'Won Fast' }], flags: [{ flag: '' }] }],
    });
    expect(r.story!.characters[1].joins).toBeUndefined();
    expect(r.story!.chapters[0].next).toEqual([{ chapter: 'ch1', ifFlag: 'won_fast' }]);
    expect(r.issues.some((i) => /won_fast/.test(i.text))).toBe(true);
  });

  it('helpers', () => {
    expect(storyId('  Zhao Yun ', 'x')).toBe('zhao_yun');
    expect(storyId('趙雲', 'char3')).toBe('char3');
    expect(storyId('3rd', 'ch')).toBe('ch_3rd');
    expect(terrainTags(['castle', '關隘', 'swamp'])).toEqual(['castle', 'pass']);
  });
});

describe('bf-story JSON Schema stays in sync', () => {
  it('top level, character, brief and chapter fields', () => {
    const top: Required<BfStory> = { format: 'bf-story', version: 1, title: '', premise: '', setting: {}, tone: '', characters: [], chapters: [], source: {} };
    expect(Object.keys(schema.properties).sort()).toEqual(Object.keys(top).sort());
    expect(Object.keys(schema.$defs.character.properties).sort()).toEqual(['bio', 'deathQuote', 'id', 'joins', 'looks', 'name', 'role', 'side', 'stats']);
    expect(Object.keys(schema.$defs.brief.properties).sort()).toEqual(['allies', 'ambush', 'difficulty', 'enemyLeaders', 'goal', 'objective', 'objectiveText', 'terrain', 'terrainNote', 'turns']);
    expect(Object.keys(schema.$defs.chapter.properties).sort()).toEqual(['after', 'battle', 'before', 'ending', 'flags', 'id', 'next', 'summary', 'talks', 'tension', 'title']);
  });
});
