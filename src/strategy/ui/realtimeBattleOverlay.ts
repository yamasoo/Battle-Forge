import type { BgmPlayer } from '../../audio/bgm';
import type { SfxEngine } from '../../audio/sfx';
import { dist } from '../../engine/math';
import type { BattleSimulation } from '../../engine/simulation';
import { TacticalCamera } from '../../render/camera';
import { TacticalRenderer } from '../../render/renderer';
import type { DataPack } from '../../types';
import { clearChildren, h } from '../../ui/dom';
import type { StrategicEncounter } from '../campaign';
import type { RealtimeEncounterContext } from '../handoff';

export interface RealtimeBattleOverlayOptions {
  sim: BattleSimulation;
  ctx: RealtimeEncounterContext;
  encounter: StrategicEncounter;
  regionName: string;
  blueLabel: string;
  redLabel: string;
  blueColor: string;
  redColor: string;
  bgm?: BgmPlayer;
  sfx?: SfxEngine;
  bgmPack?: DataPack;
  onFinish: (sim: BattleSimulation) => void;
}

/**
 * Interactive 30Hz Battle-Forge tactical battle overlay launched directly from
 * any Grand Strategy encounter (`tacticalMode === 'realtime'`).
 *
 * Players can watch the live battle on the native TacticalRenderer canvas,
 * left-click friendly units, right-click terrain/enemies to issue move/target
 * orders, adjust sim speed (0x / 1x / 2x / 4x), or delegate auto-resolve,
 * then write surviving strength & city ownership back to the strategic map.
 */
export function mountRealtimeBattleOverlay(
  host: HTMLElement,
  opts: RealtimeBattleOverlayOptions,
): () => void {
  const { sim, bgm, sfx, bgmPack } = opts;
  const renderer = new TacticalRenderer();
  renderer.attach(sim);
  const camera = new TacticalCamera();

  let speedMul = 1;
  let paused = false;
  let selectedId: string | null =
    sim.entities.find((e) => e.alive && e.faction === 'blue')?.id ?? null;
  let finished = false;
  let rafId = 0;
  let lastTs = performance.now();
  let accumulator = 0;
  const unsubEvents = sfx ? sim.eventBus.subscribe((ev) => sfx.playCombatEvent(ev)) : null;

  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragMoved = false;

  if (bgm && bgmPack) {
    bgm.playForContext(bgmPack, 'battle', sim.scenario.id);
  }

  const overlay = h('div', {
    style: {
      position: 'fixed',
      inset: '0',
      zIndex: '900',
      display: 'flex',
      flexDirection: 'column',
      background: '#0f1318',
      color: '#f5ead6',
      fontFamily: 'system-ui, sans-serif',
    },
  });

  const btnStyle = {
    padding: '5px 10px',
    borderRadius: '4px',
    border: '1px solid #8a6d3b',
    background: '#2b2218',
    color: '#f5ead6',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: '600',
  };

  const topBar = h('div', {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      padding: '8px 14px',
      background: 'rgba(24, 19, 15, 0.95)',
      borderBottom: '2px solid #8a6d3b',
      flexWrap: 'wrap',
    },
  });

  const statusSpan = h('span', { style: { fontSize: '13px', color: '#e6c88a' } }, '');
  const scoreSpan = h('span', { style: { fontSize: '13px', fontWeight: '700' } }, '');
  const speedBadge = h('span', { style: { fontSize: '12px', color: '#cbd5e1' } }, '1×');

  const canvasWrap = h('div', {
    style: { position: 'relative', flex: '1', minHeight: '0', overflow: 'hidden' },
  });

  const canvas = h('canvas', {
    style: { width: '100%', height: '100%', display: 'block', cursor: 'crosshair' },
  }) as HTMLCanvasElement;
  canvasWrap.appendChild(canvas);

  const outcomeBanner = h('div', {
    style: {
      position: 'absolute',
      top: '16px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '10px 18px',
      borderRadius: '8px',
      border: '2px solid #fde047',
      background: 'rgba(20, 16, 12, 0.92)',
      color: '#fde047',
      fontSize: '15px',
      fontWeight: '700',
      display: 'none',
      alignItems: 'center',
      gap: '12px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
    },
  });
  canvasWrap.appendChild(outcomeBanner);

  const bottomBar = h('div', {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '10px',
      padding: '8px 14px',
      background: 'rgba(24, 19, 15, 0.95)',
      borderTop: '2px solid #8a6d3b',
      flexWrap: 'wrap',
      fontSize: '12px',
    },
  });

  const unitInfoSpan = h('span', { style: { color: '#f5ead6' } }, '');

  const commitAndClose = () => {
    if (finished) return;
    finished = true;
    cleanup();
    opts.onFinish(sim);
  };

  const fastForwardToEnd = () => {
    const maxSteps = 240 * 30;
    for (let i = 0; i < maxSteps && !sim.outcome; i += 1) {
      sim.step(sim.fixedDt);
    }
    syncHud();
    showOutcomeBannerIfDone();
  };

  const pauseBtn = h(
    'button',
    {
      type: 'button',
      style: btnStyle,
      onClick: () => {
        paused = !paused;
        pauseBtn.textContent = paused ? '▶ 繼續' : '⏸ 暫停';
        sfx?.playUiClick();
      },
    },
    '⏸ 暫停',
  );

  topBar.append(
    h('strong', { style: { color: '#fde047' } }, `⚔ ${opts.regionName} 即時會戰`),
    scoreSpan,
    statusSpan,
    pauseBtn,
    ...[1, 2, 4].map((mul) =>
      h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          onClick: () => {
            speedMul = mul;
            paused = false;
            pauseBtn.textContent = '⏸ 暫停';
            speedBadge.textContent = `${mul}×`;
            sfx?.playUiClick();
          },
        },
        `${mul}×`,
      ),
    ),
    speedBadge,
    h(
      'button',
      {
        type: 'button',
        style: btnStyle,
        onClick: () => {
          camera.frameOverview(sim, false);
          sfx?.playUiClick();
        },
      },
      '🔭 全覽',
    ),
    h(
      'button',
      {
        type: 'button',
        style: { ...btnStyle, background: '#92400e' },
        onClick: () => {
          sfx?.playUiClick();
          fastForwardToEnd();
        },
      },
      '🤖 委任自動打完',
    ),
    h(
      'button',
      {
        type: 'button',
        style: { ...btnStyle, background: '#166534' },
        onClick: () => {
          sfx?.playUiClick();
          commitAndClose();
        },
      },
      '✅ 結束並回寫大戰略',
    ),
  );

  bottomBar.append(
    unitInfoSpan,
    h(
      'div',
      { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
      h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          onClick: () => {
            for (const e of sim.entities) {
              if (e.alive && e.faction === 'blue') {
                sim.setSpeedOrder(e.id, 'full', false);
                sim.setModeOrder(e.id, 'ai_auto', false);
              }
            }
            sfx?.playUiClick();
          },
        },
        '⚔ 全軍自由接敵',
      ),
      h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          onClick: () => {
            for (const e of sim.entities) {
              if (e.alive && e.faction === 'blue') {
                sim.setModeOrder(e.id, 'manual', false);
                sim.setSpeedOrder(e.id, 'stop', false);
              }
            }
            sfx?.playUiClick();
          },
        },
        '🛡 全軍原地堅守',
      ),
      h(
        'span',
        { style: { color: '#94a3b8' } },
        '左鍵選取我軍｜右鍵空地行軍／敵軍集火｜滾輪縮放｜拖曳移動鏡頭',
      ),
    ),
  );

  overlay.append(topBar, canvasWrap, bottomBar);
  host.appendChild(overlay);

  const resizeCanvas = () => {
    const rect = canvasWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.floor(rect.width));
    const hPx = Math.max(240, Math.floor(rect.height));
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(hPx * dpr);
    camera.setViewport(canvas.width, canvas.height, 0, 0);
  };

  resizeCanvas();
  camera.resetForSim(sim);

  let outcomeShown = false;
  const showOutcomeBannerIfDone = () => {
    if (!sim.outcome || outcomeShown) return;
    outcomeShown = true;
    if (bgm && bgmPack) {
      bgm.playForContext(bgmPack, sim.outcome.winner === 'blue' ? 'victory' : 'defeat', sim.scenario.id);
    }
    const winnerText =
      sim.outcome.winner === 'blue'
        ? `${opts.blueLabel} 獲勝！`
        : sim.outcome.winner === 'red'
          ? `${opts.redLabel} 獲勝！`
          : '雙方平手';
    clearChildren(outcomeBanner);
    outcomeBanner.style.display = 'flex';
    outcomeBanner.append(
      h('span', null, `🏆 會戰結束：${winnerText}（${sim.outcome.reason}）`),
      h(
        'button',
        {
          type: 'button',
          style: { ...btnStyle, background: '#166534' },
          onClick: () => commitAndClose(),
        },
        '返回大戰略地圖',
      ),
    );
  };

  const syncHud = () => {
    const blueAlive = sim.entities.filter((e) => e.alive && e.faction === 'blue');
    const redAlive = sim.entities.filter((e) => e.alive && e.faction === 'red');
    const blueHp = blueAlive.reduce((s, e) => s + e.stats.integrity, 0);
    const blueMax = sim.entities.filter((e) => e.faction === 'blue').reduce((s, e) => s + e.stats.maxIntegrity, 0) || 1;
    const redHp = redAlive.reduce((s, e) => s + e.stats.integrity, 0);
    const redMax = sim.entities.filter((e) => e.faction === 'red').reduce((s, e) => s + e.stats.maxIntegrity, 0) || 1;

    clearChildren(scoreSpan);
    scoreSpan.append(
      h('span', { style: { color: opts.blueColor } }, `${opts.blueLabel} ${Math.round((blueHp / blueMax) * 100)}% (${blueAlive.length}隊)`),
      h('span', { style: { color: '#94a3b8', margin: '0 6px' } }, 'vs'),
      h('span', { style: { color: opts.redColor } }, `${opts.redLabel} ${Math.round((redHp / redMax) * 100)}% (${redAlive.length}隊)`),
    );
    statusSpan.textContent = `戰時 ${Math.floor(sim.time)}s`;

    const sel = selectedId ? sim.getEntity(selectedId) : null;
    if (sel && sel.alive) {
      const hpPct = Math.round((sel.stats.integrity / Math.max(1, sel.stats.maxIntegrity)) * 100);
      const cohPct = Math.round((sel.stats.cohesion / Math.max(1, sel.stats.maxCohesion)) * 100);
      unitInfoSpan.textContent = `已選：${sel.name}｜戰力 ${hpPct}%｜士氣 ${cohPct}%｜模式 ${sel.orders.mode}`;
    } else {
      unitInfoSpan.textContent = '點擊藍方部隊可下達即時行軍／集火指令';
    }
  };

  // Pointer & wheel interaction
  const getCanvasCoords = (ev: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    const sx = (ev.clientX - rect.left) * (canvas.width / Math.max(1, rect.width));
    const sy = (ev.clientY - rect.top) * (canvas.height / Math.max(1, rect.height));
    return { sx, sy };
  };

  const onMouseDown = (ev: MouseEvent) => {
    if (ev.button === 0) {
      dragging = true;
      dragMoved = false;
      dragStartX = ev.clientX;
      dragStartY = ev.clientY;
    }
  };

  const onMouseMove = (ev: MouseEvent) => {
    if (!dragging) return;
    const dx = ev.clientX - dragStartX;
    const dy = ev.clientY - dragStartY;
    if (Math.hypot(dx, dy) > 4) dragMoved = true;
    if (dragMoved) {
      const rect = canvas.getBoundingClientRect();
      const dprX = canvas.width / Math.max(1, rect.width);
      camera.panByPixels(dx * dprX, dy * dprX, canvas.width);
      dragStartX = ev.clientX;
      dragStartY = ev.clientY;
    }
  };

  const onMouseUp = (ev: MouseEvent) => {
    if (ev.button === 0 && dragging) {
      dragging = false;
      if (!dragMoved) {
        const { sx, sy } = getCanvasCoords(ev);
        const world = camera.screenToWorld(sx, sy, canvas.width, canvas.height);
        const hitRadius = Math.max(80, camera.viewMetersWidth * 0.035);
        let bestId: string | null = null;
        let bestDist = hitRadius;
        for (const e of sim.entities) {
          if (!e.alive || e.faction !== 'blue') continue;
          const d = dist(e.transform, world);
          if (d < bestDist) {
            bestDist = d;
            bestId = e.id;
          }
        }
        if (bestId) {
          selectedId = bestId;
          sfx?.playUiClick();
          syncHud();
        }
      }
    }
  };

  const onContextMenu = (ev: MouseEvent) => {
    ev.preventDefault();
    if (!selectedId) return;
    const sel = sim.getEntity(selectedId);
    if (!sel || !sel.alive || sel.faction !== 'blue') return;
    const { sx, sy } = getCanvasCoords(ev);
    const world = camera.screenToWorld(sx, sy, canvas.width, canvas.height);
    const hitRadius = Math.max(90, camera.viewMetersWidth * 0.04);

    let enemyTargetId: string | null = null;
    let bestDist = hitRadius;
    for (const e of sim.entities) {
      if (!e.alive || e.faction !== 'red') continue;
      const d = dist(e.transform, world);
      if (d < bestDist) {
        bestDist = d;
        enemyTargetId = e.id;
      }
    }

    if (enemyTargetId) {
      sim.setTargetOrder(sel.id, enemyTargetId, true);
    } else {
      sim.setWaypointOrder(sel.id, world, true, ev.shiftKey);
    }
    sfx?.playUiClick();
    syncHud();
  };

  const onWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const { sx, sy } = getCanvasCoords(ev);
    const anchor = camera.screenToWorld(sx, sy, canvas.width, canvas.height);
    const factor = ev.deltaY > 0 ? 1.15 : 0.87;
    camera.zoomByFactor(factor, sim, anchor);
  };

  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('resize', resizeCanvas);

  const tick = (ts: number) => {
    if (finished) return;
    const realDt = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (!paused && !sim.outcome) {
      accumulator += realDt * speedMul;
      let steps = 0;
      while (accumulator >= sim.fixedDt && steps < 12 && !sim.outcome) {
        sim.step(sim.fixedDt);
        accumulator -= sim.fixedDt;
        steps += 1;
      }
    }

    showOutcomeBannerIfDone();
    camera.update(sim, selectedId, realDt);
    const g = canvas.getContext('2d');
    if (g) {
      renderer.render(g, canvas.width, canvas.height, sim, camera, selectedId, true);
    }
    syncHud();
    rafId = window.requestAnimationFrame(tick);
  };

  syncHud();
  rafId = window.requestAnimationFrame(tick);

  const cleanup = () => {
    window.cancelAnimationFrame(rafId);
    unsubEvents?.();
    canvas.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('wheel', onWheel);
    window.removeEventListener('resize', resizeCanvas);
    overlay.remove();
  };

  return cleanup;
}
