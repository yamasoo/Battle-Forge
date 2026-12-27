/**
 * Grand-strategy editor: scenarios tab.
 */
import type { StrategicCampaignPack } from '../../../strategy/pack';
import { h } from '../../../ui/dom';
import { strategicUi } from './state';

export function renderScenariosTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  const scen = pack.scenarios[strategicUi.selectedScenarioIdx];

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
              strategicUi.selectedScenarioIdx = Number((e.target as HTMLSelectElement).value) || 0;
              rerender();
            },
          },
          ...pack.scenarios.map((s, idx) =>
            h('option', { value: String(idx), selected: idx === strategicUi.selectedScenarioIdx ? true : undefined }, `${s.name} (${s.year}/${s.month})`),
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
              strategicUi.selectedScenarioIdx = pack.scenarios.length - 1;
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
