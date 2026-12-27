import { describe, expect, it } from 'vitest';
import { BUILTIN_DATA_PACKS } from '../src/data';

const LAND_PACK = BUILTIN_DATA_PACKS.land;
import { BattleSimulation } from '../src/engine/simulation';
import { collectProgressiveIntel, progressiveIntelLabel } from '../src/render/fogView';
import {
  applyFactionPaletteToDomain,
  getDomainPalette,
  setFactionRenderPalette,
} from '../src/render/theme';
import {
  applyBattleHandoffToCampaign,
  stepStrategicFleetMovements,
  type StrategicFleetUnit,
} from '../src/strategy/campaign';
import { selectDoctrineTarget, type StrategicDoctrine } from '../src/strategy/doctrine';
import {
  computeMonthlyEconomyDelta,
  computeMonthlyTax,
  DEFAULT_THRESHOLD_GROWTH_TABLE,
  lookupThresholdRatePerMille,
} from '../src/strategy/economy';
import {
  buildRealtimeScenarioFromEncounter,
  extractRealtimeBattleHandoff,
  resolvePackTacticalMode,
} from '../src/strategy/handoff';
import {
  findStrategicExportViolations,
  validateStrategicCampaignPack,
  type StrategicCampaignPack,
} from '../src/strategy/pack';
import { STUDIO_THEMES } from '../src/studio/themes';
import type { DataPack } from '../src/types';

function makeThreeKingdomsMiniPack(): StrategicCampaignPack {
  return {
    schemaVersion: 1,
    id: 'tk_mini',
    title: '赤壁前哨戰（三勢力驗證）',
    domain: 'land',
    tacticalMode: 'realtime',
    factions: [
      { id: 0, name: '曹魏', shortName: '魏', color: '#3b82f6', capitalRegionId: 0, playable: true },
      { id: 1, name: '蜀漢', shortName: '蜀', color: '#22c55e', capitalRegionId: 2, playable: true },
      { id: 2, name: '孫吳', shortName: '吳', color: '#ef4444', capitalRegionId: 3, playable: true },
    ],
    neutralOwnerId: 3,
    graph: {
      nodes: [
        { id: 0, name: '許昌', owner: 0 },
        { id: 1, name: '荊州', owner: 3 },
        { id: 2, name: '江夏', owner: 1 },
        { id: 3, name: '柴桑', owner: 2 },
      ],
      adjacency: [[1], [0, 2, 3], [1, 3], [1, 2]],
    },
    regions: [
      { index: 0, name: '許昌', owner: 0, economy: 45000, growthPerMille: 42, taxPerMille: 35, unrest: 10, defence: 18000, morale: 90 },
      { index: 1, name: '荊州', owner: 3, economy: 32000, growthPerMille: 47, taxPerMille: 30, unrest: 20, defence: 12000, morale: 75 },
      { index: 2, name: '江夏', owner: 1, economy: 22000, growthPerMille: 47, taxPerMille: 30, unrest: 15, defence: 10000, morale: 85 },
      { index: 3, name: '柴桑', owner: 2, economy: 30000, growthPerMille: 47, taxPerMille: 32, unrest: 12, defence: 14000, morale: 88 },
    ],
    sites: [
      { id: 0, regionId: 1, name: '樊城關', owner: 3, isFortress: true, defence: 9000, maxDefence: 9000, economy: 8000, growthRate: 3, recoveryRate: 4, x: 500, y: 500 },
    ],
    commanders: [
      { id: 1, faction: 0, name: '曹操', flagshipOrTitle: '丞相', alive: true, regionId: 0, stats: { leadership: 96, war: 72, int: 91, pol: 94, chr: 96 } },
      { id: 2, faction: 1, name: '劉備', flagshipOrTitle: '左將軍', alive: true, regionId: 2, stats: { leadership: 75, war: 73, int: 74, pol: 78, chr: 99 } },
      { id: 3, faction: 2, name: '周瑜', flagshipOrTitle: '大都督', alive: true, regionId: 3, stats: { leadership: 97, war: 71, int: 96, pol: 86, chr: 93 } },
    ],
    scenarios: [
      {
        id: 'chibi_208',
        name: '建安十三年・赤壁前夕',
        year: 208,
        month: 10,
        turn: 1,
        treasury: [80000, 30000, 55000],
        fleets: [
          { id: 'wei_1', name: '曹操南征軍', faction: 0, admiralId: 1, adjutantId: null, regionId: 0, destinationRegionId: 1, formationIndex: 0, morale: 95, shipsByKind: [4000, 2000, 1000] },
          { id: 'shu_1', name: '劉備荊州軍', faction: 1, admiralId: 2, adjutantId: null, regionId: 2, destinationRegionId: 1, formationIndex: 1, morale: 92, shipsByKind: [2500, 1200, 800] },
          { id: 'wu_1', name: '周瑜水軍', faction: 2, admiralId: 3, adjutantId: null, regionId: 3, destinationRegionId: null, formationIndex: 2, morale: 96, shipsByKind: [3000, 1500, 1500] },
        ],
      },
    ],
    growthTable: [...DEFAULT_THRESHOLD_GROWTH_TABLE],
    doctrines: [
      { id: 'wei_south', faction: 0, stateCode: 0, description: '先取荊州再圖江夏與柴桑', routes: [[1, 2, 3]] },
    ],
  };
}

describe('Phase A: Universal Strategic Layer (N-faction, economy, doctrines)', () => {
  it('validates a 3-faction StrategicCampaignPack and flags localOnly export violations', () => {
    const pack = makeThreeKingdomsMiniPack();
    expect(validateStrategicCampaignPack(pack)).toEqual([]);

    pack.assets = [
      { id: 'bgm_cc0', kind: 'audio', path: 'assets/bgm/test.mp3', localOnly: false },
      { id: 'rip_portrait', kind: 'portrait', path: 'local/rip.png', localOnly: true },
    ];
    const violations = findStrategicExportViolations(pack);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('rip_portrait');
  });

  it('computes diminishing threshold economy rates and low-defence multiplier accurately', () => {
    expect(lookupThresholdRatePerMille(1500, 5000, DEFAULT_THRESHOLD_GROWTH_TABLE)).toBe(90);
    expect(
      lookupThresholdRatePerMille(1500, 2500, DEFAULT_THRESHOLD_GROWTH_TABLE, {
        lowDefenceThreshold: 3000,
        lowDefenceNum: 3,
        lowDefenceDen: 2,
      }),
    ).toBe(135);
    expect(computeMonthlyEconomyDelta(24000, 52)).toBe(104);
    expect(computeMonthlyTax(24000, 35)).toBe(84);
  });

  it('evaluates StrategicDoctrine routes and skips already-owned regions', () => {
    const doctrines: StrategicDoctrine[] = [
      { faction: 0, stateCode: 0, description: 'South push', routes: [[1, 2, 3]] },
    ];
    expect(selectDoctrineTarget(doctrines, 0, 0, [0, 3, 1, 2], 3)).toBe(1);
    expect(selectDoctrineTarget(doctrines, 0, 0, [0, 0, 1, 2], 3)).toBe(2);
    expect(selectDoctrineTarget(doctrines, 0, 0, [0, 0, 0, 0], 3)).toBe(3);
  });
});

describe('Phase B1: Dual-Mode Tactical Axis & Realtime Encounter Handoff', () => {
  it('defaults pack tacticalMode to realtime and respects explicit turn_based_fleet', () => {
    expect(resolvePackTacticalMode(LAND_PACK)).toBe('realtime');
    const tbPack: DataPack = {
      ...LAND_PACK,
      rules: { ...LAND_PACK.rules, tacticalMode: 'turn_based_fleet' },
    };
    expect(resolvePackTacticalMode(tbPack)).toBe('turn_based_fleet');
  });

  it('hands off a strategic encounter to BF BattleSimulation and writes surviving strength back', () => {
    const pack = makeThreeKingdomsMiniPack();
    const fleets: StrategicFleetUnit[] = pack.scenarios[0].fleets.map((f) => ({
      id: f.id,
      name: f.name,
      faction: f.faction,
      regionId: f.regionId,
      previousRegionId: f.regionId,
      destinationRegionId: f.destinationRegionId,
      shipsByKind: [...f.shipsByKind],
      alive: true,
    }));

    // Step 1 hop: wei_1 (0->1) and shu_1 (2->1) collide at region 1 (荊州)
    const encounters = stepStrategicFleetMovements(pack.graph, fleets);
    expect(encounters).toHaveLength(1);
    expect(encounters[0].regionId).toBe(1);

    const templateIds = Object.keys(LAND_PACK.templates);
    const ctx = buildRealtimeScenarioFromEncounter(encounters[0], {
      domain: 'land',
      regionName: '荊州',
      defaultTemplateId: templateIds[0],
      templateIdsByKind: templateIds,
      worldWidth: LAND_PACK.rules.worldWidth,
      worldHeight: LAND_PACK.rules.worldHeight,
    });

    const sim = new BattleSimulation(LAND_PACK, ctx.scenario, 20810);
    expect(sim.entities.length).toBeGreaterThanOrEqual(2);

    // Simulate blue (Wei) inflicting half damage on its own lead and wiping out red (Shu)
    for (const ent of sim.entities) {
      if (ent.faction === 'red') {
        ent.alive = false;
        ent.stats.integrity = 0;
      } else {
        ent.stats.integrity = ent.stats.maxIntegrity * 0.5;
      }
    }
    sim.step(sim.fixedDt);
    expect(sim.outcome?.winner).toBe('blue');

    const result = extractRealtimeBattleHandoff(encounters[0].regionId, ctx, sim);
    expect(result.winnerFaction).toBe(0);
    expect(result.survivingShipsByFleetId['shu_1']).toBe(0);
    expect(result.survivingShipsByFleetId['wei_1']).toBeGreaterThan(0);
    expect(result.survivingShipsByFleetId['wei_1']).toBeLessThan(7000);

    applyBattleHandoffToCampaign(pack.graph.nodes, fleets, result);
    expect(pack.graph.nodes[1].owner).toBe(0);
    expect(fleets.find((f) => f.id === 'shu_1')?.alive).toBe(false);
    expect(fleets.find((f) => f.id === 'wei_1')?.alive).toBe(true);
  });
});

describe('Phase B2: Absorbed Generic Modules in BF Realtime Engine & Studio', () => {
  it('applies factionPalette tinting to DomainPalette and exposes faction themes in STUDIO_THEMES', () => {
    const base = getDomainPalette('space', 'dark', null);
    const emp = applyFactionPaletteToDomain(base, 'empire');
    expect(emp.backgroundTop).not.toBe(base.backgroundTop);
    expect(emp.nameplateBlue).toBe('#6ec6ff');

    setFactionRenderPalette('alliance');
    expect(getDomainPalette('space', 'dark').nameplateBlueSelected).toBe('#ed533b');
    setFactionRenderPalette(null);

    expect(STUDIO_THEMES.some((t) => t.id === 'faction-empire')).toBe(true);
    expect(STUDIO_THEMES.some((t) => t.id === 'faction-alliance')).toBe(true);
  });

  it('computes progressive 0..3 intel levels in BattleSimulation and fogView', () => {
    const sim = new BattleSimulation(LAND_PACK, 0, 42);
    const blue = sim.entities.find((e) => e.faction === 'blue')!;
    const red = sim.entities.find((e) => e.faction === 'red')!;
    // Keep only one blue observer alive so distance checks are exact
    for (const e of sim.entities) {
      if (e.faction === 'blue' && e.id !== blue.id) e.alive = false;
    }

    // Place red at 0.25x, 0.5x, 0.85x, and 1.5x of blue's vision range
    const vr = blue.visionRange;
    red.transform.x = blue.transform.x + vr * 0.25;
    red.transform.y = blue.transform.y;
    expect(sim.getEnemyIntelLevel(red.id)).toBe(3);

    red.transform.x = blue.transform.x + vr * 0.5;
    expect(sim.getEnemyIntelLevel(red.id)).toBe(2);

    red.transform.x = blue.transform.x + vr * 0.85;
    expect(sim.getEnemyIntelLevel(red.id)).toBe(1);

    const contacts = collectProgressiveIntel(
      [red],
      (id) => sim.getEnemyIntelLevel(id),
      (id) => sim.getLastKnownEnemy(id),
      sim.time,
    );
    expect(contacts).toHaveLength(1);
    expect(contacts[0].intelLevel).toBe(1);
    expect(contacts[0].canInspectDetail).toBe(false);
    expect(progressiveIntelLabel(red.name, 1)).toBe('敵艦影接觸');
    expect(progressiveIntelLabel(red.name, 3)).toContain('完全情報');

    red.transform.x = blue.transform.x + vr * 1.5;
    expect(sim.getEnemyIntelLevel(red.id)).toBe(0);
  });

  it('supports optional flagshipTransfer rule with morale penalty inside BattleSimulation', () => {
    const customPack: DataPack = {
      ...LAND_PACK,
      rules: {
        ...LAND_PACK.rules,
        flagshipTransfer: { baseChance: 1, guaranteed: true, moralePenalty: 15 },
      },
    };
    const sim = new BattleSimulation(customPack, 0, 99);
    // Find a division with at least 2 units
    const divCounts = new Map<string, number>();
    for (const e of sim.entities) {
      divCounts.set(e.divisionId, (divCounts.get(e.divisionId) ?? 0) + 1);
    }
    const multiDiv = Array.from(divCounts.entries()).find(([, count]) => count >= 2)?.[0];
    expect(multiDiv).toBeDefined();

    // First step initializes divisionLeads
    sim.step(sim.fixedDt);
    const members = sim.getDivisionMembers(multiDiv!);
    const oldLead = members[0];
    const successor = members[1];
    const beforeCohesion = successor.stats.cohesion;

    // Destroy flagship and advance 1 tick
    oldLead.alive = false;
    oldLead.stats.integrity = 0;
    sim.step(sim.fixedDt);

    expect(successor.stats.cohesion).toBeLessThanOrEqual(beforeCohesion - 14);
    const events = sim.eventBus.getRecent(20);
    expect(events.some((ev) => ev.type === 'flagship_succession' && ev.targetId === oldLead.id)).toBe(true);
  });
});
