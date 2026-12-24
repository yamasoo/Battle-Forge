import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { computeDivisionSlot } from '../src/engine/division';
import {
  buildCustomScenario,
  cloneDataPack,
  computeTemplateCost,
  upsertUnitTemplate,
  upsertWeaponSpec,
} from '../src/engine/forgeStore';
import { BattleSimulation } from '../src/engine/simulation';

describe('Phase 4 Forge, Division Orders & Realistic Scale', () => {
  it('supports multi-waypoint chains and division formation slots', () => {
    const navalPack = cloneDataPack(getDataPack('naval'));
    const sim = new BattleSimulation(navalPack, 0, 101);

    // Issue 2 turning waypoints to division div_b1
    sim.setWaypointOrder('b_bb1', { x: 22000, y: 24000 }, true, false);
    sim.setWaypointOrder('b_bb1', { x: 25000, y: 20000 }, true, true);

    const flagship = sim.getEntity('b_bb1')!;
    const wingman = sim.getEntity('b_bb2')!;
    expect(flagship.orders.waypoints.length).toBe(2);
    expect(wingman.orders.mode).toBe('division');

    // Switch division formation to line_abreast and verify slot geometry
    sim.setDivisionFormation('div_b1', 'line_abreast');
    expect(flagship.orders.divisionFormation).toBe('line_abreast');

    const slot = computeDivisionSlot(flagship, 1, 'line_abreast', navalPack.rules.divisionSpacing);
    // Flagship faces north (-90 deg), so slot 1 right of flagship has x > flagship.x and same y
    expect(slot.x).toBeGreaterThan(flagship.transform.x + 500);
    expect(Math.abs(slot.y - flagship.transform.y)).toBeLessThan(1);
  });

  it('triggers cavalry charge psychological shock and close melee in land battles', () => {
    const landPack = cloneDataPack(getDataPack('land'));
    const sim = new BattleSimulation(landPack, 0, 77);

    // Place blue cavalry right behind enemy infantry for a high-momentum rear charge
    const cav = sim.getEntity('l_b_cav1')!;
    const enemyInf = sim.getEntity('l_r_inf1')!;
    cav.transform.x = enemyInf.transform.x;
    cav.transform.y = enemyInf.transform.y - 70;
    cav.transform.angle = Math.PI / 2; // facing south toward enemyInf rear
    cav.transform.vx = 0;
    cav.transform.vy = 11.5;
    cav.chargeMomentum = 0.95;
    cav.weapons[0].cooldown = 0;
    cav.orders.targetEntityId = enemyInf.id;

    const initialCohesion = enemyInf.stats.cohesion;
    sim.step(1 / 30);

    expect(enemyInf.stats.cohesion).toBeLessThan(initialCohesion - 20);
    const events = sim.getRecentEvents(10);
    expect(events.some((e) => e.type === 'charge_impact')).toBe(true);
  });

  it('formats distance units appropriately per domain (km / m / light-seconds)', () => {
    const navalSim = new BattleSimulation(getDataPack('naval'));
    const landSim = new BattleSimulation(getDataPack('land'));
    const spaceSim = new BattleSimulation(getDataPack('space'));

    expect(navalSim.formatDistance(15400)).toContain('公里');
    expect(landSim.formatDistance(175)).toContain('公尺');
    expect(spaceSim.formatDistance(30000)).toContain('光秒');
  });

  it('creates custom DIY weapon & unit template and launches a valid custom scenario', () => {
    const pack = cloneDataPack(getDataPack('naval'));

    const wRes = upsertWeaponSpec(pack, {
      id: 'gun_460_diy',
      name: '46cm 超弩級主砲',
      era: '二戰改型',
      kind: 'shell',
      caliberLabel: '46cm穿甲彈',
      range: 34000,
      minRange: 1800,
      reloadTime: 18,
      projectileSpeed: 800,
      salvoCount: 6,
      spreadDeg: 1.8,
      damage: 24,
      cohesionDamage: 12,
      shockMorale: 8,
      penetration: 105,
      splashRadius: 150,
      subsystemChance: 0.5,
      ammoDefault: -1,
    });
    expect(wRes.ok).toBe(true);

    const baseBb = JSON.parse(JSON.stringify(pack.templates.bb));
    baseBb.templateId = 'super_bb_diy';
    baseBb.classLabel = '超弩級戰艦';
    baseBb.weapons[0].weaponId = 'gun_460_diy';

    const tRes = upsertUnitTemplate(pack, baseBb);
    expect(tRes.ok).toBe(true);
    expect(computeTemplateCost(pack, baseBb)).toBeGreaterThan(computeTemplateCost(pack, pack.templates.bb));

    const customScen = buildCustomScenario(pack, {
      name: '自訂超戰艦測試',
      blueRoster: [{ templateId: 'super_bb_diy', count: 2, divisionName: '超戰艦分隊', divisionFormation: 'line_ahead' }],
      redRoster: [{ templateId: 'bb', count: 2, divisionName: '敵主力分隊', divisionFormation: 'echelon' }],
    });

    const sim = new BattleSimulation(pack, 0, 55);
    sim.loadScenario(pack, customScen, 55);
    expect(sim.getCounts().blueTotal).toBe(2);
    expect(sim.getCounts().redTotal).toBe(2);
    expect(sim.entities[0].classLabel).toBe('超弩級戰艦');
  });
});
