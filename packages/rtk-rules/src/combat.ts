import type { HexTerrainSpec } from '@battle-forge/hexgrid';
import type { FieldConfig, FieldUnit, TacticSpec, UnitTypeSpec } from './types.ts';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function attackPower(u: FieldUnit, type: UnitTypeSpec): number {
  return u.stats.war + type.attack;
}

export function defensePower(u: FieldUnit, type: UnitTypeSpec): number {
  return u.stats.lead + type.defense;
}

export function counterMultiplier(attType: UnitTypeSpec, defType: UnitTypeSpec): number {
  return attType.counters?.[defType.id] ?? 1;
}

export function troopFactor(troops: number, cfg: FieldConfig): number {
  return cfg.troopScaling ? Math.sqrt(Math.max(troops, 0) / 1000) : 1;
}

/** Troops the defender loses from one normal (non-critical) hit. */
export function baseDamage(
  att: FieldUnit,
  attType: UnitTypeSpec,
  def: FieldUnit,
  defType: UnitTypeSpec,
  defTerrain: HexTerrainSpec | undefined,
  cfg: FieldConfig,
): number {
  const raw = Math.max(1, attackPower(att, attType) - defensePower(def, defType) / 2);
  const morale = 0.5 + att.morale / 200;
  const terrain = 1 - (defTerrain?.defenseBonus ?? 0);
  return Math.max(1, Math.round(raw * troopFactor(att.troops, cfg) * counterMultiplier(attType, defType) * terrain * morale * cfg.k));
}

/** Displayed hit rate (%), checked with 2RN. */
export function hitRate(att: FieldUnit, def: FieldUnit, defTerrain: HexTerrainSpec | undefined): number {
  return clamp(Math.round(90 + (att.stats.war - def.stats.war) / 2 - (defTerrain?.avoid ?? 0)), 30, 99);
}

/** Critical chance (%) = war / 20. */
export function critRate(att: FieldUnit): number {
  return Math.round(att.stats.war / 20);
}

export function tacticSuccess(tactic: TacticSpec, caster: FieldUnit, target: FieldUnit | null): number {
  const diff = target && !tactic.friendly ? caster.stats.int - target.stats.int : caster.stats.int - 50;
  return clamp(Math.round(tactic.successBase + diff), 5, 95);
}

/** Troops lost to a damage tactic or one day of fire. */
export function tacticDamage(tactic: TacticSpec, caster: FieldUnit, defTerrain: HexTerrainSpec | undefined, cfg: FieldConfig): number {
  const scale = cfg.troopScaling ? 1 : 0.5;
  return Math.max(1, Math.round(tactic.power * (caster.stats.int / 70) * (1 - (defTerrain?.defenseBonus ?? 0) / 2) * scale));
}

/** Gate durability removed by one attack. */
export function gateDamage(att: FieldUnit, type: UnitTypeSpec, cfg: FieldConfig): number {
  return Math.max(1, Math.round(attackPower(att, type) * troopFactor(att.troops, cfg) * (type.siege ?? 1) * cfg.k));
}

/** Chance (%) that an officer whose troops reach zero is captured rather than escaping. */
export function captureRate(victor: FieldUnit, loser: FieldUnit): number {
  return clamp(Math.round(victor.stats.war - loser.stats.war + 50), 5, 95);
}

export interface Forecast {
  hit: number;
  damage: number;
  crit: number;
  /** null when the defender cannot strike back. */
  counter: { hit: number; damage: number; crit: number } | null;
}
