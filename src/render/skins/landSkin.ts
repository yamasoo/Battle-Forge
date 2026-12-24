import type { FormationEntity, ImpactEffect, Projectile, TerrainPatch } from '../../types';
import type { TrailNode } from '../particles';
import { getDomainPalette } from '../theme';

export function drawLandBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  camX: number,
  camY: number,
  scale: number,
  terrain: TerrainPatch[],
): void {
  const palette = getDomainPalette('land');
  // Parchment / olive tactical terrain map
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, palette.backgroundTop);
  grad.addColorStop(0.5, palette.backgroundMid);
  grad.addColorStop(1, palette.backgroundBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Grid lines
  const gridMeters = scale < 0.35 ? 500 : 100;
  const startX = Math.floor((camX - w / (2 * scale)) / gridMeters) * gridMeters;
  const endX = camX + w / (2 * scale);
  const startY = Math.floor((camY - h / (2 * scale)) / gridMeters) * gridMeters;
  const endY = camY + h / (2 * scale);

  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = startX; gx <= endX; gx += gridMeters) {
    const sx = (gx - camX) * scale + w * 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
  }
  for (let gy = startY; gy <= endY; gy += gridMeters) {
    const sy = (gy - camY) * scale + h * 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
  }
  ctx.stroke();

  // Terrain features: hills (contour rings), forests (canopy clusters), rivers
  for (const t of terrain) {
    const sx = (t.x - camX) * scale + w * 0.5;
    const sy = (t.y - camY) * scale + h * 0.5;
    const rx = Math.max(4, t.rx * scale);
    const ry = Math.max(4, t.ry * scale);

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(t.angle ?? 0);

    if (t.kind === 'hill') {
      const rings = 3;
      const hill = palette.terrain.hill;
      for (let r = rings; r >= 1; r--) {
        const f = r / rings;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * f, ry * f, 0, 0, Math.PI * 2);
        ctx.fillStyle = hill.fill;
        ctx.fill();
        ctx.strokeStyle = hill.stroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    } else if (t.kind === 'forest') {
      const forest = palette.terrain.forest;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = forest.fill;
      ctx.fill();
      ctx.strokeStyle = forest.stroke;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Stylized tree canopy dots
      if (rx > 18) {
        ctx.fillStyle = forest.detail ?? forest.stroke;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.4;
          const distF = 0.25 + ((i * 37) % 10) * 0.065;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * rx * distF, Math.sin(a) * ry * distF, Math.max(3, rx * 0.1), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (t.kind === 'river') {
      const river = palette.terrain.river;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = river.fill;
      ctx.fill();
      ctx.strokeStyle = river.stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Terrain label
    if (rx > 28) {
      ctx.rotate(-(t.angle ?? 0));
      ctx.fillStyle = palette.terrainLabel;
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      const label = t.kind === 'hill' ? '高地' : t.kind === 'forest' ? '樹林' : t.kind === 'river' ? '河流' : '';
      if (label) ctx.fillText(label, 0, 4);
    }

    ctx.restore();
  }
}

export function drawLandTrail(
  ctx: CanvasRenderingContext2D,
  nodes: TrailNode[],
  camX: number,
  camY: number,
  w: number,
  h: number,
  scale: number,
): void {
  // Marching dust clouds
  const palette = getDomainPalette('land');
  for (const n of nodes) {
    const life = 1 - n.age / n.maxAge;
    if (life <= 0) continue;
    const sx = (n.x - camX) * scale + w * 0.5;
    const sy = (n.y - camY) * scale + h * 0.5;
    const r = Math.max(2, n.width * scale * 0.25 * (1.2 - life * 0.5));
    ctx.fillStyle = `rgba(${palette.trailRgb}, ${life * 0.22})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawLandEntity(
  ctx: CanvasRenderingContext2D,
  ent: FormationEntity,
  sx: number,
  sy: number,
  scale: number,
  isSelected: boolean,
): void {
  // In local coords: forward (+X) = depth (currentLength), lateral (+Y) = frontage (currentWidth)
  const depthPx = Math.max(8, ent.geometry.currentLength * scale);
  const frontPx = Math.max(12, ent.geometry.currentWidth * scale);
  const isDetailed = frontPx >= 26 || depthPx >= 26;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ent.transform.angle);

  const alpha = ent.alive ? 1 : Math.max(0.2, 1 - ent.sinkingProgress * 0.8);
  ctx.globalAlpha = alpha;

  const fillCol = ent.faction === 'blue' ? '#2563eb' : '#dc2626';
  const dotCol = ent.faction === 'blue' ? '#93c5fd' : '#fca5a5';
  const palette = getDomainPalette('land');
  const borderCol = ent.stance.isDisordered
    ? palette.unitOutlineWarn
    : isSelected
      ? palette.unitOutlineSelected
      : palette.unitOutline;

  // Formation bounding block
  ctx.fillStyle = ent.stance.isDisordered ? 'rgba(245, 158, 11, 0.24)' : ent.faction === 'blue' ? 'rgba(37, 99, 235, 0.26)' : 'rgba(220, 38, 38, 0.26)';
  ctx.fillRect(-depthPx * 0.5, -frontPx * 0.5, depthPx, frontPx);
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = isSelected ? 2 : 1.2;
  ctx.strokeRect(-depthPx * 0.5, -frontPx * 0.5, depthPx, frontPx);

  // Facing chevron on front edge (+X)
  ctx.fillStyle = fillCol;
  ctx.beginPath();
  ctx.moveTo(depthPx * 0.5 + 5, 0);
  ctx.lineTo(depthPx * 0.5 - 1, -4);
  ctx.lineTo(depthPx * 0.5 - 1, 4);
  ctx.closePath();
  ctx.fill();

  if (!isDetailed) {
    // NATO tactical symbol inside block
    ctx.strokeStyle = palette.unitDetail;
    ctx.lineWidth = 1.2;
    if (ent.unitClass === 'infantry') {
      ctx.beginPath();
      ctx.moveTo(-depthPx * 0.4, -frontPx * 0.4);
      ctx.lineTo(depthPx * 0.4, frontPx * 0.4);
      ctx.moveTo(-depthPx * 0.4, frontPx * 0.4);
      ctx.lineTo(depthPx * 0.4, -frontPx * 0.4);
      ctx.stroke();
    } else if (ent.unitClass === 'cavalry') {
      ctx.beginPath();
      ctx.moveTo(-depthPx * 0.4, frontPx * 0.4);
      ctx.lineTo(depthPx * 0.4, -frontPx * 0.4);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(depthPx, frontPx) * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = palette.unitDetail;
      ctx.fill();
    }
  } else {
    // Soldier dot formation matrix (pure presentation layer!)
    const aliveFrac = Math.max(0.15, ent.stats.integrity / Math.max(1, ent.stats.maxIntegrity));
    const cols = ent.unitClass === 'artillery' ? 4 : Math.max(3, Math.min(14, Math.round(frontPx / 6)));
    const rows = ent.unitClass === 'artillery' ? 1 : Math.max(2, Math.min(8, Math.round(depthPx / 6)));
    const totalDots = Math.max(2, Math.round(cols * rows * aliveFrac));
    const isSquare = ent.stance.currentId === 'square';

    ctx.fillStyle = dotCol;
    let drawn = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (isSquare && r > 0 && r < rows - 1 && c > 0 && c < cols - 1) continue;
        if (drawn >= totalDots) break;
        const dx = rows === 1 ? 0 : ((r / (rows - 1)) - 0.5) * depthPx * 0.78;
        const dy = cols === 1 ? 0 : ((c / (cols - 1)) - 0.5) * frontPx * 0.84;
        const jitter = ent.stance.isDisordered ? Math.sin(r * 7 + c * 13) * 2.5 : 0;
        ctx.beginPath();
        ctx.arc(dx + jitter, dy - jitter, ent.unitClass === 'cavalry' ? 2.1 : 1.5, 0, Math.PI * 2);
        ctx.fill();
        drawn++;
      }
    }

    // Regimental banner / flag in center
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-1.5, -1.5, 3, 3);
  }

  ctx.restore();
}

export function drawLandProjectile(
  ctx: CanvasRenderingContext2D,
  p: Projectile,
  sx: number,
  sy: number,
): void {
  const angle = Math.atan2(p.vy, p.vx);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  if (p.kind === 'artillery') {
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = 'rgba(254, 249, 195, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(2, 0);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawLandImpact(
  ctx: CanvasRenderingContext2D,
  fx: ImpactEffect,
  sx: number,
  sy: number,
  scale: number,
): void {
  const t = fx.age / fx.duration;
  const r = Math.max(4, fx.radius * scale * (0.4 + t * 0.9));
  ctx.save();
  if (fx.kind === 'volley_smoke') {
    // White musket volley smoke bank
    ctx.fillStyle = `rgba(235, 240, 245, ${(1 - t) * 0.45})`;
    ctx.beginPath();
    ctx.arc(sx + Math.cos(fx.angle) * r * 0.4, sy + Math.sin(fx.angle) * r * 0.4, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
  } else if (fx.kind === 'charge_clash') {
    ctx.strokeStyle = `rgba(250, 204, 21, ${(1 - t) * 0.9})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 0.8, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = `rgba(249, 115, 22, ${(1 - t) * 0.75})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
