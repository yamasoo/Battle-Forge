import { findShortestNodePath, type StrategicGraph, type StrategicNode } from './graph';

/**
 * Generic strategic-layer fleet movement, encounter detection, and
 * tactical battle handoff primitives.
 *
 * Domain-agnostic so both LOGH3's 32-region campaign and future Battle-Forge
 * grand-strategy modes (naval / land / space) can share one clean contract.
 */

export interface StrategicFleetUnit {
  id: string;
  name: string;
  faction: number;
  /** Assigned lead commander ID referencing `StrategicCampaignPack.commanders`. */
  admiralId?: number | null;
  /** Optional adjutant/vice commander ID. */
  adjutantId?: number | null;
  regionId: number;
  previousRegionId: number;
  destinationRegionId: number | null;
  /** Remaining ship/troop counts per unit class. */
  shipsByKind: number[];
  alive: boolean;
}

export interface StrategicEncounter {
  regionId: number;
  /** Factions present in this contested region. */
  factions: number[];
  fleets: StrategicFleetUnit[];
}

export interface BattleHandoffResult {
  regionId: number;
  winnerFaction: number | null;
  /** Map of fleetId -> remaining total ships (0 = annihilated). */
  survivingShipsByFleetId: Record<string, number>;
  /** Optional per-kind ship writeback: fleetId -> shipsByKind[]. */
  survivingByKind?: Record<string, number[]>;
}

/**
 * Advance all living strategic fleets with a destination by 1 hop along the
 * shortest path in `graph`, then detect all regions where opposing factions
 * meet (or a fleet enters an enemy-owned region).
 */
export function stepStrategicFleetMovements(
  graph: StrategicGraph,
  fleets: StrategicFleetUnit[],
  isPassable?: (nodeId: number, fleet: StrategicFleetUnit) => boolean,
): StrategicEncounter[] {
  for (const fleet of fleets) {
    if (!fleet.alive || fleet.destinationRegionId === null) continue;
    if (fleet.regionId === fleet.destinationRegionId) {
      fleet.destinationRegionId = null;
      continue;
    }
    const path = findShortestNodePath(
      graph,
      fleet.regionId,
      fleet.destinationRegionId,
      isPassable ? (id) => isPassable(id, fleet) : undefined,
    );
    if (path.length >= 2) {
      fleet.previousRegionId = fleet.regionId;
      fleet.regionId = path[1];
      if (fleet.regionId === fleet.destinationRegionId) {
        fleet.destinationRegionId = null;
      }
    } else {
      fleet.destinationRegionId = null;
    }
  }

  // Group living fleets by region
  const byRegion = new Map<number, StrategicFleetUnit[]>();
  for (const fleet of fleets) {
    if (!fleet.alive) continue;
    const list = byRegion.get(fleet.regionId) ?? [];
    list.push(fleet);
    byRegion.set(fleet.regionId, list);
  }

  const encounters: StrategicEncounter[] = [];
  for (const [regionId, regionFleets] of byRegion.entries()) {
    const factions = Array.from(new Set(regionFleets.map((f) => f.faction))).sort((a, b) => a - b);
    const node = graph.nodes[regionId];
    const enteredEnemyTerritory =
      node !== undefined &&
      node.owner !== undefined &&
      factions.some((f) => f !== node.owner);

    if (factions.length >= 2 || enteredEnemyTerritory) {
      encounters.push({ regionId, factions, fleets: regionFleets });
    }
  }
  return encounters;
}

/**
 * Write tactical battle outcomes back onto the strategic nodes and fleets.
 */
export function applyBattleHandoffToCampaign(
  nodes: StrategicNode[],
  fleets: StrategicFleetUnit[],
  result: BattleHandoffResult,
): void {
  for (const fleet of fleets) {
    if (!(fleet.id in result.survivingShipsByFleetId)) continue;
    const remaining = result.survivingShipsByFleetId[fleet.id];
    if (remaining <= 0) {
      fleet.alive = false;
      fleet.shipsByKind = fleet.shipsByKind.map(() => 0);
      fleet.destinationRegionId = null;
    } else if (result.survivingByKind?.[fleet.id]) {
      fleet.shipsByKind = [...result.survivingByKind[fleet.id]];
    }
  }

  if (result.winnerFaction !== null) {
    const node = nodes[result.regionId];
    if (node) {
      node.owner = result.winnerFaction;
    }
  }
}
