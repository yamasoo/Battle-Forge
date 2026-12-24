import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { cloneDataPack, parseDataPack } from '../src/engine/forgeStore';
import { BattleSimulation } from '../src/engine/simulation';
import type { DataPack, DomainId, ScenarioConfig, ScenarioUnitSpawn } from '../src/types';

function stage(
  domain: DomainId,
  units: Array<Pick<ScenarioUnitSpawn, 'id' | 'faction' | 'templateId' | 'x' | 'y'> & { divisionId?: string }>,
  extra: Partial<ScenarioConfig> = {},
  seed = 7,
): { sim: BattleSimulation; pack: DataPack } {
  const pack = cloneDataPack(getDataPack(domain));
  const scenario: ScenarioConfig = {
    id: 'objective-stage',
    name: 'objective-stage',
    description: '',
    domain,
    terrain: [],
    units: units.map((u) => ({
      ...u,
      name: u.id,
      divisionId: u.divisionId ?? `div_${u.id}`,
      divisionName: u.divisionId ?? u.id,
      angleDeg: 0,
    })),
    ...extra,
  };
  const sim = new BattleSimulation(pack, scenario, seed);
  for (const entity of sim.entities) {
    entity.orders.mode = 'manual';
    entity.orders.holdFire = true;
  }
  return { sim, pack };
}

function run(sim: BattleSimulation, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) sim.step();
}

describe('S1: data-driven objectives and time limit', () => {
  it('ends on destroy_flagship while other enemy units remain alive', () => {
    const { sim } = stage('naval', [
      { id: 'b_flag', faction: 'blue', templateId: 'bb', x: 5000, y: 5000 },
      { id: 'r_flag', faction: 'red', templateId: 'bb', x: 35000, y: 35000 },
      { id: 'r_escort', faction: 'red', templateId: 'dd', x: 34000, y: 35000 },
    ], {
      objectives: [{ id: 'sink_flag', kind: 'destroy_flagship', label: '擊沉敵方旗艦' }],
    });

    sim.getEntity('r_flag')!.stats.integrity = 0;
    sim.step();

    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.outcome?.reason).toBe('objective');
    expect(sim.getCounts().redAlive).toBe(1);
    expect(sim.outcome?.objectives[0].blue.done).toBe(true);
    expect(sim.outcome?.objectives[0].red.done).toBe(false);
  });

  it('reports live flagship damage as objective progress', () => {
    const { sim } = stage('naval', [
      { id: 'b_flag', faction: 'blue', templateId: 'bb', x: 5000, y: 5000 },
      { id: 'r_flag', faction: 'red', templateId: 'bb', x: 35000, y: 35000 },
    ], {
      objectives: [{ id: 'sink_flag', kind: 'destroy_flagship', label: '擊沉敵方旗艦' }],
    });
    const flagship = sim.getEntity('r_flag')!;
    flagship.stats.integrity = flagship.stats.maxIntegrity * 0.4;

    const state = sim.getObjectiveStates()[0];
    expect(state.blue.done).toBe(false);
    expect(state.blue.progress).toBeCloseTo(0.6, 5);
    expect(state.red.progress).toBe(0);
  });

  it('awards a hold_point only when one side occupies it uncontested', () => {
    const objective = {
      id: 'hold_hill',
      kind: 'hold_point' as const,
      label: '佔領高地',
      x: 1400,
      y: 1380,
      radius: 180,
      holdSec: 5,
    };
    const { sim } = stage('land', [
      { id: 'b_inf', faction: 'blue', templateId: 'infantry', x: 1350, y: 1380 },
      { id: 'r_inf', faction: 'red', templateId: 'infantry', x: 1500, y: 1000 },
    ], { objectives: [objective] });

    run(sim, 3);
    expect(sim.outcome).toBeNull();
    expect(sim.getObjectiveStates()[0].blue.progress).toBeGreaterThan(0.5);

    run(sim, 3);
    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.outcome?.reason).toBe('objective');
    expect(sim.outcome?.objectives[0].blue.done).toBe(true);
  });

  it('freezes hold_point progress while the circle is contested', () => {
    const { sim } = stage('land', [
      { id: 'b_inf', faction: 'blue', templateId: 'infantry', x: 1300, y: 1380 },
      { id: 'r_inf', faction: 'red', templateId: 'infantry', x: 1500, y: 1380 },
    ], {
      objectives: [{ id: 'hold_hill', kind: 'hold_point', label: '佔領高地', x: 1400, y: 1380, radius: 180, holdSec: 5 }],
    });

    run(sim, 6);
    expect(sim.outcome).toBeNull();
    const state = sim.getObjectiveStates()[0];
    expect(state.blue.progress).toBe(0);
    expect(state.red.progress).toBe(0);
  });

  it('decides by remaining strength when the time limit expires', () => {
    const { sim } = stage('naval', [
      { id: 'b_flag', faction: 'blue', templateId: 'bb', x: 5000, y: 5000 },
      { id: 'r_escort', faction: 'red', templateId: 'dd', x: 35000, y: 35000 },
    ], { timeLimitSec: 3 });
    const red = sim.getEntity('r_escort')!;
    red.stats.integrity = red.stats.maxIntegrity * 0.1;

    run(sim, 4);
    expect(sim.outcome?.reason).toBe('time_limit');
    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.outcome?.time).toBeGreaterThanOrEqual(3);
    expect(sim.outcome?.time).toBeLessThan(3.2);
  });

  it('keeps the annihilation default when a scenario has no objectives', () => {
    const { sim } = stage('naval', [
      { id: 'b_flag', faction: 'blue', templateId: 'bb', x: 5000, y: 5000 },
      { id: 'r_escort', faction: 'red', templateId: 'dd', x: 35000, y: 35000 },
    ]);
    sim.getEntity('r_escort')!.stats.integrity = 0;
    sim.step();

    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.outcome?.reason).toBe('elimination');
    expect(sim.outcome?.objectives).toEqual([]);
  });
});

describe('S1: built-in data pack objectives', () => {
  it('declares a themed objective and time limit for every built-in scenario', () => {
    const naval = getDataPack('naval').scenarios[0];
    const waterloo = getDataPack('land').scenarios[0];
    const agincourt = getDataPack('land').scenarios[1];
    const space = getDataPack('space').scenarios[0];

    expect(naval.objectives?.[0].kind).toBe('destroy_flagship');
    expect(naval.timeLimitSec).toBeGreaterThan(0);
    expect(waterloo.objectives?.[0]).toMatchObject({ kind: 'hold_point', x: 1400, y: 1400 });
    expect(waterloo.timeLimitSec).toBeGreaterThan(0);
    expect(agincourt.objectives?.[0].kind).toBe('eliminate');
    expect(agincourt.timeLimitSec).toBeGreaterThan(0);
    expect(space.objectives?.[0].kind).toBe('destroy_flagship');
    expect(space.timeLimitSec).toBeGreaterThan(0);
  });

  it('round-trips objectives through parseDataPack', () => {
    const parsed = parseDataPack(cloneDataPack(getDataPack('naval')));
    expect(parsed.errors).toEqual([]);
    expect(parsed.pack?.scenarios[0].objectives?.[0].id).toBe('sink_enemy_flagship');
    expect(parsed.pack?.scenarios[0].timeLimitSec).toBe(600);
  });

  it('rejects malformed hold_point objectives', () => {
    const pack = cloneDataPack(getDataPack('land'));
    const scenario = pack.scenarios[0];
    scenario.objectives = [{ id: 'bad', kind: 'hold_point', label: 'bad', radius: 0 }];
    const parsed = parseDataPack(pack);
    expect(parsed.pack).toBeNull();
    expect(parsed.errors.some((e) => e.includes('hold_point'))).toBe(true);
  });
});
