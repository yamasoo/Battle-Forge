import type { EventSpec } from '@battle-forge/eventkit';
import type { OfficerStats } from '../types.ts';

export type OfficerStatus = 'serving' | 'free' | 'prisoner' | 'unborn' | 'dead';

export interface CampaignOfficer {
  id: string;
  name: string;
  stats: OfficerStats;
  status: OfficerStatus;
  /** Faction served (serving) or holding them (prisoner); null when free. */
  faction: string | null;
  city: string;
  /** 0..100. Rulers are always 100. */
  loyalty: number;
  /** 0..149 compatibility; officers close to their ruler's value stay loyal more easily. */
  affinity: number;
  born: number;
  /** Year the officer appears in the world (as a free officer in `city`). */
  debutYear: number;
  /** Natural death year (used only when lifespans are on). */
  deathYear: number;
  /** Free officers stay hidden until found with 搜索. */
  hidden: boolean;
  /** Officer ids of blood relatives (succession prefers them). */
  kin: string[];
  /** Has used a command this month. */
  acted: boolean;
}

export interface CampaignCity {
  id: string;
  name: string;
  owner: string | null;
  governor: string | null;
  adjacent: string[];
  population: number;
  agriculture: number;
  agricultureMax: number;
  commerce: number;
  commerceMax: number;
  /** 治水 0..100: lowers flood and plague chance. */
  floodControl: number;
  defense: number;
  defenseMax: number;
  gold: number;
  food: number;
  troops: number;
  /** 訓練 0..100: troops start battles with morale 50 + training / 2. */
  training: number;
  /** 民忠 0..100. */
  loyalty: number;
  /** Commands used this month. */
  commandsUsed: number;
}

export interface FactionRelation {
  /** Months of alliance left (0 = none). */
  alliance: number;
  /** Months of truce left (0 = none). */
  truce: number;
}

export interface CampaignFaction {
  id: string;
  name: string;
  color: string;
  ruler: string;
  alive: boolean;
  relations: Record<string, FactionRelation>;
}

export interface CampaignBattleReport {
  year: number;
  month: number;
  from: string;
  city: string;
  attacker: string;
  defender: string | null;
  winner: string | null;
  captured: string[];
  days: number;
}

/** A march that has set out and is waiting to be fought by hand. */
export interface PendingBattle {
  id: number;
  from: string;
  target: string;
  attacker: string;
  officers: string[];
  troops: number;
  food: number;
  training: number;
}

export interface CampaignState {
  year: number;
  month: number;
  /** '' for a spectator game where every faction is computer-controlled. */
  playerFaction: string;
  factions: Record<string, CampaignFaction>;
  cities: Record<string, CampaignCity>;
  officers: Record<string, CampaignOfficer>;
  rngState: number;
  log: string[];
  battles: CampaignBattleReport[];
  /** Scenario events and their progress (fired ids and flags). */
  eventSpecs: EventSpec[];
  events: { flags: string[]; fired: string[] };
  /**
   * Marches the player takes part in (attacking or defending) wait here until
   * the player fights them on the hex map with a `fight` command.
   */
  pendingBattles?: PendingBattle[];
  /** Set when the game is decided. */
  outcome: { winner: string | null; reason: 'unified' | 'player_destroyed' } | null;
}

export interface CampaignRules {
  lifespan: boolean;
  /** Gold income each January = commerce × population / goldDivisor. */
  goldDivisor: number;
  /** Food income each July = agriculture × population / foodDivisor. */
  foodDivisor: number;
  /** Monthly food eaten = troops / troopsPerFood. */
  troopsPerFood: number;
  /** Monthly gold salary per serving officer. */
  salary: number;
  maxCommandsPerCity: number;
  /** Officers below this loyalty may leave each month. */
  defectBelow: number;
}

export const DEFAULT_CAMPAIGN_RULES: CampaignRules = {
  lifespan: true,
  goldDivisor: 1000,
  foodDivisor: 400,
  troopsPerFood: 50,
  salary: 10,
  maxCommandsPerCity: 3,
  defectBelow: 30,
};

export type CampaignCommand =
  // 內政
  | { kind: 'develop'; city: string; officer: string }
  | { kind: 'commerce'; city: string; officer: string }
  | { kind: 'floodControl'; city: string; officer: string }
  | { kind: 'fortify'; city: string; officer: string }
  | { kind: 'giveRice'; city: string; officer: string; amount: number }
  // 軍事
  | { kind: 'draft'; city: string; officer: string; amount: number }
  | { kind: 'train'; city: string; officer: string }
  | { kind: 'march'; city: string; officers: string[]; target: string; troops: number; food: number }
  | { kind: 'transport'; city: string; officer: string; target: string; gold: number; food: number; troops: number }
  | { kind: 'moveOfficer'; city: string; officer: string; target: string }
  // 人事
  | { kind: 'search'; city: string; officer: string }
  | { kind: 'recruit'; city: string; officer: string; target: string }
  | { kind: 'reward'; city: string; officer: string; target: string }
  | { kind: 'appoint'; city: string; target: string }
  | { kind: 'release'; city: string; target: string }
  | { kind: 'execute'; city: string; target: string }
  // 外交
  | { kind: 'alliance'; city: string; officer: string; faction: string }
  | { kind: 'truce'; city: string; officer: string; faction: string }
  | { kind: 'demandSurrender'; city: string; officer: string; faction: string }
  // 計略
  | { kind: 'rumor'; city: string; officer: string; target: string }
  | { kind: 'sowDiscord'; city: string; officer: string; target: string }
  | { kind: 'incite'; city: string; officer: string; target: string }
  | { kind: 'rivalry'; city: string; officer: string; faction: string; against: string }
  | { kind: 'endMonth' }
  /** Fight a pending battle; `log` is the field battle's command log (empty = let the computer fight it). */
  | { kind: 'fight'; battle: number; log: unknown[] };

export type CampaignCommandKind = CampaignCommand['kind'];

export const COMMAND_GROUPS: Record<'domestic' | 'military' | 'personnel' | 'diplomacy' | 'scheme', CampaignCommandKind[]> = {
  domestic: ['develop', 'commerce', 'floodControl', 'fortify', 'giveRice'],
  military: ['draft', 'train', 'march', 'transport', 'moveOfficer'],
  personnel: ['search', 'recruit', 'reward', 'appoint', 'release', 'execute'],
  diplomacy: ['alliance', 'truce', 'demandSurrender'],
  scheme: ['rumor', 'sowDiscord', 'incite', 'rivalry'],
};

export const COMMAND_NAMES: Record<CampaignCommandKind, string> = {
  develop: '開發',
  commerce: '商業',
  floodControl: '治水',
  fortify: '築城',
  giveRice: '施米',
  draft: '徵兵',
  train: '訓練',
  march: '出征',
  transport: '輸送',
  moveOfficer: '移動',
  search: '搜索',
  recruit: '登用',
  reward: '褒賞',
  appoint: '任命太守',
  release: '釋放',
  execute: '處斬',
  alliance: '同盟',
  truce: '停戰',
  demandSurrender: '勸降',
  rumor: '流言',
  sowDiscord: '離間',
  incite: '煽動',
  rivalry: '二虎競食',
  endMonth: '結束本月',
  fight: '開戰',
};

/** Scenario JSON: what an editor or AI writer produces. */
export interface CampaignScenarioSpec {
  id: string;
  name: string;
  startYear: number;
  startMonth: number;
  playerFaction: string;
  factions: Array<{ id: string; name: string; color: string; ruler: string; alliances?: string[] }>;
  cities: Array<
    Omit<CampaignCity, 'commandsUsed' | 'governor' | 'owner'> & { owner?: string | null; governor?: string | null }
  >;
  officers: Array<{
    id: string;
    faction?: string | null;
    city: string;
    loyalty?: number;
    affinity?: number;
    born: number;
    debutYear?: number;
    deathYear: number;
    hidden?: boolean;
    kin?: string[];
  }>;
  /** Scripted history: see CAMPAIGN_TRIGGERS and CAMPAIGN_ACTIONS. */
  events?: EventSpec[];
  /** Music per scene (map, battle, siege, duel, victory, defeat): a URL, or 'none' for silence; missing = default set. */
  bgm?: Record<string, string>;
  seed?: number;
}

/**
 * Event triggers the campaign emits. Every trigger may carry `requires`
 * (see EventRequirements) so an event only fires when history still fits.
 *   monthStart     { year?, month? }
 *   cityCaptured   { city?, by? }
 *   rulerDied      { faction? }
 *   officerDebut   { officer? }
 *   flagSet        { flag }
 */
export const CAMPAIGN_TRIGGERS = ['monthStart', 'cityCaptured', 'rulerDied', 'officerDebut', 'flagSet'] as const;

/**
 * Event actions:
 *   log             { text }
 *   joinFaction     { officer, faction, city? }            a free or not-yet-debuted officer joins
 *   independence    { officer, city, faction: { id, name, color }, followers? }
 *   setRelation     { a, b, alliance?, truce? }            months
 *   breakAlliances  { faction }                            every alliance and truce with it ends
 *   loyaltyShift    { faction, delta }                     all officers except the ruler
 *   addResources    { city, gold?, food?, troops? }
 *   setLoyalty      { officer, value }                     0..100
 *   transferCity    { city, faction, troops? }             the city changes hands (e.g. 讓徐州); old officers move out
 *   startDuel       { a, b, captureLoser? }                a story duel (always accepted), result in the log
 *   (changeWeather is a battle event: see 戰棋 chapter events.)
 *   setFlag / clearFlag { flag }
 */
export const CAMPAIGN_ACTIONS = ['log', 'joinFaction', 'independence', 'setRelation', 'breakAlliances', 'loyaltyShift', 'addResources', 'setLoyalty', 'transferCity', 'startDuel'] as const;

export interface EventRequirements {
  factionAlive?: string[];
  factionDead?: string[];
  /** officer id -> allowed statuses */
  officerStatus?: Record<string, OfficerStatus[]>;
  /** officer id -> faction they must serve */
  officerFaction?: Record<string, string>;
  /** city id -> owner it must have (null = empty) */
  cityOwner?: Record<string, string | null>;
}
