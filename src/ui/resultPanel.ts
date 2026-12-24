import type { BattleOutcome, SideSummary } from '../types';
import { h } from './dom';

export interface ResultPanelParams {
  outcome: BattleOutcome;
  scenarioName: string;
  onRestart: () => void;
  onOpenForge: () => void;
}

/** Shows how the battle ended. Returns a function that removes the panel. */
export function openResultPanel(params: ResultPanelParams): () => void {
  const { outcome } = params;
  const title = outcome.winner === 'blue' ? '我方勝利' : outcome.winner === 'red' ? '我方敗北' : '兩敗俱傷';
  const seconds = Math.floor(outcome.time);
  const clock = `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, '0')} 秒`;

  const close = () => backdrop.remove();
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

  const backdrop = h(
    'div',
    { className: 'bf-modal-backdrop bf-result' },
    h(
      'div',
      { className: 'bf-modal' },
      h('div', { className: 'bf-modal-head' }, h('div', { className: `bf-result-title ${outcome.winner}` }, title)),
      h('div', { className: 'bf-field-desc' }, `${params.scenarioName} · 歷時 ${clock}`),
      sideRow('我方', outcome.blue),
      sideRow('敵方', outcome.red),
      h(
        'div',
        { className: 'bf-btn-row' },
        action('再打一場', true, params.onRestart),
        action('前往工坊', false, params.onOpenForge),
        action('查看戰場', false),
      ),
    ),
  );
  document.body.appendChild(backdrop);
  return close;
}
