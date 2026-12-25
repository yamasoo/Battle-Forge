import type { DataPack, DomainId, UnitTemplate, WeaponSpec } from '../types';

export interface EraPresetPack {
  id: string;
  domain: DomainId;
  category: 'naval' | 'land' | 'space' | 'logh';
  eraLabel: string;
  title: string;
  summary: string;
  weapons: Record<string, WeaponSpec>;
  templates: Record<string, UnitTemplate>;
}

function makeNavalShip(opts: {
  id: string;
  name: string;
  era: string;
  unitClass: string;
  len: number;
  wid: number;
  speed: number;
  turn: number;
  hp: number;
  front: number;
  flank: number;
  rear: number;
  weapons: Array<{ weaponId: string; mountArc: 'front' | 'broadside' | 'all' | 'rear'; ammo?: number }>;
}): UnitTemplate {
  return {
    templateId: opts.id,
    classLabel: opts.name,
    unitClass: opts.unitClass,
    era: opts.era,
    geometry: { shape: 'hull', baseWidth: opts.wid, baseLength: opts.len, heightLayer: 1 },
    physics: {
      mass: Math.max(120, Math.round(opts.hp * 1.8)),
      maxSpeed: opts.speed,
      acceleration: Math.max(0.25, opts.speed * 0.045),
      turnRate: opts.turn,
      dragMode: 'directional',
      lateralDrag: 0.85,
      forwardDrag: 0.12,
    },
    defaultStance: 'line_ahead',
    stats: {
      maxIntegrity: opts.hp,
      maxCohesion: 100,
      defenseArcs: { front: opts.front, flank: opts.flank, rear: opts.rear },
    },
    subsystems: [
      { id: 'main_turret', label: '主砲塔', maxHp: Math.round(opts.hp * 0.28), affects: 'firepower' },
      { id: 'engine', label: '輪機艙', maxHp: Math.round(opts.hp * 0.25), affects: 'maxSpeed' },
      { id: 'bridge', label: '艦橋', maxHp: Math.round(opts.hp * 0.2), affects: 'commandEfficiency' },
    ],
    weapons: opts.weapons,
  };
}

function makeLandUnit(opts: {
  id: string;
  name: string;
  era: string;
  unitClass: string;
  len: number;
  wid: number;
  speed: number;
  turn: number;
  hp: number;
  front: number;
  flank: number;
  rear: number;
  stance?: string;
  weapons: Array<{ weaponId: string; mountArc: 'front' | 'broadside' | 'all' | 'rear'; ammo?: number }>;
}): UnitTemplate {
  return {
    templateId: opts.id,
    classLabel: opts.name,
    unitClass: opts.unitClass,
    era: opts.era,
    geometry: { shape: 'rect', baseWidth: opts.wid, baseLength: opts.len, heightLayer: 1 },
    physics: {
      mass: Math.max(60, Math.round(opts.hp * 0.5)),
      maxSpeed: opts.speed,
      acceleration: Math.max(2.0, opts.speed * 0.35),
      turnRate: opts.turn,
      dragMode: 'directional',
      lateralDrag: 0.92,
      forwardDrag: 0.25,
    },
    defaultStance: opts.stance ?? 'line',
    stats: {
      maxIntegrity: opts.hp,
      maxCohesion: 100,
      defenseArcs: { front: opts.front, flank: opts.flank, rear: opts.rear },
    },
    subsystems: [
      { id: 'officers', label: '指揮官組', maxHp: Math.round(opts.hp * 0.25), affects: 'commandEfficiency' },
      { id: 'ranks', label: '隊形陣列', maxHp: Math.round(opts.hp * 0.35), affects: 'firepower' },
    ],
    weapons: opts.weapons,
  };
}

function makeSpaceShip(opts: {
  id: string;
  name: string;
  era: string;
  unitClass: string;
  len: number;
  wid: number;
  speed: number;
  turn: number;
  hp: number;
  front: number;
  flank: number;
  rear: number;
  domain?: DomainId;
  stance?: string;
  weapons: Array<{ weaponId: string; mountArc: 'front' | 'broadside' | 'all' | 'rear'; ammo?: number }>;
}): UnitTemplate {
  const dom = opts.domain ?? 'space';
  return {
    templateId: opts.id,
    classLabel: opts.name,
    unitClass: opts.unitClass,
    era: opts.era,
    geometry: { shape: dom === 'land' ? 'rect' : 'hull', baseWidth: opts.wid, baseLength: opts.len, heightLayer: 1 },
    physics: {
      mass: Math.max(150, Math.round(opts.hp * 1.4)),
      maxSpeed: opts.speed,
      acceleration: dom === 'space' ? opts.speed * 0.14 : opts.speed * 0.4,
      turnRate: opts.turn,
      dragMode: dom === 'space' ? 'newtonian' : 'directional',
      lateralDrag: dom === 'space' ? 0.08 : 0.9,
      forwardDrag: dom === 'space' ? 0.04 : 0.2,
    },
    defaultStance: opts.stance ?? (dom === 'space' ? 'standard' : 'square_line'),
    stats: {
      maxIntegrity: opts.hp,
      maxCohesion: 100,
      defenseArcs: { front: opts.front, flank: opts.flank, rear: opts.rear },
    },
    subsystems: [
      { id: 'main_array', label: '主砲陣列', maxHp: Math.round(opts.hp * 0.3), affects: 'firepower' },
      { id: 'thruster', label: '推進陣列', maxHp: Math.round(opts.hp * 0.25), affects: 'maxSpeed' },
      { id: 'cic', label: '旗艦指揮樞紐', maxHp: Math.round(opts.hp * 0.22), affects: 'commandEfficiency' },
    ],
    weapons: opts.weapons,
  };
}

/**
 * Built-in Historical Naval (6 eras), Historical Land (10 eras), and Space/LoGH unit catalogs.
 * Users can import any era's complete templates & weapons into their active project with one click.
 */
export const ERA_CATALOG: EraPresetPack[] = [
  // ═══════════════════════════════════════════════════════════════
  // NAVAL ERAS (6 periods: 1850-1870 through 1930-1940)
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'naval_1850_1870',
    domain: 'naval',
    category: 'naval',
    eraLabel: '1850–1870',
    title: '海戰 1850–1870（鐵甲艦與衝角時期）',
    summary: '寬舷鐵甲艦、砲塔鐵甲艦、蒸汽木質巡防艦與衝角撞擊艦，主打中近距舷側齊射與撞擊。',
    weapons: {
      nv_1860_smoothbore: {
        id: 'nv_1860_smoothbore', name: '前裝線膛舷側重砲（1860）', era: '1850–1870', kind: 'shell',
        caliberLabel: '9吋前裝砲', range: 4800, minRange: 250, reloadTime: 16, projectileSpeed: 380,
        salvoCount: 6, spreadDeg: 5.5, damage: 34, cohesionDamage: 14, penetration: 42, splashRadius: 35, subsystemChance: 0.22, ammoDefault: -1,
      },
      nv_1860_ram: {
        id: 'nv_1860_ram', name: '艦首鐵甲衝角撞擊', era: '1850–1870', kind: 'charge',
        caliberLabel: '衝角撞擊', range: 320, minRange: 0, reloadTime: 18, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 150, cohesionDamage: 35, shockMorale: 24, penetration: 95, splashRadius: 20, subsystemChance: 0.5, ammoDefault: -1,
      },
    },
    templates: {
      nv_1860_broadside_ironclad: makeNavalShip({
        id: 'nv_1860_broadside_ironclad', name: '寬舷鐵甲艦（勇士級）', era: '1850–1870', unitClass: '鐵甲艦',
        len: 115, wid: 20, speed: 6.8, turn: 0.36, hp: 520, front: 54, flank: 48, rear: 32,
        weapons: [{ weaponId: 'nv_1860_smoothbore', mountArc: 'broadside' }, { weaponId: 'nv_1860_ram', mountArc: 'front' }],
      }),
      nv_1860_turret_ironclad: makeNavalShip({
        id: 'nv_1860_turret_ironclad', name: '旋轉砲塔鐵甲艦（莫尼特級）', era: '1850–1870', unitClass: '砲塔鐵甲艦',
        len: 85, wid: 19, speed: 5.6, turn: 0.42, hp: 460, front: 62, flank: 56, rear: 42,
        weapons: [{ weaponId: 'nv_1860_smoothbore', mountArc: 'all' }],
      }),
      nv_1860_steam_frigate: makeNavalShip({
        id: 'nv_1860_steam_frigate', name: '蒸汽木質巡防艦', era: '1850–1870', unitClass: '蒸汽巡防艦',
        len: 88, wid: 16, speed: 7.4, turn: 0.5, hp: 310, front: 28, flank: 22, rear: 15,
        weapons: [{ weaponId: 'nv_1860_smoothbore', mountArc: 'broadside' }],
      }),
      nv_1860_ram_ship: makeNavalShip({
        id: 'nv_1860_ram_ship', name: '裝甲衝角突擊艦', era: '1850–1870', unitClass: '衝角艦',
        len: 92, wid: 18, speed: 7.8, turn: 0.48, hp: 440, front: 68, flank: 40, rear: 28,
        weapons: [{ weaponId: 'nv_1860_ram', mountArc: 'front' }, { weaponId: 'nv_1860_smoothbore', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'naval_1870_1890',
    domain: 'naval',
    category: 'naval',
    eraLabel: '1870–1890',
    title: '海戰 1870–1890（中央砲廓與早期魚雷）',
    summary: '中央砲廓鐵甲艦、早期防護巡洋艦、高速魚雷艇與海防砲艦。',
    weapons: {
      nv_1880_breech_gun: {
        id: 'nv_1880_breech_gun', name: '後裝 305mm 鐵甲主砲（1880）', era: '1870–1890', kind: 'shell',
        caliberLabel: '305mm後裝砲', range: 7200, minRange: 300, reloadTime: 18, projectileSpeed: 460,
        salvoCount: 4, spreadDeg: 4.5, damage: 52, cohesionDamage: 16, penetration: 58, splashRadius: 42, subsystemChance: 0.25, ammoDefault: -1,
      },
      nv_1880_whitehead_torp: {
        id: 'nv_1880_whitehead_torp', name: '白頭魚雷（早期型）', era: '1870–1890', kind: 'torpedo',
        caliberLabel: '早期魚雷', range: 2200, minRange: 180, reloadTime: 26, projectileSpeed: 145,
        salvoCount: 2, spreadDeg: 5, damage: 170, cohesionDamage: 32, penetration: 110, splashRadius: 45, subsystemChance: 0.45, ammoDefault: 8,
      },
    },
    templates: {
      nv_1880_citadel_ironclad: makeNavalShip({
        id: 'nv_1880_citadel_ironclad', name: '中央砲廓鐵甲艦（定遠／不屈級）', era: '1870–1890', unitClass: '砲廓鐵甲艦',
        len: 105, wid: 21, speed: 7.6, turn: 0.38, hp: 640, front: 66, flank: 58, rear: 40,
        weapons: [{ weaponId: 'nv_1880_breech_gun', mountArc: 'all' }],
      }),
      nv_1880_protected_cruiser: makeNavalShip({
        id: 'nv_1880_protected_cruiser', name: '早期防護巡洋艦（穹甲巡洋艦）', era: '1870–1890', unitClass: '防護巡洋艦',
        len: 98, wid: 16, speed: 9.6, turn: 0.56, hp: 380, front: 36, flank: 30, rear: 22,
        weapons: [{ weaponId: 'nv_1880_breech_gun', mountArc: 'all' }],
      }),
      nv_1880_torpedo_boat: makeNavalShip({
        id: 'nv_1880_torpedo_boat', name: '早期高速魚雷艇', era: '1870–1890', unitClass: '魚雷艇',
        len: 46, wid: 9, speed: 12.2, turn: 0.92, hp: 145, front: 12, flank: 9, rear: 7,
        weapons: [{ weaponId: 'nv_1880_whitehead_torp', mountArc: 'front', ammo: 6 }],
      }),
    },
  },
  {
    id: 'naval_1890_1910',
    domain: 'naval',
    category: 'naval',
    eraLabel: '1890–1910',
    title: '海戰 1890–1910（前無畏艦時期）',
    summary: '前無畏戰艦（雙聯主砲＋速射副砲群）、裝甲巡洋艦與早期驅逐艦。',
    weapons: {
      nv_1898_predread_main: {
        id: 'nv_1898_predread_main', name: '12吋前無畏艦主砲', era: '1890–1910', kind: 'shell',
        caliberLabel: '12吋主砲', range: 10500, minRange: 400, reloadTime: 15, projectileSpeed: 540,
        salvoCount: 4, spreadDeg: 3.4, damage: 64, cohesionDamage: 18, penetration: 72, splashRadius: 50, subsystemChance: 0.28, ammoDefault: -1,
      },
      nv_1898_qf_secondary: {
        id: 'nv_1898_qf_secondary', name: '6吋速射副砲群', era: '1890–1910', kind: 'shell',
        caliberLabel: '6吋速射砲', range: 6800, minRange: 250, reloadTime: 7.5, projectileSpeed: 560,
        salvoCount: 6, spreadDeg: 4.0, damage: 22, cohesionDamage: 12, penetration: 34, splashRadius: 28, subsystemChance: 0.2, ammoDefault: -1,
      },
    },
    templates: {
      nv_1898_predreadnought: makeNavalShip({
        id: 'nv_1898_predreadnought', name: '前無畏戰艦（三笠／威嚴級）', era: '1890–1910', unitClass: '前無畏艦',
        len: 132, wid: 24, speed: 9.2, turn: 0.36, hp: 780, front: 74, flank: 64, rear: 46,
        weapons: [{ weaponId: 'nv_1898_predread_main', mountArc: 'all' }, { weaponId: 'nv_1898_qf_secondary', mountArc: 'broadside' }],
      }),
      nv_1898_armored_cruiser: makeNavalShip({
        id: 'nv_1898_armored_cruiser', name: '裝甲巡洋艦（出雲級）', era: '1890–1910', unitClass: '裝甲巡洋艦',
        len: 128, wid: 21, speed: 10.8, turn: 0.48, hp: 560, front: 52, flank: 44, rear: 32,
        weapons: [{ weaponId: 'nv_1898_qf_secondary', mountArc: 'all' }],
      }),
      nv_1898_destroyer: makeNavalShip({
        id: 'nv_1898_destroyer', name: '早期水雷驅逐艦', era: '1890–1910', unitClass: '驅逐艦',
        len: 68, wid: 10, speed: 14.5, turn: 0.88, hp: 210, front: 18, flank: 14, rear: 10,
        weapons: [{ weaponId: 'nv_1898_qf_secondary', mountArc: 'all' }],
      }),
    },
  },
  {
    id: 'naval_1900_1910',
    domain: 'naval',
    category: 'naval',
    eraLabel: '1900–1910',
    title: '海戰 1900–1910（全重砲無畏轉折期）',
    summary: '無畏號原型全重砲主力艦、高速裝甲巡洋艦與水雷驅逐艦隊。',
    weapons: {
      nv_1906_all_big_gun: {
        id: 'nv_1906_all_big_gun', name: '全重砲 12吋十門齊射（1906）', era: '1900–1910', kind: 'shell',
        caliberLabel: '12吋全重砲', range: 13500, minRange: 500, reloadTime: 13.5, projectileSpeed: 600,
        salvoCount: 8, spreadDeg: 2.8, damage: 56, cohesionDamage: 16, penetration: 82, splashRadius: 55, subsystemChance: 0.3, ammoDefault: -1,
      },
      nv_1906_torpedo: {
        id: 'nv_1906_torpedo', name: '18吋魚雷齊射', era: '1900–1910', kind: 'torpedo',
        caliberLabel: '18吋魚雷', range: 4500, minRange: 250, reloadTime: 24, projectileSpeed: 175,
        salvoCount: 3, spreadDeg: 4.5, damage: 195, cohesionDamage: 34, penetration: 120, splashRadius: 50, subsystemChance: 0.48, ammoDefault: 12,
      },
    },
    templates: {
      nv_1906_dreadnought: makeNavalShip({
        id: 'nv_1906_dreadnought', name: '無畏級主力戰艦（1906）', era: '1900–1910', unitClass: '無畏艦',
        len: 160, wid: 26, speed: 10.8, turn: 0.34, hp: 960, front: 84, flank: 72, rear: 52,
        weapons: [{ weaponId: 'nv_1906_all_big_gun', mountArc: 'all' }],
      }),
      nv_1906_battlecruiser_proto: makeNavalShip({
        id: 'nv_1906_battlecruiser_proto', name: '無敵級早期戰列巡洋艦', era: '1900–1910', unitClass: '戰列巡洋艦',
        len: 170, wid: 24, speed: 12.8, turn: 0.42, hp: 740, front: 62, flank: 50, rear: 36,
        weapons: [{ weaponId: 'nv_1906_all_big_gun', mountArc: 'all' }],
      }),
      nv_1906_torp_dd: makeNavalShip({
        id: 'nv_1906_torp_dd', name: '驅逐艦（1905 魚雷型）', era: '1900–1910', unitClass: '驅逐艦',
        len: 76, wid: 11, speed: 15.8, turn: 0.86, hp: 235, front: 18, flank: 14, rear: 10,
        weapons: [{ weaponId: 'nv_1906_torpedo', mountArc: 'all', ammo: 10 }],
      }),
    },
  },
  {
    id: 'naval_1910_1930',
    domain: 'naval',
    category: 'naval',
    eraLabel: '1910–1930',
    title: '海戰 1910–1930（超無畏艦與日德蘭時期）',
    summary: '15/16吋超無畏主力艦、高速戰列巡洋艦、輕巡洋艦、艦隊驅逐艦與早期航空母艦。',
    weapons: {
      nv_1916_superdread_15: {
        id: 'nv_1916_superdread_15', name: '15吋超無畏重砲（日德蘭）', era: '1910–1930', kind: 'shell',
        caliberLabel: '15吋重砲', range: 17500, minRange: 600, reloadTime: 14, projectileSpeed: 660,
        salvoCount: 8, spreadDeg: 2.3, damage: 72, cohesionDamage: 18, penetration: 96, splashRadius: 62, subsystemChance: 0.32, ammoDefault: -1,
      },
      nv_1922_early_air: {
        id: 'nv_1922_early_air', name: '早期艦載雙翼魚雷機隊', era: '1910–1930', kind: 'torpedo',
        caliberLabel: '早期艦載機', range: 21000, minRange: 1200, reloadTime: 26, projectileSpeed: 290,
        salvoCount: 4, spreadDeg: 5.0, damage: 85, cohesionDamage: 22, penetration: 88, splashRadius: 55, subsystemChance: 0.35, ammoDefault: 18,
      },
    },
    templates: {
      nv_1916_super_dreadnought: makeNavalShip({
        id: 'nv_1916_super_dreadnought', name: '超無畏戰艦（伊麗莎白女王／長門級）', era: '1910–1930', unitClass: '超無畏艦',
        len: 196, wid: 29, speed: 12.2, turn: 0.32, hp: 1180, front: 94, flank: 80, rear: 58,
        weapons: [{ weaponId: 'nv_1916_superdread_15', mountArc: 'all' }],
      }),
      nv_1916_battlecruiser: makeNavalShip({
        id: 'nv_1916_battlecruiser', name: '高速戰列巡洋艦（胡德／金剛級）', era: '1910–1930', unitClass: '戰列巡洋艦',
        len: 215, wid: 28, speed: 15.2, turn: 0.38, hp: 920, front: 72, flank: 58, rear: 42,
        weapons: [{ weaponId: 'nv_1916_superdread_15', mountArc: 'all' }],
      }),
      nv_1916_light_cruiser: makeNavalShip({
        id: 'nv_1916_light_cruiser', name: '偵察輕巡洋艦', era: '1910–1930', unitClass: '輕巡洋艦',
        len: 142, wid: 16, speed: 16.5, turn: 0.62, hp: 460, front: 38, flank: 30, rear: 22,
        weapons: [{ weaponId: 'nv_1916_superdread_15', mountArc: 'broadside' }],
      }),
      nv_1922_early_carrier: makeNavalShip({
        id: 'nv_1922_early_carrier', name: '早期改裝航空母艦（鳳翔／百眼巨人級）', era: '1910–1930', unitClass: '早期航母',
        len: 175, wid: 25, speed: 13.5, turn: 0.36, hp: 620, front: 36, flank: 28, rear: 20,
        weapons: [{ weaponId: 'nv_1922_early_air', mountArc: 'all', ammo: 18 }],
      }),
    },
  },
  {
    id: 'naval_1930_1940',
    domain: 'naval',
    category: 'naval',
    eraLabel: '1930–1940',
    title: '海戰 1930–1940（條約與二戰主力艦期）',
    summary: '高速戰列艦、條約重巡洋艦、正規航空母艦、防空輕巡、雷擊驅逐艦與潛艇。',
    weapons: {
      nv_1939_16inch_radar: {
        id: 'nv_1939_16inch_radar', name: '16吋雷達射控主砲（1940）', era: '1930–1940', kind: 'shell',
        caliberLabel: '16吋主砲', range: 22000, minRange: 800, reloadTime: 13, projectileSpeed: 740,
        salvoCount: 9, spreadDeg: 1.9, damage: 82, cohesionDamage: 20, penetration: 112, splashRadius: 68, subsystemChance: 0.35, ammoDefault: -1,
      },
      nv_1939_carrier_strike: {
        id: 'nv_1939_carrier_strike', name: '正規艦載俯衝轟炸／魚雷機編隊', era: '1930–1940', kind: 'torpedo',
        caliberLabel: '艦載攻擊機', range: 26000, minRange: 1500, reloadTime: 24, projectileSpeed: 360,
        salvoCount: 6, spreadDeg: 4.0, damage: 105, cohesionDamage: 26, penetration: 105, splashRadius: 60, subsystemChance: 0.42, ammoDefault: 24,
      },
      nv_1939_long_lance: {
        id: 'nv_1939_long_lance', name: '610mm 氧氣魚雷齊射', era: '1930–1940', kind: 'torpedo',
        caliberLabel: '氧氣魚雷', range: 11500, minRange: 400, reloadTime: 22, projectileSpeed: 235,
        salvoCount: 4, spreadDeg: 3.2, damage: 235, cohesionDamage: 38, penetration: 140, splashRadius: 65, subsystemChance: 0.55, ammoDefault: 12,
      },
    },
    templates: {
      nv_1939_fast_bb: makeNavalShip({
        id: 'nv_1939_fast_bb', name: '高速戰列艦（俾斯麥／愛荷華級）', era: '1930–1940', unitClass: '高速戰列艦',
        len: 255, wid: 34, speed: 15.0, turn: 0.32, hp: 1420, front: 108, flank: 92, rear: 68,
        weapons: [{ weaponId: 'nv_1939_16inch_radar', mountArc: 'all' }],
      }),
      nv_1939_fleet_cv: makeNavalShip({
        id: 'nv_1939_fleet_cv', name: '正規航空母艦（約克鎮／翔鶴級）', era: '1930–1940', unitClass: '航空母艦',
        len: 245, wid: 32, speed: 16.0, turn: 0.34, hp: 880, front: 46, flank: 36, rear: 26,
        weapons: [{ weaponId: 'nv_1939_carrier_strike', mountArc: 'all', ammo: 24 }],
      }),
      nv_1939_heavy_ca: makeNavalShip({
        id: 'nv_1939_heavy_ca', name: '條約重巡洋艦（高雄／紐奧良級）', era: '1930–1940', unitClass: '重巡洋艦',
        len: 195, wid: 21, speed: 17.2, turn: 0.52, hp: 720, front: 62, flank: 50, rear: 36,
        weapons: [{ weaponId: 'nv_1939_16inch_radar', mountArc: 'all' }, { weaponId: 'nv_1939_long_lance', mountArc: 'broadside', ammo: 8 }],
      }),
      nv_1939_sub: makeNavalShip({
        id: 'nv_1939_sub', name: '遠洋艦隊潛艇', era: '1930–1940', unitClass: '潛艇',
        len: 92, wid: 9, speed: 9.8, turn: 0.72, hp: 220, front: 24, flank: 18, rear: 12,
        weapons: [{ weaponId: 'nv_1939_long_lance', mountArc: 'front', ammo: 12 }],
      }),
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // LAND ERAS (10 historical periods)
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'land_hundred_years',
    domain: 'land',
    category: 'land',
    eraLabel: '英法百年戰爭',
    title: '陸戰：英法百年戰爭（1337–1453）',
    summary: '英格蘭長弓手、下馬重裝騎士、法蘭西板甲重騎兵與早期射石砲。',
    weapons: {
      ld_hyw_longbow: {
        id: 'ld_hyw_longbow', name: '英格蘭紫杉木長弓齊射', era: '英法百年戰爭', kind: 'volley',
        caliberLabel: '長弓箭雨', range: 230, minRange: 30, reloadTime: 4.8, projectileSpeed: 190,
        salvoCount: 9, spreadDeg: 8, damage: 8.5, cohesionDamage: 12, penetration: 34, splashRadius: 16, subsystemChance: 0.2, ammoDefault: -1,
      },
      ld_hyw_lance: {
        id: 'ld_hyw_lance', name: '重甲騎士騎槍衝鋒', era: '英法百年戰爭', kind: 'charge',
        caliberLabel: '騎士衝鋒', range: 75, minRange: 0, reloadTime: 7, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 46, cohesionDamage: 32, shockMorale: 24, penetration: 62, splashRadius: 12, subsystemChance: 0.35, ammoDefault: -1,
      },
      ld_hyw_bombard: {
        id: 'ld_hyw_bombard', name: '早期射石砲（Bombard）', era: '英法百年戰爭', kind: 'artillery',
        caliberLabel: '射石砲', range: 460, minRange: 90, reloadTime: 13, projectileSpeed: 220,
        salvoCount: 2, spreadDeg: 6, damage: 34, cohesionDamage: 22, penetration: 58, splashRadius: 42, subsystemChance: 0.32, ammoDefault: -1,
      },
    },
    templates: {
      ld_hyw_english_longbow: makeLandUnit({
        id: 'ld_hyw_english_longbow', name: '英格蘭長弓手連隊', era: '英法百年戰爭', unitClass: '長弓步兵',
        len: 42, wid: 85, speed: 6.8, turn: 1.0, hp: 310, front: 22, flank: 11, rear: 6,
        weapons: [{ weaponId: 'ld_hyw_longbow', mountArc: 'front' }],
      }),
      ld_hyw_dismounted_knights: makeLandUnit({
        id: 'ld_hyw_dismounted_knights', name: '下馬板甲重騎士團', era: '英法百年戰爭', unitClass: '重甲步兵',
        len: 48, wid: 76, speed: 5.5, turn: 0.85, hp: 460, front: 54, flank: 28, rear: 16,
        weapons: [{ weaponId: 'ld_hyw_lance', mountArc: 'front' }],
      }),
      ld_hyw_french_knights: makeLandUnit({
        id: 'ld_hyw_french_knights', name: '法蘭西重裝騎兵', era: '英法百年戰爭', unitClass: '重騎兵',
        len: 54, wid: 66, speed: 12.8, turn: 1.05, hp: 420, front: 50, flank: 24, rear: 12, stance: 'wedge',
        weapons: [{ weaponId: 'ld_hyw_lance', mountArc: 'front' }],
      }),
      ld_hyw_bombard_team: makeLandUnit({
        id: 'ld_hyw_bombard_team', name: '攻城射石砲隊', era: '英法百年戰爭', unitClass: '早期砲兵',
        len: 44, wid: 62, speed: 3.4, turn: 0.55, hp: 230, front: 16, flank: 9, rear: 5,
        weapons: [{ weaponId: 'ld_hyw_bombard', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'land_franco_prussian',
    domain: 'land',
    category: 'land',
    eraLabel: '普法戰爭',
    title: '陸戰：普法戰爭（1870–1871）',
    summary: '普魯士後裝針發槍步兵、克虜伯鋼製後裝野砲、烏蘭槍騎兵與法軍夏塞波散兵。',
    weapons: {
      ld_fp_needle_rifle: {
        id: 'ld_fp_needle_rifle', name: '後裝針發槍／夏塞波齊射', era: '普法戰爭', kind: 'volley',
        caliberLabel: '後裝步槍', range: 360, minRange: 30, reloadTime: 4.5, projectileSpeed: 340,
        salvoCount: 8, spreadDeg: 5.5, damage: 11, cohesionDamage: 14, penetration: 38, splashRadius: 16, subsystemChance: 0.22, ammoDefault: -1,
      },
      ld_fp_krupp_gun: {
        id: 'ld_fp_krupp_gun', name: '克虜伯 C/64 後裝鋼製野砲', era: '普法戰爭', kind: 'artillery',
        caliberLabel: '克虜伯後裝砲', range: 920, minRange: 110, reloadTime: 7.5, projectileSpeed: 380,
        salvoCount: 4, spreadDeg: 3.5, damage: 28, cohesionDamage: 24, penetration: 62, splashRadius: 48, subsystemChance: 0.35, ammoDefault: -1,
      },
    },
    templates: {
      ld_fp_prussian_inf: makeLandUnit({
        id: 'ld_fp_prussian_inf', name: '普魯士針發槍步兵營', era: '普法戰爭', unitClass: '後裝步兵',
        len: 44, wid: 88, speed: 7.2, turn: 1.0, hp: 380, front: 32, flank: 15, rear: 8,
        weapons: [{ weaponId: 'ld_fp_needle_rifle', mountArc: 'front' }],
      }),
      ld_fp_krupp_battery: makeLandUnit({
        id: 'ld_fp_krupp_battery', name: '克虜伯後裝砲兵連', era: '普法戰爭', unitClass: '鋼砲兵',
        len: 46, wid: 66, speed: 4.8, turn: 0.65, hp: 250, front: 18, flank: 10, rear: 5,
        weapons: [{ weaponId: 'ld_fp_krupp_gun', mountArc: 'front' }],
      }),
      ld_fp_uhlan_cav: makeLandUnit({
        id: 'ld_fp_uhlan_cav', name: '普魯士烏蘭槍騎兵', era: '普法戰爭', unitClass: '槍騎兵',
        len: 52, wid: 64, speed: 14.2, turn: 1.25, hp: 340, front: 34, flank: 17, rear: 8, stance: 'wedge',
        weapons: [{ weaponId: 'ld_fp_needle_rifle', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'land_anglo_zulu',
    domain: 'land',
    category: 'land',
    eraLabel: '英國祖魯戰爭',
    title: '陸戰：英國祖魯戰爭（1879）',
    summary: '英軍馬提尼-亨利紅衫線列步兵、格林機槍與野砲 vs 祖魯牛角衝鋒戰士與包抄翼隊。',
    weapons: {
      ld_zulu_martini: {
        id: 'ld_zulu_martini', name: '馬提尼-亨利後裝步槍齊射', era: '英國祖魯戰爭', kind: 'volley',
        caliberLabel: '馬提尼步槍', range: 340, minRange: 25, reloadTime: 4.2, projectileSpeed: 350,
        salvoCount: 9, spreadDeg: 5.0, damage: 12, cohesionDamage: 16, penetration: 42, splashRadius: 14, subsystemChance: 0.24, ammoDefault: -1,
      },
      ld_zulu_iklwa: {
        id: 'ld_zulu_iklwa', name: '祖魯牛角短矛猛襲（Iklwa）', era: '英國祖魯戰爭', kind: 'charge',
        caliberLabel: '牛角短矛衝鋒', range: 65, minRange: 0, reloadTime: 4.8, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 44, cohesionDamage: 34, shockMorale: 26, penetration: 46, splashRadius: 16, subsystemChance: 0.3, ammoDefault: -1,
      },
    },
    templates: {
      ld_zulu_redcoats: makeLandUnit({
        id: 'ld_zulu_redcoats', name: '英軍第 24 團紅衫線列步兵', era: '英國祖魯戰爭', unitClass: '殖民地步兵',
        len: 42, wid: 86, speed: 6.8, turn: 0.98, hp: 360, front: 34, flank: 15, rear: 8,
        weapons: [{ weaponId: 'ld_zulu_martini', mountArc: 'front' }],
      }),
      ld_zulu_impi_chest: makeLandUnit({
        id: 'ld_zulu_impi_chest', name: '祖魯「牛胸」主力戰士團', era: '英國祖魯戰爭', unitClass: '精銳衝鋒步兵',
        len: 52, wid: 92, speed: 10.6, turn: 1.35, hp: 480, front: 26, flank: 18, rear: 12, stance: 'wedge',
        weapons: [{ weaponId: 'ld_zulu_iklwa', mountArc: 'front' }],
      }),
      ld_zulu_impi_horns: makeLandUnit({
        id: 'ld_zulu_impi_horns', name: '祖魯「牛角」高速包抄翼隊', era: '英國祖魯戰爭', unitClass: '高速包抄戰士',
        len: 44, wid: 74, speed: 13.4, turn: 1.5, hp: 350, front: 20, flank: 14, rear: 10, stance: 'crane_wing',
        weapons: [{ weaponId: 'ld_zulu_iklwa', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'land_ww1',
    domain: 'land',
    category: 'land',
    eraLabel: '一戰',
    title: '陸戰：第一次世界大戰（1914–1918）',
    summary: '栓動步槍戰壕連、馬克沁重機槍陣地、重型榴彈砲與早期菱形坦克突擊隊。',
    weapons: {
      ld_ww1_mg: {
        id: 'ld_ww1_mg', name: '重機槍交叉火網', era: '一戰', kind: 'volley',
        caliberLabel: '重機槍火網', range: 480, minRange: 25, reloadTime: 2.6, projectileSpeed: 420,
        salvoCount: 10, spreadDeg: 4.5, damage: 9.5, cohesionDamage: 18, shockMorale: 10, penetration: 40, splashRadius: 18, subsystemChance: 0.25, ammoDefault: -1,
      },
      ld_ww1_howitzer: {
        id: 'ld_ww1_howitzer', name: '155mm 重型榴彈砲彈幕', era: '一戰', kind: 'artillery',
        caliberLabel: '重型榴彈砲', range: 1150, minRange: 140, reloadTime: 8.5, projectileSpeed: 390,
        salvoCount: 5, spreadDeg: 4.2, damage: 34, cohesionDamage: 28, penetration: 68, splashRadius: 62, subsystemChance: 0.4, ammoDefault: -1,
      },
    },
    templates: {
      ld_ww1_trench_inf: makeLandUnit({
        id: 'ld_ww1_trench_inf', name: '戰壕突擊步兵連', era: '一戰', unitClass: '現代步兵',
        len: 44, wid: 88, speed: 7.0, turn: 1.0, hp: 390, front: 34, flank: 16, rear: 9,
        weapons: [{ weaponId: 'ld_ww1_mg', mountArc: 'front' }],
      }),
      ld_ww1_mg_nest: makeLandUnit({
        id: 'ld_ww1_mg_nest', name: '重機槍防禦陣地', era: '一戰', unitClass: '機槍陣地',
        len: 38, wid: 62, speed: 3.2, turn: 0.7, hp: 340, front: 46, flank: 18, rear: 10, stance: 'square',
        weapons: [{ weaponId: 'ld_ww1_mg', mountArc: 'front' }],
      }),
      ld_ww1_mk4_tank: makeLandUnit({
        id: 'ld_ww1_mk4_tank', name: 'Mark IV 菱形重型坦克隊', era: '一戰', unitClass: '早期坦克',
        len: 58, wid: 56, speed: 6.4, turn: 0.65, hp: 620, front: 78, flank: 62, rear: 42, stance: 'wedge',
        weapons: [{ weaponId: 'ld_ww1_mg', mountArc: 'all' }],
      }),
      ld_ww1_heavy_art: makeLandUnit({
        id: 'ld_ww1_heavy_art', name: '軍團重型榴彈砲陣', era: '一戰', unitClass: '重砲兵',
        len: 48, wid: 68, speed: 3.0, turn: 0.5, hp: 260, front: 18, flank: 10, rear: 6,
        weapons: [{ weaponId: 'ld_ww1_howitzer', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'land_spring_autumn',
    domain: 'land',
    category: 'land',
    eraLabel: '中國春秋戰國',
    title: '陸戰：中國春秋戰國（前 770–前 221）',
    summary: '諸侯重裝戰車、秦銳士長戈方陣、連發勁弩手與趙胡服騎射輕騎兵。',
    weapons: {
      ld_zh_crossbow: {
        id: 'ld_zh_crossbow', name: '戰國連發勁弩齊射', era: '中國春秋戰國', kind: 'volley',
        caliberLabel: '勁弩齊射', range: 220, minRange: 25, reloadTime: 5.2, projectileSpeed: 210,
        salvoCount: 8, spreadDeg: 7.0, damage: 9.5, cohesionDamage: 12, penetration: 42, splashRadius: 14, subsystemChance: 0.22, ammoDefault: -1,
      },
      ld_zh_chariot_charge: {
        id: 'ld_zh_chariot_charge', name: '戰車長戈衝陣', era: '中國春秋戰國', kind: 'charge',
        caliberLabel: '戰車衝擊', range: 80, minRange: 0, reloadTime: 7.5, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 44, cohesionDamage: 30, shockMorale: 22, penetration: 52, splashRadius: 18, subsystemChance: 0.34, ammoDefault: -1,
      },
    },
    templates: {
      ld_zh_chariot: makeLandUnit({
        id: 'ld_zh_chariot', name: '諸侯重裝戰車隊', era: '中國春秋戰國', unitClass: '戰車部隊',
        len: 56, wid: 74, speed: 12.2, turn: 0.82, hp: 440, front: 46, flank: 22, rear: 12, stance: 'wedge',
        weapons: [{ weaponId: 'ld_zh_chariot_charge', mountArc: 'front' }, { weaponId: 'ld_zh_crossbow', mountArc: 'all' }],
      }),
      ld_zh_qin_halberd: makeLandUnit({
        id: 'ld_zh_qin_halberd', name: '秦銳士長戈方陣', era: '中國春秋戰國', unitClass: '長戈重步',
        len: 46, wid: 86, speed: 6.6, turn: 0.95, hp: 430, front: 42, flank: 20, rear: 10,
        weapons: [{ weaponId: 'ld_zh_chariot_charge', mountArc: 'front' }],
      }),
      ld_zh_crossbowmen: makeLandUnit({
        id: 'ld_zh_crossbowmen', name: '戰國勁弩手方陣', era: '中國春秋戰國', unitClass: '弩兵',
        len: 40, wid: 82, speed: 6.8, turn: 1.0, hp: 300, front: 22, flank: 11, rear: 6,
        weapons: [{ weaponId: 'ld_zh_crossbow', mountArc: 'front' }],
      }),
      ld_zh_zhao_horse_archer: makeLandUnit({
        id: 'ld_zh_zhao_horse_archer', name: '趙軍胡服輕騎兵', era: '中國春秋戰國', unitClass: '弓騎兵',
        len: 48, wid: 62, speed: 14.8, turn: 1.4, hp: 310, front: 24, flank: 14, rear: 8, stance: 'crane_wing',
        weapons: [{ weaponId: 'ld_zh_crossbow', mountArc: 'all' }],
      }),
    },
  },
  {
    id: 'land_early_tang',
    domain: 'land',
    category: 'land',
    eraLabel: '中國唐初',
    title: '陸戰：中國唐初（玄甲軍與陌刀陣）',
    summary: '李世民玄甲重騎兵、反騎神兵陌刀重步兵、府兵長槍方陣與唐軍弓騎。',
    weapons: {
      ld_tang_modao: {
        id: 'ld_tang_modao', name: '陌刀牆重斬（反騎兵）', era: '中國唐初', kind: 'melee',
        caliberLabel: '陌刀重斬', range: 60, minRange: 0, reloadTime: 4.5, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 42, cohesionDamage: 28, shockMorale: 18, penetration: 58, splashRadius: 16, subsystemChance: 0.3, ammoDefault: -1,
      },
      ld_tang_xuanjia_charge: {
        id: 'ld_tang_xuanjia_charge', name: '玄甲具裝重騎衝鋒', era: '中國唐初', kind: 'charge',
        caliberLabel: '玄甲衝陣', range: 80, minRange: 0, reloadTime: 6.5, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 54, cohesionDamage: 36, shockMorale: 28, penetration: 68, splashRadius: 16, subsystemChance: 0.4, ammoDefault: -1,
      },
      ld_tang_composite_bow: {
        id: 'ld_tang_composite_bow', name: '唐軍角弓齊射', era: '中國唐初', kind: 'volley',
        caliberLabel: '角弓箭雨', range: 210, minRange: 25, reloadTime: 4.6, projectileSpeed: 205,
        salvoCount: 8, spreadDeg: 7.5, damage: 8.8, cohesionDamage: 12, penetration: 34, splashRadius: 14, subsystemChance: 0.2, ammoDefault: -1,
      },
    },
    templates: {
      ld_tang_xuanjia: makeLandUnit({
        id: 'ld_tang_xuanjia', name: '秦王府玄甲重騎兵', era: '中國唐初', unitClass: '具裝重騎',
        len: 54, wid: 68, speed: 13.6, turn: 1.12, hp: 480, front: 58, flank: 28, rear: 14, stance: 'wedge',
        weapons: [{ weaponId: 'ld_tang_xuanjia_charge', mountArc: 'front' }],
      }),
      ld_tang_modao_guard: makeLandUnit({
        id: 'ld_tang_modao_guard', name: '陌刀重步兵如牆進擊', era: '中國唐初', unitClass: '陌刀重步',
        len: 46, wid: 86, speed: 6.2, turn: 0.9, hp: 470, front: 54, flank: 26, rear: 14, stance: 'square',
        weapons: [{ weaponId: 'ld_tang_modao', mountArc: 'front' }],
      }),
      ld_tang_horse_archers: makeLandUnit({
        id: 'ld_tang_horse_archers', name: '唐初輕裝弓騎兵', era: '中國唐初', unitClass: '弓騎兵',
        len: 48, wid: 62, speed: 15.0, turn: 1.42, hp: 320, front: 24, flank: 14, rear: 8,
        weapons: [{ weaponId: 'ld_tang_composite_bow', mountArc: 'all' }],
      }),
    },
  },
  {
    id: 'land_late_ming',
    domain: 'land',
    category: 'land',
    eraLabel: '中國明末',
    title: '陸戰：中國明末（鴛鴦陣・神機營・關寧鐵騎）',
    summary: '戚家軍鴛鴦陣步兵、神機營鳥銃三段擊、紅夷大砲與關寧三眼銃重騎兵。',
    weapons: {
      ld_ming_arquebus: {
        id: 'ld_ming_arquebus', name: '神機營鳥銃三段齊射', era: '中國明末', kind: 'volley',
        caliberLabel: '鳥銃三段擊', range: 215, minRange: 30, reloadTime: 5.5, projectileSpeed: 290,
        salvoCount: 8, spreadDeg: 7.5, damage: 10.5, cohesionDamage: 14, penetration: 40, splashRadius: 16, subsystemChance: 0.24, ammoDefault: -1,
      },
      ld_ming_hongyi_cannon: {
        id: 'ld_ming_hongyi_cannon', name: '紅夷大砲重型轟擊', era: '中國明末', kind: 'artillery',
        caliberLabel: '紅夷大砲', range: 680, minRange: 100, reloadTime: 11.0, projectileSpeed: 310,
        salvoCount: 3, spreadDeg: 4.8, damage: 36, cohesionDamage: 26, penetration: 66, splashRadius: 50, subsystemChance: 0.36, ammoDefault: -1,
      },
      ld_ming_iron_cav_charge: {
        id: 'ld_ming_iron_cav_charge', name: '關寧鐵騎三眼銃衝鋒', era: '中國明末', kind: 'charge',
        caliberLabel: '關寧衝陣', range: 78, minRange: 0, reloadTime: 6.8, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 48, cohesionDamage: 34, shockMorale: 24, penetration: 58, splashRadius: 16, subsystemChance: 0.35, ammoDefault: -1,
      },
    },
    templates: {
      ld_ming_yuanyang: makeLandUnit({
        id: 'ld_ming_yuanyang', name: '戚家軍鴛鴦陣步兵', era: '中國明末', unitClass: '混合近戰陣',
        len: 46, wid: 82, speed: 6.8, turn: 1.05, hp: 440, front: 48, flank: 26, rear: 14, stance: 'square',
        weapons: [{ weaponId: 'ld_ming_iron_cav_charge', mountArc: 'front' }],
      }),
      ld_ming_shenji_musket: makeLandUnit({
        id: 'ld_ming_shenji_musket', name: '神機營鳥銃手', era: '中國明末', unitClass: '火器步兵',
        len: 42, wid: 86, speed: 6.8, turn: 0.98, hp: 330, front: 26, flank: 12, rear: 7,
        weapons: [{ weaponId: 'ld_ming_arquebus', mountArc: 'front' }],
      }),
      ld_ming_guanning_cav: makeLandUnit({
        id: 'ld_ming_guanning_cav', name: '關寧鐵騎重裝騎兵', era: '中國明末', unitClass: '火器重騎',
        len: 54, wid: 68, speed: 13.4, turn: 1.15, hp: 450, front: 50, flank: 24, rear: 12, stance: 'wedge',
        weapons: [{ weaponId: 'ld_ming_iron_cav_charge', mountArc: 'front' }, { weaponId: 'ld_ming_arquebus', mountArc: 'front' }],
      }),
      ld_ming_hongyi_art: makeLandUnit({
        id: 'ld_ming_hongyi_art', name: '紅夷大砲砲隊', era: '中國明末', unitClass: '重砲兵',
        len: 46, wid: 66, speed: 3.6, turn: 0.55, hp: 250, front: 18, flank: 10, rear: 5,
        weapons: [{ weaponId: 'ld_ming_hongyi_cannon', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'land_napoleonic',
    domain: 'land',
    category: 'land',
    eraLabel: '拿破崙戰爭',
    title: '陸戰：拿破崙戰爭（1805–1815）',
    summary: '近衛擲彈兵、胸甲重騎兵、散兵獵兵營與格里博瓦爾 12 磅野戰砲。',
    weapons: {
      ld_nap_guard_musket: {
        id: 'ld_nap_guard_musket', name: '近衛團精銳齊射', era: '拿破崙戰爭', kind: 'volley',
        caliberLabel: '近衛齊射', range: 195, minRange: 35, reloadTime: 5.8, projectileSpeed: 295,
        salvoCount: 8, spreadDeg: 7.5, damage: 10.5, cohesionDamage: 15, penetration: 38, splashRadius: 18, subsystemChance: 0.25, ammoDefault: -1,
      },
      ld_nap_12lb_cannon: {
        id: 'ld_nap_12lb_cannon', name: '12磅野戰砲實心彈／霰彈', era: '拿破崙戰爭', kind: 'artillery',
        caliberLabel: '12磅野戰砲', range: 740, minRange: 95, reloadTime: 9.0, projectileSpeed: 330,
        salvoCount: 4, spreadDeg: 4.5, damage: 29, cohesionDamage: 24, penetration: 58, splashRadius: 46, subsystemChance: 0.34, ammoDefault: -1,
      },
      ld_nap_cuirassier_charge: {
        id: 'ld_nap_cuirassier_charge', name: '胸甲重騎兵馬刀衝鋒', era: '拿破崙戰爭', kind: 'charge',
        caliberLabel: '胸甲騎衝', range: 78, minRange: 0, reloadTime: 6.5, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 50, cohesionDamage: 36, shockMorale: 28, penetration: 56, splashRadius: 16, subsystemChance: 0.35, ammoDefault: -1,
      },
    },
    templates: {
      ld_nap_old_guard: makeLandUnit({
        id: 'ld_nap_old_guard', name: '帝國近衛擲彈兵', era: '拿破崙戰爭', unitClass: '精銳線列步兵',
        len: 44, wid: 90, speed: 7.2, turn: 1.0, hp: 460, front: 38, flank: 18, rear: 9,
        weapons: [{ weaponId: 'ld_nap_guard_musket', mountArc: 'front' }],
      }),
      ld_nap_cuirassiers: makeLandUnit({
        id: 'ld_nap_cuirassiers', name: '胸甲重騎兵聯隊', era: '拿破崙戰爭', unitClass: '重騎兵',
        len: 54, wid: 66, speed: 13.8, turn: 1.12, hp: 440, front: 48, flank: 22, rear: 11, stance: 'wedge',
        weapons: [{ weaponId: 'ld_nap_cuirassier_charge', mountArc: 'front' }],
      }),
      ld_nap_voltigeurs: makeLandUnit({
        id: 'ld_nap_voltigeurs', name: '散兵獵兵營（Voltigeurs）', era: '拿破崙戰爭', unitClass: '散兵',
        len: 38, wid: 84, speed: 8.6, turn: 1.35, hp: 310, front: 24, flank: 14, rear: 8, stance: 'crane_wing',
        weapons: [{ weaponId: 'ld_nap_guard_musket', mountArc: 'front' }],
      }),
      ld_nap_grand_battery: makeLandUnit({
        id: 'ld_nap_grand_battery', name: '12 磅大砲兵連', era: '拿破崙戰爭', unitClass: '野戰砲兵',
        len: 46, wid: 68, speed: 4.4, turn: 0.62, hp: 250, front: 18, flank: 10, rear: 5,
        weapons: [{ weaponId: 'ld_nap_12lb_cannon', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'land_sengoku',
    domain: 'land',
    category: 'land',
    eraLabel: '日本戰國時期',
    title: '陸戰：日本戰國時期（長篠・關原）',
    summary: '足輕長槍隊、織田火繩鐵砲三段隊、武田赤備騎馬隊與本陣大筒隊。',
    weapons: {
      ld_sg_tanegashima: {
        id: 'ld_sg_tanegashima', name: '種子島火繩鐵砲齊射', era: '日本戰國時期', kind: 'volley',
        caliberLabel: '鐵砲三段擊', range: 205, minRange: 25, reloadTime: 5.6, projectileSpeed: 285,
        salvoCount: 8, spreadDeg: 7.5, damage: 10.5, cohesionDamage: 15, penetration: 42, splashRadius: 15, subsystemChance: 0.24, ammoDefault: -1,
      },
      ld_sg_akazonae_charge: {
        id: 'ld_sg_akazonae_charge', name: '武田赤備騎馬突擊', era: '日本戰國時期', kind: 'charge',
        caliberLabel: '赤備突擊', range: 76, minRange: 0, reloadTime: 6.4, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 48, cohesionDamage: 36, shockMorale: 26, penetration: 54, splashRadius: 16, subsystemChance: 0.36, ammoDefault: -1,
      },
    },
    templates: {
      ld_sg_ashigaru_yari: makeLandUnit({
        id: 'ld_sg_ashigaru_yari', name: '足輕長槍隊（槍衾）', era: '日本戰國時期', unitClass: '長槍步兵',
        len: 44, wid: 86, speed: 6.8, turn: 0.98, hp: 390, front: 40, flank: 18, rear: 9,
        weapons: [{ weaponId: 'ld_sg_akazonae_charge', mountArc: 'front' }],
      }),
      ld_sg_teppo_squad: makeLandUnit({
        id: 'ld_sg_teppo_squad', name: '火繩鐵砲隊（雜賀／織田）', era: '日本戰國時期', unitClass: '鐵砲隊',
        len: 40, wid: 86, speed: 6.8, turn: 1.0, hp: 310, front: 24, flank: 12, rear: 6,
        weapons: [{ weaponId: 'ld_sg_tanegashima', mountArc: 'front' }],
      }),
      ld_sg_akazonae_cav: makeLandUnit({
        id: 'ld_sg_akazonae_cav', name: '武田赤備騎馬隊', era: '日本戰國時期', unitClass: '精銳騎馬隊',
        len: 52, wid: 66, speed: 14.0, turn: 1.25, hp: 410, front: 44, flank: 20, rear: 10, stance: 'wedge',
        weapons: [{ weaponId: 'ld_sg_akazonae_charge', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'land_bakumatsu',
    domain: 'land',
    category: 'land',
    eraLabel: '日本幕末戰爭',
    title: '陸戰：日本幕末戊辰戰爭（1868–1869）',
    summary: '新式米涅／史奈德洋槍步兵、阿姆斯壯後裝線膛砲、白刃武士突擊隊與洋式騎兵。',
    weapons: {
      ld_bm_snider_rifle: {
        id: 'ld_bm_snider_rifle', name: '史奈德後裝洋槍齊射', era: '日本幕末戰爭', kind: 'volley',
        caliberLabel: '後裝洋槍', range: 350, minRange: 25, reloadTime: 4.4, projectileSpeed: 345,
        salvoCount: 8, spreadDeg: 5.2, damage: 11.5, cohesionDamage: 15, penetration: 40, splashRadius: 15, subsystemChance: 0.24, ammoDefault: -1,
      },
      ld_bm_armstrong_gun: {
        id: 'ld_bm_armstrong_gun', name: '阿姆斯壯後裝線膛砲', era: '日本幕末戰爭', kind: 'artillery',
        caliberLabel: '阿姆斯壯砲', range: 890, minRange: 105, reloadTime: 7.8, projectileSpeed: 375,
        salvoCount: 4, spreadDeg: 3.6, damage: 30, cohesionDamage: 25, penetration: 64, splashRadius: 48, subsystemChance: 0.36, ammoDefault: -1,
      },
      ld_bm_katana_charge: {
        id: 'ld_bm_katana_charge', name: '拔刀隊白刃決死突擊', era: '日本幕末戰爭', kind: 'charge',
        caliberLabel: '拔刀突擊', range: 65, minRange: 0, reloadTime: 5.0, projectileSpeed: 0,
        salvoCount: 1, spreadDeg: 0, damage: 52, cohesionDamage: 38, shockMorale: 30, penetration: 52, splashRadius: 14, subsystemChance: 0.35, ammoDefault: -1,
      },
    },
    templates: {
      ld_bm_modern_inf: makeLandUnit({
        id: 'ld_bm_modern_inf', name: '薩長／幕府新式洋槍步兵', era: '日本幕末戰爭', unitClass: '洋槍步兵',
        len: 44, wid: 88, speed: 7.4, turn: 1.05, hp: 370, front: 32, flank: 15, rear: 8,
        weapons: [{ weaponId: 'ld_bm_snider_rifle', mountArc: 'front' }],
      }),
      ld_bm_armstrong_art: makeLandUnit({
        id: 'ld_bm_armstrong_art', name: '阿姆斯壯後裝砲隊', era: '日本幕末戰爭', unitClass: '近代砲兵',
        len: 46, wid: 66, speed: 4.8, turn: 0.65, hp: 250, front: 18, flank: 10, rear: 5,
        weapons: [{ weaponId: 'ld_bm_armstrong_gun', mountArc: 'front' }],
      }),
      ld_bm_samurai_assault: makeLandUnit({
        id: 'ld_bm_samurai_assault', name: '新選組／白刃突擊武士隊', era: '日本幕末戰爭', unitClass: '白刃突擊隊',
        len: 42, wid: 68, speed: 10.8, turn: 1.4, hp: 380, front: 34, flank: 18, rear: 10, stance: 'wedge',
        weapons: [{ weaponId: 'ld_bm_katana_charge', mountArc: 'front' }],
      }),
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // SPACE & LOGH EXPANDED FLEET CLASSES
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'space_expanded',
    domain: 'space',
    category: 'space',
    eraLabel: '星海主力艦種擴充',
    title: '宇宙戰：全艦種擴充包（戰巡／航母／軌道砲艦）',
    summary: '補足原生牛頓宇宙戰艦種：高速戰列巡洋艦、宇宙無人機航母與長程磁軌支援艦。',
    weapons: {
      sp_railgun_lance: {
        id: 'sp_railgun_lance', name: '超長程電磁軌道砲', era: '星海紀元', kind: 'beam',
        caliberLabel: '軌道砲', range: 26000, minRange: 1500, reloadTime: 14, projectileSpeed: 1600,
        salvoCount: 2, spreadDeg: 1.2, damage: 110, cohesionDamage: 32, penetration: 118, splashRadius: 45, subsystemChance: 0.38, ammoDefault: -1,
      },
      sp_drone_wing: {
        id: 'sp_drone_wing', name: '宇宙無人突擊機群', era: '星海紀元', kind: 'plasma',
        caliberLabel: '無人機群', range: 19000, minRange: 400, reloadTime: 16, projectileSpeed: 680,
        salvoCount: 6, spreadDeg: 6.0, damage: 44, cohesionDamage: 24, penetration: 68, splashRadius: 38, subsystemChance: 0.3, ammoDefault: -1,
      },
    },
    templates: {
      sp_battlecruiser: makeSpaceShip({
        id: 'sp_battlecruiser', name: '高速戰列巡洋艦', era: '星海紀元', unitClass: '戰列巡洋艦',
        len: 210, wid: 48, speed: 95, turn: 0.52, hp: 860, front: 62, flank: 46, rear: 30,
        weapons: [{ weaponId: 'sp_railgun_lance', mountArc: 'front' }],
      }),
      sp_carrier: makeSpaceShip({
        id: 'sp_carrier', name: '星際無人機航空母艦', era: '星海紀元', unitClass: '宇宙航母',
        len: 230, wid: 62, speed: 68, turn: 0.38, hp: 780, front: 46, flank: 34, rear: 24,
        weapons: [{ weaponId: 'sp_drone_wing', mountArc: 'all' }],
      }),
      sp_rail_support: makeSpaceShip({
        id: 'sp_rail_support', name: '長程軌道砲支援艦', era: '星海紀元', unitClass: '狙擊支援艦',
        len: 175, wid: 36, speed: 74, turn: 0.48, hp: 520, front: 40, flank: 26, rear: 18,
        weapons: [{ weaponId: 'sp_railgun_lance', mountArc: 'front' }],
      }),
    },
  },
  {
    id: 'logh_expanded',
    domain: 'land',
    category: 'logh',
    eraLabel: '銀英宇宙戰擴充',
    title: '銀英式宇宙戰：要塞防禦・強襲巡洋・電子戰分隊',
    summary: '替銀英式套殼宇宙戰補齊要塞防禦分艦隊、高速強襲巡洋分隊與電子干擾支援分隊。',
    weapons: {
      logh_fortress_beam: {
        id: 'logh_fortress_beam', name: '要塞級重型中子光束主砲', era: '宇宙曆', kind: 'beam',
        caliberLabel: '要塞主砲', range: 1550, minRange: 120, reloadTime: 11.5, projectileSpeed: 760,
        salvoCount: 4, spreadDeg: 3.5, damage: 46, cohesionDamage: 24, penetration: 84, splashRadius: 55, subsystemChance: 0.35, ammoDefault: -1,
      },
      logh_assault_salvo: {
        id: 'logh_assault_salvo', name: '強襲巡洋艦高速連射砲', era: '宇宙曆', kind: 'beam',
        caliberLabel: '巡洋連射砲', range: 1180, minRange: 80, reloadTime: 4.8, projectileSpeed: 720,
        salvoCount: 6, spreadDeg: 5.0, damage: 15, cohesionDamage: 13, penetration: 50, splashRadius: 24, subsystemChance: 0.24, ammoDefault: -1,
      },
    },
    templates: {
      logh_fortress_div: makeSpaceShip({
        id: 'logh_fortress_div', name: '要塞防禦重砲分艦隊', era: '宇宙曆', unitClass: '要塞防禦群',
        domain: 'land', stance: 'circular', len: 135, wid: 135, speed: 12, turn: 0.42, hp: 1150, front: 78, flank: 72, rear: 60,
        weapons: [{ weaponId: 'logh_fortress_beam', mountArc: 'all' }],
      }),
      logh_assault_cruiser_div: makeSpaceShip({
        id: 'logh_assault_cruiser_div', name: '高速強襲巡洋分艦隊', era: '宇宙曆', unitClass: '強襲巡洋群',
        domain: 'land', stance: 'spindle', len: 115, wid: 96, speed: 30, turn: 0.95, hp: 580, front: 46, flank: 26, rear: 16,
        weapons: [{ weaponId: 'logh_assault_salvo', mountArc: 'front' }],
      }),
      logh_ew_support_div: makeSpaceShip({
        id: 'logh_ew_support_div', name: '電子戰與補給支援分艦隊', era: '宇宙曆', unitClass: '支援艦隊',
        domain: 'land', stance: 'square_line', len: 110, wid: 105, speed: 22, turn: 0.8, hp: 540, front: 38, flank: 28, rear: 20,
        weapons: [{ weaponId: 'logh_assault_salvo', mountArc: 'all' }],
      }),
    },
  },
];

/**
 * Merges a selected historical/space era's weapons & unit templates into the target DataPack.
 */
export function importEraIntoPack(pack: DataPack, eraId: string): { addedTemplates: number; addedWeapons: number; title: string } | null {
  const era = ERA_CATALOG.find((e) => e.id === eraId);
  if (!era) return null;
  let addedWeapons = 0;
  let addedTemplates = 0;
  for (const [wid, spec] of Object.entries(era.weapons)) {
    if (!pack.weapons[wid]) addedWeapons++;
    pack.weapons[wid] = JSON.parse(JSON.stringify(spec)) as WeaponSpec;
  }
  const fallbackStance = Object.keys(pack.formations)[0] ?? 'line';
  for (const [tid, tpl] of Object.entries(era.templates)) {
    if (!pack.templates[tid]) addedTemplates++;
    const cloned = JSON.parse(JSON.stringify(tpl)) as UnitTemplate;
    if (!pack.formations[cloned.defaultStance]) {
      cloned.defaultStance = fallbackStance;
    }
    pack.templates[tid] = cloned;
  }
  return { addedTemplates, addedWeapons, title: era.title };
}
