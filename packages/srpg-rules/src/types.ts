import type { HexMapSpec, HexTerrainSpec, HexTuple } from '@battle-forge/hexgrid';
import type { Behaviour, FieldConfig, OfficerSpec, OfficerStats, TacticSpec, UnitTypeSpec, Weather } from '@battle-forge/rtk-rules';

/** Class line: counters and stat growth are per line, so they stay the same through upgrades. */
export interface SrpgLineSpec {
  id: string;
  name: string;
  /** Stat gained per level (fractions accumulate: 0.5 = +1 every two levels). */
  growth: Partial<Record<keyof OfficerStats, number>>;
  /** Damage multiplier against other lines. */
  counters?: Record<string, number>;
}

/** One tier of a class (輕騎兵 → 重騎兵 → 虎豹騎). Battle stats come from UnitTypeSpec. */
export interface SrpgClassSpec extends Omit<UnitTypeSpec, 'counters' | 'tactics'> {
  line: string;
  /** 1, 2 or 3. */
  tier: number;
  /** Next tier, reached automatically at `upgradeLevel`. */
  upgradesTo?: string;
  upgradeLevel?: number;
  /** Troops at level 1 with this class. */
  troopsBase: number;
  troopsPerLevel: number;
  /** Tactics learned by level; a later tier keeps what the earlier tiers taught. */
  learn?: Array<{ tactic: string; level: number }>;
}

export type TreasureSlot = 'weapon' | 'horse' | 'book';

export interface TreasureSpec {
  id: string;
  name: string;
  slot: TreasureSlot;
  /** Flat bonus to the five abilities. */
  stats?: Partial<OfficerStats>;
  move?: number;
  troops?: number;
  /** Extra tactics while equipped (兵書). */
  tactics?: string[];
  price?: number;
  description?: string;
}

export type CasualtyMode = 'casual' | 'ironman';

export interface SrpgRules {
  levelCap: number;
  expPerLevel: number;
  /** Players whose knock-out ends the chapter in defeat (劉備). */
  lords: string[];
  /** Field-battle config used for every chapter (troopScaling is always off). */
  field: Partial<FieldConfig>;
  /** Experience: attack, tactic, kill, counter. */
  exp: { attack: number; tactic: number; support: number; kill: number; commanderKill: number; counter: number };
  /** Gold for selling a treasure = price × sellRate. */
  sellRate: number;
  /** Optional rule modules; missing = off (packs made before R7). */
  modules?: SrpgModules;
}

/**
 * Optional rule modules (see the planning doc's reference table):
 * 羈絆 from Fire Emblem supports, 援護攻擊 from SRW/FE, 軍師 from 吞食天地, 得意地形 from 吞食天地 mods.
 */
export interface SrpgModules {
  /** Next to a bonded ally: +lead/+war per ally, up to maxAllies. */
  bonds?: { on: boolean; lead: number; war: number; maxAllies: number };
  /** After an attack, one adjacent ally who can reach the target strikes once at `ratio` damage (no counter). */
  assist?: { on: boolean; ratio: number; exp: number };
  /** The chosen 軍師's known tactics can be used by every deployed officer while the 軍師 is on the field. */
  strategist?: { on: boolean };
  /** Attacking from a favoured terrain multiplies damage. */
  favoredTerrain?: { on: boolean; damageMul: number };
  /** 精神指令 (Super Robot Wars): each officer's own commands, `uses` times per chapter, without using up the turn. */
  spirit?: { on: boolean; uses: number };
  /** 氣力: 100 at the start, rises in combat; damage × (1 + (will − 100) / 250); at `specialAt` the 必殺 attack opens. */
  will?: { on: boolean; start: number; max: number; specialAt: number; specialMul: number; specialCost: number };
  /** CT 行動順序 (Final Fantasy Tactics): units take turns one at a time by speed instead of side phases. */
  ct?: { on: boolean; ticksPerTurn: number };
  /** 詠唱計策: attack tactics go off at the start of the caster's next turn, on that hex, with power × powerMul. */
  chant?: { on: boolean; powerMul: number };
  /** 指揮範圍 (Langrisser): units within `range` of their commander (lords / enemy target units) gain lead and war. */
  command?: { on: boolean; range: number; lead: number; war: number };
}

export type ModuleId = keyof SrpgModules;

export type SpiritKind = 'sureHit' | 'dodge' | 'valor' | 'guard' | 'focus';

export interface SpiritSpec {
  id: string;
  name: string;
  kind: SpiritKind;
  text: string;
}

export interface BondSpec {
  a: string;
  b: string;
  /** Shown in the UI, e.g. 桃園結義. */
  name?: string;
}

/** A consumable (傷藥 and the like): kept as a count in the save, used up in battle. */
export interface ItemSpec {
  id: string;
  name: string;
  /** Shop price; undefined = not for sale. */
  price?: number;
  effect: 'heal' | 'sp' | 'morale' | 'cure';
  /** heal: share of max troops (0..1); sp / morale: points; cure: unused. */
  amount: number;
  text: string;
}

export interface SrpgPack {
  id: string;
  name: string;
  rules: SrpgRules;
  terrains: Record<string, HexTerrainSpec>;
  lines: Record<string, SrpgLineSpec>;
  classes: Record<string, SrpgClassSpec>;
  tactics: Record<string, TacticSpec>;
  treasures: Record<string, TreasureSpec>;
  officers: Record<string, OfficerSpec>;
  chapters: ChapterSpec[];
  /** 羈絆 pairs (used when modules.bonds is on). */
  bonds?: BondSpec[];
  /** 精神指令 per officer (used when modules.spirit is on); officers not listed get their class line's default. */
  spirits?: Record<string, string[]>;
  /** 得意地形 per officer: terrain ids (used when modules.favoredTerrain is on). */
  favored?: Record<string, string[]>;
  /** Roster at the start of chapter 1. */
  startRoster: RosterJoin[];
  startGold: number;
  /** Music per scene (menu, prep, battle, boss, victory, defeat): a URL, or 'none'; missing = default set. */
  bgm?: Record<string, string>;
  /** Consumables; missing = DEFAULT_ITEMS. */
  items?: Record<string, ItemSpec>;
  /** Consumables at the start of chapter 1; missing = DEFAULT_START_ITEMS. */
  startItems?: Record<string, number>;
  /** Custom asset overrides from 戰棋工坊 or comfy-deck. */
  customBackgrounds?: Record<string, string>;
  customTerrains?: Record<string, string>;
  customIcons?: Record<string, string>;
  /** 4-dir animated pixel sprites keyed by officerId or classId (from comfy-deck). */
  animatedSprites?: Record<string, unknown>;
  /** Multi-expression portraits keyed by officerId -> mood -> URL. */
  expressionPortraits?: Record<string, Record<string, string>>;
  /** Seamless PBR terrain textures keyed by terrainId (for HD-2D 3D mode). */
  terrainPbr?: Record<string, unknown>;
}

export interface RosterJoin {
  officerId: string;
  classId: string;
  level: number;
  treasures?: Partial<Record<TreasureSlot, string>>;
  /** Quote shown if this officer dies in an iron-man chapter. */
  deathQuote?: string;
}

/** An officer in the player's army, kept between chapters. */
export interface RosterOfficer {
  officerId: string;
  classId: string;
  level: number;
  exp: number;
  treasures: Partial<Record<TreasureSlot, string>>;
  status: 'ok' | 'dead';
  deathQuote?: string;
}

export interface Line {
  /** Officer id, or '' for narration. */
  speaker: string;
  text: string;
  /** Optional expression key (e.g. neutral, smile, angry, surprised, sad, hurt). */
  mood?: string;
}

export type Objective =
  | { kind: 'rout' }
  /** Knock out these enemy units (unit ids). */
  | { kind: 'defeat'; units: string[] }
  /** Any of `units` (default: any player unit) reaches `hex`. */
  | { kind: 'reach'; hex: HexTuple; units?: string[] }
  /** Hold out until the time limit; routing the enemy, or knocking out `orDefeat`, also wins. */
  | { kind: 'survive'; orDefeat?: string[] };

export interface EnemySpec {
  /** Unit id inside the battle; generic soldiers share an officer but need their own id. */
  id: string;
  officerId: string;
  classId: string;
  level: number;
  side?: string;
  pos: HexTuple;
  behaviour?: Behaviour;
  guardPos?: HexTuple;
  treasures?: Partial<Record<TreasureSlot, string>>;
  /** Treasure dropped when this unit is knocked out. */
  drop?: string;
  glyph?: string;
}

export interface Reinforcement {
  turn: number;
  units: EnemySpec[];
  lines?: Line[];
}

/** What sets off a chapter event. */
export type ChapterTrigger =
  /** At the start of the player's turn `turn`. */
  | { kind: 'turn'; turn: number }
  /** When this unit (enemy id or officer id) is knocked out. */
  | { kind: 'defeated'; unit: string }
  /** When a unit of `side` (default player) ends its move within `radius` (default 0) of `hex`. */
  | { kind: 'enter'; hex: HexTuple; radius?: number; side?: 'player' | 'enemy' };

/** A scripted moment in a battle; each fires once. */
export interface ChapterEvent {
  id: string;
  on: ChapterTrigger;
  lines?: Line[];
  weather?: Weather;
  /** Flag kept in the save if the chapter is won (used by `next` to branch). */
  setFlag?: string;
  /** Only fire when this flag is already set (from an earlier chapter or this battle). */
  ifFlag?: string;
}

/** Where the story goes after a won chapter: the first rule whose flag test passes. */
export interface ChapterBranch {
  /** Chapter id to play next. */
  chapter: string;
  ifFlag?: string;
  unlessFlag?: string;
}

export interface ChapterSpec {
  id: string;
  title: string;
  /** Short synopsis for the chapter list. */
  summary: string;
  map: HexMapSpec;
  /** How many officers the player may deploy. */
  deployCap: number;
  /** Player start hexes, in order. */
  starts: HexTuple[];
  /** Officers that must be deployed (the lords). */
  forced: string[];
  enemies: EnemySpec[];
  /** Friendly computer units (side 'ally'). */
  allies?: EnemySpec[];
  reinforcements?: Reinforcement[];
  objective: Objective;
  objectiveText: string;
  maxDays: number;
  ironman?: boolean;
  before: Line[];
  after: Line[];
  /** Lines shown at the start of a given turn. */
  talks?: Array<{ turn: number; lines: Line[] }>;
  /** Villages: visiting (ending a move on) the hex gives the treasure once. */
  villages?: Array<{ hex: HexTuple; treasure?: string; gold?: number; text: string }>;
  rewards: { gold: number; treasures?: string[]; joins?: RosterJoin[] };
  /** Switch rule modules on or off for this chapter only (true/false overrides the pack's setting). */
  modules?: Partial<Record<ModuleId, boolean>>;
  /** City gates with durability; closed gates block movement until broken. */
  gates?: Array<{ pos: HexTuple; hp: number }>;
  /** Treasures on sale in the shop before this chapter. */
  shop?: string[];
  /** Scripted events: turn, a unit knocked out, a unit reaching an area. */
  events?: ChapterEvent[];
  /** Flags set when the chapter is won under a condition (won within N turns, an officer still standing). */
  winFlags?: Array<{ flag: string; withinTurns?: number; survives?: string }>;
  /** Branching: the next chapter after a win. Missing or no match = the next chapter in order. */
  next?: ChapterBranch[];
  /** Marks a chapter that ends the story when won, even if more chapters follow (branch endings). */
  ending?: boolean;
  /** Battle music for this chapter (URL or 'none'); missing = the pack's battle track. */
  bgm?: string;
  seed?: number;
}

export type Difficulty = 'easy' | 'normal' | 'hard';

/** Difficulty only changes enemy numbers; every chapter is meant to be beatable on any setting. */
export interface DifficultySpec {
  name: string;
  enemyLevel: number;
  /** Added to enemy 統率／武力／智力. */
  enemyStats: number;
  enemyTroops: number;
}

export interface SrpgSave {
  packId: string;
  /** Save layout version (SAVE_FORMAT_VERSION); missing in saves from before slots existed. */
  formatVersion?: number;
  /** When the save was written (ms since epoch), for the slot list. */
  savedAt?: number;
  /** Missing in saves made before R6: treated as normal. */
  difficulty?: Difficulty;
  /** Index of the next chapter to play; === chapters.length when finished. */
  chapter: number;
  roster: RosterOfficer[];
  gold: number;
  /** Unequipped treasures (the 輸送隊). */
  inventory: string[];
  /** Consumables by id (missing in saves from before items existed). */
  items?: Record<string, number>;
  ironman: boolean;
  /** The 軍師 picked in the deployment screen (used when modules.strategist is on). */
  strategist?: string;
  /** Villages already visited, "chapterId:q,r". */
  visited: string[];
  history: Array<{ chapter: string; result: 'win' | 'lose'; turns: number }>;
  /** Story flags set by chapter events and win conditions (missing in older saves). */
  flags?: string[];
}
