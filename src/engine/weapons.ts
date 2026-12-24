import type { FormationEntity, WeaponMount, WeaponSpec } from '../types';
import { angleDiff, headingTo } from './math';

export interface MountArcInfo {
  minDeg: number;
  maxDeg: number;
  label: string;
}

export const MOUNT_ARCS: Record<WeaponMount['mountArc'], MountArcInfo> = {
  front: { minDeg: 0, maxDeg: 55, label: '正面 ±55°' },
  broadside: { minDeg: 28, maxDeg: 152, label: '側舷 28°–152°' },
  rear: { minDeg: 125, maxDeg: 180, label: '後方 125°–180°' },
  all: { minDeg: 0, maxDeg: 180, label: '全向 360°' },
};

export function isRelativeAngleInMountArc(relRad: number, mountArc: WeaponMount['mountArc']): boolean {
  if (mountArc === 'all') return true;
  const arc = MOUNT_ARCS[mountArc];
  const relDeg = (Math.abs(relRad) * 180) / Math.PI;
  return relDeg >= arc.minDeg - 1e-9 && relDeg <= arc.maxDeg + 1e-9;
}

export function isTargetInMountArc(
  attacker: FormationEntity,
  target: FormationEntity,
  mountArc: WeaponMount['mountArc'],
): boolean {
  if (mountArc === 'all') return true;
  const bearing = headingTo(attacker.transform, target.transform);
  return isRelativeAngleInMountArc(angleDiff(attacker.transform.angle, bearing), mountArc);
}

export function effectiveWeaponRange(spec: WeaponSpec, rangeBonus = 0): number {
  return spec.kind === 'melee' || spec.kind === 'charge' ? spec.range : spec.range * (1 + rangeBonus);
}
