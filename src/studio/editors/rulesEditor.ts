import type { DataPack, DomainRules, PresentationSkin } from '../../types';
import { clearChildren, h } from '../../ui/dom';

export interface RulesEditorContext {
  pack: DataPack;
  onCommit: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onToast: (msg: string) => void;
}

export function renderRulesEditor(container: HTMLElement, ctx: RulesEditorContext): void {
  const { pack } = ctx;
  const body = h('div');

  const paint = () => {
    clearChildren(body);
    const rules = pack.rules;
    const termPackId = pack.presentation?.termPackId ?? 'custom_terms';
    const activeTermPack = pack.termPacks?.[termPackId] ?? {
      id: termPackId,
      name: rules.title,
      factions: { blue: '我方', red: '敵方' },
    };

    const saveTermPack = (patch: Partial<{ name: string; blue: string; red: string }>) => {
      const nextBlue = patch.blue ?? activeTermPack.factions?.blue ?? '我方';
      const nextRed = patch.red ?? activeTermPack.factions?.red ?? '敵方';
      const nextName = patch.name ?? activeTermPack.name ?? rules.title;
      pack.termPacks = {
        ...(pack.termPacks ?? {}),
        [termPackId]: {
          ...activeTermPack,
          id: termPackId,
          name: nextName,
          factions: { blue: nextBlue, red: nextRed },
        },
      };
      pack.presentation = {
        ...(pack.presentation ?? {}),
        termPackId,
      };
      ctx.onCommit(pack, '更新外殼用語包', `${nextBlue} vs ${nextRed}`);
    };

    const falloffVal = rules.exponentialHitFalloff ?? 0;
    const falloffReadout = h('span', { style: { fontFamily: 'var(--font-mono)', fontSize: '12px', minWidth: '52px' } }, falloffVal.toFixed(2));

    body.append(
      h(
        'div',
        { className: 'studio-card' },
        h('h3', null, '1. 專案外殼與陣營用語包（Shell & TermPack）'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                pack.presentation = { ...(pack.presentation ?? {}), skin: 'space-opera', termPackId };
                rules.distanceUnit = 'ls';
                rules.distanceScale = 0.002;
                rules.divisionSpacing = Math.max(320, rules.divisionSpacing ?? 340);
                rules.exponentialHitFalloff = 1.75;
                rules.overlapBrawlEnabled = true;
                saveTermPack({});
                ctx.onToast('已套用「宇宙戰殼 × 陣列物理」標準參數（星海圖 + 光秒 + 指數衰減 + 貼身亂戰）');
                paint();
              },
            },
            '🌌 一鍵套用銀英傳宇宙殼物理預設',
          ),
        ),
        h(
          'div',
          { className: 'studio-grid-2' },
          h(
            'div',
            { className: 'field' },
            h('label', null, '專案標題（rules.title）'),
            h('input', {
              className: 'input',
              value: rules.title,
              onChange: (e: Event) => {
                rules.title = (e.target as HTMLInputElement).value.trim() || rules.title;
                ctx.onCommit(pack, '更新專案標題', rules.title);
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '視覺外殼皮膚（presentation.skin）'),
            h(
              'select',
              {
                className: 'select',
                onChange: (e: Event) => {
                  const v = (e.target as HTMLSelectElement).value;
                  pack.presentation = {
                    ...(pack.presentation ?? {}),
                    skin: v === 'default' ? undefined : (v as PresentationSkin),
                  };
                  ctx.onCommit(pack, '切換視覺外殼皮膚', v);
                  ctx.onToast(`視覺外殼已切換為：${v}`);
                },
              },
              h('option', { value: 'default', selected: !pack.presentation?.skin ? true : undefined }, '領域原生皮膚（預設）'),
              h('option', { value: 'space-opera', selected: pack.presentation?.skin === 'space-opera' ? true : undefined }, '宇宙歌劇星海圖（space-opera，套殼陸戰適用）'),
            ),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '我方陣營名稱（Blue）'),
            h('input', {
              className: 'input',
              value: activeTermPack.factions?.blue ?? '我方',
              onChange: (e: Event) => saveTermPack({ blue: (e.target as HTMLInputElement).value.trim() || '我方' }),
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '敵方陣營名稱（Red）'),
            h('input', {
              className: 'input',
              value: activeTermPack.factions?.red ?? '敵方',
              onChange: (e: Event) => saveTermPack({ red: (e.target as HTMLInputElement).value.trim() || '敵方' }),
            }),
          ),
        ),
      ),
      h(
        'div',
        { className: 'studio-card', style: { marginTop: '12px' } },
        h('h3', null, '2. 世界尺度、距離單位與交戰物理規則'),
        h(
          'div',
          { className: 'studio-grid-2' },
          h(
            'div',
            { className: 'field' },
            h('label', null, '世界寬度（worldWidth）'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(rules.worldWidth),
              onChange: (e: Event) => {
                rules.worldWidth = Math.max(1000, Number((e.target as HTMLInputElement).value) || rules.worldWidth);
                ctx.onCommit(pack, '調整世界寬度', String(rules.worldWidth));
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '世界高度（worldHeight）'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(rules.worldHeight),
              onChange: (e: Event) => {
                rules.worldHeight = Math.max(1000, Number((e.target as HTMLInputElement).value) || rules.worldHeight);
                ctx.onCommit(pack, '調整世界高度', String(rules.worldHeight));
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '距離單位顯示（distanceUnit）'),
            h(
              'select',
              {
                className: 'select',
                onChange: (e: Event) => {
                  rules.distanceUnit = (e.target as HTMLSelectElement).value as DomainRules['distanceUnit'];
                  ctx.onCommit(pack, '切換距離單位', rules.distanceUnit);
                },
              },
              h('option', { value: 'm', selected: rules.distanceUnit === 'm' ? true : undefined }, '公尺（m）'),
              h('option', { value: 'km', selected: rules.distanceUnit === 'km' ? true : undefined }, '公里（km）'),
              h('option', { value: 'ls', selected: rules.distanceUnit === 'ls' ? true : undefined }, '光秒（ls，宇宙戰適用）'),
            ),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '距離換算倍率（distanceScale）'),
            h('input', {
              className: 'input',
              type: 'number',
              step: '0.0005',
              value: String(rules.distanceScale ?? 0.001),
              onChange: (e: Event) => {
                rules.distanceScale = Number((e.target as HTMLInputElement).value) || 0.001;
                ctx.onCommit(pack, '調整距離倍率', String(rules.distanceScale));
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '分艦隊編隊間距（divisionSpacing，建議 ≥ 2.5× 單位長）'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(rules.divisionSpacing ?? 320),
              onChange: (e: Event) => {
                rules.divisionSpacing = Math.max(60, Number((e.target as HTMLInputElement).value) || 320);
                ctx.onCommit(pack, '調整編隊間距', String(rules.divisionSpacing));
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '指數級距離命中衰減（exponentialHitFalloff，0=關閉，建議 1.65–1.85）'),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
              h('input', {
                type: 'range',
                min: '0',
                max: '3',
                step: '0.05',
                value: String(falloffVal),
                style: { flex: '1' },
                onInput: (e: Event) => {
                  const v = Number((e.target as HTMLInputElement).value);
                  rules.exponentialHitFalloff = v > 0 ? v : undefined;
                  falloffReadout.textContent = v.toFixed(2);
                },
                onChange: () => ctx.onCommit(pack, '調整命中衰減係數', falloffReadout.textContent ?? ''),
              }),
              falloffReadout,
            ),
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '18px', flexWrap: 'wrap', marginTop: '12px', fontSize: '12.5px' } },
          h(
            'label',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' } },
            h('input', {
              type: 'checkbox',
              checked: rules.overlapBrawlEnabled ? true : undefined,
              onChange: (e: Event) => {
                rules.overlapBrawlEnabled = (e.target as HTMLInputElement).checked;
                ctx.onCommit(pack, '切換貼身亂戰機制', String(rules.overlapBrawlEnabled));
              },
            }),
            '啟用貼身重疊亂戰（主砲受懲罰、近戰與艦載機高互損）',
          ),
        ),
      ),
    );
  };

  paint();

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '外殼與物理規則設定（Shell & Rules）'),
      h('p', null, '設定專案的視覺外殼皮膚、陣營用語包、宇宙／海陸距離單位與指數衰減／貼身亂戰等交戰物理參數。'),
    ),
    body,
  );
}
