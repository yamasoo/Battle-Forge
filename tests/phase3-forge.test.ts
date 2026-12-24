import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDataPack } from '../src/data';
import {
  buildCustomScenario,
  buildTerrainPreset,
  clearPackOverride,
  cloneDataPack,
  computeRosterCost,
  computeTemplateCost,
  CUSTOM_ROSTER_BUDGET,
  FORGE_ROSTERS_STORAGE_KEY,
  loadForgeRosters,
  parseDataPack,
  restorePackBackup,
  saveForgeRosters,
  savePackOverride,
  terrainPresetOptions,
  validateScenario,
  type CustomRosterEntry,
  type TerrainPresetId,
} from '../src/engine/forgeStore';
import type {
  DataPack,
  DivisionFormationId,
  DomainId,
  ObjectiveConfig,
  ScenarioConfig,
  ScenarioUnitSpawn,
  TerrainKind,
} from '../src/types';

const MARGIN = 200;
const DOMAINS: DomainId[] = ['naval', 'land', 'space'];

type LooseScenario = Omit<ScenarioConfig, 'visionMultiplier' | 'reinforcements'> & {
  visionMultiplier?: unknown;
  reinforcements?: unknown;
};

function assertInsideMap(units: ScenarioUnitSpawn[], pack: DataPack): void {
  for (const u of units) {
    expect(u.x, `${u.id}.x >= margin`).toBeGreaterThanOrEqual(MARGIN);
    expect(u.x, `${u.id}.x <= w-margin`).toBeLessThanOrEqual(pack.rules.worldWidth - MARGIN);
    expect(u.y, `${u.id}.y >= margin`).toBeGreaterThanOrEqual(MARGIN);
    expect(u.y, `${u.id}.y <= h-margin`).toBeLessThanOrEqual(pack.rules.worldHeight - MARGIN);
  }
}

function assertNoSharedSpots(units: ScenarioUnitSpawn[]): void {
  const spots = new Set(units.map((u) => `${u.x},${u.y}`));
  expect(spots.size).toBe(units.length);
}

function rosterEntry(templateId: string, count: number, divisionFormation: DivisionFormationId): CustomRosterEntry {
  return { templateId, count, divisionName: `${templateId} 分隊`, divisionFormation };
}

function templateIds(pack: DataPack): [string, string] {
  const ids = Object.keys(pack.templates);
  return [ids[0], ids[1] ?? ids[0]];
}

describe('S7: buildCustomScenario 部署方向與地形', () => {
  it('keeps the legacy south deployment when blueSide is omitted or south', () => {
    for (const domain of DOMAINS) {
      const pack = cloneDataPack(getDataPack(domain));
      const [a, b] = templateIds(pack);
      const rosters = {
        blueRoster: [rosterEntry(a, 4, 'line_ahead'), rosterEntry(b, 3, 'line_abreast')],
        redRoster: [rosterEntry(a, 5, 'echelon')],
      };
      const legacy = buildCustomScenario(pack, { name: 'legacy', ...rosters });
      const south = buildCustomScenario(pack, { name: 'south', ...rosters, blueSide: 'south' });
      expect(south.units).toEqual(legacy.units);
      const mid = pack.rules.worldHeight / 2;
      const blue = legacy.units.filter((u) => u.faction === 'blue');
      const red = legacy.units.filter((u) => u.faction === 'red');
      expect(blue.every((u) => u.y >= mid)).toBe(true);
      expect(red.every((u) => u.y <= mid)).toBe(true);
      expect(blue.every((u) => u.angleDeg === -90)).toBe(true);
      expect(red.every((u) => u.angleDeg === 90)).toBe(true);
      assertInsideMap(legacy.units, pack);
      assertNoSharedSpots(legacy.units);
    }
  });

  it('deploys blue from the north edge facing south when blueSide is north', () => {
    for (const domain of DOMAINS) {
      const pack = cloneDataPack(getDataPack(domain));
      const [a, b] = templateIds(pack);
      const blueRoster = [rosterEntry(a, 8, 'line_ahead'), rosterEntry(b, 6, 'line_abreast')];
      const redRoster = [rosterEntry(a, 8, 'line_ahead'), rosterEntry(b, 4, 'echelon')];
      const sc = buildCustomScenario(pack, { name: 'north', blueRoster, redRoster, blueSide: 'north' });
      const h = pack.rules.worldHeight;
      const blue = sc.units.filter((u) => u.faction === 'blue');
      const red = sc.units.filter((u) => u.faction === 'red');
      expect(blue).toHaveLength(14);
      expect(red).toHaveLength(12);
      assertInsideMap(sc.units, pack);
      assertNoSharedSpots(sc.units);
      expect(blue.every((u) => u.y < h / 2)).toBe(true);
      expect(red.every((u) => u.y > h / 2)).toBe(true);
      expect(blue.every((u) => u.angleDeg === 90)).toBe(true);
      expect(red.every((u) => u.angleDeg === -90)).toBe(true);

      // Blue trails north behind its 0.34h base line (facing south); red trails south behind 0.66h (facing north).
      const blueLine = blue.slice(0, 8);
      const redLine = red.slice(0, 8);
      const blueStep = blueLine[0].y - blueLine[1].y;
      const redStep = redLine[1].y - redLine[0].y;
      expect(blueStep).toBeGreaterThan(1);
      expect(redStep).toBeGreaterThan(1);
      for (let i = 1; i < 8; i++) {
        expect(blueLine[0].y - blueLine[i].y).toBeCloseTo(i * blueStep, 3);
        expect(redLine[i].y - redLine[0].y).toBeCloseTo(i * redStep, 3);
      }
      expect(blueLine[0].y).toBeCloseTo(h * 0.34, 5);
      expect(redLine[0].y).toBeCloseTo(h * 0.66, 5);
    }
  });

  it('uses the supplied terrain preset and falls back to the pack default', () => {
    const pack = cloneDataPack(getDataPack('land'));
    const [a] = templateIds(pack);
    const roster = [rosterEntry(a, 2, 'line_ahead')];
    const hill = buildTerrainPreset(pack, 'hill');
    const withHill = buildCustomScenario(pack, { name: 'hill', blueRoster: roster, redRoster: roster, terrain: hill });
    expect(withHill.terrain).toEqual(hill);
    const legacy = buildCustomScenario(pack, {
      name: 'legacy',
      blueRoster: roster,
      redRoster: roster,
      terrain: buildTerrainPreset(pack, 'default'),
    });
    expect(legacy.terrain).toEqual(pack.scenarios[0].terrain);
  });
});

const LEGAL_KINDS: Record<DomainId, TerrainKind[]> = {
  land: ['hill', 'forest', 'river', 'shoal'],
  naval: ['shoal', 'reef', 'nebula'],
  space: ['asteroid', 'nebula'],
};
const PRESET_IDS: TerrainPresetId[] = ['default', 'open', 'hill', 'forest', 'river'];

describe('S7: terrainPresetOptions / buildTerrainPreset', () => {
  it('lists all presets with non-empty labels for every domain', () => {
    for (const domain of DOMAINS) {
      const opts = terrainPresetOptions(domain);
      expect(opts.map((o) => o.id)).toEqual(PRESET_IDS);
      expect(opts.every((o) => o.label.trim().length > 0)).toBe(true);
    }
  });

  it('maps default/open and produces in-bounds patches of legal domain kinds', () => {
    for (const domain of DOMAINS) {
      const pack = cloneDataPack(getDataPack(domain));
      expect(buildTerrainPreset(pack, 'default')).toBeUndefined();
      expect(buildTerrainPreset(pack, 'open')).toEqual([]);
      const w = pack.rules.worldWidth;
      const h = pack.rules.worldHeight;
      for (const preset of PRESET_IDS.filter((p) => p !== 'default' && p !== 'open')) {
        const list = buildTerrainPreset(pack, preset) ?? [];
        expect(list.length, `${domain}/${preset}`).toBeGreaterThan(0);
        expect(new Set(list.map((p) => p.id)).size, `${domain}/${preset} ids`).toBe(list.length);
        for (const p of list) {
          expect(LEGAL_KINDS[domain], `${domain}/${preset} ${p.kind}`).toContain(p.kind);
          expect(p.rx).toBeGreaterThan(0);
          expect(p.ry).toBeGreaterThan(0);
          expect(p.x - p.rx).toBeGreaterThanOrEqual(0);
          expect(p.x + p.rx).toBeLessThanOrEqual(w);
          expect(p.y - p.ry).toBeGreaterThanOrEqual(0);
          expect(p.y + p.ry).toBeLessThanOrEqual(h);
        }
      }
    }
  });

  it('builds the expected kinds for each domain preset', () => {
    const land = cloneDataPack(getDataPack('land'));
    const landHill = buildTerrainPreset(land, 'hill') ?? [];
    expect(landHill.map((p) => p.kind)).toEqual(['hill']);
    expect(landHill[0].elevation).toBe(2);
    expect((buildTerrainPreset(land, 'forest') ?? []).map((p) => p.kind)).toEqual(['forest', 'forest']);
    expect((buildTerrainPreset(land, 'river') ?? []).map((p) => p.kind).sort()).toEqual(['river', 'river', 'shoal']);

    const naval = cloneDataPack(getDataPack('naval'));
    expect((buildTerrainPreset(naval, 'hill') ?? []).map((p) => p.kind)).toEqual(['shoal']);
    expect((buildTerrainPreset(naval, 'forest') ?? []).map((p) => p.kind)).toEqual(['nebula']);
    expect((buildTerrainPreset(naval, 'river') ?? []).map((p) => p.kind).sort()).toEqual(['reef', 'shoal']);

    const space = cloneDataPack(getDataPack('space'));
    expect((buildTerrainPreset(space, 'hill') ?? []).map((p) => p.kind)).toEqual(['asteroid']);
    expect((buildTerrainPreset(space, 'forest') ?? []).map((p) => p.kind)).toEqual(['nebula']);
    expect((buildTerrainPreset(space, 'river') ?? []).map((p) => p.kind).sort()).toEqual(['asteroid', 'nebula']);
  });
});

describe('S7: computeRosterCost', () => {
  it('matches count * template cost and ignores unknown templates', () => {
    const pack = cloneDataPack(getDataPack('land'));
    const roster: CustomRosterEntry[] = [
      { templateId: 'infantry', count: 3, divisionName: '甲', divisionFormation: 'line_ahead' },
      { templateId: 'cavalry', count: 2, divisionName: '乙', divisionFormation: 'wedge' },
      { templateId: 'missing_template', count: 9, divisionName: '丙', divisionFormation: 'echelon' },
    ];
    expect(computeRosterCost(pack, roster)).toBe(
      3 * computeTemplateCost(pack, pack.templates.infantry) + 2 * computeTemplateCost(pack, pack.templates.cavalry),
    );
    expect(computeRosterCost(pack, [])).toBe(0);
    expect(computeRosterCost(pack, [roster[2]])).toBe(0);
    expect(CUSTOM_ROSTER_BUDGET).toBe(5000);
  });
});

const checkScenario = (pack: DataPack, scenario: LooseScenario): string[] =>
  validateScenario(pack, scenario as unknown as ScenarioConfig);

describe('S3/S6/S8: validateScenario 新欄位', () => {
  function freshScenario(domain: DomainId): { pack: DataPack; scenario: LooseScenario; setObjectives: (objs: Record<string, unknown>[]) => void } {
    const pack = cloneDataPack(getDataPack(domain));
    const scenario = structuredClone(pack.scenarios[0]) as LooseScenario;
    return {
      pack,
      scenario,
      setObjectives: (objs) => {
        scenario.objectives = objs as unknown as ObjectiveConfig[];
      },
    };
  }

  it('accepts escort objectives with faction/unitTag and ignores runtime failed state', () => {
    const { pack, scenario, setObjectives } = freshScenario('naval');
    setObjectives([
      { id: 'escort_convoy', kind: 'escort', label: '護送船團', x: 10000, y: 10000, radius: 300, faction: 'blue', unitTag: 'convoy', failed: true },
      { id: 'escort_enemy', kind: 'escort', label: '護送敵方', x: 20000, y: 20000, radius: 200, faction: 'red', unitTag: 'convoy' },
    ]);
    expect(checkScenario(pack, scenario)).toEqual([]);
  });

  it('rejects bad objective kinds, factions, unitTag and geometry', () => {
    const { pack, scenario, setObjectives } = freshScenario('naval');
    setObjectives([{ id: 'bad_kind', kind: 'nuke', label: 'bad' }]);
    expect(checkScenario(pack, scenario).some((e) => e.includes('未知的目標類型'))).toBe(true);

    setObjectives([{ id: 'hold', kind: 'hold_point', label: 'hold', x: 100, y: 100, radius: 0 }]);
    expect(checkScenario(pack, scenario).some((e) => e.includes('radius 必須大於 0'))).toBe(true);

    setObjectives([{ id: 'escort', kind: 'escort', label: 'escort', x: 100, y: 100, radius: 0 }]);
    expect(checkScenario(pack, scenario).some((e) => e.includes('escort'))).toBe(true);

    setObjectives([{ id: 'escort', kind: 'escort', label: 'escort' }]);
    expect(checkScenario(pack, scenario).some((e) => e.includes('escort'))).toBe(true);

    setObjectives([{ id: 'escort', kind: 'escort', label: 'escort', x: 100, y: 100, radius: 50, faction: 'green' }]);
    expect(checkScenario(pack, scenario).some((e) => e.includes('faction'))).toBe(true);

    setObjectives([{ id: 'escort', kind: 'escort', label: 'escort', x: 100, y: 100, radius: 50, faction: 'blue', unitTag: '   ' }]);
    expect(checkScenario(pack, scenario).some((e) => e.includes('unitTag'))).toBe(true);
  });

  it('validates visionMultiplier and reinforcements', () => {
    const { pack, scenario } = freshScenario('naval');
    const baseUnit = scenario.units[0];
    const waveUnit = (over: Record<string, unknown> = {}) => ({
      id: 'reinforce_1',
      name: '增援單位',
      faction: 'red',
      templateId: baseUnit.templateId,
      divisionId: 'reinf_div',
      divisionName: '增援分隊',
      x: 2000,
      y: 2000,
      angleDeg: 90,
      ...over,
    });
    const validWave = { timeSec: 30, faction: 'red', label: '第二波', units: [waveUnit()] };

    scenario.reinforcements = [validWave];
    expect(checkScenario(pack, scenario)).toEqual([]);

    scenario.visionMultiplier = 0.5;
    expect(checkScenario(pack, scenario)).toEqual([]);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      scenario.visionMultiplier = bad;
      expect(checkScenario(pack, scenario).some((e) => e.includes('visionMultiplier'))).toBe(true);
    }
    scenario.visionMultiplier = 1;

    scenario.reinforcements = 'nope';
    expect(checkScenario(pack, scenario).some((e) => e.includes('reinforcements'))).toBe(true);

    scenario.reinforcements = [{ ...validWave, timeSec: 0 }];
    expect(checkScenario(pack, scenario).some((e) => e.includes('timeSec'))).toBe(true);

    scenario.reinforcements = [{ ...validWave, faction: 'green' }];
    expect(checkScenario(pack, scenario).some((e) => e.includes('faction'))).toBe(true);

    scenario.reinforcements = [{ ...validWave, units: [] }];
    expect(checkScenario(pack, scenario).some((e) => e.includes('units'))).toBe(true);

    scenario.reinforcements = [{ ...validWave, units: [waveUnit({ templateId: 'ghost' })] }];
    expect(checkScenario(pack, scenario).some((e) => e.includes('找不到單位模板'))).toBe(true);

    scenario.reinforcements = [{ ...validWave, units: [waveUnit({ id: baseUnit.id })] }];
    expect(checkScenario(pack, scenario).some((e) => e.includes('單位 ID 重複'))).toBe(true);

    scenario.reinforcements = [
      { ...validWave, units: [waveUnit({ id: 'dup' })] },
      { ...validWave, timeSec: 60, units: [waveUnit({ id: 'dup' })] },
    ];
    expect(checkScenario(pack, scenario).some((e) => e.includes('單位 ID 重複'))).toBe(true);

    scenario.reinforcements = [{ ...validWave, units: [waveUnit({ faction: 'green' })] }];
    expect(checkScenario(pack, scenario).some((e) => e.includes('faction'))).toBe(true);

    scenario.reinforcements = [{ ...validWave, units: [waveUnit({ x: 'far' })] }];
    expect(checkScenario(pack, scenario).some((e) => e.includes('座標或角度'))).toBe(true);
  });

  it('round-trips scenario extras through parseDataPack and tolerates legacy packs', () => {
    const pack = cloneDataPack(getDataPack('naval'));
    const scenario = pack.scenarios[0] as LooseScenario;
    scenario.visionMultiplier = 0.5;
    const redUnit = structuredClone(scenario.units.find((u) => u.faction === 'red')!);
    redUnit.id = 'r_wave_1';
    scenario.reinforcements = [{ timeSec: 20, faction: 'red', units: [redUnit] }];
    scenario.objectives = [
      ...(scenario.objectives ?? []),
      { id: 'escort_1', kind: 'escort', label: '護送', x: 5000, y: 5000, radius: 400, faction: 'blue', unitTag: 'convoy' },
    ] as unknown as ObjectiveConfig[];
    const parsed = parseDataPack(pack);
    expect(parsed.errors).toEqual([]);
    const stored = parsed.pack?.scenarios[0] as LooseScenario | undefined;
    expect(stored?.visionMultiplier).toBe(0.5);
    expect(stored?.reinforcements).toHaveLength(1);
    expect(stored?.objectives?.[1]).toMatchObject({ kind: 'escort', faction: 'blue', unitTag: 'convoy' });

    const legacy = cloneDataPack(getDataPack('land'));
    delete (legacy.rules as unknown as Record<string, unknown>).defaultVisionRange;
    const legacyParsed = parseDataPack(legacy);
    expect(legacyParsed.errors).toEqual([]);
    expect(legacyParsed.pack?.rules.domain).toBe('land');
  });
});


function makeMemoryStorage(initial: Record<string, string> = {}): { storage: Storage; map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  const storage = {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => { map.delete(key); },
    setItem: (key: string, value: string) => { map.set(key, String(value)); },
  } as unknown as Storage;
  return { storage, map };
}

describe('F9: 本地備份與編隊記憶', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs safely when localStorage is unavailable', () => {
    vi.stubGlobal('localStorage', undefined);
    const pack = cloneDataPack(getDataPack('land'));
    expect(savePackOverride('land', pack)).toEqual({ ok: true });
    expect(restorePackBackup('land')).toBeNull();
    expect(loadForgeRosters()).toBeNull();
    expect(() => saveForgeRosters([], [])).not.toThrow();
    expect(() => clearPackOverride('land')).not.toThrow();
  });

  it('backs up the previous override before overwriting and before clearing', () => {
    const { storage, map } = makeMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    const first = cloneDataPack(getDataPack('land'));
    first.rules.title = '第一版';
    expect(savePackOverride('land', first)).toEqual({ ok: true });
    expect(map.get('battle_forge_pack_v1_land')).toBe(JSON.stringify(first));
    expect(map.has('battle_forge_pack_v1_land_backup')).toBe(false);

    const second = cloneDataPack(getDataPack('land'));
    second.rules.title = '第二版';
    expect(savePackOverride('land', second)).toEqual({ ok: true });
    expect(map.get('battle_forge_pack_v1_land_backup')).toBe(JSON.stringify(first));
    expect(JSON.parse(map.get('battle_forge_pack_v1_land')!).rules.title).toBe('第二版');

    clearPackOverride('land');
    expect(map.has('battle_forge_pack_v1_land')).toBe(false);
    expect(map.get('battle_forge_pack_v1_land_backup')).toBe(JSON.stringify(second));

    const restored = restorePackBackup('land');
    expect(restored?.rules.title).toBe('第二版');
    expect(map.has('battle_forge_pack_v1_land')).toBe(false);
  });

  it('returns null for missing or corrupt backups', () => {
    const { storage, map } = makeMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    expect(restorePackBackup('naval')).toBeNull();
    map.set('battle_forge_pack_v1_naval_backup', '{broken json');
    expect(restorePackBackup('naval')).toBeNull();
    map.set('battle_forge_pack_v1_naval_backup', JSON.stringify({ rules: { domain: 'naval' } }));
    expect(restorePackBackup('naval')).toBeNull();
  });

  it('reports quota errors instead of swallowing them', () => {
    const { storage, map } = makeMemoryStorage();
    storage.setItem = () => { throw new Error('QuotaExceededError: storage full'); };
    vi.stubGlobal('localStorage', storage);
    const res = savePackOverride('land', cloneDataPack(getDataPack('land')));
    expect(res.ok).toBe(false);
    expect(res.error).toContain('QuotaExceededError');
    expect(map.size).toBe(0);

    storage.setItem = () => { throw 'denied'; };
    const nonError = savePackOverride('land', cloneDataPack(getDataPack('land')));
    expect(nonError).toEqual({ ok: false, error: 'denied' });
  });

  it('round-trips forge rosters and rejects malformed stored data', () => {
    const { storage, map } = makeMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    const blue: CustomRosterEntry[] = [
      { templateId: 'infantry', count: 3, divisionName: '我方第一分隊', divisionFormation: 'line_ahead' },
      { templateId: 'cavalry', count: 1, divisionName: '騎兵', divisionFormation: 'wedge' },
    ];
    const red: CustomRosterEntry[] = [
      { templateId: 'artillery', count: 2, divisionName: '敵方砲兵', divisionFormation: 'echelon' },
    ];
    saveForgeRosters(blue, red);
    expect(loadForgeRosters()).toEqual({ blue, red });
    expect(JSON.parse(map.get(FORGE_ROSTERS_STORAGE_KEY)!).blue).toHaveLength(2);

    map.set(FORGE_ROSTERS_STORAGE_KEY, '{not json');
    expect(loadForgeRosters()).toBeNull();

    map.set(FORGE_ROSTERS_STORAGE_KEY, JSON.stringify({ blue: 'bad', red: [] }));
    expect(loadForgeRosters()).toBeNull();

    map.set(FORGE_ROSTERS_STORAGE_KEY, JSON.stringify({
      blue: [],
      red: [{ templateId: 'x', count: 1, divisionName: 'x', divisionFormation: 'star' }],
    }));
    expect(loadForgeRosters()).toBeNull();

    map.set(FORGE_ROSTERS_STORAGE_KEY, JSON.stringify({
      blue: [{ templateId: 'x', count: -1, divisionName: 'x', divisionFormation: 'line_ahead' }],
      red: [],
    }));
    expect(loadForgeRosters()).toBeNull();

    map.set(FORGE_ROSTERS_STORAGE_KEY, JSON.stringify({ blue: [], red: [] }));
    expect(loadForgeRosters()).toEqual({ blue: [], red: [] });

    map.delete(FORGE_ROSTERS_STORAGE_KEY);
    expect(loadForgeRosters()).toBeNull();
  });
});
