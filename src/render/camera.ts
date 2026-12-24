import type { BattleSimulation } from '../engine/simulation';
import { clamp, lerp } from '../engine/math';
import type { Vec2 } from '../types';

export type CameraMode = 'overview' | 'follow' | 'highlight';

export class TacticalCamera {
  public x = 18000;
  public y = 18000;
  public viewMetersWidth = 14000;
  public targetX = 18000;
  public targetY = 18000;
  public targetMetersWidth = 14000;

  public mode: CameraMode = 'overview';
  public highlightTimer = 0;
  public highlightLabel = '';
  private lastHighlightEventId = 0;
  private viewport = { width: 1, height: 1, insetTop: 0, insetBottom: 0 };
  private shakePeak = 0;
  private shakeDuration = 0;
  private shakeRemaining = 0;
  private shakeClock = 0;

  /** Screen size plus the strips covered by the top bar and the command dock. */
  public setViewport(width: number, height: number, insetTop: number, insetBottom: number): void {
    this.viewport = { width, height, insetTop, insetBottom };
  }

  /** Copy of the current viewport so callers cannot mutate camera state. */
  public getViewport(): { width: number; height: number; insetTop: number; insetBottom: number } {
    return { ...this.viewport };
  }

  /** Start (or refresh) a screen shake. Stronger active shakes are not weakened. */
  public addShake(strength = 6, duration = 0.35): void {
    if (!Number.isFinite(strength) || !Number.isFinite(duration) || strength <= 0 || duration <= 0) return;
    if (strength < this.getCurrentShakeStrength()) return;
    this.shakePeak = strength;
    this.shakeDuration = duration;
    this.shakeRemaining = duration;
    this.shakeClock = 0;
  }

  private getCurrentShakeStrength(): number {
    if (this.shakeRemaining <= 0 || this.shakeDuration <= 0) return 0;
    return this.shakePeak * (this.shakeRemaining / this.shakeDuration);
  }

  /** Pixel offset of the active shake, deterministic for the accumulated clock. */
  public getShakeOffset(): { x: number; y: number } {
    const strength = this.getCurrentShakeStrength();
    if (strength <= 0) return { x: 0, y: 0 };
    return {
      x: Math.sin(this.shakeClock * 73) * strength * 0.7,
      y: Math.cos(this.shakeClock * 97) * strength * 0.7,
    };
  }

  private getClearHeight(): number {
    const { height, insetTop, insetBottom } = this.viewport;
    return Math.max(height * 0.3, height - insetTop - insetBottom);
  }

  /** `maxZoomMeters` bounds the shorter side, so wide screens can still show the whole map. */
  private getMaxViewMeters(sim: BattleSimulation): number {
    return sim.pack.rules.maxZoomMeters * Math.max(1, this.viewport.width / this.getClearHeight());
  }

  public resetForSim(sim: BattleSimulation): void {
    const rules = sim.pack.rules;
    this.x = rules.worldWidth * 0.5;
    this.y = rules.worldHeight * 0.5;
    this.targetX = this.x;
    this.targetY = this.y;
    this.viewMetersWidth = rules.defaultZoomMeters;
    this.targetMetersWidth = rules.defaultZoomMeters;
    this.mode = 'overview';
    this.highlightTimer = 0;
    this.highlightLabel = '';
    this.lastHighlightEventId = 0;
    this.shakePeak = 0;
    this.shakeDuration = 0;
    this.shakeRemaining = 0;
    this.shakeClock = 0;
    this.frameOverview(sim, true);
  }

  public setMode(mode: CameraMode, sim: BattleSimulation, selectedId: string | null): void {
    this.mode = mode;
    if (mode === 'overview') {
      this.frameOverview(sim, false);
    } else if (mode === 'follow' && selectedId) {
      const ent = sim.getEntity(selectedId);
      if (ent) {
        this.targetX = ent.transform.x;
        this.targetY = ent.transform.y;
        this.targetMetersWidth = clamp(
          Math.min(this.targetMetersWidth, sim.pack.rules.camera.follow),
          sim.pack.rules.minZoomMeters,
          sim.pack.rules.maxZoomMeters,
        );
      }
    } else if (mode === 'highlight') {
      this.highlightTimer = 0; // trigger immediate search
    }
  }

  public frameOverview(sim: BattleSimulation, immediate = false): void {
    const alive = sim.entities.filter((e) => e.alive);
    const list = alive.length > 0 ? alive : sim.entities;
    if (list.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const e of list) {
      if (e.transform.x < minX) minX = e.transform.x;
      if (e.transform.x > maxX) maxX = e.transform.x;
      if (e.transform.y < minY) minY = e.transform.y;
      if (e.transform.y > maxY) maxY = e.transform.y;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const { width, insetTop, insetBottom } = this.viewport;
    const span = Math.max(maxX - minX, (maxY - minY) * (width / this.getClearHeight())) * 1.38;
    const zoom = clamp(span, sim.pack.rules.minZoomMeters * 2.5, this.getMaxViewMeters(sim));
    // Centre the units in the clear area between the top bar and the dock
    const offsetY = ((insetBottom - insetTop) / 2) * (zoom / width);

    this.targetX = cx;
    this.targetY = cy + offsetY;
    this.targetMetersWidth = zoom;
    if (immediate) {
      this.x = cx;
      this.y = this.targetY;
      this.viewMetersWidth = zoom;
    }
  }

  public zoomByFactor(factor: number, sim: BattleSimulation, anchorWorld?: Vec2): void {
    const rules = sim.pack.rules;
    const prev = this.targetMetersWidth;
    const next = clamp(prev * factor, rules.minZoomMeters, this.getMaxViewMeters(sim));
    this.targetMetersWidth = next;
    if (anchorWorld && prev > 0) {
      const ratio = 1 - next / prev;
      this.targetX += (anchorWorld.x - this.targetX) * ratio;
      this.targetY += (anchorWorld.y - this.targetY) * ratio;
    }
  }

  public panByPixels(dxPx: number, dyPx: number, canvasWidth: number): void {
    const mpp = this.viewMetersWidth / Math.max(1, canvasWidth);
    this.targetX -= dxPx * mpp;
    this.targetY -= dyPx * mpp;
    this.x -= dxPx * mpp;
    this.y -= dyPx * mpp;
    if (this.mode !== 'overview') {
      this.mode = 'overview';
    }
  }

  public update(sim: BattleSimulation, selectedId: string | null, realDt: number): void {
    const rules = sim.pack.rules;
    const dt = Number.isFinite(realDt) ? Math.max(0, realDt) : 0;
    if (this.shakeRemaining > 0) {
      this.shakeClock += dt;
      this.shakeRemaining = Math.max(0, this.shakeRemaining - dt);
    }

    if (this.mode === 'follow' && selectedId) {
      const ent = sim.getEntity(selectedId);
      if (ent) {
        this.targetX = ent.transform.x;
        this.targetY = ent.transform.y;
      }
    } else if (this.mode === 'highlight') {
      this.highlightTimer -= realDt;
      const recentHot = sim.eventBus.getHighestFocusSince(Math.max(0, sim.time - 8));
      const shouldSwitch =
        (recentHot && recentHot.id !== this.lastHighlightEventId && recentHot.focusWeight >= 60 && this.highlightTimer <= 1.2) ||
        this.highlightTimer <= 0;

      if (shouldSwitch) {
        if (recentHot && recentHot.focusWeight >= 45) {
          this.lastHighlightEventId = recentHot.id;
          this.targetX = recentHot.x;
          this.targetY = recentHot.y;
          this.targetMetersWidth = rules.camera.highlight;
          this.highlightLabel = recentHot.text;
          this.highlightTimer = 3.8;
        } else {
          // Fallback: pick an active engaging unit
          const active = sim.entities.find((e) => e.alive && e.onFire > 0) ?? sim.entities.find((e) => e.alive);
          if (active) {
            this.targetX = active.transform.x;
            this.targetY = active.transform.y;
            this.targetMetersWidth = rules.camera.track;
            this.highlightLabel = `${active.name} 戰術追蹤`;
            this.highlightTimer = 3.2;
          }
        }
      }
    }

    const smooth = clamp(realDt * 6.5, 0, 1);
    this.x = lerp(this.x, this.targetX, smooth);
    this.y = lerp(this.y, this.targetY, smooth);
    this.viewMetersWidth = lerp(this.viewMetersWidth, this.targetMetersWidth, smooth);
  }

  public getScalePxPerMeter(canvasWidth: number): number {
    return canvasWidth / Math.max(1, this.viewMetersWidth);
  }

  public worldToScreen(wx: number, wy: number, canvasWidth: number, canvasHeight: number): Vec2 {
    const scale = this.getScalePxPerMeter(canvasWidth);
    return {
      x: (wx - this.x) * scale + canvasWidth * 0.5,
      y: (wy - this.y) * scale + canvasHeight * 0.5,
    };
  }

  public screenToWorld(sx: number, sy: number, canvasWidth: number, canvasHeight: number): Vec2 {
    const scale = this.getScalePxPerMeter(canvasWidth);
    return {
      x: (sx - canvasWidth * 0.5) / scale + this.x,
      y: (sy - canvasHeight * 0.5) / scale + this.y,
    };
  }

  /**
   * Compute a clean human-readable scale bar (e.g. 50 公尺, 1 公里, 0.2 光秒).
   */
  public getScaleBar(
    canvasWidth: number,
    distanceUnit: 'm' | 'km' | 'ls' = 'km',
    distanceScale = 0.001,
  ): { label: string; widthPx: number } {
    const scale = this.getScalePxPerMeter(canvasWidth);
    const targetPx = 78;
    const rawMeters = targetPx / Math.max(1e-6, scale);
    const niceSteps = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000];
    let chosen = niceSteps[0];
    for (const step of niceSteps) {
      if (Math.abs(step - rawMeters) < Math.abs(chosen - rawMeters)) {
        chosen = step;
      }
    }
    const widthPx = clamp(chosen * scale, 36, 130);
    let label: string;
    if (distanceUnit === 'ls') {
      const ls = chosen * distanceScale;
      label = ls >= 0.1 ? `${ls.toFixed(2)} 光秒` : `${Math.round(ls * 30)} 萬公里`;
    } else if (chosen >= 1000) {
      label = `${chosen / 1000} 公里`;
    } else {
      label = `${chosen} 公尺`;
    }
    return { label, widthPx };
  }
}
