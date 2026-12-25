import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { buildLoghAlliancePack } from '../src/data/loghAlliance';
import { ERA_CATALOG, importEraIntoPack } from '../src/data/eraCatalog';
import { BattleSimulation } from '../src/engine/simulation';
import { parseDataPack } from '../src/engine/forgeStore';
import { CAMPAIGN_SKILL_MARKDOWN, runCampaignQualityAudit } from '../src/studio/campaignSkill';
import { buildWizardStructuredDraft, parseInterviewTurnResponse } from '../src/studio/editors/setupWizard';
import {
  createStudioProject,
  deleteStudioProject,
  listStudioProjects,
  loadProjectPack,
  saveProjectPack,
} from '../src/studio/projectStore';
import { parseStudioHash } from '../src/studio/services';
import {
  applySharedBackgroundToPack,
  applySharedBgmToPack,
  applySharedCommanderToPack,
  applySharedTemplateToPack,
  loadSharedLibrary,
  saveBackgroundToShared,
  saveBgmToShared,
  saveCommanderToShared,
  saveTemplateToShared,
} from '../src/studio/sharedLibrary';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Studio Multi-Project Store & Campaign Skill Quality Audit', () => {
  it('creates, persists, lists, and deletes independent projects without overwriting built-ins', () => {
    const storage = makeMemoryStorage();
    const before = listStudioProjects(storage);
    expect(before.length).toBe(4);

    const { meta, pack } = createStudioProject(
      { name: '銀河帝國軍戰役集', preset: 'space_opera_land' },
      storage,
    );
    expect(meta.id.startsWith('proj_')).toBe(true);
    expect(pack.rules.title).toBe('銀河帝國軍戰役集');
    expect(pack.presentation?.skin).toBe('space-opera');

    pack.rules.subtitle = '已編輯副標題';
    const saveRes = saveProjectPack(meta.id, pack, storage);
    expect(saveRes.ok).toBe(true);

    const reloaded = loadProjectPack(meta.id, storage);
    expect(reloaded.rules.subtitle).toBe('已編輯副標題');

    const afterCreate = listStudioProjects(storage);
    expect(afterCreate.length).toBe(5);
    expect(afterCreate[0].id).toBe(meta.id);

    expect(deleteStudioProject(meta.id, storage)).toBe(true);
    expect(listStudioProjects(storage).length).toBe(4);
  });

  it('embeds SKILL.md and passes quality audit with zero failures on LoGH Alliance Pack', () => {
    expect(CAMPAIGN_SKILL_MARKDOWN).toContain('battle-forge-campaign-builder');
    const pack = buildLoghAlliancePack();
    const report = runCampaignQualityAudit(pack);
    expect(report.failures).toBe(0);
    expect(report.score).toBe(100);
  });

  it('generates a Skill-compliant 5-battle Empire campaign draft from Setup Wizard answers', () => {
    const base = buildLoghAlliancePack();
    const draft = buildWizardStructuredDraft(base, {
      projectTitle: '銀河英雄傳說：帝國軍戰役',
      era: '宇宙曆 796–799 年',
      blueFaction: '銀河帝國軍',
      redFaction: '自由行星同盟軍',
      blueFleetCmd: '萊因哈特·馮·羅嚴克拉姆',
      redFleetCmd: '楊威利',
      blueDivCmds: '米達麥亞、羅嚴塔爾、吉爾菲艾斯、畢典菲爾特、繆拉',
      redDivCmds: '比克古、阿典納瓦、費雪',
      shellMode: 'space_opera_land',
      chapterCount: 5,
      tone: 'mixed',
      chapterTitlesText: '第一章：亞斯提\n第二章：亞姆立札\n第三章：利普修達特\n第四章：蘭提馬里歐\n第五章：巴米利恩',
      extraNotes: '雙璧側翼突擊',
      knowledgeBase: '帝國軍戰役史',
      kbSourceLabel: '測試資料庫',
    });
    const parsed = parseDataPack(draft);
    expect(parsed.errors).toEqual([]);
    expect(draft.scenarios.length).toBe(5);
    expect(draft.campaigns?.[0]?.chapters.length).toBe(5);
    const audit = runCampaignQualityAudit(draft);
    expect(audit.failures).toBe(0);
    expect(audit.score).toBe(100);
  });

  it('parses LLM interactive interview turn JSON with options and extracted fields', () => {
    const raw = '```json\n{"question":"請問這套戰役你想以哪一方作為主角？","hint":"可依剛掛載的資料庫選擇","options":["銀河帝國軍（萊因哈特）","自由行星同盟軍（楊威利）"],"done":false,"summary":"","extracted":{"projectTitle":"銀河英雄傳說：帝國軍戰役","blueFaction":"銀河帝國軍","redFaction":"自由行星同盟軍","chapterCount":5,"chapterTitles":["第一章：亞斯提","第二章：亞姆立札"]}}\n```';
    const parsed = parseInterviewTurnResponse(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.question).toContain('哪一方');
    expect(parsed?.options.length).toBe(2);
    expect(parsed?.done).toBe(false);
    expect(parsed?.extracted.blueFaction).toBe('銀河帝國軍');
    expect(parsed?.extracted.chapterTitlesText).toBe('第一章：亞斯提\n第二章：亞姆立札');
  });

  it('provides 6 naval eras, 10 land eras, space/LoGH expansions and imports cleanly into a pack', () => {
    const navalEras = ERA_CATALOG.filter((e) => e.category === 'naval');
    const landEras = ERA_CATALOG.filter((e) => e.category === 'land');
    expect(navalEras.length).toBe(6);
    expect(landEras.length).toBe(10);
    const pack = buildLoghAlliancePack();
    const res = importEraIntoPack(pack, 'land_late_ming');
    expect(res).not.toBeNull();
    expect(res?.addedTemplates).toBeGreaterThanOrEqual(4);
    expect(parseDataPack(pack).errors).toEqual([]);
  });

  it('activates commander tactical skills in BattleSimulation with buff & cooldown', () => {
    const pack = buildLoghAlliancePack();
    const sim = new BattleSimulation(pack, 0, 2026);
    const skills = sim.getAvailableSkills('blue');
    expect(skills.length).toBeGreaterThan(0);
    const first = skills[0];
    const ok = sim.activateCommanderSkill('blue', first.skill.id);
    expect(ok).toBe(true);
    const after = sim.getAvailableSkills('blue').find((s) => s.skill.id === first.skill.id);
    expect(after?.activeRemaining).toBeGreaterThan(0);
    expect(after?.cooldownRemaining).toBeGreaterThan(0);
    // Cannot re-trigger while on cooldown
    expect(sim.activateCommanderSkill('blue', first.skill.id)).toBe(false);
  });

  it('ships enriched historical naval, land, space, and 8-battle LoGH packs that all validate and simulate', () => {
    const naval = getDataPack('naval');
    expect(parseDataPack(naval).errors).toEqual([]);
    expect(naval.scenarios.some((s) => s.id === 'naval_yalu_1894')).toBe(true);
    expect(naval.scenarios.some((s) => s.id === 'naval_tsushima_1905')).toBe(true);
    expect(naval.scenarios.some((s) => s.id === 'naval_jutland_1916')).toBe(true);

    const land = getDataPack('land');
    expect(parseDataPack(land).errors).toEqual([]);
    expect(land.scenarios.some((s) => s.id === 'land_hulao_621')).toBe(true);
    expect(land.scenarios.some((s) => s.id === 'land_ningyuan_1626')).toBe(true);
    expect(land.scenarios.some((s) => s.id === 'land_nagashino_1575')).toBe(true);
    expect(land.scenarios.some((s) => s.id === 'land_austerlitz_1805')).toBe(true);
    expect(land.scenarios.some((s) => s.id === 'land_rorkes_drift_1879')).toBe(true);

    const space = getDataPack('space');
    expect(parseDataPack(space).errors).toEqual([]);
    expect(space.scenarios.some((s) => s.id === 'space_ganymede_siege')).toBe(true);

    // Smoke-step every newly added historical battle for 10 ticks
    for (const [pack, ids] of [
      [naval, ['naval_yalu_1894', 'naval_tsushima_1905', 'naval_jutland_1916', 'naval_denmark_strait_1941']],
      [land, ['land_hulao_621', 'land_ningyuan_1626', 'land_nagashino_1575', 'land_austerlitz_1805', 'land_rorkes_drift_1879']],
      [space, ['space_ganymede_siege']],
    ] as const) {
      for (const id of ids) {
        const sc = pack.scenarios.find((s) => s.id === id)!;
        const sim = new BattleSimulation(pack, sc, 42);
        for (let i = 0; i < 10; i++) sim.step(1 / 30);
        expect(sim.entities.length).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('stores and copies shared assets across projects with Copy-on-Apply isolation', () => {
    const store = makeMemoryStorage();
    expect(parseStudioHash('#/shared')).toBe('shared');

    const navalPack = JSON.parse(JSON.stringify(getDataPack('naval')));
    const landPack = JSON.parse(JSON.stringify(getDataPack('land')));

    // Save background, BGM, unit template (with weapons), and commander into shared library
    const bgRes = saveBackgroundToShared({ label: '共用星海背景', uri: 'data:image/png;base64,AAA=' }, store);
    const bgmRes = saveBgmToShared({ label: '共用交響曲.flac', uri: 'data:audio/flac;base64,BBB=', source: 'inline' }, store);
    const tplId = Object.keys(navalPack.templates)[0];
    const tplRes = saveTemplateToShared(navalPack, tplId, store);
    const firstCmd = Object.values(navalPack.commanders)[0];
    const cmdRes = saveCommanderToShared(firstCmd as never, store);

    const lib = loadSharedLibrary(store);
    expect(lib.backgrounds.length).toBe(1);
    expect(lib.bgm.length).toBe(1);
    expect(lib.templates.length).toBe(1);
    expect(lib.commanders.length).toBe(1);

    // Copy-on-Apply into a different project (landPack)
    applySharedBackgroundToPack(landPack, bgRes.item, 'default');
    applySharedBgmToPack(landPack, bgmRes.item, 'battle', landPack.scenarios[0].id);
    applySharedTemplateToPack(landPack, tplRes.item!);
    applySharedCommanderToPack(landPack, cmdRes.item);

    // Mutating the copied commander in landPack must NOT mutate the shared library entry
    landPack.commanders[cmdRes.item.commander.id].name = '已改名將領';
    expect(loadSharedLibrary(store).commanders[0].commander.name).toBe(cmdRes.item.commander.name);
    expect(landPack.presentation.backgrounds.default).toContain('shared_bg_');
    expect(landPack.presentation.scenarioBgm[landPack.scenarios[0].id].battle).toContain('shared_bgm_');
    expect(parseDataPack(landPack).errors).toEqual([]);
  });
});
