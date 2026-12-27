/**
 * Grand-strategy editor: commanders tab.
 */
import type { StrategicCampaignPack } from '../../../strategy/pack';
import { h } from '../../../ui/dom';
import { COMMANDER_STAT_TEMPLATES } from '../../strategicAiWriter';
import { strategicUi } from './state';

export function renderCommandersTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  const tpl = COMMANDER_STAT_TEMPLATES[strategicUi.statTemplateKey];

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
              strategicUi.statTemplateKey = (e.target as HTMLSelectElement).value as keyof typeof COMMANDER_STAT_TEMPLATES;
              rerender();
            },
          },
          ...Object.entries(COMMANDER_STAT_TEMPLATES).map(([k, v]) =>
            h('option', { value: k, selected: k === strategicUi.statTemplateKey ? true : undefined }, v.label),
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
