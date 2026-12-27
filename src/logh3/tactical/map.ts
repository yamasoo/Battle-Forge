import { resolveTacticalEntryPoint, type StrategicGraph, type TacticalEntryPoint } from '../../strategy/graph';
import type { Logh3Pack } from '../types';

export const LOGH3_MAP_COLS = 128;
export const LOGH3_MAP_ROWS = 102;
export const LOGH3_TILE_W = 16;
export const LOGH3_TILE_H = 20;
export const LOGH3_WORLD_W = LOGH3_MAP_COLS * LOGH3_TILE_W; // 2048
export const LOGH3_WORLD_H = LOGH3_MAP_ROWS * LOGH3_TILE_H; // 2040

export interface Logh3TacticalMapSpec {
  regionId: number;
  cols: number;
  rows: number;
  tileW: number;
  tileH: number;
  /** Flat row-major tile ids (length = cols * rows). */
  tiles: Uint8Array;
  /** Per-tile-id bitmask: non-zero blocks passage and line of sight. */
  blockMask: Uint8Array;
  /** Rally point world coordinates (scanned from tile id 1 in MAP<nn>.CMP). */
  rallyPoints?: { x: number; y: number }[];
}

export class Logh3TacticalMap {
  readonly regionId: number;
  readonly cols: number;
  readonly rows: number;
  readonly tileW: number;
  readonly tileH: number;
  readonly worldW: number;
  readonly worldH: number;
  private readonly tiles: Uint8Array;
  private readonly blockMask: Uint8Array;
  readonly rallyPoints: { x: number; y: number }[];

  constructor(spec: Logh3TacticalMapSpec) {
    this.regionId = spec.regionId;
    this.cols = spec.cols;
    this.rows = spec.rows;
    this.tileW = spec.tileW;
    this.tileH = spec.tileH;
    this.worldW = spec.cols * spec.tileW;
    this.worldH = spec.rows * spec.tileH;
    this.tiles = spec.tiles;
    this.blockMask = spec.blockMask;
    this.rallyPoints = spec.rallyPoints ? [...spec.rallyPoints] : [];
  }

  /** Create an open 128×102 tactical map (useful for clean-room tests and custom scenarios). */
  static createOpen(regionId = 0, blockedRects?: { col: number; row: number; w: number; h: number }[]): Logh3TacticalMap {
    const tiles = new Uint8Array(LOGH3_MAP_COLS * LOGH3_MAP_ROWS);
    const blockMask = new Uint8Array(256);
    blockMask[8] = 15; // tile 8 = solid obstacle (matching battle-terrain.json)

    for (const rect of blockedRects ?? []) {
      for (let r = rect.row; r < rect.row + rect.h; r += 1) {
        if (r < 0 || r >= LOGH3_MAP_ROWS) continue;
        for (let c = rect.col; c < rect.col + rect.w; c += 1) {
          if (c < 0 || c >= LOGH3_MAP_COLS) continue;
          tiles[r * LOGH3_MAP_COLS + c] = 8;
        }
      }
    }

    return new Logh3TacticalMap({
      regionId,
      cols: LOGH3_MAP_COLS,
      rows: LOGH3_MAP_ROWS,
      tileW: LOGH3_TILE_W,
      tileH: LOGH3_TILE_H,
      tiles,
      blockMask,
      rallyPoints: [{ x: LOGH3_WORLD_W / 2, y: LOGH3_WORLD_H / 2 }],
    });
  }

  /**
   * Load a decoded MAP<nn>.CMP tactical terrain map from `pack.tacticalMaps`,
   * falling back to an open 128×102 map when the pack has no imported maps.
   */
  static fromPack(
    pack: Logh3Pack | undefined,
    regionId: number,
    fallbackBlockedRects?: { col: number; row: number; w: number; h: number }[],
  ): Logh3TacticalMap {
    const maps = pack?.tacticalMaps;
    const regionData = maps?.regions.find((r) => r.regionId === regionId);
    if (!maps || !regionData) {
      return Logh3TacticalMap.createOpen(regionId, fallbackBlockedRects);
    }

    const total = regionData.cols * regionData.rows;
    const tiles = new Uint8Array(total);
    let offset = 0;
    const rle = regionData.rle;
    for (let i = 0; i + 1 < rle.length && offset < total; i += 2) {
      const tileId = rle[i] & 0xff;
      const count = rle[i + 1];
      const end = Math.min(total, offset + count);
      tiles.fill(tileId, offset, end);
      offset = end;
    }

    const blockMask = new Uint8Array(256);
    for (let i = 0; i < Math.min(256, maps.blockMask.length); i += 1) {
      blockMask[i] = maps.blockMask[i] & 0xff;
    }

    return new Logh3TacticalMap({
      regionId,
      cols: regionData.cols,
      rows: regionData.rows,
      tileW: LOGH3_TILE_W,
      tileH: LOGH3_TILE_H,
      tiles,
      blockMask,
      rallyPoints: regionData.rallyPoints.map(([x, y]) => ({ x, y })),
    });
  }

  tileAt(col: number, row: number): number {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return 8;
    return this.tiles[row * this.cols + col];
  }

  isTileBlocked(col: number, row: number): boolean {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return true;
    const tid = this.tiles[row * this.cols + col];
    return (this.blockMask[tid] ?? 0) !== 0;
  }

  isPassable(worldX: number, worldY: number): boolean {
    if (worldX < 0 || worldX >= this.worldW || worldY < 0 || worldY >= this.worldH) {
      return false;
    }
    const col = Math.floor(worldX / this.tileW);
    const row = Math.floor(worldY / this.tileH);
    return !this.isTileBlocked(col, row);
  }

  /** Step-sampled line-of-sight check between two world coordinates. */
  hasLineOfSight(x0: number, y0: number, x1: number, y1: number, stepPx = 16): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist <= stepPx) return true;
    const steps = Math.ceil(dist / stepPx);
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps;
      if (!this.isPassable(x0 + dx * t, y0 + dy * t)) {
        return false;
      }
    }
    return true;
  }

  /** Clamp world coordinates inside valid map bounds. */
  clampWorld(x: number, y: number): { x: number; y: number } {
    return {
      x: Math.max(this.tileW, Math.min(this.worldW - this.tileW, x)),
      y: Math.max(this.tileH, Math.min(this.worldH - this.tileH, y)),
    };
  }

  /** Resolve directional spawn coordinates from a StrategicGraph's entryPoints. */
  entryFor(graph: StrategicGraph, fromRegionId: number): TacticalEntryPoint {
    const found = resolveTacticalEntryPoint(graph, this.regionId, fromRegionId);
    if (found) return found;
    return {
      fromNodeId: fromRegionId,
      x: Math.round(this.worldW / 2),
      y: Math.round(this.worldH / 2),
    };
  }

  /** Check whether a tile and its surrounding `clearance` ring are all passable. */
  isAreaPassable(col: number, row: number, clearance = 1): boolean {
    for (let dr = -clearance; dr <= clearance; dr += 1) {
      for (let dc = -clearance; dc <= clearance; dc += 1) {
        if (this.isTileBlocked(col + dc, row + dr)) return false;
      }
    }
    return true;
  }

  /**
   * Find the nearest passable world coordinate around `(targetX, targetY)`,
   * preferring open space with `clearance` tiles of margin and avoiding
   * overlap with existing fleet positions in `avoid`.
   */
  findNearestPassable(
    targetX: number,
    targetY: number,
    avoid: readonly { x: number; y: number }[] = [],
    minSepPx = 150,
  ): { x: number; y: number } {
    const clamped = this.clampWorld(targetX, targetY);
    const startCol = Math.max(1, Math.min(this.cols - 2, Math.floor(clamped.x / this.tileW)));
    const startRow = Math.max(1, Math.min(this.rows - 2, Math.floor(clamped.y / this.tileH)));

    const isFarEnough = (wx: number, wy: number, sep: number): boolean =>
      avoid.every((p) => Math.hypot(p.x - wx, p.y - wy) >= sep);

    // Try generous clearance first, then relax clearance & separation if map is tight
    const passes: Array<{ clearance: number; sep: number }> = [
      { clearance: 2, sep: minSepPx },
      { clearance: 1, sep: minSepPx * 0.75 },
      { clearance: 1, sep: 64 },
      { clearance: 0, sep: 0 },
    ];

    const maxRadius = Math.max(this.cols, this.rows);
    for (const pass of passes) {
      for (let r = 0; r <= maxRadius; r += 1) {
        const minC = Math.max(1, startCol - r);
        const maxC = Math.min(this.cols - 2, startCol + r);
        const minR = Math.max(1, startRow - r);
        const maxR = Math.min(this.rows - 2, startRow + r);

        for (let row = minR; row <= maxR; row += 1) {
          for (let col = minC; col <= maxC; col += 1) {
            if (r > 0 && row !== minR && row !== maxR && col !== minC && col !== maxC) continue;
            if (!this.isAreaPassable(col, row, pass.clearance)) continue;
            const wx = (col + 0.5) * this.tileW;
            const wy = (row + 0.5) * this.tileH;
            if (isFarEnough(wx, wy, pass.sep)) {
              return { x: Math.round(wx), y: Math.round(wy) };
            }
          }
        }
      }
    }

    return clamped;
  }

  /**
   * 8-directional A* pathfinding on a 2x2 coarse grid (64x51) with line-of-sight
   * string pulling so fleets smoothly steer around impassable nebula obstacles.
   * Returns a list of world-space waypoints ending near `(toX, toY)`.
   */
  findPath(fromX: number, fromY: number, toX: number, toY: number): { x: number; y: number }[] {
    const start = this.clampWorld(fromX, fromY);
    const goal = this.isPassable(toX, toY)
      ? this.clampWorld(toX, toY)
      : this.findNearestPassable(toX, toY, [], 0);

    if (this.hasLineOfSight(start.x, start.y, goal.x, goal.y, 16)) {
      return [goal];
    }

    const scale = 2;
    const gCols = Math.ceil(this.cols / scale);
    const gRows = Math.ceil(this.rows / scale);
    const total = gCols * gRows;

    const cellPassable = (gc: number, gr: number): boolean => {
      if (gc < 0 || gc >= gCols || gr < 0 || gr >= gRows) return false;
      const baseC = gc * scale;
      const baseR = gr * scale;
      // Passable if at least 3 of 4 sub-tiles (or center) are passable
      let open = 0;
      for (let dr = 0; dr < scale; dr += 1) {
        for (let dc = 0; dc < scale; dc += 1) {
          if (!this.isTileBlocked(baseC + dc, baseR + dr)) open += 1;
        }
      }
      return open >= 3;
    };

    const toCell = (wx: number, wy: number): [number, number] => [
      Math.max(0, Math.min(gCols - 1, Math.floor(wx / (this.tileW * scale)))),
      Math.max(0, Math.min(gRows - 1, Math.floor(wy / (this.tileH * scale)))),
    ];

    const [sc, sr] = toCell(start.x, start.y);
    const [tc, tr] = toCell(goal.x, goal.y);
    const startIdx = sr * gCols + sc;
    const goalIdx = tr * gCols + tc;
    if (startIdx === goalIdx) return [goal];

    const gScore = new Float32Array(total).fill(Infinity);
    const fScore = new Float32Array(total).fill(Infinity);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const inOpen = new Uint8Array(total);
    const openList: number[] = [startIdx];

    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(tc - sc, tr - sr);
    inOpen[startIdx] = 1;

    const dirs: readonly [number, number, number][] = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [1, -1, 1.414],
      [-1, 1, 1.414],
      [-1, -1, 1.414],
    ];

    let found = false;
    let iterations = 0;
    const maxIterations = 2400;

    while (openList.length > 0 && iterations < maxIterations) {
      iterations += 1;
      // Pop lowest fScore
      let bestPos = 0;
      let bestF = fScore[openList[0]];
      for (let i = 1; i < openList.length; i += 1) {
        const f = fScore[openList[i]];
        if (f < bestF) {
          bestF = f;
          bestPos = i;
        }
      }
      const cur = openList[bestPos];
      openList[bestPos] = openList[openList.length - 1];
      openList.pop();
      inOpen[cur] = 0;

      if (cur === goalIdx) {
        found = true;
        break;
      }
      closed[cur] = 1;

      const cc = cur % gCols;
      const cr = Math.floor(cur / gCols);

      for (const [dc, dr, cost] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= gCols || nr < 0 || nr >= gRows) continue;
        const nIdx = nr * gCols + nc;
        if (closed[nIdx]) continue;
        if (nIdx !== goalIdx && !cellPassable(nc, nr)) continue;

        const tentative = gScore[cur] + cost;
        if (tentative < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          gScore[nIdx] = tentative;
          fScore[nIdx] = tentative + Math.hypot(tc - nc, tr - nr);
          if (!inOpen[nIdx]) {
            openList.push(nIdx);
            inOpen[nIdx] = 1;
          }
        }
      }
    }

    if (!found) {
      return [goal];
    }

    // Reconstruct coarse path
    const rawPts: { x: number; y: number }[] = [];
    let cur = goalIdx;
    while (cur !== -1 && cur !== startIdx) {
      const cc = cur % gCols;
      const cr = Math.floor(cur / gCols);
      rawPts.push({
        x: Math.round((cc + 0.5) * this.tileW * scale),
        y: Math.round((cr + 0.5) * this.tileH * scale),
      });
      cur = cameFrom[cur];
    }
    rawPts.reverse();
    if (rawPts.length > 0) {
      rawPts[rawPts.length - 1] = goal;
    } else {
      return [goal];
    }

    // String-pull smoothing: keep only essential turn waypoints with clear LOS
    const smoothed: { x: number; y: number }[] = [];
    let anchor = start;
    let idx = 0;
    while (idx < rawPts.length) {
      let furthest = idx;
      for (let j = rawPts.length - 1; j > idx; j -= 1) {
        if (this.hasLineOfSight(anchor.x, anchor.y, rawPts[j].x, rawPts[j].y, 16)) {
          furthest = j;
          break;
        }
      }
      const nextPt = rawPts[furthest];
      smoothed.push(nextPt);
      anchor = nextPt;
      idx = furthest + 1;
    }
    return smoothed;
  }
}
