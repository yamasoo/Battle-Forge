/**
 * Studio page: 系統設定.
 * Moved out of studio/main.ts; shared Studio state is reached through `ctx`.
 */
import { clearChildren, h } from '../../ui/dom';
import { renderLlmSettingsTab } from '../editors/llmSettingsEditor';
import { saveServiceEndpoints } from '../services';
import { renderUpdateSettingsTab } from '../updateCheck';
import type { StudioPageContext } from './context';

// Page-local state, kept across re-renders.
let settingsSubTab: 'llm' | 'services' | 'update' = 'llm';

export function renderSettings(ctx: StudioPageContext): void {
    const tabBar = h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' } });
    const tabBody = h('div');

    const paintSettingsTab = () => {
      clearChildren(tabBar);
      clearChildren(tabBody);
      tabBar.append(
        h(
          'button',
          {
            className: `btn btn-sm ${settingsSubTab === 'llm' ? 'btn-primary' : ''}`,
            onClick: () => {
              settingsSubTab = 'llm';
              paintSettingsTab();
            },
          },
          '🤖 LLM 供應商設定與連線測試（雲端／本機）',
        ),
        h(
          'button',
          {
            className: `btn btn-sm ${settingsSubTab === 'services' ? 'btn-primary' : ''}`,
            onClick: () => {
              settingsSubTab = 'services';
              paintSettingsTab();
            },
          },
          '🔗 跨站服務端點（TX Suite）',
        ),
        h(
          'button',
          {
            className: `btn btn-sm ${settingsSubTab === 'update' ? 'btn-primary' : ''}`,
            onClick: () => {
              settingsSubTab = 'update';
              paintSettingsTab();
            },
          },
          '🔄 版本與更新檢查',
        ),
      );

      if (settingsSubTab === 'llm') {
        renderLlmSettingsTab(tabBody, {
          onToast: ctx.studioToast,
          onJob: (title, status, detail) => ctx.jobs.record(title, status, detail),
        });
        return;
      }

      if (settingsSubTab === 'update') {
        renderUpdateSettingsTab(tabBody, {
          onToast: ctx.studioToast,
          onJob: (title, status, detail) => ctx.jobs.record(title, status, detail),
        });
        return;
      }

      const draft = { ...ctx.endpoints };
      tabBody.append(
        h(
          'div',
          { className: 'card' },
          h('strong', null, 'TX Suite 本機服務端點（嚴格 loopback，對齊 t2x-suite 契約）'),
          h(
            'div',
            { className: 'form-grid' },
            h(
              'div',
              { className: 'field' },
              h('label', null, 'TX Portal 位址（總覽／本地 Wiki）'),
              h('input', { className: 'input', value: draft.portalUrl, onChange: (e: Event) => (draft.portalUrl = (e.target as HTMLInputElement).value.trim()) }),
            ),
            h(
              'div',
              { className: 'field' },
              h('label', null, 'NS 服務位址（Novel Studio 書庫／視覺卡）'),
              h('input', { className: 'input', value: draft.nsUrl, onChange: (e: Event) => (draft.nsUrl = (e.target as HTMLInputElement).value.trim()) }),
            ),
            h(
              'div',
              { className: 'field' },
              h('label', null, 'VN 服務位址（T2VN 美術／語音）'),
              h('input', { className: 'input', value: draft.vnUrl, onChange: (e: Event) => (draft.vnUrl = (e.target as HTMLInputElement).value.trim()) }),
            ),
            h(
              'div',
              { className: 'field' },
              h('label', null, 'AS 服務位址（Audio Studio BGM／OST）'),
              h('input', { className: 'input', value: draft.asUrl, onChange: (e: Event) => (draft.asUrl = (e.target as HTMLInputElement).value.trim()) }),
            ),
            h(
              'div',
              { className: 'field' },
              h('label', null, 'CS 服務位址（Chat Studio 模型／知識庫）'),
              h('input', { className: 'input', value: draft.csUrl, onChange: (e: Event) => (draft.csUrl = (e.target as HTMLInputElement).value.trim()) }),
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px' } },
            h(
              'button',
              {
                className: 'btn btn-primary btn-sm',
                onClick: () => {
                  ctx.endpoints = { ...draft };
                  saveServiceEndpoints(ctx.endpoints);
                  ctx.jobs.record('更新服務設定', 'ok', '已儲存 TX Suite 本機端點設定');
                  ctx.studioToast('已儲存服務端點');
                },
              },
              '儲存端點設定',
            ),
            h(
              'a',
              { className: 'btn btn-sm', href: '#/catalog' },
              '前往跨站資料庫測試連線 →',
            ),
          ),
        ),
      );
    };

    paintSettingsTab();

    ctx.shell.viewEl.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, '服務連線與 LLM 設定'),
          h('p', { className: 'page-sub' }, '設定雲端 LLM（Gemini / OpenAI / Claude / DeepSeek / OpenRouter）與本機 LLM，並測試連線狀態。'),
        ),
      ),
      tabBar,
      tabBody,
    );
  }
