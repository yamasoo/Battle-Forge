import { type Hex, hexRound } from './coords.ts';

const SQRT3 = Math.sqrt(3);

/** Centre of a pointy-top hex, `size` = centre-to-corner distance in pixels. */
export function hexToPixel(h: Hex, size: number): { x: number; y: number } {
  return { x: size * (SQRT3 * h.q + (SQRT3 / 2) * h.r), y: size * 1.5 * h.r };
}

export function pixelToHex(x: number, y: number, size: number): Hex {
  const q = ((SQRT3 / 3) * x - y / 3) / size;
  const r = ((2 / 3) * y) / size;
  return hexRound(q, r);
}

/** Six corners of a pointy-top hex, starting at the top and going clockwise. */
export function hexCorners(h: Hex, size: number): Array<{ x: number; y: number }> {
  const c = hexToPixel(h, size);
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 90);
    out.push({ x: c.x + size * Math.cos(angle), y: c.y + size * Math.sin(angle) });
  }
  return out;
}

/**
 * Facing for a six-direction sprite moving from a to b. Index 0..5 matches HEX_DIRECTIONS
 * (E, NE, NW, W, SW, SE). `mirrored` tells the renderer to flip a right-facing frame.
 */
export function facingBetween(a: Hex, b: Hex): { dir: number; mirrored: boolean } {
  const pa = hexToPixel(a, 1);
  const pb = hexToPixel(b, 1);
  const ang = Math.atan2(-(pb.y - pa.y), pb.x - pa.x); // screen y grows downwards
  const deg = ((ang * 180) / Math.PI + 360) % 360;
  const dir = Math.round(deg / 60) % 6;
  return { dir, mirrored: dir === 2 || dir === 3 || dir === 4 };
}
