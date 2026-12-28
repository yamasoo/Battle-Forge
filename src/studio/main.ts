import {
    CURRENT_PACK_FORMAT_VERSION,
    parseDataPack,
    savePackOverride,
} from '../engine/forgeStore';
import { BattleSimulation } from '../engine/simulation';
import { findPublicExportViolations } from '../logh3/rules';
import { findStrategicExportViolations } from '../strategy/pack';
import type { DataPack, DomainId } from '../types';
import { clearChildren, h } from '../ui/dom';
import { installApiTimeouts } from './apiTimeout';
import { initIdbStorage, setStorageErrorHandler, type StorageInitResult } from '../app/storageInit';
import { getStudioStorage, setStudioStorage } from './storageBackend';
import { renderCampaignsEditor } from './editors/campaignsEditor';
import { renderCommandersEditor } from './editors/commandersEditor';
import { renderDeploymentEditor } from './editors/deploymentEditor';
import { fetchLlmConfig, setActiveLlmApi } from './editors/llmSettingsEditor';
import { renderMediaEditor } from './editors/mediaEditor';
import { renderRulesEditor } from './editors/rulesEditor';
import { renderScenariosEditor } from './editors/scenariosEditor';
import { renderSetupWizard } from './editors/setupWizard';
import { renderSharedLibraryEditor } from './editors/sharedLibraryEditor';
import { renderStrategicEditor, type StrategicSubTab } from './editors/strategicEditor';
import { openForkDialog } from './forkDialog';
import {
    fetchSuiteStatus,
} from './integrations';
import { StudioJobsPanel } from './jobsPanel';
import { describePreflightProblems, downloadBfPack, downloadServerExport, fetchExportPreflight, formatBytes } from './packager';
import { renderCatalog } from './pages/catalog';
import type { StudioPageContext } from './pages/context';
import { renderExport } from './pages/export';
import { renderPreview } from './pages/preview';
import { renderSettings } from './pages/settings';
import { renderUnits } from './pages/units';
import { renderWeapons } from './pages/weapons';
import { renderWriter } from './pages/writer';
import {
    createStudioProject,
    deleteStudioProject,
    inferProjectKind,
    isBuiltInProjectId,
    listStudioProjects,
    loadActiveProjectId,
    loadProjectPack,
    migrateLegacyBuiltInSaves,
    resetBuiltInProject,
    saveActiveProjectId,
    saveProjectPack,
    type NewProjectPreset,
    type ProjectKind,
} from './projectStore';
import {
    loadServiceEndpoints,
    parseStudioHash,
    type StudioRouteId,
} from './services';
import {
    fetchDiskSharedAssets,
    hydratePackWithDiskSharedAssets,
    type DiskSharedAssetRecord,
} from './sharedLibrary';
import { mountStudioShell, type NavGroupSpec } from './shell';
import './studio.css';
import { createThemePickerButton } from './themes';
import { createUpdateBadgeButton } from './updateCheck';

/** Works made in 群雄劇本工坊 / 戰棋工坊 (same storage, their own keys), for the project picker. */
function workshopProjects(kind: 'rtk' | 'srpg'): Array<{ id: string; name: string }> {
  try {
    const raw = JSON.parse(getStudioStorage()?.getItem(`bf.${kind}.projects.index.v1`) ?? '[]') as Array<{ id: string; name: string; updatedAt?: string }>;
    return Array.isArray(raw) ? [...raw].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')) : [];
  } catch {
    return [];
  }
}

/** Picker / new-project values that open another workshop: ws:<rtk|srpg>:<id|new|demo>. */
function workshopHref(value: string, name = ''): string | null {
  const m = /^ws:(rtk|srpg):(.+)$/.exec(value);
  if (!m) return null;
  const [, kind, what] = m;
  if (kind === 'srpg' && what === 'demo') return './srpg.html';
  if (kind === 'rtk' && what === 'demo') return './campaignlab.html';
  const page = kind === 'rtk' ? './rtk-studio.html' : './srpg-studio.html';
  if (what === 'new') return `${page}?new=1${name.trim() ? `&name=${encodeURIComponent(name.trim())}` : ''}`;
  return `${page}?project=${encodeURIComponent(what)}`;
}

function studioToast(msg: string): void {
  const el = h('div', { className: 'studio-toast' }, msg);
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 2200);
}

let storageInit: StorageInitResult = { store: null, migrated: 0 };

function bootstrapStudio(): void {
  const root = document.getElementById('studio-app');
  if (!root) return;

  // Move copies of built-in templates saved by older versions into their own projects, so the
  // templates themselves show the current bundled art and music again.
  const migratedLegacy = migrateLegacyBuiltInSaves();
  let activeProjectId: string = loadActiveProjectId();
  let pack: DataPack = loadProjectPack(activeProjectId);
  let diskSharedCache: DiskSharedAssetRecord[] = [];
  let currentDomain: DomainId = pack.rules.domain;
  let previewScenarioId = pack.scenarios[0]?.id ?? '';
  let editingUnitId = Object.keys(pack.templates)[0] ?? '';
  let editingWeaponId = Object.keys(pack.weapons)[0] ?? '';
  let endpoints = loadServiceEndpoints();
  let newProjFormOpen = false;
  let newProjName = '';
  let newProjPreset: NewProjectPreset = 'space_opera_land';

  const applyBuiltInSharedHydration = () => {
    if (!isBuiltInProjectId(activeProjectId) || diskSharedCache.length === 0) return;
    const res = hydratePackWithDiskSharedAssets(pack, diskSharedCache);
    if (res.backgrounds > 0 || res.bgm > 0 || res.portraits > 0) {
      savePackOverride(pack.rules.domain, pack);
    }
  };

  const syncFromPack = () => {
    currentDomain = pack.rules.domain;
    previewScenarioId = pack.scenarios[0]?.id ?? '';
    editingUnitId = Object.keys(pack.templates)[0] ?? '';
    editingWeaponId = Object.keys(pack.weapons)[0] ?? '';
  };

  const domainSelect = h('select', {
    className: 'select',
    'aria-label': '切換獨立專案',
    onChange: (e: Event) => {
      const nextId = (e.target as HTMLSelectElement).value;
      // 群雄劇本 and 戰棋 works live in their own workshops: open them there.
      const ws = workshopHref(nextId);
      if (ws) {
        (e.target as HTMLSelectElement).value = activeProjectId;
        window.location.href = ws;
        return;
      }
      activeProjectId = nextId;
      saveActiveProjectId(activeProjectId);
      pack = loadProjectPack(activeProjectId);
      resetHistory();
      applyBuiltInSharedHydration();
      savePackOverride(pack.rules.domain, pack);
      syncFromPack();
      refreshProjectPicker();
      syncNavForCurrentProject();
      const curRoute = parseStudioHash(window.location.hash);
      const kind = inferProjectKind(pack);
      if (kind === 'strategic' && TACTICAL_ONLY_ROUTES.has(curRoute)) {
        window.location.hash = '#/strategic-map';
      } else if (kind === 'tactical' && STRATEGIC_ONLY_ROUTES.has(curRoute)) {
        window.location.hash = '#/overview';
      }
      studioToast(`已切換至${kind === 'strategic' ? '大戰略' : '戰術'}專案：${pack.rules.title}`);
      renderCurrentRoute();
    },
  }) as HTMLSelectElement;

  const projectActionsRow = h('div', { style: { display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' } });
  const newProjFormBox = h('div', { style: { display: 'none', marginTop: '8px', padding: '8px', borderRadius: '8px', border: '1px solid var(--line)', background: 'var(--bg-sunken, rgba(0,0,0,0.05))' } });

  const refreshProjectPicker = () => {
    const projects = listStudioProjects();
    clearChildren(domainSelect);
    const tacticalProjects = projects.filter((p) => p.projectKind !== 'strategic');
    const strategicProjects = projects.filter((p) => p.projectKind === 'strategic');

    const tacGroup = h('optgroup', { label: '🎯 戰術戰役專案' });
    for (const p of tacticalProjects) {
      const prefix = p.builtIn ? '[內建] ' : '★ ';
      tacGroup.appendChild(
        h(
          'option',
          { value: p.id, selected: p.id === activeProjectId ? true : undefined },
          `${prefix}${p.name}（${p.scenarioCount} 戰）`,
        ),
      );
    }
    const stratGroup = h('optgroup', { label: '🗺️ 大戰略專案' });
    for (const p of strategicProjects) {
      const prefix = p.builtIn ? '[內建] ' : '★ ';
      const detail = p.regionCount ? `${p.regionCount} 領地・${p.scenarioCount} 劇本` : `${p.scenarioCount} 劇本`;
      stratGroup.appendChild(
        h(
          'option',
          { value: p.id, selected: p.id === activeProjectId ? true : undefined },
          `${prefix}${p.name}（${detail}）`,
        ),
      );
    }
    const rtkGroup = h('optgroup', { label: '🏯 群雄劇本（三國線・在群雄劇本工坊編輯）' });
    for (const m of workshopProjects('rtk')) rtkGroup.appendChild(h('option', { value: `ws:rtk:${m.id}` }, `★ ${m.name} ↗`));
    rtkGroup.appendChild(h('option', { value: 'ws:rtk:new' }, '＋ 新的群雄劇本… ↗'));
    rtkGroup.appendChild(h('option', { value: 'ws:rtk:demo' }, '▶ 試玩內建劇本：194 群雄割據 ↗'));
    const srpgGroup = h('optgroup', { label: '⚔ 戰棋作品（英傑傳式・在戰棋工坊編輯）' });
    for (const m of workshopProjects('srpg')) srpgGroup.appendChild(h('option', { value: `ws:srpg:${m.id}` }, `★ ${m.name} ↗`));
    srpgGroup.appendChild(h('option', { value: 'ws:srpg:new' }, '＋ 新的戰棋作品… ↗'));
    srpgGroup.appendChild(h('option', { value: 'ws:srpg:demo' }, '▶ 試玩內建示範：桃園英傑傳 ↗'));
    domainSelect.append(tacGroup, stratGroup, rtkGroup, srpgGroup);
    domainSelect.value = activeProjectId;

    clearChildren(projectActionsRow);
    projectActionsRow.appendChild(
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          style: { flex: '1' },
          onClick: () => {
            newProjFormOpen = !newProjFormOpen;
            newProjFormBox.style.display = newProjFormOpen ? 'block' : 'none';
          },
        },
        '＋ 新增獨立專案',
      ),
    );
    if (!isBuiltInProjectId(activeProjectId)) {
      projectActionsRow.appendChild(
        h(
          'button',
          {
            className: 'btn btn-sm',
            title: '刪除此自訂專案',
            onClick: () => {
              const title = pack.rules.title;
              if (deleteStudioProject(activeProjectId)) {
                activeProjectId = loadActiveProjectId();
                pack = loadProjectPack(activeProjectId);
                resetHistory();
                savePackOverride(pack.rules.domain, pack);
                syncFromPack();
                refreshProjectPicker();
                syncNavForCurrentProject();
                studioToast(`已刪除專案：${title}`);
                renderCurrentRoute();
              }
            },
          },
          '🗑',
        ),
      );
    } else {
      projectActionsRow.appendChild(
        h(
          'button',
          {
            className: 'btn btn-sm',
            title: '重置此內建專案為最新預設（載入最新史實戰役與將領技能）',
            onClick: () => {
              const fresh = resetBuiltInProject(activeProjectId);
              if (!fresh) return;
              pack = fresh;
              resetHistory();
              syncFromPack();
              refreshProjectPicker();
              syncNavForCurrentProject();
              studioToast(`已重置內建專案：${pack.rules.title}`);
              renderCurrentRoute();
            },
          },
          '↺',
        ),
      );
    }
  };

  newProjFormBox.append(
    h(
      'div',
      { className: 'field' },
      h('label', null, '新專案名稱'),
      h('input', {
        className: 'input',
        placeholder: '例如：三國北伐／銀英帝國軍篇',
        onInput: (e: Event) => (newProjName = (e.target as HTMLInputElement).value),
      }),
    ),
    h(
      'div',
      { className: 'field', style: { marginTop: '6px' } },
      h('label', null, '專案類型與起始範本'),
      h(
        'select',
        {
          className: 'select',
          onChange: (e: Event) => (newProjPreset = (e.target as HTMLSelectElement).value as NewProjectPreset),
        },
        h(
          'optgroup',
          { label: '🎯 戰術戰役專案' },
          h('option', { value: 'space_opera_land' }, '宇宙殼×陸戰陣列（銀英傳風格）'),
          h('option', { value: 'naval' }, '海戰專案（大艦巨砲）'),
          h('option', { value: 'land' }, '地面會戰專案（步騎砲）'),
          h('option', { value: 'space' }, '純宇宙戰專案（星海艦隊）'),
        ),
        h(
          'optgroup',
          { label: '🗺️ 大戰略專案' },
          h('option', { value: 'strategic_three_kingdoms' }, '三國式大戰略（多勢力×即時陸戰）'),
          h('option', { value: 'strategic_logh_turn' }, '銀英式大戰略（雙迴廊×回合艦隊）'),
          h('option', { value: 'strategic_space_realtime' }, '星海大戰略（即時宇宙會戰）'),
        ),
        h(
          'optgroup',
          { label: '🏯 三國線・⚔ 戰棋線（各自的工坊）' },
          h('option', { value: 'ws:rtk:new' }, '群雄劇本（城市・勢力・武將・事件）↗'),
          h('option', { value: 'ws:srpg:new' }, '戰棋作品（英傑傳式關卡）↗'),
        ),
        h(
          'optgroup',
          { label: '其他' },
          h('option', { value: 'clone_current' }, '複製目前開啟的專案'),
        ),
      ),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '6px', marginTop: '8px' } },
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: () => {
            const ws = workshopHref(newProjPreset, newProjName);
            if (ws) {
              window.location.href = ws;
              return;
            }
            let created: ReturnType<typeof createStudioProject>;
            try {
              created = createStudioProject({
                name: newProjName || '新獨立專案',
                preset: newProjPreset,
                currentPack: pack,
              });
            } catch (err) {
              studioToast(describeSaveError(err instanceof Error ? err.message : String(err)));
              return;
            }
            activeProjectId = created.meta.id;
            pack = created.pack;
            resetHistory();
            syncFromPack();
            newProjFormOpen = false;
            newProjFormBox.style.display = 'none';
            refreshProjectPicker();
            syncNavForCurrentProject();
            const isStrat = created.meta.projectKind === 'strategic';
            jobs.record(
              isStrat ? '建立大戰略專案' : '建立戰術專案',
              'ok',
              `${created.meta.name}（${isStrat ? `${created.meta.regionCount ?? 0} 領地` : `${created.meta.scenarioCount} 戰`}）`,
            );
            studioToast(
              isStrat
                ? `已建立大戰略專案：${created.meta.name}，請先掛載知識庫並以 AI 生成勢力與領地`
                : `已建立戰術專案：${created.meta.name}，已開啟開戰引導精靈`,
            );
            window.location.hash = isStrat ? '#/strategic-ai' : '#/wizard';
            renderCurrentRoute();
          },
        },
        '建立並開啟',
      ),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            newProjFormOpen = false;
            newProjFormBox.style.display = 'none';
          },
        },
        '取消',
      ),
    ),
  );
  refreshProjectPicker();

  const TACTICAL_ONLY_ROUTES: Set<StudioRouteId> = new Set([
    'wizard',
    'scenarios',
    'deploy',
    'campaigns',
    'commanders',
    'writer',
  ]);
  const STRATEGIC_ONLY_ROUTES: Set<StudioRouteId> = new Set([
    'strategic',
    'strategic-map',
    'strategic-regions',
    'strategic-commanders',
    'strategic-scenarios',
    'strategic-ai',
  ]);

  const buildNavGroupsForProject = (kind: ProjectKind): NavGroupSpec[] => {
    const commonPublishAndGlobal: NavGroupSpec[] = [
      {
        title: '檢查與發布',
        scope: 'project',
        accent: 'publish',
        items: [{ id: 'export', label: '驗證與打包匯出', href: '#/export' }],
      },
      {
        title: '跨專案資源與系統',
        scope: 'global',
        accent: 'global',
        items: [
          { id: 'shared', label: '全區共用素材庫', href: '#/shared', badge: 'LIB' },
          { id: 'catalog', label: '跨站資料庫（NS／VN／AS）', href: '#/catalog', badge: 'TX' },
          { id: 'settings', label: '服務連線與設定', href: '#/settings' },
        ],
      },
    ];

    if (kind === 'strategic') {
      return [
        {
          title: '大戰略編排',
          scope: 'project',
          accent: 'primary',
          items: [
            { id: 'overview', label: '專案總覽', href: '#/overview' },
            { id: 'strategic-ai', label: '知識庫與 AI 生成', href: '#/strategic-ai', badge: 'STEP 1' },
            { id: 'strategic-map', label: '星圖／戰略地圖', href: '#/strategic-map', badge: 'MAP' },
            { id: 'strategic-regions', label: '領地與要塞據點', href: '#/strategic-regions' },
            { id: 'strategic-commanders', label: '戰略將領名冊', href: '#/strategic-commanders' },
            { id: 'strategic-scenarios', label: '多劇本開局配置', href: '#/strategic-scenarios' },
            { id: 'preview', label: '內嵌 Runtime 試玩', href: '#/preview', badge: 'Live' },
          ],
        },
        {
          title: '會戰兵種與視聽',
          scope: 'project',
          accent: 'craft',
          items: [
            { id: 'units', label: '單位設計（DIY）', href: '#/units' },
            { id: 'weapons', label: '武器圖鑑', href: '#/weapons' },
            { id: 'media', label: '美術與音樂', href: '#/media', badge: 'AV' },
            { id: 'rules', label: '外殼與物理規則', href: '#/rules' },
          ],
        },
        ...commonPublishAndGlobal,
      ];
    }

    return [
      {
        title: '戰役編排',
        scope: 'project',
        accent: 'primary',
        items: [
          { id: 'overview', label: '專案總覽', href: '#/overview' },
          { id: 'wizard', label: '開戰引導精靈', href: '#/wizard', badge: 'STEP 1' },
          { id: 'scenarios', label: '戰役與劇本', href: '#/scenarios' },
          { id: 'deploy', label: '視覺化佈陣', href: '#/deploy', badge: 'MAP' },
          { id: 'campaigns', label: '戰役章節串聯', href: '#/campaigns' },
          { id: 'preview', label: '內嵌 Runtime 試玩', href: '#/preview', badge: 'Live' },
        ],
      },
      {
        title: '兵種與視聽',
        scope: 'project',
        accent: 'craft',
        items: [
          { id: 'commanders', label: '雙層將領', href: '#/commanders' },
          { id: 'units', label: '單位設計（DIY）', href: '#/units' },
          { id: 'weapons', label: '武器圖鑑', href: '#/weapons' },
          { id: 'media', label: '美術與音樂', href: '#/media', badge: 'AV' },
          { id: 'rules', label: '外殼與物理規則', href: '#/rules' },
          { id: 'writer', label: 'AI 編劇工坊', href: '#/writer', badge: 'AI' },
        ],
      },
      ...commonPublishAndGlobal,
    ];
  };

  const navGroups: NavGroupSpec[] = buildNavGroupsForProject(inferProjectKind(pack));

  const themeBtn = createThemePickerButton((t) => {
    studioToast(`已切換配色主題：${t.name}`);
  });

  const topProvSelect = h('select', {
    className: 'select top-prov-select',
    title: '快速切換預設 LLM 執行者（對齊 NS 頂列）',
    'aria-label': '快速切換 LLM 執行者',
    onChange: async (e: Event) => {
      const pid = (e.target as HTMLSelectElement).value;
      topProvSelect.title = topProvSelect.selectedOptions[0]?.textContent ?? '';
      if (!pid) return;
      const res = await setActiveLlmApi(pid);
      if (res) {
        aiProviderId = res.activeId;
        const chosen = res.providers.find((p) => p.id === res.activeId);
        studioToast(`預設 LLM 已切換為：${chosen?.name ?? pid}`);
      }
    },
  }) as HTMLSelectElement;
  topProvSelect.append(h('option', { value: '' }, 'LLM：離線／未連線'));

  const refreshTopLlmPicker = () => {
    void fetchLlmConfig().then((cfg) => {
      if (!cfg || cfg.providers.length === 0) return;
      clearChildren(topProvSelect);
      for (const p of cfg.providers) {
        topProvSelect.append(
          h(
            'option',
            { value: p.id, selected: p.id === cfg.activeId ? true : undefined },
            `${p.name}${p.model ? ` · ${p.model}` : ''}`,
          ),
        );
      }
      topProvSelect.value = cfg.activeId;
      // The select is narrow; show the full provider · model name on hover.
      topProvSelect.title = topProvSelect.selectedOptions[0]?.textContent ?? '';
      if (!aiProviderId) aiProviderId = cfg.activeId;
    });
  };
  refreshTopLlmPicker();

  const navFoot = h(
    'div',
    { className: 'nav-foot-links' },
    h('a', { href: './index.html', target: '_blank', rel: 'noopener' }, '獨立開啟遊戲'),
    h('a', { href: 'https://github.com/yamasoo/Battle-Forge', target: '_blank', rel: 'noopener', title: 'GitHub 專案' }, 'GitHub'),
    h('a', { href: endpoints.portalUrl, target: '_blank', rel: 'noopener' }, 'Portal'),
    h('a', { href: endpoints.nsUrl, target: '_blank', rel: 'noopener' }, 'NS'),
    h('a', { href: endpoints.vnUrl, target: '_blank', rel: 'noopener' }, 'VN'),
    h('a', { href: endpoints.asUrl, target: '_blank', rel: 'noopener' }, 'AS'),
    h('a', { href: endpoints.csUrl, target: '_blank', rel: 'noopener' }, 'CS'),
    createUpdateBadgeButton(),
  );

  // Undo / redo of project edits (snapshots taken each time the pack is saved).
  const undoBtn = h(
    'button',
    { className: 'btn btn-sm', title: '復原上一步（Ctrl+Z）', 'aria-label': '復原', disabled: true, onClick: () => undoProjectEdit() },
    '↶ 復原',
  ) as HTMLButtonElement;
  const redoBtn = h(
    'button',
    { className: 'btn btn-sm', title: '重做（Ctrl+Y 或 Ctrl+Shift+Z）', 'aria-label': '重做', disabled: true, onClick: () => redoProjectEdit() },
    '↷ 重做',
  ) as HTMLButtonElement;

  const shell = mountStudioShell({
    root,
    navHead: h(
      'div',
      { className: 'field' },
      h('label', null, '獨立專案管理'),
      domainSelect,
      projectActionsRow,
      newProjFormBox,
      // 三國戰略劇本有自己的資料格式與流程，放在獨立頁面，不與戰術／大戰略專案混在一起。
      h('label', { style: { display: 'block', marginTop: '12px' } }, '三國線・戰棋線工坊（也可從上方選單直接開作品）'),
      h(
        'a',
        {
          href: './rtk-studio.html',
          className: 'btn btn-sm',
          style: { display: 'block', marginTop: '8px', textAlign: 'center', textDecoration: 'none' },
          title: '三國線（城市、武將、事件）劇本在獨立的群雄劇本工坊製作，資料與這裡的專案分開存放',
        },
        '🏯 群雄劇本工坊（城市・勢力・武將・事件）→',
      ),
      h(
        'a',
        {
          href: './srpg.html',
          className: 'btn btn-sm',
          style: { display: 'block', marginTop: '6px', textAlign: 'center', textDecoration: 'none' },
          title: '戰棋線（英傑傳式）示範：等級、兵種升階、寶物、關卡推進',
        },
        '⚔ 戰棋試玩（桃園英傑傳）→',
      ),
      h(
        'a',
        {
          href: './srpg-studio.html',
          className: 'btn btn-sm',
          style: { display: 'block', marginTop: '6px', textAlign: 'center', textDecoration: 'none' },
          title: '戰棋（英傑傳式）作品在獨立的戰棋工坊製作：名冊、章節、地圖配置、對話',
        },
        '🗺 戰棋工坊（英傑傳式作品）→',
      ),
    ),
    navGroups,
    navFoot,
    topRight: h(
      'div',
      { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
      undoBtn,
      redoBtn,
      h('a', { className: 'btn btn-primary btn-sm', href: '#/preview' }, '▶ 內嵌試玩'),
      themeBtn,
      h('a', { className: 'btn btn-sm', href: endpoints.portalUrl, target: '_blank', rel: 'noopener', title: '開啟 TX Suite Portal' }, 'Portal ↗'),
      topProvSelect,
    ),
  });

  const syncNavForCurrentProject = () => {
    const kind = inferProjectKind(pack);
    const label = kind === 'strategic' ? '🗺️ 目前大戰略專案專屬' : '🎯 目前戰術專案專屬';
    shell.setNavGroups(buildNavGroupsForProject(kind), label);
  };
  syncNavForCurrentProject();

  const jobs = new StudioJobsPanel(shell.panelEl);
  if (storageInit.store) {
    if (storageInit.migrated > 0) {
      jobs.record('專案儲存位置', 'ok', `已把 ${storageInit.migrated} 筆專案資料從 localStorage（約 5 MB 上限）搬到 IndexedDB，容量不再受 5 MB 限制。`);
    }
  } else if (storageInit.fallbackReason) {
    jobs.record('專案儲存位置', 'err', `無法使用 IndexedDB（${storageInit.fallbackReason}），暫時改用 localStorage，容量約 5 MB。`);
  }
  setStorageErrorHandler((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    jobs.record('本機儲存（IndexedDB）', 'err', msg);
    showSaveErrorBanner(describeSaveError(msg));
  });
  if (migratedLegacy.length > 0) {
    jobs.record(
      '整理舊版內建範本存檔',
      'ok',
      `舊版直接改過的內建範本已移到獨立專案：${migratedLegacy.join('、')}。內建範本已恢復成新版（含內建 MP3 與美術）。`,
    );
    setTimeout(
      () => studioToast(`已把 ${migratedLegacy.length} 份舊版內建範本存檔移成獨立專案（名稱含「舊版存檔」），內建範本已恢復新版素材`),
      600,
    );
  }

  const runValidate = () => {
    const { errors } = parseDataPack(pack);
    if (errors.length === 0) {
      jobs.record('DataPack 驗證', 'ok', `${pack.rules.title} 通過全部契約檢查（0 錯誤）。`);
      studioToast('DataPack 驗證通過');
    } else {
      jobs.record('DataPack 驗證', 'err', `發現 ${errors.length} 項錯誤：${errors[0]}`);
      studioToast(`驗證失敗：${errors[0]}`);
    }
  };

  const runQuickBalance = () => {
    const scen = pack.scenarios[0];
    if (!scen) return;
    let blueWins = 0;
    let redWins = 0;
    let draws = 0;
    for (const seed of [1, 2, 3, 4]) {
      const sim = new BattleSimulation(pack, scen, seed);
      for (let i = 0; i < 60 * 30 * 6; i++) {
        sim.step(1 / 30);
        if (sim.outcome) break;
      }
      if (sim.outcome?.winner === 'blue') blueWins++;
      else if (sim.outcome?.winner === 'red') redWins++;
      else draws++;
    }
    const status = Math.abs(blueWins - redWins) <= 2 ? 'ok' : 'warn';
    jobs.record(
      '4-Seed 平衡快測',
      status,
      `${scen.name}：我方 ${blueWins} 勝 / 敵方 ${redWins} 勝 / 平手 ${draws}`,
    );
    studioToast(`平衡快測完成：藍 ${blueWins} / 紅 ${redWins}`);
  };

  const collectExportSafetyViolations = (): string[] => [
    ...(pack.strategic ? findStrategicExportViolations(pack.strategic) : []),
    ...(pack.logh3 ? findPublicExportViolations(pack.logh3) : []),
  ];

  const downloadPackJson = () => {
    const { errors } = parseDataPack(pack);
    const safety = collectExportSafetyViolations();
    if (errors.length > 0 || safety.length > 0) {
      const first = errors[0] ?? safety[0];
      jobs.record('打包匯出', 'err', `匯出中止：${first}`);
      studioToast(`匯出中止：${first}`);
      return;
    }
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `battle-forge-${pack.rules.domain}.json`;
    a.click();
    URL.revokeObjectURL(url);
    jobs.record('匯出 JSON 資料包', 'ok', `已下載 battle-forge-${pack.rules.domain}.json`);
    studioToast('已下載 JSON 資料包');
  };

  const exportBfPack = () => {
    const { errors } = parseDataPack(pack);
    const safety = collectExportSafetyViolations();
    if (errors.length > 0 || safety.length > 0) {
      const first = errors[0] ?? safety[0];
      jobs.record('匯出 .bfpack', 'err', `匯出中止：${first}`);
      studioToast(`匯出中止：${first}`);
      return;
    }
    const { filename, bytes } = downloadBfPack(pack);
    jobs.record('匯出 .bfpack', 'ok', `已下載 ${filename}（${Math.round(bytes / 1024)} KB）`);
    studioToast(`已下載 ${filename}`);
  };

  const exportOfflinePackage = async (kind: 'single-html' | 'offline-zip' | 'portable-zip') => {
    const label =
      kind === 'single-html'
        ? '單檔離線 HTML'
        : kind === 'portable-zip'
          ? '可攜遊戲資料夾 ZIP'
          : '純 Runtime 靜態 ZIP';
    const { errors } = parseDataPack(pack);
    if (errors.length > 0) {
      jobs.record(`匯出${label}`, 'err', `匯出中止：${errors[0]}`);
      studioToast('驗證未通過，請先修正錯誤');
      return;
    }
    const exportPack = {
      ...pack,
      formatVersion: pack.formatVersion ?? CURRENT_PACK_FORMAT_VERSION,
    };
    // Preflight: say how big the file will be and what it will lack, before building it.
    const pf = await fetchExportPreflight(exportPack);
    if (pf) {
      const problems = describePreflightProblems(pf);
      jobs.record(
        `匯出前檢查（${label}）`,
        problems.length ? 'err' : 'ok',
        `約 ${formatBytes(pf.estimatedBytes)}，內嵌 ${pf.inlined} 個素材${pf.localOnlyStripped ? `，略過 ${pf.localOnlyStripped} 個本機限定素材` : ''}${problems.length ? `。${problems.join('；')}` : '，沒有缺少的素材'}`,
      );
      if (problems.length && !window.confirm(`匯出前檢查發現：\n\n• ${problems.join('\n• ')}\n\n仍要繼續匯出嗎？`)) {
        studioToast('已取消匯出');
        return;
      }
    }
    const res = await downloadServerExport(kind, exportPack);
    if (!res.ok) {
      jobs.record(`匯出${label}`, 'err', res.error ?? '匯出失敗');
      studioToast(res.error ?? '匯出失敗');
      return;
    }
    jobs.record(`匯出${label}`, 'ok', `已下載 ${res.filename ?? label}（不含工坊與金鑰）`);
    studioToast(`已下載 ${res.filename ?? label}`);
  };

  jobs.setActions([
    h('button', { className: 'btn btn-sm', onClick: runValidate }, '✓ 執行 DataPack 驗證'),
    h('button', { className: 'btn btn-sm', onClick: runQuickBalance }, '⚖ 跑 4-Seed 平衡快測'),
    h('button', { className: 'btn btn-primary btn-sm', onClick: exportBfPack }, '⬇ 匯出 .bfpack'),
    h('button', { className: 'btn btn-sm', onClick: () => void exportOfflinePackage('single-html') }, '⬇ 單檔離線 HTML'),
    h('button', { className: 'btn btn-sm', onClick: () => void exportOfflinePackage('portable-zip') }, '⬇ 可攜資料夾 ZIP'),
    h('button', { className: 'btn btn-sm', onClick: () => void exportOfflinePackage('offline-zip') }, '⬇ 靜態離線 ZIP'),
  ]);

  const forkCurrentBuiltInProject = () => {
    requestBuiltInFork(pack, 'manual');
  };

  const deleteCurrentCustomProject = () => {
    if (isBuiltInProjectId(activeProjectId)) {
      studioToast('系統內建範本不可刪除');
      return;
    }
    const curName = pack.rules.title || activeProjectId;
    if (typeof window !== 'undefined' && !window.confirm(`確定要永久刪除獨立專案「${curName}」嗎？此動作無法復原。`)) {
      return;
    }
    const ok = deleteStudioProject(activeProjectId);
    if (!ok) {
      studioToast('刪除專案失敗');
      return;
    }
    const fallback = listStudioProjects()[0];
    activeProjectId = fallback?.id ?? 'builtin_naval';
    pack = loadProjectPack(activeProjectId);
    resetHistory();
    syncFromPack();
    refreshProjectPicker();
    syncNavForCurrentProject();
    jobs.record('刪除獨立專案', 'ok', `已刪除「${curName}」`);
    studioToast(`已刪除獨立專案：${curName}`);
    window.location.hash = '#/overview';
    renderCurrentRoute();
  };

  /**
   * Built-in templates are read-only. When the user edits one (or presses the copy button),
   * ask first: explain that a copy will be made, let them name it, and only then create it.
   * Cancelling an edit throws the change away and reloads the untouched template.
   */
  let forkDialogOpen = false;
  let pendingForkPack: DataPack | null = null;
  function requestBuiltInFork(edited: DataPack, reason: 'edit' | 'manual'): void {
    pendingForkPack = edited;
    if (forkDialogOpen) return; // further edits while the dialog is open just update the pending pack
    forkDialogOpen = true;
    const templateId = activeProjectId;
    const baseName = edited.rules.title || edited.strategic?.title || '內建專案';
    openForkDialog({
      templateName: baseName,
      defaultName: `${baseName}（我的副本）`,
      existingNames: listStudioProjects()
        .filter((p) => !p.builtIn)
        .map((p) => p.name),
      reason,
      onConfirm: (name) => {
        forkDialogOpen = false;
        const source = pendingForkPack ?? edited;
        pendingForkPack = null;
        let created: ReturnType<typeof createStudioProject>;
        try {
          created = createStudioProject({ name, preset: 'clone_current', currentPack: source });
        } catch (err) {
          studioToast(`無法建立副本：${describeSaveError(err instanceof Error ? err.message : String(err))}`);
          return;
        }
        activeProjectId = created.meta.id;
        saveActiveProjectId(activeProjectId);
        pack = created.pack;
        resetHistory();
        syncFromPack();
        refreshProjectPicker();
        syncNavForCurrentProject();
        jobs.record('建立可編輯副本', 'ok', `已從內建範本建立「${created.meta.name}」${reason === 'edit' ? '，並保留剛才的修改' : ''}`);
        studioToast(`已建立副本「${created.meta.name}」，之後的修改都會存在這裡`);
        renderCurrentRoute();
      },
      onCancel: () => {
        forkDialogOpen = false;
        pendingForkPack = null;
        if (reason === 'edit' && activeProjectId === templateId) {
          // Drop the unsaved edit: reload the template exactly as it ships.
          pack = loadProjectPack(activeProjectId);
          applyBuiltInSharedHydration();
          syncFromPack();
          renderCurrentRoute();
          studioToast('已取消，內建範本沒有被修改');
        }
      },
    });
  }

  const HISTORY_LIMIT = 30;
  const HISTORY_BYTE_BUDGET = 48 * 1024 * 1024;
  const history = { projectId: '', last: '', undo: [] as string[], redo: [] as string[] };
  const updateHistoryButtons = () => {
    undoBtn.disabled = history.undo.length === 0;
    redoBtn.disabled = history.redo.length === 0;
  };
  function resetHistory(): void {
    history.projectId = activeProjectId;
    history.last = '';
    history.undo = [];
    history.redo = [];
    updateHistoryButtons();
  }
  const trimHistory = () => {
    while (history.undo.length > HISTORY_LIMIT) history.undo.shift();
    let bytes = history.undo.reduce((n, x) => n + x.length, 0) + history.redo.reduce((n, x) => n + x.length, 0);
    while (bytes > HISTORY_BYTE_BUDGET && history.undo.length > 1) bytes -= history.undo.shift()!.length;
  };

  /**
   * A failed save must not disappear like a toast: the edit is only in memory. Keep a banner
   * on screen until a save succeeds, with a one-click backup download.
   */
  let saveErrorBanner: HTMLElement | null = null;
  function hideSaveErrorBanner(): void {
    saveErrorBanner?.remove();
    saveErrorBanner = null;
  }
  function showSaveErrorBanner(
    message: string,
    opts: { title?: string; backupActions?: boolean } = {},
  ): void {
    hideSaveErrorBanner();
    const backup = opts.backupActions !== false;
    saveErrorBanner = h(
      'div',
      { className: 'save-error-banner', role: 'alert' },
      h('strong', null, opts.title ?? '⚠ 這次修改還沒存進瀏覽器'),
      h('span', null, message),
      backup
        ? h(
            'button',
            { type: 'button', className: 'btn btn-sm btn-primary', onClick: () => downloadBfPack(pack) },
            '⬇ 先下載 .bfpack 備份',
          )
        : null,
      backup ? h('button', { type: 'button', className: 'btn btn-sm', onClick: () => persistPack() }, '再試一次') : null,
      h('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-label': '關閉提示', onClick: hideSaveErrorBanner }, '✕'),
    );
    document.body.appendChild(saveErrorBanner);
  }

  /** Friendlier wording for the browser's storage-full error. */
  function describeSaveError(error: string | undefined): string {
    const raw = error ?? '未知錯誤';
    if (/quota|exceeded|storage.*full/i.test(raw)) {
      return '瀏覽器儲存空間已滿（每個網站約 5 MB）。請把大型圖片改存到「全區共用素材庫」（存在磁碟），或先匯出 .bfpack 備份後刪除不用的專案。';
    }
    return raw;
  }

  const persistPack = (opts: { recordHistory?: boolean } = {}) => {
    if (isBuiltInProjectId(activeProjectId)) {
      requestBuiltInFork(pack, 'edit');
      return;
    }
    if (history.projectId !== activeProjectId) resetHistory();
    const before = history.last || JSON.stringify(loadProjectPack(activeProjectId));
    const res = saveProjectPack(activeProjectId, pack);
    if (!res.ok) {
      jobs.record('本機儲存', 'err', describeSaveError(res.error));
      showSaveErrorBanner(describeSaveError(res.error));
      refreshProjectPicker();
      return;
    }
    hideSaveErrorBanner();
    const after = JSON.stringify(pack);
    if (opts.recordHistory !== false && before !== after) {
      history.undo.push(before);
      history.redo = [];
      trimHistory();
    }
    history.last = after;
    updateHistoryButtons();
    refreshProjectPicker();
  };

  const applyHistorySnapshot = (snapshot: string, label: string) => {
    const parsed = parseDataPack(JSON.parse(snapshot));
    if (!parsed.pack) {
      studioToast(`${label}失敗：快照無法解析`);
      return;
    }
    pack = parsed.pack;
    const res = saveProjectPack(activeProjectId, pack);
    if (!res.ok) studioToast(`本機儲存失敗：${describeSaveError(res.error)}`);
    history.last = snapshot;
    updateHistoryButtons();
    syncFromPack();
    refreshProjectPicker();
    renderCurrentRoute();
    studioToast(label);
  };

  function undoProjectEdit(): void {
    if (history.projectId !== activeProjectId || history.undo.length === 0) return;
    const prev = history.undo.pop()!;
    history.redo.push(history.last || JSON.stringify(pack));
    applyHistorySnapshot(prev, '已復原上一步');
  }

  function redoProjectEdit(): void {
    if (history.projectId !== activeProjectId || history.redo.length === 0) return;
    const next = history.redo.pop()!;
    history.undo.push(history.last || JSON.stringify(pack));
    applyHistorySnapshot(next, '已重做');
  }

  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const t = e.target as HTMLElement | null;
    // Leave native text undo alone inside form fields.
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      undoProjectEdit();
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      e.preventDefault();
      redoProjectEdit();
    }
  });

  const commitEditorPack = (nextPack: DataPack, jobTitle: string, detail: string) => {
    if (isBuiltInProjectId(activeProjectId)) {
      pack = nextPack; // keep the edit on screen while the dialog asks for a name
      requestBuiltInFork(nextPack, 'edit');
      return;
    }
    pack = nextPack;
    persistPack();
    jobs.record(jobTitle, 'ok', detail);
  };

  /**
   * One line per local service with a live online/offline chip, so the overview says whether
   * NS / CS / VN / AS / ComfyUI are actually running instead of only listing their addresses.
   */
  function serviceStatusRows(): HTMLElement[] {
    const specs: Array<{ key: 'cs' | 'ns' | 'vn' | 'as' | 'comfy'; label: string; url: string }> = [
      { key: 'cs', label: 'CS（知識庫）', url: endpoints.csUrl },
      { key: 'ns', label: 'NS（Wiki / 書庫）', url: endpoints.nsUrl },
      { key: 'vn', label: 'VN（美術 / SFX）', url: endpoints.vnUrl },
      { key: 'as', label: 'AS（BGM / OST）', url: endpoints.asUrl },
      { key: 'comfy', label: 'ComfyUI（生圖 / 作曲）', url: endpoints.comfyUrl ?? 'http://127.0.0.1:8188' },
    ];
    const chips = new Map<string, HTMLElement>();
    const rows = specs.map(({ key, label, url }) => {
      const chip = h('span', { className: 'chip', style: { fontSize: '11px', marginLeft: '6px' } }, '檢查中…');
      chips.set(key, chip);
      return h('div', { style: { fontSize: '12px', color: 'var(--fg-muted)', display: 'flex', alignItems: 'center', flexWrap: 'wrap' } }, `${label}：${url}`, chip);
    });
    const setChip = (key: string, online: boolean, detail: string) => {
      const chip = chips.get(key);
      if (!chip) return;
      chip.className = online ? 'chip chip-ok' : 'chip';
      chip.textContent = online ? `● 已連線${detail}` : '○ 未啟動';
      chip.title = online ? '' : '這個服務目前沒有在本機執行；不影響工坊其他功能';
    };
    void fetchSuiteStatus(endpoints).then((res) => {
      for (const key of ['cs', 'ns', 'vn', 'as'] as const) {
        const svc = res?.services?.[key];
        setChip(key, Boolean(svc?.online), svc?.count ? `（${svc.count} 筆）` : '');
      }
    });
    void fetch('./api/integrations/comfy-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: endpoints.comfyUrl ?? 'http://127.0.0.1:8188' }),
    })
      .then(async (r) => (r.ok ? ((await r.json()) as { ok?: boolean }) : null))
      .catch(() => null)
      .then((data) => setChip('comfy', Boolean(data?.ok), ''));
    return rows;
  }

  function renderOverview(): void {
    const { errors } = parseDataPack(pack);
    const isBuiltIn = Boolean(isBuiltInProjectId(activeProjectId));
    const tplCount = Object.keys(pack.templates).length;
    const weaponCount = Object.keys(pack.weapons).length;
    const scenCount = pack.scenarios.length;

    shell.viewEl.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, `${pack.rules.title} — 專案總覽`),
          h('p', { className: 'page-sub' }, pack.rules.subtitle),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { className: errors.length === 0 ? 'chip chip-ok' : 'chip chip-err' }, errors.length === 0 ? '資料包驗證通過' : `待修正 ${errors.length} 項`),
          isBuiltIn
            ? null // the read-only banner above already offers the copy button
            : h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-sm',
                  style: { borderColor: '#dc2626', color: '#dc2626' },
                  onClick: deleteCurrentCustomProject,
                },
                '🗑 刪除此獨立專案',
              ),
        ),
      ),
      h(
        'div',
        { className: 'kpi-grid' },
        h('div', { className: 'card' }, h('div', { className: 'kpi-label' }, '戰役／劇本數'), h('div', { className: 'kpi-val' }, String(scenCount))),
        h('div', { className: 'card' }, h('div', { className: 'kpi-label' }, '單位模板（含 DIY）'), h('div', { className: 'kpi-val' }, String(tplCount))),
        h('div', { className: 'card' }, h('div', { className: 'kpi-label' }, '武器圖鑑條目'), h('div', { className: 'kpi-val' }, String(weaponCount))),
        h('div', { className: 'card' }, h('div', { className: 'kpi-label' }, '地圖尺度'), h('div', { className: 'kpi-val' }, `${pack.rules.worldWidth}`)),
      ),
      h(
        'div',
        { className: 'grid-2' },
        h(
          'div',
          { className: 'card' },
          h('strong', null, '工作室與遊戲分離架構'),
          h(
            'div',
            { style: { fontSize: '13px', color: 'var(--fg-muted)' } },
            '在工坊裡編輯劇本、兵種、武器與美術；匯出的遊戲是純靜態網頁，不含工坊程式與 API 金鑰，雙擊就能離線遊玩、分享給朋友。',
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            ...(inferProjectKind(pack) === 'strategic'
              ? [
                  h('a', { className: 'btn btn-primary btn-sm', href: '#/strategic-ai' }, '🧭 ① 知識庫與 AI 生成'),
                  h('a', { className: 'btn btn-sm', href: '#/strategic-map' }, '🗺 ② 星圖／州郡拓撲'),
                  h('a', { className: 'btn btn-sm', href: '#/strategic-regions' }, '🏰 ③ 領地與據點'),
                  h('a', { className: 'btn btn-sm', href: '#/strategic-commanders' }, '🎖 ④ 將領花名冊'),
                  h('a', { className: 'btn btn-sm', href: '#/strategic-scenarios' }, '📜 ⑤ 時期劇本開局'),
                  h('a', { className: 'btn btn-sm', href: '#/media' }, '🎨 美術與音樂'),
                  h('a', { className: 'btn btn-sm', href: '#/preview' }, '▶ 內嵌試玩'),
                ]
              : [
                  h('a', { className: 'btn btn-primary btn-sm', href: '#/wizard' }, '🧭 開戰引導精靈'),
                  h('a', { className: 'btn btn-sm', href: '#/scenarios' }, '⚔ 單場戰役微調'),
                  h('a', { className: 'btn btn-sm', href: '#/deploy' }, '🗺 視覺化佈陣'),
                  h('a', { className: 'btn btn-sm', href: '#/units' }, '設計單位 DIY'),
                  h('a', { className: 'btn btn-sm', href: '#/media' }, '🎨 美術與音樂'),
                  h('a', { className: 'btn btn-sm', href: '#/preview' }, '▶ 內嵌試玩'),
                ]),
          ),
        ),
        h(
          'div',
          { className: 'card' },
          h('strong', null, '跨站服務連線（CS / NS / VN / AS / ComfyUI）'),
          ...serviceStatusRows(),
          h('a', { className: 'btn btn-sm', href: '#/settings' }, '調整服務設定'),
        ),
      ),
    );
  }
  let aiProviderId = '';

  const ROUTE_TITLES: Record<StudioRouteId, string> = {
    overview: '專案總覽',
    wizard: '開戰引導精靈',
    strategic: '大戰略劇本工坊',
    'strategic-map': '星圖／戰略地圖',
    'strategic-regions': '領地與要塞據點',
    'strategic-commanders': '戰略將領名冊',
    'strategic-scenarios': '多劇本開局配置',
    'strategic-ai': '知識庫與 AI 生成',
    campaigns: '戰役章節串聯',
    deploy: '視覺化佈陣與目標區',
    scenarios: '戰役與劇本',
    commanders: '雙層將領編輯器',
    units: '單位設計（DIY）',
    weapons: '武器圖鑑',
    media: '美術與音樂',
    rules: '外殼與物理規則',
    writer: 'AI 編劇工坊',
    shared: '全區共用素材庫',
    catalog: '跨站資料庫',
    preview: '內嵌試玩',
    export: '驗證與打包',
    settings: '系統設定',
  };

  const GLOBAL_ROUTES: Set<StudioRouteId> = new Set(['shared', 'catalog', 'settings']);

  const syncCrumbs = (route: StudioRouteId) => {
    const projectLabel = pack.rules.title || 'Battle-Forge';
    if (GLOBAL_ROUTES.has(route)) {
      shell.setCrumbs([
        { label: '🌐 全區共用' },
        { label: ROUTE_TITLES[route] },
      ]);
      return;
    }
    if (route === 'overview') {
      shell.setCrumbs([{ label: projectLabel }]);
    } else {
      shell.setCrumbs([
        { label: projectLabel, href: '#/overview' },
        { label: ROUTE_TITLES[route] },
      ]);
    }
  };
  // State and actions shared with the page modules in ./pages (getters keep values live).
  const pageCtx: StudioPageContext = {
    get aiProviderId() {
      return aiProviderId;
    },
    set aiProviderId(v) {
      aiProviderId = v;
    },
    get currentDomain() {
      return currentDomain;
    },
    set currentDomain(v) {
      currentDomain = v;
    },
    get domainSelect() {
      return domainSelect;
    },
    get downloadPackJson() {
      return downloadPackJson;
    },
    get editingUnitId() {
      return editingUnitId;
    },
    set editingUnitId(v) {
      editingUnitId = v;
    },
    get editingWeaponId() {
      return editingWeaponId;
    },
    set editingWeaponId(v) {
      editingWeaponId = v;
    },
    get endpoints() {
      return endpoints;
    },
    set endpoints(v) {
      endpoints = v;
    },
    get exportBfPack() {
      return exportBfPack;
    },
    get exportOfflinePackage() {
      return exportOfflinePackage;
    },
    get jobs() {
      return jobs;
    },
    get pack() {
      return pack;
    },
    set pack(v) {
      pack = v;
    },
    get persistPack() {
      return persistPack;
    },
    get previewScenarioId() {
      return previewScenarioId;
    },
    set previewScenarioId(v) {
      previewScenarioId = v;
    },
    get renderCurrentRoute() {
      return renderCurrentRoute;
    },
    get runValidate() {
      return runValidate;
    },
    get shell() {
      return shell;
    },
    get studioToast() {
      return studioToast;
    },
  };



  function renderCurrentRoute(): void {
    const route = parseStudioHash(window.location.hash);
    shell.setActiveRoute(route);
    syncCrumbs(route);
    clearChildren(shell.viewEl);

    if (isBuiltInProjectId(activeProjectId) && route !== 'settings') {
      shell.viewEl.append(
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              padding: '10px 14px',
              marginBottom: '12px',
              borderRadius: '8px',
              border: '1px solid rgba(217, 119, 6, 0.45)',
              background: 'rgba(217, 119, 6, 0.1)',
              fontSize: '13px',
            },
          },
          h('span', null, '🔒 這是內建範本（唯讀）。要修改時會先詢問並建立你自己命名的副本，內建範本保持原樣。'),
          h(
            'button',
            { type: 'button', className: 'btn btn-primary btn-sm', onClick: forkCurrentBuiltInProject },
            '📋 現在就建立我的副本',
          ),
        ),
      );
    }

    if (route === 'overview') renderOverview();
    else if (route === 'wizard')
      renderSetupWizard(shell.viewEl, {
        pack,
        endpoints,
        onApplyPack: (nextPack, jobTitle, detail) => {
          commitEditorPack(nextPack, jobTitle, detail);
          syncFromPack();
          syncCrumbs(route);
        },
        onStartJob: (title, detail) => jobs.start(title, detail),
        onToast: studioToast,
      });
    else if (
      route === 'strategic' ||
      route === 'strategic-map' ||
      route === 'strategic-regions' ||
      route === 'strategic-commanders' ||
      route === 'strategic-scenarios' ||
      route === 'strategic-ai'
    ) {
      const subTabMap: Record<string, StrategicSubTab> = {
        strategic: 'map',
        'strategic-map': 'map',
        'strategic-regions': 'regions',
        'strategic-commanders': 'commanders',
        'strategic-scenarios': 'scenarios',
        'strategic-ai': 'ai',
      };
      renderStrategicEditor(shell.viewEl, {
        pack,
        endpoints,
        aiProviderId,
        initialSubTab: subTabMap[route] ?? 'map',
        onSubTabChange: (tab) => {
          const nextHash = `#/strategic-${tab}`;
          if (window.location.hash !== nextHash) {
            window.location.hash = nextHash;
          } else {
            renderCurrentRoute();
          }
        },
        onPersist: () => {
          persistPack();
          refreshProjectPicker();
        },
        onToast: studioToast,
        onJob: (title, status, detail) => jobs.record(title, status, detail),
      });
    }
    else if (route === 'campaigns')
      renderCampaignsEditor(shell.viewEl, { pack, onCommit: commitEditorPack, onToast: studioToast });
    else if (route === 'deploy')
      renderDeploymentEditor(shell.viewEl, {
        pack,
        initialScenarioId: previewScenarioId,
        onCommit: commitEditorPack,
        onToast: studioToast,
      });
    else if (route === 'commanders')
      renderCommandersEditor(shell.viewEl, { pack, onCommit: commitEditorPack, onToast: studioToast });
    else if (route === 'media')
      renderMediaEditor(shell.viewEl, { pack, endpoints, onCommit: commitEditorPack, onToast: studioToast });
    else if (route === 'rules')
      renderRulesEditor(shell.viewEl, { pack, onCommit: commitEditorPack, onToast: studioToast });
    else if (route === 'scenarios')
      renderScenariosEditor(shell.viewEl, {
        pack,
        initialScenarioId: previewScenarioId,
        onCommit: commitEditorPack,
        onOpenDeploy: (scId) => {
          previewScenarioId = scId;
          window.location.hash = '#/deploy';
        },
        onPreviewScenario: (scId) => {
          previewScenarioId = scId;
          window.location.hash = '#/preview';
        },
        onToast: studioToast,
      });
    else if (route === 'units') renderUnits(pageCtx);
    else if (route === 'weapons') renderWeapons(pageCtx);
    else if (route === 'writer') renderWriter(pageCtx);
    else if (route === 'shared')
      renderSharedLibraryEditor(shell.viewEl, { pack, endpoints, onCommit: commitEditorPack, onToast: studioToast });
    else if (route === 'catalog') renderCatalog(pageCtx);
    else if (route === 'preview') renderPreview(pageCtx);
    else if (route === 'export') renderExport(pageCtx);
    else renderSettings(pageCtx);
  }

  window.addEventListener('hashchange', renderCurrentRoute);
  renderCurrentRoute();

  // Auto-hydrate read-only built-in projects with matching local disk shared assets (backgrounds / BGM / portraits)
  if (typeof fetch === 'function' && window.location.protocol.startsWith('http')) {
    void fetchDiskSharedAssets()
      .then((items) => {
        if (!items || items.length === 0) return;
        diskSharedCache = items;
        if (isBuiltInProjectId(activeProjectId)) {
          const res = hydratePackWithDiskSharedAssets(pack, diskSharedCache);
          if (res.backgrounds > 0 || res.bgm > 0 || res.portraits > 0) {
            savePackOverride(pack.rules.domain, pack);
            jobs.record(
              '自動載入全區共用素材',
              'ok',
              `已為內建專案配對 ${res.backgrounds} 背景・${res.bgm} BGM・${res.portraits} 頭像`,
            );
            renderCurrentRoute();
          }
        }
      })
      .catch(() => undefined);
  }

  // Probe local Studio Python server if launched via start-studio.bat
  if (typeof fetch === 'function' && window.location.protocol.startsWith('http')) {
    fetch('./api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; version?: string; host?: string; port?: number; builtinAssetsMissing?: number } | null) => {
        if (data?.ok) {
          jobs.record(
            '本機工坊伺服器',
            'ok',
            `已連線至 ${data.host ?? '127.0.0.1'}:${data.port ?? 8780}（v${data.version ?? '0.3.0'}）`,
          );
        }
        if (data?.builtinAssetsMissing) {
          // The repo was cloned without git-lfs: built-in art/BGM are only pointer stubs.
          const msg = `有 ${data.builtinAssetsMissing} 個內建圖片／MP3 還沒下載（專案用 Git LFS 存放素材）。請在專案資料夾執行：git lfs install 再 git lfs pull，然後重新整理。`;
          jobs.record('內建素材', 'err', msg);
          showSaveErrorBanner(msg, { title: '⚠ 內建素材尚未下載', backupActions: false });
        }
      })
      .catch(() => {
        // Pure static / Vite dev mode: silent fallback
      });
  }
}

installApiTimeouts();
// Projects live in IndexedDB (no ~5 MB localStorage limit). Open it, move any projects still in
// localStorage, then start the Studio. If IndexedDB is unavailable, Studio uses localStorage.
void initIdbStorage({ migrate: true }).then((res) => {
  if (res.store) {
    setStudioStorage(res.store);
    const store = res.store;
    // Writes are batched; push them out when the tab is hidden or closed.
    const flushNow = () => void store.flush().catch(() => undefined);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushNow();
    });
  }
  storageInit = res;
  bootstrapStudio();
});
