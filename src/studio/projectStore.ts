import { getDataPack } from '../data';
import { buildLoghAlliancePack } from '../data/loghAlliance';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION, loadPackOverride, parseDataPack, savePackOverride } from '../engine/forgeStore';
import type { DataPack, DomainId } from '../types';

export interface StudioProjectMeta {
  id: string;
  name: string;
  domain: DomainId;
  skin: string;
  scenarioCount: number;
  updatedAt: string;
  builtIn?: boolean;
}

export type NewProjectPreset = 'naval' | 'land' | 'space' | 'space_opera_land' | 'clone_current';

const INDEX_KEY = 'bf.studio.projects.index.v1';
const PACK_PREFIX = 'bf.studio.projects.pack.v1.';
const ACTIVE_KEY = 'bf.studio.projects.active.v1';

const BUILTIN_IDS: Record<DomainId, string> = {
  naval: 'builtin_naval',
  land: 'builtin_land',
  space: 'builtin_space',
};

function getStorage(storage?: Storage | null): Storage | null {
  if (storage) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

function makeBuiltInMeta(domain: DomainId): StudioProjectMeta {
  const effective = loadPackOverride(domain) ?? getDataPack(domain);
  return {
    id: BUILTIN_IDS[domain],
    name: effective.rules.title,
    domain,
    skin: effective.presentation?.skin ?? 'default',
    scenarioCount: effective.scenarios.length,
    updatedAt: new Date(0).toISOString(),
    builtIn: true,
  };
}

export function isBuiltInProjectId(id: string): DomainId | null {
  if (id === BUILTIN_IDS.naval) return 'naval';
  if (id === BUILTIN_IDS.land) return 'land';
  if (id === BUILTIN_IDS.space) return 'space';
  return null;
}

export function listStudioProjects(storage?: Storage | null): StudioProjectMeta[] {
  const store = getStorage(storage);
  const builtIns: StudioProjectMeta[] = [
    makeBuiltInMeta('naval'),
    makeBuiltInMeta('land'),
    makeBuiltInMeta('space'),
  ];
  if (!store) return builtIns;
  try {
    const raw = store.getItem(INDEX_KEY);
    if (!raw) return builtIns;
    const custom = JSON.parse(raw) as StudioProjectMeta[];
    if (!Array.isArray(custom)) return builtIns;
    return [...custom.filter((p) => p && p.id && !p.builtIn), ...builtIns];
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
  const builtInDomain = isBuiltInProjectId(id);
  if (builtInDomain) {
    return loadPackOverride(builtInDomain) ?? cloneDataPack(getDataPack(builtInDomain));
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
  const builtInDomain = isBuiltInProjectId(id);
  // Always mirror active pack into domain override so Runtime preview iframe picks it up immediately.
  const overrideRes = savePackOverride(pack.rules.domain, pack);
  if (builtInDomain) {
    return overrideRes;
  }
  const store = getStorage(storage);
  if (!store) return overrideRes;
  try {
    store.setItem(`${PACK_PREFIX}${id}`, JSON.stringify(pack));
    const all = listStudioProjects(store).filter((p) => !p.builtIn);
    const idx = all.findIndex((p) => p.id === id);
    const nextMeta: StudioProjectMeta = {
      id,
      name: pack.campaigns?.[0]?.title || pack.rules.title || id,
      domain: pack.rules.domain,
      skin: pack.presentation?.skin ?? 'default',
      scenarioCount: pack.scenarios.length,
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
  const meta: StudioProjectMeta = {
    id,
    name: cleanName,
    domain: pack.rules.domain,
    skin: pack.presentation?.skin ?? 'default',
    scenarioCount: pack.scenarios.length,
    updatedAt: new Date().toISOString(),
  };
  return { meta, pack };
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
