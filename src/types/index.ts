import type { Logh3Pack } from '../logh3/types';
import type { StrategicCampaignPack, TacticalMode } from '../strategy/pack';
import type { FlagshipTransferConfig } from '../tactical/flagshipTransfer';

export type { TacticalMode };

/** Distinguishes Studio preview (debug tools visible) from player release builds. */
export type RuntimeProfile = 'studio_preview' | 'player_release';

export type DomainId = 'naval' | 'land' | 'space';

export type FactionId = 'blue' | 'red';

export type DragMode = 'directional' | 'newtonian';

export type BattlePhase = 'deployment' | 'battle' | 'ended';

export type HitArc = 'front' | 'flank' | 'rear';

export type SubsystemStatus = 'ok' | 'damaged' | 'destroyed';

export type SubsystemEffect = 'commandEfficiency' | 'maxSpeed' | 'firepower' | 'defense';

export type SpeedOrder = 'auto' | 'stop' | 'half' | 'full';

export type OrderMode = 'ai_auto' | 'manual' | 'division';

export type DivisionFormationId = 'line_ahead' | 'line_abreast' | 'echelon' | 'wedge';

/** What `stats.cohesion` means in a domain, and what happens when it runs out. */
export type CohesionRole = 'rout' | 'crew' | 'shield';

export type TerrainKind = 'open' | 'hill' | 'forest' | 'river' | 'shoal' | 'reef' | 'asteroid' | 'nebula';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Transform2D {
  x: number;
  y: number;
  angle: number; // radians, 0 = east, -PI/2 = north
  vx: number;
  vy: number;
  angularVelocity: number;
}

export interface EntityGeometry {
  shape: 'rect' | 'hull';
  baseWidth: number;   // meters (beam / frontage)
  baseLength: number;  // meters (hull length / depth)
  currentWidth: number;
  currentLength: number;
  heightLayer: number;
}

export interface EntityPhysics {
  mass: number;
  maxSpeed: number;        // logical m/s
  acceleration: number;    // logical m/s^2
  turnRate: number;        // rad/s
  dragMode: DragMode;
  lateralDrag: number;     // 0..1 higher = less sideways drift
  forwardDrag: number;     // 0..1
}

export interface EntityStance {
  currentId: string;
  targetId: string | null;
  transitionProgress: number; // 0..1
  isDisordered: boolean;
}

export interface DefenseArcs {
  front: number;
  flank: number;
  rear: number;
}

export interface EntityStats {
  integrity: number;         // hull HP or headcount %
  maxIntegrity: number;
  cohesion: number;          // morale / organization / shield
  maxCohesion: number;
  stamina: number;           // 0..100
  commandEfficiency: number; // 0..1
  defenseArcs: DefenseArcs;
  troopCount?: number;       // optional headcount for land display
  maxTroopCount?: number;
}

export interface Subsystem {
  id: string;
  label: string;
  hp: number;
  maxHp: number;
  status: SubsystemStatus;
  affects: SubsystemEffect;
}

export interface WeaponMount {
  weaponId: string;
  mountArc: 'front' | 'broadside' | 'all' | 'rear';
  cooldown: number;
  ammo: number; // -1 = unlimited
  turretAngle?: number;
}

export interface EntityOrders {
  mode: OrderMode;
  speedOrder: SpeedOrder;
  waypoints: Vec2[];
  targetEntityId: string | null;
  holdFire: boolean;
  divisionId?: string;
  divisionFormation?: DivisionFormationId;
  stanceLocked?: boolean;
}

export interface FormationEntity {
  id: string;
  templateId?: string;
  name: string;
  classLabel: string;
  faction: FactionId;
  domain: DomainId;
  unitClass: string;
  divisionId: string;
  divisionName: string;
  divisionRoleIndex: number; // 0 = flagship / lead, 1..N = subordinates
  /** +1: slots extend to the flagship's right (default); -1: mirrored to its left, set at spawn from the deployment layout. */
  divisionHandedness?: 1 | -1;
  alive: boolean;
  routing: boolean;
  /** Seconds left in the wavering countdown before a land unit breaks; 0 = steady. */
  wavering: number;
  sinkingProgress: number; // 0 = intact, >0..1 = sinking/routing fade
  onFire: number;          // 0..1 fire intensity
  chargeMomentum: number;  // 0..1 for cavalry / ramming
  inMelee: boolean;        // engaged in close-quarters combat
  transform: Transform2D;
  geometry: EntityGeometry;
  physics: EntityPhysics;
  stance: EntityStance;
  stats: EntityStats;
  subsystems: Subsystem[];
  weapons: WeaponMount[];
  orders: EntityOrders;
  /** Scenario tag (e.g. 'convoy' for escort objectives). */
  tag?: string;
  /** Detection radius in logical meters for the player-side fog of war. */
  visionRange: number;
  /** Optional resolved Fleet + Division commanders and their combined multipliers. */
  commanders?: EntityCommanders;
  /** Seconds remaining until a temporarily routed land unit rallies & regroups. */
  rallyTimer?: number;
  /** Number of times this unit has already rallied from a rout (max 2; 3rd rout shatters permanently). */
  rallyCount?: number;
  /** Last hit arc & simulation time for rendering flank/rear warning arcs. */
  lastHitArc?: { arc: 'front' | 'flank' | 'rear'; time: number };
}

export interface FormationModifiers {
  speed: number;
  turnRate: number;
  rangedAttack: number;
  meleeAttack?: number;
  chargeImpact?: number;
  chargeDefense?: number;
  artilleryVulnerability?: number;
  defenseArc: DefenseArcs;
}

export interface FormationPreset {
  id: string;
  name: string;
  shortLabel: string;
  geometryScale: { width: number; length: number };
  transitionDuration: number; // seconds
  modifiers: FormationModifiers;
}

export interface WeaponSpec {
  id: string;
  name: string;
  era?: string;
  kind: 'shell' | 'torpedo' | 'volley' | 'artillery' | 'charge' | 'melee' | 'beam' | 'plasma';
  caliberLabel: string;
  range: number;           // logical meters
  minRange: number;        // logical meters
  reloadTime: number;      // seconds
  projectileSpeed: number; // logical m/s (0 for instant melee/charge)
  salvoCount: number;
  spreadDeg: number;
  damage: number;
  cohesionDamage: number;
  shockMorale?: number;    // extra psychological shock on charge/heavy impact
  penetration: number;     // compared against defenseArc
  splashRadius: number;
  subsystemChance: number;
  ammoDefault: number;     // -1 unlimited
}

export interface TerrainModifiers {
  speedMult: number;
  defenseBonus: number;
  rangeBonus: number;
  cavalryPenalty: number;
  cohesionDrain: number;
  label: string;
}

export interface TerrainPatch {
  id: string;
  kind: TerrainKind;
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle?: number;
  elevation?: number;
}

/** Viewport widths in logical meters used when the camera frames something. */
export interface CameraDistances {
  follow: number;
  highlight: number;
  track: number;
  focus: number;
}

export interface DomainRules {
  domain: DomainId;
  title: string;
  subtitle: string;
  worldWidth: number;
  worldHeight: number;
  unitSpeedUnit: string;       // '節' | 'km/h' | 'km/s'
  speedDisplayScale: number;   // converts logical m/s to display unit
  distanceUnit: 'km' | 'm' | 'ls';
  distanceScale?: number;      // converts logical meters to display unit (default 1 for m, 0.001 for km)
  divisionSpacing: number;     // default spacing in logical meters between division members
  defaultZoomMeters: number;   // viewport width in logical meters
  minZoomMeters: number;
  maxZoomMeters: number;
  disorderedDefenseMult: number;
  disorderedAttackMult: number;
  flankDamageMult: number;
  rearDamageMult: number;
  cohesionRouteThreshold: number;
  cohesionRole: CohesionRole;
  /** 'crew' only: reload and turn multiplier at zero cohesion. */
  crewEfficiencyFloor: number;
  /** 'shield' only: share of hull damage absorbed while the shield holds (0..1). */
  shieldAbsorb: number;
  /** Share of a direct hit's damage dealt at the centre of a blast (0..1). */
  splashDamageMult: number;
  /** Preferred engagement distance, as a share of the primary weapon's range. */
  engageRangeRatio: number;
  /** Detection radius (logical meters) for units without their own visionRange. */
  defaultVisionRange: number;
  camera: CameraDistances;
  labels: {
    unitTab: string;
    followBtn: string;
    penetrate: string;
    ricochet: string;
    critical: string;
    destroyed: string;
    disordered: string;
    flankHit: string;
    statusHealthy: string;
    statusLight: string;
    statusModerate: string;
    statusHeavy: string;
    statusDestroyed: string;
    speedAuto: string;
    holdFire: string;
    aiAuto: string;
  };
  terrainRules: Record<TerrainKind, TerrainModifiers>;
  /** Optional exponential hit/damage falloff factor k in exp(-k * d/range). */
  exponentialHitFalloff?: number;
  /** When true, overlapping opposing units suffer heavy main-gun penalty and enter close-quarters brawl. */
  overlapBrawlEnabled?: boolean;
  /** Real-time simulation pace scale at 1x speed (higher = faster; naval ~0.75, space ~0.65, land ~0.36, logh ~0.28). */
  timePaceScale?: number;
  /** Custom 4-step speed gear presets shown on HUD and mapped to keys 1-4 (e.g. [1, 3, 6, 12] for naval). */
  speedPresets?: number[];
  /** Tactical engine axis: 'realtime' (default BF 30Hz physics) or 'turn_based_fleet' (LOGH3 5-phase turn-based). */
  tacticalMode?: TacticalMode;
  /** Optional flagship transfer rule when a division flagship is destroyed in realtime battles. */
  flagshipTransfer?: FlagshipTransferConfig;
}

export interface UnitTemplate {
  templateId: string;
  classLabel: string;
  unitClass: string;
  era?: string;
  geometry: Omit<EntityGeometry, 'currentWidth' | 'currentLength'>;
  physics: EntityPhysics;
  defaultStance: string;
  stats: Omit<EntityStats, 'integrity' | 'cohesion' | 'stamina' | 'commandEfficiency'>;
  subsystems: Array<{ id: string; label: string; maxHp: number; affects: SubsystemEffect }>;
  weapons: Array<{ weaponId: string; mountArc: WeaponMount['mountArc']; ammo?: number }>;
  /** Overrides rules.defaultVisionRange when set (logical meters). */
  visionRange?: number;
}

export type CommanderSkillKind =
  | 'triple_salvo'
  | 'iron_wall'
  | 'gale_charge'
  | 'pincer_ambush'
  | 'rally_cry'
  | 'precision_barrage';

export interface CommanderSkillSpec {
  id: string;
  name: string;
  kind: CommanderSkillKind;
  description: string;
  durationSec: number;
  cooldownSec: number;
}

export interface CommanderSpec {
  id: string;
  name: string;
  title?: string;
  tier: 'fleet' | 'division';
  faction: FactionId;
  leadership: number;
  command: number;
  attack: number;
  defense: number;
  mobility: number;
  melee: number;
  bio?: string;
  /** Optional asset ID in pack.assets pointing to this commander's portrait image. */
  portraitAssetId?: string;
  /** Optional active tactical skills usable by this commander in battle. */
  skills?: CommanderSkillSpec[];
}

export interface CommanderModifiers {
  attackMult: number;
  defenseMult: number;
  speedMult: number;
  turnMult: number;
  transitionMult: number;
  meleeMult: number;
  moraleResilienceMult: number;
}

export interface EntityCommanders {
  fleet?: CommanderSpec;
  division?: CommanderSpec;
  mods: CommanderModifiers;
}

export interface ScenarioUnitSpawn {
  id: string;
  name: string;
  faction: FactionId;
  templateId: string;
  divisionId: string;
  divisionName: string;
  divisionFormation?: DivisionFormationId;
  x: number;
  y: number;
  angleDeg: number;
  stanceId?: string;
  /** Free-form role tag; escort objectives match it via unitTag. */
  tag?: string;
  /** Optional division/unit commander ID referencing DataPack.commanders. */
  commanderId?: string;
  /** Optional historical/preset tactical route waypoints assigned on scenario load. */
  initialWaypoints?: Vec2[];
}

export interface ScenarioConfig {
  id: string;
  name: string;
  era?: string;
  description: string;
  domain: DomainId;
  terrain: TerrainPatch[];
  units: ScenarioUnitSpawn[];
  /** Optional fleet-level commanders affecting all units on each side. */
  fleetCommanders?: { blue?: string; red?: string };
  /** Optional victory conditions; when absent the battle ends only by annihilation. */
  objectives?: ObjectiveConfig[];
  /** Battle clock limit in simulated seconds; when reached the stronger side wins. */
  timeLimitSec?: number;
  /** Scales every unit's vision range (e.g. 0.8 for night battles; default 1). */
  visionMultiplier?: number;
  /** Waves that enter the battle once the clock reaches their timeSec. */
  reinforcements?: ReinforcementWave[];
}

export interface ReinforcementWave {
  timeSec: number;
  faction: FactionId;
  label?: string;
  units: ScenarioUnitSpawn[];
}

export type ObjectiveKind = 'eliminate' | 'destroy_flagship' | 'hold_point' | 'escort';

export interface ObjectiveConfig {
  id: string;
  kind: ObjectiveKind;
  label: string;
  /** hold_point centre and radius in logical meters. */
  x?: number;
  y?: number;
  radius?: number;
  /** Seconds one side must hold the point uncontested. */
  holdSec?: number;
  /** Only this faction can complete/fail the objective; others stay idle. */
  faction?: FactionId;
  /** escort: tag of the units to protect (default 'convoy'). */
  unitTag?: string;
}

export interface ObjectiveSideState {
  progress: number;
  done: boolean;
  failed?: boolean;
}

export interface ObjectiveState {
  id: string;
  kind: ObjectiveKind;
  label: string;
  blue: ObjectiveSideState;
  red: ObjectiveSideState;
}

export type BattleEndReason = 'elimination' | 'objective' | 'time_limit';

export type AssetKind = 'background' | 'sprite' | 'portrait' | 'bgm' | 'sfx';
export type AssetSource = 'inline' | 'pack' | 'ns' | 'vn' | 'as';

export interface AssetRef {
  id: string;
  kind: AssetKind;
  uri: string;
  mimeType?: string;
  source?: AssetSource;
  label?: string;
}

export interface TermPack {
  id: string;
  name: string;
  ui?: Record<string, string>;
  domains?: Partial<Record<DomainId, string>>;
  factions?: { blue?: string; red?: string };
  units?: Record<string, string>;
}

export type PresentationSkin = 'default' | 'space-opera' | 'parchment' | 'crt';

export type BgmProfileId =
  | 'symphonic_space'
  | 'naval_march'
  | 'eastern_war'
  | 'napoleonic_fife'
  | 'scifi_ambient';

export interface FrontpagePresentation {
  /** Show the Intro Splash ("Press Any Key") & Title Screen before entering the strategic map. */
  enabled?: boolean;
  /** Subtitle displayed beneath the main game title. */
  subtitle?: string;
  /** Short atmospheric tagline shown on the Intro Splash. */
  introTagline?: string;
  /** Custom victory epilogue message shown on the ending overlay. */
  victoryMessage?: string;
  /** Custom defeat epilogue message shown on the ending overlay. */
  defeatMessage?: string;
}

export interface PackPresentation {
  skin?: PresentationSkin;
  termPackId?: string;
  backgrounds?: Record<string, string>;
  unitSprites?: Record<string, string>;
  bgm?: {
    menu?: string;
    deploy?: string;
    battle?: string;
    climax?: string;
    victory?: string;
    defeat?: string;
  };
  /** Per-scenario BGM audio asset overrides: scenarioId -> slot -> assetId. */
  scenarioBgm?: Record<string, Partial<Record<'deploy' | 'battle' | 'climax' | 'victory' | 'defeat', string>>>;
  /** Built-in multi-voice orchestral BGM synthesizer theme when no custom audio file is bound. */
  bgmProfile?: BgmProfileId;
  /** Per-scenario built-in orchestral synthesizer theme override: scenarioId -> BgmProfileId. */
  scenarioBgmProfiles?: Record<string, BgmProfileId>;
  sfxProfile?: string;
  /** Optional Intro Splash, Title Screen, and Ending Overlay packaging (GIN3 feedback). */
  frontpage?: FrontpagePresentation;
}

export interface CampaignChapterSpec {
  id: string;
  title: string;
  scenarioId: string;
  unlockAfter?: string[];
  briefing?: string;
  debriefWin?: string;
  debriefLose?: string;
  seed?: number;
}

export interface CampaignSpec {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  chapters: CampaignChapterSpec[];
}

export interface BfPackManifest {
  formatVersion: string;
  title: string;
  domain: DomainId;
  exportedAt: string;
  scenarioCount: number;
  campaignCount: number;
  assetCount: number;
  packFile: string;
}

export interface DataPack {
  /** Optional pack format version (e.g. 'bfpack-1.0'); omitted in legacy packs. */
  formatVersion?: string;
  rules: DomainRules;
  formations: Record<string, FormationPreset>;
  weapons: Record<string, WeaponSpec>;
  templates: Record<string, UnitTemplate>;
  scenarios: ScenarioConfig[];
  /** Optional multi-chapter campaigns referencing scenarios in this pack. */
  campaigns?: CampaignSpec[];
  /** Optional catalog of art/audio assets referenced by presentation or scenarios. */
  assets?: Record<string, AssetRef>;
  /** Optional terminology override packs for reskinning UI/faction/unit labels. */
  termPacks?: Record<string, TermPack>;
  /** Optional presentation settings (skin, active termPack, backgrounds, sprites, BGM). */
  presentation?: PackPresentation;
  /** Optional roster of fleet & division commanders. */
  commanders?: Record<string, CommanderSpec>;
  /** Optional domain-agnostic grand-strategy campaign payload. */
  strategic?: StrategicCampaignPack;
  /** Optional turn-based LOGH3 mode payload; omitted in standard realtime BF packs. */
  logh3?: Logh3Pack;
}

export interface Projectile {
  id: number;
  ownerId: string;
  faction: FactionId;
  weaponId: string;
  kind: WeaponSpec['kind'];
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;
  speed: number;
  maxDist: number;
  traveled: number;
  damage: number;
  cohesionDamage: number;
  shockMorale: number;
  penetration: number;
  splashRadius: number;
  subsystemChance: number;
  caliberLabel: string;
  alive: boolean;
}

export type CombatEventType =
  | 'hit_penetrate'
  | 'hit_ricochet'
  | 'flank_hit'
  | 'commander_skill'
  | 'subsystem_damaged'
  | 'subsystem_destroyed'
  | 'torpedo_launch'
  | 'charge_impact'
  | 'melee_clash'
  | 'formation_change'
  | 'unit_routing'
  | 'unit_wavering'
  | 'unit_destroyed'
  | 'flagship_succession'
  | 'battle_ended'
  | 'order_issued'
  | 'reinforcements';

export interface CombatEvent {
  id: number;
  time: number;
  type: CombatEventType;
  faction?: FactionId;
  entityId: string;
  targetId?: string;
  subsystem?: string;
  severity: number; // 0..1
  text: string;
  focusWeight: number; // 0..100 for 高光鏡頭
  x: number;
  y: number;
}

export type ImpactKind =
  | 'splash'
  | 'explosion'
  | 'catastrophic'
  | 'muzzle'
  | 'volley_smoke'
  | 'shield_hit'
  | 'charge_clash';

export interface FloatingText {
  text: string;
  x: number;
  y: number;
  color: string;
  age: number;
  duration: number;
  scale: number;
}

export interface ImpactEffect {
  kind: ImpactKind;
  x: number;
  y: number;
  angle: number;
  radius: number;
  age: number;
  duration: number;
}

/**
 * Presentation-only hints from the simulation. The engine never stores or reads
 * them back, so a headless run pays nothing for them.
 */
export type VisualCue =
  | { type: 'text'; text: string; x: number; y: number; color: string; scale: number; chance?: number }
  | {
      type: 'impact';
      kind: ImpactKind;
      x: number;
      y: number;
      radius: number;
      angle: number;
      duration: number;
      jitter?: number;
    };

export interface SideSummary {
  total: number;
  alive: number;
  /** Remaining integrity of surviving units over the side's starting integrity (0..1). */
  strength: number;
}

export interface BattleOutcome {
  winner: FactionId | 'draw';
  time: number;
  blue: SideSummary;
  red: SideSummary;
  reason: BattleEndReason;
  objectives: ObjectiveState[];
}
