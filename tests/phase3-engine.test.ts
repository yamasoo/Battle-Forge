import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { dist } from '../src/engine/math';
import { evaluateObjectives } from '../src/engine/objectives';
import { BattleSimulation } from '../src/engine/simulation';
import type {
  DataPack,
  DomainId,
  FactionId,
  ObjectiveConfig,
  ScenarioConfig,
  ScenarioUnitSpawn,
} from '../src/types';

function clonePack(pack: DataPack): DataPack {
  return JSON.parse(JSON.stringify(pack)) as DataPack;
}

function unit(
  spec: Partial<ScenarioUnitSpawn> & { id: string; faction: FactionId; x: number; y: number; templateId: string },
): ScenarioUnitSpawn {
  return {
    name: spec.id,
    divisionId: `div_${spec.id}`,
    divisionName: `div_${spec.id}`,
    angleDeg: 0,
    ...spec,
  };
}

interface SimOptions {
  objectives?: ObjectiveConfig[];
  visionMultiplier?: number;
  reinforcements?: ScenarioConfig['reinforcements'];
  tweak?: (pack: DataPack) => void;
}

function makeSim(domain: DomainId, units: ScenarioUnitSpawn[], options: SimOptions = {}): BattleSimulation {
  const pack = clonePack(getDataPack(domain));
  options.tweak?.(pack);
  const scenario: ScenarioConfig = {
    id: 'phase3_test',
    name: 'phase3_test',
    description: '',
    domain,
    terrain: [],
    units,
    objectives: options.objectives,
    visionMultiplier: options.visionMultiplier,
    reinforcements: options.reinforcements,
  };
  return new BattleSimulation(pack, scenario, 7);
}

function freeze(sim: BattleSimulation): void {
  for (const e of sim.entities) {
    e.orders.mode = 'manual';
    e.orders.holdFire = true;
  }
}

function run(sim: BattleSimulation, seconds: number): void {
  const steps = Math.round(seconds * 30);
  for (let i = 0; i < steps; i++) sim.step(1 / 30);
}

function builtinScenario(domain: DomainId, id: string): ScenarioConfig {
  const found = getDataPack(domain).scenarios.find((s) => s.id === id);
  if (!found) throw new Error(`missing scenario ${id}`);
  return found;
}

describe('Phase 3 S8: vision ranges', () => {
  it('sets a default vision range per domain in the data packs', () => {
    expect(getDataPack('naval').rules.defaultVisionRange).toBe(22000);
    expect(getDataPack('land').rules.defaultVisionRange).toBe(900);
    expect(getDataPack('space').rules.defaultVisionRange).toBe(30000);
  });

  it('gives built-in scenario entities their domain default vision', () => {
    for (const domain of ['naval', 'land', 'space'] as const) {
      const pack = getDataPack(domain);
      const sim = new BattleSimulation(clonePack(pack), 0, 1);
      expect(sim.entities.length).toBeGreaterThan(0);
      for (const e of sim.entities) {
        expect(e.visionRange).toBe(pack.rules.defaultVisionRange);
      }
    }
  });

  it('scales vision by the scenario visionMultiplier (night patrol 0.8)', () => {
    const pack = clonePack(getDataPack('naval'));
    const night = builtinScenario('naval', 'naval_night_patrol');
    expect(night.visionMultiplier).toBe(0.8);
    const sim = new BattleSimulation(pack, night, 1);
    expect(sim.entities).toHaveLength(8);
    for (const e of sim.entities) {
      expect(e.visionRange).toBeCloseTo(22000 * 0.8, 9);
    }
  });

  it('halves vision with a custom 0.5 multiplier', () => {
    const sim = makeSim(
      'naval',
      [
        unit({ id: 'b_dd', faction: 'blue', templateId: 'dd', x: 5000, y: 5000 }),
        unit({ id: 'r_dd', faction: 'red', templateId: 'dd', x: 39000, y: 39000 }),
      ],
      { visionMultiplier: 0.5 },
    );
    expect(sim.getEntity('b_dd')!.visionRange).toBe(11000);
    expect(sim.getEntity('r_dd')!.visionRange).toBe(11000);
  });

  it('lets a template visionRange override the rules default and still scale', () => {
    const sim = makeSim(
      'land',
      [
        unit({ id: 'b_inf', faction: 'blue', templateId: 'infantry', x: 800, y: 1500, angleDeg: -90 }),
        unit({ id: 'r_art', faction: 'red', templateId: 'artillery', x: 1800, y: 1300, angleDeg: 90 }),
      ],
      {
        visionMultiplier: 0.5,
        tweak: (pack) => {
          pack.templates.infantry.visionRange = 1200;
        },
      },
    );
    expect(sim.getEntity('b_inf')!.visionRange).toBeCloseTo(600, 9);
    expect(sim.getEntity('r_art')!.visionRange).toBeCloseTo(450, 9);
  });
});

describe('Phase 3 S8: fog of war (player/blue view)', () => {
  const farUnits = () => [
    unit({ id: 'b_dd', faction: 'blue', templateId: 'dd', x: 5000, y: 5000 }),
    unit({ id: 'r_dd', faction: 'red', templateId: 'dd', x: 39000, y: 39000, angleDeg: 180 }),
  ];

  it('starts with an undetected enemy having no contact record', () => {
    const sim = makeSim('naval', farUnits());
    freeze(sim);
    expect(sim.isEnemySpotted('no_such_unit')).toBe(false);
    expect(sim.getLastKnownEnemy('no_such_unit')).toBeNull();
    expect(sim.isEnemySpotted('b_dd')).toBe(true);
    expect(sim.isEnemySpotted('r_dd')).toBe(false);
    expect(sim.getLastKnownEnemy('r_dd')).toBeNull();

    sim.step(1 / 30);
    expect(sim.isEnemySpotted('r_dd')).toBe(false);
    expect(sim.getLastKnownEnemy('r_dd')).toBeNull();
  });

  it('checks the exact vision edge: 22000 m spotted, 22001 m not', () => {
    const sim = makeSim('naval', farUnits());
    freeze(sim);
    const blue = sim.getEntity('b_dd')!;
    const red = sim.getEntity('r_dd')!;
    blue.transform.x = red.transform.x - 22000;
    blue.transform.y = red.transform.y;
    expect(sim.isEnemySpotted('r_dd')).toBe(true);
    blue.transform.x = red.transform.x - 22001;
    expect(sim.isEnemySpotted('r_dd')).toBe(false);
  });

  it('records the last contact while spotted and keeps it after the enemy slips away', () => {
    const sim = makeSim('naval', farUnits());
    freeze(sim);
    const blue = sim.getEntity('b_dd')!;
    const red = sim.getEntity('r_dd')!;

    blue.transform.x = red.transform.x - 21000;
    blue.transform.y = red.transform.y;
    blue.transform.vx = 0;
    blue.transform.vy = 0;
    sim.step(1 / 30);

    expect(sim.isEnemySpotted('r_dd')).toBe(true);
    const contact = sim.getLastKnownEnemy('r_dd');
    expect(contact).not.toBeNull();
    expect(contact!.x).toBe(red.transform.x);
    expect(contact!.y).toBe(red.transform.y);
    expect(contact!.time).toBeCloseTo(sim.time, 9);

    blue.transform.x = 1000;
    blue.transform.y = 1000;
    blue.transform.vx = 0;
    blue.transform.vy = 0;
    sim.step(1 / 30);

    expect(sim.isEnemySpotted('r_dd')).toBe(false);
    expect(sim.getLastKnownEnemy('r_dd')).toEqual(contact);

    // Further steps without contact must not overwrite the last contact.
    sim.step(1 / 30);
    expect(sim.getLastKnownEnemy('r_dd')).toEqual(contact);
  });
});

describe('Phase 3 S6: reinforcements', () => {
  it('spawns each wave once, appends role indices, and emits one reinforcements event', () => {
    const sim = makeSim(
      'naval',
      [
        unit({ id: 'b_dd', faction: 'blue', templateId: 'dd', divisionId: 'div_b', x: 10000, y: 10000 }),
        unit({ id: 'r_dd', faction: 'red', templateId: 'dd', divisionId: 'div_r1', x: 10000, y: 20000, angleDeg: 90 }),
      ],
      {
        reinforcements: [
          {
            timeSec: 1,
            faction: 'red',
            label: '敵增援水雷戰隊',
            units: [
              unit({ id: 'r_reinf1', faction: 'red', templateId: 'dd', divisionId: 'div_r1', x: 30000, y: 30000, angleDeg: 180 }),
              unit({ id: 'r_reinf2', faction: 'red', templateId: 'dd', divisionId: 'div_r1', x: 31000, y: 31000, angleDeg: 180 }),
            ],
          },
          {
            timeSec: 5,
            faction: 'blue',
            units: [
              unit({ id: 'b_reinf1', faction: 'blue', templateId: 'dd', divisionId: 'div_b', x: 9000, y: 9000 }),
            ],
          },
        ],
      },
    );
    freeze(sim);

    expect(sim.entities).toHaveLength(2);
    expect(sim.getEntity('r_reinf1')).toBeUndefined();

    run(sim, 0.9);
    expect(sim.entities).toHaveLength(2);
    expect(sim.getRecentEvents(50).some((e) => e.type === 'reinforcements')).toBe(false);

    run(sim, 0.2);
    expect(sim.time).toBeGreaterThanOrEqual(1);
    expect(sim.getEntity('r_reinf1')).toBeDefined();
    expect(sim.getEntity('r_reinf2')).toBeDefined();
    expect(sim.getEntity('r_reinf1')!.divisionRoleIndex).toBe(1);
    expect(sim.getEntity('r_reinf2')!.divisionRoleIndex).toBe(2);
    expect(sim.getEntity('r_reinf1')!.tag).toBeUndefined();
    expect(sim.getEntity('r_reinf1')!.visionRange).toBe(22000);
    expect(sim.getEntity('b_reinf1')).toBeUndefined();

    const events = sim.getRecentEvents(50).filter((e) => e.type === 'reinforcements');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      faction: 'red',
      entityId: 'r_reinf1',
      severity: 0.8,
      focusWeight: 85,
      text: '增援抵達：敵增援水雷戰隊（2 支）',
      x: 30000,
      y: 30000,
    });

    // Second wave uses the fallback label and a fresh-division role index.
    run(sim, 4.2);
    expect(sim.getEntity('b_reinf1')).toBeDefined();
    expect(sim.getEntity('b_reinf1')!.divisionRoleIndex).toBe(1);
    const allEvents = sim.getRecentEvents(80).filter((e) => e.type === 'reinforcements');
    expect(allEvents).toHaveLength(2);
    expect(allEvents[1].text).toBe('增援抵達：我方增援（1 支）');
    expect(allEvents[1].faction).toBe('blue');

    // Nothing spawns a second time.
    run(sim, 2);
    expect(sim.entities).toHaveLength(5);
    expect(sim.getRecentEvents(80).filter((e) => e.type === 'reinforcements')).toHaveLength(2);
  });

  it('recomputes contested when a reinforcement gives the missing side its first unit', () => {
    const sim = makeSim(
      'naval',
      [unit({ id: 'b_dd', faction: 'blue', templateId: 'dd', x: 10000, y: 10000 })],
      {
        reinforcements: [
          {
            timeSec: 0.5,
            faction: 'red',
            units: [unit({ id: 'r_late', faction: 'red', templateId: 'dd', x: 30000, y: 30000, angleDeg: 180 })],
          },
        ],
      },
    );
    freeze(sim);
    sim.step(1 / 30);
    expect(sim.outcome).toBeNull();
    expect(sim.getEntity('r_late')).toBeUndefined();

    run(sim, 0.6);
    const late = sim.getEntity('r_late');
    expect(late).toBeDefined();
    late!.alive = false;
    sim.step(1 / 30);
    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.outcome?.reason).toBe('elimination');
  });

  it('resets spawned waves when a scenario is loaded again', () => {
    const scenario: ScenarioConfig = {
      id: 'phase3_reload',
      name: 'phase3_reload',
      description: '',
      domain: 'naval',
      terrain: [],
      units: [
        unit({ id: 'b_dd', faction: 'blue', templateId: 'dd', x: 10000, y: 10000 }),
        unit({ id: 'r_dd', faction: 'red', templateId: 'dd', x: 10000, y: 20000, angleDeg: 90 }),
      ],
      reinforcements: [
        {
          timeSec: 1,
          faction: 'red',
          label: '敵增援',
          units: [unit({ id: 'r_again', faction: 'red', templateId: 'dd', x: 30000, y: 30000, angleDeg: 180 })],
        },
      ],
    };
    const pack = clonePack(getDataPack('naval'));
    const sim = new BattleSimulation(pack, scenario, 7);
    freeze(sim);
    run(sim, 1.2);
    expect(sim.getEntity('r_again')).toBeDefined();

    sim.loadScenario(pack, scenario, 7);
    expect(sim.time).toBe(0);
    expect(sim.getEntity('r_again')).toBeUndefined();
    expect(sim.getRecentEvents(50).some((e) => e.type === 'reinforcements')).toBe(false);
    freeze(sim);
    run(sim, 1.2);
    expect(sim.getEntity('r_again')).toBeDefined();
    expect(sim.getRecentEvents(50).filter((e) => e.type === 'reinforcements')).toHaveLength(1);
  });
});

describe('Phase 3 S6: escort objectives', () => {
  const escortObjective: ObjectiveConfig = {
    id: 'escort_convoy',
    kind: 'escort',
    label: '護送至少 1 艘運輸船抵達北方集結區',
    faction: 'blue',
    unitTag: 'convoy',
    x: 1400,
    y: 1400,
    radius: 200,
  };

  function escortStage() {
    return makeSim(
      'land',
      [
        unit({ id: 'b_convoy', faction: 'blue', templateId: 'infantry', x: 1400, y: 2000, angleDeg: -90, tag: 'convoy' }),
        unit({ id: 'b_guard', faction: 'blue', templateId: 'infantry', x: 1400, y: 2200, angleDeg: -90 }),
        unit({ id: 'r_inf', faction: 'red', templateId: 'infantry', x: 1400, y: 900, angleDeg: 90 }),
      ],
      { objectives: [escortObjective] },
    );
  }

  it('scores only the owning faction and completes when one convoy unit arrives', () => {
    const sim = escortStage();
    freeze(sim);

    let state = sim.getObjectiveStates()[0];
    expect(state.blue).toMatchObject({ progress: 0, done: false });
    expect(state.blue.failed).toBeFalsy();
    expect(state.red).toMatchObject({ progress: 0, done: false });
    expect(state.red.failed).toBeFalsy();

    const convoy = sim.getEntity('b_convoy')!;
    convoy.transform.x = 1400;
    convoy.transform.y = 1400;
    state = sim.getObjectiveStates()[0];
    expect(state.blue.progress).toBe(1);
    expect(state.blue.done).toBe(true);
    expect(state.red).toMatchObject({ progress: 0, done: false });

    sim.step(1 / 30);
    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.outcome?.reason).toBe('objective');
  });

  it('fails the escort when every convoy unit is lost and loses the battle', () => {
    const sim = escortStage();
    freeze(sim);
    sim.getEntity('b_convoy')!.alive = false;

    const state = sim.getObjectiveStates()[0];
    expect(state.blue).toMatchObject({ progress: 0, done: false, failed: true });
    expect(state.red).toMatchObject({ progress: 0, done: false });
    expect(state.red.failed).toBeFalsy();

    sim.step(1 / 30);
    expect(sim.outcome?.winner).toBe('red');
    expect(sim.outcome?.reason).toBe('objective');
  });

  it('stays idle without a matching tag and accepts the default convoy tag', () => {
    const sim = makeSim(
      'land',
      [
        unit({ id: 'b_tagged', faction: 'blue', templateId: 'infantry', x: 1400, y: 1400, angleDeg: -90, tag: 'convoy' }),
        unit({ id: 'b_plain', faction: 'blue', templateId: 'infantry', x: 1200, y: 1400, angleDeg: -90 }),
        unit({ id: 'r_inf', faction: 'red', templateId: 'infantry', x: 1400, y: 900, angleDeg: 90 }),
      ],
      {
        objectives: [
          { id: 'missing_tag', kind: 'escort', label: 'none', faction: 'blue', unitTag: 'no_such_tag', x: 1400, y: 1400, radius: 200 },
          { id: 'default_tag', kind: 'escort', label: 'default', faction: 'blue', x: 1400, y: 1400, radius: 200 },
        ],
      },
    );
    const states = evaluateObjectives(sim.scenario.objectives, sim.entities, new Map());
    expect(states[0].blue).toMatchObject({ progress: 0, done: false });
    expect(states[0].blue.failed).toBeFalsy();
    expect(states[1].blue.progress).toBe(1);
    expect(states[1].blue.done).toBe(true);
    expect(states[1].red).toMatchObject({ progress: 0, done: false });
  });

  it('reports progress as the fraction of all convoy units that arrived', () => {
    const sim = makeSim(
      'land',
      [
        unit({ id: 'c1', faction: 'blue', templateId: 'infantry', x: 1400, y: 1400, angleDeg: -90, tag: 'convoy' }),
        unit({ id: 'c2', faction: 'blue', templateId: 'infantry', x: 1400, y: 1900, angleDeg: -90, tag: 'convoy' }),
        unit({ id: 'r_inf', faction: 'red', templateId: 'infantry', x: 1400, y: 900, angleDeg: 90 }),
      ],
      { objectives: [escortObjective] },
    );
    const states = evaluateObjectives(sim.scenario.objectives, sim.entities, new Map());
    expect(states[0].blue.progress).toBeCloseTo(0.5, 9);
    expect(states[0].blue.done).toBe(true);
  });
});

describe('Phase 3 S6: convoy autopilot', () => {
  const destination = { x: 21000, y: 6000 };
  const objective: ObjectiveConfig = {
    id: 'escort_convoy',
    kind: 'escort',
    label: '護送運輸船',
    faction: 'blue',
    unitTag: 'convoy',
    x: destination.x,
    y: destination.y,
    radius: 2500,
  };

  function convoyStage(): BattleSimulation {
    const sim = makeSim(
      'naval',
      [
        unit({ id: 'b_convoy', faction: 'blue', templateId: 'transport', x: 21000, y: 15000, angleDeg: -90, tag: 'convoy' }),
        unit({ id: 'r_dd', faction: 'red', templateId: 'dd', x: 21000, y: 500, angleDeg: 90 }),
      ],
      { objectives: [objective] },
    );
    for (const e of sim.entities) e.orders.holdFire = true;
    sim.getEntity('r_dd')!.orders.mode = 'manual';
    return sim;
  }

  it('steers an ai_auto convoy unit toward the escort destination', () => {
    const sim = convoyStage();
    const convoy = sim.getEntity('b_convoy')!;
    expect(convoy.orders.mode).toBe('ai_auto');
    expect(convoy.orders.waypoints).toHaveLength(0);
    const before = dist(convoy.transform, destination);

    run(sim, 5);

    const after = dist(convoy.transform, destination);
    expect(after).toBeLessThan(before - 1);
    expect(convoy.transform.y).toBeLessThan(15000);
    expect(convoy.transform.angle).toBeCloseTo(-Math.PI / 2, 2);
  });

  it('leaves manual orders and existing waypoints in charge', () => {
    const manual = convoyStage();
    const manualConvoy = manual.getEntity('b_convoy')!;
    manualConvoy.orders.mode = 'manual';
    const start = dist(manualConvoy.transform, destination);
    run(manual, 1);
    expect(dist(manualConvoy.transform, destination)).toBeCloseTo(start, 5);

    const routed = convoyStage();
    const routedConvoy = routed.getEntity('b_convoy')!;
    routedConvoy.orders.waypoints = [{ x: 30000, y: 15000 }];
    run(routed, 8);
    expect(routedConvoy.transform.x).toBeGreaterThan(21001);
    expect(routedConvoy.orders.waypoints.length).toBe(1);
  });
});

describe('Phase 3 S6: built-in scenario data', () => {
  it('ships the new scenario ids without disturbing the original first scenarios', () => {
    const naval = getDataPack('naval');
    expect(naval.scenarios[0].id).toBe('naval_strait_clash');
    expect(naval.scenarios.map((s) => s.id)).toEqual(expect.arrayContaining(['naval_convoy_run', 'naval_night_patrol']));
    expect(getDataPack('land').scenarios.map((s) => s.id)).toContain('land_river_crossing');
    expect(getDataPack('space').scenarios.map((s) => s.id)).toContain('space_jump_point');
  });

  it('defines the naval transport template', () => {
    const tpl = getDataPack('naval').templates.transport;
    expect(tpl).toBeDefined();
    expect(tpl.templateId).toBe('transport');
    expect(tpl.classLabel).toBe('運輸船');
    expect(tpl.unitClass).toBe('transport');
    expect(tpl.era).toBe('二戰海戰');
    expect(tpl.geometry).toMatchObject({ shape: 'hull', baseWidth: 30, baseLength: 150, heightLayer: 0 });
    expect(tpl.physics).toMatchObject({
      maxSpeed: 22,
      acceleration: 1.1,
      turnRate: 0.3,
      dragMode: 'directional',
      lateralDrag: 0.9,
      forwardDrag: 0.92,
      mass: 4000,
    });
    expect(tpl.defaultStance).toBe('line_ahead');
    expect(tpl.stats).toMatchObject({ maxIntegrity: 220, maxCohesion: 100, defenseArcs: { front: 16, flank: 11, rear: 7 } });
    expect(tpl.subsystems).toHaveLength(2);
    for (const w of tpl.weapons) {
      expect(getDataPack('naval').weapons[w.weaponId]).toBeDefined();
    }
  });

  it('builds naval_convoy_run with convoy, escorts, interceptors, reinforcements and escort objective', () => {
    const pack = getDataPack('naval');
    const sc = builtinScenario('naval', 'naval_convoy_run');
    expect(sc.domain).toBe('naval');
    expect(sc.timeLimitSec).toBe(900);

    const escorts = sc.objectives?.filter((o) => o.kind === 'escort') ?? [];
    expect(escorts).toHaveLength(1);
    expect(escorts[0]).toMatchObject({
      id: 'escort_convoy',
      faction: 'blue',
      unitTag: 'convoy',
      x: 21000,
      y: 6000,
      radius: 2500,
    });
    expect(sc.objectives?.some((o) => o.id === 'eliminate_enemy' && o.kind === 'eliminate')).toBe(true);

    const convoys = sc.units.filter((u) => u.faction === 'blue' && u.tag === 'convoy');
    expect(convoys).toHaveLength(3);
    expect(convoys.map((u) => u.templateId)).toEqual(['transport', 'transport', 'transport']);
    expect(convoys.map((u) => u.divisionId)).toEqual(['cv_b1', 'cv_b1', 'cv_b1']);
    expect(convoys.map((u) => u.x)).toEqual([20000, 20800, 21600]);
    expect(convoys.map((u) => u.y)).toEqual([15000, 15200, 15000]);
    for (const c of convoys) expect(c.angleDeg).toBe(-90);

    const blueEscorts = sc.units.filter((u) => u.faction === 'blue' && u.tag === undefined);
    expect(blueEscorts.filter((u) => u.templateId === 'ca')).toHaveLength(2);
    expect(blueEscorts.filter((u) => u.templateId === 'dd')).toHaveLength(2);
    for (const e of blueEscorts) {
      expect(e.y).toBeGreaterThanOrEqual(16500);
      expect(e.y).toBeLessThanOrEqual(17800);
    }

    const reds = sc.units.filter((u) => u.faction === 'red');
    expect(reds.filter((u) => u.templateId === 'ca')).toHaveLength(2);
    expect(reds.filter((u) => u.templateId === 'dd')).toHaveLength(2);
    for (const r of reds) {
      expect(r.y).toBeGreaterThanOrEqual(9800);
      expect(r.y).toBeLessThanOrEqual(12500);
      expect(r.angleDeg).toBeGreaterThanOrEqual(180);
      expect(r.angleDeg).toBeLessThanOrEqual(200);
    }

    expect(sc.reinforcements).toHaveLength(1);
    const wave = sc.reinforcements![0];
    expect(wave).toMatchObject({ timeSec: 100, faction: 'red', label: '敵增援水雷戰隊' });
    expect(wave.units).toHaveLength(2);
    for (const u of wave.units) {
      expect(pack.templates[u.templateId]?.unitClass).toBe('destroyer');
      expect(u.x).toBeGreaterThanOrEqual(28000);
      expect(u.y).toBeGreaterThanOrEqual(10800);
      expect(u.y).toBeLessThanOrEqual(11500);
      expect(u.angleDeg).toBeGreaterThanOrEqual(180);
      expect(u.angleDeg).toBeLessThanOrEqual(210);
    }
  });

  it('builds naval_night_patrol as a symmetric 8-ship night battle', () => {
    const sc = builtinScenario('naval', 'naval_night_patrol');
    expect(sc.timeLimitSec).toBe(600);
    expect(sc.visionMultiplier).toBe(0.8);
    expect(sc.units).toHaveLength(8);
    for (const faction of ['blue', 'red'] as const) {
      const side = sc.units.filter((u) => u.faction === faction);
      expect(side.filter((u) => u.templateId === 'ca')).toHaveLength(2);
      expect(side.filter((u) => u.templateId === 'dd')).toHaveLength(2);
    }
    expect(sc.objectives?.map((o) => o.kind)).toEqual(expect.arrayContaining(['destroy_flagship', 'eliminate']));
  });

  it('builds land_river_crossing with river/shoal terrain and balanced 4+1+1 sides', () => {
    const sc = builtinScenario('land', 'land_river_crossing');
    expect(sc.timeLimitSec).toBe(420);
    const rivers = sc.terrain.filter((t) => t.kind === 'river');
    expect(rivers).toHaveLength(2);
    expect(sc.terrain.some((t) => t.kind === 'shoal' && t.x === 1400 && t.y === 1400)).toBe(true);
    for (const faction of ['blue', 'red'] as const) {
      const side = sc.units.filter((u) => u.faction === faction);
      expect(side).toHaveLength(6);
      expect(side.filter((u) => u.templateId === 'infantry')).toHaveLength(4);
      expect(side.filter((u) => u.templateId === 'cavalry')).toHaveLength(1);
      expect(side.filter((u) => u.templateId === 'artillery')).toHaveLength(1);
    }
    const ford = sc.objectives?.find((o) => o.id === 'hold_ford');
    expect(ford).toMatchObject({ kind: 'hold_point', x: 1400, y: 1400, radius: 220, holdSec: 8 });
    expect(sc.objectives?.some((o) => o.id === 'eliminate_enemy' && o.kind === 'eliminate')).toBe(true);
  });

  it('builds space_jump_point with a central hold objective and symmetric fleets', () => {
    const sc = builtinScenario('space', 'space_jump_point');
    expect(sc.timeLimitSec).toBe(600);
    const jump = sc.objectives?.find((o) => o.id === 'hold_jump_point');
    expect(jump).toMatchObject({ kind: 'hold_point', x: 22500, y: 22500, radius: 2600, holdSec: 8 });
    expect(sc.objectives?.some((o) => o.id === 'eliminate_enemy' && o.kind === 'eliminate')).toBe(true);
    for (const faction of ['blue', 'red'] as const) {
      const side = sc.units.filter((u) => u.faction === faction);
      expect(side).toHaveLength(4);
      expect(side.filter((u) => u.templateId === 'dreadnought')).toHaveLength(2);
      expect(side.filter((u) => u.templateId === 'frigate')).toHaveLength(2);
    }
    expect(sc.terrain.length).toBeGreaterThan(0);
    for (const t of sc.terrain) {
      expect(t.y).toBe(22500);
      expect(t.angle ?? 0).toBe(0);
    }
  });

  it('keeps every scenario unit and reinforcement template valid with unique ids', () => {
    for (const domain of ['naval', 'land', 'space'] as const) {
      const pack = getDataPack(domain);
      for (const sc of pack.scenarios) {
        expect(sc.domain).toBe(domain);
        const ids = new Set<string>();
        const allUnits = [...sc.units, ...(sc.reinforcements ?? []).flatMap((w) => w.units)];
        for (const u of allUnits) {
          expect(ids.has(u.id), `${sc.id}: duplicate unit id ${u.id}`).toBe(false);
          ids.add(u.id);
          expect(pack.templates[u.templateId], `${sc.id}: missing template ${u.templateId}`).toBeDefined();
          expect(Number.isFinite(u.x) && Number.isFinite(u.y) && Number.isFinite(u.angleDeg)).toBe(true);
          expect(u.x).toBeGreaterThanOrEqual(0);
          expect(u.x).toBeLessThanOrEqual(pack.rules.worldWidth);
          expect(u.y).toBeGreaterThanOrEqual(0);
          expect(u.y).toBeLessThanOrEqual(pack.rules.worldHeight);
        }
        for (const wave of sc.reinforcements ?? []) {
          expect(Number.isFinite(wave.timeSec)).toBe(true);
          expect(wave.timeSec).toBeGreaterThan(0);
          expect(wave.units.length).toBeGreaterThan(0);
          for (const ri of wave.units) {
            expect(ri.faction).toBe(wave.faction);
          }
        }
        for (const t of sc.terrain) {
          expect(Number.isFinite(t.x) && Number.isFinite(t.y)).toBe(true);
          expect(t.rx).toBeGreaterThan(0);
          expect(t.ry).toBeGreaterThan(0);
        }
      }
    }
  });

  it('runs every new built-in scenario headlessly for a few seconds', () => {
    const cases: Array<{ domain: DomainId; id: string }> = [
      { domain: 'naval', id: 'naval_convoy_run' },
      { domain: 'naval', id: 'naval_night_patrol' },
      { domain: 'land', id: 'land_river_crossing' },
      { domain: 'space', id: 'space_jump_point' },
    ];
    for (const { domain, id } of cases) {
      const pack = clonePack(getDataPack(domain));
      const sim = new BattleSimulation(pack, builtinScenario(domain, id), 11);
      expect(sim.entities.length).toBeGreaterThan(0);
      run(sim, 3);
      expect(sim.time).toBeGreaterThan(2);
      expect(Number.isFinite(sim.time)).toBe(true);
    }
  });
});
