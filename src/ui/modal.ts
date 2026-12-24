const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export interface ModalTrapOptions {
  onClose: () => void;
}

/** Index the next Tab target should land on; -1 means focus is outside the modal. */
export function nextFocusIndex(current: number, count: number, shift: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return shift ? count - 1 : 0;
  if (shift) return current === 0 ? count - 1 : current - 1;
  return current === count - 1 ? 0 : current + 1;
}

/**
 * Keeps keyboard focus inside a modal panel, closes it on Escape, and restores
 * focus to the element that opened it. Returns the disposer.
 */
export function trapModal(backdrop: HTMLElement, options: ModalTrapOptions): () => void {
  const previouslyFocused = document.activeElement as HTMLElement | null;
  const panel = (backdrop.querySelector('.bf-modal, .bf-forge-panel') as HTMLElement | null) ?? backdrop;
  panel.setAttribute('tabindex', '-1');

  const focusables = (): HTMLElement[] =>
    Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );

  const initial = focusables()[0] ?? panel;
  initial.focus({ preventScroll: true });

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      options.onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusables();
    event.preventDefault();
    if (items.length === 0) {
      panel.focus({ preventScroll: true });
      return;
    }
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = nextFocusIndex(current, items.length, event.shiftKey);
    items[next]?.focus({ preventScroll: true });
  };

  document.addEventListener('keydown', onKey, true);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    document.removeEventListener('keydown', onKey, true);
    if (previouslyFocused && previouslyFocused.tagName !== 'BUTTON' && document.contains(previouslyFocused)) {
      previouslyFocused.focus({ preventScroll: true });
    }
  };
}
