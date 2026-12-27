import type { CommanderSpec, DataPack } from '../types';
import { BattleSimulation } from '../engine/simulation';
import {
  applyBattleHandoffToCampaign,
  stepStrategicFleetMovements,
  type BattleHandoffResult,
  type StrategicEncounter,
  type StrategicFleetUnit,
} from './campaign';
import { resolveUncontestedStrategicCapture } from './capture';
import { findShortestNodePath } from './graph';
import { selectDoctrineTarget } from './doctrine';
import {
  computeMonthlyEconomyDelta,
  computeMonthlyTax,
  lookupThresholdRatePerMille,
} from './economy';
import {
  buildRealtimeScenarioFromEncounter,
  extractRealtimeBattleHandoff,
  type RealtimeEncounterContext,
} from './handoff';
import type { StrategicCampaignPack } from './pack';

/**
 * Domain-agnostic N-faction Strategic Campaign Runtime Engine.
 *
 * Drives any `StrategicCampaignPack` (2 factions, 3 factions, or N factions)
 * through monthly economy/tax rollovers, AI doctrine orders, fleet/army
 * marches, and automatic or interactive handoff into Battle-Forge's native
 * 30Hz `BattleSimulation`.
 */

export interface GenericStrategicEvent {
  year: number;
  month: number;
  kind: 'monthly' | 'battle' | 'capture' | 'victory' | 'domestic' | 'recruit' | 'march';
  regionId?: number;
  detail: string;
}

export interface StrategicActionResult {
  ok: boolean;
  message: string;
}

export const DOMESTIC_COSTS = {
  investEconomy: 4000,
  fortifyDefence: 3500,
  pacifyUnrest: 2000,
  reinforceFleet: 4000,
  recruitArmy: 8000,
} as const;

export interface GenericStrategicState {
  pack: StrategicCampaignPack;
  scenarioId: string;
  year: number;
  month: number;
  turn: number;
  treasury: number[];
  regions: StrategicCampaignPack['regions'];
  fleets: StrategicFleetUnit[];
  pendingEncounters: StrategicEncounter[];
  ended: boolean;
  winnerFaction: number | null;
  events: GenericStrategicEvent[];
}

export function createGenericStrategicState(
  rawPack: StrategicCampaignPack,
  scenarioIndex = 0,
): GenericStrategicState {
  const pack: StrategicCampaignPack = JSON.parse(JSON.stringify(rawPack));
  const scen = pack.scenarios[scenarioIndex] ?? pack.scenarios[0];

  if (scen?.regionOwners) {
    scen.regionOwners.forEach((owner, idx) => {
      if (pack.regions[idx]) pack.regions[idx].owner = owner;
      if (pack.graph.nodes[idx]) pack.graph.nodes[idx].owner = owner;
    });
  }

  const fleets: StrategicFleetUnit[] = (scen?.fleets ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    faction: f.faction,
    admiralId: f.admiralId ?? null,
    adjutantId: f.adjutantId ?? null,
    regionId: f.regionId,
    previousRegionId: f.regionId,
    destinationRegionId: f.destinationRegionId,
    shipsByKind: [...f.shipsByKind],
    alive: true,
  }));

  const treasury = pack.factions.map((_, idx) => scen?.treasury?.[idx] ?? 50000);

  return {
    pack,
    scenarioId: scen?.id ?? 'default',
    year: scen?.year ?? 208,
    month: scen?.month ?? 1,
    turn: scen?.turn ?? 1,
    treasury,
    regions: pack.regions,
    fleets,
    pendingEncounters: [],
    ended: false,
    winnerFaction: null,
    events: [],
  };
}

/** Assign doctrine targets to idle AI armies of all factions except `playerFaction`. */
export function runGenericStrategicAI(
  state: GenericStrategicState,
  playerFaction: number | null = null,
): void {
  if (state.ended) return;
  const owners = state.regions.map((r) => r.owner);

  for (const faction of state.pack.factions) {
    if (playerFaction !== null && faction.id === playerFaction) continue;
    const enemyRegion = state.regions.find((r) => r.owner !== faction.id)?.index ?? 0;
    const target = selectDoctrineTarget(
      state.pack.doctrines,
      faction.id,
      0,
      owners,
      enemyRegion,
    );
    for (const fl of state.fleets) {
      if (!fl.alive || fl.faction !== faction.id) continue;
      if (fl.destinationRegionId === null && fl.regionId !== target) {
        fl.destinationRegionId = target;
      }
    }
  }
}

/**
 * Advance one strategic month:
 *   1. Economy growth + tax collection for all N factions
 *   2. Fleet/army 1-hop march & encounter detection
 *   3. Uncontested neutral/enemy territory capture
 *   4. Calendar advance & victory check (controlling >= 70% of regions)
 */
export function stepGenericStrategicMonth(
  state: GenericStrategicState,
  playerFaction: number | null = null,
): StrategicEncounter[] {
  if (state.ended) return [];

  runGenericStrategicAI(state, playerFaction);

  // 1. Economy growth & tax
  for (const reg of state.regions) {
    const rate = lookupThresholdRatePerMille(reg.economy, reg.defence, state.pack.growthTable);
    reg.growthPerMille = rate;
    reg.economy += computeMonthlyEconomyDelta(reg.economy, rate);
    if (reg.owner >= 0 && reg.owner < state.treasury.length) {
      state.treasury[reg.owner] += computeMonthlyTax(reg.economy, reg.taxPerMille);
    }
  }

  // 2. March & detect encounters (keep assigned commanders travelling with their armies)
  const encounters = stepStrategicFleetMovements(state.pack.graph, state.fleets);
  for (const fl of state.fleets) {
    if (!fl.alive || fl.admiralId === null || fl.admiralId === undefined) continue;
    const cmd = state.pack.commanders.find((c) => c.id === fl.admiralId && c.alive);
    if (cmd) cmd.regionId = fl.regionId;
  }
  const contested: StrategicEncounter[] = [];

  for (const enc of encounters) {
    if (enc.factions.length === 1) {
      // Uncontested entry: 3-tier capture resolution (bloodless / fortified auto-assault / fortress siege)
      const conqueror = enc.factions[0];
      const reg = state.regions[enc.regionId];
      if (reg && reg.owner !== conqueror) {
        const fName = state.pack.factions.find((f) => f.id === conqueror)?.name ?? `勢力${conqueror}`;
        const regionSites = state.pack.sites.filter((s) => s.regionId === enc.regionId);
        const res = resolveUncontestedStrategicCapture({
          region: reg,
          neutralOwnerId: state.pack.neutralOwnerId,
          conquerorFaction: conqueror,
          conquerorName: fName,
          incomingFleets: enc.fleets.filter((f) => f.alive && f.faction === conqueror),
          regionSites,
          factionCommanders: state.pack.commanders,
        });
        if (res.captured && state.pack.graph.nodes[enc.regionId]) {
          state.pack.graph.nodes[enc.regionId].owner = conqueror;
        }
        state.events.push({
          year: state.year,
          month: state.month,
          kind: res.captured ? 'capture' : 'battle',
          regionId: enc.regionId,
          detail: res.detail,
        });
      }
    } else if (enc.factions.length >= 2) {
      contested.push(enc);
    }
  }

  state.pendingEncounters = contested;

  // 3. Advance calendar
  state.turn += 1;
  state.month += 1;
  if (state.month > 12) {
    state.month = 1;
    state.year += 1;
  }

  // 4. Victory check: single faction holds >= 70% of all regions
  const threshold = Math.ceil(state.regions.length * 0.7);
  for (const f of state.pack.factions) {
    const owned = state.regions.filter((r) => r.owner === f.id).length;
    if (owned >= threshold) {
      state.ended = true;
      state.winnerFaction = f.id;
      state.events.push({
        year: state.year,
        month: state.month,
        kind: 'victory',
        detail: `${f.name} 統御 ${owned}/${state.regions.length} 座城池，一統天下！`,
      });
      break;
    }
  }

  state.events.push({
    year: state.year,
    month: state.month,
    kind: 'monthly',
    detail: `推進至 ${state.year}年${state.month}月（待決會戰 ${contested.length} 場）`,
  });

  return contested;
}

/**
 * Prepare a playable 30Hz `BattleSimulation` for a strategic encounter so the
 * UI can either run it interactively (with canvas + player commands) or
 * fast-forward it headlessly.
 */
export function prepareRealtimeBattleForEncounter(
  state: GenericStrategicState,
  encounter: StrategicEncounter,
  tacticalPack: DataPack,
  preferredBlueFaction?: number,
  maxSimSeconds = 240,
  seed = 20810,
): { ctx: RealtimeEncounterContext; sim: BattleSimulation } {
  const reg = state.regions[encounter.regionId];
  const regionMap = state.pack.tacticalMaps?.find((m) => m.regionId === encounter.regionId);
  const templateIds = Object.keys(tacticalPack.templates);

  const blueFactionId =
    preferredBlueFaction !== undefined && encounter.factions.includes(preferredBlueFaction)
      ? preferredBlueFaction
      : encounter.factions[0] ?? 0;
  const redFactionId =
    encounter.factions.find((f) => f !== blueFactionId) ??
    (blueFactionId === 0 ? 1 : 0);

  // Map each strategic fleet's assigned commander (5-stat or 10-stat) into BF CommanderSpec buffs
  const battlePack: DataPack = {
    ...tacticalPack,
    commanders: { ...(tacticalPack.commanders ?? {}) },
  };
  const commanderIdsByFleetId: Record<string, string> = {};
  const clampStat = (v: number) => Math.max(35, Math.min(100, Math.round(v)));
  for (const fl of encounter.fleets) {
    if (!fl.alive || fl.admiralId === null || fl.admiralId === undefined) continue;
    const sc = state.pack.commanders.find((c) => c.id === fl.admiralId && c.alive);
    if (!sc) continue;
    const side = fl.faction === blueFactionId ? 'blue' : 'red';
    const st = sc.stats ?? {};
    const isLogh = st.beam !== undefined || st.operation !== undefined;
    const norm = (val: number | undefined, fb = 70) =>
      val === undefined ? fb : isLogh ? clampStat((val / 130) * 100) : clampStat(val);
    const bfCmdId = `strat_cmd_${sc.id}_${side}`;
    const spec: CommanderSpec = {
      id: bfCmdId,
      name: sc.name,
      title: sc.flagshipOrTitle || '軍團主將',
      tier: 'division',
      faction: side,
      leadership: norm(st.leadership, 72),
      command: norm(st.int ?? st.operation ?? st.leadership, 70),
      attack: norm(st.war ?? st.beam ?? st.missile, 70),
      defense: norm(st.defense ?? st.pol ?? st.leadership, 70),
      mobility: norm(st.movement ?? st.war ?? st.leadership, 70),
      melee: norm(st.war ?? st.occupation, 70),
    };
    battlePack.commanders![bfCmdId] = spec;
    commanderIdsByFleetId[fl.id] = bfCmdId;
  }

  const ctx = buildRealtimeScenarioFromEncounter(encounter, {
    domain: battlePack.rules.domain,
    regionName: reg?.name ?? `領地 ${encounter.regionId}`,
    blueFactionId,
    redFactionId,
    defaultTemplateId: templateIds[0],
    templateIdsByKind: templateIds,
    worldWidth: battlePack.rules.worldWidth,
    worldHeight: battlePack.rules.worldHeight,
    regionMap,
    commanderIdsByFleetId,
    timeLimitSec: maxSimSeconds,
  });

  const sim = new BattleSimulation(battlePack, ctx.scenario, seed);
  return { ctx, sim };
}

/**
 * Commit the outcome of an interactive or auto-resolved 30Hz `BattleSimulation`
 * back onto the strategic campaign state (surviving troop counts, city capture,
 * event log, and victory check).
 */
export function commitRealtimeBattleToState(
  state: GenericStrategicState,
  encounter: StrategicEncounter,
  ctx: RealtimeEncounterContext,
  sim: BattleSimulation,
): BattleHandoffResult {
  const reg = state.regions[encounter.regionId];
  const result = extractRealtimeBattleHandoff(encounter.regionId, ctx, sim);
  applyBattleHandoffToCampaign(state.pack.graph.nodes, state.fleets, result);

  if (result.winnerFaction !== null && state.regions[encounter.regionId]) {
    state.regions[encounter.regionId].owner = result.winnerFaction;
    if (state.pack.graph.nodes[encounter.regionId]) {
      state.pack.graph.nodes[encounter.regionId].owner = result.winnerFaction;
    }
  }

  state.pendingEncounters = state.pendingEncounters.filter((e) => e.regionId !== encounter.regionId);
  const winnerName =
    result.winnerFaction !== null
      ? state.pack.factions.find((f) => f.id === result.winnerFaction)?.name ?? `勢力${result.winnerFaction}`
      : '平手';
  state.events.push({
    year: state.year,
    month: state.month,
    kind: 'battle',
    regionId: encounter.regionId,
    detail: `${reg?.name ?? encounter.regionId} 即時陸戰會戰結束（勝方：${winnerName}，耗時 ${Math.round(sim.time)}s）`,
  });

  // Re-check campaign victory after city capture
  const threshold = Math.ceil(state.regions.length * 0.7);
  for (const f of state.pack.factions) {
    const owned = state.regions.filter((r) => r.owner === f.id).length;
    if (owned >= threshold) {
      state.ended = true;
      state.winnerFaction = f.id;
      state.events.push({
        year: state.year,
        month: state.month,
        kind: 'victory',
        detail: `${f.name} 統御 ${owned}/${state.regions.length} 座城池，一統天下！`,
      });
      break;
    }
  }

  return result;
}

/**
 * Resolve a contested strategic encounter headlessly by running Battle-Forge's
 * native 30Hz `BattleSimulation` (up to `maxSimSeconds`) and committing back.
 */
export function resolveEncounterWithRealtimeSim(
  state: GenericStrategicState,
  encounter: StrategicEncounter,
  tacticalPack: DataPack,
  maxSimSeconds = 180,
  seed = 20810,
  preferredBlueFaction?: number,
): { result: BattleHandoffResult; sim: BattleSimulation } {
  const { ctx, sim } = prepareRealtimeBattleForEncounter(
    state,
    encounter,
    tacticalPack,
    preferredBlueFaction,
    maxSimSeconds,
    seed,
  );
  const maxSteps = Math.ceil(maxSimSeconds * 30);
  for (let i = 0; i < maxSteps && !sim.outcome; i += 1) {
    sim.step(sim.fixedDt);
  }
  const result = commitRealtimeBattleToState(state, encounter, ctx, sim);
  return { result, sim };
}

// ---------------------------------------------------------------------------
// Domestic Affairs, Recruitment & Army March Commands
// ---------------------------------------------------------------------------

function checkOwnedRegionAndFunds(
  state: GenericStrategicState,
  regionId: number,
  factionId: number,
  cost: number,
): { ok: true; region: StrategicCampaignPack['regions'][number] } | { ok: false; message: string } {
  const region = state.regions[regionId];
  if (!region) return { ok: false, message: '找不到指定城池。' };
  if (region.owner !== factionId) return { ok: false, message: `${region.name} 不屬於我方領地，無法施行內政。` };
  const funds = state.treasury[factionId] ?? 0;
  if (funds < cost) {
    return { ok: false, message: `軍資不足（需要 ${cost.toLocaleString()}，現有 ${funds.toLocaleString()}）。` };
  }
  return { ok: true, region };
}

/** Invest treasury to grow a city's economy. */
export function investRegionEconomy(
  state: GenericStrategicState,
  regionId: number,
  factionId: number,
): StrategicActionResult {
  const check = checkOwnedRegionAndFunds(state, regionId, factionId, DOMESTIC_COSTS.investEconomy);
  if (!check.ok) return check;
  state.treasury[factionId] -= DOMESTIC_COSTS.investEconomy;
  const gain = 4000;
  check.region.economy += gain;
  check.region.unrest = Math.max(0, check.region.unrest - 2);
  const msg = `${check.region.name} 開墾農商完成：經濟 +${gain.toLocaleString()}（現 ${check.region.economy.toLocaleString()}）`;
  state.events.push({ year: state.year, month: state.month, kind: 'domestic', regionId, detail: msg });
  return { ok: true, message: msg };
}

/** Invest treasury to strengthen city walls and local fortified sites. */
export function fortifyRegionDefence(
  state: GenericStrategicState,
  regionId: number,
  factionId: number,
): StrategicActionResult {
  const check = checkOwnedRegionAndFunds(state, regionId, factionId, DOMESTIC_COSTS.fortifyDefence);
  if (!check.ok) return check;
  state.treasury[factionId] -= DOMESTIC_COSTS.fortifyDefence;
  const gain = 2000;
  check.region.defence += gain;
  for (const site of state.pack.sites) {
    if (site.regionId === regionId) {
      site.defence = Math.min(site.maxDefence, site.defence + 1200);
    }
  }
  const msg = `${check.region.name} 修築城防完成：防禦 +${gain.toLocaleString()}（現 ${check.region.defence.toLocaleString()}）`;
  state.events.push({ year: state.year, month: state.month, kind: 'domestic', regionId, detail: msg });
  return { ok: true, message: msg };
}

/** Spend treasury to pacify unrest and boost garrison morale. */
export function pacifyRegionUnrest(
  state: GenericStrategicState,
  regionId: number,
  factionId: number,
): StrategicActionResult {
  const check = checkOwnedRegionAndFunds(state, regionId, factionId, DOMESTIC_COSTS.pacifyUnrest);
  if (!check.ok) return check;
  state.treasury[factionId] -= DOMESTIC_COSTS.pacifyUnrest;
  check.region.unrest = Math.max(0, check.region.unrest - 12);
  check.region.morale = Math.min(100, check.region.morale + 8);
  const msg = `${check.region.name} 安撫民心完成：動盪降至 ${check.region.unrest}、士氣升至 ${check.region.morale}`;
  state.events.push({ year: state.year, month: state.month, kind: 'domestic', regionId, detail: msg });
  return { ok: true, message: msg };
}

/** Adjust a city's tax rate (per-mille, clamped to 15..55). */
export function setRegionTaxRate(
  state: GenericStrategicState,
  regionId: number,
  factionId: number,
  taxPerMille: number,
): StrategicActionResult {
  const region = state.regions[regionId];
  if (!region) return { ok: false, message: '找不到指定城池。' };
  if (region.owner !== factionId) return { ok: false, message: `${region.name} 不屬於我方領地。` };
  const clamped = Math.max(15, Math.min(55, Math.round(taxPerMille)));
  region.taxPerMille = clamped;
  if (clamped >= 45) region.unrest = Math.min(100, region.unrest + 5);
  const msg = `${region.name} 稅率調整為 ${clamped}‰（預估月稅 ${computeMonthlyTax(region.economy, clamped).toLocaleString()}）`;
  state.events.push({ year: state.year, month: state.month, kind: 'domestic', regionId, detail: msg });
  return { ok: true, message: msg };
}

/** Raise a brand-new army at an owned city, optionally assigning a specific commander. */
export function recruitArmyAtRegion(
  state: GenericStrategicState,
  regionId: number,
  factionId: number,
  commanderName?: string,
  commanderId?: number | null,
): StrategicActionResult & { fleet?: StrategicFleetUnit } {
  const check = checkOwnedRegionAndFunds(state, regionId, factionId, DOMESTIC_COSTS.recruitArmy);
  if (!check.ok) return check;
  state.treasury[factionId] -= DOMESTIC_COSTS.recruitArmy;

  const faction = state.pack.factions.find((f) => f.id === factionId);
  const busyCmdIds = new Set(
    state.fleets
      .filter((f) => f.alive && f.faction === factionId && f.admiralId !== null && f.admiralId !== undefined)
      .map((f) => f.admiralId as number),
  );
  const chosenCmd =
    (commanderId !== undefined && commanderId !== null
      ? state.pack.commanders.find((c) => c.id === commanderId && c.alive && c.faction === factionId)
      : undefined) ??
    state.pack.commanders.find(
      (c) => c.alive && c.faction === factionId && c.regionId === regionId && !busyCmdIds.has(c.id),
    ) ??
    state.pack.commanders.find((c) => c.alive && c.faction === factionId && c.regionId === regionId);

  if (chosenCmd) {
    // Unassign from any previous army so one general doesn't command two armies simultaneously
    for (const prev of state.fleets) {
      if (prev.alive && prev.faction === factionId && prev.admiralId === chosenCmd.id) {
        prev.admiralId = null;
      }
    }
    chosenCmd.regionId = regionId;
  }

  const lead = commanderName || chosenCmd?.name || `${faction?.shortName ?? ''}新軍`;
  const seq = state.fleets.filter((f) => f.faction === factionId).length + 1;
  const fleet: StrategicFleetUnit = {
    id: `f${factionId}_army_${state.turn}_${seq}`,
    name: `${lead}${check.region.name}軍`,
    faction: factionId,
    admiralId: chosenCmd?.id ?? null,
    adjutantId: null,
    regionId,
    previousRegionId: regionId,
    destinationRegionId: null,
    shipsByKind: [2400, 1200, 800],
    alive: true,
  };
  state.fleets.push(fleet);
  const msg = `於 ${check.region.name} 徵兵編組新軍團「${fleet.name}」（4,400 兵${chosenCmd ? `，主將：${chosenCmd.name}` : ''}）`;
  state.events.push({ year: state.year, month: state.month, kind: 'recruit', regionId, detail: msg });
  return { ok: true, message: msg, fleet };
}

/** Assign or swap the lead commander (`admiralId`) of an owned army. */
export function assignFleetCommander(
  state: GenericStrategicState,
  fleetId: string,
  commanderId: number | null,
  factionId: number,
): StrategicActionResult {
  const fleet = state.fleets.find((f) => f.id === fleetId && f.alive);
  if (!fleet) return { ok: false, message: '找不到指定軍團。' };
  if (fleet.faction !== factionId) return { ok: false, message: '無法任免他國軍團主將。' };

  if (commanderId === null) {
    fleet.admiralId = null;
    const msg = `已解除「${fleet.name}」主將任命。`;
    state.events.push({ year: state.year, month: state.month, kind: 'domestic', regionId: fleet.regionId, detail: msg });
    return { ok: true, message: msg };
  }

  const cmd = state.pack.commanders.find((c) => c.id === commanderId && c.alive);
  if (!cmd || cmd.faction !== factionId) {
    return { ok: false, message: '指定武將不存在或不屬於我方勢力。' };
  }

  for (const other of state.fleets) {
    if (other.alive && other.id !== fleet.id && other.admiralId === cmd.id) {
      other.admiralId = null;
    }
  }
  fleet.admiralId = cmd.id;
  cmd.regionId = fleet.regionId;
  const city = state.regions[fleet.regionId]?.name ?? `#${fleet.regionId}`;
  const msg = `任命「${cmd.name}」為「${fleet.name}」主將（赴 ${city} 就任）`;
  state.events.push({ year: state.year, month: state.month, kind: 'domestic', regionId: fleet.regionId, detail: msg });
  return { ok: true, message: msg };
}

/** Transfer a living commander to another owned city (unassigning from any army at the old city). */
export function transferCommanderToRegion(
  state: GenericStrategicState,
  commanderId: number,
  targetRegionId: number,
  factionId: number,
): StrategicActionResult {
  const cmd = state.pack.commanders.find((c) => c.id === commanderId && c.alive);
  if (!cmd || cmd.faction !== factionId) return { ok: false, message: '找不到可調派的我方武將。' };
  const target = state.regions[targetRegionId];
  if (!target || target.owner !== factionId) return { ok: false, message: '只能將武將調派至我方已佔領城池。' };
  if (cmd.regionId === targetRegionId) return { ok: false, message: `${cmd.name} 已在 ${target.name}。` };

  for (const fl of state.fleets) {
    if (fl.alive && fl.admiralId === cmd.id && fl.regionId !== targetRegionId) {
      fl.admiralId = null;
    }
  }
  const fromName = state.regions[cmd.regionId]?.name ?? `#${cmd.regionId}`;
  cmd.regionId = targetRegionId;
  const msg = `已將武將「${cmd.name}」由 ${fromName} 調派至 ${target.name}`;
  state.events.push({ year: state.year, month: state.month, kind: 'domestic', regionId: targetRegionId, detail: msg });
  return { ok: true, message: msg };
}

/** Reinforce an existing army stationed in an owned city. */
export function reinforceFleetAtRegion(
  state: GenericStrategicState,
  fleetId: string,
  factionId: number,
): StrategicActionResult {
  const fleet = state.fleets.find((f) => f.id === fleetId && f.alive);
  if (!fleet) return { ok: false, message: '找不到指定軍團。' };
  if (fleet.faction !== factionId) return { ok: false, message: '無法補充他國軍團兵力。' };
  const check = checkOwnedRegionAndFunds(state, fleet.regionId, factionId, DOMESTIC_COSTS.reinforceFleet);
  if (!check.ok) return check;
  state.treasury[factionId] -= DOMESTIC_COSTS.reinforceFleet;
  const add = [1200, 600, 400];
  fleet.shipsByKind = fleet.shipsByKind.map((n, idx) => n + (add[idx] ?? 300));
  const total = fleet.shipsByKind.reduce((a, b) => a + b, 0);
  const msg = `${fleet.name} 於 ${check.region.name} 補充兵力 +2,200（現共 ${total.toLocaleString()} 兵）`;
  state.events.push({ year: state.year, month: state.month, kind: 'recruit', regionId: fleet.regionId, detail: msg });
  return { ok: true, message: msg };
}

/** Order an army to march toward `targetRegionId` (or cancel orders if same city). */
export function orderFleetMarch(
  state: GenericStrategicState,
  fleetId: string,
  targetRegionId: number | null,
  factionId: number,
): StrategicActionResult & { path: number[] } {
  const fleet = state.fleets.find((f) => f.id === fleetId && f.alive);
  if (!fleet) return { ok: false, message: '找不到指定軍團。', path: [] };
  if (fleet.faction !== factionId) return { ok: false, message: '無法指揮他國軍團。', path: [] };
  if (targetRegionId === null || targetRegionId === fleet.regionId) {
    fleet.destinationRegionId = null;
    return { ok: true, message: `${fleet.name} 改為原地待命。`, path: [fleet.regionId] };
  }
  const target = state.regions[targetRegionId];
  if (!target) return { ok: false, message: '目標城池無效。', path: [] };
  const path = findShortestNodePath(state.pack.graph, fleet.regionId, targetRegionId);
  if (path.length < 2) {
    return { ok: false, message: `無法從目前城池行軍至 ${target.name}。`, path: [] };
  }
  fleet.destinationRegionId = targetRegionId;
  const routeNames = path.map((id) => state.regions[id]?.name ?? String(id)).join(' → ');
  const msg = `${fleet.name} 奉命出兵：${routeNames}`;
  state.events.push({ year: state.year, month: state.month, kind: 'march', regionId: targetRegionId, detail: msg });
  return { ok: true, message: msg, path };
}
