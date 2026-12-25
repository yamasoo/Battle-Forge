import type { CampaignChapterSpec, CampaignSpec, DataPack } from '../../types';
import { clearChildren, h } from '../../ui/dom';

export interface CampaignsEditorContext {
  pack: DataPack;
  onCommit: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onToast: (msg: string) => void;
}

export function renderCampaignsEditor(container: HTMLElement, ctx: CampaignsEditorContext): void {
  const { pack } = ctx;

  const ensureCampaign = (): CampaignSpec => {
    if (!pack.campaigns || pack.campaigns.length === 0) {
      const firstSc = pack.scenarios[0];
      pack.campaigns = [
        {
          id: `camp_${pack.rules.domain}_main`,
          title: pack.rules.title,
          subtitle: pack.rules.subtitle ?? '多章節連續戰役',
          description: `${pack.rules.title} 連續戰役集`,
          chapters: firstSc
            ? [
                {
                  id: 'ch_1',
                  title: `第一章：${firstSc.name}`,
                  scenarioId: firstSc.id,
                  briefing: firstSc.description,
                  debriefWin: '我軍達成戰略目標，順利推進！',
                  debriefLose: '我軍受挫，請重整旗鼓。',
                  seed: 2026,
                },
              ]
            : [],
        },
      ];
    }
    return pack.campaigns[0];
  };

  const bodyEl = h('div');

  const paint = () => {
    clearChildren(bodyEl);
    const camp = pack.campaigns?.[0];
    if (!camp) {
      bodyEl.appendChild(
        h(
          'div',
          { className: 'studio-card' },
          h('h3', null, '尚未建立連續戰役'),
          h('p', { className: 'studio-muted', style: { fontSize: '12.5px' } }, '建立連續戰役後，匯出獨立遊戲時會自動開啟「開始畫面（破關模式 ＋ 單一戰役模式）」。'),
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                ensureCampaign();
                ctx.onCommit(pack, '建立連續戰役', pack.campaigns![0].title);
                ctx.onToast('已建立連續戰役結構');
                paint();
              },
            },
            '＋ 建立連續戰役並串聯劇本',
          ),
        ),
      );
      return;
    }

    const metaCard = h(
      'div',
      { className: 'studio-card' },
      h('h3', null, '戰役主資訊（匯出後顯示於獨立遊戲開始畫面）'),
      h(
        'div',
        { className: 'studio-grid-2' },
        h(
          'div',
          { className: 'field' },
          h('label', null, '戰役總標題'),
          h('input', {
            className: 'input',
            value: camp.title,
            onChange: (e: Event) => {
              camp.title = (e.target as HTMLInputElement).value.trim() || camp.title;
              ctx.onCommit(pack, '更新戰役標題', camp.title);
            },
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '副標題（例如：亞斯提 → 亞姆立札 → …）'),
          h('input', {
            className: 'input',
            value: camp.subtitle ?? '',
            onChange: (e: Event) => {
              camp.subtitle = (e.target as HTMLInputElement).value.trim() || undefined;
              ctx.onCommit(pack, '更新戰役副標', camp.subtitle ?? '');
            },
          }),
        ),
      ),
      h(
        'div',
        { className: 'field', style: { marginTop: '8px' } },
        h('label', null, '戰役總簡介'),
        h('textarea', {
          className: 'textarea',
          style: { minHeight: '60px' },
          value: camp.description ?? '',
          onChange: (e: Event) => {
            camp.description = (e.target as HTMLTextAreaElement).value.trim() || undefined;
            ctx.onCommit(pack, '更新戰役簡介', camp.title);
          },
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
              const idx = camp.chapters.length + 1;
              const prev = camp.chapters[camp.chapters.length - 1];
              const sc = pack.scenarios[Math.min(idx - 1, Math.max(0, pack.scenarios.length - 1))];
              const ch: CampaignChapterSpec = {
                id: `ch_${idx}_${Date.now().toString(36).slice(-3)}`,
                title: `第 ${idx} 章：${sc?.name ?? '新戰役'}`,
                scenarioId: sc?.id ?? '',
                unlockAfter: prev ? [prev.id] : undefined,
                briefing: sc?.description ?? '',
                debriefWin: '我軍達成戰略目標，迎向下一戰！',
                debriefLose: '我軍失利，請調整戰術後再挑戰。',
                seed: 2026 + idx,
              };
              camp.chapters.push(ch);
              ctx.onCommit(pack, '新增戰役章節', ch.title);
              ctx.onToast(`已新增章節：${ch.title}`);
              paint();
            },
          },
          '＋ 新增章節',
        ),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              camp.chapters = pack.scenarios.map((sc, i) => ({
                id: `ch_${i + 1}`,
                title: sc.name,
                scenarioId: sc.id,
                unlockAfter: i > 0 ? [`ch_${i}`] : undefined,
                briefing: sc.description,
                debriefWin: `成功突破「${sc.name}」！`,
                debriefLose: `於「${sc.name}」受挫，請重新部署。`,
                seed: 79600 + i + 1,
              }));
              ctx.onCommit(pack, '自動串聯全部劇本', `${camp.chapters.length} 章`);
              ctx.onToast(`已依序將全部 ${camp.chapters.length} 場劇本串聯為破關戰役`);
              paint();
            },
          },
          `🔗 一鍵將全部 ${pack.scenarios.length} 場劇本依序串成破關鏈`,
        ),
      ),
    );

    const chaptersWrap = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '12px' } });
    camp.chapters.forEach((ch, idx) => {
      const scenarioSelect = h(
        'select',
        {
          className: 'select',
          onChange: (e: Event) => {
            ch.scenarioId = (e.target as HTMLSelectElement).value;
            ctx.onCommit(pack, '變更章節劇本', `${ch.title} -> ${ch.scenarioId}`);
          },
        },
        ...pack.scenarios.map((sc) =>
          h('option', { value: sc.id, selected: ch.scenarioId === sc.id ? true : undefined }, `${sc.name} (${sc.id})`),
        ),
      );

      const prevChapters = camp.chapters.slice(0, idx);
      const unlockRow =
        prevChapters.length > 0
          ? h(
              'div',
              { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px', fontSize: '12px' } },
              ...prevChapters.map((p) => {
                const checked = (ch.unlockAfter ?? []).includes(p.id);
                const cb = h('input', {
                  type: 'checkbox',
                  checked: checked ? true : undefined,
                  onChange: (e: Event) => {
                    const set = new Set(ch.unlockAfter ?? []);
                    if ((e.target as HTMLInputElement).checked) set.add(p.id);
                    else set.delete(p.id);
                    ch.unlockAfter = set.size > 0 ? Array.from(set) : undefined;
                    ctx.onCommit(pack, '更新解鎖條件', ch.title);
                  },
                });
                return h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' } }, cb, p.title);
              }),
            )
          : h('div', { className: 'studio-muted', style: { fontSize: '11.5px' } }, '首章預設立即解鎖');

      chaptersWrap.appendChild(
        h(
          'div',
          { className: 'studio-card' },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px' } },
            h('strong', null, `第 ${idx + 1} 章 — ${ch.title}`),
            h(
              'div',
              { style: { display: 'flex', gap: '6px' } },
              idx > 0
                ? h(
                    'button',
                    {
                      className: 'btn btn-sm',
                      onClick: () => {
                        const tmp = camp.chapters[idx - 1];
                        camp.chapters[idx - 1] = ch;
                        camp.chapters[idx] = tmp;
                        ctx.onCommit(pack, '調整章節順序', ch.title);
                        paint();
                      },
                    },
                    '↑ 上移',
                  )
                : null,
              idx < camp.chapters.length - 1
                ? h(
                    'button',
                    {
                      className: 'btn btn-sm',
                      onClick: () => {
                        const tmp = camp.chapters[idx + 1];
                        camp.chapters[idx + 1] = ch;
                        camp.chapters[idx] = tmp;
                        ctx.onCommit(pack, '調整章節順序', ch.title);
                        paint();
                      },
                    },
                    '↓ 下移',
                  )
                : null,
              h(
                'button',
                {
                  className: 'btn btn-sm',
                  onClick: () => {
                    camp.chapters.splice(idx, 1);
                    ctx.onCommit(pack, '刪除章節', ch.title);
                    paint();
                  },
                },
                '🗑 刪除',
              ),
            ),
          ),
          h(
            'div',
            { className: 'studio-grid-2' },
            h(
              'div',
              { className: 'field' },
              h('label', null, '章節標題'),
              h('input', {
                className: 'input',
                value: ch.title,
                onChange: (e: Event) => {
                  ch.title = (e.target as HTMLInputElement).value.trim() || ch.title;
                  ctx.onCommit(pack, '更新章節標題', ch.title);
                },
              }),
            ),
            h('div', { className: 'field' }, h('label', null, '對應劇本'), scenarioSelect),
            h(
              'div',
              { className: 'field' },
              h('label', null, '固定種子（Seed）'),
              h('input', {
                className: 'input',
                type: 'number',
                value: String(ch.seed ?? 2026),
                onChange: (e: Event) => {
                  ch.seed = Number((e.target as HTMLInputElement).value) || 2026;
                  ctx.onCommit(pack, '更新章節種子', `${ch.title}: ${ch.seed}`);
                },
              }),
            ),
            h('div', { className: 'field' }, h('label', null, '前置解鎖章節（unlockAfter）'), unlockRow),
          ),
          h(
            'div',
            { className: 'field', style: { marginTop: '8px' } },
            h('label', null, '戰前簡報（briefing）'),
            h('textarea', {
              className: 'textarea',
              style: { minHeight: '48px' },
              value: ch.briefing ?? '',
              onChange: (e: Event) => {
                ch.briefing = (e.target as HTMLTextAreaElement).value.trim() || undefined;
                ctx.onCommit(pack, '更新章節簡報', ch.title);
              },
            }),
          ),
          h(
            'div',
            { className: 'studio-grid-2', style: { marginTop: '8px' } },
            h(
              'div',
              { className: 'field' },
              h('label', null, '勝利講評（debriefWin）'),
              h('input', {
                className: 'input',
                value: ch.debriefWin ?? '',
                onChange: (e: Event) => {
                  ch.debriefWin = (e.target as HTMLInputElement).value.trim() || undefined;
                  ctx.onCommit(pack, '更新勝利講評', ch.title);
                },
              }),
            ),
            h(
              'div',
              { className: 'field' },
              h('label', null, '敗北講評（debriefLose）'),
              h('input', {
                className: 'input',
                value: ch.debriefLose ?? '',
                onChange: (e: Event) => {
                  ch.debriefLose = (e.target as HTMLInputElement).value.trim() || undefined;
                  ctx.onCommit(pack, '更新敗北講評', ch.title);
                },
              }),
            ),
          ),
        ),
      );
    });

    bodyEl.append(metaCard, chaptersWrap);
  };

  paint();

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '戰役章節串聯編輯器（Campaigns）'),
      h('p', null, '編排破關模式的章節順序、解鎖條件、戰前簡報與勝負講評，匯出後會自動生成獨立遊戲開始畫面。'),
    ),
    bodyEl,
  );
}
