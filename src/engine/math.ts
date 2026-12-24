import type { HitArc, Vec2 } from '../types';

export const TWO_PI = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function wrapAngle(rad: number): number {
  let a = rad % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a < -Math.PI) a += TWO_PI;
  return a;
}

export function angleDiff(from: number, to: number): number {
  return wrapAngle(to - from);
}

export function distSq(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function headingTo(from: Vec2, to: Vec2): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

/**
 * Determine which defense arc (front / flank / rear) of a defender is hit
 * by an attack coming from `attackerPos`.
 * - Front: within ±55° of defender's facing angle
 * - Rear: within ±50° of defender's tail
 * - Flank: everything in between
 */
export function getHitArc(
  defenderPos: Vec2,
  defenderAngle: number,
  attackerPos: Vec2,
): HitArc {
  const incomingAngle = Math.atan2(
    attackerPos.y - defenderPos.y,
    attackerPos.x - defenderPos.x,
  );
  const rel = Math.abs(angleDiff(defenderAngle, incomingAngle));
  if (rel <= (55 * Math.PI) / 180) return 'front';
  if (rel >= (130 * Math.PI) / 180) return 'rear';
  return 'flank';
}

/**
 * Check if a point (px, py) lies inside a rotated bounding box centered at (cx, cy).
 * Note: entity facing angle aligns with `length` (bow/stern or depth) in naval/space,
 * and `length` = depth / `width` = frontage in land.
 * In local coords: forward axis (+X) has half-extent `length / 2`, right axis (+Y) has half-extent `width / 2`.
 */
export function pointInOrientedBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number,
  length: number,
  width: number,
  padding = 0,
): boolean {
  const dx = px - cx;
  const dy = py - cy;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;
  return (
    Math.abs(localX) <= length * 0.5 + padding &&
    Math.abs(localY) <= width * 0.5 + padding
  );
}

/**
 * Deterministic Mulberry32 PRNG so headless tests and replays can be reproducible.
 */
export class SeededRng {
  private state: number;

  constructor(seed = 1337) {
    this.state = seed >>> 0;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
}
