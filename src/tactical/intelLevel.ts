/**
 * Generic progressive fog-of-war / reconnaissance intel levels (0..3).
 *
 * Shared contract usable by LOGH3's scouting levels (0=hidden, 1=contact,
 * 2=strength/count, 3=full admiral & ship breakdown) and Battle-Forge's
 * realtime `fogView.ts`.
 */

export type IntelLevel = 0 | 1 | 2 | 3;

export type IntelLabel = 'none' | 'contact' | 'strength' | 'full';

export const INTEL_LABELS: Record<IntelLevel, IntelLabel> = {
  0: 'none',
  1: 'contact',
  2: 'strength',
  3: 'full',
};

/**
 * Resolve a progressive intel level from distance and sensor range.
 * - `> sensorRange`: 0 (none)
 * - `0.65..1.0 * sensorRange`: 1 (contact)
 * - `0.35..0.65 * sensorRange`: 2 (strength)
 * - `<= 0.35 * sensorRange`: 3 (full)
 * `bonusLevels` allows scout units or active recon commands to boost intel.
 */
export function resolveIntelLevel(
  distance: number,
  sensorRange: number,
  bonusLevels = 0,
): IntelLevel {
  if (sensorRange <= 0 || distance > sensorRange) {
    return 0;
  }
  const ratio = distance / sensorRange;
  let base = 1;
  if (ratio <= 0.35) base = 3;
  else if (ratio <= 0.65) base = 2;
  const boosted = Math.max(0, Math.min(3, base + Math.trunc(bonusLevels)));
  return boosted as IntelLevel;
}

export function canInspectEnemyDetail(level: IntelLevel): boolean {
  return level >= 3;
}
