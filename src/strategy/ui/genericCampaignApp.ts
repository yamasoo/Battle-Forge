import { BgmPlayer } from '../../audio/bgm';
import { bindBuiltinBgm, defaultBgmProfileForDomain, extractAudioPack, hasBuiltinBgm } from '../../audio/builtinBgm';
import { SfxEngine } from '../../audio/sfx';
import { getDataPack } from '../../data';
import type { DataPack } from '../../types';
import { THREE_KINGDOMS_STRATEGIC_PACK } from '../../data/threeKingdomsStrategic';
import { cloneDataPack } from '../../engine/forgeStore';
import { mountLogh3TacticalView } from '../../logh3/ui/tacticalApp';
import type { FrontpagePresentation, RuntimeProfile } from '../../types';
import { clearChildren, h } from '../../ui/dom';
import {
  commitTurnBasedBattleToState,
  prepareTurnBasedBattleForEncounter,
} from '../turnBasedHandoff';
import {
  createGenericEndingOverlay,
  mountGenericIntroSplash,
  mountGenericTitleScreen,
} from './genericFrontpageOverlay';
import type { StrategicEncounter } from '../campaign';
import { computeMonthlyTax } from '../economy';
import { findShortestNodePath } from '../graph';
import type { StrategicCampaignPack } from '../pack';
import {
  assignFleetCommander,
  commitRealtimeBattleToState,
  createGenericStrategicState,
  DOMESTIC_COSTS,
  fortifyRegionDefence,
  investRegionEconomy,
  orderFleetMarch,
  pacifyRegionUnrest,
  prepareRealtimeBattleForEncounter,
  recruitArmyAtRegion,
  reinforceFleetAtRegion,
  resolveEncounterWithRealtimeSim,
  setRegionTaxRate,
  stepGenericStrategicMonth,
  transferCommanderToRegion,
  type GenericStrategicState,
} from '../runtime';
import { mountRealtimeBattleOverlay } from './realtimeBattleOverlay';

export interface MountGenericCampaignOptions {
  pack?: StrategicCampaignPack;
  scenarioIndex?: number;
  /** Distinguish Studio preview (debug/editor links visible) from player release builds. */
  runtimeProfile?: RuntimeProfile;
  /** Optional Intro Splash, Title Screen, and Ending Overlay packaging. */
  frontpage?: FrontpagePresentation;
  /**
   * The project's own music (BGM assets + bindings). Without it the campaign used to play the
   * stock tactical pack of the same domain, e.g. European fife marches for Three Kingdoms.
   */
  audioSource?: Pick<DataPack, 'assets' | 'presentation'> | null;
}

/**
 * Playable N-faction Grand Strategy campaign shell (`?mode=three-kingdoms` / `?mode=strategy`).
 *
 * Includes:
 *   - Interactive city inspection (economy, defence, tax, unrest, morale, forts, generals, armies)
 *   - Domestic affairs (develop economy, fortify walls, pacify unrest, tax rate, recruit & reinforce)
 *   - Army march ordering with shortest-path route arrows rendered on the map
 *   - Live interactive 30Hz Battle-Forge realtime tactical battle handoff (plus optional auto-resolve)
 *   - Built-in historical BGM (`eastern_war` / `symphonic_space` / `naval_march`) & UI/combat SFX
 */
export function mountGenericStrategicCampaignView(
  root: HTMLElement,
  options: MountGenericCampaignOptions = {},
): () => void {
  const sourcePack = options.pack ?? THREE_KINGDOMS_STRATEGIC_PACK;
  const isReleaseMode = options.runtimeProfile === 'player_release';
  let scenarioIdx = options.scenarioIndex ?? 0;
  let state: GenericStrategicState = createGenericStrategicState(sourcePack, scenarioIdx);
  let playerFaction = 0;
  let selectedRegionId: number =
    state.pack.factions.find((f) => f.id === playerFaction)?.capitalRegionId ?? 0;
  let selectedFleetId: string | null =
    state.fleets.find((f) => f.alive && f.faction === playerFaction)?.id ?? null;
  let marchOrderMode = false;
  let armyRosterCollapsed = false;
  let endingOverlayShown = false;
  let frontpageCleanup: (() => void) | null = null;
  const isSpaceTheme = sourcePack.domain === 'space';
  const theme = isSpaceTheme
    ? {
        shellBg: '#060c18',
        topBg: '#0d1729',
        bannerBg: '#10203a',
        bannerBorder: 'rgba(110, 198, 255, 0.35)',
        panelBg: '#0a1324',
        canvasBg: '#050b16',
        border: '#3b6ea8',
        btnBg: '#162844',
        text: '#e2ecff',
        mutedText: '#9ec5fe',
        accentText: '#7dd3fc',
        gradInner: '#10203a',
        gradOuter: '#050a14',
        roadStroke: 'rgba(110, 198, 255, 0.45)',
        unitWord: '艦隊',
        regionWord: '星域',
      }
    : {
        shellBg: '#171310',
        topBg: '#261e17',
        bannerBg: '#2f2419',
        bannerBorder: 'rgba(212, 175, 106, 0.35)',
        panelBg: '#211a14',
        canvasBg: '#1e1812',
        border: '#8a6d3b',
        btnBg: '#3d2e1e',
        text: '#f5ead6',
        mutedText: '#d8c5a3',
        accentText: '#f3d79b',
        gradInner: '#2a2219',
        gradOuter: '#17120d',
        roadStroke: 'rgba(212, 175, 106, 0.45)',
        unitWord: '軍團',
        regionWord: '城池',
      };

  let toastText = `點選地圖${theme.regionWord}可查看內政與駐軍；選中我方${theme.unitWord}後點「出兵」即可指派行軍目標。`;
  let activeBattleCleanup: (() => void) | null = null;

  // Battles still run on the stock tactical pack of this domain (unit templates, weapons, rules).
  const tacticalPack = cloneDataPack(getDataPack(sourcePack.domain));
  // Music comes from the project itself; if it binds nothing, use the bundled MP3s of the
  // style that suits the campaign (eastern war drums for land, symphonic for space, ...).
  const audioPack = extractAudioPack(tacticalPack, options.audioSource ?? null);
  const fallbackProfile = defaultBgmProfileForDomain(sourcePack.domain, isSpaceTheme ? 'space-opera' : undefined);
  if (!options.audioSource || Object.keys(audioPack.presentation?.bgm ?? {}).length === 0) {
    const wanted = options.audioSource?.presentation?.bgmProfile;
    const profile = hasBuiltinBgm(wanted) ? wanted : fallbackProfile;
    audioPack.presentation = { ...(audioPack.presentation ?? {}), bgmProfile: profile, bgm: {} };
    bindBuiltinBgm(audioPack, profile);
  }

  const bgm = new BgmPlayer();
  const sfx = new SfxEngine();
  let audioMuted = false;
  let audioStarted = false;

  const ensureAudioStarted = () => {
    sfx.resume();
    if (!audioStarted && !audioMuted) {
      audioStarted = true;
      bgm.playForContext(audioPack, 'menu');
    }
  };

  const showStatus = (msg: string) => {
    toastText = msg;
    statusBanner.textContent = msg;
  };

  const shell = h('div', {
    style: {
      display: 'flex',
      flexDirection: 'column',
      width: '100vw',
      height: '100vh',
      overflow: 'hidden',
      background: theme.shellBg,
      color: theme.text,
      fontFamily: 'system-ui, sans-serif',
    },
  });

  const topBar = h('div', {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      padding: '8px 14px',
      background: theme.topBg,
      borderBottom: `2px solid ${theme.border}`,
      flexWrap: 'wrap',
      flexShrink: '0',
    },
  });

  const statusBanner = h(
    'div',
    {
      style: {
        padding: '6px 14px',
        background: theme.bannerBg,
        borderBottom: `1px solid ${theme.bannerBorder}`,
        fontSize: '12px',
        color: theme.accentText,
        flexShrink: '0',
      },
    },
    toastText,
  );

  const body = h('div', {
    style: { display: 'flex', flex: '1', minHeight: '0' },
  });

  const canvasWrap = h('div', {
    style: {
      flex: '1',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '12px',
      gap: '8px',
      minWidth: '0',
    },
  });

  const mapModeBar = h('div', {
    style: {
      width: '100%',
      maxWidth: '880px',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      fontSize: '12px',
      color: theme.mutedText,
    },
  });

  const canvas = h('canvas', {
    width: '740',
    height: '440',
    style: {
      width: '100%',
      maxWidth: '880px',
      height: 'auto',
      borderRadius: '8px',
      border: `2px solid ${theme.border}`,
      background: theme.canvasBg,
      cursor: 'grab',
      boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
      touchAction: 'none',
    },
  }) as HTMLCanvasElement;
  canvasWrap.append(mapModeBar, canvas);

  // Map camera transform (auto-fit + drag pan + wheel zoom)
  let camScale = 1;
  let camTx = 0;
  let camTy = 0;

  const fitMapToView = () => {
    const nodes = state.pack.graph.nodes;
    if (!nodes || nodes.length === 0) {
      camScale = 1;
      camTx = 0;
      camTy = 0;
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      const x = n.x ?? 0;
      const y = n.y ?? 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const padX = 64;
    const padY = 64;
    const spanX = Math.max(120, maxX - minX);
    const spanY = Math.max(120, maxY - minY);
    const usableW = Math.max(100, canvas.width - padX * 2);
    const usableH = Math.max(100, canvas.height - padY * 2);
    camScale = Math.max(0.28, Math.min(1.6, Math.min(usableW / spanX, usableH / spanY)));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    camTx = canvas.width / 2 - midX * camScale;
    camTy = canvas.height / 2 - midY * camScale;
  };

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const cx = ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const cy = ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    return {
      cx,
      cy,
      wx: (cx - camTx) / camScale,
      wy: (cy - camTy) / camScale,
    };
  };

  fitMapToView();

  const sidePanel = h('aside', {
    style: {
      width: 'clamp(280px, 28vw, 390px)',
      flex: '0 0 auto',
      boxSizing: 'border-box',
      padding: '12px',
      background: theme.panelBg,
      borderLeft: `2px solid ${theme.border}`,
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      overflowY: 'auto',
      fontSize: '13px',
    },
  });

  body.append(canvasWrap, sidePanel);
  shell.append(topBar, statusBanner, body);

  const factionColor = (id: number) =>
    state.pack.factions.find((f) => f.id === id)?.color ?? '#94a3b8';
  const factionName = (id: number) =>
    state.pack.factions.find((f) => f.id === id)?.name ?? '中立';

  const btnStyle = {
    padding: '5px 9px',
    borderRadius: '4px',
    border: `1px solid ${theme.border}`,
    background: theme.btnBg,
    color: theme.text,
    cursor: 'pointer',
    fontSize: '12px',
  };

  const launchTurnBasedBattle = (enc: StrategicEncounter) => {
    ensureAudioStarted();
    const reg = state.regions[enc.regionId];
    const seed = 30800 + state.turn * 41 + enc.regionId * 17;
    const { ctx, engine } = prepareTurnBasedBattleForEncounter(
      state,
      enc,
      playerFaction,
      seed,
    );
    activeBattleCleanup?.();
    const overlay = h('div', {
      style: {
        position: 'fixed',
        inset: '0',
        zIndex: '9000',
        background: '#070c18',
      },
    });
    shell.appendChild(overlay);
    const cleanupView = mountLogh3TacticalView(overlay, {
      engine,
      initialFaction: 0,
      title: `${reg?.name ?? `領地 ${enc.regionId}`} 回合制會戰`,
      initialBgmEnabled: !audioMuted,
      bgmPack: audioPack,
      onExit: (finishedEngine) => {
        cleanupView();
        overlay.remove();
        activeBattleCleanup = null;
        const result = commitTurnBasedBattleToState(state, enc, ctx, finishedEngine);
        const wName =
          result.winnerFaction !== null
            ? factionName(result.winnerFaction)
            : finishedEngine.endReason === 'turn_limit'
              ? '本月滿30回合休戰'
              : '未決';
        showStatus(`${reg?.name ?? enc.regionId} 回合制會戰結算完成（${wName}）`);
        if (!audioMuted) bgm.playForContext(audioPack, 'menu');
        renderUi();
      },
    });
    activeBattleCleanup = () => {
      cleanupView();
      overlay.remove();
    };
  };

  const launchInteractiveBattle = (enc: StrategicEncounter) => {
    ensureAudioStarted();
    const reg = state.regions[enc.regionId];
    const seed = 20800 + state.turn * 37 + enc.regionId * 13;
    const { ctx, sim } = prepareRealtimeBattleForEncounter(
      state,
      enc,
      tacticalPack,
      playerFaction,
      240,
      seed,
    );
    const blueF = state.pack.factions.find((f) => f.id === ctx.blueFactionId);
    const redF = state.pack.factions.find((f) => f.id === ctx.redFactionId);

    activeBattleCleanup?.();
    activeBattleCleanup = mountRealtimeBattleOverlay(shell, {
      sim,
      ctx,
      encounter: enc,
      regionName: reg?.name ?? `城池 ${enc.regionId}`,
      blueLabel: blueF?.name ?? `勢力${ctx.blueFactionId}`,
      redLabel: redF?.name ?? `勢力${ctx.redFactionId}`,
      blueColor: blueF?.color ?? '#60a5fa',
      redColor: redF?.color ?? '#f87171',
      bgm: audioMuted ? undefined : bgm,
      sfx,
      bgmPack: audioPack,
      onFinish: (finishedSim) => {
        activeBattleCleanup = null;
        const result = commitRealtimeBattleToState(state, enc, ctx, finishedSim);
        const wName = result.winnerFaction !== null ? factionName(result.winnerFaction) : '平手';
        showStatus(`${reg?.name ?? enc.regionId} 會戰結算完成（勝方：${wName}）`);
        if (!audioMuted) bgm.playForContext(audioPack, 'menu');
        renderUi();
      },
    });
  };

  const drawArrow = (
    g: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    dashed: boolean,
  ) => {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const padStart = 18;
    const padEnd = 22;
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < padStart + padEnd) return;
    const sx = x1 + Math.cos(angle) * padStart;
    const sy = y1 + Math.sin(angle) * padStart;
    const ex = x2 - Math.cos(angle) * padEnd;
    const ey = y2 - Math.sin(angle) * padEnd;

    g.save();
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = 3;
    if (dashed) g.setLineDash([7, 5]);
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(ex, ey);
    g.stroke();
    g.setLineDash([]);

    const head = 9;
    g.beginPath();
    g.moveTo(ex, ey);
    g.lineTo(ex - head * Math.cos(angle - Math.PI / 6), ey - head * Math.sin(angle - Math.PI / 6));
    g.lineTo(ex - head * Math.cos(angle + Math.PI / 6), ey - head * Math.sin(angle + Math.PI / 6));
    g.closePath();
    g.fill();
    g.restore();
  };

  // Preload optional custom strategy_map background image from strategic pack assets
  let strategyMapImg: HTMLImageElement | null = null;
  const strategyMapAsset = state.pack.assets?.find((a) => a.kind === 'strategy_map' && a.path);
  if (strategyMapAsset && typeof Image !== 'undefined') {
    strategyMapImg = new Image();
    strategyMapImg.onload = () => drawMap();
    strategyMapImg.src = strategyMapAsset.path;
  }

  const drawMap = () => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, canvas.width, canvas.height);

    // Subtle domain-matched backdrop (deep space starfield vs warm parchment)
    const grad = g.createRadialGradient(370, 220, 40, 370, 220, 460);
    grad.addColorStop(0, theme.gradInner);
    grad.addColorStop(1, theme.gradOuter);
    g.fillStyle = grad;
    g.fillRect(0, 0, canvas.width, canvas.height);

    if (strategyMapImg && strategyMapImg.complete && strategyMapImg.naturalWidth > 0) {
      g.save();
      g.globalAlpha = isSpaceTheme ? 0.52 : 0.42;
      g.drawImage(strategyMapImg, 0, 0, canvas.width, canvas.height);
      g.restore();
    }

    g.save();
    g.translate(camTx, camTy);
    g.scale(camScale, camScale);

    // Draw roads / warp lanes
    g.strokeStyle = theme.roadStroke;
    g.lineWidth = 2.5;
    for (let u = 0; u < state.pack.graph.adjacency.length; u += 1) {
      const a = state.pack.graph.nodes[u];
      if (!a) continue;
      for (const v of state.pack.graph.adjacency[u] ?? []) {
        if (v <= u) continue;
        const b = state.pack.graph.nodes[v];
        if (!b) continue;
        g.beginPath();
        g.moveTo(a.x ?? 0, a.y ?? 0);
        g.lineTo(b.x ?? 0, b.y ?? 0);
        g.stroke();
      }
    }

    // Draw active march route arrows
    for (const fl of state.fleets) {
      if (!fl.alive || fl.destinationRegionId === null || fl.destinationRegionId === fl.regionId) continue;
      const path = findShortestNodePath(state.pack.graph, fl.regionId, fl.destinationRegionId);
      const isSelected = fl.id === selectedFleetId;
      const col = isSelected ? '#fde047' : factionColor(fl.faction);
      for (let i = 0; i + 1 < path.length; i += 1) {
        const a = state.pack.graph.nodes[path[i]];
        const b = state.pack.graph.nodes[path[i + 1]];
        if (!a || !b) continue;
        drawArrow(g, a.x ?? 0, a.y ?? 0, b.x ?? 0, b.y ?? 0, col, !isSelected);
      }
    }

    // Draw cities
    for (const node of state.pack.graph.nodes) {
      const reg = state.regions[node.id];
      const owner = reg?.owner ?? node.owner ?? state.pack.neutralOwnerId;
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const hasEncounter = state.pendingEncounters.some((e) => e.regionId === node.id);
      const isSelectedCity = node.id === selectedRegionId;

      if (isSelectedCity) {
        g.beginPath();
        g.arc(x, y, 24, 0, Math.PI * 2);
        g.strokeStyle = marchOrderMode ? '#f97316' : '#fde047';
        g.lineWidth = 2.5;
        g.stroke();
      }

      g.beginPath();
      g.arc(x, y, hasEncounter ? 19 : 15, 0, Math.PI * 2);
      g.fillStyle = factionColor(owner);
      g.fill();
      g.lineWidth = hasEncounter ? 3 : 2;
      g.strokeStyle = hasEncounter ? '#fde047' : '#f5ead6';
      g.stroke();

      // City owner short tag inside circle
      const shortTag = state.pack.factions.find((f) => f.id === owner)?.shortName ?? '中';
      g.fillStyle = '#ffffff';
      g.font = 'bold 11px sans-serif';
      g.textAlign = 'center';
      g.fillText(shortTag, x, y + 4);

      // City name + economy caption
      g.fillStyle = isSelectedCity ? '#fde047' : '#f5ead6';
      g.font = 'bold 12px sans-serif';
      g.fillText(node.name, x, y + 31);

      if (hasEncounter) {
        g.fillStyle = '#fde047';
        g.font = 'bold 11px sans-serif';
        g.fillText('⚔ 開戰中', x, y + 44);
      }

      // Draw army badges stationed at this city
      const here = state.fleets.filter((f) => f.alive && f.regionId === node.id);
      here.forEach((fl, idx) => {
        const bx = x - ((here.length - 1) * 18) / 2 + idx * 18;
        const by = y - 24;
        g.fillStyle = factionColor(fl.faction);
        g.fillRect(bx - 8, by - 8, 16, 16);
        g.strokeStyle = fl.id === selectedFleetId ? '#fde047' : '#ffffff';
        g.lineWidth = fl.id === selectedFleetId ? 2.5 : 1;
        g.strokeRect(bx - 8, by - 8, 16, 16);
        g.fillStyle = '#ffffff';
        g.font = 'bold 10px sans-serif';
        g.fillText(
          state.pack.factions.find((f) => f.id === fl.faction)?.shortName ?? '軍',
          bx,
          by + 3.5,
        );
      });
    }
    g.restore();

    // Compact zoom hint in bottom-left corner
    g.fillStyle = 'rgba(245, 234, 214, 0.55)';
    g.font = '11px sans-serif';
    g.textAlign = 'left';
    g.fillText(`縮放 ${Math.round(camScale * 100)}% · 拖曳移動地圖 · 滾輪縮放`, 10, canvas.height - 10);
  };

  const renderUi = () => {
    clearChildren(topBar);

    const factionLocked = isReleaseMode && state.turn > 1;
    topBar.append(
      h('strong', null, state.pack.title),
      h('span', { style: { fontSize: '13px', color: '#e6c88a' } }, `${state.year}年${state.month}月（第 ${state.turn} 回合）`),
      h(
        'select',
        {
          style: { ...btnStyle, opacity: factionLocked ? '0.65' : '1' },
          disabled: factionLocked ? true : undefined,
          'aria-label': '切換操控勢力',
          onChange: (e: Event) => {
            if (factionLocked) return;
            ensureAudioStarted();
            sfx.playUiClick();
            playerFaction = Number((e.target as HTMLSelectElement).value);
            selectedFleetId = state.fleets.find((f) => f.alive && f.faction === playerFaction)?.id ?? null;
            selectedRegionId =
              state.pack.factions.find((f) => f.id === playerFaction)?.capitalRegionId ??
              state.regions.find((r) => r.owner === playerFaction)?.index ??
              0;
            marchOrderMode = false;
            showStatus(`已切換操控勢力：${factionName(playerFaction)}`);
            renderUi();
          },
        },
        ...state.pack.factions.map((f) =>
          h('option', { value: String(f.id), selected: f.id === playerFaction ? true : undefined }, `操控：${f.name}`),
        ),
      ),
      h(
        'select',
        {
          style: btnStyle,
          'aria-label': '切換時期劇本',
          onChange: (e: Event) => {
            ensureAudioStarted();
            sfx.playUiClick();
            scenarioIdx = Number((e.target as HTMLSelectElement).value) || 0;
            state = createGenericStrategicState(sourcePack, scenarioIdx);
            selectedFleetId = state.fleets.find((f) => f.alive && f.faction === playerFaction)?.id ?? null;
            selectedRegionId =
              state.pack.factions.find((f) => f.id === playerFaction)?.capitalRegionId ?? 0;
            marchOrderMode = false;
            showStatus(`已載入劇本：${sourcePack.scenarios[scenarioIdx]?.name ?? ''}`);
            renderUi();
          },
        },
        ...sourcePack.scenarios.map((s, idx) =>
          h('option', { value: String(idx), selected: idx === scenarioIdx ? true : undefined }, s.name),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          style: { ...btnStyle, background: '#8a3b2e', fontWeight: '700' },
          onClick: () => {
            ensureAudioStarted();
            sfx.playUiClick();
            marchOrderMode = false;
            const contested = stepGenericStrategicMonth(state, playerFaction);
            if (contested.length > 0) {
              const names = contested.map((c) => state.regions[c.regionId]?.name ?? c.regionId).join('、');
              showStatus(`⚔ 爆發 ${contested.length} 場會戰（${names}）！請點右側「親臨戰場」進入即時陸戰指揮。`);
            } else {
              showStatus(`推進至 ${state.year}年${state.month}月，各城稅收與行軍已結算。`);
            }
            renderUi();
          },
        },
        '▶ 推進下個月',
      ),
      h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          onClick: () => {
            sfx.resume();
            audioMuted = !audioMuted;
            bgm.setMuted(audioMuted);
            sfx.setMuted(audioMuted);
            if (!audioMuted) {
              audioStarted = true;
              bgm.playForContext(audioPack, 'menu');
            }
            renderUi();
          },
        },
        audioMuted ? '🔇 音樂：靜音' : '🔊 音樂：開',
      ),
      ...(!isReleaseMode
        ? [
            h(
              'a',
              { href: './studio.html#/strategic', style: { ...btnStyle, textDecoration: 'none' } },
              '⚙ 回大戰略工坊',
            ),
            h(
              'a',
              { href: './index.html', style: { ...btnStyle, textDecoration: 'none' } },
              '返回主畫面',
            ),
          ]
        : []),
    );

    // Map top hint bar + zoom/reset controls
    clearChildren(mapModeBar);
    const activeArmy = state.fleets.find((f) => f.id === selectedFleetId && f.alive);
    const zoomControls = h(
      'div',
      { style: { display: 'flex', gap: '4px', alignItems: 'center', flexShrink: '0' } },
      h(
        'button',
        {
          type: 'button',
          style: { ...btnStyle, padding: '3px 7px' },
          title: '縮小地圖',
          onClick: () => {
            const cx = canvas.width / 2;
            const cy = canvas.height / 2;
            const wx = (cx - camTx) / camScale;
            const wy = (cy - camTy) / camScale;
            camScale = Math.max(0.25, camScale / 1.2);
            camTx = cx - wx * camScale;
            camTy = cy - wy * camScale;
            drawMap();
          },
        },
        '−',
      ),
      h(
        'button',
        {
          type: 'button',
          style: { ...btnStyle, padding: '3px 7px' },
          title: '放大地圖',
          onClick: () => {
            const cx = canvas.width / 2;
            const cy = canvas.height / 2;
            const wx = (cx - camTx) / camScale;
            const wy = (cy - camTy) / camScale;
            camScale = Math.min(3.5, camScale * 1.2);
            camTx = cx - wx * camScale;
            camTy = cy - wy * camScale;
            drawMap();
          },
        },
        '＋',
      ),
      h(
        'button',
        {
          type: 'button',
          style: { ...btnStyle, padding: '3px 8px' },
          title: '將所有城池自動置中縮放至畫面內',
          onClick: () => {
            fitMapToView();
            drawMap();
          },
        },
        '⌖ 全覽置中',
      ),
    );
    if (marchOrderMode && activeArmy) {
      mapModeBar.append(
        h(
          'span',
          { style: { color: '#fb923c', fontWeight: '700' } },
          `🚩 出兵模式：請點擊地圖上任一目標城池，下令「${activeArmy.name}」進軍`,
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
          zoomControls,
          h(
            'button',
            {
              type: 'button',
              style: btnStyle,
              onClick: () => {
                marchOrderMode = false;
                renderUi();
              },
            },
            '取消出兵模式',
          ),
        ),
      );
    } else {
      mapModeBar.append(
        h('span', null, `目前選取城池：${state.regions[selectedRegionId]?.name ?? '-'} · 拖曳移動 / 滾輪縮放`),
        zoomControls,
      );
    }

    clearChildren(sidePanel);

    // 1. Victory banner if ended
    if (state.ended && state.winnerFaction !== null) {
      sidePanel.append(
        h(
          'div',
          {
            style: {
              padding: '10px',
              borderRadius: '6px',
              border: '2px solid #fde047',
              background: 'rgba(253, 224, 71, 0.14)',
              fontWeight: '700',
              color: '#fde047',
            },
          },
          `🏆 ${factionName(state.winnerFaction)} 一統天下！`,
        ),
      );
      if (!endingOverlayShown) {
        endingOverlayShown = true;
        const ownedRegions = state.regions.filter((r) => r.owner === state.winnerFaction).length;
        shell.appendChild(
          createGenericEndingOverlay({
            victory: state.winnerFaction === playerFaction,
            winnerName: factionName(state.winnerFaction),
            year: state.year,
            month: state.month,
            turn: state.turn,
            ownedRegions,
            totalRegions: state.regions.length,
            frontpage: options.frontpage,
            onClose: () => undefined,
          }),
        );
      }
    }

    // 2. Pending tactical battles (dispatches by pack.tacticalMode, with dual-engine choice)
    if (state.pendingEncounters.length > 0) {
      const preferTurnBased = state.pack.tacticalMode === 'turn_based_fleet';
      sidePanel.append(
        h(
          'strong',
          { style: { color: '#fde047' } },
          preferTurnBased ? '♟ 待決回合制會戰' : '⚔ 待決會戰',
        ),
      );
      for (const enc of state.pendingEncounters) {
        const city = state.regions[enc.regionId]?.name ?? `城池 ${enc.regionId}`;
        sidePanel.append(
          h(
            'div',
            {
              style: {
                flex: '0 0 auto',
                padding: '8px',
                border: '1px solid #fde047',
                borderRadius: '6px',
                background: 'rgba(253, 224, 71, 0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              },
            },
            h('div', { style: { fontWeight: '700' } }, `${city}遭遇戰（${enc.factions.map(factionName).join(' vs ')}）`),
            h(
              'div',
              { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
              h(
                'button',
                {
                  type: 'button',
                  style: { ...btnStyle, background: '#b45309', flex: '1', fontWeight: '700' },
                  onClick: () =>
                    preferTurnBased ? launchTurnBasedBattle(enc) : launchInteractiveBattle(enc),
                },
                preferTurnBased ? '♟ 親臨戰場（5階段回合）' : '⚔ 親臨戰場（即時指揮）',
              ),
              h(
                'button',
                {
                  type: 'button',
                  style: { ...btnStyle, background: '#475569' },
                  onClick: () => {
                    ensureAudioStarted();
                    sfx.playUiClick();
                    const { result } = resolveEncounterWithRealtimeSim(
                      state,
                      enc,
                      tacticalPack,
                      150,
                      20800 + state.turn * 17 + enc.regionId,
                      playerFaction,
                    );
                    const wName = result.winnerFaction !== null ? factionName(result.winnerFaction) : '平手';
                    showStatus(`${city} 自動會戰結束（勝方：${wName}）`);
                    renderUi();
                  },
                },
                '⚡ 自動結算',
              ),
            ),
          ),
        );
      }
    }

    // 2.5 Collapsible Friendly Army Quick-Jump Roster (zoom-safe flex: 0 0 auto)
    const myAliveArmies = state.fleets.filter((f) => f.alive && f.faction === playerFaction);
    if (myAliveArmies.length > 0) {
      const rosterBox = h(
        'div',
        {
          style: {
            flex: '0 0 auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            padding: '8px',
            borderRadius: '6px',
            border: '1px solid rgba(212, 175, 106, 0.38)',
            background: 'rgba(255, 255, 255, 0.03)',
          },
        },
        h(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12px',
              fontWeight: '700',
              color: '#f3d79b',
            },
          },
          h('span', null, `我軍軍團快選（${myAliveArmies.length}）`),
          h(
            'button',
            {
              type: 'button',
              style: { ...btnStyle, padding: '2px 7px', fontSize: '11px' },
              onClick: () => {
                armyRosterCollapsed = !armyRosterCollapsed;
                renderUi();
              },
            },
            armyRosterCollapsed ? '展開' : '收合',
          ),
        ),
      );
      if (!armyRosterCollapsed) {
        const listEl = h('div', {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            maxHeight: 'clamp(100px, 20vh, 175px)',
            overflowY: 'auto',
          },
        });
        for (const fl of myAliveArmies) {
          const isSel = fl.id === selectedFleetId;
          const totalTroops = fl.shipsByKind.reduce((a, b) => a + b, 0);
          const locName = state.regions[fl.regionId]?.name ?? `#${fl.regionId}`;
          const leadCmd =
            fl.admiralId !== null && fl.admiralId !== undefined
              ? state.pack.commanders.find((c) => c.id === fl.admiralId && c.alive)
              : undefined;
          const destName =
            fl.destinationRegionId !== null && fl.destinationRegionId !== fl.regionId
              ? ` → ${state.regions[fl.destinationRegionId]?.name ?? `#${fl.destinationRegionId}`}`
              : '（駐守）';
          listEl.append(
            h(
              'button',
              {
                type: 'button',
                style: {
                  flex: '0 0 auto',
                  width: '100%',
                  textAlign: 'left',
                  padding: '5px 7px',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  fontSize: '12px',
                  color: '#f5ead6',
                  border: `1px solid ${isSel ? '#fde047' : 'rgba(212,175,106,0.28)'}`,
                  background: isSel ? 'rgba(180, 120, 40, 0.32)' : 'rgba(20, 16, 12, 0.7)',
                },
                onClick: () => {
                  selectedFleetId = fl.id;
                  selectedRegionId = fl.regionId;
                  marchOrderMode = false;
                  renderUi();
                },
              },
              `${fl.name}${leadCmd ? `（${leadCmd.name}）` : ''} ｜ ${totalTroops.toLocaleString()} ｜ ${locName}${destName}`,
            ),
          );
        }
        rosterBox.append(listEl);
      }
      sidePanel.append(rosterBox);
    }

    // 3. Selected City Panel (Stats + Domestic Affairs + Garrison)
    const reg = state.regions[selectedRegionId];
    if (reg) {
      const isMine = reg.owner === playerFaction;
      const citySites = state.pack.sites.filter((s) => s.regionId === reg.index);
      const cityCmds = state.pack.commanders.filter((c) => c.alive && c.regionId === reg.index);
      const cityFleets = state.fleets.filter((f) => f.alive && f.regionId === reg.index);
      const estTax = computeMonthlyTax(reg.economy, reg.taxPerMille);
      const neighbors = (state.pack.graph.adjacency[reg.index] ?? [])
        .map((nid) => state.regions[nid]?.name ?? String(nid))
        .join('、');

      const cityBox = h('div', {
        style: {
          padding: '10px',
          borderRadius: '6px',
          border: `1px solid ${factionColor(reg.owner)}`,
          background: 'rgba(255,255,255,0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        },
      });

      cityBox.append(
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('strong', { style: { fontSize: '15px', color: '#fde047' } }, `🏯 ${reg.name}`),
          h(
            'span',
            {
              style: {
                padding: '2px 8px',
                borderRadius: '10px',
                background: factionColor(reg.owner),
                color: '#fff',
                fontSize: '11px',
                fontWeight: '700',
              },
            },
            factionName(reg.owner),
          ),
        ),
        h(
          'div',
          {
            style: {
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '4px 8px',
              fontSize: '12px',
              color: '#e5d5b7',
            },
          },
          h('div', null, `經濟：${reg.economy.toLocaleString()}`),
          h('div', null, `預估月稅：+${estTax.toLocaleString()}`),
          h('div', null, `城防：${reg.defence.toLocaleString()}`),
          h('div', null, `稅率：${reg.taxPerMille}‰（成長 ${reg.growthPerMille}‰）`),
          h('div', null, `動盪：${reg.unrest}`),
          h('div', null, `士氣：${reg.morale}`),
        ),
        h('div', { style: { fontSize: '11px', color: '#b7a482' } }, `相鄰道路：${neighbors || '無'}`),
      );

      if (citySites.length > 0) {
        cityBox.append(
          h(
            'div',
            { style: { fontSize: '11px', color: '#cbd5e1' } },
            `要塞／關隘：${citySites.map((s) => `${s.name}(防${s.defence}/${s.maxDefence})`).join('、')}`,
          ),
        );
      }

      if (cityCmds.length > 0) {
        const ownedRegions = state.regions.filter((r) => r.owner === playerFaction && r.index !== reg.index);
        cityBox.append(
          h('div', { style: { fontSize: '12px', fontWeight: '700', color: '#fcd34d', marginTop: '2px' } }, `🎖 駐守武將（${cityCmds.length}）`),
          ...cityCmds.map((c) => {
            const leading = state.fleets.find((f) => f.alive && f.admiralId === c.id);
            const statStr = `統${c.stats.leadership ?? '-'} 武${c.stats.war ?? c.stats.beam ?? '-'} 智${c.stats.int ?? c.stats.operation ?? '-'} 政${c.stats.pol ?? c.stats.administration ?? '-'}`;
            return h(
              'div',
              {
                style: {
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '6px',
                  flexWrap: 'wrap',
                  padding: '4px 6px',
                  borderRadius: '4px',
                  background: 'rgba(255,255,255,0.03)',
                  fontSize: '11px',
                },
              },
              h(
                'span',
                { style: { color: '#fde68a' } },
                `${c.name}（${statStr}）${leading ? ` · 領「${leading.name}」` : ''}`,
              ),
              isMine && c.faction === playerFaction && ownedRegions.length > 0
                ? h(
                    'select',
                    {
                      style: { ...btnStyle, padding: '2px 5px', fontSize: '11px' },
                      'aria-label': `調派武將 ${c.name}`,
                      onChange: (e: Event) => {
                        const val = (e.target as HTMLSelectElement).value;
                        if (!val) return;
                        ensureAudioStarted();
                        sfx.playUiClick();
                        const res = transferCommanderToRegion(state, c.id, Number(val), playerFaction);
                        showStatus(res.message);
                        renderUi();
                      },
                    },
                    h('option', { value: '' }, '調派至他城…'),
                    ...ownedRegions.map((r) => h('option', { value: String(r.index) }, `→ ${r.name}`)),
                  )
                : null,
            );
          }),
        );
      }

      // Domestic affairs buttons (when owned by player)
      if (isMine) {
        cityBox.append(
          h('div', { style: { fontSize: '12px', fontWeight: '700', color: '#e6c88a', marginTop: '2px' } }, '📜 城池內政與徵兵'),
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' } },
            h(
              'button',
              {
                type: 'button',
                style: btnStyle,
                onClick: () => {
                  ensureAudioStarted();
                  sfx.playUiClick();
                  const res = investRegionEconomy(state, reg.index, playerFaction);
                  showStatus(res.message);
                  renderUi();
                },
              },
              `🌾 開墾 (-${DOMESTIC_COSTS.investEconomy.toLocaleString()})`,
            ),
            h(
              'button',
              {
                type: 'button',
                style: btnStyle,
                onClick: () => {
                  ensureAudioStarted();
                  sfx.playUiClick();
                  const res = fortifyRegionDefence(state, reg.index, playerFaction);
                  showStatus(res.message);
                  renderUi();
                },
              },
              `🏯 修防 (-${DOMESTIC_COSTS.fortifyDefence.toLocaleString()})`,
            ),
            h(
              'button',
              {
                type: 'button',
                style: btnStyle,
                onClick: () => {
                  ensureAudioStarted();
                  sfx.playUiClick();
                  const res = pacifyRegionUnrest(state, reg.index, playerFaction);
                  showStatus(res.message);
                  renderUi();
                },
              },
              `🕊 安撫 (-${DOMESTIC_COSTS.pacifyUnrest.toLocaleString()})`,
            ),
            h(
              'button',
              {
                type: 'button',
                style: { ...btnStyle, background: '#1e3a5f' },
                onClick: () => {
                  ensureAudioStarted();
                  sfx.playUiClick();
                  const res = recruitArmyAtRegion(state, reg.index, playerFaction);
                  if (res.fleet) selectedFleetId = res.fleet.id;
                  showStatus(res.message);
                  renderUi();
                },
              },
              `🛡 徵兵新軍 (-${DOMESTIC_COSTS.recruitArmy.toLocaleString()})`,
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '11px' } },
            h('span', null, '稅率：'),
            ...[
              { label: '輕稅 20‰', val: 20 },
              { label: '標準 32‰', val: 32 },
              { label: '重稅 48‰', val: 48 },
            ].map((opt) =>
              h(
                'button',
                {
                  type: 'button',
                  style: {
                    ...btnStyle,
                    padding: '3px 7px',
                    fontSize: '11px',
                    background: reg.taxPerMille === opt.val ? '#8a6d3b' : '#2c2218',
                  },
                  onClick: () => {
                    ensureAudioStarted();
                    sfx.playUiClick();
                    const res = setRegionTaxRate(state, reg.index, playerFaction, opt.val);
                    showStatus(res.message);
                    renderUi();
                  },
                },
                opt.label,
              ),
            ),
          ),
        );
      } else {
        cityBox.append(
          h('div', { style: { fontSize: '11px', color: '#94a3b8' } }, '非我方領地：可派軍團進攻奪取此城。'),
        );
      }

      // Garrison fleets at this city
      if (cityFleets.length > 0) {
        const myAllCmds = state.pack.commanders
          .filter((c) => c.alive && c.faction === playerFaction)
          .sort((a, b) => (a.regionId === reg.index ? 0 : 1) - (b.regionId === reg.index ? 0 : 1));
        cityBox.append(h('div', { style: { fontSize: '12px', fontWeight: '700', color: '#e6c88a' } }, `駐城軍團（${cityFleets.length}）`));
        for (const fl of cityFleets) {
          const troops = fl.shipsByKind.reduce((a, b) => a + b, 0);
          const destName = fl.destinationRegionId !== null ? state.regions[fl.destinationRegionId]?.name : '待命';
          const leadCmd =
            fl.admiralId !== null && fl.admiralId !== undefined
              ? state.pack.commanders.find((c) => c.id === fl.admiralId && c.alive)
              : undefined;
          cityBox.append(
            h(
              'div',
              {
                style: {
                  padding: '6px',
                  borderRadius: '4px',
                  background: 'rgba(0,0,0,0.25)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                },
              },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px' } },
                h('strong', { style: { color: factionColor(fl.faction) } }, fl.name),
                h('span', null, `${troops.toLocaleString()} 兵｜→ ${destName}`),
              ),
              h(
                'div',
                { style: { fontSize: '11px', color: '#fcd34d' } },
                leadCmd
                  ? `主將：${leadCmd.name}（統${leadCmd.stats.leadership ?? '-'} 武${leadCmd.stats.war ?? leadCmd.stats.beam ?? '-'} 智${leadCmd.stats.int ?? leadCmd.stats.operation ?? '-'}）`
                  : '主將：尚未任命（預設標準指揮）',
              ),
              ...(fl.faction === playerFaction
                ? [
                    h(
                      'div',
                      { style: { display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' } },
                      h(
                        'select',
                        {
                          style: { ...btnStyle, padding: '3px 6px', fontSize: '11px', maxWidth: '170px' },
                          'aria-label': `任命 ${fl.name} 主將`,
                          onChange: (e: Event) => {
                            const raw = (e.target as HTMLSelectElement).value;
                            ensureAudioStarted();
                            sfx.playUiClick();
                            const res = assignFleetCommander(
                              state,
                              fl.id,
                              raw === '' ? null : Number(raw),
                              playerFaction,
                            );
                            showStatus(res.message);
                            renderUi();
                          },
                        },
                        h('option', { value: '', selected: !leadCmd ? true : undefined }, '主將：（無）'),
                        ...myAllCmds.map((c) => {
                          const loc = state.regions[c.regionId]?.name ?? `#${c.regionId}`;
                          return h(
                            'option',
                            { value: String(c.id), selected: fl.admiralId === c.id ? true : undefined },
                            `${c.name}（統${c.stats.leadership ?? '-'}·${c.regionId === reg.index ? '本城' : loc}）`,
                          );
                        }),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          style: { ...btnStyle, padding: '3px 7px', fontSize: '11px', background: '#9a3412' },
                          onClick: () => {
                            ensureAudioStarted();
                            sfx.playUiClick();
                            selectedFleetId = fl.id;
                            marchOrderMode = true;
                            showStatus(`請點地圖目標城池，下令「${fl.name}」出兵進軍！`);
                            renderUi();
                          },
                        },
                        '🚩 點地圖出兵',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          style: { ...btnStyle, padding: '3px 7px', fontSize: '11px' },
                          onClick: () => {
                            ensureAudioStarted();
                            sfx.playUiClick();
                            const res = reinforceFleetAtRegion(state, fl.id, playerFaction);
                            showStatus(res.message);
                            renderUi();
                          },
                        },
                        `➕ 補兵 (-${DOMESTIC_COSTS.reinforceFleet.toLocaleString()})`,
                      ),
                    ),
                  ]
                : []),
            ),
          );
        }
      }

      sidePanel.append(cityBox);
    }

    // 4. Faction summary
    sidePanel.append(
      h('strong', null, '各勢力國力'),
      ...state.pack.factions.map((f) => {
        const cities = state.regions.filter((r) => r.owner === f.id).length;
        const armies = state.fleets.filter((fl) => fl.alive && fl.faction === f.id).length;
        return h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', padding: '4px 6px', borderRadius: '4px', background: 'rgba(255,255,255,0.05)', fontSize: '12px' } },
          h('span', { style: { color: f.color, fontWeight: '700' } }, `${f.name}（${cities}城・${armies}軍）`),
          h('span', null, `軍資 ${(state.treasury[f.id] ?? 0).toLocaleString()}`),
        );
      }),
    );

    // 5. Player armies quick command list
    const myArmies = state.fleets.filter((f) => f.alive && f.faction === playerFaction);
    sidePanel.append(h('strong', null, `我方全軍調度（${myArmies.length} 支軍團）`));
    for (const fl of myArmies) {
      const total = fl.shipsByKind.reduce((a, b) => a + b, 0);
      const city = state.regions[fl.regionId]?.name ?? fl.regionId;
      const isSel = fl.id === selectedFleetId;
      sidePanel.append(
        h(
          'div',
          {
            style: {
              padding: '6px 8px',
              borderRadius: '5px',
              border: isSel ? '1px solid #fde047' : '1px solid rgba(255,255,255,0.12)',
              background: isSel ? 'rgba(253, 224, 71, 0.1)' : 'rgba(255,255,255,0.03)',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px' } },
            h('strong', null, fl.name),
            h('span', null, `${city}｜${total.toLocaleString()} 兵`),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '5px', alignItems: 'center' } },
            h(
              'select',
              {
                style: { ...btnStyle, flex: '1', padding: '3px 6px', fontSize: '11px' },
                'aria-label': `${fl.name} 行軍目標`,
                onChange: (e: Event) => {
                  ensureAudioStarted();
                  sfx.playUiClick();
                  const val = (e.target as HTMLSelectElement).value;
                  const target = val === '' ? null : Number(val);
                  selectedFleetId = fl.id;
                  const res = orderFleetMarch(state, fl.id, target, playerFaction);
                  showStatus(res.message);
                  renderUi();
                },
              },
              h('option', { value: '', selected: fl.destinationRegionId === null ? true : undefined }, '原地待命'),
              ...state.regions
                .filter((r) => r.index !== fl.regionId)
                .map((r) =>
                  h(
                    'option',
                    { value: String(r.index), selected: fl.destinationRegionId === r.index ? true : undefined },
                    `出兵 → ${r.name}（${factionName(r.owner)}）`,
                  ),
                ),
            ),
            h(
              'button',
              {
                type: 'button',
                style: { ...btnStyle, padding: '3px 7px', fontSize: '11px' },
                onClick: () => {
                  ensureAudioStarted();
                  sfx.playUiClick();
                  selectedFleetId = fl.id;
                  selectedRegionId = fl.regionId;
                  marchOrderMode = true;
                  showStatus(`請點地圖目標城池，下令「${fl.name}」出兵！`);
                  renderUi();
                },
              },
              '點圖',
            ),
          ),
        ),
      );
    }

    // 6. Recent events log
    sidePanel.append(h('strong', null, '近期戰報與政令'));
    const logBox = h('div', {
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        fontSize: '11px',
        color: '#cbd5e1',
      },
    });
    for (const ev of state.events.slice(-8).reverse()) {
      logBox.appendChild(h('div', null, `[${ev.year}/${ev.month}] ${ev.detail}`));
    }
    if (state.events.length === 0) {
      logBox.appendChild(h('div', null, '尚無戰報，可先整頓城池內政、調派軍團，再點「推進下個月」。'));
    }
    sidePanel.append(logBox);

    drawMap();
  };

  // Drag-to-pan, wheel-to-zoom, and click-to-select/order on map canvas
  let isPointerDown = false;
  let didDrag = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOrigTx = 0;
  let dragOrigTy = 0;

  const onCanvasMouseDown = (ev: MouseEvent) => {
    if (ev.button !== 0) return;
    isPointerDown = true;
    didDrag = false;
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    dragOrigTx = camTx;
    dragOrigTy = camTy;
    canvas.style.cursor = 'grabbing';
  };

  const onCanvasMouseMove = (ev: MouseEvent) => {
    if (!isPointerDown) return;
    const dxPx = ev.clientX - dragStartX;
    const dyPx = ev.clientY - dragStartY;
    if (Math.hypot(dxPx, dyPx) > 5) didDrag = true;
    if (!didDrag) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    camTx = dragOrigTx + dxPx * scaleX;
    camTy = dragOrigTy + dyPx * scaleY;
    drawMap();
  };

  const onCanvasMouseUp = () => {
    if (!isPointerDown) return;
    isPointerDown = false;
    canvas.style.cursor = marchOrderMode ? 'crosshair' : 'grab';
  };

  const onCanvasWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const pt = screenToWorld(ev.clientX, ev.clientY);
    const factor = ev.deltaY < 0 ? 1.14 : 1 / 1.14;
    const nextScale = Math.max(0.25, Math.min(3.5, camScale * factor));
    camTx = pt.cx - pt.wx * nextScale;
    camTy = pt.cy - pt.wy * nextScale;
    camScale = nextScale;
    drawMap();
  };

  // Click city on canvas: inspect city OR issue march order when in marchOrderMode
  const onCanvasClick = (ev: MouseEvent) => {
    if (didDrag) {
      didDrag = false;
      return;
    }
    ensureAudioStarted();
    const pt = screenToWorld(ev.clientX, ev.clientY);
    const hitRadius = Math.max(24, 24 / camScale);
    const hit = state.pack.graph.nodes.find((n) => Math.hypot((n.x ?? 0) - pt.wx, (n.y ?? 0) - pt.wy) <= hitRadius);
    if (!hit) return;

    sfx.playUiClick();
    if (marchOrderMode && selectedFleetId) {
      const res = orderFleetMarch(state, selectedFleetId, hit.id, playerFaction);
      marchOrderMode = false;
      selectedRegionId = hit.id;
      showStatus(res.message);
      renderUi();
      return;
    }

    selectedRegionId = hit.id;
    const myFleetHere = state.fleets.find(
      (f) => f.alive && f.faction === playerFaction && f.regionId === hit.id,
    );
    if (myFleetHere) selectedFleetId = myFleetHere.id;
    showStatus(`檢視城池：${hit.name}（${factionName(state.regions[hit.id]?.owner ?? state.pack.neutralOwnerId)}）`);
    renderUi();
  };

  canvas.addEventListener('mousedown', onCanvasMouseDown);
  window.addEventListener('mousemove', onCanvasMouseMove);
  window.addEventListener('mouseup', onCanvasMouseUp);
  canvas.addEventListener('wheel', onCanvasWheel, { passive: false });
  canvas.addEventListener('click', onCanvasClick);

  const enterCampaignShell = () => {
    frontpageCleanup?.();
    frontpageCleanup = null;
    root.replaceChildren(shell);
    renderUi();
  };

  if (options.frontpage?.enabled || isReleaseMode) {
    frontpageCleanup = mountGenericIntroSplash(root, {
      title: state.pack.title,
      frontpage: options.frontpage,
      onProceed: () => {
        ensureAudioStarted();
        frontpageCleanup = mountGenericTitleScreen(root, {
          pack: state.pack,
          frontpage: options.frontpage,
          initialFactionId: playerFaction,
          initialScenarioIdx: scenarioIdx,
          audioMuted,
          onToggleAudio: () => {
            sfx.resume();
            audioMuted = !audioMuted;
            bgm.setMuted(audioMuted);
            sfx.setMuted(audioMuted);
            if (!audioMuted) {
              audioStarted = true;
              bgm.playForContext(audioPack, 'menu');
            }
            return audioMuted;
          },
          onStart: (chosenFactionId, chosenScenarioIdx) => {
            ensureAudioStarted();
            sfx.playUiClick();
            playerFaction = chosenFactionId;
            scenarioIdx = chosenScenarioIdx;
            state = createGenericStrategicState(sourcePack, scenarioIdx);
            endingOverlayShown = false;
            selectedFleetId =
              state.fleets.find((f) => f.alive && f.faction === playerFaction)?.id ?? null;
            selectedRegionId =
              state.pack.factions.find((f) => f.id === playerFaction)?.capitalRegionId ??
              state.regions.find((r) => r.owner === playerFaction)?.index ??
              0;
            enterCampaignShell();
          },
        });
      },
    });
  } else {
    enterCampaignShell();
  }

  return () => {
    frontpageCleanup?.();
    canvas.removeEventListener('mousedown', onCanvasMouseDown);
    window.removeEventListener('mousemove', onCanvasMouseMove);
    window.removeEventListener('mouseup', onCanvasMouseUp);
    canvas.removeEventListener('wheel', onCanvasWheel);
    canvas.removeEventListener('click', onCanvasClick);
    activeBattleCleanup?.();
    bgm.stop();
    sfx.dispose();
  };
}
