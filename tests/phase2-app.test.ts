import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { cloneDataPack } from '../src/engine/forgeStore';
import { describeTerrainModifiers, terrainSummary } from '../src/engine/terrain';
import { BattleSimulation } from '../src/engine/simulation';
import { DEFAULT_GAME_SETTINGS, normalizeGameSettings } from '../src/app/settings';
import { buildReplaySearch, buildReplayUrl, parseReplayParams } from '../src/app/replay';
import { buildReportJson, computeMvp, isKeyEvent, selectHighlights } from '../src/app/battleReport';
import { nextFocusIndex } from '../src/ui/modal';
import type { CombatEvent, DomainId, FormationEntity, ScenarioConfig, ScenarioUnitSpawn } from '../src/types';

function stage(domain: DomainId, units: ScenarioUnitSpawn[]): BattleSimulation {
  const pack = cloneDataPack(getDataPack(domain));
  const scenario: ScenarioConfig = { id: 'p2', name: 'p2', description: '', domain, terrain: [], units };
  const sim = new BattleSimulation(pack, scenario, 7);
  for (const entity of sim.entities) {
    entity.orders.mode = 'manual';
    entity.orders.holdFire = true;
  }
  return sim;
}

function run(sim: BattleSimulation, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) sim.step();
}

const unit = (id: string, faction: 'blue' | 'red', x: number, y: number, templateId = 'infantry'): ScenarioUnitSpawn => ({
  id,
  name: id,
  faction,
  templateId,
  divisionId: `div_${id}`,
  divisionName: id,
  x,
  y,
  angleDeg: 0,
});

const eventTypes = (sim: BattleSimulation) => sim.getRecentEvents(160).map((e) => e.type);

describe('Phase 2 P5/P6: wavering countdown before morale breaks', () => {
  it('starts a 2s countdown, then routs a healthy unit into a pending rally', () => {
    const sim = stage('land', [
      unit('b_waver', 'blue', 1000, 1000),
      unit('b_keep', 'blue', 800, 700),
      unit('r_far', 'red', 2400, 2400),
    ]);
    const target = sim.getEntity('b_waver')!;
    target.stats.cohesion = 25;

    sim.step();
    expect(target.alive).toBe(true);
    expect(target.routing).toBe(false);
    expect(target.wavering).toBeGreaterThan(1.9);
    expect(eventTypes(sim)).toContain('unit_wavering');

    run(sim, 1);
    expect(target.alive).toBe(true);
    expect(target.wavering).toBeLessThan(1.1);

    run(sim, 1.2);
    // Since the Rally rework a unit with enough strength left flees and later re-forms.
    expect(target.routing).toBe(true);
    expect(target.alive).toBe(true);
    expect(target.wavering).toBe(0);
    expect(target.rallyTimer ?? 0).toBeGreaterThan(0);
    expect(eventTypes(sim).filter((t) => t === 'unit_routing')).toHaveLength(1);
  });

  it('permanently shatters a unit that breaks below 18% strength and zeroes its troop count', () => {
    const sim = stage('land', [
      unit('b_waver', 'blue', 1000, 1000),
      unit('b_keep', 'blue', 800, 700),
      unit('r_far', 'red', 2400, 2400),
    ]);
    const target = sim.getEntity('b_waver')!;
    target.stats.integrity = target.stats.maxIntegrity * 0.1;
    target.stats.cohesion = 25;

    run(sim, 2.4);
    expect(target.routing).toBe(true);
    expect(target.alive).toBe(false);
    expect(target.wavering).toBe(0);
    expect(target.stats.troopCount).toBe(0);
  });

  it('cancels the countdown when cohesion recovers above the wavering band', () => {
    const sim = stage('land', [
      unit('b_waver', 'blue', 1000, 1000),
      unit('r_far', 'red', 2400, 2400),
    ]);
    const target = sim.getEntity('b_waver')!;
    target.stats.cohesion = 30;
    sim.step();
    expect(target.wavering).toBeGreaterThan(0);

    target.stats.cohesion = 100;
    run(sim, 3);
    expect(target.alive).toBe(true);
    expect(target.routing).toBe(false);
    expect(target.wavering).toBe(0);
    expect(eventTypes(sim)).not.toContain('unit_routing');
  });

  it('still removes a unit immediately when integrity reaches zero', () => {
    const sim = stage('land', [
      unit('b_sunk', 'blue', 1000, 1000),
      unit('r_far', 'red', 2400, 2400),
    ]);
    const target = sim.getEntity('b_sunk')!;
    target.stats.integrity = 0;
    sim.step();
    expect(target.alive).toBe(false);
    expect(target.routing).toBe(false);
    expect(target.stats.troopCount).toBe(0);
    expect(eventTypes(sim)).toContain('unit_destroyed');
  });
});

describe('Phase 2 S3: terrain descriptions', () => {
  it('describes hill modifiers in Traditional Chinese', () => {
    const pack = getDataPack('land');
    const hill = pack.rules.terrainRules.hill;
    const text = describeTerrainModifiers(hill);
    expect(text).toContain('速度 -18%');
    expect(text).toContain('防禦 +14');
    expect(text).toContain('射程 +18%');
    expect(describeTerrainModifiers(pack.rules.terrainRules.open)).toBe('無修正');
    const summary = terrainSummary(pack.rules, pack.scenarios[0].terrain, 1400, 1400);
    expect(summary.kind).toBe('hill');
    expect(summary.label).toBe(hill.label);
  });
});

describe('Phase 2 P3/P6: game settings persistence helpers', () => {
  it('normalizes bad values back to safe defaults', () => {
    expect(normalizeGameSettings(null)).toEqual(DEFAULT_GAME_SETTINGS);
    const parsed = normalizeGameSettings({ volume: 4, muted: true, slowMoOnKill: 'yes', autoPauseOnMajor: false });
    expect(parsed.volume).toBe(1);
    expect(parsed.muted).toBe(true);
    expect(parsed.slowMoOnKill).toBe(true);
    expect(parsed.autoPauseOnMajor).toBe(false);
    expect(normalizeGameSettings({ volume: Number.NaN }).volume).toBe(DEFAULT_GAME_SETTINGS.volume);
  });
});

describe('Phase 2 F10: replay link helpers', () => {
  it('round-trips scenario and seed through the query string', () => {
    const search = `?${buildReplaySearch('land', 'land_waterloo_ref', 4242)}`;
    expect(parseReplayParams(search)).toEqual({ domain: 'land', scenarioId: 'land_waterloo_ref', seed: 4242 });
    const url = buildReplayUrl('http://localhost:5173/?seed=1#x', 'naval', 'naval_strait_clash', 99);
    expect(url).toBe('http://localhost:5173/?scenario=naval%3Anaval_strait_clash&seed=99');
  });

  it('rejects incomplete or invalid replay params', () => {
    expect(parseReplayParams('')).toBeNull();
    expect(parseReplayParams('?seed=5')).toBeNull();
    expect(parseReplayParams('?scenario=mars:foo&seed=5')).toBeNull();
    expect(parseReplayParams('?scenario=land:land_waterloo_ref&seed=abc')).toBeNull();
  });
});

const ev = (partial: Partial<CombatEvent> & Pick<CombatEvent, 'id' | 'type' | 'time' | 'text'>): CombatEvent => ({
  entityId: 'e',
  severity: 0.5,
  focusWeight: 50,
  x: 0,
  y: 0,
  ...partial,
});

describe('Phase 2 P8: battle report helpers', () => {
  it('filters key events and keeps the most impactful when over the limit', () => {
    expect(isKeyEvent(ev({ id: 1, type: 'order_issued', time: 1, text: 'x' }))).toBe(false);
    expect(isKeyEvent(ev({ id: 2, type: 'unit_destroyed', time: 2, text: 'y' }))).toBe(true);
    const events = Array.from({ length: 6 }, (_, i) =>
      ev({ id: i + 1, type: 'unit_destroyed', time: 10 + i, text: `kill ${i}`, focusWeight: 60 + i, severity: 1 }),
    );
    const picked = selectHighlights(events, 3);
    expect(picked).toHaveLength(3);
    expect(picked.map((e) => e.id)).toEqual([4, 5, 6]);
    expect(picked[0].time).toBeLessThanOrEqual(picked[1].time);
  });

  it('credits kills to the attacker recorded in targetId for MVP', () => {
    const entities = [{ id: 'a' }, { id: 'b' }] as FormationEntity[];
    const events = [
      ev({ id: 1, type: 'unit_destroyed', time: 10, text: 'k1', targetId: 'a' }),
      ev({ id: 2, type: 'unit_destroyed', time: 12, text: 'k2', targetId: 'a' }),
      ev({ id: 3, type: 'unit_destroyed', time: 13, text: 'k3', targetId: 'b' }),
    ];
    const mvp = computeMvp(events, entities);
    expect(mvp?.entityId).toBe('a');
    expect(mvp?.kills).toBe(2);
    const json = JSON.parse(buildReportJson({
      scenarioName: 's',
      seed: 5,
      time: 61.234,
      winner: 'blue',
      reason: 'objective',
      objectives: [],
      highlights: events,
      mvp,
    }));
    expect(json.seed).toBe(5);
    expect(json.highlights).toHaveLength(3);
    expect(json.mvp.entityId).toBe('a');
  });
});

describe('Phase 2 U12: modal focus cycling', () => {
  it('wraps forwards and backwards and exits -1 sensibly', () => {
    expect(nextFocusIndex(0, 3, false)).toBe(1);
    expect(nextFocusIndex(2, 3, false)).toBe(0);
    expect(nextFocusIndex(0, 3, true)).toBe(2);
    expect(nextFocusIndex(-1, 3, false)).toBe(0);
    expect(nextFocusIndex(-1, 3, true)).toBe(2);
    expect(nextFocusIndex(0, 0, false)).toBe(-1);
  });
});
