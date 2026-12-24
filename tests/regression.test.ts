import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { getEngageRange } from '../src/engine/ai';
import { buildCustomScenario, cloneDataPack, parseDataPack } from '../src/engine/forgeStore';
import { segmentOrientedBoxEntry } from '../src/engine/math';
import { BattleSimulation } from '../src/engine/simulation';
import type { DataPack, DivisionFormationId, DomainId, FactionId, FormationEntity, Projectile } from '../src/types';

interface Placement {
  id: string;
  faction: FactionId;
  templateId: string;
  x: number;
  y: number;
  angleDeg?: number;
  division?: string;
}

/** A battle on open ground with exactly these units; everyone holds position and fire. */
function stage(domain: DomainId, units: Placement[], tweak?: (pack: DataPack) => void): BattleSimulation {
  const pack = cloneDataPack(getDataPack(domain));
  tweak?.(pack);
  const sim = new BattleSimulation(
    pack,
    {
      id: 'stage',
      name: 'stage',
      description: '',
      domain,
      terrain: [],
      units: units.map((u) => ({
        ...u,
        name: u.id,
        divisionId: u.division ?? `div_${u.id}`,
        divisionName: u.division ?? u.id,
        angleDeg: u.angleDeg ?? 0,
      })),
    },
    7,
  );
  for (const e of sim.entities) {
    e.orders.mode = 'manual';
    e.orders.holdFire = true;
  }
  return sim;
}

function run(sim: BattleSimulation, seconds: number): void {
  for (let i = 0; i < seconds * 30; i++) sim.step();
}

function shot(target: FormationEntity, patch: Partial<Projectile>): Projectile {
  const { x, y } = target.transform;
  return {
    id: 1, ownerId: 'b', faction: 'blue', weaponId: 'test', kind: 'volley',
    x, y, startX: x, startY: y, targetX: x, targetY: y, vx: 0, vy: 0, speed: 0,
    maxDist: 1e5, traveled: 0, damage: 10, cohesionDamage: 5, shockMorale: 0, penetration: 999,
    splashRadius: 0, subsystemChance: 0, caliberLabel: 'test', alive: true, ...patch,
  };
}

const eventTypes = (sim: BattleSimulation) => sim.getRecentEvents(160).map((e) => e.type);

describe('Unit loss and battle outcome', () => {
  it('sinks a ship that burns down to zero integrity and ends the battle', () => {
    const sim = stage('naval', [
      { id: 'b', faction: 'blue', templateId: 'bb', x: 5000, y: 5000 },
      { id: 'r', faction: 'red', templateId: 'dd', x: 35000, y: 35000 },
    ]);
    const ship = sim.getEntity('r')!;
    ship.stats.integrity = 2;
    ship.onFire = 1;
    run(sim, 10);

    expect(ship.alive).toBe(false);
    expect(eventTypes(sim).filter((t) => t === 'unit_destroyed')).toHaveLength(1);
    expect(sim.outcome?.winner).toBe('blue');
    expect(sim.outcome?.red.alive).toBe(0);

    const endedAt = sim.time;
    sim.step();
    expect(sim.advanceRealTime(0.1)).toBe(0);
    expect(sim.time).toBe(endedAt);
    expect(eventTypes(sim).filter((t) => t === 'battle_ended')).toHaveLength(1);
  });

  it('hands route and formation to the next ship when the flagship is lost', () => {
    const sim = stage('naval', [
      { id: 'b1', faction: 'blue', templateId: 'ca', x: 10000, y: 10000, division: 'd' },
      { id: 'b2', faction: 'blue', templateId: 'ca', x: 9000, y: 10000, division: 'd' },
      { id: 'b3', faction: 'blue', templateId: 'ca', x: 8000, y: 10000, division: 'd' },
      { id: 'r', faction: 'red', templateId: 'dd', x: 35000, y: 35000 },
    ]);
    sim.setDivisionFormation('d', 'wedge');
    sim.setWaypointOrder('b1', { x: 20000, y: 10000 }, true);
    sim.step();
    sim.getEntity('b1')!.stats.integrity = 0;
    sim.step();

    const next = sim.getEntity('b2')!;
    expect(next.orders.waypoints).toEqual([{ x: 20000, y: 10000 }]);
    expect(next.orders.mode).toBe('manual');
    expect(next.orders.divisionFormation).toBe('wedge');
    expect(eventTypes(sim)).toContain('flagship_succession');
    const before = next.transform.x;
    run(sim, 60);
    expect(next.transform.x).toBeGreaterThan(before + 300);
    expect(sim.getEntity('b3')!.orders.mode).toBe('division');
  });
});

describe('Damage model', () => {
  it('applies the rear multiplier once to melee damage', () => {
    const losses = [180, 0].map((facing) => {
      const sim = stage('land', [
        { id: 'b', faction: 'blue', templateId: 'infantry', x: 1000, y: 1000 },
        { id: 'r', faction: 'red', templateId: 'infantry', x: 1040, y: 1000, angleDeg: facing },
      ]);
      const attacker = sim.getEntity('b')!;
      attacker.orders.holdFire = false;
      attacker.weapons[0].cooldown = 99;
      attacker.weapons[1].cooldown = 0;
      sim.step();
      return 120 - sim.getEntity('r')!.stats.integrity;
    });
    const [front, rear] = losses;
    expect(front).toBeGreaterThan(0);
    expect(rear / front).toBeCloseTo(getDataPack('land').rules.rearDamageMult, 5);
  });

  it('lets a full-strength regiment survive the casualties of a rear charge', () => {
    const sim = stage('land', [
      { id: 'b', faction: 'blue', templateId: 'cavalry', x: 1000, y: 1000 },
      { id: 'r', faction: 'red', templateId: 'infantry', x: 1070, y: 1000, angleDeg: 0 },
    ]);
    const cav = sim.getEntity('b')!;
    cav.orders.holdFire = false;
    cav.chargeMomentum = 1;
    cav.transform.vx = 12;
    cav.weapons[0].cooldown = 0;
    sim.step();
    const inf = sim.getEntity('r')!;
    expect(inf.stats.integrity).toBeGreaterThan(0);
    expect(inf.stats.integrity).toBeLessThan(60);
    // Phase 2: morale now gives a 2s wavering countdown before the regiment breaks
    expect(inf.alive).toBe(true);
    expect(inf.routing).toBe(false);
    expect(inf.wavering).toBeGreaterThan(0);
    run(sim, 2.2);
    expect(inf.routing).toBe(true);
    expect(inf.alive).toBe(false);
  });

  it('hits a thin line with a round that crosses it within one step', () => {
    expect(segmentOrientedBoxEntry(0, 0, 1000, 0, 500, 0, 0, 20, 160)).toBeCloseTo(0.49, 5);
    expect(segmentOrientedBoxEntry(0, 0, 1000, 0, 500, 200, 0, 20, 160)).toBeNull();

    const sim = stage('land', [
      { id: 'b', faction: 'blue', templateId: 'infantry', x: 300, y: 1000 },
      { id: 'r', faction: 'red', templateId: 'infantry', x: 1000, y: 1000, angleDeg: 180 },
    ]);
    const target = sim.getEntity('r')!;
    sim.projectiles.push(shot(target, { x: 850, startX: 850, vx: 9000, speed: 9000 })); // 300 m per step
    sim.step();
    expect(target.stats.integrity).toBeLessThan(120);
    expect(sim.projectiles).toHaveLength(0);
  });

  it('damages units inside the blast of a near miss, but not those beyond it', () => {
    const sim = stage('land', [
      { id: 'b', faction: 'blue', templateId: 'infantry', x: 300, y: 300 },
      { id: 'near', faction: 'red', templateId: 'infantry', x: 1000, y: 1000 },
      { id: 'far', faction: 'red', templateId: 'infantry', x: 1000, y: 1500 },
    ]);
    const near = sim.getEntity('near')!;
    sim.projectiles.push(
      shot(near, { kind: 'artillery', y: 1000 + near.geometry.currentWidth / 2 + 30, splashRadius: 60, maxDist: 0 }),
    );
    sim.step();
    expect(near.stats.integrity).toBeLessThan(120);
    expect(sim.getEntity('far')!.stats.integrity).toBe(120);
  });

  it('makes the space shield absorb hull damage until it is drained', () => {
    const lossWithShield = (shield: number) => {
      const sim = stage('space', [
        { id: 'b', faction: 'blue', templateId: 'frigate', x: 2000, y: 2000 },
        { id: 'r', faction: 'red', templateId: 'dreadnought', x: 20000, y: 20000 },
      ]);
      const target = sim.getEntity('r')!;
      target.stats.cohesion = shield;
      sim.projectiles.push(shot(target, { damage: 20 }));
      sim.step();
      return 240 - target.stats.integrity;
    };
    const { shieldAbsorb } = getDataPack('space').rules;
    expect(lossWithShield(100) / lossWithShield(0)).toBeCloseTo(1 - shieldAbsorb, 5);
  });

  it('slows reloading when a ship\'s crew loses cohesion', () => {
    const cooldownAfter = (cohesion: number) => {
      const sim = stage('naval', [
        { id: 'b', faction: 'blue', templateId: 'bb', x: 5000, y: 5000 },
        { id: 'r', faction: 'red', templateId: 'dd', x: 35000, y: 35000 },
      ]);
      const ship = sim.getEntity('b')!;
      ship.stats.cohesion = cohesion;
      ship.weapons[0].cooldown = 10;
      run(sim, 5);
      return ship.weapons[0].cooldown;
    };
    expect(cooldownAfter(0)).toBeGreaterThan(cooldownAfter(100) + 1);
  });
});

describe('Movement and AI', () => {
  it('stops at the waypoint and turns toward an assigned target', () => {
    const sim = stage('land', [
      { id: 'b', faction: 'blue', templateId: 'infantry', x: 1000, y: 1000 },
      { id: 'r', faction: 'red', templateId: 'infantry', x: 1000, y: 2400 },
    ]);
    const unit = sim.getEntity('b')!;
    sim.setWaypointOrder('b', { x: 1100, y: 1000 });
    sim.setTargetOrder('b', 'r');
    run(sim, 60);
    expect(unit.orders.waypoints).toHaveLength(0);
    const { x, y } = unit.transform;
    run(sim, 120);
    expect(Math.hypot(unit.transform.x - x, unit.transform.y - y)).toBeLessThan(1);
    expect(unit.transform.angle).toBeCloseTo(Math.PI / 2, 1);
  });

  it('brakes a drifting spaceship once it has arrived', () => {
    const sim = stage('space', [
      { id: 'b', faction: 'blue', templateId: 'frigate', x: 10000, y: 10000 },
      { id: 'r', faction: 'red', templateId: 'frigate', x: 40000, y: 40000 },
    ]);
    sim.setWaypointOrder('b', { x: 15000, y: 10000 });
    run(sim, 240);
    const { vx, vy } = sim.getEntity('b')!.transform;
    expect(Math.hypot(vx, vy)).toBeLessThan(0.5);
  });

  it('derives the engagement distance from the edited weapon range', () => {
    const rangeWith = (range: number) => {
      const sim = stage(
        'naval',
        [
          { id: 'b', faction: 'blue', templateId: 'bb', x: 5000, y: 5000 },
          { id: 'r', faction: 'red', templateId: 'bb', x: 35000, y: 35000 },
        ],
        (pack) => (pack.weapons.gun_406.range = range),
      );
      return getEngageRange(sim.getEntity('b')!, sim.pack);
    };
    expect(rangeWith(29000)).toBeCloseTo(16385, 0);
    expect(rangeWith(14500)).toBeCloseTo(16385 / 2, 0);
  });

  it('pushes overlapping friendly regiments apart', () => {
    const sim = stage('land', [
      { id: 'b1', faction: 'blue', templateId: 'infantry', x: 1000, y: 1000 },
      { id: 'b2', faction: 'blue', templateId: 'infantry', x: 1005, y: 1010 },
      { id: 'r', faction: 'red', templateId: 'infantry', x: 2500, y: 2500 },
    ]);
    const [a, b] = sim.entities;
    run(sim, 10);
    const gap = Math.hypot(a.transform.x - b.transform.x, a.transform.y - b.transform.y);
    expect(gap).toBeGreaterThan(a.geometry.currentLength * 0.9);
  });

  it('drops the backlog instead of running at the step limit after a stall', () => {
    const sim = new BattleSimulation(cloneDataPack(getDataPack('naval')), 0, 3);
    sim.speed = 15;
    for (let i = 0; i < 10; i++) sim.advanceRealTime(0.1);
    expect(sim.advanceRealTime(1 / 60)).toBeLessThanOrEqual(9);
  });
});

describe('Determinism', () => {
  it.each(['naval', 'land', 'space'] as const)('replays the same %s battle from the same seed', (domain) => {
    const play = (listen: boolean) => {
      const sim = new BattleSimulation(cloneDataPack(getDataPack(domain)), 0, 4242);
      if (listen) sim.visuals.subscribe(() => undefined);
      const log: unknown[] = [];
      sim.eventBus.subscribe((e) => log.push(e));
      run(sim, 120);
      return JSON.stringify({ log, entities: sim.entities, time: sim.time, outcome: sim.outcome });
    };
    expect(play(true)).toBe(play(false));
  });
});

describe('Data packs and deployment', () => {
  it.each(['line_ahead', 'line_abreast', 'echelon', 'wedge'] as DivisionFormationId[])(
    'deploys a %s division already in its slots',
    (divisionFormation) => {
      const pack = cloneDataPack(getDataPack('naval'));
      const roster = [
        { templateId: 'ca', count: 4, divisionName: '', divisionFormation },
        { templateId: 'dd', count: 3, divisionName: '', divisionFormation },
      ];
      const sc = buildCustomScenario(pack, { name: 't', blueRoster: roster, redRoster: roster });
      const spots = new Set(sc.units.map((u) => `${Math.round(u.x)},${Math.round(u.y)}`));
      expect(spots.size).toBe(14);

      const [lead, second] = sc.units; // blue faces north: forward is -y, right is +x
      const s = pack.rules.divisionSpacing;
      const expected = {
        line_ahead: [0, s],
        line_abreast: [s, 0],
        echelon: [s * 0.72, s * 0.72],
        wedge: [s * 0.78, s * 0.78],
      }[divisionFormation];
      expect(second.x - lead.x).toBeCloseTo(expected[0], 3);
      expect(second.y - lead.y).toBeCloseTo(expected[1], 3);
    },
  );

  it.each(['naval', 'land', 'space'] as const)('accepts the built-in %s pack', (domain) => {
    expect(parseDataPack(getDataPack(domain)).errors).toEqual([]);
  });

  it('fills in rules missing from packs saved by older versions', () => {
    const old = JSON.parse(JSON.stringify(getDataPack('space')));
    delete old.rules.cohesionRole;
    delete old.rules.camera;
    const { pack } = parseDataPack(old);
    expect(pack?.rules.cohesionRole).toBe('shield');
    expect(pack?.rules.camera.follow).toBeGreaterThan(0);
  });

  it('reports dangling weapon and template references', () => {
    const bad = cloneDataPack(getDataPack('land'));
    bad.templates.infantry.weapons[0].weaponId = 'no_such_gun';
    bad.scenarios[0].units[0].templateId = 'no_such_unit';
    const { pack, errors } = parseDataPack(bad);
    expect(pack).toBeNull();
    expect(errors.join()).toContain('no_such_gun');
    expect(errors.join()).toContain('no_such_unit');
    expect(parseDataPack(null).pack).toBeNull();
    expect(parseDataPack({ ...bad, templates: { x: {} } }).pack).toBeNull();
  });
});
