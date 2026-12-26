import type { FactionUiPalette } from './factionPalette';
import type { StrategicFleetUnit } from '../strategy/campaign';
import type { StrategicGraph } from '../strategy/graph';

export interface StrategicMapRenderOptions {
  palette: FactionUiPalette;
  viewerFaction: number;
  selectedRegionId: number | null;
  selectedFleetId: string | null;
  /** Optional normalized (0..1) coordinates per node id. */
  nodeCoords?: Record<number, { x: number; y: number }>;
  /** Optional special node tags (e.g. capital, fortress, corridor). */
  specialNodes?: Record<number, 'capital' | 'fortress' | 'corridor'>;
  fleets: readonly StrategicFleetUnit[];
  /** Optional custom deep-space / map backdrop image rendered in cover mode. */
  backgroundImage?: HTMLImageElement | null;
}

export function resolveNodeScreenPos(
  nodeId: number,
  totalNodes: number,
  viewW: number,
  viewH: number,
  nodeCoords?: Record<number, { x: number; y: number }>,
): { x: number; y: number } {
  const padX = 48;
  const padY = 42;
  const usableW = Math.max(100, viewW - padX * 2);
  const usableH = Math.max(100, viewH - padY * 2);

  const explicit = nodeCoords?.[nodeId];
  if (explicit) {
    return {
      x: padX + explicit.x * usableW,
      y: padY + explicit.y * usableH,
    };
  }
  const cols = Math.max(1, Math.ceil(Math.sqrt(totalNodes)));
  const rows = Math.max(1, Math.ceil(totalNodes / cols));
  const c = nodeId % cols;
  const r = Math.floor(nodeId / cols);
  return {
    x: padX + ((c + 0.5) / cols) * usableW,
    y: padY + ((r + 0.5) / rows) * usableH,
  };
}

/** Hit-test which strategic node is closest to screen coordinates `(sx, sy)`. */
export function pickStrategicNodeAt(
  graph: StrategicGraph,
  sx: number,
  sy: number,
  viewW: number,
  viewH: number,
  nodeCoords?: Record<number, { x: number; y: number }>,
  hitRadius = 22,
): number | null {
  let bestId: number | null = null;
  let bestDist = hitRadius;
  const total = graph.nodes.length;
  for (const node of graph.nodes) {
    const p = resolveNodeScreenPos(node.id, total, viewW, viewH, nodeCoords);
    const d = Math.hypot(p.x - sx, p.y - sy);
    if (d <= bestDist) {
      bestDist = d;
      bestId = node.id;
    }
  }
  return bestId;
}

/** Render a domain-agnostic strategic node-graph map on Canvas 2D. */
export function renderStrategicMap(
  ctx: CanvasRenderingContext2D,
  graph: StrategicGraph,
  viewW: number,
  viewH: number,
  opts: StrategicMapRenderOptions,
): void {
  const { palette, viewerFaction, selectedRegionId, selectedFleetId, nodeCoords, specialNodes, fleets } = opts;
  const total = graph.nodes.length;

  // 1. Background & subtle starfield grid
  ctx.fillStyle = palette.mapVoid;
  ctx.fillRect(0, 0, viewW, viewH);

  const bgImg = opts.backgroundImage;
  if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
    const imgAspect = bgImg.naturalWidth / Math.max(1, bgImg.naturalHeight);
    const viewAspect = viewW / Math.max(1, viewH);
    let dw = viewW;
    let dh = viewH;
    if (imgAspect > viewAspect) {
      dh = viewH;
      dw = viewH * imgAspect;
    } else {
      dw = viewW;
      dh = viewW / imgAspect;
    }
    ctx.save();
    ctx.drawImage(bgImg, (viewW - dw) / 2, (viewH - dh) / 2, dw, dh);
    ctx.fillStyle = 'rgba(6, 12, 24, 0.36)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.restore();
  }

  ctx.strokeStyle = palette.mapGrid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x < viewW; x += 80) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, viewH);
  }
  for (let y = 0; y < viewH; y += 80) {
    ctx.moveTo(0, y);
    ctx.lineTo(viewW, y);
  }
  ctx.stroke();

  // 2. Corridor edges (deduplicated undirected)
  ctx.strokeStyle = palette.mapBorder;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let u = 0; u < graph.adjacency.length; u += 1) {
    const pu = resolveNodeScreenPos(u, total, viewW, viewH, nodeCoords);
    for (const v of graph.adjacency[u] ?? []) {
      if (v <= u) continue;
      const pv = resolveNodeScreenPos(v, total, viewW, viewH, nodeCoords);
      ctx.moveTo(pu.x, pu.y);
      ctx.lineTo(pv.x, pv.y);
    }
  }
  ctx.stroke();

  // 3. Fleet movement arrows
  for (const fleet of fleets) {
    if (!fleet.alive || fleet.destinationRegionId === null) continue;
    const from = resolveNodeScreenPos(fleet.regionId, total, viewW, viewH, nodeCoords);
    const to = resolveNodeScreenPos(fleet.destinationRegionId, total, viewW, viewH, nodeCoords);
    ctx.save();
    ctx.strokeStyle = fleet.id === selectedFleetId ? palette.selected : palette.mapRoute;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = fleet.id === selectedFleetId ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  // 4. Region nodes
  for (const node of graph.nodes) {
    const p = resolveNodeScreenPos(node.id, total, viewW, viewH, nodeCoords);
    const special = specialNodes?.[node.id];
    const radius = special === 'capital' ? 14 : special ? 12 : 9;

    const ownerColor =
      node.owner === 0
        ? '#4ea8ff'
        : node.owner === 1
          ? '#ff7a59'
          : '#8a96a8';

    if (node.id === selectedRegionId) {
      ctx.strokeStyle = palette.selected;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = ownerColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = special ? palette.ink : palette.surfaceDark;
    ctx.lineWidth = special ? 2 : 1.2;
    ctx.stroke();

    // Node label
    ctx.fillStyle = palette.ink;
    ctx.font = special ? 'bold 11px sans-serif' : '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(node.name, p.x, p.y + radius + 13);
  }

  // 5. Fleet badges above nodes
  const countByRegion = new Map<number, StrategicFleetUnit[]>();
  for (const f of fleets) {
    if (!f.alive) continue;
    const list = countByRegion.get(f.regionId) ?? [];
    list.push(f);
    countByRegion.set(f.regionId, list);
  }

  for (const [regionId, list] of countByRegion.entries()) {
    const p = resolveNodeScreenPos(regionId, total, viewW, viewH, nodeCoords);
    list.forEach((f, idx) => {
      const bx = p.x + (idx - (list.length - 1) / 2) * 16;
      const by = p.y - 18;
      const isFriendly = f.faction === viewerFaction;
      ctx.fillStyle = f.id === selectedFleetId ? palette.selected : isFriendly ? palette.friendlyColor : palette.enemyColor;
      ctx.beginPath();
      ctx.moveTo(bx, by - 5);
      ctx.lineTo(bx + 6, by + 4);
      ctx.lineTo(bx - 6, by + 4);
      ctx.closePath();
      ctx.fill();
    });
  }
}
