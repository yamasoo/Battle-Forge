import type {
  DataPack,
  DivisionFormationId,
  DomainId,
  DomainRules,
  ScenarioConfig,
  ScenarioUnitSpawn,
  TerrainPatch,
  UnitTemplate,
  WeaponSpec,
} from '../types';
import { getDataPack } from '../data';
import { divisionSlotOffset } from './division';

const STORAGE_PREFIX = 'battle_forge_pack_v1_';

export function cloneDataPack(pack: DataPack): DataPack {
  return JSON.parse(JSON.stringify(pack)) as DataPack;
}

export function savePackOverride(domain: DomainId, pack: DataPack): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${domain}`, JSON.stringify(pack));
  } catch {
    // Ignore quota errors
  }
}

export function loadPackOverride(domain: DomainId): DataPack | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${domain}`);
    if (!raw) return null;
    const { pack, errors } = parseDataPack(JSON.parse(raw));
    if (!pack) console.warn(`[Battle-Forge] ignoring saved ${domain} pack:`, errors);
    return pack;
  } catch {
    return null;
  }
}

export function clearPackOverride(domain: DomainId): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${domain}`);
  } catch {
    // Ignore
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

export function buildCustomScenario(
  pack: DataPack,
  opts: {
    name: string;
    blueRoster: CustomRosterEntry[];
    redRoster: CustomRosterEntry[];
    terrain?: TerrainPatch[];
  },
): ScenarioConfig {
  const w = pack.rules.worldWidth;
  const h = pack.rules.worldHeight;
  const spacing = pack.rules.divisionSpacing;
  const units: ScenarioUnitSpawn[] = [];

  const spawnSide = (
    faction: 'blue' | 'red',
    roster: CustomRosterEntry[],
  ) => {
    const baseY = faction === 'blue' ? h * 0.66 : h * 0.34;
    const angleDeg = faction === 'blue' ? -90 : 90;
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
    // Squeeze an oversized army so nobody is stacked on the map edge
    const squeeze = Math.min(1, (w - 600) / Math.max(1, totalWidth));

    let cursor = -totalWidth / 2;
    groups.forEach(({ entry, slots, left, width }, g) => {
      const tpl = pack.templates[entry.templateId];
      const divIdx = g + 1;
      slots.forEach((slot, i) => {
        const right = (cursor + slot.right - left) * squeeze;
        const x = w * 0.5 + Math.cos(facing) * slot.forward - Math.sin(facing) * right;
        const y = baseY + Math.sin(facing) * slot.forward + Math.cos(facing) * right;
        units.push({
          id: `${faction}_${divIdx}_${i + 1}`,
          name: `${tpl.classLabel} ${i + 1}號`,
          faction,
          templateId: tpl.templateId,
          divisionId: `custom_${faction}_div_${divIdx}`,
          divisionName: entry.divisionName || `${faction === 'blue' ? '我方' : '敵方'}第 ${divIdx} 分隊`,
          divisionFormation: entry.divisionFormation,
          x: Math.max(200, Math.min(w - 200, x)),
          y: Math.max(200, Math.min(h - 200, y)),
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
