/**
 * GridGeometryAdapter: decouples HD-2D 3D rendering from hex vs square grid math.
 * - 'hex': matches @battle-forge/hexgrid axial/pixel coordinates (3D hexagonal prisms)
 * - 'square': orthogonal Fire Emblem / Octopath Traveler style 3D square blocks
 */
import { type Hex, axialToOffset, hexToPixel } from '@battle-forge/hexgrid';
import * as THREE from 'three';

export type GridShape = 'hex' | 'square';

export interface WorldXZ {
  x: number;
  z: number;
}

export interface GridGeometryAdapter {
  readonly shape: GridShape;
  readonly tileRadius: number;
  cellToWorld(h: Hex): WorldXZ;
  createTileGeometry(height: number): THREE.BufferGeometry;
  createOverlayGeometry(): THREE.BufferGeometry;
}

/** Default diorama elevation (world units) for each terrain type. */
export const TERRAIN_ELEVATION: Record<string, number> = {
  river: 0.14,
  plain: 0.44,
  grass: 0.48,
  forest: 0.56,
  village: 0.58,
  town: 0.64,
  castle: 0.92,
  gate: 1.25,
  gate_broken: 0.52,
  wall: 1.4,
  mountain: 1.65,
};

export function terrainElevation(terrainId: string, broken = false, customElevation?: number): number {
  if (typeof customElevation === 'number' && Number.isFinite(customElevation)) return Math.max(0.1, customElevation);
  if (terrainId === 'gate' && broken) return TERRAIN_ELEVATION.gate_broken;
  return TERRAIN_ELEVATION[terrainId] ?? 0.46;
}

export function createGridAdapter(shape: GridShape, tileRadius = 1.0): GridGeometryAdapter {
  if (shape === 'square') {
    const step = tileRadius * 1.85;
    const size = step * 0.97;
    return {
      shape: 'square',
      tileRadius,
      cellToWorld(h: Hex): WorldXZ {
        const { col, row } = axialToOffset(h);
        return { x: col * step, z: row * step };
      },
      createTileGeometry(height: number): THREE.BufferGeometry {
        const geo = new THREE.BoxGeometry(size, height, size);
        geo.translate(0, height / 2, 0);
        return geo;
      },
      createOverlayGeometry(): THREE.BufferGeometry {
        const geo = new THREE.PlaneGeometry(size * 0.92, size * 0.92);
        geo.rotateX(-Math.PI / 2);
        return geo;
      },
    };
  }

  // Pointy-top hex prism matching @battle-forge/hexgrid hexToPixel
  const r = tileRadius * 0.985;
  return {
    shape: 'hex',
    tileRadius,
    cellToWorld(h: Hex): WorldXZ {
      const p = hexToPixel(h, tileRadius);
      return { x: p.x, z: p.y };
    },
    createTileGeometry(height: number): THREE.BufferGeometry {
      const geo = new THREE.CylinderGeometry(r, r, height, 6);
      geo.translate(0, height / 2, 0);
      return geo;
    },
    createOverlayGeometry(): THREE.BufferGeometry {
      const geo = new THREE.CircleGeometry(r * 0.92, 6);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(Math.PI / 6);
      return geo;
    },
  };
}
