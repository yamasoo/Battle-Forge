import type { ThresholdRateRow } from '../strategy/economy';
import type { StrategicGraph } from '../strategy/graph';
import type { StrategicScenarioFleetSpec } from '../strategy/scenario';
import type { FormationSlotTable } from '../tactical/formationSlots';

export type Logh3FactionId = 0 | 1; // 0 = Empire, 1 = Alliance
export type Logh3OwnerId = 0 | 1 | 2; // 0 = Empire, 1 = Alliance, 2 = Neutral

/** Ten admiral attributes mapped from ADMIRAL.DT* byte offsets +11..+19 and +23. */
export interface Logh3AdmiralStats {
  leadership: number;   // +11 統率力
  movement: number;     // +12 移動
  turning: number;      // +13 回轉
  administration: number; // +14 營運
  beam: number;         // +15 光線砲
  missile: number;      // +16 飛彈
  fighter: number;      // +17 戰鬥機
  defense: number;      // +18 防禦
  occupation: number;   // +19 占領
  operation: number;    // +23 運用
}

export interface Logh3Admiral {
  id: number;
  faction: Logh3FactionId;
  name: string;
  bio?: string;
  flagship?: string;
  alive: boolean;
  fleetSlot: number;    // 0xFF = unassigned
  statusFlags: number;  // +0x09 (bit7 = standby, 0x7F = staff)
  regionId: number;     // +0x0A
  /** Cumulative battle merit points (Phase D honors & promotion). */
  merit?: number;
  /** Current military rank title (e.g. 中將 / 上將 / 元帥). */
  rank?: string;
  /** True if captured as POW when fleet was annihilated. */
  captured?: boolean;
  stats: Logh3AdmiralStats;
}

export interface Logh3ShipKindSpec {
  kind: number;         // 0..7 (B, H, C, A, D, T, E, P)
  code: string;         // 'B' | 'H' | 'C' | 'A' | 'D' | 'T' | 'E' | 'P'
  name: string;
  fullShips: number;
  semiMajor: number;    // attack ellipse a (+0x16)
  semiMinor: number;    // attack ellipse b (+0x18)
  eccentricity: number;
  semiLatusRectum: number;
  strengthWeight: number;
}

export interface Logh3FormationTemplate {
  index: number;        // 0..7
  name: string;         // 圓錐, 紡錘, 半月, Ｖ字, Ｍ字, Ｔ字, 分散, 密集
  /** Pairs of [shipKind, slotIndex] (up to 10 groups). */
  pairs: [number, number][];
}

export interface Logh3CompositionTemplate {
  key: number;          // 0..15
  slots: { shipKind: number; slotIndex: number }[];
}

export interface Logh3AdvanceRouteState {
  stateCode: number;    // 0..11
  description: string;
  routes: number[][];
}

export type Logh3GrowthRow = ThresholdRateRow;

export interface Logh3RegionInit {
  index: number;
  name: string;
  owner: Logh3OwnerId;
  economy: number;
  growthPerMille: number;
  taxPerMille: number;
  unrest: number;
  defence: number;
  morale: number;
  /** 7 ship kinds per faction: [empire[0..6], alliance[0..6]]. */
  ships: [number[], number[]];
}

export interface Logh3Planet {
  id: number;
  regionId: number;
  name: string;
  owner: Logh3OwnerId;
  isFortress: boolean;
  defence: number;
  maxDefence: number;
  economy: number;
  growthRate: number;
  recoveryRate: number;
  missiles: number;
  fighters: number;
  x: number;
  y: number;
}

export interface Logh3ScenarioSnapshot {
  id: string;
  name: string;
  year: number;
  month: number;
  turn: number;
  treasury: [number, number];
  lastTaxTotal: [number, number];
  phezzanOccurred: boolean;
  regionOwners: Logh3OwnerId[];
  admirals: Logh3Admiral[];
  planets: Logh3Planet[];
  /** Initial strategic fleet deployments parsed from FLEET.DT* / SHIP.DT* (or novel preset). */
  fleets?: StrategicScenarioFleetSpec[];
}

export interface Logh3FactionTheme {
  id: 'empire' | 'alliance';
  name: string;
  surface: string;
  button: string;
  metal: string;
  white: string;
  selected: string;
  primary: string;
  mapVoid: string;
  mapRoute: string;
  mapBorder: string;
  mapStates: string[];
}

export interface Logh3AssetEntry {
  id: string;
  kind: 'portrait' | 'ship' | 'strategy_map' | 'material' | 'audio' | 'original_data';
  path: string;
  sha256?: string;
  /** True for any original or derived asset that must never enter public bundles. */
  localOnly: boolean;
}

export interface Logh3TacticalMapRegionData {
  regionId: number;
  cols: number;
  rows: number;
  /** Compact [tileId, count, ...] run-length pairs decoded from MAP<nn>.CMP. */
  rle: number[];
  /** Rally point world coordinates [x, y] scanned from rally_tile (1). */
  rallyPoints: [number, number][];
}

export interface Logh3TacticalMapsData {
  blockMask: number[];
  regions: Logh3TacticalMapRegionData[];
}

export interface Logh3Pack {
  schemaVersion: 1;
  mode: 'turn_based';
  /** Reuses BF's domain-agnostic StrategicGraph (32 nodes, 65 edges, entryPoints). */
  strategicGraph: StrategicGraph;
  /** Reuses BF's domain-agnostic FormationSlotTable (41 slots, centre=20). */
  formationSlots: FormationSlotTable;
  formations: Logh3FormationTemplate[];
  compositionTemplates: Logh3CompositionTemplate[];
  /** Ship kinds per faction: [empire[0..7], alliance[0..7]]. */
  shipKinds: [Logh3ShipKindSpec[], Logh3ShipKindSpec[]];
  strengthWeights: number[];
  mobilityTable: number[];
  substituteOrders: number[][];
  admirals: Logh3Admiral[];
  regions796: Logh3RegionInit[];
  planets796?: Logh3Planet[];
  scenarios?: Logh3ScenarioSnapshot[];
  tacticalMaps?: Logh3TacticalMapsData;
  growthTable: Logh3GrowthRow[];
  advanceRoutes: {
    empire: Logh3AdvanceRouteState[];
    alliance: Logh3AdvanceRouteState[];
  };
  themes?: {
    empire: Logh3FactionTheme;
    alliance: Logh3FactionTheme;
  };
  assets?: Logh3AssetEntry[];
}
