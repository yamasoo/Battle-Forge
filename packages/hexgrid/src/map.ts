import { axialToOffset, type Hex, hexKey, hexLine, offsetToAxial } from './coords.ts';

/** Move cost at or above this value means the tile cannot be entered. */
export const IMPASSABLE = 99;

export interface HexTerrainSpec {
  id: string;
  name: string;
  /** Cost to enter, per move type (e.g. foot / cavalry / archer / navy). Missing or >= 99 = impassable. */
  moveCost: Record<string, number>;
  /** Fraction of incoming damage removed, 0..1 (0.2 = 20%). */
  defenseBonus?: number;
  /** Flat hit-rate penalty applied to attackers. */
  avoid?: number;
  blocksSight?: boolean;
  /** Fire tactics can be placed here and spread through it. */
  burnable?: boolean;
  water?: boolean;
  /** Troops restored per turn while standing here (villages). */
  heal?: number;
}

export interface HexMapSpec {
  id: string;
  name?: string;
  cols: number;
  rows: number;
  /** Terrain id per cell, row-major in odd-r offset layout; length = cols * rows. */
  tiles: string[];
  tilesetAssetId?: string;
}

/** Read-only view over a rectangular hex map. */
export class HexGrid {
  readonly cols: number;
  readonly rows: number;
  private readonly tiles: string[];

  constructor(
    spec: HexMapSpec,
    readonly terrains: Record<string, HexTerrainSpec>,
  ) {
    if (spec.tiles.length !== spec.cols * spec.rows) {
      throw new Error(`map ${spec.id}: tiles.length ${spec.tiles.length} != cols*rows ${spec.cols * spec.rows}`);
    }
    for (const t of spec.tiles) {
      if (!terrains[t]) throw new Error(`map ${spec.id}: unknown terrain "${t}"`);
    }
    this.cols = spec.cols;
    this.rows = spec.rows;
    this.tiles = spec.tiles.slice();
  }

  inBounds(h: Hex): boolean {
    const { col, row } = axialToOffset(h);
    return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
  }

  terrainIdAt(h: Hex): string | undefined {
    if (!this.inBounds(h)) return undefined;
    const { col, row } = axialToOffset(h);
    return this.tiles[row * this.cols + col];
  }

  terrainAt(h: Hex): HexTerrainSpec | undefined {
    const id = this.terrainIdAt(h);
    return id ? this.terrains[id] : undefined;
  }

  /** Change one tile (a gate broken open, a bridge burnt). */
  setTerrain(h: Hex, terrainId: string): void {
    if (!this.inBounds(h)) throw new Error(`out of bounds: ${hexKey(h)}`);
    if (!this.terrains[terrainId]) throw new Error(`unknown terrain "${terrainId}"`);
    const { col, row } = axialToOffset(h);
    this.tiles[row * this.cols + col] = terrainId;
  }

  /** Cost to enter `h` for a move type; IMPASSABLE when it cannot be entered. */
  moveCost(h: Hex, moveType: string): number {
    const t = this.terrainAt(h);
    if (!t) return IMPASSABLE;
    const c = t.moveCost[moveType];
    return c === undefined || c >= IMPASSABLE ? IMPASSABLE : c;
  }

  /** Every cell of the map, row by row. */
  allHexes(): Hex[] {
    const out: Hex[] = [];
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) out.push(offsetToAxial(col, row));
    }
    return out;
  }

  /** True when no tile strictly between a and b blocks sight. */
  hasLineOfSight(a: Hex, b: Hex): boolean {
    const line = hexLine(a, b);
    for (let i = 1; i < line.length - 1; i++) {
      if (this.terrainAt(line[i])?.blocksSight) return false;
    }
    return true;
  }

  toSpec(id: string): HexMapSpec {
    return { id, cols: this.cols, rows: this.rows, tiles: this.tiles.slice() };
  }
}
