import type { FormationEntity, ImpactEffect, Projectile, TerrainPatch } from '../../types';
import type { TrailNode } from '../particles';
import { getDomainPalette } from '../theme';

export function drawNavalBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  camX: number,
  camY: number,
  scale: number,
  time: number,
  terrain: TerrainPatch[],
): void {
  const palette = getDomainPalette('naval');
  // Deep ocean gradient inspired by 蒼海艦隊戰
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, palette.backgroundTop);
  grad.addColorStop(0.5, palette.backgroundMid);
  grad.addColorStop(1, palette.backgroundBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle nautical grid lines
  const gridMeters = scale < 0.04 ? 5000 : scale < 0.15 ? 1000 : 250;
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

  // Subtle animated wave glints when zoomed in
  if (scale > 0.08) {
    const step = 120;
    ctx.strokeStyle = palette.waveGlint;
    ctx.lineWidth = 1;
    const wx0 = Math.floor((camX - w / (2 * scale)) / step) * step;
    const wy0 = Math.floor((camY - h / (2 * scale)) / step) * step;
    ctx.beginPath();
    for (let x = wx0; x < endX; x += step) {
      for (let y = wy0; y < endY; y += step) {
        const sx = (x - camX) * scale + w * 0.5 + Math.sin(time * 0.8 + y * 0.01) * 4;
        const sy = (y - camY) * scale + h * 0.5;
        ctx.moveTo(sx - 6, sy);
        ctx.lineTo(sx + 6, sy);
      }
    }
    ctx.stroke();
  }

  // Terrain patches: shoals, reefs, sea fog
  for (const t of terrain) {
    const sx = (t.x - camX) * scale + w * 0.5;
    const sy = (t.y - camY) * scale + h * 0.5;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(t.angle ?? 0);
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(4, t.rx * scale), Math.max(4, t.ry * scale), 0, 0, Math.PI * 2);
    if (t.kind === 'shoal') {
      ctx.fillStyle = palette.terrain.shoal.fill;
      ctx.strokeStyle = palette.terrain.shoal.stroke;
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();
    } else if (t.kind === 'reef') {
      ctx.fillStyle = palette.terrain.reef.fill;
      ctx.strokeStyle = palette.terrain.reef.stroke;
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
    } else if (t.kind === 'nebula') {
      ctx.fillStyle = palette.terrain.nebula.fill;
      ctx.fill();
    }
    ctx.restore();
  }
}

export function drawNavalTrail(
  ctx: CanvasRenderingContext2D,
  nodes: TrailNode[],
  camX: number,
  camY: number,
  w: number,
  h: number,
  scale: number,
): void {
  if (nodes.length < 2) return;
  const palette = getDomainPalette('naval');
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    const life = 1 - b.age / b.maxAge;
    if (life <= 0) continue;
    const ax = (a.x - camX) * scale + w * 0.5;
    const ay = (a.y - camY) * scale + h * 0.5;
    const bx = (b.x - camX) * scale + w * 0.5;
    const by = (b.y - camY) * scale + h * 0.5;

    ctx.strokeStyle = `rgba(${palette.trailRgb}, ${life * 0.36})`;
    ctx.lineWidth = Math.max(1.2, b.width * scale * (0.4 + (1 - life) * 0.9));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
}

export function drawNavalEntity(
  ctx: CanvasRenderingContext2D,
  ent: FormationEntity,
  sx: number,
  sy: number,
  scale: number,
  isSelected: boolean,
  time: number,
): void {
  const lenPx = ent.geometry.currentLength * scale;
  const widPx = ent.geometry.currentWidth * scale;
  const isDetailed = lenPx >= 18;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ent.transform.angle);

  const alpha = ent.alive ? 1 : Math.max(0.18, 1 - ent.sinkingProgress * 0.85);
  ctx.globalAlpha = alpha;

  const palette = getDomainPalette('naval');
  const hullColor = ent.faction === 'blue' ? '#b89f6d' : '#b88362';
  const deckColor = ent.faction === 'blue' ? '#d4be8a' : '#c99573';
  const accentColor = ent.faction === 'blue' ? '#58c4dd' : '#ef6461';

  if (!isDetailed) {
    // Tactical LOD icon when zoomed out (like 5km view in video)
    const iconLen = Math.max(9, lenPx);
    const iconWid = Math.max(4.5, widPx);
    ctx.beginPath();
    ctx.moveTo(iconLen * 0.6, 0);
    ctx.lineTo(-iconLen * 0.45, iconWid * 0.55);
    ctx.lineTo(-iconLen * 0.55, 0);
    ctx.lineTo(-iconLen * 0.45, -iconWid * 0.55);
    ctx.closePath();
    ctx.fillStyle = ent.alive ? accentColor : '#64748b';
    ctx.fill();
    ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : palette.unitOutline;
    ctx.lineWidth = isSelected ? 1.8 : 1;
    ctx.stroke();
  } else {
    // Detailed top-down warship hull + class-specific superstructure
    const hl = lenPx * 0.5;
    const hw = widPx * 0.5;
    const clsTag = `${ent.unitClass} ${ent.classLabel}`.toLowerCase();
    const isCarrier = /carrier|航母|空母/.test(clsTag);
    const isSub = /sub|潛艇/.test(clsTag);
    const isIronclad = /鐵甲|衝角|ironclad|ram/.test(clsTag);

    if (isCarrier) {
      // Flat-top aircraft carrier flight deck + starboard island + runway stripes
      ctx.fillStyle = ent.faction === 'blue' ? '#475569' : '#574645';
      ctx.fillRect(-hl * 0.92, -hw * 0.95, hl * 1.84, hw * 1.9);
      ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : palette.unitOutline;
      ctx.lineWidth = isSelected ? 2 : 1.2;
      ctx.strokeRect(-hl * 0.92, -hw * 0.95, hl * 1.84, hw * 1.9);
      // Runway centerline dashed stripe
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.lineWidth = Math.max(1, hw * 0.14);
      ctx.setLineDash([Math.max(3, hl * 0.14), Math.max(2, hl * 0.1)]);
      ctx.beginPath();
      ctx.moveTo(-hl * 0.82, 0);
      ctx.lineTo(hl * 0.82, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      // Starboard island superstructure
      ctx.fillStyle = accentColor;
      ctx.fillRect(-hl * 0.1, hw * 0.45, hl * 0.36, hw * 0.42);
    } else if (isSub) {
      // Sleek cigar-shaped submarine hull + conning tower
      ctx.beginPath();
      ctx.ellipse(0, 0, hl, hw * 0.88, 0, 0, Math.PI * 2);
      ctx.fillStyle = ent.faction === 'blue' ? '#334155' : '#4a3535';
      ctx.fill();
      ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : accentColor;
      ctx.lineWidth = isSelected ? 2 : 1.2;
      ctx.stroke();
      // Conning tower sail
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.ellipse(hl * 0.1, 0, hl * 0.2, hw * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Hull shadow / water outline
      ctx.beginPath();
      ctx.moveTo(isIronclad ? hl * 1.12 : hl, 0);
      ctx.quadraticCurveTo(hl * 0.55, hw * 0.95, 0, hw);
      ctx.lineTo(-hl * 0.8, hw * 0.85);
      ctx.quadraticCurveTo(-hl, hw * 0.4, -hl, 0);
      ctx.quadraticCurveTo(-hl, -hw * 0.4, -hl * 0.8, -hw * 0.85);
      ctx.lineTo(0, -hw);
      ctx.quadraticCurveTo(hl * 0.55, -hw * 0.95, isIronclad ? hl * 1.12 : hl, 0);
      ctx.closePath();

      ctx.fillStyle = isIronclad ? (ent.faction === 'blue' ? '#64748b' : '#6b534b') : hullColor;
      ctx.fill();
      ctx.strokeStyle = isSelected ? palette.unitOutlineSelected : palette.unitOutline;
      ctx.lineWidth = isSelected ? 2 : 1.2;
      ctx.stroke();

      // Inner teak deck
      ctx.beginPath();
      ctx.moveTo(hl * 0.82, 0);
      ctx.lineTo(-hl * 0.72, hw * 0.68);
      ctx.lineTo(-hl * 0.72, -hw * 0.68);
      ctx.closePath();
      ctx.fillStyle = deckColor;
      ctx.fill();

      // Superstructure / Bridge
      ctx.fillStyle = '#475569';
      ctx.fillRect(-hl * 0.18, -hw * 0.42, hl * 0.44, hw * 0.84);
      ctx.fillStyle = '#334155';
      ctx.fillRect(hl * 0.05, -hw * 0.28, hl * 0.16, hw * 0.56);

      // Funnel
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(-hl * 0.08, 0, Math.max(2, hl * 0.07), Math.max(1.5, hw * 0.22), 0, 0, Math.PI * 2);
      ctx.fill();

      // Turrets
      const isHeavyBB = /battleship|戰列|無畏|超無畏/.test(clsTag);
      const turretPositions = isHeavyBB ? [0.55, 0.34, -0.52] : [0.46, -0.46];
      const turretWorldAngle = ent.weapons[0]?.turretAngle ?? ent.transform.angle;
      const relTurret = turretWorldAngle - ent.transform.angle;

      for (const pos of turretPositions) {
        const tx = hl * pos;
        ctx.save();
        ctx.translate(tx, 0);
        ctx.rotate(relTurret);
        const r = Math.max(2, hw * 0.38);
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = Math.max(1, r * 0.35);
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.3);
        ctx.lineTo(r * 2.1, -r * 0.3);
        ctx.moveTo(0, r * 0.3);
        ctx.lineTo(r * 2.1, r * 0.3);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Fire & smoke plume if burning
  if (ent.onFire > 0.05) {
    const flicker = 0.75 + Math.sin(time * 12 + sx) * 0.25;
    const smokeR = Math.max(5, lenPx * 0.22) * flicker;
    ctx.fillStyle = `rgba(30, 26, 24, ${0.45 * ent.onFire})`;
    ctx.beginPath();
    ctx.arc(-smokeR * 0.6, -smokeR * 0.3, smokeR * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(251, 146, 60, ${0.85 * ent.onFire})`;
    ctx.beginPath();
    ctx.arc(0, 0, smokeR * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Selection ring
  if (isSelected) {
    ctx.strokeStyle = palette.unitOutlineSelected;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(14, lenPx * 0.62), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function drawNavalProjectile(
  ctx: CanvasRenderingContext2D,
  p: Projectile,
  sx: number,
  sy: number,
  scale: number,
): void {
  const angle = Math.atan2(p.vy, p.vx);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  if (p.kind === 'torpedo') {
    const tail = Math.max(10, 120 * scale);
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
    ctx.lineWidth = Math.max(1.2, 4 * scale);
    ctx.beginPath();
    ctx.moveTo(-tail, 0);
    ctx.lineTo(0, 0);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Glowing shell tracer
    ctx.strokeStyle = p.faction === 'blue' ? '#fde68a' : '#fca5a5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(3, 0);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawNavalImpact(
  ctx: CanvasRenderingContext2D,
  fx: ImpactEffect,
  sx: number,
  sy: number,
  scale: number,
): void {
  const t = fx.age / fx.duration;
  const r = Math.max(3, fx.radius * scale * (0.4 + t * 0.9));
  ctx.save();
  if (fx.kind === 'splash') {
    ctx.fillStyle = `rgba(226, 242, 255, ${(1 - t) * 0.8})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 0.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(186, 230, 253, ${(1 - t) * 0.65})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 1.1, 0, Math.PI * 2);
    ctx.stroke();
  } else if (fx.kind === 'catastrophic' || fx.kind === 'explosion') {
    ctx.fillStyle = `rgba(251, 146, 60, ${(1 - t) * 0.85})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(30, 25, 22, ${(1 - t) * 0.55})`;
    ctx.beginPath();
    ctx.arc(sx, sy - r * 0.25, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (fx.kind === 'muzzle') {
    ctx.fillStyle = `rgba(254, 240, 138, ${(1 - t) * 0.9})`;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(4, r * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
