/**
 * Generic node-graph & strategic-to-tactical entry mapping primitives.
 *
 * Designed to be domain-agnostic so both the LOGH3 sub-engine and future
 * Battle-Forge strategic campaign modes (naval / land / space) can share
 * the exact same topology, pathfinding, and tactical entry-point contracts.
 */

export interface StrategicNode {
  id: number;
  name: string;
  owner?: number;
  x?: number;
  y?: number;
  tags?: string[];
}

export interface TacticalEntryPoint {
  fromNodeId: number;
  col?: number;
  row?: number;
  x: number;
  y: number;
}

export interface StrategicGraph {
  nodes: StrategicNode[];
  /** Undirected or directed adjacency list indexed by node id. */
  adjacency: number[][];
  /**
   * Optional midpoint matrix (Floyd-Warshall style):
   * midpoint[i][j] === 255 means direct edge (or unreachable if not adjacent);
   * otherwise path(i, j) = path(i, m) + path(m, j).
   */
  midpoint?: number[][];
  /** Tactical entry points keyed by target node id. */
  entryPoints?: Record<number, TacticalEntryPoint[]>;
}

/** Count unique undirected edges in an adjacency list. */
export function countUndirectedEdges(adjacency: readonly (readonly number[])[]): number {
  const seen = new Set<string>();
  for (let u = 0; u < adjacency.length; u += 1) {
    for (const v of adjacency[u] ?? []) {
      const a = Math.min(u, v);
      const b = Math.max(u, v);
      if (a !== b) seen.add(`${a}:${b}`);
    }
  }
  return seen.size;
}

/** Check whether two nodes are directly connected. */
export function areNodesAdjacent(graph: StrategicGraph, a: number, b: number): boolean {
  const list = graph.adjacency[a];
  return Array.isArray(list) && list.includes(b);
}

/**
 * Compute shortest hop path from `start` to `goal` using BFS.
 * Returns `[start, ..., goal]` or `[]` if unreachable.
 */
export function findShortestNodePath(
  graph: StrategicGraph,
  start: number,
  goal: number,
  isPassable?: (nodeId: number) => boolean,
): number[] {
  if (start === goal) return [start];
  const n = graph.adjacency.length;
  if (start < 0 || start >= n || goal < 0 || goal >= n) return [];

  const prev = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);
  const queue: number[] = [start];
  visited[start] = 1;

  for (let head = 0; head < queue.length; head += 1) {
    const cur = queue[head];
    for (const next of graph.adjacency[cur] ?? []) {
      if (next < 0 || next >= n || visited[next]) continue;
      if (next !== goal && isPassable && !isPassable(next)) continue;
      visited[next] = 1;
      prev[next] = cur;
      if (next === goal) {
        const path: number[] = [];
        for (let at = goal; at !== -1; at = prev[at]) path.push(at);
        path.reverse();
        return path;
      }
      queue.push(next);
    }
  }
  return [];
}

/**
 * Look up the tactical map spawn coordinates when entering `targetNodeId`
 * from `fromNodeId` (falls back to self-entry `fromNodeId === targetNodeId`
 * or the first defined entry point).
 */
export function resolveTacticalEntryPoint(
  graph: StrategicGraph,
  targetNodeId: number,
  fromNodeId: number,
): TacticalEntryPoint | null {
  const list = graph.entryPoints?.[targetNodeId];
  if (!list || list.length === 0) return null;
  return (
    list.find((e) => e.fromNodeId === fromNodeId) ??
    list.find((e) => e.fromNodeId === targetNodeId) ??
    list[0]
  );
}
