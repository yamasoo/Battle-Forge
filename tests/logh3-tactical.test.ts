import { describe, expect, it } from 'vitest';
import { resolveFlagshipTransfer } from '../src/tactical/flagshipTransfer';
import type { FormationSlotTable } from '../src/tactical/formationSlots';
import type { StrategicGraph } from '../src/strategy/graph';
import type { Logh3Admiral, Logh3FormationTemplate, Logh3ShipKindSpec } from '../src/logh3/types';
import { Logh3TacticalMap, LOGH3_WORLD_H, LOGH3_WORLD_W } from '../src/logh3/tactical/map';
import { buildTacticalFleet, totalFleetShips, totalFleetStrength } from '../src/logh3/tactical/fleetOrg';
import { LOGH3_PHASE_ORDER, Logh3BattleEngine } from '../src/logh3/tactical/phaseEngine';
import { runLogh3TacticalAI } from '../src/logh3/tactical/ai';

const SAMPLE_SLOTS: FormationSlotTable = {
  centreIndex: 20,
  slots: Array.from({ length: 41 }, (_, i) => ({
    index: i,
    x: (2 - Math.floor(i / 10)) * 32,
    y: ((i % 10) - 4) * 16,
  })),
};

const SAMPLE_SHIP_KINDS: Logh3ShipKindSpec[] = [
  { kind: 0, code: 'B', name: '戰艦', fullShips: 3000, semiMajor: 100, semiMinor: 95, eccentricity: 0.31, semiLatusRectum: 90, strengthWeight: 4 },
  { kind: 1, code: 'H', name: '高速戰艦', fullShips: 3000, semiMajor: 95, semiMinor: 85, eccentricity: 0.45, semiLatusRectum: 76, strengthWeight: 3 },
  { kind: 2, code: 'C', name: '巡航艦', fullShips: 4000, semiMajor: 85, semiMinor: 80, eccentricity: 0.34, semiLatusRectum: 75, strengthWeight: 3 },
  { kind: 3, code: 'A', name: '航空母艦', fullShips: 2000, semiMajor: 240, semiMinor: 180, eccentricity: 0.66, semiLatusRectum: 135, strengthWeight: 3 },
  { kind: 4, code: 'D', name: '驅逐艦', fullShips: 3000, semiMajor: 80, semiMinor: 75, eccentricity: 0.35, semiLatusRectum: 70, strengthWeight: 2 },
  { kind: 5, code: 'T', name: '運補艦', fullShips: 3000, semiMajor: 60, semiMinor: 57, eccentricity: 0.31, semiLatusRectum: 54, strengthWeight: 1 },
  { kind: 6, code: 'E', name: '修護艦', fullShips: 1000, semiMajor: 60, semiMinor: 58, eccentricity: 0.25, semiLatusRectum: 56, strengthWeight: 3 },
  { kind: 7, code: 'P', name: '偵察艦', fullShips: 1, semiMajor: 50, semiMinor: 50, eccentricity: 0, semiLatusRectum: 50, strengthWeight: 0 },
];

const SAMPLE_FORMATION: Logh3FormationTemplate = {
  index: 1,
  name: '紡錘',
  pairs: [
    [0, 20],
    [0, 11],
    [1, 15],
    [2, 16],
    [5, 25],
    [6, 26],
  ],
};

const SUBSTITUTE_ORDERS: number[][] = [
  [1, 2, 4, 3, 5, 6],
  [2, 4, 0, 3, 5, 6],
  [1, 4, 0, 3, 5, 6],
  [0, 2, 4, 6, 5, 1],
  [2, 1, 0, 6, 5, 3],
  [6, 0, 2, 4, 3, 1],
  [5, 0, 2, 4, 3, 1],
];

function makeAdmiral(id: number, faction: 0 | 1, name: string, op = 115): Logh3Admiral {
  return {
    id,
    faction,
    name,
    alive: true,
    fleetSlot: id,
    statusFlags: 0,
    regionId: 0,
    stats: {
      leadership: 120,
      movement: 112,
      turning: 110,
      administration: 100,
      beam: 118,
      missile: 112,
      fighter: 108,
      defense: 115,
      occupation: 110,
      operation: op,
    },
  };
}

describe('BF-reusable flagship transfer rule', () => {
  const candidates = [
    { id: 'sq_1', alive: true, count: 1800, eligible: true },
    { id: 'sq_2', alive: true, count: 2900, eligible: true },
    { id: 'sq_3', alive: true, count: 4000, eligible: false }, // cruiser, not eligible
  ];

  it('transfers to largest eligible capital ship when roll succeeds or guaranteed', () => {
    const muller = resolveFlagshipTransfer(candidates, { baseChance: 0.25, guaranteed: true }, 0.99);
    expect(muller).toMatchObject({ transferred: true, newFlagshipId: 'sq_2', reason: 'transferred' });

    const lucky = resolveFlagshipTransfer(candidates, { baseChance: 0.25 }, 0.1);
    expect(lucky).toMatchObject({ transferred: true, newFlagshipId: 'sq_2' });

    const unlucky = resolveFlagshipTransfer(candidates, { baseChance: 0.25 }, 0.5);
    expect(unlucky).toMatchObject({ transferred: false, newFlagshipId: null, reason: 'roll_failed' });
  });

  it('fails when no eligible capital ship survives', () => {
    const res = resolveFlagshipTransfer(
      [{ id: 'sq_3', alive: true, count: 4000, eligible: false }],
      { baseChance: 0.25, guaranteed: true },
      0.0,
    );
    expect(res).toMatchObject({ transferred: false, reason: 'no_eligible_unit' });
  });
});

describe('LOGH3 tactical map & fleet organization', () => {
  it('checks 128x102 bounds, LOS occlusion, and directional entry points', () => {
    const map = Logh3TacticalMap.createOpen(13, [{ col: 60, row: 40, w: 4, h: 20 }]);
    expect(map.worldW).toBe(LOGH3_WORLD_W);
    expect(map.worldH).toBe(LOGH3_WORLD_H);
    expect(map.isPassable(61 * 16, 45 * 20)).toBe(false);
    expect(map.hasLineOfSight(50 * 16, 45 * 20, 70 * 16, 45 * 20)).toBe(false);
    expect(map.hasLineOfSight(50 * 16, 10 * 20, 70 * 16, 10 * 20)).toBe(true);

    const graph: StrategicGraph = {
      nodes: [
        { id: 12, name: 'West' },
        { id: 13, name: 'Iserlohn' },
      ],
      adjacency: [[13], [12]],
      entryPoints: {
        13: [{ fromNodeId: 12, col: 20, row: 50, x: 320, y: 1000 }],
      },
    };
    expect(map.entryFor(graph, 12)).toMatchObject({ x: 320, y: 1000 });
  });

  it('builds a fleet from stock with substitute fallback and deducts stock', () => {
    const stock = [3000, 9000, 4000, 0, 0, 3000, 1000]; // only 1 battleship group; 2nd slot falls back to fast battleship
    const fleet = buildTacticalFleet({
      id: 'emp_1',
      name: '第１艦隊',
      faction: 0,
      admiral: makeAdmiral(0, 0, '萊因哈特', 115),
      x: 400,
      y: 1000,
      headingRad: 0,
      formation: SAMPLE_FORMATION,
      slotTable: SAMPLE_SLOTS,
      shipKinds: SAMPLE_SHIP_KINDS,
      stockByKind: stock,
      substituteOrders: SUBSTITUTE_ORDERS,
    });

    expect(fleet.squadrons).toHaveLength(6);
    expect(fleet.squadrons[0].shipKind).toBe(0);
    expect(fleet.squadrons[1].shipKind).toBe(1); // substituted from B -> H
    expect(stock[0]).toBe(0);
    expect(stock[1]).toBe(3000);
    expect(totalFleetShips(fleet)).toBe(3000 + 3000 + 3000 + 4000 + 3000 + 1000);
    expect(totalFleetStrength(fleet)).toBeGreaterThan(0);
  });
});

describe('LOGH3 5-phase turn engine & tactical AI', () => {
  function createDuelEngine(seed = 79601) {
    const map = Logh3TacticalMap.createOpen(8);
    const empStock = [15000, 12000, 16000, 4000, 6000, 6000, 2000];
    const allStock = [15000, 12000, 16000, 4000, 6000, 6000, 2000];

    const empFleet = buildTacticalFleet({
      id: 'emp_1',
      name: '帝國第１艦隊',
      faction: 0,
      admiral: makeAdmiral(0, 0, '萊因哈特', 115),
      guaranteedFlagshipTransfer: true,
      x: 500,
      y: 1000,
      headingRad: 0,
      formation: SAMPLE_FORMATION,
      slotTable: SAMPLE_SLOTS,
      shipKinds: SAMPLE_SHIP_KINDS,
      stockByKind: empStock,
      substituteOrders: SUBSTITUTE_ORDERS,
    });

    const allFleet = buildTacticalFleet({
      id: 'all_13',
      name: '同盟第１３艦隊',
      faction: 1,
      admiral: makeAdmiral(40, 1, '楊威利', 115),
      x: 1350,
      y: 1000,
      headingRad: Math.PI,
      formation: SAMPLE_FORMATION,
      slotTable: SAMPLE_SLOTS,
      shipKinds: SAMPLE_SHIP_KINDS,
      stockByKind: allStock,
      substituteOrders: SUBSTITUTE_ORDERS,
    });

    return new Logh3BattleEngine({
      map,
      slotTable: SAMPLE_SLOTS,
      shipKinds: [SAMPLE_SHIP_KINDS, SAMPLE_SHIP_KINDS],
      fleets: [empFleet, allFleet],
      seed,
    });
  }

  it('steps through all 5 phases in exact order and advances turns with AI', () => {
    const engine = createDuelEngine(79601);
    runLogh3TacticalAI(engine, 0);
    runLogh3TacticalAI(engine, 1);

    const executedPhases: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      executedPhases.push(engine.stepPhase());
    }
    expect(executedPhases).toEqual([...LOGH3_PHASE_ORDER]);
    expect(engine.turn).toBe(2);

    // Run 4 more full turns with AI so fleets close, spot, and engage
    for (let t = 0; t < 4 && !engine.ended; t += 1) {
      runLogh3TacticalAI(engine, 0);
      runLogh3TacticalAI(engine, 1);
      engine.stepTurn();
    }

    expect(engine.turn).toBeGreaterThanOrEqual(5);
    expect(engine.getIntelLevel(0, 'all_13')).toBeGreaterThanOrEqual(1);
    expect(engine.events.some((e) => e.kind === 'moved')).toBe(true);
    expect(engine.events.some((e) => e.kind === 'volley')).toBe(true);
  });

  it('triggers flagship transfer on flagship loss in cleanup phase', () => {
    const engine = createDuelEngine(79601);
    const emp = engine.fleets[0];
    // Destroy flagship squadron manually and advance to cleanup
    emp.squadrons[0].ships = 0;
    emp.squadrons[0].alive = false;

    engine.stepTurn();

    expect(emp.alive).toBe(true);
    expect(emp.squadrons[0].isFlagship).toBe(false);
    expect(emp.squadrons.some((s) => s.isFlagship && s.alive)).toBe(true);
    expect(engine.events.some((e) => e.kind === 'flagship_transfer')).toBe(true);
  });

  it('is deterministic across identical seeds', () => {
    const run = () => {
      const eng = createDuelEngine(424242);
      for (let t = 0; t < 5 && !eng.ended; t += 1) {
        runLogh3TacticalAI(eng, 0);
        runLogh3TacticalAI(eng, 1);
        eng.stepTurn();
      }
      return eng.fleets.map((f) => ({
        id: f.id,
        x: Math.round(f.x),
        y: Math.round(f.y),
        ships: totalFleetShips(f),
      }));
    };
    expect(run()).toEqual(run());
  });

  it('fires fortress gun at nearby enemy fleets and captures sites via occupy order', () => {
    const engine = createDuelEngine(79688);
    // Add an Alliance fortress near Empire fleet and a neutral planet near Alliance fleet
    engine.sites.push(
      {
        id: 33,
        name: '伊謝爾倫要塞',
        owner: 1,
        isFortress: true,
        defence: 12800,
        maxDefence: 12800,
        x: 780,
        y: 1000,
        gunRange: 520,
        gunPower: 1400,
      },
      {
        id: 99,
        name: '邊境補給星',
        owner: 2,
        isFortress: false,
        defence: 1200,
        maxDefence: 4000,
        x: 1320,
        y: 1000,
      },
    );

    const empShipsBefore = totalFleetShips(engine.fleets[0]);
    engine.setFleetOrder('all_13', { kind: 'occupy', targetSiteId: 99, targetX: 1320, targetY: 1000 });
    engine.stepTurn();

    expect(totalFleetShips(engine.fleets[0])).toBeLessThan(empShipsBefore);
    expect(engine.events.some((e) => e.kind === 'fortress_gun')).toBe(true);
    expect(engine.sites[1].owner).toBe(1);
    expect(engine.events.some((e) => e.kind === 'site_captured')).toBe(true);
  });
});
