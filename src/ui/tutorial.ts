import { h, clearChildren } from './dom';
import { trapModal } from './modal';

export const TUTORIAL_SEEN_KEY = 'battle_forge_tutorial_seen_v1';

export function shouldShowTutorial(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(TUTORIAL_SEEN_KEY) === null;
  } catch {
    return false;
  }
}

export function markTutorialSeen(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TUTORIAL_SEEN_KEY, '1');
  } catch {
    // Ignore storage failures: the tutorial simply shows again next time.
  }
}

interface TutorialStep {
  title: string;
  body: string;
}

const STEPS: TutorialStep[] = [
  {
    title: '① 選取單位',
    body: '點擊地圖上的我軍，或點底部單位列。部署階段可自由切換分隊陣型、目標與航路；右下小地圖可點擊跳轉、拖曳平移。',
  },
  {
    title: '② 下達指令',
    body: '點擊空白處下達航路（Shift 追加轉折點），點擊敵軍鎖定目標。快捷鍵：Q／E 陣型、H 停火、G AI 接管、Space 開始或暫停。',
  },
  {
    title: '③ 開始作戰',
    body: '按「開始作戰」或 Space 出發。留意左上目標進度與右下小地圖；敵人進入視野才會顯示，離開視野會留下「最後接觸」標記。',
  },
];

/** Three-step onboarding card. Returns a function that removes it. */
export function openTutorial(onClose?: () => void): () => void {
  let index = 0;
  let closed = false;
  let untrap: (() => void) | null = null;
  const content = h('div', { className: 'bf-tutorial-body' });
  const progress = h('div', { className: 'bf-tutorial-progress' });
  const nextBtn = h('button', { className: 'bf-cmd-btn active' }, '下一步') as HTMLButtonElement;
  const skipBtn = h('button', { className: 'bf-cmd-btn' }, '略過') as HTMLButtonElement;

  const close = () => {
    if (closed) return;
    closed = true;
    markTutorialSeen();
    untrap?.();
    untrap = null;
    backdrop.remove();
    document.body.classList.remove('bf-tutorial-open');
    onClose?.();
  };

  const renderStep = () => {
    const step = STEPS[index];
    clearChildren(content);
    content.append(h('div', { className: 'bf-tutorial-step-title' }, step.title), h('div', { className: 'bf-tutorial-step-body' }, step.body));
    progress.textContent = `${index + 1} / ${STEPS.length}`;
    nextBtn.textContent = index === STEPS.length - 1 ? '開始部署' : '下一步';
  };

  nextBtn.onclick = () => {
    if (index >= STEPS.length - 1) {
      close();
      return;
    }
    index += 1;
    renderStep();
  };
  skipBtn.onclick = () => close();
  renderStep();

  const panel = h(
    'div',
    { className: 'bf-modal bf-tutorial', role: 'dialog', 'aria-modal': 'true', 'aria-label': '新手教學' },
    h(
      'div',
      { className: 'bf-modal-head' },
      h('div', { className: 'bf-modal-title' }, '新手教學'),
      progress,
    ),
    content,
    h('div', { className: 'bf-btn-row' }, nextBtn, skipBtn),
  );
  const backdrop = h('div', { className: 'bf-modal-backdrop' }, panel);
  document.body.appendChild(backdrop);
  // The deployment banner repeats the same three steps; hide it while the tutorial is open.
  document.body.classList.add('bf-tutorial-open');
  untrap = trapModal(backdrop, { onClose: close });
  return close;
}