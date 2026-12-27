/**
 * Studio page: 單位設計（DIY）.
 * Moved out of studio/main.ts; shared Studio state is reached through `ctx`.
 */
import { ERA_CATALOG, importEraIntoPack } from '../../data/eraCatalog';
import { computeTemplateCost, upsertUnitTemplate } from '../../engine/forgeStore';
import type { UnitTemplate, WeaponMount } from '../../types';
import { h } from '../../ui/dom';
import type { StudioPageContext } from './context';

export function renderUnits(ctx: StudioPageContext): void {
    const tpls = Object.values(ctx.pack.templates);
    const current = ctx.pack.templates[ctx.editingUnitId] ?? tpls[0];
    if (!current) return;
    const draft: UnitTemplate = JSON.parse(JSON.stringify(current)) as UnitTemplate;
    const weapons = Object.values(ctx.pack.weapons);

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
              ctx.editingUnitId = t.templateId;
              ctx.renderCurrentRoute();
            },
          },
          h('span', null, t.classLabel),
          h('span', { className: 'chip' }, `${computeTemplateCost(ctx.pack, t)} pt`),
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
            upsertUnitTemplate(ctx.pack, copy);
            ctx.persistPack();
            ctx.editingUnitId = copy.templateId;
            ctx.jobs.record('建立 DIY 模板', 'ok', `已建立 ${copy.classLabel}`);
            ctx.studioToast(`已建立 ${copy.classLabel}`);
            ctx.renderCurrentRoute();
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
        h('span', { className: 'chip chip-accent' }, `估算戰力 ${computeTemplateCost(ctx.pack, draft)} pt`),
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
          const arc: WeaponMount['mountArc'] = ctx.pack.rules.domain === 'naval' ? 'broadside' : 'front';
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
              const res = upsertUnitTemplate(ctx.pack, draft);
              if (!res.ok) {
                ctx.studioToast(res.errors.join('；'));
                return;
              }
              ctx.persistPack();
              ctx.jobs.record('儲存單位模板', 'ok', `${draft.classLabel}（${computeTemplateCost(ctx.pack, draft)} pt）`);
              ctx.studioToast(`已儲存：${draft.classLabel}`);
              ctx.renderCurrentRoute();
            },
          },
          '儲存變更（套用至本機資料包）',
        ),
      ),
    );

    const matchingEras = ERA_CATALOG.filter((e) => e.domain === ctx.pack.rules.domain);
    const otherEras = ERA_CATALOG.filter((e) => e.domain !== ctx.pack.rules.domain);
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
              `${e.domain === ctx.pack.rules.domain ? '★ ' : '[跨領域] '}${e.title}（${Object.keys(e.templates).length} 單位）`,
            ),
          ),
        ),
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: () => {
              const res = importEraIntoPack(ctx.pack, selectedEraId);
              if (!res) return;
              const firstAdded = Object.keys(ERA_CATALOG.find((e) => e.id === selectedEraId)?.templates ?? {})[0];
              if (firstAdded) ctx.editingUnitId = firstAdded;
              ctx.persistPack();
              ctx.jobs.record('匯入歷史時期單位庫', 'ok', `${res.title}（+${res.addedTemplates} 單位 / +${res.addedWeapons} 武器）`);
              ctx.studioToast(`已匯入「${res.title}」全套單位與武器！`);
              ctx.renderCurrentRoute();
            },
          },
          '⬇ 一鍵匯入該時期全套單位與武器',
        ),
      ),
      eraSummaryEl,
    );

    ctx.shell.viewEl.append(
      h('div', { className: 'page-head' }, h('h1', { className: 'page-title' }, '單位設計與建造（DIY）')),
      eraImportCard,
      h('div', { className: 'split-editor' }, listCard, formCard),
    );
  }
