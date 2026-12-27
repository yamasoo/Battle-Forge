import { describe, expect, it } from 'vitest';
import { BUILTIN_DATA_PACKS } from '../src/data';
import { THREE_KINGDOMS_STRATEGIC_PACK } from '../src/data/threeKingdomsStrategic';
import {
  findStrategicExportViolations,
  validateStrategicCampaignPack,
} from '../src/strategy/pack';
import {
  commitRealtimeBattleToState,
  createGenericStrategicState,
  fortifyRegionDefence,
  investRegionEconomy,
  orderFleetMarch,
  pacifyRegionUnrest,
  prepareRealtimeBattleForEncounter,
  recruitArmyAtRegion,
  reinforceFleetAtRegion,
  resolveEncounterWithRealtimeSim,
  setRegionTaxRate,
  stepGenericStrategicMonth,
} from '../src/strategy/runtime';

describe('Phase E: Cross-Genre Validation Pack (Three Kingdoms 10-City 3-Faction + BF Realtime Land)', () => {
  it('passes full StrategicCampaignPack schema validation and has zero localOnly export violations', () => {
    expect(THREE_KINGDOMS_STRATEGIC_PACK.factions).toHaveLength(3);
    expect(THREE_KINGDOMS_STRATEGIC_PACK.regions).toHaveLength(10);
    expect(THREE_KINGDOMS_STRATEGIC_PACK.commanders).toHaveLength(12);
    expect(THREE_KINGDOMS_STRATEGIC_PACK.scenarios).toHaveLength(2);
    expect(THREE_KINGDOMS_STRATEGIC_PACK.tacticalMode).toBe('realtime');
    expect(validateStrategicCampaignPack(THREE_KINGDOMS_STRATEGIC_PACK)).toEqual([]);
    expect(findStrategicExportViolations(THREE_KINGDOMS_STRATEGIC_PACK)).toEqual([]);
  });

  it('runs monthly economy/AI progression, detects contested encounter at Jiangling, and resolves via BF 30Hz BattleSimulation', () => {
    const state = createGenericStrategicState(THREE_KINGDOMS_STRATEGIC_PACK, 0);
    const initWeiTreasury = state.treasury[0];
    const initShuTreasury = state.treasury[1];
    const initWuTreasury = state.treasury[2];

    // Month 1: Wei (3->4) & Shu (5->4) collide at 江陵 (region 4); Wei (1->8) & Shu (9->8) collide at 漢中 (region 8)
    const encounters = stepGenericStrategicMonth(state, null);
    expect(state.year).toBe(208);
    expect(state.month).toBe(11);
    expect(state.treasury[0]).toBeGreaterThan(initWeiTreasury);
    expect(state.treasury[1]).toBeGreaterThan(initShuTreasury);
    expect(state.treasury[2]).toBeGreaterThan(initWuTreasury);
    expect(encounters.length).toBeGreaterThanOrEqual(1);

    const jianglingEnc = encounters.find((e) => e.regionId === 4) ?? encounters[0];
    expect(jianglingEnc.factions.length).toBeGreaterThanOrEqual(2);

    // Resolve the encounter using Battle-Forge's real 30Hz land BattleSimulation
    const { result, sim } = resolveEncounterWithRealtimeSim(
      state,
      jianglingEnc,
      BUILTIN_DATA_PACKS.land,
      120,
      20811,
    );

    expect(sim.time).toBeGreaterThan(0);
    expect(result.regionId).toBe(jianglingEnc.regionId);
    expect(Object.keys(result.survivingShipsByFleetId).length).toBeGreaterThanOrEqual(2);
    expect(state.pendingEncounters.some((e) => e.regionId === jianglingEnc.regionId)).toBe(false);
    expect(state.events.some((ev) => ev.kind === 'battle' && ev.regionId === jianglingEnc.regionId)).toBe(true);
  });

  it('supports domestic affairs, recruitment, reinforcement, march orders, and interactive battle commit', () => {
    const state = createGenericStrategicState(THREE_KINGDOMS_STRATEGIC_PACK, 0);
    const xuchang = state.regions[0];
    const initEcon = xuchang.economy;
    const initDef = xuchang.defence;

    expect(investRegionEconomy(state, 0, 0).ok).toBe(true);
    expect(xuchang.economy).toBeGreaterThan(initEcon);

    expect(fortifyRegionDefence(state, 0, 0).ok).toBe(true);
    expect(xuchang.defence).toBeGreaterThan(initDef);

    expect(pacifyRegionUnrest(state, 0, 0).ok).toBe(true);
    expect(setRegionTaxRate(state, 0, 0, 20).ok).toBe(true);
    expect(xuchang.taxPerMille).toBe(20);

    // Enemy city domestic action should be rejected
    expect(investRegionEconomy(state, 9, 0).ok).toBe(false);

    // Recruit new army & reinforce & order march
    const rec = recruitArmyAtRegion(state, 0, 0);
    expect(rec.ok).toBe(true);
    expect(rec.fleet).toBeDefined();
    const initTroops = rec.fleet!.shipsByKind.reduce((a, b) => a + b, 0);
    expect(reinforceFleetAtRegion(state, rec.fleet!.id, 0).ok).toBe(true);
    expect(rec.fleet!.shipsByKind.reduce((a, b) => a + b, 0)).toBeGreaterThan(initTroops);

    const march = orderFleetMarch(state, rec.fleet!.id, 7, 0);
    expect(march.ok).toBe(true);
    expect(march.path[0]).toBe(0);
    expect(march.path[march.path.length - 1]).toBe(7);

    // Prepare + interactive step + commit battle
    const encounters = stepGenericStrategicMonth(state, 0);
    const enc = encounters[0];
    expect(enc).toBeDefined();
    const { ctx, sim } = prepareRealtimeBattleForEncounter(state, enc, BUILTIN_DATA_PACKS.land, 0, 60, 20899);
    for (let i = 0; i < 60 && !sim.outcome; i += 1) sim.step(sim.fixedDt);
    const res = commitRealtimeBattleToState(state, enc, ctx, sim);
    expect(res.regionId).toBe(enc.regionId);
    expect(state.pendingEncounters.some((e) => e.regionId === enc.regionId)).toBe(false);
  });
});
