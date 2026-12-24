import type {
  DataPack,
  DivisionFormationId,
  DomainId,
  ScenarioConfig,
  ScenarioUnitSpawn,
  TerrainPatch,
  UnitTemplate,
  WeaponSpec,
} from '../types';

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
    const parsed = JSON.parse(raw) as DataPack;
    if (!parsed.rules || !parsed.templates || !parsed.weapons || !parsed.scenarios?.length) {
      return null;
    }
    return parsed;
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

export function validateUnitTemplate(pack: DataPack, tpl: UnitTemplate): string[] {
  const errors: string[] = [];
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

export function upsertWeaponSpec(pack: DataPack, spec: WeaponSpec): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!spec.id.trim()) errors.push('武器 ID 不可為空');
  if (!spec.name.trim()) errors.push('武器名稱不可為空');
  if (spec.range <= 0) errors.push('射程必須大於 0');
  if (spec.reloadTime <= 0) errors.push('裝填時間必須大於 0');
  if (spec.damage < 0) errors.push('傷害不可小於 0');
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
    let divIdx = 0;

    for (const entry of roster) {
      const tpl = pack.templates[entry.templateId];
      if (!tpl || entry.count <= 0) continue;
      divIdx++;
      const divId = `custom_${faction}_div_${divIdx}`;
      const startX = w * 0.5 + (divIdx - (roster.length + 1) * 0.5) * spacing * 2.4;

      for (let i = 0; i < entry.count; i++) {
        const offsetX = entry.divisionFormation === 'line_abreast' ? (i - (entry.count - 1) * 0.5) * spacing : 0;
        const offsetY = entry.divisionFormation === 'line_abreast' ? 0 : (faction === 'blue' ? 1 : -1) * i * spacing;
        units.push({
          id: `${faction}_${divIdx}_${i + 1}`,
          name: `${tpl.classLabel} ${i + 1}號`,
          faction,
          templateId: tpl.templateId,
          divisionId: divId,
          divisionName: entry.divisionName || `${faction === 'blue' ? '我方' : '敵方'}第 ${divIdx} 分隊`,
          divisionFormation: entry.divisionFormation,
          x: Math.max(200, Math.min(w - 200, startX + offsetX)),
          y: Math.max(200, Math.min(h - 200, baseY + offsetY)),
          angleDeg,
          stanceId: tpl.defaultStance,
        });
      }
    }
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
