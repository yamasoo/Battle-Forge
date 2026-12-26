import { sampleTerrainKind } from '../engine/terrain';
import type { TerrainKind, TerrainPatch, Vec2 } from '../types';

/**
 * Shared Spawn Safety Utility (extracted from GIN3 / LOGH3 playtest experience).
 *
 * Ensures that armies/fleets handed off from any grand-strategy campaign into
 * a tactical battlefield never spawn trapped inside impassable or hazardous
 * terrain patches (reefs, asteroids, rivers) and maintain minimum separation
 * from already-placed units.
 */

export const DEFAULT_HAZARDOUS_SPAWN_TERRAINS: ReadonlySet<TerrainKind> = new Set<TerrainKind>([
  'reef',
  'asteroid',
  'river',
]);

export interface SafeSpawnOptions {
  /** Margin from world edges in world units (default: 120). */
  margin?: number;
  /** Clearance radius checked around the candidate point (default: 70). */
  clearanceRadius?: number;
  /** Minimum Euclidean distance from already-occupied points (default: 110). */
  minSeparation?: number;
  /** Maximum spiral search radius in world units (default: 900). */
  maxSearchRadius?: number;
  /** Terrain kinds considered unsafe for spawning. */
  hazardousTerrains?: ReadonlySet<TerrainKind>;
}

/**
 * Check whether `(x, y)` and a perimeter ring of `clearanceRadius` around it
 * are free of hazardous terrain patches.
 */
export function isTerrainSafeForSpawn(
  patches: TerrainPatch[],
  x: number,
  y: number,
  clearanceRadius = 70,
  hazardousTerrains: ReadonlySet<TerrainKind> = DEFAULT_HAZARDOUS_SPAWN_TERRAINS,
): boolean {
  if (patches.length === 0) return true;
  if (hazardousTerrains.has(sampleTerrainKind(patches, x, y))) return false;
  if (clearanceRadius <= 0) return true;

  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    const px = x + Math.cos(a) * clearanceRadius;
    const py = y + Math.sin(a) * clearanceRadius;
    if (hazardousTerrains.has(sampleTerrainKind(patches, px, py))) return false;
  }
  return true;
}

/**
 * Find the nearest safe, non-overlapping spawn coordinate to `(desiredX, desiredY)`
 * within `[margin, worldW - margin] x [margin, worldH - margin]` using an outward
 * spiral search.
 */
export function findSafeRealtimeSpawn(
  desiredX: number,
  desiredY: number,
  worldW: number,
  worldH: number,
  patches: TerrainPatch[],
  occupied: readonly Vec2[] = [],
  options: SafeSpawnOptions = {},
): Vec2 {
  const margin = options.margin ?? 120;
  const clearance = options.clearanceRadius ?? 70;
  const minSep = options.minSeparation ?? 110;
  const maxRadius = options.maxSearchRadius ?? 900;
  const hazardous = options.hazardousTerrains ?? DEFAULT_HAZARDOUS_SPAWN_TERRAINS;

  const clampX = (x: number) => Math.max(margin, Math.min(worldW - margin, x));
  const clampY = (y: number) => Math.max(margin, Math.min(worldH - margin, y));

  const isSeparated = (x: number, y: number): boolean => {
    for (const pt of occupied) {
      if (Math.hypot(x - pt.x, y - pt.y) < minSep) return false;
    }
    return true;
  };

  const cx = clampX(desiredX);
  const cy = clampY(desiredY);

  if (isTerrainSafeForSpawn(patches, cx, cy, clearance, hazardous) && isSeparated(cx, cy)) {
    return { x: cx, y: cy };
  }

  // Spiral search outward in rings
  const stepR = Math.max(40, Math.round(clearance * 0.85));
  for (let r = stepR; r <= maxRadius; r += stepR) {
    const spokes = Math.max(8, Math.min(24, Math.round((2 * Math.PI * r) / stepR)));
    for (let s = 0; s < spokes; s += 1) {
      const a = (s * 2 * Math.PI) / spokes;
      const tx = clampX(cx + Math.cos(a) * r);
      const ty = clampY(cy + Math.sin(a) * r);
      if (isTerrainSafeForSpawn(patches, tx, ty, clearance, hazardous) && isSeparated(tx, ty)) {
        return { x: tx, y: ty };
      }
    }
  }

  // Relaxed fallback: safe terrain ignoring separation
  for (let r = stepR; r <= maxRadius; r += stepR) {
    for (let s = 0; s < 12; s += 1) {
      const a = (s * 2 * Math.PI) / 12;
      const tx = clampX(cx + Math.cos(a) * r);
      const ty = clampY(cy + Math.sin(a) * r);
      if (isTerrainSafeForSpawn(patches, tx, ty, 0, hazardous)) {
        return { x: tx, y: ty };
      }
    }
  }

  return { x: cx, y: cy };
}
