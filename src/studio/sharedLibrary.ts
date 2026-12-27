import type {
  AssetRef,
  AssetSource,
  CommanderSpec,
  DataPack,
  DomainId,
  UnitTemplate,
  WeaponSpec,
} from '../types';
import type { BgmSlot } from './integrations';

export interface SharedBackgroundItem {
  id: string;
  label: string;
  uri: string;
  mimeType?: string;
  tags?: string[];
  diskStored?: boolean;
  savedAt: string;
}

export interface SharedPortraitItem {
  id: string;
  label: string;
  uri: string;
  mimeType?: string;
  tags?: string[];
  diskStored?: boolean;
  savedAt: string;
}

export interface SharedBgmItem {
  id: string;
  label: string;
  uri: string;
  mimeType?: string;
  source?: AssetSource;
  tags?: string[];
  diskStored?: boolean;
  savedAt: string;
}

export interface SharedTemplateItem {
  id: string;
  templateId: string;
  label: string;
  domain: DomainId;
  template: UnitTemplate;
  /** Weapons referenced by this template so Copy-on-Apply never leaves dangling weaponIds. */
  weapons: Record<string, WeaponSpec>;
  savedAt: string;
}

export interface SharedCommanderItem {
  id: string;
  label: string;
  commander: CommanderSpec;
  savedAt: string;
}

export interface SharedAssetLibrary {
  version: number;
  backgrounds: SharedBackgroundItem[];
  portraits: SharedPortraitItem[];
  bgm: SharedBgmItem[];
  templates: SharedTemplateItem[];
  commanders: SharedCommanderItem[];
}

export type SharedCategory = 'backgrounds' | 'portraits' | 'bgm' | 'templates' | 'commanders';

const SHARED_LIB_KEY = 'bf.studio.shared_library.v1';

export function emptySharedLibrary(): SharedAssetLibrary {
  return {
    version: 1,
    backgrounds: [],
    portraits: [],
    bgm: [],
    templates: [],
    commanders: [],
  };
}

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function makeSharedId(prefix: string, seed: string): string {
  const clean = seed.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'item';
  return `${prefix}_${clean}_${Date.now().toString(36).slice(-4)}`;
}

export function loadSharedLibrary(storage?: Pick<Storage, 'getItem'> | null): SharedAssetLibrary {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = store?.getItem(SHARED_LIB_KEY);
    if (!raw) return emptySharedLibrary();
    const parsed = JSON.parse(raw) as Partial<SharedAssetLibrary>;
    return {
      version: 1,
      backgrounds: Array.isArray(parsed.backgrounds) ? parsed.backgrounds : [],
      portraits: Array.isArray(parsed.portraits) ? parsed.portraits : [],
      bgm: Array.isArray(parsed.bgm) ? parsed.bgm : [],
      templates: Array.isArray(parsed.templates) ? parsed.templates : [],
      commanders: Array.isArray(parsed.commanders) ? parsed.commanders : [],
    };
  } catch {
    return emptySharedLibrary();
  }
}

export function saveSharedLibrary(
  lib: SharedAssetLibrary,
  storage?: Pick<Storage, 'setItem'> | null,
): { ok: boolean; error?: string } {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(SHARED_LIB_KEY, JSON.stringify(lib));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function savePortraitToShared(
  input: { label: string; uri: string; mimeType?: string; tags?: string[]; diskStored?: boolean },
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): { lib: SharedAssetLibrary; item: SharedPortraitItem; ok: boolean; error?: string } {
  const lib = loadSharedLibrary(storage);
  const existing = lib.portraits.find((p) => p.uri === input.uri);
  if (existing) {
    existing.label = input.label || existing.label;
    existing.savedAt = new Date().toISOString();
    const res = saveSharedLibrary(lib, storage);
    return { lib, item: existing, ...res };
  }
  const item: SharedPortraitItem = {
    id: makeSharedId('sh_por', input.label),
    label: input.label || '將領頭像',
    uri: input.uri,
    mimeType: input.mimeType,
    tags: input.tags,
    diskStored: input.diskStored,
    savedAt: new Date().toISOString(),
  };
  lib.portraits.unshift(item);
  const res = saveSharedLibrary(lib, storage);
  return { lib, item, ...res };
}

export function applySharedPortraitToCommander(
  pack: DataPack,
  portrait: SharedPortraitItem,
  commanderId: number,
): boolean {
  if (!pack.strategic) return false;
  const cmd = pack.strategic.commanders.find((c) => c.id === commanderId);
  if (!cmd) return false;
  const assetId = `portrait_${portrait.id.replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
  pack.assets = {
    ...(pack.assets ?? {}),
    [assetId]: {
      id: assetId,
      kind: 'portrait',
      uri: portrait.uri,
      mimeType: portrait.mimeType,
      source: 'inline',
      label: portrait.label,
    },
  };
  cmd.portraitAssetId = assetId;
  return true;
}

/** Auto-assign pooled portraits in round-robin order to commanders lacking a portrait. */
export function autoAssignSharedPortraitsToPack(
  pack: DataPack,
  portraits: SharedPortraitItem[],
  factionFilter: number | 'all' = 'all',
): number {
  if (!pack.strategic || portraits.length === 0) return 0;
  const targets = pack.strategic.commanders.filter(
    (c) => !c.portraitAssetId && (factionFilter === 'all' || c.faction === factionFilter),
  );
  let assigned = 0;
  targets.forEach((cmd, idx) => {
    const pick = portraits[idx % portraits.length];
    if (pick && applySharedPortraitToCommander(pack, pick, cmd.id)) {
      assigned += 1;
    }
  });
  return assigned;
}

export interface DiskSharedAssetRecord {
  id: string;
  category: 'backgrounds' | 'portraits' | 'bgm' | 'sprites';
  label: string;
  uri: string;
  mimeType?: string;
  sizeBytes?: number;
  tags?: string[];
  savedAt: string;
  diskStored: true;
}

export async function fetchDiskSharedAssets(): Promise<DiskSharedAssetRecord[] | null> {
  try {
    const res = await fetch('./api/shared-assets');
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; items?: DiskSharedAssetRecord[] };
    return data.ok && Array.isArray(data.items) ? data.items : [];
  } catch {
    return null;
  }
}

export async function uploadDiskSharedAsset(
  category: 'backgrounds' | 'portraits' | 'bgm' | 'sprites',
  label: string,
  dataUri: string,
  tags: string[] = [],
): Promise<DiskSharedAssetRecord | null> {
  try {
    const res = await fetch('./api/shared-assets/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, label, dataUri, tags }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; item?: DiskSharedAssetRecord };
    return data.ok && data.item ? data.item : null;
  } catch {
    return null;
  }
}

export async function batchUploadDiskSharedAssets(
  category: 'backgrounds' | 'portraits' | 'bgm' | 'sprites',
  items: Array<{ label: string; dataUri: string; tags?: string[] }>,
): Promise<DiskSharedAssetRecord[] | null> {
  try {
    const res = await fetch('./api/shared-assets/batch-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, items }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; items?: DiskSharedAssetRecord[] };
    return data.ok && Array.isArray(data.items) ? data.items : null;
  } catch {
    return null;
  }
}

export async function deleteDiskSharedAsset(itemId: string): Promise<boolean> {
  try {
    const res = await fetch(`./api/shared-assets/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; removed?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  }
}

export function saveBackgroundToShared(
  input: { label: string; uri: string; mimeType?: string },
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): { lib: SharedAssetLibrary; item: SharedBackgroundItem; ok: boolean; error?: string } {
  const lib = loadSharedLibrary(storage);
  const existing = lib.backgrounds.find((b) => b.uri === input.uri);
  if (existing) {
    existing.label = input.label || existing.label;
    existing.savedAt = new Date().toISOString();
    const res = saveSharedLibrary(lib, storage);
    return { lib, item: existing, ...res };
  }
  const item: SharedBackgroundItem = {
    id: makeSharedId('sh_bg', input.label),
    label: input.label || '自訂戰場背景',
    uri: input.uri,
    mimeType: input.mimeType,
    savedAt: new Date().toISOString(),
  };
  lib.backgrounds.unshift(item);
  const res = saveSharedLibrary(lib, storage);
  return { lib, item, ...res };
}

export function saveBgmToShared(
  input: { label: string; uri: string; mimeType?: string; source?: AssetSource },
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): { lib: SharedAssetLibrary; item: SharedBgmItem; ok: boolean; error?: string } {
  const lib = loadSharedLibrary(storage);
  const existing = lib.bgm.find((b) => b.uri === input.uri);
  if (existing) {
    existing.label = input.label || existing.label;
    existing.savedAt = new Date().toISOString();
    const res = saveSharedLibrary(lib, storage);
    return { lib, item: existing, ...res };
  }
  const item: SharedBgmItem = {
    id: makeSharedId('sh_bgm', input.label),
    label: input.label || '收藏配樂',
    uri: input.uri,
    mimeType: input.mimeType,
    source: input.source,
    savedAt: new Date().toISOString(),
  };
  lib.bgm.unshift(item);
  const res = saveSharedLibrary(lib, storage);
  return { lib, item, ...res };
}

export function saveTemplateToShared(
  pack: DataPack,
  templateId: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): { lib: SharedAssetLibrary; item: SharedTemplateItem | null; ok: boolean; error?: string } {
  const tpl = pack.templates[templateId];
  if (!tpl) return { lib: loadSharedLibrary(storage), item: null, ok: false, error: '找不到指定單位模板' };
  const lib = loadSharedLibrary(storage);
  const weapons: Record<string, WeaponSpec> = {};
  for (const w of tpl.weapons) {
    const spec = pack.weapons[w.weaponId];
    if (spec) weapons[w.weaponId] = deepClone(spec);
  }
  const idx = lib.templates.findIndex((t) => t.templateId === templateId && t.domain === pack.rules.domain);
  const item: SharedTemplateItem = {
    id: idx >= 0 ? lib.templates[idx].id : makeSharedId('sh_tpl', templateId),
    templateId,
    label: `${tpl.classLabel}（${templateId}）`,
    domain: pack.rules.domain,
    template: deepClone(tpl),
    weapons,
    savedAt: new Date().toISOString(),
  };
  if (idx >= 0) lib.templates[idx] = item;
  else lib.templates.unshift(item);
  const res = saveSharedLibrary(lib, storage);
  return { lib, item, ...res };
}

export function saveCommanderToShared(
  commander: CommanderSpec,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): { lib: SharedAssetLibrary; item: SharedCommanderItem; ok: boolean; error?: string } {
  const lib = loadSharedLibrary(storage);
  const idx = lib.commanders.findIndex((c) => c.commander.id === commander.id);
  const item: SharedCommanderItem = {
    id: idx >= 0 ? lib.commanders[idx].id : makeSharedId('sh_cmd', commander.id),
    label: commander.title ? `${commander.name}・${commander.title}` : commander.name,
    commander: deepClone(commander),
    savedAt: new Date().toISOString(),
  };
  if (idx >= 0) lib.commanders[idx] = item;
  else lib.commanders.unshift(item);
  const res = saveSharedLibrary(lib, storage);
  return { lib, item, ...res };
}

export function removeSharedItem(
  category: SharedCategory,
  id: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): SharedAssetLibrary {
  const lib = loadSharedLibrary(storage);
  if (category === 'backgrounds') lib.backgrounds = lib.backgrounds.filter((x) => x.id !== id);
  else if (category === 'portraits') lib.portraits = lib.portraits.filter((x) => x.id !== id);
  else if (category === 'bgm') lib.bgm = lib.bgm.filter((x) => x.id !== id);
  else if (category === 'templates') lib.templates = lib.templates.filter((x) => x.id !== id);
  else if (category === 'commanders') lib.commanders = lib.commanders.filter((x) => x.id !== id);
  saveSharedLibrary(lib, storage);
  return lib;
}

/**
 * Copy-on-Apply: copies a shared background into the target project's `assets` & `presentation.backgrounds`.
 * Mutating the project later never affects the shared library or other projects.
 */
export function applySharedBackgroundToPack(
  pack: DataPack,
  item: SharedBackgroundItem,
  targetKey = 'default',
): AssetRef {
  const assetId = `shared_bg_${item.id}`;
  const ref: AssetRef = {
    id: assetId,
    kind: 'background',
    uri: item.uri,
    mimeType: item.mimeType,
    source: item.uri.startsWith('data:') ? 'inline' : 'pack',
    label: item.label,
  };
  pack.assets = { ...(pack.assets ?? {}), [assetId]: ref };
  pack.presentation = {
    ...(pack.presentation ?? {}),
    backgrounds: { ...(pack.presentation?.backgrounds ?? {}), [targetKey]: assetId },
  };
  return ref;
}

/**
 * Copy-on-Apply: copies a shared BGM track into the target project (pack default or per-scenario slot).
 */
export function applySharedBgmToPack(
  pack: DataPack,
  item: SharedBgmItem,
  slot: BgmSlot,
  targetScenarioId?: string,
): AssetRef {
  const assetId = `shared_bgm_${item.id}`;
  const ref: AssetRef = {
    id: assetId,
    kind: 'bgm',
    uri: item.uri,
    mimeType: item.mimeType,
    source: item.source ?? (item.uri.startsWith('data:') ? 'inline' : 'pack'),
    label: item.label,
  };
  pack.assets = { ...(pack.assets ?? {}), [assetId]: ref };
  if (targetScenarioId && targetScenarioId !== 'default' && slot !== 'menu') {
    const prev = pack.presentation?.scenarioBgm ?? {};
    pack.presentation = {
      ...(pack.presentation ?? {}),
      scenarioBgm: {
        ...prev,
        [targetScenarioId]: { ...(prev[targetScenarioId] ?? {}), [slot]: assetId },
      },
    };
  } else {
    pack.presentation = {
      ...(pack.presentation ?? {}),
      bgm: { ...(pack.presentation?.bgm ?? {}), [slot]: assetId },
    };
  }
  return ref;
}

/**
 * Copy-on-Apply: copies a shared unit template + its required weapons into the target project.
 */
export function applySharedTemplateToPack(
  pack: DataPack,
  item: SharedTemplateItem,
): { templateId: string; addedWeapons: number } {
  let addedWeapons = 0;
  for (const [wid, spec] of Object.entries(item.weapons)) {
    if (!pack.weapons[wid]) {
      pack.weapons[wid] = deepClone(spec);
      addedWeapons++;
    }
  }
  const tplCopy = deepClone(item.template);
  const formationKeys = Object.keys(pack.formations ?? {});
  if (formationKeys.length > 0 && !pack.formations[tplCopy.defaultStance]) {
    tplCopy.defaultStance = formationKeys[0];
  }
  pack.templates[item.templateId] = tplCopy;
  return { templateId: item.templateId, addedWeapons };
}

/**
 * Copy-on-Apply: copies a shared commander into the target project's commander roster.
 */
export function applySharedCommanderToPack(pack: DataPack, item: SharedCommanderItem): CommanderSpec {
  const copy = deepClone(item.commander);
  pack.commanders = { ...(pack.commanders ?? {}), [copy.id]: copy };
  return copy;
}

/**
 * Auto-hydrate a DataPack (especially read-only built-in templates) with matching
 * local disk shared assets (`local/shared-assets/`) by inferred era & BGM profile.
 * Never mutates tracked repo defaults on disk — runs purely in-memory at load time.
 */
export function hydratePackWithDiskSharedAssets(
  pack: DataPack,
  diskItems: DiskSharedAssetRecord[],
): { backgrounds: number; bgm: number; portraits: number } {
  const stats = { backgrounds: 0, bgm: 0, portraits: 0 };
  if (!diskItems || diskItems.length === 0) return stats;

  const titleBlob = `${pack.rules.title} ${pack.rules.subtitle ?? ''} ${pack.strategic?.title ?? ''}`.toLowerCase();
  const eraTags: string[] = [];
  if (/明|南明|清|崇禎|弘光|鄭成功/.test(titleBlob)) eraTags.push('late_ming');
  else if (/三國|赤壁|魏|蜀|吳/.test(titleBlob)) eraTags.push('three_kingdoms');
  else if (pack.presentation?.skin === 'space-opera' || /銀英|帝國|同盟|羅嚴克拉姆|logh/.test(titleBlob)) {
    if (/同盟|楊威利|alliance/.test(titleBlob)) eraTags.push('logh_alliance', 'logh_empire');
    else eraTags.push('logh_empire', 'logh_alliance');
  } else if (pack.rules.domain === 'naval') eraTags.push('naval_dreadnought');
  else if (pack.rules.domain === 'space') eraTags.push('scifi_space', 'logh_empire');
  else eraTags.push('napoleonic', 'medieval', 'three_kingdoms');

  const hasAnyTag = (item: DiskSharedAssetRecord, wanted: string[]): boolean => {
    const tags = (item.tags ?? []).map((t) => t.toLowerCase());
    return wanted.some((w) => tags.includes(w.toLowerCase()));
  };

  // 1. Backgrounds: bind matching tactical_bg / strategic_map if current default is missing or built-in SVG
  const bgs = diskItems.filter((i) => i.category === 'backgrounds');
  const curDefaultBgId = pack.presentation?.backgrounds?.default;
  const curDefaultBg = curDefaultBgId ? pack.assets?.[curDefaultBgId] : undefined;
  const isDefaultBuiltInArt = !curDefaultBg || curDefaultBgId?.startsWith('bg_nebula_') || curDefaultBgId?.startsWith('art_');

  if (isDefaultBuiltInArt) {
    const tacMatch =
      bgs.find((b) => hasAnyTag(b, eraTags) && hasAnyTag(b, ['tactical_bg'])) ??
      bgs.find((b) => hasAnyTag(b, eraTags) && !hasAnyTag(b, ['cutin']));
    if (tacMatch) {
      applySharedBackgroundToPack(pack, tacMatch, 'default');
      stats.backgrounds += 1;
    }
  }
  if (pack.strategic) {
    const hasCustomStratMap = pack.strategic.assets?.some((a) => a.kind === 'strategy_map' && a.path);
    if (!hasCustomStratMap) {
      const stratMatch = bgs.find((b) => hasAnyTag(b, eraTags) && hasAnyTag(b, ['strategic_map']));
      if (stratMatch) {
        pack.strategic.assets = [
          ...(pack.strategic.assets ?? []),
          { id: `shared_map_${stratMatch.id}`, kind: 'strategy_map', path: stratMatch.uri, localOnly: true },
        ];
        stats.backgrounds += 1;
      }
    }
  }

  // 2. BGM: bind matching ACE-Step 1.5 / shared BGMs by profile & slot for any unbound slots
  const bgms = diskItems.filter((i) => i.category === 'bgm');
  const profileId = pack.presentation?.bgmProfile || (pack.rules.domain === 'naval' ? 'naval_march' : pack.rules.domain === 'space' ? 'scifi_ambient' : 'eastern_war');
  const slots: BgmSlot[] = ['menu', 'deploy', 'battle', 'climax', 'victory', 'defeat'];
  for (const slot of slots) {
    const existingId = pack.presentation?.bgm?.[slot];
    if (existingId && pack.assets?.[existingId]) continue;
    const match =
      bgms.find((m) => hasAnyTag(m, [profileId]) && hasAnyTag(m, [slot])) ??
      bgms.find((m) => hasAnyTag(m, eraTags) && hasAnyTag(m, [slot]));
    if (match) {
      applySharedBgmToPack(pack, match, slot);
      stats.bgm += 1;
    }
  }

  // 3. Strategic commander portraits: fill missing portraits using era-matched pooled portraits
  if (pack.strategic && pack.strategic.commanders.length > 0) {
    const portraits = diskItems.filter((i) => i.category === 'portraits' && hasAnyTag(i, eraTags));
    if (portraits.length > 0) {
      stats.portraits += autoAssignSharedPortraitsToPack(pack, portraits, 'all');
    }
  }

  // 4. Unit/Ship sprites: auto-bind disk sprites tagged with `tpl_<templateId>`
  // Skip space-opera tactical packs (LOGH Alliance) which intentionally use crisp vector fleet icons.
  const sprites = diskItems.filter((i) => i.category === 'sprites');
  const skipAutoSprites = pack.presentation?.skin === 'space-opera' && !pack.strategic;
  if (!skipAutoSprites && sprites.length > 0 && pack.templates) {
    for (const [tplId, tpl] of Object.entries(pack.templates)) {
      const assetId = `unit_${tplId}`;
      if (pack.assets?.[assetId]?.uri) continue;
      const match =
        sprites.find((s) => hasAnyTag(s, [`tpl_${tplId}`]) && hasAnyTag(s, eraTags)) ??
        sprites.find((s) => hasAnyTag(s, [`tpl_${tplId}`]));
      if (match) {
        pack.assets = {
          ...(pack.assets ?? {}),
          [assetId]: {
            id: assetId,
            kind: 'sprite',
            uri: match.uri,
            mimeType: match.mimeType ?? 'image/png',
            source: 'pack',
            label: match.label || `${tpl.classLabel || tplId} 精靈圖`,
          },
        };
      }
    }
  }

  return stats;
}
