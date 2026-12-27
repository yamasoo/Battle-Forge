import type { DataPack } from '../../types';
import { BgmPlayer } from '../../audio/bgm';
import { extractAudioPack } from '../../audio/builtinBgm';
import { getFactionPalette, type FactionPaletteId } from '../../render/factionPalette';
import { pickStrategicNodeAt, renderStrategicMap } from '../../render/strategicMapRenderer';
import { stepStrategicFleetMovements, type StrategicEncounter } from '../../strategy/campaign';
import type { RuntimeProfile } from '../../types';
import { h } from '../../ui/dom';
import { Logh3AssetLoader } from '../assets/loader';
import { applyCustomLogh3BgmOverrides, createLogh3BgmPack } from '../audio/logh3Bgm';
import { Logh3SfxPlayer } from '../audio/logh3Sfx';
import { createAdmiralPortraitBadge } from '../assets/portraitBadge';
import type { Logh3FactionId, Logh3Pack } from '../types';
import { runLogh3StrategicAI } from '../campaign/ai';
import {
  commissionNewFleet,
  estimateMonthlyBuildCost,
  getIdleAdmirals,
  GROUP_BUILD_COST,
  reassignFleetCommanders,
  setFactionBuildPlan,
  setFactionTaxRate,
  setStrategicFleetFormation,
  SHIP_KIND_LABELS,
} from '../campaign/domestic';
import {
  commitTacticalBattleToCampaign,
  createTacticalBattleFromEncounter,
  resolveUncontestedRegionEntry,
} from '../campaign/handoff';
import { LOGH3_REGION_COORDS, LOGH3_SPECIAL_REGIONS } from '../campaign/layout';
import { runMonthlyRollover } from '../campaign/monthly';
import {
  createInitialLogh3Campaign,
  type Logh3CampaignState,
} from '../campaign/state';
import { mountLogh3TacticalView } from './tacticalApp';
import {
  createLogh3EndingOverlay,
  mountLogh3IntroSplash,
  mountLogh3TitleScreen,
  type Logh3TitleScreenHandle,
} from './titleAndResultOverlays';
import {
  hasAnyLogh3Save,
  loadLogh3Settings,
  openLogh3OptionsModal,
  openLogh3SaveLoadModal,
  saveIronmanOrAutoSlot,
  saveLogh3Settings,
  type Logh3CutinMode,
} from './settingsAndSaves';

const FORMATION_NAMES = ['圓錐', '紡錘', '半月', 'Ｖ字', 'Ｍ字', 'Ｔ字', '分散', '密集'];

export interface MountLogh3CampaignOptions {
  pack?: Logh3Pack;
  initialFaction?: Logh3FactionId;
  /** Skip the title/scenario selection screen and jump straight to the strategic map. */
  skipTitle?: boolean;
  /** Hide the "Back to Battle-Forge" button (used in standalone LOGH3 Remake builds). */
  standalone?: boolean;
  /** Distinguish Studio preview from player release builds. */
  runtimeProfile?: RuntimeProfile;
  /** The project's own music; without bindings the bundled symphonic MP3s are used. */
  audioSource?: Pick<DataPack, 'assets' | 'presentation'> | null;
}

type SideTabId = 'region' | 'domestic' | 'admirals';

/**
 * Mount the full dual-layer LOGH3 Strategic Map + Domestic Affairs + Admiral Roster +
 * Tactical Battle Handoff UI.
 *
 * Uses Battle-Forge's built-in `symphonic_space` WebAudio BGM and text monogram
 * badges in place of copyrighted portraits/ship sprites.
 */
export function mountLogh3CampaignView(
  root: HTMLElement,
  options: MountLogh3CampaignOptions = {},
): () => void {
  let activePack: Logh3Pack | undefined = options.pack;
  let viewerFaction: Logh3FactionId = options.initialFaction ?? 0;
  let state: Logh3CampaignState = createInitialLogh3Campaign(activePack, 's1_796');
  let selectedRegionId: number | null = viewerFaction === 0 ? 0 : 31;
  let selectedFleetId: string | null =
    state.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
  let pendingEncounters: StrategicEncounter[] = [];
  let activeTab: SideTabId = 'region';
  let selectedAdmiralId: number | null = null;
  let selectedFormationIndex = 1;
  let domesticNotice = '';
  const initialSettings = loadLogh3Settings();
  let cutinMode: Logh3CutinMode = initialSettings.cutinMode;
  let bgmEnabled = initialSettings.bgmEnabled;
  let userMutedBgm = !bgmEnabled;
  let cleanupTactical: (() => void) | null = null;
  let cleanupIntro: (() => void) | null = null;
  let inTitleScreen = !options.skipTitle;
  let titleHandle: Logh3TitleScreenHandle | null = null;
  let endingShown = false;

  const bgm = new BgmPlayer();
  const bgmPack = (() => {
    const base = createLogh3BgmPack();
    const src = options.audioSource;
    if (!src || Object.keys(src.presentation?.bgm ?? {}).length === 0) return base;
    return extractAudioPack(base, src);
  })();
  const assetLoader = new Logh3AssetLoader('');
  const sfx = new Logh3SfxPlayer();
  let customBgmReady = false;
  const setDeployTrackForFaction = (faction: Logh3FactionId) => {
    if (!customBgmReady) return;
    const url =
      faction === 0
        ? '/assets/logh3/audio/bgm_strategy_empire.mp3'
        : '/assets/logh3/audio/bgm_strategy_alliance.mp3';
    const assetId = 'logh3_custom_deploy';
    bgmPack.assets = {
      ...(bgmPack.assets ?? {}),
      [assetId]: { id: assetId, kind: 'bgm', uri: url, mimeType: 'audio/mpeg' },
    };
    bgmPack.presentation = {
      ...(bgmPack.presentation ?? {}),
      bgm: { ...(bgmPack.presentation?.bgm ?? {}), deploy: assetId },
    };
  };
  const currentStrategicBgmContext = (): 'menu' | 'deploy' | 'victory' | 'defeat' =>
    inTitleScreen
      ? 'menu'
      : state.ended
        ? state.winner === viewerFaction
          ? 'victory'
          : 'defeat'
        : 'deploy';
  const activeTrackLabel = (ctxKey: 'menu' | 'deploy' | 'battle' | 'victory' | 'defeat'): string => {
    if (!bgmEnabled) return '靜音';
    const uri = bgm.resolveUri(bgmPack, ctxKey);
    if (!uri) return '交響合成';
    const file = uri.split('/').pop() ?? uri;
    return decodeURIComponent(file);
  };
  const refreshCustomBgm = () => {
    void applyCustomLogh3BgmOverrides(bgmPack, assetLoader, viewerFaction).then((count) => {
      if (count > 0) customBgmReady = true;
      if (count > 0 && bgmEnabled && !cleanupTactical) {
        bgm.setMuted(false);
        bgm.playForContext(bgmPack, currentStrategicBgmContext());
      }
    });
  };
  // Unlock autoplay on the very first user gesture if browser blocked initial page-load audio
  const onFirstGestureUnlock = () => {
    if (!bgmEnabled || cleanupTactical || !customBgmReady) return;
    bgm.setMuted(false);
    bgm.playForContext(bgmPack, currentStrategicBgmContext());
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onFirstGestureUnlock, { once: true });
    window.addEventListener('keydown', onFirstGestureUnlock, { once: true });
  }
  refreshCustomBgm();
  void sfx.preloadCustomSfx(assetLoader);

  const paletteOf = () =>
    getFactionPalette((viewerFaction === 0 ? 'empire' : 'alliance') as FactionPaletteId);

  const mountStrategicShell = () => {
    cleanupTactical?.();
    cleanupTactical = null;

    const shell = h('div', { className: 'logh3-campaign-shell' });
    shell.style.cssText =
      'display:flex;flex-direction:column;width:100vw;height:100vh;overflow:hidden;font-family:system-ui,sans-serif;';

    const topBar = h('div', { className: 'logh3-topbar' });
    topBar.style.cssText =
      'display:flex;align-items:center;gap:10px;padding:8px 14px;border-bottom:2px solid #c9a14a;flex-shrink:0;' +
      'background:linear-gradient(180deg, rgba(14,26,48,0.97), rgba(8,15,30,0.95));flex-wrap:wrap;' +
      'box-shadow:0 4px 16px rgba(0,0,0,0.45);z-index:5;';

    const leaderSlot = h('div', { style: 'display:flex;align-items:center;gap:8px;' });
    const scenarioBadge = h('div', {
      style:
        'display:flex;align-items:center;gap:6px;padding:4px 10px;border-radius:5px;' +
        'border:1px solid rgba(201,161,74,0.45);background:rgba(16,28,52,0.85);font-size:12px;color:#f5d78e;font-weight:700;',
    });
    const statusBox = h('div', { style: 'display:flex;flex-direction:column;gap:3px;min-width:210px;' });
    const statusSpan = h('span', { style: 'font-size:12.5px;font-weight:600;color:#eef4ff;' });
    const controlBarWrap = h('div', {
      style: 'display:flex;align-items:center;gap:6px;font-size:11px;color:#b8cde6;',
    });
    statusBox.append(statusSpan, controlBarWrap);

    const btnNextMonth = h('button', { type: 'button' }, '▶ 推進一個月');
    const btnEnterBattle = h('button', { type: 'button' }, '⚔ 進入會戰！');
    const btnSkirmish = h('button', { type: 'button' }, '演練會戰');
    const btnSwitchFaction = h('button', { type: 'button' }, '切換陣營');
    const btnOptions = h('button', { type: 'button' }, '⚙ 選項');
    const btnSaveLoad = h('button', { type: 'button' }, '💾 存／讀檔');
    const btnTitle = h('button', { type: 'button' }, '標題頁');
    const btnBack = h('button', { type: 'button' }, '返回 BF');
    if (options.standalone || options.runtimeProfile === 'player_release') {
      btnBack.style.display = 'none';
    }

    const actionGroup = h('div', { style: 'display:flex;align-items:center;gap:6px;margin-left:auto;flex-wrap:wrap;' });
    // Hide sandbox/debug buttons (演練會戰 / 切換陣營) during historical campaigns
    btnSkirmish.style.display = 'none';
    btnSwitchFaction.style.display = 'none';
    actionGroup.append(
      btnNextMonth,
      btnEnterBattle,
      btnSaveLoad,
      btnOptions,
      btnTitle,
      btnBack,
    );

    topBar.append(leaderSlot, scenarioBadge, statusBox, actionGroup);

    const bodyRow = h('div', {});
    bodyRow.style.cssText = 'display:flex;flex:1;min-height:0;position:relative;';

    const canvasWrap = h('div', {});
    canvasWrap.style.cssText = 'flex:1;position:relative;min-width:0;min-height:0;';

    const canvas = h('canvas', {}) as HTMLCanvasElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:pointer;';
    canvasWrap.appendChild(canvas);

    const sidePanel = h('aside', {});
    sidePanel.style.cssText =
      'width:clamp(280px, 28vw, 360px);flex:0 0 auto;box-sizing:border-box;' +
      'display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-left:2px solid #557eaa;overflow-y:auto;font-size:13px;';

    const tabBar = h('div', { style: 'flex:0 0 auto;display:flex;gap:6px;' });
    const tabContent = h('div', { style: 'flex:0 0 auto;display:flex;flex-direction:column;gap:8px;' });
    const logBox = h('div', {});
    logBox.style.cssText =
      'flex:1 0 110px;margin-top:auto;min-height:110px;max-height:180px;overflow-y:auto;border-top:1px solid rgba(255,255,255,0.2);padding-top:6px;';

    sidePanel.append(tabBar, tabContent, logBox);
    bodyRow.append(canvasWrap, sidePanel);
    shell.append(topBar, bodyRow);
    root.replaceChildren(shell);

    const styleBtn = (btn: HTMLButtonElement, highlight = false) => {
      const p = paletteOf();
      btn.style.cssText = highlight
        ? 'padding:5px 11px;border:1px solid #f5d78e;border-radius:4px;cursor:pointer;font-size:12px;' +
          'background:linear-gradient(180deg,#d9a441,#a6721a);color:#111;font-weight:800;'
        : `padding:5px 10px;border:1px solid ${p.metal};border-radius:4px;cursor:pointer;font-size:12px;` +
          `background:rgba(20,36,64,0.88);color:#eef4ff;font-weight:500;`;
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
      renderStrategicMap(ctx, state.graph, w, hPx, {
        palette: paletteOf(),
        viewerFaction,
        selectedRegionId,
        selectedFleetId,
        nodeCoords: LOGH3_REGION_COORDS,
        specialNodes: LOGH3_SPECIAL_REGIONS,
        fleets: state.fleets,
        backgroundImage: assetLoader.getStrategyBackground(),
        getNodeSprite: (node) =>
          assetLoader.getSiteSprite(
            node.special === 'fortress',
            (node.owner === 0 || node.owner === 1 ? node.owner : 2),
            node.name,
          ),
        getFleetSprite: (fl) =>
          assetLoader.getShipSprite(fl.faction === 0 ? 0 : 1, 'B'),
      });
    };
    assetLoader.setOnAssetLoaded(draw);

    const updateScenarioBadge = () => {
      scenarioBadge.replaceChildren(
        h('span', {}, state.scenarioName),
        ...(state.ironman
          ? [
              h(
                'span',
                {
                  style:
                    'font-size:10.5px;padding:1px 6px;border-radius:999px;' +
                    'border:1px solid #f87171;background:rgba(127,29,29,0.55);color:#fecaca;',
                },
                '🛡 鐵人',
              ),
            ]
          : []),
      );
    };

    const renderRegionTab = () => {
      const reg = selectedRegionId !== null ? state.regions[selectedRegionId] : null;
      if (!reg) {
        tabContent.appendChild(h('div', {}, '點選星圖上任意星域檢視情報。'));
      } else {
        const ownerName = reg.owner === 0 ? '帝國領' : reg.owner === 1 ? '同盟領' : '中立星域';
        const shipsSum = reg.ships[viewerFaction].reduce((a, b) => a + b, 0);
        tabContent.append(
          h('div', { style: 'font-weight:700;font-size:14px;' }, `#${reg.index} ${reg.name}（${ownerName}）`),
          h('div', {}, `經濟力：${reg.economy.toLocaleString()} ｜ 成長率：${(reg.growthPerMille / 10).toFixed(1)}%`),
          h('div', {}, `防衛力：${reg.defence.toLocaleString()} ｜ 動亂度：${reg.unrest} ｜ 待命艦：${shipsSum.toLocaleString()}`),
        );

        // Planets / Fortresses inside this region
        const regionPlanets = state.planets.filter((pl) => pl.regionId === reg.index);
        if (regionPlanets.length > 0) {
          tabContent.appendChild(
            h('div', { style: 'font-weight:700;margin-top:4px;color:#f5d78e;' }, `星域內行星／要塞（${regionPlanets.length}）`),
          );
          for (const pl of regionPlanets) {
            const tag = pl.isFortress ? '◆要塞' : '●行星';
            const plOwner = pl.owner === 0 ? '帝' : pl.owner === 1 ? '同' : '中';
            const iconPath = pl.isFortress
              ? pl.name.includes('禿鷹')
                ? '/assets/logh3/battle/fortress_geiersburg.png'
                : '/assets/logh3/battle/fortress_iserlohn.png'
              : pl.owner === 0
                ? '/assets/logh3/battle/planet_empire.png'
                : pl.owner === 1
                  ? '/assets/logh3/battle/planet_alliance.png'
                  : '/assets/logh3/battle/planet_neutral.png';
            const iconImg = h('img', { src: iconPath, alt: pl.name }) as HTMLImageElement;
            iconImg.style.cssText = 'width:28px;height:28px;object-fit:contain;flex:0 0 28px;';
            iconImg.onerror = () => {
              iconImg.style.display = 'none';
            };
            const defPct = pl.maxDefence > 0 ? Math.min(100, Math.round((pl.defence / pl.maxDefence) * 100)) : 0;
            const bar = h(
              'div',
              { style: 'height:4px;background:rgba(255,255,255,0.14);border-radius:2px;overflow:hidden;margin-top:3px;' },
              h('div', { style: `height:100%;width:${defPct}%;background:${pl.isFortress ? '#ff9f68' : '#64dfdf'};` }),
            );
            tabContent.appendChild(
              h(
                'div',
                {
                  style:
                    'display:flex;align-items:center;gap:8px;font-size:12px;padding:6px 8px;' +
                    'border:1px solid rgba(130,170,220,0.28);border-radius:5px;background:rgba(10,18,34,0.68);',
                },
                iconImg,
                h(
                  'div',
                  { style: 'flex:1;min-width:0;' },
                  h('div', { style: 'font-weight:700;' }, `${tag} [${plOwner}] ${pl.name}`),
                  h(
                    'div',
                    { style: 'font-size:11px;opacity:0.84;' },
                    `經 ${pl.economy.toLocaleString()}｜防 ${pl.defence}/${pl.maxDefence} (+${pl.recoveryRate}%)｜彈 ${pl.missiles.toLocaleString()}`,
                  ),
                  bar,
                ),
              ),
            );
          }
        }
      }

      // Friendly fleets list
      tabContent.appendChild(h('div', { style: 'font-weight:700;margin-top:6px;' }, '我方艦隊（選取後點星圖出擊）'));
      const myFleets = state.fleets.filter((f) => f.alive && f.faction === viewerFaction);
      const pal = paletteOf();
      for (const fl of myFleets) {
        const totalShips = fl.shipsByKind.reduce((a, b) => a + b, 0);
        const here = state.regions[fl.regionId]?.name ?? `#${fl.regionId}`;
        const dest =
          fl.destinationRegionId !== null
            ? ` → ${state.regions[fl.destinationRegionId]?.name ?? `#${fl.destinationRegionId}`}`
            : '（待命）';
        const adm = state.admirals.find((a) => a.id === fl.admiralId);
        const miniPortrait = createAdmiralPortraitBadge(
          fl.admiralId,
          adm?.name ?? '提督',
          viewerFaction,
          pal,
          26,
        );
        const rowBtn = h(
          'button',
          { type: 'button' },
          h(
            'div',
            { style: 'display:flex;align-items:center;gap:6px;' },
            miniPortrait,
            h('span', {}, `${fl.name} [${adm?.name ?? '提督'}] · ${here}${dest} (${totalShips.toLocaleString()})`),
          ),
        ) as HTMLButtonElement;
        styleBtn(rowBtn, fl.id === selectedFleetId);
        rowBtn.style.width = '100%';
        rowBtn.style.textAlign = 'left';
        rowBtn.addEventListener('click', () => {
          selectedFleetId = fl.id;
          selectedRegionId = fl.regionId;
          refreshHud();
          draw();
        });
        tabContent.appendChild(rowBtn);
      }

      // Selected fleet command card: change formation + swap commander / adjutant
      const selFleet = myFleets.find((f) => f.id === selectedFleetId);
      if (selFleet) {
        const p = paletteOf();
        const idleAdms = getIdleAdmirals(state, viewerFaction);
        const curAdm = state.admirals.find((a) => a.id === selFleet.admiralId);
        const curAdj = selFleet.adjutantId !== null ? state.admirals.find((a) => a.id === selFleet.adjutantId) : null;
        const pool = [
          ...(curAdm ? [curAdm] : []),
          ...(curAdj ? [curAdj] : []),
          ...idleAdms,
        ];

        const fmSel = h('select', {}) as HTMLSelectElement;
        fmSel.style.cssText = `padding:3px 6px;border:1px solid ${p.metal};background:${p.surfaceDark};color:${p.ink};font-size:12px;width:100%;`;
        FORMATION_NAMES.forEach((name, idx) => {
          const opt = h('option', { value: String(idx) }, `陣形：${name}`) as HTMLOptionElement;
          if (idx === selFleet.formationIndex) opt.selected = true;
          fmSel.appendChild(opt);
        });
        fmSel.addEventListener('change', () => {
          setStrategicFleetFormation(state, selFleet.id, Number(fmSel.value));
          refreshHud();
        });

        const admSel = h('select', {}) as HTMLSelectElement;
        admSel.style.cssText = `padding:3px 6px;border:1px solid ${p.metal};background:${p.surfaceDark};color:${p.ink};font-size:12px;width:100%;`;
        for (const a of pool) {
          const opt = h('option', { value: String(a.id) }, `司令：${a.name} (統${a.stats.leadership} 運${a.stats.operation})`) as HTMLOptionElement;
          if (a.id === selFleet.admiralId) opt.selected = true;
          admSel.appendChild(opt);
        }

        const adjSel = h('select', {}) as HTMLSelectElement;
        adjSel.style.cssText = `padding:3px 6px;border:1px solid ${p.metal};background:${p.surfaceDark};color:${p.ink};font-size:12px;width:100%;`;
        adjSel.appendChild(h('option', { value: '' }, '副官：（無）'));
        for (const a of pool) {
          const opt = h('option', { value: String(a.id) }, `副官：${a.name} (運${a.stats.operation} 防${a.stats.defense})`) as HTMLOptionElement;
          if (a.id === selFleet.adjutantId) opt.selected = true;
          adjSel.appendChild(opt);
        }

        const btnApplyCmd = h('button', { type: 'button' }, '套用人事異動') as HTMLButtonElement;
        styleBtn(btnApplyCmd, true);
        btnApplyCmd.addEventListener('click', () => {
          const nextAdmId = Number(admSel.value);
          const nextAdjId = adjSel.value === '' ? null : Number(adjSel.value);
          const res = reassignFleetCommanders(state, selFleet.id, nextAdmId, nextAdjId);
          domesticNotice = res.ok ? `✓ ${selFleet.name} 已更新司令／副官` : `⚠ ${res.error}`;
          refreshHud();
        });

        tabContent.appendChild(
          h(
            'div',
            { style: 'margin-top:6px;padding:7px;border:1px solid rgba(255,255,255,0.22);border-radius:3px;display:flex;flex-direction:column;gap:5px;' },
            h('div', { style: 'font-weight:700;font-size:12px;' }, `艦隊人事與陣形（${selFleet.name}）`),
            fmSel,
            admSel,
            adjSel,
            btnApplyCmd,
            domesticNotice ? h('div', { style: 'font-size:11px;color:#ffd166;' }, domesticNotice) : h('span', {}),
          ),
        );
      }
    };

    const renderDomesticTab = () => {
      const plan = state.buildPlans[viewerFaction];
      const estCost = estimateMonthlyBuildCost(plan);
      const taxPct = state.taxRatePct[viewerFaction];

      tabContent.append(
        h('div', { style: 'font-weight:700;font-size:14px;' }, '內政預算與徵稅計劃'),
        h('div', {}, `現有軍費：${state.treasury[viewerFaction].toLocaleString()} ｜ 上月稅收：+${state.lastTaxTotal[viewerFaction].toLocaleString()}`),
      );

      // Tax slider
      const taxLabel = h('div', { style: 'font-size:12px;' }, `徵稅率：${taxPct}%（>45% 增動亂，<30% 降動亂）`);
      const taxSlider = h('input', {
        type: 'range',
        min: '10',
        max: '80',
        value: String(taxPct),
      }) as HTMLInputElement;
      taxSlider.style.width = '100%';
      taxSlider.addEventListener('input', () => {
        setFactionTaxRate(state, viewerFaction, Number(taxSlider.value));
        refreshHud();
      });
      tabContent.append(taxLabel, taxSlider);

      // Monthly ship build plan
      tabContent.append(
        h('div', { style: 'font-weight:700;margin-top:6px;' }, `次月船艦建造計劃（預估花費：${estCost.toLocaleString()}）`),
      );
      for (const item of SHIP_KIND_LABELS) {
        const cur = plan[item.kind] ?? 0;
        const btnDec = h('button', { type: 'button' }, '−') as HTMLButtonElement;
        const btnInc = h('button', { type: 'button' }, '+') as HTMLButtonElement;
        styleBtn(btnDec);
        styleBtn(btnInc);
        btnDec.addEventListener('click', () => {
          setFactionBuildPlan(state, viewerFaction, item.kind, cur - 1);
          refreshHud();
        });
        btnInc.addEventListener('click', () => {
          setFactionBuildPlan(state, viewerFaction, item.kind, cur + 1);
          refreshHud();
        });
        const sidePrefix = viewerFaction === 0 ? 'emp' : 'all';
        const shipIcon = h('img', {
          src: `/assets/logh3/ships/ship_${sidePrefix}_${item.code}.png`,
          alt: item.name,
        }) as HTMLImageElement;
        shipIcon.style.cssText = 'width:24px;height:24px;object-fit:contain;flex:0 0 24px;';
        shipIcon.onerror = () => {
          shipIcon.style.display = 'none';
        };
        const row = h(
          'div',
          {
            style:
              'display:flex;align-items:center;justify-content:space-between;font-size:12px;' +
              'padding:5px 7px;border-radius:4px;background:rgba(10,18,34,0.62);border:1px solid rgba(130,170,220,0.2);',
          },
          h(
            'span',
            { style: 'display:flex;align-items:center;gap:6px;' },
            shipIcon,
            h('span', {}, `[${item.code}] ${item.name} (${GROUP_BUILD_COST[item.kind]}/組)`),
          ),
          h('span', { style: 'display:flex;align-items:center;gap:6px;' }, btnDec, h('strong', {}, `${cur} 組`), btnInc),
        );
        tabContent.appendChild(row);
      }
    };

    const renderAdmiralsTab = () => {
      const p = paletteOf();
      const idle = getIdleAdmirals(state, viewerFaction);
      if (selectedAdmiralId === null && idle.length > 0) {
        selectedAdmiralId = idle[0].id;
      }

      tabContent.append(
        h('div', { style: 'font-weight:700;font-size:14px;' }, `我方待命提督（${idle.length} 位）`),
      );

      // Formation picker + commission button
      const fmSel = h('select', {}) as HTMLSelectElement;
      fmSel.style.cssText = `padding:4px 6px;border:1px solid ${p.metal};background:${p.surfaceDark};color:${p.ink};font-size:12px;`;
      FORMATION_NAMES.forEach((name, idx) => {
        const opt = h('option', { value: String(idx) }, `陣形：${name}`) as HTMLOptionElement;
        if (idx === selectedFormationIndex) opt.selected = true;
        fmSel.appendChild(opt);
      });
      fmSel.addEventListener('change', () => {
        selectedFormationIndex = Number(fmSel.value);
      });

      const btnCommission = h('button', { type: 'button' }, '於首都編成新艦隊') as HTMLButtonElement;
      styleBtn(btnCommission, true);
      btnCommission.addEventListener('click', () => {
        if (selectedAdmiralId === null) return;
        const res = commissionNewFleet(state, {
          faction: viewerFaction,
          admiralId: selectedAdmiralId,
          formationIndex: selectedFormationIndex,
          pack: activePack,
        });
        domesticNotice = res.error ? `⚠ ${res.error}` : `✓ 已編成 ${res.fleet?.name}`;
        if (res.fleet) {
          selectedFleetId = res.fleet.id;
          selectedAdmiralId = null;
        }
        refreshHud();
        draw();
      });

      tabContent.append(
        h('div', { style: 'display:flex;gap:6px;align-items:center;' }, fmSel, btnCommission),
      );
      if (domesticNotice) {
        tabContent.appendChild(h('div', { style: 'font-size:12px;color:#ffd166;' }, domesticNotice));
      }

      // Selected admiral detail card with portrait image (fallback to monogram badge)
      const curAdm = idle.find((a) => a.id === selectedAdmiralId) ?? idle[0];
      if (curAdm) {
        const s = curAdm.stats;
        const badge = createAdmiralPortraitBadge(curAdm.id, curAdm.name, viewerFaction, p, 58);
        tabContent.appendChild(
          h(
            'div',
            { style: 'padding:6px;border:1px solid rgba(255,255,255,0.22);border-radius:3px;' },
            h(
              'div',
              { style: 'display:flex;gap:8px;align-items:center;' },
              badge,
              h(
                'div',
                {},
                h('strong', {}, curAdm.name),
                curAdm.flagship ? h('div', { style: 'font-size:11px;opacity:0.85;' }, `旗艦：${curAdm.flagship}`) : h('span', {}),
                h('div', { style: 'font-size:11px;' }, `統率 ${s.leadership} · 運用 ${s.operation} · 光線 ${s.beam} · 防禦 ${s.defense} · 占領 ${s.occupation}`),
              ),
            ),
            curAdm.bio
              ? h('div', { style: 'font-size:11px;opacity:0.85;margin-top:5px;line-height:1.35;' }, curAdm.bio.slice(0, 140))
              : h('span', {}),
          ),
        );
      }

      // Scrollable idle admiral list
      const listWrap = h('div', { style: 'display:flex;flex-direction:column;gap:3px;max-height:190px;overflow-y:auto;' });
      for (const a of idle.slice(0, 30)) {
        const thumb = createAdmiralPortraitBadge(a.id, a.name, viewerFaction, p, 24);
        const b = h(
          'button',
          { type: 'button' },
          h(
            'div',
            { style: 'display:flex;align-items:center;gap:6px;' },
            thumb,
            h('span', {}, `${a.name}（統${a.stats.leadership} 運${a.stats.operation} 攻${a.stats.beam}）`),
          ),
        ) as HTMLButtonElement;
        styleBtn(b, a.id === selectedAdmiralId);
        b.style.textAlign = 'left';
        b.addEventListener('click', () => {
          selectedAdmiralId = a.id;
          refreshHud();
        });
        listWrap.appendChild(b);
      }
      tabContent.appendChild(listWrap);
    };

    const refreshHud = () => {
      const p = paletteOf();
      shell.style.background = '#070c18';
      shell.style.color = '#eef4ff';
      sidePanel.style.background = 'linear-gradient(180deg, rgba(14,24,44,0.96), rgba(8,14,28,0.98))';
      sidePanel.style.borderLeftColor = '#557eaa';

      updateScenarioBadge();
      for (const b of [btnNextMonth, btnEnterBattle, btnSaveLoad, btnOptions, btnTitle, btnBack]) {
        styleBtn(b as HTMLButtonElement, b === btnNextMonth || (b === btnEnterBattle && pendingEncounters.length > 0));
      }
      if (options.standalone || options.runtimeProfile === 'player_release') {
        btnBack.style.display = 'none';
      }
      btnSaveLoad.textContent = state.ironman ? '🛡 鐵人存檔' : '💾 存／讀檔';

      // Commander badge in top bridge bar
      const leaderId = viewerFaction === 0 ? 0 : 52;
      const leaderName = viewerFaction === 0 ? '萊因哈特' : '楊威利';
      const factionLabel = viewerFaction === 0 ? '銀河帝國軍' : '自由行星同盟軍';
      leaderSlot.replaceChildren(
        createAdmiralPortraitBadge(leaderId, leaderName, viewerFaction, p, 36),
        h(
          'div',
          { style: 'display:flex;flex-direction:column;line-height:1.2;' },
          h('strong', { style: 'font-size:13px;color:#f5d78e;letter-spacing:0.5px;' }, '銀英 III · REMAKE'),
          h('span', { style: 'font-size:11px;color:#9cc5f8;' }, factionLabel),
        ),
      );

      // Galaxy territory control progress bar
      const totalReg = Math.max(1, state.regions.length);
      const empReg = state.regions.filter((r) => r.owner === 0).length;
      const allReg = state.regions.filter((r) => r.owner === 1).length;
      const empPct = Math.round((empReg / totalReg) * 100);
      const allPct = Math.round((allReg / totalReg) * 100);
      controlBarWrap.replaceChildren(
        h('span', { style: 'color:#6bb8ff;font-weight:700;' }, `帝 ${empReg}`),
        h(
          'div',
          {
            style:
              'flex:1;height:7px;background:rgba(150,166,186,0.3);border-radius:4px;overflow:hidden;display:flex;min-width:110px;',
          },
          h('div', { style: `width:${empPct}%;background:linear-gradient(90deg,#2d7dd2,#5eb8ff);` }),
          h('div', { style: `margin-left:auto;width:${allPct}%;background:linear-gradient(90deg,#ff9f68,#e85d3f);` }),
        ),
        h('span', { style: 'color:#ff9472;font-weight:700;' }, `同 ${allReg}`),
      );

      btnEnterBattle.style.display = pendingEncounters.length > 0 ? 'inline-block' : 'none';
      if (pendingEncounters.length > 0) {
        const nextRegName = state.regions[pendingEncounters[0].regionId]?.name ?? `星域 ${pendingEncounters[0].regionId}`;
        btnEnterBattle.textContent =
          pendingEncounters.length > 1
            ? `⚔ 進入會戰：${nextRegName}（共 ${pendingEncounters.length} 場）`
            : `⚔ 進入會戰：${nextRegName}`;
      }
      const winText = state.ended ? ` ｜ 勝負：${state.winner === 0 ? '帝國勝' : '同盟勝'}` : '';
      statusSpan.textContent = `宇宙曆 ${state.year}/${state.month} ｜ 軍費 ${state.treasury[viewerFaction].toLocaleString()}${winText}`;

      // Tabs
      tabBar.replaceChildren();
      const tabs: { id: SideTabId; label: string }[] = [
        { id: 'region', label: '星域／行星' },
        { id: 'domestic', label: '內政／造艦' },
        { id: 'admirals', label: '提督／編成' },
      ];
      for (const t of tabs) {
        const tb = h('button', { type: 'button' }, t.label) as HTMLButtonElement;
        styleBtn(tb, activeTab === t.id);
        tb.style.flex = '1';
        tb.addEventListener('click', () => {
          activeTab = t.id;
          domesticNotice = '';
          refreshHud();
        });
        tabBar.appendChild(tb);
      }

      tabContent.replaceChildren();
      if (activeTab === 'region') renderRegionTab();
      else if (activeTab === 'domestic') renderDomesticTab();
      else renderAdmiralsTab();

      // Event log
      logBox.replaceChildren(h('div', { style: 'font-weight:700;margin-bottom:4px;' }, '戰略大事記'));
      const recent = state.events.slice(-10).reverse();
      if (recent.length === 0) {
        logBox.appendChild(h('div', { style: 'opacity:0.75;font-size:12px;' }, `${state.scenarioName} 開局。可切換分頁調整內政、編成新艦隊或調動出擊。`));
      } else {
        for (const ev of recent) {
          logBox.appendChild(
            h('div', { style: 'font-size:12px;margin-bottom:2px;opacity:0.92;' }, `[${ev.year}/${ev.month}] ${ev.detail}`),
          );
        }
      }
    };

    const launchTacticalForEncounter = (enc: StrategicEncounter) => {
      const regionName = state.regions[enc.regionId]?.name ?? `星域 ${enc.regionId}`;
      const battleEngine = createTacticalBattleFromEncounter(
        state,
        enc,
        activePack,
        state.year * 100 + state.month * 10 + enc.regionId,
      );
      window.removeEventListener('resize', draw);
      bgm.stop();
      cleanupTactical = mountLogh3TacticalView(root, {
        pack: activePack,
        initialFaction: viewerFaction,
        engine: battleEngine,
        initialBgmEnabled: bgmEnabled,
        bgmPack,
        initialCutinMode: cutinMode,
        ironman: state.ironman,
        onSettingsChange: (next) => {
          cutinMode = next.cutinMode;
          bgmEnabled = next.bgmEnabled;
          userMutedBgm = !bgmEnabled;
        },
        title: `${regionName}星域會戰（${state.year}/${state.month}）`,
        onExit: (finishedEngine) => {
          commitTacticalBattleToCampaign(state, enc.regionId, finishedEngine);
          pendingEncounters = pendingEncounters.filter((e) => e.regionId !== enc.regionId);
          saveIronmanOrAutoSlot(state, viewerFaction);
          if (bgmEnabled) bgm.playForContext(bgmPack, 'deploy');
          mountStrategicShell();
        },
      });
    };

    btnNextMonth.addEventListener('click', () => {
      if (state.ended) return;
      sfx.play('ui_confirm');
      const aiFaction: Logh3FactionId = viewerFaction === 0 ? 1 : 0;
      runLogh3StrategicAI(state, aiFaction, activePack?.advanceRoutes);
      const encounters = stepStrategicFleetMovements(state.graph, state.fleets);
      runMonthlyRollover(state, activePack?.growthTable);

      pendingEncounters = encounters.filter((e) => e.factions.length >= 2);
      for (const enc of encounters) {
        if (enc.factions.length === 1) {
          const captor = enc.factions[0] as Logh3FactionId;
          const res = resolveUncontestedRegionEntry(state, enc.regionId, captor);
          if (res.needsBattle && !pendingEncounters.some((p) => p.regionId === enc.regionId)) {
            pendingEncounters.push(enc);
          }
        }
      }
      saveIronmanOrAutoSlot(state, viewerFaction);
      if (state.ended && bgmEnabled) {
        bgm.playForContext(bgmPack, state.winner === viewerFaction ? 'victory' : 'defeat');
      }
      refreshHud();
      draw();
      if (state.ended && !endingShown) {
        endingShown = true;
        showCampaignEnding();
      }
    });

    btnEnterBattle.addEventListener('click', () => {
      if (pendingEncounters.length > 0) launchTacticalForEncounter(pendingEncounters[0]);
    });

    btnSkirmish.addEventListener('click', () => {
      window.removeEventListener('resize', draw);
      bgm.stop();
      cleanupTactical = mountLogh3TacticalView(root, {
        pack: activePack,
        initialFaction: viewerFaction,
        initialBgmEnabled: bgmEnabled,
        bgmPack,
        initialCutinMode: cutinMode,
        onSettingsChange: (next) => {
          cutinMode = next.cutinMode;
          bgmEnabled = next.bgmEnabled;
          userMutedBgm = !bgmEnabled;
        },
        title: 'LOGH3 單場演練會戰',
        onExit: () => {
          if (bgmEnabled) bgm.playForContext(bgmPack, 'deploy');
          mountStrategicShell();
        },
      });
    });

    btnSwitchFaction.addEventListener('click', () => {
      viewerFaction = viewerFaction === 0 ? 1 : 0;
      selectedFleetId = state.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
      selectedAdmiralId = null;
      refreshCustomBgm();
      refreshHud();
      draw();
    });

    btnOptions.addEventListener('click', () => {
      const ctxNow = state.ended ? (state.winner === viewerFaction ? 'victory' : 'defeat') : 'deploy';
      const trackTag = customBgmReady && bgmEnabled ? `(${activeTrackLabel(ctxNow).replace(/\.mp3$/i, '')})` : '';
      openLogh3OptionsModal({
        settings: { cutinMode, bgmEnabled },
        activeTrackLabel: trackTag,
        ironman: state.ironman,
        onChange: (next) => {
          cutinMode = next.cutinMode;
          if (next.bgmEnabled !== bgmEnabled) {
            bgmEnabled = next.bgmEnabled;
            userMutedBgm = !bgmEnabled;
            if (bgmEnabled) {
              bgm.setMuted(false);
              const ctxKey = state.ended ? (state.winner === viewerFaction ? 'victory' : 'defeat') : 'deploy';
              bgm.playForContext(bgmPack, ctxKey);
            } else {
              bgm.stop();
            }
          }
          saveLogh3Settings(next);
          refreshHud();
        },
      });
    });

    btnTitle.addEventListener('click', () => {
      window.removeEventListener('resize', draw);
      mountTitle();
    });

    btnSaveLoad.addEventListener('click', () => {
      openLogh3SaveLoadModal({
        mode: 'both',
        currentState: state,
        currentFaction: viewerFaction,
        onSaved: (entry) => {
          state.events.push({
            year: state.year,
            month: state.month,
            kind: 'monthly',
            detail: `已保存進度：${entry.label}`,
          });
          refreshHud();
        },
        onLoaded: (loadedState, loadedFaction, entry) => {
          state = loadedState;
          viewerFaction = loadedFaction;
          pendingEncounters = [];
          endingShown = false;
          selectedRegionId = viewerFaction === 0 ? 0 : 31;
          selectedFleetId = state.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
          selectedAdmiralId = null;
          setDeployTrackForFaction(viewerFaction);
          if (bgmEnabled && customBgmReady) bgm.playForContext(bgmPack, 'deploy');
          state.events.push({
            year: state.year,
            month: state.month,
            kind: 'monthly',
            detail: `已讀取存檔：${entry.label}`,
          });
          refreshHud();
          draw();
        },
      });
    });

    btnBack.addEventListener('click', () => {
      bgm.stop();
      const url = new URL(window.location.href);
      url.searchParams.delete('mode');
      window.location.href = url.toString();
    });

    canvas.addEventListener('click', (ev) => {
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const hitId = pickStrategicNodeAt(
        state.graph,
        sx,
        sy,
        canvas.width,
        canvas.height,
        LOGH3_REGION_COORDS,
      );
      if (hitId === null) return;
      selectedRegionId = hitId;

      const selectedFleet = state.fleets.find(
        (f) => f.id === selectedFleetId && f.alive && f.faction === viewerFaction,
      );
      if (selectedFleet && selectedFleet.regionId !== hitId) {
        selectedFleet.destinationRegionId = hitId;
      }
      refreshHud();
      draw();
    });

    window.addEventListener('resize', draw);
    refreshHud();
    draw();
    if (state.ended && !endingShown) {
      endingShown = true;
      showCampaignEnding();
    }
  };

  const showCampaignEnding = () => {
    const victory = state.winner === viewerFaction;
    const empRegions = state.regions.filter((r) => r.owner === 0).length;
    const allRegions = state.regions.filter((r) => r.owner === 1).length;
    const aliveEmpFleets = state.fleets.filter((f) => f.alive && f.faction === 0).length;
    const aliveAllFleets = state.fleets.filter((f) => f.alive && f.faction === 1).length;
    const overlay = createLogh3EndingOverlay({
      kind: 'campaign',
      victory,
      winnerFaction: state.winner ?? null,
      viewerFaction,
      headline: state.winner === 0 ? '★ 銀河統一・帝國勝利' : '★ 民主凱歌・同盟勝利',
      subtitle: `${state.scenarioName} 於宇宙曆 ${state.year} 年 ${state.month} 月落下帷幕。`,
      stats: [
        { label: '帝國支配星域', value: `${empRegions} / ${state.regions.length}` },
        { label: '同盟支配星域', value: `${allRegions} / ${state.regions.length}` },
        { label: '帝國存續艦隊', value: `${aliveEmpFleets} 支` },
        { label: '同盟存續艦隊', value: `${aliveAllFleets} 支` },
      ],
      primaryLabel: '返回標題畫面',
      onPrimary: () => mountTitle(),
      secondaryLabel: '留在此星圖檢視',
      onSecondary: () => {},
    });
    root.appendChild(overlay);
  };

  const mountTitle = () => {
    cleanupTactical?.();
    cleanupTactical = null;
    inTitleScreen = true;
    endingShown = false;
    if (bgmEnabled) bgm.playForContext(bgmPack, 'menu');
    const hasSave = hasAnyLogh3Save();
    titleHandle = mountLogh3TitleScreen(root, {
      pack: activePack,
      initialFaction: viewerFaction,
      initialScenarioId: state.scenarioId,
      hasSave,
      bgmEnabled,
      standalone: options.standalone,
      onToggleBgm: () => {
        bgmEnabled = !bgmEnabled;
        userMutedBgm = !bgmEnabled;
        saveLogh3Settings({ cutinMode, bgmEnabled });
        if (bgmEnabled) {
          bgm.setMuted(false);
          bgm.playForContext(bgmPack, 'menu');
        } else {
          bgm.stop();
        }
        return bgmEnabled;
      },
      onStartCampaign: (chosenFaction, chosenScenarioId, ironman) => {
        sfx.play('ui_confirm');
        inTitleScreen = false;
        titleHandle = null;
        viewerFaction = chosenFaction;
        state = createInitialLogh3Campaign(activePack, chosenScenarioId);
        state.ironman = ironman;
        if (ironman) {
          saveIronmanOrAutoSlot(state, viewerFaction);
        }
        selectedRegionId = viewerFaction === 0 ? 0 : 31;
        selectedFleetId = state.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
        selectedAdmiralId = null;
        pendingEncounters = [];
        endingShown = false;
        if (!userMutedBgm) {
          bgmEnabled = true;
          bgm.setMuted(false);
        }
        setDeployTrackForFaction(viewerFaction);
        if (bgmEnabled && customBgmReady) {
          bgm.playForContext(bgmPack, 'deploy');
        } else {
          refreshCustomBgm();
        }
        mountStrategicShell();
      },
      onLoadSave: () => {
        openLogh3SaveLoadModal({
          mode: 'load',
          fromTitleScreen: true,
          onLoaded: (loadedState, loadedFaction) => {
            sfx.play('ui_confirm');
            inTitleScreen = false;
            titleHandle = null;
            state = loadedState;
            viewerFaction = loadedFaction;
            pendingEncounters = [];
            endingShown = false;
            selectedRegionId = viewerFaction === 0 ? 0 : 31;
            selectedFleetId = state.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
            selectedAdmiralId = null;
            if (!userMutedBgm) {
              bgmEnabled = true;
              bgm.setMuted(false);
            }
            setDeployTrackForFaction(viewerFaction);
            if (bgmEnabled && customBgmReady) {
              bgm.playForContext(bgmPack, 'deploy');
            } else {
              refreshCustomBgm();
            }
            mountStrategicShell();
          },
        });
      },
      onStartSkirmish: (chosenFaction) => {
        sfx.play('ui_confirm');
        inTitleScreen = false;
        titleHandle = null;
        viewerFaction = chosenFaction;
        if (!userMutedBgm) {
          bgmEnabled = true;
          bgm.setMuted(false);
        }
        bgm.stop();
        cleanupTactical = mountLogh3TacticalView(root, {
          pack: activePack,
          initialFaction: viewerFaction,
          initialBgmEnabled: bgmEnabled,
          title: 'LOGH3 單場演練會戰',
          onExit: () => {
            mountTitle();
          },
        });
      },
      onBackToBf: () => {
        bgm.stop();
        const url = new URL(window.location.href);
        url.searchParams.delete('mode');
        window.location.href = url.toString();
      },
    });
  };

  // Auto-detect local imported pack (82 admirals, 81 planets, 4 scenarios)
  if (!activePack && typeof fetch === 'function') {
    fetch('/local/logh3/pack.json')
      .then((res) => (res.ok ? (res.json() as Promise<Logh3Pack>) : null))
      .then((loaded) => {
        if (!loaded || loaded.schemaVersion !== 1) return;
        activePack = loaded;
        if (inTitleScreen) {
          titleHandle?.updatePack(loaded);
        } else {
          state = createInitialLogh3Campaign(activePack, state.scenarioId);
          selectedFleetId = state.fleets.find((f) => f.alive && f.faction === viewerFaction)?.id ?? null;
          mountStrategicShell();
        }
      })
      .catch(() => {
        // Clean-room fallback remains active
      });
  }

  const mountIntro = () => {
    cleanupTactical?.();
    cleanupTactical = null;
    cleanupIntro?.();
    inTitleScreen = true;
    cleanupIntro = mountLogh3IntroSplash(root, {
      onContinue: () => {
        cleanupIntro = null;
        sfx.play('ui_confirm');
        if (!userMutedBgm) {
          bgmEnabled = true;
          bgm.setMuted(false);
          if (customBgmReady) {
            bgm.playForContext(bgmPack, 'menu');
          } else {
            refreshCustomBgm();
          }
        }
        mountTitle();
      },
    });
  };

  if (options.skipTitle) {
    mountStrategicShell();
  } else {
    mountIntro();
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onFirstGestureUnlock);
      window.removeEventListener('keydown', onFirstGestureUnlock);
    }
    cleanupIntro?.();
    bgm.stop();
    cleanupTactical?.();
  };
}
