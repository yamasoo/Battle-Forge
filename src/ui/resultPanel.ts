import type { BattleOutcome, CombatEvent, SideSummary } from '../types';
import type { MvpSummary } from '../app/battleReport';
import type { StrategicEvaluation } from '../app/strategicRating';
import { formatStars } from '../app/records';
import { h } from './dom';
import { trapModal } from './modal';

export interface ResultPanelParams {
  outcome: BattleOutcome;
  scenarioName: string;
  seed?: number;
  replayUrl?: string | null;
  highlights?: CombatEvent[];
  mvp?: MvpSummary | null;
  stars?: number;
  newBest?: boolean;
  evaluation?: StrategicEvaluation;
  debriefText?: string;
  campaignClearedBanner?: string;
  nextChapterLabel?: string;
  hideForge?: boolean;
  onRestart: () => void;
  onNextChapter?: () => void;
  onReturnToTitle?: () => void;
  onOpenForge: () => void;
  onCopyReplay?: () => void;
  onExportReport?: () => void;
  onFocusPoint?: (x: number, y: number) => void;
  onClose?: () => void;
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/** Shows how the battle ended. Returns a function that removes the panel. */
export function openResultPanel(params: ResultPanelParams): () => void {
  const { outcome } = params;
  const title = outcome.winner === 'blue' ? '我方勝利' : outcome.winner === 'red' ? '我方敗北' : '兩敗俱傷';
  const seconds = Math.floor(outcome.time);
  const clock = `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, '0')} 秒`;

  let closed = false;
  let untrap: (() => void) | null = null;
  const close = () => {
    if (closed) return;
    closed = true;
    untrap?.();
    untrap = null;
    backdrop.remove();
    params.onClose?.();
  };
  const sideRow = (label: string, side: SideSummary) =>
    h(
      'div',
      { className: 'bf-field-row' },
      h('div', { className: 'bf-field-label' }, label),
      h(
        'div',
        { className: 'bf-field-desc' },
        `剩餘 ${side.alive}／${side.total} 支 · 損失 ${side.total - side.alive} 支 · 殘存戰力 ${Math.round(side.strength * 100)}%`,
      ),
    );
  const action = (label: string, primary: boolean, run?: () => void) =>
    h(
      'button',
      {
        className: `bf-cmd-btn ${primary ? 'active' : ''}`,
        onClick: () => {
          close();
          run?.();
        },
      },
      label,
    );

  const reasonText =
    outcome.reason === 'objective'
      ? '目標條件達成'
      : outcome.reason === 'time_limit'
        ? '時限已到，以殘存戰力判定'
        : '一方全滅';
  const objectiveRows = outcome.objectives.map((objective) =>
    h(
      'div',
      { className: 'bf-field-row' },
      h('div', { className: 'bf-field-label' }, `目標：${objective.label}`),
      h(
        'div',
        { className: 'bf-field-desc' },
        `我方 ${objective.blue.failed ? '失敗' : objective.blue.done ? '完成' : `未完成 ${Math.round(objective.blue.progress * 100)}%`} · 敵方 ${objective.red.failed ? '失敗' : objective.red.done ? '完成' : `未完成 ${Math.round(objective.red.progress * 100)}%`}`,
      ),
    ),
  );

  const highlights = params.highlights ?? [];
  const highlightRows = highlights.map((event) =>
    h(
      'button',
      {
        className: 'bf-highlight-item',
        title: '點擊關閉戰報並將鏡頭移到事發地點',
        onClick: () => {
          const x = event.x;
          const y = event.y;
          close();
          params.onFocusPoint?.(x, y);
        },
      },
      h('span', { className: 'bf-highlight-time' }, formatTime(event.time)),
      h('span', { className: 'bf-highlight-text' }, event.text),
    ),
  );

  const shareRow = h(
    'div',
    { className: 'bf-btn-row' },
    params.onCopyReplay
      ? h('button', { className: 'bf-icon-btn', onClick: () => params.onCopyReplay?.() }, '複製重播連結')
      : null,
    params.onExportReport
      ? h('button', { className: 'bf-icon-btn', onClick: () => params.onExportReport?.() }, '匯出戰報 JSON')
      : null,
  );

  const backdrop = h(
    'div',
    { className: 'bf-modal-backdrop bf-result' },
    h(
      'div',
      { className: 'bf-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '會戰結算' },
      h('div', { className: 'bf-modal-head' }, h('div', { className: `bf-result-title ${outcome.winner}` }, title)),
      h('div', { className: 'bf-field-desc' }, `${params.scenarioName} · 歷時 ${clock} · ${reasonText}`),
      params.stars !== undefined
        ? h(
            'div',
            { className: 'bf-result-stars', title: '勝利 1★、殘存戰力≥50% +1★、在時限 60% 內結束 +1★' },
            h('span', { className: 'bf-stars-value' }, formatStars(params.stars)),
            params.newBest ? h('span', { className: 'bf-new-record' }, '新紀錄！') : null,
          )
        : null,
      params.seed !== undefined
        ? h('div', { className: 'bf-field-desc bf-result-seed' }, `種子：${params.seed}`)
        : null,
      params.campaignClearedBanner
        ? h('div', { className: 'bf-debrief-box victory' }, params.campaignClearedBanner)
        : null,
      params.debriefText
        ? h(
            'div',
            { className: `bf-debrief-box ${outcome.winner === 'blue' ? 'victory' : outcome.winner === 'red' ? 'defeat' : ''}` },
            params.debriefText,
          )
        : null,
      sideRow('我方', outcome.blue),
      sideRow('敵方', outcome.red),
      params.evaluation
        ? h(
            'div',
            { className: 'bf-field-row' },
            h('div', { className: 'bf-field-label' }, `戰略評價：${params.evaluation.grade} 級（${params.evaluation.score} 分）`),
            h(
              'div',
              { className: 'bf-field-desc' },
              `目的達成 ${Math.round(params.evaluation.objectiveRate * 100)}% · 殺傷比 ${params.evaluation.killRatio}x · 生存率 ${Math.round(params.evaluation.survivalRate * 100)}%（殘存 ${params.evaluation.blueShipsRemaining.toLocaleString()}/${params.evaluation.blueShipsInitial.toLocaleString()}）— ${params.evaluation.verdict}`,
            ),
          )
        : null,
      ...objectiveRows,
      params.mvp
        ? h(
            'div',
            { className: 'bf-field-row' },
            h('div', { className: 'bf-field-label' }, 'MVP'),
            h('div', { className: 'bf-field-desc' }, `${params.mvp.name} · 擊毀 ${params.mvp.kills} 支單位`),
          )
        : null,
      highlights.length > 0
        ? h(
            'div',
            { className: 'bf-field' },
            h('div', { className: 'bf-field-label' }, '關鍵時刻（點擊可看現場）'),
            h('div', { className: 'bf-highlight-list' }, ...highlightRows),
          )
        : null,
      shareRow.children.length > 0 ? shareRow : null,
      h(
        'div',
        { className: 'bf-btn-row' },
        params.onNextChapter
          ? action(params.nextChapterLabel ?? '▶ 進入下一場戰役', true, params.onNextChapter)
          : null,
        action('再打一場', !params.onNextChapter, params.onRestart),
        params.onReturnToTitle ? action('🏠 戰役選單', false, params.onReturnToTitle) : null,
        params.hideForge ? null : action('前往工坊', false, params.onOpenForge),
        action('查看戰場', false),
      ),
    ),
  );
  document.body.appendChild(backdrop);
  untrap = trapModal(backdrop, { onClose: close });
  return close;
}
