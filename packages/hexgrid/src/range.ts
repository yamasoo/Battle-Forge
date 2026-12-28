import { type Hex, hexDistance, hexKey, hexNeighbors, hexesInRange, parseHexKey } from './coords.ts';
import { HexGrid, IMPASSABLE } from './map.ts';

/** Who stands on a hex, from the moving unit's point of view. */
export type Occupant = 'friend' | 'enemy' | null;

export interface MovementQuery {
  grid: HexGrid;
  origin: Hex;
  /** Movement points. */
  move: number;
  moveType: string;
  occupantAt: (h: Hex) => Occupant;
  /** Entering a hex next to an enemy ends movement there. Default true. */
  zoc?: boolean;
  /**
   * Adjust the terrain cost of a hex (e.g. a broken gate becomes passable, a burning
   * hex costs more). Receives the map's own cost; return IMPASSABLE to block.
   */
  costOverride?: (h: Hex, baseCost: number) => number;
}

export interface MovementResult {
  /** Cost to reach each reachable hex key (including ones you may only pass through). */
  costs: Map<string, number>;
  /** Hexes where the unit may end its move (origin included). */
  destinations: Hex[];
  /** Cheapest path from origin to `to` (both ends included), or null if not a destination. */
  pathTo(to: Hex): Hex[] | null;
}

/**
 * Dijkstra over terrain costs. Friends can be passed through but not stopped on,
 * enemies block, and with ZOC on a hex adjacent to an enemy can be entered but not left.
 */
export function movementRange(q: MovementQuery): MovementResult {
  const zoc = q.zoc ?? true;
  const originKey = hexKey(q.origin);
  const costs = new Map<string, number>([[originKey, 0]]);
  const prev = new Map<string, string>();
  const frontier: Array<{ key: string; cost: number }> = [{ key: originKey, cost: 0 }];

  const adjacentToEnemy = (h: Hex) => hexNeighbors(h).some((n) => q.grid.inBounds(n) && q.occupantAt(n) === 'enemy');

  while (frontier.length) {
    // Small maps (<= ~1,200 cells): a sorted array is plenty fast and keeps order deterministic.
    frontier.sort((a, b) => a.cost - b.cost || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const cur = frontier.shift()!;
    if (cur.cost > (costs.get(cur.key) ?? Infinity)) continue;
    const here = parseHexKey(cur.key);
    if (zoc && cur.key !== originKey && adjacentToEnemy(here)) continue; // stopped by ZOC
    for (const n of hexNeighbors(here)) {
      if (!q.grid.inBounds(n)) continue;
      if (q.occupantAt(n) === 'enemy') continue;
      const base = q.grid.moveCost(n, q.moveType);
      const step = q.costOverride ? q.costOverride(n, base) : base;
      if (step >= IMPASSABLE) continue;
      const total = cur.cost + step;
      if (total > q.move) continue;
      const nk = hexKey(n);
      if (total < (costs.get(nk) ?? Infinity)) {
        costs.set(nk, total);
        prev.set(nk, cur.key);
        frontier.push({ key: nk, cost: total });
      }
    }
  }

  const destinations: Hex[] = [];
  for (const k of costs.keys()) {
    const h = parseHexKey(k);
    if (k === originKey || q.occupantAt(h) !== 'friend') destinations.push(h);
  }
  const destKeys = new Set(destinations.map(hexKey));

  return {
    costs,
    destinations,
    pathTo(to: Hex) {
      const tk = hexKey(to);
      if (!destKeys.has(tk)) return null;
      const path: Hex[] = [];
      let k: string | undefined = tk;
      while (k !== undefined) {
        path.push(parseHexKey(k));
        k = prev.get(k);
      }
      return path.reverse();
    },
  };
}

/** Hexes at distance [minRange, maxRange] from any of `from`, inside the map. */
export function attackRange(grid: HexGrid, from: Hex[], minRange: number, maxRange: number): Hex[] {
  const seen = new Set<string>();
  const out: Hex[] = [];
  for (const f of from) {
    for (const h of hexesInRange(f, maxRange)) {
      const d = hexDistance(f, h);
      if (d < minRange || !grid.inBounds(h)) continue;
      const k = hexKey(h);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(h);
      }
    }
  }
  return out;
}

export interface ThreatUnit {
  pos: Hex;
  move: number;
  moveType: string;
  minRange: number;
  maxRange: number;
}

/**
 * Every hex the given units could attack next turn ("danger zone").
 * `occupantFor(unit)` answers occupancy from that unit's side.
 */
export function threatRange<T extends ThreatUnit>(
  grid: HexGrid,
  units: readonly T[],
  occupantFor: (u: T) => (h: Hex) => Occupant,
  zoc = true,
): Set<string> {
  const out = new Set<string>();
  for (const u of units) {
    const mv = movementRange({ grid, origin: u.pos, move: u.move, moveType: u.moveType, occupantAt: occupantFor(u), zoc });
    for (const h of attackRange(grid, mv.destinations, u.minRange, u.maxRange)) out.add(hexKey(h));
  }
  return out;
}
