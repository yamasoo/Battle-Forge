import type { BattleSimulation } from '../engine/simulation';
import type { TacticalCamera } from './camera';
import { getDomainPalette } from './theme';
import { collectMinimapEnemyBlips } from './fogView';

export const MINIMAP_SIZE = 160;
export const MINIMAP_SIZE_COMPACT = 112;
export const MINIMAP_MARGIN = 12;

const MINIMAP_TOP_GAP = 8;

export interface MinimapViewport {
  width: number;
  height: number;
  insetTop: number;
  insetBottom: number;
}

export interface MinimapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MinimapPoint {
  x: number;
  y: number;
}

interface MinimapObjective {
  kind: string;
  x?: number;
  y?: number;
  radius?: number;
}

interface MinimapScenario {
  objectives?: readonly MinimapObjective[];
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Bottom-right minimap rectangle, anchored above the command dock. */
export function minimapRect(viewport: MinimapViewport): MinimapRect {
  const width = Math.max(0, finiteOr(viewport.width, 0));
  const height = Math.max(0, finiteOr(viewport.height, 0));
  const insetTop = Math.max(0, finiteOr(viewport.insetTop, 0));
  const insetBottom = Math.max(0, finiteOr(viewport.insetBottom, 0));
  // Phones: a 160px map covers a third of the screen, so shrink it.
  const size = width > 0 && width < 520 ? MINIMAP_SIZE_COMPACT : MINIMAP_SIZE;
  const x = Math.max(0, width - MINIMAP_MARGIN - size);
  const y = Math.max(insetTop + MINIMAP_TOP_GAP, height - insetBottom - MINIMAP_MARGIN - size);
  return { x, y, width: size, height: size };
}

/** Linear world -> minimap mapping. Degenerate world sizes map to the rect centre. */
export function worldToMinimap(
  wx: number,
  wy: number,
  rect: MinimapRect,
  worldWidth: number,
  worldHeight: number,
): MinimapPoint {
  const ww = finiteOr(worldWidth, 0);
  const wh = finiteOr(worldHeight, 0);
  const tx = ww > 0 ? finiteOr(wx, 0) / ww : 0.5;
  const ty = wh > 0 ? finiteOr(wy, 0) / wh : 0.5;
  return {
    x: finiteOr(rect.x, 0) + tx * finiteOr(rect.width, 0),
    y: finiteOr(rect.y, 0) + ty * finiteOr(rect.height, 0),
  };
}

/** Inverse of worldToMinimap. */
export function minimapToWorld(
  mx: number,
  my: number,
  rect: MinimapRect,
  worldWidth: number,
  worldHeight: number,
): MinimapPoint {
  const ww = Math.max(0, finiteOr(worldWidth, 0));
  const wh = Math.max(0, finiteOr(worldHeight, 0));
  const rectX = finiteOr(rect.x, 0);
  const rectY = finiteOr(rect.y, 0);
  const rectW = finiteOr(rect.width, 0);
  const rectH = finiteOr(rect.height, 0);
  const tx = rectW !== 0 ? (finiteOr(mx, 0) - rectX) / rectW : 0.5;
  const ty = rectH !== 0 ? (finiteOr(my, 0) - rectY) / rectH : 0.5;
  return { x: tx * ww, y: ty * wh };
}

function holdPointObjectives(sim: BattleSimulation): readonly MinimapObjective[] {
  const scenario = sim.scenario as unknown as MinimapScenario;
  return Array.isArray(scenario.objectives) ? scenario.objectives : [];
}

/** Draw the minimap: terrain, alive units, hold points, and the camera viewport. */
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  sim: BattleSimulation,
  camera: TacticalCamera,
  selectedId: string | null,
): void {
  const viewport = camera.getViewport();
  if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height)) return;
  if (viewport.width <= 0 || viewport.height <= 0) return;

  const rect = minimapRect(viewport);
  const rules = sim.pack.rules;
  const worldWidth = Math.max(0, finiteOr(rules.worldWidth, 0));
  const worldHeight = Math.max(0, finiteOr(rules.worldHeight, 0));
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const palette = getDomainPalette(rules.domain);

  ctx.save();
  ctx.fillStyle = palette.minimapBackground;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();

  for (const patch of sim.scenario.terrain ?? []) {
    const center = worldToMinimap(patch.x, patch.y, rect, worldWidth, worldHeight);
    const rx = worldWidth > 0 ? (patch.rx / worldWidth) * rect.width : 0;
    const ry = worldHeight > 0 ? (patch.ry / worldHeight) * rect.height : 0;
    if (!(rx > 0) || !(ry > 0)) continue;
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, Math.max(1, rx), Math.max(1, ry), patch.angle ?? 0, 0, Math.PI * 2);
    ctx.fillStyle = palette.minimapTerrain[patch.kind] ?? palette.minimapTerrain.open;
    ctx.fill();
  }

  for (const objective of holdPointObjectives(sim)) {
    if (objective.kind !== 'hold_point') continue;
    const ox = objective.x;
    const oy = objective.y;
    if (typeof ox !== 'number' || typeof oy !== 'number') continue;
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) continue;
    const center = worldToMinimap(ox, oy, rect, worldWidth, worldHeight);
    const radius = typeof objective.radius === 'number' && Number.isFinite(objective.radius) ? objective.radius : 0;
    const rPx = Math.max(2, worldWidth > 0 ? (radius / worldWidth) * rect.width : 0);
    ctx.beginPath();
    ctx.arc(center.x, center.y, rPx, 0, Math.PI * 2);
    ctx.fillStyle = palette.minimapObjectiveFill;
    ctx.fill();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = palette.minimapObjectiveStroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const ent of sim.entities) {
    if (!ent.alive || ent.faction !== 'blue') continue;
    const p = worldToMinimap(ent.transform.x, ent.transform.y, rect, worldWidth, worldHeight);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    if (ent.id === selectedId) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = palette.minimapSelected;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // Enemy blips: solid at live positions when spotted, hollow at the last-known position otherwise.
  const enemyBlips = collectMinimapEnemyBlips(
    sim.entities,
    (id) => sim.isEnemySpotted(id),
    (id) => sim.getLastKnownEnemy(id),
  );
  for (const blip of enemyBlips) {
    const p = worldToMinimap(blip.x, blip.y, rect, worldWidth, worldHeight);
    if (blip.kind === 'lastKnown') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = palette.offscreenArrow;
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = palette.offscreenText;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      continue;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#f87171';
    ctx.fill();
    if (blip.id === selectedId) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = palette.minimapSelected;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  const viewMeters = camera.viewMetersWidth;
  if (Number.isFinite(viewMeters) && viewMeters > 0) {
    const halfW = viewMeters * 0.5;
    const aspect = viewport.width > 0 ? viewport.height / viewport.width : 1;
    const halfH = halfW * aspect;
    const tl = worldToMinimap(camera.x - halfW, camera.y - halfH, rect, worldWidth, worldHeight);
    const br = worldToMinimap(camera.x + halfW, camera.y + halfH, rect, worldWidth, worldHeight);
    const x1 = clamp(tl.x, rect.x, right);
    const y1 = clamp(tl.y, rect.y, bottom);
    const x2 = clamp(br.x, rect.x, right);
    const y2 = clamp(br.y, rect.y, bottom);
    if (x2 > x1 && y2 > y1) {
      ctx.fillStyle = palette.minimapViewportFill;
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeStyle = palette.minimapViewportStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    }
  }

  ctx.restore();

  ctx.strokeStyle = palette.minimapBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
  ctx.restore();
}
