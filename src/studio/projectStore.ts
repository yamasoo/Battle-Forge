import { getDataPack } from '../data';
import { buildLoghAlliancePack } from '../data/loghAlliance';
import { THREE_KINGDOMS_STRATEGIC_PACK } from '../data/threeKingdomsStrategic';
import { buildBuiltinBgmAssets } from '../audio/builtinBgm';
import { getStudioStorage } from './storageBackend';
import {
  cloneDataPack,
  CURRENT_PACK_FORMAT_VERSION,
  parseDataPack,
  savePackOverride,
  setItemWithQuotaRetry,
} from '../engine/forgeStore';
import type { DataPack, DomainId } from '../types';
import { createStarterStrategicPack } from './strategicAiWriter';

export type ProjectKind = 'tactical' | 'strategic';

export interface StudioProjectMeta {
  id: string;
  name: string;
  projectKind: ProjectKind;
  domain: DomainId;
  skin: string;
  scenarioCount: number;
  regionCount?: number;
  updatedAt: string;
  builtIn?: boolean;
}

export type NewProjectPreset =
  | 'naval'
  | 'land'
  | 'space'
  | 'space_opera_land'
  | 'strategic_three_kingdoms'
  | 'strategic_logh_turn'
  | 'strategic_space_realtime'
  | 'clone_current';

export function inferProjectKind(pack: Pick<DataPack, 'strategic'>): ProjectKind {
  return pack.strategic ? 'strategic' : 'tactical';
}

const INDEX_KEY = 'bf.studio.projects.index.v1';
const PACK_PREFIX = 'bf.studio.projects.pack.v1.';
const ACTIVE_KEY = 'bf.studio.projects.active.v1';

const BUILTIN_IDS = {
  naval: 'builtin_naval',
  land: 'builtin_land',
  space: 'builtin_space',
  logh_alliance: 'builtin_logh_alliance',
  strategic_three_kingdoms: 'builtin_strategic_three_kingdoms',
  strategic_logh3: 'builtin_strategic_logh3',
} as const;

type BuiltInProjectKey = keyof typeof BUILTIN_IDS;

function getStorage(storage?: Storage | null): Storage | null {
  if (storage) return storage;
  return getStudioStorage();
}


function buildStrategicThreeKingdomsProjectPack(): DataPack {
  const base = cloneDataPack(getDataPack('land'));
  base.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  base.rules.title = '三國群雄・十城大戰略';
  base.rules.subtitle = '10 城池 3 勢力（魏／蜀／吳）× Battle-Forge 30Hz 即時陸戰會戰';
  base.rules.tacticalMode = 'realtime';
  const easternBgm = buildBuiltinBgmAssets('eastern_war', '東方戰鼓・五聲古戰場');
  base.assets = {
    builtin_bg_tk_tactical: {
      id: 'builtin_bg_tk_tactical',
      kind: 'background',
      uri: './assets/builtin/backgrounds/tk_tactical_bg.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '三國群雄・戰場底圖',
    },
    builtin_map_tk: {
      id: 'builtin_map_tk',
      kind: 'background',
      uri: './assets/builtin/backgrounds/tk_strategic_map.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '三國群雄・大戰略輿圖',
    },
    builtin_cutin_tk: {
      id: 'builtin_cutin_tk',
      kind: 'background',
      uri: './assets/builtin/backgrounds/tk_cutin.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '三國群雄・會戰 Cut-in',
    },
    unit_infantry: {
      id: 'unit_infantry',
      kind: 'sprite',
      uri: './assets/builtin/sprites/tk_infantry.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '三國重步兵精靈圖',
    },
    unit_cavalry: {
      id: 'unit_cavalry',
      kind: 'sprite',
      uri: './assets/builtin/sprites/tk_cavalry.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '三國鐵騎精靈圖',
    },
    unit_artillery: {
      id: 'unit_artillery',
      kind: 'sprite',
      uri: './assets/builtin/sprites/tk_artillery.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '三國投石車精靈圖',
    },
    unit_longbowmen: {
      id: 'unit_longbowmen',
      kind: 'sprite',
      uri: './assets/builtin/sprites/tk_longbowmen.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '三國勁弩手精靈圖',
    },
    ...easternBgm.assets,
  };
  base.presentation = {
    ...(base.presentation ?? {}),
    bgmProfile: 'eastern_war',
    backgrounds: {
      default: 'builtin_bg_tk_tactical',
    },
    bgm: easternBgm.bgm,
  };
  base.strategic = JSON.parse(JSON.stringify(THREE_KINGDOMS_STRATEGIC_PACK));
  return base;
}

function buildStrategicLogh3ProjectPack(): DataPack {
  const base = cloneDataPack(getDataPack('space'));
  base.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  base.rules.title = '星海雙迴廊・大戰略示範範本';
  base.rules.subtitle = '6 星域 × 雙勢力 × 4 位示範提督 × 回合制 41 槽位艦隊會戰（純 JSON 精簡教學範本，非完整 18 星域戰役）';
  base.rules.tacticalMode = 'turn_based_fleet';
  const symphonicBgm = buildBuiltinBgmAssets('symphonic_space', '古典交響・星海史詩');
  base.assets = {
    ...(base.assets ?? {}),
    builtin_bg_logh_tactical: {
      id: 'builtin_bg_logh_tactical',
      kind: 'background',
      uri: './assets/builtin/backgrounds/logh_tactical_bg.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說・戰場底圖',
    },
    builtin_map_logh: {
      id: 'builtin_map_logh',
      kind: 'background',
      uri: './assets/builtin/backgrounds/logh_strategic_map.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說・大戰略輿圖',
    },
    builtin_cutin_logh: {
      id: 'builtin_cutin_logh',
      kind: 'background',
      uri: './assets/builtin/backgrounds/logh_cutin.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說・會戰 Cut-in',
    },
    ...symphonicBgm.assets,
  };
  base.presentation = {
    ...(base.presentation ?? {}),
    skin: 'space-opera',
    bgmProfile: 'symphonic_space',
    backgrounds: {
      default: 'builtin_bg_logh_tactical',
    },
    bgm: symphonicBgm.bgm,
  };
  const strategic = createStarterStrategicPack({
    title: '星海雙迴廊・大戰略示範範本（6 星域 × 41 槽位回合制）',
    genre: 'logh_dual',
    domain: 'space',
    tacticalMode: 'turn_based_fleet',
  });
  const builtinPortraitMap: Record<number, string> = {
    0: './assets/builtin/portraits/logh_empire_01.png',
    1: './assets/builtin/portraits/logh_empire_02.png',
    10: './assets/builtin/portraits/logh_alliance_01.png',
    11: './assets/builtin/portraits/logh_alliance_02.png',
  };
  strategic.assets = [
    ...(strategic.assets ?? []),
    {
      id: 'builtin_map_logh',
      kind: 'strategy_map',
      path: './assets/builtin/backgrounds/logh_strategic_map.png',
      localOnly: false,
    },
    {
      id: 'builtin_cutin_logh',
      kind: 'material',
      path: './assets/builtin/backgrounds/logh_cutin.png',
      localOnly: false,
    },
    ...strategic.commanders
      .filter((c) => builtinPortraitMap[c.id])
      .map((c) => {
        const assetId = `portrait_cmd_${c.id}`;
        c.portraitAssetId = assetId;
        return {
          id: assetId,
          kind: 'portrait' as const,
          path: builtinPortraitMap[c.id],
          localOnly: false,
        };
      }),
  ];
  base.strategic = strategic;
  return base;
}

function getDefaultBuiltInPack(key: BuiltInProjectKey): DataPack {
  if (key === 'logh_alliance') return buildLoghAlliancePack();
  if (key === 'strategic_three_kingdoms') return buildStrategicThreeKingdomsProjectPack();
  if (key === 'strategic_logh3') return buildStrategicLogh3ProjectPack();
  return cloneDataPack(getDataPack(key));
}

function loadBuiltInSavedPack(key: BuiltInProjectKey, _storage?: Storage | null): DataPack {
  // Built-in templates are read-only and always come from code, so a newer version's art and
  // music are never hidden behind a copy the browser saved under an older version. Old saved
  // copies are moved into normal projects by migrateLegacyBuiltInSaves().
  return getDefaultBuiltInPack(key);
}

/**
 * Earlier versions let you edit built-in templates in place and saved that copy in the
 * browser. That copy then overrode the template forever, hiding newer bundled art/BGM.
 * Move each such copy into an ordinary project called「…（舊版存檔）」so nothing is lost,
 * then remove the stale slot. Returns the names of the projects created.
 */
export function migrateLegacyBuiltInSaves(storage?: Storage | null): string[] {
  const store = getStorage(storage);
  if (!store) return [];
  const created: string[] = [];
  for (const key of Object.keys(BUILTIN_IDS) as BuiltInProjectKey[]) {
    const slotKey = `${PACK_PREFIX}${BUILTIN_IDS[key]}`;
    const raw = store.getItem(slotKey);
    if (!raw) continue;
    let legacy: DataPack | null = null;
    try {
      legacy = parseDataPack(JSON.parse(raw)).pack;
    } catch {
      legacy = null;
    }
    if (legacy && JSON.stringify(legacy) !== JSON.stringify(getDefaultBuiltInPack(key))) {
      const baseName = legacy.rules.title || legacy.strategic?.title || BUILTIN_IDS[key];
      try {
        const res = createStudioProject({ name: `${baseName}（舊版存檔）`, preset: 'clone_current', currentPack: legacy }, store);
        created.push(res.meta.name);
      } catch {
        continue; // storage full: keep the slot so the data survives; try again next launch
      }
    }
    store.removeItem(slotKey);
  }
  if (created.length > 0) saveActiveProjectId(BUILTIN_IDS.naval, store);
  return created;
}

function makeBuiltInMeta(key: BuiltInProjectKey, storage?: Storage | null): StudioProjectMeta {
  const effective = loadBuiltInSavedPack(key, storage);
  const projectKind = inferProjectKind(effective);
  return {
    id: BUILTIN_IDS[key],
    name:
      projectKind === 'strategic'
        ? effective.rules.title || effective.strategic?.title || key
        : effective.campaigns?.[0]?.title || effective.rules.title,
    projectKind,
    domain: effective.rules.domain,
    skin: effective.presentation?.skin ?? 'default',
    scenarioCount:
      projectKind === 'strategic'
        ? effective.strategic?.scenarios.length ?? effective.scenarios.length
        : effective.scenarios.length,
    regionCount: effective.strategic?.regions.length,
    updatedAt: new Date(0).toISOString(),
    builtIn: true,
  };
}

export function isBuiltInProjectId(id: string): DomainId | null {
  if (id === BUILTIN_IDS.naval) return 'naval';
  if (id === BUILTIN_IDS.land) return 'land';
  if (id === BUILTIN_IDS.space) return 'space';
  if (id === BUILTIN_IDS.logh_alliance) return 'land';
  if (id === BUILTIN_IDS.strategic_three_kingdoms) return 'land';
  if (id === BUILTIN_IDS.strategic_logh3) return 'space';
  return null;
}

function getBuiltInKey(id: string): BuiltInProjectKey | null {
  if (id === BUILTIN_IDS.naval) return 'naval';
  if (id === BUILTIN_IDS.land) return 'land';
  if (id === BUILTIN_IDS.space) return 'space';
  if (id === BUILTIN_IDS.logh_alliance) return 'logh_alliance';
  if (id === BUILTIN_IDS.strategic_three_kingdoms) return 'strategic_three_kingdoms';
  if (id === BUILTIN_IDS.strategic_logh3) return 'strategic_logh3';
  return null;
}

export function listStudioProjects(storage?: Storage | null): StudioProjectMeta[] {
  const store = getStorage(storage);
  const builtIns: StudioProjectMeta[] = [
    makeBuiltInMeta('logh_alliance', store),
    makeBuiltInMeta('naval', store),
    makeBuiltInMeta('land', store),
    makeBuiltInMeta('space', store),
    makeBuiltInMeta('strategic_three_kingdoms', store),
    makeBuiltInMeta('strategic_logh3', store),
  ];
  if (!store) return builtIns;
  try {
    const raw = store.getItem(INDEX_KEY);
    if (!raw) return builtIns;
    const custom = JSON.parse(raw) as Array<Partial<StudioProjectMeta>>;
    if (!Array.isArray(custom)) return builtIns;
    const normalized: StudioProjectMeta[] = custom
      .filter((p): p is Partial<StudioProjectMeta> & { id: string } => Boolean(p && p.id && !p.builtIn))
      .map((p) => ({
        id: p.id,
        name: p.name ?? p.id,
        projectKind: p.projectKind === 'strategic' ? 'strategic' : 'tactical',
        domain: p.domain ?? 'naval',
        skin: p.skin ?? 'default',
        scenarioCount: p.scenarioCount ?? 0,
        regionCount: p.regionCount,
        updatedAt: p.updatedAt ?? new Date(0).toISOString(),
      }));
    return [...normalized, ...builtIns];
  } catch {
    return builtIns;
  }
}

function saveCustomIndex(customList: StudioProjectMeta[], storage?: Storage | null): void {
  const store = getStorage(storage);
  if (!store) return;
  // Let failures propagate: a silently stale index hides projects that were in fact saved.
  setItemWithQuotaRetry(store, INDEX_KEY, JSON.stringify(customList));
}

export function loadActiveProjectId(storage?: Storage | null): string {
  const store = getStorage(storage);
  const saved = store?.getItem(ACTIVE_KEY);
  if (saved) return saved;
  return BUILTIN_IDS.naval;
}

export function saveActiveProjectId(id: string, storage?: Storage | null): void {
  const store = getStorage(storage);
  try {
    store?.setItem(ACTIVE_KEY, id);
  } catch {
    // ignore
  }
}

export function loadProjectPack(id: string, storage?: Storage | null): DataPack {
  const builtInKey = getBuiltInKey(id);
  if (builtInKey) {
    return loadBuiltInSavedPack(builtInKey, storage);
  }
  const store = getStorage(storage);
  if (store) {
    try {
      const raw = store.getItem(`${PACK_PREFIX}${id}`);
      if (raw) {
        const parsed = parseDataPack(JSON.parse(raw));
        if (parsed.pack) return parsed.pack;
      }
    } catch {
      // fall through
    }
  }
  return cloneDataPack(getDataPack('naval'));
}

export function saveProjectPack(
  id: string,
  pack: DataPack,
  storage?: Storage | null,
): { ok: boolean; error?: string } {
  const builtInKey = getBuiltInKey(id);
  // Mirror the active pack into the domain override so the Runtime preview iframe picks it up.
  // No `_backup` copy here: Studio has its own undo history, and a third copy of a large pack
  // is what used to fill the ~5 MB browser quota.
  const overrideRes = savePackOverride(pack.rules.domain, pack, { backup: false });
  const store = getStorage(storage);
  if (!store) return overrideRes;
  // Built-ins are read-only: only the preview mirror above is written for them.
  if (builtInKey) return overrideRes;
  try {
    setItemWithQuotaRetry(store, `${PACK_PREFIX}${id}`, JSON.stringify(pack));
    const all = listStudioProjects(store).filter((p) => !p.builtIn);
    const idx = all.findIndex((p) => p.id === id);
    const projectKind = inferProjectKind(pack);
    const nextMeta: StudioProjectMeta = {
      id,
      name:
        projectKind === 'strategic'
          ? pack.rules.title || pack.strategic?.title || id
          : pack.campaigns?.[0]?.title || pack.rules.title || id,
      projectKind,
      domain: pack.rules.domain,
      skin: pack.presentation?.skin ?? 'default',
      scenarioCount:
        projectKind === 'strategic'
          ? pack.strategic?.scenarios.length ?? pack.scenarios.length
          : pack.scenarios.length,
      regionCount: pack.strategic?.regions.length,
      updatedAt: new Date().toISOString(),
    };
    if (idx >= 0) all[idx] = nextMeta;
    else all.unshift(nextMeta);
    saveCustomIndex(all, store);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function createStudioProject(
  opts: { name: string; preset: NewProjectPreset; currentPack?: DataPack },
  storage?: Storage | null,
): { meta: StudioProjectMeta; pack: DataPack } {
  const cleanName = opts.name.trim() || '未命名獨立戰役專案';
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);
  const id = `proj_${slug || 'custom'}_${Date.now().toString(36)}`;

  let pack: DataPack;
  if (opts.preset === 'clone_current' && opts.currentPack) {
    pack = cloneDataPack(opts.currentPack);
    pack.rules.title = cleanName;
    if (pack.strategic) pack.strategic.title = cleanName;
  } else if (opts.preset === 'strategic_three_kingdoms') {
    pack = buildStrategicThreeKingdomsProjectPack();
    pack.rules.title = cleanName;
    if (pack.strategic) {
      pack.strategic.id = `strat_${id}`;
      pack.strategic.title = cleanName;
    }
  } else if (opts.preset === 'strategic_logh_turn') {
    pack = buildStrategicLogh3ProjectPack();
    pack.rules.title = cleanName;
    if (pack.strategic) {
      pack.strategic.id = `strat_${id}`;
      pack.strategic.title = cleanName;
    }
  } else if (opts.preset === 'strategic_space_realtime') {
    pack = cloneDataPack(getDataPack('space'));
    pack.formatVersion = CURRENT_PACK_FORMAT_VERSION;
    pack.rules.title = cleanName;
    pack.rules.subtitle = '即時宇宙大戰略專案';
    pack.rules.tacticalMode = 'realtime';
    pack.strategic = createStarterStrategicPack({
      title: cleanName,
      genre: 'logh_dual',
      domain: 'space',
      tacticalMode: 'realtime',
    });
  } else if (opts.preset === 'space_opera_land') {
    pack = buildLoghAlliancePack();
    pack.rules.title = cleanName;
    pack.rules.subtitle = '宇宙外殼 × 陣列物理獨立戰役專案';
    if (pack.campaigns?.[0]) {
      pack.campaigns[0].id = `camp_${id}`;
      pack.campaigns[0].title = cleanName;
    }
  } else {
    const domain: DomainId = opts.preset === 'land' ? 'land' : opts.preset === 'space' ? 'space' : 'naval';
    pack = cloneDataPack(getDataPack(domain));
    pack.formatVersion = CURRENT_PACK_FORMAT_VERSION;
    pack.rules.title = cleanName;
    pack.rules.subtitle = '自訂獨立戰役專案';
    const firstSc = pack.scenarios[0];
    pack.campaigns = firstSc
      ? [
          {
            id: `camp_${id}`,
            title: cleanName,
            subtitle: '多章節連續戰役',
            description: `${cleanName} 戰役集`,
            chapters: [
              {
                id: 'ch_1',
                title: `第一章：${firstSc.name}`,
                scenarioId: firstSc.id,
                briefing: firstSc.description,
                debriefWin: '我軍達成戰略目標，順利推進至下一階段！',
                debriefLose: '我軍未能達成目標，請調整陣型後再戰。',
                seed: 2026,
              },
            ],
          },
        ]
      : [];
  }

  const saved = saveProjectPack(id, pack, storage);
  if (!saved.ok) {
    throw new Error(`無法儲存新專案：${saved.error ?? '未知錯誤'}`);
  }
  saveActiveProjectId(id, storage);
  const projectKind = inferProjectKind(pack);
  const meta: StudioProjectMeta = {
    id,
    name: cleanName,
    projectKind,
    domain: pack.rules.domain,
    skin: pack.presentation?.skin ?? 'default',
    scenarioCount:
      projectKind === 'strategic'
        ? pack.strategic?.scenarios.length ?? pack.scenarios.length
        : pack.scenarios.length,
    regionCount: pack.strategic?.regions.length,
    updatedAt: new Date().toISOString(),
  };
  return { meta, pack };
}

export function resetBuiltInProject(id: string, storage?: Storage | null): DataPack | null {
  const key = getBuiltInKey(id);
  if (!key) return null;
  const store = getStorage(storage);
  try {
    store?.removeItem(`${PACK_PREFIX}${id}`);
  } catch {
    // ignore
  }
  const fresh = getDefaultBuiltInPack(key);
  savePackOverride(fresh.rules.domain, fresh);
  return fresh;
}

export function deleteStudioProject(id: string, storage?: Storage | null): boolean {
  if (isBuiltInProjectId(id)) return false;
  const store = getStorage(storage);
  if (!store) return false;
  try {
    store.removeItem(`${PACK_PREFIX}${id}`);
    const remaining = listStudioProjects(store).filter((p) => !p.builtIn && p.id !== id);
    saveCustomIndex(remaining, store);
    if (loadActiveProjectId(store) === id) {
      saveActiveProjectId(BUILTIN_IDS.naval, store);
    }
    return true;
  } catch {
    return false;
  }
}
