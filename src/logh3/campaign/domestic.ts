import type { Logh3FactionId, Logh3Pack } from '../types';
import {
  LOGH3_CAPITAL_ALLIANCE,
  LOGH3_CAPITAL_EMPIRE,
  type Logh3CampaignState,
  type Logh3StrategicFleet,
} from './state';

/** Approximate unit cost per full ship group (kinds 0..6: B, H, C, A, D, T, E). */
export const GROUP_BUILD_COST = [1600, 1500, 1200, 1800, 900, 700, 1100] as const;
export const GROUP_FULL_SHIPS = [3000, 3000, 4000, 2000, 3000, 3000, 1000] as const;
export const SHIP_KIND_LABELS = [
  { kind: 0, code: 'B', name: '戰艦' },
  { kind: 1, code: 'H', name: '高速戰艦' },
  { kind: 2, code: 'C', name: '巡航艦' },
  { kind: 3, code: 'A', name: '航空母艦' },
  { kind: 4, code: 'D', name: '驅逐艦' },
  { kind: 5, code: 'T', name: '運補艦' },
  { kind: 6, code: 'E', name: '修護艦' },
] as const;

export function estimateMonthlyBuildCost(plan: readonly number[]): number {
  let sum = 0;
  for (let k = 0; k < 7; k += 1) {
    sum += Math.max(0, Math.trunc(plan[k] ?? 0)) * GROUP_BUILD_COST[k];
  }
  return sum;
}

/** Update faction tax rate percentage (10..80%). */
export function setFactionTaxRate(
  state: Logh3CampaignState,
  faction: Logh3FactionId,
  pct: number,
): void {
  const clamped = Math.max(10, Math.min(80, Math.round(pct)));
  state.taxRatePct[faction] = clamped;
}

/** Update monthly ship build plan count (0..10 groups) for a specific ship kind (0..6). */
export function setFactionBuildPlan(
  state: Logh3CampaignState,
  faction: Logh3FactionId,
  kind: number,
  groups: number,
): void {
  if (kind < 0 || kind >= 7) return;
  state.buildPlans[faction][kind] = Math.max(0, Math.min(10, Math.trunc(groups)));
}

/** List living admirals of `faction` not currently commanding or assisting an active fleet. */
export function getIdleAdmirals(state: Logh3CampaignState, faction: Logh3FactionId) {
  const busy = new Set<number>();
  for (const fl of state.fleets) {
    if (!fl.alive) continue;
    busy.add(fl.admiralId);
    if (fl.adjutantId !== null) busy.add(fl.adjutantId);
  }
  return state.admirals.filter((a) => a.alive && a.faction === faction && !busy.has(a.id));
}

export interface CommissionFleetOptions {
  faction: Logh3FactionId;
  admiralId: number;
  adjutantId?: number | null;
  regionId?: number;
  formationIndex?: number;
  pack?: Logh3Pack;
}

/**
 * Commission a brand-new strategic fleet from a region's standby ship stock
 * using an idle admiral (and optional adjutant). Returns the created fleet or
 * an error message if insufficient ships / invalid admiral.
 */
export function commissionNewFleet(
  state: Logh3CampaignState,
  opts: CommissionFleetOptions,
): { fleet: Logh3StrategicFleet | null; error?: string } {
  const regionId =
    opts.regionId ?? (opts.faction === 0 ? LOGH3_CAPITAL_EMPIRE : LOGH3_CAPITAL_ALLIANCE);
  const region = state.regions[regionId];
  if (!region || region.owner !== opts.faction) {
    return { fleet: null, error: '只能在己方控制星域編成新艦隊' };
  }

  const idle = getIdleAdmirals(state, opts.faction);
  const admiral = idle.find((a) => a.id === opts.admiralId);
  if (!admiral) {
    return { fleet: null, error: '該提督目前不可用或已率領艦隊' };
  }

  const adjutantId =
    opts.adjutantId !== undefined && opts.adjutantId !== null && opts.adjutantId !== admiral.id
      ? idle.some((a) => a.id === opts.adjutantId)
        ? opts.adjutantId
        : null
      : null;

  // Draft up to 6 groups (priority: B, H, C, D, T, E) from region standby ships
  const stock = region.ships[opts.faction];
  const drafted = [0, 0, 0, 0, 0, 0, 0];
  const desiredGroups = [2, 1, 1, 0, 1, 1, 0];
  let totalGroups = 0;
  for (let k = 0; k < 7; k += 1) {
    const want = desiredGroups[k];
    const availGroups = Math.floor((stock[k] ?? 0) / GROUP_FULL_SHIPS[k]);
    const take = Math.min(want, availGroups);
    if (take > 0) {
      drafted[k] = take * GROUP_FULL_SHIPS[k];
      stock[k] -= drafted[k];
      totalGroups += take;
    }
  }

  if (totalGroups === 0) {
    return { fleet: null, error: `${region.name} 待命艦艇不足，無法編成新艦隊` };
  }

  const factionCount = state.fleets.filter((f) => f.faction === opts.faction).length + 1;
  const fleet: Logh3StrategicFleet = {
    id: `${opts.faction === 0 ? 'emp' : 'all'}_f${factionCount}_${state.turn}`,
    name: `${opts.faction === 0 ? '帝國' : '同盟'}第${factionCount}艦隊`,
    faction: opts.faction,
    admiralId: admiral.id,
    adjutantId,
    formationIndex: opts.formationIndex ?? 1,
    morale: 100,
    regionId,
    previousRegionId: regionId,
    destinationRegionId: null,
    shipsByKind: drafted,
    alive: true,
  };

  state.fleets.push(fleet);
  state.events.push({
    year: state.year,
    month: state.month,
    kind: 'production',
    regionId,
    detail: `於 ${region.name} 新編 ${fleet.name}（司令：${admiral.name}，共 ${totalGroups} 組）`,
  });
  return { fleet };
}

/**
 * Reassign the commander (admiral) and/or adjutant of an existing living strategic fleet.
 * Any admiral not assigned to another fleet (including this fleet's current commander/adjutant)
 * is eligible; displaced admirals automatically return to the idle pool.
 */
export function reassignFleetCommanders(
  state: Logh3CampaignState,
  fleetId: string,
  newAdmiralId: number,
  newAdjutantId: number | null,
): { ok: boolean; error?: string } {
  const fleet = state.fleets.find((f) => f.id === fleetId && f.alive);
  if (!fleet) return { ok: false, error: '找不到指定的現役艦隊' };

  const busyOther = new Set<number>();
  for (const fl of state.fleets) {
    if (!fl.alive || fl.id === fleet.id) continue;
    busyOther.add(fl.admiralId);
    if (fl.adjutantId !== null) busyOther.add(fl.adjutantId);
  }

  const nextAdm = state.admirals.find(
    (a) => a.id === newAdmiralId && a.alive && a.faction === fleet.faction && !busyOther.has(a.id),
  );
  if (!nextAdm) return { ok: false, error: '所選司令提督已派駐其他艦隊或不可用' };

  let resolvedAdj: number | null = null;
  if (newAdjutantId !== null && newAdjutantId !== nextAdm.id) {
    const nextAdj = state.admirals.find(
      (a) => a.id === newAdjutantId && a.alive && a.faction === fleet.faction && !busyOther.has(a.id),
    );
    if (!nextAdj) return { ok: false, error: '所選副官提督已派駐其他艦隊或不可用' };
    resolvedAdj = nextAdj.id;
  }

  fleet.admiralId = nextAdm.id;
  fleet.adjutantId = resolvedAdj;
  const adjName = resolvedAdj !== null ? state.admirals.find((a) => a.id === resolvedAdj)?.name : null;
  state.events.push({
    year: state.year,
    month: state.month,
    kind: 'monthly',
    regionId: fleet.regionId,
    detail: `${fleet.name} 人事異動：司令 ${nextAdm.name}${adjName ? ` ／ 副官 ${adjName}` : '（無副官）'}`,
  });
  return { ok: true };
}

/** Change a strategic fleet's formation index (0..7). */
export function setStrategicFleetFormation(
  state: Logh3CampaignState,
  fleetId: string,
  formationIndex: number,
): boolean {
  const fleet = state.fleets.find((f) => f.id === fleetId && f.alive);
  if (!fleet) return false;
  const clamped = Math.max(0, Math.min(7, Math.trunc(formationIndex)));
  fleet.formationIndex = clamped;
  return true;
}
