import { writeStudioPreviewAudio } from '../../app/previewAudio';
import type { DataPack } from '../../types';
import {
  findStrategicExportViolations,
  validateStrategicCampaignPack,
  type StrategicCampaignPack,
  type TacticalMode,
} from '../../strategy/pack';
import { clearChildren, h } from '../../ui/dom';
import {
  fetchCsContext,
  fetchCsKbs,
  fetchNsBookContext,
  fetchNsBooks,
  type CsKbBrief,
  type NsBookBrief,
} from '../integrations';
import type { StudioServiceEndpoints } from '../services';
import {
  COMMANDER_STAT_TEMPLATES,
  computeStrategicPackDiff,
  createStarterStrategicPack,
  ensurePackStrategic,
  runStrategicAiDraftWithRepair,
  STRATEGIC_AI_MAX_REPAIR_ROUNDS,
  type StrategicAiDraftResult,
  type StrategicGenModule,
  type StrategicPresetGenre,
} from '../strategicAiWriter';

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

let activeSubTab: StrategicSubTab = 'ai';
let selectedRegionIdx = 0;
let selectedScenarioIdx = 0;
let kbText = '';
let kbSourceNote = '';
let csQuery = '';
let csKbsCache: CsKbBrief[] = [];
let csAutoScanAttempted = false;
let selectedCsKbId = '';
let nsBooksCache: NsBookBrief[] = [];
let selectedNsBookId = '';
let aiGenre: StrategicPresetGenre = 'logh_dual';
let aiModule: StrategicGenModule = 'full';
let aiTitle = '';
let aiBrief = '依掛載的世界觀知識庫建立大戰略勢力、領地拓撲、主要將領、開局陣位與 AI 進攻方針。';
let aiRegionCount = 12;
let aiCommanderCount = 14;
let lastDraft: StrategicAiDraftResult | null = null;
let draftPreviewOpen = true;
let draftPreviewTab: 'regions' | 'commanders' | 'scenarios' | 'doctrines' | 'json' = 'regions';
let appliedDraftOnce = false;
let llmGenerating = false;
let llmProgressLogs: string[] = [];
let llmStartedAt = 0;
let lastBoundProjectKey = '';
let statTemplateKey: keyof typeof COMMANDER_STAT_TEMPLATES = 'logh10';

export function renderStrategicEditor(root: HTMLElement, ctx: StrategicEditorContext): void {
  if (ctx.initialSubTab) {
    activeSubTab = ctx.initialSubTab;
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
                aiGenre = 'logh_dual';
                statTemplateKey = 'logh10';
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
                aiGenre = 'three_kingdoms';
                statTemplateKey = 'three_kingdoms5';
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
  if (selectedRegionIdx >= strategic.regions.length) selectedRegionIdx = 0;
  if (selectedScenarioIdx >= strategic.scenarios.length) selectedScenarioIdx = 0;
  const projectKey = `${pack.rules.title}::${strategic.id}`;
  if (lastBoundProjectKey !== projectKey) {
    lastBoundProjectKey = projectKey;
    aiTitle = pack.rules.title || strategic.title;
    aiGenre = strategic.domain === 'land' ? 'three_kingdoms' : 'logh_dual';
    lastDraft = null;
    appliedDraftOnce = false;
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
            className: `btn btn-sm ${activeSubTab === t.id ? 'btn-primary' : ''}`,
            onClick: () => {
              activeSubTab = t.id;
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

  if (activeSubTab === 'map') renderMapTab(body, strategic, commit, rerender);
  else if (activeSubTab === 'regions') renderRegionsTab(body, strategic, commit, rerender);
  else if (activeSubTab === 'commanders') renderCommandersTab(body, strategic, commit, rerender);
  else if (activeSubTab === 'scenarios') renderScenariosTab(body, strategic, commit, rerender);
  else renderAiAndDoctrineTab(body, strategic, ctx, commit, rerender);
}

function ownerColor(pack: StrategicCampaignPack, owner: number): string {
  const f = pack.factions.find((x) => x.id === owner);
  return f?.color ?? '#94a3b8';
}

function ownerName(pack: StrategicCampaignPack, owner: number): string {
  const f = pack.factions.find((x) => x.id === owner);
  return f ? f.name : '中立';
}

function renderMapTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  const canvas = h('canvas', {
    width: '720',
    height: '400',
    style: {
      width: '100%',
      maxWidth: '720px',
      height: 'auto',
      borderRadius: '8px',
      border: '1px solid var(--line)',
      background: '#0f172a',
      cursor: 'pointer',
      display: 'block',
    },
  }) as HTMLCanvasElement;

  // Ensure every node has coordinates
  pack.graph.nodes.forEach((n, idx) => {
    if (typeof n.x !== 'number') n.x = 90 + (idx % 6) * 105;
    if (typeof n.y !== 'number') n.y = 90 + Math.floor(idx / 6) * 110;
  });

  const paintCanvas = () => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#0f172a';
    g.fillRect(0, 0, canvas.width, canvas.height);

    // Draw edges
    g.strokeStyle = 'rgba(185, 155, 93, 0.65)';
    g.lineWidth = 2;
    for (let u = 0; u < pack.graph.adjacency.length; u += 1) {
      const a = pack.graph.nodes[u];
      if (!a) continue;
      for (const v of pack.graph.adjacency[u] ?? []) {
        if (v <= u) continue;
        const b = pack.graph.nodes[v];
        if (!b) continue;
        g.beginPath();
        g.moveTo(a.x ?? 0, a.y ?? 0);
        g.lineTo(b.x ?? 0, b.y ?? 0);
        g.stroke();
      }
    }

    // Draw nodes
    for (const node of pack.graph.nodes) {
      const reg = pack.regions[node.id];
      const owner = reg?.owner ?? node.owner ?? pack.neutralOwnerId;
      const selected = node.id === selectedRegionIdx;
      const x = node.x ?? 0;
      const y = node.y ?? 0;

      g.beginPath();
      g.arc(x, y, selected ? 16 : 12, 0, Math.PI * 2);
      g.fillStyle = ownerColor(pack, owner);
      g.fill();
      g.lineWidth = selected ? 3 : 1.5;
      g.strokeStyle = selected ? '#fde047' : '#e2e8f0';
      g.stroke();

      g.fillStyle = '#f8fafc';
      g.font = '12px sans-serif';
      g.textAlign = 'center';
      g.fillText(`${node.id}:${node.name}`, x, y + 28);
    }
  };

  let draggingIdx: number | null = null;
  const toCanvasCoords = (ev: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  canvas.addEventListener('mousedown', (ev) => {
    const pt = toCanvasCoords(ev);
    const hit = pack.graph.nodes.find((n) => Math.hypot((n.x ?? 0) - pt.x, (n.y ?? 0) - pt.y) <= 18);
    if (hit) {
      selectedRegionIdx = hit.id;
      draggingIdx = hit.id;
      paintCanvas();
    }
  });
  canvas.addEventListener('mousemove', (ev) => {
    if (draggingIdx === null) return;
    const pt = toCanvasCoords(ev);
    const node = pack.graph.nodes[draggingIdx];
    if (node) {
      node.x = Math.round(Math.max(24, Math.min(canvas.width - 24, pt.x)));
      node.y = Math.round(Math.max(24, Math.min(canvas.height - 34, pt.y)));
      paintCanvas();
    }
  });
  const endDrag = () => {
    if (draggingIdx !== null) {
      draggingIdx = null;
      commit();
      rerender();
    }
  };
  canvas.addEventListener('mouseup', endDrag);
  canvas.addEventListener('mouseleave', endDrag);

  paintCanvas();

  const curNode = pack.graph.nodes[selectedRegionIdx];
  const curNeighbors = new Set(pack.graph.adjacency[selectedRegionIdx] ?? []);
  let connectTargetId = pack.graph.nodes.find((n) => n.id !== selectedRegionIdx)?.id ?? 0;

  container.append(
    h(
      'div',
      { className: 'card' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } },
        h('div', { className: 'card-title', style: { margin: '0' } }, '星圖／州郡拓撲畫布（點擊選取、拖曳調整座標）'),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                const nextId = pack.graph.nodes.length;
                const x = 100 + ((nextId * 95) % 520);
                const y = 80 + ((nextId * 65) % 260);
                pack.graph.nodes.push({ id: nextId, name: `新領地 ${nextId}`, owner: pack.neutralOwnerId, x, y });
                pack.graph.adjacency.push([]);
                pack.regions.push({
                  index: nextId,
                  name: `新領地 ${nextId}`,
                  owner: pack.neutralOwnerId,
                  economy: 20000,
                  growthPerMille: 52,
                  taxPerMille: 30,
                  unrest: 20,
                  defence: 10000,
                  morale: 80,
                });
                selectedRegionIdx = nextId;
                commit(`已新增領地 ${nextId}`);
                rerender();
              },
            },
            '＋ 新增領地節點',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                const starter = createStarterStrategicPack({ genre: 'logh_dual', domain: pack.domain, tacticalMode: 'turn_based_fleet' });
                Object.assign(pack, starter);
                selectedRegionIdx = 0;
                commit('已重設為銀英雙勢力範本');
                rerender();
              },
            },
            '套用銀英範本',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                const starter = createStarterStrategicPack({ genre: 'three_kingdoms', domain: 'land', tacticalMode: 'realtime' });
                Object.assign(pack, starter);
                selectedRegionIdx = 0;
                commit('已重設為三國三勢力範本');
                rerender();
              },
            },
            '套用三國範本',
          ),
        ),
      ),
      canvas,
      curNode
        ? h(
            'div',
            { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' } },
            h('strong', null, `已選節點 #${curNode.id}（${curNode.name}）`),
            h('span', { className: 'studio-muted' }, `鄰接：[${Array.from(curNeighbors).join(', ')}]`),
            h(
              'select',
              {
                className: 'select',
                style: { width: 'auto' },
                onChange: (e: Event) => (connectTargetId = Number((e.target as HTMLSelectElement).value)),
              },
              ...pack.graph.nodes
                .filter((n) => n.id !== selectedRegionIdx)
                .map((n) => h('option', { value: String(n.id) }, `${n.id}: ${n.name}`)),
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  if (connectTargetId === selectedRegionIdx) return;
                  const a = pack.graph.adjacency[selectedRegionIdx] ?? [];
                  const b = pack.graph.adjacency[connectTargetId] ?? [];
                  if (a.includes(connectTargetId)) {
                    pack.graph.adjacency[selectedRegionIdx] = a.filter((x) => x !== connectTargetId);
                    pack.graph.adjacency[connectTargetId] = b.filter((x) => x !== selectedRegionIdx);
                    commit(`已中斷航道 ${selectedRegionIdx} ↔ ${connectTargetId}`);
                  } else {
                    a.push(connectTargetId);
                    b.push(selectedRegionIdx);
                    pack.graph.adjacency[selectedRegionIdx] = a;
                    pack.graph.adjacency[connectTargetId] = b;
                    commit(`已建立航道 ${selectedRegionIdx} ↔ ${connectTargetId}`);
                  }
                  rerender();
                },
              },
              '切換航道／官道連線',
            ),
          )
        : null,
    ),
  );
}

function renderRegionsTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  const ownerOptions = (cur: number) => [
    ...pack.factions.map((f) => h('option', { value: String(f.id), selected: cur === f.id ? true : undefined }, f.name)),
    h('option', { value: String(pack.neutralOwnerId), selected: cur === pack.neutralOwnerId ? true : undefined }, '中立'),
  ];

  const regTable = h(
    'table',
    { style: { width: '100%', borderCollapse: 'collapse', fontSize: '12px' } },
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        ...['ID', '領地名稱', '歸屬勢力', '經濟', '稅率(‰)', '動亂', '防禦'].map((col) =>
          h('th', { style: { textAlign: 'left', padding: '6px', borderBottom: '1px solid var(--line)' } }, col),
        ),
      ),
    ),
    h(
      'tbody',
      null,
      ...pack.regions.map((r) =>
        h(
          'tr',
          null,
          h('td', { style: { padding: '4px 6px' } }, String(r.index)),
          h(
            'td',
            { style: { padding: '4px 6px' } },
            h('input', {
              className: 'input',
              value: r.name,
              onChange: (e: Event) => {
                r.name = (e.target as HTMLInputElement).value.trim() || r.name;
                if (pack.graph.nodes[r.index]) pack.graph.nodes[r.index].name = r.name;
                commit();
              },
            }),
          ),
          h(
            'td',
            { style: { padding: '4px 6px' } },
            h(
              'select',
              {
                className: 'select',
                onChange: (e: Event) => {
                  r.owner = Number((e.target as HTMLSelectElement).value);
                  if (pack.graph.nodes[r.index]) pack.graph.nodes[r.index].owner = r.owner;
                  commit();
                },
              },
              ...ownerOptions(r.owner),
            ),
          ),
          h(
            'td',
            { style: { padding: '4px 6px' } },
            h('input', {
              className: 'input',
              type: 'number',
              value: String(r.economy),
              onChange: (e: Event) => {
                r.economy = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
                commit();
              },
            }),
          ),
          h(
            'td',
            { style: { padding: '4px 6px' } },
            h('input', {
              className: 'input',
              type: 'number',
              value: String(r.taxPerMille),
              onChange: (e: Event) => {
                r.taxPerMille = Math.max(0, Math.min(100, Number((e.target as HTMLInputElement).value) || 0));
                commit();
              },
            }),
          ),
          h(
            'td',
            { style: { padding: '4px 6px' } },
            h('input', {
              className: 'input',
              type: 'number',
              value: String(r.unrest),
              onChange: (e: Event) => {
                r.unrest = Math.max(0, Math.min(100, Number((e.target as HTMLInputElement).value) || 0));
                commit();
              },
            }),
          ),
          h(
            'td',
            { style: { padding: '4px 6px' } },
            h('input', {
              className: 'input',
              type: 'number',
              value: String(r.defence),
              onChange: (e: Event) => {
                r.defence = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
                commit();
              },
            }),
          ),
        ),
      ),
    ),
  );

  const sitesCard = h(
    'div',
    { className: 'card', style: { marginTop: '12px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
      h('div', { className: 'card-title', style: { margin: '0' } }, `據點／行星／關隘（${pack.sites.length}）`),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            const nextId = pack.sites.reduce((m, s) => Math.max(m, s.id), -1) + 1;
            const r = pack.regions[selectedRegionIdx] ?? pack.regions[0];
            pack.sites.push({
              id: nextId,
              regionId: r?.index ?? 0,
              name: `${r?.name ?? '星域'}要塞`,
              owner: r?.owner ?? pack.neutralOwnerId,
              isFortress: true,
              defence: 10000,
              maxDefence: 10000,
              economy: 12000,
              growthRate: 3,
              recoveryRate: 4,
              x: 960,
              y: 1020,
            });
            commit('已新增據點');
            rerender();
          },
        },
        '＋ 新增據點',
      ),
    ),
    ...pack.sites.map((s) =>
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px solid var(--line)' } },
        h('strong', null, `#${s.id}`),
        h('input', {
          className: 'input',
          style: { width: '160px' },
          value: s.name,
          onChange: (e: Event) => {
            s.name = (e.target as HTMLInputElement).value.trim() || s.name;
            commit();
          },
        }),
        h('span', { className: 'studio-muted' }, `所屬領地：${pack.regions[s.regionId]?.name ?? s.regionId}（${ownerName(pack, s.owner)}）`),
        h(
          'label',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' } },
          h('input', {
            type: 'checkbox',
            checked: s.isFortress ? true : undefined,
            onChange: (e: Event) => {
              s.isFortress = (e.target as HTMLInputElement).checked;
              commit();
            },
          }),
          '要塞／雄關',
        ),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              pack.sites = pack.sites.filter((x) => x.id !== s.id);
              commit('已刪除據點');
              rerender();
            },
          },
          '刪除',
        ),
      ),
    ),
  );

  container.append(
    h('div', { className: 'card', style: { overflowX: 'auto' } }, h('div', { className: 'card-title' }, '領地經濟與內政參數'), regTable),
    sitesCard,
  );
}

function renderCommandersTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  const tpl = COMMANDER_STAT_TEMPLATES[statTemplateKey];

  container.append(
    h(
      'div',
      { className: 'card' },
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' } },
        h('div', { className: 'card-title', style: { margin: '0' } }, `將領／武將花名冊（${pack.commanders.length} 位）`),
        h(
          'select',
          {
            className: 'select',
            style: { width: 'auto' },
            onChange: (e: Event) => {
              statTemplateKey = (e.target as HTMLSelectElement).value as keyof typeof COMMANDER_STAT_TEMPLATES;
              rerender();
            },
          },
          ...Object.entries(COMMANDER_STAT_TEMPLATES).map(([k, v]) =>
            h('option', { value: k, selected: k === statTemplateKey ? true : undefined }, v.label),
          ),
        ),
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: () => {
              const nextId = pack.commanders.reduce((m, c) => Math.max(m, c.id), 0) + 1;
              pack.commanders.push({
                id: nextId,
                faction: pack.factions[0]?.id ?? 0,
                name: `新將領 #${nextId}`,
                flagshipOrTitle: '主將',
                alive: true,
                regionId: 0,
                stats: { ...tpl.defaults },
              });
              commit(`已新增將領 #${nextId}`);
              rerender();
            },
          },
          '＋ 新增將領',
        ),
      ),
      ...pack.commanders.map((c) => {
        const statKeys = Array.from(new Set([...tpl.keys, ...Object.keys(c.stats)]));
        return h(
          'div',
          { style: { padding: '8px', border: '1px solid var(--line)', borderRadius: '8px', marginBottom: '8px' } },
          h(
            'div',
            { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
            h('strong', null, `#${c.id}`),
            h('input', {
              className: 'input',
              style: { width: '140px' },
              value: c.name,
              onChange: (e: Event) => {
                c.name = (e.target as HTMLInputElement).value.trim() || c.name;
                commit();
              },
            }),
            h(
              'select',
              {
                className: 'select',
                style: { width: 'auto' },
                onChange: (e: Event) => {
                  c.faction = Number((e.target as HTMLSelectElement).value);
                  commit();
                },
              },
              ...pack.factions.map((f) => h('option', { value: String(f.id), selected: c.faction === f.id ? true : undefined }, f.name)),
            ),
            h('input', {
              className: 'input',
              style: { width: '130px' },
              placeholder: '旗艦／官職',
              value: c.flagshipOrTitle ?? '',
              onChange: (e: Event) => {
                c.flagshipOrTitle = (e.target as HTMLInputElement).value.trim();
                commit();
              },
            }),
            h('input', {
              className: 'input',
              style: { width: '140px' },
              placeholder: '頭像檔名 (admiral_00.png)',
              value: c.portraitAssetId ?? '',
              onChange: (e: Event) => {
                c.portraitAssetId = (e.target as HTMLInputElement).value.trim() || undefined;
                commit();
              },
            }),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  pack.commanders = pack.commanders.filter((x) => x.id !== c.id);
                  commit('已移除將領');
                  rerender();
                },
              },
              '刪除',
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' } },
            ...statKeys.slice(0, 10).map((key) =>
              h(
                'label',
                { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' } },
                h('span', { className: 'studio-muted' }, key),
                h('input', {
                  className: 'input',
                  type: 'number',
                  style: { width: '64px', padding: '2px 6px' },
                  value: String(c.stats[key] ?? 0),
                  onChange: (e: Event) => {
                    c.stats[key] = Number((e.target as HTMLInputElement).value) || 0;
                    commit();
                  },
                }),
              ),
            ),
          ),
        );
      }),
    ),
  );
}

function renderScenariosTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  const scen = pack.scenarios[selectedScenarioIdx];

  container.append(
    h(
      'div',
      { className: 'card' },
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' } },
        h('div', { className: 'card-title', style: { margin: '0' } }, '時期劇本與初始陣位（StrategicScenarioSpec）'),
        h(
          'select',
          {
            className: 'select',
            style: { width: 'auto' },
            onChange: (e: Event) => {
              selectedScenarioIdx = Number((e.target as HTMLSelectElement).value) || 0;
              rerender();
            },
          },
          ...pack.scenarios.map((s, idx) =>
            h('option', { value: String(idx), selected: idx === selectedScenarioIdx ? true : undefined }, `${s.name} (${s.year}/${s.month})`),
          ),
        ),
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: () => {
              const idx = pack.scenarios.length + 1;
              pack.scenarios.push({
                id: `scen_${idx}`,
                name: `新時期劇本 #${idx}`,
                year: (scen?.year ?? 796) + 1,
                month: 1,
                turn: 1,
                treasury: pack.factions.map(() => 50000),
                fleets: [],
              });
              selectedScenarioIdx = pack.scenarios.length - 1;
              commit('已新增時期劇本');
              rerender();
            },
          },
          '＋ 新增時期劇本',
        ),
      ),
      scen
        ? h(
            'div',
            null,
            h(
              'div',
              { className: 'form-grid' },
              h(
                'div',
                { className: 'field' },
                h('label', null, '劇本名稱'),
                h('input', {
                  className: 'input',
                  value: scen.name,
                  onChange: (e: Event) => {
                    scen.name = (e.target as HTMLInputElement).value.trim() || scen.name;
                    commit();
                  },
                }),
              ),
              h(
                'div',
                { className: 'field' },
                h('label', null, '起始年份 / 月份'),
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px' } },
                  h('input', {
                    className: 'input',
                    type: 'number',
                    value: String(scen.year),
                    onChange: (e: Event) => {
                      scen.year = Number((e.target as HTMLInputElement).value) || scen.year;
                      commit();
                    },
                  }),
                  h('input', {
                    className: 'input',
                    type: 'number',
                    min: '1',
                    max: '12',
                    value: String(scen.month),
                    onChange: (e: Event) => {
                      scen.month = Math.max(1, Math.min(12, Number((e.target as HTMLInputElement).value) || 1));
                      commit();
                    },
                  }),
                ),
              ),
              h(
                'div',
                { className: 'field' },
                h('label', null, '各勢力初始軍費（逗號分隔）'),
                h('input', {
                  className: 'input',
                  value: scen.treasury.join(', '),
                  onChange: (e: Event) => {
                    scen.treasury = (e.target as HTMLInputElement).value
                      .split(',')
                      .map((s) => Math.max(0, Number(s.trim()) || 0));
                    commit();
                  },
                }),
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', marginBottom: '6px' } },
              h('strong', null, `初始艦隊／部隊陣位（${scen.fleets.length} 支）`),
              h(
                'button',
                {
                  className: 'btn btn-sm',
                  onClick: () => {
                    const n = scen.fleets.length + 1;
                    const firstCmd = pack.commanders[0]?.id ?? 0;
                    scen.fleets.push({
                      id: `fleet_${n}`,
                      name: `第 ${n} 軍團`,
                      faction: pack.factions[0]?.id ?? 0,
                      admiralId: firstCmd,
                      adjutantId: null,
                      regionId: 0,
                      destinationRegionId: null,
                      formationIndex: 0,
                      morale: 100,
                      shipsByKind: [3000, 1500, 1000],
                    });
                    commit('已新增部隊陣位');
                    rerender();
                  },
                },
                '＋ 新增初始部隊',
              ),
            ),
            ...scen.fleets.map((fl) => {
              const factionCmds = pack.commanders.filter((c) => c.faction === fl.faction);
              const cmdList = factionCmds.length > 0 ? factionCmds : pack.commanders;
              return h(
                'div',
                { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px solid var(--line)' } },
                h('input', {
                  className: 'input',
                  style: { width: '140px' },
                  value: fl.name,
                  onChange: (e: Event) => {
                    fl.name = (e.target as HTMLInputElement).value.trim() || fl.name;
                    commit();
                  },
                }),
                h(
                  'select',
                  {
                    className: 'select',
                    style: { width: 'auto' },
                    onChange: (e: Event) => {
                      fl.faction = Number((e.target as HTMLSelectElement).value);
                      commit();
                      rerender();
                    },
                  },
                  ...pack.factions.map((f) => h('option', { value: String(f.id), selected: fl.faction === f.id ? true : undefined }, f.name)),
                ),
                h(
                  'select',
                  {
                    className: 'select',
                    style: { width: 'auto' },
                    title: '主將',
                    onChange: (e: Event) => {
                      fl.admiralId = Number((e.target as HTMLSelectElement).value);
                      commit();
                    },
                  },
                  ...cmdList.map((c) =>
                    h('option', { value: String(c.id), selected: fl.admiralId === c.id ? true : undefined }, `主將:${c.name}`),
                  ),
                ),
                h(
                  'select',
                  {
                    className: 'select',
                    style: { width: 'auto' },
                    title: '副將（選填）',
                    onChange: (e: Event) => {
                      const raw = (e.target as HTMLSelectElement).value;
                      fl.adjutantId = raw === '' ? null : Number(raw);
                      commit();
                    },
                  },
                  h('option', { value: '', selected: fl.adjutantId === null || fl.adjutantId === undefined ? true : undefined }, '副將:(無)'),
                  ...cmdList.map((c) =>
                    h('option', { value: String(c.id), selected: fl.adjutantId === c.id ? true : undefined }, `副將:${c.name}`),
                  ),
                ),
                h(
                  'select',
                  {
                    className: 'select',
                    style: { width: 'auto' },
                    title: '起始領地',
                    onChange: (e: Event) => {
                      fl.regionId = Number((e.target as HTMLSelectElement).value);
                      commit();
                    },
                  },
                  ...pack.regions.map((r) => h('option', { value: String(r.index), selected: fl.regionId === r.index ? true : undefined }, `駐地:${r.name}`)),
                ),
                h('input', {
                  className: 'input',
                  style: { width: '160px' },
                  title: '兵種數量（逗號分隔）',
                  value: fl.shipsByKind.join(','),
                  onChange: (e: Event) => {
                    fl.shipsByKind = (e.target as HTMLInputElement).value
                      .split(',')
                      .map((x) => Math.max(0, Number(x.trim()) || 0));
                    commit();
                  },
                }),
                h(
                  'button',
                  {
                    className: 'btn btn-sm',
                    onClick: () => {
                      scen.fleets = scen.fleets.filter((x) => x.id !== fl.id);
                      commit('已刪除部隊陣位');
                      rerender();
                    },
                  },
                  '刪除',
                ),
              );
            }),
          )
        : h('p', { className: 'page-sub' }, '尚無時期劇本。'),
    ),
  );
}

function renderAiAndDoctrineTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  ctx: StrategicEditorContext,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  // 1. Doctrine routes card
  const doctrineCard = h(
    'div',
    { className: 'card', style: { marginBottom: '12px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
      h('div', { className: 'card-title', style: { margin: '0' } }, `步驟 3：AI 戰略方針路線微調（${pack.doctrines.length} 條）`),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            pack.doctrines.push({
              id: `doc_${pack.doctrines.length + 1}`,
              faction: pack.factions[0]?.id ?? 0,
              stateCode: 0,
              description: '新進攻路線',
              routes: [[0]],
            });
            commit('已新增 AI 方針');
            rerender();
          },
        },
        '＋ 新增方針',
      ),
    ),
    ...pack.doctrines.map((d, idx) =>
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px solid var(--line)' } },
        h('span', { className: 'studio-muted' }, ownerName(pack, d.faction)),
        h('input', {
          className: 'input',
          style: { width: '70px' },
          type: 'number',
          title: '態勢碼 stateCode',
          value: String(d.stateCode),
          onChange: (e: Event) => {
            d.stateCode = Number((e.target as HTMLInputElement).value) || 0;
            commit();
          },
        }),
        h('input', {
          className: 'input',
          style: { width: '210px' },
          value: d.description,
          onChange: (e: Event) => {
            d.description = (e.target as HTMLInputElement).value;
            commit();
          },
        }),
        h('input', {
          className: 'input',
          style: { width: '180px' },
          title: '攻略領地 ID 序列（逗號分隔，多條以 ; 分隔）',
          value: d.routes.map((r) => r.join(',')).join('; '),
          onChange: (e: Event) => {
            d.routes = (e.target as HTMLInputElement).value
              .split(';')
              .map((seg) =>
                seg
                  .split(',')
                  .map((n) => Number(n.trim()))
                  .filter((n) => Number.isFinite(n)),
              )
              .filter((arr) => arr.length > 0);
            commit();
          },
        }),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              pack.doctrines.splice(idx, 1);
              commit('已刪除 AI 方針');
              rerender();
            },
          },
          '刪除',
        ),
      ),
    ),
  );

  // Auto-scan CS KBs once on first open so dropdown is ready immediately when CS (:8020) is online
  if (!csAutoScanAttempted && csKbsCache.length === 0) {
    csAutoScanAttempted = true;
    void fetchCsKbs(ctx.endpoints.csUrl).then((list) => {
      if (list.online && list.kbs.length > 0) {
        csKbsCache = list.kbs;
        if (!selectedCsKbId) {
          const indexed = list.kbs.find((k) => k.chunksCount > 0);
          if (indexed) selectedCsKbId = indexed.id;
        }
        rerender();
      }
    });
  }

  // 1. Knowledge Base mount card (CS + NS + local Markdown/TXT)
  const csKbSelect = h('select', {
    className: 'select',
    style: { width: 'auto', minWidth: '200px' },
    onChange: (e: Event) => (selectedCsKbId = (e.target as HTMLSelectElement).value),
  }) as HTMLSelectElement;
  if (csKbsCache.length === 0) {
    csKbSelect.append(h('option', { value: '' }, '（點擊掃描 CS 知識庫，或直接輸入關鍵字）'));
  } else {
    csKbSelect.append(
      h('option', { value: '', selected: !selectedCsKbId ? true : undefined }, '（全部 CS 知識庫跨庫檢索）'),
    );
    for (const k of csKbsCache) {
      const statText = k.chunksCount > 0 ? `${k.filesCount} 檔 · ${k.chunksCount} 段` : '尚未建立索引';
      csKbSelect.append(
        h(
          'option',
          { value: k.id, selected: k.id === selectedCsKbId ? true : undefined },
          `${k.name}（${statText}）`,
        ),
      );
    }
  }

  const nsBookSelect = h('select', {
    className: 'select',
    style: { width: 'auto', minWidth: '180px' },
    onChange: (e: Event) => (selectedNsBookId = (e.target as HTMLSelectElement).value),
  }) as HTMLSelectElement;
  if (nsBooksCache.length === 0) {
    nsBookSelect.append(h('option', { value: '' }, '（先點擊掃描 NS 書庫）'));
  } else {
    for (const b of nsBooksCache) {
      nsBookSelect.append(
        h('option', { value: b.id, selected: b.id === selectedNsBookId ? true : undefined }, `${b.name}（${b.chaptersWritten} 章）`),
      );
    }
  }

  const kbTextarea = h('textarea', {
    className: 'input',
    rows: '6',
    style: { width: '100%', marginTop: '8px', fontFamily: 'monospace', fontSize: '12px' },
    placeholder: '掛載 CS 知識庫、NS 書庫設定集，或直接貼上世界觀／人物／地理 Markdown 文本…',
    value: kbText,
    onInput: (e: Event) => (kbText = (e.target as HTMLTextAreaElement).value),
  }) as HTMLTextAreaElement;

  const kbCard = h(
    'div',
    { className: 'card', style: { marginBottom: '12px' } },
    h('div', { className: 'card-title' }, '步驟 1：掛載知識庫（CS 知識庫 ／ Novel Studio 書庫 ／ 本地 Markdown）'),
    // Row 1: Chat Studio KB
    h(
      'div',
      { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' } },
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: async () => {
            const list = await fetchCsKbs(ctx.endpoints.csUrl);
            if (!list.online || list.kbs.length === 0) {
              ctx.onToast(list.error || '未找到線上 CS 知識庫（請確認 CS 已啟動於 :8020）');
              return;
            }
            csKbsCache = list.kbs;
            if (!selectedCsKbId) {
              const indexed = list.kbs.find((k) => k.chunksCount > 0);
              selectedCsKbId = indexed ? indexed.id : list.kbs[0].id;
            }
            ctx.onToast(`已掃描 ${list.kbs.length} 個 CS 知識庫`);
            rerender();
          },
        },
        '🔄 掃描 CS 知識庫',
      ),
      csKbSelect,
      h('input', {
        className: 'input',
        style: { width: '190px' },
        placeholder: '檢索關鍵字（留空取精華段落）',
        value: csQuery,
        onInput: (e: Event) => (csQuery = (e.target as HTMLInputElement).value),
      }),
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: async () => {
            const res = await fetchCsContext(ctx.endpoints.csUrl, csQuery, selectedCsKbId);
            if (!res.ok) {
              ctx.onToast(res.error || 'CS 知識庫讀取失敗');
              return;
            }
            kbText = res.context;
            kbSourceNote = `已掛載 CS（${res.sources.join('、')}，共 ${res.context.length} 字）`;
            ctx.onToast(kbSourceNote);
            rerender();
          },
        },
        '📚 載入 CS 知識庫',
      ),
    ),
    // Row 2: Novel Studio Books
    h(
      'div',
      { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: async () => {
            const list = await fetchNsBooks(ctx.endpoints.nsUrl);
            if (!list.online || list.books.length === 0) {
              ctx.onToast(list.error || '未找到線上 NS 書籍');
              return;
            }
            nsBooksCache = list.books;
            if (!selectedNsBookId) selectedNsBookId = list.books[0].id;
            ctx.onToast(`已掃描 ${list.books.length} 本 NS 書籍`);
            rerender();
          },
        },
        '🔄 掃描 NS 書庫',
      ),
      nsBookSelect,
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: async () => {
            if (!selectedNsBookId) {
              ctx.onToast('請先掃描並選擇一本 NS 書籍');
              return;
            }
            const res = await fetchNsBookContext(ctx.endpoints.nsUrl, selectedNsBookId);
            if (!res.ok) {
              ctx.onToast(res.error || 'NS 設定集讀取失敗');
              return;
            }
            kbText = res.context;
            kbSourceNote = `已掛載 NS 書庫（${res.sources.join('、')}，共 ${res.context.length} 字）`;
            ctx.onToast(kbSourceNote);
            rerender();
          },
        },
        '📖 載入 NS 設定集',
      ),
    ),
    kbSourceNote ? h('div', { className: 'studio-muted', style: { fontSize: '12px', marginTop: '6px' } }, kbSourceNote) : null,
    kbTextarea,
  );

  // 3. Modular LLM generation card
  const draftBox = h('div', { style: { marginTop: '10px' } });
  if (lastDraft) {
    if (!lastDraft.ok || !lastDraft.candidate || !lastDraft.diff) {
      draftBox.append(
        h(
          'div',
          { className: 'card', style: { borderColor: 'var(--err)' } },
          h('strong', null, `草稿驗證未通過（已自動修復 ${lastDraft.rounds} 輪）`),
          h('ul', null, ...lastDraft.errors.map((e) => h('li', null, e))),
        ),
      );
    } else {
      const d = lastDraft.diff;
      const cand = lastDraft.candidate;
      const existingCmdIds = new Set(pack.commanders.map((c) => c.id));
      const existingScenIds = new Set(pack.scenarios.map((s) => s.id));

      const candOwnerName = (id: number) => cand.factions.find((f) => f.id === id)?.name ?? '中立';
      const candOwnerColor = (id: number) => cand.factions.find((f) => f.id === id)?.color ?? '#94a3b8';
      const candRegionName = (idx: number) => cand.regions[idx]?.name ?? `#${idx}`;
      const candCmdName = (id: number) => cand.commanders.find((c) => c.id === id)?.name ?? `#${id}`;

      const previewTabs: Array<{ id: typeof draftPreviewTab; label: string }> = [
        { id: 'regions', label: `勢力與領地 (${cand.factions.length}/${cand.regions.length})` },
        { id: 'commanders', label: `將領 (${cand.commanders.length})` },
        { id: 'scenarios', label: `劇本與部隊 (${cand.scenarios.length})` },
        { id: 'doctrines', label: `AI 方針 (${cand.doctrines.length})` },
        { id: 'json', label: '原始 JSON' },
      ];

      const renderPreviewBody = (): HTMLElement => {
        const scrollStyle = {
          maxHeight: '300px',
          overflowY: 'auto',
          marginTop: '8px',
          padding: '8px',
          border: '1px solid var(--line)',
          borderRadius: '6px',
          background: 'var(--bg-sunken)',
          fontSize: '12px',
        };
        if (draftPreviewTab === 'regions') {
          return h(
            'div',
            { style: scrollStyle },
            h(
              'div',
              { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' } },
              ...cand.factions.map((f) =>
                h(
                  'span',
                  {
                    style: {
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      border: `1px solid ${f.color}`,
                      fontWeight: '600',
                    },
                  },
                  h('span', { style: { width: '8px', height: '8px', borderRadius: '50%', background: f.color, display: 'inline-block' } }),
                  `${f.name}（首都：${f.capitalRegionId !== undefined ? candRegionName(f.capitalRegionId) : '未定'}）`,
                ),
              ),
            ),
            h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: '6px' } },
              ...cand.regions.map((r) =>
                h(
                  'div',
                  {
                    style: {
                      padding: '5px 8px',
                      border: '1px solid var(--line)',
                      borderRadius: '5px',
                      background: 'var(--bg-card)',
                    },
                  },
                  h(
                    'div',
                    { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' } },
                    h('strong', null, `#${r.index} ${r.name}`),
                    h('span', { style: { color: candOwnerColor(r.owner), fontWeight: '600' } }, candOwnerName(r.owner)),
                  ),
                  h('div', { className: 'studio-muted', style: { fontSize: '11px' } }, `經濟 ${r.economy.toLocaleString()} · 城防 ${r.defence.toLocaleString()}`),
                ),
              ),
            ),
          );
        }
        if (draftPreviewTab === 'commanders') {
          const sorted = [...cand.commanders].sort((a, b) => {
            const aNew = !existingCmdIds.has(a.id) ? 0 : 1;
            const bNew = !existingCmdIds.has(b.id) ? 0 : 1;
            return aNew - bNew || a.faction - b.faction || a.id - b.id;
          });
          return h(
            'div',
            { style: scrollStyle },
            ...sorted.map((c) => {
              const isNew = !existingCmdIds.has(c.id);
              const statLine = Object.entries(c.stats)
                .slice(0, 6)
                .map(([k, v]) => `${k}:${v}`)
                .join(' · ');
              return h(
                'div',
                {
                  style: {
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap',
                    padding: '4px 0',
                    borderBottom: '1px solid var(--line)',
                  },
                },
                h(
                  'span',
                  null,
                  isNew
                    ? h('span', { className: 'chip chip-accent', style: { marginRight: '6px', fontSize: '10px' } }, 'NEW')
                    : null,
                  h('strong', null, c.name),
                  h('span', { style: { color: candOwnerColor(c.faction), marginLeft: '6px' } }, `[${candOwnerName(c.faction)}]`),
                  c.flagshipOrTitle ? h('span', { className: 'studio-muted', style: { marginLeft: '6px' } }, c.flagshipOrTitle) : null,
                  h('span', { className: 'studio-muted', style: { marginLeft: '6px' } }, `@ ${candRegionName(c.regionId)}`),
                ),
                h('span', { className: 'studio-muted', style: { fontFamily: 'monospace', fontSize: '11px' } }, statLine),
              );
            }),
          );
        }
        if (draftPreviewTab === 'scenarios') {
          return h(
            'div',
            { style: scrollStyle },
            ...cand.scenarios.map((s) => {
              const isNew = !existingScenIds.has(s.id);
              return h(
                'div',
                { style: { marginBottom: '10px', paddingBottom: '8px', borderBottom: '1px solid var(--line)' } },
                h(
                  'div',
                  { style: { marginBottom: '4px' } },
                  isNew
                    ? h('span', { className: 'chip chip-accent', style: { marginRight: '6px', fontSize: '10px' } }, 'NEW')
                    : null,
                  h('strong', null, `${s.name}（${s.year}年${s.month}月 · ${s.fleets.length} 支軍團）`),
                ),
                s.summary ? h('div', { className: 'studio-muted', style: { marginBottom: '4px' } }, s.summary) : null,
                h(
                  'div',
                  { className: 'studio-muted', style: { marginBottom: '4px', fontSize: '11px' } },
                  `初始軍資：${s.treasury.map((t, i) => `${candOwnerName(i)} ${t.toLocaleString()}`).join(' ／ ')}`,
                ),
                ...s.fleets.map((fl) => {
                  const total = fl.shipsByKind.reduce((a, b) => a + b, 0);
                  return h(
                    'div',
                    { style: { paddingLeft: '10px', fontSize: '11.5px', paddingTop: '2px' } },
                    `• `,
                    h('span', { style: { color: candOwnerColor(fl.faction), fontWeight: '600' } }, `[${candOwnerName(fl.faction)}] `),
                    `${fl.name}（主將：${candCmdName(fl.admiralId)} · 駐地：${candRegionName(fl.regionId)} · 兵力 ${total.toLocaleString()}）`,
                  );
                }),
              );
            }),
          );
        }
        if (draftPreviewTab === 'doctrines') {
          return h(
            'div',
            { style: scrollStyle },
            ...(cand.doctrines.length > 0
              ? cand.doctrines.map((doc) =>
                  h(
                    'div',
                    { style: { padding: '4px 0', borderBottom: '1px solid var(--line)' } },
                    h('strong', { style: { color: candOwnerColor(doc.faction) } }, `[${candOwnerName(doc.faction)}] `),
                    doc.description,
                    h(
                      'span',
                      { className: 'studio-muted', style: { marginLeft: '6px' } },
                      `（路線：${doc.routes.map((rt) => rt.map((r) => candRegionName(r)).join('→')).join('；')}）`,
                    ),
                  ),
                )
              : [h('div', { className: 'studio-muted' }, '（此草稿未含 AI 攻略路線）')]),
          );
        }
        return h(
          'div',
          { style: scrollStyle },
          h(
            'pre',
            { style: { margin: '0', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: '11px' } },
            JSON.stringify({ ...cand, tacticalMaps: `[已省略 ${cand.tacticalMaps?.length ?? 0} 張戰場格網]` }, null, 2),
          ),
        );
      };

      draftBox.append(
        h(
          'div',
          { className: 'card', style: { borderColor: 'var(--ok)' } },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('strong', null, `✅ 草稿驗證通過（${lastDraft.mode === 'llm' ? `LLM 第 ${lastDraft.rounds} 輪` : '離線範本'} · 尚未寫入專案，可先預覽再決定）`),
            h(
              'div',
              { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-sm',
                  onClick: () => {
                    draftPreviewOpen = !draftPreviewOpen;
                    rerender();
                  },
                },
                draftPreviewOpen ? '▾ 收合草稿預覽' : '👁 展開檢視草稿內容',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-primary btn-sm',
                  onClick: () => {
                    if (!lastDraft?.candidate) return;
                    ctx.pack.strategic = JSON.parse(JSON.stringify(lastDraft.candidate));
                    ctx.pack.rules.tacticalMode = ctx.pack.strategic!.tacticalMode;
                    ctx.onPersist();
                    ctx.onJob?.('套用大戰略 AI 草稿', 'ok', `${d.regionsAfter} 領地、${d.commandersAfter} 將領、${d.scenariosAfter} 劇本`);
                    ctx.onToast('已套用大戰略草稿！接下來可依序前往星圖、領地、將領與時期劇本細修');
                    lastDraft = null;
                    appliedDraftOnce = true;
                    rerender();
                  },
                },
                '✓ 確認套用此草稿',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-sm',
                  onClick: () => {
                    lastDraft = null;
                    ctx.onToast('已放棄此份草稿，專案資料維持原狀');
                    rerender();
                  },
                },
                '✕ 放棄草稿',
              ),
            ),
          ),
          h(
            'div',
            { className: 'kv-grid', style: { marginTop: '8px' } },
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '勢力數'), h('span', { className: 'kv-val' }, String(d.factionsAfter))),
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '領地數'), h('span', { className: 'kv-val' }, String(d.regionsAfter))),
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '將領數'), h('span', { className: 'kv-val' }, `${d.commandersAfter} (${d.commandersDelta >= 0 ? '+' : ''}${d.commandersDelta})`)),
            h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '時期劇本數'), h('span', { className: 'kv-val' }, `${d.scenariosAfter} (${d.scenariosDelta >= 0 ? '+' : ''}${d.scenariosDelta})`)),
          ),
          draftPreviewOpen
            ? h(
                'div',
                { style: { marginTop: '10px' } },
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                  ...previewTabs.map((t) =>
                    h(
                      'button',
                      {
                        type: 'button',
                        className: `btn btn-sm ${draftPreviewTab === t.id ? 'btn-primary' : ''}`,
                        style: { fontSize: '11.5px', padding: '3px 8px' },
                        onClick: () => {
                          draftPreviewTab = t.id;
                          rerender();
                        },
                      },
                      t.label,
                    ),
                  ),
                ),
                renderPreviewBody(),
              )
            : null,
        ),
      );
    }
  }

  const llmCard = h(
    'div',
    { className: 'card', style: { marginBottom: '12px' } },
    h('div', { className: 'card-title' }, `步驟 2：LLM 分模組大戰略生成（最多 ${STRATEGIC_AI_MAX_REPAIR_ROUNDS} 輪 Schema 自動修復）`),
    h(
      'div',
      { className: 'form-grid' },
      h(
        'div',
        { className: 'field' },
        h('label', null, '生成目標模組'),
        h(
          'select',
          {
            className: 'select',
            onChange: (e: Event) => (aiModule = (e.target as HTMLSelectElement).value as StrategicGenModule),
          },
          h('option', { value: 'full', selected: aiModule === 'full' ? true : undefined }, '完整大戰略包（勢力+星圖+將領+劇本+方針）'),
          h('option', { value: 'commanders', selected: aiModule === 'commanders' ? true : undefined }, '僅補齊將領花名冊'),
          h('option', { value: 'scenarios', selected: aiModule === 'scenarios' ? true : undefined }, '僅生成新時期劇本與陣位'),
          h('option', { value: 'doctrines', selected: aiModule === 'doctrines' ? true : undefined }, '僅生成 AI 戰略方針路線'),
        ),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '題材風格'),
        h(
          'select',
          {
            className: 'select',
            onChange: (e: Event) => (aiGenre = (e.target as HTMLSelectElement).value as StrategicPresetGenre),
          },
          h('option', { value: 'three_kingdoms', selected: aiGenre === 'three_kingdoms' ? true : undefined }, '歷史多勢力州郡爭霸（5 圍：明末／三國／戰國等）'),
          h('option', { value: 'logh_dual', selected: aiGenre === 'logh_dual' ? true : undefined }, '銀河英雄傳說（星域迴廊・10 圍）'),
        ),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '目標領地數 / 將領數'),
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
          h('input', {
            className: 'input',
            type: 'number',
            min: '4',
            max: '32',
            value: String(aiRegionCount),
            onChange: (e: Event) => (aiRegionCount = Math.max(4, Math.min(32, Number((e.target as HTMLInputElement).value) || 8))),
          }),
          h('input', {
            className: 'input',
            type: 'number',
            min: '2',
            max: '40',
            value: String(aiCommanderCount),
            onChange: (e: Event) => (aiCommanderCount = Math.max(2, Math.min(40, Number((e.target as HTMLInputElement).value) || 8))),
          }),
        ),
      ),
    ),
    h(
      'div',
      { className: 'field', style: { marginTop: '8px' } },
      h('label', null, '常用擴充提示卡片（點擊一鍵帶入對應模組與需求，適合先建骨架再逐步擴充）'),
      h(
        'div',
        { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '6px' } },
        ...(
          [
            {
              label: '🗺 初版完整骨架',
              mod: 'full' as StrategicGenModule,
              brief:
                '完全依掛載知識庫與專案標題建立核心勢力、主要城池拓撲、代表將領、1 個開局時期劇本與 AI 攻略方針（一律使用繁體中文，嚴禁沿用三國／銀英範本）。',
            },
            {
              label: `🎖 將領不夠（增補 +${aiCommanderCount} 名）`,
              mod: 'commanders' as StrategicGenModule,
              brief: `目前各勢力將領數量不足，請參考知識庫與史實，為每個勢力平均增補約 ${aiCommanderCount} 位具代表性的歷史名將與謀臣，並合理配置駐地與能力數值（一律使用繁體中文）。`,
            },
            {
              label: '⚔ 初始部隊不夠（依史實增兵與開局）',
              mod: 'scenarios' as StrategicGenModule,
              brief:
                '目前初始部隊與開局劇本偏少，請按照史實建立新的時期劇本，並為每個勢力在關鍵前線、要塞與都城配置充足且符合歷史編制的初始軍團與主將（一律使用繁體中文）。',
            },
            {
              label: '🧭 補齊各勢力 AI 攻略路線',
              mod: 'doctrines' as StrategicGenModule,
              brief:
                '請為每個勢力設計 2 條以上符合地緣與史實的進攻與防禦路線（如北伐、南下、守江），讓 AI 具備明確的戰略推進目標（一律使用繁體中文）。',
            },
            {
              label: '🏰 強化重鎮城防與經濟差異',
              mod: 'full' as StrategicGenModule,
              brief:
                '請在現有世界觀基礎上，強化都城、關隘、渡口與軍事重鎮的城防與經濟差異，讓核心戰線與補給要衝更具戰略價值（一律使用繁體中文）。',
            },
          ] as const
        ).map((preset) =>
          h(
            'button',
            {
              type: 'button',
              className: 'btn btn-sm',
              style: { fontSize: '12px' },
              onClick: () => {
                aiModule = preset.mod;
                aiBrief = preset.brief;
                ctx.onToast(`已帶入「${preset.label}」提示並切換對應模組`);
                rerender();
              },
            },
            preset.label,
          ),
        ),
      ),
      h('label', null, '設計需求提示'),
      h('input', {
        className: 'input',
        value: aiBrief,
        onInput: (e: Event) => (aiBrief = (e.target as HTMLInputElement).value),
      }),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' } },
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          disabled: llmGenerating ? true : undefined,
          onClick: async () => {
            llmGenerating = true;
            llmStartedAt = Date.now();
            llmProgressLogs = [];
            lastDraft = null;
            const pushLog = (msg: string) => {
              const sec = Math.max(0, Math.round((Date.now() - llmStartedAt) / 1000));
              llmProgressLogs = [...llmProgressLogs.slice(-12), `[+${sec}s] ${msg}`];
              rerender();
            };
            pushLog(
              `啟動大戰略生成（標題：${aiTitle || pack.title}，領地約 ${aiRegionCount}、將領約 ${aiCommanderCount}，知識庫 ${kbText.trim().length} 字）`,
            );
            ctx.onToast('正在呼叫 LLM 生成大戰略草稿，請留意下方即時進度…');
            const tick = window.setInterval(() => {
              if (llmGenerating) rerender();
            }, 2000);
            try {
              lastDraft = await runStrategicAiDraftWithRepair(
                pack,
                {
                  title: aiTitle || pack.title,
                  brief: aiBrief,
                  genre: aiGenre,
                  domain: pack.domain,
                  tacticalMode: pack.tacticalMode,
                  module: aiModule,
                  regionCount: aiRegionCount,
                  commanderCount: aiCommanderCount,
                  knowledgeContext: kbText.trim() || undefined,
                },
                async (prompt, previousErrors) => {
                  const res = await fetch('./api/ai/llm-complete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      providerId: ctx.aiProviderId || undefined,
                      prompt,
                      systemPrompt:
                        '你是 Battle-Forge 大戰略劇本設計師。請嚴格輸出合法 JSON，不要包含 Markdown 說明或額外文字。',
                      previousErrors,
                    }),
                  });
                  if (!res.ok) throw new Error(`LLM 伺服器回應 HTTP ${res.status}`);
                  const data = (await res.json()) as {
                    ok?: boolean;
                    content?: string;
                    text?: string;
                    error?: string;
                  };
                  const out = data.content || data.text || '';
                  if (!data.ok || !out) throw new Error(data.error || 'LLM 未回傳內容');
                  return out;
                },
                pushLog,
              );
              if (lastDraft.ok && lastDraft.candidate) {
                draftPreviewOpen = true;
                draftPreviewTab =
                  aiModule === 'commanders'
                    ? 'commanders'
                    : aiModule === 'scenarios'
                      ? 'scenarios'
                      : aiModule === 'doctrines'
                        ? 'doctrines'
                        : 'regions';
                ctx.onJob?.(
                  'LLM 生成大戰略草稿',
                  'ok',
                  `${lastDraft.candidate.title}（${lastDraft.candidate.factions.length} 勢力、${lastDraft.candidate.regions.length} 領地、${lastDraft.candidate.commanders.length} 將領）`,
                );
                ctx.onToast('✅ 大戰略草稿生成並驗證通過！請按「確認套用此草稿」');
              } else {
                ctx.onJob?.('LLM 生成大戰略草稿', 'err', lastDraft.errors[0] || '草稿驗證未通過');
                ctx.onToast(`⚠ 生成失敗：${lastDraft.errors[0] || '請檢視錯誤清單'}`);
              }
            } finally {
              window.clearInterval(tick);
              llmGenerating = false;
              rerender();
            }
          },
        },
        llmGenerating
          ? `⏳ LLM 生成中（已耗時 ${Math.max(1, Math.round((Date.now() - llmStartedAt) / 1000))} 秒）…`
          : '✨ 參考知識庫以 LLM 生成草稿',
      ),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            const candidate = createStarterStrategicPack({
              title: aiTitle || pack.title,
              genre: aiGenre,
              domain: pack.domain,
              tacticalMode: pack.tacticalMode,
            });
            lastDraft = {
              ok: true,
              candidate,
              rounds: 1,
              errors: [],
              diff: computeStrategicPackDiff(pack, candidate),
              mode: 'offline',
            };
            ctx.onToast('已產生離線結構化大戰略草稿');
            rerender();
          },
        },
        '⚡ 離線結構化生成預覽',
      ),
      h('a', { className: 'btn btn-sm', href: '#/settings' }, '⚙ 設定與測試 LLM'),
    ),
    llmGenerating || llmProgressLogs.length > 0
      ? h(
          'div',
          {
            className: 'card',
            style: {
              marginTop: '10px',
              borderColor: llmGenerating ? 'var(--accent)' : 'var(--line)',
              background: 'var(--bg-sunken)',
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' } },
            h(
              'strong',
              { style: { fontSize: '12.5px' } },
              llmGenerating
                ? `⏳ LLM 即時進度（已耗時 ${Math.max(1, Math.round((Date.now() - llmStartedAt) / 1000))} 秒，領地／將領越多耗時越長）`
                : '📋 最近一次 LLM 生成進度紀錄',
            ),
            h('span', { className: `chip ${llmGenerating ? 'chip-accent' : ''}` }, llmGenerating ? '執行中' : '已結束'),
          ),
          ...llmProgressLogs.map((ln) =>
            h('div', { style: { fontSize: '12px', color: 'var(--fg-muted)', padding: '2px 0', fontFamily: 'monospace' } }, ln),
          ),
        )
      : null,
    draftBox,
    appliedDraftOnce
      ? h(
          'div',
          { className: 'card', style: { marginTop: '10px', borderColor: 'var(--ok)' } },
          h('strong', null, '🚀 大戰略草稿已套用！接下來由左到右依序細修：'),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  activeSubTab = 'map';
                  ctx.onSubTabChange ? ctx.onSubTabChange('map') : rerender();
                },
              },
              '② 星圖／州郡拓撲',
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  activeSubTab = 'regions';
                  ctx.onSubTabChange ? ctx.onSubTabChange('regions') : rerender();
                },
              },
              '③ 領地與據點表',
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  activeSubTab = 'commanders';
                  ctx.onSubTabChange ? ctx.onSubTabChange('commanders') : rerender();
                },
              },
              '④ 將領花名冊',
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  activeSubTab = 'scenarios';
                  ctx.onSubTabChange ? ctx.onSubTabChange('scenarios') : rerender();
                },
              },
              '⑤ 時期劇本與陣位',
            ),
            h('a', { className: 'btn btn-primary btn-sm', href: '#/preview' }, '▶ 立即內嵌試玩'),
          ),
        )
      : null,
  );

  container.append(kbCard, llmCard, doctrineCard);
}
