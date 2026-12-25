import { clearChildren, h } from '../ui/dom';

export type UpdateChannel = 'stable' | 'dev';

export interface UpdateCheckResult {
  ok: boolean;
  repo: string;
  repo_url: string;
  channel: UpdateChannel;
  current_version: string;
  current_commit: string;
  current_branch: string;
  latest_version: string;
  latest_commit: string;
  latest_message: string;
  has_update: boolean;
  git_mode: boolean;
  release_url: string;
  release_notes: string;
  checked_at: string;
  error: string;
}

const CHANNEL_KEY = 'bf.studio.update.channel';

export function loadUpdateChannel(): UpdateChannel {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(CHANNEL_KEY) : null;
    return saved === 'dev' ? 'dev' : 'stable';
  } catch {
    return 'stable';
  }
}

export function saveUpdateChannel(ch: UpdateChannel): void {
  try {
    localStorage.setItem(CHANNEL_KEY, ch);
  } catch {
    // ignore
  }
}

export async function fetchUpdateCheck(
  channel: UpdateChannel = loadUpdateChannel(),
  force = false,
): Promise<UpdateCheckResult | null> {
  try {
    const qs = `?channel=${encodeURIComponent(channel)}&force=${force ? '1' : '0'}`;
    const res = await fetch(`./api/system/check-update${qs}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as UpdateCheckResult;
  } catch {
    return null;
  }
}

export function openUpdateModal(
  res: UpdateCheckResult,
  onRecheck?: (ch: UpdateChannel) => Promise<UpdateCheckResult | null>,
): void {
  const close = () => {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  window.addEventListener('keydown', onKey);

  const isDev = res.channel === 'dev';
  const curText = res.current_commit
    ? `v${res.current_version} (${res.current_commit}${res.current_branch ? ` · ${res.current_branch}` : ''})`
    : `v${res.current_version}`;
  const latestText = isDev
    ? res.latest_commit
      ? `dev @ ${res.latest_commit}`
      : '未知'
    : res.latest_commit
      ? `v${res.latest_version || res.current_version} (${res.latest_commit})`
      : res.latest_version
        ? `v${res.latest_version}`
        : '未知';

  const statusNode = res.error
    ? h('div', { className: 'chip chip-warn', style: { marginTop: '8px' } }, res.error)
    : res.has_update
      ? h('div', { className: 'chip chip-ok', style: { marginTop: '8px' } }, '✨ 有新版本可用！')
      : h('div', { className: 'chip', style: { marginTop: '8px' } }, '✓ 目前已是最新版本');

  const backdrop = h(
    'div',
    {
      className: 'theme-modal-backdrop',
      onClick: (e: Event) => {
        if (e.target === backdrop) close();
      },
    },
    h(
      'div',
      { className: 'theme-modal', style: { width: 'min(520px, 100%)' }, role: 'dialog', 'aria-modal': 'true', 'aria-label': '版本與更新檢查' },
      h(
        'div',
        { className: 'theme-modal-head' },
        h('strong', null, 'Battle-Forge 版本與更新檢查'),
        h('button', { className: 'btn btn-ghost btn-sm', onClick: close }, '✕'),
      ),
      h(
        'div',
        { className: 'kv-grid' },
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '目前版本'), h('span', { className: 'kv-val' }, curText)),
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '遠端最新'), h('span', { className: 'kv-val' }, latestText)),
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '更新通道'), h('span', { className: 'kv-val' }, isDev ? '測試版（dev 分支）' : '穩定版（main / Releases）')),
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '檢查時間'), h('span', { className: 'kv-val' }, res.checked_at)),
      ),
      statusNode,
      res.latest_message
        ? h('div', { className: 'studio-muted', style: { fontSize: '12px' } }, `最新提交：${res.latest_message}`)
        : null,
      res.release_notes
        ? h(
            'pre',
            {
              style: {
                margin: '4px 0 0',
                padding: '10px',
                borderRadius: '6px',
                background: 'var(--bg-sunken)',
                fontSize: '11.5px',
                whiteSpace: 'pre-wrap',
                maxHeight: '180px',
                overflowY: 'auto',
              },
            },
            res.release_notes,
          )
        : null,
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: '6px' } },
        h('a', { className: 'btn btn-sm', href: res.release_url || res.repo_url, target: '_blank', rel: 'noopener' }, '前往 GitHub 查看 ↗'),
        onRecheck
          ? h(
              'button',
              {
                className: 'btn btn-primary btn-sm',
                onClick: async () => {
                  const next = await onRecheck(res.channel);
                  if (next) {
                    close();
                    openUpdateModal(next, onRecheck);
                  }
                },
              },
              '↻ 強制重新檢查',
            )
          : null,
        h('button', { className: 'btn btn-sm', onClick: close }, '關閉'),
      ),
    ),
  );
  document.body.appendChild(backdrop);
}

/** Footer update badge button (aligned with NS `NSUpdate.badgeButton()`). */
export function createUpdateBadgeButton(): HTMLButtonElement {
  let latest: UpdateCheckResult | null = null;
  const btn = h(
    'button',
    {
      className: 'btn btn-sm update-badge-btn',
      style: { display: 'none', padding: '1px 7px', fontSize: '11px' },
      title: '有新版本可用，點擊查看更新內容',
      onClick: async () => {
        const res = latest ?? (await fetchUpdateCheck(loadUpdateChannel(), false));
        if (res) {
          latest = res;
          openUpdateModal(res, (ch) => fetchUpdateCheck(ch, true));
        }
      },
    },
    '↑ 有更新',
  ) as HTMLButtonElement;

  // Silent background check on boot
  void fetchUpdateCheck(loadUpdateChannel(), false).then((res) => {
    if (!res) return;
    latest = res;
    if (res.has_update) {
      const target = res.channel === 'dev' ? res.latest_commit || 'dev' : `v${res.latest_version || res.latest_commit}`;
      btn.textContent = `↑ ${target}`;
      btn.style.display = 'inline-flex';
    }
  });

  return btn;
}

/** Settings sub-tab for Update Check (aligned with Novel Studio Settings -> Update). */
export function renderUpdateSettingsTab(
  container: HTMLElement,
  opts: {
    onToast: (msg: string) => void;
    onJob: (title: string, status: 'ok' | 'err', detail: string) => void;
  },
): void {
  let channel: UpdateChannel = loadUpdateChannel();
  let lastRes: UpdateCheckResult | null = null;
  let checking = false;

  const resultBox = h('div', { style: { marginTop: '12px' } });

  const paintResult = () => {
    clearChildren(resultBox);
    if (!lastRes) {
      resultBox.append(h('div', { className: 'studio-muted', style: { fontSize: '12.5px' } }, '點擊上方「立即檢查更新」從 GitHub 取得最新版本資訊。'));
      return;
    }
    const r = lastRes;
    const isDev = r.channel === 'dev';
    resultBox.append(
      h(
        'div',
        { className: 'kv-grid' },
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '目前版本'), h('span', { className: 'kv-val' }, `v${r.current_version}${r.current_commit ? ` (${r.current_commit})` : ''}`)),
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '目前分支'), h('span', { className: 'kv-val' }, r.current_branch || (r.git_mode ? 'detached' : '非 Git 安裝'))),
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '遠端最新'), h('span', { className: 'kv-val' }, isDev ? `dev @ ${r.latest_commit || '未知'}` : r.latest_commit ? `v${r.latest_version} (${r.latest_commit})` : `v${r.latest_version || '未知'}`)),
        h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '狀態'), h('span', { className: 'kv-val' }, r.error ? `⚠️ ${r.error}` : r.has_update ? '✨ 有新版本可用' : '✅ 已是最新')),
      ),
      ...(r.latest_message
        ? [h('div', { className: 'studio-muted', style: { fontSize: '12px', marginTop: '8px' } }, `遠端最新提交：${r.latest_message}`)]
        : []),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' } },
        h('a', { className: 'btn btn-sm', href: r.release_url || r.repo_url, target: '_blank', rel: 'noopener' }, '開啟 GitHub 倉庫 ↗'),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => openUpdateModal(r, (ch) => fetchUpdateCheck(ch, true)),
          },
          '檢視完整更新資訊',
        ),
      ),
      h(
        'div',
        { className: 'studio-muted', style: { fontSize: '11.5px', marginTop: '10px', fontFamily: 'var(--font-mono)' } },
        `Git 更新指令：git fetch origin && git pull --ff-only origin ${isDev ? 'dev' : 'main'}`,
      ),
    );
  };

  const runCheck = async (force: boolean) => {
    checking = true;
    checkBtn.disabled = true;
    checkBtn.textContent = '⏳ 檢查中…';
    const res = await fetchUpdateCheck(channel, force);
    checking = false;
    checkBtn.disabled = false;
    checkBtn.textContent = '↻ 立即檢查更新';
    if (!res) {
      opts.onToast('無法連線至本機工坊伺服器（請確認 start-studio.bat 已啟動）');
      return;
    }
    lastRes = res;
    paintResult();
    opts.onJob(
      'GitHub 更新檢查',
      res.error ? 'err' : 'ok',
      res.error ? res.error : res.has_update ? `發現新版本（${res.channel}）` : `已是最新（v${res.current_version}）`,
    );
    opts.onToast(res.error ? `檢查失敗：${res.error}` : res.has_update ? '發現新版本可用！' : '目前已是最新版本');
  };

  const checkBtn = h(
    'button',
    {
      className: 'btn btn-primary btn-sm',
      disabled: checking ? true : undefined,
      onClick: () => void runCheck(true),
    },
    '↻ 立即檢查更新',
  ) as HTMLButtonElement;

  container.append(
    h(
      'div',
      { className: 'studio-card' },
      h('h3', null, 'GitHub 版本與更新檢查（yamasoo/Battle-Forge）'),
      h(
        'div',
        { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' } },
        h(
          'div',
          { className: 'field', style: { minWidth: '240px' } },
          h('label', null, '更新通道（對齊 Novel Studio）'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                channel = (e.target as HTMLSelectElement).value as UpdateChannel;
                saveUpdateChannel(channel);
                opts.onToast(`更新通道已切換為：${channel === 'dev' ? '測試版（dev）' : '穩定版（main / Releases）'}`);
              },
            },
            h('option', { value: 'stable', selected: channel === 'stable' ? true : undefined }, '穩定版（main / Releases）'),
            h('option', { value: 'dev', selected: channel === 'dev' ? true : undefined }, '測試版（dev 分支）'),
          ),
        ),
        checkBtn,
      ),
      resultBox,
    ),
  );

  void runCheck(false);
}
