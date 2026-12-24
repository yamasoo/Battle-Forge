import type { FormationEntity, ImpactEffect, Projectile, TerrainPatch } from '../../types';
import type { TrailNode } from '../particles';
import { getDomainPalette } from '../theme';

export function drawSpaceBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  camX: number,
  camY: number,
  scale: number,
  terrain: TerrainPatch[],
): void {
  const palette = getDomainPalette('space');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, palette.backgroundTop);
  grad.addColorStop(0.5, palette.backgroundMid);
  grad.addColorStop(1, palette.backgroundBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Parallax starfield
  ctx.fillStyle = palette.starfield;
  for (let i = 0; i < 70; i++) {
    const sx = (((i * 997 - camX * 0.02) % w) + w) % w;
    const sy = (((i * 613 - camY * 0.02) % h) + h) % h;
    ctx.fillRect(sx, sy, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
  }

  for (const t of terrain) {
    const sx = (t.x - camX) * scale + w * 0.5;
    const sy = (t.y - camY) * scale + h * 0.5;
    const rx = Math.max(6, t.rx * scale);
    const ry = Math.max(6, t.ry * scale);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(t.angle ?? 0);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    if (t.kind === 'nebula') {
      ctx.fillStyle = palette.terrain.nebula.fill;
      ctx.fill();
    } else {
      ctx.fillStyle = palette.terrain.asteroid.fill;
      ctx.strokeStyle = palette.terrain.asteroid.stroke;
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function drawSpaceTrail(
  ctx: CanvasRenderingContext2D,
  nodes: TrailNode[],
  faction: FormationEntity['faction'],
  camX: number,
  camY: number,
  w: number,
  h: number,
  scale: number,
): void {
  if (nodes.length < 2) return;
  const col = faction === 'blue' ? '56, 189, 248' : '244, 63, 94';
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    const life = 1 - b.age / b.maxAge;
    if (life <= 0) continue;
    ctx.strokeStyle = `rgba(${col}, ${life * 0.45})`;
    ctx.lineWidth = Math.max(1.2, b.width * scale * 0.25);
    ctx.beginPath();
    ctx.moveTo((a.x - camX) * scale + w * 0.5, (a.y - camY) * scale + h * 0.5);
    ctx.lineTo((b.x - camX) * scale + w * 0.5, (b.y - camY) * scale + h * 0.5);
    ctx.stroke();
  }
}

export function drawSpaceEntity(
  ctx: CanvasRenderingContext2D,
  ent: FormationEntity,
  sx: number,
  sy: number,
  scale: number,
  isSelected: boolean,
): void {
  const lenPx = Math.max(11, ent.geometry.currentLength * scale);
  const widPx = Math.max(6, ent.geometry.currentWidth * scale);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ent.transform.angle);
  ctx.globalAlpha = ent.alive ? 1 : Math.max(0.15, 1 - ent.sinkingProgress * 0.85);

  const palette = getDomainPalette('space');
  // Energy shield aura proportional to cohesion
  const shieldRatio = ent.stats.cohesion / Math.max(1, ent.stats.maxCohesion);
  if (ent.alive && shieldRatio > 0.1) {
    ctx.strokeStyle = ent.faction === 'blue' ? `rgba(56, 189, 248, ${0.25 + shieldRatio * 0.4})` : `rgba(251, 113, 133, ${0.25 + shieldRatio * 0.4})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, lenPx * 0.65, widPx * 0.85, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Sleek starship hull
  ctx.beginPath();
  ctx.moveTo(lenPx * 0.55, 0);
  ctx.lineTo(-lenPx * 0.35, widPx * 0.5);
  ctx.lineTo(-lenPx * 0.5, widPx * 0.2);
  ctx.lineTo(-lenPx * 0.5, -widPx * 0.2);
  ctx.lineTo(-lenPx * 0.35, -widPx * 0.5);
  ctx.closePath();
  ctx.fillStyle = ent.faction === 'blue' ? '#38bdf8' : '#f43f5e';
  ctx.fill();
  ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : palette.unitOutline;
  ctx.lineWidth = isSelected ? 2 : 1;
  ctx.stroke();

  ctx.restore();
}

export function drawSpaceProjectile(
  ctx: CanvasRenderingContext2D,
  p: Projectile,
  sx: number,
  sy: number,
): void {
  const angle = Math.atan2(p.vy, p.vx);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  ctx.strokeStyle = p.kind === 'torpedo' ? '#c084fc' : p.faction === 'blue' ? '#7dd3fc' : '#fda4af';
  ctx.lineWidth = p.kind === 'torpedo' ? 3 : 2;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(4, 0);
  ctx.stroke();
  ctx.restore();
}

export function drawSpaceImpact(
  ctx: CanvasRenderingContext2D,
  fx: ImpactEffect,
  sx: number,
  sy: number,
  scale: number,
): void {
  const t = fx.age / fx.duration;
  const r = Math.max(5, fx.radius * scale * (0.4 + t));
  ctx.save();
  ctx.strokeStyle = fx.kind === 'shield_hit' ? `rgba(56, 189, 248, ${1 - t})` : `rgba(251, 146, 60, ${1 - t})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
