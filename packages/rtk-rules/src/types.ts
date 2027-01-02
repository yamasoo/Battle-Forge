import type { HexMapSpec, HexTerrainSpec, HexTuple } from '@battle-forge/hexgrid';
import type { TurnState, TurnUnit } from '@battle-forge/turnkit';

/** The five Three Kingdoms abilities, 1..100. */
export interface OfficerStats {
  /** 統率: troop capacity and defence. */
  lead: number;
  /** 武力: attack, hit rate, critical hits, duels. */
  war: number;
  /** 智力: tactics. */
  int: number;
  /** 政治: domestic commands (R2). */
  pol: number;
  /** 魅力: recruiting and loyalty (R2). */
  cha: number;
}

export interface OfficerSpec {
  id: string;
  name: string;
  stats: OfficerStats;
  portraitAssetId?: string;
  /** Extra duel moves (R1 keeps the five base commands; reserved for later). */
  duelSkills?: string[];
}

export interface UnitTypeSpec {
  id: string;
  name: string;
  move: number;
  moveType: string;
  minRange: number;
  maxRange: number;
  attack: number;
  defense: number;
  /** Damage multiplier against other unit types, e.g. cavalry: { foot: 1.25, archer: 0.8 }. */
  counters?: Record<string, number>;
  /** Tactic ids this unit type may use. */
  tactics?: string[];
  /** Multiplier for damage dealt to gates. */
  siege?: number;
  spriteAssetId?: string;
}

/** heal restores troops to a friendly unit (戰棋線 回復). */
export type TacticKind = 'fire' | 'damage' | 'confuse' | 'morale' | 'heal';

export interface TacticSpec {
  id: string;
  name: string;
  kind: TacticKind;
  /** Strategy points spent. */
  cost: number;
  /** Max distance from the caster to the target hex. */
  range: number;
  /** Base success rate (%) before the intelligence difference. */
  successBase: number;
  /** Strength: troops lost for damage/fire, days for confuse, morale for morale. */
  power: number;
  /** Caster must stand on one of these terrains (e.g. 落石 needs a mountain). */
  casterTerrain?: string[];
  /** Fails outright in rain. */
  noRain?: boolean;
  /** Targets own side (morale) instead of the enemy. */
  friendly?: boolean;
}

export type Behaviour = 'aggressive' | 'hold' | 'guard';

export interface FieldUnit extends TurnUnit {
  officerId: string;
  name: string;
  glyph: string;
  stats: OfficerStats;
  unitType: string;
  troops: number;
  maxTroops: number;
  /** 0..100 */
  morale: number;
  /** Strategy points for tactics. */
  sp: number;
  commander: boolean;
  /** Days left unable to act. */
  confused: number;
  fate: 'active' | 'captured' | 'fled' | 'retreated';
  behaviour: Behaviour;
  /** For 'guard': the hex to stay near. */
  guardPos?: string;
}

export type Weather = 'sunny' | 'cloudy' | 'rain';

export interface FireCell {
  daysLeft: number;
  /** Damage per day to a unit standing in it. */
  power: number;
}

export interface DuelLogEntry {
  day: number;
  a: string;
  b: string;
  winner: string | null;
  accepted: boolean;
}

export interface FieldExtra {
  attacker: string;
  defender: string;
  day: number;
  weather: Weather;
  /** Wind direction 0..5 (HEX_DIRECTIONS index). */
  wind: number;
  fires: Record<string, FireCell>;
  /** Rations left per side; each day costs total troops / 100. */
  supplies: Record<string, number>;
  /** Gate hex key -> durability left. A gate at 0 can be walked through. */
  gates: Record<string, number>;
  /** Attacker standing here wins a siege. */
  castleKey: string | null;
  /** Hexes where a side's units may leave the battlefield. */
  retreatHexes: Record<string, string[]>;
  /** Officers captured in this battle (officer ids), for the post-battle screen. */
  captured: string[];
  duels: DuelLogEntry[];
  messages: string[];
}

export type FieldState = TurnState<FieldUnit, FieldExtra>;

export interface FieldConfig {
  maxDays: number;
  /** Global damage scale. */
  k: number;
  /** Scale damage by sqrt(troops / 1000) (三國線 on, 戰棋線 off). */
  troopScaling: boolean;
  counterRatio: number;
  critMultiplier: number;
  zoc: boolean;
  /** Supply cost per day = troops / suppliesPerRation. */
  troopsPerRation: number;
  moraleLossWhenHit: number;
  moraleGainOnRout: number;
  moraleLossNoSupply: number;
  /** Below this morale a unit will not attack or use tactics. */
  moraleFloor: number;
  startMorale: number;
}

export const DEFAULT_FIELD_CONFIG: FieldConfig = {
  maxDays: 30,
  k: 3,
  troopScaling: true,
  counterRatio: 0.6,
  critMultiplier: 1.5,
  zoc: true,
  troopsPerRation: 100,
  moraleLossWhenHit: 5,
  moraleGainOnRout: 10,
  moraleLossNoSupply: 10,
  moraleFloor: 20,
  startMorale: 70,
};

export interface FieldUnitSpec {
  officerId: string;
  unitType: string;
  troops: number;
  side: string;
  pos: HexTuple;
  commander?: boolean;
  behaviour?: Behaviour;
  guardPos?: HexTuple;
  /** One-character map label; defaults to the officer's first character. */
  glyph?: string;
  morale?: number;
}

export interface FieldScenarioSpec {
  id: string;
  name: string;
  map: HexMapSpec;
  attacker: string;
  defender: string;
  /** Phase order, usually [attacker, defender]. */
  sides: string[];
  units: FieldUnitSpec[];
  supplies: Record<string, number>;
  gates?: Array<{ pos: HexTuple; hp: number }>;
  castle?: HexTuple;
  retreat?: Record<string, HexTuple[]>;
  maxDays?: number;
  seed?: number;
}

export interface RtkData {
  terrains: Record<string, HexTerrainSpec>;
  unitTypes: Record<string, UnitTypeSpec>;
  tactics: Record<string, TacticSpec>;
  officers: Record<string, OfficerSpec>;
}
