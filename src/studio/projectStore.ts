import { getDataPack } from '../data';
import { buildLoghAlliancePack } from '../data/loghAlliance';
import { THREE_KINGDOMS_STRATEGIC_PACK } from '../data/threeKingdomsStrategic';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION, parseDataPack, savePackOverride } from '../engine/forgeStore';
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
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

function buildStrategicThreeKingdomsProjectPack(): DataPack {
  const base = cloneDataPack(getDataPack('land'));
  base.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  base.rules.title = '三國群雄・十城大戰略';
  base.rules.subtitle = '10 城池 3 勢力（魏／蜀／吳）× Battle-Forge 30Hz 即時陸戰會戰';
  base.rules.tacticalMode = 'realtime';
  base.presentation = {
    ...(base.presentation ?? {}),
    bgmProfile: 'eastern_war',
  };
  base.strategic = JSON.parse(JSON.stringify(THREE_KINGDOMS_STRATEGIC_PACK));
  return base;
}

function buildStrategicLogh3ProjectPack(): DataPack {
  const base = cloneDataPack(getDataPack('space'));
  base.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  base.rules.title = '銀河英雄傳說 III・大戰略模式';
  base.rules.subtitle = '帝國×同盟星系大戰略 × 回合制 41 槽位艦隊會戰（純 JSON 公開範本）';
  base.rules.tacticalMode = 'turn_based_fleet';
  base.assets = {
    ...(base.assets ?? {}),
    shared_bg_disk_bac_1798335943760_7072: {
      id: 'shared_bg_disk_bac_1798335943760_7072',
      kind: 'background',
      uri: './api/shared-assets/file?path=backgrounds%2Fdisk_bac_1798335943760_7072.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說：自由行星同盟軍戰役集_戰場底圖',
    },
    shared_map_disk_bac_1798335940847_9376: {
      id: 'shared_map_disk_bac_1798335940847_9376',
      kind: 'background',
      uri: './api/shared-assets/file?path=backgrounds%2Fdisk_bac_1798335940847_9376.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說：自由行星同盟軍戰役集_戰略輿圖',
    },
  };
  base.presentation = {
    ...(base.presentation ?? {}),
    skin: 'space-opera',
    bgmProfile: 'symphonic_space',
    backgrounds: {
      ...(base.presentation?.backgrounds ?? {}),
      default: 'shared_bg_disk_bac_1798335943760_7072',
    },
  };
  const strategic = createStarterStrategicPack({
    title: '銀河英雄傳說 III・雙迴廊大戰略',
    genre: 'logh_dual',
    domain: 'space',
    tacticalMode: 'turn_based_fleet',
  });
  const sharedPortraitMap: Record<number, string> = {
    0: './api/shared-assets/file?path=portraits%2Fdisk_por_1798334784371_3743.png',
    1: './api/shared-assets/file?path=portraits%2Fdisk_por_1798334784376_6473.png',
    10: './api/shared-assets/file?path=portraits%2Fdisk_por_1798334763304_9066.png',
    11: './api/shared-assets/file?path=portraits%2Fdisk_por_1798334763310_0327.png',
  };
  strategic.assets = [
    ...(strategic.assets ?? []),
    {
      id: 'shared_map_disk_bac_1798335940847_9376',
      kind: 'strategy_map',
      path: './api/shared-assets/file?path=backgrounds%2Fdisk_bac_1798335940847_9376.png',
      localOnly: true,
    },
    ...strategic.commanders
      .filter((c) => sharedPortraitMap[c.id])
      .map((c) => {
        const assetId = `portrait_cmd_${c.id}`;
        c.portraitAssetId = assetId;
        return {
          id: assetId,
          kind: 'portrait' as const,
          path: sharedPortraitMap[c.id],
          localOnly: true,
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

function loadBuiltInSavedPack(key: BuiltInProjectKey, storage?: Storage | null): DataPack {
  const store = getStorage(storage);
  const id = BUILTIN_IDS[key];
  if (store) {
    try {
      const raw = store.getItem(`${PACK_PREFIX}${id}`);
      if (raw) {
        const parsed = parseDataPack(JSON.parse(raw));
        if (parsed.pack) return parsed.pack;
      }
    } catch {
      // ignore corrupted slot
    }
  }
  return getDefaultBuiltInPack(key);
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
  try {
    store.setItem(INDEX_KEY, JSON.stringify(customList));
  } catch {
    // ignore storage quota errors
  }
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
  // Always mirror active pack into domain override so Runtime preview iframe picks it up immediately.
  const overrideRes = savePackOverride(pack.rules.domain, pack);
  const store = getStorage(storage);
  if (!store) return overrideRes;
  try {
    store.setItem(`${PACK_PREFIX}${id}`, JSON.stringify(pack));
    if (builtInKey) {
      return overrideRes;
    }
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

  saveProjectPack(id, pack, storage);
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
