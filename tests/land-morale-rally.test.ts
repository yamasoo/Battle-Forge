import { describe, expect, it } from 'vitest';
import { BUILTIN_DATA_PACKS } from '../src/data';
import { BattleSimulation } from '../src/engine/simulation';

describe('Land Combat Rebalance: Ranged Falloff & Commander-Scaled Rout Rallying', () => {
  it('enables exponential ranged hit falloff in land.json', () => {
    const land = BUILTIN_DATA_PACKS.land;
    expect(land.rules.exponentialHitFalloff).toBeGreaterThanOrEqual(1.0);
    expect(land.weapons.field_cannon_12.spreadDeg).toBeGreaterThanOrEqual(5.0);
  });

  it('allows routed land units to rally with lower strength/cohesion, scaled by commander resilience', () => {
    const land = BUILTIN_DATA_PACKS.land;
    const baseScenario = land.scenarios[0];
    const sim = new BattleSimulation(land, baseScenario, 777);
    sim.paused = false;

    // Pick two blue units: keep one combat-ready so battle doesn't end, rout the other
    const blueUnits = sim.entities.filter((e) => e.faction === 'blue');
    expect(blueUnits.length).toBeGreaterThanOrEqual(2);
    const strongCmdUnit = blueUnits[0];
    const weakCmdUnit = blueUnits[1];

    // Ensure enemies are far away so chasing doesn't stall rally
    for (const e of sim.entities) {
      if (e.faction === 'red') {
        e.transform.x = 2600;
        e.transform.y = 2600;
      }
    }
    strongCmdUnit.transform.x = 400;
    strongCmdUnit.transform.y = 400;
    weakCmdUnit.transform.x = 400;
    weakCmdUnit.transform.y = 600;

    // Assign high vs low commander resilience
    strongCmdUnit.commanders = {
      mods: {
        attackMult: 1,
        defenseMult: 1,
        speedMult: 1,
        turnMult: 1,
        transitionMult: 1,
        meleeMult: 1,
        moraleResilienceMult: 1.5,
      },
    };
    weakCmdUnit.commanders = {
      mods: {
        attackMult: 1,
        defenseMult: 1,
        speedMult: 1,
        turnMult: 1,
        transitionMult: 1,
        meleeMult: 1,
        moraleResilienceMult: 0.85,
      },
    };

    const initialStrongInt = strongCmdUnit.stats.integrity;
    const initialWeakInt = weakCmdUnit.stats.integrity;

    // Force strongCmdUnit to break first (keep weakCmdUnit combat-ready while strongCmdUnit rallies)
    strongCmdUnit.stats.cohesion = 0;
    for (let i = 0; i < 90; i++) sim.step(1 / 30); // 3s -> triggers rout
    expect(strongCmdUnit.alive).toBe(true);
    expect(strongCmdUnit.routing).toBe(true);
    const strongRallyTimer = strongCmdUnit.rallyTimer ?? 0;
    expect(strongRallyTimer).toBeGreaterThan(5);
    expect(strongRallyTimer).toBeLessThan(13);

    // Advance until strongCmdUnit rallies
    for (let i = 0; i < 450; i++) sim.step(1 / 30); // 15s
    expect(strongCmdUnit.alive).toBe(true);
    expect(strongCmdUnit.routing).toBe(false);
    expect(strongCmdUnit.rallyCount).toBe(1);
    expect(strongCmdUnit.stats.integrity).toBeLessThan(initialStrongInt);
    expect(strongCmdUnit.stats.cohesion).toBeGreaterThan(0);
    expect(strongCmdUnit.stats.cohesion).toBeLessThan(strongCmdUnit.stats.maxCohesion);

    // Now force weakCmdUnit to break and compare rally timer + desertion loss
    weakCmdUnit.stats.cohesion = 0;
    for (let i = 0; i < 90; i++) sim.step(1 / 30);
    expect(weakCmdUnit.routing).toBe(true);
    const weakRallyTimer = weakCmdUnit.rallyTimer ?? 0;
    expect(weakRallyTimer).toBeGreaterThan(strongRallyTimer);

    for (let i = 0; i < 750; i++) sim.step(1 / 30); // 25s
    expect(weakCmdUnit.routing).toBe(false);
    expect(weakCmdUnit.rallyCount).toBe(1);

    const strongLossRatio = 1 - strongCmdUnit.stats.integrity / initialStrongInt;
    const weakLossRatio = 1 - weakCmdUnit.stats.integrity / initialWeakInt;
    expect(strongLossRatio).toBeLessThan(weakLossRatio);
  });
});
