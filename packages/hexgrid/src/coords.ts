/**
 * Axial hex coordinates (pointy-top). Storage format in JSON is `[q, r]`.
 * https://www.redblobgames.com/grids/hexagons/ is the reference for the maths.
 */
export interface Hex {
  q: number;
  r: number;
}

/** JSON form of a hex: `[q, r]`. */
export type HexTuple = [number, number];

/** Six neighbour offsets, clockwise from east (pointy-top). */
export const HEX_DIRECTIONS: readonly Hex[] = [
  { q: 1, r: 0 }, // E
  { q: 1, r: -1 }, // NE
  { q: 0, r: -1 }, // NW
  { q: -1, r: 0 }, // W
  { q: -1, r: 1 }, // SW
  { q: 0, r: 1 }, // SE
];

export function hex(q: number, r: number): Hex {
  return { q, r };
}

export function fromTuple(t: HexTuple): Hex {
  return { q: t[0], r: t[1] };
}

export function toTuple(h: Hex): HexTuple {
  return [h.q, h.r];
}

/** Stable string key, e.g. "3,-2". Used for maps and sets. */
export function hexKey(h: Hex): string {
  return `${h.q},${h.r}`;
}

export function parseHexKey(key: string): Hex {
  const [q, r] = key.split(',').map(Number);
  if (!Number.isInteger(q) || !Number.isInteger(r)) throw new Error(`bad hex key: ${key}`);
  return { q, r };
}

export function hexEquals(a: Hex, b: Hex): boolean {
  return a.q === b.q && a.r === b.r;
}

export function hexAdd(a: Hex, b: Hex): Hex {
  return { q: a.q + b.q, r: a.r + b.r };
}

export function hexSub(a: Hex, b: Hex): Hex {
  return { q: a.q - b.q, r: a.r - b.r };
}

export function hexNeighbors(h: Hex): Hex[] {
  return HEX_DIRECTIONS.map((d) => hexAdd(h, d));
}

/** Number of steps between two hexes. */
export function hexDistance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** All hexes at exactly `radius` steps from `center` (radius 0 = the centre itself). */
export function hexRing(center: Hex, radius: number): Hex[] {
  if (radius <= 0) return [{ ...center }];
  const out: Hex[] = [];
  let cur = hexAdd(center, { q: HEX_DIRECTIONS[4].q * radius, r: HEX_DIRECTIONS[4].r * radius });
  for (let side = 0; side < 6; side++) {
    for (let step = 0; step < radius; step++) {
      out.push(cur);
      cur = hexAdd(cur, HEX_DIRECTIONS[side]);
    }
  }
  return out;
}

/** All hexes within `radius` steps (inclusive). */
export function hexesInRange(center: Hex, radius: number): Hex[] {
  const out: Hex[] = [];
  for (let dq = -radius; dq <= radius; dq++) {
    const lo = Math.max(-radius, -dq - radius);
    const hi = Math.min(radius, -dq + radius);
    for (let dr = lo; dr <= hi; dr++) out.push({ q: center.q + dq, r: center.r + dr });
  }
  return out;
}

/** Round fractional axial coordinates to the nearest hex. */
export function hexRound(q: number, r: number): Hex {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  // Avoid -0 so keys stay stable.
  return { q: rq + 0, r: rr + 0 };
}

/** Hexes on the straight line from a to b, both ends included. */
export function hexLine(a: Hex, b: Hex): Hex[] {
  const n = hexDistance(a, b);
  if (n === 0) return [{ ...a }];
  const out: Hex[] = [];
  // Nudge avoids landing exactly on hex edges, which makes rounding ambiguous.
  const aq = a.q + 1e-6;
  const ar = a.r + 1e-6;
  const bq = b.q + 1e-6;
  const br = b.r + 1e-6;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(hexRound(aq + (bq - aq) * t, ar + (br - ar) * t));
  }
  return out;
}

/**
 * Rectangular maps are stored row by row in "odd-r" offset layout
 * (odd rows shifted right by half a hex). These convert between the two.
 */
export function offsetToAxial(col: number, row: number): Hex {
  return { q: col - (row - (row & 1)) / 2, r: row };
}

export function axialToOffset(h: Hex): { col: number; row: number } {
  return { col: h.q + (h.r - (h.r & 1)) / 2, row: h.r };
}
