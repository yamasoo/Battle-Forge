import {
  applyBattleHandoffToCampaign,
  type BattleHandoffResult,
  type StrategicEncounter,
} from '../../strategy/campaign';
import type { Logh3FormationTemplate, Logh3OwnerId, Logh3Pack, Logh3ShipKindSpec } from '../types';
import { CLEAN_SHIP_KINDS, CLEAN_SLOT_TABLE } from '../tactical/demoBattle';
import { buildTacticalFleet, totalFleetShips } from '../tactical/fleetOrg';
import { Logh3TacticalMap } from '../tactical/map';
import { Logh3BattleEngine } from '../tactical/phaseEngine';
import { applyPostBattleAdmiralHonors } from './honors';
import type { Logh3CampaignState, Logh3StrategicFleet } from './state';

const FALLBACK_FORMATION: Logh3FormationTemplate = {
  index: 1,
  name: '紡錘陣',
  pairs: [
    [0, 20], [0, 11], [1, 6], [2, 15], [4, 24], [5, 29], [6, 33],
  ],
};

const FALLBACK_SUBSTITUTE: number[][] = [
  [1, 2, 4, 3, 5, 6],
  [2, 4, 0, 3, 5, 6],
  [1, 4, 0, 3, 5, 6],
  [0, 2, 4, 6, 5, 1],
  [2, 1, 0, 6, 5, 3],
  [6, 0, 2, 4, 3, 1],
  [5, 0, 2, 4, 3, 1],
];

/**
 * Hand off a strategic encounter in `encounter.regionId` into a live
 * `Logh3BattleEngine`, placing each fleet at its directional entry point
 * resolved from `state.graph.entryPoints`.
 */
export function createTacticalBattleFromEncounter(
  state: Logh3CampaignState,
  encounter: StrategicEncounter,
  pack?: Logh3Pack,
  seed = 79601,
): Logh3BattleEngine {
  const map = Logh3TacticalMap.fromPack(pack, encounter.regionId);
  const slotTable = pack?.formationSlots ?? CLEAN_SLOT_TABLE;
  const shipKinds: [readonly Logh3ShipKindSpec[], readonly Logh3ShipKindSpec[]] = pack
    ? [pack.shipKinds[0], pack.shipKinds[1]]
    : [CLEAN_SHIP_KINDS, CLEAN_SHIP_KINDS];
  const formations = pack?.formations?.length ? pack.formations : [FALLBACK_FORMATION];
  const substituteOrders = pack?.substituteOrders ?? FALLBACK_SUBSTITUTE;

  const tacticalFleets = encounter.fleets.map((sf, idx) => {
    const lf = sf as Logh3StrategicFleet;
    const admiral =
      state.admirals.find((a) => a.id === lf.admiralId) ??
      state.admirals.find((a) => a.faction === lf.faction) ??
      state.admirals[0];
    const adjutant =
      lf.adjutantId !== null
        ? state.admirals.find((a) => a.id === lf.adjutantId) ?? null
        : null;

    const entry = map.entryFor(state.graph, lf.previousRegionId);
    // Slight offset if multiple fleets share an entry point
    const spawnX = Math.max(120, Math.min(map.worldW - 120, entry.x + (lf.faction === 0 ? -180 : 180) + idx * 40));
    const spawnY = Math.max(120, Math.min(map.worldH - 120, entry.y + (idx % 2 === 0 ? -80 : 80)));
    const headingRad = lf.faction === 0 ? 0 : Math.PI;
    const formation = formations[lf.formationIndex] ?? formations[0];

    return buildTacticalFleet({
      id: lf.id,
      name: lf.name,
      faction: lf.faction,
      admiral,
      adjutant,
      x: spawnX,
      y: spawnY,
      headingRad,
      formation,
      slotTable,
      shipKinds: shipKinds[lf.faction],
      stockByKind: [...lf.shipsByKind],
      substituteOrders,
      mobilityTable: pack?.mobilityTable,
      morale: lf.morale,
    });
  });

  const regionSites = state.planets
    .filter((p) => p.regionId === encounter.regionId)
    .map((p) => ({
      id: p.id,
      name: p.name,
      owner: p.owner,
      isFortress: p.isFortress,
      defence: p.defence,
      maxDefence: p.maxDefence,
      x: p.x,
      y: p.y,
      gunRange: p.isFortress ? 540 : undefined,
      gunPower: p.isFortress ? 1500 : undefined,
    }));

  return new Logh3BattleEngine({
    map,
    slotTable,
    shipKinds,
    mobilityTable: pack?.mobilityTable,
    fleets: tacticalFleets,
    sites: regionSites,
    seed,
  });
}

/**
 * Commit the outcome of a finished `Logh3BattleEngine` back into the
 * strategic campaign state (surviving ships, annihilations, region owner).
 */
export function commitTacticalBattleToCampaign(
  state: Logh3CampaignState,
  regionId: number,
  engine: Logh3BattleEngine,
): BattleHandoffResult {
  const survivingShipsByFleetId: Record<string, number> = {};
  const survivingByKind: Record<string, number[]> = {};

  for (const tf of engine.fleets) {
    const total = tf.alive ? totalFleetShips(tf) : 0;
    survivingShipsByFleetId[tf.id] = total;
    const byKind = [0, 0, 0, 0, 0, 0, 0];
    if (tf.alive) {
      for (const sq of tf.squadrons) {
        if (sq.alive && sq.shipKind >= 0 && sq.shipKind < 7) {
          byKind[sq.shipKind] += sq.ships;
        }
      }
    }
    survivingByKind[tf.id] = byKind;
  }

  const winnerFaction = engine.winner === 0 || engine.winner === 1 ? engine.winner : null;
  const result: BattleHandoffResult = {
    regionId,
    winnerFaction,
    survivingShipsByFleetId,
    survivingByKind,
  };

  applyBattleHandoffToCampaign(state.graph.nodes, state.fleets, result);

  // Write back captured planets / fortresses and remaining defence
  for (const site of engine.sites) {
    const pl = state.planets.find((p) => p.id === site.id);
    if (pl) {
      pl.owner = site.owner;
      pl.defence = site.defence;
    }
  }

  if (winnerFaction !== null && state.regions[regionId]) {
    state.regions[regionId].owner = winnerFaction as Logh3OwnerId;
  }

  // Phase D: post-battle admiral merit, promotion ladder & KIA/POW fate
  applyPostBattleAdmiralHonors(state, engine, regionId);

  state.events.push({
    year: state.year,
    month: state.month,
    kind: 'battle',
    regionId,
    detail: `Tactical battle at ${state.regions[regionId]?.name ?? regionId} ended (winner=${String(winnerFaction)})`,
  });

  return result;
}
