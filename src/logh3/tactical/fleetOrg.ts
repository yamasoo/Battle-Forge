import {
  projectFormationPositions,
  projectSlotOffset,
  type FormationSlotTable,
} from '../../tactical/formationSlots';
import {
  computeFleetMobility,
  computeUnitStrength,
  effectiveAdmiralStats,
  resolveSubstituteShipKind,
} from '../rules';
import type {
  Logh3Admiral,
  Logh3AdmiralStats,
  Logh3FactionId,
  Logh3FormationTemplate,
  Logh3ShipKindSpec,
} from '../types';

export interface Logh3Squadron {
  id: string;
  slotIndex: number;
  shipKind: number; // 0..7
  isFlagship: boolean;
  ships: number;
  maxShips: number;
  ammo: number;     // 0..100
  fuel: number;     // 0..100
  x: number;
  y: number;
  alive: boolean;
}

export type Logh3FleetOrderKind = 'hold' | 'move' | 'rotate' | 'attack' | 'defend' | 'scout' | 'occupy' | 'retreat';

export interface Logh3FleetOrder {
  kind: Logh3FleetOrderKind;
  targetX?: number;
  targetY?: number;
  /** Desired heading in radians when kind === 'rotate'. */
  targetHeadingRad?: number;
  targetFleetId?: string;
  targetSiteId?: number;
  /** Target strategic region id when kind === 'retreat'. */
  retreatToRegionId?: number;
}

/** Clean-room fallback set of all 8 LOGH3 formation templates (indices 0..7). */
export const DEFAULT_LOGH3_FORMATIONS: readonly Logh3FormationTemplate[] = [
  { index: 0, name: '圓錐', pairs: [[0, 20], [0, 11], [1, 2], [1, 6], [2, 7], [2, 15], [4, 16], [4, 24], [5, 29], [6, 33]] },
  { index: 1, name: '紡錘', pairs: [[0, 20], [0, 11], [1, 6], [1, 7], [2, 15], [2, 16], [4, 24], [4, 25], [5, 29], [6, 33]] },
  { index: 2, name: '半月', pairs: [[0, 20], [0, 10], [0, 12], [2, 5], [2, 8], [3, 29], [4, 14], [4, 17], [5, 33], [6, 34]] },
  { index: 3, name: 'Ｖ字', pairs: [[0, 20], [0, 14], [0, 17], [1, 5], [1, 8], [2, 0], [2, 4], [4, 24], [5, 29], [6, 38]] },
  { index: 4, name: 'Ｍ字', pairs: [[0, 20], [0, 6], [0, 7], [1, 0], [1, 4], [2, 14], [2, 17], [4, 28], [5, 30], [6, 38]] },
  { index: 5, name: 'Ｔ字', pairs: [[0, 20], [0, 9], [0, 10], [0, 11], [0, 12], [0, 13], [2, 29], [4, 38], [5, 24], [6, 25]] },
  { index: 6, name: '分散', pairs: [[0, 20], [0, 0], [1, 4], [1, 18], [2, 22], [2, 36], [3, 40], [4, 11], [5, 29], [6, 38]] },
  { index: 7, name: '密集', pairs: [[0, 20], [0, 15], [0, 16], [1, 19], [1, 21], [2, 24], [2, 25], [4, 11], [5, 29], [6, 28]] },
];

export interface Logh3TacticalFleet {
  id: string;
  name: string;
  faction: Logh3FactionId;
  admiral: Logh3Admiral;
  adjutant: Logh3Admiral | null;
  effectiveStats: Logh3AdmiralStats;
  /** Guaranteed flagship transfer (e.g. Müller in LOGH3 SP enhanced rules). */
  guaranteedFlagshipTransfer?: boolean;
  formationIndex: number;
  x: number;
  y: number;
  headingRad: number;
  morale: number; // 0..100
  mobility: number; // 0..100
  squadrons: Logh3Squadron[];
  order: Logh3FleetOrder;
  alive: boolean;
  /** True when the fleet successfully escaped via a friendly retreat exit. */
  retreated?: boolean;
  /** Strategic region the fleet retreated into. */
  retreatToRegionId?: number;
}

export interface BuildFleetOptions {
  id: string;
  name: string;
  faction: Logh3FactionId;
  admiral: Logh3Admiral;
  adjutant?: Logh3Admiral | null;
  guaranteedFlagshipTransfer?: boolean;
  x: number;
  y: number;
  headingRad: number;
  formation: Logh3FormationTemplate;
  slotTable: FormationSlotTable;
  shipKinds: readonly Logh3ShipKindSpec[];
  stockByKind: number[];
  substituteOrders: readonly (readonly number[])[];
  mobilityTable?: readonly number[];
  morale?: number;
}

/**
 * Assemble a tactical fleet from a formation template and available ship stock,
 * deducting full groups from `stockByKind` (in place) and projecting each
 * squadron onto its rotated 41-slot formation coordinates.
 */
export function buildTacticalFleet(opts: BuildFleetOptions): Logh3TacticalFleet {
  const fullShipsByKind = opts.shipKinds.map((s) => s.fullShips);
  const squadrons: Logh3Squadron[] = [];
  const assignments: { unitId: string; slotIndex: number }[] = [];

  for (let i = 0; i < opts.formation.pairs.length; i += 1) {
    const [desiredKind, slotIndex] = opts.formation.pairs[i];
    const chosenKind = resolveSubstituteShipKind(
      desiredKind,
      opts.stockByKind,
      fullShipsByKind,
      opts.substituteOrders,
    );
    if (chosenKind < 0) continue;

    const full = fullShipsByKind[chosenKind];
    opts.stockByKind[chosenKind] -= full;

    const unitId = `${opts.id}_sq_${i}`;
    squadrons.push({
      id: unitId,
      slotIndex,
      shipKind: chosenKind,
      isFlagship: squadrons.length === 0,
      ships: full,
      maxShips: full,
      ammo: 100,
      fuel: 100,
      x: opts.x,
      y: opts.y,
      alive: true,
    });
    assignments.push({ unitId, slotIndex });
  }

  const projected = projectFormationPositions(
    opts.x,
    opts.y,
    opts.headingRad,
    opts.slotTable,
    assignments,
  );
  const posById = new Map(projected.map((p) => [p.unitId, p]));
  for (const sq of squadrons) {
    const p = posById.get(sq.id);
    if (p) {
      sq.x = p.x;
      sq.y = p.y;
    }
  }

  const effStats = effectiveAdmiralStats(opts.admiral, opts.adjutant ?? null);
  const mobility = computeFleetMobility(
    opts.admiral,
    opts.adjutant ?? null,
    squadrons.length,
    opts.mobilityTable,
  );

  return {
    id: opts.id,
    name: opts.name,
    faction: opts.faction,
    admiral: opts.admiral,
    adjutant: opts.adjutant ?? null,
    effectiveStats: effStats,
    guaranteedFlagshipTransfer: opts.guaranteedFlagshipTransfer,
    formationIndex: opts.formation.index,
    x: opts.x,
    y: opts.y,
    headingRad: opts.headingRad,
    morale: opts.morale ?? 100,
    mobility,
    squadrons,
    order: { kind: 'hold' },
    alive: squadrons.length > 0,
  };
}

/** Reassign a fleet's living squadrons to a new formation template and re-project their slots. */
export function changeFleetFormation(
  fleet: Logh3TacticalFleet,
  formation: Logh3FormationTemplate,
  slotTable: FormationSlotTable,
): void {
  const living = fleet.squadrons.filter((sq) => sq.alive);
  if (living.length === 0) return;

  // Keep flagship first so it stays on the formation's primary slot (typically centre 20)
  living.sort((a, b) => (a.isFlagship === b.isFlagship ? 0 : a.isFlagship ? -1 : 1));

  const templateSlots = formation.pairs.map((p) => p[1]);
  const used = new Set<number>();
  for (let i = 0; i < living.length; i += 1) {
    let targetSlot = templateSlots[i];
    if (targetSlot === undefined || used.has(targetSlot)) {
      const fallback = slotTable.slots.find((s) => !used.has(s.index));
      targetSlot = fallback ? fallback.index : slotTable.centreIndex;
    }
    used.add(targetSlot);
    living[i].slotIndex = targetSlot;
  }

  fleet.formationIndex = formation.index;
  syncFleetSquadronPositions(fleet, slotTable);
}

/** Replace or swap a tactical fleet's commander / adjutant and recompute effective stats & mobility. */
export function setFleetCommanders(
  fleet: Logh3TacticalFleet,
  admiral: Logh3Admiral,
  adjutant: Logh3Admiral | null,
  mobilityTable?: readonly number[],
): void {
  fleet.admiral = admiral;
  fleet.adjutant = adjutant;
  fleet.effectiveStats = effectiveAdmiralStats(admiral, adjutant);
  const aliveCount = fleet.squadrons.filter((s) => s.alive).length;
  fleet.mobility = computeFleetMobility(admiral, adjutant, aliveCount, mobilityTable);
}

/** Sync all living squadrons to their rotated slot positions around the fleet anchor. */
export function syncFleetSquadronPositions(
  fleet: Logh3TacticalFleet,
  slotTable: FormationSlotTable,
): void {
  for (const sq of fleet.squadrons) {
    if (!sq.alive) continue;
    const slot = slotTable.slots[sq.slotIndex] ?? slotTable.slots.find((s) => s.index === sq.slotIndex);
    if (!slot) continue;
    const pos = projectSlotOffset(fleet.x, fleet.y, fleet.headingRad, slot);
    sq.x = pos.x;
    sq.y = pos.y;
  }
}

/** Total fleet combat strength using LOGH3's ship-strength-weights formula. */
export function totalFleetStrength(
  fleet: Logh3TacticalFleet,
  weights?: readonly number[],
): number {
  let total = 0;
  for (const sq of fleet.squadrons) {
    if (!sq.alive) continue;
    total += computeUnitStrength(sq.shipKind, sq.ships, sq.maxShips, weights);
  }
  return total;
}

/** Total surviving ships across all squadrons in a fleet. */
export function totalFleetShips(fleet: Logh3TacticalFleet): number {
  let sum = 0;
  for (const sq of fleet.squadrons) {
    if (sq.alive) sum += sq.ships;
  }
  return sum;
}
