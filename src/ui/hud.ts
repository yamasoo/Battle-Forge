import { resolveSpeedPresets, type BattleSimulation, type SimSpeed } from '../engine/simulation';
import { getDivisionFlagship, getDivisionFormationLabel } from '../engine/division';
import { dist } from '../engine/math';
import { describeTerrainModifiers, getTerrainModifiersAt } from '../engine/terrain';
import { MOUNT_ARCS } from '../engine/weapons';
import type { CombatEvent, DomainId, FormationEntity, SpeedOrder } from '../types';
import type { CameraMode, TacticalCamera } from '../render/camera';
import { clearChildren, h } from './dom';
import { resolveFactionLabel } from '../app/termPack';
import { buildWeaponStatus, type WeaponBlocker } from './inspectInfo';
import { cohesionBar, displayedTroopCount, resolveUnitStatus } from './phase2Info';
import { withHint } from './shortcuts';
import { type DockMode, dockModeLabel, loadDockMode, nextDockMode, saveDockMode } from './dockState';

export interface HudCallbacks {
  onOpenResult: () => void;
  onStartBattle: () => void;
  onOpenSettings: () => void;
  onOpenForge: () => void;
  onOpenTitleScreen?: () => void;
  onDockResize?: () => void;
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

const WEAPON_BLOCKER_LABELS: Record<WeaponBlocker, string> = {
  no_target: '無目標',
  hold_fire: '停火中',
  no_ammo: '彈藥耗盡',
  reloading: '裝填中',
  out_of_arc: '射界外',
  below_min_range: '低於最小射程',
  out_of_range: '射程外',
  ready: '可射擊',
};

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
  private reportBtn: HTMLButtonElement;
  private deployBanner: HTMLElement;
  private endedNoteEl: HTMLElement;

  private clockTimeEl: HTMLElement;
  private countBlueEl: HTMLElement;
  private countRedEl: HTMLElement;
  private domainBtns = new Map<DomainId, HTMLButtonElement>();
  private titleMenuBtn: HTMLButtonElement | null = null;
  private standaloneTitleEl: HTMLElement | null = null;
  private standaloneModeTagEl: HTMLElement | null = null;
  private standalone: boolean;
  private pauseBtn: HTMLButtonElement;
  private speedSegEl: HTMLElement;
  private speedPresetKey = '';
  private speedBtns = new Map<SimSpeed, HTMLButtonElement>();
  private camBtns = new Map<CameraMode, HTMLButtonElement>();
  private scaleLineEl: HTMLElement;
  private scaleLabelEl: HTMLElement;
  private unitTabsEl: HTMLElement;
  private unitInfoEl: HTMLElement;
  private cmdRowEl: HTMLElement;
  private dockBarEl: HTMLElement;
  private dockSummaryEl: HTMLElement;
  private skillBarEl: HTMLElement;
  private lastSkillSig = '';
  private dockModeBtns = new Map<DockMode, HTMLButtonElement>();
  private dockMode: DockMode = loadDockMode();
  private cmdBtns: Record<CommandId, HTMLButtonElement>;
  private unitTabs = new Map<string, { btn: HTMLButtonElement; fill: HTMLElement }>();
  private unitTabKey = '';
  private logItems = new Map<number, HTMLElement>();
  private objectiveBox: HTMLElement;
  private objectiveKey = '';
  private objectiveRows = new Map<
    string,
    { blueFill: HTMLElement; redFill: HTMLElement; blueText: HTMLElement; redText: HTMLElement }
  >();
  private root: HTMLElement;
  private hoverCard: HTMLElement;
  private lastSim: BattleSimulation | null = null;
  private lastSelectedId: string | null = null;

  private cb: HudCallbacks;

  constructor(
    root: HTMLElement,
    callbacks: HudCallbacks,
    options?: { standalone?: boolean; hasCampaign?: boolean },
  ) {
    this.cb = callbacks;
    this.root = root;
    this.standalone = Boolean(options?.standalone);

    this.clockTimeEl = h('div', { className: 'bf-clock-time' }, '00:00');
    this.countBlueEl = h('span', { className: 'bf-count-blue' }, '我方 0');
    this.countRedEl = h('span', { className: 'bf-count-red' }, '敵方 0');

    let topCenterContent: HTMLElement;
    if (this.standalone) {
      this.standaloneModeTagEl = h('span', { className: 'bf-standalone-mode-tag' }, '破關模式');
      this.standaloneTitleEl = h('span', null, '');
      topCenterContent = h(
        'div',
        { className: 'bf-glass bf-standalone-banner' },
        this.standaloneModeTagEl,
        this.standaloneTitleEl,
      );
    } else {
      const domains: Array<{ id: DomainId; label: string }> = [
        { id: 'naval', label: '海戰' },
        { id: 'land', label: '地面會戰' },
        { id: 'space', label: '宇宙戰' },
      ];
      const domainSeg = h('div', { className: 'bf-glass bf-segmented' });
      for (const d of domains) {
        const btn = h(
          'button',
          {
            className: 'bf-seg-btn',
            'aria-label': `切換至${d.label}`,
            'aria-pressed': 'false',
            onClick: () => this.cb.onSwitchDomain(d.id),
          },
          d.label,
        );
        this.domainBtns.set(d.id, btn);
        domainSeg.appendChild(btn);
      }
      topCenterContent = domainSeg;
    }

    this.titleMenuBtn = this.cb.onOpenTitleScreen
      ? (h(
          'button',
          {
            className: 'bf-icon-btn',
            title: '返回戰役主選單（破關模式／單一戰役）',
            'aria-label': '戰役主選單',
            style: { display: this.standalone || options?.hasCampaign ? '' : 'none' },
            onClick: () => this.cb.onOpenTitleScreen?.(),
          },
          this.standalone ? '🏠 戰役選單' : '★ 戰役選單',
        ) as HTMLButtonElement)
      : null;

    this.pauseBtn = h(
      'button',
      {
        className: 'bf-seg-btn',
        title: withHint('暫停／繼續', 'pause'),
        'aria-label': '暫停／繼續',
        'aria-pressed': 'false',
        onClick: () => this.cb.onSetPaused(!this.pauseBtn.classList.contains('active')),
      },
      '⏸',
    );
    this.speedSegEl = h('div', { className: 'bf-glass bf-segmented' }, this.pauseBtn);
    this.syncSpeedButtons([0.5, 1, 2, 5]);
    const speedSeg = this.speedSegEl;

    this.reportBtn = h(
      'button',
      { className: 'bf-icon-btn', title: '重看戰報', 'aria-label': '重看戰報', style: { display: 'none' }, onClick: () => this.cb.onOpenResult() },
      '戰報',
    ) as HTMLButtonElement;

    this.topbar = h(
      'div',
      { className: 'bf-topbar' },
      h(
        'div',
        { className: 'bf-top-left' },
        h('button', { className: 'bf-icon-btn', title: this.standalone ? '遊戲設定' : '設定與 JSON 資料包', 'aria-label': '遊戲設定', onClick: () => this.cb.onOpenSettings() }, '☰'),
        this.titleMenuBtn,
        this.standalone
          ? null
          : h('button', { className: 'bf-icon-btn', title: '開啟快速作戰大廳與自由編隊', 'aria-label': '快速大廳', onClick: () => this.cb.onOpenForge() }, '⚒ 編隊'),
        this.standalone
          ? null
          : h('a', { className: 'bf-icon-btn', href: './studio.html', target: '_blank', rel: 'noopener', title: '開啟獨立三欄工坊（Battle-Forge Studio）', 'aria-label': '開啟獨立工坊', style: { textDecoration: 'none' } }, 'Studio'),
        h(
          'div',
          { className: 'bf-glass bf-clock-box' },
          this.clockTimeEl,
          h('div', { className: 'bf-clock-counts' }, this.countBlueEl, this.countRedEl),
        ),
      ),
      h('div', { className: 'bf-top-center' }, topCenterContent),
      h('div', { className: 'bf-top-right' }, this.reportBtn, speedSeg),
    );

    this.logBox = h('div', { className: 'bf-log-box' });
    this.objectiveBox = h('div', { className: 'bf-objective-box bf-glass', style: { display: 'none' } });

    const camModes: Array<{ id: CameraMode; label: string }> = [
      { id: 'overview', label: '全局' },
      { id: 'follow', label: '跟隨' },
      { id: 'highlight', label: '高光' },
    ];
    this.camCol = h('div', { className: 'bf-cam-col' });
    for (const cm of camModes) {
      const btn = h(
        'button',
        { className: 'bf-cam-btn', 'aria-label': `鏡頭模式：${cm.label}`, 'aria-pressed': 'false', onClick: () => this.cb.onSetCameraMode(cm.id) },
        cm.label,
      );
      this.camBtns.set(cm.id, btn);
      this.camCol.appendChild(btn);
    }

    this.highlightBanner = h('div', { className: 'bf-glass bf-highlight-banner', style: { display: 'none' } });

    this.deployBanner = h(
      'div',
      { className: 'bf-deploy-banner bf-glass', style: { display: 'none' } },
      h('div', { className: 'bf-deploy-title' }, '部署階段'),
      h('div', { className: 'bf-deploy-hint' }, '① 拖曳畫面平移、滾輪縮放；點擊我軍單位選取。'),
      h('div', { className: 'bf-deploy-hint' }, '② 點擊敵軍鎖定目標；點擊空白處下達航路（Shift 追加轉折點）。'),
      h('div', { className: 'bf-deploy-hint' }, '③ 調整陣型、航路與目標後，按「開始作戰」或 Space 出發。'),
      h(
        'button',
        { className: 'bf-start-btn', title: '開始作戰（Space）', 'aria-label': '開始作戰', onClick: () => this.cb.onStartBattle() },
        '▶ 開始作戰',
      ),
    );

    this.scaleLineEl = h('div', { className: 'bf-scale-line', style: { width: '72px' } });
    this.scaleLabelEl = h('div', { className: 'bf-scale-label' }, '1 公里');
    this.scaleBar = h('div', { className: 'bf-scale-bar' }, this.scaleLineEl, this.scaleLabelEl);

    this.unitTabsEl = h('div', { className: 'bf-unit-tabs' });
    this.unitInfoEl = h('div', { className: 'bf-unit-info' });
    const cmd = (onClick: () => void, title: string, ariaLabel: string) =>
      h('button', { className: 'bf-cmd-btn', title, 'aria-label': ariaLabel, onClick });
    this.cmdBtns = {
      division: cmd(() => this.cb.onToggleDivisionMode(), withHint('分隊／單一指揮', 'division'), '分隊／單一指揮'),
      divisionFormation: cmd(() => this.cb.onCycleDivisionFormation(), withHint('分隊陣型', 'divisionFormation'), '分隊陣型'),
      waypoint: cmd(
        () => this.cb.onToggleWaypointAppend(),
        withHint('開啟後每次點擊地圖都會新增下一個航路轉折點（或按住 Shift 點擊）', 'waypoint'),
        '新增轉折點',
      ),
      ai: cmd(() => this.cb.onToggleAiAuto(), withHint('AI 接管／手動航路', 'ai'), 'AI 接管／手動航路'),
      speed: cmd(() => this.cb.onCycleSpeedOrder(), withHint('切換航速', 'speed'), '切換航速'),
      holdFire: cmd(() => this.cb.onToggleHoldFire(), withHint('停火／開火', 'holdFire'), '停火／開火'),
      stance: cmd(() => this.cb.onCycleStance(), withHint('切換態勢', 'stance'), '切換態勢'),
      clearWaypoints: cmd(() => this.cb.onClearWaypoints(), withHint('清除航路', 'clearWaypoints'), '清除航路'),
      clearTarget: cmd(() => this.cb.onClearTarget(), withHint('解除目標', 'clearTarget'), '解除目標'),
    };
    const cmdGroup = (label: string, ids: CommandId[]) =>
      h(
        'div',
        { className: 'bf-cmd-group' },
        h('div', { className: 'bf-cmd-group-label' }, label),
        h('div', { className: 'bf-cmd-group-btns' }, ...ids.map((id) => this.cmdBtns[id])),
      );
    this.cmdRowEl = h(
      'div',
      { className: 'bf-cmd-row' },
      cmdGroup('移動', ['speed', 'waypoint', 'clearWaypoints']),
      cmdGroup('交戰', ['clearTarget', 'holdFire', 'ai']),
      cmdGroup('編隊', ['division', 'divisionFormation', 'stance']),
    );

    this.endedNoteEl = h(
      'div',
      { className: 'bf-battle-ended', style: { display: 'none' } },
      '會戰已結束 — 點擊右上方「戰報」可重看結算',
    );

    this.dockSummaryEl = h('div', { className: 'bf-dock-summary' }, '未選取單位');
    this.skillBarEl = h('div', {
      style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginLeft: 'auto', marginRight: '8px' },
    });
    const dockModes: DockMode[] = ['collapsed', 'compact', 'full'];
    const dockModeSeg = h('div', { className: 'bf-dock-mode-seg' });
    for (const m of dockModes) {
      const btn = h(
        'button',
        {
          className: `bf-dock-mode-btn ${this.dockMode === m ? 'active' : ''}`,
          title: withHint(`切換指揮列：${dockModeLabel(m)}`, 'toggleDock'),
          'aria-label': `指揮列模式：${dockModeLabel(m)}`,
          'aria-pressed': String(this.dockMode === m),
          onClick: () => this.setDockMode(m),
        },
        dockModeLabel(m),
      );
      this.dockModeBtns.set(m, btn);
      dockModeSeg.appendChild(btn);
    }
    this.dockBarEl = h(
      'div',
      { className: 'bf-dock-bar' },
      this.dockSummaryEl,
      this.skillBarEl,
      dockModeSeg,
    );

    this.dock = h(
      'div',
      { className: 'bf-dock', dataset: { mode: this.dockMode } },
      this.dockBarEl,
      this.unitTabsEl,
      this.endedNoteEl,
      this.unitInfoEl,
      this.cmdRowEl,
    );
    this.hoverCard = h('div', { className: 'bf-hover-card', style: { display: 'none' } });

    this.root.append(
      this.topbar,
      this.logBox,
      this.objectiveBox,
      this.camCol,
      this.highlightBanner,
      this.deployBanner,
      this.scaleBar,
      this.dock,
      this.hoverCard,
    );

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.syncDockHeight(true));
      ro.observe(this.dock);
    }
    this.syncDockHeight(false);
  }

  public getDockMode(): DockMode {
    return this.dockMode;
  }

  public setDockMode(mode: DockMode): void {
    this.dockMode = mode;
    this.dock.dataset.mode = mode;
    saveDockMode(mode);
    for (const [m, btn] of this.dockModeBtns) {
      btn.classList.toggle('active', m === mode);
      btn.setAttribute('aria-pressed', String(m === mode));
    }
    this.syncDockHeight();
  }

  public cycleDockMode(): DockMode {
    const next = nextDockMode(this.dockMode);
    this.setDockMode(next);
    return next;
  }

  private syncDockHeight(notify = true): void {
    const hPx = Math.round(this.dock.offsetHeight || 0);
    if (hPx > 0) {
      this.root.style.setProperty('--bf-dock-h', `${hPx}px`);
    }
    if (notify) {
      this.cb.onDockResize?.();
    }
  }

  public setStandaloneHeader(scenarioTitle: string, modeLabel: string, hasCampaign: boolean): void {
    if (this.standaloneTitleEl) this.standaloneTitleEl.textContent = scenarioTitle;
    if (this.standaloneModeTagEl) this.standaloneModeTagEl.textContent = modeLabel;
    if (this.titleMenuBtn && !this.standalone) {
      this.titleMenuBtn.style.display = hasCampaign ? '' : 'none';
    }
  }

  public update(
    sim: BattleSimulation,
    camera: TacticalCamera,
    canvasWidth: number,
    selectedId: string | null,
    divisionMode: boolean,
    appendWaypointMode: boolean,
  ): void {
    this.lastSim = sim;
    this.lastSelectedId = selectedId;
    const rules = sim.pack.rules;
    const counts = sim.getCounts();
    const deploying = sim.phase === 'deployment';
    const ended = sim.outcome !== null;

    const limit = sim.scenario.timeLimitSec;
    this.clockTimeEl.textContent =
      limit !== undefined && limit > 0 ? `${formatClock(sim.time)} / ${formatClock(limit)}` : formatClock(sim.time);
    this.countBlueEl.textContent = `${resolveFactionLabel(sim.pack, 'blue')} ${counts.blueAlive}`;
    this.countRedEl.textContent = `${resolveFactionLabel(sim.pack, 'red')} ${counts.redAlive}`;

    for (const [d, btn] of this.domainBtns) {
      btn.classList.toggle('active', d === rules.domain);
      btn.setAttribute('aria-pressed', String(d === rules.domain));
    }

    this.syncSpeedButtons(resolveSpeedPresets(sim.pack));
    this.pauseBtn.disabled = deploying || ended;
    const pausedActive = !deploying && !ended && sim.paused;
    this.pauseBtn.classList.toggle('active', pausedActive);
    this.pauseBtn.setAttribute('aria-pressed', String(pausedActive));
    this.speedSegEl.title = deploying ? '部署階段時間暫停，按「開始作戰」後才能調整速度' : '';
    for (const [spd, btn] of this.speedBtns) {
      btn.disabled = deploying || ended;
      const active = !deploying && !ended && !sim.paused && Math.abs(sim.speed - spd) < 1e-4;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    this.reportBtn.style.display = ended ? '' : 'none';
    this.deployBanner.style.display = deploying ? '' : 'none';
    this.endedNoteEl.style.display = ended ? '' : 'none';

    const followBtn = this.camBtns.get('follow');
    if (followBtn) followBtn.textContent = rules.labels.followBtn;
    for (const [mode, btn] of this.camBtns) {
      btn.classList.toggle('active', camera.mode === mode);
      btn.setAttribute('aria-pressed', String(camera.mode === mode));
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
    this.renderObjectives(sim);

    this.renderUnitTabs(sim, selectedId);

    const selected = selectedId ? sim.getEntity(selectedId) ?? null : null;
    this.renderSelectedUnit(sim, selected, divisionMode, appendWaypointMode);
  }

  /** Drop everything tied to the previous battle. */
  private syncSpeedButtons(presets: number[]): void {
    const key = presets.join(',');
    if (key === this.speedPresetKey) return;
    this.speedPresetKey = key;
    clearChildren(this.speedSegEl);
    this.speedBtns.clear();
    this.speedSegEl.appendChild(this.pauseBtn);
    for (const spd of presets) {
      const btn = h(
        'button',
        {
          className: 'bf-seg-btn',
          'aria-label': `設定速度 ${spd}x`,
          'aria-pressed': 'false',
          onClick: () => this.cb.onSetSpeed(spd),
        },
        `${spd}x`,
      );
      this.speedBtns.set(spd, btn);
      this.speedSegEl.appendChild(btn);
    }
  }

  public reset(): void {
    this.hideHover();
    clearChildren(this.hoverCard);
    this.lastSim = null;
    this.lastSelectedId = null;
    clearChildren(this.logBox);
    this.logItems.clear();
    this.unitTabKey = '';
    this.objectiveKey = '';
    this.objectiveRows.clear();
    clearChildren(this.objectiveBox);
  }

  /** Show the pointer-following information card for a hovered unit. */
  public showHover(sim: BattleSimulation, entity: FormationEntity, clientX: number, clientY: number): void {
    const stats = entity.stats;
    const hpPct = Math.round(Math.max(0, Math.min(1, stats.integrity / Math.max(1, stats.maxIntegrity))) * 100);
    const hpCls = hpPct > 65 ? 'ok' : hpPct > 35 ? 'warn' : 'err';
    const selected =
      this.lastSim && this.lastSelectedId && this.lastSelectedId !== entity.id
        ? this.lastSim.getEntity(this.lastSelectedId) ?? null
        : null;
    const distanceLabel = selected
      ? sim.formatDistance(dist(entity.transform, selected.transform))
      : '—';
    const target = entity.orders.targetEntityId ? sim.getEntity(entity.orders.targetEntityId) : null;

    clearChildren(this.hoverCard);
    this.hoverCard.append(
      h(
        'div',
        { className: 'bf-hover-head' },
        h('span', { className: 'bf-hover-name' }, entity.name),
        h('span', { className: `bf-hover-faction ${entity.faction}` }, resolveFactionLabel(sim.pack, entity.faction)),
      ),
      h('div', { className: 'bf-hover-class' }, entity.classLabel),
      ...(entity.commanders
        ? [
            h(
              'div',
              { className: 'bf-hover-class' },
              [
                entity.commanders.fleet
                  ? `總指揮：${entity.commanders.fleet.name}${entity.commanders.fleet.title ? `（${entity.commanders.fleet.title}）` : ''}`
                  : '',
                entity.commanders.division
                  ? `分艦隊：${entity.commanders.division.name}${entity.commanders.division.title ? `（${entity.commanders.division.title}）` : ''}`
                  : '',
              ]
                .filter(Boolean)
                .join(' ｜ '),
            ),
          ]
        : []),
      h(
        'div',
        { className: 'bf-hover-row' },
        h('span', null, '結構'),
        h('span', { className: 'bf-hover-value' }, `${hpPct}%`),
      ),
      h(
        'div',
        { className: 'bf-hover-bar' },
        h('div', { className: `bf-hover-bar-fill ${hpCls}`, style: { width: `${hpPct}%` } }),
      ),
    );
    if (stats.troopCount !== undefined) {
      const isSpaceOpera = sim.pack.presentation?.skin === 'space-opera';
      this.hoverCard.append(
        h(
          'div',
          { className: 'bf-hover-row' },
          h('span', null, isSpaceOpera ? '艦數' : '兵力'),
          h('span', { className: 'bf-hover-value' }, isSpaceOpera ? `${stats.troopCount.toLocaleString()} 艘` : `${stats.troopCount}`),
        ),
      );
    }
    this.hoverCard.append(
      h(
        'div',
        { className: 'bf-hover-row' },
        h('span', null, '士氣／護盾'),
        h('span', { className: 'bf-hover-value' }, `${Math.round(stats.cohesion)}%`),
      ),
      h(
        'div',
        { className: 'bf-hover-row' },
        h('span', null, '與選取距離'),
        h('span', { className: 'bf-hover-value' }, distanceLabel),
      ),
      h(
        'div',
        { className: 'bf-hover-row' },
        h('span', null, '目前目標'),
        h('span', { className: 'bf-hover-value bf-hover-target' }, target ? target.name : '自動索敵'),
      ),
    );

    this.positionHoverCard(clientX, clientY);
  }

  /** Show the pointer-following card for a terrain patch under the cursor. */
  public showTerrainHover(label: string, detail: string, clientX: number, clientY: number): void {
    clearChildren(this.hoverCard);
    this.hoverCard.append(
      h(
        'div',
        { className: 'bf-hover-head' },
        h('span', { className: 'bf-hover-name' }, label),
        h('span', { className: 'bf-hover-faction' }, '地形'),
      ),
      h('div', { className: 'bf-hover-class' }, detail),
    );
    this.positionHoverCard(clientX, clientY);
  }

  private positionHoverCard(clientX: number, clientY: number): void {
    this.hoverCard.style.display = '';
    const width = this.hoverCard.offsetWidth;
    const height = this.hoverCard.offsetHeight;
    const margin = 8;
    const offset = 14;
    let left = clientX + offset;
    let top = clientY + offset;
    if (left + width > window.innerWidth - margin) left = clientX - width - offset;
    if (top + height > window.innerHeight - margin) top = clientY - height - offset;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
    this.hoverCard.style.left = `${Math.round(left)}px`;
    this.hoverCard.style.top = `${Math.round(top)}px`;
  }

  public hideHover(): void {
    this.hoverCard.style.display = 'none';
  }

  private renderObjectives(sim: BattleSimulation): void {
    const states = sim.getObjectiveStates();
    this.objectiveBox.style.display = states.length > 0 ? '' : 'none';
    if (states.length === 0) return;

    const key = states.map((s) => `${s.id}:${s.label}:${s.kind}`).join('|');
    if (key !== this.objectiveKey) {
      this.objectiveKey = key;
      this.objectiveRows.clear();
      clearChildren(this.objectiveBox);
      for (const state of states) {
        const blueFill = h('div', { className: 'bf-obj-fill blue' });
        const redFill = h('div', { className: 'bf-obj-fill red' });
        const blueText = h('span', { className: 'bf-obj-pct' }, '0%');
        const redText = h('span', { className: 'bf-obj-pct' }, '0%');
        this.objectiveBox.appendChild(
          h(
            'div',
            { className: 'bf-obj-row' },
            h('div', { className: 'bf-obj-label' }, state.label),
            h(
              'div',
              { className: 'bf-obj-bar-row' },
              h('span', { className: 'bf-obj-side' }, '我'),
              h('div', { className: 'bf-obj-bar' }, blueFill),
              blueText,
            ),
            h(
              'div',
              { className: 'bf-obj-bar-row' },
              h('span', { className: 'bf-obj-side red' }, '敵'),
              h('div', { className: 'bf-obj-bar' }, redFill),
              redText,
            ),
          ),
        );
        this.objectiveRows.set(state.id, { blueFill, redFill, blueText, redText });
      }
    }

    for (const state of states) {
      const row = this.objectiveRows.get(state.id);
      if (!row) continue;
      row.blueFill.style.width = `${Math.round(state.blue.progress * 100)}%`;
      row.redFill.style.width = `${Math.round(state.red.progress * 100)}%`;
      row.blueText.textContent = state.blue.done ? '完成' : `${Math.round(state.blue.progress * 100)}%`;
      row.redText.textContent = state.red.done ? '完成' : `${Math.round(state.red.progress * 100)}%`;
    }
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
    const rules = sim.pack.rules;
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
      const status = resolveUnitStatus(u, rules);
      const troops = displayedTroopCount(u);
      const isSpaceOpera = sim.pack.presentation?.skin === 'space-opera';
      const label = `${u.name}：${status.text}${troops !== undefined ? (isSpaceOpera ? `，艦數 ${troops} 艘` : `，兵力 ${troops}`) : ''}`;
      if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
      const title = `${u.name} — ${status.text}`;
      if (btn.title !== title) btn.title = title;
      btn.setAttribute('aria-pressed', String(u.id === selectedId));
    }
  }

  private renderSelectedUnit(
    sim: BattleSimulation,
    ent: FormationEntity | null,
    divisionMode: boolean,
    appendWaypointMode: boolean,
  ): void {
    this.cmdRowEl.style.display = ent && !sim.outcome ? '' : 'none';
    if (!ent) {
      clearChildren(this.unitInfoEl);
      this.dockSummaryEl.textContent = '未選取單位';
      return;
    }

    const rules = sim.pack.rules;
    const unitStatus = resolveUnitStatus(ent, rules);
    const hpPctSummary = Math.round(Math.max(0, Math.min(1, ent.stats.integrity / Math.max(1, ent.stats.maxIntegrity))) * 100);
    const summaryText = `${ent.name}（${ent.classLabel}）· ${unitStatus.text} · 結構 ${hpPctSummary}% · 士氣 ${Math.round(ent.stats.cohesion)}%`;
    if (this.dockSummaryEl.textContent !== summaryText) {
      this.dockSummaryEl.textContent = summaryText;
    }
    this.renderSkillBar(sim);
    const terrain = getTerrainModifiersAt(rules, sim.scenario.terrain, ent.transform.x, ent.transform.y);
    const terrainDetail = describeTerrainModifiers(terrain.modifiers);

    const speedVal = Math.hypot(ent.transform.vx, ent.transform.vy) * rules.speedDisplayScale;
    const speedStr = `${Math.round(speedVal)} ${rules.unitSpeedUnit}`;
    const stance = sim.pack.formations[ent.stance.currentId];
    const stanceLabel = ent.stance.isDisordered
      ? `${rules.labels.disordered} ${Math.round(ent.stance.transitionProgress * 100)}%`
      : stance?.shortLabel ?? ent.stance.currentId;

    const troopCount = displayedTroopCount(ent);
    const cohesion = cohesionBar(ent.stats.cohesion, ent.stats.maxCohesion, rules.cohesionRouteThreshold);
    const cohesionRow = h(
      'div',
      { className: 'bf-cohesion-row' },
      h(
        'span',
        { className: 'bf-cohesion-label' },
        troopCount !== undefined
          ? (sim.pack.presentation?.skin === 'space-opera' ? `艦數 ${troopCount.toLocaleString()} 艘 · 士氣` : `兵力 ${troopCount} · 士氣`)
          : '士氣／護盾',
      ),
      h(
        'div',
        {
          className: 'bf-cohesion-bar',
          role: 'progressbar',
          'aria-label': '士氣',
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(Math.round(cohesion.pct)),
        },
        h('div', { className: 'bf-cohesion-waver-zone' }),
        h('div', { className: `bf-cohesion-fill ${cohesion.tone}`, style: { width: `${cohesion.pct}%` } }),
        h('div', { className: 'bf-cohesion-tick', style: { left: `${cohesion.tickPct}%` } }),
      ),
      h('span', { className: 'bf-cohesion-pct' }, `${Math.round(cohesion.pct)}%`),
    );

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

    const terrainRangeBonus = terrain.modifiers.rangeBonus;
    const weaponRows: HTMLElement[] = [];
    for (const mount of ent.weapons) {
      const spec = sim.pack.weapons[mount.weaponId];
      if (!spec) continue;
      const status = buildWeaponStatus({
        shooter: ent,
        mount,
        spec,
        target: target && target.alive ? target : null,
        rangeBonus: terrainRangeBonus,
        holdFire: ent.orders.holdFire,
      });
      const reloadPct = Math.round(status.reloadPct * 100);
      const arcMark = status.inArc === null ? '' : status.inArc ? ' ✓' : ' ✗';
      weaponRows.push(
        h(
          'div',
          { className: `bf-weapon-row ${status.ready ? 'ready' : 'blocked'}` },
          h(
            'div',
            { className: 'bf-weapon-head' },
            h('span', { className: 'bf-weapon-name' }, spec.name),
            h('span', { className: 'bf-weapon-caliber' }, spec.caliberLabel),
            h(
              'span',
              { className: `bf-weapon-state ${status.ready ? 'ready' : 'blocked'}` },
              WEAPON_BLOCKER_LABELS[status.blocker],
            ),
          ),
          h(
            'div',
            { className: 'bf-weapon-reload' },
            h(
              'div',
              { className: 'bf-weapon-bar' },
              h('div', {
                className: `bf-weapon-fill ${status.ready ? 'ready' : ''}`,
                style: { width: `${reloadPct}%` },
              }),
            ),
            h('span', { className: 'bf-weapon-pct' }, `裝填 ${reloadPct}%`),
          ),
          h(
            'div',
            { className: 'bf-weapon-meta' },
            h('span', null, `彈藥 ${status.ammoLabel}`),
            h('span', null, `射程 ${sim.formatDistance(spec.minRange)} – ${sim.formatDistance(status.effectiveRange)}`),
            h('span', null, `射界 ${MOUNT_ARCS[mount.mountArc].label}${arcMark}`),
          ),
        ),
      );
    }
    const weaponPanel = h(
      'div',
      { className: 'bf-weapon-panel' },
      h('div', { className: 'bf-weapon-panel-title' }, '武器狀態'),
      weaponRows.length > 0
        ? h('div', { className: 'bf-weapon-list' }, ...weaponRows)
        : h('div', { className: 'bf-weapon-empty' }, '此單位沒有武器'),
    );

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
        h('span', { className: unitStatus.className }, unitStatus.text),
        h('span', { className: 'bf-unit-class' }, speedStr),
      ),
      cohesionRow,
      subRow,
      h(
        'div',
        { className: 'bf-unit-meta-row' },
        h('span', { className: 'bf-terrain-badge' }, `地形 ${terrain.modifiers.label}｜${terrainDetail}`),
        h(
          'div',
          { className: 'bf-target-meta' },
          target && target.alive
            ? h('span', null, '目標 ', h('span', { className: 'bf-target-name' }, target.name), ` ${targetDist}`)
            : h('span', null, '目標 自動索敵'),
        ),
      ),
      weaponPanel,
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

    setCmd(btns.division, divisionMode ? `分隊指揮：${ent.divisionName}` : '單一單位指揮', divisionMode ? 'active' : '');
    btns.division.title = divisionMode ? `目前指揮整個分隊「${ent.divisionName}」，點擊改為只指揮單一單位` : '目前只指揮選取的單位，點擊改為指揮整個分隊';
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
    btns.division.setAttribute('aria-pressed', String(divisionMode));
    btns.waypoint.setAttribute('aria-pressed', String(appendWaypointMode));
    btns.ai.setAttribute('aria-pressed', String(isAuto));
    btns.holdFire.setAttribute('aria-pressed', String(ent.orders.holdFire));
    btns.clearWaypoints.style.display = wpCount > 0 ? '' : 'none';
    btns.clearTarget.style.display = target?.alive ? '' : 'none';
  }

  private renderSkillBar(sim: BattleSimulation): void {
    const skills = sim.getAvailableSkills('blue').slice(0, 3);
    const sig = skills
      .map((s) => `${s.skill.id}:${Math.ceil(s.activeRemaining)}:${Math.ceil(s.cooldownRemaining)}:${sim.phase}`)
      .join('|');
    if (sig === this.lastSkillSig) return;
    this.lastSkillSig = sig;
    clearChildren(this.skillBarEl);
    if (skills.length === 0) return;

    for (const item of skills) {
      const isActive = item.activeRemaining > 0;
      const isCd = item.cooldownRemaining > 0;
      const label = isActive
        ? `⚡ ${item.skill.name} ${Math.ceil(item.activeRemaining)}s`
        : isCd
          ? `⏳ ${item.skill.name} ${Math.ceil(item.cooldownRemaining)}s`
          : `⚡ ${item.skill.name}`;
      const btn = h(
        'button',
        {
          className: `bf-cmd-btn ${isActive ? 'warn-active' : !isCd && sim.phase === 'battle' ? 'active' : ''}`,
          style: { padding: '3px 9px', fontSize: '11.5px', opacity: isCd ? '0.6' : '1' },
          title: `${item.commanderName}：${item.skill.description}`,
          disabled: isCd || isActive || sim.phase !== 'battle',
          onClick: () => {
            sim.activateCommanderSkill('blue', item.skill.id);
            this.lastSkillSig = '';
            this.renderSkillBar(sim);
          },
        },
        label,
      );
      this.skillBarEl.appendChild(btn);
    }
  }
}
