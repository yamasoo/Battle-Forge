/**
 * Domain-agnostic AI strategic doctrine & advance-route evaluator.
 *
 * Generalizes LOGH3's 12-state strategic advance table (`ai-advance-routes.json`)
 * so any grand-strategy campaign (LOGH, Romance of the Three Kingdoms, naval wars)
 * can define state-driven priority routes per faction.
 */

export interface StrategicDoctrine {
  id?: string;
  /** Faction index (0..N-1). */
  faction: number;
  /** Discrete strategic posture / state code computed from key regional flags. */
  stateCode: number;
  description: string;
  /** Ordered list of candidate target region sequences; first unowned node is chosen. */
  routes: number[][];
}

/**
 * Evaluate a faction's active strategic doctrine for `stateCode` and return
 * the first region id along its priority routes not currently owned by `faction`.
 * Falls back to `fallbackRegionId` if no unowned route target exists.
 */
export function selectDoctrineTarget(
  doctrines: readonly StrategicDoctrine[],
  faction: number,
  stateCode: number,
  regionOwners: readonly number[],
  fallbackRegionId: number,
): number {
  const entry = doctrines.find(
    (d) => d.faction === faction && d.stateCode === stateCode,
  );
  if (entry) {
    for (const route of entry.routes) {
      for (const regionId of route) {
        const owner = regionOwners[regionId];
        if (owner !== undefined && owner !== faction) {
          return regionId;
        }
      }
    }
  }
  return fallbackRegionId;
}
