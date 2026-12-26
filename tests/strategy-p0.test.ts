import { describe, expect, it } from 'vitest';
import { BUILTIN_DATA_PACKS } from '../src/data';
import { THREE_KINGDOMS_STRATEGIC_PACK } from '../src/data/threeKingdomsStrategic';
import { resolveUncontestedStrategicCapture } from '../src/strategy/capture';
import { buildRealtimeScenarioFromEncounter } from '../src/strategy/handoff';
import {
  assignFleetCommander,
  createGenericStrategicState,
  prepareRealtimeBattleForEncounter,
  transferCommanderToRegion,
} from '../src/strategy/runtime';
import { findSafeRealtimeSpawn, isTerrainSafeForSpawn } from '../src/strategy/spawnSafety';
import {
  commitTurnBasedBattleToState,
  prepareTurnBasedBattleForEncounter,
} from '../src/strategy/turnBasedHandoff';
import {
  computeProjectAssetChecklist,
  generateProjectAssetsSpecMarkdown,
} from '../src/studio/assetSpecGenerator';
import type { StrategicEncounter, StrategicFleetUnit } from '../src/strategy/campaign';
import type { RegionSpec, SiteSpec, StrategicCommanderSpec } from '../src/strategy/pack';
import type { TerrainPatch } from '../src/types';

describe('Phase P0: Shared Spawn Safety & 3-Tier Uncontested Capture', () => {
  it('moves spawn points out of hazardous terrain patches and respects unit separation', () => {
    const patches: TerrainPatch[] = [
      { id: 'reef_1', kind: 'reef', x: 880, y: 1300, rx: 260, ry: 260 },
    ];
    expect(isTerrainSafeForSpawn(patches, 880, 1300, 70)).toBe(false);

    const safe = findSafeRealtimeSpawn(880, 1300, 4000, 2600, patches, [], {
      clearanceRadius: 70,
      minSeparation: 110,
    });
    expect(isTerrainSafeForSpawn(patches, safe.x, safe.y, 70)).toBe(true);

    // Second spawn at same desired coordinate should be separated by >= 110
    const safe2 = findSafeRealtimeSpawn(safe.x, safe.y, 4000, 2600, patches, [safe], {
      clearanceRadius: 70,
      minSeparation: 110,
    });
    expect(Math.hypot(safe2.x - safe.x, safe2.y - safe.y)).toBeGreaterThanOrEqual(109.9);
  });

  it('handoff places realtime units safely outside hazardous terrain', () => {
    const patches: TerrainPatch[] = [
      { id: 'ast_1', kind: 'asteroid', x: 880, y: 1300, rx: 320, ry: 320 },
    ];
    const encounter: StrategicEncounter = {
      regionId: 1,
      factions: [0, 1],
      fleets: [
        {
          id: 'f_blue',
          name: '第一艦隊',
          faction: 0,
          regionId: 1,
          previousRegionId: 0,
          destinationRegionId: 1,
          shipsByKind: [5000, 2000],
          alive: true,
        },
        {
          id: 'f_red',
          name: '敵方艦隊',
          faction: 1,
          regionId: 1,
          previousRegionId: 2,
          destinationRegionId: 1,
          shipsByKind: [4000],
          alive: true,
        },
      ],
    };
    const ctx = buildRealtimeScenarioFromEncounter(encounter, {
      domain: 'space',
      regionName: '伊謝爾倫走廊',
      defaultTemplateId: 'battleship',
      terrain: patches,
    });
    for (const u of ctx.scenario.units) {
      expect(isTerrainSafeForSpawn(patches, u.x, u.y, 70)).toBe(true);
    }
  });

  it('resolves uncontested capture across neutral (bloodless), fortified city, and fortress tiers', () => {
    const makeFleet = (strength: number): StrategicFleetUnit => ({
      id: 'fl_1',
      name: '先鋒軍',
      faction: 0,
      regionId: 1,
      previousRegionId: 0,
      destinationRegionId: 1,
      shipsByKind: [strength],
      alive: true,
    });
    const cmds: StrategicCommanderSpec[] = [
      { id: 1, faction: 0, name: '名將', alive: true, regionId: 0, stats: { leadership: 90, occupation: 88 } },
    ];

    // Tier 1: Neutral -> bloodless capture
    const neutralReg: RegionSpec = {
      index: 1, name: '空城', owner: 2, economy: 10000, growthPerMille: 30, taxPerMille: 30, unrest: 0, defence: 5000, morale: 80,
    };
    const r1 = resolveUncontestedStrategicCapture({
      region: neutralReg,
      neutralOwnerId: 2,
      conquerorFaction: 0,
      conquerorName: '曹魏',
      incomingFleets: [makeFleet(6000)],
      regionSites: [],
      factionCommanders: cmds,
    });
    expect(r1.tier).toBe('bloodless');
    expect(r1.captured).toBe(true);
    expect(r1.attackerLosses).toBe(0);
    expect(neutralReg.owner).toBe(0);

    // Tier 2: Fortified enemy city -> auto assault with light attrition
    const cityReg: RegionSpec = {
      index: 2, name: '襄陽', owner: 1, economy: 20000, growthPerMille: 30, taxPerMille: 30, unrest: 10, defence: 6000, morale: 80,
    };
    const cityFleet = makeFleet(8000);
    const r2 = resolveUncontestedStrategicCapture({
      region: cityReg,
      neutralOwnerId: 2,
      conquerorFaction: 0,
      conquerorName: '曹魏',
      incomingFleets: [cityFleet],
      regionSites: [],
      factionCommanders: cmds,
    });
    expect(r2.tier).toBe('auto_assault');
    expect(r2.captured).toBe(true);
    expect(r2.attackerLosses).toBeGreaterThan(0);
    expect(cityReg.owner).toBe(0);

    // Tier 3: Enemy fortress with weak attacker -> repelled, defence chipped
    const fortReg: RegionSpec = {
      index: 3, name: '函谷關', owner: 1, economy: 15000, growthPerMille: 30, taxPerMille: 30, unrest: 5, defence: 12000, morale: 90,
    };
    const fortSite: SiteSpec = {
      id: 10, regionId: 3, name: '函谷要塞', owner: 1, isFortress: true, defence: 12000, maxDefence: 12000, economy: 5000, growthRate: 2, recoveryRate: 3, x: 500, y: 500,
    };
    const r3 = resolveUncontestedStrategicCapture({
      region: fortReg,
      neutralOwnerId: 2,
      conquerorFaction: 0,
      conquerorName: '曹魏',
      incomingFleets: [makeFleet(2000)],
      regionSites: [fortSite],
      factionCommanders: cmds,
    });
    expect(r3.tier).toBe('fortress_siege');
    expect(r3.captured).toBe(false);
    expect(fortReg.owner).toBe(1);
    expect(fortSite.defence).toBeLessThan(12000);
  });

  it('generates ASSETS_SPEC.md and completeness checklist for grand strategy projects', () => {
    const pack = {
      ...BUILTIN_DATA_PACKS.land,
      strategic: THREE_KINGDOMS_STRATEGIC_PACK,
    };
    const checklist = computeProjectAssetChecklist(pack);
    expect(checklist.total).toBeGreaterThan(10);
    expect(checklist.ready + checklist.missing).toBe(checklist.total);
    expect(checklist.rows.some((r) => r.category === '將領頭像')).toBe(true);
    expect(checklist.rows.some((r) => r.category === '音樂 BGM')).toBe(true);

    const md = generateProjectAssetsSpecMarkdown(pack);
    expect(md).toContain('# ');
    expect(md).toContain('ASSETS_SPEC');
    expect(md).toContain('bgm_menu.mp3');
  });

  it('hands off a Three Kingdoms encounter into the 5-phase turn-based engine and writes back results', () => {
    const state = createGenericStrategicState(THREE_KINGDOMS_STRATEGIC_PACK, 0);
    // Stage an encounter at region 1 between faction 0 and faction 1
    const f0 = state.fleets.find((f) => f.faction === 0)!;
    const f1 = state.fleets.find((f) => f.faction === 1)!;
    f0.regionId = 1;
    f1.regionId = 1;
    const encounter: StrategicEncounter = {
      regionId: 1,
      factions: [0, 1],
      fleets: [f0, f1],
    };
    state.pendingEncounters = [encounter];

    const { ctx, engine } = prepareTurnBasedBattleForEncounter(state, encounter, 0, 12345);
    expect(engine.fleets).toHaveLength(2);
    expect(engine.maxTurns).toBe(30);
    expect(ctx.side0FactionId).toBe(0);
    expect(ctx.side1FactionId).toBe(1);

    // Step one full 5-phase turn
    engine.stepTurn();
    expect(engine.turn).toBe(1);

    // Commit result back to generic strategic state
    const handoff = commitTurnBasedBattleToState(state, encounter, ctx, engine);
    expect(handoff.regionId).toBe(1);
    expect(state.pendingEncounters).toHaveLength(0);
    expect(state.events.some((ev) => ev.detail.includes('回合制會戰結束'))).toBe(true);
  });

  it('assigns commanders to armies, transfers commanders between owned cities, and injects commander buffs into realtime battle', () => {
    const state = createGenericStrategicState(THREE_KINGDOMS_STRATEGIC_PACK, 0);
    const f0 = state.fleets.find((f) => f.faction === 0)!;
    const f1 = state.fleets.find((f) => f.faction === 1)!;
    const cmdsF0 = state.pack.commanders.filter((c) => c.faction === 0 && c.alive);
    const secondCmd = cmdsF0[1] ?? cmdsF0[0];

    const assignRes = assignFleetCommander(state, f0.id, secondCmd.id, 0);
    expect(assignRes.ok).toBe(true);
    expect(f0.admiralId).toBe(secondCmd.id);
    expect(secondCmd.regionId).toBe(f0.regionId);

    const ownedOther = state.regions.find((r) => r.owner === 0 && r.index !== secondCmd.regionId);
    if (ownedOther) {
      const trRes = transferCommanderToRegion(state, secondCmd.id, ownedOther.index, 0);
      expect(trRes.ok).toBe(true);
      expect(secondCmd.regionId).toBe(ownedOther.index);
      expect(f0.admiralId).toBeNull();
    }

    // Re-assign and verify realtime battle units inherit the strategic commander
    assignFleetCommander(state, f0.id, cmdsF0[0].id, 0);
    const encounter: StrategicEncounter = {
      regionId: f0.regionId,
      factions: [0, 1],
      fleets: [f0, f1],
    };
    const { sim } = prepareRealtimeBattleForEncounter(state, encounter, BUILTIN_DATA_PACKS.land, 0, 60, 42);
    const blueUnits = sim.entities.filter((e) => e.faction === 'blue');
    expect(blueUnits.length).toBeGreaterThan(0);
    expect(blueUnits[0].commanders?.division?.name).toBe(cmdsF0[0].name);
  });
});
