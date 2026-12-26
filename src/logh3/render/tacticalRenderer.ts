import type { FactionUiPalette } from '../../render/factionPalette';
import type { IntelLevel } from '../../tactical/intelLevel';
import type { Logh3AssetLoader } from '../assets/loader';
import type { Logh3FactionId } from '../types';
import { totalFleetShips, type Logh3TacticalFleet } from '../tactical/fleetOrg';
import type { Logh3BattleEngine } from '../tactical/phaseEngine';

export interface Logh3ViewportCamera {
  /** World coordinate at viewport center. */
  centerX: number;
  centerY: number;
  /** Pixels per world unit (1.0 = native 2048x2040). */
  zoom: number;
}

export interface Logh3VisualEffect {
  id: string;
  kind: 'beam_volley' | 'fortress_gun' | 'site_captured' | 'flagship_transfer' | 'reformed' | 'rotated';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  attackerName: string;
  defenderName?: string;
  attackerFaction?: Logh3FactionId;
  defenderFaction?: Logh3FactionId;
  attackerAdmiralId?: number;
  defenderAdmiralId?: number;
  weaponTag?: string;
  damage?: number;
  defending?: boolean;
  /** Normalized progress in [0, 1]. */
  progress: number;
}

export interface Logh3RenderOptions {
  viewerFaction: Logh3FactionId;
  palette: FactionUiPalette;
  camera: Logh3ViewportCamera;
  selectedFleetId: string | null;
  revealEnemies: boolean;
  /** Active combat / defense / fortress visual effects (placeholder text-badge animations). */
  effects?: readonly Logh3VisualEffect[];
  /** Optional dynamic asset loader for user-generated drop-in sprites/backgrounds under /assets/logh3/. */
  assets?: Logh3AssetLoader;
  /** Whether to display the cinematic combat cut-in banner (default: true). */
  showCutin?: boolean;
  /** Optional explicit cut-in driven by a sequential queue (`null` suppresses cut-in). */
  activeCutin?: Logh3VisualEffect | null;
  /** Optional queue counter label (e.g. "1 / 4 · Esc 略過") rendered at top-right of cut-in. */
  cutinQueueLabel?: string;
}

export function worldToScreen(
  wx: number,
  wy: number,
  camera: Logh3ViewportCamera,
  viewW: number,
  viewH: number,
): { x: number; y: number } {
  return {
    x: (wx - camera.centerX) * camera.zoom + viewW / 2,
    y: (wy - camera.centerY) * camera.zoom + viewH / 2,
  };
}

export function screenToWorld(
  sx: number,
  sy: number,
  camera: Logh3ViewportCamera,
  viewW: number,
  viewH: number,
): { x: number; y: number } {
  return {
    x: (sx - viewW / 2) / camera.zoom + camera.centerX,
    y: (sy - viewH / 2) / camera.zoom + camera.centerY,
  };
}

/** Render the LOGH3 tactical battlefield, 41-slot formations, fog-of-war intel, and 128x128 minimap. */
export function renderLogh3Tactical(
  ctx: CanvasRenderingContext2D,
  engine: Logh3BattleEngine,
  viewW: number,
  viewH: number,
  opts: Logh3RenderOptions,
): void {
  const { palette, camera, viewerFaction, selectedFleetId, revealEnemies } = opts;
  const map = engine.map;

  // 1. Deep space background (uses drop-in bg_tactical_space.jpg when present)
  ctx.fillStyle = palette.mapVoid;
  ctx.fillRect(0, 0, viewW, viewH);
  const bgImg = opts.assets?.getTacticalBackground();
  if (bgImg) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.drawImage(bgImg, 0, 0, viewW, viewH);
    ctx.restore();
  }

  // 2. World bounds & 240px tactical sector grid
  const topLeft = worldToScreen(0, 0, camera, viewW, viewH);
  const botRight = worldToScreen(map.worldW, map.worldH, camera, viewW, viewH);
  ctx.strokeStyle = palette.mapGrid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = 0; gx <= map.worldW; gx += 240) {
    const p = worldToScreen(gx, 0, camera, viewW, viewH);
    ctx.moveTo(p.x, topLeft.y);
    ctx.lineTo(p.x, botRight.y);
  }
  for (let gy = 0; gy <= map.worldH; gy += 240) {
    const p = worldToScreen(0, gy, camera, viewW, viewH);
    ctx.moveTo(topLeft.x, p.y);
    ctx.lineTo(botRight.x, p.y);
  }
  ctx.stroke();

  // Map outer border
  ctx.strokeStyle = palette.mapBorder;
  ctx.lineWidth = 2;
  ctx.strokeRect(topLeft.x, topLeft.y, botRight.x - topLeft.x, botRight.y - topLeft.y);

  // 3. Blocked terrain tiles (nebula / asteroid / obstacle belts)
  ctx.fillStyle = 'rgba(130, 148, 178, 0.28)';
  const tw = map.tileW * camera.zoom;
  const th = map.tileH * camera.zoom;
  for (let r = 0; r < map.rows; r += 1) {
    for (let c = 0; c < map.cols; c += 1) {
      if (!map.isTileBlocked(c, r)) continue;
      const p = worldToScreen(c * map.tileW, r * map.tileH, camera, viewW, viewH);
      if (p.x + tw < 0 || p.x > viewW || p.y + th < 0 || p.y > viewH) continue;
      ctx.fillRect(p.x, p.y, Math.ceil(tw), Math.ceil(th));
    }
  }

  // 4. Rally points
  for (const rp of map.rallyPoints) {
    const p = worldToScreen(rp.x, rp.y, camera, viewW, viewH);
    ctx.strokeStyle = palette.mapRoute;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
    ctx.moveTo(p.x - 14, p.y);
    ctx.lineTo(p.x + 14, p.y);
    ctx.moveTo(p.x, p.y - 14);
    ctx.lineTo(p.x, p.y + 14);
    ctx.stroke();
  }

  // 4b. Planets & Fortresses (with fortress gun range ring & text label)
  for (const site of engine.sites) {
    const sp = worldToScreen(site.x, site.y, camera, viewW, viewH);
    const siteColor =
      site.owner === 0 ? '#4ea8ff' : site.owner === 1 ? '#ff7a59' : '#9aa6b8';
    const r = Math.max(10, (site.isFortress ? 22 : 16) * camera.zoom);

    if (site.isFortress && site.defence > 0) {
      const gunR = (site.gunRange ?? 520) * camera.zoom;
      ctx.save();
      ctx.strokeStyle = siteColor;
      ctx.globalAlpha = 0.28;
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, gunR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const siteImg = opts.assets?.getSiteSprite(site.isFortress, site.owner, site.name);
    if (siteImg) {
      ctx.drawImage(siteImg, sp.x - r * 1.2, sp.y - r * 1.2, r * 2.4, r * 2.4);
    } else {
      ctx.fillStyle = siteColor;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = site.isFortress ? 2.5 : 1.5;
      ctx.stroke();
    }

    ctx.fillStyle = palette.ink;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    const prefix = site.isFortress ? '◆要塞 ' : '●行星 ';
    ctx.fillText(`${prefix}${site.name} (${site.defence}/${site.maxDefence})`, sp.x, sp.y + r + 14);
  }

  // 4b. Friendly retreat exit beacons (when adjacent friendly/neutral regions exist)
  const myExits = engine.retreatExits[viewerFaction] ?? [];
  for (const ex of myExits) {
    const sp = worldToScreen(ex.x, ex.y, camera, viewW, viewH);
    const r = Math.max(22, 56 * camera.zoom);
    ctx.save();
    ctx.strokeStyle = 'rgba(96, 211, 148, 0.78)';
    ctx.fillStyle = 'rgba(96, 211, 148, 0.1)';
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#a8f9c8';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`← 撤離出口（${ex.regionName}）`, sp.x, sp.y + r + 14);
    ctx.restore();
  }

  // 5. Fleets & squadrons (respecting 0..3 progressive intel)
  for (const fleet of engine.fleets) {
    if (!fleet.alive) continue;
    const isFriendly = fleet.faction === viewerFaction;
    const intel: IntelLevel = isFriendly || revealEnemies ? 3 : engine.getIntelLevel(viewerFaction, fleet.id);
    if (intel === 0) continue;

    drawFleet(ctx, engine, fleet, isFriendly, intel, fleet.id === selectedFleetId, camera, viewW, viewH, palette, opts.assets);
  }

  // 5b. Active combat / defense / fortress-gun animations + cut-in banner
  if ((opts.effects && opts.effects.length > 0) || opts.activeCutin) {
    drawVisualEffects(
      ctx,
      opts.effects ?? [],
      camera,
      viewW,
      viewH,
      palette,
      opts.assets,
      opts.showCutin !== false,
      opts.activeCutin,
      opts.cutinQueueLabel,
    );
  }

  // 6. 128x128 tactical minimap (bottom-right)
  drawMinimap(ctx, engine, viewW, viewH, opts);
}

function drawFleet(
  ctx: CanvasRenderingContext2D,
  engine: Logh3BattleEngine,
  fleet: Logh3TacticalFleet,
  isFriendly: boolean,
  intel: IntelLevel,
  selected: boolean,
  camera: Logh3ViewportCamera,
  viewW: number,
  viewH: number,
  palette: FactionUiPalette,
  assets?: Logh3AssetLoader,
): void {
  const anchor = worldToScreen(fleet.x, fleet.y, camera, viewW, viewH);
  const color = isFriendly ? palette.friendlyColor : palette.enemyColor;

  // Classic LOGH3 asymmetric elliptical firing envelope for the selected friendly fleet
  if (selected && isFriendly && typeof ctx.ellipse === 'function') {
    const hasCarrier = fleet.squadrons.some((s) => s.alive && s.shipKind === 3);
    const baseRangeWorld = hasCarrier ? 480 : 340;
    const rFront = baseRangeWorld * 1.15 * camera.zoom;
    const rRear = baseRangeWorld * 0.62 * camera.zoom;
    const rSide = baseRangeWorld * 0.78 * camera.zoom;
    const rx = (rFront + rRear) / 2;
    const ry = rSide;
    const offsetX = (rFront - rRear) / 2;

    ctx.save();
    ctx.translate(anchor.x, anchor.y);
    ctx.rotate(fleet.headingRad);

    // Outer effective firing ellipse
    ctx.fillStyle = 'rgba(245, 215, 142, 0.065)';
    ctx.strokeStyle = 'rgba(245, 215, 142, 0.58)';
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(offsetX, 0, Math.max(12, rx), Math.max(10, ry), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner high-intensity broadside/bow ellipse
    ctx.strokeStyle = 'rgba(255, 140, 96, 0.42)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(offsetX * 0.65, 0, Math.max(8, rx * 0.62), Math.max(7, ry * 0.62), 0, 0, Math.PI * 2);
    ctx.stroke();

    // Forward firing axis indicator
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(245, 215, 142, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(rFront, 0);
    ctx.stroke();
    ctx.restore();
  }

  // Order vector for friendly fleets (A* waypoint route for move/attack/occupy/retreat, or rotation arrow)
  if (isFriendly && fleet.order.kind === 'rotate' && fleet.order.targetHeadingRad !== undefined) {
    const len = Math.max(36, 90 * camera.zoom);
    const tx = anchor.x + Math.cos(fleet.order.targetHeadingRad) * len;
    const ty = anchor.y + Math.sin(fleet.order.targetHeadingRad) * len;
    ctx.save();
    ctx.strokeStyle = palette.selected;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.fillStyle = palette.selected;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('↻回轉目標', tx, ty - 6);
    ctx.restore();
  } else if (isFriendly && fleet.order.targetX !== undefined && fleet.order.targetY !== undefined) {
    const waypoints = engine.map.findPath(fleet.x, fleet.y, fleet.order.targetX, fleet.order.targetY);
    ctx.save();
    ctx.strokeStyle =
      fleet.order.kind === 'attack'
        ? palette.enemyColor
        : fleet.order.kind === 'retreat'
          ? '#60d394'
          : palette.mapRoute;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = selected ? 2.2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    for (const wp of waypoints) {
      const sp = worldToScreen(wp.x, wp.y, camera, viewW, viewH);
      ctx.lineTo(sp.x, sp.y);
    }
    ctx.stroke();
    if (selected && waypoints.length > 1) {
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffd166';
      for (let i = 0; i < waypoints.length - 1; i += 1) {
        const sp = worldToScreen(waypoints[i].x, waypoints[i].y, camera, viewW, viewH);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Persistent defense shield ring & text badge when a visible fleet is in 'defend' stance
  if (intel === 3 && fleet.order.kind === 'defend') {
    const shieldR = Math.max(26, 82 * camera.zoom);
    ctx.save();
    ctx.strokeStyle = '#60d394';
    ctx.fillStyle = 'rgba(96, 211, 148, 0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const ang = (Math.PI / 3) * i + fleet.headingRad;
      const hx = anchor.x + Math.cos(ang) * shieldR;
      const hy = anchor.y + Math.sin(ang) * shieldR;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a8f9c8';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('[防禦 SHIELD +25%]', anchor.x, anchor.y + shieldR + 13);
    ctx.restore();
  }

  // Intel level 1: radar contact blip only
  if (intel === 1) {
    ctx.strokeStyle = palette.radarBlip;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = palette.radarBlip;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('?', anchor.x, anchor.y + 4);
    return;
  }

  // Intel level 2: rough silhouette + estimated strength bar
  if (intel === 2) {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.ink;
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`敵艦隊 (~${Math.round(totalFleetShips(fleet) / 1000)}k)`, anchor.x, anchor.y - 18);
    return;
  }

  // Intel level 3 (or friendly): full 41-slot squadrons + flagship chevron + detailed label
  if (selected) {
    ctx.strokeStyle = palette.selected;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, Math.max(22, 74 * camera.zoom), 0, Math.PI * 2);
    ctx.stroke();
  }

  const SHIP_CODES = ['B', 'H', 'C', 'A', 'D', 'T', 'E', 'P'];
  for (const sq of fleet.squadrons) {
    if (!sq.alive) continue;
    const sp = worldToScreen(sq.x, sq.y, camera, viewW, viewH);
    const size = sq.isFlagship ? Math.max(6, 9 * camera.zoom) : Math.max(3.5, 6 * camera.zoom);
    const code = SHIP_CODES[sq.shipKind] ?? 'B';
    const shipImg = assets?.getShipSprite(fleet.faction, code);
    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.rotate(fleet.headingRad);
    if (shipImg) {
      const dim = size * 2.8;
      ctx.drawImage(shipImg, -dim / 2, -dim / 2, dim, dim);
    } else {
      ctx.fillStyle = sq.isFlagship ? palette.selected : color;
      ctx.beginPath();
      ctx.moveTo(size * 1.4, 0);
      ctx.lineTo(-size, -size * 0.8);
      ctx.lineTo(-size * 0.5, 0);
      ctx.lineTo(-size, size * 0.8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    if (camera.zoom >= 0.45) {
      ctx.fillStyle = palette.ink;
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(SHIP_CODES[sq.shipKind] ?? '?', sp.x, sp.y - size - 2);
    }
  }

  // Fleet nameplate
  ctx.fillStyle = palette.ink;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  const ships = totalFleetShips(fleet);
  ctx.fillText(`${fleet.name} · ${fleet.admiral.name} (${ships.toLocaleString()})`, anchor.x, anchor.y - Math.max(24, 72 * camera.zoom));
}

function pickCutinQuote(fx: Logh3VisualEffect): string {
  if (fx.kind === 'fortress_gun') {
    return '「要塞主砲充填完畢——雷神之鎚，發射！」';
  }
  if (fx.defending) {
    return fx.defenderFaction === 0
      ? '「保持防禦陣形，硬接敵艦隊齊射！」'
      : '「展開防禦陣勢，絕不讓敵軍突破防線！」';
  }
  const tag = (fx.weaponTag ?? '').toLowerCase();
  if (tag.includes('飛彈') || tag.includes('missile')) {
    return fx.attackerFaction === 0
      ? '「全艦飛彈齊射！覆蓋敵陣！」'
      : '「鎖定敵艦隊，飛彈群一齊發射！」';
  }
  if (tag.includes('艦載機') || tag.includes('戰機') || tag.includes('fighter')) {
    return fx.attackerFaction === 0
      ? '「王爾古雷中隊出擊！奪取宙域制空權！」'
      : '「斯巴達尼恩編隊發進，直撲敵艦隊！」';
  }
  if ((fx.damage ?? 0) >= 1800) {
    return fx.attackerFaction === 0
      ? '「好機會！全艦隊最大火力，一舉擊潰敵軍！」'
      : '「就是現在！集中砲火突破敵陣正面！」';
  }
  return fx.attackerFaction === 0
    ? '「全艦隊，主砲齊射！向銀河展示帝國之威！」'
    : '「各艦保持陣形，主砲一齊射擊！」';
}

function drawVisualEffects(
  ctx: CanvasRenderingContext2D,
  effects: readonly Logh3VisualEffect[],
  camera: Logh3ViewportCamera,
  viewW: number,
  viewH: number,
  palette: FactionUiPalette,
  assets?: Logh3AssetLoader,
  showCutin = true,
  explicitCutin?: Logh3VisualEffect | null,
  cutinQueueLabel?: string,
): void {
  let primaryCutin: Logh3VisualEffect | null = null;

  for (const fx of effects) {
    const t = Math.max(0, Math.min(1, fx.progress));
    const alpha = t < 0.75 ? 1 : (1 - t) / 0.25;
    const from = worldToScreen(fx.fromX, fx.fromY, camera, viewW, viewH);
    const to = worldToScreen(fx.toX, fx.toY, camera, viewW, viewH);

    if (fx.kind === 'beam_volley' || fx.kind === 'fortress_gun') {
      if (!primaryCutin || fx.kind === 'fortress_gun') primaryCutin = fx;
      const isFortress = fx.kind === 'fortress_gun';
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const angle = Math.atan2(dy, dx);
      const nx = -dy / len;
      const ny = dx / len;
      const beamReach = Math.min(1, t * 2.2);
      const curLen = len * beamReach;
      const curX = from.x + dx * beamReach;
      const curY = from.y + dy * beamReach;

      const tagLower = (fx.weaponTag ?? '').toLowerCase();
      const isMissile = !isFortress && (tagLower.includes('飛彈') || tagLower.includes('missile'));
      const isFighter =
        !isFortress &&
        (tagLower.includes('艦載機') || tagLower.includes('戰機') || tagLower.includes('fighter'));

      ctx.save();
      ctx.globalAlpha = alpha;

      const vfxSprite = isFortress
        ? assets?.getVfxSprite('fortress_beam')
        : isMissile
          ? assets?.getVfxSprite('missile')
          : isFighter
            ? assets?.getVfxSprite('fighter')
            : assets?.getVfxSprite('beam');

      if (vfxSprite) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (isMissile || isFighter) {
          // Animated volley of projectiles / fighter squadrons flying from attacker to target
          const count = isFighter ? 4 : 5;
          const spriteW = isFighter ? 32 : 38;
          const spriteH = isFighter ? 32 : 18;
          for (let i = 0; i < count; i += 1) {
            const prog = Math.max(0, Math.min(1, t * 1.45 - i * 0.08));
            if (prog <= 0 || prog >= 1) continue;
            const spread = (i - (count - 1) / 2) * (isFighter ? 14 : 9);
            const px = from.x + dx * prog + nx * spread;
            const py = from.y + dy * prog + ny * spread;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(angle);
            ctx.drawImage(vfxSprite, -spriteW / 2, -spriteH / 2, spriteW, spriteH);
            ctx.restore();
          }
        } else {
          // Beam or fortress beam stretched along firing vector
          const beamH = isFortress ? 48 : 16;
          const rayCount = isFortress ? 1 : 3;
          for (let i = 0; i < rayCount; i += 1) {
            const offset = isFortress ? 0 : (i - 1) * 9;
            ctx.save();
            ctx.translate(from.x + nx * offset, from.y + ny * offset);
            ctx.rotate(angle);
            ctx.drawImage(vfxSprite, 0, -beamH / 2, Math.max(8, curLen), beamH);
            ctx.restore();
          }
        }
        ctx.restore();
      } else {
        // Fallback: procedural outer glow + core rays
        const rayCount = isFortress ? 1 : 3;
        for (let i = 0; i < rayCount; i += 1) {
          const offset = isFortress ? 0 : (i - 1) * 7;
          ctx.strokeStyle = isFortress ? 'rgba(255, 80, 80, 0.45)' : 'rgba(110, 220, 255, 0.45)';
          ctx.lineWidth = isFortress ? 18 : 6;
          ctx.beginPath();
          ctx.moveTo(from.x + nx * offset, from.y + ny * offset);
          ctx.lineTo(curX + nx * offset, curY + ny * offset);
          ctx.stroke();

          ctx.strokeStyle = isFortress ? '#fff3b0' : '#ffffff';
          ctx.lineWidth = isFortress ? 6 : 2;
          ctx.beginPath();
          ctx.moveTo(from.x + nx * offset, from.y + ny * offset);
          ctx.lineTo(curX + nx * offset, curY + ny * offset);
          ctx.stroke();
        }
      }

      // Impact explosion / shield & floating text-badge damage
      if (t >= 0.3) {
        const impT = (t - 0.3) / 0.7;
        const ringR = (isFortress ? 46 : 28) * (0.4 + impT * 0.9);
        const explosionSprite = assets?.getVfxSprite('explosion');
        if (explosionSprite && explosionSprite.naturalWidth > 0) {
          // 4x4 sprite sheet (16 frames)
          const frame = Math.min(15, Math.floor(impT * 16));
          const cellW = explosionSprite.naturalWidth / 4;
          const cellH = explosionSprite.naturalHeight / 4;
          const sx = (frame % 4) * cellW;
          const sy = Math.floor(frame / 4) * cellH;
          const drawSize = isFortress ? 112 : 76;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(
            explosionSprite,
            sx,
            sy,
            cellW,
            cellH,
            to.x - drawSize / 2,
            to.y - drawSize / 2,
            drawSize,
            drawSize,
          );
          ctx.restore();
        } else {
          ctx.strokeStyle = isFortress ? '#ff6b6b' : '#ffd166';
          ctx.lineWidth = isFortress ? 3.5 : 2;
          ctx.beginPath();
          ctx.arc(to.x, to.y, ringR, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Defense shield flash if target was defending
        if (fx.defending) {
          const shieldSprite = assets?.getVfxSprite('shield');
          if (shieldSprite) {
            const shieldSize = (isFortress ? 116 : 84) * (0.85 + impT * 0.25);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = alpha * (1 - impT * 0.35);
            ctx.drawImage(
              shieldSprite,
              to.x - shieldSize / 2,
              to.y - shieldSize / 2,
              shieldSize,
              shieldSize,
            );
            ctx.restore();
          } else {
            ctx.strokeStyle = '#60d394';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(to.x, to.y, ringR + 8, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.fillStyle = '#a8f9c8';
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('[防禦減傷]', to.x, to.y + ringR + 18);
        }

        // Floating damage text badge
        const floatY = to.y - 24 - impT * 26;
        const tag = isFortress ? '◆要塞主砲' : fx.weaponTag ?? '齊射';
        const dmgText = `[${tag}] -${(fx.damage ?? 0).toLocaleString()} 艘`;
        ctx.font = 'bold 12px sans-serif';
        const tw = ctx.measureText(dmgText).width + 14;
        ctx.fillStyle = 'rgba(10, 14, 24, 0.85)';
        ctx.fillRect(to.x - tw / 2, floatY - 13, tw, 19);
        ctx.strokeStyle = isFortress ? '#ff6b6b' : '#ffd166';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(to.x - tw / 2, floatY - 13, tw, 19);
        ctx.fillStyle = isFortress ? '#ff9999' : '#ffe680';
        ctx.textAlign = 'center';
        ctx.fillText(dmgText, to.x, floatY);
      }
      ctx.restore();
    } else if (fx.kind === 'site_captured' || fx.kind === 'flagship_transfer' || fx.kind === 'reformed' || fx.kind === 'rotated') {
      ctx.save();
      ctx.globalAlpha = alpha;
      const ringR = 20 + t * 34;
      ctx.strokeStyle = fx.kind === 'site_captured' ? '#ffd166' : '#64dfdf';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(to.x, to.y, ringR, 0, Math.PI * 2);
      ctx.stroke();
      const label =
        fx.kind === 'site_captured'
          ? `[★占領 ${fx.defenderName ?? ''}]`
          : fx.kind === 'flagship_transfer'
            ? '[★旗艦轉移]'
            : fx.kind === 'reformed'
              ? '[陣形變換]'
              : '[艦首回轉]';
      ctx.fillStyle = palette.selected;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, to.x, to.y - 20 - t * 18);
      ctx.restore();
    }
  }

  // Cinematic combat cut-in banner (widescreen letterbox, slide-in, Ken Burns pan, portraits & battle cry)
  const cutinToDraw = explicitCutin !== undefined ? explicitCutin : primaryCutin;
  if (cutinToDraw && showCutin) {
    primaryCutin = cutinToDraw;
    const t = Math.max(0, Math.min(1, primaryCutin.progress));
    const isFortress = primaryCutin.kind === 'fortress_gun';
    const isHeavy = isFortress || (primaryCutin.damage ?? 0) >= 1500;

    // 3-stage envelope: slide-in (0..0.16), hold (0.16..0.82), fade-out (0.82..1.0)
    const enterT = Math.min(1, t / 0.16);
    const easeOut = 1 - Math.pow(1 - enterT, 3);
    const exitAlpha = t < 0.82 ? 1 : Math.max(0, (1 - t) / 0.18);
    const alpha = Math.min(1, enterT * 1.4) * exitAlpha;

    const bw = Math.min(780, Math.max(320, viewW - 32));
    const bh = Math.min(182, Math.max(118, Math.round(viewH * 0.27)));
    const slideDir = (primaryCutin.attackerFaction ?? 0) === 0 ? -1 : 1;
    const slideOffset = (1 - easeOut) * 140 * slideDir;

    // Subtle impact shake on fortress cannon or heavy hits
    let shakeX = 0;
    let shakeY = 0;
    if (isHeavy && t >= 0.26 && t <= 0.5) {
      const decay = 1 - (t - 0.26) / 0.24;
      const amp = (isFortress ? 6 : 3.5) * decay;
      shakeX = Math.sin(t * 95) * amp;
      shakeY = Math.cos(t * 110) * amp * 0.6;
    }

    const bx = (viewW - bw) / 2 + slideOffset + shakeX;
    const by = Math.max(16, Math.round(viewH * 0.055)) + shakeY;

    const cutinKind = isFortress ? 'fortress_gun' : primaryCutin.defending ? 'defend' : 'attack';
    const cutinFaction: Logh3FactionId = primaryCutin.defending
      ? (primaryCutin.defenderFaction ?? 0)
      : (primaryCutin.attackerFaction ?? 0);
    const cutinImg = assets?.getCutinSprite(cutinKind, cutinFaction);

    const accentColor = isFortress
      ? '#ff6b6b'
      : primaryCutin.defending
        ? '#60d394'
        : cutinFaction === 0
          ? '#f5d78e'
          : '#6bb8ff';

    ctx.save();
    ctx.globalAlpha = alpha;

    // Outer dark drop-frame
    ctx.fillStyle = 'rgba(4, 8, 18, 0.72)';
    ctx.fillRect(bx - 5, by - 5, bw + 10, bh + 10);

    // Clipped artwork with Ken Burns slow zoom + directional pan
    ctx.save();
    if (typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
      ctx.beginPath();
      ctx.rect(bx, by, bw, bh);
      ctx.clip();
    }

    if (cutinImg && cutinImg.naturalWidth > 0) {
      const imgAspect = cutinImg.naturalWidth / Math.max(1, cutinImg.naturalHeight);
      const boxAspect = bw / bh;
      const kenBurnsScale = 1.0 + t * 0.075;
      let dw = bw;
      let dh = bh;
      if (imgAspect > boxAspect) {
        dh = bh * kenBurnsScale;
        dw = dh * imgAspect;
      } else {
        dw = bw * kenBurnsScale;
        dh = dw / imgAspect;
      }
      const panX = (t - 0.5) * 26 * (cutinFaction === 0 ? -1 : 1);
      ctx.drawImage(cutinImg, bx + (bw - dw) / 2 + panX, by + (bh - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = isFortress ? 'rgba(62, 14, 18, 0.94)' : 'rgba(13, 24, 44, 0.94)';
      ctx.fillRect(bx, by, bw, bh);
    }

    // Bottom gradient scrim only (keeps upper artwork vivid & unobstructed)
    if (typeof ctx.createLinearGradient === 'function') {
      const scrim = ctx.createLinearGradient(bx, by, bx, by + bh);
      scrim.addColorStop(0, 'rgba(6, 10, 22, 0.12)');
      scrim.addColorStop(0.48, 'rgba(6, 10, 22, 0.22)');
      scrim.addColorStop(0.74, 'rgba(6, 10, 22, 0.78)');
      scrim.addColorStop(1, 'rgba(4, 8, 18, 0.94)');
      ctx.fillStyle = scrim;
      ctx.fillRect(bx, by, bw, bh);
    } else {
      ctx.fillStyle = 'rgba(6, 12, 26, 0.45)';
      ctx.fillRect(bx, by + bh * 0.55, bw, bh * 0.45);
    }

    // Diagonal light-sweep flash during entry (t: 0.04..0.28)
    if (t >= 0.04 && t <= 0.28) {
      const sweepT = (t - 0.04) / 0.24;
      const sx = bx - 120 + sweepT * (bw + 240);
      ctx.save();
      ctx.globalAlpha = alpha * (1 - Math.abs(sweepT - 0.5) * 2) * 0.55;
      ctx.fillStyle = isFortress ? '#ffdd99' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(sx, by);
      ctx.lineTo(sx + 68, by);
      ctx.lineTo(sx + 18, by + bh);
      ctx.lineTo(sx - 50, by + bh);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Brief crimson/gold impact flash on fortress gun hit
    if (isFortress && t >= 0.26 && t <= 0.38) {
      const flashA = 1 - Math.abs((t - 0.32) / 0.06);
      ctx.fillStyle = `rgba(255, 190, 120, ${Math.max(0, flashA * 0.35)})`;
      ctx.fillRect(bx, by, bw, bh);
    }

    ctx.restore();

    // Double metallic frame borders
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 3, by + 3, bw - 6, bh - 6);

    // Top-left tactical mode tag pill
    const pillText = isFortress
      ? '◆ FORTRESS CANNON'
      : primaryCutin.defending
        ? '⛨ DEFENSIVE STAND'
        : `⚔ ${(primaryCutin.weaponTag ?? 'FLEET VOLLEY').toUpperCase()}`;
    ctx.fillStyle = isFortress ? 'rgba(140, 22, 28, 0.9)' : 'rgba(10, 20, 42, 0.86)';
    ctx.fillRect(bx + 12, by + 8, 168, 20);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 12, by + 8, 168, 20);
    ctx.fillStyle = accentColor;
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(pillText, bx + 20, by + 22);

    // Optional top-right queue counter badge (when Cut-In mode is 'all')
    if (cutinQueueLabel) {
      ctx.fillStyle = 'rgba(10, 20, 42, 0.84)';
      ctx.fillRect(bx + bw - 134, by + 8, 122, 20);
      ctx.strokeStyle = 'rgba(245, 215, 142, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + bw - 134, by + 8, 122, 20);
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 10.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(cutinQueueLabel, bx + bw - 73, by + 22);
    }

    // Portraits (left = attacker, right = defender)
    const pSize = Math.min(82, Math.max(58, bh - 56));
    const py = by + bh - pSize - 12;
    const pPad = 14;

    // Left portrait (attacker: named admiral, or faction generic admiral for fortress/planet)
    const atkFaction: Logh3FactionId = primaryCutin.attackerFaction ?? 0;
    const atkPortrait =
      !isFortress && primaryCutin.attackerAdmiralId !== undefined
        ? assets?.getAdmiralPortrait(primaryCutin.attackerAdmiralId, atkFaction)
        : assets?.getDefaultAdmiralPortrait(atkFaction);
    ctx.fillStyle = 'rgba(8, 14, 28, 0.92)';
    ctx.fillRect(bx + pPad, py, pSize, pSize);
    if (atkPortrait && atkPortrait.naturalWidth > 0) {
      ctx.drawImage(atkPortrait, bx + pPad, py, pSize, pSize);
    } else {
      const atkGlyph = isFortress ? '砲' : primaryCutin.attackerName.slice(0, 1) || '攻';
      ctx.fillStyle = isFortress ? '#ff7a59' : accentColor;
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(atkGlyph, bx + pPad + pSize / 2, py + pSize / 2 + 10);
    }
    ctx.strokeStyle = atkFaction === 1 ? '#ff9f68' : '#f5d78e';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx + pPad, py, pSize, pSize);

    // Right portrait (defender: named admiral, or faction generic admiral for fortress/planet)
    const defFaction: Logh3FactionId = primaryCutin.defenderFaction ?? (atkFaction === 0 ? 1 : 0);
    const defPortrait =
      primaryCutin.defenderAdmiralId !== undefined
        ? assets?.getAdmiralPortrait(primaryCutin.defenderAdmiralId, defFaction)
        : assets?.getDefaultAdmiralPortrait(defFaction);
    const rightPx = bx + bw - pPad - pSize;
    ctx.fillStyle = 'rgba(8, 14, 28, 0.92)';
    ctx.fillRect(rightPx, py, pSize, pSize);
    if (defPortrait && defPortrait.naturalWidth > 0) {
      ctx.drawImage(defPortrait, rightPx, py, pSize, pSize);
    } else {
      const defGlyph = (primaryCutin.defenderName ?? '守').slice(0, 1);
      ctx.fillStyle = primaryCutin.defending ? '#a8f9c8' : '#ffb4a2';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(defGlyph, rightPx + pSize / 2, py + pSize / 2 + 10);
    }
    ctx.strokeStyle = primaryCutin.defending ? '#60d394' : '#ff6b6b';
    ctx.lineWidth = 2;
    ctx.strokeRect(rightPx, py, pSize, pSize);

    // Center caption: Quote + Action + Animated Damage Roll-up
    const centerX = bx + bw / 2;
    const quote = pickCutinQuote(primaryCutin);
    ctx.fillStyle = '#fff8dc';
    ctx.font = 'bold 14.5px "Noto Serif TC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(quote, centerX, by + bh - 58);

    const actionLabel = isFortress
      ? `◆ ${primaryCutin.attackerName}  ▶  ${primaryCutin.defenderName ?? '敵艦隊'}`
      : `${primaryCutin.attackerName}  ⚔  ${primaryCutin.defenderName ?? '敵艦隊'}`;
    ctx.fillStyle = '#dbeafe';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.fillText(actionLabel, centerX, by + bh - 36);

    // Animated damage roll-up (0 -> damage during t: 0.24..0.64)
    const dmgTarget = primaryCutin.damage ?? 0;
    const rollT = Math.max(0, Math.min(1, (t - 0.22) / 0.4));
    const shownDmg = Math.round(dmgTarget * (1 - Math.pow(1 - rollT, 2)));
    const defNote = primaryCutin.defending ? '（防禦減傷）' : '';
    ctx.fillStyle = isFortress ? '#ff9b85' : primaryCutin.defending ? '#a8f9c8' : '#ffd166';
    ctx.font = 'bold 13.5px monospace';
    ctx.fillText(
      `戰損 -${shownDmg.toLocaleString()} 艘 ${defNote}`,
      centerX,
      by + bh - 14,
    );
    ctx.restore();
  }
}

function drawMinimap(
  ctx: CanvasRenderingContext2D,
  engine: Logh3BattleEngine,
  viewW: number,
  viewH: number,
  opts: Logh3RenderOptions,
): void {
  const size = 128;
  const pad = 14;
  const mx = viewW - size - pad;
  const my = viewH - size - pad;
  const { palette, viewerFaction, revealEnemies } = opts;

  ctx.fillStyle = palette.surfaceDark;
  ctx.fillRect(mx, my, size, size);
  ctx.strokeStyle = palette.metal;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(mx, my, size, size);

  const sx = size / engine.map.worldW;
  const sy = size / engine.map.worldH;

  // Minimap blocked tiles (sampled every 2 tiles for speed)
  ctx.fillStyle = 'rgba(130, 148, 178, 0.45)';
  for (let r = 0; r < engine.map.rows; r += 2) {
    for (let c = 0; c < engine.map.cols; c += 2) {
      if (!engine.map.isTileBlocked(c, r)) continue;
      ctx.fillRect(mx + c * engine.map.tileW * sx, my + r * engine.map.tileH * sy, 2, 2);
    }
  }

  // Minimap fleets
  for (const fleet of engine.fleets) {
    if (!fleet.alive) continue;
    const isFriendly = fleet.faction === viewerFaction;
    const intel = isFriendly || revealEnemies ? 3 : engine.getIntelLevel(viewerFaction, fleet.id);
    if (intel === 0) continue;
    ctx.fillStyle = isFriendly ? palette.friendlyColor : intel === 1 ? palette.radarBlip : palette.enemyColor;
    ctx.fillRect(mx + fleet.x * sx - 2, my + fleet.y * sy - 2, 4, 4);
  }
}
