import type { FrontpagePresentation } from '../../types';
import type { StrategicCampaignPack } from '../pack';
import { h } from '../../ui/dom';

/**
 * Generic Intro Splash, Title/Scenario Selection Screen, and Ending Overlay
 * for Universal Grand-Strategy Campaigns (fed back from GIN3 / LOGH3).
 *
 * Uses safe DOM creation (`h()`) and provides a natural first-user-gesture
 * unlock point so BGM plays immediately upon entering the Title Screen.
 */

export function mountGenericIntroSplash(
  root: HTMLElement,
  opts: {
    title: string;
    frontpage?: FrontpagePresentation;
    backgroundUri?: string;
    onProceed: () => void;
  },
): () => void {
  const fp = opts.frontpage ?? {};
  const subtitle = fp.subtitle || 'GRAND STRATEGY CAMPAIGN';
  const tagline = fp.introTagline || '運籌帷幄之中・決勝千里之外';

  let dismissed = false;
  const proceed = () => {
    if (dismissed) return;
    dismissed = true;
    cleanup();
    opts.onProceed();
  };

  const bgCss = opts.backgroundUri
    ? `linear-gradient(180deg, rgba(14,11,9,0.58), rgba(10,8,6,0.88)), url("${opts.backgroundUri}") center/cover no-repeat`
    : 'radial-gradient(ellipse at 50% 38%, #2e2318 0%, #16110d 62%, #0b0806 100%)';

  const shell = h(
    'div',
    {
      style: {
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '24px',
        boxSizing: 'border-box',
        background: bgCss,
        color: '#f5ead6',
        fontFamily: 'system-ui, "Noto Serif TC", serif',
        cursor: 'pointer',
        userSelect: 'none',
      },
      onClick: proceed,
    },
    h(
      'div',
      {
        style: {
          fontSize: '12px',
          letterSpacing: '0.28em',
          color: '#d4af6a',
          marginBottom: '12px',
          textTransform: 'uppercase',
        },
      },
      subtitle,
    ),
    h(
      'h1',
      {
        style: {
          margin: '0 0 14px',
          fontSize: 'clamp(30px, 5vw, 56px)',
          fontWeight: '900',
          letterSpacing: '0.08em',
          color: '#fde68a',
          textShadow: '0 6px 26px rgba(0,0,0,0.75)',
        },
      },
      opts.title,
    ),
    h(
      'div',
      {
        style: {
          fontSize: 'clamp(14px, 1.8vw, 18px)',
          color: '#e5d4b7',
          marginBottom: '44px',
          opacity: '0.92',
        },
      },
      tagline,
    ),
    h(
      'div',
      {
        style: {
          padding: '10px 26px',
          borderRadius: '999px',
          border: '1px solid rgba(245, 215, 142, 0.7)',
          background: 'rgba(20, 15, 10, 0.65)',
          color: '#fde68a',
          fontSize: '13px',
          letterSpacing: '0.18em',
          fontWeight: '700',
        },
      },
      'PRESS ANY KEY OR CLICK TO START',
    ),
  );

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Alt' || ev.key === 'Meta') return;
    proceed();
  };
  window.addEventListener('keydown', onKey);

  const cleanup = () => {
    window.removeEventListener('keydown', onKey);
  };

  root.replaceChildren(shell);
  return cleanup;
}

export function mountGenericTitleScreen(
  root: HTMLElement,
  opts: {
    pack: StrategicCampaignPack;
    frontpage?: FrontpagePresentation;
    initialFactionId: number;
    initialScenarioIdx: number;
    audioMuted: boolean;
    onToggleAudio: () => boolean;
    onStart: (factionId: number, scenarioIdx: number) => void;
  },
): () => void {
  let chosenFaction = opts.initialFactionId;
  let chosenScenario = opts.initialScenarioIdx;
  let muted = opts.audioMuted;

  const playableFactions = opts.pack.factions.filter((f) => f.playable !== false);
  if (!playableFactions.some((f) => f.id === chosenFaction) && playableFactions[0]) {
    chosenFaction = playableFactions[0].id;
  }

  const paint = () => {
    const factionCards = playableFactions.map((f) => {
      const active = f.id === chosenFaction;
      const ownedCount = opts.pack.regions.filter((r) => r.owner === f.id).length;
      const capName =
        f.capitalRegionId !== undefined ? opts.pack.regions[f.capitalRegionId]?.name ?? '' : '';
      return h(
        'button',
        {
          type: 'button',
          style: {
            flex: '1 1 180px',
            textAlign: 'left',
            padding: '12px 14px',
            borderRadius: '8px',
            cursor: 'pointer',
            color: '#f5ead6',
            border: `2px solid ${active ? '#fde047' : 'rgba(212, 175, 106, 0.35)'}`,
            background: active ? 'rgba(180, 120, 40, 0.28)' : 'rgba(28, 22, 16, 0.85)',
          },
          onClick: () => {
            chosenFaction = f.id;
            paint();
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' } },
          h('span', {
            style: {
              display: 'inline-block',
              width: '12px',
              height: '12px',
              borderRadius: '50%',
              background: f.color,
            },
          }),
          h('strong', { style: { fontSize: '15px' } }, f.name),
        ),
        h(
          'div',
          { style: { fontSize: '12px', opacity: '0.85' } },
          `初期領地 ${ownedCount} 處${capName ? `｜本據 ${capName}` : ''}`,
        ),
      );
    });

    const scenarioRows = opts.pack.scenarios.map((sc, idx) => {
      const active = idx === chosenScenario;
      return h(
        'button',
        {
          type: 'button',
          style: {
            width: '100%',
            textAlign: 'left',
            padding: '10px 12px',
            borderRadius: '6px',
            cursor: 'pointer',
            color: '#f5ead6',
            border: `1px solid ${active ? '#fde047' : 'rgba(212, 175, 106, 0.3)'}`,
            background: active ? 'rgba(180, 120, 40, 0.25)' : 'rgba(24, 18, 13, 0.8)',
          },
          onClick: () => {
            chosenScenario = idx;
            paint();
          },
        },
        h('div', { style: { fontWeight: '700', fontSize: '13.5px' } }, sc.name),
        h(
          'div',
          { style: { fontSize: '11.5px', opacity: '0.8', marginTop: '2px' } },
          `${sc.year}年${sc.month}月｜初期軍團 ${sc.fleets.length} 支｜會戰模式：${
            opts.pack.tacticalMode === 'turn_based_fleet' ? '5階段回合制' : '30Hz 即時戰術'
          }`,
        ),
      );
    });

    const shell = h(
      'div',
      {
        style: {
          width: '100vw',
          height: '100vh',
          overflowY: 'auto',
          boxSizing: 'border-box',
          padding: '28px 20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'radial-gradient(ellipse at 50% 20%, #2a2016 0%, #140f0b 75%)',
          color: '#f5ead6',
          fontFamily: 'system-ui, sans-serif',
        },
      },
      h(
        'div',
        {
          style: {
            width: '100%',
            maxWidth: '760px',
            padding: '24px',
            borderRadius: '12px',
            border: '2px solid #8a6d3b',
            background: 'rgba(24, 18, 13, 0.92)',
            boxShadow: '0 18px 48px rgba(0,0,0,0.6)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' } },
          h(
            'div',
            null,
            h('h1', { style: { margin: '0', fontSize: '26px', color: '#fde68a' } }, opts.pack.title),
            opts.frontpage?.subtitle
              ? h('div', { style: { fontSize: '12.5px', color: '#d4af6a', marginTop: '4px' } }, opts.frontpage.subtitle)
              : null,
          ),
          h(
            'button',
            {
              type: 'button',
              style: {
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid #8a6d3b',
                background: '#3d2e1e',
                color: '#f5ead6',
                cursor: 'pointer',
                fontSize: '12px',
              },
              onClick: () => {
                muted = opts.onToggleAudio();
                paint();
              },
            },
            muted ? '🔇 音樂：靜音' : '🎵 音樂：開',
          ),
        ),
        h('div', { style: { fontSize: '12.5px', fontWeight: '700', color: '#d4af6a' } }, '1. 選擇操控勢力'),
        h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, ...factionCards),
        h('div', { style: { fontSize: '12.5px', fontWeight: '700', color: '#d4af6a' } }, '2. 選擇劇本時期'),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, ...scenarioRows),
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'flex-end', marginTop: '6px' } },
          h(
            'button',
            {
              type: 'button',
              style: {
                padding: '10px 26px',
                borderRadius: '6px',
                border: '1px solid #fde047',
                background: 'linear-gradient(180deg, #d9a441, #9a6518)',
                color: '#140f0b',
                fontWeight: '800',
                fontSize: '14px',
                cursor: 'pointer',
              },
              onClick: () => opts.onStart(chosenFaction, chosenScenario),
            },
            '▶ 開始征戰',
          ),
        ),
      ),
    );

    root.replaceChildren(shell);
  };

  paint();
  return () => undefined;
}

export function createGenericEndingOverlay(opts: {
  victory: boolean;
  winnerName: string;
  year: number;
  month: number;
  turn: number;
  ownedRegions: number;
  totalRegions: number;
  frontpage?: FrontpagePresentation;
  onClose: () => void;
}): HTMLElement {
  const customMsg = opts.victory
    ? opts.frontpage?.victoryMessage
    : opts.frontpage?.defeatMessage;
  const defaultMsg = opts.victory
    ? `${opts.winnerName} 統御 ${opts.ownedRegions}/${opts.totalRegions} 處領地，成就霸業！`
    : `${opts.winnerName} 奪得天下大勢，我方遺憾落敗。`;

  const overlay = h(
    'div',
    {
      style: {
        position: 'fixed',
        inset: '0',
        zIndex: '9999',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(8, 6, 4, 0.82)',
        padding: '20px',
      },
    },
    h(
      'div',
      {
        style: {
          width: '100%',
          maxWidth: '460px',
          padding: '26px',
          borderRadius: '12px',
          border: `2px solid ${opts.victory ? '#fde047' : '#f87171'}`,
          background: '#1c150f',
          color: '#f5ead6',
          textAlign: 'center',
          boxShadow: '0 16px 48px rgba(0,0,0,0.65)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        },
      },
      h(
        'h2',
        { style: { margin: '0', fontSize: '26px', color: opts.victory ? '#fde047' : '#f87171' } },
        opts.victory ? '🏆 戰役大捷・一統天下' : '⚔ 戰役結束',
      ),
      h('div', { style: { fontSize: '14px', lineHeight: '1.6' } }, customMsg || defaultMsg),
      h(
        'div',
        { style: { fontSize: '12.5px', opacity: '0.85' } },
        `歷時 ${opts.turn} 回合（終局時間：${opts.year}年${opts.month}月）`,
      ),
      h(
        'button',
        {
          type: 'button',
          style: {
            marginTop: '8px',
            padding: '9px 20px',
            borderRadius: '6px',
            border: '1px solid #d4af6a',
            background: '#3d2e1e',
            color: '#f5ead6',
            cursor: 'pointer',
            fontWeight: '700',
          },
          onClick: () => {
            overlay.remove();
            opts.onClose();
          },
        },
        '返回戰略地圖',
      ),
    ),
  );
  return overlay;
}
