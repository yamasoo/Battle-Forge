import { writeStudioPreviewAudio } from '../../app/previewAudio';
import {
    findStrategicExportViolations,
    validateStrategicCampaignPack,
    type StrategicCampaignPack,
    type TacticalMode,
} from '../../strategy/pack';
import type { DataPack } from '../../types';
import { clearChildren, h } from '../../ui/dom';
import type { StudioServiceEndpoints } from '../services';
import {
    createStarterStrategicPack,
    ensurePackStrategic,
} from '../strategicAiWriter';
import { renderAiAndDoctrineTab } from './strategic/aiDoctrineTab';
import { renderCommandersTab } from './strategic/commandersTab';
import { renderMapTab } from './strategic/mapTab';
import { renderRegionsTab } from './strategic/regionsTab';
import { renderScenariosTab } from './strategic/scenariosTab';
import { strategicUi } from './strategic/state';

export type StrategicSubTab = 'map' | 'regions' | 'commanders' | 'scenarios' | 'ai';

export interface StrategicEditorContext {
  pack: DataPack;
  endpoints: StudioServiceEndpoints;
  aiProviderId: string;
  initialSubTab?: StrategicSubTab;
  onSubTabChange?: (tab: StrategicSubTab) => void;
  onPersist: () => void;
  onToast: (msg: string) => void;
  onJob?: (title: string, status: 'ok' | 'warn' | 'err', detail: string) => void;
}

export function renderStrategicEditor(root: HTMLElement, ctx: StrategicEditorContext): void {
  if (ctx.initialSubTab) {
    strategicUi.activeSubTab = ctx.initialSubTab;
  }
  clearChildren(root);
  const { pack } = ctx;

  const rerender = () => renderStrategicEditor(root, { ...ctx, initialSubTab: undefined });

  // Header + initialization / mode toolbar
  if (!pack.strategic) {
    root.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, '大戰略劇本工坊（Universal Grand Strategy）'),
          h(
            'p',
            { className: 'page-sub' },
            '本專案尚未啟用大戰略層。可一鍵載入跨題材純 JSON 範本（支援 N 勢力、星圖／州郡、武將花名冊、多時期陣位與雙模式會戰交接）。',
          ),
        ),
      ),
      h(
        'div',
        { className: 'card' },
        h('div', { className: 'card-title' }, '選擇起始大戰略範本'),
        h(
          'div',
          { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '8px' } },
          h(
            'button',
            {
              className: 'btn btn-primary',
              onClick: () => {
                pack.strategic = createStarterStrategicPack({
                  title: `${pack.rules.title}・星海雙迴廊`,
                  genre: 'logh_dual',
                  domain: pack.rules.domain,
                  tacticalMode: 'turn_based_fleet',
                });
                pack.rules.tacticalMode = 'turn_based_fleet';
                strategicUi.aiGenre = 'logh_dual';
                strategicUi.statTemplateKey = 'logh10';
                ctx.onPersist();
                ctx.onToast('已建立銀英雙勢力大戰略範本（turn_based_fleet）');
                rerender();
              },
            },
            '＋ 載入銀英雙勢力範本（回合制大艦隊）',
          ),
          h(
            'button',
            {
              className: 'btn',
              onClick: () => {
                pack.strategic = createStarterStrategicPack({
                  title: `${pack.rules.title}・赤壁三國風雲`,
                  genre: 'three_kingdoms',
                  domain: 'land',
                  tacticalMode: 'realtime',
                });
                pack.rules.tacticalMode = 'realtime';
                strategicUi.aiGenre = 'three_kingdoms';
                strategicUi.statTemplateKey = 'three_kingdoms5';
                ctx.onPersist();
                ctx.onToast('已建立三國三勢力大戰略範本（realtime 即時會戰）');
                rerender();
              },
            },
            '＋ 載入三國三勢力範本（BF 即時陸戰）',
          ),
        ),
      ),
    );
    return;
  }

  const strategic: StrategicCampaignPack = ensurePackStrategic(pack);
  if (strategicUi.selectedRegionIdx >= strategic.regions.length) strategicUi.selectedRegionIdx = 0;
  if (strategicUi.selectedScenarioIdx >= strategic.scenarios.length) strategicUi.selectedScenarioIdx = 0;
  const projectKey = `${pack.rules.title}::${strategic.id}`;
  if (strategicUi.lastBoundProjectKey !== projectKey) {
    strategicUi.lastBoundProjectKey = projectKey;
    strategicUi.aiTitle = pack.rules.title || strategic.title;
    strategicUi.aiGenre = strategic.domain === 'land' ? 'three_kingdoms' : 'logh_dual';
    strategicUi.lastDraft = null;
    strategicUi.appliedDraftOnce = false;
  }

  const validationErrors = validateStrategicCampaignPack(strategic);
  const exportViolations = findStrategicExportViolations(strategic);

  const commit = (msg?: string) => {
    pack.rules.tacticalMode = strategic.tacticalMode;
    ctx.onPersist();
    if (msg) ctx.onToast(msg);
  };

  // Top header & quick actions
  root.append(
    h(
      'div',
      { className: 'page-head' },
      h(
        'div',
        null,
        h('h1', { className: 'page-title' }, '大戰略劇本工坊'),
        h(
          'p',
          { className: 'page-sub' },
          `${strategic.title} · ${strategic.factions.length} 勢力 · ${strategic.regions.length} 領地 · ${strategic.commanders.length} 將領 · ${strategic.scenarios.length} 時期劇本`,
        ),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        h(
          'select',
          {
            className: 'select',
            'aria-label': '遭遇戰戰術引擎模式',
            value: strategic.tacticalMode,
            onChange: (e: Event) => {
              strategic.tacticalMode = (e.target as HTMLSelectElement).value as TacticalMode;
              commit(`戰術引擎模式已切換為：${strategic.tacticalMode}`);
              rerender();
            },
          },
          h('option', { value: 'realtime', selected: strategic.tacticalMode === 'realtime' ? true : undefined }, '戰術模式：BF 即時會戰 (realtime)'),
          h('option', { value: 'turn_based_fleet', selected: strategic.tacticalMode === 'turn_based_fleet' ? true : undefined }, '戰術模式：銀英回合大艦隊 (turn_based_fleet)'),
        ),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              const errs = validateStrategicCampaignPack(strategic);
              const expErrs = findStrategicExportViolations(strategic);
              if (errs.length === 0 && expErrs.length === 0) {
                ctx.onJob?.('大戰略驗證', 'ok', 'Schema 與公開匯出合規檢查皆通過（0 錯誤）');
                ctx.onToast('大戰略資料驗證通過（0 錯誤）');
              } else {
                const first = errs[0] ?? expErrs[0];
                ctx.onJob?.('大戰略驗證', 'err', `發現 ${errs.length + expErrs.length} 項問題：${first}`);
                ctx.onToast(`驗證發現問題：${first}`);
              }
            },
          },
          validationErrors.length === 0 && exportViolations.length === 0 ? '✓ 驗證通過' : `⚠ ${validationErrors.length + exportViolations.length} 項問題`,
        ),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              const viol = findStrategicExportViolations(strategic);
              if (viol.length > 0) {
                ctx.onToast(`阻擋公開匯出：${viol[0]}`);
                return;
              }
              const blob = new Blob([JSON.stringify(strategic, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = h('a', { href: url, download: `${strategic.id || 'strategic'}.json` }) as HTMLAnchorElement;
              a.click();
              URL.revokeObjectURL(url);
              ctx.onToast('已匯出純 JSON 大戰略劇本包');
            },
          },
          '⬇ 匯出純 JSON',
        ),
        h(
          'a',
          {
            className: 'btn btn-primary btn-sm',
            href:
              strategic.tacticalMode === 'turn_based_fleet'
                ? './index.html?mode=logh3'
                : './index.html?mode=strategy&from=studio',
            target: '_blank',
            rel: 'noopener',
            onClick: () => {
              ctx.onPersist();
              try {
                localStorage.setItem('bf.studio.strategic.preview.v1', JSON.stringify(strategic));
              } catch {
                // ignore quota errors
              }
              writeStudioPreviewAudio(ctx.pack);
            },
          },
          '▶ 試玩預覽',
        ),
      ),
    ),
  );

  // Sub-tab bar (workflow order: Knowledge/AI first → Map → Regions → Commanders → Scenarios)
  const tabs: Array<{ id: StrategicSubTab; label: string }> = [
    { id: 'ai', label: '① 知識庫與 AI 生成' },
    { id: 'map', label: '② 星圖／州郡拓撲' },
    { id: 'regions', label: '③ 領地與據點表' },
    { id: 'commanders', label: '④ 將領花名冊' },
    { id: 'scenarios', label: '⑤ 時期劇本與陣位' },
  ];

  root.append(
    h(
      'div',
      { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' } },
      ...tabs.map((t) =>
        h(
          'button',
          {
            className: `btn btn-sm ${strategicUi.activeSubTab === t.id ? 'btn-primary' : ''}`,
            onClick: () => {
              strategicUi.activeSubTab = t.id;
              if (ctx.onSubTabChange) {
                ctx.onSubTabChange(t.id);
              } else {
                rerender();
              }
            },
          },
          t.label,
        ),
      ),
    ),
  );

  if (validationErrors.length > 0 || exportViolations.length > 0) {
    root.append(
      h(
        'div',
        { className: 'card', style: { borderColor: 'var(--err)', marginBottom: '12px' } },
        h('strong', null, 'Schema／公開匯出檢查警示'),
        h(
          'ul',
          { style: { margin: '6px 0 0 18px', fontSize: '12px' } },
          ...[...validationErrors, ...exportViolations].slice(0, 6).map((err) => h('li', null, err)),
        ),
      ),
    );
  }

  const body = h('div', null);
  root.append(body);

  if (strategicUi.activeSubTab === 'map') renderMapTab(body, strategic, commit, rerender);
  else if (strategicUi.activeSubTab === 'regions') renderRegionsTab(body, strategic, commit, rerender);
  else if (strategicUi.activeSubTab === 'commanders') renderCommandersTab(body, strategic, commit, rerender);
  else if (strategicUi.activeSubTab === 'scenarios') renderScenariosTab(body, strategic, commit, rerender);
  else renderAiAndDoctrineTab(body, strategic, ctx, commit, rerender);
}
