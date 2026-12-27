/**
 * Domain-agnostic Strategic Scenario Initial Deployment Schema.
 *
 * Designed to be reused directly by Battle-Forge Studio's future Strategic
 * Scenario Editor as well as LOGH3 historical/novel scenarios (`s1_796`, `dt8`,
 * `dt9`, `dta`). Pure JSON-serializable data with zero LOGH3 binary coupling.
 */

export interface StrategicScenarioFleetSpec {
  /** Unique fleet/army identifier within the scenario (e.g. `emp_slot0`, `wei_vanguard`). */
  id: string;
  /** Display name (e.g. `帝國第１艦隊` or `曹操中軍`). */
  name: string;
  /** Faction index (0..N-1; e.g. 0 = Empire / Wei, 1 = Alliance / Shu, 2 = Wu). */
  faction: number;
  /** Primary commander / admiral id. */
  admiralId: number;
  /** Optional adjutant / vice-commander id (`null` if none). */
  adjutantId: number | null;
  /** Starting strategic graph node (region) id. */
  regionId: number;
  /** Optional initial march destination node id (`null` = stationed/holding). */
  destinationRegionId: number | null;
  /** Initial tactical formation template index (0..7 or domain-specific). */
  formationIndex: number;
  /** Initial fleet/army morale (0..100). */
  morale: number;
  /** Ship/unit counts per kind (7-element array `[B, H, C, A, D, T, E]` for LOGH3). */
  shipsByKind: number[];
}

export interface StrategicScenarioSpec {
  id: string;
  name: string;
  /** Optional short historical/novel summary shown in scenario picker. */
  summary?: string;
  year: number;
  month: number;
  turn: number;
  /** Starting military treasury per faction `[faction0, faction1, ...]`. */
  treasury: number[];
  /** Optional per-node owner overrides (faction index or neutral owner id). */
  regionOwners?: number[];
  /** Initial fleet/army deployments on the strategic map. */
  fleets: StrategicScenarioFleetSpec[];
}

/** Validate a Studio-authored or imported StrategicScenarioSpec and return human-readable issues. */
export function validateStrategicScenarioSpec(
  spec: StrategicScenarioSpec,
  nodeCount: number,
  factionCount?: number,
): string[] {
  const errors: string[] = [];
  if (!spec.id.trim()) errors.push('Scenario id is required');
  if (!spec.name.trim()) errors.push('Scenario name is required');
  if (spec.month < 1 || spec.month > 12) errors.push(`Invalid month: ${spec.month}`);
  if (!Array.isArray(spec.treasury) || spec.treasury.length === 0) {
    errors.push('Scenario treasury array must have at least 1 faction entry');
  }
  const seenIds = new Set<string>();
  for (const fl of spec.fleets) {
    if (seenIds.has(fl.id)) errors.push(`Duplicate fleet id: ${fl.id}`);
    seenIds.add(fl.id);
    if (fl.faction < 0 || (factionCount !== undefined && fl.faction >= factionCount)) {
      errors.push(`Fleet ${fl.id} has out-of-range faction ${fl.faction}`);
    }
    if (fl.regionId < 0 || fl.regionId >= nodeCount) {
      errors.push(`Fleet ${fl.id} has out-of-range regionId ${fl.regionId}`);
    }
    if (
      fl.destinationRegionId !== null &&
      (fl.destinationRegionId < 0 || fl.destinationRegionId >= nodeCount)
    ) {
      errors.push(`Fleet ${fl.id} has out-of-range destinationRegionId ${fl.destinationRegionId}`);
    }
    const total = fl.shipsByKind.reduce((a, b) => a + Math.max(0, b), 0);
    if (total <= 0) errors.push(`Fleet ${fl.id} has zero total ships`);
  }
  return errors;
}
