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
 * Where along the segment (x0, y0) -> (x1, y1) a rotated box centred at (cx, cy) is first
 * touched, as a fraction 0..1, or null if it is missed. The box's `length` runs along its
 * facing angle (bow to stern, or depth on land) and `width` across it (beam or frontage).
 */
export function segmentOrientedBoxEntry(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  angle: number,
  length: number,
  width: number,
  padding = 0,
): number | null {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const startX = (x0 - cx) * cos + (y0 - cy) * sin;
  const startY = -(x0 - cx) * sin + (y0 - cy) * cos;
  const dirX = (x1 - x0) * cos + (y1 - y0) * sin;
  const dirY = -(x1 - x0) * sin + (y1 - y0) * cos;

  let enter = 0;
  let exit = 1;
  for (const [start, dir, half] of [
    [startX, dirX, length * 0.5 + padding],
    [startY, dirY, width * 0.5 + padding],
  ]) {
    if (Math.abs(dir) < 1e-9) {
      if (Math.abs(start) > half) return null;
      continue;
    }
    const a = (-half - start) / dir;
    const b = (half - start) / dir;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return null;
  }
  return enter;
}

/** Distance from a point to the edge of an oriented box (0 when inside). */
export function distToOrientedBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number,
  length: number,
  width: number,
): number {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const localX = (px - cx) * cos + (py - cy) * sin;
  const localY = -(px - cx) * sin + (py - cy) * cos;
  return Math.hypot(
    Math.max(0, Math.abs(localX) - length * 0.5),
    Math.max(0, Math.abs(localY) - width * 0.5),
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
