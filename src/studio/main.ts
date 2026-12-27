import './studio.css';
import { installApiTimeouts } from './apiTimeout';
import { openForkDialog } from './forkDialog';
import { writeStudioPreviewAudio } from '../app/previewAudio';
import { getDataPack } from '../data';
import { ERA_CATALOG, importEraIntoPack } from '../data/eraCatalog';
import { isChapterUnlocked, loadCampaignProgress } from '../app/campaignProgress';
import {
  AI_WRITER_MAX_REPAIR_ROUNDS,
  computePackDiff,
  generateOfflineScenarioDraft,
  runAiDraftWithRepair,
  type AiDraftResult,
} from './aiWriter';
import {
  CAMPAIGN_SKILL_MARKDOWN,
  runCampaignQualityAudit,
} from './campaignSkill';
import {
  createStudioProject,
  deleteStudioProject,
  inferProjectKind,
  isBuiltInProjectId,
  listStudioProjects,
  loadActiveProjectId,
  loadProjectPack,
  resetBuiltInProject,
  saveActiveProjectId,
  migrateLegacyBuiltInSaves,
  saveProjectPack,
  type NewProjectPreset,
  type ProjectKind,
} from './projectStore';
import { renderCommandersEditor } from './editors/commandersEditor';
import { renderCampaignsEditor } from './editors/campaignsEditor';
import { renderDeploymentEditor } from './editors/deploymentEditor';
import { renderMediaEditor } from './editors/mediaEditor';
import { renderRulesEditor } from './editors/rulesEditor';
import { renderScenariosEditor } from './editors/scenariosEditor';
import { renderSetupWizard } from './editors/setupWizard';
import { renderSharedLibraryEditor } from './editors/sharedLibraryEditor';
import {
  fetchDiskSharedAssets,
  hydratePackWithDiskSharedAssets,
  type DiskSharedAssetRecord,
} from './sharedLibrary';
import { renderStrategicEditor, type StrategicSubTab } from './editors/strategicEditor';
import { findPublicExportViolations } from '../logh3/rules';
import { findStrategicExportViolations } from '../strategy/pack';
import { fetchLlmConfig, renderLlmSettingsTab, setActiveLlmApi } from './editors/llmSettingsEditor';
import { createThemePickerButton } from './themes';
import { createUpdateBadgeButton, renderUpdateSettingsTab } from './updateCheck';
import {
  clearPackOverride,
  cloneDataPack,
  computeTemplateCost,
  CURRENT_PACK_FORMAT_VERSION,
  parseDataPack,
  savePackOverride,
  upsertUnitTemplate,
  upsertWeaponSpec,
} from '../engine/forgeStore';
import { isZipBytes, readBfPackArchive } from '../engine/bfpack';
import {
  BGM_SLOT_LABELS,
  bindAsSongToPack,
  fetchAsSongs,
  fetchNsBooks,
  fetchSuiteStatus,
  fetchVnBooks,
  registerNsBookTermPack,
  registerVnAssetRef,
  type AsSongBrief,
  type BgmSlot,
  type NsBookBrief,
  type SuiteStatusResponse,
  type VnBookBrief,
  type VnLibraryBrief,
} from './integrations';
import { describePreflightProblems, downloadBfPack, downloadServerExport, fetchExportPreflight, formatBytes } from './packager';
import { BattleSimulation } from '../engine/simulation';
import type { DataPack, DomainId, UnitTemplate, WeaponMount, WeaponSpec } from '../types';
import { clearChildren, h } from '../ui/dom';
import { StudioJobsPanel } from './jobsPanel';
import {
  buildRuntimePreviewUrl,
  loadServiceEndpoints,
  parseStudioHash,
  saveServiceEndpoints,
  type StudioRouteId,
} from './services';
import { mountStudioShell, type NavGroupSpec } from './shell';

function studioToast(msg: string): void {
  const el = h('div', { className: 'studio-toast' }, msg);
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 2200);
}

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
    domainSelect.append(tacGroup, stratGroup);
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
    navHead: h('div', { className: 'field' }, h('label', null, '獨立專案管理'), domainSelect, projectActionsRow, newProjFormBox),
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
  function showSaveErrorBanner(message: string): void {
    hideSaveErrorBanner();
    saveErrorBanner = h(
      'div',
      { className: 'save-error-banner', role: 'alert' },
      h('strong', null, '⚠ 這次修改還沒存進瀏覽器'),
      h('span', null, message),
      h(
        'button',
        { type: 'button', className: 'btn btn-sm btn-primary', onClick: () => downloadBfPack(pack) },
        '⬇ 先下載 .bfpack 備份',
      ),
      h('button', { type: 'button', className: 'btn btn-sm', onClick: () => persistPack() }, '再試一次'),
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

  function renderUnits(): void {
    const tpls = Object.values(pack.templates);
    const current = pack.templates[editingUnitId] ?? tpls[0];
    if (!current) return;
    const draft: UnitTemplate = JSON.parse(JSON.stringify(current)) as UnitTemplate;
    const weapons = Object.values(pack.weapons);

    const num = (label: string, val: number, step: number, onChange: (n: number) => void) =>
      h(
        'div',
        { className: 'field' },
        h('label', null, label),
        h('input', {
          className: 'input',
          type: 'number',
          step,
          value: val,
          onChange: (e: Event) => onChange(Number((e.target as HTMLInputElement).value) || 0),
        }),
      );

    const weaponSelect = (label: string, selectedId: string, allowNone: boolean, onChange: (id: string) => void) =>
      h(
        'div',
        { className: 'field' },
        h('label', null, label),
        h(
          'select',
          { className: 'select', onChange: (e: Event) => onChange((e.target as HTMLSelectElement).value) },
          allowNone ? h('option', { value: '', selected: selectedId === '' ? true : undefined }, '（無）') : null,
          ...weapons.map((w) =>
            h('option', { value: w.id, selected: w.id === selectedId ? true : undefined }, `${w.name}（射程 ${w.range}）`),
          ),
        ),
      );

    const listCard = h(
      'div',
      { className: 'card' },
      h('strong', null, '單位模板清單'),
      ...tpls.map((t) =>
        h(
          'button',
          {
            className: `nav-item ${t.templateId === current.templateId ? 'active' : ''}`,
            onClick: () => {
              editingUnitId = t.templateId;
              renderCurrentRoute();
            },
          },
          h('span', null, t.classLabel),
          h('span', { className: 'chip' }, `${computeTemplateCost(pack, t)} pt`),
        ),
      ),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            const copy: UnitTemplate = JSON.parse(JSON.stringify(current)) as UnitTemplate;
            copy.templateId = `${current.templateId}_diy_${Date.now().toString(36).slice(-4)}`;
            copy.classLabel = `${current.classLabel}（改）`;
            upsertUnitTemplate(pack, copy);
            persistPack();
            editingUnitId = copy.templateId;
            jobs.record('建立 DIY 模板', 'ok', `已建立 ${copy.classLabel}`);
            studioToast(`已建立 ${copy.classLabel}`);
            renderCurrentRoute();
          },
        },
        '+ 複製為新模板',
      ),
    );

    const formCard = h(
      'div',
      { className: 'card' },
      h(
        'div',
        { className: 'job-head' },
        h('strong', null, `編輯：${draft.classLabel}（${draft.templateId}）`),
        h('span', { className: 'chip chip-accent' }, `估算戰力 ${computeTemplateCost(pack, draft)} pt`),
      ),
      h(
        'div',
        { className: 'form-grid' },
        h(
          'div',
          { className: 'field' },
          h('label', null, '顯示名稱'),
          h('input', {
            className: 'input',
            value: draft.classLabel,
            onChange: (e: Event) => {
              draft.classLabel = (e.target as HTMLInputElement).value;
            },
          }),
        ),
        num('結構耐久（maxIntegrity）', draft.stats.maxIntegrity, 10, (n) => (draft.stats.maxIntegrity = Math.max(10, n))),
        num('士氣／護盾（maxCohesion）', draft.stats.maxCohesion, 5, (n) => (draft.stats.maxCohesion = Math.max(10, n))),
        num('最大速度（m/s）', draft.physics.maxSpeed, 1, (n) => (draft.physics.maxSpeed = Math.max(1, n))),
        num('轉向速率（rad/s）', draft.physics.turnRate, 0.05, (n) => (draft.physics.turnRate = Math.max(0.05, n))),
        num('正面裝甲（front）', draft.stats.defenseArcs.front, 2, (n) => (draft.stats.defenseArcs.front = Math.max(1, n))),
        num('側面裝甲（flank）', draft.stats.defenseArcs.flank, 2, (n) => (draft.stats.defenseArcs.flank = Math.max(1, n))),
        num('後方裝甲（rear）', draft.stats.defenseArcs.rear, 2, (n) => (draft.stats.defenseArcs.rear = Math.max(1, n))),
        num('寬度（baseWidth）', draft.geometry.baseWidth, 4, (n) => (draft.geometry.baseWidth = Math.max(8, n))),
        num('長度（baseLength）', draft.geometry.baseLength, 10, (n) => (draft.geometry.baseLength = Math.max(10, n))),
        weaponSelect('主武裝', draft.weapons[0]?.weaponId ?? '', false, (id) => {
          const arc: WeaponMount['mountArc'] = pack.rules.domain === 'naval' ? 'broadside' : 'front';
          if (draft.weapons[0]) draft.weapons[0].weaponId = id;
          else draft.weapons.push({ weaponId: id, mountArc: arc });
        }),
        weaponSelect('副武裝', draft.weapons[1]?.weaponId ?? '', true, (id) => {
          if (!id) draft.weapons = draft.weapons.slice(0, 1);
          else if (draft.weapons[1]) draft.weapons[1].weaponId = id;
          else draft.weapons.push({ weaponId: id, mountArc: 'all' });
        }),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        h(
          'button',
          {
            className: 'btn btn-primary',
            onClick: () => {
              const res = upsertUnitTemplate(pack, draft);
              if (!res.ok) {
                studioToast(res.errors.join('；'));
                return;
              }
              persistPack();
              jobs.record('儲存單位模板', 'ok', `${draft.classLabel}（${computeTemplateCost(pack, draft)} pt）`);
              studioToast(`已儲存：${draft.classLabel}`);
              renderCurrentRoute();
            },
          },
          '儲存變更（套用至本機資料包）',
        ),
      ),
    );

    const matchingEras = ERA_CATALOG.filter((e) => e.domain === pack.rules.domain);
    const otherEras = ERA_CATALOG.filter((e) => e.domain !== pack.rules.domain);
    const orderedEras = [...matchingEras, ...otherEras];
    let selectedEraId = orderedEras[0]?.id ?? '';
    const eraSummaryEl = h('div', { style: { fontSize: '12px', color: 'var(--fg-muted)', marginTop: '6px' } }, orderedEras[0]?.summary ?? '');

    const eraImportCard = h(
      'div',
      { className: 'studio-card', style: { marginBottom: '12px' } },
      h('strong', null, '📚 歷史時期與宇宙艦種模板庫（海戰 6 時期・陸戰 10 時期・宇宙／銀英擴充）'),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '8px' } },
        h(
          'select',
          {
            className: 'select',
            style: { flex: '1', minWidth: '280px' },
            onChange: (e: Event) => {
              selectedEraId = (e.target as HTMLSelectElement).value;
              const found = ERA_CATALOG.find((x) => x.id === selectedEraId);
              eraSummaryEl.textContent = found?.summary ?? '';
            },
          },
          ...orderedEras.map((e) =>
            h(
              'option',
              { value: e.id, selected: e.id === selectedEraId ? true : undefined },
              `${e.domain === pack.rules.domain ? '★ ' : '[跨領域] '}${e.title}（${Object.keys(e.templates).length} 單位）`,
            ),
          ),
        ),
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: () => {
              const res = importEraIntoPack(pack, selectedEraId);
              if (!res) return;
              const firstAdded = Object.keys(ERA_CATALOG.find((e) => e.id === selectedEraId)?.templates ?? {})[0];
              if (firstAdded) editingUnitId = firstAdded;
              persistPack();
              jobs.record('匯入歷史時期單位庫', 'ok', `${res.title}（+${res.addedTemplates} 單位 / +${res.addedWeapons} 武器）`);
              studioToast(`已匯入「${res.title}」全套單位與武器！`);
              renderCurrentRoute();
            },
          },
          '⬇ 一鍵匯入該時期全套單位與武器',
        ),
      ),
      eraSummaryEl,
    );

    shell.viewEl.append(
      h('div', { className: 'page-head' }, h('h1', { className: 'page-title' }, '單位設計與建造（DIY）')),
      eraImportCard,
      h('div', { className: 'split-editor' }, listCard, formCard),
    );
  }

  function renderWeapons(): void {
    const list = Object.values(pack.weapons);
    const current = pack.weapons[editingWeaponId] ?? list[0];
    if (!current) return;
    const draft: WeaponSpec = JSON.parse(JSON.stringify(current)) as WeaponSpec;

    const num = (label: string, val: number, step: number, onChange: (n: number) => void) =>
      h(
        'div',
        { className: 'field' },
        h('label', null, label),
        h('input', {
          className: 'input',
          type: 'number',
          step,
          value: val,
          onChange: (e: Event) => onChange(Number((e.target as HTMLInputElement).value) || 0),
        }),
      );

    const listCard = h(
      'div',
      { className: 'card' },
      h('strong', null, '武器清單'),
      ...list.map((w) =>
        h(
          'button',
          {
            className: `nav-item ${w.id === current.id ? 'active' : ''}`,
            onClick: () => {
              editingWeaponId = w.id;
              renderCurrentRoute();
            },
          },
          h('span', null, w.name),
          h('span', { className: 'chip' }, w.kind),
        ),
      ),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            const copy: WeaponSpec = JSON.parse(JSON.stringify(current)) as WeaponSpec;
            copy.id = `${current.id}_diy_${Date.now().toString(36).slice(-4)}`;
            copy.name = `${current.name}（改）`;
            upsertWeaponSpec(pack, copy);
            persistPack();
            editingWeaponId = copy.id;
            jobs.record('建立 DIY 武器', 'ok', `已建立 ${copy.name}`);
            studioToast(`已建立 ${copy.name}`);
            renderCurrentRoute();
          },
        },
        '+ 複製為新武器',
      ),
    );

    const formCard = h(
      'div',
      { className: 'card' },
      h('strong', null, `${draft.name}（${draft.id} · ${draft.kind}）`),
      h(
        'div',
        { className: 'form-grid' },
        h(
          'div',
          { className: 'field' },
          h('label', null, '武器名稱'),
          h('input', {
            className: 'input',
            value: draft.name,
            onChange: (e: Event) => {
              draft.name = (e.target as HTMLInputElement).value;
            },
          }),
        ),
        num('射程（range）', draft.range, 50, (n) => (draft.range = Math.max(20, n))),
        num('裝填時間（秒）', draft.reloadTime, 0.5, (n) => (draft.reloadTime = Math.max(0.5, n))),
        num('單發傷害（damage）', draft.damage, 1, (n) => (draft.damage = Math.max(0, n))),
        num('士氣打擊（cohesionDamage）', draft.cohesionDamage, 1, (n) => (draft.cohesionDamage = Math.max(0, n))),
        num('心理震撼（shockMorale）', draft.shockMorale ?? 0, 2, (n) => (draft.shockMorale = Math.max(0, n))),
        num('穿甲力（penetration）', draft.penetration, 2, (n) => (draft.penetration = Math.max(1, n))),
        num('齊射數（salvoCount）', draft.salvoCount, 1, (n) => (draft.salvoCount = Math.max(1, Math.round(n)))),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        h(
          'button',
          {
            className: 'btn btn-primary',
            onClick: () => {
              const res = upsertWeaponSpec(pack, draft);
              if (!res.ok) {
                studioToast(res.errors.join('；'));
                return;
              }
              persistPack();
              jobs.record('儲存武器參數', 'ok', `${draft.name}（射程 ${draft.range}）`);
              studioToast(`已更新武器：${draft.name}`);
              renderCurrentRoute();
            },
          },
          '儲存武器參數',
        ),
      ),
    );

    shell.viewEl.append(
      h('div', { className: 'page-head' }, h('h1', { className: 'page-title' }, '武器圖鑑與數值工坊')),
      h('div', { className: 'split-editor' }, listCard, formCard),
    );
  }

  function renderPreview(): void {
    persistPack();
    if (inferProjectKind(pack) === 'strategic' && pack.strategic) {
      const strategic = pack.strategic;
      try {
        localStorage.setItem('bf.studio.strategic.preview.v1', JSON.stringify(strategic));
      } catch {
        // ignore quota errors
      }
      writeStudioPreviewAudio(pack);
      const modeUrl = './index.html?mode=strategy&from=studio';
      const iframe = h('iframe', {
        className: 'preview-frame',
        src: modeUrl,
        title: '大戰略 Runtime 內嵌試玩',
      }) as HTMLIFrameElement;

      shell.viewEl.append(
        h(
          'div',
          { className: 'page-head' },
          h(
            'div',
            null,
            h('h1', { className: 'page-title' }, `內嵌大戰略試玩 — ${strategic.title}`),
            h(
              'p',
              { className: 'page-sub' },
              `戰術引擎模式：${strategic.tacticalMode === 'turn_based_fleet' ? '銀英回合大艦隊 (turn_based_fleet)' : 'BF 30Hz 即時會戰 (realtime)'} · ${strategic.regions.length} 領地 · ${strategic.factions.length} 勢力`,
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  iframe.src = `${modeUrl}&t=${Date.now()}`;
                },
              },
              '↻ 重新載入',
            ),
            h(
              'a',
              { className: 'btn btn-primary btn-sm', href: modeUrl, target: '_blank', rel: 'noopener' },
              '新分頁全螢幕開啟',
            ),
          ),
        ),
        iframe,
      );
      return;
    }

    const validIds = new Set(pack.scenarios.map((s) => s.id));
    let scenId = validIds.has(previewScenarioId) ? previewScenarioId : (pack.scenarios[0]?.id || '');
    previewScenarioId = scenId;
    // Ensure Runtime iframe always reads the currently active project's latest pack from localStorage
    persistPack();

    let currentSeed = 2026;
    const makeUrl = (id: string, seed: number) => buildRuntimePreviewUrl(pack.rules.domain, id, seed);
    const src = makeUrl(scenId, currentSeed);
    const iframe = h('iframe', {
      className: 'preview-frame',
      src,
      title: 'Battle-Forge Runtime 內嵌試玩',
    }) as HTMLIFrameElement;

    const openNewTabLink = h(
      'a',
      { className: 'btn btn-primary btn-sm', href: src, target: '_blank', rel: 'noopener' },
      '新分頁全螢幕開啟',
    ) as HTMLAnchorElement;

    const scenarioSelect = h(
      'select',
      {
        className: 'select',
        style: { flex: '1', minWidth: '240px', maxWidth: '520px' },
        onChange: (e: Event) => {
          const nextId = (e.target as HTMLSelectElement).value;
          switchPreviewScenario(nextId);
        },
      },
      ...pack.scenarios.map((s, idx) =>
        h(
          'option',
          { value: s.id, selected: s.id === scenId ? true : undefined },
          `${idx + 1}. ${s.name}${s.era ? `（${s.era}）` : ''}`,
        ),
      ),
    ) as HTMLSelectElement;

    const switchPreviewScenario = (nextId: string, newSeed?: number) => {
      if (!nextId) return;
      scenId = nextId;
      previewScenarioId = nextId;
      currentSeed = newSeed ?? 2026;
      scenarioSelect.value = nextId;
      persistPack();
      const nextUrl = makeUrl(nextId, currentSeed);
      iframe.src = nextUrl;
      openNewTabLink.href = nextUrl;
      const sc = pack.scenarios.find((s) => s.id === nextId);
      if (sc) studioToast(`已切換內嵌試玩：${sc.name}`);
    };

    const stepScenario = (delta: number) => {
      if (pack.scenarios.length <= 1) return;
      const curIdx = Math.max(0, pack.scenarios.findIndex((s) => s.id === scenId));
      const nextIdx = (curIdx + delta + pack.scenarios.length) % pack.scenarios.length;
      switchPreviewScenario(pack.scenarios[nextIdx].id);
    };

    shell.viewEl.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, '內嵌 Runtime 試玩預覽'),
          h('p', { className: 'page-sub' }, `共 ${pack.scenarios.length} 場戰役可自由切換試玩，與正式發布包共用同一份 Runtime build。`),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                switchPreviewScenario(scenId, Math.floor(Date.now() % 100000));
              },
            },
            '↻ 重載試玩（新 Seed）',
          ),
          openNewTabLink,
        ),
      ),
      h(
        'div',
        {
          style: {
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
            flexWrap: 'wrap',
            marginBottom: '10px',
            padding: '8px 10px',
            borderRadius: '8px',
            background: 'var(--bg-sunken)',
            border: '1px solid var(--line)',
          },
        },
        h('strong', { style: { fontSize: '12.5px' } }, '🎯 試玩戰役：'),
        h('button', { className: 'btn btn-sm', onClick: () => stepScenario(-1) }, '◀ 上一場'),
        scenarioSelect,
        h('button', { className: 'btn btn-sm', onClick: () => stepScenario(1) }, '下一場 ▶'),
      ),
      iframe,
    );
  }

  function renderExport(): void {
    const area = h('textarea', {
      className: 'textarea',
      value: JSON.stringify(pack, null, 2),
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
          if (!parsedPack || errors.length > 0) {
            jobs.record('匯入資料包檔', 'err', errors.join('；') || '資料包無效');
            studioToast(`匯入失敗：${errors[0] ?? '資料包無效'}`);
            return;
          }
          pack = parsedPack;
          currentDomain = pack.rules.domain;
          domainSelect.value = currentDomain;
          persistPack();
          jobs.record('匯入資料包檔', 'ok', `已載入 ${file.name}（${pack.rules.title}）`);
          studioToast(`已成功載入 ${file.name}`);
          renderCurrentRoute();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          jobs.record('匯入資料包檔', 'err', msg);
          studioToast(`讀取失敗：${msg}`);
        }
      },
    }) as HTMLInputElement;

    const formatVer = pack.formatVersion ?? `${CURRENT_PACK_FORMAT_VERSION}（匯出時自動補齊）`;
    const campaignCount = pack.campaigns?.length ?? 0;
    const assetCount = Object.keys(pack.assets ?? {}).length;
    const termPackCount = Object.keys(pack.termPacks ?? {}).length;

    shell.viewEl.append(
      h('div', { className: 'page-head' }, h('h1', { className: 'page-title' }, '資料驗證與打包匯出')),
      h(
        'div',
        { className: 'card' },
        h('div', { className: 'card-title' }, '打包規格與離線發布（純 Runtime，不含工坊與金鑰）'),
        h(
          'div',
          { className: 'kv-grid', style: { marginBottom: '12px' } },
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '封包格式版本'), h('span', { className: 'kv-val' }, formatVer)),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '連續戰役數'), h('span', { className: 'kv-val' }, `${campaignCount} 個`)),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '名詞包／資產'), h('span', { className: 'kv-val' }, `${termPackCount} / ${assetCount}`)),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Skin 樣式'), h('span', { className: 'kv-val' }, pack.presentation?.skin ?? 'default')),
        ),
        fileInput,
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h('button', { className: 'btn btn-sm', onClick: runValidate }, '✓ 執行契約驗證'),
          h('button', { className: 'btn btn-primary btn-sm', onClick: exportBfPack }, '⬇ 匯出 .bfpack'),
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => void exportOfflinePackage('single-html') }, '⬇ 單檔離線 HTML（雙擊即玩）'),
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => void exportOfflinePackage('portable-zip') }, '⬇ 可攜資料夾版 ZIP（含啟動器・大型專案推薦）'),
          h('button', { className: 'btn btn-sm', onClick: () => void exportOfflinePackage('offline-zip') }, '⬇ 靜態離線 ZIP（純 Runtime）'),
          h('button', { className: 'btn btn-sm', onClick: downloadPackJson }, '⬇ 下載純 JSON'),
          h('button', { className: 'btn btn-sm', onClick: () => fileInput.click() }, '⬆ 匯入 .bfpack / .json 檔'),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                let raw: unknown;
                try {
                  raw = JSON.parse(area.value);
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  jobs.record('匯入 JSON', 'err', msg);
                  studioToast(`JSON 格式錯誤：${msg}`);
                  return;
                }
                const parsed = parseDataPack(raw);
                if (!parsed.pack || parsed.errors.length > 0) {
                  jobs.record('匯入 JSON', 'err', parsed.errors.join('；'));
                  studioToast(`匯入失敗：${parsed.errors[0] ?? '資料包無效'}`);
                  return;
                }
                pack = parsed.pack;
                currentDomain = pack.rules.domain;
                domainSelect.value = currentDomain;
                persistPack();
                jobs.record('匯入 JSON', 'ok', `已套用 ${pack.rules.title}`);
                studioToast('已成功匯入並儲存資料包');
                renderCurrentRoute();
              },
            },
            '⬆ 套用下方 JSON',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                if (!window.confirm('確定要還原目前領域的預設資料包嗎？（本機 DIY 編輯將被覆蓋）')) return;
                clearPackOverride(currentDomain);
                pack = cloneDataPack(getDataPack(currentDomain));
                jobs.record('還原預設資料', 'warn', `已還原 ${pack.rules.title}`);
                studioToast('已還原預設資料包');
                renderCurrentRoute();
              },
            },
            '還原預設資料包',
          ),
        ),
        area,
      ),
    );
  }

  let suiteStatusCache: SuiteStatusResponse | null = null;
  let nsBooksCache: NsBookBrief[] = [];
  let vnBooksCache: VnBookBrief[] = [];
  let vnLibraryCache: VnLibraryBrief[] = [];
  let asSongsCache: AsSongBrief[] = [];
  let selectedBgmSlot: BgmSlot = 'battle';

  function renderCatalog(): void {
    const statusBox = h('div', { className: 'kv-grid' });
    const nsBox = h('div', null);
    const vnBox = h('div', null);
    const asBox = h('div', null);

    const paintStatus = () => {
      clearChildren(statusBox);
      const defs: Array<{ key: 'portal' | 'ns' | 'vn' | 'as' | 'cs'; label: string; url: string }> = [
        { key: 'portal', label: 'TX Portal', url: endpoints.portalUrl },
        { key: 'ns', label: 'Novel Studio', url: endpoints.nsUrl },
        { key: 'vn', label: 'T2VN', url: endpoints.vnUrl },
        { key: 'as', label: 'Audio Studio', url: endpoints.asUrl },
        { key: 'cs', label: 'Chat Studio', url: endpoints.csUrl },
      ];
      for (const d of defs) {
        const st = suiteStatusCache?.services?.[d.key];
        const stateText = st
          ? st.online
            ? `● 在線${st.count > 0 ? `（${st.count} 項）` : ''}`
            : '○ 離線（已優雅降級）'
          : '尚未偵測';
        statusBox.appendChild(
          h(
            'div',
            { className: 'kv' },
            h('span', { className: 'kv-label' }, d.label),
            h('span', { className: 'kv-val' }, stateText),
            h('a', { href: d.url, target: '_blank', rel: 'noopener', style: { fontSize: '12px' } }, d.url),
          ),
        );
      }
    };

    const paintNs = () => {
      clearChildren(nsBox);
      if (nsBooksCache.length === 0) {
        nsBox.appendChild(
          h('p', { className: 'page-sub' }, '目前無 Novel Studio 書目（服務離線或書庫為空，不影響本機專案運作）。'),
        );
        return;
      }
      const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      for (const b of nsBooksCache) {
        list.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                border: '1px solid var(--line)',
                borderRadius: '8px',
              },
            },
            h(
              'div',
              null,
              h('strong', null, b.name),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--fg-muted)' } },
                `章節 ${b.chaptersWritten}/${b.chaptersPlanned} · ${b.chars.toLocaleString()} 字 · ${b.lang}`,
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', gap: '6px' } },
              h(
                'a',
                {
                  className: 'btn btn-ghost btn-sm',
                  href: `${endpoints.nsUrl}/#/b/${encodeURIComponent(b.id)}`,
                  target: '_blank',
                  rel: 'noopener',
                },
                '開啟 NS ↗',
              ),
              h(
                'button',
                {
                  className: 'btn btn-sm',
                  onClick: () => {
                    const tpId = registerNsBookTermPack(pack, b.id, b.name);
                    persistPack();
                    jobs.record('NS 名詞包參考', 'ok', `已建立 ${tpId} 並設為作用中名詞包`);
                    studioToast(`已建立名詞包參考：${b.name}`);
                    renderCurrentRoute();
                  },
                },
                '建立名詞包參考',
              ),
            ),
          ),
        );
      }
      nsBox.appendChild(list);
    };

    const paintVn = () => {
      clearChildren(vnBox);
      if (vnBooksCache.length === 0 && vnLibraryCache.length === 0) {
        vnBox.appendChild(
          h('p', { className: 'page-sub' }, '目前無 T2VN 作品或視覺卡資料（服務離線時自動降級）。'),
        );
        return;
      }
      const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      for (const b of vnBooksCache) {
        const lib = vnLibraryCache.find((l) => l.dirName === b.sourceDir);
        list.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                border: '1px solid var(--line)',
                borderRadius: '8px',
              },
            },
            h(
              'div',
              null,
              h('strong', null, b.displayName),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--fg-muted)' } },
                `章節 ${b.chapters} · 已校對 ${b.reviewed}${lib ? ` · 視覺卡 ${lib.visualCards} 張` : ''}`,
              ),
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  const ref = registerVnAssetRef(pack, b.bookId, b.displayName);
                  persistPack();
                  jobs.record('登記 VN 素材參考', 'ok', `已加入資產 ${ref.id}`);
                  studioToast(`已登記 VN 素材：${b.displayName}`);
                  renderCurrentRoute();
                },
              },
              '登記為資產參考',
            ),
          ),
        );
      }
      vnBox.appendChild(list);
    };

    const paintAs = () => {
      clearChildren(asBox);
      const currentBgm = pack.presentation?.bgm ?? {};
      const bgmSummary = h(
        'div',
        { className: 'kv-grid', style: { marginBottom: '12px' } },
        ...(['deploy', 'battle', 'climax', 'victory', 'defeat'] as BgmSlot[]).map((slot) => {
          const aid = currentBgm[slot];
          const label = aid ? (pack.assets?.[aid]?.label ?? aid) : '（未綁定）';
          return h(
            'div',
            { className: 'kv' },
            h('span', { className: 'kv-label' }, BGM_SLOT_LABELS[slot]),
            h('span', { className: 'kv-val' }, label),
          );
        }),
      );
      asBox.appendChild(bgmSummary);

      if (asSongsCache.length === 0) {
        asBox.appendChild(
          h('p', { className: 'page-sub' }, '目前無 Audio Studio 曲目（請確認 AS :8030 已啟動並點擊「同步全部資料庫」）。'),
        );
        return;
      }

      const slotSelect = h(
        'select',
        {
          className: 'select',
          style: { maxWidth: '220px', marginBottom: '10px' },
          onChange: (e: Event) => {
            selectedBgmSlot = (e.target as HTMLSelectElement).value as BgmSlot;
          },
        },
        ...(['deploy', 'battle', 'climax', 'victory', 'defeat', 'menu'] as BgmSlot[]).map((slot) =>
          h('option', { value: slot, selected: slot === selectedBgmSlot }, `綁定情境：${BGM_SLOT_LABELS[slot]}`),
        ),
      ) as HTMLSelectElement;
      slotSelect.value = selectedBgmSlot;
      asBox.appendChild(slotSelect);

      const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      for (const song of asSongsCache) {
        list.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                border: '1px solid var(--line)',
                borderRadius: '8px',
              },
            },
            h(
              'div',
              null,
              h('strong', null, song.title),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--fg-muted)' } },
                `${song.duration > 0 ? `${Math.round(song.duration)}s` : '長度未知'}${song.tags.length ? ` · ${song.tags.join(', ')}` : ''}`,
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              song.proxyAudioUrl
                ? h('audio', { controls: true, preload: 'none', src: song.proxyAudioUrl, style: { height: '32px' } })
                : null,
              h(
                'button',
                {
                  className: 'btn btn-primary btn-sm',
                  onClick: () => {
                    const ref = bindAsSongToPack(pack, song, selectedBgmSlot);
                    persistPack();
                    jobs.record('綁定劇本 BGM', 'ok', `${BGM_SLOT_LABELS[selectedBgmSlot]} → ${ref.label}`);
                    studioToast(`已綁定「${song.title}」至${BGM_SLOT_LABELS[selectedBgmSlot]}`);
                    paintAs();
                  },
                },
                '綁定至目前情境',
              ),
            ),
          ),
        );
      }
      asBox.appendChild(list);
    };

    const syncAll = async () => {
      studioToast('正在偵測 TX Suite 服務並同步資料庫…');
      const [st, ns, vn, as] = await Promise.all([
        fetchSuiteStatus(endpoints),
        fetchNsBooks(endpoints.nsUrl),
        fetchVnBooks(endpoints.vnUrl),
        fetchAsSongs(endpoints.asUrl),
      ]);
      suiteStatusCache = st;
      nsBooksCache = ns.books;
      vnBooksCache = vn.books;
      vnLibraryCache = vn.library;
      asSongsCache = as.songs;
      paintStatus();
      paintNs();
      paintVn();
      paintAs();
      const onlineCount = st
        ? Object.values(st.services).filter((s) => s.online).length
        : 0;
      jobs.record(
        '跨站資料庫同步',
        onlineCount > 0 ? 'ok' : 'warn',
        `在線服務 ${onlineCount}/5 · NS ${ns.books.length} 書 · VN ${vn.books.length} 作 · AS ${as.songs.length} 曲`,
      );
      studioToast(`同步完成：${onlineCount}/5 個服務在線`);
    };

    paintStatus();
    paintNs();
    paintVn();
    paintAs();

    shell.viewEl.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, '跨站資料庫（TX Suite：NS／VN／AS）'),
          h('p', { className: 'page-sub' }, '唯讀檢索 Novel Studio 書庫、T2VN 素材與 Audio Studio 曲庫，離線時自動降級不影響本機資料包。'),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px' } },
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => void syncAll() }, '↻ 偵測並同步全部資料庫'),
          h('a', { className: 'btn btn-sm', href: endpoints.portalUrl, target: '_blank', rel: 'noopener' }, '開啟 TX Portal ↗'),
        ),
      ),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'TX Suite 本機服務狀態'), statusBox),
      h(
        'div',
        { className: 'card' },
        h('div', { className: 'card-title' }, '單獨使用 Battle-Forge？選配 t2x-suite 生態系指南'),
        h(
          'p',
          { className: 'page-sub', style: { marginBottom: '8px' } },
          'Battle-Forge 可 100% 獨立運行（所有戰術模擬、DIY 編輯、AI 草稿與離線打包均不依賴外部服務）。若你希望打造完整的長篇戰役宇宙，搭配安裝本機套件 t2x-suite 可一次解鎖：',
        ),
        h(
          'div',
          { className: 'kv-grid' },
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Novel Studio (:8765)'), h('span', { className: 'kv-val' }, '匯入小說世界觀與名詞包')),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'T2VN (:7866)'), h('span', { className: 'kv-val' }, '複用角色立繪與視覺卡')),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Audio Studio (:8030)'), h('span', { className: 'kv-val' }, '試聽並綁定原創戰場 OST')),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Chat Studio (:8020)'), h('span', { className: 'kv-val' }, '本機 GGUF 驅動 AI 編劇')),
        ),
        h(
          'p',
          { className: 'page-sub', style: { marginTop: '8px' } },
          '已安裝 t2x-suite 時，直接執行 t2x-suite 的 start.bat 即可一併自動拉起全部服務與 Battle-Forge Studio (:8780)；未安裝時亦可安心以單機模式繼續創作。',
        ),
      ),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'Audio Studio 曲庫試聽與情境 BGM 綁定'), asBox),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'Novel Studio 書庫與名詞包參考（唯讀）'), nsBox),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'T2VN 作品與視覺卡素材參考（唯讀）'), vnBox),
    );
  }

  let settingsSubTab: 'llm' | 'services' | 'update' = 'llm';

  function renderSettings(): void {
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
          onToast: studioToast,
          onJob: (title, status, detail) => jobs.record(title, status, detail),
        });
        return;
      }

      if (settingsSubTab === 'update') {
        renderUpdateSettingsTab(tabBody, {
          onToast: studioToast,
          onJob: (title, status, detail) => jobs.record(title, status, detail),
        });
        return;
      }

      const draft = { ...endpoints };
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
                  endpoints = { ...draft };
                  saveServiceEndpoints(endpoints);
                  jobs.record('更新服務設定', 'ok', '已儲存 TX Suite 本機端點設定');
                  studioToast('已儲存服務端點');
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

    shell.viewEl.append(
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

  let lastAiDraft: AiDraftResult | null = null;
  let aiTitle = '星海邊境反擊戰';
  let aiBrief = '設計一場由前哨遭遇戰延伸至旗艦決戰的連續戰役，強調分隊側翼包抄與陣型轉換。';
  let aiChapters = 2;
  let aiContext = '';
  let aiProviderId = '';

  function renderWriter(): void {
    const draftPreviewBox = h('div', null);

    const paintDraftPreview = () => {
      clearChildren(draftPreviewBox);
      if (!lastAiDraft) {
        draftPreviewBox.appendChild(
          h('p', { className: 'page-sub' }, '尚未產生草稿。AI 草稿皆會經過 DataPack 契約驗證並顯示 Diff，須由你手動點擊「套用至目前資料包」才會寫入。'),
        );
        return;
      }
      if (!lastAiDraft.ok || !lastAiDraft.candidatePack || !lastAiDraft.diff) {
        draftPreviewBox.appendChild(
          h(
            'div',
            { className: 'card', style: { borderColor: 'var(--err)' } },
            h('strong', null, `草稿驗證未通過（已修復 ${lastAiDraft.rounds} 輪）`),
            h('ul', null, ...lastAiDraft.errors.map((e) => h('li', null, e))),
          ),
        );
        return;
      }

      const d = lastAiDraft.diff;
      draftPreviewBox.appendChild(
        h(
          'div',
          { className: 'card' },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('strong', null, `草稿驗證通過（${lastAiDraft.mode === 'llm' ? `LLM 第 ${lastAiDraft.rounds} 輪` : '離線結構化生成'}）`),
            h(
              'button',
              {
                className: 'btn btn-primary btn-sm',
                onClick: () => {
                  if (!lastAiDraft?.candidatePack) return;
                  pack = cloneDataPack(lastAiDraft.candidatePack);
                  previewScenarioId = pack.scenarios[0]?.id ?? '';
                  persistPack();
                  jobs.record('套用 AI 劇本草稿', 'ok', `新增 ${d.addedScenarios.length} 個劇本、${d.addedCampaigns.length} 條戰役`);
                  studioToast('已套用草稿至目前資料包！可前往內嵌試玩驗證');
                  lastAiDraft = null;
                  renderCurrentRoute();
                },
              },
              '✓ 手動套用此草稿至資料包',
            ),
          ),
          h(
            'div',
            { className: 'kv-grid', style: { marginTop: '10px' } },
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '新增劇本'), h('span', { className: 'kv-val' }, d.addedScenarios.join('、') || '無')),
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '新增戰役'), h('span', { className: 'kv-val' }, d.addedCampaigns.join('、') || '無')),
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '套用後劇本總數'), h('span', { className: 'kv-val' }, String(d.totalScenariosAfter))),
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '套用後戰役總數'), h('span', { className: 'kv-val' }, String(d.totalCampaignsAfter))),
          ),
        ),
      );
    };

    paintDraftPreview();

    const campaignListBox = h('div', { className: 'card' }, h('div', { className: 'card-title' }, '目前資料包的連續戰役章節狀態'));
    if (!pack.campaigns || pack.campaigns.length === 0) {
      campaignListBox.appendChild(h('p', { className: 'page-sub' }, '目前尚未定義連續戰役。可於下方生成，或在專案總覽一鍵載入「星海同盟遠征軍」3 章示範包。'));
    } else {
      for (const camp of pack.campaigns) {
        const prog = loadCampaignProgress(camp.id);
        campaignListBox.appendChild(
          h(
            'div',
            { style: { marginBottom: '10px' } },
            h('strong', null, `${camp.title}${camp.subtitle ? ` — ${camp.subtitle}` : ''}`),
            h(
              'ul',
              { style: { margin: '6px 0 0 18px', fontSize: '13px' } },
              ...camp.chapters.map((ch) => {
                const unlocked = isChapterUnlocked(camp, ch.id, prog);
                const rec = prog.completed[ch.id];
                const badge = rec ? `★ ${rec.bestStars}/3（已通關 ${rec.wins} 次）` : unlocked ? '已解鎖' : '待解鎖';
                return h('li', null, `${ch.title}（${ch.scenarioId}）— ${badge}`);
              }),
            ),
          ),
        );
      }
    }

    shell.viewEl.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, 'AI 編劇與戰役草稿工坊'),
          h('p', { className: 'page-sub' }, `支援本機 OpenAI-compatible LLM（最多 ${AI_WRITER_MAX_REPAIR_ROUNDS} 輪驗證修復）與離線結構化生成；必經契約驗證與 Diff 確認後才寫入。`),
        ),
      ),
      h(
        'div',
        { className: 'card' },
        h(
          'div',
          { className: 'form-grid' },
          h(
            'div',
            { className: 'field' },
            h('label', null, '戰役標題'),
            h('input', { className: 'input', value: aiTitle, onChange: (e: Event) => (aiTitle = (e.target as HTMLInputElement).value.trim()) }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '章節數量（1–5）'),
            h('input', {
              className: 'input',
              type: 'number',
              min: '1',
              max: '5',
              value: String(aiChapters),
              onChange: (e: Event) => (aiChapters = Math.max(1, Math.min(5, Number((e.target as HTMLInputElement).value) || 2))),
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '使用 LLM 供應商（雲端／本機）'),
            (() => {
              const sel = h('select', {
                className: 'select',
                onChange: (e: Event) => (aiProviderId = (e.target as HTMLSelectElement).value),
              }) as HTMLSelectElement;
              sel.append(h('option', { value: '' }, '（使用預設 LLM）'));
              void fetchLlmConfig().then((cfg) => {
                if (!cfg) return;
                clearChildren(sel);
                for (const p of cfg.providers) {
                  const chosen = (aiProviderId || cfg.activeId) === p.id;
                  sel.append(h('option', { value: p.id, selected: chosen ? true : undefined }, `${p.name} · ${p.model || '預設'}`));
                }
                if (!aiProviderId) aiProviderId = cfg.activeId;
              });
              return h(
                'div',
                { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                sel,
                h('a', { className: 'btn btn-sm', href: '#/settings', style: { whiteSpace: 'nowrap' } }, '⚙ 管理／測試'),
              );
            })(),
          ),
        ),
        h(
          'div',
          { className: 'field', style: { marginTop: '8px' } },
          h('label', null, '戰役需求說明'),
          h('textarea', { className: 'textarea', style: { minHeight: '72px' }, value: aiBrief, onChange: (e: Event) => (aiBrief = (e.target as HTMLTextAreaElement).value) }),
        ),
        h(
          'div',
          { className: 'field', style: { marginTop: '8px' } },
          h('label', null, '選填：世界觀／NS Wiki 設定參考'),
          h('textarea', {
            className: 'textarea',
            style: { minHeight: '56px' },
            placeholder: '可貼上從 NS 或 TX Wiki 擷取的勢力、角色與地名背景…',
            value: aiContext,
            onChange: (e: Event) => (aiContext = (e.target as HTMLTextAreaElement).value),
          }),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' } },
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                const candidate = generateOfflineScenarioDraft(pack, {
                  title: aiTitle || '自訂連續戰役',
                  brief: aiBrief || '多階段戰術會戰',
                  chapterCount: aiChapters,
                  contextNote: aiContext,
                });
                const validated = parseDataPack(candidate);
                lastAiDraft = {
                  ok: Boolean(validated.pack && validated.errors.length === 0),
                  candidatePack: validated.pack,
                  rounds: 1,
                  errors: validated.errors,
                  diff: validated.pack ? computePackDiff(pack, validated.pack) : null,
                  mode: 'offline',
                };
                jobs.record('離線生成戰役草稿', lastAiDraft.ok ? 'ok' : 'err', lastAiDraft.ok ? `產生 ${aiChapters} 章草稿，待人工確認套用` : validated.errors[0]);
                studioToast(lastAiDraft.ok ? '已生成草稿並通過驗證，請檢視 Diff 後決定是否套用' : '草稿驗證失敗');
                paintDraftPreview();
              },
            },
            '⚡ 離線快速生成草稿（免 LLM）',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: async () => {
                studioToast('正在呼叫本機 LLM 並執行最多 3 輪契約驗證修復…');
                lastAiDraft = await runAiDraftWithRepair(
                  pack,
                  {
                    title: aiTitle || '自訂連續戰役',
                    brief: aiBrief || '多階段戰術會戰',
                    chapterCount: aiChapters,
                    contextNote: aiContext,
                  },
                  async (prompt, previousErrors) => {
                    const res = await fetch('./api/ai/llm-complete', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        providerId: aiProviderId || undefined,
                        prompt,
                        previousErrors,
                      }),
                    });
                    const data = (await res.json()) as { ok?: boolean; content?: string; error?: string };
                    if (!res.ok || !data.ok) {
                      throw new Error(data.error || `LLM 呼叫失敗（HTTP ${res.status}）`);
                    }
                    return data.content ?? '';
                  },
                );
                jobs.record(
                  'LLM 編劇草稿',
                  lastAiDraft.ok ? 'ok' : 'err',
                  lastAiDraft.ok
                    ? `第 ${lastAiDraft.rounds} 輪驗證通過，待人工套用`
                    : `失敗：${lastAiDraft.errors[0] ?? '未知錯誤'}`,
                );
                studioToast(lastAiDraft.ok ? 'LLM 草稿通過驗證！請檢視 Diff' : `LLM 生成失敗：${lastAiDraft.errors[0] ?? '請至設定頁測試 LLM 連線'}`);
                paintDraftPreview();
              },
            },
            '🤖 呼叫已選 LLM 生成（3 輪 Skill 自動修復）',
          ),
        ),
      ),
      draftPreviewBox,
      campaignListBox,
      (() => {
        const auditBox = h('div', { style: { marginTop: '10px' } });
        let skillExpanded = false;
        const skillPre = h(
          'pre',
          {
            style: {
              display: 'none',
              marginTop: '10px',
              padding: '12px',
              borderRadius: '8px',
              background: 'var(--bg-sunken, rgba(0,0,0,0.06))',
              border: '1px solid var(--line)',
              fontSize: '11.5px',
              lineHeight: '1.55',
              whiteSpace: 'pre-wrap',
              maxHeight: '360px',
              overflowY: 'auto',
              fontFamily: 'var(--font-mono)',
            },
          },
          CAMPAIGN_SKILL_MARKDOWN,
        );

        const paintAudit = () => {
          clearChildren(auditBox);
          const report = runCampaignQualityAudit(pack);
          auditBox.appendChild(
            h(
              'div',
              {
                style: {
                  fontSize: '12.5px',
                  fontWeight: '700',
                  marginBottom: '6px',
                  color: report.failures > 0 ? 'var(--err)' : report.warnings > 0 ? 'var(--warn)' : 'var(--ok)',
                },
              },
              `品質稽核分數：${report.score} / 100（通過 ${report.passed} · 警告 ${report.warnings} · 失敗 ${report.failures}）`,
            ),
          );
          for (const item of report.items) {
            const icon = item.level === 'ok' ? '✅' : item.level === 'warn' ? '⚠️' : '❌';
            auditBox.appendChild(
              h(
                'div',
                { style: { fontSize: '12px', padding: '4px 0', borderBottom: '1px dashed var(--line)' } },
                h('strong', null, `${icon} [${item.category}] `),
                item.message,
              ),
            );
          }
          jobs.record(
            '戰役 Skill 品質稽核',
            report.failures > 0 ? 'err' : 'ok',
            `${report.score} 分（通過 ${report.passed} / 警告 ${report.warnings} / 失敗 ${report.failures}）`,
          );
        };

        const toggleBtn = h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              skillExpanded = !skillExpanded;
              skillPre.style.display = skillExpanded ? 'block' : 'none';
              toggleBtn.textContent = skillExpanded ? '▲ 收合 SKILL.md 內容' : '📖 檢視完整 SKILL.md';
            },
          },
          '📖 檢視完整 SKILL.md',
        );

        return h(
          'div',
          { className: 'studio-card', style: { marginTop: '12px' } },
          h('h3', null, '📚 AI Harness 建置 Skill 規範與戰役品質稽核'),
          h(
            'div',
            { className: 'studio-muted', style: { fontSize: '12px', marginBottom: '10px' } },
            '已內建並自動注入至本機 LLM 編劇提示詞（原始檔：skills/battle-forge-campaign-builder/SKILL.md）。可直接複製或下載提供給 Claude Code、Codex、Antigravity 等外部 AI Harness 使用。',
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h(
              'button',
              {
                className: 'btn btn-primary btn-sm',
                onClick: () => {
                  paintAudit();
                  studioToast('已完成當前資料包的 Skill 品質稽核');
                },
              },
              '🔍 執行 Skill 品質稽核',
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  if (navigator.clipboard?.writeText) {
                    navigator.clipboard.writeText(CAMPAIGN_SKILL_MARKDOWN).then(
                      () => studioToast('已複製完整 SKILL.md，可直接貼入 AI Harness'),
                      () => studioToast('無法存取剪貼簿，請改用「下載 SKILL.md」'),
                    );
                  } else {
                    studioToast('此瀏覽器不支援剪貼簿，請改用「下載 SKILL.md」');
                  }
                },
              },
              '📋 複製 SKILL.md 給外部 AI Harness',
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  const blob = new Blob([CAMPAIGN_SKILL_MARKDOWN], { type: 'text/markdown;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'SKILL.md';
                  a.click();
                  URL.revokeObjectURL(url);
                  studioToast('已下載 battle-forge-campaign-builder/SKILL.md');
                },
              },
              '⬇ 下載 SKILL.md',
            ),
            toggleBtn,
          ),
          auditBox,
          skillPre,
        );
      })(),
    );
  }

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
    else if (route === 'units') renderUnits();
    else if (route === 'weapons') renderWeapons();
    else if (route === 'writer') renderWriter();
    else if (route === 'shared')
      renderSharedLibraryEditor(shell.viewEl, { pack, endpoints, onCommit: commitEditorPack, onToast: studioToast });
    else if (route === 'catalog') renderCatalog();
    else if (route === 'preview') renderPreview();
    else if (route === 'export') renderExport();
    else renderSettings();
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
      .then((data: { ok?: boolean; version?: string; host?: string; port?: number } | null) => {
        if (data?.ok) {
          jobs.record(
            '本機工坊伺服器',
            'ok',
            `已連線至 ${data.host ?? '127.0.0.1'}:${data.port ?? 8780}（v${data.version ?? '0.3.0'}）`,
          );
        }
      })
      .catch(() => {
        // Pure static / Vite dev mode: silent fallback
      });
  }
}

installApiTimeouts();
bootstrapStudio();
