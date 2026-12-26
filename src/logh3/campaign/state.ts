import type { StrategicFleetUnit } from '../../strategy/campaign';
import type { StrategicGraph } from '../../strategy/graph';
import type {
  Logh3Admiral,
  Logh3FactionId,
  Logh3GrowthRow,
  Logh3OwnerId,
  Logh3Pack,
  Logh3Planet,
  Logh3RegionInit,
} from '../types';
import {
  getNovelScenarioPreset,
  resolveCleanRoomRegionOwners,
  resolveScenarioInitialFleets,
} from './scenarios';

export const LOGH3_CAPITAL_EMPIRE = 0; // 瓦爾哈拉
export const LOGH3_CAPITAL_ALLIANCE = 31; // 巴拉特
export const LOGH3_REGION_ISERLOHN = 13; // 伊謝爾倫
export const LOGH3_REGION_PHEZZAN = 14; // 費沙

export interface Logh3StrategicFleet extends StrategicFleetUnit {
  faction: Logh3FactionId;
  admiralId: number;
  adjutantId: number | null;
  formationIndex: number;
  morale: number;
}

export interface Logh3CampaignEvent {
  year: number;
  month: number;
  kind: 'monthly' | 'production' | 'phezzan' | 'rebellion' | 'battle' | 'victory';
  detail: string;
  regionId?: number;
}

export interface Logh3CampaignState {
  schemaVersion: 1;
  scenarioId: string;
  scenarioName: string;
  year: number;
  month: number; // 1..12
  turn: number;
  /** Military treasury: [empire, alliance]. */
  treasury: [number, number];
  /** Last monthly tax collected: [empire, alliance]. */
  lastTaxTotal: [number, number];
  /** Adjustable domestic tax rate percentage (10..80%): [empire, alliance]. */
  taxRatePct: [number, number];
  /** Monthly ship production order counts per kind (0..6): [empire[0..6], alliance[0..6]]. */
  buildPlans: [number[], number[]];
  /** One-shot Phezzan occupation event flag (original WORK +0x34). */
  phezzanOccurred: boolean;
  /** Strategic topology graph (reuses BF StrategicGraph). */
  graph: StrategicGraph;
  regions: Logh3RegionInit[];
  planets: Logh3Planet[];
  fleets: Logh3StrategicFleet[];
  admirals: Logh3Admiral[];
  ended: boolean;
  winner: Logh3FactionId | null;
  /** HOI-style Ironman mode: single auto-overwritten save slot, no manual save/load S/L. */
  ironman?: boolean;
  /** Dedicated save slot id when running an Ironman campaign. */
  ironmanSlotId?: string;
  /**
   * Saved tactical fleet positions per region when a monthly battle ends
   * without a decisive winner (e.g. 30-turn monthly limit) so fighting resumes
   * from the exact same positions next month.
   */
  ongoingBattles?: Record<
    number,
    {
      fleetPositions: Record<string, { x: number; y: number; headingRad: number }>;
    }
  >;
  events: Logh3CampaignEvent[];
}

export const DEFAULT_GROWTH_TABLE: Logh3GrowthRow[] = [
  { threshold: 0, ratePerMille: 90 },
  { threshold: 2000, ratePerMille: 74 },
  { threshold: 5000, ratePerMille: 62 },
  { threshold: 10000, ratePerMille: 52 },
  { threshold: 20000, ratePerMille: 47 },
  { threshold: 40000, ratePerMille: 42 },
  { threshold: 70000, ratePerMille: 36 },
  { threshold: 100000, ratePerMille: 30 },
];

/** Clean-room 32-region fallback topology matching LOGH3's 0..31 regional roles. */
function buildFallbackGraph(): StrategicGraph {
  const nodes = Array.from({ length: 32 }, (_, i) => ({
    id: i,
    name:
      i === 0 ? '瓦爾哈拉' :
      i === 13 ? '伊謝爾倫' :
      i === 14 ? '費沙' :
      i === 31 ? '巴拉特' :
      `星域 ${i}`,
    owner: (i <= 9 ? 0 : i >= 19 ? 1 : 2) as Logh3OwnerId,
  }));

  const adjacency: number[][] = Array.from({ length: 32 }, () => []);
  const connect = (a: number, b: number) => {
    if (!adjacency[a].includes(b)) adjacency[a].push(b);
    if (!adjacency[b].includes(a)) adjacency[b].push(a);
  };
  // Empire chain 0..12 -> Iserlohn (13) & Phezzan (14) -> Alliance chain 15..31
  for (let i = 0; i < 12; i += 1) connect(i, i + 1);
  connect(9, 13);
  connect(11, 13);
  connect(12, 13);
  connect(6, 14);
  connect(7, 14);
  connect(13, 15);
  connect(14, 15);
  connect(14, 23);
  for (let i = 15; i < 31; i += 1) connect(i, i + 1);

  return { nodes, adjacency };
}

function buildFallbackRegions(): Logh3RegionInit[] {
  return Array.from({ length: 32 }, (_, i) => {
    const owner: Logh3OwnerId = i <= 9 ? 0 : i >= 19 ? 1 : 2;
    const isCapital = i === 0 || i === 31;
    const isFortress = i === 13;
    const isPhezzan = i === 14;
    return {
      index: i,
      name:
        i === 0 ? '瓦爾哈拉' :
        i === 13 ? '伊謝爾倫' :
        i === 14 ? '費沙' :
        i === 31 ? '巴拉特' :
        `星域 ${i}`,
      owner,
      economy: isCapital ? 75000 : isPhezzan ? 65000 : 24000,
      growthPerMille: isCapital ? 45 : 52,
      taxPerMille: owner === 2 ? 50 : 35,
      unrest: isPhezzan ? 10 : 30,
      defence: isCapital ? 25000 : isFortress ? 30000 : 12000,
      morale: owner === 2 ? 100 : 0,
      ships: [
        i === 0 ? [78000, 36000, 108000, 10000, 27000, 15000, 5000] : [0, 0, 0, 0, 0, 0, 0],
        i === 31 ? [75000, 30000, 100000, 12000, 27000, 15000, 5000] : [0, 0, 0, 0, 0, 0, 0],
      ],
    };
  });
}

function makeFallbackAdmiral(id: number, faction: Logh3FactionId, name: string): Logh3Admiral {
  return {
    id,
    faction,
    name,
    alive: true,
    fleetSlot: id,
    statusFlags: 0,
    regionId: faction === 0 ? LOGH3_CAPITAL_EMPIRE : LOGH3_CAPITAL_ALLIANCE,
    stats: {
      leadership: 120,
      movement: 112,
      turning: 110,
      administration: 105,
      beam: 116,
      missile: 112,
      fighter: 108,
      defense: 114,
      occupation: 110,
      operation: 114,
    },
  };
}

function buildFallbackPlanets(regions: readonly Logh3RegionInit[]): Logh3Planet[] {
  return regions.map((r, i) => ({
    id: i,
    regionId: r.index,
    name:
      i === 0 ? '奧丁' :
      i === 13 ? '伊謝爾倫要塞' :
      i === 14 ? '費沙' :
      i === 31 ? '海尼森' :
      `${r.name}主星`,
    owner: r.owner,
    isFortress: i === 13,
    defence: i === 13 ? 12800 : i === 0 || i === 31 ? 9200 : 4800,
    maxDefence: i === 13 ? 12800 : i === 0 || i === 31 ? 9200 : 4800,
    economy: r.economy,
    growthRate: 3,
    recoveryRate: i === 0 || i === 31 ? 5 : 3,
    missiles: i === 13 ? 20000 : 12000,
    fighters: i === 13 ? 20000 : 12000,
    x: i === 13 ? 960 : 1024,
    y: i === 13 ? 1020 : 1020,
  }));
}

/** Create a LOGH3 campaign state from `pack` (opening S1 or historical scenario `dt8`/`dt9`/`dta`) or clean-room defaults. */
export function createInitialLogh3Campaign(
  pack?: Logh3Pack,
  scenarioId = 's1_796',
): Logh3CampaignState {
  const scenarioSnap =
    scenarioId !== 's1_796'
      ? pack?.scenarios?.find((s) => s.id === scenarioId)
      : undefined;
  const novelPreset = getNovelScenarioPreset(scenarioId);
  const cleanOwners = scenarioSnap ? null : resolveCleanRoomRegionOwners(scenarioId);

  const regions: Logh3RegionInit[] = pack?.regions796?.length === 32
    ? pack.regions796.map((r, idx) => ({
        ...r,
        owner: scenarioSnap?.regionOwners?.[idx] ?? cleanOwners?.[idx] ?? r.owner,
        ships: [[...r.ships[0]], [...r.ships[1]]],
      }))
    : buildFallbackRegions().map((r, idx) => ({
        ...r,
        owner: cleanOwners?.[idx] ?? r.owner,
      }));

  const planets: Logh3Planet[] = scenarioSnap?.planets?.length
    ? scenarioSnap.planets.map((p) => ({ ...p }))
    : pack?.planets796?.length
      ? pack.planets796.map((p) => ({ ...p }))
      : buildFallbackPlanets(regions);

  const graph: StrategicGraph = pack?.strategicGraph
    ? {
        nodes: pack.strategicGraph.nodes.map((n, idx) => ({
          ...n,
          owner: regions[idx]?.owner ?? n.owner,
        })),
        adjacency: pack.strategicGraph.adjacency.map((row) => [...row]),
        entryPoints: pack.strategicGraph.entryPoints,
      }
    : buildFallbackGraph();

  // Sync node owners with regions
  for (let i = 0; i < regions.length && i < graph.nodes.length; i += 1) {
    graph.nodes[i].owner = regions[i].owner;
  }

  const rawAdmirals = scenarioSnap?.admirals?.length
    ? scenarioSnap.admirals
    : pack?.admirals;

  const admirals: Logh3Admiral[] = rawAdmirals?.length
    ? rawAdmirals.map((a) => ({ ...a, stats: { ...a.stats } }))
    : [
        makeFallbackAdmiral(0, 0, '帝國本隊司令'),
        makeFallbackAdmiral(1, 0, '帝國首席副官'),
        makeFallbackAdmiral(2, 0, '帝國機動艦隊提督'),
        makeFallbackAdmiral(3, 0, '帝國右翼艦隊提督'),
        makeFallbackAdmiral(4, 0, '帝國突擊艦隊提督'),
        makeFallbackAdmiral(12, 0, '帝國前衛艦隊提督'),
        makeFallbackAdmiral(40, 1, '同盟機動艦隊將領'),
        makeFallbackAdmiral(44, 1, '同盟第５艦隊提督'),
        makeFallbackAdmiral(52, 1, '同盟防禦智將'),
        makeFallbackAdmiral(53, 1, '同盟左翼艦隊提督'),
        makeFallbackAdmiral(54, 1, '同盟先鋒提督'),
        makeFallbackAdmiral(55, 1, '同盟艦隊運用官'),
      ];

  const resolvedSpecs = resolveScenarioInitialFleets(scenarioId, admirals, scenarioSnap);
  const fleets: Logh3StrategicFleet[] = resolvedSpecs.map((spec) => ({
    id: spec.id,
    name: spec.name,
    faction: (spec.faction === 1 ? 1 : 0) as Logh3FactionId,
    admiralId: spec.admiralId,
    adjutantId: spec.adjutantId,
    formationIndex: spec.formationIndex,
    morale: spec.morale,
    regionId: spec.regionId,
    previousRegionId: spec.regionId,
    destinationRegionId: spec.destinationRegionId,
    shipsByKind: [...spec.shipsByKind],
    alive: true,
  }));

  return {
    schemaVersion: 1,
    scenarioId: scenarioSnap?.id ?? novelPreset.id,
    scenarioName: scenarioSnap?.name ?? novelPreset.name,
    year: scenarioSnap?.year ?? novelPreset.year,
    month: scenarioSnap?.month ?? novelPreset.month,
    turn: scenarioSnap?.turn ?? novelPreset.turn,
    treasury: scenarioSnap
      ? [scenarioSnap.treasury[0] ?? 0, scenarioSnap.treasury[1] ?? 0]
      : [novelPreset.treasury[0] ?? 0, novelPreset.treasury[1] ?? 0],
    lastTaxTotal: scenarioSnap ? [...scenarioSnap.lastTaxTotal] : [10341, 10341],
    taxRatePct: [35, 35],
    buildPlans: [
      [1, 0, 1, 0, 1, 0, 0],
      [1, 0, 1, 0, 1, 0, 0],
    ],
    phezzanOccurred: scenarioSnap?.phezzanOccurred ?? (scenarioId === 'dta'),
    graph,
    regions,
    planets,
    fleets,
    admirals,
    ended: false,
    winner: null,
    events: [],
  };
}

/** Deterministic JSON serialization for campaign save/load. */
export function serializeLogh3Campaign(state: Logh3CampaignState): string {
  return JSON.stringify(state);
}

export function deserializeLogh3Campaign(json: string): Logh3CampaignState {
  const parsed = JSON.parse(json) as Logh3CampaignState;
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.regions)) {
    throw new Error('Invalid LOGH3 campaign save payload');
  }
  return parsed;
}
