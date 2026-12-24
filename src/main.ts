import './styles/app.css';
import { getDataPack } from './data';
import { DIVISION_FORMATIONS, getDivisionFlagship } from './engine/division';
import {
  clearPackOverride,
  cloneDataPack,
  loadPackOverride,
  savePackOverride,
  validateScenario,
} from './engine/forgeStore';
import { BattleSimulation } from './engine/simulation';
import { dist } from './engine/math';
import { TacticalCamera } from './render/camera';
import { TacticalRenderer } from './render/renderer';
import { h } from './ui/dom';
import { ForgeView } from './ui/forgeView';
import { openResultPanel } from './ui/resultPanel';
import { TacticalHud } from './ui/hud';
import { openSettingsModal } from './ui/settingsModal';
import type { DataPack, DomainId, ScenarioConfig, SpeedOrder } from './types';

function showToast(msg: string): void {
  const el = h('div', { className: 'bf-toast' }, msg);
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 2200);
}

function getEffectivePack(domain: DomainId): DataPack {
  return loadPackOverride(domain) ?? cloneDataPack(getDataPack(domain));
}

function bootstrap(): void {
  const appRoot = document.getElementById('app');
  if (!appRoot) return;

  const canvas = h('canvas', { className: 'bf-canvas' }) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const container = h('div', { className: 'bf-root' }, canvas);
  appRoot.appendChild(container);

  let currentTheme: 'dark' | 'paper' = 'dark';
  let activePack: DataPack = getEffectivePack('naval');
  // The workshop works on its own copy; the battle on screen changes only on launch
  let forgePack: DataPack = activePack;
  let simBehindForge: BattleSimulation | null = null;
  let wasPaused = false;
  let closeResult: (() => void) | null = null;
  let sim = new BattleSimulation(activePack, 0, 2026);
  const camera = new TacticalCamera();
  const renderer = new TacticalRenderer();
  let selectedId: string | null = sim.entities.find((e) => e.faction === 'blue')?.id ?? null;
  let divisionMode = true; // Default to Division command so multi-unit control stays clean!
  let appendWaypointMode = false;

  renderer.attach(sim);

  const launchScenario = (pack: DataPack, scenario: ScenarioConfig) => {
    const errors = validateScenario(pack, scenario);
    if (errors.length > 0) {
      showToast(`無法展開會戰：${errors[0]}`);
      return;
    }
    activePack = pack;
    sim = new BattleSimulation(activePack, scenario, Date.now() % 100000);
    closeResult?.();
    closeResult = null;
    renderer.attach(sim);
    hud.reset();
    updateViewport();
    camera.resetForSim(sim);
    selectedId = sim.entities.find((e) => e.faction === 'blue')?.id ?? null;
    appendWaypointMode = false;
    showToast(`已展開會戰：${scenario.name}`);
  };

  const switchDomain = (domain: DomainId) => {
    const pack = getEffectivePack(domain);
    launchScenario(pack, pack.scenarios[0]);
  };

  const openForge = () => {
    forgePack = cloneDataPack(activePack);
    simBehindForge = sim;
    wasPaused = sim.paused;
    sim.paused = true;
    forgeView.open('scenarios');
  };

  const forgeView = new ForgeView({
    getPack: () => forgePack,
    onSwitchDomain: (domain) => {
      forgePack = domain === activePack.rules.domain ? cloneDataPack(activePack) : getEffectivePack(domain);
    },
    onLaunchScenario: (scenario) => {
      launchScenario(cloneDataPack(forgePack), scenario);
    },
    onPackMutated: (pack) => {
      if (pack.rules.domain === activePack.rules.domain) activePack = cloneDataPack(pack);
      savePackOverride(pack.rules.domain, pack);
    },
    onResetDomainPack: () => {
      const domain = forgePack.rules.domain;
      clearPackOverride(domain);
      forgePack = cloneDataPack(getDataPack(domain));
      if (domain === activePack.rules.domain) activePack = cloneDataPack(forgePack);
      showToast('已還原此領域為預設資料包');
    },
    onClose: () => {
      // Back to the same battle: restore its state; a newly launched one just runs
      if (sim === simBehindForge) sim.paused = wasPaused;
    },
    onNotify: showToast,
  });

  const hud = new TacticalHud(container, {
    onOpenSettings: () => {
      openSettingsModal({
        currentTheme,
        renderOptions: renderer.options,
        currentPack: activePack,
        onThemeChange: (theme) => {
          currentTheme = theme;
          document.documentElement.dataset.theme = theme;
        },
        onRenderOptionsChange: (opts) => {
          renderer.options = opts;
        },
        formatDistance: (m) => sim.formatDistance(m),
        onRestart: () => {
          launchScenario(activePack, sim.scenario);
        },
        onImportPack: (pack) => {
          savePackOverride(pack.rules.domain, pack);
          launchScenario(pack, pack.scenarios[0]);
        },
        onNotify: showToast,
      });
    },
    onOpenForge: openForge,
    onSwitchDomain: (domain) => {
      if (domain === sim.pack.rules.domain) return;
      switchDomain(domain);
    },
    onSetPaused: (paused) => {
      sim.paused = paused;
    },
    onSetSpeed: (speed) => {
      sim.paused = false;
      sim.speed = speed;
    },
    onSetCameraMode: (mode) => {
      camera.setMode(mode, sim, selectedId);
    },
    onSelectEntity: (id) => {
      selectedId = id;
      if (camera.mode === 'follow') {
        camera.setMode('follow', sim, selectedId);
      }
    },
    onFocusPoint: (x, y) => {
      camera.mode = 'overview';
      camera.targetX = x;
      camera.targetY = y;
      camera.targetMetersWidth = sim.pack.rules.camera.focus;
    },
    onToggleDivisionMode: () => {
      divisionMode = !divisionMode;
      showToast(divisionMode ? '已切換為分隊統一指揮（旗艦領航）' : '已切換為單一單位指揮');
    },
    onCycleDivisionFormation: () => {
      if (!selectedId) return;
      const ent = sim.getEntity(selectedId);
      if (!ent) return;
      const flagship = getDivisionFlagship(ent.divisionId, sim.entities) ?? ent;
      const cur = flagship.orders.divisionFormation ?? 'line_ahead';
      const idx = DIVISION_FORMATIONS.findIndex((f) => f.id === cur);
      const next = DIVISION_FORMATIONS[(idx + 1) % DIVISION_FORMATIONS.length];
      sim.setDivisionFormation(ent.divisionId, next.id);
      showToast(`${ent.divisionName}：切換為「${next.label}」`);
    },
    onToggleWaypointAppend: () => {
      appendWaypointMode = !appendWaypointMode;
      showToast(appendWaypointMode ? '多轉折點模式已開啟：連續點擊地圖規劃路徑' : '已關閉多轉折點模式');
    },
    onClearWaypoints: () => {
      if (!selectedId) return;
      sim.clearWaypoints(selectedId, divisionMode);
      showToast('已清除航路轉折點');
    },
    onToggleAiAuto: () => {
      if (!selectedId) return;
      const ent = sim.getEntity(selectedId);
      if (!ent) return;
      const nextMode = ent.orders.mode === 'ai_auto' ? 'manual' : 'ai_auto';
      sim.setModeOrder(selectedId, nextMode, divisionMode);
    },
    onCycleSpeedOrder: () => {
      if (!selectedId) return;
      const ent = sim.getEntity(selectedId);
      if (!ent) return;
      const order: SpeedOrder[] = ['auto', 'full', 'half', 'stop'];
      const next = order[(order.indexOf(ent.orders.speedOrder) + 1) % order.length];
      sim.setSpeedOrder(selectedId, next, divisionMode);
    },
    onToggleHoldFire: () => {
      if (!selectedId) return;
      const ent = sim.getEntity(selectedId);
      if (!ent) return;
      sim.setHoldFire(selectedId, !ent.orders.holdFire, divisionMode);
    },
    onCycleStance: () => {
      if (!selectedId) return;
      const ent = sim.getEntity(selectedId);
      if (!ent) return;
      const keys = Object.keys(sim.pack.formations);
      if (keys.length < 2) return;
      const cur = ent.stance.targetId ?? ent.stance.currentId;
      const next = keys[(keys.indexOf(cur) + 1) % keys.length];
      sim.setStanceOrder(selectedId, next, divisionMode);
    },
    onClearTarget: () => {
      if (!selectedId) return;
      sim.setTargetOrder(selectedId, null, divisionMode);
    },
  });

  // Resize canvas with devicePixelRatio
  let cssW = window.innerWidth;
  let cssH = window.innerHeight;
  const updateViewport = () => {
    camera.setViewport(cssW, cssH, hud.topbar.offsetHeight, hud.dock.offsetHeight);
  };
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

  // Pointer Pan / Zoom / Click-to-Command
  let dragging = false;
  let moved = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    moved = false;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    if (Math.hypot(dx, dy) > 4) moved = true;
    if (moved) {
      camera.panByPixels(dx, dy, cssW);
      lastX = e.clientX;
      lastY = e.clientY;
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    if (!moved) {
      handleMapClick(e.clientX, e.clientY, e.shiftKey);
    }
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const worldPt = camera.screenToWorld(e.clientX, e.clientY, cssW, cssH);
      const factor = e.deltaY > 0 ? 1.16 : 0.86;
      camera.zoomByFactor(factor, sim, worldPt);
    },
    { passive: false },
  );

  function handleMapClick(sx: number, sy: number, shiftKey: boolean): void {
    const worldPt = camera.screenToWorld(sx, sy, cssW, cssH);
    const pickRadiusMeters = 28 / Math.max(1e-5, camera.getScalePxPerMeter(cssW));

    let clicked = null as (typeof sim.entities)[number] | null;
    let bestD = pickRadiusMeters;
    for (const ent of sim.entities) {
      if (!ent.alive) continue;
      const d = dist(worldPt, ent.transform);
      const entRadius = Math.max(ent.geometry.currentLength, ent.geometry.currentWidth) * 0.55;
      if (d < Math.max(bestD, entRadius)) {
        bestD = d;
        clicked = ent;
      }
    }

    if (clicked && !appendWaypointMode) {
      if (clicked.faction === 'blue') {
        selectedId = clicked.id;
        showToast(`已選取 ${clicked.name}（${clicked.divisionName}）`);
      } else if (selectedId) {
        sim.setTargetOrder(selectedId, clicked.id, divisionMode);
        showToast(`鎖定目標：${clicked.name}`);
      }
      return;
    }

    if (selectedId) {
      const append = appendWaypointMode || shiftKey;
      sim.setWaypointOrder(selectedId, worldPt, divisionMode, append);
    }
  }

  let prevTs = performance.now();
  let hudAccum = 0;

  function loop(ts: number): void {
    const realDt = Math.min((ts - prevTs) / 1000, 0.08);
    prevTs = ts;

    const steps = sim.advanceRealTime(realDt);
    if (steps > 0) {
      renderer.trails.update(sim.entities, steps * sim.fixedDt);
      renderer.effects.update(steps * sim.fixedDt);
    } else if (sim.outcome) {
      renderer.effects.update(realDt); // let the last explosions burn out
    }
    if (sim.outcome && !closeResult) {
      closeResult = openResultPanel({
        outcome: sim.outcome,
        scenarioName: sim.scenario.name,
        onRestart: () => launchScenario(activePack, sim.scenario),
        onOpenForge: openForge,
      });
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
}

bootstrap();
