import { selectDoctrineTarget, type StrategicDoctrine } from '../../strategy/doctrine';
import type { Logh3AdvanceRouteState, Logh3FactionId, Logh3OwnerId, Logh3Pack } from '../types';
import {
  LOGH3_CAPITAL_ALLIANCE,
  LOGH3_CAPITAL_EMPIRE,
  LOGH3_REGION_ISERLOHN,
  LOGH3_REGION_PHEZZAN,
  type Logh3CampaignState,
} from './state';

/**
 * Compute LOGH3's exact 12-state strategic posture code (0..11),
 * matching `ai-advance-routes.json` (2D54:0163):
 *   base = iserlohnOwner (0=Empire -> 0, 1=Alliance -> 4, other -> 8)
 *   offset = !phezzanOccurred ? 0 : (phezzanOwner === 0 ? 1 : phezzanOwner === 1 ? 2 : 3)
 */
export function computeStrategicPostureCode(
  iserlohnOwner: Logh3OwnerId,
  phezzanOccurred: boolean,
  phezzanOwner: Logh3OwnerId,
): number {
  const base = iserlohnOwner === 0 ? 0 : iserlohnOwner === 1 ? 4 : 8;
  if (!phezzanOccurred) return base;
  const offset = phezzanOwner === 0 ? 1 : phezzanOwner === 1 ? 2 : 3;
  return base + offset;
}

/**
 * Pick the next strategic target region along the faction's active posture
 * advance routes (first region not owned by `faction`), falling back to the
 * enemy capital if no route table is provided.
 */
export function selectStrategicTarget(
  state: Logh3CampaignState,
  faction: Logh3FactionId,
  advanceRoutes?: Logh3Pack['advanceRoutes'],
): number {
  const iserlohnOwner = state.regions[LOGH3_REGION_ISERLOHN]?.owner ?? 2;
  const phezzanOwner = state.regions[LOGH3_REGION_PHEZZAN]?.owner ?? 2;
  const posture = computeStrategicPostureCode(iserlohnOwner, state.phezzanOccurred, phezzanOwner);

  const fallback =
    iserlohnOwner !== faction
      ? LOGH3_REGION_ISERLOHN
      : faction === 0
        ? LOGH3_CAPITAL_ALLIANCE
        : LOGH3_CAPITAL_EMPIRE;

  const table: Logh3AdvanceRouteState[] | undefined =
    faction === 0 ? advanceRoutes?.empire : advanceRoutes?.alliance;
  if (!table || table.length === 0) {
    return fallback;
  }

  const doctrines: StrategicDoctrine[] = table.map((r) => ({
    faction,
    stateCode: r.stateCode,
    description: r.description,
    routes: r.routes,
  }));
  const owners = state.regions.map((r) => r.owner);
  return selectDoctrineTarget(doctrines, faction, posture, owners, fallback);
}

/**
 * Assign advance destinations for idle AI fleets of `faction` and adjust
 * monthly ship production based on treasury reserves.
 */
export function runLogh3StrategicAI(
  state: Logh3CampaignState,
  faction: Logh3FactionId,
  advanceRoutes?: Logh3Pack['advanceRoutes'],
): void {
  if (state.ended) return;

  const targetRegion = selectStrategicTarget(state, faction, advanceRoutes);
  for (const fleet of state.fleets) {
    if (!fleet.alive || fleet.faction !== faction) continue;
    if (fleet.destinationRegionId === null && fleet.regionId !== targetRegion) {
      fleet.destinationRegionId = targetRegion;
    }
  }

  // Adjust build plan gently based on treasury
  const cash = state.treasury[faction];
  if (cash > 20000) {
    state.buildPlans[faction] = [2, 1, 1, 0, 1, 0, 0];
  } else if (cash > 8000) {
    state.buildPlans[faction] = [1, 0, 1, 0, 1, 0, 0];
  } else {
    state.buildPlans[faction] = [0, 0, 0, 0, 0, 0, 0];
  }
}
