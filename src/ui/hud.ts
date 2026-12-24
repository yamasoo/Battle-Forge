import type { BattleSimulation, SimSpeed } from '../engine/simulation';
import { getDivisionFlagship, getDivisionFormationLabel } from '../engine/division';
import { dist } from '../engine/math';
import type { CombatEvent, DomainId, FormationEntity, SpeedOrder } from '../types';
import type { CameraMode, TacticalCamera } from '../render/camera';
import { clearChildren, h } from './dom';

export interface HudCallbacks {
  onOpenSettings: () => void;
  onOpenForge: () => void;
  onSwitchDomain: (domain: DomainId) => void;
  onSetPaused: (paused: boolean) => void;
  onSetSpeed: (speed: SimSpeed) => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onSelectEntity: (id: string) => void;
  onFocusPoint: (x: number, y: number) => void;
  onToggleDivisionMode: () => void;
  onCycleDivisionFormation: () => void;
  onToggleWaypointAppend: () => void;
  onClearWaypoints: () => void;
  onToggleAiAuto: () => void;
  onCycleSpeedOrder: () => void;
  onToggleHoldFire: () => void;
  onCycleStance: () => void;
  onClearTarget: () => void;
}

type CommandId =
  | 'division'
  | 'divisionFormation'
  | 'waypoint'
  | 'ai'
  | 'speed'
  | 'holdFire'
  | 'stance'
  | 'clearWaypoints'
  | 'clearTarget';

/**
 * The HUD refreshes ten times a second. Anything clickable has to keep its DOM node
 * across refreshes, or a press that spans a refresh never becomes a click.
 */
function patch(el: HTMLElement, text: string, className: string): void {
  if (el.textContent !== text) el.textContent = text;
  if (el.className !== className) el.className = className;
}

function formatClock(seconds: number): string {
  const s = Math.floor(seconds);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export class TacticalHud {
  public readonly topbar: HTMLElement;
  public readonly logBox: HTMLElement;
  public readonly camCol: HTMLElement;
  public readonly highlightBanner: HTMLElement;
  public readonly scaleBar: HTMLElement;
  public readonly dock: HTMLElement;

  private clockTimeEl: HTMLElement;
  private countBlueEl: HTMLElement;
  private countRedEl: HTMLElement;
  private domainBtns = new Map<DomainId, HTMLButtonElement>();
  private pauseBtn: HTMLButtonElement;
  private speedBtns = new Map<SimSpeed, HTMLButtonElement>();
  private camBtns = new Map<CameraMode, HTMLButtonElement>();
  private scaleLineEl: HTMLElement;
  private scaleLabelEl: HTMLElement;
  private unitTabsEl: HTMLElement;
  private unitInfoEl: HTMLElement;
  private cmdRowEl: HTMLElement;
  private cmdBtns: Record<CommandId, HTMLButtonElement>;
  private unitTabs = new Map<string, { btn: HTMLButtonElement; fill: HTMLElement }>();
  private unitTabKey = '';
  private logItems = new Map<number, HTMLElement>();

  private cb: HudCallbacks;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.cb = callbacks;

    this.clockTimeEl = h('div', { className: 'bf-clock-time' }, '00:00');
    this.countBlueEl = h('span', { className: 'bf-count-blue' }, '我方 0');
    this.countRedEl = h('span', { className: 'bf-count-red' }, '敵方 0');

    const domains: Array<{ id: DomainId; label: string }> = [
      { id: 'naval', label: '海戰' },
      { id: 'land', label: '地面會戰' },
      { id: 'space', label: '宇宙戰' },
    ];
    const domainSeg = h('div', { className: 'bf-glass bf-segmented' });
    for (const d of domains) {
      const btn = h(
        'button',
        { className: 'bf-seg-btn', onClick: () => this.cb.onSwitchDomain(d.id) },
        d.label,
      );
      this.domainBtns.set(d.id, btn);
      domainSeg.appendChild(btn);
    }

    this.pauseBtn = h(
      'button',
      { className: 'bf-seg-btn', title: '暫停／繼續', onClick: () => this.cb.onSetPaused(!this.pauseBtn.classList.contains('active')) },
      '⏸',
    );
    const speedSeg = h('div', { className: 'bf-glass bf-segmented' }, this.pauseBtn);
    for (const spd of [1, 2, 5, 15] as SimSpeed[]) {
      const btn = h(
        'button',
        { className: 'bf-seg-btn', onClick: () => this.cb.onSetSpeed(spd) },
        `${spd}x`,
      );
      this.speedBtns.set(spd, btn);
      speedSeg.appendChild(btn);
    }

    this.topbar = h(
      'div',
      { className: 'bf-topbar' },
      h(
        'div',
        { className: 'bf-top-left' },
        h('button', { className: 'bf-icon-btn', title: '設定與 JSON 資料包', onClick: () => this.cb.onOpenSettings() }, '☰'),
        h('button', { className: 'bf-icon-btn', title: '開啟作戰大廳、DIY 編輯器與武器圖鑑', onClick: () => this.cb.onOpenForge() }, '⚒ 工坊'),
        h(
          'div',
          { className: 'bf-glass bf-clock-box' },
          this.clockTimeEl,
          h('div', { className: 'bf-clock-counts' }, this.countBlueEl, this.countRedEl),
        ),
      ),
      h('div', { className: 'bf-top-center' }, domainSeg),
      h('div', { className: 'bf-top-right' }, speedSeg),
    );

    this.logBox = h('div', { className: 'bf-log-box' });

    const camModes: Array<{ id: CameraMode; label: string }> = [
      { id: 'overview', label: '全局' },
      { id: 'follow', label: '跟隨' },
      { id: 'highlight', label: '高光' },
    ];
    this.camCol = h('div', { className: 'bf-cam-col' });
    for (const cm of camModes) {
      const btn = h(
        'button',
        { className: 'bf-cam-btn', onClick: () => this.cb.onSetCameraMode(cm.id) },
        cm.label,
      );
      this.camBtns.set(cm.id, btn);
      this.camCol.appendChild(btn);
    }

    this.highlightBanner = h('div', { className: 'bf-glass bf-highlight-banner', style: { display: 'none' } });

    this.scaleLineEl = h('div', { className: 'bf-scale-line', style: { width: '72px' } });
    this.scaleLabelEl = h('div', { className: 'bf-scale-label' }, '1 公里');
    this.scaleBar = h('div', { className: 'bf-scale-bar' }, this.scaleLineEl, this.scaleLabelEl);

    this.unitTabsEl = h('div', { className: 'bf-unit-tabs' });
    this.unitInfoEl = h('div', { className: 'bf-unit-info' });
    const cmd = (onClick: () => void, title?: string) => h('button', { className: 'bf-cmd-btn', title, onClick });
    this.cmdBtns = {
      division: cmd(() => this.cb.onToggleDivisionMode()),
      divisionFormation: cmd(() => this.cb.onCycleDivisionFormation()),
      waypoint: cmd(
        () => this.cb.onToggleWaypointAppend(),
        '開啟後每次點擊地圖都會新增下一個航路轉折點（或按住 Shift 點擊）',
      ),
      ai: cmd(() => this.cb.onToggleAiAuto()),
      speed: cmd(() => this.cb.onCycleSpeedOrder()),
      holdFire: cmd(() => this.cb.onToggleHoldFire()),
      stance: cmd(() => this.cb.onCycleStance()),
      clearWaypoints: cmd(() => this.cb.onClearWaypoints()),
      clearTarget: cmd(() => this.cb.onClearTarget()),
    };
    this.cmdRowEl = h('div', { className: 'bf-cmd-row' }, ...Object.values(this.cmdBtns));

    this.dock = h('div', { className: 'bf-dock' }, this.unitTabsEl, this.unitInfoEl, this.cmdRowEl);

    root.append(this.topbar, this.logBox, this.camCol, this.highlightBanner, this.scaleBar, this.dock);
  }

  public update(
    sim: BattleSimulation,
    camera: TacticalCamera,
    canvasWidth: number,
    selectedId: string | null,
    divisionMode: boolean,
    appendWaypointMode: boolean,
  ): void {
    const rules = sim.pack.rules;
    const counts = sim.getCounts();

    this.clockTimeEl.textContent = formatClock(sim.time);
    this.countBlueEl.textContent = `我方 ${counts.blueAlive}`;
    this.countRedEl.textContent = `敵方 ${counts.redAlive}`;

    for (const [d, btn] of this.domainBtns) {
      btn.classList.toggle('active', d === rules.domain);
    }

    this.pauseBtn.classList.toggle('active', sim.paused);
    for (const [spd, btn] of this.speedBtns) {
      btn.classList.toggle('active', !sim.paused && sim.speed === spd);
    }

    const followBtn = this.camBtns.get('follow');
    if (followBtn) followBtn.textContent = rules.labels.followBtn;
    for (const [mode, btn] of this.camBtns) {
      btn.classList.toggle('active', camera.mode === mode);
    }

    if (camera.mode === 'highlight' && camera.highlightLabel) {
      this.highlightBanner.style.display = 'block';
      this.highlightBanner.textContent = `高光鏡頭：${camera.highlightLabel}`;
    } else {
      this.highlightBanner.style.display = 'none';
    }

    const sb = camera.getScaleBar(canvasWidth, rules.distanceUnit, rules.distanceScale ?? 0.001);
    this.scaleLineEl.style.width = `${Math.round(sb.widthPx)}px`;
    this.scaleLabelEl.textContent = sb.label;

    this.renderLog(sim.getRecentEvents(5));

    this.renderUnitTabs(sim, selectedId);

    const selected = selectedId ? sim.getEntity(selectedId) ?? null : null;
    this.renderSelectedUnit(sim, selected, divisionMode, appendWaypointMode);
  }

  /** Drop everything tied to the previous battle. */
  public reset(): void {
    clearChildren(this.logBox);
    this.logItems.clear();
    this.unitTabKey = '';
  }

  private renderLog(events: CombatEvent[]): void {
    const current = new Set(events.map((ev) => ev.id));
    for (const [id, el] of this.logItems) {
      if (current.has(id)) continue;
      el.remove();
      this.logItems.delete(id);
    }
    for (const ev of events) {
      if (this.logItems.has(ev.id)) continue;
      const cls =
        ev.type === 'order_issued'
          ? 'bf-log-item sev-order'
          : ev.severity >= 0.8
            ? 'bf-log-item sev-high'
            : ev.severity >= 0.55
              ? 'bf-log-item sev-med'
              : 'bf-log-item';
      const el = h('div', { className: cls, onClick: () => this.cb.onFocusPoint(ev.x, ev.y) }, ev.text);
      this.logItems.set(ev.id, el);
      this.logBox.appendChild(el);
    }
  }

  private renderUnitTabs(sim: BattleSimulation, selectedId: string | null): void {
    const blues = sim.entities.filter((e) => e.faction === 'blue');
    const key = blues.map((u) => `${u.id}:${u.name}`).join('|');
    if (key !== this.unitTabKey) {
      this.unitTabKey = key;
      this.unitTabs.clear();
      clearChildren(this.unitTabsEl);
      for (const u of blues) {
        const fill = h('div', { className: 'bf-tab-bar-fill' });
        const btn = h(
          'button',
          { onClick: () => this.cb.onSelectEntity(u.id) },
          h('span', null, u.name),
          h('div', { className: 'bf-tab-bar' }, fill),
        );
        this.unitTabs.set(u.id, { btn, fill });
        this.unitTabsEl.appendChild(btn);
      }
    }
    for (const u of blues) {
      const { btn, fill } = this.unitTabs.get(u.id)!;
      const hpPct = Math.max(0, Math.min(100, (u.stats.integrity / Math.max(1, u.stats.maxIntegrity)) * 100));
      const className = `bf-unit-tab ${u.id === selectedId ? 'active' : ''} ${u.alive ? '' : 'dead'}`;
      if (btn.className !== className) btn.className = className;
      fill.style.width = `${hpPct}%`;
      fill.style.background = hpPct > 65 ? 'var(--ok)' : hpPct > 35 ? 'var(--warn)' : 'var(--err)';
    }
  }

  private renderSelectedUnit(
    sim: BattleSimulation,
    ent: FormationEntity | null,
    divisionMode: boolean,
    appendWaypointMode: boolean,
  ): void {
    this.cmdRowEl.style.display = ent ? '' : 'none';
    if (!ent) {
      clearChildren(this.unitInfoEl);
        return;
    }

    const rules = sim.pack.rules;
    const hpRatio = ent.stats.integrity / Math.max(1, ent.stats.maxIntegrity);
    let statusText = rules.labels.statusHealthy;
    let statusCls = 'bf-status-badge';
    if (!ent.alive) {
      statusText = rules.labels.statusDestroyed;
      statusCls = 'bf-status-badge err';
    } else if (hpRatio < 0.3) {
      statusText = rules.labels.statusHeavy;
      statusCls = 'bf-status-badge err';
    } else if (hpRatio < 0.6) {
      statusText = rules.labels.statusModerate;
      statusCls = 'bf-status-badge warn';
    } else if (hpRatio < 0.88) {
      statusText = rules.labels.statusLight;
      statusCls = 'bf-status-badge warn';
    }

    const speedVal = Math.hypot(ent.transform.vx, ent.transform.vy) * rules.speedDisplayScale;
    const speedStr = `${Math.round(speedVal)} ${rules.unitSpeedUnit}`;
    const stance = sim.pack.formations[ent.stance.currentId];
    const stanceLabel = ent.stance.isDisordered
      ? `${rules.labels.disordered} ${Math.round(ent.stance.transitionProgress * 100)}%`
      : stance?.shortLabel ?? ent.stance.currentId;

    const troopStr =
      ent.stats.troopCount !== undefined
        ? `兵力 ${ent.stats.troopCount} · 士氣 ${Math.round(ent.stats.cohesion)}%`
        : `士氣／護盾 ${Math.round(ent.stats.cohesion)}%`;

    const subRow = h('div', { className: 'bf-subsystems' });
    for (const sub of ent.subsystems) {
      const pct = Math.round((sub.hp / Math.max(1, sub.maxHp)) * 100);
      subRow.appendChild(
        h(
          'span',
          { className: `bf-sub-chip ${sub.status}` },
          `${sub.label} ${pct}%`,
        ),
      );
    }

    const target = ent.orders.targetEntityId ? sim.getEntity(ent.orders.targetEntityId) : null;
    const targetDist = target ? sim.formatDistance(dist(ent.transform, target.transform)) : '';

    const divMembers = sim.getDivisionMembers(ent.divisionId);
    const flagship = getDivisionFlagship(ent.divisionId, sim.entities) ?? ent;
    const divFormLabel = getDivisionFormationLabel(flagship.orders.divisionFormation);
    const wpCount = (divisionMode ? flagship : ent).orders.waypoints.length;

    clearChildren(this.unitInfoEl);
    this.unitInfoEl.append(
      h(
        'div',
        { className: 'bf-unit-title-group' },
        h('span', { className: 'bf-unit-name' }, ent.name),
        h('span', { className: 'bf-unit-class' }, `${ent.classLabel} · ${ent.divisionName}(${divMembers.length}) · ${stanceLabel}`),
        h('span', { className: statusCls }, ent.inMelee ? '肉搏接戰' : statusText),
        h('span', { className: 'bf-unit-class' }, `${speedStr} · ${troopStr}`),
      ),
      subRow,
      h(
        'div',
        { className: 'bf-target-meta' },
        target && target.alive
          ? h('span', null, '目標 ', h('span', { className: 'bf-target-name' }, target.name), ` ${targetDist}`)
          : h('span', null, '目標 自動索敵'),
      ),
    );

    const speedOrderLabel: Record<SpeedOrder, string> = {
      auto: rules.labels.speedAuto,
      full: '全速前進',
      half: '半速前進',
      stop: '停止待機',
    };

    const btns = this.cmdBtns;
    const setCmd = (btn: HTMLButtonElement, text: string, state: 'active' | 'warn-active' | '' = '') =>
      patch(btn, text, `bf-cmd-btn ${state}`);
    const isAuto = ent.orders.mode === 'ai_auto';

    setCmd(btns.division, divisionMode ? `分隊指揮（${ent.divisionName}）` : '單一單位指揮', divisionMode ? 'active' : '');
    setCmd(btns.divisionFormation, `分隊陣型：${divFormLabel}`);
    setCmd(
      btns.waypoint,
      appendWaypointMode ? `+轉折點中 (${wpCount})` : `+新增轉折點 (${wpCount})`,
      appendWaypointMode ? 'warn-active' : '',
    );
    setCmd(btns.ai, isAuto ? rules.labels.aiAuto : '手動航路', isAuto ? 'active' : '');
    setCmd(btns.speed, speedOrderLabel[ent.orders.speedOrder]);
    setCmd(
      btns.holdFire,
      ent.orders.holdFire ? '已停火' : rules.labels.holdFire,
      ent.orders.holdFire ? 'warn-active' : '',
    );
    setCmd(btns.stance, `態勢：${stance?.shortLabel ?? ''}`, ent.stance.isDisordered ? 'warn-active' : '');
    setCmd(btns.clearWaypoints, '清除航路');
    setCmd(btns.clearTarget, '解除目標');
    btns.clearWaypoints.style.display = wpCount > 0 ? '' : 'none';
    btns.clearTarget.style.display = target?.alive ? '' : 'none';
  }
}
