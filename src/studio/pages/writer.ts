/**
 * Studio page: AI 編劇工坊.
 * Moved out of studio/main.ts; shared Studio state is reached through `ctx`.
 */
import { isChapterUnlocked, loadCampaignProgress } from '../../app/campaignProgress';
import { cloneDataPack, parseDataPack } from '../../engine/forgeStore';
import { clearChildren, h } from '../../ui/dom';
import { AI_WRITER_MAX_REPAIR_ROUNDS, AiDraftResult, computePackDiff, generateOfflineScenarioDraft, runAiDraftWithRepair } from '../aiWriter';
import { CAMPAIGN_SKILL_MARKDOWN, runCampaignQualityAudit } from '../campaignSkill';
import { fetchLlmConfig } from '../editors/llmSettingsEditor';
import type { StudioPageContext } from './context';

// Page-local state, kept across re-renders.
let lastAiDraft: AiDraftResult | null = null;
let aiTitle = '星海邊境反擊戰';
let aiChapters = 2;
let aiBrief = '設計一場由前哨遭遇戰延伸至旗艦決戰的連續戰役，強調分隊側翼包抄與陣型轉換。';
let aiContext = '';

export function renderWriter(ctx: StudioPageContext): void {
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
                  ctx.pack = cloneDataPack(lastAiDraft.candidatePack);
                  ctx.previewScenarioId = ctx.pack.scenarios[0]?.id ?? '';
                  ctx.persistPack();
                  ctx.jobs.record('套用 AI 劇本草稿', 'ok', `新增 ${d.addedScenarios.length} 個劇本、${d.addedCampaigns.length} 條戰役`);
                  ctx.studioToast('已套用草稿至目前資料包！可前往內嵌試玩驗證');
                  lastAiDraft = null;
                  ctx.renderCurrentRoute();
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
    if (!ctx.pack.campaigns || ctx.pack.campaigns.length === 0) {
      campaignListBox.appendChild(h('p', { className: 'page-sub' }, '目前尚未定義連續戰役。可於下方生成，或在專案總覽一鍵載入「星海同盟遠征軍」3 章示範包。'));
    } else {
      for (const camp of ctx.pack.campaigns) {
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

    ctx.shell.viewEl.append(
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
                onChange: (e: Event) => (ctx.aiProviderId = (e.target as HTMLSelectElement).value),
              }) as HTMLSelectElement;
              sel.append(h('option', { value: '' }, '（使用預設 LLM）'));
              void fetchLlmConfig().then((cfg) => {
                if (!cfg) return;
                clearChildren(sel);
                for (const p of cfg.providers) {
                  const chosen = (ctx.aiProviderId || cfg.activeId) === p.id;
                  sel.append(h('option', { value: p.id, selected: chosen ? true : undefined }, `${p.name} · ${p.model || '預設'}`));
                }
                if (!ctx.aiProviderId) ctx.aiProviderId = cfg.activeId;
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
                const candidate = generateOfflineScenarioDraft(ctx.pack, {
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
                  diff: validated.pack ? computePackDiff(ctx.pack, validated.pack) : null,
                  mode: 'offline',
                };
                ctx.jobs.record('離線生成戰役草稿', lastAiDraft.ok ? 'ok' : 'err', lastAiDraft.ok ? `產生 ${aiChapters} 章草稿，待人工確認套用` : validated.errors[0]);
                ctx.studioToast(lastAiDraft.ok ? '已生成草稿並通過驗證，請檢視 Diff 後決定是否套用' : '草稿驗證失敗');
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
                ctx.studioToast('正在呼叫本機 LLM 並執行最多 3 輪契約驗證修復…');
                lastAiDraft = await runAiDraftWithRepair(
                  ctx.pack,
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
                        providerId: ctx.aiProviderId || undefined,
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
                ctx.jobs.record(
                  'LLM 編劇草稿',
                  lastAiDraft.ok ? 'ok' : 'err',
                  lastAiDraft.ok
                    ? `第 ${lastAiDraft.rounds} 輪驗證通過，待人工套用`
                    : `失敗：${lastAiDraft.errors[0] ?? '未知錯誤'}`,
                );
                ctx.studioToast(lastAiDraft.ok ? 'LLM 草稿通過驗證！請檢視 Diff' : `LLM 生成失敗：${lastAiDraft.errors[0] ?? '請至設定頁測試 LLM 連線'}`);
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
          const report = runCampaignQualityAudit(ctx.pack);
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
          ctx.jobs.record(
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
                  ctx.studioToast('已完成當前資料包的 Skill 品質稽核');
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
                      () => ctx.studioToast('已複製完整 SKILL.md，可直接貼入 AI Harness'),
                      () => ctx.studioToast('無法存取剪貼簿，請改用「下載 SKILL.md」'),
                    );
                  } else {
                    ctx.studioToast('此瀏覽器不支援剪貼簿，請改用「下載 SKILL.md」');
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
                  ctx.studioToast('已下載 battle-forge-campaign-builder/SKILL.md');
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
