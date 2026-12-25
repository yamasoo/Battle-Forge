import type { DataPack } from '../types';
import { parseDataPack } from '../engine/forgeStore';
import { isZipBytes, readBfPackArchive } from '../engine/bfpack';
import type { RenderOptions } from '../render/renderer';
import type { GameSettings } from '../app/settings';
import { h } from './dom';
import { trapModal } from './modal';
import { SHORTCUT_HINTS } from './shortcuts';

export interface SettingsModalParams {
  currentTheme: 'dark' | 'paper';
  renderOptions: RenderOptions;
  currentPack: DataPack;
  gameSettings: GameSettings;
  onThemeChange: (theme: 'dark' | 'paper') => void;
  onRenderOptionsChange: (opts: RenderOptions) => void;
  onGameSettingsChange: (settings: GameSettings) => void;
  formatDistance: (logicalMeters: number) => string;
  onRestart: () => void;
  onImportPack: (pack: DataPack) => void;
  onNotify: (msg: string) => void;
  onShowTutorial?: () => void;
  onClose?: () => void;
}

export function openSettingsModal(params: SettingsModalParams): void {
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
  const { minZoomMeters, maxZoomMeters } = params.currentPack.rules;
  const zoomRange = `${params.formatDistance(minZoomMeters)} ↔ ${params.formatDistance(maxZoomMeters)}`;
  let settings: GameSettings = { ...params.gameSettings };
  const updateSettings = (next: GameSettings) => {
    settings = next;
    params.onGameSettingsChange(next);
  };

  const jsonArea = h('textarea', {
    className: 'bf-textarea',
    placeholder: '貼上自訂 DataPack JSON，或點擊「匯入 .bfpack / .json 檔」…',
  }) as HTMLTextAreaElement;

  const fileInput = h('input', {
    type: 'file',
    accept: '.bfpack,.zip,.json',
    style: { display: 'none' },
    onChange: async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        let parsedPack: DataPack | null = null;
        let errors: string[] = [];
        if (isZipBytes(buf) || file.name.toLowerCase().endsWith('.bfpack')) {
          const res = readBfPackArchive(buf);
          parsedPack = res.pack;
          errors = res.errors;
        } else {
          const text = new TextDecoder('utf-8').decode(buf);
          const res = parseDataPack(JSON.parse(text));
          parsedPack = res.pack;
          errors = res.errors;
        }
        if (!parsedPack) {
          const more = errors.length > 3 ? `（另有 ${errors.length - 3} 項）` : '';
          params.onNotify(`檔案驗證失敗：${errors.slice(0, 3).join('；')}${more}`);
          return;
        }
        params.onImportPack(parsedPack);
        params.onNotify(`已載入資料包：${parsedPack.rules.title}`);
        close();
      } catch (err) {
        params.onNotify(`讀取檔案失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    },
  }) as HTMLInputElement;

  const makeToggle = (label: string, desc: string, checked: boolean, onChange: (v: boolean) => void) => {
    const cb = h('input', {
      type: 'checkbox',
      checked: checked ? true : undefined,
      onChange: (e: Event) => onChange((e.target as HTMLInputElement).checked),
    }) as HTMLInputElement;
    cb.checked = checked;
    return h(
      'div',
      { className: 'bf-field-row' },
      h('div', null, h('div', { className: 'bf-field-label' }, label), h('div', { className: 'bf-field-desc' }, desc)),
      cb,
    );
  };

  const themeToggleBtn = (id: 'dark' | 'paper', label: string) =>
    h(
      'button',
      {
        className: `bf-seg-btn ${params.currentTheme === id ? 'active' : ''}`,
        onClick: () => {
          params.onThemeChange(id);
          close();
        },
      },
      label,
    );

  const makeSlider = (label: string, desc: string, value: number, onInput: (v: number) => void) => {
    const readout = h('span', { className: 'bf-range-value' }, `${Math.round(value * 100)}%`);
    const range = h('input', {
      type: 'range',
      className: 'bf-range',
      min: '0',
      max: '100',
      step: '5',
      'aria-label': label,
      value: String(Math.round(value * 100)),
      onInput: (e: Event) => {
        const next = Number((e.target as HTMLInputElement).value) / 100;
        readout.textContent = `${Math.round(next * 100)}%`;
        onInput(next);
      },
    }) as HTMLInputElement;
    return h(
      'div',
      { className: 'bf-field-row' },
      h('div', null, h('div', { className: 'bf-field-label' }, label), h('div', { className: 'bf-field-desc' }, desc)),
      h('div', { className: 'bf-range-wrap' }, range, readout),
    );
  };

  const modal = h(
    'div',
    { className: 'bf-modal', onClick: (e: Event) => e.stopPropagation() },
    h(
      'div',
      { className: 'bf-modal-head' },
      h('div', { className: 'bf-modal-title' }, 'Battle-Forge 設定與資料包'),
      h('button', { className: 'bf-icon-btn', 'aria-label': '關閉設定', onClick: close }, '✕'),
    ),
    h(
      'div',
      { className: 'bf-field-row' },
      h(
        'div',
        null,
        h('div', { className: 'bf-field-label' }, '介面主題'),
        h('div', { className: 'bf-field-desc' }, '深海戰術深色 / 紙張戰圖淺色（參考 novel-studio）'),
      ),
      h('div', { className: 'bf-glass bf-segmented' }, themeToggleBtn('dark', '深海戰術'), themeToggleBtn('paper', '紙張戰圖')),
    ),
    makeToggle('顯示單位名牌與血條', '於戰場上顯示艦名／番號與結構條', params.renderOptions.showNameplates, (v) => {
      params.onRenderOptionsChange({ ...params.renderOptions, showNameplates: v });
    }),
    makeToggle('顯示主武裝射程圈', '選中單位時繪製最大射程虛線圈', params.renderOptions.showRangeRings, (v) => {
      params.onRenderOptionsChange({ ...params.renderOptions, showRangeRings: v });
    }),
    makeToggle('螢幕邊緣敵情指示', '顯示畫面外敵方主力方位與距離', params.renderOptions.showOffscreenIndicators, (v) => {
      params.onRenderOptionsChange({ ...params.renderOptions, showOffscreenIndicators: v });
    }),
    h(
      'div',
      { className: 'bf-field' },
      h('div', { className: 'bf-field-label' }, '音效與回饋'),
      h('div', { className: 'bf-field-desc' }, '音效以 WebAudio 即時合成（砲擊、魚雷、爆炸、跳彈、UI 點擊），不需下載音檔。'),
      makeSlider('音量', '整體音效音量', settings.volume, (v) => updateSettings({ ...settings, volume: v })),
      makeToggle('靜音', '關閉所有合成音效', settings.muted, (v) => updateSettings({ ...settings, muted: v })),
      makeToggle('擊沉慢動作與鏡頭震動', '擊沉敵我單位時短暫慢動作與鏡頭回饋（0.4 秒）', settings.slowMoOnKill, (v) =>
        updateSettings({ ...settings, slowMoOnKill: v }),
      ),
      makeToggle('重大事件自動暫停', '旗艦沉沒／崩潰或會戰結束時切回 1x 並自動暫停 2 秒', settings.autoPauseOnMajor, (v) =>
        updateSettings({ ...settings, autoPauseOnMajor: v }),
      ),
    ),
    h(
      'div',
      { className: 'bf-field' },
      h('div', { className: 'bf-field-label' }, '操作說明'),
      h(
        'div',
        { className: 'bf-field-desc' },
        `拖曳畫面平移、滾輪或雙指縮放（${zoomRange}）。右下小地圖可點擊跳轉、拖曳平移；游標停在單位上會顯示資訊卡。點擊我方單位選取；點擊空白處下達航路；點擊敵方單位指定集火目標；右側可切換「全局／跟隨／高光（自動高光鏡頭）」。`,
      ),
      params.onShowTutorial
        ? h(
            'button',
            {
              className: 'bf-icon-btn',
              onClick: () => {
                close();
                params.onShowTutorial?.();
              },
            },
            '重看新手教學',
          )
        : null,
    ),
    h(
      'div',
      { className: 'bf-field' },
      h('div', { className: 'bf-field-label' }, '鍵盤快捷鍵'),
      h(
        'div',
        { className: 'bf-field-desc' },
        `Space 開始作戰／暫停 · 1–4 速度（0.5x／1x／2x／5x）· Tab 下一我軍 · F 跟隨 · Home 全局 · ${SHORTCUT_HINTS.pan} 平移 · ${SHORTCUT_HINTS.zoom} 縮放 · Q／E 分隊陣型 · V 分隊／單一指揮 · B 航速 · T 轉折點模式 · R 清除航路 · H 停火 · G AI 接管 · X 態勢 · Del 解除目標 · Esc 關閉轉折點模式。開啟設定視窗時戰鬥會自動暫停。`,
      ),
    ),
    h(
      'div',
      { className: 'bf-field' },
      h('div', { className: 'bf-field-label' }, '資料包匯出／匯入（JSON / .bfpack）'),
      fileInput,
      h(
        'div',
        { className: 'bf-btn-row' },
        h(
          'button',
          {
            className: 'bf-icon-btn',
            onClick: () => fileInput.click(),
          },
          '⬆ 匯入 .bfpack / .json 檔',
        ),
        h(
          'button',
          {
            className: 'bf-icon-btn',
            onClick: () => {
              jsonArea.value = JSON.stringify(params.currentPack, null, 2);
              params.onNotify('已將目前領域資料包載入文字框');
            },
          },
          '載入目前 JSON',
        ),
        h(
          'button',
          {
            className: 'bf-icon-btn',
            onClick: () => {
              const blob = new Blob([JSON.stringify(params.currentPack, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `battle-forge-${params.currentPack.rules.domain}.json`;
              a.click();
              URL.revokeObjectURL(url);
              params.onNotify('已下載 JSON 資料包');
            },
          },
          '下載 JSON',
        ),
        h(
          'button',
          {
            className: 'bf-icon-btn',
            onClick: () => {
              try {
                const { pack: parsed, errors } = parseDataPack(JSON.parse(jsonArea.value));
                if (!parsed) {
                  const more = errors.length > 3 ? `（另有 ${errors.length - 3} 項）` : '';
                  params.onNotify(`資料包有誤：${errors.slice(0, 3).join('；')}${more}`);
                  return;
                }
                if (
                  !window.confirm(
                    '套用匯入 JSON 將覆寫此領域的本機資料包（舊版會保留一份備份）。建議先按「下載 JSON」備份。要繼續嗎？',
                  )
                ) {
                  return;
                }
                params.onImportPack(parsed);
                params.onNotify(`已套用自訂資料包：${parsed.rules.title}`);
                close();
              } catch (err) {
                params.onNotify(`JSON 解析失敗：${err instanceof Error ? err.message : String(err)}`);
              }
            },
          },
          '套用匯入 JSON',
        ),
      ),
      jsonArea,
    ),
    h(
      'div',
      { className: 'bf-btn-row' },
      h(
        'button',
        {
          className: 'bf-cmd-btn active',
          onClick: () => {
            params.onRestart();
            close();
          },
        },
        '重新開始本場會戰',
      ),
      h('button', { className: 'bf-cmd-btn', onClick: close }, '關閉'),
    ),
  );

  const backdrop = h('div', { className: 'bf-modal-backdrop', onClick: close }, modal);
  document.body.appendChild(backdrop);
  untrap = trapModal(backdrop, { onClose: close });
}
