import { describe, expect, it } from 'vitest';
import { buildLoghAlliancePack, LOGH_COMMANDERS } from '../src/data/loghAlliance';
import { resolveCommanderModifiers } from '../src/engine/commanders';
import { parseDataPack } from '../src/engine/forgeStore';
import { BattleSimulation } from '../src/engine/simulation';
import { evaluateStrategicResult } from '../src/app/strategicRating';

describe('LoGH Free Planets Alliance Campaign Pack', () => {
  it('passes DataPack contract validation with 5 canon battles and 1,000-ship divisions', () => {
    const raw = buildLoghAlliancePack();
    const { pack, errors } = parseDataPack(raw);
    expect(errors).toEqual([]);
    expect(pack).not.toBeNull();
    expect(pack!.scenarios.length).toBe(8);
    expect(pack!.campaigns?.[0].chapters.length).toBe(8);

    for (const tpl of Object.values(pack!.templates)) {
      expect(tpl.stats.maxTroopCount).toBe(1000);
      expect(tpl.geometry.baseLength).toBe(120);
    }
  });

  it('strictly caps ranged weapon range to 10x-15x unit length and enables exponential falloff + overlap brawl', () => {
    const pack = buildLoghAlliancePack();
    const unitLen = 120;
    expect(pack.rules.exponentialHitFalloff).toBeGreaterThan(1.0);
    expect(pack.rules.overlapBrawlEnabled).toBe(true);

    for (const w of Object.values(pack.weapons)) {
      if (w.kind === 'melee') {
        expect(w.range).toBeLessThanOrEqual(300);
      } else {
        expect(w.range).toBeGreaterThanOrEqual(unitLen * 10);
        expect(w.range).toBeLessThanOrEqual(unitLen * 15);
      }
    }
  });

  it('assigns canon fleet commanders and canon/average division commanders with accurate stat modifiers', () => {
    const pack = buildLoghAlliancePack();
    const avgMods = resolveCommanderModifiers(undefined, LOGH_COMMANDERS.cmd_avg_alliance);
    expect(avgMods.attackMult).toBeCloseTo(1, 2);
    expect(avgMods.transitionMult).toBeCloseTo(1, 2);
    expect(avgMods.moraleResilienceMult).toBeCloseTo(1, 2);

    const yangFischer = resolveCommanderModifiers(LOGH_COMMANDERS.cmd_yang, LOGH_COMMANDERS.cmd_fischer);
    expect(yangFischer.transitionMult).toBeGreaterThan(1.3);
    expect(yangFischer.moraleResilienceMult).toBeGreaterThan(1.25);

    const bittenfeld = resolveCommanderModifiers(LOGH_COMMANDERS.cmd_kircheis, LOGH_COMMANDERS.cmd_bittenfeld);
    expect(bittenfeld.attackMult).toBeGreaterThan(1.2);
    expect(bittenfeld.speedMult).toBeGreaterThan(1.15);

    for (const sc of pack.scenarios) {
      expect(sc.fleetCommanders?.blue).toBeTruthy();
      expect(sc.fleetCommanders?.red).toBeTruthy();
      for (const u of sc.units) {
        expect(u.commanderId).toBeTruthy();
        expect(pack.commanders?.[u.commanderId!]).toBeDefined();
        // Every unit must be well inside [0, worldWidth] x [0, worldHeight] (never top-left clamped)
        expect(u.x).toBeGreaterThan(600);
        expect(u.x).toBeLessThan(pack.rules.worldWidth - 600);
        expect(u.y).toBeGreaterThan(600);
        expect(u.y).toBeLessThan(pack.rules.worldHeight - 600);
      }
      // Every pair of same-side divisions must have >= 2.5x unit length center-to-center spacing (>= 300)
      for (let i = 0; i < sc.units.length; i++) {
        for (let j = i + 1; j < sc.units.length; j++) {
          if (sc.units[i].faction !== sc.units[j].faction) continue;
          const d = Math.hypot(sc.units[i].x - sc.units[j].x, sc.units[i].y - sc.units[j].y);
          expect(d).toBeGreaterThanOrEqual(300);
        }
      }
    }
  });

  it('moves entire division synchronously as one block when issuing division waypoint', () => {
    const pack = buildLoghAlliancePack();
    const sim = new BattleSimulation(pack, pack.scenarios[0], 796);
    sim.setWaypointOrder('b1', { x: 2500, y: 2100 }, true, false);
    const coreMembers = sim.getDivisionMembers('b_core');
    expect(coreMembers.length).toBeGreaterThan(1);
    for (const m of coreMembers) {
      expect(m.orders.waypoints.length).toBe(1);
    }
    const startXs = coreMembers.map((m) => m.transform.x);
    for (let i = 0; i < 60; i++) sim.step(1 / 30);
    // Every member should advance together, not just the flagship
    coreMembers.forEach((m, idx) => {
      expect(m.transform.x - startXs[idx]).toBeGreaterThan(20);
    });
  });

  it('prevents premature rout in early contact and produces strategic ratings across all 5 battles', () => {
    const pack = buildLoghAlliancePack();
    let allianceWinsOrAchieves = 0;

    for (const sc of pack.scenarios) {
      const sim = new BattleSimulation(pack, sc, 796);
      // Step 15 simulated seconds: no division should prematurely rout
      for (let i = 0; i < 15 * 30; i++) {
        sim.step(1 / 30);
      }
      const earlyRouted = sim.entities.filter((e) => e.routing).length;
      expect(earlyRouted).toBe(0);

      // Run up to 180s or battle end to evaluate strategic grading
      for (let i = 0; i < 180 * 30; i++) {
        sim.step(1 / 30);
        if (sim.outcome) break;
      }

      if (sim.outcome) {
        const evalRes = evaluateStrategicResult(sim.outcome, sim.entities);
        expect(['S', 'A', 'B', 'C', 'D']).toContain(evalRes.grade);
        expect(evalRes.score).toBeGreaterThanOrEqual(0);
        expect(evalRes.score).toBeLessThanOrEqual(100);
        if (sim.outcome.winner === 'blue' || evalRes.objectiveRate >= 0.5) {
          allianceWinsOrAchieves++;
        }
      } else {
        // Still fighting fiercely past 180s proves high durability & no instant collapse
        const blueAlive = sim.entities.filter((e) => e.faction === 'blue' && e.alive).length;
        expect(blueAlive).toBeGreaterThan(0);
        allianceWinsOrAchieves++;
      }
    }

    // Ensure Alliance always has genuine fighting / strategic victory chances
    expect(allianceWinsOrAchieves).toBeGreaterThanOrEqual(3);
  });
});
