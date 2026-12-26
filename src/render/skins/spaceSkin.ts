import type { FormationEntity, ImpactEffect, Projectile, TerrainPatch } from '../../types';
import type { TrailNode } from '../particles';
import { getDomainPalette } from '../theme';
import { fleetSlots, visibleShipCount, type FleetSlot } from './fleetLayout';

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

  // Deep-space nebula bands (subtle galactic star-chart glow)
  const nebulae = [
    { x: w * 0.24, y: h * 0.3, r: Math.max(w, h) * 0.38, col: 'rgba(56, 189, 248, 0.08)' },
    { x: w * 0.74, y: h * 0.66, r: Math.max(w, h) * 0.42, col: 'rgba(139, 92, 246, 0.09)' },
    { x: w * 0.52, y: h * 0.48, r: Math.max(w, h) * 0.32, col: 'rgba(30, 64, 175, 0.07)' },
  ];
  for (const n of nebulae) {
    const ox = (((n.x - camX * 0.006) % (w * 1.4)) + w * 1.4) % (w * 1.4) - w * 0.2;
    const oy = (((n.y - camY * 0.006) % (h * 1.4)) + h * 1.4) % (h * 1.4) - h * 0.2;
    const rg = ctx.createRadialGradient(ox, oy, 10, ox, oy, n.r);
    rg.addColorStop(0, n.col);
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  }

  // Subtle tactical star-chart grid
  const gridStepWorld = 600;
  const gridStepPx = gridStepWorld * scale;
  if (gridStepPx >= 28) {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const startX = Math.floor((camX - w / (2 * scale)) / gridStepWorld) * gridStepWorld;
    const endX = camX + w / (2 * scale);
    for (let gx = startX; gx <= endX; gx += gridStepWorld) {
      const sx = (gx - camX) * scale + w * 0.5;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    const startY = Math.floor((camY - h / (2 * scale)) / gridStepWorld) * gridStepWorld;
    const endY = camY + h / (2 * scale);
    for (let gy = startY; gy <= endY; gy += gridStepWorld) {
      const sy = (gy - camY) * scale + h * 0.5;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Multi-layer parallax starfield (distant dust, mid stars, bright navigational stars)
  for (let i = 0; i < 160; i++) {
    const layer = i % 3;
    const parallax = layer === 0 ? 0.012 : layer === 1 ? 0.025 : 0.045;
    const sx = (((i * 997 + layer * 211 - camX * parallax) % w) + w) % w;
    const sy = (((i * 613 + layer * 389 - camY * parallax) % h) + h) % h;
    if (layer === 2 && i % 9 === 0) {
      ctx.fillStyle = i % 18 === 0 ? 'rgba(186, 230, 253, 0.85)' : 'rgba(254, 240, 138, 0.78)';
      ctx.fillRect(sx - 1, sy - 1, 2.5, 2.5);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.28)';
      ctx.fillRect(sx - 4, sy, 8.5, 0.8);
      ctx.fillRect(sx, sy - 4, 0.8, 8.5);
    } else {
      ctx.fillStyle = layer === 0 ? 'rgba(148, 163, 184, 0.42)' : palette.starfield;
      const sz = layer === 0 ? 1 : layer === 1 ? 1.5 : 2;
      ctx.fillRect(sx, sy, sz, sz);
    }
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
    if (t.kind === 'nebula' || t.kind === 'forest') {
      ctx.fillStyle = palette.terrain.nebula.fill;
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();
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

  const clsTag = `${ent.unitClass} ${ent.classLabel}`.toLowerCase();
  const isCarrier = /carrier|航母|空母/.test(clsTag);
  const isHeavy = /dreadnought|heavy|旗艦|主力|重砲|要塞/.test(clsTag);
  const isRail = /rail|狙擊|軌道/.test(clsTag);
  const isFast = /lancer|fast|frigate|突擊|高速|強襲|槍騎/.test(clsTag);
  const mainFill = ent.faction === 'blue' ? '#38bdf8' : '#f43f5e';
  const trimFill = ent.faction === 'blue' ? '#bae6fd' : '#fecdd3';

  if (isCarrier) {
    // Twin-hull space carrier with glowing launch deck
    ctx.fillStyle = mainFill;
    ctx.fillRect(-lenPx * 0.45, -widPx * 0.52, lenPx * 0.9, widPx * 0.32);
    ctx.fillRect(-lenPx * 0.45, widPx * 0.2, lenPx * 0.9, widPx * 0.32);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-lenPx * 0.32, -widPx * 0.2, lenPx * 0.64, widPx * 0.4);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(-lenPx * 0.3, 0);
    ctx.lineTo(lenPx * 0.42, 0);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : palette.unitOutline;
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.strokeRect(-lenPx * 0.45, -widPx * 0.52, lenPx * 0.9, widPx * 1.04);
  } else if (isRail) {
    // Long twin-prong railgun support vessel
    ctx.beginPath();
    ctx.moveTo(lenPx * 0.62, -widPx * 0.16);
    ctx.lineTo(-lenPx * 0.48, -widPx * 0.42);
    ctx.lineTo(-lenPx * 0.48, widPx * 0.42);
    ctx.lineTo(lenPx * 0.62, widPx * 0.16);
    ctx.lineTo(lenPx * 0.15, widPx * 0.08);
    ctx.lineTo(lenPx * 0.15, -widPx * 0.08);
    ctx.closePath();
    ctx.fillStyle = mainFill;
    ctx.fill();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(lenPx * 0.15, 0);
    ctx.lineTo(lenPx * 0.64, 0);
    ctx.stroke();
  } else if (isHeavy) {
    // Heavy flagship / dreadnought / fortress fleet with armored shoulders + core
    ctx.beginPath();
    ctx.moveTo(lenPx * 0.58, 0);
    ctx.lineTo(lenPx * 0.15, widPx * 0.54);
    ctx.lineTo(-lenPx * 0.44, widPx * 0.46);
    ctx.lineTo(-lenPx * 0.55, widPx * 0.22);
    ctx.lineTo(-lenPx * 0.55, -widPx * 0.22);
    ctx.lineTo(-lenPx * 0.44, -widPx * 0.46);
    ctx.lineTo(lenPx * 0.15, -widPx * 0.54);
    ctx.closePath();
    ctx.fillStyle = mainFill;
    ctx.fill();
    ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : palette.unitOutline;
    ctx.lineWidth = isSelected ? 2.2 : 1.2;
    ctx.stroke();
    // Flagship command bridge core
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(lenPx * 0.05, 0, Math.max(2, widPx * 0.16), 0, Math.PI * 2);
    ctx.fill();
  } else if (isFast) {
    // Forward-swept razor assault / lancer ship
    ctx.beginPath();
    ctx.moveTo(lenPx * 0.64, 0);
    ctx.lineTo(-lenPx * 0.42, widPx * 0.56);
    ctx.lineTo(-lenPx * 0.24, 0);
    ctx.lineTo(-lenPx * 0.42, -widPx * 0.56);
    ctx.closePath();
    ctx.fillStyle = mainFill;
    ctx.fill();
    ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : trimFill;
    ctx.lineWidth = isSelected ? 2 : 1.1;
    ctx.stroke();
  } else {
    // Standard cruiser / line starship hull
    ctx.beginPath();
    ctx.moveTo(lenPx * 0.55, 0);
    ctx.lineTo(-lenPx * 0.35, widPx * 0.5);
    ctx.lineTo(-lenPx * 0.5, widPx * 0.2);
    ctx.lineTo(-lenPx * 0.5, -widPx * 0.2);
    ctx.lineTo(-lenPx * 0.35, -widPx * 0.5);
    ctx.closePath();
    ctx.fillStyle = mainFill;
    ctx.fill();
    ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : palette.unitOutline;
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.stroke();
  }

  ctx.restore();
}

/** Draws a unit that stands for a whole fleet as a swarm of ships arranged by its current formation. */
export function drawSpaceFleet(
  ctx: CanvasRenderingContext2D,
  ent: FormationEntity,
  sx: number,
  sy: number,
  scale: number,
  isSelected: boolean,
): void {
  const lenPx = Math.max(22, ent.geometry.currentLength * scale);
  const widPx = Math.max(22, ent.geometry.currentWidth * scale);
  const palette = getDomainPalette('space');
  const blue = ent.faction === 'blue';

  const from = fleetSlots(ent.stance.currentId);
  const to = ent.stance.targetId ? fleetSlots(ent.stance.targetId) : from;
  const progress = ent.stance.targetId ? Math.min(1, Math.max(0, ent.stance.transitionProgress)) : 0;
  const count = visibleShipCount(
    Math.round(from.length + (to.length - from.length) * progress),
    ent.stats.integrity,
    ent.stats.maxIntegrity,
  );
  const slotAt = (i: number): FleetSlot => {
    const a = from[Math.min(i, from.length - 1)];
    const b = to[Math.min(i, to.length - 1)];
    const jitter = ent.stance.isDisordered ? 0.045 : 0.006;
    return {
      x: a.x + (b.x - a.x) * progress + Math.sin(i * 12.9) * jitter,
      y: a.y + (b.y - a.y) * progress + Math.cos(i * 78.2) * jitter,
    };
  };

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ent.transform.angle);
  ctx.globalAlpha = ent.alive ? 1 : Math.max(0.15, 1 - ent.sinkingProgress * 0.85);

  const shieldRatio = ent.stats.cohesion / Math.max(1, ent.stats.maxCohesion);
  if (isSelected || (ent.alive && shieldRatio > 0.1)) {
    const alpha = 0.12 + Math.min(1, shieldRatio) * 0.28;
    ctx.strokeStyle = isSelected
      ? palette.unitOutlineSelected
      : blue ? `rgba(56, 189, 248, ${alpha})` : `rgba(251, 113, 133, ${alpha})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, lenPx * 0.65, widPx * 0.65, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const shipPx = Math.max(4.5, Math.sqrt(lenPx * widPx) * 0.11);
  const addShip = (slot: FleetSlot, size: number): void => {
    const x = slot.x * lenPx;
    const y = slot.y * widPx;
    ctx.moveTo(x + size * 0.6, y);
    ctx.lineTo(x - size * 0.4, y + size * 0.32);
    ctx.lineTo(x - size * 0.4, y - size * 0.32);
    ctx.closePath();
  };

  ctx.fillStyle = blue ? '#38bdf8' : '#f43f5e';
  ctx.beginPath();
  for (let i = 1; i < count; i++) if (i % 4 !== 0) addShip(slotAt(i), shipPx);
  ctx.fill();
  ctx.fillStyle = blue ? '#bae6fd' : '#fecdd3';
  ctx.beginPath();
  for (let i = 4; i < count; i += 4) addShip(slotAt(i), shipPx);
  ctx.fill();
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  addShip(slotAt(0), shipPx * 1.7);
  ctx.fill();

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
