import type { DataPack } from '../../types';
import { BgmPlayer } from '../../audio/bgm';
import { getFactionPalette, type FactionPaletteId } from '../../render/factionPalette';
import { h } from '../../ui/dom';
import { Logh3AssetLoader } from '../assets/loader';
import { createAdmiralPortraitBadge } from '../assets/portraitBadge';
import { createLogh3EndingOverlay } from './titleAndResultOverlays';
import {
  loadLogh3Settings,
  openLogh3OptionsModal,
  saveLogh3Settings,
  type Logh3CutinMode,
  type Logh3UserSettings,
} from './settingsAndSaves';
import { applyCustomLogh3BgmOverrides, createLogh3BgmPack } from '../audio/logh3Bgm';
import { Logh3SfxPlayer } from '../audio/logh3Sfx';
import type { Logh3FactionId, Logh3Pack } from '../types';
import { runLogh3TacticalAI } from '../tactical/ai';
import { createDemoLogh3Battle } from '../tactical/demoBattle';
import {
  DEFAULT_LOGH3_FORMATIONS,
  totalFleetShips,
  totalFleetStrength,
  type Logh3FleetOrderKind,
} from '../tactical/fleetOrg';
import type { Logh3BattleEngine, Logh3BattleEvent } from '../tactical/phaseEngine';
import {
  renderLogh3Tactical,
  screenToWorld,
  type Logh3ViewportCamera,
  type Logh3VisualEffect,
} from '../render/tacticalRenderer';

export interface MountLogh3Options {
  /** Music to use; defaults to the bundled symphonic set. Strategic campaigns pass the project's own. */
  bgmPack?: DataPack;
  pack?: Logh3Pack;
  initialFaction?: Logh3FactionId;
  /** Optional pre-built battle engine handed off from the strategic campaign map. */
  engine?: Logh3BattleEngine;
  /** Optional title override (e.g. region name during campaign battle handoff). */
  title?: string;
  /** Callback when exiting back to the strategic campaign map. */
  onExit?: (engine: Logh3BattleEngine) => void;
  /** Carry over BGM toggle state from the strategic campaign view. */
  initialBgmEnabled?: boolean;
  /** Carry over Cut-In animation mode ('all' | 'important' | 'off'). */
  initialCutinMode?: Logh3CutinMode;
  /** Whether the parent campaign is running in HOI-style Ironman mode. */
  ironman?: boolean;
  /** Notify parent campaign when user updates Options (BGM / Cut-In mode). */
  onSettingsChange?: (next: Logh3UserSettings) => void;
}

const PHASE_LABELS: Record<string, string> = {
  preparation: '準備階段',
  spotting: '索敵階段',
  movement: '移動階段',
  combat: '交戰階段',
  cleanup: '結算階段',
};

const ORDER_LABELS: Record<Logh3FleetOrderKind, string> = {
  move: '移動',
  rotate: '回轉',
  attack: '攻擊',
  defend: '防禦',
  scout: '索敵',
  occupy: '占領',
  retreat: '撤退',
  hold: '待命',
};

/**
 * Mount the playable Phase 4 LOGH3 turn-based tactical MVP inside `root`.
 * Accessible via `?mode=logh3` or when a DataPack includes `pack.logh3`.
 */
export function mountLogh3TacticalView(root: HTMLElement, options: MountLogh3Options = {}): () => void {
  let viewerFaction: Logh3FactionId = options.initialFaction ?? 0;
  let engine: Logh3BattleEngine = options.engine ?? createDemoLogh3Battle(options.pack);
  let selectedFleetId: string | null =
    engine.fleets.find((f) => f.faction === viewerFaction)?.id ?? null;
  let activeOrderMode: Logh3FleetOrderKind = 'move';
  const savedSettings = loadLogh3Settings();
  let revealEnemies = false;
  let cutinMode: Logh3CutinMode = options.initialCutinMode ?? savedSettings.cutinMode;
  let bgmEnabled = options.initialBgmEnabled ?? savedSettings.bgmEnabled;
  let endingOverlayShown = false;
  const bgm = new BgmPlayer();
  const bgmPack = options.bgmPack ?? createLogh3BgmPack();
  const assetLoader = new Logh3AssetLoader('');
  // Preload all 5 cut-in backdrops & generic faction portraits so turn-1 volleys render with zero pop-in
  assetLoader.getCutinSprite('attack', 0);
  assetLoader.getCutinSprite('attack', 1);
  assetLoader.getCutinSprite('defend', 0);
  assetLoader.getCutinSprite('defend', 1);
  assetLoader.getCutinSprite('fortress_gun', 0);
  assetLoader.getDefaultAdmiralPortrait(0);
  assetLoader.getDefaultAdmiralPortrait(1);
  const sfx = new Logh3SfxPlayer();
  let currentBgmContext: 'battle' | 'climax' | 'victory' | 'defeat' = 'battle';
  let customBgmReady = false;
  const activeTrackTag = (): string => {
    if (!bgmEnabled || !customBgmReady) return '';
    const uri = bgm.resolveUri(bgmPack, currentBgmContext);
    if (!uri) return '';
    const file = decodeURIComponent(uri.split('/').pop() ?? '').replace(/\.mp3$/i, '');
    return file ? ` (${file})` : '';
  };
  const refreshCustomBgm = () => {
    void applyCustomLogh3BgmOverrides(bgmPack, assetLoader, viewerFaction).then((count) => {
      if (count > 0) customBgmReady = true;
      if (bgmEnabled) {
        bgm.setMuted(false);
        bgm.playForContext(bgmPack, currentBgmContext);
      }
      if (typeof refreshHud === 'function') refreshHud();
    });
  };
  void sfx.preloadCustomSfx(assetLoader);

  // Active combat / fortress / formation VFX animation state + sequential Cut-In queue
  interface ActiveFx {
    fx: Logh3VisualEffect;
    startMs: number;
    durationMs: number;
  }
  let activeEffects: ActiveFx[] = [];
  let cutinQueue: Array<{ fx: Logh3VisualEffect; durationMs: number }> = [];
  let cutinQueueTotal = 0;
  let cutinQueueIndex = 0;
  let currentCutin: ActiveFx | null = null;
  let fxRafId: number | null = null;
  let fxSeq = 0;

  const stopFxLoop = () => {
    if (fxRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(fxRafId);
      fxRafId = null;
    }
  };

  const advanceCutinQueue = (now: number) => {
    if (cutinQueue.length === 0) {
      currentCutin = null;
      cutinQueueTotal = 0;
      cutinQueueIndex = 0;
      return;
    }
    const nextItem = cutinQueue.shift()!;
    cutinQueueIndex += 1;
    currentCutin = {
      fx: { ...nextItem.fx, progress: 0 },
      startMs: now,
      durationMs: nextItem.durationMs,
    };
  };

  const spawnEffectsFromEvents = (newEvents: readonly Logh3BattleEvent[]) => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let added = false;
    let playedFortress = false;
    let playedBeam = false;
    let playedExplosion = false;
    const combatCandidates: Array<{ fx: Logh3VisualEffect; durationMs: number }> = [];
    for (const ev of newEvents) {
      if (ev.kind === 'fortress_gun' && !playedFortress) {
        sfx.play('fortress_gun');
        playedFortress = true;
      } else if (ev.kind === 'volley' && !playedBeam) {
        sfx.play('beam_volley');
        playedBeam = true;
      } else if (ev.kind === 'flagship_transfer' && !playedExplosion) {
        sfx.play('explosion');
        playedExplosion = true;
      }
      if (ev.kind === 'volley' || ev.kind === 'fortress_gun') {
        if (ev.fromX === undefined || ev.fromY === undefined || ev.toX === undefined || ev.toY === undefined) {
          continue;
        }
        const atkFleet =
          engine.fleets.find((f) => f.id === ev.fleetId) ??
          engine.fleets.find((f) => f.name === ev.attackerName);
        const defFleet =
          engine.fleets.find((f) => f.id === ev.targetFleetId) ??
          engine.fleets.find((f) => f.name === ev.defenderName);
        const atkSite = !atkFleet
          ? engine.sites.find((s) => s.name === ev.attackerName)
          : undefined;
        const defSite = !defFleet
          ? engine.sites.find((s) => s.name === ev.defenderName)
          : undefined;
        const resolvedAtkFaction: Logh3FactionId =
          atkFleet?.faction ??
          (atkSite?.owner === 0 || atkSite?.owner === 1
            ? atkSite.owner
            : defFleet?.faction === 0
              ? 1
              : 0);
        const resolvedDefFaction: Logh3FactionId =
          defFleet?.faction ??
          (defSite?.owner === 0 || defSite?.owner === 1
            ? defSite.owner
            : resolvedAtkFaction === 0
              ? 1
              : 0);
        if (ev.kind === 'fortress_gun' && bgmEnabled && currentBgmContext === 'battle') {
          currentBgmContext = 'climax';
          bgm.playForContext(bgmPack, 'climax');
        }
        fxSeq += 1;
        const fxObj: Logh3VisualEffect = {
          id: `fx_${fxSeq}`,
          kind: ev.kind === 'fortress_gun' ? 'fortress_gun' : 'beam_volley',
          fromX: ev.fromX,
          fromY: ev.fromY,
          toX: ev.toX,
          toY: ev.toY,
          attackerName: ev.attackerName ?? '攻擊方',
          defenderName: ev.defenderName,
          attackerFaction: resolvedAtkFaction,
          defenderFaction: resolvedDefFaction,
          attackerAdmiralId: atkFleet?.admiral.id,
          defenderAdmiralId: defFleet?.admiral.id,
          weaponTag: ev.weaponTag,
          damage: ev.value,
          defending: ev.defending,
          progress: 0,
        };
        activeEffects.push({
          fx: fxObj,
          startMs: now,
          durationMs: ev.kind === 'fortress_gun' ? 2400 : 1800,
        });
        combatCandidates.push({
          fx: fxObj,
          durationMs:
            cutinMode === 'all'
              ? ev.kind === 'fortress_gun'
                ? 2100
                : 1550
              : ev.kind === 'fortress_gun'
                ? 2600
                : 2100,
        });
        added = true;
      } else if (ev.kind === 'site_captured' || ev.kind === 'reformed' || ev.kind === 'rotated' || ev.kind === 'flagship_transfer') {
        const tx = ev.toX ?? ev.fromX;
        const ty = ev.toY ?? ev.fromY;
        if (tx === undefined || ty === undefined) continue;
        fxSeq += 1;
        activeEffects.push({
          fx: {
            id: `fx_${fxSeq}`,
            kind: ev.kind,
            fromX: tx,
            fromY: ty,
            toX: tx,
            toY: ty,
            attackerName: ev.attackerName ?? '',
            defenderName: ev.defenderName,
            progress: 0,
          },
          startMs: now,
          durationMs: 1100,
        });
        added = true;
      }
    }

    // Populate Cut-In queue based on user's Cut-In mode ('all' | 'important' | 'off')
    if (cutinMode !== 'off' && combatCandidates.length > 0) {
      if (cutinMode === 'all') {
        cutinQueue = [...combatCandidates];
      } else {
        // 'important': pick fortress_gun first, otherwise highest damage volley
        const best = combatCandidates.slice().sort((a, b) => {
          const fa = a.fx.kind === 'fortress_gun' ? 1 : 0;
          const fb = b.fx.kind === 'fortress_gun' ? 1 : 0;
          if (fb !== fa) return fb - fa;
          return (b.fx.damage ?? 0) - (a.fx.damage ?? 0);
        })[0];
        cutinQueue = [best];
      }
      cutinQueueTotal = cutinQueue.length;
      cutinQueueIndex = 0;
      advanceCutinQueue(now);
      added = true;
    }

    if (added && fxRafId === null && typeof requestAnimationFrame === 'function') {
      const tick = (ts: number) => {
        const next: ActiveFx[] = [];
        for (const item of activeEffects) {
          const p = (ts - item.startMs) / item.durationMs;
          if (p < 1) {
            item.fx.progress = Math.max(0, p);
            next.push(item);
          }
        }
        activeEffects = next;

        if (currentCutin) {
          const cp = (ts - currentCutin.startMs) / currentCutin.durationMs;
          if (cp < 1) {
            currentCutin.fx.progress = Math.max(0, cp);
          } else {
            advanceCutinQueue(ts);
          }
        }

        draw();
        if (activeEffects.length > 0 || currentCutin !== null) {
          fxRafId = requestAnimationFrame(tick);
        } else {
          fxRafId = null;
        }
      };
      fxRafId = requestAnimationFrame(tick);
    }
  };

  const camera: Logh3ViewportCamera = {
    centerX: engine.map.worldW / 2,
    centerY: engine.map.worldH / 2,
    zoom: 0.48,
  };

  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragCamX = camera.centerX;
  let dragCamY = camera.centerY;

  const paletteOf = () => getFactionPalette((viewerFaction === 0 ? 'empire' : 'alliance') as FactionPaletteId);

  // Build layout using safe DOM helpers
  const shell = h('div', { className: 'logh3-shell' });
  shell.style.cssText =
    'display:flex;flex-direction:column;width:100vw;height:100vh;overflow:hidden;font-family:system-ui,sans-serif;';

  const topBar = h('div', { className: 'logh3-topbar' });
  topBar.style.cssText =
    'display:flex;align-items:center;gap:10px;padding:8px 14px;border-bottom:2px solid #c9a14a;flex-shrink:0;' +
    'background:linear-gradient(180deg, rgba(14,26,48,0.97), rgba(8,15,30,0.95));flex-wrap:wrap;' +
    'box-shadow:0 4px 16px rgba(0,0,0,0.45);z-index:5;';

  const titleBox = h('div', { style: 'display:flex;flex-direction:column;gap:2px;' });
  const titleBadge = h('strong', { style: 'font-size:13.5px;color:#f5d78e;' }, options.title ?? 'LOGH3 星域艦隊會戰');
  const statusSpan = h('span', { style: 'font-size:11.5px;color:#b8d4f4;' });
  titleBox.append(titleBadge, statusSpan);

  const duelBarWrap = h('div', {
    style: 'display:flex;align-items:center;gap:8px;min-width:220px;flex:1;max-width:360px;',
  });

  const btnStepTurn = h('button', { type: 'button' }, '▶ 執行本回合（5階段）');
  const btnStepPhase = h('button', { type: 'button' }, '單步階段');
  const btnSwitchFaction = h('button', { type: 'button' }, '切換視角');
  const btnReveal = h('button', { type: 'button' }, '顯示敵軍：關');
  const btnOptions = h('button', { type: 'button' }, '⚙ 選項');
  const btnReset = h('button', { type: 'button' }, '重新開戰');
  const btnBack = h('button', { type: 'button' }, options.onExit ? '結束並回寫戰略圖' : '返回 Battle-Forge');

  const actionGroup = h('div', { style: 'display:flex;align-items:center;gap:6px;margin-left:auto;flex-wrap:wrap;' });
  if (options.onExit) {
    // During campaign battles, hide sandbox/debug buttons (顯示敵軍 / 切換視角 / 重新開戰)
    btnReveal.style.display = 'none';
    btnSwitchFaction.style.display = 'none';
    btnReset.style.display = 'none';
    actionGroup.append(
      btnStepTurn,
      btnStepPhase,
      btnOptions,
      btnBack,
    );
  } else {
    actionGroup.append(
      btnStepTurn,
      btnStepPhase,
      btnSwitchFaction,
      btnReveal,
      btnOptions,
      btnReset,
      btnBack,
    );
  }

  topBar.append(titleBox, duelBarWrap, actionGroup);

  const bodyRow = h('div', { className: 'logh3-body' });
  bodyRow.style.cssText = 'display:flex;flex:1;min-height:0;position:relative;';

  const canvasWrap = h('div', { className: 'logh3-canvas-wrap' });
  canvasWrap.style.cssText = 'flex:1;position:relative;min-width:0;min-height:0;';

  const canvas = h('canvas', { className: 'logh3-canvas' }) as HTMLCanvasElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:crosshair;';

  let sideCollapsed = false;
  let sideWidthPx = 310;
  let resizingSide = false;
  let resizeStartX = 0;
  let resizeStartW = sideWidthPx;

  const btnExpandSide = h('button', { type: 'button' }, '◀ 展開戰術卡') as HTMLButtonElement;
  btnExpandSide.style.cssText =
    'position:absolute;top:12px;right:12px;z-index:12;display:none;padding:6px 11px;' +
    'border:1px solid #f5d78e;border-radius:6px;background:rgba(12,22,42,0.92);color:#f5d78e;' +
    'font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.45);';
  canvasWrap.append(canvas, btnExpandSide);

  // Draggable resize sash between battlefield canvas and right tactical panel
  const resizeHandle = h('div', { title: '拖曳調整戰術卡寬度（雙擊重設）' });
  resizeHandle.style.cssText =
    'width:6px;flex:0 0 6px;cursor:col-resize;background:rgba(85,126,170,0.42);' +
    'border-left:1px solid rgba(201,161,74,0.35);transition:background 0.15s;';

  const sidePanel = h('aside', { className: 'logh3-side' });
  const applySideLayout = () => {
    const clampedW = Math.max(220, Math.min(540, Math.round(sideWidthPx)));
    sideWidthPx = clampedW;
    if (sideCollapsed) {
      sidePanel.style.display = 'none';
      resizeHandle.style.display = 'none';
      btnExpandSide.style.display = 'block';
    } else {
      sidePanel.style.display = 'flex';
      sidePanel.style.width = `${clampedW}px`;
      resizeHandle.style.display = 'block';
      btnExpandSide.style.display = 'none';
    }
  };
  sidePanel.style.cssText =
    `width:${sideWidthPx}px;flex:0 0 auto;box-sizing:border-box;` +
    'display:flex;flex-direction:column;gap:10px;padding:12px;overflow-y:auto;font-size:13px;';

  const sideControlBar = h('div', {});
  sideControlBar.style.cssText =
    'flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:6px;' +
    'padding-bottom:6px;border-bottom:1px solid rgba(201,161,74,0.35);';
  const sideTitleLbl = h('span', { style: 'font-size:12px;font-weight:700;color:#f5d78e;' }, '戰術指揮卡');
  const sideBtnGroup = h('div', { style: 'display:flex;align-items:center;gap:4px;' });
  const btnSideNarrow = h('button', { type: 'button', title: '縮小寬度' }, '−') as HTMLButtonElement;
  const btnSideWide = h('button', { type: 'button', title: '放大寬度' }, '＋') as HTMLButtonElement;
  const btnCollapseSide = h('button', { type: 'button', title: '收合右側戰術卡' }, '收合 ▶') as HTMLButtonElement;
  const miniSideBtnCss =
    'padding:2px 7px;font-size:11px;border:1px solid rgba(245,215,142,0.45);border-radius:4px;' +
    'background:rgba(20,36,64,0.88);color:#f5d78e;cursor:pointer;';
  btnSideNarrow.style.cssText = miniSideBtnCss;
  btnSideWide.style.cssText = miniSideBtnCss;
  btnCollapseSide.style.cssText = miniSideBtnCss;
  sideBtnGroup.append(btnSideNarrow, btnSideWide, btnCollapseSide);
  sideControlBar.append(sideTitleLbl, sideBtnGroup);

  let rosterCollapsed = false;
  const myFleetSection = h('div', {});
  myFleetSection.style.cssText =
    'flex:0 0 auto;display:flex;flex-direction:column;gap:5px;' +
    'padding-bottom:8px;border-bottom:1px solid rgba(130,170,220,0.28);';
  const myFleetHeader = h('div', {});
  myFleetHeader.style.cssText =
    'font-size:11.5px;font-weight:700;color:#f5d78e;display:flex;justify-content:space-between;align-items:center;gap:6px;';
  const myFleetListBox = h('div', {});
  myFleetListBox.style.cssText =
    'display:flex;flex-direction:column;gap:4px;max-height:clamp(120px, 24vh, 210px);overflow-y:auto;padding-right:2px;';
  myFleetSection.append(myFleetHeader, myFleetListBox);

  const fleetBox = h('div', {});
  fleetBox.style.cssText = 'flex:0 0 auto;';
  const orderRow = h('div', {});
  orderRow.style.cssText = 'flex:0 0 auto;display:flex;flex-wrap:wrap;gap:6px;';
  const hintBox = h(
    'div',
    {},
    '操作：點上方我軍清單或按 Tab 快速定位艦隊（Space 回焦）→ 下達移動／回轉／索敵／防禦，點敵艦隊攻擊或點行星要塞占領；右鍵拖曳、滾輪縮放。',
  );
  hintBox.style.cssText = 'flex:0 0 auto;font-size:12px;opacity:0.85;line-height:1.4;';
  const logBox = h('div', {});
  logBox.style.cssText =
    'flex:1 0 120px;min-height:120px;overflow-y:auto;border-top:1px solid rgba(255,255,255,0.2);padding-top:8px;';

  sidePanel.append(sideControlBar, myFleetSection, fleetBox, orderRow, hintBox, logBox);
  bodyRow.append(canvasWrap, resizeHandle, sidePanel);
  applySideLayout();
  shell.append(topBar, bodyRow);
  root.replaceChildren(shell);

  const styleButton = (btn: HTMLButtonElement, active = false) => {
    const p = paletteOf();
    btn.style.cssText = active
      ? 'padding:5px 11px;border:1px solid #f5d78e;border-radius:4px;cursor:pointer;font-size:12px;' +
        'background:linear-gradient(180deg,#d9a441,#a6721a);color:#111;font-weight:800;'
      : `padding:5px 10px;border:1px solid ${p.metal};border-radius:4px;cursor:pointer;font-size:12px;` +
        `background:rgba(20,36,64,0.88);color:#eef4ff;font-weight:500;`;
  };

  const applyTheme = () => {
    shell.style.background = '#070c18';
    shell.style.color = '#eef4ff';
    sidePanel.style.background = 'linear-gradient(180deg, rgba(14,24,44,0.96), rgba(8,14,28,0.98))';
    sidePanel.style.borderLeftColor = '#557eaa';
    for (const btn of [btnStepTurn, btnStepPhase, btnSwitchFaction, btnReveal, btnOptions, btnReset, btnBack]) {
      styleButton(btn as HTMLButtonElement, btn === btnStepTurn);
    }
    if (options.onExit) {
      btnReveal.style.display = 'none';
      btnSwitchFaction.style.display = 'none';
      btnReset.style.display = 'none';
    }
  };

  const draw = () => {
    const rect = canvasWrap.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const hPx = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== w || canvas.height !== hPx) {
      canvas.width = w;
      canvas.height = hPx;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderLogh3Tactical(ctx, engine, w, hPx, {
      viewerFaction,
      palette: paletteOf(),
      camera,
      selectedFleetId,
      revealEnemies,
      effects: activeEffects.map((a) => a.fx),
      assets: assetLoader,
      showCutin: cutinMode !== 'off',
      activeCutin: currentCutin ? currentCutin.fx : null,
      cutinQueueLabel:
        cutinQueueTotal > 1 ? `${cutinQueueIndex} / ${cutinQueueTotal} · Esc 略過` : undefined,
    });
  };
  assetLoader.setOnAssetLoaded(draw);

  const refreshHud = () => {
    applyTheme();
    const p = paletteOf();
    const factionLabel = viewerFaction === 0 ? '帝國軍' : '同盟軍';
    const endSuffix = engine.ended
      ? engine.endReason === 'turn_limit'
        ? ` ｜ 本月滿 ${engine.maxTurns} 回合（保留陣位）`
        : ` ｜ 勝負已分：${engine.winner === 0 ? '帝國勝' : engine.winner === 1 ? '同盟勝' : '平手'}`
      : '';
    statusSpan.textContent = `［${factionLabel}］ 第 ${engine.turn} / ${engine.maxTurns} 回合 · ${PHASE_LABELS[engine.currentPhase] ?? engine.currentPhase}${endSuffix}`;
    btnReveal.textContent = `顯示敵軍：${revealEnemies ? '開' : '關'}`;
    btnOptions.textContent = '⚙ 選項';

    // Fleet strength duel bar (Empire vs Alliance)
    const empShips = engine.fleets
      .filter((f) => f.alive && f.faction === 0)
      .reduce((acc, f) => acc + totalFleetShips(f), 0);
    const allShips = engine.fleets
      .filter((f) => f.alive && f.faction === 1)
      .reduce((acc, f) => acc + totalFleetShips(f), 0);
    const totalShips = Math.max(1, empShips + allShips);
    const empPct = Math.round((empShips / totalShips) * 100);
    duelBarWrap.replaceChildren(
      h('span', { style: 'font-size:11.5px;font-weight:700;color:#6bb8ff;white-space:nowrap;' }, `帝 ${empShips.toLocaleString()}`),
      h(
        'div',
        {
          style:
            'flex:1;height:8px;border-radius:4px;overflow:hidden;display:flex;background:rgba(255,255,255,0.12);border:1px solid rgba(150,185,230,0.3);',
        },
        h('div', { style: `width:${empPct}%;background:linear-gradient(90deg,#2d7dd2,#5eb8ff);` }),
        h('div', { style: `flex:1;background:linear-gradient(90deg,#ff9f68,#e85d3f);` }),
      ),
      h('span', { style: 'font-size:11.5px;font-weight:700;color:#ff9472;white-space:nowrap;' }, `同 ${allShips.toLocaleString()}`),
    );

    // Order buttons
    orderRow.replaceChildren();
    for (const kind of ['move', 'rotate', 'attack', 'occupy', 'defend', 'scout', 'retreat', 'hold'] as Logh3FleetOrderKind[]) {
      const b = h('button', { type: 'button' }, ORDER_LABELS[kind]) as HTMLButtonElement;
      styleButton(b, activeOrderMode === kind);
      b.addEventListener('click', () => {
        activeOrderMode = kind;
        if (selectedFleetId && (kind === 'defend' || kind === 'hold')) {
          engine.setFleetOrder(selectedFleetId, { kind });
        } else if (selectedFleetId && kind === 'retreat') {
          const fl = engine.fleets.find((f) => f.id === selectedFleetId && f.alive);
          const exit = fl ? engine.getBestRetreatExit(fl) : null;
          if (fl && exit) {
            engine.setFleetOrder(fl.id, {
              kind: 'retreat',
              targetX: exit.x,
              targetY: exit.y,
              retreatToRegionId: exit.targetRegionId,
            });
          } else if (fl) {
            engine.events.push({
              turn: engine.turn,
              phase: engine.currentPhase,
              kind: 'moved',
              fleetId: fl.id,
              detail: `⚠ ${fl.name} 四周航道遭敵封鎖，無合法撤退出口！`,
            });
          }
        }
        refreshHud();
        draw();
      });
      orderRow.appendChild(b);
    }

    // Friendly fleet quick-jump roster (click to select & center camera; Tab cycles)
    const myAliveFleets = engine.fleets.filter((f) => f.alive && f.faction === viewerFaction);
    const toggleRosterBtn = h(
      'button',
      { type: 'button' },
      rosterCollapsed ? '展開' : '收合',
    ) as HTMLButtonElement;
    toggleRosterBtn.style.cssText =
      'padding:1px 6px;font-size:10.5px;border:1px solid rgba(245,215,142,0.45);border-radius:3px;' +
      'background:rgba(20,36,64,0.85);color:#f5d78e;cursor:pointer;flex-shrink:0;';
    toggleRosterBtn.addEventListener('click', () => {
      rosterCollapsed = !rosterCollapsed;
      refreshHud();
    });
    myFleetHeader.replaceChildren(
      h('span', {}, `我軍艦隊（${myAliveFleets.length}）`),
      h(
        'span',
        { style: 'display:flex;align-items:center;gap:6px;' },
        h('span', { style: 'opacity:0.7;font-weight:400;font-size:10.5px;' }, 'Tab切換'),
        toggleRosterBtn,
      ),
    );
    myFleetListBox.style.display = rosterCollapsed ? 'none' : 'flex';
    myFleetListBox.replaceChildren();
    for (const fl of myAliveFleets) {
      const isSel = fl.id === selectedFleetId;
      const ships = totalFleetShips(fl);
      const orderTag = ORDER_LABELS[fl.order.kind] ?? fl.order.kind;
      const thumb = createAdmiralPortraitBadge(fl.admiral.id, fl.admiral.name, fl.faction, p, 24);
      const itemBtn = h(
        'button',
        { type: 'button' },
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:6px;width:100%;' },
          thumb,
          h(
            'div',
            { style: 'flex:1;min-width:0;text-align:left;line-height:1.2;' },
            h(
              'div',
              { style: 'font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' },
              `${fl.name} · ${fl.admiral.name}`,
            ),
            h(
              'div',
              { style: 'font-size:10.5px;opacity:0.82;' },
              `${ships.toLocaleString()} 艘 ｜ [${orderTag}]`,
            ),
          ),
        ),
      ) as HTMLButtonElement;
      itemBtn.style.cssText =
        `flex:0 0 auto;width:100%;padding:4px 6px;border-radius:4px;cursor:pointer;` +
        `border:1px solid ${isSel ? '#f5d78e' : 'rgba(130,170,220,0.3)'};` +
        `background:${isSel ? 'rgba(54,88,144,0.9)' : 'rgba(12,22,42,0.72)'};color:#eef4ff;`;
      itemBtn.addEventListener('click', () => {
        selectedFleetId = fl.id;
        camera.centerX = fl.x;
        camera.centerY = fl.y;
        refreshHud();
        draw();
      });
      myFleetListBox.appendChild(itemBtn);
    }

    // Selected fleet details
    fleetBox.replaceChildren();
    const sel = engine.fleets.find((f) => f.id === selectedFleetId && f.alive);
    if (!sel) {
      fleetBox.appendChild(h('div', {}, '尚未選取我方艦隊（請點畫布上的艦隊）。'));
    } else {
      const eff = sel.effectiveStats;
      const badge = createAdmiralPortraitBadge(sel.admiral.id, sel.admiral.name, sel.faction, p, 54);
      const adjBadge = sel.adjutant
        ? createAdmiralPortraitBadge(sel.adjutant.id, sel.adjutant.name, sel.faction, p, 38)
        : null;
      const headerRow = h(
        'div',
        { style: 'display:flex;gap:8px;align-items:center;margin-bottom:6px;' },
        badge,
        ...(adjBadge ? [adjBadge] : []),
        h(
          'div',
          {},
          h('div', { style: 'font-weight:700;font-size:14px;' }, `${sel.name}（${ORDER_LABELS[sel.order.kind]}）`),
          h('div', { style: 'font-size:12px;' }, `提督：${sel.admiral.name}${sel.adjutant ? ` ／ 副官：${sel.adjutant.name}` : ''}`),
          sel.admiral.flagship ? h('div', { style: 'font-size:11px;opacity:0.85;' }, `旗艦：${sel.admiral.flagship}`) : h('span', {}),
        ),
      );
      const deg = Math.round(((sel.headingRad * 180) / Math.PI + 360) % 360);
      fleetBox.append(
        headerRow,
        h('div', {}, `總艦數：${totalFleetShips(sel).toLocaleString()} ｜ 戰力：${totalFleetStrength(sel).toLocaleString()}`),
        h('div', {}, `移動力：${sel.mobility}% ｜ 士氣：${sel.morale} ｜ 航向：${deg}°`),
        h(
          'div',
          { style: 'margin-top:4px;font-size:12px;opacity:0.9;' },
          `統率 ${eff.leadership} · 運用 ${eff.operation} · 光線 ${eff.beam} · 飛彈 ${eff.missile} · 防禦 ${eff.defense} · 占領 ${eff.occupation}`,
        ),
      );

      // Quick rotation controls (↺ -45° / ↻ +45°) + 8-formation switcher + commander swap
      const formations =
        options.pack?.formations && options.pack.formations.length >= 8
          ? options.pack.formations
          : DEFAULT_LOGH3_FORMATIONS;

      const btnTurnL = h('button', { type: 'button' }, '↺ 左轉45°') as HTMLButtonElement;
      const btnTurnR = h('button', { type: 'button' }, '↻ 右轉45°') as HTMLButtonElement;
      styleButton(btnTurnL);
      styleButton(btnTurnR);
      btnTurnL.addEventListener('click', () => {
        const baseHeading =
          sel.order.kind === 'rotate' && sel.order.targetHeadingRad !== undefined
            ? sel.order.targetHeadingRad
            : sel.headingRad;
        engine.setFleetOrder(sel.id, { kind: 'rotate', targetHeadingRad: baseHeading - Math.PI / 4 });
        refreshHud();
        draw();
      });
      btnTurnR.addEventListener('click', () => {
        const baseHeading =
          sel.order.kind === 'rotate' && sel.order.targetHeadingRad !== undefined
            ? sel.order.targetHeadingRad
            : sel.headingRad;
        engine.setFleetOrder(sel.id, { kind: 'rotate', targetHeadingRad: baseHeading + Math.PI / 4 });
        refreshHud();
        draw();
      });

      const fmSelect = h('select', {}) as HTMLSelectElement;
      fmSelect.style.cssText = `padding:3px 6px;border:1px solid ${p.metal};background:${p.surfaceDark};color:${p.ink};font-size:12px;border-radius:3px;`;
      for (const fm of formations) {
        const opt = h('option', { value: String(fm.index) }, `陣形：${fm.name}`) as HTMLOptionElement;
        if (fm.index === sel.formationIndex) opt.selected = true;
        fmSelect.appendChild(opt);
      }
      fmSelect.addEventListener('change', () => {
        const chosen = formations.find((f) => f.index === Number(fmSelect.value));
        if (!chosen) return;
        const prevLen = engine.events.length;
        engine.reformFleet(sel.id, chosen);
        spawnEffectsFromEvents(engine.events.slice(prevLen));
        refreshHud();
        draw();
      });

      const controlBar = h(
        'div',
        { style: 'display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;align-items:center;' },
        btnTurnL,
        btnTurnR,
        fmSelect,
      );

      // Swap commander & adjutant if adjutant is aboard, or pick from pack admirals
      if (sel.adjutant) {
        const btnSwapAdj = h('button', { type: 'button' }, '正副司令互換') as HTMLButtonElement;
        styleButton(btnSwapAdj);
        btnSwapAdj.addEventListener('click', () => {
          if (!sel.adjutant) return;
          engine.setFleetCommand(sel.id, sel.adjutant, sel.admiral);
          refreshHud();
          draw();
        });
        controlBar.appendChild(btnSwapAdj);
      }

      if (options.pack?.admirals && options.pack.admirals.length > 0) {
        const sameFaction = options.pack.admirals.filter((a) => a.alive && a.faction === sel.faction);
        const admSelect = h('select', {}) as HTMLSelectElement;
        admSelect.style.cssText = `padding:3px 6px;border:1px solid ${p.metal};background:${p.surfaceDark};color:${p.ink};font-size:12px;border-radius:3px;max-width:100%;`;
        for (const a of sameFaction) {
          const opt = h('option', { value: String(a.id) }, `司令：${a.name} (統${a.stats.leadership})`) as HTMLOptionElement;
          if (a.id === sel.admiral.id) opt.selected = true;
          admSelect.appendChild(opt);
        }
        admSelect.addEventListener('change', () => {
          const nextAdm = sameFaction.find((a) => a.id === Number(admSelect.value));
          if (!nextAdm) return;
          const nextAdj = sel.adjutant && sel.adjutant.id !== nextAdm.id ? sel.adjutant : null;
          engine.setFleetCommand(sel.id, nextAdm, nextAdj);
          refreshHud();
          draw();
        });
        controlBar.appendChild(admSelect);
      }

      fleetBox.appendChild(controlBar);
      const sqList = h('div', { style: 'margin-top:6px;font-size:12px;display:flex;flex-direction:column;gap:2px;' });
      for (const sq of sel.squadrons) {
        if (!sq.alive) continue;
        const spec = engine.shipKinds[sel.faction][sq.shipKind];
        const tag = sq.isFlagship ? '★旗艦' : `槽${sq.slotIndex}`;
        sqList.appendChild(
          h('div', {}, `${tag} [${spec?.code ?? sq.shipKind}] ${spec?.name ?? ''}：${sq.ships.toLocaleString()} 艘 (彈${sq.ammo})`),
        );
      }
      fleetBox.appendChild(sqList);
    }

    // Recent battle log
    logBox.replaceChildren(h('div', { style: 'font-weight:700;margin-bottom:4px;' }, '戰報紀錄'));
    const recent = engine.events.slice(-14).reverse();
    if (recent.length === 0) {
      logBox.appendChild(h('div', { style: 'opacity:0.75;' }, '尚無行動紀錄，請下令後點擊「執行本回合」。'));
    } else {
      for (const ev of recent) {
        logBox.appendChild(
          h('div', { style: 'font-size:12px;margin-bottom:3px;opacity:0.92;' }, `[T${ev.turn} ${PHASE_LABELS[ev.phase] ?? ev.phase}] ${ev.detail}`),
        );
      }
    }
  };

  const maybeShowTacticalEnding = () => {
    if (!engine.ended || endingOverlayShown) return;
    endingOverlayShown = true;
    const isTurnLimit = engine.endReason === 'turn_limit';
    const victory = isTurnLimit ? true : engine.winner === viewerFaction;
    const empShips = engine.fleets
      .filter((f) => f.alive && f.faction === 0)
      .reduce((acc, f) => acc + totalFleetShips(f), 0);
    const allShips = engine.fleets
      .filter((f) => f.alive && f.faction === 1)
      .reduce((acc, f) => acc + totalFleetShips(f), 0);
    const headline = isTurnLimit
      ? `⏳ 本月會戰暫告段落（滿 ${engine.maxTurns} 回合）`
      : engine.winner === 0
        ? victory
          ? '★ 會戰勝利・帝國軍凱旋'
          : '會戰敗北・帝國軍獲勝'
        : engine.winner === 1
          ? victory
            ? '★ 會戰勝利・同盟軍凱旋'
            : '會戰敗北・同盟軍獲勝'
          : '會戰平局・雙方撤離';

    const overlay = createLogh3EndingOverlay({
      kind: 'tactical',
      victory,
      winnerFaction: engine.winner === 0 || engine.winner === 1 ? engine.winner : null,
      viewerFaction,
      headline,
      subtitle: isTurnLimit
        ? `${options.title ?? '星域會戰'}已達本月 ${engine.maxTurns} 回合上限。雙方艦隊陣位與戰損已保存，將於下個月繼續開打。`
        : `${options.title ?? '星域會戰'}於第 ${engine.turn} 回合分出勝負。`,
      stats: [
        { label: '經過回合', value: `第 ${engine.turn} / ${engine.maxTurns} 回合` },
        {
          label: '戰果狀態',
          value: isTurnLimit
            ? '跨月延續（已保存陣位）'
            : engine.winner === 0
              ? '銀河帝國軍勝'
              : engine.winner === 1
                ? '自由行星同盟軍勝'
                : '平手',
        },
        { label: '帝國殘存艦艇', value: `${empShips.toLocaleString()} 艘` },
        { label: '同盟殘存艦艇', value: `${allShips.toLocaleString()} 艘` },
      ],
      primaryLabel: options.onExit ? (isTurnLimit ? '保存陣位並返回戰略圖' : '回寫戰略圖') : '再戰一場',
      onPrimary: () => {
        bgm.stop();
        if (options.onExit) {
          options.onExit(engine);
        } else {
          endingOverlayShown = false;
          engine = createDemoLogh3Battle(options.pack, Math.floor(Math.random() * 900000) + 10000);
          selectedFleetId = engine.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
          refreshHud();
          draw();
        }
      },
      secondaryLabel: '檢視戰場',
      onSecondary: () => {},
    });
    root.appendChild(overlay);
  };

  // Button actions
  btnStepTurn.addEventListener('click', () => {
    if (engine.ended) return;
    sfx.play('ui_confirm');
    const prevLen = engine.events.length;
    const aiFaction: Logh3FactionId = viewerFaction === 0 ? 1 : 0;
    runLogh3TacticalAI(engine, aiFaction);
    engine.stepTurn();
    spawnEffectsFromEvents(engine.events.slice(prevLen));
    if (engine.ended && bgmEnabled) {
      currentBgmContext = engine.winner === viewerFaction ? 'victory' : 'defeat';
      bgm.playForContext(bgmPack, currentBgmContext);
    }
    refreshHud();
    draw();
    maybeShowTacticalEnding();
  });

  btnStepPhase.addEventListener('click', () => {
    if (engine.ended) return;
    const prevLen = engine.events.length;
    if (engine.currentPhase === 'preparation') {
      const aiFaction: Logh3FactionId = viewerFaction === 0 ? 1 : 0;
      runLogh3TacticalAI(engine, aiFaction);
    }
    engine.stepPhase();
    spawnEffectsFromEvents(engine.events.slice(prevLen));
    if (engine.ended && bgmEnabled) {
      currentBgmContext = engine.winner === viewerFaction ? 'victory' : 'defeat';
      bgm.playForContext(bgmPack, currentBgmContext);
    }
    refreshHud();
    draw();
    maybeShowTacticalEnding();
  });

  btnSwitchFaction.addEventListener('click', () => {
    viewerFaction = viewerFaction === 0 ? 1 : 0;
    selectedFleetId = engine.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
    refreshCustomBgm();
    refreshHud();
    draw();
  });

  btnReveal.addEventListener('click', () => {
    revealEnemies = !revealEnemies;
    refreshHud();
    draw();
  });

  btnOptions.addEventListener('click', () => {
    openLogh3OptionsModal({
      settings: { cutinMode, bgmEnabled },
      activeTrackLabel: activeTrackTag(),
      ironman: options.ironman,
      onChange: (next) => {
        cutinMode = next.cutinMode;
        if (cutinMode === 'off') {
          cutinQueue = [];
          currentCutin = null;
        }
        if (next.bgmEnabled !== bgmEnabled) {
          bgmEnabled = next.bgmEnabled;
          if (bgmEnabled) {
            bgm.setMuted(false);
            bgm.playForContext(bgmPack, currentBgmContext);
          } else {
            bgm.stop();
          }
        }
        saveLogh3Settings(next);
        options.onSettingsChange?.(next);
        refreshHud();
        draw();
      },
    });
  });

  btnReset.addEventListener('click', () => {
    engine = createDemoLogh3Battle(options.pack, Math.floor(Math.random() * 900000) + 10000);
    selectedFleetId = engine.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
    refreshHud();
    draw();
  });

  btnBack.addEventListener('click', () => {
    bgm.stop();
    if (options.onExit) {
      options.onExit(engine);
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('mode');
    window.location.href = url.toString();
  });

  // Canvas interactions
  const onCanvasClick = (ev: MouseEvent) => {
    if (ev.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    const world = screenToWorld(sx, sy, camera, canvas.width, canvas.height);

    // Check if clicking a friendly fleet
    const hitFriendly = engine.fleets.find(
      (f) => f.alive && f.faction === viewerFaction && Math.hypot(f.x - world.x, f.y - world.y) <= 75,
    );
    if (hitFriendly) {
      selectedFleetId = hitFriendly.id;
      refreshHud();
      draw();
      return;
    }

    if (!selectedFleetId) return;

    // Rotation mode: point fleet heading toward clicked map coordinates
    if (activeOrderMode === 'rotate') {
      const sel = engine.fleets.find((f) => f.id === selectedFleetId && f.alive);
      if (sel) {
        const heading = Math.atan2(world.y - sel.y, world.x - sel.x);
        engine.setFleetOrder(selectedFleetId, {
          kind: 'rotate',
          targetHeadingRad: heading,
        });
        refreshHud();
        draw();
      }
      return;
    }

    // Check if clicking a spotted enemy fleet
    const hitEnemy = engine.fleets.find((f) => {
      if (!f.alive || f.faction === viewerFaction) return false;
      const intel = revealEnemies ? 3 : engine.getIntelLevel(viewerFaction, f.id);
      return intel >= 1 && Math.hypot(f.x - world.x, f.y - world.y) <= 85;
    });

    // Check if clicking a planet / fortress site to occupy
    const hitSite = engine.sites.find(
      (s) => s.owner !== viewerFaction && Math.hypot(s.x - world.x, s.y - world.y) <= 85,
    );

    if (hitEnemy) {
      engine.setFleetOrder(selectedFleetId, {
        kind: 'attack',
        targetFleetId: hitEnemy.id,
        targetX: hitEnemy.x,
        targetY: hitEnemy.y,
      });
    } else if (hitSite) {
      engine.setFleetOrder(selectedFleetId, {
        kind: 'occupy',
        targetSiteId: hitSite.id,
        targetX: hitSite.x,
        targetY: hitSite.y,
      });
    } else {
      const clamped = engine.map.clampWorld(world.x, world.y);
      engine.setFleetOrder(selectedFleetId, {
        kind: activeOrderMode === 'scout' ? 'scout' : 'move',
        targetX: clamped.x,
        targetY: clamped.y,
      });
    }
    refreshHud();
    draw();
  };

  const onMouseDown = (ev: MouseEvent) => {
    if (ev.button === 2) {
      dragging = true;
      dragStartX = ev.clientX;
      dragStartY = ev.clientY;
      dragCamX = camera.centerX;
      dragCamY = camera.centerY;
    }
  };

  const onMouseMove = (ev: MouseEvent) => {
    if (resizingSide) {
      sideWidthPx = resizeStartW + (resizeStartX - ev.clientX);
      applySideLayout();
      draw();
      return;
    }
    if (!dragging) return;
    camera.centerX = dragCamX - (ev.clientX - dragStartX) / camera.zoom;
    camera.centerY = dragCamY - (ev.clientY - dragStartY) / camera.zoom;
    draw();
  };

  const onMouseUp = () => {
    dragging = false;
    if (resizingSide) {
      resizingSide = false;
      resizeHandle.style.background = 'rgba(85,126,170,0.42)';
    }
  };

  btnCollapseSide.addEventListener('click', () => {
    sideCollapsed = true;
    applySideLayout();
    draw();
  });

  btnExpandSide.addEventListener('click', () => {
    sideCollapsed = false;
    applySideLayout();
    draw();
  });

  btnSideNarrow.addEventListener('click', () => {
    sideWidthPx -= 45;
    applySideLayout();
    draw();
  });

  btnSideWide.addEventListener('click', () => {
    sideWidthPx += 45;
    applySideLayout();
    draw();
  });

  resizeHandle.addEventListener('mousedown', (ev: MouseEvent) => {
    ev.preventDefault();
    resizingSide = true;
    resizeStartX = ev.clientX;
    resizeStartW = sideWidthPx;
    resizeHandle.style.background = 'rgba(245,215,142,0.75)';
  });

  resizeHandle.addEventListener('dblclick', () => {
    sideWidthPx = 310;
    applySideLayout();
    draw();
  });

  const onWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.12 : 0.89;
    camera.zoom = Math.max(0.25, Math.min(1.8, camera.zoom * factor));
    draw();
  };

  const onContextMenu = (ev: MouseEvent) => ev.preventDefault();
  const onResize = () => draw();
  const onKeyDown = (ev: KeyboardEvent) => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (ev.key === 'Escape' && (activeEffects.length > 0 || currentCutin !== null)) {
      ev.preventDefault();
      activeEffects = [];
      cutinQueue = [];
      currentCutin = null;
      cutinQueueTotal = 0;
      cutinQueueIndex = 0;
      stopFxLoop();
      draw();
      return;
    }
    const myAlive = engine.fleets.filter((f) => f.alive && f.faction === viewerFaction);
    if (myAlive.length === 0) return;
    if (ev.key === 'Tab') {
      ev.preventDefault();
      const idx = myAlive.findIndex((f) => f.id === selectedFleetId);
      const next = myAlive[(idx + 1) % myAlive.length];
      selectedFleetId = next.id;
      camera.centerX = next.x;
      camera.centerY = next.y;
      refreshHud();
      draw();
    } else if (ev.key === ' ') {
      ev.preventDefault();
      const cur = myAlive.find((f) => f.id === selectedFleetId) ?? myAlive[0];
      selectedFleetId = cur.id;
      camera.centerX = cur.x;
      camera.centerY = cur.y;
      refreshHud();
      draw();
    }
  };

  canvas.addEventListener('click', onCanvasClick);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', onKeyDown);

  refreshHud();
  draw();
  refreshCustomBgm();

  return () => {
    stopFxLoop();
    bgm.stop();
    canvas.removeEventListener('click', onCanvasClick);
    canvas.removeEventListener('mousedown', onMouseDown);
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('wheel', onWheel);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKeyDown);
  };
}
