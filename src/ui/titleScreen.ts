import type { CampaignChapterSpec, CampaignSpec, DataPack, ScenarioConfig } from '../types';
import {
  isChapterUnlocked,
  loadCampaignProgress,
  resetCampaignProgress,
} from '../app/campaignProgress';
import { resolveFactionLabel } from '../app/termPack';
import { formatStars } from '../app/records';
import { clearChildren, h } from './dom';

export type PlayMode = 'campaign' | 'single';

export interface TitleScreenParams {
  pack: DataPack;
  initialMode?: PlayMode;
  canResume?: boolean;
  onStartScenario: (opts: {
    scenario: ScenarioConfig;
    mode: PlayMode;
    campaign?: CampaignSpec;
    chapter?: CampaignChapterSpec;
    seed?: number;
  }) => void;
  onResume?: () => void;
}

/**
 * Full-screen standalone Title & Campaign Menu supporting:
 * 1. 破關模式（戰役連戰）— progressive chapter unlock & star persistence
 * 2. 單一戰役模式（自由選擇）— all scenarios immediately playable
 */
export function openTitleScreen(params: TitleScreenParams): () => void {
  const { pack } = params;
  const campaign: CampaignSpec | null = pack.campaigns && pack.campaigns.length > 0 ? pack.campaigns[0] : null;
  let activeMode: PlayMode = params.initialMode ?? (campaign ? 'campaign' : 'single');
  if (activeMode === 'campaign' && !campaign) activeMode = 'single';

  let closed = false;
  let confirmReset = false;

  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && params.canResume) {
      close();
      params.onResume?.();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  const blueLabel = resolveFactionLabel(pack, 'blue');
  const redLabel = resolveFactionLabel(pack, 'red');
  const gameTitle = campaign?.title || pack.rules.title || 'Battle-Forge';
  const gameSubtitle = campaign?.subtitle || `${blueLabel} vs ${redLabel} · 共 ${pack.scenarios.length} 場戰役`;
  const gameDesc = campaign?.description || '';

  const modeTabsEl = h('div', { className: 'bf-title-tabs' });
  const bodyEl = h('div', { className: 'bf-title-body' });

  const launch = (opts: {
    scenario: ScenarioConfig;
    mode: PlayMode;
    campaign?: CampaignSpec;
    chapter?: CampaignChapterSpec;
    seed?: number;
  }) => {
    close();
    params.onStartScenario(opts);
  };

  const renderTabs = () => {
    clearChildren(modeTabsEl);
    if (campaign) {
      modeTabsEl.appendChild(
        h(
          'button',
          {
            className: `bf-title-tab ${activeMode === 'campaign' ? 'active' : ''}`,
            onClick: () => {
              activeMode = 'campaign';
              confirmReset = false;
              renderTabs();
              renderBody();
            },
          },
          '⚔ 破關模式（戰役連戰）',
        ),
      );
    }
    modeTabsEl.appendChild(
      h(
        'button',
        {
          className: `bf-title-tab ${activeMode === 'single' ? 'active' : ''}`,
          onClick: () => {
            activeMode = 'single';
            confirmReset = false;
            renderTabs();
            renderBody();
          },
        },
        `🎯 單一戰役模式（全部 ${pack.scenarios.length} 場自由選）`,
      ),
    );
  };

  const renderCampaignMode = (camp: CampaignSpec) => {
    const progress = loadCampaignProgress(camp.id);
    const total = camp.chapters.length;
    const clearedCount = camp.chapters.filter((ch) => (progress.completed[ch.id]?.wins ?? 0) > 0).length;

    // Pick the next un-cleared unlocked chapter as the primary CTA
    let nextChapter = camp.chapters.find(
      (ch) => isChapterUnlocked(camp, ch.id, progress) && !(progress.completed[ch.id]?.wins),
    );
    const allCleared = clearedCount === total && total > 0;
    if (!nextChapter) nextChapter = camp.chapters[camp.chapters.length - 1];
    const nextScenario = nextChapter
      ? pack.scenarios.find((s) => s.id === nextChapter!.scenarioId) ?? pack.scenarios[0]
      : pack.scenarios[0];

    const ctaLabel = allCleared
      ? '🏆 全戰役已通關！重玩最終戰役'
      : clearedCount === 0
        ? `▶ 開始戰役：${nextChapter?.title ?? ''}`
        : `▶ 繼續戰役：${nextChapter?.title ?? ''}`;

    const progressBarFill = h('div', {
      className: 'bf-title-progress-fill',
      style: { width: `${total > 0 ? Math.round((clearedCount / total) * 100) : 0}%` },
    });

    const resetBtn = h(
      'button',
      {
        className: `bf-icon-btn ${confirmReset ? 'bf-danger-btn' : ''}`,
        onClick: () => {
          if (!confirmReset) {
            confirmReset = true;
            renderBody();
            return;
          }
          resetCampaignProgress(camp.id);
          confirmReset = false;
          renderBody();
        },
      },
      confirmReset ? '確認重設所有通關進度？' : '重設進度',
    );

    bodyEl.appendChild(
      h(
        'div',
        { className: 'bf-title-campaign-bar' },
        h(
          'div',
          { className: 'bf-title-progress-wrap' },
          h(
            'div',
            { className: 'bf-title-progress-label' },
            `戰役進度：${clearedCount} / ${total} 場通關`,
          ),
          h('div', { className: 'bf-title-progress-track' }, progressBarFill),
        ),
        h(
          'div',
          { className: 'bf-title-campaign-actions' },
          nextScenario
            ? h(
                'button',
                {
                  className: 'bf-start-btn',
                  onClick: () =>
                    launch({
                      scenario: nextScenario,
                      mode: 'campaign',
                      campaign: camp,
                      chapter: nextChapter,
                      seed: nextChapter?.seed,
                    }),
                },
                ctaLabel,
              )
            : null,
          clearedCount > 0 ? resetBtn : null,
        ),
      ),
    );

    const grid = h('div', { className: 'bf-title-card-grid' });
    camp.chapters.forEach((ch, idx) => {
      const unlocked = isChapterUnlocked(camp, ch.id, progress);
      const rec = progress.completed[ch.id];
      const cleared = (rec?.wins ?? 0) > 0;
      const scenario = pack.scenarios.find((s) => s.id === ch.scenarioId);
      const blueCount = scenario ? scenario.units.filter((u) => u.faction === 'blue').length : 0;
      const redCount = scenario ? scenario.units.filter((u) => u.faction === 'red').length : 0;

      const statusBadge = cleared
        ? h('span', { className: 'bf-title-badge ok' }, `✓ 已通關 ${formatStars(rec.bestStars)}`)
        : unlocked
          ? h('span', { className: 'bf-title-badge ready' }, '可出擊')
          : h('span', { className: 'bf-title-badge locked' }, '🔒 未解鎖');

      const card = h(
        'div',
        { className: `bf-title-card ${unlocked ? '' : 'locked'} ${cleared ? 'cleared' : ''}` },
        h(
          'div',
          { className: 'bf-title-card-head' },
          h('span', { className: 'bf-title-chapter-num' }, `第 ${idx + 1} 戰`),
          statusBadge,
        ),
        h('div', { className: 'bf-title-card-title' }, ch.title),
        scenario?.era ? h('div', { className: 'bf-title-card-era' }, scenario.era) : null,
        h('div', { className: 'bf-title-card-desc' }, ch.briefing || scenario?.description || ''),
        scenario
          ? h(
              'div',
              { className: 'bf-title-card-meta' },
              `${blueLabel} ${blueCount} 分隊 vs ${redLabel} ${redCount} 分隊`,
            )
          : null,
        h(
          'div',
          { className: 'bf-title-card-foot' },
          unlocked && scenario
            ? h(
                'button',
                {
                  className: `bf-cmd-btn ${!cleared && nextChapter?.id === ch.id ? 'active' : ''}`,
                  onClick: () =>
                    launch({
                      scenario,
                      mode: 'campaign',
                      campaign: camp,
                      chapter: ch,
                      seed: ch.seed,
                    }),
                },
                cleared ? '↻ 重玩本戰' : '▶ 出擊',
              )
            : h('span', { className: 'bf-title-lock-hint' }, '完成前一章戰役後解鎖'),
        ),
      );
      grid.appendChild(card);
    });
    bodyEl.appendChild(grid);
  };

  const renderSingleMode = () => {
    bodyEl.appendChild(
      h(
        'div',
        { className: 'bf-title-single-hint' },
        '單一戰役模式：所有戰役均已解鎖，可自由挑選任意會戰立即出擊，不影響破關模式進度。',
      ),
    );
    const grid = h('div', { className: 'bf-title-card-grid' });
    pack.scenarios.forEach((sc, idx) => {
      const blueCount = sc.units.filter((u) => u.faction === 'blue').length;
      const redCount = sc.units.filter((u) => u.faction === 'red').length;
      const objLabels = (sc.objectives ?? []).map((o) => o.label).slice(0, 2).join(' ／ ');
      const card = h(
        'div',
        { className: 'bf-title-card' },
        h(
          'div',
          { className: 'bf-title-card-head' },
          h('span', { className: 'bf-title-chapter-num' }, `戰役 ${idx + 1}`),
          h('span', { className: 'bf-title-badge ready' }, '自由選擇'),
        ),
        h('div', { className: 'bf-title-card-title' }, sc.name),
        sc.era ? h('div', { className: 'bf-title-card-era' }, sc.era) : null,
        h('div', { className: 'bf-title-card-desc' }, sc.description || ''),
        h(
          'div',
          { className: 'bf-title-card-meta' },
          `${blueLabel} ${blueCount} 分隊 vs ${redLabel} ${redCount} 分隊`,
        ),
        objLabels
          ? h('div', { className: 'bf-title-card-obj' }, `目標：${objLabels}`)
          : null,
        h(
          'div',
          { className: 'bf-title-card-foot' },
          h(
            'button',
            {
              className: 'bf-cmd-btn active',
              onClick: () =>
                launch({
                  scenario: sc,
                  mode: 'single',
                }),
            },
            '▶ 立即出擊',
          ),
        ),
      );
      grid.appendChild(card);
    });
    bodyEl.appendChild(grid);
  };

  const renderBody = () => {
    clearChildren(bodyEl);
    if (activeMode === 'campaign' && campaign) {
      renderCampaignMode(campaign);
    } else {
      renderSingleMode();
    }
  };

  renderTabs();
  renderBody();

  const overlay = h(
    'div',
    { className: 'bf-title-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': gameTitle },
    h(
      'div',
      { className: 'bf-title-shell' },
      h(
        'div',
        { className: 'bf-title-hero' },
        h(
          'div',
          { className: 'bf-title-hero-text' },
          h('div', { className: 'bf-title-kicker' }, `${blueLabel}  VS  ${redLabel}`),
          h('h1', { className: 'bf-title-h1' }, gameTitle),
          h('div', { className: 'bf-title-subtitle' }, gameSubtitle),
          gameDesc ? h('p', { className: 'bf-title-desc' }, gameDesc) : null,
        ),
        params.canResume
          ? h(
              'button',
              {
                className: 'bf-icon-btn bf-title-resume-btn',
                onClick: () => {
                  close();
                  params.onResume?.();
                },
              },
              '✕ 返回戰場',
            )
          : null,
      ),
      modeTabsEl,
      bodyEl,
    ),
  );

  document.body.appendChild(overlay);
  return close;
}
