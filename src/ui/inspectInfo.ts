import { dist } from '../engine/math';
import { effectiveWeaponRange, isTargetInMountArc } from '../engine/weapons';
import type { FormationEntity, WeaponMount, WeaponSpec } from '../types';

export type WeaponBlocker =
  | 'no_target'
  | 'hold_fire'
  | 'no_ammo'
  | 'reloading'
  | 'out_of_arc'
  | 'below_min_range'
  | 'out_of_range'
  | 'ready';

export interface WeaponStatusInput {
  shooter: FormationEntity;
  mount: WeaponMount;
  spec: WeaponSpec;
  target: FormationEntity | null;
  rangeBonus?: number;
  holdFire?: boolean;
}

export interface WeaponStatus {
  ammoLabel: string;
  reloadPct: number;
  ready: boolean;
  inArc: boolean | null;
  inRange: boolean | null;
  blocker: WeaponBlocker;
  effectiveRange: number;
  distance: number | null;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function reloadProgress(cooldown: number, reloadTime: number): number {
  if (reloadTime > 0) return 1 - clamp01(cooldown / reloadTime);
  return cooldown > 0 ? 0 : 1;
}

/** Pure weapon-state inspection shared by the HUD unit info panel and its tests. */
export function buildWeaponStatus(input: WeaponStatusInput): WeaponStatus {
  const { shooter, mount, spec, target } = input;
  const rangeBonus = input.rangeBonus ?? 0;
  const holdFire = input.holdFire ?? false;

  const ammoLabel = mount.ammo === -1 ? '∞' : `${mount.ammo}`;
  const reloadPct = reloadProgress(mount.cooldown, spec.reloadTime);
  const effectiveRange = effectiveWeaponRange(spec, rangeBonus);

  const liveTarget = target && target.alive ? target : null;
  let distance: number | null = null;
  let inArc: boolean | null = null;
  let inRange: boolean | null = null;
  if (liveTarget) {
    distance = dist(shooter.transform, liveTarget.transform);
    inArc = isTargetInMountArc(shooter, liveTarget, mount.mountArc);
    inRange = distance >= spec.minRange && distance <= effectiveRange;
  }

  const d = distance ?? 0;
  let blocker: WeaponBlocker;
  if (!liveTarget) blocker = 'no_target';
  else if (holdFire) blocker = 'hold_fire';
  else if (mount.ammo === 0) blocker = 'no_ammo';
  else if (mount.cooldown > 0) blocker = 'reloading';
  else if (inArc === false) blocker = 'out_of_arc';
  else if (d < spec.minRange) blocker = 'below_min_range';
  else if (d > effectiveRange) blocker = 'out_of_range';
  else blocker = 'ready';

  return {
    ammoLabel,
    reloadPct,
    ready: blocker === 'ready',
    inArc,
    inRange,
    blocker,
    effectiveRange,
    distance,
  };
}
