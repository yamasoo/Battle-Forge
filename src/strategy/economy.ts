/**
 * Domain-agnostic piecewise threshold rate lookup and monthly economy helpers.
 *
 * Shared between LOGH3's `growth-table.json` (economy -> per-mille growth rate,
 * with low-defence 3/2 bonus) and any Battle-Forge grand-strategy campaign
 * (e.g. Romance of the Three Kingdoms commercial / population diminishing curves).
 */

export interface ThresholdRateRow {
  threshold: number;
  ratePerMille: number;
}

export interface ThresholdLookupOptions {
  /** If `defence < lowDefenceThreshold`, multiply rate by `lowDefenceNum / lowDefenceDen`. */
  lowDefenceThreshold?: number;
  lowDefenceNum?: number;
  lowDefenceDen?: number;
}

export const DEFAULT_THRESHOLD_GROWTH_TABLE: readonly ThresholdRateRow[] = [
  { threshold: 0, ratePerMille: 90 },
  { threshold: 2000, ratePerMille: 74 },
  { threshold: 5000, ratePerMille: 62 },
  { threshold: 10000, ratePerMille: 52 },
  { threshold: 20000, ratePerMille: 47 },
  { threshold: 40000, ratePerMille: 42 },
  { threshold: 70000, ratePerMille: 36 },
  { threshold: 100000, ratePerMille: 30 },
];

/**
 * Look up a per-mille rate from an ascending `threshold` table.
 * Matches LOGH3's exact piecewise step semantics when `lowDefenceThreshold = 3000`.
 */
export function lookupThresholdRatePerMille(
  value: number,
  defence: number,
  table: readonly ThresholdRateRow[],
  options: ThresholdLookupOptions = {},
): number {
  if (table.length === 0) return 0;
  let rate = table[table.length - 1].ratePerMille;
  for (let i = 0; i < table.length - 1; i += 1) {
    if (table[i + 1].threshold >= value) {
      rate = table[i].ratePerMille;
      break;
    }
  }
  const lowThreshold = options.lowDefenceThreshold ?? 0;
  if (lowThreshold > 0 && defence < lowThreshold) {
    const num = options.lowDefenceNum ?? 3;
    const den = options.lowDefenceDen ?? 2;
    if (den > 0) {
      rate = Math.trunc((rate * num) / den);
    }
  }
  return rate;
}

/** Compute monthly integer economy growth delta from an annual per-mille rate. */
export function computeMonthlyEconomyDelta(
  economy: number,
  annualRatePerMille: number,
  minDelta = 1,
): number {
  return Math.max(minDelta, Math.trunc((economy * annualRatePerMille) / 12000));
}

/** Compute monthly integer tax revenue from regional economy and tax rate (per 10,000). */
export function computeMonthlyTax(economy: number, taxRate: number): number {
  return Math.max(0, Math.trunc((economy * taxRate) / 10000));
}
