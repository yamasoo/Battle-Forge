import { describe, expect, it } from 'vitest';
import {
  createStudioProject,
  inferProjectKind,
  listStudioProjects,
  loadProjectPack,
} from '../src/studio/projectStore';
import { parseStudioHash } from '../src/studio/services';
import { validateStrategicCampaignPack } from '../src/strategy/pack';
import {
  buildStrategicAiPrompt,
  createStarterStrategicPack,
  generateRegionTacticalMapFromTags,
  runStrategicAiDraftWithRepair,
} from '../src/studio/strategicAiWriter';

describe('Phase C: Studio Grand-Strategy Workbench & KB/LLM Generator', () => {
  it('routes #/strategic to the strategic workbench', () => {
    expect(parseStudioHash('#/strategic')).toBe('strategic-map');
    expect(parseStudioHash('#/strategic?tab=ai')).toBe('strategic-map');
  });

  it('creates valid starter packs for both LOGH dual-faction and Three Kingdoms 3-faction', () => {
    const logh = createStarterStrategicPack({ genre: 'logh_dual' });
    expect(validateStrategicCampaignPack(logh)).toEqual([]);
    expect(logh.factions).toHaveLength(2);
    expect(logh.tacticalMode).toBe('turn_based_fleet');

    const tk = createStarterStrategicPack({ genre: 'three_kingdoms' });
    expect(validateStrategicCampaignPack(tk)).toEqual([]);
    expect(tk.factions).toHaveLength(3);
    expect(tk.tacticalMode).toBe('realtime');
  });

  it('procedurally builds compact 128x102 RLE and BF terrainPatches from semantic tags', () => {
    const map = generateRegionTacticalMapFromTags(2, ['corridor', 'nebula'], 'space');
    expect(map.cols).toBe(128);
    expect(map.rows).toBe(102);
    const totalCells = (map.rle ?? []).reduce((sum, v, idx) => (idx % 2 === 1 ? sum + v : sum), 0);
    expect(totalCells).toBe(128 * 102);
    expect(map.terrainPatches?.length).toBe(2);
    expect(map.terrainPatches?.some((p) => p.kind === 'nebula')).toBe(true);
  });

  it('injects mounted KB context into prompt and repairs invalid LLM drafts across rounds', async () => {
    const base = createStarterStrategicPack({ genre: 'three_kingdoms' });
    const prompt = buildStrategicAiPrompt(base, {
      title: '赤壁之戰',
      brief: '補充東吳水軍名將',
      genre: 'three_kingdoms',
      domain: 'land',
      tacticalMode: 'realtime',
      module: 'commanders',
      regionCount: 8,
      commanderCount: 2,
      knowledgeContext: '【CS知識庫】程普、黃蓋皆為東吳宿將，擅長長江水戰與火攻。',
    });
    expect(prompt).toContain('程普、黃蓋');

    let calls = 0;
    const res = await runStrategicAiDraftWithRepair(
      base,
      {
        title: '赤壁之戰',
        brief: '補充東吳水軍名將',
        genre: 'three_kingdoms',
        domain: 'land',
        tacticalMode: 'realtime',
        module: 'commanders',
        regionCount: 8,
        commanderCount: 2,
        knowledgeContext: '程普、黃蓋皆為東吳宿將。',
      },
      async (_p, prevErrors) => {
        calls += 1;
        if (calls === 1) {
          // Round 1 returns an invalid faction id to trigger automatic repair
          return JSON.stringify({
            commanders: [
              { id: 99, faction: 99, name: '黃蓋', alive: true, regionId: 5, stats: { leadership: 85, war: 84, int: 72, pol: 65, chr: 82 } },
            ],
          });
        }
        expect(prevErrors.length).toBeGreaterThan(0);
        return JSON.stringify({
          commanders: [
            { id: 99, faction: 2, name: '黃蓋', flagshipOrTitle: '武鋒中郎將', alive: true, regionId: 5, stats: { leadership: 85, war: 84, int: 72, pol: 65, chr: 82 } },
          ],
        });
      },
    );

    expect(res.ok).toBe(true);
    expect(res.rounds).toBe(2);
    expect(res.diff?.commandersDelta).toBe(1);
    expect(res.candidate?.commanders.some((c) => c.name === '黃蓋' && c.faction === 2)).toBe(true);
  });

  it('lists built-in Three Kingdoms and LOGH3 projects under strategic projectKind and supports strategic presets & routes', () => {
    const projects = listStudioProjects(null);
    const tactical = projects.filter((p) => p.projectKind === 'tactical');
    const strategic = projects.filter((p) => p.projectKind === 'strategic');

    expect(tactical.length).toBeGreaterThanOrEqual(4);
    expect(strategic.some((p) => p.id === 'builtin_strategic_three_kingdoms')).toBe(true);
    expect(strategic.some((p) => p.id === 'builtin_strategic_logh3')).toBe(true);

    const tkPack = loadProjectPack('builtin_strategic_three_kingdoms', null);
    expect(inferProjectKind(tkPack)).toBe('strategic');
    expect(tkPack.strategic?.regions.length).toBe(10);
    expect(tkPack.strategic?.tacticalMode).toBe('realtime');

    const loghPack = loadProjectPack('builtin_strategic_logh3', null);
    expect(inferProjectKind(loghPack)).toBe('strategic');
    expect(loghPack.strategic?.tacticalMode).toBe('turn_based_fleet');

    const created = createStudioProject({ name: '自訂戰國大戰略', preset: 'strategic_three_kingdoms' }, null);
    expect(created.meta.projectKind).toBe('strategic');
    expect(created.pack.strategic?.title).toBe('自訂戰國大戰略');

    expect(parseStudioHash('#/strategic')).toBe('strategic-map');
    expect(parseStudioHash('#/strategic-regions')).toBe('strategic-regions');
    expect(parseStudioHash('#/strategic-commanders')).toBe('strategic-commanders');
    expect(parseStudioHash('#/strategic-scenarios')).toBe('strategic-scenarios');
    expect(parseStudioHash('#/strategic-ai')).toBe('strategic-ai');
  });
});
