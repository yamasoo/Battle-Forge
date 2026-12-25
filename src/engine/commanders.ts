import type {
  CommanderModifiers,
  CommanderSkillKind,
  CommanderSkillSpec,
  CommanderSpec,
  DataPack,
  EntityCommanders,
  FactionId,
} from '../types';

export const COMMANDER_SKILL_CATALOG: Record<CommanderSkillKind, CommanderSkillSpec> = {
  triple_salvo: {
    id: 'triple_salvo',
    name: '齊射三連',
    kind: 'triple_salvo',
    description: '全軍主砲裝填大幅加速、火力 +38%（持續 16 秒）',
    durationSec: 16,
    cooldownSec: 55,
  },
  iron_wall: {
    id: 'iron_wall',
    name: '鐵壁防禦',
    kind: 'iron_wall',
    description: '全軍裝甲 +55%、抗動搖 +65%，立即恢復 15 士氣（持續 18 秒）',
    durationSec: 18,
    cooldownSec: 60,
  },
  gale_charge: {
    id: 'gale_charge',
    name: '疾風突擊',
    kind: 'gale_charge',
    description: '全軍航速 +38%、轉向 +35%、近戰衝擊 +45%（持續 16 秒）',
    durationSec: 16,
    cooldownSec: 55,
  },
  pincer_ambush: {
    id: 'pincer_ambush',
    name: '雙翼包圍',
    kind: 'pincer_ambush',
    description: '全軍火力 +28%、轉向 +30%、航速 +18%，利於側翼包抄（持續 18 秒）',
    durationSec: 18,
    cooldownSec: 60,
  },
  rally_cry: {
    id: 'rally_cry',
    name: '全軍鼓舞',
    kind: 'rally_cry',
    description: '立即為全軍恢復 28 士氣並解除動搖，韌性 +50%（持續 14 秒）',
    durationSec: 14,
    cooldownSec: 50,
  },
  precision_barrage: {
    id: 'precision_barrage',
    name: '精準齊射',
    kind: 'precision_barrage',
    description: '全軍火力 +35%、變陣速度 +30%（持續 16 秒）',
    durationSec: 16,
    cooldownSec: 55,
  },
};

export function resolveCommanderSkills(cmd?: CommanderSpec): CommanderSkillSpec[] {
  if (!cmd) return [];
  if (cmd.skills && cmd.skills.length > 0) return cmd.skills;
  // Auto-derive 1 signature skill for high-stat commanders (>= 82) when none explicitly listed
  const top = [
    { key: 'attack' as const, val: cmd.attack, skill: COMMANDER_SKILL_CATALOG.triple_salvo },
    { key: 'defense' as const, val: cmd.defense, skill: COMMANDER_SKILL_CATALOG.iron_wall },
    { key: 'mobility' as const, val: cmd.mobility, skill: COMMANDER_SKILL_CATALOG.gale_charge },
    { key: 'command' as const, val: cmd.command, skill: COMMANDER_SKILL_CATALOG.pincer_ambush },
    { key: 'leadership' as const, val: cmd.leadership, skill: COMMANDER_SKILL_CATALOG.rally_cry },
  ].sort((a, b) => b.val - a.val)[0];
  if (top && top.val >= 82) return [top.skill];
  return [];
}

export function getSkillModifiers(kind: CommanderSkillKind): Partial<CommanderModifiers> {
  switch (kind) {
    case 'triple_salvo':
      return { attackMult: 1.38 };
    case 'iron_wall':
      return { defenseMult: 1.55, moraleResilienceMult: 1.65 };
    case 'gale_charge':
      return { speedMult: 1.38, turnMult: 1.35, meleeMult: 1.45 };
    case 'pincer_ambush':
      return { attackMult: 1.28, turnMult: 1.3, speedMult: 1.18 };
    case 'rally_cry':
      return { moraleResilienceMult: 1.5, defenseMult: 1.15 };
    case 'precision_barrage':
      return { attackMult: 1.35, transitionMult: 1.3 };
  }
}

export function applySkillToModifiers(
  base: CommanderModifiers,
  skillKind?: CommanderSkillKind | null,
): CommanderModifiers {
  if (!skillKind) return { ...base };
  const s = getSkillModifiers(skillKind);
  return {
    attackMult: base.attackMult * (s.attackMult ?? 1),
    defenseMult: base.defenseMult * (s.defenseMult ?? 1),
    speedMult: base.speedMult * (s.speedMult ?? 1),
    turnMult: base.turnMult * (s.turnMult ?? 1),
    transitionMult: base.transitionMult * (s.transitionMult ?? 1),
    meleeMult: base.meleeMult * (s.meleeMult ?? 1),
    moraleResilienceMult: base.moraleResilienceMult * (s.moraleResilienceMult ?? 1),
  };
}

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
