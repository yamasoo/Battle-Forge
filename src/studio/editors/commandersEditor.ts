import type { CommanderSkillKind, CommanderSpec, DataPack } from '../../types';
import { COMMANDER_SKILL_CATALOG } from '../../engine/commanders';
import { clearChildren, h } from '../../ui/dom';

export interface CommandersEditorContext {
  pack: DataPack;
  onCommit: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onToast: (msg: string) => void;
}

const STAT_FIELDS: Array<{ key: keyof Pick<CommanderSpec, 'leadership' | 'command' | 'attack' | 'defense' | 'mobility' | 'melee'>; label: string; hint: string }> = [
  { key: 'leadership', label: '統率（士氣韌性）', hint: '降低凝聚力傷害與潰散風險' },
  { key: 'command', label: '指揮（變陣速度）', hint: '提升陣型轉換與命令響應速度' },
  { key: 'attack', label: '攻擊（射擊火力）', hint: '提升遠程主砲命中與輸出倍率' },
  { key: 'defense', label: '防禦（裝甲護盾）', hint: '降低所受砲火結構損傷' },
  { key: 'mobility', label: '機動（航速轉向）', hint: '提升最高航速與轉向角速度' },
  { key: 'melee', label: '近戰（貼身亂戰）', hint: '提升貼身亂戰與艦載機殺傷力' },
];

function statMultiplierText(val: number): string {
  const mult = 1 + (val - 70) / 140;
  return `${mult.toFixed(2)}x`;
}

export function renderCommandersEditor(container: HTMLElement, ctx: CommandersEditorContext): void {
  const { pack } = ctx;
  const commanders: Record<string, CommanderSpec> = { ...(pack.commanders ?? {}) };
  let selectedId = Object.keys(commanders)[0] ?? '';

  const leftList = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const rightForm = h('div', { className: 'studio-card' });
  const assignBox = h('div', { className: 'studio-card', style: { marginTop: '12px' } });

  const commitCommanders = (jobTitle: string, detail: string) => {
    pack.commanders = { ...commanders };
    ctx.onCommit(pack, jobTitle, detail);
    paintAll();
  };

  const paintList = () => {
    clearChildren(leftList);
    const ids = Object.keys(commanders);
    if (ids.length === 0) {
      leftList.appendChild(h('div', { className: 'studio-muted', style: { fontSize: '12px' } }, '目前尚無將領，請按上方按鈕新增或補齊平均型將領。'));
      return;
    }
    for (const id of ids) {
      const c = commanders[id];
      const active = id === selectedId;
      leftList.appendChild(
        h(
          'button',
          {
            className: `btn btn-sm ${active ? 'btn-primary' : ''}`,
            style: { justifyContent: 'space-between', textAlign: 'left', width: '100%' },
            onClick: () => {
              selectedId = id;
              paintAll();
            },
          },
          h('span', null, `${c.faction === 'blue' ? '🔵' : '🔴'} ${c.name}`),
          h('span', { style: { opacity: '0.8', fontSize: '11px' } }, c.tier === 'fleet' ? '艦隊司令' : '分隊司令'),
        ),
      );
    }
  };

  const paintForm = () => {
    clearChildren(rightForm);
    const c = selectedId ? commanders[selectedId] : null;
    if (!c) {
      rightForm.appendChild(h('div', { className: 'studio-muted' }, '請從左側選擇將領，或點擊「＋ 新增將領」。'));
      return;
    }
    const draft: CommanderSpec = { ...c };

    const statRows = STAT_FIELDS.map((sf) => {
      const readout = h('span', { style: { fontFamily: 'var(--font-mono)', fontSize: '12px', minWidth: '86px', textAlign: 'right' } }, `${draft[sf.key]}（${statMultiplierText(draft[sf.key])}）`);
      const range = h('input', {
        type: 'range',
        min: '40',
        max: '100',
        step: '1',
        value: String(draft[sf.key]),
        style: { flex: '1' },
        onInput: (e: Event) => {
          const v = Number((e.target as HTMLInputElement).value);
          draft[sf.key] = v;
          readout.textContent = `${v}（${statMultiplierText(v)}）`;
        },
      });
      return h(
        'div',
        { className: 'field', style: { marginTop: '6px' } },
        h('label', null, `${sf.label} — ${sf.hint}`),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, range, readout),
      );
    });

    rightForm.append(
      h('h3', null, `編輯將領：${draft.name}（${draft.id}）`),
      h(
        'div',
        { className: 'studio-grid-2' },
        h(
          'div',
          { className: 'field' },
          h('label', null, '將領姓名'),
          h('input', { className: 'input', value: draft.name, onChange: (e: Event) => (draft.name = (e.target as HTMLInputElement).value.trim()) }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '稱號（選填）'),
          h('input', { className: 'input', value: draft.title ?? '', onChange: (e: Event) => (draft.title = (e.target as HTMLInputElement).value.trim() || undefined) }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '層級（艦隊 45% / 分隊 55%）'),
          h(
            'select',
            {
              className: 'select',
              value: draft.tier,
              onChange: (e: Event) => (draft.tier = (e.target as HTMLSelectElement).value as 'fleet' | 'division'),
            },
            h('option', { value: 'fleet', selected: draft.tier === 'fleet' ? true : undefined }, '艦隊總司令（全軍加乘）'),
            h('option', { value: 'division', selected: draft.tier === 'division' ? true : undefined }, '分艦隊司令（單分隊加乘）'),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '所屬陣營'),
          h(
            'select',
            {
              className: 'select',
              value: draft.faction,
              onChange: (e: Event) => (draft.faction = (e.target as HTMLSelectElement).value as 'blue' | 'red'),
            },
            h('option', { value: 'blue', selected: draft.faction === 'blue' ? true : undefined }, '我方（Blue）'),
            h('option', { value: 'red', selected: draft.faction === 'red' ? true : undefined }, '敵方（Red）'),
          ),
        ),
      ),
      h(
        'div',
        { className: 'field', style: { marginTop: '8px' } },
        h('label', null, '將領簡介（選填）'),
        h('textarea', {
          className: 'textarea',
          style: { minHeight: '54px' },
          value: draft.bio ?? '',
          onChange: (e: Event) => (draft.bio = (e.target as HTMLTextAreaElement).value.trim() || undefined),
        }),
      ),
      h('div', { style: { marginTop: '10px', fontWeight: '700', fontSize: '12.5px' } }, '六圍數值（基準 70 = 1.00x）'),
      ...statRows,
      h('div', { style: { marginTop: '10px', fontWeight: '700', fontSize: '12.5px' } }, '主動戰術技能（戰鬥中可於底部指揮列施放）'),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' } },
        ...(Object.keys(COMMANDER_SKILL_CATALOG) as CommanderSkillKind[]).map((kind) => {
          const spec = COMMANDER_SKILL_CATALOG[kind];
          const checked = (draft.skills ?? []).some((s) => s.kind === kind);
          return h(
            'label',
            {
              title: spec.description,
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px',
                padding: '4px 9px',
                borderRadius: '999px',
                border: '1px solid var(--line)',
                background: checked ? 'var(--accent-soft)' : 'var(--bg-sunken)',
                cursor: 'pointer',
              },
            },
            h('input', {
              type: 'checkbox',
              checked: checked ? true : undefined,
              onChange: (e: Event) => {
                const on = (e.target as HTMLInputElement).checked;
                const list = [...(draft.skills ?? [])].filter((s) => s.kind !== kind);
                if (on) list.push({ ...spec });
                draft.skills = list.length > 0 ? list : undefined;
              },
            }),
            `⚡ ${spec.name}`,
          );
        }),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' } },
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: () => {
              if (!draft.name) {
                ctx.onToast('請輸入將領姓名');
                return;
              }
              commanders[draft.id] = draft;
              commitCommanders('儲存將領', `${draft.name}（${draft.tier}）`);
              ctx.onToast(`已儲存將領：${draft.name}`);
            },
          },
          '💾 儲存將領變更',
        ),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              delete commanders[draft.id];
              selectedId = Object.keys(commanders)[0] ?? '';
              commitCommanders('刪除將領', draft.name);
              ctx.onToast(`已刪除將領：${draft.name}`);
            },
          },
          '🗑 刪除將領',
        ),
      ),
    );
  };

  const paintAssignments = () => {
    clearChildren(assignBox);
    const blueFleet = Object.values(commanders).filter((c) => c.faction === 'blue');
    const redFleet = Object.values(commanders).filter((c) => c.faction === 'red');

    assignBox.append(
      h('h3', null, '各戰役艦隊總司令指派（fleetCommanders）'),
      h('div', { className: 'studio-muted', style: { fontSize: '12px', marginBottom: '8px' } }, '艦隊總司令會對所屬陣營全體分艦隊提供 45% 權重加乘；分艦隊司令則可在「視覺化佈陣」頁逐一指派。'),
    );

    for (const sc of pack.scenarios) {
      const blueSel = h(
        'select',
        {
          className: 'select',
          onChange: (e: Event) => {
            const val = (e.target as HTMLSelectElement).value || undefined;
            sc.fleetCommanders = { ...(sc.fleetCommanders ?? {}), blue: val };
            ctx.onCommit(pack, '指派我方艦隊司令', `${sc.name} -> ${val ?? '無'}`);
            ctx.onToast(`已更新「${sc.name}」我方艦隊司令`);
          },
        },
        h('option', { value: '' }, '（無艦隊司令）'),
        ...blueFleet.map((c) =>
          h('option', { value: c.id, selected: sc.fleetCommanders?.blue === c.id ? true : undefined }, `${c.name}（${c.tier === 'fleet' ? '總司令' : '分隊'}）`),
        ),
      );
      const redSel = h(
        'select',
        {
          className: 'select',
          onChange: (e: Event) => {
            const val = (e.target as HTMLSelectElement).value || undefined;
            sc.fleetCommanders = { ...(sc.fleetCommanders ?? {}), red: val };
            ctx.onCommit(pack, '指派敵方艦隊司令', `${sc.name} -> ${val ?? '無'}`);
            ctx.onToast(`已更新「${sc.name}」敵方艦隊司令`);
          },
        },
        h('option', { value: '' }, '（無艦隊司令）'),
        ...redFleet.map((c) =>
          h('option', { value: c.id, selected: sc.fleetCommanders?.red === c.id ? true : undefined }, `${c.name}（${c.tier === 'fleet' ? '總司令' : '分隊'}）`),
        ),
      );
      assignBox.appendChild(
        h(
          'div',
          {
            style: {
              display: 'grid',
              gridTemplateColumns: '1.3fr 1fr 1fr',
              gap: '8px',
              alignItems: 'center',
              padding: '6px 0',
              borderBottom: '1px dashed var(--line)',
            },
          },
          h('strong', { style: { fontSize: '12.5px' } }, sc.name),
          blueSel,
          redSel,
        ),
      );
    }
  };

  const paintAll = () => {
    paintList();
    paintForm();
    paintAssignments();
  };

  paintAll();

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '雙層將領編輯器（Commanders）'),
      h('p', null, '設計艦隊總司令（45% 全軍加乘）與分艦隊司令（55% 單隊加乘），基準數值 70 = 1.00x。'),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' } },
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: () => {
            const id = `cmd_custom_${Date.now().toString(36)}`;
            commanders[id] = {
              id,
              name: '新任指揮官',
              title: '艦隊名將',
              tier: 'division',
              faction: 'blue',
              leadership: 78,
              command: 78,
              attack: 76,
              defense: 76,
              mobility: 75,
              melee: 74,
            };
            selectedId = id;
            commitCommanders('新增將領', id);
            ctx.onToast('已建立新將領');
          },
        },
        '＋ 新增將領',
      ),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            if (!commanders.cmd_avg_blue) {
              commanders.cmd_avg_blue = {
                id: 'cmd_avg_blue',
                name: '我方標準分隊司令',
                title: '平均型將領',
                tier: 'division',
                faction: 'blue',
                leadership: 70,
                command: 70,
                attack: 70,
                defense: 70,
                mobility: 70,
                melee: 70,
              };
            }
            if (!commanders.cmd_avg_red) {
              commanders.cmd_avg_red = {
                id: 'cmd_avg_red',
                name: '敵方標準分隊司令',
                title: '平均型將領',
                tier: 'division',
                faction: 'red',
                leadership: 70,
                command: 70,
                attack: 70,
                defense: 70,
                mobility: 70,
                melee: 70,
              };
            }
            selectedId = 'cmd_avg_blue';
            commitCommanders('補齊平均型將領', '藍紅各 1 位基準 70 將領');
            ctx.onToast('已補齊藍紅平均型將領（全 70）');
          },
        },
        '⚖ 一鍵補齊平均型將領（全 70）',
      ),
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: '240px 1fr', gap: '12px', alignItems: 'start' } },
      h('div', { className: 'studio-card' }, h('h3', null, `將領名冊（${Object.keys(commanders).length}）`), leftList),
      rightForm,
    ),
    assignBox,
  );
}
