/**
 * Studio page: 武器圖鑑.
 * Moved out of studio/main.ts; shared Studio state is reached through `ctx`.
 */
import { upsertWeaponSpec } from '../../engine/forgeStore';
import type { WeaponSpec } from '../../types';
import { h } from '../../ui/dom';
import type { StudioPageContext } from './context';

export function renderWeapons(ctx: StudioPageContext): void {
    const list = Object.values(ctx.pack.weapons);
    const current = ctx.pack.weapons[ctx.editingWeaponId] ?? list[0];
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
              ctx.editingWeaponId = w.id;
              ctx.renderCurrentRoute();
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
            upsertWeaponSpec(ctx.pack, copy);
            ctx.persistPack();
            ctx.editingWeaponId = copy.id;
            ctx.jobs.record('建立 DIY 武器', 'ok', `已建立 ${copy.name}`);
            ctx.studioToast(`已建立 ${copy.name}`);
            ctx.renderCurrentRoute();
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
              const res = upsertWeaponSpec(ctx.pack, draft);
              if (!res.ok) {
                ctx.studioToast(res.errors.join('；'));
                return;
              }
              ctx.persistPack();
              ctx.jobs.record('儲存武器參數', 'ok', `${draft.name}（射程 ${draft.range}）`);
              ctx.studioToast(`已更新武器：${draft.name}`);
              ctx.renderCurrentRoute();
            },
          },
          '儲存武器參數',
        ),
      ),
    );

    ctx.shell.viewEl.append(
      h('div', { className: 'page-head' }, h('h1', { className: 'page-title' }, '武器圖鑑與數值工坊')),
      h('div', { className: 'split-editor' }, listCard, formCard),
    );
  }
