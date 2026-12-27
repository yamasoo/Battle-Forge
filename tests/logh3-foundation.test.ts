import { describe, expect, it } from 'vitest';
import {
  areNodesAdjacent,
  countUndirectedEdges,
  findShortestNodePath,
  resolveTacticalEntryPoint,
  type StrategicGraph,
} from '../src/strategy/graph';
import {
  projectFormationPositions,
  projectSlotOffset,
  type FormationSlotTable,
} from '../src/tactical/formationSlots';
import { canInspectEnemyDetail, resolveIntelLevel } from '../src/tactical/intelLevel';
import {
  computeAttackEllipseK,
  computeFleetMobility,
  computeUnitStrength,
  effectiveAdmiralStats,
  findPublicExportViolations,
  lookupGrowthRatePerMille,
  resolveSubstituteShipKind,
} from '../src/logh3/rules';
import type { Logh3Admiral, Logh3Pack } from '../src/logh3/types';

describe('BF-reusable strategic graph primitives', () => {
  const miniGraph: StrategicGraph = {
    nodes: [
      { id: 0, name: 'Valhalla' },
      { id: 1, name: 'Iserlohn' },
      { id: 2, name: 'Phezzan' },
      { id: 3, name: 'Barat' },
    ],
    adjacency: [[1, 2], [0, 3], [0, 3], [1, 2]],
    entryPoints: {
      1: [
        { fromNodeId: 0, x: 300, y: 200 },
        { fromNodeId: 3, x: 1700, y: 1800 },
      ],
    },
  };

  it('counts undirected edges and checks adjacency', () => {
    expect(countUndirectedEdges(miniGraph.adjacency)).toBe(4);
    expect(areNodesAdjacent(miniGraph, 0, 1)).toBe(true);
    expect(areNodesAdjacent(miniGraph, 0, 3)).toBe(false);
  });

  it('computes shortest path and respects passability predicate', () => {
    expect(findShortestNodePath(miniGraph, 0, 3)).toEqual([0, 1, 3]);
    expect(findShortestNodePath(miniGraph, 0, 3, (id) => id !== 1)).toEqual([0, 2, 3]);
  });

  it('resolves directional tactical entry points', () => {
    expect(resolveTacticalEntryPoint(miniGraph, 1, 3)).toEqual({ fromNodeId: 3, x: 1700, y: 1800 });
    expect(resolveTacticalEntryPoint(miniGraph, 1, 99)).toEqual({ fromNodeId: 0, x: 300, y: 200 });
  });
});

describe('BF-reusable formation slots and progressive intel', () => {
  const table: FormationSlotTable = {
    centreIndex: 0,
    slots: [
      { index: 0, x: 0, y: 0 },
      { index: 1, x: 64, y: 0 },
      { index: 2, x: 0, y: 32 },
    ],
  };

  it('projects local offsets with heading rotation', () => {
    const east = projectSlotOffset(100, 100, 0, { x: 64, y: 0 });
    expect(east.x).toBeCloseTo(164);
    expect(east.y).toBeCloseTo(100);

    const south = projectSlotOffset(100, 100, Math.PI / 2, { x: 64, y: 0 });
    expect(south.x).toBeCloseTo(100);
    expect(south.y).toBeCloseTo(164);

    const positions = projectFormationPositions(0, 0, 0, table, [
      { unitId: 'flag', slotIndex: 0 },
      { unitId: 'van', slotIndex: 1 },
    ]);
    expect(positions).toHaveLength(2);
    expect(positions[1]).toMatchObject({ unitId: 'van', x: 64, y: 0 });
  });

  it('resolves progressive intel levels 0..3', () => {
    expect(resolveIntelLevel(1200, 1000)).toBe(0);
    expect(resolveIntelLevel(800, 1000)).toBe(1);
    expect(resolveIntelLevel(500, 1000)).toBe(2);
    expect(resolveIntelLevel(200, 1000)).toBe(3);
    expect(canInspectEnemyDetail(2)).toBe(false);
    expect(canInspectEnemyDetail(3)).toBe(true);
  });
});

describe('LOGH3 Phase 2 core rules', () => {
  const reinhardt: Pick<Logh3Admiral, 'stats'> = {
    stats: {
      leadership: 138,
      movement: 110,
      turning: 118,
      administration: 100,
      beam: 119,
      missile: 114,
      fighter: 110,
      defense: 117,
      occupation: 126,
      operation: 115,
    },
  };

  const kircheis: Pick<Logh3Admiral, 'stats'> = {
    stats: {
      leadership: 110,
      movement: 108,
      turning: 105,
      administration: 120,
      beam: 112,
      missile: 118,
      fighter: 111,
      defense: 110,
      occupation: 116,
      operation: 113,
    },
  };

  it('takes per-stat max between admiral and adjutant', () => {
    const merged = effectiveAdmiralStats(reinhardt, kircheis);
    expect(merged.leadership).toBe(138);
    expect(merged.administration).toBe(120);
    expect(merged.missile).toBe(118);
    expect(merged.operation).toBe(115);
  });

  it('matches Reinhardt fleet mobility oracle samples (98 / 95 / 81)', () => {
    expect(computeFleetMobility(reinhardt, null, 2)).toBe(98);
    expect(computeFleetMobility(reinhardt, null, 3)).toBe(95);
    expect(computeFleetMobility(reinhardt, null, 8)).toBe(81);
  });

  it('computes ship unit strength, attack ellipse K, substitute fallback, and growth rate', () => {
    expect(computeUnitStrength(0, 3000, 3000)).toBe(4000);
    expect(computeUnitStrength(4, 1500, 3000)).toBe(1000);
    expect(computeAttackEllipseK(100, 95, Math.PI / 2, 100)).toBeCloseTo(90.25, 2);

    const sub = resolveSubstituteShipKind(
      0,
      [0, 3000, 4000, 0, 0, 0, 0],
      [3000, 3000, 4000, 2000, 3000, 3000, 1000],
      [[1, 2, 4, 3, 5, 6]],
    );
    expect(sub).toBe(1);

    const growthTable = [
      { threshold: 0, ratePerMille: 90 },
      { threshold: 1000, ratePerMille: 82 },
      { threshold: 2000, ratePerMille: 74 },
    ];
    expect(lookupGrowthRatePerMille(1500, 5000, growthTable)).toBe(82);
    expect(lookupGrowthRatePerMille(1500, 2000, growthTable)).toBe(123);
  });

  it('flags localOnly assets in the public export safety gate', () => {
    const samplePack: Logh3Pack = {
      schemaVersion: 1,
      mode: 'turn_based',
      strategicGraph: { nodes: [], adjacency: [] },
      formationSlots: { centreIndex: 0, slots: [] },
      formations: [],
      compositionTemplates: [],
      shipKinds: [[], []],
      strengthWeights: [],
      mobilityTable: [],
      substituteOrders: [],
      admirals: [],
      regions796: [],
      growthTable: [],
      advanceRoutes: { empire: [], alliance: [] },
      assets: [
        {
          id: 'original_admiral_dtx',
          kind: 'original_data',
          path: 'original/ADMIRAL.DTX',
          localOnly: true,
        },
        {
          id: 'clean_ui_theme',
          kind: 'material',
          path: 'assets/clean-theme.json',
          localOnly: false,
        },
      ],
    };
    const violations = findPublicExportViolations(samplePack);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('original_admiral_dtx');
  });
});
