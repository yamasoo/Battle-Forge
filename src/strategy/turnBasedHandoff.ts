import {
  applyBattleHandoffToCampaign,
  type BattleHandoffResult,
  type StrategicEncounter,
} from './campaign';
import type { GenericStrategicState } from './runtime';
import type { StrategicCommanderSpec } from './pack';
import { CLEAN_SHIP_KINDS, CLEAN_SLOT_TABLE } from '../logh3/tactical/demoBattle';
import { buildTacticalFleet, totalFleetShips } from '../logh3/tactical/fleetOrg';
import { Logh3TacticalMap } from '../logh3/tactical/map';
import {
  Logh3BattleEngine,
  type Logh3BattleSite,
  type Logh3RetreatExit,
} from '../logh3/tactical/phaseEngine';
import type { Logh3Admiral, Logh3FormationTemplate, Logh3OwnerId } from '../logh3/types';

/**
 * Universal Turn-Based 5-Phase Tactical Battle Handoff
 * (fed back from GIN3 / LOGH3 into Battle-Forge's N-faction Strategic Engine).
 *
 * Allows any `StrategicCampaignPack` (Three Kingdoms, Space Opera, Naval, etc.)
 * with `tacticalMode === 'turn_based_fleet'` — or when the player chooses
 * turn-based command — to run encounters inside the 5-phase turn engine with
 * A* obstacle avoidance, elliptical firing envelopes, 30-turn monthly limits,
 * and geographic retreat exits, then write results straight back to the
 * generic strategic campaign state.
 */

const GENERIC_FORMATION: Logh3FormationTemplate = {
  index: 1,
  name: '標準陣',
  pairs: [
    [0, 20], [0, 11], [1, 6], [2, 15], [4, 24], [5, 29], [6, 33],
  ],
};

const GENERIC_SUBSTITUTE: number[][] = [
  [1, 2, 4, 3, 5, 6],
  [2, 4, 0, 3, 5, 6],
  [1, 4, 0, 3, 5, 6],
  [0, 2, 4, 6, 5, 1],
  [2, 1, 0, 6, 5, 3],
  [6, 0, 2, 4, 3, 1],
  [5, 0, 2, 4, 3, 1],
];

export interface TurnBasedEncounterContext {
  regionId: number;
  /** Strategic faction id mapped to tactical side 0 (typically player's faction). */
  side0FactionId: number;
  /** Strategic faction id mapped to tactical side 1 (opposing faction). */
  side1FactionId: number;
  /** Maps strategic fleet id -> initial shipsByKind array for proportional writeback. */
  fleetInitialShips: Record<string, number[]>;
}

function toTacticalAdmiral(
  cmd: StrategicCommanderSpec | undefined,
  side: 0 | 1,
  fallbackId: number,
  fallbackName: string,
): Logh3Admiral {
  const s = cmd?.stats ?? {};
  const lead = Math.max(40, Math.min(100, Math.round(s.leadership ?? s.command ?? 72)));
  const war = Math.max(40, Math.min(100, Math.round(s.war ?? s.beam ?? s.attack ?? 72)));
  const intel = Math.max(40, Math.min(100, Math.round(s.int ?? s.operation ?? s.missile ?? 70)));
  const def = Math.max(40, Math.min(100, Math.round(s.defense ?? s.pol ?? 70)));
  const occ = Math.max(40, Math.min(100, Math.round(s.occupation ?? s.chr ?? lead)));
  return {
    id: cmd?.id ?? fallbackId,
    faction: side,
    name: cmd?.name ?? fallbackName,
    flagship: cmd?.flagshipOrTitle,
    rank: '大將',
    merit: 0,
    alive: true,
    fleetSlot: 0xff,
    statusFlags: 0,
    regionId: cmd?.regionId ?? 0,
    stats: {
      leadership: lead,
      movement: Math.round((lead + war) / 2),
      turning: Math.round((lead + intel) / 2),
      administration: def,
      beam: war,
      missile: Math.round((war + intel) / 2),
      fighter: def,
      defense: def,
      occupation: occ,
      operation: intel,
    },
  };
}

function padToSevenKinds(shipsByKind: readonly number[]): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < shipsByKind.length; i += 1) {
    out[i % 7] += Math.max(0, Math.round(shipsByKind[i] ?? 0));
  }
  const sum = out.reduce((a, b) => a + b, 0);
  if (sum <= 0) out[0] = 1000;
  return out;
}

/**
 * Build a playable 5-phase `Logh3BattleEngine` from any generic strategic encounter.
 */
export function prepareTurnBasedBattleForEncounter(
  state: GenericStrategicState,
  encounter: StrategicEncounter,
  preferredSide0Faction?: number,
  seed = 30801,
): { ctx: TurnBasedEncounterContext; engine: Logh3BattleEngine } {
  const side0FactionId =
    preferredSide0Faction !== undefined && encounter.factions.includes(preferredSide0Faction)
      ? preferredSide0Faction
      : encounter.factions[0] ?? 0;
  const side1FactionId =
    encounter.factions.find((f) => f !== side0FactionId) ??
    (side0FactionId === 0 ? 1 : 0);

  const map = Logh3TacticalMap.fromPack(undefined, encounter.regionId);
  const fleetInitialShips: Record<string, number[]> = {};

  const mapOwner = (owner: number): Logh3OwnerId =>
    owner === side0FactionId ? 0 : owner === side1FactionId ? 1 : 2;

  const regionSites: Logh3BattleSite[] = state.pack.sites
    .filter((s) => s.regionId === encounter.regionId)
    .map((s) => ({
      id: s.id,
      name: s.name,
      owner: mapOwner(s.owner),
      isFortress: s.isFortress,
      defence: s.defence,
      maxDefence: s.maxDefence,
      x: Math.max(220, Math.min(map.worldW - 220, s.x > 0 ? s.x : map.worldW * 0.5)),
      y: Math.max(220, Math.min(map.worldH - 220, s.y > 0 ? s.y : map.worldH * 0.5)),
      gunRange: s.isFortress ? 520 : undefined,
      gunPower: s.isFortress ? 1200 : undefined,
    }));

  const relevantFleets = encounter.fleets.filter(
    (f) => f.alive && (f.faction === side0FactionId || f.faction === side1FactionId),
  );
  const placed: { x: number; y: number }[] = [];

  const tacticalFleets = relevantFleets.map((fl, idx) => {
    fleetInitialShips[fl.id] = [...fl.shipsByKind];
    const side: 0 | 1 = fl.faction === side0FactionId ? 0 : 1;
    const cmd = state.pack.commanders.find((c) => c.alive && c.faction === fl.faction);
    const admiral = toTacticalAdmiral(cmd, side, 900 + idx, fl.name);

    const desiredX = side === 0 ? map.worldW * 0.24 : map.worldW * 0.76;
    const desiredY = map.worldH * 0.5 + ((idx % 4) - 1.5) * 200;
    const safePos = map.findNearestPassable(desiredX, desiredY, placed, 160);
    placed.push(safePos);

    return buildTacticalFleet({
      id: fl.id,
      name: fl.name,
      faction: side,
      admiral,
      adjutant: null,
      x: safePos.x,
      y: safePos.y,
      headingRad: side === 0 ? 0 : Math.PI,
      formation: GENERIC_FORMATION,
      slotTable: CLEAN_SLOT_TABLE,
      shipKinds: CLEAN_SHIP_KINDS,
      substituteOrders: GENERIC_SUBSTITUTE,
      stockByKind: padToSevenKinds(fl.shipsByKind),
      morale: 90,
    });
  });

  // Compute geographic retreat exits from adjacent friendly/neutral regions
  const retreatExits: Record<0 | 1, Logh3RetreatExit[]> = { 0: [], 1: [] };
  const neighbors = state.pack.graph.adjacency[encounter.regionId] ?? [];
  const curNode = state.pack.graph.nodes[encounter.regionId];
  const sideToFaction: Record<0 | 1, number> = { 0: side0FactionId, 1: side1FactionId };

  for (const side of [0, 1] as const) {
    const fId = sideToFaction[side];
    for (const nbId of neighbors) {
      const nbReg = state.regions[nbId];
      if (!nbReg) continue;
      if (nbReg.owner !== fId && nbReg.owner !== state.pack.neutralOwnerId) continue;
      const nbNode = state.pack.graph.nodes[nbId];
      let ex = side === 0 ? 120 : map.worldW - 120;
      let ey = map.worldH * 0.5;
      if (curNode?.x !== undefined && nbNode?.x !== undefined && curNode?.y !== undefined && nbNode?.y !== undefined) {
        const angle = Math.atan2(nbNode.y - curNode.y, nbNode.x - curNode.x);
        ex = Math.max(110, Math.min(map.worldW - 110, map.worldW * 0.5 + Math.cos(angle) * (map.worldW * 0.45)));
        ey = Math.max(110, Math.min(map.worldH - 110, map.worldH * 0.5 + Math.sin(angle) * (map.worldH * 0.45)));
      }
      const safeExit = map.findNearestPassable(ex, ey, [], 80);
      retreatExits[side].push({
        targetRegionId: nbId,
        regionName: nbReg.name,
        x: safeExit.x,
        y: safeExit.y,
      });
    }
  }

  const engine = new Logh3BattleEngine({
    map,
    fleets: tacticalFleets,
    sites: regionSites,
    slotTable: CLEAN_SLOT_TABLE,
    shipKinds: [CLEAN_SHIP_KINDS, CLEAN_SHIP_KINDS],
    seed,
    retreatExits,
    maxTurns: 30,
  });

  return {
    ctx: {
      regionId: encounter.regionId,
      side0FactionId,
      side1FactionId,
      fleetInitialShips,
    },
    engine,
  };
}

/**
 * Write back a completed (or 30-turn paused) 5-phase turn-based battle into
 * `GenericStrategicState`, including proportional casualties, geographic retreats,
 * and regional capture.
 */
export function commitTurnBasedBattleToState(
  state: GenericStrategicState,
  encounter: StrategicEncounter,
  ctx: TurnBasedEncounterContext,
  engine: Logh3BattleEngine,
): BattleHandoffResult {
  const survivingShipsByFleetId: Record<string, number> = {};
  const survivingByKind: Record<string, number[]> = {};
  const retreatedToRegion: Record<string, number> = {};

  for (const [fleetId, initialKinds] of Object.entries(ctx.fleetInitialShips)) {
    const tf = engine.fleets.find((f) => f.id === fleetId);
    const initialSum = Math.max(1, initialKinds.reduce((a, b) => a + b, 0));
    if (!tf || !tf.alive) {
      survivingShipsByFleetId[fleetId] = 0;
      survivingByKind[fleetId] = initialKinds.map(() => 0);
      continue;
    }
    const leftSum = totalFleetShips(tf);
    const ratio = Math.max(0, Math.min(1, leftSum / initialSum));
    const nextKinds = initialKinds.map((cnt) => (ratio <= 0 ? 0 : Math.round(cnt * ratio)));
    survivingByKind[fleetId] = nextKinds;
    survivingShipsByFleetId[fleetId] = nextKinds.reduce((a, b) => a + b, 0);
    if (tf.retreated && tf.retreatToRegionId !== undefined) {
      retreatedToRegion[fleetId] = tf.retreatToRegionId;
    }
  }

  let winnerFaction: number | null = null;
  if (engine.endReason !== 'turn_limit') {
    if (engine.winner === 0) winnerFaction = ctx.side0FactionId;
    else if (engine.winner === 1) winnerFaction = ctx.side1FactionId;
  }

  const handoff: BattleHandoffResult = {
    regionId: encounter.regionId,
    winnerFaction,
    survivingShipsByFleetId,
    survivingByKind,
  };

  applyBattleHandoffToCampaign(state.pack.graph.nodes, state.fleets, handoff);

  // Move retreated armies to their chosen adjacent friendly/neutral region
  for (const [fleetId, targetRegionId] of Object.entries(retreatedToRegion)) {
    const sf = state.fleets.find((f) => f.id === fleetId && f.alive);
    if (sf) {
      sf.previousRegionId = sf.regionId;
      sf.regionId = targetRegionId;
      sf.destinationRegionId = null;
    }
  }

  if (winnerFaction !== null && state.regions[encounter.regionId]) {
    state.regions[encounter.regionId].owner = winnerFaction;
    if (state.pack.graph.nodes[encounter.regionId]) {
      state.pack.graph.nodes[encounter.regionId].owner = winnerFaction;
    }
    for (const s of state.pack.sites) {
      if (s.regionId === encounter.regionId) s.owner = winnerFaction;
    }
  }

  // Remove resolved encounter from queue
  state.pendingEncounters = state.pendingEncounters.filter((e) => e.regionId !== encounter.regionId);

  const regName = state.regions[encounter.regionId]?.name ?? `領地 ${encounter.regionId}`;
  const winnerName =
    winnerFaction !== null
      ? state.pack.factions.find((f) => f.id === winnerFaction)?.name ?? `勢力${winnerFaction}`
      : engine.endReason === 'turn_limit'
        ? '本月滿 30 回合休戰'
        : '未決';

  state.events.push({
    year: state.year,
    month: state.month,
    kind: 'battle',
    regionId: encounter.regionId,
    detail: `${regName} 回合制會戰結束（結果：${winnerName}）`,
  });

  return handoff;
}
