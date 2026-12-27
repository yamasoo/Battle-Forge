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
  /** Optional resolver returning a planet/fortress sprite for each region node. */
  getNodeSprite?: (node: {
    id: number;
    name: string;
    owner: number;
    special?: 'capital' | 'fortress' | 'corridor';
  }) => HTMLImageElement | null;
  /** Optional resolver returning a flagship sprite for each strategic fleet. */
  getFleetSprite?: (fleet: StrategicFleetUnit) => HTMLImageElement | null;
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

  // 2. Corridor edges (deduplicated undirected, faction-tinted glow)
  for (let u = 0; u < graph.adjacency.length; u += 1) {
    const pu = resolveNodeScreenPos(u, total, viewW, viewH, nodeCoords);
    const ownerU = graph.nodes[u]?.owner ?? 2;
    for (const v of graph.adjacency[u] ?? []) {
      if (v <= u) continue;
      const pv = resolveNodeScreenPos(v, total, viewW, viewH, nodeCoords);
      const ownerV = graph.nodes[v]?.owner ?? 2;
      const isFrontline = ownerU !== ownerV && ownerU !== 2 && ownerV !== 2;
      ctx.save();
      ctx.strokeStyle = isFrontline
        ? 'rgba(255, 198, 92, 0.65)'
        : ownerU === 0 && ownerV === 0
          ? 'rgba(94, 178, 255, 0.42)'
          : ownerU === 1 && ownerV === 1
            ? 'rgba(255, 138, 102, 0.42)'
            : 'rgba(155, 185, 224, 0.34)';
      ctx.lineWidth = isFrontline ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(pu.x, pu.y);
      ctx.lineTo(pv.x, pv.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3. Fleet movement arrows with directional arrowheads
  for (const fleet of fleets) {
    if (!fleet.alive || fleet.destinationRegionId === null) continue;
    const from = resolveNodeScreenPos(fleet.regionId, total, viewW, viewH, nodeCoords);
    const to = resolveNodeScreenPos(fleet.destinationRegionId, total, viewW, viewH, nodeCoords);
    const isSel = fleet.id === selectedFleetId;
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.save();
    ctx.strokeStyle = isSel ? '#ffd166' : fleet.faction === 0 ? '#7cc4ff' : '#ff9a76';
    ctx.setLineDash([7, 4]);
    ctx.lineWidth = isSel ? 3 : 1.8;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    // Arrowhead near target
    ctx.setLineDash([]);
    const tipX = to.x - Math.cos(angle) * 20;
    const tipY = to.y - Math.sin(angle) * 20;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - Math.cos(angle - 0.45) * 10, tipY - Math.sin(angle - 0.45) * 10);
    ctx.lineTo(tipX - Math.cos(angle + 0.45) * 10, tipY - Math.sin(angle + 0.45) * 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 4. Region nodes (planet/fortress sprites with faction glow & readable pills)
  for (const node of graph.nodes) {
    const p = resolveNodeScreenPos(node.id, total, viewW, viewH, nodeCoords);
    const special = specialNodes?.[node.id];
    const radius = special === 'fortress' ? 20 : special === 'capital' ? 18 : special ? 15 : 13;

    const ownerColor =
      node.owner === 0
        ? '#4ea8ff'
        : node.owner === 1
          ? '#ff7a59'
          : '#98a6ba';

    // Subtle faction aura behind node (guarded for headless test mock contexts)
    if (typeof ctx.createRadialGradient === 'function') {
      const aura = ctx.createRadialGradient(p.x, p.y, radius * 0.3, p.x, p.y, radius * 1.9);
      aura.addColorStop(0, node.owner === 0 ? 'rgba(78,168,255,0.42)' : node.owner === 1 ? 'rgba(255,122,89,0.42)' : 'rgba(152,166,186,0.28)');
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 1.9, 0, Math.PI * 2);
      ctx.fill();
    }

    if (node.id === selectedRegionId) {
      ctx.save();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const sprite = opts.getNodeSprite?.({
      id: node.id,
      name: node.name,
      owner: node.owner ?? 2,
      special,
    });
    if (sprite && sprite.complete && sprite.naturalWidth > 0) {
      const drawSize = radius * 2.15;
      ctx.drawImage(sprite, p.x - drawSize / 2, p.y - drawSize / 2, drawSize, drawSize);
      if (special === 'capital') {
        ctx.strokeStyle = '#f5d78e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius + 2, 0, Math.PI * 2);
        ctx.stroke();
      } else if (special === 'fortress') {
        ctx.save();
        ctx.strokeStyle = '#ff9f68';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.fillStyle = ownerColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = special ? '#f5d78e' : palette.surfaceDark;
      ctx.lineWidth = special ? 2 : 1.2;
      ctx.stroke();
    }

    // Node label pill for high contrast over galaxy backdrop
    const tagPrefix = special === 'capital' ? '★' : special === 'fortress' ? '◆' : '';
    const labelText = `${tagPrefix}${node.name}`;
    ctx.font = special ? 'bold 11px sans-serif' : '10.5px sans-serif';
    const textW =
      typeof ctx.measureText === 'function' ? ctx.measureText(labelText).width : labelText.length * 10;
    const pillW = textW + 10;
    const pillH = 15;
    const pillY = p.y + radius + 5;
    ctx.fillStyle = node.id === selectedRegionId ? 'rgba(34, 54, 92, 0.92)' : 'rgba(8, 14, 28, 0.78)';
    ctx.fillRect(p.x - pillW / 2, pillY, pillW, pillH);
    ctx.strokeStyle = node.id === selectedRegionId ? '#ffd166' : 'rgba(120, 160, 210, 0.32)';
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x - pillW / 2, pillY, pillW, pillH);
    ctx.fillStyle = special === 'capital' ? '#ffe599' : '#eef4ff';
    ctx.textAlign = 'center';
    ctx.fillText(labelText, p.x, pillY + 11);
  }

  // 5. Fleet badges above nodes (flagship sprite or vector triangle)
  const countByRegion = new Map<number, StrategicFleetUnit[]>();
  for (const f of fleets) {
    if (!f.alive) continue;
    const list = countByRegion.get(f.regionId) ?? [];
    list.push(f);
    countByRegion.set(f.regionId, list);
  }

  for (const [regionId, list] of countByRegion.entries()) {
    const p = resolveNodeScreenPos(regionId, total, viewW, viewH, nodeCoords);
    const special = specialNodes?.[regionId];
    const baseRadius = special === 'fortress' ? 20 : special === 'capital' ? 18 : 13;
    list.forEach((f, idx) => {
      const bx = p.x + (idx - (list.length - 1) / 2) * 22;
      const by = p.y - baseRadius - 12;
      const isFriendly = f.faction === viewerFaction;
      const isSelected = f.id === selectedFleetId;
      const fleetSprite = opts.getFleetSprite?.(f);

      if (isSelected) {
        ctx.save();
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, 13, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (fleetSprite && fleetSprite.complete && fleetSprite.naturalWidth > 0) {
        ctx.save();
        ctx.translate(bx, by);
        if (f.faction === 1) ctx.scale(-1, 1);
        ctx.drawImage(fleetSprite, -12, -12, 24, 24);
        ctx.restore();
      } else {
        ctx.fillStyle = isSelected ? palette.selected : isFriendly ? palette.friendlyColor : palette.enemyColor;
        ctx.beginPath();
        ctx.moveTo(bx, by - 6);
        ctx.lineTo(bx + 7, by + 5);
        ctx.lineTo(bx - 7, by + 5);
        ctx.closePath();
        ctx.fill();
      }
    });
  }
}
