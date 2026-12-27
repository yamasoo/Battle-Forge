import { describe, expect, it } from 'vitest';
import {
  applyBattleHandoffToCampaign,
  stepStrategicFleetMovements,
  type StrategicFleetUnit,
} from '../src/strategy/campaign';
import { validateStrategicScenarioSpec } from '../src/strategy/scenario';
import type { StrategicGraph } from '../src/strategy/graph';
import { LOGH3_NOVEL_SCENARIOS } from '../src/logh3/campaign/scenarios';
import {
  createInitialLogh3Campaign,
  deserializeLogh3Campaign,
  LOGH3_REGION_ISERLOHN,
  LOGH3_REGION_PHEZZAN,
  serializeLogh3Campaign,
} from '../src/logh3/campaign/state';
import { runMonthlyRollover } from '../src/logh3/campaign/monthly';
import { computeStrategicPostureCode, runLogh3StrategicAI } from '../src/logh3/campaign/ai';
import {
  commitTacticalBattleToCampaign,
  createTacticalBattleFromEncounter,
} from '../src/logh3/campaign/handoff';
import {
  commissionNewFleet,
  estimateMonthlyBuildCost,
  getIdleAdmirals,
  reassignFleetCommanders,
  setFactionBuildPlan,
  setFactionTaxRate,
  setStrategicFleetFormation,
} from '../src/logh3/campaign/domestic';
import { runLogh3TacticalAI } from '../src/logh3/tactical/ai';

describe('BF-reusable strategic campaign movement & handoff', () => {
  it('advances fleets along shortest path, detects encounters, and applies handoff writeback', () => {
    const graph: StrategicGraph = {
      nodes: [
        { id: 0, name: 'A', owner: 0 },
        { id: 1, name: 'B', owner: 2 },
        { id: 2, name: 'C', owner: 1 },
      ],
      adjacency: [[1], [0, 2], [1]],
    };
    const fleets: StrategicFleetUnit[] = [
      {
        id: 'f0',
        name: 'Blue 1',
        faction: 0,
        regionId: 0,
        previousRegionId: 0,
        destinationRegionId: 1,
        shipsByKind: [3000],
        alive: true,
      },
      {
        id: 'f1',
        name: 'Red 1',
        faction: 1,
        regionId: 2,
        previousRegionId: 2,
        destinationRegionId: 1,
        shipsByKind: [3000],
        alive: true,
      },
    ];

    const encounters = stepStrategicFleetMovements(graph, fleets);
    expect(encounters).toHaveLength(1);
    expect(encounters[0].regionId).toBe(1);
    expect(encounters[0].factions).toEqual([0, 1]);

    applyBattleHandoffToCampaign(graph.nodes, fleets, {
      regionId: 1,
      winnerFaction: 0,
      survivingShipsByFleetId: { f0: 2100, f1: 0 },
      survivingByKind: { f0: [2100], f1: [0] },
    });

    expect(graph.nodes[1].owner).toBe(0);
    expect(fleets[0].shipsByKind[0]).toBe(2100);
    expect(fleets[1].alive).toBe(false);
  });
});

describe('LOGH3 Phase 5 strategic campaign engine', () => {
  it('computes all 12 strategic AI posture codes (0..11)', () => {
    expect(computeStrategicPostureCode(0, false, 2)).toBe(0);
    expect(computeStrategicPostureCode(0, true, 0)).toBe(1);
    expect(computeStrategicPostureCode(0, true, 1)).toBe(2);
    expect(computeStrategicPostureCode(0, true, 2)).toBe(3);
    expect(computeStrategicPostureCode(1, false, 2)).toBe(4);
    expect(computeStrategicPostureCode(1, true, 0)).toBe(5);
    expect(computeStrategicPostureCode(1, true, 1)).toBe(6);
    expect(computeStrategicPostureCode(1, true, 2)).toBe(7);
    expect(computeStrategicPostureCode(2, false, 2)).toBe(8);
    expect(computeStrategicPostureCode(2, true, 0)).toBe(9);
    expect(computeStrategicPostureCode(2, true, 1)).toBe(10);
    expect(computeStrategicPostureCode(2, true, 2)).toBe(11);
  });

  it('runs 3 months from 796/1 with economy growth, production, AI, and save/load round-trip', () => {
    const state = createInitialLogh3Campaign();
    const initialValhallaEcon = state.regions[0].economy;
    const initialCapitalBattleships = state.regions[0].ships[0][0];

    for (let m = 0; m < 3; m += 1) {
      runLogh3StrategicAI(state, 0);
      runLogh3StrategicAI(state, 1);
      stepStrategicFleetMovements(state.graph, state.fleets);
      runMonthlyRollover(state);
    }

    expect(state.year).toBe(796);
    expect(state.month).toBe(4);
    expect(state.turn).toBe(3);
    expect(state.regions[0].economy).toBeGreaterThan(initialValhallaEcon);
    expect(state.regions[0].ships[0][0]).toBeGreaterThan(initialCapitalBattleships);

    // Save/load round-trip consistency
    const raw = serializeLogh3Campaign(state);
    const restored = deserializeLogh3Campaign(raw);
    expect(restored).toEqual(state);
  });

  it('triggers one-shot Phezzan occupation event only once', () => {
    const state = createInitialLogh3Campaign();
    const initialAllCapEcon = state.regions[31].economy;
    state.regions[LOGH3_REGION_PHEZZAN].owner = 0;

    runMonthlyRollover(state);
    expect(state.phezzanOccurred).toBe(true);
    expect(state.regions[31].economy).toBeGreaterThan(initialAllCapEcon + 10000);
    const phezzanEventsAfterFirst = state.events.filter((e) => e.kind === 'phezzan').length;
    expect(phezzanEventsAfterFirst).toBe(1);

    runMonthlyRollover(state);
    expect(state.events.filter((e) => e.kind === 'phezzan')).toHaveLength(1);
  });

  it('hands off a strategic encounter to Logh3BattleEngine and commits result back', () => {
    const state = createInitialLogh3Campaign();
    // Place both fleets at Iserlohn (13) coming from opposite sides
    state.fleets[0].previousRegionId = 12;
    state.fleets[0].regionId = LOGH3_REGION_ISERLOHN;
    state.fleets[1].previousRegionId = 15;
    state.fleets[1].regionId = LOGH3_REGION_ISERLOHN;

    const encounters = stepStrategicFleetMovements(state.graph, state.fleets);
    const iserlohnEnc = encounters.find((e) => e.regionId === LOGH3_REGION_ISERLOHN);
    expect(iserlohnEnc).toBeDefined();

    const battle = createTacticalBattleFromEncounter(state, iserlohnEnc!, undefined, 79655);
    expect(battle.fleets).toHaveLength(2);

    // Run tactical battle until one side wins (or max 25 turns)
    for (let t = 0; t < 25 && !battle.ended; t += 1) {
      runLogh3TacticalAI(battle, 0);
      runLogh3TacticalAI(battle, 1);
      battle.stepTurn();
    }

    // Force deterministic winner if still fighting after 25 turns so writeback is verified
    if (!battle.ended) {
      battle.fleets[1].alive = false;
      battle.ended = true;
      battle.winner = 0;
    }

    const res = commitTacticalBattleToCampaign(state, LOGH3_REGION_ISERLOHN, battle);
    expect(res.winnerFaction).not.toBeNull();
    expect(state.regions[LOGH3_REGION_ISERLOHN].owner).toBe(res.winnerFaction);
  });

  it('supports domestic affairs: tax policy, build plan budget, and commissioning new fleets', () => {
    const state = createInitialLogh3Campaign();
    setFactionTaxRate(state, 0, 60);
    expect(state.taxRatePct[0]).toBe(60);

    setFactionBuildPlan(state, 0, 0, 3);
    expect(estimateMonthlyBuildCost(state.buildPlans[0])).toBeGreaterThan(4000);

    const idleBefore = getIdleAdmirals(state, 0);
    expect(idleBefore.length).toBeGreaterThan(0);

    const stockBefore = state.regions[0].ships[0][0];
    const commissioned = commissionNewFleet(state, {
      faction: 0,
      admiralId: idleBefore[0].id,
      formationIndex: 2,
    });
    expect(commissioned.error).toBeUndefined();
    expect(commissioned.fleet).not.toBeNull();
    expect(state.regions[0].ships[0][0]).toBeLessThan(stockBefore);
    expect(getIdleAdmirals(state, 0).length).toBe(idleBefore.length - 1);

    // High tax raises unrest on rollover and planetary defence recovers
    state.planets[0].defence = 5000;
    const unrestBefore = state.regions[0].unrest;
    runMonthlyRollover(state);
    expect(state.regions[0].unrest).toBeGreaterThan(unrestBefore);
    expect(state.planets[0].defence).toBeGreaterThan(5000);
    // Reassign commander/adjutant & formation on an existing strategic fleet
    const targetFleet = state.fleets.find((f) => f.alive && f.faction === 0)!;
    const idleNow = getIdleAdmirals(state, 0);
    expect(idleNow.length).toBeGreaterThan(0);
    const swapRes = reassignFleetCommanders(state, targetFleet.id, idleNow[0].id, targetFleet.admiralId);
    expect(swapRes.ok).toBe(true);
    expect(targetFleet.admiralId).toBe(idleNow[0].id);
    expect(setStrategicFleetFormation(state, targetFleet.id, 4)).toBe(true);
    expect(targetFleet.formationIndex).toBe(4);
  });

  it('validates all reusable novel scenario presets and spawns multi-fleet historical deployments', () => {
    for (const preset of LOGH3_NOVEL_SCENARIOS) {
      expect(validateStrategicScenarioSpec(preset, 32)).toEqual([]);
    }

    // Clean-room DT8 (Amritsar), DT9 (Ragnarök), DTA (Vermilion) all spawn multi-fleet deployments
    const dt8 = createInitialLogh3Campaign(undefined, 'dt8');
    expect(dt8.year).toBe(796);
    expect(dt8.month).toBe(10);
    expect(dt8.fleets.length).toBeGreaterThanOrEqual(6);
    expect(dt8.fleets.some((f) => f.destinationRegionId === 8)).toBe(true);

    const dt9 = createInitialLogh3Campaign(undefined, 'dt9');
    expect(dt9.year).toBe(798);
    expect(dt9.fleets.some((f) => f.destinationRegionId === 14)).toBe(true); // Phezzan advance
    expect(dt9.fleets.some((f) => f.destinationRegionId === 13)).toBe(true); // Iserlohn advance

    const dta = createInitialLogh3Campaign(undefined, 'dta');
    expect(dta.year).toBe(799);
    expect(dta.phezzanOccurred).toBe(true);
    expect(dta.fleets.some((f) => f.regionId === 25)).toBe(true); // Gandharva
  });
});
