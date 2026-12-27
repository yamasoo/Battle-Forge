import { getFactionPalette, type FactionPaletteId } from '../../render/factionPalette';
import { h } from '../../ui/dom';
import { createAdmiralPortraitBadge } from '../assets/portraitBadge';
import { LOGH3_NOVEL_SCENARIOS } from '../campaign/scenarios';
import type { Logh3FactionId, Logh3Pack } from '../types';

export interface Logh3IntroSplashOptions {
  onContinue: () => void;
}

/**
 * Full-screen cinematic Intro Splash ("PRESS ANY KEY OR CLICK TO START").
 * Pressing any key or clicking unlocks browser audio playback for `bgm_title.mp3`
 * and transitions smoothly into the Title & Scenario Selection screen.
 */
export function mountLogh3IntroSplash(
  root: HTMLElement,
  opts: Logh3IntroSplashOptions,
): () => void {
  let dismissed = false;
  let rafId: number | null = null;

  const shell = h('div', { className: 'logh3-intro-splash' });
  shell.style.cssText =
    'position:relative;width:100vw;height:100vh;overflow:hidden;display:flex;flex-direction:column;' +
    'align-items:center;justify-content:center;cursor:pointer;user-select:none;' +
    'font-family:"Noto Serif TC","PMingLiU",Georgia,serif;color:#eef4ff;background:#040812;';

  // Animated galaxy backdrop layer
  const bgLayer = h('div', {});
  bgLayer.style.cssText =
    'position:absolute;inset:-4%;background:radial-gradient(circle at 50% 45%, rgba(28,54,104,0.45), rgba(4,8,18,0.92)), ' +
    'url("/assets/logh3/bg/bg_strategy_galaxy.jpg") center/cover no-repeat;' +
    'transform:scale(1.06);transition:transform 14s ease-out, opacity 0.6s ease;';

  // Subtle starfield canvas
  const starCanvas = h('canvas', {}) as HTMLCanvasElement;
  starCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';

  // Center epic title stack
  const center = h('div', {});
  center.style.cssText =
    'position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;' +
    'text-align:center;padding:24px;opacity:0;transform:translateY(14px);' +
    'transition:opacity 1.2s ease, transform 1.2s ease;';

  const epigraph = h(
    'div',
    {
      style:
        'font-size:13px;letter-spacing:5px;color:#9cc5f8;opacity:0.9;margin-bottom:14px;' +
        'font-family:system-ui,sans-serif;',
    },
    'LEGEND OF THE GALACTIC HEROES',
  );
  const title = h(
    'h1',
    {
      style:
        'margin:0;font-size:clamp(34px, 5.4vw, 62px);font-weight:900;letter-spacing:6px;' +
        'color:#f6db92;text-shadow:0 0 28px rgba(246,219,146,0.45), 0 4px 18px rgba(0,0,0,0.85);',
    },
    '銀河英雄傳說 III',
  );
  const remakeTag = h(
    'div',
    {
      style:
        'margin-top:10px;font-size:clamp(15px, 2vw, 22px);letter-spacing:10px;font-weight:700;' +
        'color:#dbeafe;text-shadow:0 2px 12px rgba(0,0,0,0.8);font-family:system-ui,sans-serif;',
    },
    '— REMAKE —',
  );
  const divider = h('div', {});
  divider.style.cssText =
    'width:min(380px, 72vw);height:1px;margin:22px 0 18px;' +
    'background:linear-gradient(90deg, transparent, #f5d78e, transparent);';
  const motto = h(
    'div',
    { style: 'font-size:15px;letter-spacing:4px;color:#cfe2ff;opacity:0.9;' },
    '我們的征途，是星辰大海',
  );

  const pressPrompt = h(
    'div',
    {
      style:
        'margin-top:52px;font-size:14px;letter-spacing:4px;font-weight:700;color:#ffe599;' +
        'font-family:system-ui,sans-serif;text-shadow:0 0 14px rgba(255,229,153,0.55);' +
        'transition:opacity 0.6s ease;',
    },
    'PRESS ANY KEY OR CLICK TO START',
  );

  center.append(epigraph, title, remakeTag, divider, motto, pressPrompt);
  shell.append(bgLayer, starCanvas, center);
  root.replaceChildren(shell);

  // Trigger entrance animation on next frame
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      bgLayer.style.transform = 'scale(1.0)';
      center.style.opacity = '1';
      center.style.transform = 'translateY(0)';
    });
  } else {
    center.style.opacity = '1';
    center.style.transform = 'translateY(0)';
  }

  // Animated twinkling starfield + breathing prompt
  const stars = Array.from({ length: 90 }, (_, i) => ({
    x: ((i * 73) % 100) / 100,
    y: ((i * 41 + 17) % 100) / 100,
    r: 0.7 + (i % 3) * 0.65,
    phase: i * 0.7,
    speed: 0.0014 + (i % 5) * 0.0004,
  }));

  const drawStars = (ts: number) => {
    if (dismissed) return;
    const w = Math.max(320, shell.clientWidth || window.innerWidth || 1280);
    const hPx = Math.max(240, shell.clientHeight || window.innerHeight || 720);
    if (starCanvas.width !== w || starCanvas.height !== hPx) {
      starCanvas.width = w;
      starCanvas.height = hPx;
    }
    const ctx = starCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, w, hPx);
      for (const s of stars) {
        const a = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(ts * s.speed + s.phase));
        ctx.fillStyle = `rgba(220, 236, 255, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * hPx, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(ts * 0.0036));
    pressPrompt.style.opacity = pulse.toFixed(2);
    rafId = requestAnimationFrame(drawStars);
  };
  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(drawStars);
  }

  const cleanup = () => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener('keydown', onTrigger);
    shell.removeEventListener('pointerdown', onTrigger);
  };

  const onTrigger = () => {
    if (dismissed) return;
    dismissed = true;
    cleanup();
    shell.style.transition = 'opacity 0.35s ease';
    shell.style.opacity = '0';
    window.setTimeout(() => opts.onContinue(), 220);
  };

  window.addEventListener('keydown', onTrigger);
  shell.addEventListener('pointerdown', onTrigger);

  return cleanup;
}

export interface Logh3TitleScreenOptions {
  pack?: Logh3Pack;
  initialFaction: Logh3FactionId;
  initialScenarioId: string;
  hasSave: boolean;
  bgmEnabled: boolean;
  standalone?: boolean;
  onToggleBgm: () => boolean;
  onStartCampaign: (faction: Logh3FactionId, scenarioId: string, ironman: boolean) => void;
  onLoadSave: () => void;
  onStartSkirmish: (faction: Logh3FactionId) => void;
  onBackToBf?: () => void;
}

export interface Logh3TitleScreenHandle {
  updatePack: (pack: Logh3Pack) => void;
}

/**
 * Mount the LOGH3 Remake Title & Scenario Selection screen.
 * Displays galaxy backdrop, Empire/Alliance faction cards with admiral portraits,
 * and 4 historical scenarios with summaries.
 */
export function mountLogh3TitleScreen(
  root: HTMLElement,
  opts: Logh3TitleScreenOptions,
): Logh3TitleScreenHandle {
  let pack = opts.pack;
  let faction: Logh3FactionId = opts.initialFaction;
  let scenarioId = opts.initialScenarioId;
  let bgmOn = opts.bgmEnabled;
  let ironmanMode = false;

  const shell = h('div', { className: 'logh3-title-shell' });
  shell.style.cssText =
    'position:relative;width:100vw;height:100vh;overflow-y:auto;display:flex;flex-direction:column;' +
    'align-items:center;justify-content:center;padding:24px 18px;box-sizing:border-box;' +
    'font-family:system-ui,-apple-system,sans-serif;color:#eef4ff;' +
    'background:radial-gradient(circle at 30% 20%, rgba(28,52,96,0.72), rgba(7,12,24,0.94)), ' +
    'url("/assets/logh3/bg/bg_strategy_galaxy.jpg") center/cover no-repeat #070c18;';

  const container = h('div', {});
  container.style.cssText =
    'width:100%;max-width:980px;background:rgba(10,18,34,0.84);border:1px solid rgba(120,164,224,0.45);' +
    'border-radius:10px;padding:24px 28px;box-shadow:0 18px 48px rgba(0,0,0,0.6);' +
    'backdrop-filter:blur(6px);display:flex;flex-direction:column;gap:18px;';

  const headerRow = h('div', {});
  headerRow.style.cssText =
    'display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;' +
    'border-bottom:1px solid rgba(120,164,224,0.28);padding-bottom:14px;';

  const titleBlock = h('div', {});
  const mainTitle = h('h1', { style: 'margin:0;font-size:28px;letter-spacing:2px;color:#f5d78e;' }, '銀河英雄傳說 III · REMAKE');
  const subTitle = h(
    'div',
    { style: 'font-size:13px;opacity:0.84;margin-top:4px;' },
    'Galaxy Grand Strategy × Turn-Based Fleet Battle Engine',
  );
  const dataStatus = h('div', { style: 'font-size:12px;color:#8ecae6;margin-top:6px;' });
  titleBlock.append(mainTitle, subTitle, dataStatus);

  const btnBgm = h('button', { type: 'button' });
  btnBgm.style.cssText =
    'padding:7px 14px;border-radius:4px;border:1px solid #6b93c4;background:rgba(24,44,76,0.9);' +
    'color:#eef4ff;cursor:pointer;font-size:13px;font-weight:600;';
  btnBgm.addEventListener('click', () => {
    bgmOn = opts.onToggleBgm();
    render();
  });

  headerRow.append(titleBlock, btnBgm);

  const grid = h('div', {});
  grid.style.cssText = 'display:grid;grid-template-columns:minmax(240px, 310px) 1fr;gap:18px;align-items:start;';

  const factionCol = h('div', { style: 'display:flex;flex-direction:column;gap:10px;' });
  const scenarioCol = h('div', { style: 'display:flex;flex-direction:column;gap:10px;' });
  grid.append(factionCol, scenarioCol);

  const footerRow = h('div', {});
  footerRow.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;' +
    'border-top:1px solid rgba(120,164,224,0.28);padding-top:14px;';

  const leftActions = h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;' });
  const rightActions = h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;' });

  const btnStart = h('button', { type: 'button' }, '▶ 開始戰役');
  btnStart.style.cssText =
    'padding:10px 24px;border-radius:5px;border:1px solid #f5d78e;background:linear-gradient(180deg,#d9a441,#a6721a);' +
    'color:#111;font-weight:800;font-size:15px;cursor:pointer;letter-spacing:1px;';
  btnStart.addEventListener('click', () => opts.onStartCampaign(faction, scenarioId, ironmanMode));

  const btnLoad = h('button', { type: 'button' }, '📂 讀取本機存檔');
  btnLoad.style.cssText =
    `padding:10px 16px;border-radius:5px;border:1px solid #5d82b0;background:rgba(24,42,70,0.92);` +
    `color:#eef4ff;font-weight:600;font-size:13px;cursor:${opts.hasSave ? 'pointer' : 'not-allowed'};` +
    `opacity:${opts.hasSave ? '1' : '0.45'};`;
  btnLoad.disabled = !opts.hasSave;
  btnLoad.addEventListener('click', () => {
    if (opts.hasSave) opts.onLoadSave();
  });

  const btnSkirmish = h('button', { type: 'button' }, '⚔ 單場演練會戰');
  btnSkirmish.style.cssText =
    'padding:10px 16px;border-radius:5px;border:1px solid #5d82b0;background:rgba(24,42,70,0.92);' +
    'color:#eef4ff;font-weight:600;font-size:13px;cursor:pointer;';
  btnSkirmish.addEventListener('click', () => opts.onStartSkirmish(faction));

  leftActions.append(btnStart, btnLoad, btnSkirmish);

  if (!opts.standalone && opts.onBackToBf) {
    const btnBack = h('button', { type: 'button' }, '返回 Battle-Forge');
    btnBack.style.cssText =
      'padding:9px 14px;border-radius:5px;border:1px solid rgba(160,184,216,0.4);background:transparent;' +
      'color:#cbd8ee;font-size:13px;cursor:pointer;';
    btnBack.addEventListener('click', () => opts.onBackToBf?.());
    rightActions.appendChild(btnBack);
  }

  footerRow.append(leftActions, rightActions);
  container.append(headerRow, grid, footerRow);
  shell.appendChild(container);
  root.replaceChildren(shell);

  const render = () => {
    btnBgm.textContent = bgmOn ? '🎵 標題音樂：開' : '🔇 標題音樂：關（點此開啟）';
    dataStatus.textContent = pack
      ? `✓ 本機完整星域包已載入：${pack.regions796.length} 星域 · ${pack.admirals.length} 提督 · ${pack.planets796?.length ?? 0} 行星要塞`
      : '使用內建 Clean-room 基礎資料（若本機有 local/logh3/pack.json 將自動切換）';

    // Faction cards
    factionCol.replaceChildren(h('div', { style: 'font-weight:700;font-size:14px;color:#f5d78e;' }, '1. 選擇指揮陣營'));
    const factions: Array<{
      id: Logh3FactionId;
      paletteId: FactionPaletteId;
      title: string;
      leader: string;
      admiralId: number;
      desc: string;
    }> = [
      {
        id: 0,
        paletteId: 'empire',
        title: '銀河帝國軍',
        leader: '萊因哈特・馮・羅嚴克拉姆',
        admiralId: 0,
        desc: '以精銳艦隊與高機動指揮著稱，自瓦爾哈拉星域進軍全銀河。',
      },
      {
        id: 1,
        paletteId: 'alliance',
        title: '自由行星同盟軍',
        leader: '楊威利',
        admiralId: 52,
        desc: '以靈活戰術與伊謝爾倫防線周旋強敵，守護民主共和體制。',
      },
    ];

    for (const f of factions) {
      const p = getFactionPalette(f.paletteId);
      const selected = faction === f.id;
      const card = h('button', { type: 'button' });
      card.style.cssText =
        `display:flex;align-items:center;gap:12px;text-align:left;padding:12px;border-radius:7px;cursor:pointer;` +
        `border:2px solid ${selected ? '#f5d78e' : p.metal};` +
        `background:${selected ? 'rgba(38,68,116,0.92)' : 'rgba(14,24,44,0.78)'};color:#eef4ff;`;

      const portrait = createAdmiralPortraitBadge(f.admiralId, f.leader, f.id, p, 58);
      const info = h('div', { style: 'display:flex;flex-direction:column;gap:3px;' });
      info.append(
        h('div', { style: `font-weight:800;font-size:15px;color:${selected ? '#f5d78e' : '#ffffff'};` }, f.title),
        h('div', { style: 'font-size:12px;color:#9cc5f8;' }, `代表主帥：${f.leader}`),
        h('div', { style: 'font-size:11px;opacity:0.82;line-height:1.35;' }, f.desc),
      );
      card.append(portrait, info);
      card.addEventListener('click', () => {
        faction = f.id;
        render();
      });
      factionCol.appendChild(card);
    }

    // HOI-style Ironman Mode toggle card
    const ironmanCard = h(
      'label',
      {
        style:
          `display:flex;align-items:flex-start;gap:9px;padding:10px 12px;border-radius:7px;cursor:pointer;margin-top:4px;` +
          `border:1px solid ${ironmanMode ? '#f87171' : 'rgba(130,170,220,0.35)'};` +
          `background:${ironmanMode ? 'rgba(127,29,29,0.38)' : 'rgba(14,24,44,0.72)'};`,
      },
      h('input', {
        type: 'checkbox',
        checked: ironmanMode ? true : undefined,
        style: 'margin-top:3px;cursor:pointer;',
        onChange: (ev: Event) => {
          ironmanMode = (ev.target as HTMLInputElement).checked;
          render();
        },
      }),
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:2px;' },
        h(
          'div',
          { style: `font-weight:800;font-size:13px;color:${ironmanMode ? '#fecaca' : '#f5d78e'};` },
          '🛡 鐵人模式（Ironman）',
        ),
        h(
          'div',
          { style: 'font-size:11px;opacity:0.84;line-height:1.4;' },
          '單一專屬自動存檔槽；每月推進與會戰結束自動覆蓋，禁止手動存檔與戰役中回溯 S/L。',
        ),
      ),
    );
    factionCol.appendChild(ironmanCard);

    // Scenario cards
    scenarioCol.replaceChildren(h('div', { style: 'font-weight:700;font-size:14px;color:#f5d78e;' }, '2. 選擇歷史劇本'));
    for (const preset of LOGH3_NOVEL_SCENARIOS) {
      const imported = pack?.scenarios?.find((sc) => sc.id === preset.id);
      const selected = scenarioId === preset.id;
      const fleetCount = imported?.fleets?.length ?? preset.fleets.length;
      const sourceTag = imported?.fleets?.length ? '史實陣位' : '小說預設';
      const yearMonth = imported ? `${imported.year}/${imported.month}` : `${preset.year}/${preset.month}`;
      const title = imported ? `${imported.name}（${yearMonth}）` : preset.name;

      const card = h('button', { type: 'button' });
      card.style.cssText =
        `display:flex;flex-direction:column;gap:4px;text-align:left;padding:11px 14px;border-radius:7px;cursor:pointer;` +
        `border:2px solid ${selected ? '#f5d78e' : 'rgba(110,148,200,0.38)'};` +
        `background:${selected ? 'rgba(42,72,120,0.9)' : 'rgba(14,24,44,0.74)'};color:#eef4ff;`;

      const topLine = h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' });
      topLine.append(
        h('strong', { style: `font-size:14px;color:${selected ? '#f5d78e' : '#ffffff'};` }, title),
        h(
          'span',
          {
            style:
              'font-size:11px;padding:2px 7px;border-radius:10px;background:rgba(120,175,245,0.2);color:#bfe0ff;',
          },
          `${fleetCount} 支艦隊 · ${sourceTag}`,
        ),
      );
      card.append(
        topLine,
        h('div', { style: 'font-size:12px;opacity:0.86;line-height:1.4;' }, preset.summary),
      );
      card.addEventListener('click', () => {
        scenarioId = preset.id;
        render();
      });
      scenarioCol.appendChild(card);
    }
  };

  render();

  return {
    updatePack(nextPack: Logh3Pack) {
      pack = nextPack;
      render();
    },
  };
}

export interface Logh3EndingOverlayOptions {
  kind: 'campaign' | 'tactical';
  victory: boolean;
  winnerFaction: Logh3FactionId | null;
  viewerFaction: Logh3FactionId;
  headline: string;
  subtitle: string;
  stats: Array<{ label: string; value: string }>;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

/**
 * Create a full-screen translucent victory/defeat modal overlay for either
 * tactical battles or strategic campaign endings.
 */
export function createLogh3EndingOverlay(opts: Logh3EndingOverlayOptions): HTMLElement {
  const palette = getFactionPalette(
    (opts.winnerFaction === 1 ? 'alliance' : 'empire') as FactionPaletteId,
  );
  const backdrop = h('div', { className: 'logh3-ending-overlay' });
  backdrop.style.cssText =
    'position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;' +
    'background:rgba(4,8,18,0.78);backdrop-filter:blur(5px);padding:20px;box-sizing:border-box;';

  const modal = h('div', {});
  modal.style.cssText =
    `width:100%;max-width:540px;background:linear-gradient(180deg, rgba(16,28,52,0.96), rgba(8,14,28,0.98));` +
    `border:2px solid ${opts.victory ? '#f5d78e' : '#e06c75'};border-radius:10px;padding:24px 26px;` +
    `box-shadow:0 20px 60px rgba(0,0,0,0.75);color:#eef4ff;display:flex;flex-direction:column;gap:14px;text-align:center;`;

  const bannerTag = h(
    'div',
    {
      style: `font-size:12px;letter-spacing:2px;font-weight:700;color:${opts.victory ? '#f5d78e' : '#ff8e97'};`,
    },
    opts.kind === 'campaign' ? 'GALACTIC CAMPAIGN FINALE' : 'TACTICAL BATTLE RESULT',
  );

  const portraitFaction: Logh3FactionId = opts.winnerFaction ?? opts.viewerFaction;
  const portraitId = portraitFaction === 0 ? 0 : 52;
  const portraitWrap = h('div', { style: 'display:flex;justify-content:center;margin:2px 0;' });
  portraitWrap.appendChild(
    createAdmiralPortraitBadge(
      portraitId,
      portraitFaction === 0 ? '萊因哈特' : '楊威利',
      portraitFaction,
      palette,
      72,
    ),
  );

  const titleEl = h(
    'h2',
    { style: `margin:0;font-size:24px;color:${opts.victory ? '#ffe599' : '#ffb3ba'};` },
    opts.headline,
  );
  const subEl = h('div', { style: 'font-size:13px;opacity:0.88;line-height:1.45;' }, opts.subtitle);

  const statsGrid = h('div', {});
  statsGrid.style.cssText =
    'display:grid;grid-template-columns:repeat(2, minmax(0, 1fr));gap:8px;margin-top:4px;text-align:left;';
  for (const s of opts.stats) {
    const cell = h('div', {});
    cell.style.cssText =
      'padding:8px 10px;border-radius:5px;background:rgba(255,255,255,0.06);border:1px solid rgba(140,175,225,0.22);';
    cell.append(
      h('div', { style: 'font-size:11px;opacity:0.72;' }, s.label),
      h('div', { style: 'font-size:14px;font-weight:700;color:#ffffff;margin-top:2px;' }, s.value),
    );
    statsGrid.appendChild(cell);
  }

  const actions = h('div', { style: 'display:flex;justify-content:center;gap:12px;margin-top:8px;flex-wrap:wrap;' });
  const btnPrimary = h('button', { type: 'button' }, opts.primaryLabel);
  btnPrimary.style.cssText =
    `padding:10px 22px;border-radius:5px;border:1px solid ${opts.victory ? '#f5d78e' : '#e06c75'};` +
    `background:${opts.victory ? 'linear-gradient(180deg,#d9a441,#a6721a)' : '#9b2c36'};` +
    `color:${opts.victory ? '#111' : '#fff'};font-weight:800;font-size:14px;cursor:pointer;`;
  btnPrimary.addEventListener('click', () => {
    backdrop.remove();
    opts.onPrimary();
  });
  actions.appendChild(btnPrimary);

  if (opts.secondaryLabel && opts.onSecondary) {
    const btnSec = h('button', { type: 'button' }, opts.secondaryLabel);
    btnSec.style.cssText =
      'padding:10px 16px;border-radius:5px;border:1px solid rgba(150,180,220,0.45);' +
      'background:rgba(24,42,70,0.9);color:#eef4ff;font-size:13px;cursor:pointer;';
    btnSec.addEventListener('click', () => {
      backdrop.remove();
      opts.onSecondary?.();
    });
    actions.appendChild(btnSec);
  }

  modal.append(bannerTag, portraitWrap, titleEl, subEl, statsGrid, actions);
  backdrop.appendChild(modal);
  return backdrop;
}
