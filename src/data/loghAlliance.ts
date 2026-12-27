import { getDataPack } from './index';
import { COMMANDER_SKILL_CATALOG } from '../engine/commanders';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION } from '../engine/forgeStore';
import type {
  CommanderSpec,
  DataPack,
  FormationPreset,
  ScenarioConfig,
  UnitTemplate,
  WeaponSpec,
} from '../types';

/**
 * Standalone Legend of the Galactic Heroes — Free Planets Alliance Campaign Pack.
 *
 * Design principles:
 * - "Land battle physics in a space-opera shell": 1 unit = 1,000-ship mixed division (baseLength 120).
 * - Engagement range strictly capped at 10x–15x unit length (1,200–1,800 logical meters).
 * - Exponential hit falloff with distance (`exponentialHitFalloff: 1.75`).
 * - Close-range overlapping brawl (`overlapBrawlEnabled: true`): main guns penalized, close guns + fighters deal heavy mutual damage.
 * - High cohesion resilience + dual-tier Commanders (Fleet + Division) preventing premature rout.
 * - Diverse strategic victory conditions (retreat escort, rearguard hold, flagship raid, elimination).
 */

const UNIT_LEN = 120; // 1,000-ship division square footprint side length

export const LOGH_COMMANDERS: Record<string, CommanderSpec> = {
  // ── Free Planets Alliance: Fleet Commanders ──
  cmd_yang: {
    id: 'cmd_yang',
    name: '楊威利',
    title: '不敗魔術師',
    tier: 'fleet',
    faction: 'blue',
    leadership: 98,
    command: 99,
    attack: 92,
    defense: 97,
    mobility: 94,
    melee: 84,
    bio: '自由行星同盟第 13 艦隊司令官，擅長靈活變陣、誘敵包圍與以寡擊眾。',
    skills: [COMMANDER_SKILL_CATALOG.precision_barrage, COMMANDER_SKILL_CATALOG.pincer_ambush],
  },
  cmd_bewcock: {
    id: 'cmd_bewcock',
    name: '亞歷山大·比克古',
    title: '老將之魂',
    tier: 'fleet',
    faction: 'blue',
    leadership: 95,
    command: 92,
    attack: 86,
    defense: 94,
    mobility: 82,
    melee: 82,
    bio: '同盟宇宙艦隊總司令，指揮沉穩老練，極大幅度提升全軍士氣韌性。',
    skills: [COMMANDER_SKILL_CATALOG.iron_wall, COMMANDER_SKILL_CATALOG.rally_cry],
  },

  // ── Free Planets Alliance: Division Commanders (Canon + Average) ──
  cmd_fischer: {
    id: 'cmd_fischer',
    name: '愛德溫·費雪',
    title: '艦隊運用大師',
    tier: 'division',
    faction: 'blue',
    leadership: 86,
    command: 96,
    attack: 82,
    defense: 86,
    mobility: 95,
    melee: 78,
    skills: [COMMANDER_SKILL_CATALOG.pincer_ambush],
  },
  cmd_attenborough: {
    id: 'cmd_attenborough',
    name: '達斯提·阿典納瓦',
    title: '攻勢奇襲',
    tier: 'division',
    faction: 'blue',
    leadership: 86,
    command: 89,
    attack: 91,
    defense: 82,
    mobility: 92,
    melee: 85,
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo],
  },
  cmd_patrichev: {
    id: 'cmd_patrichev',
    name: '帕特里契夫',
    title: '穩健副司令',
    tier: 'division',
    faction: 'blue',
    leadership: 85,
    command: 83,
    attack: 80,
    defense: 86,
    mobility: 80,
    melee: 80,
  },
  cmd_murai: {
    id: 'cmd_murai',
    name: '姆萊',
    title: '冷靜參謀長',
    tier: 'division',
    faction: 'blue',
    leadership: 84,
    command: 88,
    attack: 78,
    defense: 87,
    mobility: 81,
    melee: 74,
  },
  cmd_nguyen: {
    id: 'cmd_nguyen',
    name: '阮文紹',
    title: '猛攻悍將',
    tier: 'division',
    faction: 'blue',
    leadership: 80,
    command: 78,
    attack: 89,
    defense: 74,
    mobility: 86,
    melee: 87,
  },
  cmd_ulanhu: {
    id: 'cmd_ulanhu',
    name: '伍蘭夫',
    title: '蒼鷹猛將',
    tier: 'division',
    faction: 'blue',
    leadership: 88,
    command: 86,
    attack: 90,
    defense: 84,
    mobility: 89,
    melee: 88,
  },
  cmd_borodin: {
    id: 'cmd_borodin',
    name: '波羅汀',
    title: '堅忍名將',
    tier: 'division',
    faction: 'blue',
    leadership: 88,
    command: 85,
    attack: 84,
    defense: 89,
    mobility: 80,
    melee: 82,
  },
  cmd_schoenkopf: {
    id: 'cmd_schoenkopf',
    name: '華爾特·馮·先寇布',
    title: '薔薇騎士團長',
    tier: 'division',
    faction: 'blue',
    leadership: 89,
    command: 84,
    attack: 84,
    defense: 82,
    mobility: 88,
    melee: 99,
  },
  cmd_avg_alliance: {
    id: 'cmd_avg_alliance',
    name: '同盟標準分艦隊司令',
    title: '平均型將領',
    tier: 'division',
    faction: 'blue',
    leadership: 70,
    command: 70,
    attack: 70,
    defense: 70,
    mobility: 70,
    melee: 70,
  },

  // ── Galactic Empire: Fleet & Division Commanders ──
  cmd_reinhard: {
    id: 'cmd_reinhard',
    name: '萊因哈特·馮·羅嚴克拉姆',
    title: '常勝天才',
    tier: 'fleet',
    faction: 'red',
    leadership: 98,
    command: 98,
    attack: 97,
    defense: 92,
    mobility: 97,
    melee: 88,
    bio: '銀河帝國元帥，以銳利攻勢與各個擊破聞名全宇宙。',
  },
  cmd_kircheis: {
    id: 'cmd_kircheis',
    name: '齊格飛·吉爾菲艾斯',
    title: '紅髮名將',
    tier: 'fleet',
    faction: 'red',
    leadership: 94,
    command: 94,
    attack: 91,
    defense: 93,
    mobility: 93,
    melee: 90,
  },
  cmd_mittermeier: {
    id: 'cmd_mittermeier',
    name: '沃夫岡·米達麥亞',
    title: '疾風之狼',
    tier: 'division',
    faction: 'red',
    leadership: 93,
    command: 96,
    attack: 91,
    defense: 88,
    mobility: 100,
    melee: 90,
  },
  cmd_reuenthal: {
    id: 'cmd_reuenthal',
    name: '奧斯卡·馮·羅嚴塔爾',
    title: '金銀妖瞳',
    tier: 'fleet',
    faction: 'red',
    leadership: 94,
    command: 95,
    attack: 94,
    defense: 92,
    mobility: 91,
    melee: 92,
  },
  cmd_bittenfeld: {
    id: 'cmd_bittenfeld',
    name: '畢典菲爾特',
    title: '黑色槍騎兵',
    tier: 'division',
    faction: 'red',
    leadership: 86,
    command: 80,
    attack: 99,
    defense: 68,
    mobility: 96,
    melee: 95,
  },
  cmd_muller: {
    id: 'cmd_muller',
    name: '奈特哈爾·繆拉',
    title: '鐵壁繆拉',
    tier: 'division',
    faction: 'red',
    leadership: 91,
    command: 88,
    attack: 83,
    defense: 100,
    mobility: 82,
    melee: 84,
  },
  cmd_fahrenheit: {
    id: 'cmd_fahrenheit',
    name: '法倫海特',
    title: '孤高猛將',
    tier: 'division',
    faction: 'red',
    leadership: 87,
    command: 86,
    attack: 91,
    defense: 84,
    mobility: 90,
    melee: 88,
  },
  cmd_mecklinger: {
    id: 'cmd_mecklinger',
    name: '梅克林格',
    title: '藝術家提督',
    tier: 'division',
    faction: 'red',
    leadership: 86,
    command: 90,
    attack: 84,
    defense: 88,
    mobility: 85,
    melee: 80,
  },
  cmd_avg_empire: {
    id: 'cmd_avg_empire',
    name: '帝國標準分艦隊司令',
    title: '平均型將領',
    tier: 'division',
    faction: 'red',
    leadership: 70,
    command: 70,
    attack: 70,
    defense: 70,
    mobility: 70,
    melee: 70,
  },
};

const LOGH_FORMATIONS: Record<string, FormationPreset> = {
  square_line: {
    id: 'square_line',
    name: '方陣橫隊（標準）',
    shortLabel: '方陣',
    geometryScale: { width: 1.2, length: 0.92 },
    transitionDuration: 4.5,
    modifiers: {
      speed: 1.0,
      turnRate: 1.0,
      rangedAttack: 1.1,
      meleeAttack: 1.05,
      defenseArc: { front: 1.15, flank: 0.92, rear: 0.72 },
    },
  },
  spindle: {
    id: 'spindle',
    name: '紡錘陣（高速突穿）',
    shortLabel: '紡錘',
    geometryScale: { width: 0.62, length: 1.65 },
    transitionDuration: 5.0,
    modifiers: {
      speed: 1.36,
      turnRate: 0.94,
      rangedAttack: 1.24,
      meleeAttack: 1.25,
      chargeImpact: 1.55,
      defenseArc: { front: 1.18, flank: 0.45, rear: 0.3 },
    },
  },
  crane_wing: {
    id: 'crane_wing',
    name: '鶴翼陣（包夾齊射）',
    shortLabel: '鶴翼',
    geometryScale: { width: 1.85, length: 0.65 },
    transitionDuration: 6.0,
    modifiers: {
      speed: 0.82,
      turnRate: 0.78,
      rangedAttack: 1.32,
      meleeAttack: 0.86,
      defenseArc: { front: 0.94, flank: 0.58, rear: 0.38 },
    },
  },
  circular: {
    id: 'circular',
    name: '圓陣（360°鐵壁）',
    shortLabel: '圓陣',
    geometryScale: { width: 1.08, length: 1.08 },
    transitionDuration: 5.5,
    modifiers: {
      speed: 0.48,
      turnRate: 1.25,
      rangedAttack: 0.82,
      meleeAttack: 1.35,
      chargeDefense: 1.8,
      defenseArc: { front: 1.48, flank: 1.45, rear: 1.42 },
    },
  },
  column: {
    id: 'column',
    name: '單縱陣（機動轉進）',
    shortLabel: '縱陣',
    geometryScale: { width: 0.58, length: 1.75 },
    transitionDuration: 3.5,
    modifiers: {
      speed: 1.28,
      turnRate: 1.24,
      rangedAttack: 0.78,
      meleeAttack: 0.85,
      defenseArc: { front: 0.9, flank: 0.75, rear: 0.68 },
    },
  },
  echelon: {
    id: 'echelon',
    name: '雁行陣',
    shortLabel: '雁行',
    geometryScale: { width: 1.25, length: 1.05 },
    transitionDuration: 4.5,
    modifiers: {
      speed: 1.08,
      turnRate: 1.06,
      rangedAttack: 1.12,
      meleeAttack: 1.04,
      defenseArc: { front: 1.04, flank: 1.15, rear: 0.76 },
    },
  },
};

// Ranges strictly within 10x–15x UNIT_LEN (1,200–1,800) + close brawl melee (220)
const LOGH_WEAPONS: Record<string, WeaponSpec> = {
  logh_heavy_beam: {
    id: 'logh_heavy_beam',
    name: '戰艦重型粒子主砲',
    caliberLabel: '重粒子砲',
    kind: 'plasma',
    range: UNIT_LEN * 14.5, // 1,740 (14.5x unit length)
    minRange: 0,
    reloadTime: 5.4,
    damage: 115,
    cohesionDamage: 3.2,
    shockMorale: 0.6,
    penetration: 58,
    projectileSpeed: 980,
    spreadDeg: 5.2,
    salvoCount: 5,
    splashRadius: 28,
    subsystemChance: 0.12,
    ammoDefault: -1,
  },
  logh_std_beam: {
    id: 'logh_std_beam',
    name: '標準中子光束砲群',
    caliberLabel: '中子砲',
    kind: 'plasma',
    range: UNIT_LEN * 12.2, // 1,464 (12.2x unit length)
    minRange: 0,
    reloadTime: 4.0,
    damage: 78,
    cohesionDamage: 2.2,
    shockMorale: 0.4,
    penetration: 48,
    projectileSpeed: 1050,
    spreadDeg: 4.6,
    salvoCount: 6,
    splashRadius: 18,
    subsystemChance: 0.09,
    ammoDefault: -1,
  },
  logh_cruiser_beam: {
    id: 'logh_cruiser_beam',
    name: '高速巡洋艦突擊砲',
    caliberLabel: '巡洋砲',
    kind: 'plasma',
    range: UNIT_LEN * 10.5, // 1,260 (10.5x unit length)
    minRange: 0,
    reloadTime: 3.1,
    damage: 62,
    cohesionDamage: 1.8,
    shockMorale: 0.5,
    penetration: 44,
    projectileSpeed: 1150,
    spreadDeg: 4.2,
    salvoCount: 6,
    splashRadius: 14,
    subsystemChance: 0.08,
    ammoDefault: -1,
  },
  logh_brawl_fighters: {
    id: 'logh_brawl_fighters',
    name: '近戰副砲與艦載機群（斯巴達尼恩／瓦爾基麗）',
    caliberLabel: '近戰／艦載機',
    kind: 'melee',
    range: 230, // Overlap / close-quarters brawl range
    minRange: 0,
    reloadTime: 2.5,
    damage: 175,
    cohesionDamage: 10,
    shockMorale: 3,
    penetration: 60,
    projectileSpeed: 0,
    spreadDeg: 0,
    salvoCount: 1,
    splashRadius: 0,
    subsystemChance: 0.16,
    ammoDefault: -1,
  },
  logh_carrier_wing: {
    id: 'logh_carrier_wing',
    name: '強化艦載機突擊群',
    caliberLabel: '艦載機隊',
    kind: 'melee',
    range: 270,
    minRange: 0,
    reloadTime: 2.2,
    damage: 225,
    cohesionDamage: 13,
    shockMorale: 4,
    penetration: 66,
    projectileSpeed: 0,
    spreadDeg: 0,
    salvoCount: 1,
    splashRadius: 0,
    subsystemChance: 0.2,
    ammoDefault: -1,
  },
};

function makeDivisionTemplate(opts: {
  id: string;
  label: string;
  unitClass: string;
  speed: number;
  turnRate: number;
  integrity: number;
  cohesion: number;
  armorFront: number;
  armorFlank: number;
  armorRear: number;
  defaultStance: string;
  weapons: Array<{ weaponId: string; mountArc: 'front' | 'broadside' | 'all' | 'rear' }>;
}): UnitTemplate {
  return {
    templateId: opts.id,
    classLabel: opts.label,
    unitClass: opts.unitClass,
    era: '宇宙曆 796–800 年',
    geometry: {
      baseWidth: UNIT_LEN,
      baseLength: UNIT_LEN,
      shape: 'rect',
      heightLayer: 1,
    },
    physics: {
      maxSpeed: opts.speed,
      acceleration: opts.speed * 0.65,
      turnRate: opts.turnRate,
      mass: 1000,
      lateralDrag: 2.2,
      forwardDrag: 0.7,
      dragMode: 'directional',
    },
    defaultStance: opts.defaultStance,
    stats: {
      maxIntegrity: Math.round(opts.integrity * 1.3),
      maxCohesion: Math.round(opts.cohesion * 1.45),
      defenseArcs: { front: opts.armorFront, flank: opts.armorFlank, rear: opts.armorRear },
      troopCount: 1000,
      maxTroopCount: 1000,
    },
    subsystems: [
      { id: 'bridge', label: '艦隊旗艦艦橋', maxHp: 320, affects: 'commandEfficiency' },
      { id: 'main_array', label: '主砲火力管制', maxHp: 360, affects: 'firepower' },
      { id: 'engines', label: '核融合推進群', maxHp: 340, affects: 'maxSpeed' },
    ],
    weapons: opts.weapons.map((w) => ({ ...w, ammo: -1 })),
    visionRange: UNIT_LEN * 22,
  };
}

const LOGH_TEMPLATES: Record<string, UnitTemplate> = {
  // ── Alliance 1,000-ship mixed divisions ──
  alliance_line_div: makeDivisionTemplate({
    id: 'alliance_line_div',
    label: '同盟主力戰列分艦隊（1,000 艘：戰45/巡35/驅15/空5）',
    unitClass: 'infantry',
    speed: 65,
    turnRate: 0.78,
    integrity: 1820,
    cohesion: 175,
    armorFront: 43,
    armorFlank: 31,
    armorRear: 20,
    defaultStance: 'square_line',
    weapons: [
      { weaponId: 'logh_std_beam', mountArc: 'front' },
      { weaponId: 'logh_heavy_beam', mountArc: 'front' },
      { weaponId: 'logh_brawl_fighters', mountArc: 'all' },
    ],
  }),
  alliance_heavy_div: makeDivisionTemplate({
    id: 'alliance_heavy_div',
    label: '同盟重砲旗艦分艦隊（1,000 艘：戰60/巡25/驅10/空5）',
    unitClass: 'infantry',
    speed: 58,
    turnRate: 0.68,
    integrity: 2100,
    cohesion: 190,
    armorFront: 48,
    armorFlank: 35,
    armorRear: 23,
    defaultStance: 'square_line',
    weapons: [
      { weaponId: 'logh_heavy_beam', mountArc: 'front' },
      { weaponId: 'logh_std_beam', mountArc: 'front' },
      { weaponId: 'logh_brawl_fighters', mountArc: 'all' },
    ],
  }),
  alliance_fast_div: makeDivisionTemplate({
    id: 'alliance_fast_div',
    label: '同盟高速突擊分艦隊（1,000 艘：戰20/巡45/驅30/空5）',
    unitClass: 'cavalry',
    speed: 86,
    turnRate: 0.98,
    integrity: 1620,
    cohesion: 165,
    armorFront: 38,
    armorFlank: 28,
    armorRear: 19,
    defaultStance: 'spindle',
    weapons: [
      { weaponId: 'logh_cruiser_beam', mountArc: 'front' },
      { weaponId: 'logh_std_beam', mountArc: 'front' },
      { weaponId: 'logh_brawl_fighters', mountArc: 'all' },
    ],
  }),
  alliance_carrier_div: makeDivisionTemplate({
    id: 'alliance_carrier_div',
    label: '同盟空母艦載機分艦隊（1,000 艘：戰25/巡30/驅20/空25）',
    unitClass: 'infantry',
    speed: 64,
    turnRate: 0.78,
    integrity: 1700,
    cohesion: 170,
    armorFront: 38,
    armorFlank: 29,
    armorRear: 20,
    defaultStance: 'echelon',
    weapons: [
      { weaponId: 'logh_std_beam', mountArc: 'front' },
      { weaponId: 'logh_carrier_wing', mountArc: 'all' },
    ],
  }),

  // ── Empire 1,000-ship mixed divisions ──
  empire_line_div: makeDivisionTemplate({
    id: 'empire_line_div',
    label: '帝國標準戰列分艦隊（1,000 艘：戰50/巡30/驅15/空5）',
    unitClass: 'infantry',
    speed: 60,
    turnRate: 0.68,
    integrity: 1760,
    cohesion: 165,
    armorFront: 43,
    armorFlank: 29,
    armorRear: 18,
    defaultStance: 'square_line',
    weapons: [
      { weaponId: 'logh_heavy_beam', mountArc: 'front' },
      { weaponId: 'logh_std_beam', mountArc: 'front' },
      { weaponId: 'logh_brawl_fighters', mountArc: 'all' },
    ],
  }),
  empire_heavy_div: makeDivisionTemplate({
    id: 'empire_heavy_div',
    label: '帝國旗艦重裝分艦隊（1,000 艘：戰65/巡20/驅10/空5）',
    unitClass: 'infantry',
    speed: 55,
    turnRate: 0.62,
    integrity: 2050,
    cohesion: 185,
    armorFront: 48,
    armorFlank: 33,
    armorRear: 21,
    defaultStance: 'spindle',
    weapons: [
      { weaponId: 'logh_heavy_beam', mountArc: 'front' },
      { weaponId: 'logh_std_beam', mountArc: 'front' },
      { weaponId: 'logh_brawl_fighters', mountArc: 'all' },
    ],
  }),
  empire_lancer_div: makeDivisionTemplate({
    id: 'empire_lancer_div',
    label: '帝國高速槍騎兵分艦隊（1,000 艘：戰35/巡40/驅20/空5）',
    unitClass: 'cavalry',
    speed: 85,
    turnRate: 0.92,
    integrity: 1520,
    cohesion: 160,
    armorFront: 36,
    armorFlank: 23,
    armorRear: 15,
    defaultStance: 'spindle',
    weapons: [
      { weaponId: 'logh_cruiser_beam', mountArc: 'front' },
      { weaponId: 'logh_brawl_fighters', mountArc: 'all' },
    ],
  }),
};

// World center is (3200, 2100) inside 6400 x 4200.
// Every adjacent division is spaced >= 340 logical meters apart (~2.8x unit length, >1.8x clear gap).
const LOGH_SCENARIOS: ScenarioConfig[] = [
  // ── Battle 1: Astarte (796 UC) — Retreat / Survival or Breakthrough ──
  {
    id: 'logh_01_astarte',
    name: '第一章：亞斯提星域會戰（第 2 艦隊突圍）',
    era: '宇宙曆 796 年 1 月',
    description:
      '同盟第 4、第 6 艦隊遭萊因哈特各個擊破後，楊威利接掌第 2 艦隊殘部。突破帝國左翼封鎖，護送核心殘部突圍至右下方安全躍遷宙域，或重創帝國主力！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_yang', red: 'cmd_reinhard' },
    terrain: [],
    timeLimitSec: 420,
    objectives: [
      {
        id: 'astarte_retreat',
        kind: 'escort',
        label: '突破帝國南翼封鎖，護送第 2 艦隊核心抵達東南方躍遷宙域',
        faction: 'blue',
        unitTag: 'retreat_core',
        x: 3550,
        y: 3120,
        radius: 360,
      },
      { id: 'astarte_elim', kind: 'eliminate', label: '擊潰敵方主力艦隊' },
    ],
    units: [
      // Blue: 6 divisions (6,000 ships), centered around x=1850..2520, y=1260..2940
      { id: 'b1', name: '第 2 艦隊旗艦帕特羅克洛斯分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_core', divisionName: '第 2 艦隊核心', x: 2050, y: 2100, angleDeg: 0, stanceId: 'circular', tag: 'retreat_core', commanderId: 'cmd_patrichev' },
      { id: 'b2', name: '第 2 艦隊左翼分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_core', divisionName: '第 2 艦隊核心', x: 2220, y: 1680, angleDeg: 5, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      { id: 'b3', name: '第 2 艦隊右翼分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_core', divisionName: '第 2 艦隊核心', x: 2220, y: 2520, angleDeg: -5, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      { id: 'b4', name: '機動游擊先遣分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_flank', divisionName: '側翼反擊群', x: 2420, y: 1260, angleDeg: 14, stanceId: 'spindle', commanderId: 'cmd_fischer' },
      { id: 'b5', name: '第 2 艦隊空母支援分隊', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_flank', divisionName: '側翼反擊群', x: 1820, y: 2680, angleDeg: 0, stanceId: 'echelon', commanderId: 'cmd_avg_alliance' },
      { id: 'b6', name: '殿後警戒分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_core', divisionName: '第 2 艦隊核心', x: 2500, y: 2100, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      // Red: 7 divisions (7,000 ships), centered around x=3820..4600, y=1260..2940
      { id: 'r1', name: '布倫希爾德本隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_main', divisionName: '羅嚴克拉姆本隊', x: 4160, y: 2100, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_kircheis' },
      { id: 'r2', name: '帝國右前衛分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_main', divisionName: '羅嚴克拉姆本隊', x: 3820, y: 1700, angleDeg: 175, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r3', name: '帝國左前衛分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_main', divisionName: '羅嚴克拉姆本隊', x: 3820, y: 2500, angleDeg: 185, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r4', name: '梅克林格分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_wing', divisionName: '帝國翼衛群', x: 4220, y: 1260, angleDeg: 170, stanceId: 'crane_wing', commanderId: 'cmd_mecklinger' },
      { id: 'r5', name: '法倫海特突擊分隊', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_wing', divisionName: '帝國翼衛群', x: 4220, y: 2940, angleDeg: 190, stanceId: 'spindle', commanderId: 'cmd_fahrenheit' },
      { id: 'r6', name: '帝國第 6 分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_main', divisionName: '羅嚴克拉姆本隊', x: 4580, y: 1840, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r7', name: '帝國第 7 分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_main', divisionName: '羅嚴克拉姆本隊', x: 4580, y: 2360, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
    ],
  },

  // ── Battle 2: Amritsar Rearguard (796 UC Oct) — Hold the Retreat Corridor ──
  {
    id: 'logh_02_amritsar',
    name: '第二章：亞姆立札星域會戰（第 13 艦隊殿後）',
    era: '宇宙曆 796 年 10 月',
    description:
      '同盟遠征軍陷入絕境，楊威利率第 13 艦隊與伍蘭夫、波羅汀殘部殿後。面對吉爾菲艾斯與畢典菲爾特黑色槍騎兵的猛攻，死守中央撤退航道 45 秒即可掩護主力撤回伊謝爾倫！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_yang', red: 'cmd_kircheis' },
    terrain: [
      { id: 'amr_nebula_n', kind: 'nebula', x: 3200, y: 1120, rx: 360, ry: 260 },
      { id: 'amr_nebula_s', kind: 'nebula', x: 3200, y: 3080, rx: 360, ry: 260 },
    ],
    timeLimitSec: 420,
    objectives: [
      {
        id: 'amr_hold',
        kind: 'hold_point',
        label: '進駐並死守亞姆立札中央撤退航道咽喉（55 秒）',
        faction: 'blue',
        x: 3150,
        y: 2100,
        radius: 360,
        holdSec: 55,
      },
      { id: 'amr_elim', kind: 'eliminate', label: '擊退帝國追擊艦隊' },
    ],
    units: [
      // Blue: 6 divisions, wide spacing >= 360
      { id: 'b1', name: '休伯利安旗艦分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_13', divisionName: '第 13 艦隊本隊', x: 1860, y: 2100, angleDeg: 0, stanceId: 'circular', commanderId: 'cmd_murai' },
      { id: 'b2', name: '費雪機動分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_13', divisionName: '第 13 艦隊本隊', x: 2060, y: 1680, angleDeg: 6, stanceId: 'crane_wing', commanderId: 'cmd_fischer' },
      { id: 'b3', name: '阿典納瓦反擊分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_13', divisionName: '第 13 艦隊本隊', x: 2060, y: 2520, angleDeg: -6, stanceId: 'echelon', commanderId: 'cmd_attenborough' },
      { id: 'b4', name: '伍蘭夫第 10 艦隊精銳', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_guard', divisionName: '殿後援軍', x: 2320, y: 1280, angleDeg: 12, stanceId: 'spindle', commanderId: 'cmd_ulanhu' },
      { id: 'b5', name: '波羅汀第 12 艦隊精銳', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_guard', divisionName: '殿後援軍', x: 2320, y: 2920, angleDeg: -12, stanceId: 'square_line', commanderId: 'cmd_borodin' },
      { id: 'b6', name: '空母艦載機掩護群', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_13', divisionName: '第 13 艦隊本隊', x: 1460, y: 2100, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      // Red: 7 divisions
      { id: 'r1', name: '巴巴羅薩旗艦分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_kir', divisionName: '吉爾菲艾斯主力', x: 4520, y: 2100, angleDeg: 180, stanceId: 'crane_wing', commanderId: 'cmd_avg_empire' },
      { id: 'r2', name: '黑色槍騎兵・先鋒縱隊', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_black', divisionName: '黑色槍騎兵', x: 4080, y: 1860, angleDeg: 175, stanceId: 'spindle', commanderId: 'cmd_bittenfeld' },
      { id: 'r3', name: '黑色槍騎兵・次鋒縱隊', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_black', divisionName: '黑色槍騎兵', x: 4080, y: 2340, angleDeg: 185, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r4', name: '帝國右翼壓迫分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_kir', divisionName: '吉爾菲艾斯主力', x: 4460, y: 1440, angleDeg: 170, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r5', name: '帝國左翼壓迫分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_kir', divisionName: '吉爾菲艾斯主力', x: 4460, y: 2760, angleDeg: 190, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r6', name: '帝國追擊分隊 A', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_kir', divisionName: '吉爾菲艾斯主力', x: 4920, y: 1820, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r7', name: '帝國追擊分隊 B', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_kir', divisionName: '吉爾菲艾斯主力', x: 4920, y: 2380, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
    ],
  },

  // ── Battle 3: Rentemario (799 UC) — Bewcock's Last Stand vs Twin Pillars ──
  {
    id: 'logh_03_rentemario',
    name: '第三章：蘭提馬里歐星域會戰（老將比克古決死防線）',
    era: '宇宙曆 799 年 2 月',
    description:
      '帝國「諸神黃昏」作戰直逼首都海尼森，老將比克古率同盟最後正規軍迎戰羅嚴塔爾主力，米達麥亞疾風之狼將於 70 秒自側翼突入！擊破敵前鋒旗艦或撐住戰線以保存戰果。',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_bewcock', red: 'cmd_reuenthal' },
    terrain: [],
    timeLimitSec: 450,
    objectives: [
      { id: 'rent_flag', kind: 'destroy_flagship', label: '擊破帝國前鋒總旗艦「托里斯丹」' },
      { id: 'rent_elim', kind: 'eliminate', label: '擊潰敵方主力艦隊' },
    ],
    reinforcements: [
      {
        timeSec: 70,
        faction: 'red',
        label: '「疾風之狼」米達麥亞先遣艦隊自北翼高速突入！',
        units: [
          { id: 'r_wolf_1', name: '人狼旗艦高速分隊', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_wolf', divisionName: '疾風之狼', x: 4500, y: 980, angleDeg: 145, stanceId: 'spindle', commanderId: 'cmd_mittermeier' },
        ],
      },
    ],
    units: [
      { id: 'b1', name: '里歐・格蘭德總旗艦分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_bew', divisionName: '比克古本隊', x: 1860, y: 2100, angleDeg: 0, stanceId: 'crane_wing', commanderId: 'cmd_avg_alliance' },
      { id: 'b2', name: '同盟第 14 艦隊左翼', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_bew', divisionName: '比克古本隊', x: 2080, y: 1640, angleDeg: 8, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      { id: 'b3', name: '同盟第 15 艦隊右翼', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_bew', divisionName: '比克古本隊', x: 2080, y: 2560, angleDeg: -8, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      { id: 'b4', name: '同盟預備突擊分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_res', divisionName: '同盟預備群', x: 1580, y: 1320, angleDeg: 10, stanceId: 'echelon', commanderId: 'cmd_nguyen' },
      { id: 'b5', name: '同盟空母打擊分隊', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_res', divisionName: '同盟預備群', x: 1580, y: 2880, angleDeg: -10, stanceId: 'echelon', commanderId: 'cmd_avg_alliance' },
      { id: 'b6', name: '同盟中央重砲支援分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_bew', divisionName: '比克古本隊', x: 1440, y: 2100, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      { id: 'r1', name: '托里斯丹總旗艦分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_reu', divisionName: '羅嚴塔爾主力', x: 4540, y: 2100, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r2', name: '帝國右翼壓制分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_reu', divisionName: '羅嚴塔爾主力', x: 4320, y: 1640, angleDeg: 175, stanceId: 'crane_wing', commanderId: 'cmd_avg_empire' },
      { id: 'r3', name: '帝國左翼壓制分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_reu', divisionName: '羅嚴塔爾主力', x: 4320, y: 2560, angleDeg: 185, stanceId: 'crane_wing', commanderId: 'cmd_avg_empire' },
      { id: 'r4', name: '帝國中央突穿分隊', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_reu', divisionName: '羅嚴塔爾主力', x: 4120, y: 2100, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_fahrenheit' },
      { id: 'r5', name: '帝國後衛砲擊分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_reu', divisionName: '羅嚴塔爾主力', x: 4960, y: 1820, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r6', name: '帝國後衛援護分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_reu', divisionName: '羅嚴塔爾主力', x: 4960, y: 2380, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
    ],
  },

  // ── Battle 4: Vermilion (799 UC Apr) — Raid on Brünhild! ──
  {
    id: 'logh_04_vermilion',
    name: '第四章：巴米利恩星域會戰（突擊布倫希爾德）',
    era: '宇宙曆 799 年 4 月',
    description:
      '同盟命懸一線的世紀對決！楊威利展開多層包圍直指萊因哈特座艦「布倫希爾德」。鐵壁繆拉援軍將於 65 秒躍遷護駕，趁防線合攏前擊破敵軍總旗艦即可一舉扭轉宇宙歷史！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_yang', red: 'cmd_reinhard' },
    terrain: [
      { id: 'verm_corona', kind: 'nebula', x: 3200, y: 1320, rx: 320, ry: 220 },
    ],
    timeLimitSec: 480,
    objectives: [
      { id: 'verm_flagship', kind: 'destroy_flagship', label: '突擊並擊破帝國總旗艦「布倫希爾德」' },
    ],
    reinforcements: [
      {
        timeSec: 65,
        faction: 'red',
        label: '「鐵壁」繆拉艦隊緊急躍遷馳援布倫希爾德！',
        units: [
          { id: 'r_muller_1', name: '呂貝克鐵壁分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_muller', divisionName: '繆拉援軍', x: 5100, y: 2850, angleDeg: 160, stanceId: 'circular', commanderId: 'cmd_muller' },
        ],
      },
    ],
    units: [
      // Blue: 6 divisions (wide clear spacing >= 360)
      { id: 'b1', name: '休伯利安總旗艦本隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_yang', divisionName: '楊艦隊中央', x: 1780, y: 2100, angleDeg: 0, stanceId: 'crane_wing', commanderId: 'cmd_murai' },
      { id: 'b2', name: '費雪北翼包圍分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_yang', divisionName: '楊艦隊中央', x: 2040, y: 1460, angleDeg: 14, stanceId: 'echelon', commanderId: 'cmd_fischer' },
      { id: 'b3', name: '阿典納瓦突擊分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_assault', divisionName: '斬首突擊隊', x: 2240, y: 2680, angleDeg: -16, stanceId: 'spindle', commanderId: 'cmd_attenborough' },
      { id: 'b4', name: '先寇布近戰艦載機分隊', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_assault', divisionName: '斬首突擊隊', x: 2160, y: 2280, angleDeg: -8, stanceId: 'spindle', commanderId: 'cmd_schoenkopf' },
      { id: 'b5', name: '阮文紹猛攻分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_assault', divisionName: '斬首突擊隊', x: 2260, y: 1860, angleDeg: 8, stanceId: 'spindle', commanderId: 'cmd_nguyen' },
      { id: 'b6', name: '帕特里契夫援護分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_yang', divisionName: '楊艦隊中央', x: 1380, y: 1840, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_patrichev' },
      // Red: 6 divisions + Muller reinforcement
      { id: 'r1', name: '布倫希爾德總旗艦分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_br', divisionName: '羅嚴克拉姆本隊', x: 4560, y: 2100, angleDeg: 180, stanceId: 'circular', commanderId: 'cmd_avg_empire' },
      { id: 'r2', name: '帝國近衛前排 A', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_br', divisionName: '羅嚴克拉姆本隊', x: 4160, y: 1800, angleDeg: 175, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r3', name: '帝國近衛前排 B', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_br', divisionName: '羅嚴克拉姆本隊', x: 4160, y: 2400, angleDeg: 185, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r4', name: '帝國側翼警戒分隊（北）', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_guard', divisionName: '側翼護衛', x: 4540, y: 1380, angleDeg: 170, stanceId: 'echelon', commanderId: 'cmd_mecklinger' },
      { id: 'r5', name: '帝國側翼警戒分隊（南）', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_guard', divisionName: '側翼護衛', x: 4540, y: 2820, angleDeg: 190, stanceId: 'spindle', commanderId: 'cmd_fahrenheit' },
      { id: 'r6', name: '帝國親衛預備分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_br', divisionName: '羅嚴克拉姆本隊', x: 4980, y: 2100, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
    ],
  },

  // ── Battle 5: Battle of the Corridor (800 UC) — Hold the Iserlohn Corridor ──
  {
    id: 'logh_05_corridor',
    name: '第五章：伊謝爾倫迴廊會戰（以寡擊眾的最終防線）',
    era: '宇宙曆 800 年 4 月',
    description:
      '皇帝萊因哈特親征伊謝爾倫迴廊！善用狹窄迴廊兩側障礙地形形成局部優勢，頂住黑色槍騎兵與帝國精銳的猛烈波狀攻勢，死守迴廊門戶 50 秒或擊破敵總旗艦！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_yang', red: 'cmd_reinhard' },
    terrain: [
      { id: 'corr_wall_n1', kind: 'asteroid', x: 2950, y: 1120, rx: 320, ry: 260 },
      { id: 'corr_wall_n2', kind: 'asteroid', x: 3650, y: 1120, rx: 320, ry: 260 },
      { id: 'corr_wall_s1', kind: 'asteroid', x: 2950, y: 3080, rx: 320, ry: 260 },
      { id: 'corr_wall_s2', kind: 'asteroid', x: 3650, y: 3080, rx: 320, ry: 260 },
    ],
    timeLimitSec: 480,
    objectives: [
      {
        id: 'corr_hold',
        kind: 'hold_point',
        label: '搶佔並死守伊謝爾倫迴廊中央咽喉（60 秒）',
        faction: 'blue',
        x: 3180,
        y: 2100,
        radius: 340,
        holdSec: 60,
      },
      { id: 'corr_flag', kind: 'destroy_flagship', label: '擊破帝國進攻旗艦迫使停戰' },
    ],
    reinforcements: [
      {
        timeSec: 75,
        faction: 'red',
        label: '畢典菲爾特黑色槍騎兵突入迴廊！',
        units: [
          { id: 'r_corr_b1', name: '國王密使號突擊分隊', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_corr_lancer', divisionName: '黑色槍騎兵', x: 5250, y: 2100, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_bittenfeld' },
        ],
      },
    ],
    units: [
      // Blue: 6 divisions holding the narrow bottleneck with clear spacing
      { id: 'b1', name: '尤里西斯總旗艦本隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_corr', divisionName: '伊謝爾倫革命軍', x: 1840, y: 2100, angleDeg: 0, stanceId: 'circular', commanderId: 'cmd_murai' },
      { id: 'b2', name: '費雪北翼火網分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_corr', divisionName: '伊謝爾倫革命軍', x: 2160, y: 1680, angleDeg: 8, stanceId: 'crane_wing', commanderId: 'cmd_fischer' },
      { id: 'b3', name: '阿典納瓦南翼火網分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_corr', divisionName: '伊謝爾倫革命軍', x: 2160, y: 2520, angleDeg: -8, stanceId: 'crane_wing', commanderId: 'cmd_attenborough' },
      { id: 'b4', name: '先寇布近戰奇襲分隊', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_shock', divisionName: '迴廊伏兵群', x: 2300, y: 2100, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_schoenkopf' },
      { id: 'b5', name: '帕特里契夫重砲分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_corr', divisionName: '伊謝爾倫革命軍', x: 1460, y: 1760, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_patrichev' },
      { id: 'b6', name: '同盟高速遊擊分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_shock', divisionName: '迴廊伏兵群', x: 1460, y: 2440, angleDeg: 0, stanceId: 'echelon', commanderId: 'cmd_avg_alliance' },
      // Red: 7 divisions + Bittenfeld reinforcement
      { id: 'r1', name: '帝國先鋒總旗艦分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_van', divisionName: '帝國遠征前衛', x: 4460, y: 2100, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_fahrenheit' },
      { id: 'r2', name: '帝國突破縱隊 A', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_van', divisionName: '帝國遠征前衛', x: 4080, y: 1780, angleDeg: 175, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r3', name: '帝國突破縱隊 B', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_van', divisionName: '帝國遠征前衛', x: 4080, y: 2420, angleDeg: 185, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r4', name: '米達麥亞高速前衛', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_van', divisionName: '帝國遠征前衛', x: 4460, y: 1460, angleDeg: 172, stanceId: 'spindle', commanderId: 'cmd_mittermeier' },
      { id: 'r5', name: '繆拉鐵壁援護分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_back', divisionName: '帝國後陣', x: 4860, y: 2560, angleDeg: 180, stanceId: 'circular', commanderId: 'cmd_muller' },
      { id: 'r6', name: '帝國第 6 縱隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_back', divisionName: '帝國後陣', x: 4860, y: 1780, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r7', name: '帝國第 7 縱隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_back', divisionName: '帝國後陣', x: 5220, y: 2100, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
    ],
  },

  // ── Battle 6: 7th Battle of Iserlohn (796 UC) — Yang's 13th Fleet Capture ──
  {
    id: 'logh_06_iserlohn7',
    name: '第六戰：第七次伊謝爾倫要塞攻略戰（以少勝多奇襲）',
    era: '宇宙曆 796 年 5 月',
    description:
      '新編成第 13 艦隊出陣！先寇布薔薇騎士團已潛入要塞內部，楊威利正面誘出駐留艦隊並直取敵指揮旗艦，一舉奪下「難攻不落」伊謝爾倫要塞！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_yang', red: 'cmd_avg_empire' },
    terrain: [
      { id: 'is7_fort', kind: 'asteroid', x: 4650, y: 2100, rx: 320, ry: 320 },
    ],
    timeLimitSec: 420,
    objectives: [
      { id: 'is7_flag', kind: 'destroy_flagship', label: '擊破伊謝爾倫駐留艦隊總旗艦' },
      { id: 'is7_elim', kind: 'eliminate', label: '擊潰駐留艦隊主力' },
    ],
    units: [
      { id: 'b1', name: '休伯利安旗艦分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_13th', divisionName: '第 13 艦隊主力', x: 1860, y: 2100, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_fischer' },
      { id: 'b2', name: '阿典納瓦突擊分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_13th', divisionName: '第 13 艦隊主力', x: 2220, y: 1700, angleDeg: 8, stanceId: 'spindle', commanderId: 'cmd_attenborough' },
      { id: 'b3', name: '先寇布強襲登艦分隊', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_13th', divisionName: '第 13 艦隊主力', x: 2220, y: 2500, angleDeg: -8, stanceId: 'spindle', commanderId: 'cmd_schoenkopf' },
      { id: 'b4', name: '帕特里契夫掩護分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_13th', divisionName: '第 13 艦隊主力', x: 1460, y: 1760, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_patrichev' },
      { id: 'b5', name: '姆萊參謀支援分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_13th', divisionName: '第 13 艦隊主力', x: 1460, y: 2440, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_murai' },
      { id: 'r1', name: '駐留艦隊總旗艦分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_gar', divisionName: '要塞駐留艦隊', x: 4320, y: 2100, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r2', name: '駐留艦隊北衛分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_gar', divisionName: '要塞駐留艦隊', x: 3940, y: 1700, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r3', name: '駐留艦隊南衛分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_gar', divisionName: '要塞駐留艦隊', x: 3940, y: 2500, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r4', name: '要塞外圍警戒分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_gar', divisionName: '要塞駐留艦隊', x: 4700, y: 1720, angleDeg: 180, stanceId: 'circular', commanderId: 'cmd_avg_empire' },
      { id: 'r5', name: '要塞外圍哨戒分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_gar', divisionName: '要塞駐留艦隊', x: 4700, y: 2480, angleDeg: 180, stanceId: 'circular', commanderId: 'cmd_avg_empire' },
    ],
  },

  // ── Battle 7: 8th Battle of Iserlohn (798 UC) — Fortress vs Fortress ──
  {
    id: 'logh_07_iserlohn8',
    name: '第七戰：第八次伊謝爾倫攻防戰（要塞對要塞）',
    era: '宇宙曆 798 年 4 月',
    description:
      '帝國軍驅動禿鷹之城要塞強襲伊謝爾倫！在楊威利主力趕回前，由要塞守軍與援軍合力死守中央防線 45 秒，或重創帝國攻城總旗艦！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_yang', red: 'cmd_muller' },
    terrain: [
      { id: 'is8_shield', kind: 'nebula', x: 2450, y: 2100, rx: 340, ry: 340 },
    ],
    timeLimitSec: 450,
    objectives: [
      { id: 'is8_hold', kind: 'hold_point', label: '爭奪並死守伊謝爾倫中央防線（55 秒）', faction: 'blue', x: 3220, y: 2100, radius: 360, holdSec: 55 },
      { id: 'is8_flag', kind: 'destroy_flagship', label: '擊破禿鷹之城進攻艦隊旗艦' },
    ],
    units: [
      { id: 'b1', name: '休伯利安援軍本隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_is8', divisionName: '伊謝爾倫守軍', x: 2050, y: 2100, angleDeg: 0, stanceId: 'circular', commanderId: 'cmd_fischer' },
      { id: 'b2', name: '阿典納瓦側翼迎擊分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_is8', divisionName: '伊謝爾倫守軍', x: 2420, y: 1680, angleDeg: 5, stanceId: 'crane_wing', commanderId: 'cmd_attenborough' },
      { id: 'b3', name: '先寇布要塞迎擊分隊', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_is8', divisionName: '伊謝爾倫守軍', x: 2420, y: 2520, angleDeg: -5, stanceId: 'crane_wing', commanderId: 'cmd_schoenkopf' },
      { id: 'b4', name: '阮文紹反擊突擊隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_is8_wing', divisionName: '反擊游擊群', x: 1650, y: 1740, angleDeg: 0, stanceId: 'spindle', commanderId: 'cmd_nguyen' },
      { id: 'b5', name: '帕特里契夫重砲陣列', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_is8', divisionName: '伊謝爾倫守軍', x: 1650, y: 2460, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_patrichev' },
      { id: 'b6', name: '同盟防禦警戒分隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_is8_wing', divisionName: '反擊游擊群', x: 2740, y: 2100, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_murai' },
      { id: 'r1', name: '禿鷹之城進攻總旗艦', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_is8', divisionName: '要塞強襲軍', x: 4380, y: 2100, angleDeg: 180, stanceId: 'circular', commanderId: 'cmd_muller' },
      { id: 'r2', name: '帝國攻城右前衛', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_is8', divisionName: '要塞強襲軍', x: 4000, y: 1700, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r3', name: '帝國攻城左前衛', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_is8', divisionName: '要塞強襲軍', x: 4000, y: 2500, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r4', name: '帝國強襲突穿分隊 A', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_is8', divisionName: '要塞強襲軍', x: 4760, y: 1700, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r5', name: '帝國強襲突穿分隊 B', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_is8', divisionName: '要塞強襲軍', x: 4760, y: 2500, angleDeg: 180, stanceId: 'spindle', commanderId: 'cmd_avg_empire' },
      { id: 'r6', name: '帝國砲擊支援分隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_is8', divisionName: '要塞強襲軍', x: 4760, y: 2100, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
    ],
  },

  // ── Battle 8: Battle of Marr-Adetta (800 UC) — Bewcock's Last Stand ──
  {
    id: 'logh_08_marr_adetta',
    name: '第八戰：馬爾・亞迪特星域會戰（老將最後的尊嚴）',
    era: '宇宙曆 800 年 1 月',
    description:
      '老將比克古率領同盟最後正規軍在恆星邊緣決死迎戰萊因哈特親征軍！在太陽風暴干擾下死守榮耀防線 50 秒或以精銳反擊重創帝國主力！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_bewcock', red: 'cmd_reinhard' },
    terrain: [
      { id: 'ma_star_flare', kind: 'nebula', x: 3200, y: 1200, rx: 420, ry: 260 },
      { id: 'ma_star_flare2', kind: 'nebula', x: 3200, y: 3000, rx: 420, ry: 260 },
    ],
    timeLimitSec: 450,
    objectives: [
      { id: 'ma_hold', kind: 'hold_point', label: '爭奪並死守馬爾・亞迪特中央防線（60 秒）', faction: 'blue', x: 3220, y: 2100, radius: 360, holdSec: 60 },
      { id: 'ma_flag', kind: 'destroy_flagship', label: '反擊擊破帝國前鋒旗艦' },
    ],
    units: [
      { id: 'b1', name: '里歐・格蘭德總旗艦', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_ma', divisionName: '同盟最後艦隊', x: 2150, y: 2100, angleDeg: 0, stanceId: 'circular', commanderId: 'cmd_bewcock' },
      { id: 'b2', name: '同盟第 1 榮耀分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_ma', divisionName: '同盟最後艦隊', x: 2520, y: 1700, angleDeg: 6, stanceId: 'crane_wing', commanderId: 'cmd_borodin' },
      { id: 'b3', name: '同盟第 2 榮耀分隊', faction: 'blue', templateId: 'alliance_heavy_div', divisionId: 'b_ma', divisionName: '同盟最後艦隊', x: 2520, y: 2500, angleDeg: -6, stanceId: 'crane_wing', commanderId: 'cmd_ulanhu' },
      { id: 'b4', name: '同盟空母決死支援隊', faction: 'blue', templateId: 'alliance_carrier_div', divisionId: 'b_ma', divisionName: '同盟最後艦隊', x: 1750, y: 1740, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      { id: 'b5', name: '同盟機動突擊分隊', faction: 'blue', templateId: 'alliance_fast_div', divisionId: 'b_ma', divisionName: '同盟最後艦隊', x: 1750, y: 2460, angleDeg: 0, stanceId: 'spindle', commanderId: 'cmd_avg_alliance' },
      { id: 'b6', name: '比克古直屬衛隊', faction: 'blue', templateId: 'alliance_line_div', divisionId: 'b_ma', divisionName: '同盟最後艦隊', x: 2580, y: 2100, angleDeg: 0, stanceId: 'square_line', commanderId: 'cmd_avg_alliance' },
      { id: 'r1', name: '布倫希爾德親征本隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_ma', divisionName: '皇帝親征軍', x: 4460, y: 2100, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_reinhard' },
      { id: 'r2', name: '米達麥亞疾風先鋒', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_ma', divisionName: '皇帝親征軍', x: 4060, y: 1680, angleDeg: 175, stanceId: 'spindle', commanderId: 'cmd_mittermeier' },
      { id: 'r3', name: '法倫海特強襲先鋒', faction: 'red', templateId: 'empire_lancer_div', divisionId: 'r_ma', divisionName: '皇帝親征軍', x: 4060, y: 2520, angleDeg: 185, stanceId: 'spindle', commanderId: 'cmd_fahrenheit' },
      { id: 'r4', name: '帝國中央戰列 A', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_ma', divisionName: '皇帝親征軍', x: 4060, y: 2100, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_avg_empire' },
      { id: 'r5', name: '繆拉鐵壁重裝隊', faction: 'red', templateId: 'empire_heavy_div', divisionId: 'r_ma', divisionName: '皇帝親征軍', x: 4840, y: 1700, angleDeg: 180, stanceId: 'circular', commanderId: 'cmd_muller' },
      { id: 'r6', name: '梅克林格援護分隊', faction: 'red', templateId: 'empire_line_div', divisionId: 'r_ma', divisionName: '皇帝親征軍', x: 4840, y: 2500, angleDeg: 180, stanceId: 'square_line', commanderId: 'cmd_mecklinger' },
    ],
  },
];

export function buildLoghAlliancePack(): DataPack {
  const base = cloneDataPack(getDataPack('land'));
  base.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  base.rules = {
    ...base.rules,
    domain: 'land',
    title: '銀河英雄傳說：自由行星同盟軍戰役集',
    subtitle: '宇宙曆 796–800 年 · 1,000 艘分艦隊陣列戰 · 雙層將領與指數命中衰減',
    worldWidth: 6400,
    worldHeight: 4200,
    unitSpeedUnit: 'km/s',
    distanceUnit: 'ls',
    distanceScale: 1 / 1000,
    divisionSpacing: 340,
    defaultZoomMeters: 3600,
    minZoomMeters: 1000,
    maxZoomMeters: 6200,
    // High resilience to prevent premature rout
    cohesionRouteThreshold: 14,
    disorderedAttackMult: 0.68,
    disorderedDefenseMult: 0.72,
    flankDamageMult: 1.52,
    rearDamageMult: 1.92,
    engageRangeRatio: 0.68,
    exponentialHitFalloff: 1.75,
    overlapBrawlEnabled: true,
    timePaceScale: 0.62,
    speedPresets: [0.5, 1, 2, 4],
    defaultVisionRange: UNIT_LEN * 22,
    camera: {
      follow: 1450,
      highlight: 1650,
      track: 1550,
      focus: 1350,
    },
    labels: {
      ...base.rules.labels,
      unitTab: '分艦隊',
      penetrate: '光束貫穿',
      ricochet: '裝甲偏折',
      destroyed: '分艦隊覆沒',
      disordered: '變陣混亂',
      flankHit: '側背受創',
    },
  };

  base.formations = LOGH_FORMATIONS;
  base.weapons = LOGH_WEAPONS;
  base.templates = LOGH_TEMPLATES;
  base.scenarios = LOGH_SCENARIOS;
  base.commanders = LOGH_COMMANDERS;

  base.termPacks = {
    logh_alliance: {
      id: 'logh_alliance',
      name: '銀河英雄傳說・自由行星同盟軍',
      domains: { land: '星海會戰（銀英傳）' },
      factions: {
        blue: '自由行星同盟軍',
        red: '銀河帝國軍',
      },
      ui: {
        battleTitle: '銀河英雄傳說：同盟軍戰役',
      },
    },
  };

  const symphonicBgmSlots = [
    ['menu', '主選單'],
    ['deploy', '佈陣待機'],
    ['battle', '常態交戰'],
    ['climax', '決戰高潮'],
    ['victory', '戰役勝利'],
    ['defeat', '戰役敗北'],
  ] as const;

  const loghSprites: Record<string, string> = {
    alliance_line_div: '同盟主力戰列分艦隊精靈圖',
    alliance_heavy_div: '同盟重砲旗艦分艦隊精靈圖',
    alliance_fast_div: '同盟高速突擊分艦隊精靈圖',
    alliance_carrier_div: '同盟空母艦載機分艦隊精靈圖',
    empire_line_div: '帝國標準戰列分艦隊精靈圖',
    empire_heavy_div: '帝國旗艦重裝分艦隊精靈圖',
    empire_lancer_div: '帝國高速槍騎兵分艦隊精靈圖',
  };

  base.assets = {
    builtin_bg_logh_tactical: {
      id: 'builtin_bg_logh_tactical',
      kind: 'background',
      uri: './assets/builtin/backgrounds/logh_tactical_bg.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說・戰場底圖',
    },
    builtin_map_logh: {
      id: 'builtin_map_logh',
      kind: 'background',
      uri: './assets/builtin/backgrounds/logh_strategic_map.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說・戰略輿圖',
    },
    builtin_cutin_logh: {
      id: 'builtin_cutin_logh',
      kind: 'background',
      uri: './assets/builtin/backgrounds/logh_cutin.png',
      mimeType: 'image/png',
      source: 'pack',
      label: '銀河英雄傳說・會戰 Cut-in',
    },
  };

  for (const [tplId, label] of Object.entries(loghSprites)) {
    const assetId = `unit_${tplId}`;
    base.assets[assetId] = {
      id: assetId,
      kind: 'sprite',
      uri: `./assets/builtin/sprites/logh_${tplId}.png`,
      mimeType: 'image/png',
      source: 'pack',
      label,
    };
  }

  const bgmMap: Record<string, string> = {};
  for (const [slot, slotLabel] of symphonicBgmSlots) {
    const aid = `builtin_bgm_symphonic_space_${slot}`;
    base.assets[aid] = {
      id: aid,
      kind: 'bgm',
      uri: `./assets/builtin/bgm/symphonic_space_${slot}.mp3`,
      mimeType: 'audio/mpeg',
      source: 'pack',
      label: `古典交響・星海史詩・${slotLabel}`,
    };
    bgmMap[slot] = aid;
  }

  base.presentation = {
    skin: 'space-opera',
    termPackId: 'logh_alliance',
    bgmProfile: 'symphonic_space',
    backgrounds: {
      default: 'builtin_bg_logh_tactical',
    },
    bgm: bgmMap,
  };

  let allyIdx = 0;
  let empIdx = 0;
  const boundCommanders: Record<string, CommanderSpec> = {};
  for (const [cid, spec] of Object.entries(LOGH_COMMANDERS)) {
    const fileName =
      spec.faction === 'blue'
        ? `logh_alliance_${String((allyIdx++ % 11) + 1).padStart(2, '0')}.png`
        : `logh_empire_${String((empIdx++ % 9) + 1).padStart(2, '0')}.png`;
    const assetId = `portrait_${cid}`;
    base.assets[assetId] = {
      id: assetId,
      kind: 'sprite',
      uri: `./assets/builtin/portraits/${fileName}`,
      mimeType: 'image/png',
      source: 'pack',
      label: `${spec.name} 頭像`,
    };
    boundCommanders[cid] = { ...spec, portraitAssetId: assetId };
  }
  base.commanders = boundCommanders;

  base.campaigns = [
    {
      id: 'logh_alliance_campaign',
      title: '自由行星同盟軍戰役史（宇宙曆 796–800 · 8 場完整版）',
      subtitle: '亞斯提 → 第7次伊謝爾倫 → 亞姆立札 → 第8次伊謝爾倫 → 蘭提馬里歐 → 巴米利恩 → 馬爾・亞迪特 → 伊謝爾倫迴廊',
      description:
        '以 1,000 艘混編分艦隊為單位、嚴格 10–15 倍單位長度交戰距離、指數級命中衰減與貼身亂戰機制重現銀河英雄傳說同盟軍八大經典戰役。',
      chapters: [
        {
          id: 'ch1_astarte',
          title: '第一章：亞斯提星域會戰',
          scenarioId: 'logh_01_astarte',
          briefing: '第 4、6 艦隊敗退，由楊威利接掌第 2 艦隊殘部。保全核心撤離至躍遷點或反擊敵軍！',
          debriefWin: '楊威利奇蹟般化解萊因哈特的攻勢，保住了同盟軍的火種！',
          debriefLose: '第 2 艦隊遭帝國軍合圍殲滅，同盟軍元氣重創。',
          seed: 79601,
        },
        {
          id: 'ch2_iserlohn7',
          title: '第二章：第七次伊謝爾倫要塞攻略戰',
          scenarioId: 'logh_06_iserlohn7',
          unlockAfter: ['ch1_astarte'],
          briefing: '新編成第 13 艦隊以少勝多奇襲要塞駐留艦隊，直取敵指揮旗艦奪取難攻不落要塞！',
          debriefWin: '不流血奇蹟！第 13 艦隊成功奪下伊謝爾倫要塞！',
          debriefLose: '奇襲未能奏效，第 13 艦隊被迫撤回補給線。',
          seed: 79605,
        },
        {
          id: 'ch3_amritsar',
          title: '第三章：亞姆立札星域會戰（殿後掩護）',
          scenarioId: 'logh_02_amritsar',
          unlockAfter: ['ch2_iserlohn7'],
          briefing: '遠征軍大敗撤退，死守中央撤退航道 45 秒以抵擋吉爾菲艾斯與黑色槍騎兵的猛攻！',
          debriefWin: '第 13 艦隊成功掩護同盟主力撤回伊謝爾倫，楊威利聲望響徹銀河！',
          debriefLose: '殿後防線遭到突破，同盟撤退軍團蒙受重大打擊。',
          seed: 79610,
        },
        {
          id: 'ch4_iserlohn8',
          title: '第四章：第八次伊謝爾倫攻防戰（要塞對要塞）',
          scenarioId: 'logh_07_iserlohn8',
          unlockAfter: ['ch3_amritsar'],
          briefing: '帝國軍驅動禿鷹之城要塞強襲！死守伊謝爾倫防線 45 秒或擊破攻城艦隊旗艦！',
          debriefWin: '禿鷹之城遭到重創瓦解，伊謝爾倫要塞屹立不搖！',
          debriefLose: '要塞外圍防線失守，同盟被迫退入深空。',
          seed: 79804,
        },
        {
          id: 'ch5_rentemario',
          title: '第五章：蘭提馬里歐星域會戰',
          scenarioId: 'logh_03_rentemario',
          unlockAfter: ['ch4_iserlohn8'],
          briefing: '比克古率最後正規軍迎擊羅嚴塔爾主力，提防 70 秒後米達麥亞疾風之狼的側翼突襲！',
          debriefWin: '老將比克古力挫帝國雙璧前鋒，為海尼森爭取了寶貴時間！',
          debriefLose: '在帝國雙璧前後夾擊下防線瓦解，首都門戶洞開。',
          seed: 79902,
        },
        {
          id: 'ch6_vermilion',
          title: '第六章：巴米利恩星域會戰（突擊布倫希爾德）',
          scenarioId: 'logh_04_vermilion',
          unlockAfter: ['ch5_rentemario'],
          briefing: '趁鐵壁繆拉援軍尚未完全合攏，集中高速與近戰分隊突擊萊因哈特總旗艦「布倫希爾德」！',
          debriefWin: '休伯利安主砲直指布倫希爾德！同盟軍贏得奇蹟般的戰術大勝！',
          debriefLose: '布倫希爾德在鐵壁繆拉護衛下穩住陣腳，同盟軍無力再戰。',
          seed: 79904,
        },
        {
          id: 'ch7_marr_adetta',
          title: '第七章：馬爾・亞迪特星域會戰（老將的尊嚴）',
          scenarioId: 'logh_08_marr_adetta',
          unlockAfter: ['ch6_vermilion'],
          briefing: '比克古率同盟最後正規軍在恆星邊緣迎戰皇帝親征主力，死守榮耀防線 50 秒！',
          debriefWin: '老將比克古以不屈意志重創帝國先鋒，為民主共和留下最後的光輝！',
          debriefLose: '同盟正規軍在壓倒性兵力下壯烈殞落。',
          seed: 80001,
        },
        {
          id: 'ch8_corridor',
          title: '第八章：伊謝爾倫迴廊會戰',
          scenarioId: 'logh_05_corridor',
          unlockAfter: ['ch7_marr_adetta'],
          briefing: '善用狹窄迴廊兩側障礙地形形成交叉火網，頂住帝國名將波狀攻勢 50 秒或擊破敵旗艦！',
          debriefWin: '民主共和的火種在伊謝爾倫迴廊奇蹟般地延續了下來！',
          debriefLose: '迴廊防線終告失守，帝國大軍長驅直入伊謝爾倫要塞。',
          seed: 80004,
        },
      ],
    },
  ];

  return base;
}
