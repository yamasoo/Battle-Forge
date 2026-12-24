import type { DataPack } from '../types';
import { parseDataPack } from '../engine/forgeStore';
import type { RenderOptions } from '../render/renderer';
import { h } from './dom';

export interface SettingsModalParams {
  currentTheme: 'dark' | 'paper';
  renderOptions: RenderOptions;
  currentPack: DataPack;
  onThemeChange: (theme: 'dark' | 'paper') => void;
  onRenderOptionsChange: (opts: RenderOptions) => void;
  formatDistance: (logicalMeters: number) => string;
  onRestart: () => void;
  onImportPack: (pack: DataPack) => void;
  onNotify: (msg: string) => void;
}

export function openSettingsModal(params: SettingsModalParams): void {
  const close = () => backdrop.remove();
  const { minZoomMeters, maxZoomMeters } = params.currentPack.rules;
  const zoomRange = `${params.formatDistance(minZoomMeters)} ↔ ${params.formatDistance(maxZoomMeters)}`;

  const jsonArea = h('textarea', {
    className: 'bf-textarea',
    placeholder: '貼上自訂 DataPack JSON（含 rules / formations / weapons / templates / scenarios）…',
  }) as HTMLTextAreaElement;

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

  const modal = h(
    'div',
    { className: 'bf-modal', onClick: (e: Event) => e.stopPropagation() },
    h(
      'div',
      { className: 'bf-modal-head' },
      h('div', { className: 'bf-modal-title' }, 'Battle-Forge 設定與資料包'),
      h('button', { className: 'bf-icon-btn', onClick: close }, '✕'),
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
      h('div', { className: 'bf-field-label' }, '操作說明'),
      h(
        'div',
        { className: 'bf-field-desc' },
        `拖曳畫面平移、滾輪縮放（${zoomRange}）。點擊我方單位選取；點擊空白處下達航路；點擊敵方單位指定集火目標；右側可切換「全局／跟隨／高光（自動高光鏡頭）」。`,
      ),
    ),
    h(
      'div',
      { className: 'bf-field' },
      h('div', { className: 'bf-field-label' }, 'JSON 資料包匯出／匯入（Data-Driven）'),
      h(
        'div',
        { className: 'bf-btn-row' },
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
}
