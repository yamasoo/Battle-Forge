import { lookupThresholdRatePerMille } from '../strategy/economy';
import type { Logh3Admiral, Logh3AdmiralStats, Logh3GrowthRow, Logh3Pack } from './types';

export const DEFAULT_MOBILITY_TABLE: readonly number[] = [
  0, 0, 7, 14, 21, 28, 35, 42, 49, 56, 63, 0,
];

export const DEFAULT_STRENGTH_WEIGHTS: readonly number[] = [
  4, 3, 3, 3, 2, 1, 3, 0,
];

/**
 * Combine admiral and optional adjutant stats by taking per-stat maximum,
 * matching LOGH3's fleet organization rule (`fleet-org-panel.json`).
 */
export function effectiveAdmiralStats(
  admiral: Pick<Logh3Admiral, 'stats'>,
  adjutant?: Pick<Logh3Admiral, 'stats'> | null,
): Logh3AdmiralStats {
  const a = admiral.stats;
  if (!adjutant) return { ...a };
  const b = adjutant.stats;
  return {
    leadership: Math.max(a.leadership, b.leadership),
    movement: Math.max(a.movement, b.movement),
    turning: Math.max(a.turning, b.turning),
    administration: Math.max(a.administration, b.administration),
    beam: Math.max(a.beam, b.beam),
    missile: Math.max(a.missile, b.missile),
    fighter: Math.max(a.fighter, b.fighter),
    defense: Math.max(a.defense, b.defense),
    occupation: Math.max(a.occupation, b.occupation),
    operation: Math.max(a.operation, b.operation),
  };
}

/**
 * Compute fleet mobility percentage (`fleet-editor.json`, 297B:083F):
 *   100 - trunc((270 - 2 * max(admiral.operation, adjutant.operation)) * table[groups] / 100)
 *
 * Verified against Reinhardt (operation = 115):
 *   2 groups -> 98%, 3 groups -> 95%, 8 groups -> 81%.
 */
export function computeFleetMobility(
  admiral: Pick<Logh3Admiral, 'stats'>,
  adjutant: Pick<Logh3Admiral, 'stats'> | null | undefined,
  groupCount: number,
  mobilityTable: readonly number[] = DEFAULT_MOBILITY_TABLE,
): number {
  const op = effectiveAdmiralStats(admiral, adjutant).operation;
  const idx = Math.max(0, Math.min(mobilityTable.length - 1, Math.trunc(groupCount)));
  const penalty = Math.trunc(((270 - 2 * op) * mobilityTable[idx]) / 100);
  return Math.max(0, Math.min(100, 100 - penalty));
}

/**
 * Compute unit combat strength (`ship-strength-weights.json`, 2E54:1876):
 *   trunc(weights[kind] * ships * 1000 / fullShips)
 */
export function computeUnitStrength(
  kind: number,
  ships: number,
  fullShips: number,
  weights: readonly number[] = DEFAULT_STRENGTH_WEIGHTS,
): number {
  if (ships <= 0 || fullShips <= 0) return 0;
  const w = weights[kind] ?? 0;
  return Math.trunc((w * ships * 1000) / fullShips);
}

/**
 * Compute attack ellipse denominator K (`ship-kind-table.json`, docs/re/94):
 *   K = (b^2 / a) / (1 - e * cos(theta)) * (fleetAbility / 100)
 * where e = sqrt(1 - b^2 / a^2).
 */
export function computeAttackEllipseK(
  semiMajor: number,
  semiMinor: number,
  angleRad: number,
  fleetAbility: number,
): number {
  if (semiMajor <= 0 || semiMinor <= 0) return 0;
  const ratioSq = (semiMinor * semiMinor) / (semiMajor * semiMajor);
  const e = Math.sqrt(Math.max(0, 1 - ratioSq));
  const semiLatus = (semiMinor * semiMinor) / semiMajor;
  const denom = 1 - e * Math.cos(angleRad);
  if (denom <= 0) return 0;
  return (semiLatus / denom) * (fleetAbility / 100);
}

/**
 * Resolve substitute ship kind when desired kind cannot form a full group
 * (`fleet-editor.json` substitute table, 0FF4:0B38). Returns -1 if none available.
 */
export function resolveSubstituteShipKind(
  desiredKind: number,
  stockByKind: readonly number[],
  fullShipsByKind: readonly number[],
  substituteOrders: readonly (readonly number[])[],
): number {
  const canForm = (k: number): boolean => {
    const full = fullShipsByKind[k] ?? 0;
    const stock = stockByKind[k] ?? 0;
    return full > 0 && stock >= full;
  };
  if (canForm(desiredKind)) return desiredKind;
  for (const fallback of substituteOrders[desiredKind] ?? []) {
    if (canForm(fallback)) return fallback;
  }
  return -1;
}

/**
 * Look up monthly planetary economy growth rate per mille (`growth-table.json`).
 * If `defence < 3000`, the rate is multiplied by 3/2 (integer division).
 */
export function lookupGrowthRatePerMille(
  economy: number,
  defence: number,
  table: readonly Logh3GrowthRow[],
): number {
  return lookupThresholdRatePerMille(economy, defence, table, {
    lowDefenceThreshold: 3000,
    lowDefenceNum: 3,
    lowDefenceDen: 2,
  });
}

/**
 * Distribution safety gate: public bundles must never include `localOnly`
 * original or derived LOGH3 assets.
 */
export function findPublicExportViolations(pack: Logh3Pack): string[] {
  const bad: string[] = [];
  for (const asset of pack.assets ?? []) {
    if (asset.localOnly) {
      bad.push(`localOnly asset "${asset.id}" (${asset.path}) cannot be included in public exports`);
    }
  }
  return bad;
}
