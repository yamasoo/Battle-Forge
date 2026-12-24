import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDataPack } from '../src/data';
import {
  buildCustomScenario,
  cloneDataPack,
  uniqueDiyId,
  upsertUnitTemplate,
  upsertWeaponSpec,
} from '../src/engine/forgeStore';
import type { DataPack, DivisionFormationId, ScenarioUnitSpawn } from '../src/types';

const MARGIN = 200;

function assertInsideMap(units: ScenarioUnitSpawn[], pack: DataPack): void {
  for (const u of units) {
    expect(u.x, `${u.id}.x`).toBeGreaterThanOrEqual(MARGIN);
    expect(u.x, `${u.id}.x`).toBeLessThanOrEqual(pack.rules.worldWidth - MARGIN);
    expect(u.y, `${u.id}.y`).toBeGreaterThanOrEqual(MARGIN);
    expect(u.y, `${u.id}.y`).toBeLessThanOrEqual(pack.rules.worldHeight - MARGIN);
  }
}

function assertNoSharedSpots(units: ScenarioUnitSpawn[]): void {
  const spots = new Set(units.map((u) => `${u.x},${u.y}`));
  expect(spots.size).toBe(units.length);
}

function byFaction(units: ScenarioUnitSpawn[], faction: 'blue' | 'red'): ScenarioUnitSpawn[] {
  return units.filter((u) => u.faction === faction);
}

describe('Phase 0 C4: buildCustomScenario 2D squeeze', () => {
  it('spreads an 8-unit land line_ahead division along depth without clamping', () => {
    const pack = cloneDataPack(getDataPack('land'));
    const spacing = pack.rules.divisionSpacing;
    const roster = [
      { templateId: 'infantry', count: 8, divisionName: '甲團', divisionFormation: 'line_ahead' as DivisionFormationId },
    ];
    const sc = buildCustomScenario(pack, { name: 'C4', blueRoster: roster, redRoster: roster });
    const blue = byFaction(sc.units, 'blue');
    const red = byFaction(sc.units, 'red');
    expect(sc.units).toHaveLength(16);
    assertInsideMap(sc.units, pack);
    assertNoSharedSpots(sc.units);

    // Land: w = h = 2800, blue baseY = 1848 -> depth south = 2800 - 200 - 1848 = 752;
    // red baseY = 952 -> depth north = 952 - 200 = 752.
    const depth = pack.rules.worldHeight - MARGIN - pack.rules.worldHeight * 0.66;
    const forwardExtent = (8 - 1) * spacing;
    const squeeze = Math.min(1, depth / forwardExtent);
    expect(squeeze).toBeCloseTo(752 / 1330, 5);
    const step = spacing * squeeze;

    for (const side of [blue, red]) {
      const ys = side.map((u) => u.y);
      expect(new Set(ys).size).toBe(8);
      for (let i = 1; i < side.length; i++) {
        const gap = Math.abs(side[i].y - side[i - 1].y);
        expect(gap).toBeGreaterThan(50);
        expect(gap).toBeCloseTo(step, 2);
      }
    }
    // Blue trails south (y grows), red trails north (y shrinks).
    expect(blue[7].y).toBeGreaterThan(blue[0].y);
    expect(red[7].y).toBeLessThan(red[0].y);
  });

  it('squeezes an oversized line_abreast roster laterally into [200, w-200]', () => {
    const pack = cloneDataPack(getDataPack('land'));
    const roster = [
      { templateId: 'infantry', count: 20, divisionName: '寬正面', divisionFormation: 'line_abreast' as DivisionFormationId },
    ];
    const sc = buildCustomScenario(pack, { name: 'C4-wide', blueRoster: roster, redRoster: roster });
    assertInsideMap(sc.units, pack);
    assertNoSharedSpots(sc.units);
    for (const side of [byFaction(sc.units, 'blue'), byFaction(sc.units, 'red')]) {
      const xs = side.map((u) => u.x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(pack.rules.worldWidth - MARGIN * 2, 6);
      expect(new Set(xs).size).toBe(20);
    }
  });

  it('applies one shared squeeze factor to forward and right for mixed formations', () => {
    const pack = cloneDataPack(getDataPack('land'));
    const spacing = pack.rules.divisionSpacing;
    const roster = [
      { templateId: 'infantry', count: 8, divisionName: '縱隊', divisionFormation: 'line_ahead' as DivisionFormationId },
      { templateId: 'cavalry', count: 8, divisionName: '橫隊', divisionFormation: 'line_abreast' as DivisionFormationId },
    ];
    const sc = buildCustomScenario(pack, { name: 'C4-mix', blueRoster: roster, redRoster: roster });
    assertInsideMap(sc.units, pack);
    assertNoSharedSpots(sc.units);
    const blue = byFaction(sc.units, 'blue');
    const depth = pack.rules.worldHeight - MARGIN - pack.rules.worldHeight * 0.66;
    const squeeze = depth / (7 * spacing);
    const forwardStep = blue[1].y - blue[0].y;
    const lateralStep = blue[9].x - blue[8].x;
    expect(blue[7].y - blue[0].y).toBeCloseTo(7 * spacing * squeeze, 2);
    expect(forwardStep).toBeCloseTo(spacing * squeeze, 2);
    expect(lateralStep).toBeCloseTo(forwardStep, 2);
  });
});

describe('Phase 0 C13: unique DIY ids', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mints the first unused incremented suffix', () => {
    expect(uniqueDiyId('infantry', [])).toBe('infantry_diy_1');
    expect(uniqueDiyId('infantry', ['infantry_diy_1'])).toBe('infantry_diy_2');
    expect(uniqueDiyId('infantry', ['infantry_diy_1', 'infantry_diy_2', 'infantry_diy_4'])).toBe('infantry_diy_3');
    const existing = ['musket_volley_diy_1', 'musket_volley_diy_2'];
    expect(uniqueDiyId('musket_volley', new Set(existing))).toBe('musket_volley_diy_3');
    expect(existing).toEqual(['musket_volley_diy_1', 'musket_volley_diy_2']);
  });

  it('gives two copies made in the same millisecond distinct template ids', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    const pack = cloneDataPack(getDataPack('land'));
    const source = pack.templates.infantry;
    const first = uniqueDiyId(source.templateId, Object.keys(pack.templates));
    upsertUnitTemplate(pack, { ...structuredClone(source), templateId: first });
    const second = uniqueDiyId(source.templateId, Object.keys(pack.templates));
    upsertUnitTemplate(pack, { ...structuredClone(source), templateId: second });
    expect(first).toBe('infantry_diy_1');
    expect(second).toBe('infantry_diy_2');
    expect(pack.templates[first]).toBeDefined();
    expect(pack.templates[second]).toBeDefined();
    expect(Object.keys(pack.templates).filter((k) => k.startsWith('infantry_diy_')).sort()).toEqual([first, second]);
  });

  it('gives two copies made in the same millisecond distinct weapon ids', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    const pack = cloneDataPack(getDataPack('land'));
    const source = pack.weapons.musket_volley;
    const first = uniqueDiyId(source.id, Object.keys(pack.weapons));
    upsertWeaponSpec(pack, { ...structuredClone(source), id: first });
    const second = uniqueDiyId(source.id, Object.keys(pack.weapons));
    upsertWeaponSpec(pack, { ...structuredClone(source), id: second });
    expect(first).toBe('musket_volley_diy_1');
    expect(second).toBe('musket_volley_diy_2');
    expect(pack.weapons[first]).toBeDefined();
    expect(pack.weapons[second]).toBeDefined();
  });
});
