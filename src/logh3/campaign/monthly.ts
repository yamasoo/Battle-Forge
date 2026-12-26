import { lookupGrowthRatePerMille } from '../rules';
import type { Logh3FactionId, Logh3GrowthRow } from '../types';
import { GROUP_BUILD_COST, GROUP_FULL_SHIPS } from './domestic';
import {
  DEFAULT_GROWTH_TABLE,
  LOGH3_CAPITAL_ALLIANCE,
  LOGH3_CAPITAL_EMPIRE,
  LOGH3_REGION_PHEZZAN,
  type Logh3CampaignState,
} from './state';

/**
 * Execute one monthly campaign rollover:
 *  1. Regional economy growth (`growth-table.json` + <3000 defence 3/2 bonus)
 *  2. Regional tax collection into faction military treasury
 *  3. Fleet upkeep & monthly ship production delivery to capitals
 *  4. One-shot Phezzan occupation event & border rebellion check
 *  5. Capital capture victory check & calendar advance
 */
export function runMonthlyRollover(
  state: Logh3CampaignState,
  growthTable: readonly Logh3GrowthRow[] = DEFAULT_GROWTH_TABLE,
): void {
  if (state.ended) return;

  const taxCollected: [number, number] = [0, 0];

  // 1 & 2. Economy growth and tax collection
  for (const reg of state.regions) {
    const rate = lookupGrowthRatePerMille(reg.economy, reg.defence, growthTable);
    reg.growthPerMille = rate;
    // Monthly growth is roughly annual rate / 12 scaled by economy
    const delta = Math.max(1, Math.trunc((reg.economy * rate) / 12000));
    reg.economy += delta;

    if (reg.owner === 0 || reg.owner === 1) {
      const effectiveTaxRate = state.taxRatePct[reg.owner] ?? reg.taxPerMille;
      reg.taxPerMille = effectiveTaxRate;
      const tax = Math.trunc((reg.economy * effectiveTaxRate) / 10000);
      taxCollected[reg.owner] += tax;

      // Tax policy affects unrest (>45% increases unrest, <30% cools unrest)
      if (effectiveTaxRate > 45) {
        reg.unrest = Math.min(100, reg.unrest + Math.ceil((effectiveTaxRate - 45) / 10));
      } else if (effectiveTaxRate < 30 && reg.unrest > 0) {
        reg.unrest = Math.max(0, reg.unrest - 1);
      }
    }
  }

  // Recover planetary defence using each planet's recoveryRate
  for (const pl of state.planets) {
    if (pl.defence < pl.maxDefence && pl.recoveryRate > 0) {
      const gain = Math.max(50, Math.trunc((pl.maxDefence * pl.recoveryRate) / 100));
      pl.defence = Math.min(pl.maxDefence, pl.defence + gain);
    }
  }

  for (const faction of [0, 1] as Logh3FactionId[]) {
    state.lastTaxTotal[faction] = taxCollected[faction];
    // Fleet upkeep: 120 per active strategic fleet
    const activeFleets = state.fleets.filter((f) => f.alive && f.faction === faction).length;
    const upkeep = activeFleets * 120;
    state.treasury[faction] = Math.max(0, state.treasury[faction] + taxCollected[faction] - upkeep);

    // 3. Deliver scheduled monthly ship build plan to capital if affordable
    const capitalId = faction === 0 ? LOGH3_CAPITAL_EMPIRE : LOGH3_CAPITAL_ALLIANCE;
    const capital = state.regions[capitalId];
    if (capital && capital.owner === faction) {
      const plan = state.buildPlans[faction];
      let deliveredGroups = 0;
      for (let k = 0; k < 7; k += 1) {
        const groups = Math.max(0, Math.trunc(plan[k] ?? 0));
        if (groups <= 0) continue;
        const cost = groups * GROUP_BUILD_COST[k];
        if (state.treasury[faction] >= cost) {
          state.treasury[faction] -= cost;
          capital.ships[faction][k] += groups * GROUP_FULL_SHIPS[k];
          deliveredGroups += groups;
        }
      }
      if (deliveredGroups > 0) {
        state.events.push({
          year: state.year,
          month: state.month,
          kind: 'production',
          regionId: capitalId,
          detail: `Faction ${faction} received ${deliveredGroups} new ship groups at ${capital.name}`,
        });
      }
    }
  }

  // 4. One-shot Phezzan occupation event (WORK +0x34)
  const phezzan = state.regions[LOGH3_REGION_PHEZZAN];
  if (phezzan && !state.phezzanOccurred && (phezzan.owner === 0 || phezzan.owner === 1)) {
    state.phezzanOccurred = true;
    const occupier = phezzan.owner;
    const rival: Logh3FactionId = occupier === 0 ? 1 : 0;
    const outflow = Math.trunc(phezzan.economy * 0.25);
    phezzan.economy = Math.max(1000, phezzan.economy - outflow);
    const rivalCap = state.regions[rival === 0 ? LOGH3_CAPITAL_EMPIRE : LOGH3_CAPITAL_ALLIANCE];
    if (rivalCap) rivalCap.economy += outflow;

    // Border unrest spike for the occupier
    for (const reg of state.regions) {
      if (reg.owner === occupier && reg.index !== (occupier === 0 ? LOGH3_CAPITAL_EMPIRE : LOGH3_CAPITAL_ALLIANCE)) {
        reg.unrest = Math.min(100, reg.unrest + 20);
      }
    }
    state.events.push({
      year: state.year,
      month: state.month,
      kind: 'phezzan',
      regionId: LOGH3_REGION_PHEZZAN,
      detail: `Phezzan occupied by faction ${occupier}: ${outflow} economy fled to faction ${rival}, border unrest spiked`,
    });
  }

  // Border rebellion check (unrest >= 90 flips non-capital region to neutral)
  for (const reg of state.regions) {
    if (
      (reg.owner === 0 || reg.owner === 1) &&
      reg.index !== LOGH3_CAPITAL_EMPIRE &&
      reg.index !== LOGH3_CAPITAL_ALLIANCE &&
      reg.unrest >= 90
    ) {
      const prevOwner = reg.owner;
      reg.owner = 2;
      reg.unrest = 40;
      if (state.graph.nodes[reg.index]) state.graph.nodes[reg.index].owner = 2;
      state.events.push({
        year: state.year,
        month: state.month,
        kind: 'rebellion',
        regionId: reg.index,
        detail: `${reg.name} rebelled against faction ${prevOwner} and declared neutrality`,
      });
    }
  }

  // 5. Capital capture victory check
  const empCapOwner = state.regions[LOGH3_CAPITAL_EMPIRE]?.owner;
  const allCapOwner = state.regions[LOGH3_CAPITAL_ALLIANCE]?.owner;
  if (empCapOwner === 1) {
    state.ended = true;
    state.winner = 1;
    state.events.push({
      year: state.year,
      month: state.month,
      kind: 'victory',
      detail: 'Alliance captured Valhalla — Alliance victory',
    });
  } else if (allCapOwner === 0) {
    state.ended = true;
    state.winner = 0;
    state.events.push({
      year: state.year,
      month: state.month,
      kind: 'victory',
      detail: 'Empire captured Barat — Empire victory',
    });
  }

  // Advance calendar
  state.turn += 1;
  state.month += 1;
  if (state.month > 12) {
    state.month = 1;
    state.year += 1;
  }

  state.events.push({
    year: state.year,
    month: state.month,
    kind: 'monthly',
    detail: `Advanced to ${state.year}/${state.month} (tax E=${taxCollected[0]}, A=${taxCollected[1]})`,
  });
}
