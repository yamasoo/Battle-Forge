import { clearChildren, h } from '../../ui/dom';

export type LlmProtocolType = 'openai' | 'gemini' | 'anthropic';

export interface PublicLlmProvider {
  id: string;
  name: string;
  type: LlmProtocolType;
  baseUrl: string;
  model: string;
  keyEnv: string;
  projectEnv?: string;
  temperature: number;
  hasKey: boolean;
  keySource: string;
  keyPreview: string;
}

export interface LlmConfigResponse {
  ok: boolean;
  activeId: string;
  keyringAvailable?: boolean;
  keyringService?: string;
  providers: PublicLlmProvider[];
}

export interface LlmTestResult {
  ok: boolean;
  latencyMs: number;
  model: string;
  reply: string;
  keySource?: string;
  keyPreview?: string;
  error: string;
}

export interface LlmSaveResult {
  ok: boolean;
  config?: LlmConfigResponse;
  error?: string;
}

export async function fetchLlmConfig(): Promise<LlmConfigResponse | null> {
  try {
    const res = await fetch('./api/llm/providers');
    if (!res.ok) return null;
    return (await res.json()) as LlmConfigResponse;
  } catch {
    return null;
  }
}

export async function saveLlmProviderApi(payload: {
  id: string;
  name: string;
  type: LlmProtocolType;
  baseUrl: string;
  model: string;
  keyEnv: string;
  temperature: number;
  apiKey?: string;
  clearKey?: boolean;
  setActive?: boolean;
}): Promise<LlmSaveResult> {
  try {
    const res = await fetch('./api/llm/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<LlmConfigResponse> & { detail?: string };
    if (!res.ok) {
      return { ok: false, error: data.detail || `儲存失敗（HTTP ${res.status}）` };
    }
    return { ok: true, config: data as LlmConfigResponse };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function setActiveLlmApi(providerId: string): Promise<LlmConfigResponse | null> {
  try {
    const res = await fetch('./api/llm/active', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId }),
    });
    if (!res.ok) return null;
    return (await res.json()) as LlmConfigResponse;
  } catch {
    return null;
  }
}

export async function deleteLlmProviderApi(providerId: string): Promise<LlmConfigResponse | null> {
  try {
    const res = await fetch('./api/llm/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId }),
    });
    if (!res.ok) return null;
    return (await res.json()) as LlmConfigResponse;
  } catch {
    return null;
  }
}

export async function testLlmProviderApi(providerId: string): Promise<LlmTestResult> {
  try {
    const res = await fetch('./api/llm/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId }),
    });
    const data = (await res.json()) as Partial<LlmTestResult>;
    return {
      ok: Boolean(data.ok),
      latencyMs: Number(data.latencyMs ?? 0),
      model: String(data.model ?? ''),
      reply: String(data.reply ?? ''),
      keySource: data.keySource ? String(data.keySource) : undefined,
      keyPreview: data.keyPreview ? String(data.keyPreview) : undefined,
      error: String(data.error ?? (res.ok ? '' : `HTTP ${res.status}`)),
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: 0,
      model: '',
      reply: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function renderLlmSettingsTab(
  container: HTMLElement,
  opts: {
    onToast: (msg: string) => void;
    onJob: (title: string, status: 'ok' | 'err', detail: string) => void;
  },
): void {
  let activeId = '';
  let keyringAvailable = true;
  let keyringService = 'battle-forge-studio';
  let providers: PublicLlmProvider[] = [];
  let selectedId = '';
  let testResult: LlmTestResult | null = null;
  let testing = false;

  const listEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const formEl = h('div', { className: 'studio-card' });

  const paintList = () => {
    clearChildren(listEl);
    for (const p of providers) {
      const isSelected = p.id === selectedId;
      const isActive = p.id === activeId;
      const badge = isActive ? '★ 啟用中' : p.hasKey ? '已設 Key' : p.baseUrl.includes('127.0.0.1') ? '本機' : '未設 Key';
      listEl.append(
        h(
          'button',
          {
            className: `btn btn-sm ${isSelected ? 'btn-primary' : ''}`,
            style: { justifyContent: 'space-between', textAlign: 'left', width: '100%' },
            onClick: () => {
              selectedId = p.id;
              testResult = null;
              paintAll();
            },
          },
          h('span', null, p.name),
          h('span', { style: { fontSize: '11px', opacity: '0.85' } }, badge),
        ),
      );
    }
  };

  const paintForm = () => {
    clearChildren(formEl);
    const p = providers.find((x) => x.id === selectedId);
    if (!p) {
      formEl.append(
        h(
          'div',
          { className: 'studio-muted', style: { fontSize: '13px' } },
          '尚未連線至本機工坊伺服器（請透過 start-studio.bat 啟動以管理與測試雲端／本機 LLM 供應商）。',
        ),
      );
      return;
    }

    const draft = {
      id: p.id,
      name: p.name,
      type: p.type,
      baseUrl: p.baseUrl,
      model: p.model,
      keyEnv: p.keyEnv,
      temperature: p.temperature,
      apiKey: '',
      clearKey: false,
    };

    const projEnv = p.projectEnv || `BF_LLM_${p.id.toUpperCase()}_API_KEY`;
    const keyHint = p.hasKey
      ? `🔐 目前已載入金鑰（來源：${p.keySource}，預覽：${p.keyPreview}）；留空代表維持原金鑰。不寫入任何明文 JSON 檔。`
      : `優先順序：① 系統 Keyring（本專案專用服務 ${keyringService}） → ② 本專案專用環境變數 ${projEnv}${p.keyEnv ? ` → ③ 通用環境變數 ${p.keyEnv}` : ''}。${keyringAvailable ? '' : '（偵測到 .venv 尚未安裝 keyring，請重啟 start-studio.bat 自動補裝或改用專案環境變數）'}`;

    const keyMeta =
      testResult?.keySource && testResult.keySource !== 'none'
        ? `（金鑰來源：${testResult.keySource}${testResult.keyPreview ? ` · ${testResult.keyPreview}` : ''}）`
        : '';
    const testBox = testResult
      ? h(
          'div',
          {
            style: {
              marginTop: '10px',
              padding: '10px 12px',
              borderRadius: '8px',
              border: `1px solid ${testResult.ok ? 'var(--ok)' : 'var(--err)'}`,
              background: testResult.ok ? 'rgba(74, 222, 128, 0.08)' : 'rgba(248, 113, 113, 0.08)',
              fontSize: '12px',
            },
          },
          testResult.ok
            ? `✅ 連線成功！（${testResult.latencyMs} ms · 模型：${testResult.model || p.model} · 回覆：${testResult.reply}）${keyMeta}`
            : `❌ 連線失敗（${testResult.latencyMs} ms）${keyMeta}：${testResult.error}`,
        )
      : null;

    formEl.append(
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '10px' } },
        h('h3', { style: { margin: '0' } }, `${p.name}（${p.id}）`),
        p.id === activeId
          ? h('span', { className: 'chip chip-ok' }, '★ 目前預設 LLM')
          : h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: async () => {
                  const next = await setActiveLlmApi(p.id);
                  if (next) {
                    activeId = next.activeId;
                    providers = next.providers;
                    opts.onToast(`已將「${p.name}」設為預設 LLM`);
                    paintAll();
                  }
                },
              },
              '⭐ 設為目前預設',
            ),
      ),
      h(
        'div',
        { className: 'studio-grid-2' },
        h(
          'div',
          { className: 'field' },
          h('label', null, '顯示名稱'),
          h('input', { className: 'input', value: draft.name, onInput: (e: Event) => (draft.name = (e.target as HTMLInputElement).value) }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, 'API 協定類型'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => (draft.type = (e.target as HTMLSelectElement).value as LlmProtocolType),
            },
            h('option', { value: 'openai', selected: draft.type === 'openai' ? true : undefined }, 'OpenAI 相容（OpenAI / DeepSeek / OpenRouter / 本機）'),
            h('option', { value: 'gemini', selected: draft.type === 'gemini' ? true : undefined }, 'Google Gemini REST API'),
            h('option', { value: 'anthropic', selected: draft.type === 'anthropic' ? true : undefined }, 'Anthropic Claude Messages API'),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, 'API Base URL（雲端限 https://，本機用 127.0.0.1）'),
          h('input', { className: 'input', value: draft.baseUrl, onInput: (e: Event) => (draft.baseUrl = (e.target as HTMLInputElement).value.trim()) }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '模型名稱（model）'),
          h('input', { className: 'input', value: draft.model, onInput: (e: Event) => (draft.model = (e.target as HTMLInputElement).value.trim()) }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, `API Key（加密存於本專案專用系統 Keyring：${keyringService}，絕不寫入明文檔）`),
          h('input', {
            className: 'input',
            type: 'password',
            placeholder: p.hasKey ? `已設定（${p.keyPreview}），輸入新 Key 以更新 Keyring…` : `貼上 API Key（或設環境變數 ${projEnv}）…`,
            onInput: (e: Event) => (draft.apiKey = (e.target as HTMLInputElement).value),
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, `備用環境變數（本專案預設讀取 ${projEnv}）`),
          h('input', { className: 'input', value: draft.keyEnv, onInput: (e: Event) => (draft.keyEnv = (e.target as HTMLInputElement).value.trim()) }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '溫度（temperature，劇本 JSON 建議 0.3–0.6）'),
          h('input', {
            className: 'input',
            type: 'number',
            step: '0.05',
            min: '0',
            max: '2',
            value: String(draft.temperature),
            onInput: (e: Event) => (draft.temperature = Number((e.target as HTMLInputElement).value) || 0.4),
          }),
        ),
      ),
      h('div', { className: 'studio-muted', style: { fontSize: '11.5px', marginTop: '6px' } }, keyHint),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' } },
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: async () => {
              const saved = await saveLlmProviderApi(draft);
              if (!saved.ok || !saved.config) {
                testResult = {
                  ok: false,
                  latencyMs: 0,
                  model: draft.model,
                  reply: '',
                  error: saved.error || '儲存失敗',
                };
                opts.onToast(saved.error || '儲存失敗');
                paintAll();
                return;
              }
              activeId = saved.config.activeId;
              providers = saved.config.providers;
              opts.onJob('儲存 LLM 設定', 'ok', `${draft.name}（${draft.model}）`);
              opts.onToast(`已儲存「${draft.name}」設定`);
              paintAll();
            },
          },
          '💾 儲存設定',
        ),
        h(
          'button',
          {
            className: 'btn btn-sm',
            disabled: testing ? true : undefined,
            onClick: async () => {
              // Save latest edits first; abort test if saving key fails (e.g. keyring not yet installed)
              const saved = await saveLlmProviderApi(draft);
              if (!saved.ok || !saved.config) {
                testResult = {
                  ok: false,
                  latencyMs: 0,
                  model: draft.model,
                  reply: '',
                  error: saved.error || '儲存失敗，未執行測試',
                };
                opts.onToast(saved.error || '儲存失敗');
                paintAll();
                return;
              }
              activeId = saved.config.activeId;
              providers = saved.config.providers;
              testing = true;
              testResult = null;
              paintForm();
              opts.onToast(`正在測試連線至「${draft.name}」…`);
              const res = await testLlmProviderApi(draft.id);
              testing = false;
              testResult = res;
              opts.onJob('LLM 連線測試', res.ok ? 'ok' : 'err', res.ok ? `${draft.name} ${res.latencyMs}ms OK` : `${draft.name}：${res.error}`);
              opts.onToast(res.ok ? `連線成功（${res.latencyMs} ms）！` : `連線失敗：${res.error}`);
              paintAll();
            },
          },
          testing ? '⏳ 測試連線中…' : '⚡ 儲存並測試連線',
        ),
        p.hasKey && p.keySource.startsWith('keyring:')
          ? h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: async () => {
                  const saved = await saveLlmProviderApi({ ...draft, clearKey: true });
                  if (saved.ok && saved.config) {
                    activeId = saved.config.activeId;
                    providers = saved.config.providers;
                    opts.onToast(`已從系統 Keyring 清除「${p.name}」金鑰`);
                    paintAll();
                  }
                },
              },
              '🧹 從 Keyring 移除金鑰',
            )
          : null,
        providers.length > 1
          ? h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: async () => {
                  const next = await deleteLlmProviderApi(p.id);
                  if (next) {
                    activeId = next.activeId;
                    providers = next.providers;
                    selectedId = providers[0]?.id ?? '';
                    opts.onToast(`已刪除供應商：${p.name}`);
                    paintAll();
                  }
                },
              },
              '🗑 刪除',
            )
          : null,
      ),
    );
    if (testBox) formEl.append(testBox);
  };

  const paintAll = () => {
    paintList();
    paintForm();
  };

  const addCustomBtn = h(
    'button',
    {
      className: 'btn btn-sm',
      style: { width: '100%', marginTop: '8px' },
      onClick: async () => {
        const id = `custom_${Date.now().toString(36).slice(-4)}`;
        const saved = await saveLlmProviderApi({
          id,
          name: '自訂 OpenAI 相容端點',
          type: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
          keyEnv: '',
          temperature: 0.4,
        });
        if (saved.ok && saved.config) {
          activeId = saved.config.activeId;
          providers = saved.config.providers;
          selectedId = id;
          testResult = null;
          opts.onToast('已新增自訂 LLM 供應商');
          paintAll();
        }
      },
    },
    '＋ 新增自訂供應商',
  );

  container.append(
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: '240px 1fr', gap: '12px', alignItems: 'start' } },
      h('div', { className: 'studio-card' }, h('h3', null, '雲端與本機 LLM 清單'), listEl, addCustomBtn),
      formEl,
    ),
  );

  // Load initial config from backend
  void fetchLlmConfig().then((cfg) => {
    if (cfg && cfg.providers.length > 0) {
      activeId = cfg.activeId;
      keyringAvailable = cfg.keyringAvailable !== false;
      keyringService = cfg.keyringService || 'battle-forge-studio';
      providers = cfg.providers;
      selectedId = cfg.activeId || cfg.providers[0].id;
    }
    paintAll();
  });
}
