/**
 * Grand-strategy editor: AI build-out and faction doctrine tab.
 */
import type { StrategicCampaignPack } from '../../../strategy/pack';
import { h } from '../../../ui/dom';
import { fetchCsContext, fetchCsKbs, fetchNsBookContext, fetchNsBooks } from '../../integrations';
import type { StrategicGenModule, StrategicPresetGenre } from '../../strategicAiWriter';
import { STRATEGIC_AI_MAX_REPAIR_ROUNDS, computeStrategicPackDiff, createStarterStrategicPack, runStrategicAiDraftWithRepair } from '../../strategicAiWriter';
import type { StrategicEditorContext } from '../strategicEditor';
import { ownerName } from './shared';
import { strategicUi } from './state';

export function renderAiAndDoctrineTab(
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
  if (!strategicUi.csAutoScanAttempted && strategicUi.csKbsCache.length === 0) {
    strategicUi.csAutoScanAttempted = true;
    void fetchCsKbs(ctx.endpoints.csUrl).then((list) => {
      if (list.online && list.kbs.length > 0) {
        strategicUi.csKbsCache = list.kbs;
        if (!strategicUi.selectedCsKbId) {
          const indexed = list.kbs.find((k) => k.chunksCount > 0);
          if (indexed) strategicUi.selectedCsKbId = indexed.id;
        }
        rerender();
      }
    });
  }

  // 1. Knowledge Base mount card (CS + NS + local Markdown/TXT)
  const csKbSelect = h('select', {
    className: 'select',
    style: { width: 'auto', minWidth: '200px' },
    onChange: (e: Event) => (strategicUi.selectedCsKbId = (e.target as HTMLSelectElement).value),
  }) as HTMLSelectElement;
  if (strategicUi.csKbsCache.length === 0) {
    csKbSelect.append(h('option', { value: '' }, '（點擊掃描 CS 知識庫，或直接輸入關鍵字）'));
  } else {
    csKbSelect.append(
      h('option', { value: '', selected: !strategicUi.selectedCsKbId ? true : undefined }, '（全部 CS 知識庫跨庫檢索）'),
    );
    for (const k of strategicUi.csKbsCache) {
      const statText = k.chunksCount > 0 ? `${k.filesCount} 檔 · ${k.chunksCount} 段` : '尚未建立索引';
      csKbSelect.append(
        h(
          'option',
          { value: k.id, selected: k.id === strategicUi.selectedCsKbId ? true : undefined },
          `${k.name}（${statText}）`,
        ),
      );
    }
  }

  const nsBookSelect = h('select', {
    className: 'select',
    style: { width: 'auto', minWidth: '180px' },
    onChange: (e: Event) => (strategicUi.selectedNsBookId = (e.target as HTMLSelectElement).value),
  }) as HTMLSelectElement;
  if (strategicUi.nsBooksCache.length === 0) {
    nsBookSelect.append(h('option', { value: '' }, '（先點擊掃描 NS 書庫）'));
  } else {
    for (const b of strategicUi.nsBooksCache) {
      nsBookSelect.append(
        h('option', { value: b.id, selected: b.id === strategicUi.selectedNsBookId ? true : undefined }, `${b.name}（${b.chaptersWritten} 章）`),
      );
    }
  }

  const kbTextarea = h('textarea', {
    className: 'input',
    rows: '6',
    style: { width: '100%', marginTop: '8px', fontFamily: 'monospace', fontSize: '12px' },
    placeholder: '掛載 CS 知識庫、NS 書庫設定集，或直接貼上世界觀／人物／地理 Markdown 文本…',
    value: strategicUi.kbText,
    onInput: (e: Event) => (strategicUi.kbText = (e.target as HTMLTextAreaElement).value),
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
            strategicUi.csKbsCache = list.kbs;
            if (!strategicUi.selectedCsKbId) {
              const indexed = list.kbs.find((k) => k.chunksCount > 0);
              strategicUi.selectedCsKbId = indexed ? indexed.id : list.kbs[0].id;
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
        value: strategicUi.csQuery,
        onInput: (e: Event) => (strategicUi.csQuery = (e.target as HTMLInputElement).value),
      }),
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: async () => {
            const res = await fetchCsContext(ctx.endpoints.csUrl, strategicUi.csQuery, strategicUi.selectedCsKbId);
            if (!res.ok) {
              ctx.onToast(res.error || 'CS 知識庫讀取失敗');
              return;
            }
            strategicUi.kbText = res.context;
            strategicUi.kbSourceNote = `已掛載 CS（${res.sources.join('、')}，共 ${res.context.length} 字）`;
            ctx.onToast(strategicUi.kbSourceNote);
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
            strategicUi.nsBooksCache = list.books;
            if (!strategicUi.selectedNsBookId) strategicUi.selectedNsBookId = list.books[0].id;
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
            if (!strategicUi.selectedNsBookId) {
              ctx.onToast('請先掃描並選擇一本 NS 書籍');
              return;
            }
            const res = await fetchNsBookContext(ctx.endpoints.nsUrl, strategicUi.selectedNsBookId);
            if (!res.ok) {
              ctx.onToast(res.error || 'NS 設定集讀取失敗');
              return;
            }
            strategicUi.kbText = res.context;
            strategicUi.kbSourceNote = `已掛載 NS 書庫（${res.sources.join('、')}，共 ${res.context.length} 字）`;
            ctx.onToast(strategicUi.kbSourceNote);
            rerender();
          },
        },
        '📖 載入 NS 設定集',
      ),
    ),
    strategicUi.kbSourceNote ? h('div', { className: 'studio-muted', style: { fontSize: '12px', marginTop: '6px' } }, strategicUi.kbSourceNote) : null,
    kbTextarea,
  );

  // 3. Modular LLM generation card
  const draftBox = h('div', { style: { marginTop: '10px' } });
  if (strategicUi.lastDraft) {
    if (!strategicUi.lastDraft.ok || !strategicUi.lastDraft.candidate || !strategicUi.lastDraft.diff) {
      draftBox.append(
        h(
          'div',
          { className: 'card', style: { borderColor: 'var(--err)' } },
          h('strong', null, `草稿驗證未通過（已自動修復 ${strategicUi.lastDraft.rounds} 輪）`),
          h('ul', null, ...strategicUi.lastDraft.errors.map((e) => h('li', null, e))),
        ),
      );
    } else {
      const d = strategicUi.lastDraft.diff;
      const cand = strategicUi.lastDraft.candidate;
      const existingCmdIds = new Set(pack.commanders.map((c) => c.id));
      const existingScenIds = new Set(pack.scenarios.map((s) => s.id));

      const candOwnerName = (id: number) => cand.factions.find((f) => f.id === id)?.name ?? '中立';
      const candOwnerColor = (id: number) => cand.factions.find((f) => f.id === id)?.color ?? '#94a3b8';
      const candRegionName = (idx: number) => cand.regions[idx]?.name ?? `#${idx}`;
      const candCmdName = (id: number) => cand.commanders.find((c) => c.id === id)?.name ?? `#${id}`;

      const previewTabs: Array<{ id: typeof strategicUi.draftPreviewTab; label: string }> = [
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
        if (strategicUi.draftPreviewTab === 'regions') {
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
        if (strategicUi.draftPreviewTab === 'commanders') {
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
        if (strategicUi.draftPreviewTab === 'scenarios') {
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
        if (strategicUi.draftPreviewTab === 'doctrines') {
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
            h('strong', null, `✅ 草稿驗證通過（${strategicUi.lastDraft.mode === 'llm' ? `LLM 第 ${strategicUi.lastDraft.rounds} 輪` : '離線範本'} · 尚未寫入專案，可先預覽再決定）`),
            h(
              'div',
              { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-sm',
                  onClick: () => {
                    strategicUi.draftPreviewOpen = !strategicUi.draftPreviewOpen;
                    rerender();
                  },
                },
                strategicUi.draftPreviewOpen ? '▾ 收合草稿預覽' : '👁 展開檢視草稿內容',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-primary btn-sm',
                  onClick: () => {
                    if (!strategicUi.lastDraft?.candidate) return;
                    ctx.pack.strategic = JSON.parse(JSON.stringify(strategicUi.lastDraft.candidate));
                    ctx.pack.rules.tacticalMode = ctx.pack.strategic!.tacticalMode;
                    ctx.onPersist();
                    ctx.onJob?.('套用大戰略 AI 草稿', 'ok', `${d.regionsAfter} 領地、${d.commandersAfter} 將領、${d.scenariosAfter} 劇本`);
                    ctx.onToast('已套用大戰略草稿！接下來可依序前往星圖、領地、將領與時期劇本細修');
                    strategicUi.lastDraft = null;
                    strategicUi.appliedDraftOnce = true;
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
                    strategicUi.lastDraft = null;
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
          strategicUi.draftPreviewOpen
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
                        className: `btn btn-sm ${strategicUi.draftPreviewTab === t.id ? 'btn-primary' : ''}`,
                        style: { fontSize: '11.5px', padding: '3px 8px' },
                        onClick: () => {
                          strategicUi.draftPreviewTab = t.id;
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
            onChange: (e: Event) => (strategicUi.aiModule = (e.target as HTMLSelectElement).value as StrategicGenModule),
          },
          h('option', { value: 'full', selected: strategicUi.aiModule === 'full' ? true : undefined }, '完整大戰略包（勢力+星圖+將領+劇本+方針）'),
          h('option', { value: 'commanders', selected: strategicUi.aiModule === 'commanders' ? true : undefined }, '僅補齊將領花名冊'),
          h('option', { value: 'scenarios', selected: strategicUi.aiModule === 'scenarios' ? true : undefined }, '僅生成新時期劇本與陣位'),
          h('option', { value: 'doctrines', selected: strategicUi.aiModule === 'doctrines' ? true : undefined }, '僅生成 AI 戰略方針路線'),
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
            onChange: (e: Event) => (strategicUi.aiGenre = (e.target as HTMLSelectElement).value as StrategicPresetGenre),
          },
          h('option', { value: 'three_kingdoms', selected: strategicUi.aiGenre === 'three_kingdoms' ? true : undefined }, '歷史多勢力州郡爭霸（5 圍：明末／三國／戰國等）'),
          h('option', { value: 'logh_dual', selected: strategicUi.aiGenre === 'logh_dual' ? true : undefined }, '銀河英雄傳說（星域迴廊・10 圍）'),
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
            value: String(strategicUi.aiRegionCount),
            onChange: (e: Event) => (strategicUi.aiRegionCount = Math.max(4, Math.min(32, Number((e.target as HTMLInputElement).value) || 8))),
          }),
          h('input', {
            className: 'input',
            type: 'number',
            min: '2',
            max: '40',
            value: String(strategicUi.aiCommanderCount),
            onChange: (e: Event) => (strategicUi.aiCommanderCount = Math.max(2, Math.min(40, Number((e.target as HTMLInputElement).value) || 8))),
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
              label: `🎖 將領不夠（增補 +${strategicUi.aiCommanderCount} 名）`,
              mod: 'commanders' as StrategicGenModule,
              brief: `目前各勢力將領數量不足，請參考知識庫與史實，為每個勢力平均增補約 ${strategicUi.aiCommanderCount} 位具代表性的歷史名將與謀臣，並合理配置駐地與能力數值（一律使用繁體中文）。`,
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
                strategicUi.aiModule = preset.mod;
                strategicUi.aiBrief = preset.brief;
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
        value: strategicUi.aiBrief,
        onInput: (e: Event) => (strategicUi.aiBrief = (e.target as HTMLInputElement).value),
      }),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' } },
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          disabled: strategicUi.llmGenerating ? true : undefined,
          onClick: async () => {
            strategicUi.llmGenerating = true;
            strategicUi.llmStartedAt = Date.now();
            strategicUi.llmProgressLogs = [];
            strategicUi.lastDraft = null;
            const pushLog = (msg: string) => {
              const sec = Math.max(0, Math.round((Date.now() - strategicUi.llmStartedAt) / 1000));
              strategicUi.llmProgressLogs = [...strategicUi.llmProgressLogs.slice(-12), `[+${sec}s] ${msg}`];
              rerender();
            };
            pushLog(
              `啟動大戰略生成（標題：${strategicUi.aiTitle || pack.title}，領地約 ${strategicUi.aiRegionCount}、將領約 ${strategicUi.aiCommanderCount}，知識庫 ${strategicUi.kbText.trim().length} 字）`,
            );
            ctx.onToast('正在呼叫 LLM 生成大戰略草稿，請留意下方即時進度…');
            const tick = window.setInterval(() => {
              if (strategicUi.llmGenerating) rerender();
            }, 2000);
            try {
              strategicUi.lastDraft = await runStrategicAiDraftWithRepair(
                pack,
                {
                  title: strategicUi.aiTitle || pack.title,
                  brief: strategicUi.aiBrief,
                  genre: strategicUi.aiGenre,
                  domain: pack.domain,
                  tacticalMode: pack.tacticalMode,
                  module: strategicUi.aiModule,
                  regionCount: strategicUi.aiRegionCount,
                  commanderCount: strategicUi.aiCommanderCount,
                  knowledgeContext: strategicUi.kbText.trim() || undefined,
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
              if (strategicUi.lastDraft.ok && strategicUi.lastDraft.candidate) {
                strategicUi.draftPreviewOpen = true;
                strategicUi.draftPreviewTab =
                  strategicUi.aiModule === 'commanders'
                    ? 'commanders'
                    : strategicUi.aiModule === 'scenarios'
                      ? 'scenarios'
                      : strategicUi.aiModule === 'doctrines'
                        ? 'doctrines'
                        : 'regions';
                ctx.onJob?.(
                  'LLM 生成大戰略草稿',
                  'ok',
                  `${strategicUi.lastDraft.candidate.title}（${strategicUi.lastDraft.candidate.factions.length} 勢力、${strategicUi.lastDraft.candidate.regions.length} 領地、${strategicUi.lastDraft.candidate.commanders.length} 將領）`,
                );
                ctx.onToast('✅ 大戰略草稿生成並驗證通過！請按「確認套用此草稿」');
              } else {
                ctx.onJob?.('LLM 生成大戰略草稿', 'err', strategicUi.lastDraft.errors[0] || '草稿驗證未通過');
                ctx.onToast(`⚠ 生成失敗：${strategicUi.lastDraft.errors[0] || '請檢視錯誤清單'}`);
              }
            } finally {
              window.clearInterval(tick);
              strategicUi.llmGenerating = false;
              rerender();
            }
          },
        },
        strategicUi.llmGenerating
          ? `⏳ LLM 生成中（已耗時 ${Math.max(1, Math.round((Date.now() - strategicUi.llmStartedAt) / 1000))} 秒）…`
          : '✨ 參考知識庫以 LLM 生成草稿',
      ),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            const candidate = createStarterStrategicPack({
              title: strategicUi.aiTitle || pack.title,
              genre: strategicUi.aiGenre,
              domain: pack.domain,
              tacticalMode: pack.tacticalMode,
            });
            strategicUi.lastDraft = {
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
    strategicUi.llmGenerating || strategicUi.llmProgressLogs.length > 0
      ? h(
          'div',
          {
            className: 'card',
            style: {
              marginTop: '10px',
              borderColor: strategicUi.llmGenerating ? 'var(--accent)' : 'var(--line)',
              background: 'var(--bg-sunken)',
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' } },
            h(
              'strong',
              { style: { fontSize: '12.5px' } },
              strategicUi.llmGenerating
                ? `⏳ LLM 即時進度（已耗時 ${Math.max(1, Math.round((Date.now() - strategicUi.llmStartedAt) / 1000))} 秒，領地／將領越多耗時越長）`
                : '📋 最近一次 LLM 生成進度紀錄',
            ),
            h('span', { className: `chip ${strategicUi.llmGenerating ? 'chip-accent' : ''}` }, strategicUi.llmGenerating ? '執行中' : '已結束'),
          ),
          ...strategicUi.llmProgressLogs.map((ln) =>
            h('div', { style: { fontSize: '12px', color: 'var(--fg-muted)', padding: '2px 0', fontFamily: 'monospace' } }, ln),
          ),
        )
      : null,
    draftBox,
    strategicUi.appliedDraftOnce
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
                  strategicUi.activeSubTab = 'map';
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
                  strategicUi.activeSubTab = 'regions';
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
                  strategicUi.activeSubTab = 'commanders';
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
                  strategicUi.activeSubTab = 'scenarios';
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
