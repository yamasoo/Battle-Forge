import type { CommanderModifiers, CommanderSpec, DataPack, EntityCommanders, FactionId } from '../types';

const BASELINE = 70;

export const NEUTRAL_COMMANDER_MODS: CommanderModifiers = {
  attackMult: 1,
  defenseMult: 1,
  speedMult: 1,
  turnMult: 1,
  transitionMult: 1,
  meleeMult: 1,
  moraleResilienceMult: 1,
};

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function blendStat(fleet?: CommanderSpec, div?: CommanderSpec, key?: keyof Pick<CommanderSpec, 'leadership' | 'command' | 'attack' | 'defense' | 'mobility' | 'melee'>): number {
  if (!key) return BASELINE;
  const f = fleet ? fleet[key] : BASELINE;
  const d = div ? div[key] : BASELINE;
  if (fleet && div) return f * 0.45 + d * 0.55;
  if (fleet) return f * 0.75 + BASELINE * 0.25;
  if (div) return d * 0.75 + BASELINE * 0.25;
  return BASELINE;
}

/**
 * Computes combined combat & responsiveness multipliers from Fleet Commander (45%)
 * and Division Commander (55%), centered at 70 = 1.00x.
 */
export function resolveCommanderModifiers(
  fleet?: CommanderSpec,
  division?: CommanderSpec,
): CommanderModifiers {
  if (!fleet && !division) return { ...NEUTRAL_COMMANDER_MODS };

  const leadership = blendStat(fleet, division, 'leadership');
  const command = blendStat(fleet, division, 'command');
  const attack = blendStat(fleet, division, 'attack');
  const defense = blendStat(fleet, division, 'defense');
  const mobility = blendStat(fleet, division, 'mobility');
  const melee = blendStat(fleet, division, 'melee');

  return {
    attackMult: clampVal(1 + (attack - BASELINE) * 0.011, 0.65, 1.4),
    defenseMult: clampVal(1 + (defense - BASELINE) * 0.011, 0.65, 1.4),
    speedMult: clampVal(1 + (mobility - BASELINE) * 0.009, 0.72, 1.32),
    turnMult: clampVal(1 + (command - BASELINE) * 0.012, 0.65, 1.45),
    transitionMult: clampVal(1 + (command - BASELINE) * 0.015, 0.6, 1.55),
    meleeMult: clampVal(1 + (melee - BASELINE) * 0.012, 0.65, 1.42),
    // Higher leadership strongly reduces cohesion/morale loss & delays rout
    moraleResilienceMult: clampVal(1 + (leadership - BASELINE) * 0.016, 0.6, 1.55),
  };
}

export function resolveEntityCommanders(
  pack: DataPack,
  faction: FactionId,
  fleetCmdId?: string,
  divCmdId?: string,
): EntityCommanders | undefined {
  const roster = pack.commanders;
  if (!roster) return undefined;
  const fleet = fleetCmdId ? roster[fleetCmdId] : undefined;
  const division = divCmdId ? roster[divCmdId] : undefined;
  if (!fleet && !division) return undefined;
  // Ensure faction alignment when provided
  const validFleet = fleet && fleet.faction === faction ? fleet : fleet;
  const validDiv = division && division.faction === faction ? division : division;
  return {
    fleet: validFleet,
    division: validDiv,
    mods: resolveCommanderModifiers(validFleet, validDiv),
  };
}
