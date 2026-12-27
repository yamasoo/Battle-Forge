import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { cloneDataPack } from '../src/engine/forgeStore';
import { BattleSimulation } from '../src/engine/simulation';
import { computeDivisionSlot } from '../src/engine/division';

function waterloo() {
  const pack = cloneDataPack(getDataPack('land'));
  const src = pack.scenarios.find((s) => s.id === 'land_waterloo_ref')!;
  const scenario = { ...src, units: src.units.map((u) => ({ ...u })), terrain: [] };
  delete (scenario as { objectives?: unknown }).objectives;
  delete (scenario as { timeLimitSec?: unknown }).timeLimitSec;
  return { pack, scenario };
}

describe('division slots follow the deployment layout', () => {
  it('starts every subordinate on (or next to) its own slot, for both mirrored armies', () => {
    const { pack, scenario } = waterloo();
    const sim = new BattleSimulation(pack, scenario, 1);
    for (const div of new Set(sim.entities.map((e) => e.divisionId))) {
      const members = sim.getDivisionMembers(div);
      const [flag, ...rest] = members;
      rest.forEach((m, i) => {
        const slot = computeDivisionSlot(flag, i + 1, flag.orders.divisionFormation ?? 'line_ahead', pack.rules.divisionSpacing);
        const d = Math.hypot(m.transform.x - slot.x, m.transform.y - slot.y);
        expect(d, `${m.id} distance to slot`).toBeLessThan(pack.rules.divisionSpacing * 0.75);
      });
    }
  });

  it('keeps a mirror-image deployment an exact mirror before any random hit', () => {
    const { pack, scenario } = waterloo();
    scenario.units = scenario.units.filter((u) => u.templateId !== 'artillery');
    const sim = new BattleSimulation(pack, scenario, 3);
    const n = sim.entities.length / 2;
    for (let step = 0; step < 300; step++) {
      sim.step();
      for (let i = 0; i < n; i++) {
        const s = sim.entities[i];
        const m = sim.entities[i + n];
        expect(Math.abs(s.transform.x - m.transform.x)).toBeLessThan(0.01);
        expect(Math.abs(s.transform.y - (pack.rules.worldHeight - m.transform.y))).toBeLessThan(0.01);
      }
    }
  });
});
