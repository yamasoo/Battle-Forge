import {
  applyBattleHandoffToCampaign,
  type BattleHandoffResult,
  type StrategicEncounter,
} from '../../strategy/campaign';
import type { Logh3FormationTemplate, Logh3OwnerId, Logh3Pack, Logh3ShipKindSpec } from '../types';
import { CLEAN_SHIP_KINDS, CLEAN_SLOT_TABLE } from '../tactical/demoBattle';
import { buildTacticalFleet, totalFleetShips } from '../tactical/fleetOrg';
import { Logh3TacticalMap } from '../tactical/map';
import { Logh3BattleEngine, type Logh3RetreatExit } from '../tactical/phaseEngine';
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

  const savedPositions = state.ongoingBattles?.[encounter.regionId]?.fleetPositions;
  const placedPositions: { x: number; y: number }[] = [];

  const pickHomeSite = (faction: 0 | 1) => {
    const owned = regionSites.filter((s) => s.owner === faction);
    if (owned.length === 0) return null;
    // Prefer own fortress, then highest-defence/economy planet
    const fortress = owned.find((s) => s.isFortress);
    if (fortress) return fortress;
    return owned.slice().sort((a, b) => b.maxDefence - a.maxDefence)[0];
  };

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

    let desiredX: number;
    let desiredY: number;
    let headingRad = lf.faction === 0 ? 0 : Math.PI;

    const saved = savedPositions?.[lf.id];
    if (saved) {
      // 1. Resume from last month's exact battle position
      desiredX = saved.x;
      desiredY = saved.y;
      headingRad = saved.headingRad;
    } else if (lf.previousRegionId === encounter.regionId) {
      // 2. Stationary defender: spawn around own fortress or home planet in this region
      const home = pickHomeSite(lf.faction);
      if (home) {
        const angle = (idx * 1.15) + (lf.faction === 0 ? 0 : Math.PI);
        desiredX = home.x + Math.cos(angle) * 140;
        desiredY = home.y + Math.sin(angle) * 140;
      } else if (map.rallyPoints.length > 0) {
        const rally = map.rallyPoints[idx % map.rallyPoints.length];
        desiredX = rally.x + (lf.faction === 0 ? -140 : 140);
        desiredY = rally.y + (idx % 2 === 0 ? -90 : 90);
      } else {
        desiredX = lf.faction === 0 ? map.worldW * 0.34 : map.worldW * 0.66;
        desiredY = map.worldH * 0.5 + (idx % 2 === 0 ? -120 : 120);
      }
    } else {
      // 3. Incoming fleet from adjacent region: use directional entry point
      const hasExplicitEntry =
        state.graph.entryPoints?.[encounter.regionId]?.some(
          (ep) => ep.fromNodeId === lf.previousRegionId,
        ) ?? false;
      if (hasExplicitEntry) {
        const entry = map.entryFor(state.graph, lf.previousRegionId);
        desiredX = entry.x + (idx % 3 - 1) * 90;
        desiredY = entry.y + (idx % 2 === 0 ? -80 : 80);
      } else {
        desiredX = lf.faction === 0 ? map.worldW * 0.22 : map.worldW * 0.78;
        desiredY = map.worldH * 0.5 + (idx % 2 === 0 ? -140 : 140);
      }
    }

    // Always snap to a verified passable open tile so fleets never spawn trapped in obstacles
    const safePos = map.findNearestPassable(desiredX, desiredY, placedPositions, 150);
    placedPositions.push(safePos);

    const formation = formations[lf.formationIndex] ?? formations[0];

    return buildTacticalFleet({
      id: lf.id,
      name: lf.name,
      faction: lf.faction,
      admiral,
      adjutant,
      x: safePos.x,
      y: safePos.y,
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

  // Compute valid retreat exits per faction from adjacent friendly/neutral regions
  const buildRetreatExits = (faction: 0 | 1): Logh3RetreatExit[] => {
    const adj = state.graph.adjacency[encounter.regionId] ?? [];
    const exits: Logh3RetreatExit[] = [];
    for (const adjId of adj) {
      const adjReg = state.regions[adjId];
      if (!adjReg) continue;
      if (adjReg.owner !== faction && adjReg.owner !== 2) continue;
      const hasExplicit =
        state.graph.entryPoints?.[encounter.regionId]?.some((ep) => ep.fromNodeId === adjId) ?? false;
      const raw = hasExplicit
        ? map.entryFor(state.graph, adjId)
        : {
            x: faction === 0 ? 140 : map.worldW - 140,
            y: Math.round(map.worldH * (0.25 + (exits.length % 3) * 0.25)),
          };
      const safe = map.findNearestPassable(raw.x, raw.y, [], 64);
      exits.push({
        targetRegionId: adjId,
        regionName: adjReg.name,
        x: safe.x,
        y: safe.y,
      });
    }
    return exits;
  };

  return new Logh3BattleEngine({
    map,
    slotTable,
    shipKinds,
    mobilityTable: pack?.mobilityTable,
    fleets: tacticalFleets,
    sites: regionSites,
    retreatExits: {
      0: buildRetreatExits(0),
      1: buildRetreatExits(1),
    },
    seed,
    maxTurns: 30,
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
    const survived = tf.alive || Boolean(tf.retreated);
    const total = survived ? totalFleetShips(tf) : 0;
    survivingShipsByFleetId[tf.id] = total;
    const byKind = [0, 0, 0, 0, 0, 0, 0];
    if (survived) {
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

  // Move successfully retreated fleets into their chosen adjacent friendly/neutral region
  for (const tf of engine.fleets) {
    if (!tf.retreated || tf.retreatToRegionId === undefined) continue;
    const sf = state.fleets.find((f) => f.id === tf.id);
    if (sf && totalFleetShips(tf) > 0) {
      sf.alive = true;
      sf.previousRegionId = regionId;
      sf.regionId = tf.retreatToRegionId;
      sf.destinationRegionId = null;
      const destName = state.regions[tf.retreatToRegionId]?.name ?? `星域 ${tf.retreatToRegionId}`;
      state.events.push({
        year: state.year,
        month: state.month,
        kind: 'battle',
        regionId: tf.retreatToRegionId,
        detail: `${sf.name} 戰場撤離成功，退守 ${destName}。`,
      });
    }
  }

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

  // Persist fleet positions if the battle is ongoing (e.g. 30-turn monthly limit),
  // or clear saved positions once a decisive winner is determined.
  if (winnerFaction === null) {
    const fleetPositions: Record<string, { x: number; y: number; headingRad: number }> = {};
    for (const tf of engine.fleets) {
      if (tf.alive) {
        fleetPositions[tf.id] = {
          x: Math.round(tf.x),
          y: Math.round(tf.y),
          headingRad: tf.headingRad,
        };
      }
    }
    if (Object.keys(fleetPositions).length > 0) {
      state.ongoingBattles = {
        ...(state.ongoingBattles ?? {}),
        [regionId]: { fleetPositions },
      };
    }
  } else if (state.ongoingBattles && state.ongoingBattles[regionId]) {
    const next = { ...state.ongoingBattles };
    delete next[regionId];
    state.ongoingBattles = next;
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

/**
 * Resolve entering an enemy/neutral region with no defending enemy fleets:
 * - Enemy fortress present -> requires tactical siege battle (fortress cannon fires!).
 * - Enemy planets present -> auto-resolve planetary landing assault using admiral `occupy` stat.
 * - Empty corridor / no enemy sites -> immediate occupation.
 */
export function resolveUncontestedRegionEntry(
  state: Logh3CampaignState,
  regionId: number,
  captor: 0 | 1,
): { needsBattle: boolean; capturedRegion: boolean } {
  const region = state.regions[regionId];
  if (!region) return { needsBattle: false, capturedRegion: false };

  const enemySites = state.planets.filter(
    (p) => p.regionId === regionId && p.owner !== captor,
  );

  // 1. Enemy fortress requires real tactical battle
  if (enemySites.some((s) => s.isFortress && s.owner !== 2)) {
    return { needsBattle: true, capturedRegion: false };
  }

  // 2. Enemy planets with ground defence -> auto-calculate landing assault via admiral occupy stat
  const enemyPlanets = enemySites.filter((s) => !s.isFortress && s.owner !== 2 && s.defence > 0);
  if (enemyPlanets.length > 0) {
    const attackers = state.fleets.filter(
      (f) => f.alive && f.faction === captor && f.regionId === regionId,
    );
    let bestOccupy = 40;
    let totalShips = 0;
    for (const fl of attackers) {
      totalShips += fl.shipsByKind.reduce((a, b) => a + b, 0);
      const adm = state.admirals.find((a) => a.id === fl.admiralId);
      if (adm && adm.stats.occupation > bestOccupy) bestOccupy = adm.stats.occupation;
    }

    const assaultPower = Math.max(90, Math.round(bestOccupy * 3.5 + totalShips * 0.015));
    let remainingBudget = assaultPower;
    let capturedCount = 0;

    for (const pl of enemyPlanets) {
      if (remainingBudget <= 0) break;
      if (remainingBudget >= pl.defence) {
        remainingBudget -= pl.defence;
        pl.owner = captor;
        pl.defence = Math.max(20, Math.round(pl.maxDefence * 0.25));
        capturedCount += 1;
      } else {
        pl.defence = Math.max(1, pl.defence - remainingBudget);
        remainingBudget = 0;
      }
    }

    // Light landing attrition scaled down by admiral occupy stat (1.5%..5%)
    const lossRate = Math.max(0.015, 0.055 - (bestOccupy / 100) * 0.035);
    let totalLost = 0;
    for (const fl of attackers) {
      for (let k = 0; k < fl.shipsByKind.length; k += 1) {
        const lost = Math.trunc(fl.shipsByKind[k] * lossRate);
        fl.shipsByKind[k] = Math.max(0, fl.shipsByKind[k] - lost);
        totalLost += lost;
      }
    }

    const stillEnemy = state.planets.some(
      (p) => p.regionId === regionId && p.owner !== captor && p.owner !== 2,
    );
    if (!stillEnemy) {
      region.owner = captor;
      if (state.graph.nodes[regionId]) state.graph.nodes[regionId].owner = captor;
      state.events.push({
        year: state.year,
        month: state.month,
        kind: 'battle',
        regionId,
        detail: `${region.name}星域陸戰攻堅成功（占領力 ${bestOccupy}，攻克 ${capturedCount} 星，戰損 ${totalLost.toLocaleString()} 艘），全星域易主！`,
      });
      return { needsBattle: false, capturedRegion: true };
    }

    state.events.push({
      year: state.year,
      month: state.month,
      kind: 'battle',
      regionId,
      detail: `${region.name}星域陸戰圍攻中（占領力 ${bestOccupy}，已克 ${capturedCount} 星、戰損 ${totalLost.toLocaleString()} 艘），剩餘行星下月續攻。`,
    });
    return { needsBattle: false, capturedRegion: false };
  }

  // 3. No enemy fleet, fortress, or fortified planet -> immediate capture
  if (region.owner !== captor) {
    region.owner = captor;
    if (state.graph.nodes[regionId]) state.graph.nodes[regionId].owner = captor;
  }
  return { needsBattle: false, capturedRegion: true };
}
