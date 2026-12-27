import type { BattleSimulation } from '../engine/simulation';
import { getDivisionFlagship } from '../engine/division';
import { dist } from '../engine/math';
import type { FactionId, FormationEntity } from '../types';
import { TacticalCamera } from './camera';
import { indicatorSafeArea, layoutIndicator } from './indicatorLayout';
import { layoutNameplates, NAMEPLATE_PRIORITY, type NameplateCandidate } from './nameplateLayout';
import { drawMinimap } from './minimap';
import { collectFogContacts, fogContactLabel } from './fogView';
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
  drawSpaceFleet,
  drawSpaceImpact,
  drawSpaceProjectile,
  drawSpaceTrail,
} from './skins/spaceSkin';
import { getDomainPalette, setRenderTheme, type DomainPalette, type RenderTheme } from './theme';

export interface RenderOptions {
  showNameplates: boolean;
  showRangeRings: boolean;
  showOffscreenIndicators: boolean;
}

const NAMEPLATE_TEXT_BASELINE = 11;
const NAMEPLATE_BAR_WIDTH = 28;
const NAMEPLATE_BOX_HEIGHT = 18;

export interface DeploymentZoneBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Bounding box of a faction's alive units, expanded and clamped to the world. */
export function deploymentZoneBounds(
  entities: readonly FormationEntity[],
  faction: FactionId,
  worldWidth: number,
  worldHeight: number,
  expand: number,
): DeploymentZoneBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const ent of entities) {
    if (!ent.alive || ent.faction !== faction) continue;
    found = true;
    if (ent.transform.x < minX) minX = ent.transform.x;
    if (ent.transform.x > maxX) maxX = ent.transform.x;
    if (ent.transform.y < minY) minY = ent.transform.y;
    if (ent.transform.y > maxY) maxY = ent.transform.y;
  }
  if (!found) return null;

  const ww = Math.max(0, worldWidth);
  const wh = Math.max(0, worldHeight);
  const pad = Math.max(0, expand);
  const x0 = Math.max(0, Math.min(ww, minX - pad));
  const y0 = Math.max(0, Math.min(wh, minY - pad));
  const x1 = Math.max(0, Math.min(ww, maxX + pad));
  const y1 = Math.max(0, Math.min(wh, maxY + pad));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

export class TacticalRenderer {
  public trails = new TrailSystem();
  public effects = new EffectLayer();
  private unsubscribe: (() => void) | null = null;
  private bgImgCache = new Map<string, HTMLImageElement>();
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

  /** Switch the Canvas palette between the dark tactical theme and the paper war-map theme. */
  public setTheme(theme: RenderTheme): void {
    setRenderTheme(theme);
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
    const visualDomain = sim.pack.presentation?.skin === 'space-opera' ? 'space' : domain;
    const palette = getDomainPalette(visualDomain);

    // World layers follow the camera shake; screen-space UI (minimap, indicators) does not.
    const shake = camera.getShakeOffset();
    ctx.save();
    if (shake.x !== 0 || shake.y !== 0) ctx.translate(shake.x, shake.y);

    // 1. Background & Terrain
    if (visualDomain === 'naval') {
      drawNavalBackground(ctx, canvasW, canvasH, camera.x, camera.y, scale, sim.time, sim.scenario.terrain);
    } else if (visualDomain === 'land') {
      drawLandBackground(ctx, canvasW, canvasH, camera.x, camera.y, scale, sim.scenario.terrain);
    } else {
      drawSpaceBackground(ctx, canvasW, canvasH, camera.x, camera.y, scale, sim.scenario.terrain);
    }

    // 1a. Custom uploaded/bound background image (per-scenario override first, then pack default)
    const customBgId =
      sim.pack.presentation?.backgrounds?.[sim.scenario.id] ??
      sim.pack.presentation?.backgrounds?.default;
    const customBgUri = customBgId ? sim.pack.assets?.[customBgId]?.uri : undefined;
    if (customBgUri && typeof Image !== 'undefined') {
      let img = this.bgImgCache.get(customBgUri);
      if (!img) {
        img = new Image();
        img.src = customBgUri;
        this.bgImgCache.set(customBgUri, img);
      }
      if (img.complete && img.naturalWidth > 0) {
        ctx.save();
        const imgAspect = img.naturalWidth / img.naturalHeight;
        const viewAspect = canvasW / Math.max(1, canvasH);
        let dw = canvasW;
        let dh = canvasH;
        let dx = 0;
        let dy = 0;
        if (imgAspect > viewAspect) {
          dw = canvasH * imgAspect;
          dx = (canvasW - dw) / 2;
        } else {
          dh = canvasW / imgAspect;
          dy = (canvasH - dh) / 2;
        }
        ctx.globalAlpha = 0.62;
        ctx.drawImage(img, dx, dy, dw, dh);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(4, 10, 20, 0.28)';
        ctx.fillRect(0, 0, canvasW, canvasH);
        ctx.restore();
      }
    }

    const activeSkin = sim.pack.presentation?.skin;
    if (activeSkin === 'parchment') {
      ctx.save();
      ctx.fillStyle = 'rgba(218, 195, 148, 0.22)';
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.restore();
    } else if (activeSkin === 'crt') {
      ctx.save();
      ctx.fillStyle = 'rgba(8, 36, 22, 0.2)';
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      for (let y = 0; y < canvasH; y += 4) {
        ctx.fillRect(0, y, canvasW, 1);
      }
      ctx.restore();
    }

    // 1b. World boundary, safe margin and deployment zones (under the entities)
    this.drawWorldBounds(ctx, canvasW, canvasH, sim, camera, palette);

    // 1c. Strategic objective zones (retreat beacons, hold points)
    this.drawObjectiveZones(ctx, canvasW, canvasH, sim, camera, scale);

    // 2. Wakes / Dust / Ion Trails
    for (const ent of sim.entities) {
      if (ent.faction !== 'blue' && !sim.isEnemySpotted(ent.id)) continue;
      const nodes = this.trails.getTrail(ent.id);
      if (nodes.length === 0) continue;
      if (visualDomain === 'naval') {
        drawNavalTrail(ctx, nodes, camera.x, camera.y, canvasW, canvasH, scale);
      } else if (visualDomain === 'land') {
        drawLandTrail(ctx, nodes, camera.x, camera.y, canvasW, canvasH, scale);
      } else {
        drawSpaceTrail(ctx, nodes, ent.faction, camera.x, camera.y, canvasW, canvasH, scale);
      }
    }

    // 2.8 Deployment-phase overview of all blue preset/historical tactical routes
    if (sim.phase === 'deployment') {
      ctx.save();
      ctx.strokeStyle = palette.waypointDivision;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      for (const ent of sim.entities) {
        if (!ent.alive || ent.faction !== 'blue' || ent.orders.waypoints.length === 0) continue;
        if (selectedId && ent.id === selectedId) continue;
        const startS = camera.worldToScreen(ent.transform.x, ent.transform.y, canvasW, canvasH);
        ctx.beginPath();
        ctx.moveTo(startS.x, startS.y);
        let prevS = startS;
        for (const wp of ent.orders.waypoints) {
          const wpS = camera.worldToScreen(wp.x, wp.y, canvasW, canvasH);
          ctx.lineTo(wpS.x, wpS.y);
          prevS = wpS;
        }
        ctx.stroke();
        // Small arrowhead at final waypoint
        const lastWp = ent.orders.waypoints[ent.orders.waypoints.length - 1];
        const prevWp =
          ent.orders.waypoints.length >= 2
            ? ent.orders.waypoints[ent.orders.waypoints.length - 2]
            : ent.transform;
        const ang = Math.atan2(lastWp.y - prevWp.y, lastWp.x - prevWp.x);
        ctx.setLineDash([]);
        ctx.fillStyle = palette.waypointDivision;
        ctx.beginPath();
        ctx.moveTo(prevS.x + Math.cos(ang) * 7, prevS.y + Math.sin(ang) * 7);
        ctx.lineTo(prevS.x + Math.cos(ang + 2.5) * 6, prevS.y + Math.sin(ang + 2.5) * 6);
        ctx.lineTo(prevS.x + Math.cos(ang - 2.5) * 6, prevS.y + Math.sin(ang - 2.5) * 6);
        ctx.closePath();
        ctx.fill();
        ctx.setLineDash([5, 5]);
      }
      ctx.restore();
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
            ctx.strokeStyle = palette.rangeRing;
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
        ctx.strokeStyle = divisionMode ? palette.waypointDivision : palette.waypoint;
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
          ctx.fillStyle = divisionMode ? palette.waypointDivision : palette.waypoint;
          ctx.beginPath();
          ctx.arc(wpS.x, wpS.y, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = palette.waypointNumber;
          ctx.font = '700 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(idx + 1), wpS.x, wpS.y + 3.5);
        });
        ctx.restore();
      }

      // Target dashed line + reticle (an unspotted enemy sits at its last-known position)
      const targetId = selected.orders.targetEntityId;
      const target = targetId ? sim.getEntity(targetId) : null;
      if (target && target.alive) {
        let targetPoint: { x: number; y: number } | null = { x: target.transform.x, y: target.transform.y };
        if (target.faction !== 'blue' && !sim.isEnemySpotted(target.id)) {
          const lastKnown = sim.getLastKnownEnemy(target.id);
          targetPoint = lastKnown ? { x: lastKnown.x, y: lastKnown.y } : null;
        }
        const tp = targetPoint ? camera.worldToScreen(targetPoint.x, targetPoint.y, canvasW, canvasH) : null;
        if (tp) {
          ctx.save();
          ctx.strokeStyle = palette.targetLine;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(tp.x, tp.y);
          ctx.stroke();
          ctx.setLineDash([]);

          // Target lock brackets
          const br = 16;
          ctx.strokeStyle = palette.targetBracket;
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
    }

    // 4. Entities
    const nameplates: Array<{ candidate: NameplateCandidate; ent: FormationEntity; isSel: boolean }> = [];
    for (const ent of sim.entities) {
      if (ent.faction !== 'blue' && !sim.isEnemySpotted(ent.id)) continue;
      const p = camera.worldToScreen(ent.transform.x, ent.transform.y, canvasW, canvasH);
      if (p.x < -120 || p.x > canvasW + 120 || p.y < -120 || p.y > canvasH + 120) continue;

      const isSel = ent.id === selectedId || (divisionMode && selected !== null && ent.divisionId === selected.divisionId);
      const customSpriteUri = (() => {
        const assets = sim.pack.assets;
        if (!assets) return undefined;
        const exact = assets[`unit_${ent.templateId}`]?.uri;
        if (exact) return exact;
        // Fallback by unitClass & templateId keywords so historical preset ships/regiments inherit closest sprite
        const uc = (ent.unitClass || '').toLowerCase();
        const tid = (ent.templateId || '').toLowerCase();
        const domain = sim.pack.rules.domain;
        if (domain === 'naval') {
          if (uc === 'transport' || /transport|convoy|merchant/.test(tid)) return assets.unit_transport?.uri;
          if (uc === 'destroyer' || /destroyer|torpedo|gunboat|_dd\b/.test(tid)) return assets.unit_dd?.uri;
          if (uc === 'cruiser' || /cruiser|frigate|_ca\b|_cl\b/.test(tid)) return assets.unit_ca?.uri;
          return assets.unit_bb?.uri || assets.unit_ca?.uri;
        }
        if (domain === 'space') {
          if (/carrier/.test(uc) || /carrier/.test(tid)) return assets.unit_sp_carrier?.uri || assets.unit_dreadnought?.uri;
          if (/battlecruiser/.test(uc) || /battlecruiser/.test(tid)) return assets.unit_sp_battlecruiser?.uri || assets.unit_dreadnought?.uri;
          if (uc === 'frigate' || uc === 'destroyer' || /frigate|destroyer|corvette/.test(tid)) return assets.unit_frigate?.uri;
          return assets.unit_dreadnought?.uri || assets.unit_frigate?.uri;
        }
        // Land domain (skip LOGH space-opera land-physics pack so it keeps crisp vector fleet icons)
        if (sim.pack.presentation?.skin === 'space-opera') return undefined;
        if (uc === 'artillery' || /artillery|cannon|gun|mortar|catapult/.test(tid)) return assets.unit_artillery?.uri;
        if (uc === 'cavalry' || /cavalry|lancer|cuirassier|hussar|horse|knight/.test(tid)) return assets.unit_cavalry?.uri;
        if (/bow|archer|crossbow|skirmisher|rifle/.test(tid)) return assets.unit_longbowmen?.uri || assets.unit_infantry?.uri;
        return assets.unit_infantry?.uri;
      })();
      let drewCustomSprite = false;
      if (customSpriteUri && typeof Image !== 'undefined') {
        let spriteImg = this.bgImgCache.get(customSpriteUri);
        if (!spriteImg) {
          spriteImg = new Image();
          spriteImg.src = customSpriteUri;
          this.bgImgCache.set(customSpriteUri, spriteImg);
        }
        if (spriteImg.complete && spriteImg.naturalWidth > 0) {
          const drawSize = Math.max(
            32,
            Math.min(80, Math.max(ent.geometry.currentLength, ent.geometry.currentWidth) * scale * 1.18),
          );
          ctx.save();
          ctx.translate(p.x, p.y);
          if (!ent.alive) ctx.globalAlpha = 0.35;
          // Subtle faction ring under sprite for instant IFF readability
          ctx.beginPath();
          ctx.arc(0, 0, drawSize * 0.46, 0, Math.PI * 2);
          ctx.strokeStyle =
            ent.faction === 'blue'
              ? isSel
                ? 'rgba(56, 189, 248, 0.92)'
                : 'rgba(56, 189, 248, 0.48)'
              : isSel
                ? 'rgba(248, 113, 113, 0.92)'
                : 'rgba(248, 113, 113, 0.48)';
          ctx.lineWidth = isSel ? 2.4 : 1.4;
          ctx.stroke();
          ctx.rotate(ent.transform.angle);
          ctx.drawImage(spriteImg, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
          ctx.restore();
          drewCustomSprite = true;
        }
      }

      if (!drewCustomSprite) {
        if (visualDomain === 'naval') {
          drawNavalEntity(ctx, ent, p.x, p.y, scale, isSel, sim.time);
        } else if (visualDomain === 'land') {
          drawLandEntity(ctx, ent, p.x, p.y, scale, isSel);
        } else if (domain === 'land') {
          // Land formations under the space skin: each unit is a whole fleet, not one ship.
          drawSpaceFleet(ctx, ent, p.x, p.y, scale, isSel);
        } else {
          drawSpaceEntity(ctx, ent, p.x, p.y, scale, isSel);
        }
      }

      // Directional armor arc (selected unit) & flank/rear hit warning flash
      if (ent.alive) {
        const arcR = Math.max(22, Math.max(ent.geometry.currentLength, ent.geometry.currentWidth) * scale * 0.72 + 6);
        const heading = ent.transform.angle;
        if (isSel) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(heading);
          // Front strong armor arc (±52°)
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, arcR, -0.9, 0.9);
          ctx.stroke();
          // Flank/Rear vulnerable dashed arc
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.42)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, arcR, 1.0, Math.PI * 2 - 1.0);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
        const recentHit = ent.lastHitArc && sim.time - ent.lastHitArc.time < 1.35 ? ent.lastHitArc : null;
        if (recentHit && recentHit.arc !== 'front') {
          const alpha = Math.max(0.15, 1 - (sim.time - recentHit.time) / 1.35);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(heading);
          ctx.strokeStyle = recentHit.arc === 'rear' ? `rgba(253, 224, 71, ${alpha})` : `rgba(251, 146, 60, ${alpha})`;
          ctx.lineWidth = 4;
          if (recentHit.arc === 'rear') {
            ctx.beginPath();
            ctx.arc(0, 0, arcR + 4, Math.PI - 0.85, Math.PI + 0.85);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(0, 0, arcR + 4, 0.95, Math.PI - 0.95);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, 0, arcR + 4, -Math.PI + 0.95, -0.95);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      if (this.options.showNameplates) {
        const label = this.nameplateLabel(ent, sim);
        ctx.save();
        ctx.font = this.nameplateFont(isSel);
        const boxWidth = Math.max(NAMEPLATE_BAR_WIDTH, ctx.measureText(label).width);
        ctx.restore();
        nameplates.push({
          ent,
          isSel,
          candidate: {
            id: ent.id,
            x: p.x,
            y: p.y + this.nameplateOffset(ent, scale) - NAMEPLATE_TEXT_BASELINE,
            width: boxWidth,
            height: NAMEPLATE_BOX_HEIGHT,
            priority: isSel
              ? NAMEPLATE_PRIORITY.selected
              : ent.divisionRoleIndex === 0
                ? NAMEPLATE_PRIORITY.flagship
                : NAMEPLATE_PRIORITY.other,
            alwaysVisible: isSel,
          },
        });
      }
    }

    if (nameplates.length > 0) {
      const placements = layoutNameplates(nameplates.map((n) => n.candidate), camera.getViewport());
      const metaById = new Map(nameplates.map((n) => [n.candidate.id, n]));
      const visible = placements
        .filter((placement) => placement.visible && metaById.has(placement.id))
        .sort((a, b) => (metaById.get(a.id)?.candidate.priority ?? 0) - (metaById.get(b.id)?.candidate.priority ?? 0));
      for (const placement of visible) {
        const meta = metaById.get(placement.id);
        if (!meta) continue;
        this.drawNameplate(ctx, meta.ent, placement.x, placement.y + NAMEPLATE_TEXT_BASELINE, meta.isSel, sim, palette);
      }
    }

    // 4b. Wavering countdown warnings (morale collapse prediction)
    this.drawWaveringWarnings(ctx, canvasW, canvasH, sim, camera, scale, palette);

    // 4c. Last-known enemy ghost markers (fog of war)
    this.drawFogContacts(ctx, canvasW, canvasH, sim, camera, palette, selectedId);

    // 5. Projectiles
    for (const proj of sim.projectiles) {
      const p = camera.worldToScreen(proj.x, proj.y, canvasW, canvasH);
      if (p.x < -40 || p.x > canvasW + 40 || p.y < -40 || p.y > canvasH + 40) continue;
      if (visualDomain === 'naval') drawNavalProjectile(ctx, proj, p.x, p.y, scale);
      else if (visualDomain === 'land') drawLandProjectile(ctx, proj, p.x, p.y);
      else drawSpaceProjectile(ctx, proj, p.x, p.y);
    }

    // 6. Impacts & Explosions
    for (const fx of this.effects.impacts) {
      const p = camera.worldToScreen(fx.x, fx.y, canvasW, canvasH);
      if (p.x < -80 || p.x > canvasW + 80 || p.y < -80 || p.y > canvasH + 80) continue;
      if (visualDomain === 'naval') drawNavalImpact(ctx, fx, p.x, p.y, scale);
      else if (visualDomain === 'land') drawLandImpact(ctx, fx, p.x, p.y, scale);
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
      ctx.strokeStyle = palette.floatingTextStroke;
      ctx.strokeText(ft.text, p.x, p.y - lift);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, p.x, p.y - lift);
      ctx.restore();
    }

    // End of the shaken world layer.
    ctx.restore();

    // 8. Offscreen Enemy Indicators (screen-space, not shaken)
    if (this.options.showOffscreenIndicators && selected) {
      this.drawOffscreenIndicators(ctx, canvasW, canvasH, sim, camera, selected, palette);
    }
    this.drawOffscreenObjectives(ctx, canvasW, canvasH, sim, camera);

    // 9. Minimap (drawn last, above the world and offscreen indicators)
    drawMinimap(ctx, sim, camera, selectedId);
  }

  private nameplateLabel(ent: FormationEntity, sim: BattleSimulation): string {
    return ent.alive
      ? ent.stance.isDisordered
        ? `${ent.name} [混亂]`
        : ent.name
      : `${ent.name} (${sim.pack.rules.labels.statusDestroyed})`;
  }

  private nameplateFont(isSel: boolean): string {
    return `${isSel ? '700' : '500'} 11px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
  }

  private nameplateOffset(ent: FormationEntity, scale: number): number {
    return Math.max(15, Math.max(ent.geometry.currentLength, ent.geometry.currentWidth) * scale * 0.45 + 10);
  }

  private drawNameplate(
    ctx: CanvasRenderingContext2D,
    ent: FormationEntity,
    sx: number,
    sy: number,
    isSel: boolean,
    sim: BattleSimulation,
    palette: DomainPalette,
  ): void {
    ctx.save();
    ctx.font = this.nameplateFont(isSel);
    ctx.textAlign = 'center';
    const label = this.nameplateLabel(ent, sim);

    ctx.lineWidth = 3;
    ctx.strokeStyle = palette.nameplateStroke;
    ctx.strokeText(label, sx, sy);
    ctx.fillStyle = !ent.alive
      ? palette.nameplateDead
      : ent.faction === 'blue'
        ? isSel ? palette.nameplateBlueSelected : palette.nameplateBlue
        : palette.nameplateRed;
    ctx.fillText(label, sx, sy);

    // Mini integrity bar
    if (ent.alive) {
      const bw = 28;
      const bh = 3;
      const bx = sx - bw * 0.5;
      const by = sy + 4;
      const hpFrac = ent.stats.integrity / Math.max(1, ent.stats.maxIntegrity);
      ctx.fillStyle = palette.nameplateBarBg;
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
    palette: DomainPalette,
  ): void {
    const viewport = camera.getViewport();
    const area = indicatorSafeArea(viewport);
    const enemies = sim.entities.filter((e) => e.alive && e.faction !== 'blue');

    let shown = 0;
    const placed: Array<{ x: number; y: number }> = [];
    for (const enemy of enemies) {
      if (shown >= 5) break;
      let point: { x: number; y: number } | null;
      let lastKnown = false;
      if (sim.isEnemySpotted(enemy.id)) {
        point = { x: enemy.transform.x, y: enemy.transform.y };
      } else {
        const known = sim.getLastKnownEnemy(enemy.id);
        point = known ? { x: known.x, y: known.y } : null;
        lastKnown = true;
      }
      if (!point) continue;
      const p = camera.worldToScreen(point.x, point.y, w, h);
      const layout = layoutIndicator(p, viewport);
      if (!layout) continue;

      // Indicators clamped to the same corner still need to stay readable.
      const ex = layout.ex;
      let ey = layout.ey;
      const stacked = (y: number) => placed.some((pt) => Math.abs(pt.x - ex) < 140 && Math.abs(pt.y - y) < 18);
      const step = ey <= area.top + 1 ? 18 : -18;
      let tries = 0;
      while (stacked(ey) && tries < 5) {
        const next = ey + step;
        if (next < area.top || next > area.bottom) break;
        ey = next;
        tries++;
      }
      if (stacked(ey)) continue;
      placed.push({ x: ex, y: ey });
      const labelY = Math.min(ey + 16, area.bottom);

      const d = dist(refUnit.transform, point);
      const dText = sim.formatDistance(d);

      ctx.save();
      ctx.translate(ex, ey);
      ctx.fillStyle = palette.offscreenArrow;
      ctx.save();
      ctx.rotate(layout.angle);
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, -4.5);
      ctx.lineTo(-4, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.restore();

      ctx.save();
      ctx.font = '600 11px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = layout.align;
      ctx.lineWidth = 3;
      ctx.strokeStyle = palette.offscreenStroke;
      const txt = lastKnown ? `敵 ${enemy.name}（最後接觸）${dText}` : `敵 ${enemy.name} ${dText}`;
      ctx.strokeText(txt, ex, labelY);
      ctx.fillStyle = palette.offscreenText;
      ctx.fillText(txt, ex, labelY);
      ctx.restore();
      shown++;
    }
  }

  /** Faded ghosts at the last-known position of enemies that slipped out of vision. */
  private drawFogContacts(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: BattleSimulation,
    camera: TacticalCamera,
    palette: DomainPalette,
    selectedId: string | null,
  ): void {
    const contacts = collectFogContacts(
      sim.entities,
      (id) => sim.isEnemySpotted(id),
      (id) => sim.getLastKnownEnemy(id),
      sim.time,
    );
    for (const contact of contacts) {
      if (contact.id === selectedId) continue;
      const p = camera.worldToScreen(contact.x, contact.y, w, h);
      if (p.x < -80 || p.x > w + 80 || p.y < -80 || p.y > h + 80) continue;

      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = palette.offscreenArrow;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 9);
      ctx.lineTo(p.x + 9, p.y);
      ctx.lineTo(p.x, p.y + 9);
      ctx.lineTo(p.x - 9, p.y);
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = palette.offscreenArrow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      const label = fogContactLabel(contact.name, contact.ageSec);
      ctx.font = '600 11px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = palette.offscreenStroke;
      ctx.strokeText(label, p.x, p.y - 14);
      ctx.fillStyle = palette.offscreenText;
      ctx.fillText(label, p.x, p.y - 14);
      ctx.restore();
    }
  }

  /** World boundary, 120 m safe margin and (during deployment) both deployment zones. */
  private drawObjectiveZones(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: BattleSimulation,
    camera: TacticalCamera,
    scale: number,
  ): void {
    const objs = sim.scenario.objectives;
    if (!objs || objs.length === 0) return;
    const states = sim.getObjectiveStates();

    for (const obj of objs) {
      if ((obj.kind !== 'escort' && obj.kind !== 'hold_point') || obj.x === undefined || obj.y === undefined || !obj.radius) {
        continue;
      }
      const p = camera.worldToScreen(obj.x, obj.y, w, h);
      const rPx = Math.max(18, obj.radius * scale);
      const isEscort = obj.kind === 'escort';
      const st = states.find((s) => s.id === obj.id);
      const pct = st ? Math.round(st.blue.progress * 100) : 0;
      const stroke = isEscort ? '#34d399' : '#fbbf24';
      const fill = isEscort ? 'rgba(52, 211, 153, 0.14)' : 'rgba(251, 191, 36, 0.14)';

      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, rPx, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(p.x - 10, p.y);
      ctx.lineTo(p.x + 10, p.y);
      ctx.moveTo(p.x, p.y - 10);
      ctx.lineTo(p.x, p.y + 10);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      const badge = `★ ${isEscort ? '撤退目標區' : '死守目標區'}：${obj.label}${pct > 0 ? ` (${pct}%)` : ''}`;
      ctx.font = '700 12px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
      const tw = ctx.measureText(badge).width;
      const bx = p.x - tw / 2 - 8;
      const by = p.y - rPx - 26;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(bx, by, tw + 16, 20);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, tw + 16, 20);
      ctx.fillStyle = stroke;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, p.x, by + 10);
      ctx.restore();
    }
  }

  private drawOffscreenObjectives(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: BattleSimulation,
    camera: TacticalCamera,
  ): void {
    const objs = sim.scenario.objectives;
    if (!objs || objs.length === 0) return;
    const safe = indicatorSafeArea(camera.getViewport());
    for (const obj of objs) {
      if ((obj.kind !== 'escort' && obj.kind !== 'hold_point') || obj.x === undefined || obj.y === undefined) {
        continue;
      }
      const p = camera.worldToScreen(obj.x, obj.y, w, h);
      if (p.x >= safe.left && p.x <= safe.right && p.y >= safe.top && p.y <= safe.bottom) continue;
      const cx = (safe.left + safe.right) * 0.5;
      const cy = (safe.top + safe.bottom) * 0.5;
      const ang = Math.atan2(p.y - cy, p.x - cx);
      const ix = Math.max(safe.left + 32, Math.min(safe.right - 32, p.x));
      const iy = Math.max(safe.top + 28, Math.min(safe.bottom - 28, p.y));
      const distText = sim.formatDistance(dist({ x: camera.x, y: camera.y }, { x: obj.x, y: obj.y }));
      const col = obj.kind === 'escort' ? '#34d399' : '#fbbf24';

      ctx.save();
      ctx.translate(ix, iy);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-8, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 7);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.font = '700 11px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
      ctx.fillStyle = col;
      ctx.textAlign = ix > cx ? 'right' : 'left';
      ctx.fillText(`★ ${obj.kind === 'escort' ? '撤退點' : '目標區'} ${distText}`, ix + (ix > cx ? -16 : 16), iy + 4);
      ctx.restore();
    }
  }

  private drawWorldBounds(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: BattleSimulation,
    camera: TacticalCamera,
    palette: DomainPalette,
  ): void {
    const { worldWidth, worldHeight, divisionSpacing } = sim.pack.rules;
    if (!(worldWidth > 0) || !(worldHeight > 0)) return;

    ctx.save();
    const tl = camera.worldToScreen(0, 0, w, h);
    const br = camera.worldToScreen(worldWidth, worldHeight, w, h);
    ctx.strokeStyle = palette.worldBoundary;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

    const margin = Math.min(120, worldWidth * 0.5, worldHeight * 0.5);
    const mtl = camera.worldToScreen(margin, margin, w, h);
    const mbr = camera.worldToScreen(worldWidth - margin, worldHeight - margin, w, h);
    ctx.strokeStyle = palette.safeMargin;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(mtl.x, mtl.y, mbr.x - mtl.x, mbr.y - mtl.y);
    ctx.setLineDash([]);

    if (sim.phase === 'deployment') {
      const expand = Math.max(240, divisionSpacing * 1.8);
      const zones: Array<{
        faction: FactionId;
        label: string;
        fill: string;
        stroke: string;
        text: string;
      }> = [
        {
          faction: 'blue',
          label: '我方部署區',
          fill: palette.deploymentBlueFill,
          stroke: palette.deploymentBlueStroke,
          text: palette.deploymentBlueLabel,
        },
        {
          faction: 'red',
          label: '敵方部署區',
          fill: palette.deploymentRedFill,
          stroke: palette.deploymentRedStroke,
          text: palette.deploymentRedLabel,
        },
      ];
      ctx.font = '600 12px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      for (const zone of zones) {
        const bounds = deploymentZoneBounds(sim.entities, zone.faction, worldWidth, worldHeight, expand);
        if (!bounds) continue;
        const ztl = camera.worldToScreen(bounds.x, bounds.y, w, h);
        const zbr = camera.worldToScreen(bounds.x + bounds.width, bounds.y + bounds.height, w, h);
        const zw = zbr.x - ztl.x;
        const zh = zbr.y - ztl.y;
        ctx.fillStyle = zone.fill;
        ctx.fillRect(ztl.x, ztl.y, zw, zh);
        ctx.strokeStyle = zone.stroke;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([7, 5]);
        ctx.strokeRect(ztl.x, ztl.y, zw, zh);
        ctx.setLineDash([]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = palette.textStroke;
        ctx.strokeText(zone.label, ztl.x + 8, ztl.y + 18);
        ctx.fillStyle = zone.text;
        ctx.fillText(zone.label, ztl.x + 8, ztl.y + 18);
      }
    }
    ctx.restore();
  }

  /** Pulsing ring + countdown above each unit whose morale is about to break. */
  private drawWaveringWarnings(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: BattleSimulation,
    camera: TacticalCamera,
    scale: number,
    palette: DomainPalette,
  ): void {
    for (const ent of sim.entities) {
      if (!ent.alive || !(ent.wavering > 0)) continue;
      if (ent.faction !== 'blue' && !sim.isEnemySpotted(ent.id)) continue;
      const p = camera.worldToScreen(ent.transform.x, ent.transform.y, w, h);
      if (p.x < -80 || p.x > w + 80 || p.y < -80 || p.y > h + 80) continue;

      const pulse = 0.55 + 0.35 * Math.sin(sim.time * 6);
      const radius = Math.max(
        18,
        Math.hypot(ent.geometry.currentLength, ent.geometry.currentWidth) * scale * 0.5 + 6,
      );
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = palette.wavering;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const label = `動搖 ${ent.wavering.toFixed(1)}s`;
      const labelY = p.y - Math.max(24, this.nameplateOffset(ent, scale) + 10);
      ctx.save();
      ctx.font = '700 12px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = palette.textStroke;
      ctx.strokeText(label, p.x, labelY);
      ctx.fillStyle = palette.wavering;
      ctx.fillText(label, p.x, labelY);
      ctx.restore();
    }
  }
}
