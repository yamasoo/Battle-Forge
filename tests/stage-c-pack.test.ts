import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import {
  cloneDataPack,
  CURRENT_PACK_FORMAT_VERSION,
  parseDataPack,
} from '../src/engine/forgeStore';
import { buildBfPackArchive, isZipBytes, readBfPackArchive } from '../src/engine/bfpack';
import {
  isChapterUnlocked,
  loadCampaignProgress,
  recordChapterVictory,
} from '../src/app/campaignProgress';
import type { CampaignSpec, DataPack } from '../src/types';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Stage C: Extended DataPack Schema & Backward Compatibility', () => {
  it('accepts legacy DataPack without optional Stage C fields', () => {
    const legacy = cloneDataPack(getDataPack('naval'));
    delete legacy.formatVersion;
    delete legacy.campaigns;
    delete legacy.assets;
    delete legacy.termPacks;
    delete legacy.presentation;

    const { pack, errors } = parseDataPack(legacy);
    expect(errors).toEqual([]);
    expect(pack).not.toBeNull();
  });

  it('validates extended campaigns, assets, termPacks and presentation', () => {
    const extended: DataPack = cloneDataPack(getDataPack('land'));
    const firstScenId = extended.scenarios[0].id;
    extended.formatVersion = CURRENT_PACK_FORMAT_VERSION;
    extended.assets = {
      bg_space: { id: 'bg_space', kind: 'background', uri: 'assets/bg.png', source: 'pack' },
    };
    extended.termPacks = {
      space_opera: {
        id: 'space_opera',
        name: '星海戰役名詞包',
        factions: { blue: '同盟艦隊', red: '帝國軍' },
      },
    };
    extended.presentation = {
      skin: 'space-opera',
      termPackId: 'space_opera',
      backgrounds: { [firstScenId]: 'bg_space' },
    };
    extended.campaigns = [
      {
        id: 'camp_01',
        title: '測試戰役',
        chapters: [
          { id: 'ch1', title: '第一章', scenarioId: firstScenId },
          { id: 'ch2', title: '第二章', scenarioId: firstScenId, unlockAfter: ['ch1'] },
        ],
      },
    ];

    const { pack, errors } = parseDataPack(extended);
    expect(errors).toEqual([]);
    expect(pack?.campaigns?.length).toBe(1);
    expect(pack?.presentation?.termPackId).toBe('space_opera');
  });

  it('rejects broken campaign scenario references and missing termPackId', () => {
    const bad = cloneDataPack(getDataPack('space'));
    bad.presentation = { skin: 'space-opera', termPackId: 'nonexistent_tp' };
    bad.campaigns = [
      {
        id: 'c1',
        title: '壞掉的戰役',
        chapters: [{ id: 'ch1', title: '未知關卡', scenarioId: 'missing_scenario' }],
      },
    ];

    const { pack, errors } = parseDataPack(bad);
    expect(pack).toBeNull();
    expect(errors.some((e) => e.includes('找不到指定的名詞包'))).toBe(true);
    expect(errors.some((e) => e.includes('指向不存在的劇本'))).toBe(true);
  });
});

describe('Stage C: .bfpack ZIP Archive Round-trip', () => {
  it('builds and reads a valid PKZIP .bfpack with manifest, pack.json, and assets', () => {
    const src = cloneDataPack(getDataPack('naval'));
    const sampleBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const { bytes, manifest } = buildBfPackArchive(src, { 'bg/sea.png': sampleBytes });

    expect(isZipBytes(bytes)).toBe(true);
    expect(manifest.formatVersion).toBe(CURRENT_PACK_FORMAT_VERSION);
    expect(manifest.domain).toBe('naval');

    const loaded = readBfPackArchive(bytes);
    expect(loaded.errors).toEqual([]);
    expect(loaded.pack?.rules.domain).toBe('naval');
    expect(loaded.manifest?.scenarioCount).toBe(src.scenarios.length);
    expect(Array.from(loaded.assets['bg/sea.png'] ?? [])).toEqual(Array.from(sampleBytes));
  });

  it('detects corrupted .bfpack bytes', () => {
    const src = cloneDataPack(getDataPack('naval'));
    const { bytes } = buildBfPackArchive(src);
    // Corrupt one byte inside pack.json payload
    const corrupted = bytes.slice();
    corrupted[Math.floor(corrupted.length / 2)] ^= 0xff;
    const loaded = readBfPackArchive(corrupted);
    expect(loaded.pack).toBeNull();
    expect(loaded.errors.length).toBeGreaterThan(0);
  });
});

describe('Stage C: Campaign Chapter Unlock & Progress', () => {
  it('unlocks subsequent chapter after clearing prerequisite chapter', () => {
    const store = memoryStorage();
    const campaign: CampaignSpec = {
      id: 'alliance_camp',
      title: '同盟遠征軍',
      chapters: [
        { id: 'ch1', title: '前哨遭遇戰', scenarioId: 's1' },
        { id: 'ch2', title: '決戰星域', scenarioId: 's2', unlockAfter: ['ch1'] },
      ],
    };

    const initial = loadCampaignProgress(campaign.id, store);
    expect(isChapterUnlocked(campaign, 'ch1', initial)).toBe(true);
    expect(isChapterUnlocked(campaign, 'ch2', initial)).toBe(false);

    const afterCh1 = recordChapterVictory(campaign.id, 'ch1', 2, store);
    expect(isChapterUnlocked(campaign, 'ch2', afterCh1)).toBe(true);
    expect(afterCh1.completed.ch1.bestStars).toBe(2);

    const improved = recordChapterVictory(campaign.id, 'ch1', 3, store);
    expect(improved.completed.ch1.wins).toBe(2);
    expect(improved.completed.ch1.bestStars).toBe(3);
  });
});
