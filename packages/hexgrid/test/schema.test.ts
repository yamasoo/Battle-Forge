import mapSchema from '../schema/hex-map.schema.json';
import terrainSchema from '../schema/hex-terrain.schema.json';
import { describe, expect, it } from 'vitest';
import type { HexMapSpec, HexTerrainSpec } from '../src/index.ts';

/** Every field of a fully filled-in object must be described by the schema, and required ones must exist. */
function expectInSync(schema: { properties: Record<string, unknown>; required: string[] }, full: object) {
  expect(Object.keys(schema.properties).sort()).toEqual(Object.keys(full).sort());
  for (const r of schema.required) expect(full).toHaveProperty(r);
}

describe('hexgrid JSON Schemas stay in sync with the TypeScript types', () => {
  it('HexTerrainSpec', () => {
    const full: Required<HexTerrainSpec> = { id: 'f', name: 'F', moveCost: { foot: 2 }, defenseBonus: 0.2, avoid: 10, blocksSight: true, burnable: true, water: false, heal: 0 };
    expectInSync(terrainSchema, full);
  });
  it('HexMapSpec', () => {
    const full: Required<HexMapSpec> = { id: 'm', name: 'M', cols: 1, rows: 1, tiles: ['f'], tilesetAssetId: 'x' };
    expectInSync(mapSchema, full);
  });
});
