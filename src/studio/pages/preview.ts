/**
 * Studio page: 內嵌 Runtime 試玩.
 * Moved out of studio/main.ts; shared Studio state is reached through `ctx`.
 */
import { writeStudioPreviewAudio } from '../../app/previewAudio';
import { h } from '../../ui/dom';
import { inferProjectKind } from '../projectStore';
import { buildRuntimePreviewUrl } from '../services';
import type { StudioPageContext } from './context';

export function renderPreview(ctx: StudioPageContext): void {
    ctx.persistPack();
    if (inferProjectKind(ctx.pack) === 'strategic' && ctx.pack.strategic) {
      const strategic = ctx.pack.strategic;
      try {
        localStorage.setItem('bf.studio.strategic.preview.v1', JSON.stringify(strategic));
      } catch {
        // ignore quota errors
      }
      writeStudioPreviewAudio(ctx.pack);
      const modeUrl = './index.html?mode=strategy&from=studio';
      const iframe = h('iframe', {
        className: 'preview-frame',
        src: modeUrl,
        title: '大戰略 Runtime 內嵌試玩',
      }) as HTMLIFrameElement;

      ctx.shell.viewEl.append(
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

    const validIds = new Set(ctx.pack.scenarios.map((s) => s.id));
    let scenId = validIds.has(ctx.previewScenarioId) ? ctx.previewScenarioId : (ctx.pack.scenarios[0]?.id || '');
    ctx.previewScenarioId = scenId;
    // Ensure Runtime iframe always reads the currently active project's latest pack from localStorage
    ctx.persistPack();

    let currentSeed = 2026;
    const makeUrl = (id: string, seed: number) => buildRuntimePreviewUrl(ctx.pack.rules.domain, id, seed);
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
      ...ctx.pack.scenarios.map((s, idx) =>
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
      ctx.previewScenarioId = nextId;
      currentSeed = newSeed ?? 2026;
      scenarioSelect.value = nextId;
      ctx.persistPack();
      const nextUrl = makeUrl(nextId, currentSeed);
      iframe.src = nextUrl;
      openNewTabLink.href = nextUrl;
      const sc = ctx.pack.scenarios.find((s) => s.id === nextId);
      if (sc) ctx.studioToast(`已切換內嵌試玩：${sc.name}`);
    };

    const stepScenario = (delta: number) => {
      if (ctx.pack.scenarios.length <= 1) return;
      const curIdx = Math.max(0, ctx.pack.scenarios.findIndex((s) => s.id === scenId));
      const nextIdx = (curIdx + delta + ctx.pack.scenarios.length) % ctx.pack.scenarios.length;
      switchPreviewScenario(ctx.pack.scenarios[nextIdx].id);
    };

    ctx.shell.viewEl.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, '內嵌 Runtime 試玩預覽'),
          h('p', { className: 'page-sub' }, `共 ${ctx.pack.scenarios.length} 場戰役可自由切換試玩，與正式發布包共用同一份 Runtime build。`),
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
