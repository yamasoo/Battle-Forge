import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_DATA_PACKS, getDataPack } from '../src/data';
import { cloneDataPack } from '../src/engine/forgeStore';
import { BattleSimulation } from '../src/engine/simulation';
import { SpatialGrid, spatialIndexConfig } from '../src/engine/spatialGrid';
import type { DataPack, ScenarioConfig, ScenarioUnitSpawn } from '../src/types';

afterEach(() => {
  spatialIndexConfig.enabled = true;
  spatialIndexConfig.minEntities = 24;
});

/** Everything that decides a battle, rounded to nothing: must match exactly. */
function snapshot(sim: BattleSimulation): string {
  return JSON.stringify({
    t: sim.time,
    o: sim.outcome?.winner ?? null,
    p: sim.projectiles.length,
    e: sim.entities.map((e) => [e.id, e.alive, e.routing, e.transform.x, e.transform.y, e.transform.angle, e.stats.integrity, e.stats.cohesion, e.orders.targetEntityId, sim.isEnemySpotted(e.id), sim.getEnemyIntelLevel(e.id)]),
  });
}

function run(pack: DataPack, scenario: ScenarioConfig, seed: number, steps: number, indexed: boolean): string[] {
  spatialIndexConfig.enabled = indexed;
  spatialIndexConfig.minEntities = 0; // force the indexed path even for small battles
  const sim = new BattleSimulation(cloneDataPack(pack), { ...scenario, units: scenario.units.map((u) => ({ ...u })) }, seed);
  const out: string[] = [];
  for (let i = 0; i < steps && !sim.outcome; i++) {
    sim.step();
    if (i % 30 === 0) out.push(snapshot(sim));
  }
  out.push(snapshot(sim));
  return out;
}

export function bigLandScenario(perSide: number): { pack: DataPack; scenario: ScenarioConfig } {
  const pack = cloneDataPack(getDataPack('land'));
  pack.rules.worldWidth = 12000;
  pack.rules.worldHeight = 12000;
  const kinds = ['infantry', 'infantry', 'longbowmen', 'artillery', 'cavalry'];
  const units: ScenarioUnitSpawn[] = [];
  for (const faction of ['blue', 'red'] as const) {
    for (let i = 0; i < perSide; i++) {
      const col = i % 25;
      const row = Math.floor(i / 25);
      units.push({
        id: `${faction}_${i}`,
        name: `${faction}${i}`,
        faction,
        templateId: kinds[i % kinds.length],
        divisionId: `${faction}_div_${Math.floor(i / 4)}`,
        divisionName: `${faction}${Math.floor(i / 4)}`,
        x: 1500 + col * 360,
        y: faction === 'blue' ? 6800 + row * 260 : 5200 - row * 260,
        angleDeg: faction === 'blue' ? -90 : 90,
      });
    }
  }
  return { pack, scenario: { id: 'bench', name: 'bench', description: '', domain: 'land', terrain: [], units } };
}

describe('spatial grid', () => {
  it('returns each overlapping item once, in ascending order', () => {
    const g = new SpatialGrid(10, 5);
    g.insert(3, 0, 0, 25, 5);
    g.insert(1, 5, 5, 6, 6);
    g.insert(4, 100, 100, 101, 101);
    expect(g.query(0, 0, 30, 10)).toEqual([1, 3]);
    expect(g.query(90, 90, 95, 95)).toEqual([]);
  });
});

describe('spatial index gives exactly the same battles', () => {
  const cases: Array<[string, DataPack, ScenarioConfig]> = [];
  for (const domain of ['naval', 'land', 'space'] as const) {
    for (const sc of BUILTIN_DATA_PACKS[domain].scenarios) cases.push([`${domain}/${sc.id}`, BUILTIN_DATA_PACKS[domain], sc]);
  }
  it.each(cases)('%s', (_name, pack, scenario) => {
    const plain = run(pack, scenario, 5, 1800, false);
    const indexed = run(pack, scenario, 5, 1800, true);
    expect(indexed).toEqual(plain);
  }, 120000);

  it('a 150-per-side battle that reaches contact', () => {
    const { pack, scenario } = bigLandScenario(150);
    const plain = run(pack, scenario, 9, 1500, false);
    const indexed = run(pack, scenario, 9, 1500, true);
    expect(indexed.length).toBe(plain.length);
    expect(indexed).toEqual(plain);
  }, 300000);
});

describe('pruned nearest-target search', () => {
  it('matches the original full scan on random layouts, ties included', async () => {
    const { pickBestTarget } = await import('../src/engine/ai');
    const reference = (entity: { faction: string; unitClass: string; transform: { x: number; y: number } }, all: typeof sim.entities) => {
      let best = null;
      let bestScore = Infinity;
      for (const other of all) {
        if (!other.alive || other.faction === entity.faction) continue;
        let w = Math.hypot(other.transform.x - entity.transform.x, other.transform.y - entity.transform.y);
        if (entity.unitClass === 'battleship' && other.unitClass === 'battleship') w *= 0.78;
        if (w < bestScore) {
          bestScore = w;
          best = other;
        }
      }
      return best;
    };
    const { pack, scenario } = bigLandScenario(40);
    const sim = new BattleSimulation(pack, scenario, 1);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let trial = 0; trial < 2000; trial++) {
      for (const e of sim.entities) {
        // coarse coordinates make exact distance ties common
        e.transform.x = Math.round(rnd() * 40) * 50;
        e.transform.y = Math.round(rnd() * 40) * 50;
        e.alive = rnd() > 0.1;
        e.unitClass = rnd() > 0.5 ? 'battleship' : 'infantry';
        e.orders.targetEntityId = null;
      }
      const me = sim.entities[trial % sim.entities.length];
      expect(pickBestTarget(me, sim.entities)).toBe(reference(me, sim.entities));
    }
  });
});
