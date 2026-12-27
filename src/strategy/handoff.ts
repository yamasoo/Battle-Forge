import type {
  DataPack,
  DomainId,
  FactionId,
  ScenarioConfig,
  ScenarioUnitSpawn,
  TerrainPatch,
} from '../types';
import type { BattleSimulation } from '../engine/simulation';
import type { BattleHandoffResult, StrategicEncounter } from './campaign';
import type { RegionTacticalMapSpec, TacticalMode } from './pack';
import { findSafeRealtimeSpawn } from './spawnSafety';

/**
 * Unified Dual-Mode Strategic ↔ Tactical Battle Handoff.
 *
 * Bridges any `StrategicEncounter` to either:
 *   1. `'realtime'`         -> Battle-Forge 30Hz `BattleSimulation`
 *   2. `'turn_based_fleet'` -> Turn-based 5-phase fleet engine (e.g. LOGH3)
 *
 * Both paths write back the exact same `BattleHandoffResult` contract onto
 * the strategic campaign state.
 */

export function resolvePackTacticalMode(pack: Pick<DataPack, 'rules' | 'strategic'>): TacticalMode {
  return pack.rules.tacticalMode ?? pack.strategic?.tacticalMode ?? 'realtime';
}

export interface RealtimeHandoffOptions {
  domain: DomainId;
  regionName: string;
  /** Strategic faction index mapped to BF realtime `'blue'` (default: first encounter faction or 0). */
  blueFactionId?: number;
  /** Strategic faction index mapped to BF realtime `'red'` (default: second encounter faction or 1). */
  redFactionId?: number;
  /** BF `UnitTemplate` ids indexed by strategic `shipsByKind` slot; falls back to `defaultTemplateId`. */
  templateIdsByKind?: readonly string[];
  /** Fallback `UnitTemplate` id when `templateIdsByKind` has no match. */
  defaultTemplateId: string;
  /** Logical world dimensions (defaults to 4000 x 2600). */
  worldWidth?: number;
  worldHeight?: number;
  /** Optional region tactical map spec carrying BF terrain patches. */
  regionMap?: RegionTacticalMapSpec;
  /** Optional explicit terrain patches overriding `regionMap`. */
  terrain?: TerrainPatch[];
  /** Maximum realtime units spawned per strategic fleet (default: 4). */
  maxUnitsPerFleet?: number;
  /** Optional map of strategic fleetId -> Battle-Forge DataPack.commanders ID. */
  commanderIdsByFleetId?: Record<string, string>;
  /** Optional battle clock limit in simulated seconds. */
  timeLimitSec?: number;
}

export interface RealtimeEncounterContext {
  scenario: ScenarioConfig;
  blueFactionId: number;
  redFactionId: number;
  /** Maps BF `divisionId` (= strategic fleet id) back to its initial ship counts. */
  fleetInitialShips: Record<string, number[]>;
}

/**
 * Convert a `StrategicEncounter` into a playable Battle-Forge realtime
 * `ScenarioConfig` so any grand-strategy campaign can resolve battles inside
 * BF's native 30Hz physics engine.
 */
export function buildRealtimeScenarioFromEncounter(
  encounter: StrategicEncounter,
  opts: RealtimeHandoffOptions,
): RealtimeEncounterContext {
  const blueFactionId = opts.blueFactionId ?? encounter.factions[0] ?? 0;
  const redFactionId =
    opts.redFactionId ??
    encounter.factions.find((f) => f !== blueFactionId) ??
    (blueFactionId === 0 ? 1 : 0);

  const worldW = opts.worldWidth ?? 4000;
  const worldH = opts.worldHeight ?? 2600;
  const maxUnitsPerFleet = Math.max(1, Math.trunc(opts.maxUnitsPerFleet ?? 4));
  const terrainPatches = opts.terrain ?? opts.regionMap?.terrainPatches ?? [];
  const units: ScenarioUnitSpawn[] = [];
  const occupiedPoints: { x: number; y: number }[] = [];
  const fleetInitialShips: Record<string, number[]> = {};

  const blueFleets = encounter.fleets.filter((f) => f.alive && f.faction === blueFactionId);
  const redFleets = encounter.fleets.filter((f) => f.alive && f.faction === redFactionId);

  const spawnSide = (fleets: typeof encounter.fleets, side: FactionId) => {
    const baseX = side === 'blue' ? worldW * 0.22 : worldW * 0.78;
    const angleDeg = side === 'blue' ? 0 : 180;
    const bandStep = worldH / Math.max(2, fleets.length + 1);

    fleets.forEach((fleet, fIdx) => {
      fleetInitialShips[fleet.id] = [...fleet.shipsByKind];
      const activeKinds = fleet.shipsByKind
        .map((count, kind) => ({ kind, count }))
        .filter((k) => k.count > 0)
        .sort((a, b) => b.count - a.count);

      const chosen = activeKinds.slice(0, maxUnitsPerFleet);
      if (chosen.length === 0) {
        chosen.push({ kind: 0, count: 1 });
      }

      const centerY = bandStep * (fIdx + 1);
      chosen.forEach((entry, uIdx) => {
        const templateId = opts.templateIdsByKind?.[entry.kind] ?? opts.defaultTemplateId;
        const offsetY = (uIdx - (chosen.length - 1) / 2) * 180;
        const offsetX = (side === 'blue' ? -1 : 1) * (uIdx % 2) * 140;
        const safePt = findSafeRealtimeSpawn(
          baseX + offsetX,
          centerY + offsetY,
          worldW,
          worldH,
          terrainPatches,
          occupiedPoints,
          { margin: 120, clearanceRadius: 70, minSeparation: 110 },
        );
        occupiedPoints.push(safePt);
        units.push({
          id: `${fleet.id}_u${uIdx}`,
          name: chosen.length === 1 ? fleet.name : `${fleet.name} #${uIdx + 1}`,
          faction: side,
          templateId,
          divisionId: fleet.id,
          divisionName: fleet.name,
          x: safePt.x,
          y: safePt.y,
          angleDeg,
          tag: fleet.id,
          commanderId: opts.commanderIdsByFleetId?.[fleet.id],
        });
      });
    });
  };

  spawnSide(blueFleets, 'blue');
  spawnSide(redFleets, 'red');

  const scenario: ScenarioConfig = {
    id: `strategic_r${encounter.regionId}_${blueFactionId}v${redFactionId}`,
    name: `${opts.regionName} 會戰`,
    description: `由大戰略遭遇戰交接產生的即時會戰（${opts.regionName}）。`,
    domain: opts.domain,
    terrain: terrainPatches,
    units,
    timeLimitSec: opts.timeLimitSec,
  };

  return { scenario, blueFactionId, redFactionId, fleetInitialShips };
}

/**
 * Extract a `BattleHandoffResult` from a Battle-Forge `BattleSimulation`
 * so surviving strength per strategic fleet and regional ownership can be
 * written straight back via `applyBattleHandoffToCampaign()`.
 */
export function extractRealtimeBattleHandoff(
  regionId: number,
  ctx: RealtimeEncounterContext,
  sim: Pick<BattleSimulation, 'entities' | 'outcome'>,
): BattleHandoffResult {
  const survivingShipsByFleetId: Record<string, number> = {};
  const survivingByKind: Record<string, number[]> = {};

  for (const [fleetId, initialKinds] of Object.entries(ctx.fleetInitialShips)) {
    const members = sim.entities.filter((e) => e.divisionId === fleetId);
    if (members.length === 0) {
      survivingShipsByFleetId[fleetId] = 0;
      survivingByKind[fleetId] = initialKinds.map(() => 0);
      continue;
    }

    const totalMax = members.reduce((s, e) => s + Math.max(1, e.stats.maxIntegrity), 0);
    const totalLeft = members.reduce(
      (s, e) => s + (e.alive ? Math.max(0, e.stats.integrity) : 0),
      0,
    );
    const ratio = totalLeft / Math.max(1, totalMax);

    const nextKinds = initialKinds.map((cnt) => (ratio <= 0 ? 0 : Math.round(cnt * ratio)));
    const nextTotal = nextKinds.reduce((s, n) => s + n, 0);
    survivingByKind[fleetId] = nextKinds;
    survivingShipsByFleetId[fleetId] = nextTotal;
  }

  let winnerFaction: number | null = null;
  if (sim.outcome?.winner === 'blue') {
    winnerFaction = ctx.blueFactionId;
  } else if (sim.outcome?.winner === 'red') {
    winnerFaction = ctx.redFactionId;
  } else {
    // Fallback if queried mid-battle: compare surviving fleet totals
    let blueSum = 0;
    let redSum = 0;
    for (const e of sim.entities) {
      if (!e.alive) continue;
      if (e.faction === 'blue') blueSum += e.stats.integrity;
      else redSum += e.stats.integrity;
    }
    if (blueSum > 0 && redSum <= 0) winnerFaction = ctx.blueFactionId;
    else if (redSum > 0 && blueSum <= 0) winnerFaction = ctx.redFactionId;
  }

  return {
    regionId,
    winnerFaction,
    survivingShipsByFleetId,
    survivingByKind,
  };
}
