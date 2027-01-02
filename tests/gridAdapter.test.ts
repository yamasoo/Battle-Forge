import { describe, expect, it } from 'vitest';
import { createGridAdapter, terrainElevation } from '../src/srpg/render3d/gridAdapter.ts';

describe('HD-2D GridGeometryAdapter (hex & square)', () => {
  it('maps coordinates and builds 3D geometries for both hex and square grids', () => {
    const hex = createGridAdapter('hex', 1.0);
    const sq = createGridAdapter('square', 1.0);
    expect(hex.shape).toBe('hex');
    expect(sq.shape).toBe('square');

    const p0 = sq.cellToWorld({ q: 0, r: 0 });
    const p1 = sq.cellToWorld({ q: 1, r: 0 });
    expect(p1.x).toBeGreaterThan(p0.x);
    expect(p1.z).toBe(p0.z);

    const gHex = hex.createTileGeometry(0.5);
    const gSq = sq.createTileGeometry(1.0);
    expect(gHex.getAttribute('position').count).toBeGreaterThan(0);
    expect(gSq.getAttribute('position').count).toBeGreaterThan(0);
    gHex.dispose();
    gSq.dispose();
  });

  it('returns distinct elevations for river, plain, castle, mountain, and broken gate', () => {
    expect(terrainElevation('river')).toBeLessThan(terrainElevation('plain'));
    expect(terrainElevation('plain')).toBeLessThan(terrainElevation('castle'));
    expect(terrainElevation('castle')).toBeLessThan(terrainElevation('mountain'));
    expect(terrainElevation('gate', true)).toBeLessThan(terrainElevation('gate', false));
    expect(terrainElevation('plain', false, 2.5)).toBe(2.5);
  });
});
