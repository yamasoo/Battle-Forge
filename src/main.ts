import './styles/app.css';
import './styles/phase2-hud.css';
import { getDataPack } from './data';
import { SfxEngine } from './audio/sfx';
import { BgmPlayer } from './audio/bgm';
import { buildReportJson, computeMvp, isKeyEvent, selectHighlights } from './app/battleReport';
import { buildReplaySearch, buildReplayUrl, parseReplayParams } from './app/replay';
import { loadGameSettings, saveGameSettings } from './app/settings';
import { countEnemyLosses, loadRecords, recordBattleOutcome, saveRecords } from './app/records';
import { recordChapterVictory } from './app/campaignProgress';
import { evaluateStrategicResult } from './app/strategicRating';
import { DIVISION_FORMATIONS, getDivisionFlagship } from './engine/division';
import {
  cloneDataPack,
  loadPackOverride,
  parseDataPack,
  savePackOverride,
  validateScenario,
} from './engine/forgeStore';
import { BattleSimulation, resolveSpeedPresets, resolveTimePaceScale, type SimSpeed } from './engine/simulation';
import { clamp, dist } from './engine/math';
import { terrainSummary } from './engine/terrain';
import { TacticalCamera } from './render/camera';
import { TacticalRenderer } from './render/renderer';
import { minimapRect, minimapToWorld } from './render/minimap';
import { h } from './ui/dom';
import { openResultPanel } from './ui/resultPanel';
import { openTitleScreen, type PlayMode } from './ui/titleScreen';
import { TacticalHud } from './ui/hud';
import { openSettingsModal } from './ui/settingsModal';
import { openTutorial, shouldShowTutorial } from './ui/tutorial';
import { InputController, type InputAction } from './ui/input';
import { dockModeLabel } from './ui/dockState';
import { resolveMapClick } from './app/mapClick';
import { mountLogh3CampaignView } from './logh3/ui/campaignApp';
import { mountLogh3TacticalView } from './logh3/ui/tacticalApp';
import { mountGenericStrategicCampaignView } from './strategy/ui/genericCampaignApp';
import { readStudioPreviewAudio } from './app/previewAudio';
import { initIdbStorage } from './app/storageInit';
import type {
  CampaignChapterSpec,
  CampaignSpec,
  CombatEvent,
  DataPack,
  DomainId,
  FormationEntity,
  ScenarioConfig,
  SpeedOrder,
} from './types';

function showToast(msg: string): void {
  const el = h('div', { className: 'bf-toast' }, msg);
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 2200);
}

function getEffectivePack(domain: DomainId): DataPack {
  const embedded = (window as unknown as { __BF_EMBEDDED_PACK__?: unknown }).__BF_EMBEDDED_PACK__;
  if (embedded) {
    const parsed = parseDataPack(embedded);
    if (parsed.pack && parsed.pack.rules.domain === domain) {
      return parsed.pack;
    }
  }
  return loadPackOverride(domain) ?? cloneDataPack(getDataPack(domain));
}

function getEmbeddedInitialPack(): DataPack | null {
  const embedded = (window as unknown as { __BF_EMBEDDED_PACK__?: unknown }).__BF_EMBEDDED_PACK__;
  if (!embedded) return null;
  const parsed = parseDataPack(embedded);
  return parsed.pack;
}

function bootstrap(): void {
  const appRoot = document.getElementById('app');
  if (!appRoot) return;

  const urlParams = new URLSearchParams(window.location.search);
  const embeddedInitial = getEmbeddedInitialPack();
  const isStandaloneLogh3 = Boolean(
    (window as unknown as { __LOGH3_STANDALONE__?: boolean }).__LOGH3_STANDALONE__ ||
      urlParams.get('standalone') === '1',
  );
  const isReleaseProfile = Boolean(
    isStandaloneLogh3 ||
      (window as unknown as { __BF_RELEASE_MODE__?: boolean }).__BF_RELEASE_MODE__ ||
      urlParams.get('release') === '1' ||
      embeddedInitial,
  );
  const runtimeProfile = isReleaseProfile ? 'player_release' : 'studio_preview';

  if (urlParams.get('mode') === 'three-kingdoms' || urlParams.get('mode') === 'strategy' || embeddedInitial?.strategic) {
    let previewStrategic = embeddedInitial?.strategic;
    if (!previewStrategic && urlParams.get('from') === 'studio') {
      try {
        const raw = localStorage.getItem('bf.studio.strategic.preview.v1');
        if (raw) previewStrategic = JSON.parse(raw);
      } catch {
        // fallback to default Three Kingdoms pack
      }
    }
    mountGenericStrategicCampaignView(appRoot, {
      pack: previewStrategic,
      runtimeProfile,
      frontpage: embeddedInitial?.presentation?.frontpage,
      // The project's own music: from the exported pack, or what Studio left for the preview.
      audioSource: embeddedInitial ?? (urlParams.get('from') === 'studio' ? readStudioPreviewAudio() : null),
    });
    return;
  }
  if (urlParams.get('mode') === 'logh3-battle') {
    mountLogh3TacticalView(appRoot, { pack: embeddedInitial?.logh3 });
    return;
  }
  if (urlParams.get('mode') === 'logh3' || embeddedInitial?.logh3 || isStandaloneLogh3) {
    mountLogh3CampaignView(appRoot, {
      pack: embeddedInitial?.logh3,
      standalone: isStandaloneLogh3,
      runtimeProfile,
      audioSource: embeddedInitial ?? (urlParams.get('from') === 'studio' ? readStudioPreviewAudio() : null),
    });
    return;
  }

  const canvas = h('canvas', { className: 'bf-canvas' }) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const container = h('div', { className: 'bf-root' }, canvas);
  appRoot.appendChild(container);

  let currentTheme: 'dark' | 'paper' = 'dark';
  let gameSettings = loadGameSettings();
  const sfx = new SfxEngine();
  sfx.setVolume(gameSettings.volume);
  sfx.setMuted(gameSettings.muted);
  const bgm = new BgmPlayer();
  bgm.setVolume(gameSettings.volume);
  bgm.setMuted(gameSettings.muted);

  const replay = parseReplayParams(window.location.search);
  const embeddedPack = getEmbeddedInitialPack();
  const standaloneMode = Boolean(embeddedPack);
  let activePack: DataPack =
    replay
      ? getEffectivePack(replay.domain)
      : (embeddedPack ?? getEffectivePack('naval'));
  const startScenario =
    (replay ? activePack.scenarios.find((s) => s.id === replay.scenarioId) : undefined) ?? activePack.scenarios[0];
  let playMode: PlayMode = activePack.campaigns && activePack.campaigns.length > 0 ? 'campaign' : 'single';
  let activeCampaign: CampaignSpec | null = activePack.campaigns?.[0] ?? null;
  let activeChapter: CampaignChapterSpec | null =
    activeCampaign?.chapters.find((c) => c.scenarioId === startScenario.id) ?? activeCampaign?.chapters[0] ?? null;
  let closeTitleScreen: (() => void) | null = null;
  let currentSeed = replay?.seed ?? activeChapter?.seed ?? 2026;
  let closeResult: (() => void) | null = null;
  let resultOpen = false;
  let resultAutoOpened = false;
  let sim = new BattleSimulation(activePack, startScenario, currentSeed);
  sim.beginDeployment();
  const camera = new TacticalCamera();
  const renderer = new TacticalRenderer();
  renderer.setTheme(currentTheme);
  let selectedId: string | null = sim.entities.find((e) => e.faction === 'blue')?.id ?? null;
  let divisionMode = true; // Default to Division command so multi-unit control stays clean!
  let appendWaypointMode = false;
  let slowMoRemaining = 0;
  let autoPauseResumeAt = 0;
  let lastEventId = 0;
  let keyEvents: CombatEvent[] = [];
  let unsubscribeVisuals: (() => void) | null = null;
  let battleRecorded = false;
  let currentStars = 0;
  let newBestRecord = false;

  renderer.attach(sim);

  const attachSimHooks = (target: BattleSimulation) => {
    unsubscribeVisuals?.();
    lastEventId = 0;
    keyEvents = [];
    slowMoRemaining = 0;
    autoPauseResumeAt = 0;
    battleRecorded = false;
    currentStars = 0;
    newBestRecord = false;
    unsubscribeVisuals = target.visuals.subscribe((cue) => {
      const pan = clamp((cue.x - camera.x) / Math.max(1, camera.viewMetersWidth * 0.5), -1, 1);
      sfx.playVisualCue(cue, { pan, gain: 0.7 });
    });
  };
  attachSimHooks(sim);

  const isBuiltInScenario = (pack: DataPack, scenario: ScenarioConfig): boolean =>
    pack.scenarios.some((s) => s.id === scenario.id);

  const syncReplayUrl = (pack: DataPack, scenario: ScenarioConfig) => {
    if (standaloneMode || window.location.protocol === 'file:') return;
    if (!isBuiltInScenario(pack, scenario)) return;
    try {
      const search = buildReplaySearch(pack.rules.domain, scenario.id, currentSeed);
      window.history.replaceState(null, '', `${window.location.pathname}?${search}`);
    } catch {
      // ignore history errors under restricted origins
    }
  };

  const copyText = (text: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast('已複製重播連結'),
        () => showToast('無法存取剪貼簿，請手動複製網址列'),
      );
    } else {
      showToast('此瀏覽器不支援剪貼簿，請手動複製網址列');
    }
  };

  const launchScenario = (pack: DataPack, scenario: ScenarioConfig, seedOverride?: number) => {
    const errors = validateScenario(pack, scenario);
    if (errors.length > 0) {
      showToast(`無法展開會戰：${errors[0]}`);
      return;
    }
    activePack = pack;
    closeResult?.();
    closeResult = null;
    resultOpen = false;
    resultAutoOpened = false;
    currentSeed = seedOverride ?? Date.now() % 100000;
    sim = new BattleSimulation(activePack, scenario, currentSeed);
    sim.beginDeployment();
    renderer.attach(sim);
    attachSimHooks(sim);
    hud.hideHover();
    hud.reset();
    updateViewport();
    camera.resetForSim(sim);
    selectedId = sim.entities.find((e) => e.faction === 'blue')?.id ?? null;
    appendWaypointMode = false;
    syncReplayUrl(pack, scenario);
    syncStandaloneHeader();
    if (bgm.getCurrentContext()) {
      bgm.playForContext(pack, 'deploy', scenario.id);
    }
    showToast(`已展開會戰：${scenario.name}`);
  };

  const showTitleScreen = (canResume: boolean) => {
    closeTitleScreen?.();
    closeResult?.();
    closeResult = null;
    resultOpen = false;
    hud.hideHover();
    const restorePause = canResume ? pauseForModal() : null;
    closeTitleScreen = openTitleScreen({
      pack: activePack,
      initialMode: playMode,
      canResume,
      onStartScenario: ({ scenario, mode, campaign, chapter, seed }) => {
        closeTitleScreen = null;
        playMode = mode;
        activeCampaign = campaign ?? activePack.campaigns?.[0] ?? null;
        activeChapter = chapter ?? activeCampaign?.chapters.find((c) => c.scenarioId === scenario.id) ?? null;
        launchScenario(activePack, scenario, seed);
        bgm.playForContext(activePack, 'deploy', scenario.id);
      },
      onResume: () => {
        closeTitleScreen = null;
        restorePause?.();
      },
    });
  };

  const switchDomain = (domain: DomainId) => {
    const pack = getEffectivePack(domain);
    launchScenario(pack, pack.scenarios[0]);
  };

  /** Pause any running battle while a modal is open; returns the restore callback. */
  const pauseForModal = (): (() => void) => {
    const target = sim;
    const wasPaused = target.paused;
    target.paused = true;
    return () => {
      if (sim === target) target.paused = wasPaused;
    };
  };

  const openForge = () => {
    hud.hideHover();
    const studioUrl = './studio.html#/scenarios';
    if (window.self !== window.top) {
      window.open(studioUrl, '_blank', 'noopener');
      showToast('已於新分頁開啟 Battle-Forge Studio');
      return;
    }
    window.location.href = studioUrl;
  };

  const showResult = () => {
    if (!sim.outcome || resultOpen) return;
    resultOpen = true;
    const outcome = sim.outcome;
    const scenario = sim.scenario;
    const domain = sim.pack.rules.domain;
    const replayUrl = isBuiltInScenario(activePack, scenario)
      ? buildReplayUrl(window.location.href, domain, scenario.id, currentSeed)
      : null;
    const highlights = selectHighlights(keyEvents, 12);
    const mvp = computeMvp(keyEvents, sim.entities);
    const downloadReport = () => {
      const json = buildReportJson({
        scenarioName: scenario.name,
        seed: currentSeed,
        time: outcome.time,
        winner: outcome.winner,
        reason: outcome.reason,
        objectives: outcome.objectives,
        highlights: selectHighlights(keyEvents, 24),
        mvp,
      });
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `battle-forge-report-${currentSeed}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已下載戰報 JSON');
    };
    const evaluation = evaluateStrategicResult(outcome, sim.entities);
    let nextChapter: CampaignChapterSpec | null = null;
    let nextScenario: ScenarioConfig | null = null;
    let isFinalCampaignClear = false;
    const chapterForDebrief =
      activeChapter && activeChapter.scenarioId === scenario.id
        ? activeChapter
        : activePack.campaigns?.[0]?.chapters.find((c) => c.scenarioId === scenario.id) ?? null;
    if (playMode === 'campaign' && activeCampaign && chapterForDebrief && outcome.winner === 'blue') {
      const idx = activeCampaign.chapters.findIndex((c) => c.id === chapterForDebrief.id);
      if (idx >= 0 && idx + 1 < activeCampaign.chapters.length) {
        nextChapter = activeCampaign.chapters[idx + 1];
        nextScenario = activePack.scenarios.find((s) => s.id === nextChapter!.scenarioId) ?? null;
      } else if (idx >= 0 && idx === activeCampaign.chapters.length - 1) {
        isFinalCampaignClear = true;
      }
    }
    const debriefText =
      outcome.winner === 'blue'
        ? chapterForDebrief?.debriefWin
        : outcome.winner === 'red'
          ? chapterForDebrief?.debriefLose
          : undefined;
    const campaignClearedBanner =
      isFinalCampaignClear && activeCampaign
        ? `🏆 恭喜通關《${activeCampaign.title}》全部 ${activeCampaign.chapters.length} 場戰役！`
        : undefined;

    closeResult = openResultPanel({
      outcome,
      scenarioName: scenario.name,
      seed: currentSeed,
      replayUrl: standaloneMode ? null : replayUrl,
      highlights,
      mvp,
      stars: currentStars,
      newBest: newBestRecord,
      evaluation,
      debriefText,
      campaignClearedBanner,
      nextChapterLabel: nextChapter ? `▶ 下一戰：${nextChapter.title}` : undefined,
      hideForge: standaloneMode,
      onNextChapter:
        nextChapter && nextScenario && activeCampaign
          ? () => {
              activeChapter = nextChapter;
              launchScenario(activePack, nextScenario!, nextChapter!.seed);
              bgm.playForContext(activePack, 'deploy', nextScenario!.id);
            }
          : undefined,
      onReturnToTitle:
        standaloneMode || Boolean(activePack.campaigns?.length)
          ? () => showTitleScreen(false)
          : undefined,
      onRestart: () => launchScenario(activePack, sim.scenario),
      onOpenForge: openForge,
      onCopyReplay: standaloneMode ? undefined : () => copyText(replayUrl ?? window.location.href),
      onExportReport: downloadReport,
      onFocusPoint: (x, y) => {
        camera.mode = 'overview';
        camera.targetX = x;
        camera.targetY = y;
        camera.targetMetersWidth = sim.pack.rules.camera.focus;
      },
      onClose: () => {
        resultOpen = false;
        closeResult = null;
      },
    });
  };

  const recordOutcome = () => {
    if (battleRecorded || !sim.outcome) return;
    battleRecorded = true;
    const outcome = sim.outcome;
    const enemyLosses = countEnemyLosses(keyEvents, (id) => sim.getEntity(id)?.faction);
    const recorded = recordBattleOutcome(loadRecords(), {
      scenarioId: sim.scenario.id,
      scenarioName: sim.scenario.name,
      outcome,
      timeLimitSec: sim.scenario.timeLimitSec,
      enemyLosses,
    });
    currentStars = recorded.stars;
    newBestRecord = recorded.newBestStars;
    saveRecords(recorded.state);
    if (outcome.winner === 'blue') bgm.playForContext(activePack, 'victory', sim.scenario.id);
    else if (outcome.winner === 'red') bgm.playForContext(activePack, 'defeat', sim.scenario.id);
    if (outcome.winner === 'blue' && activePack.campaigns) {
      for (const camp of activePack.campaigns) {
        for (const ch of camp.chapters) {
          if (ch.scenarioId === sim.scenario.id) {
            recordChapterVictory(camp.id, ch.id, currentStars);
          }
        }
      }
    }
  };

  const showTutorialCard = () => {
    const restorePause = pauseForModal();
    openTutorial(() => restorePause());
  };

  // --- Command helpers shared by the HUD buttons and the keyboard controller ---

  const selectUnit = (id: string) => {
    selectedId = id;
    if (camera.mode === 'follow') camera.setMode('follow', sim, selectedId);
  };

  const toggleDivisionMode = () => {
    divisionMode = !divisionMode;
    showToast(divisionMode ? '已切換為分隊統一指揮（旗艦領航）' : '已切換為單一單位指揮');
  };

  const cycleDivisionFormation = (dir: 1 | -1 = 1) => {
    if (!selectedId) return;
    const ent = sim.getEntity(selectedId);
    if (!ent) return;
    const flagship = getDivisionFlagship(ent.divisionId, sim.entities) ?? ent;
    const cur = flagship.orders.divisionFormation ?? 'line_ahead';
    const idx = DIVISION_FORMATIONS.findIndex((f) => f.id === cur);
    const next = DIVISION_FORMATIONS[(idx + dir + DIVISION_FORMATIONS.length) % DIVISION_FORMATIONS.length];
    sim.setDivisionFormation(ent.divisionId, next.id);
    showToast(`${ent.divisionName}：切換為「${next.label}」`);
  };

  const setAppendMode = (on: boolean) => {
    if (appendWaypointMode === on) return;
    appendWaypointMode = on;
    showToast(on ? '多轉折點模式已開啟：連續點擊地圖規劃路徑' : '已關閉多轉折點模式');
  };

  const clearWaypoints = () => {
    if (!selectedId) return;
    sim.clearWaypoints(selectedId, divisionMode);
    showToast('已清除航路轉折點');
  };

  const toggleAiAuto = () => {
    if (!selectedId) return;
    const ent = sim.getEntity(selectedId);
    if (!ent) return;
    const nextMode = ent.orders.mode === 'ai_auto' ? 'manual' : 'ai_auto';
    sim.setModeOrder(selectedId, nextMode, divisionMode);
  };

  const cycleSpeedOrder = () => {
    if (!selectedId) return;
    const ent = sim.getEntity(selectedId);
    if (!ent) return;
    const order: SpeedOrder[] = ['auto', 'full', 'half', 'stop'];
    const next = order[(order.indexOf(ent.orders.speedOrder) + 1) % order.length];
    sim.setSpeedOrder(selectedId, next, divisionMode);
  };

  const toggleHoldFire = () => {
    if (!selectedId) return;
    const ent = sim.getEntity(selectedId);
    if (!ent) return;
    sim.setHoldFire(selectedId, !ent.orders.holdFire, divisionMode);
  };

  const cycleStance = () => {
    if (!selectedId) return;
    const ent = sim.getEntity(selectedId);
    if (!ent) return;
    const keys = Object.keys(sim.pack.formations);
    if (keys.length < 2) return;
    const cur = ent.stance.targetId ?? ent.stance.currentId;
    const next = keys[(keys.indexOf(cur) + 1) % keys.length];
    sim.setStanceOrder(selectedId, next, divisionMode);
  };

  const clearTargetOrder = () => {
    if (!selectedId) return;
    sim.setTargetOrder(selectedId, null, divisionMode);
  };

  const setPaused = (paused: boolean) => {
    if (sim.phase !== 'battle') return;
    autoPauseResumeAt = 0;
    sim.paused = paused;
  };

  const setSpeed = (speed: SimSpeed) => {
    if (sim.phase !== 'battle') return;
    autoPauseResumeAt = 0;
    sim.paused = false;
    sim.speed = speed;
  };

  const startBattle = () => {
    if (sim.phase !== 'deployment') return;
    autoPauseResumeAt = 0;
    sim.startBattle();
    bgm.playForContext(activePack, 'battle', sim.scenario.id);
    showToast('會戰開始');
  };

  const startOrTogglePause = () => {
    if (sim.phase === 'deployment') {
      startBattle();
      return;
    }
    if (sim.phase !== 'battle') return;
    autoPauseResumeAt = 0;
    sim.paused = !sim.paused;
  };

  const selectNextUnit = () => {
    const blues = sim.entities.filter((e) => e.faction === 'blue' && e.alive);
    if (blues.length === 0) return;
    const idx = blues.findIndex((e) => e.id === selectedId);
    const next = blues[(idx + 1) % blues.length];
    selectUnit(next.id);
    showToast(`已選取 ${next.name}（${next.divisionName}）`);
  };

  const handleAction = (action: InputAction) => {
    switch (action) {
      case 'pause_or_start': startOrTogglePause(); break;
      case 'speed_1': setSpeed(resolveSpeedPresets(sim.pack)[0] ?? 0.5); break;
      case 'speed_2': setSpeed(resolveSpeedPresets(sim.pack)[1] ?? 1); break;
      case 'speed_3': setSpeed(resolveSpeedPresets(sim.pack)[2] ?? 2); break;
      case 'speed_4': setSpeed(resolveSpeedPresets(sim.pack)[3] ?? 5); break;
      case 'next_unit': selectNextUnit(); break;
      case 'follow': camera.setMode('follow', sim, selectedId); break;
      case 'overview': camera.setMode('overview', sim, selectedId); break;
      case 'zoom_in': camera.zoomByFactor(0.86, sim, { x: camera.x, y: camera.y }); break;
      case 'zoom_out': camera.zoomByFactor(1.16, sim, { x: camera.x, y: camera.y }); break;
      case 'toggle_division': toggleDivisionMode(); break;
      case 'next_formation': cycleDivisionFormation(1); break;
      case 'prev_formation': cycleDivisionFormation(-1); break;
      case 'cycle_speed': cycleSpeedOrder(); break;
      case 'toggle_append': setAppendMode(!appendWaypointMode); break;
      case 'clear_waypoints': clearWaypoints(); break;
      case 'toggle_hold_fire': toggleHoldFire(); break;
      case 'toggle_ai': toggleAiAuto(); break;
      case 'cycle_stance': cycleStance(); break;
      case 'clear_target': clearTargetOrder(); break;
      case 'toggle_dock': {
        const nextMode = hud.cycleDockMode();
        showToast(`指揮面板：${dockModeLabel(nextMode)}`);
        break;
      }
      case 'escape': setAppendMode(false); break;
    }
  };

  let hudReady = false;
  let cssW = window.innerWidth;
  let cssH = window.innerHeight;
  let hud!: TacticalHud;
  const updateViewport = () => {
    if (!hudReady) return;
    camera.setViewport(cssW, cssH, hud.topbar.offsetHeight, hud.dock.offsetHeight);
  };
  const syncStandaloneHeader = () => {
    if (!hudReady) return;
    const modeLabel = playMode === 'campaign' ? '破關模式' : '單一戰役';
    hud.setStandaloneHeader(sim.scenario.name, modeLabel, Boolean(activePack.campaigns?.length));
  };

  hud = new TacticalHud(
    container,
    {
      onOpenResult: showResult,
      onStartBattle: startBattle,
      onOpenTitleScreen: () => showTitleScreen(true),
      onOpenSettings: () => {
      const restorePause = pauseForModal();
      hud.hideHover();
      openSettingsModal({
        currentTheme,
        renderOptions: renderer.options,
        currentPack: activePack,
        gameSettings,
        onThemeChange: (theme) => {
          currentTheme = theme;
          document.documentElement.dataset.theme = theme;
          renderer.setTheme(theme);
        },
        onRenderOptionsChange: (opts) => {
          renderer.options = opts;
        },
        onGameSettingsChange: (next) => {
          gameSettings = next;
          saveGameSettings(next);
          sfx.setVolume(next.volume);
          sfx.setMuted(next.muted);
          bgm.setVolume(next.volume);
          bgm.setMuted(next.muted);
        },
        formatDistance: (m) => sim.formatDistance(m),
        onRestart: () => {
          launchScenario(activePack, sim.scenario);
        },
        onImportPack: (pack) => {
          const saved = savePackOverride(pack.rules.domain, pack);
          if (!saved.ok) showToast(`本機儲存失敗：${saved.error ?? '未知錯誤'}。請立即下載 JSON 備份`);
          launchScenario(pack, pack.scenarios[0]);
        },
        onNotify: showToast,
        onShowTutorial: showTutorialCard,
        onClose: restorePause,
      });
    },
    onOpenForge: openForge,
    onDockResize: () => updateViewport(),
    onSwitchDomain: (domain) => {
      if (domain === sim.pack.rules.domain) return;
      switchDomain(domain);
    },
    onSetPaused: setPaused,
    onSetSpeed: setSpeed,
    onSetCameraMode: (mode) => {
      camera.setMode(mode, sim, selectedId);
    },
    onSelectEntity: selectUnit,
    onFocusPoint: (x, y) => {
      camera.mode = 'overview';
      camera.targetX = x;
      camera.targetY = y;
      camera.targetMetersWidth = sim.pack.rules.camera.focus;
    },
    onToggleDivisionMode: toggleDivisionMode,
    onCycleDivisionFormation: () => cycleDivisionFormation(1),
    onToggleWaypointAppend: () => setAppendMode(!appendWaypointMode),
    onClearWaypoints: clearWaypoints,
    onToggleAiAuto: toggleAiAuto,
    onCycleSpeedOrder: cycleSpeedOrder,
      onToggleHoldFire: toggleHoldFire,
      onCycleStance: cycleStance,
      onClearTarget: clearTargetOrder,
    },
    {
      standalone: standaloneMode,
      hasCampaign: Boolean(activePack.campaigns?.length),
    },
  );

  hudReady = true;
  syncStandaloneHeader();
  // Resize canvas with devicePixelRatio
  const resize = () => {
    cssW = window.innerWidth;
    cssH = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    updateViewport();
  };
  hud.update(sim, camera, cssW, selectedId, divisionMode, appendWaypointMode);
  resize();
  camera.resetForSim(sim);
  window.addEventListener('resize', resize);

  const pickEntityAt = (sx: number, sy: number): FormationEntity | null => {
    const worldPt = camera.screenToWorld(sx, sy, cssW, cssH);
    const pickRadiusMeters = 28 / Math.max(1e-5, camera.getScalePxPerMeter(cssW));
    let clicked: FormationEntity | null = null;
    let bestD = pickRadiusMeters;
    for (const ent of sim.entities) {
      if (!ent.alive) continue;
      if (ent.faction !== 'blue' && !sim.isEnemySpotted(ent.id)) continue;
      const d = dist(worldPt, ent.transform);
      const entRadius = Math.max(ent.geometry.currentLength, ent.geometry.currentWidth) * 0.55;
      if (d < Math.max(bestD, entRadius)) {
        bestD = d;
        clicked = ent;
      }
    }
    return clicked;
  };

  const handleMapClick = (sx: number, sy: number, shiftKey: boolean): void => {
    const clicked = pickEntityAt(sx, sy);
    const worldPt = camera.screenToWorld(sx, sy, cssW, cssH);
    const action = resolveMapClick({
      clicked: clicked ? { id: clicked.id, faction: clicked.faction } : null,
      selectedId,
      appendMode: appendWaypointMode,
      shiftKey,
    });
    if (action.type === 'select') {
      selectUnit(action.entityId);
      const ent = sim.getEntity(action.entityId);
      if (ent) showToast(`已選取 ${ent.name}（${ent.divisionName}）`);
    } else if (action.type === 'target') {
      if (!selectedId) return;
      const target = sim.getEntity(action.entityId);
      sim.setTargetOrder(selectedId, action.entityId, divisionMode);
      if (target) showToast(`鎖定目標：${target.name}`);
    } else if (action.type === 'waypoint') {
      if (!selectedId) return;
      sim.setWaypointOrder(selectedId, worldPt, divisionMode, action.append);
    }
  };

  const handleContextMenu = (): void => {
    if (appendWaypointMode) {
      setAppendMode(false);
      return;
    }
    if (!selectedId) return;
    const ent = sim.getEntity(selectedId);
    const hasTarget = ent
      ? divisionMode
        ? sim.getDivisionMembers(ent.divisionId).some((m) => m.orders.targetEntityId !== null)
        : ent.orders.targetEntityId !== null
      : false;
    if (hasTarget) {
      sim.setTargetOrder(selectedId, null, divisionMode);
      showToast('已解除目標');
    } else {
      selectedId = null;
      showToast('已取消選取');
    }
  };

  const handleHover = (sx: number, sy: number): void => {
    const ent = pickEntityAt(sx, sy);
    if (ent) {
      hud.showHover(sim, ent, sx, sy);
      return;
    }
    const worldPt = camera.screenToWorld(sx, sy, cssW, cssH);
    const terrain = terrainSummary(sim.pack.rules, sim.scenario.terrain, worldPt.x, worldPt.y);
    if (terrain.kind !== 'open') {
      hud.showTerrainHover(terrain.label, terrain.detail, sx, sy);
    } else {
      hud.hideHover();
    }
  };

  const minimapHit = (clientX: number, clientY: number): boolean => {
    const rect = minimapRect(camera.getViewport());
    return clientX >= rect.x && clientX <= rect.x + rect.width && clientY >= rect.y && clientY <= rect.y + rect.height;
  };

  const jumpCameraToMinimap = (clientX: number, clientY: number): void => {
    const rect = minimapRect(camera.getViewport());
    const world = minimapToWorld(clientX, clientY, rect, sim.pack.rules.worldWidth, sim.pack.rules.worldHeight);
    camera.mode = 'overview';
    camera.targetX = clamp(world.x, 0, sim.pack.rules.worldWidth);
    camera.targetY = clamp(world.y, 0, sim.pack.rules.worldHeight);
  };

  const panCameraByMinimap = (dxPx: number, dyPx: number): void => {
    const rect = minimapRect(camera.getViewport());
    if (rect.width <= 0 || rect.height <= 0) return;
    camera.mode = 'overview';
    camera.targetX = clamp(camera.targetX + (dxPx / rect.width) * sim.pack.rules.worldWidth, 0, sim.pack.rules.worldWidth);
    camera.targetY = clamp(camera.targetY + (dyPx / rect.height) * sim.pack.rules.worldHeight, 0, sim.pack.rules.worldHeight);
  };

  const input = new InputController(
    canvas,
    {
      onAction: handleAction,
      onTap: (x, y, shiftKey, zone) => {
        if (zone === 'minimap') {
          jumpCameraToMinimap(x, y);
          return;
        }
        handleMapClick(x, y, shiftKey);
      },
      onPan: (dx, dy, zone) => {
        if (zone === 'minimap') {
          panCameraByMinimap(dx, dy);
          return;
        }
        camera.panByPixels(dx, dy, cssW);
      },
      onZoom: (factor, x, y) => {
        const worldPt = camera.screenToWorld(x, y, cssW, cssH);
        camera.zoomByFactor(factor, sim, worldPt);
      },
      onContextMenu: handleContextMenu,
      onHover: handleHover,
      onHoverEnd: () => hud.hideHover(),
    },
    (x, y) => (minimapHit(x, y) ? 'minimap' : 'map'),
  );

  // Audio needs a user gesture before the browser lets the context start.
  window.addEventListener('pointerdown', () => sfx.resume(), { once: true });
  window.addEventListener('keydown', () => sfx.resume(), { once: true });
  window.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('button')) sfx.playUiClick();
  });

  const handleMajorEvent = (ev: CombatEvent) => {
    if (!gameSettings.autoPauseOnMajor) return;
    if (sim.phase !== 'battle' || sim.outcome || sim.paused) return;
    let major = ev.type === 'flagship_succession' || ev.type === 'battle_ended';
    if (!major && (ev.type === 'unit_destroyed' || ev.type === 'unit_routing')) {
      major = sim.getEntity(ev.entityId)?.divisionRoleIndex === 0;
    }
    if (!major) return;
    sim.speed = 1;
    sim.paused = true;
    autoPauseResumeAt = performance.now() + 2000;
    showToast(`自動暫停：${ev.text}（2 秒後恢復）`);
  };

  const processNewEvents = () => {
    const recent = sim.getRecentEvents(160);
    for (const ev of recent) {
      if (ev.id <= lastEventId) continue;
      lastEventId = ev.id;
      if (isKeyEvent(ev)) {
        keyEvents.push(ev);
        if (keyEvents.length > 240) keyEvents.splice(0, keyEvents.length - 240);
      }
      const pan = clamp((ev.x - camera.x) / Math.max(1, camera.viewMetersWidth * 0.5), -1, 1);
      // SfxEngine applies its own focusWeight gain; passing gain here would double-attenuate.
      sfx.playCombatEvent(ev, { pan });
      if (ev.type === 'unit_destroyed' && gameSettings.slowMoOnKill) {
        slowMoRemaining = 0.4;
        camera.addShake(7, 0.4);
      }
      handleMajorEvent(ev);
    }
  };

  let prevTs = performance.now();
  let hudAccum = 0;

  function loop(ts: number): void {
    const realDt = Math.min((ts - prevTs) / 1000, 0.08);
    prevTs = ts;

    if (autoPauseResumeAt > 0 && performance.now() >= autoPauseResumeAt) {
      if (document.querySelector('.bf-modal-backdrop')) {
        autoPauseResumeAt = performance.now() + 500;
      } else {
        autoPauseResumeAt = 0;
        if (sim.phase === 'battle' && !sim.outcome && sim.paused) sim.paused = false;
      }
    }

    // Domain-appropriate tactical pacing (customizable per project via rules.timePaceScale)
    const paceScale = resolveTimePaceScale(sim.pack);
    const timeScale = slowMoRemaining > 0 ? 0.35 : 1;
    if (slowMoRemaining > 0) slowMoRemaining = Math.max(0, slowMoRemaining - realDt);
    const steps = sim.advanceRealTime(realDt * timeScale * paceScale);
    processNewEvents();
    if (steps > 0) {
      renderer.trails.update(sim.entities, steps * sim.fixedDt);
      renderer.effects.update(steps * sim.fixedDt);
    } else if (sim.outcome) {
      renderer.effects.update(realDt); // let the last explosions burn out
    }
    if (sim.outcome && !resultAutoOpened) {
      resultAutoOpened = true;
      recordOutcome();
      showResult();
    }

    const panVector = input.getPanVector();
    if (panVector.x !== 0 || panVector.y !== 0) {
      const panSpeedPx = 680;
      camera.panByPixels(panVector.x * panSpeedPx * realDt, panVector.y * panSpeedPx * realDt, cssW);
    }

    camera.update(sim, selectedId, realDt);
    renderer.render(ctx!, cssW, cssH, sim, camera, selectedId, divisionMode);

    hudAccum += realDt;
    if (hudAccum >= 0.1) {
      hudAccum = 0;
      hud.update(sim, camera, cssW, selectedId, divisionMode, appendWaypointMode);
    }

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
  if (standaloneMode && !replay) {
    showTitleScreen(false);
  } else if (shouldShowTutorial()) {
    openTutorial();
  }
}

// Read the latest preview pack from IndexedDB (written by Studio) before starting.
void initIdbStorage({ migrate: false }).finally(bootstrap);
