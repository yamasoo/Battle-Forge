import type {
  DataPack,
  DivisionFormationId,
  DomainId,
  DomainRules,
  ObjectiveConfig,
  ScenarioConfig,
  ScenarioUnitSpawn,
  TerrainPatch,
  UnitTemplate,
  WeaponSpec,
} from '../types';
import { getDataPack } from '../data';
import { divisionSlotOffset } from './division';

const STORAGE_PREFIX = 'battle_forge_pack_v1_';
export const CURRENT_PACK_FORMAT_VERSION = 'bfpack-1.0';
const VALID_ASSET_KINDS = new Set(['background', 'sprite', 'portrait', 'bgm', 'sfx']);
const VALID_SKINS = new Set(['default', 'space-opera', 'parchment', 'crt']);

export function cloneDataPack(pack: DataPack): DataPack {
  return JSON.parse(JSON.stringify(pack)) as DataPack;
}

/**
 * Optional second home for the active-pack override (an IndexedDB-backed Storage registered at
 * start-up by Studio and Runtime). localStorage may be full; the mirror is not, so the preview
 * always sees the latest pack.
 */
let overrideMirror: Storage | null = null;
export const PREVIEW_PACK_KEY_PREFIX = 'bf.preview.pack.';

export function setPackOverrideMirror(store: Storage | null): void {
  overrideMirror = store;
}

/** True for the browser's "storage full" error across engines. */
export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    /quota/i.test(e.message ?? '')
  );
}

/** Drop the one-step `_backup` copies, which are the cheapest thing to give up when storage is full. */
export function freeBackupCopies(store: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null): number {
  if (!store) return 0;
  const doomed: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith(STORAGE_PREFIX) && k.endsWith('_backup')) doomed.push(k);
  }
  for (const k of doomed) store.removeItem(k);
  return doomed.length;
}

/**
 * Writes `value`, and if the browser says storage is full, frees the backup copies and tries
 * once more before giving up.
 */
export function setItemWithQuotaRetry(store: Storage, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch (err) {
    if (!isQuotaError(err) || freeBackupCopies(store) === 0) throw err;
    store.setItem(key, value);
  }
}

export function savePackOverride(
  domain: DomainId,
  pack: DataPack,
  opts: { backup?: boolean } = {},
): { ok: boolean; error?: string } {
  const json = JSON.stringify(pack);
  let mirrored = false;
  if (overrideMirror) {
    try {
      overrideMirror.setItem(`${PREVIEW_PACK_KEY_PREFIX}${domain}`, json);
      mirrored = true;
    } catch {
      mirrored = false;
    }
  }
  if (typeof localStorage === 'undefined') return { ok: true };
  const key = `${STORAGE_PREFIX}${domain}`;
  try {
    if (opts.backup !== false) {
      const previous = localStorage.getItem(key);
      if (previous !== null) {
        try {
          localStorage.setItem(`${key}_backup`, previous);
        } catch (err) {
          if (!isQuotaError(err)) throw err; // a missing backup must not block the real save
        }
      }
    }
    setItemWithQuotaRetry(localStorage, key, json);
    return { ok: true };
  } catch (err) {
    if (mirrored) {
      // localStorage is full but the IndexedDB mirror holds the pack: drop the stale copy so
      // nothing reads an outdated version, and report success.
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
      return { ok: true };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function loadPackOverride(domain: DomainId): DataPack | null {
  try {
    const raw =
      overrideMirror?.getItem(`${PREVIEW_PACK_KEY_PREFIX}${domain}`) ??
      (typeof localStorage !== 'undefined' ? localStorage.getItem(`${STORAGE_PREFIX}${domain}`) : null);
    if (!raw) return null;
    const { pack, errors } = parseDataPack(JSON.parse(raw));
    if (!pack) console.warn(`[Battle-Forge] ignoring saved ${domain} pack:`, errors);
    return pack;
  } catch {
    return null;
  }
}

export function clearPackOverride(domain: DomainId): void {
  try {
    overrideMirror?.removeItem(`${PREVIEW_PACK_KEY_PREFIX}${domain}`);
  } catch {
    // ignore
  }
  if (typeof localStorage === 'undefined') return;
  try {
    const key = `${STORAGE_PREFIX}${domain}`;
    const previous = localStorage.getItem(key);
    if (previous !== null) localStorage.setItem(`${key}_backup`, previous);
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export function restorePackBackup(domain: DomainId): DataPack | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${domain}_backup`);
    if (!raw) return null;
    const { pack, errors } = parseDataPack(JSON.parse(raw));
    if (!pack) console.warn(`[Battle-Forge] ignoring backup ${domain} pack:`, errors);
    return pack;
  } catch {
    return null;
  }
}

const DOMAINS: DomainId[] = ['naval', 'land', 'space'];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Turn untrusted JSON into a usable pack. Rules missing from packs saved by older
 * versions are filled in from the built-in pack; anything else wrong is reported.
 */
export function parseDataPack(raw: unknown): { pack: DataPack | null; errors: string[] } {
  if (!isRecord(raw)) return { pack: null, errors: ['內容不是資料包物件'] };
  const missing = ['rules', 'formations', 'weapons', 'templates'].filter((k) => !isRecord(raw[k]));
  if (!Array.isArray(raw.scenarios) || raw.scenarios.length === 0) missing.push('scenarios');
  if (missing.length > 0) return { pack: null, errors: [`缺少必要欄位：${missing.join('、')}`] };

  const domain = (raw.rules as Record<string, unknown>).domain as DomainId;
  if (!DOMAINS.includes(domain)) {
    return { pack: null, errors: [`rules.domain 必須是 ${DOMAINS.join('／')}`] };
  }
  const pack = cloneDataPack(raw as unknown as DataPack);
  const defaults = cloneDataPack(getDataPack(domain)).rules;
  pack.rules = {
    ...defaults,
    ...pack.rules,
    labels: { ...defaults.labels, ...pack.rules.labels },
    camera: { ...defaults.camera, ...pack.rules.camera },
    terrainRules: { ...defaults.terrainRules, ...pack.rules.terrainRules },
  };
  const errors = validateDataPack(pack, defaults);
  return errors.length > 0 ? { pack: null, errors } : { pack, errors };
}

function validateDataPack(pack: DataPack, reference: DomainRules): string[] {
  const errors: string[] = [];
  const guard = (label: string, check: () => string[]) => {
    try {
      errors.push(...check().map((e) => `${label}：${e}`));
    } catch {
      errors.push(`${label}：結構不完整`);
    }
  };

  for (const [key, value] of Object.entries(reference)) {
    const got = pack.rules[key as keyof DomainRules];
    if (typeof got !== typeof value || (typeof value === 'number' && !isNum(got))) {
      errors.push(`rules.${key} 的型別不正確`);
    }
  }
  if (Object.keys(pack.formations).length === 0) errors.push('至少需要一種陣型');
  for (const [id, f] of Object.entries(pack.formations)) {
    guard(`陣型 ${id}`, () => {
      const m = f.modifiers;
      const nums = [
        f.geometryScale.width, f.geometryScale.length, f.transitionDuration, m.speed, m.turnRate,
        m.rangedAttack, m.defenseArc.front, m.defenseArc.flank, m.defenseArc.rear,
      ];
      return [
        ...(f.id === id ? [] : ['id 與鍵名不一致']),
        ...(nums.every(isNum) ? [] : ['有數值缺漏或不是數字']),
      ];
    });
  }
  for (const [id, w] of Object.entries(pack.weapons)) {
    guard(`武器 ${id}`, () => [...(w.id === id ? [] : ['id 與鍵名不一致']), ...validateWeaponSpec(w)]);
  }
  for (const [id, t] of Object.entries(pack.templates)) {
    guard(`單位 ${id}`, () => [
      ...(t.templateId === id ? [] : ['templateId 與鍵名不一致']),
      ...(Array.isArray(t.subsystems) ? [] : ['缺少 subsystems']),
      ...validateUnitTemplate(pack, t),
    ]);
  }
  pack.scenarios.forEach((sc, i) => {
    guard(`劇本 ${sc?.name ?? i + 1}`, () => validateScenario(pack, sc));
  });

  // Optional Stage C fields — completely backward-compatible when omitted.
  if (pack.formatVersion !== undefined && (typeof pack.formatVersion !== 'string' || pack.formatVersion.trim() === '')) {
    errors.push('formatVersion 必須是非空字串');
  }

  const scenarioIds = new Set(pack.scenarios.map((s) => s.id));

  if (pack.assets !== undefined) {
    if (!isRecord(pack.assets)) {
      errors.push('assets 必須是物件');
    } else {
      for (const [id, asset] of Object.entries(pack.assets)) {
        guard(`資產 ${id}`, () => {
          if (!isRecord(asset)) return ['內容無效'];
          const e: string[] = [];
          if (asset.id !== id) e.push('id 與鍵名不一致');
          if (typeof asset.kind !== 'string' || !VALID_ASSET_KINDS.has(asset.kind)) {
            e.push(`不支援的資產類型：${String(asset.kind ?? '')}`);
          }
          if (typeof asset.uri !== 'string' || asset.uri.trim() === '') {
            e.push('缺少有效 uri');
          }
          return e;
        });
      }
    }
  }

  if (pack.termPacks !== undefined) {
    if (!isRecord(pack.termPacks)) {
      errors.push('termPacks 必須是物件');
    } else {
      for (const [id, tp] of Object.entries(pack.termPacks)) {
        guard(`名詞包 ${id}`, () => {
          if (!isRecord(tp)) return ['內容無效'];
          const e: string[] = [];
          if (tp.id !== id) e.push('id 與鍵名不一致');
          if (typeof tp.name !== 'string' || tp.name.trim() === '') e.push('缺少名稱');
          return e;
        });
      }
    }
  }

  if (pack.presentation !== undefined) {
    guard('presentation', () => {
      if (!isRecord(pack.presentation)) return ['必須是物件'];
      const e: string[] = [];
      const pres = pack.presentation;
      if (pres.skin !== undefined && (typeof pres.skin !== 'string' || !VALID_SKINS.has(pres.skin))) {
        e.push(`不支援的 skin：${String(pres.skin)}`);
      }
      if (pres.termPackId !== undefined && pres.termPackId !== '') {
        if (typeof pres.termPackId !== 'string') {
          e.push('termPackId 必須是字串');
        } else if (!pack.termPacks || !pack.termPacks[pres.termPackId]) {
          e.push(`找不到指定的名詞包：${pres.termPackId}`);
        }
      }
      return e;
    });
  }

  if (pack.campaigns !== undefined) {
    if (!Array.isArray(pack.campaigns)) {
      errors.push('campaigns 必須是陣列');
    } else {
      const campIds = new Set<string>();
      pack.campaigns.forEach((camp, idx) => {
        guard(`戰役 ${camp?.title ?? idx + 1}`, () => {
          if (!isRecord(camp)) return ['內容無效'];
          const e: string[] = [];
          if (typeof camp.id !== 'string' || camp.id.trim() === '' || campIds.has(camp.id)) {
            e.push('戰役 id 重複或空白');
          } else {
            campIds.add(camp.id);
          }
          if (typeof camp.title !== 'string' || camp.title.trim() === '') e.push('缺少戰役標題');
          if (!Array.isArray(camp.chapters) || camp.chapters.length === 0) {
            e.push('至少需要一個章節');
          } else {
            const chIds = new Set<string>();
            for (const ch of camp.chapters) {
              if (!isRecord(ch)) {
                e.push('章節內容無效');
                continue;
              }
              if (typeof ch.id !== 'string' || ch.id.trim() === '' || chIds.has(ch.id)) {
                e.push(`章節 id 重複或空白：${String(ch.id ?? '')}`);
              } else {
                chIds.add(ch.id);
              }
              if (typeof ch.title !== 'string' || ch.title.trim() === '') {
                e.push(`章節 ${String(ch.id ?? '')} 缺少標題`);
              }
              if (typeof ch.scenarioId !== 'string' || !scenarioIds.has(ch.scenarioId)) {
                e.push(`章節 ${String(ch.id ?? '')} 指向不存在的劇本：${String(ch.scenarioId ?? '')}`);
              }
            }
          }
          return e;
        });
      });
    }
  }

  return errors;
}

/** Check that a scenario only refers to things the pack has. */
export function validateScenario(pack: DataPack, scenario: ScenarioConfig): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(scenario.terrain)) errors.push('缺少 terrain');
  for (const u of scenario.units) {
    if (ids.has(u.id)) errors.push(`單位 ID 重複：${u.id}`);
    ids.add(u.id);
    if (!pack.templates[u.templateId]) errors.push(`找不到單位模板：${u.templateId}`);
    if (u.stanceId && !pack.formations[u.stanceId]) errors.push(`找不到陣型：${u.stanceId}`);
    if (u.faction !== 'blue' && u.faction !== 'red') errors.push(`${u.id} 的 faction 必須是 blue 或 red`);
    if (![u.x, u.y, u.angleDeg].every(isNum)) errors.push(`${u.id} 的座標或角度不是數字`);
  }
  for (const side of ['blue', 'red']) {
    if (!scenario.units.some((u) => u.faction === side)) errors.push(`${side} 方沒有任何單位`);
  }
  if (scenario.objectives !== undefined) {
    if (!Array.isArray(scenario.objectives)) {
      errors.push('objectives 必須是陣列');
    } else {
      const objectiveIds = new Set<string>();
      const objectiveKinds = ['eliminate', 'destroy_flagship', 'hold_point', 'escort'];
      for (const o of scenario.objectives) {
        if (!o || typeof o !== 'object') {
          errors.push('objectives 內容無效');
          continue;
        }
        const obj = o as ObjectiveConfig & { kind: string; faction?: unknown; unitTag?: unknown };
        if (!objectiveKinds.includes(obj.kind)) {
          errors.push(`未知的目標類型：${String(obj.kind)}`);
        }
        if (typeof o.id !== 'string' || o.id.trim() === '' || objectiveIds.has(o.id)) {
          errors.push(`目標 ID 重複或空白：${String(o.id ?? '')}`);
        } else {
          objectiveIds.add(o.id);
        }
        if (typeof o.label !== 'string' || o.label.trim() === '') errors.push(`目標 ${o.id ?? ''} 缺少標籤`);
        if (obj.faction !== undefined && obj.faction !== 'blue' && obj.faction !== 'red') {
          errors.push(`目標 ${o.id} 的 faction 必須是 blue 或 red`);
        }
        if (obj.unitTag !== undefined && (typeof obj.unitTag !== 'string' || obj.unitTag.trim() === '')) {
          errors.push(`目標 ${o.id} 的 unitTag 必須是非空字串`);
        }
        if (o.kind === 'hold_point' || obj.kind === 'escort') {
          if (![o.x, o.y, o.radius].every(isNum)) {
            errors.push(`目標 ${o.id} 的 ${obj.kind} 需要數字 x／y／radius`);
          } else if ((o.radius as number) <= 0) {
            errors.push(
              obj.kind === 'hold_point'
                ? `目標 ${o.id} 的 radius 必須大於 0`
                : `目標 ${o.id} 的 ${obj.kind} radius 必須大於 0`,
            );
          }
          if (obj.kind === 'hold_point' && o.holdSec !== undefined && (!isNum(o.holdSec) || o.holdSec <= 0)) {
            errors.push(`目標 ${o.id} 的 holdSec 必須大於 0`);
          }
        }
      }
    }
  }
  const extras = scenario as ScenarioConfig & {
    visionMultiplier?: unknown;
    reinforcements?: unknown;
  };
  if (extras.visionMultiplier !== undefined) {
    if (!isNum(extras.visionMultiplier) || extras.visionMultiplier <= 0) {
      errors.push('visionMultiplier 必須是大於 0 的有限數');
    }
  }
  if (extras.reinforcements !== undefined) {
    if (!Array.isArray(extras.reinforcements)) {
      errors.push('reinforcements 必須是陣列');
    } else {
      extras.reinforcements.forEach((raw, i) => {
        const label = `reinforcements[${i}]`;
        if (!isRecord(raw)) {
          errors.push(`${label} 內容無效`);
          return;
        }
        if (!isNum(raw.timeSec) || raw.timeSec <= 0) {
          errors.push(`${label} 的 timeSec 必須是大於 0 的有限數`);
        }
        if (raw.faction !== 'blue' && raw.faction !== 'red') {
          errors.push(`${label} 的 faction 必須是 blue 或 red`);
        }
        if (!Array.isArray(raw.units) || raw.units.length === 0) {
          errors.push(`${label} 的 units 必須是非空陣列`);
          return;
        }
        raw.units.forEach((rawUnit, j) => {
          const unitLabel = `${label}.units[${j}]`;
          if (!isRecord(rawUnit)) {
            errors.push(`${unitLabel} 內容無效`);
            return;
          }
          const unitId = rawUnit.id;
          if (typeof unitId !== 'string' || unitId.trim() === '') {
            errors.push(`${unitLabel} 缺少有效 id`);
          } else if (ids.has(unitId)) {
            errors.push(`單位 ID 重複：${unitId}`);
          } else {
            ids.add(unitId);
          }
          if (typeof rawUnit.templateId !== 'string' || !pack.templates[rawUnit.templateId]) {
            errors.push(`找不到單位模板：${String(rawUnit.templateId ?? '')}`);
          }
          if (rawUnit.faction !== 'blue' && rawUnit.faction !== 'red') {
            errors.push(`${String(unitId ?? unitLabel)} 的 faction 必須是 blue 或 red`);
          }
          if (![rawUnit.x, rawUnit.y, rawUnit.angleDeg].every(isNum)) {
            errors.push(`${String(unitId ?? unitLabel)} 的座標或角度不是數字`);
          }
          if (rawUnit.stanceId !== undefined && rawUnit.stanceId !== '') {
            if (typeof rawUnit.stanceId !== 'string' || !pack.formations[rawUnit.stanceId]) {
              errors.push(`找不到陣型：${String(rawUnit.stanceId)}`);
            }
          }
        });
      });
    }
  }
  if (scenario.timeLimitSec !== undefined && (!isNum(scenario.timeLimitSec) || scenario.timeLimitSec <= 0)) {
    errors.push('timeLimitSec 必須大於 0');
  }
  return errors;
}

export function validateUnitTemplate(pack: DataPack, tpl: UnitTemplate): string[] {
  const errors: string[] = [];
  const numbers = [
    tpl.geometry.baseWidth, tpl.geometry.baseLength, tpl.physics.mass, tpl.physics.maxSpeed,
    tpl.physics.acceleration, tpl.physics.turnRate, tpl.physics.lateralDrag, tpl.physics.forwardDrag,
    tpl.stats.maxIntegrity, tpl.stats.maxCohesion,
    tpl.stats.defenseArcs.front, tpl.stats.defenseArcs.flank, tpl.stats.defenseArcs.rear,
  ];
  if (!numbers.every(isNum)) errors.push('有數值缺漏或不是數字');
  if (!pack.formations[tpl.defaultStance]) errors.push(`找不到預設陣型：${tpl.defaultStance}`);
  if (!tpl.templateId.trim()) errors.push('模板 ID 不可為空');
  if (!tpl.classLabel.trim()) errors.push('單位名稱不可為空');
  if (tpl.geometry.baseWidth <= 0 || tpl.geometry.baseLength <= 0) {
    errors.push('幾何尺寸必須大於 0');
  }
  if (tpl.physics.maxSpeed <= 0 || tpl.physics.turnRate <= 0) {
    errors.push('最大速度與轉向率必須大於 0');
  }
  if (tpl.stats.maxIntegrity <= 0 || tpl.stats.maxCohesion <= 0) {
    errors.push('結構值與士氣／護盾值必須大於 0');
  }
  for (const w of tpl.weapons) {
    if (!pack.weapons[w.weaponId]) {
      errors.push(`找不到武器 ID：${w.weaponId}`);
    }
  }
  return errors;
}

export function upsertUnitTemplate(pack: DataPack, tpl: UnitTemplate): { ok: boolean; errors: string[] } {
  const errors = validateUnitTemplate(pack, tpl);
  if (errors.length > 0) return { ok: false, errors };
  pack.templates[tpl.templateId] = JSON.parse(JSON.stringify(tpl)) as UnitTemplate;
  return { ok: true, errors: [] };
}

export function validateWeaponSpec(spec: WeaponSpec): string[] {
  const errors: string[] = [];
  const numbers = [
    spec.range, spec.minRange, spec.reloadTime, spec.projectileSpeed, spec.salvoCount, spec.spreadDeg,
    spec.damage, spec.cohesionDamage, spec.penetration, spec.splashRadius, spec.subsystemChance, spec.ammoDefault,
  ];
  if (!numbers.every(isNum)) errors.push('有數值缺漏或不是數字');
  if (!spec.id.trim()) errors.push('武器 ID 不可為空');
  if (!spec.name.trim()) errors.push('武器名稱不可為空');
  if (spec.range <= 0) errors.push('射程必須大於 0');
  if (spec.reloadTime <= 0) errors.push('裝填時間必須大於 0');
  if (spec.damage < 0) errors.push('傷害不可小於 0');
  return errors;
}

export function upsertWeaponSpec(pack: DataPack, spec: WeaponSpec): { ok: boolean; errors: string[] } {
  const errors = validateWeaponSpec(spec);
  if (errors.length > 0) return { ok: false, errors };
  pack.weapons[spec.id] = JSON.parse(JSON.stringify(spec)) as WeaponSpec;
  return { ok: true, errors: [] };
}

/**
 * Pick the first unused `${baseId}_diy_<n>` id (n starting at 1) so repeated
 * copies within the same millisecond never overwrite an existing entry.
 */
export function uniqueDiyId(baseId: string, existingIds: Iterable<string>): string {
  const taken = new Set(existingIds);
  let suffix = 1;
  let candidate = `${baseId}_diy_${suffix}`;
  while (taken.has(candidate)) {
    suffix += 1;
    candidate = `${baseId}_diy_${suffix}`;
  }
  return candidate;
}

/**
 * Estimate tactical balance points for a unit template.
 */
export function computeTemplateCost(pack: DataPack, tpl: UnitTemplate): number {
  const armorScore =
    tpl.stats.defenseArcs.front * 1.4 +
    tpl.stats.defenseArcs.flank * 1.1 +
    tpl.stats.defenseArcs.rear * 0.6;
  const hullScore = tpl.stats.maxIntegrity * 1.2 + tpl.stats.maxCohesion * 0.5;
  const mobScore = tpl.physics.maxSpeed * 3.5 + tpl.physics.turnRate * 40;
  let weaponScore = 0;
  for (const m of tpl.weapons) {
    const w = pack.weapons[m.weaponId];
    if (!w) continue;
    const dps = (w.damage * w.salvoCount) / Math.max(1, w.reloadTime);
    weaponScore += dps * 18 + w.penetration * 0.9 + (w.shockMorale ?? 0) * 1.5;
  }
  return Math.round(armorScore + hullScore + mobScore + weaponScore);
}

export interface CustomRosterEntry {
  templateId: string;
  count: number;
  divisionName: string;
  divisionFormation: DivisionFormationId;
}

export const CUSTOM_ROSTER_BUDGET = 5000;

export type TerrainPresetId = 'default' | 'open' | 'hill' | 'forest' | 'river';

const TERRAIN_PRESET_IDS: TerrainPresetId[] = ['default', 'open', 'hill', 'forest', 'river'];

const TERRAIN_PRESET_LABELS: Record<DomainId, Record<TerrainPresetId, string>> = {
  land: { default: '沿用劇本預設', open: '平原（無地形）', hill: '高地', forest: '樹林', river: '河川・淺灘' },
  naval: { default: '沿用劇本預設', open: '開闊海域（無地形）', hill: '礁岩・淺灘', forest: '海霧', river: '淺灘・暗礁' },
  space: { default: '沿用劇本預設', open: '開闊深空（無地形）', hill: '小行星帶', forest: '星雲', river: '碎石帶' },
};

export function terrainPresetOptions(domain: DomainId): Array<{ id: TerrainPresetId; label: string }> {
  const labels = TERRAIN_PRESET_LABELS[domain];
  return TERRAIN_PRESET_IDS.map((id) => ({ id, label: labels[id] }));
}

export function buildTerrainPreset(pack: DataPack, preset: TerrainPresetId): TerrainPatch[] | undefined {
  if (preset === 'default') return undefined;
  if (preset === 'open') return [];
  const w = pack.rules.worldWidth;
  const h = pack.rules.worldHeight;
  const cx = w * 0.5;
  const cy = h * 0.5;
  if (pack.rules.domain === 'land') {
    if (preset === 'hill') {
      return [{ id: 'preset_hill_center', kind: 'hill', x: cx, y: cy, rx: 340, ry: 220, angle: 0, elevation: 2 }];
    }
    if (preset === 'forest') {
      return [
        { id: 'preset_forest_west', kind: 'forest', x: w * 0.3, y: cy, rx: 230, ry: 320, angle: 0 },
        { id: 'preset_forest_east', kind: 'forest', x: w * 0.7, y: cy, rx: 230, ry: 320, angle: 0 },
      ];
    }
    return [
      { id: 'preset_river_west', kind: 'river', x: w * 0.375, y: cy, rx: w * 0.05, ry: h * 0.39, angle: 0 },
      { id: 'preset_river_east', kind: 'river', x: w * 0.625, y: cy, rx: w * 0.05, ry: h * 0.39, angle: 0 },
      { id: 'preset_shoal_center', kind: 'shoal', x: cx, y: cy, rx: w * 0.082, ry: h * 0.061, angle: 0 },
    ];
  }
  if (pack.rules.domain === 'naval') {
    if (preset === 'hill') {
      return [{ id: 'preset_shoal_center', kind: 'shoal', x: cx, y: cy, rx: w * 0.06, ry: h * 0.035, angle: 0 }];
    }
    if (preset === 'forest') {
      return [{ id: 'preset_nebula_center', kind: 'nebula', x: cx, y: cy, rx: w * 0.08, ry: h * 0.05, angle: 0 }];
    }
    return [
      { id: 'preset_shoal_center', kind: 'shoal', x: cx, y: cy, rx: w * 0.06, ry: h * 0.035, angle: 0 },
      { id: 'preset_reef_center', kind: 'reef', x: cx + w * 0.012, y: cy, rx: w * 0.02, ry: h * 0.012, angle: 0 },
    ];
  }
  if (preset === 'hill') {
    return [{ id: 'preset_asteroid_center', kind: 'asteroid', x: cx, y: cy, rx: w * 0.06, ry: h * 0.035, angle: 0 }];
  }
  if (preset === 'forest') {
    return [{ id: 'preset_nebula_center', kind: 'nebula', x: cx, y: cy, rx: w * 0.08, ry: h * 0.05, angle: 0 }];
  }
  return [
    { id: 'preset_asteroid_center', kind: 'asteroid', x: cx, y: cy, rx: w * 0.055, ry: h * 0.03, angle: 0 },
    { id: 'preset_nebula_center', kind: 'nebula', x: cx, y: cy, rx: w * 0.075, ry: h * 0.045, angle: 0 },
  ];
}

export function computeRosterCost(pack: DataPack, roster: CustomRosterEntry[]): number {
  let total = 0;
  for (const row of roster) {
    const tpl = pack.templates[row.templateId];
    if (!tpl) continue;
    total += row.count * computeTemplateCost(pack, tpl);
  }
  return total;
}

export const FORGE_ROSTERS_STORAGE_KEY = 'battle_forge_rosters_v1';

const ROSTER_FORMATION_IDS: DivisionFormationId[] = ['line_ahead', 'line_abreast', 'echelon', 'wedge'];

function parseRosterEntries(raw: unknown): CustomRosterEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const entries: CustomRosterEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { templateId, count, divisionName, divisionFormation } = item;
    if (typeof templateId !== 'string' || templateId.trim() === '') return null;
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return null;
    if (typeof divisionName !== 'string') return null;
    if (typeof divisionFormation !== 'string' || !ROSTER_FORMATION_IDS.includes(divisionFormation as DivisionFormationId)) {
      return null;
    }
    entries.push({ templateId, count, divisionName, divisionFormation: divisionFormation as DivisionFormationId });
  }
  return entries;
}

export function loadForgeRosters(): { blue: CustomRosterEntry[]; red: CustomRosterEntry[] } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(FORGE_ROSTERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const blue = parseRosterEntries(parsed.blue);
    const red = parseRosterEntries(parsed.red);
    if (!blue || !red) return null;
    return { blue, red };
  } catch {
    return null;
  }
}

export function saveForgeRosters(blue: CustomRosterEntry[], red: CustomRosterEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FORGE_ROSTERS_STORAGE_KEY, JSON.stringify({ blue, red }));
  } catch {
    // Persistence is best-effort; a full quota must not break the forge.
  }
}

export function buildCustomScenario(
  pack: DataPack,
  opts: {
    name: string;
    blueRoster: CustomRosterEntry[];
    redRoster: CustomRosterEntry[];
    terrain?: TerrainPatch[];
    blueSide?: 'south' | 'north';
    budget?: number;
  },
): ScenarioConfig {
  const w = pack.rules.worldWidth;
  const h = pack.rules.worldHeight;
  const spacing = pack.rules.divisionSpacing;
  const margin = 200;
  const units: ScenarioUnitSpawn[] = [];
  const blueNorth = opts.blueSide === 'north';

  const spawnSide = (
    faction: 'blue' | 'red',
    roster: CustomRosterEntry[],
  ) => {
    const north = faction === 'blue' ? blueNorth : !blueNorth;
    const baseY = north ? h * 0.34 : h * 0.66;
    const angleDeg = north ? 90 : -90;
    const facing = (angleDeg * Math.PI) / 180;

    // Lay each division out in its own formation, then place them side by side
    const groups = roster
      .filter((entry) => pack.templates[entry.templateId] && entry.count > 0)
      .map((entry) => {
        const slots = Array.from({ length: entry.count }, (_, i) =>
          divisionSlotOffset(i, entry.divisionFormation, spacing),
        );
        const rights = slots.map((s) => s.right);
        return { entry, slots, left: Math.min(...rights), width: Math.max(...rights) - Math.min(...rights) };
      });
    const gap = spacing * 1.6;
    const totalWidth = groups.reduce((sum, g) => sum + g.width, 0) + gap * Math.max(0, groups.length - 1);
    // Squeeze the whole army uniformly in both axes so nobody is stacked on the map edge.
    // Every formation slot trails its flagship (forward <= 0), so -forward is the depth used behind baseY.
    const availableWidth = Math.max(0, w - margin * 2);
    const availableDepth = Math.max(0, Math.sin(facing) < 0 ? h - margin - baseY : baseY - margin);
    const maxForward = groups.reduce(
      (deepest, g) => g.slots.reduce((m, slot) => Math.max(m, -slot.forward), deepest),
      0,
    );
    const lateralScale = availableWidth / Math.max(1, totalWidth);
    const depthScale = maxForward > 0 ? availableDepth / maxForward : 1;
    const squeeze = Math.min(1, lateralScale, depthScale);

    let cursor = -totalWidth / 2;
    groups.forEach(({ entry, slots, left, width }, g) => {
      const tpl = pack.templates[entry.templateId];
      const divIdx = g + 1;
      slots.forEach((slot, i) => {
        const right = (cursor + slot.right - left) * squeeze;
        const forward = slot.forward * squeeze;
        const x = w * 0.5 + Math.cos(facing) * forward - Math.sin(facing) * right;
        const y = baseY + Math.sin(facing) * forward + Math.cos(facing) * right;
        units.push({
          id: `${faction}_${divIdx}_${i + 1}`,
          name: `${tpl.classLabel} ${i + 1}號`,
          faction,
          templateId: tpl.templateId,
          divisionId: `custom_${faction}_div_${divIdx}`,
          divisionName: entry.divisionName || `${faction === 'blue' ? '我方' : '敵方'}第 ${divIdx} 分隊`,
          divisionFormation: entry.divisionFormation,
          x: Math.max(margin, Math.min(w - margin, x)),
          y: Math.max(margin, Math.min(h - margin, y)),
          angleDeg,
          stanceId: tpl.defaultStance,
        });
      });
      cursor += width + gap;
    });
  };

  spawnSide('blue', opts.blueRoster);
  spawnSide('red', opts.redRoster);

  return {
    id: `custom_${Date.now()}`,
    name: opts.name || '自由編隊會戰',
    era: '自訂作戰',
    description: '於工坊自由編組的雙邊戰術模擬劇本。',
    domain: pack.rules.domain,
    terrain: opts.terrain ?? pack.scenarios[0]?.terrain ?? [],
    units,
  };
}
