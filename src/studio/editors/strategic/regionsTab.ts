/**
 * Grand-strategy editor: regions tab (cities / star systems and their economy).
 */
import type { StrategicCampaignPack } from '../../../strategy/pack';
import { h } from '../../../ui/dom';
import { ownerName } from './shared';
import { strategicUi } from './state';

export function renderRegionsTab(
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
            const r = pack.regions[strategicUi.selectedRegionIdx] ?? pack.regions[0];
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
