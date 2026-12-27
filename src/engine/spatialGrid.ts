/**
 * Uniform grid over the battlefield used to find nearby units without checking every pair.
 *
 * All callers use it only to *skip* pairs that provably cannot interact, then run the original
 * exact test on the rest in the original list order, so battle results are bit-for-bit the
 * same as the plain O(n²) loops (verified by tests/spatial-index.test.ts).
 */

/** Global switch, used by tests to compare against the plain loops. */
export const spatialIndexConfig = { enabled: true, minEntities: 24 };

export class SpatialGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly stamp: Uint32Array;
  private stampId = 0;

  constructor(
    readonly cellSize: number,
    capacity: number,
  ) {
    this.stamp = new Uint32Array(Math.max(1, capacity));
  }

  private key(cx: number, cy: number): number {
    // Battlefields are at most a few hundred cells across; offset keeps keys positive.
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  /** Register item `index` as covering the axis-aligned box [x0,x1]×[y0,y1]. */
  insert(index: number, x0: number, y0: number, x1: number, y1: number): void {
    const s = this.cellSize;
    const cx0 = Math.floor(x0 / s), cx1 = Math.floor(x1 / s);
    const cy0 = Math.floor(y0 / s), cy1 = Math.floor(y1 / s);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const k = this.key(cx, cy);
        const list = this.cells.get(k);
        if (list) list.push(index);
        else this.cells.set(k, [index]);
      }
    }
  }

  /** Indices of items whose box may intersect [x0,x1]×[y0,y1], ascending, no duplicates. */
  query(x0: number, y0: number, x1: number, y1: number, out: number[] = []): number[] {
    out.length = 0;
    const s = this.cellSize;
    const id = ++this.stampId;
    const cx0 = Math.floor(x0 / s), cx1 = Math.floor(x1 / s);
    const cy0 = Math.floor(y0 / s), cy1 = Math.floor(y1 / s);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const list = this.cells.get(this.key(cx, cy));
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] === id) continue;
          this.stamp[i] = id;
          out.push(i);
        }
      }
    }
    out.sort((a, b) => a - b);
    return out;
  }

  /** Items registered in the single cell (cx, cy), in insertion order. */
  cell(cx: number, cy: number): readonly number[] | undefined {
    return this.cells.get(this.key(cx, cy));
  }
}
