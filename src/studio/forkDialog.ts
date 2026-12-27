import { h } from '../ui/dom';

export interface ForkDialogOptions {
  /** Name of the read-only template being copied. */
  templateName: string;
  /** Suggested name for the new copy. */
  defaultName: string;
  /** Names already used by the user's projects, to warn about duplicates. */
  existingNames: string[];
  /** 'edit': opened because the user just changed a template; 'manual': from the copy button. */
  reason: 'edit' | 'manual';
  onConfirm: (name: string) => void;
  onCancel: () => void;
}

export const FORK_NAME_MAX = 40;

/** Returns an error message for an unusable name, or null if it is fine. */
export function validateForkName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return '請輸入副本名稱';
  if (name.length > FORK_NAME_MAX) return `名稱最多 ${FORK_NAME_MAX} 個字`;
  return null;
}

/**
 * Asks before turning a read-only built-in template into an editable copy, and lets the user
 * name the copy. Cancel discards the pending change. Returns a function that closes it.
 */
export function openForkDialog(opts: ForkDialogOptions): () => void {
  let closed = false;
  const input = h('input', {
    className: 'input',
    value: opts.defaultName,
    maxlength: String(FORK_NAME_MAX),
    'aria-label': '副本名稱',
    style: { width: '100%' },
  }) as HTMLInputElement;
  const errorEl = h('div', { className: 'studio-muted', role: 'alert', style: { fontSize: '12px', minHeight: '16px', color: 'var(--err, #b91c1c)' } });
  const dupEl = h('div', { className: 'studio-muted', style: { fontSize: '12px', minHeight: '16px' } });

  const refresh = () => {
    const err = validateForkName(input.value);
    errorEl.textContent = err ?? '';
    confirmBtn.disabled = Boolean(err);
    dupEl.textContent = opts.existingNames.includes(input.value.trim())
      ? '已經有同名的專案；仍可建立，但建議換個名字方便分辨。'
      : '';
  };

  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey, true);
    backdrop.remove();
  };
  const confirm = () => {
    if (validateForkName(input.value)) {
      refresh();
      input.focus();
      return;
    }
    close();
    opts.onConfirm(input.value.trim());
  };
  const cancel = () => {
    close();
    opts.onCancel();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    } else if (e.key === 'Enter' && document.activeElement === input) {
      e.preventDefault();
      confirm();
    }
  };

  const confirmBtn = h('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: confirm }, '建立副本並開始編輯') as HTMLButtonElement;
  const cancelBtn = h(
    'button',
    { type: 'button', className: 'btn btn-sm', onClick: cancel },
    opts.reason === 'edit' ? '取消（不保留這次修改）' : '取消',
  );

  const intro =
    opts.reason === 'edit'
      ? `「${opts.templateName}」是內建範本，不能直接修改。要保留剛才的修改，需要先建立一份你自己的副本，修改會存在副本裡，內建範本保持原樣。`
      : `會把「${opts.templateName}」複製成一份你自己的專案，之後的修改都存在副本裡，內建範本保持原樣。`;

  const backdrop = h(
    'div',
    { className: 'theme-modal-backdrop' },
    h(
      'div',
      { className: 'theme-modal', style: { width: 'min(480px, 100%)' }, role: 'dialog', 'aria-modal': 'true', 'aria-label': '建立可編輯副本' },
      h('div', { className: 'theme-modal-head' }, h('strong', null, '📋 建立可編輯副本')),
      h('p', { style: { margin: 0, fontSize: '13px', lineHeight: '1.6' } }, intro),
      h('div', { className: 'field' }, h('label', null, '副本名稱'), input, errorEl, dupEl),
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' } }, cancelBtn, confirmBtn),
    ),
  );

  input.addEventListener('input', refresh);
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(backdrop);
  refresh();
  input.focus();
  input.select();
  return close;
}
