import { describe, expect, it } from 'vitest';
import { buildLoghAlliancePack } from '../src/data/loghAlliance';
import { parseDataPack } from '../src/engine/forgeStore';
import { CAMPAIGN_SKILL_MARKDOWN, runCampaignQualityAudit } from '../src/studio/campaignSkill';
import { buildWizardStructuredDraft } from '../src/studio/editors/setupWizard';
import {
  createStudioProject,
  deleteStudioProject,
  listStudioProjects,
  loadProjectPack,
  saveProjectPack,
} from '../src/studio/projectStore';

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
    expect(before.length).toBe(3);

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
    expect(afterCreate.length).toBe(4);
    expect(afterCreate[0].id).toBe(meta.id);

    expect(deleteStudioProject(meta.id, storage)).toBe(true);
    expect(listStudioProjects(storage).length).toBe(3);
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
});
