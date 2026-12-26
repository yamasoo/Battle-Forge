import type { FormationSlotTable } from '../../tactical/formationSlots';
import type {
  Logh3Admiral,
  Logh3FormationTemplate,
  Logh3Pack,
  Logh3ShipKindSpec,
} from '../types';
import { buildTacticalFleet } from './fleetOrg';
import { Logh3TacticalMap } from './map';
import { Logh3BattleEngine } from './phaseEngine';

/** Clean-room 41-slot symmetric formation grid (centre = index 20). */
export const CLEAN_SLOT_TABLE: FormationSlotTable = {
  centreIndex: 20,
  slots: [
    { index: 0, x: 64, y: -64 }, { index: 1, x: 64, y: -32 }, { index: 2, x: 64, y: 0 }, { index: 3, x: 64, y: 32 }, { index: 4, x: 64, y: 64 },
    { index: 5, x: 48, y: -48 }, { index: 6, x: 48, y: -16 }, { index: 7, x: 48, y: 16 }, { index: 8, x: 48, y: 48 },
    { index: 9, x: 32, y: -64 }, { index: 10, x: 32, y: -32 }, { index: 11, x: 32, y: 0 }, { index: 12, x: 32, y: 32 }, { index: 13, x: 32, y: 64 },
    { index: 14, x: 16, y: -48 }, { index: 15, x: 16, y: -16 }, { index: 16, x: 16, y: 16 }, { index: 17, x: 16, y: 48 },
    { index: 18, x: 0, y: -64 }, { index: 19, x: 0, y: -32 }, { index: 20, x: 0, y: 0 }, { index: 21, x: 0, y: 32 }, { index: 22, x: 0, y: 64 },
    { index: 23, x: -16, y: -48 }, { index: 24, x: -16, y: -16 }, { index: 25, x: -16, y: 16 }, { index: 26, x: -16, y: 48 },
    { index: 27, x: -32, y: -64 }, { index: 28, x: -32, y: -32 }, { index: 29, x: -32, y: 0 }, { index: 30, x: -32, y: 32 }, { index: 31, x: -32, y: 64 },
    { index: 32, x: -48, y: -48 }, { index: 33, x: -48, y: -16 }, { index: 34, x: -48, y: 16 }, { index: 35, x: -48, y: 48 },
    { index: 36, x: -64, y: -64 }, { index: 37, x: -64, y: -32 }, { index: 38, x: -64, y: 0 }, { index: 39, x: -64, y: 32 }, { index: 40, x: -64, y: 64 },
  ],
};

export const CLEAN_SHIP_KINDS: Logh3ShipKindSpec[] = [
  { kind: 0, code: 'B', name: '戰艦', fullShips: 3000, semiMajor: 100, semiMinor: 95, eccentricity: 0.312, semiLatusRectum: 90, strengthWeight: 4 },
  { kind: 1, code: 'H', name: '高速戰艦', fullShips: 3000, semiMajor: 95, semiMinor: 85, eccentricity: 0.447, semiLatusRectum: 76, strengthWeight: 3 },
  { kind: 2, code: 'C', name: '巡航艦', fullShips: 4000, semiMajor: 85, semiMinor: 80, eccentricity: 0.338, semiLatusRectum: 75, strengthWeight: 3 },
  { kind: 3, code: 'A', name: '航空母艦', fullShips: 2000, semiMajor: 240, semiMinor: 180, eccentricity: 0.661, semiLatusRectum: 135, strengthWeight: 3 },
  { kind: 4, code: 'D', name: '驅逐艦', fullShips: 3000, semiMajor: 80, semiMinor: 75, eccentricity: 0.35, semiLatusRectum: 70, strengthWeight: 2 },
  { kind: 5, code: 'T', name: '運補艦', fullShips: 3000, semiMajor: 60, semiMinor: 57, eccentricity: 0.312, semiLatusRectum: 54, strengthWeight: 1 },
  { kind: 6, code: 'E', name: '修護艦', fullShips: 1000, semiMajor: 60, semiMinor: 58, eccentricity: 0.256, semiLatusRectum: 56, strengthWeight: 3 },
  { kind: 7, code: 'P', name: '偵察艦', fullShips: 1, semiMajor: 50, semiMinor: 50, eccentricity: 0, semiLatusRectum: 50, strengthWeight: 0 },
];

const CLEAN_FORMATIONS: Logh3FormationTemplate[] = [
  {
    index: 1,
    name: '紡錘陣',
    pairs: [
      [0, 20], [0, 11], [1, 6], [1, 7], [2, 15], [2, 16], [4, 24], [5, 29], [6, 33],
    ],
  },
  {
    index: 2,
    name: '鶴翼半月陣',
    pairs: [
      [0, 20], [0, 10], [0, 12], [2, 5], [2, 8], [3, 29], [4, 14], [4, 17], [5, 34],
    ],
  },
];

const CLEAN_SUBSTITUTE: number[][] = [
  [1, 2, 4, 3, 5, 6],
  [2, 4, 0, 3, 5, 6],
  [1, 4, 0, 3, 5, 6],
  [0, 2, 4, 6, 5, 1],
  [2, 1, 0, 6, 5, 3],
  [6, 0, 2, 4, 3, 1],
  [5, 0, 2, 4, 3, 1],
];

function makeDemoAdmiral(
  id: number,
  faction: 0 | 1,
  name: string,
  flagship: string,
  stats: Logh3Admiral['stats'],
): Logh3Admiral {
  return {
    id,
    faction,
    name,
    flagship,
    alive: true,
    fleetSlot: id,
    statusFlags: 0,
    regionId: 8,
    stats,
  };
}

/**
 * Create a clean-room playable 4-fleet LOGH3 turn-based skirmish.
 * Uses `pack` tables when provided, otherwise falls back to clean-room defaults.
 */
export function createDemoLogh3Battle(pack?: Logh3Pack, seed = 79610): Logh3BattleEngine {
  const slotTable = pack?.formationSlots ?? CLEAN_SLOT_TABLE;
  const shipKinds: [readonly Logh3ShipKindSpec[], readonly Logh3ShipKindSpec[]] = pack
    ? [pack.shipKinds[0], pack.shipKinds[1]]
    : [CLEAN_SHIP_KINDS, CLEAN_SHIP_KINDS];
  const formations = pack?.formations && pack.formations.length >= 3 ? pack.formations : CLEAN_FORMATIONS;
  const substituteOrders = pack?.substituteOrders ?? CLEAN_SUBSTITUTE;

  // Load real MAP08.CMP (Iserlohn Corridor) when local pack is imported; otherwise clean-room belts
  const map = Logh3TacticalMap.fromPack(pack, 8, [
    { col: 56, row: 24, w: 6, h: 16 },
    { col: 66, row: 58, w: 6, h: 18 },
    { col: 36, row: 64, w: 8, h: 8 },
    { col: 84, row: 28, w: 8, h: 8 },
  ]);

  const empStock = [30000, 24000, 32000, 8000, 18000, 12000, 4000];
  const allStock = [30000, 24000, 32000, 8000, 18000, 12000, 4000];

  const empAdm1 =
    pack?.admirals[0] ??
    makeDemoAdmiral(0, 0, '帝國本隊司令', '白銀旗艦', {
      leadership: 138, movement: 112, turning: 118, administration: 102,
      beam: 120, missile: 114, fighter: 110, defense: 118, occupation: 126, operation: 115,
    });
  const empAdj1 =
    pack?.admirals[1] ??
    makeDemoAdmiral(1, 0, '帝國首席副官', '紅蓮戰艦', {
      leadership: 114, movement: 110, turning: 108, administration: 120,
      beam: 114, missile: 118, fighter: 112, defense: 112, occupation: 116, operation: 113,
    });
  const empAdm2 =
    pack?.admirals[2] ??
    makeDemoAdmiral(2, 0, '疾風前鋒提督', '蒼狼號', {
      leadership: 122, movement: 126, turning: 122, administration: 96,
      beam: 116, missile: 106, fighter: 104, defense: 112, occupation: 114, operation: 112,
    });

  const allAdm1 =
    pack?.admirals[40] ??
    makeDemoAdmiral(40, 1, '同盟防禦智將', '休伯利安級', {
      leadership: 134, movement: 110, turning: 120, administration: 98,
      beam: 118, missile: 116, fighter: 118, defense: 124, occupation: 110, operation: 116,
    });
  const allAdm2 =
    pack?.admirals[41] ??
    makeDemoAdmiral(41, 1, '同盟突擊艦隊將領', '長戟號', {
      leadership: 116, movement: 114, turning: 110, administration: 95,
      beam: 114, missile: 112, fighter: 108, defense: 108, occupation: 106, operation: 108,
    });

  const fSpindle = formations[1] ?? formations[0];
  const fCrescent = formations[2] ?? formations[formations.length - 1];

  const emp1 = buildTacticalFleet({
    id: 'emp_1',
    name: '帝國第１艦隊',
    faction: 0,
    admiral: empAdm1,
    adjutant: empAdj1,
    guaranteedFlagshipTransfer: true,
    x: 420,
    y: 820,
    headingRad: 0,
    formation: fSpindle,
    slotTable,
    shipKinds: shipKinds[0],
    stockByKind: empStock,
    substituteOrders,
    mobilityTable: pack?.mobilityTable,
  });

  const emp2 = buildTacticalFleet({
    id: 'emp_2',
    name: '帝國第２艦隊',
    faction: 0,
    admiral: empAdm2,
    x: 480,
    y: 1220,
    headingRad: -0.15,
    formation: fSpindle,
    slotTable,
    shipKinds: shipKinds[0],
    stockByKind: empStock,
    substituteOrders,
    mobilityTable: pack?.mobilityTable,
  });

  const all1 = buildTacticalFleet({
    id: 'all_13',
    name: '同盟第１３艦隊',
    faction: 1,
    admiral: allAdm1,
    x: 1560,
    y: 920,
    headingRad: Math.PI,
    formation: fCrescent,
    slotTable,
    shipKinds: shipKinds[1],
    stockByKind: allStock,
    substituteOrders,
    mobilityTable: pack?.mobilityTable,
  });

  const all2 = buildTacticalFleet({
    id: 'all_2',
    name: '同盟第２艦隊',
    faction: 1,
    admiral: allAdm2,
    x: 1500,
    y: 1280,
    headingRad: Math.PI + 0.15,
    formation: fSpindle,
    slotTable,
    shipKinds: shipKinds[1],
    stockByKind: allStock,
    substituteOrders,
    mobilityTable: pack?.mobilityTable,
  });

  return new Logh3BattleEngine({
    map,
    slotTable,
    shipKinds,
    mobilityTable: pack?.mobilityTable,
    fleets: [emp1, emp2, all1, all2],
    sites: [
      {
        id: 33,
        name: '伊謝爾倫要塞',
        owner: 1,
        isFortress: true,
        defence: 12800,
        maxDefence: 12800,
        x: 1120,
        y: 960,
        gunRange: 520,
        gunPower: 1400,
      },
      {
        id: 1,
        name: '前哨補給星',
        owner: 2,
        isFortress: false,
        defence: 4200,
        maxDefence: 4200,
        x: 840,
        y: 1180,
      },
    ],
    seed,
  });
}
