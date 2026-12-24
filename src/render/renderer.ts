import type { BattleSimulation } from '../engine/simulation';
import { getDivisionFlagship } from '../engine/division';
import { dist } from '../engine/math';
import type { FormationEntity } from '../types';
import { TacticalCamera } from './camera';
import { EffectLayer } from './effects';
import { TrailSystem } from './particles';
import {
  drawNavalBackground,
  drawNavalEntity,
  drawNavalImpact,
  drawNavalProjectile,
  drawNavalTrail,
} from './skins/navalSkin';
import {
  drawLandBackground,
  drawLandEntity,
  drawLandImpact,
  drawLandProjectile,
  drawLandTrail,
} from './skins/landSkin';
import {
  drawSpaceBackground,
  drawSpaceEntity,
  drawSpaceImpact,
  drawSpaceProjectile,
  drawSpaceTrail,
} from './skins/spaceSkin';

export interface RenderOptions {
  showNameplates: boolean;
  showRangeRings: boolean;
  showOffscreenIndicators: boolean;
}

export class TacticalRenderer {
  public trails = new TrailSystem();
  public effects = new EffectLayer();
  private unsubscribe: (() => void) | null = null;
  public options: RenderOptions = {
    showNameplates: true,
    showRangeRings: true,
    showOffscreenIndicators: true,
  };

  /** Start drawing a new battle: drop leftovers and listen to its cues. */
  public attach(sim: BattleSimulation): void {
    this.unsubscribe?.();
    this.trails.clear();
    this.effects.clear();
    this.unsubscribe = sim.visuals.subscribe(this.effects.handleCue);
  }

  public render(
    ctx: CanvasRenderingContext2D,
    canvasW: number,
    canvasH: number,
    sim: BattleSimulation,
    camera: TacticalCamera,
    selectedId: string | null,
    divisionMode: boolean,
  ): void {
    const scale = camera.getScalePxPerMeter(canvasW);
    const domain = sim.pack.rules.domain;

    // 1. Background & Terrain
    if (domain === 'naval') {
      drawNavalBackground(ctx, canvasW, canvasH, camera.x, camera.y, scale, sim.time, sim.scenario.terrain);
    } else if (domain === 'land') {
      drawLandBackground(ctx, canvasW, canvasH, camera.x, camera.y, scale, sim.scenario.terrain);
    } else {
      drawSpaceBackground(ctx, canvasW, canvasH, camera.x, camera.y, scale, sim.scenario.terrain);
    }

    // 2. Wakes / Dust / Ion Trails
    for (const ent of sim.entities) {
      const nodes = this.trails.getTrail(ent.id);
      if (nodes.length === 0) continue;
      if (domain === 'naval') {
        drawNavalTrail(ctx, nodes, camera.x, camera.y, canvasW, canvasH, scale);
      } else if (domain === 'land') {
        drawLandTrail(ctx, nodes, camera.x, camera.y, canvasW, canvasH, scale);
      } else {
        drawSpaceTrail(ctx, nodes, ent.faction, camera.x, camera.y, canvasW, canvasH, scale);
      }
    }

    // 3. Selected Unit Range Ring, Waypoints, and Target Dashed Line
    const selected = selectedId ? sim.getEntity(selectedId) ?? null : null;
    if (selected && selected.alive) {
      const sp = camera.worldToScreen(selected.transform.x, selected.transform.y, canvasW, canvasH);

      if (this.options.showRangeRings && selected.weapons.length > 0) {
        const primarySpec = sim.pack.weapons[selected.weapons[0].weaponId];
        if (primarySpec) {
          const rPx = primarySpec.range * scale;
          if (rPx > 14 && rPx < Math.max(canvasW, canvasH) * 2.5) {
            ctx.save();
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.18)';
            ctx.lineWidth = 1;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, rPx, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Multi-waypoint dashed path (show flagship path in division mode)
      const pathOwner = divisionMode
        ? getDivisionFlagship(selected.divisionId, sim.entities) ?? selected
        : selected;
      if (pathOwner.orders.waypoints.length > 0) {
        const ownerSp = camera.worldToScreen(pathOwner.transform.x, pathOwner.transform.y, canvasW, canvasH);
        ctx.save();
        ctx.strokeStyle = divisionMode ? 'rgba(56, 189, 248, 0.9)' : 'rgba(250, 204, 21, 0.9)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ownerSp.x, ownerSp.y);
        for (const wp of pathOwner.orders.waypoints) {
          const wpS = camera.worldToScreen(wp.x, wp.y, canvasW, canvasH);
          ctx.lineTo(wpS.x, wpS.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        pathOwner.orders.waypoints.forEach((wp, idx) => {
          const wpS = camera.worldToScreen(wp.x, wp.y, canvasW, canvasH);
          ctx.fillStyle = divisionMode ? '#38bdf8' : '#facc15';
          ctx.beginPath();
          ctx.arc(wpS.x, wpS.y, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#07131e';
          ctx.font = '700 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(idx + 1), wpS.x, wpS.y + 3.5);
        });
        ctx.restore();
      }

      // Target dashed line + reticle
      const targetId = selected.orders.targetEntityId;
      const target = targetId ? sim.getEntity(targetId) : null;
      if (target && target.alive) {
        const tp = camera.worldToScreen(target.transform.x, target.transform.y, canvasW, canvasH);
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y);
        ctx.lineTo(tp.x, tp.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Target lock brackets
        const br = 16;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tp.x - br, tp.y - br + 6); ctx.lineTo(tp.x - br, tp.y - br); ctx.lineTo(tp.x - br + 6, tp.y - br);
        ctx.moveTo(tp.x + br - 6, tp.y - br); ctx.lineTo(tp.x + br, tp.y - br); ctx.lineTo(tp.x + br, tp.y - br + 6);
        ctx.moveTo(tp.x - br, tp.y + br - 6); ctx.lineTo(tp.x - br, tp.y + br); ctx.lineTo(tp.x - br + 6, tp.y + br);
        ctx.moveTo(tp.x + br - 6, tp.y + br); ctx.lineTo(tp.x + br, tp.y + br); ctx.lineTo(tp.x + br, tp.y + br - 6);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 4. Entities
    for (const ent of sim.entities) {
      const p = camera.worldToScreen(ent.transform.x, ent.transform.y, canvasW, canvasH);
      if (p.x < -120 || p.x > canvasW + 120 || p.y < -120 || p.y > canvasH + 120) continue;

      const isSel = ent.id === selectedId || (divisionMode && selected !== null && ent.divisionId === selected.divisionId);
      if (domain === 'naval') {
        drawNavalEntity(ctx, ent, p.x, p.y, scale, isSel, sim.time);
      } else if (domain === 'land') {
        drawLandEntity(ctx, ent, p.x, p.y, scale, isSel);
      } else {
        drawSpaceEntity(ctx, ent, p.x, p.y, scale, isSel);
      }

      if (this.options.showNameplates) {
        this.drawNameplate(ctx, ent, p.x, p.y, scale, isSel, sim);
      }
    }

    // 5. Projectiles
    for (const proj of sim.projectiles) {
      const p = camera.worldToScreen(proj.x, proj.y, canvasW, canvasH);
      if (p.x < -40 || p.x > canvasW + 40 || p.y < -40 || p.y > canvasH + 40) continue;
      if (domain === 'naval') drawNavalProjectile(ctx, proj, p.x, p.y, scale);
      else if (domain === 'land') drawLandProjectile(ctx, proj, p.x, p.y);
      else drawSpaceProjectile(ctx, proj, p.x, p.y);
    }

    // 6. Impacts & Explosions
    for (const fx of this.effects.impacts) {
      const p = camera.worldToScreen(fx.x, fx.y, canvasW, canvasH);
      if (p.x < -80 || p.x > canvasW + 80 || p.y < -80 || p.y > canvasH + 80) continue;
      if (domain === 'naval') drawNavalImpact(ctx, fx, p.x, p.y, scale);
      else if (domain === 'land') drawLandImpact(ctx, fx, p.x, p.y, scale);
      else drawSpaceImpact(ctx, fx, p.x, p.y, scale);
    }

    // 7. Floating Combat Feedback Texts (貫通 / 跳彈 / 破陣 / 爆沈)
    for (const ft of this.effects.texts) {
      const p = camera.worldToScreen(ft.x, ft.y, canvasW, canvasH);
      const t = ft.age / ft.duration;
      const alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const lift = t * 28;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `700 ${Math.round(13 * ft.scale)}px var(--font-sans, sans-serif)`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(7, 13, 22, 0.85)';
      ctx.strokeText(ft.text, p.x, p.y - lift);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, p.x, p.y - lift);
      ctx.restore();
    }

    // 8. Offscreen Enemy Indicators (like 蒼海艦隊戰 edge markers: "敵 20km ▲")
    if (this.options.showOffscreenIndicators && selected) {
      this.drawOffscreenIndicators(ctx, canvasW, canvasH, sim, camera, selected);
    }
  }

  private drawNameplate(
    ctx: CanvasRenderingContext2D,
    ent: FormationEntity,
    sx: number,
    sy: number,
    scale: number,
    isSel: boolean,
    sim: BattleSimulation,
  ): void {
    const offset = Math.max(15, Math.max(ent.geometry.currentLength, ent.geometry.currentWidth) * scale * 0.45 + 10);
    ctx.save();
    ctx.font = `${isSel ? '700' : '500'} 11px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
    ctx.textAlign = 'center';
    const label = ent.alive
      ? ent.stance.isDisordered
        ? `${ent.name} [混亂]`
        : ent.name
      : `${ent.name} (${sim.pack.rules.labels.statusDestroyed})`;

    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(6, 12, 20, 0.82)';
    ctx.strokeText(label, sx, sy + offset);
    ctx.fillStyle = !ent.alive
      ? '#94a3b8'
      : ent.faction === 'blue'
        ? isSel ? '#fde047' : '#e0f2fe'
        : '#fca5a5';
    ctx.fillText(label, sx, sy + offset);

    // Mini integrity bar
    if (ent.alive) {
      const bw = 28;
      const bh = 3;
      const bx = sx - bw * 0.5;
      const by = sy + offset + 4;
      const hpFrac = ent.stats.integrity / Math.max(1, ent.stats.maxIntegrity);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = ent.faction === 'blue' ? (hpFrac > 0.4 ? '#38bdf8' : '#f59e0b') : '#ef4444';
      ctx.fillRect(bx, by, bw * hpFrac, bh);
    }
    ctx.restore();
  }

  private drawOffscreenIndicators(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: BattleSimulation,
    camera: TacticalCamera,
    refUnit: FormationEntity,
  ): void {
    const padX = 56;
    const padTop = 108;
    const padBottom = 185;
    const enemies = sim.entities.filter((e) => e.alive && e.faction !== refUnit.faction);

    let shown = 0;
    for (const enemy of enemies) {
      if (shown >= 5) break;
      const p = camera.worldToScreen(enemy.transform.x, enemy.transform.y, w, h);
      if (p.x >= 24 && p.x <= w - 24 && p.y >= 70 && p.y <= h - 150) continue;

      const angle = Math.atan2(p.y - h * 0.5, p.x - w * 0.5);
      const ex = Math.max(padX, Math.min(w - padX, p.x));
      const ey = Math.max(padTop, Math.min(h - padBottom, p.y));
      const d = dist(refUnit.transform, enemy.transform);
      const dText = sim.formatDistance(d);

      ctx.save();
      ctx.translate(ex, ey);
      ctx.fillStyle = '#f87171';
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, -4.5);
      ctx.lineTo(-4, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.font = '600 11px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(7, 13, 22, 0.85)';
      const txt = `敵 ${enemy.name} ${dText}`;
      ctx.strokeText(txt, 0, 16);
      ctx.fillStyle = '#fca5a5';
      ctx.fillText(txt, 0, 16);
      ctx.restore();
      shown++;
    }
  }
}
