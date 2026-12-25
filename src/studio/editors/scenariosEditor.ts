import type {
  DataPack,
  ObjectiveConfig,
  ScenarioConfig,
  TerrainKind,
  TerrainPatch,
} from '../../types';
import { clearChildren, h } from '../../ui/dom';
import { buildRuntimePreviewUrl } from '../services';

export interface ScenariosEditorContext {
  pack: DataPack;
  initialScenarioId?: string;
  onCommit: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onOpenDeploy: (scenarioId: string) => void;
  onPreviewScenario: (scenarioId: string) => void;
  onToast: (msg: string) => void;
}

const TERRAIN_LABELS: Record<TerrainKind, string> = {
  open: '開闊地／開闊海域',
  hill: '高地／丘陵（防禦＋射程加成）',
  forest: '森林（防禦＋騎兵受限）',
  river: '河流（渡河減速）',
  shoal: '淺灘（減速）',
  reef: '暗礁（高掩護）',
  asteroid: '小行星帶（防禦掩護）',
  nebula: '星雲（干擾與掩護）',
};

const OBJECTIVE_KINDS: Array<{ id: ObjectiveConfig['kind']; label: string }> = [
  { id: 'eliminate', label: '殲滅敵軍主力（eliminate）' },
  { id: 'destroy_flagship', label: '斬首敵軍總旗艦（destroy_flagship）' },
  { id: 'hold_point', label: '堅守指定戰略點（hold_point）' },
  { id: 'escort', label: '護送／撤退抵達指定區（escort）' },
];

export function renderScenariosEditor(container: HTMLElement, ctx: ScenariosEditorContext): void {
  const { pack } = ctx;
  let selectedId =
    (ctx.initialScenarioId && pack.scenarios.some((s) => s.id === ctx.initialScenarioId)
      ? ctx.initialScenarioId
      : pack.scenarios[0]?.id) ?? '';

  const rootGrid = h('div', { className: 'split-editor' });
  const listCol = h('div', { className: 'card' });
  const detailCol = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });

  const getSelected = (): ScenarioConfig | null =>
    pack.scenarios.find((s) => s.id === selectedId) ?? pack.scenarios[0] ?? null;

  const paint = () => {
    clearChildren(listCol);
    clearChildren(detailCol);

    const sc = getSelected();
    if (sc) selectedId = sc.id;

    // ── Left Column: Scenario List ──
    listCol.append(
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
        h('strong', null, `戰役清單（${pack.scenarios.length} 場）`),
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: () => {
              const tplId = Object.keys(pack.templates)[0];
              const cx = Math.round(pack.rules.worldWidth / 2);
              const cy = Math.round(pack.rules.worldHeight / 2);
              const offset = Math.round(pack.rules.worldWidth * 0.16);
              const id = `sc_${Date.now().toString(36)}`;
              const nextSc: ScenarioConfig = {
                id,
                name: `自訂戰役 #${pack.scenarios.length + 1}`,
                era: sc?.era ?? '自訂紀元',
                description: '請在此填寫戰役背景與作戰目標，並點「開啟此戰視覺化佈陣」擺放部隊。',
                domain: pack.rules.domain,
                terrain: [],
                timeLimitSec: 420,
                objectives: [{ id: `${id}_elim`, kind: 'eliminate', label: '擊潰敵軍主力' }],
                units: [
                  { id: 'b1', name: '我方旗艦分隊', faction: 'blue', templateId: tplId, divisionId: 'b_main', divisionName: '我方本隊', x: cx - offset, y: cy - 220, angleDeg: 0 },
                  { id: 'b2', name: '我方翼衛分隊', faction: 'blue', templateId: tplId, divisionId: 'b_main', divisionName: '我方本隊', x: cx - offset, y: cy + 220, angleDeg: 0 },
                  { id: 'r1', name: '敵方旗艦分隊', faction: 'red', templateId: tplId, divisionId: 'r_main', divisionName: '敵方本隊', x: cx + offset, y: cy - 220, angleDeg: 180 },
                  { id: 'r2', name: '敵方翼衛分隊', faction: 'red', templateId: tplId, divisionId: 'r_main', divisionName: '敵方本隊', x: cx + offset, y: cy + 220, angleDeg: 180 },
                ],
              };
              pack.scenarios.push(nextSc);
              selectedId = id;
              ctx.onCommit(pack, '新增單場戰役', nextSc.name);
              ctx.onToast(`已新增戰役：${nextSc.name}`);
              paint();
            },
          },
          '＋ 新增戰役',
        ),
      ),
      ...pack.scenarios.map((item, idx) => {
        const blues = item.units.filter((u) => u.faction === 'blue').length;
        const reds = item.units.filter((u) => u.faction === 'red').length;
        return h(
          'button',
          {
            className: `nav-item ${item.id === selectedId ? 'active' : ''}`,
            onClick: () => {
              selectedId = item.id;
              paint();
            },
          },
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${idx + 1}. ${item.name}`),
          h('span', { className: 'nav-badge' }, `${blues}v${reds}`),
        );
      }),
    );

    if (!sc) {
      detailCol.append(h('div', { className: 'studio-card' }, '目前沒有戰役，請點左側「＋ 新增戰役」。'));
      return;
    }

    const fleetCmdsBlue = Object.values(pack.commanders ?? {}).filter((c) => c.faction === 'blue');
    const fleetCmdsRed = Object.values(pack.commanders ?? {}).filter((c) => c.faction === 'red');

    // ── Card 1: Basic Info, Fleet Commanders & Quick Jump ──
    const cardBasic = h(
      'div',
      { className: 'studio-card' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
        h('h3', { style: { margin: '0' } }, `1. 單場戰役基本設定（${sc.id}）`),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => ctx.onOpenDeploy(sc.id) }, '🗺 開啟此戰視覺化佈陣'),
          h('button', { className: 'btn btn-sm', onClick: () => ctx.onPreviewScenario(sc.id) }, '▶ 內嵌試玩此戰'),
          h(
            'a',
            {
              className: 'btn btn-sm',
              href: buildRuntimePreviewUrl(pack.rules.domain, sc.id),
              target: '_blank',
              rel: 'noopener',
            },
            '↗ 全螢幕遊玩',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                const clone: ScenarioConfig = JSON.parse(JSON.stringify(sc)) as ScenarioConfig;
                clone.id = `${sc.id}_copy_${Date.now().toString(36).slice(-3)}`;
                clone.name = `${sc.name}（複本）`;
                pack.scenarios.push(clone);
                selectedId = clone.id;
                ctx.onCommit(pack, '複製戰役', clone.name);
                ctx.onToast(`已複製戰役：${clone.name}`);
                paint();
              },
            },
            '📋 複製',
          ),
          pack.scenarios.length > 1
            ? h(
                'button',
                {
                  className: 'btn btn-sm',
                  onClick: () => {
                    const idx = pack.scenarios.findIndex((s) => s.id === sc.id);
                    if (idx >= 0) {
                      pack.scenarios.splice(idx, 1);
                      selectedId = pack.scenarios[0]?.id ?? '';
                      ctx.onCommit(pack, '刪除戰役', sc.name);
                      ctx.onToast(`已刪除戰役：${sc.name}`);
                      paint();
                    }
                  },
                },
                '🗑 刪除',
              )
            : null,
        ),
      ),
      h(
        'div',
        { className: 'studio-grid-2' },
        h(
          'div',
          { className: 'field' },
          h('label', null, '戰役名稱'),
          h('input', {
            className: 'input',
            value: sc.name,
            onChange: (e: Event) => {
              sc.name = (e.target as HTMLInputElement).value.trim() || sc.name;
              ctx.onCommit(pack, '更新戰役名稱', sc.name);
              paint();
            },
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '時代／紀元標籤'),
          h('input', {
            className: 'input',
            value: sc.era ?? '',
            onChange: (e: Event) => {
              sc.era = (e.target as HTMLInputElement).value.trim();
              ctx.onCommit(pack, '更新戰役時代', sc.era);
            },
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '我方艦隊總司令（Blue）'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                const v = (e.target as HTMLSelectElement).value || undefined;
                sc.fleetCommanders = { ...(sc.fleetCommanders ?? {}), blue: v };
                ctx.onCommit(pack, '指派我方總司令', `${sc.name}: ${v ?? '無'}`);
              },
            },
            h('option', { value: '' }, '（無／預設）'),
            ...fleetCmdsBlue.map((c) =>
              h('option', { value: c.id, selected: sc.fleetCommanders?.blue === c.id ? true : undefined }, `${c.name}（${c.tier === 'fleet' ? '艦隊' : '分隊'}）`),
            ),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '敵方艦隊總司令（Red）'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                const v = (e.target as HTMLSelectElement).value || undefined;
                sc.fleetCommanders = { ...(sc.fleetCommanders ?? {}), red: v };
                ctx.onCommit(pack, '指派敵方總司令', `${sc.name}: ${v ?? '無'}`);
              },
            },
            h('option', { value: '' }, '（無／預設）'),
            ...fleetCmdsRed.map((c) =>
              h('option', { value: c.id, selected: sc.fleetCommanders?.red === c.id ? true : undefined }, `${c.name}（${c.tier === 'fleet' ? '艦隊' : '分隊'}）`),
            ),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '戰鬥時限（秒，建議 360–600）'),
          h('input', {
            className: 'input',
            type: 'number',
            step: '30',
            value: String(sc.timeLimitSec ?? 420),
            onChange: (e: Event) => {
              sc.timeLimitSec = Math.max(60, Number((e.target as HTMLInputElement).value) || 420);
              ctx.onCommit(pack, '調整戰役時限', `${sc.name}: ${sc.timeLimitSec}s`);
            },
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '參戰分隊統計'),
          h(
            'div',
            { style: { fontSize: '12.5px', padding: '7px 0', color: 'var(--fg-muted)' } },
            `我方 ${sc.units.filter((u) => u.faction === 'blue').length} 分隊 vs 敵方 ${sc.units.filter((u) => u.faction === 'red').length} 分隊（於視覺化佈陣中可增刪與拖拉位置）`,
          ),
        ),
      ),
      h(
        'div',
        { className: 'field', style: { marginTop: '8px' } },
        h('label', null, '戰役簡報與作戰說明'),
        h('textarea', {
          className: 'textarea',
          style: { minHeight: '72px' },
          value: sc.description,
          onChange: (e: Event) => {
            sc.description = (e.target as HTMLTextAreaElement).value;
            ctx.onCommit(pack, '更新戰役簡報', sc.name);
          },
        }),
      ),
    );

    // ── Card 2: Objectives ──
    const objs = sc.objectives ?? [];
    const cardObjectives = h(
      'div',
      { className: 'studio-card' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
        h('h3', { style: { margin: '0' } }, `2. 勝利與戰略目標（${objs.length} 項）`),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              sc.objectives = sc.objectives ?? [];
              sc.objectives.push({
                id: `obj_${Date.now().toString(36).slice(-4)}`,
                kind: 'hold_point',
                label: '堅守中央戰略要點 45 秒',
                faction: 'blue',
                x: Math.round(pack.rules.worldWidth / 2),
                y: Math.round(pack.rules.worldHeight / 2),
                radius: 340,
                holdSec: 45,
              });
              ctx.onCommit(pack, '新增戰略目標', sc.name);
              paint();
            },
          },
          '＋ 新增目標',
        ),
      ),
      ...(objs.length === 0
        ? [h('div', { className: 'studio-muted', style: { fontSize: '12px' } }, '未設定目標（預設以殲滅敵軍判定）。')]
        : objs.map((obj, idx) =>
            h(
              'div',
              { style: { padding: '8px', border: '1px solid var(--line)', borderRadius: '8px', marginBottom: '8px', background: 'var(--bg-sunken)' } },
              h(
                'div',
                { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
                h(
                  'select',
                  {
                    className: 'select',
                    style: { width: '210px' },
                    onChange: (e: Event) => {
                      obj.kind = (e.target as HTMLSelectElement).value as ObjectiveConfig['kind'];
                      if ((obj.kind === 'hold_point' || obj.kind === 'escort') && obj.x === undefined) {
                        obj.x = Math.round(pack.rules.worldWidth * 0.65);
                        obj.y = Math.round(pack.rules.worldHeight * 0.55);
                        obj.radius = obj.radius ?? 340;
                      }
                      ctx.onCommit(pack, '更新目標種類', obj.kind);
                      paint();
                    },
                  },
                  ...OBJECTIVE_KINDS.map((k) => h('option', { value: k.id, selected: obj.kind === k.id ? true : undefined }, k.label)),
                ),
                h('input', {
                  className: 'input',
                  style: { flex: '1', minWidth: '180px' },
                  value: obj.label,
                  onChange: (e: Event) => {
                    obj.label = (e.target as HTMLInputElement).value;
                    ctx.onCommit(pack, '更新目標說明', obj.label);
                  },
                }),
                h(
                  'button',
                  {
                    className: 'btn btn-sm',
                    onClick: () => {
                      sc.objectives?.splice(idx, 1);
                      ctx.onCommit(pack, '刪除目標', obj.label);
                      paint();
                    },
                  },
                  '🗑',
                ),
              ),
              obj.kind === 'hold_point' || obj.kind === 'escort'
                ? h(
                    'div',
                    { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px', fontSize: '12px', alignItems: 'center' } },
                    h('span', null, 'X:'),
                    h('input', {
                      className: 'input',
                      type: 'number',
                      style: { width: '88px' },
                      value: String(obj.x ?? 0),
                      onChange: (e: Event) => {
                        obj.x = Number((e.target as HTMLInputElement).value) || 0;
                        ctx.onCommit(pack, '更新目標座標 X', String(obj.x));
                      },
                    }),
                    h('span', null, 'Y:'),
                    h('input', {
                      className: 'input',
                      type: 'number',
                      style: { width: '88px' },
                      value: String(obj.y ?? 0),
                      onChange: (e: Event) => {
                        obj.y = Number((e.target as HTMLInputElement).value) || 0;
                        ctx.onCommit(pack, '更新目標座標 Y', String(obj.y));
                      },
                    }),
                    h('span', null, '半徑:'),
                    h('input', {
                      className: 'input',
                      type: 'number',
                      style: { width: '78px' },
                      value: String(obj.radius ?? 340),
                      onChange: (e: Event) => {
                        obj.radius = Math.max(60, Number((e.target as HTMLInputElement).value) || 340);
                        ctx.onCommit(pack, '更新目標半徑', String(obj.radius));
                      },
                    }),
                    obj.kind === 'hold_point'
                      ? h('span', null, '堅守秒數:')
                      : null,
                    obj.kind === 'hold_point'
                      ? h('input', {
                          className: 'input',
                          type: 'number',
                          style: { width: '72px' },
                          value: String(obj.holdSec ?? 45),
                          onChange: (e: Event) => {
                            obj.holdSec = Math.max(5, Number((e.target as HTMLInputElement).value) || 45);
                            ctx.onCommit(pack, '更新堅守秒數', String(obj.holdSec));
                          },
                        })
                      : null,
                  )
                : null,
            ),
          )),
    );

    // ── Card 3: Terrain Zones ──
    const cardTerrain = h(
      'div',
      { className: 'studio-card' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
        h('h3', { style: { margin: '0' } }, `3. 戰場地形／星域障礙區（${sc.terrain.length} 區）`),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              const defaultKind: TerrainKind =
                pack.presentation?.skin === 'space-opera' || pack.rules.domain === 'space'
                  ? 'nebula'
                  : pack.rules.domain === 'naval'
                    ? 'reef'
                    : 'hill';
              const t: TerrainPatch = {
                id: `terr_${Date.now().toString(36).slice(-4)}`,
                kind: defaultKind,
                x: Math.round(pack.rules.worldWidth / 2),
                y: Math.round(pack.rules.worldHeight / 2),
                rx: Math.round(pack.rules.worldWidth * 0.08),
                ry: Math.round(pack.rules.worldHeight * 0.08),
              };
              sc.terrain.push(t);
              ctx.onCommit(pack, '新增戰場地形區', `${sc.name}: ${defaultKind}`);
              paint();
            },
          },
          '＋ 新增地形區',
        ),
      ),
      ...(sc.terrain.length === 0
        ? [h('div', { className: 'studio-muted', style: { fontSize: '12px' } }, '目前為純開闊戰場，可新增高地、森林、暗礁、小行星帶或星雲來增加戰術變化。')]
        : sc.terrain.map((t, idx) =>
            h(
              'div',
              { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '6px', padding: '6px 8px', borderRadius: '8px', background: 'var(--bg-sunken)', border: '1px solid var(--line)', fontSize: '12px' } },
              h(
                'select',
                {
                  className: 'select',
                  style: { width: '210px' },
                  onChange: (e: Event) => {
                    t.kind = (e.target as HTMLSelectElement).value as TerrainKind;
                    ctx.onCommit(pack, '變更地形種類', t.kind);
                  },
                },
                ...(Object.keys(TERRAIN_LABELS) as TerrainKind[]).map((k) =>
                  h('option', { value: k, selected: t.kind === k ? true : undefined }, TERRAIN_LABELS[k]),
                ),
              ),
              h('span', null, 'X:'),
              h('input', {
                className: 'input',
                type: 'number',
                style: { width: '82px' },
                value: String(t.x),
                onChange: (e: Event) => {
                  t.x = Number((e.target as HTMLInputElement).value) || 0;
                  ctx.onCommit(pack, '調整地形座標', t.id);
                },
              }),
              h('span', null, 'Y:'),
              h('input', {
                className: 'input',
                type: 'number',
                style: { width: '82px' },
                value: String(t.y),
                onChange: (e: Event) => {
                  t.y = Number((e.target as HTMLInputElement).value) || 0;
                  ctx.onCommit(pack, '調整地形座標', t.id);
                },
              }),
              h('span', null, '寬/高半徑:'),
              h('input', {
                className: 'input',
                type: 'number',
                style: { width: '74px' },
                value: String(t.rx),
                onChange: (e: Event) => {
                  t.rx = Math.max(40, Number((e.target as HTMLInputElement).value) || 200);
                  ctx.onCommit(pack, '調整地形半徑', t.id);
                },
              }),
              h('input', {
                className: 'input',
                type: 'number',
                style: { width: '74px' },
                value: String(t.ry),
                onChange: (e: Event) => {
                  t.ry = Math.max(40, Number((e.target as HTMLInputElement).value) || 200);
                  ctx.onCommit(pack, '調整地形半徑', t.id);
                },
              }),
              h(
                'button',
                {
                  className: 'btn btn-sm',
                  onClick: () => {
                    sc.terrain.splice(idx, 1);
                    ctx.onCommit(pack, '刪除地形區', t.id);
                    paint();
                  },
                },
                '🗑',
              ),
            ),
          )),
    );

    detailCol.append(cardBasic, cardObjectives, cardTerrain);
  };

  paint();
  rootGrid.append(listCol, detailCol);

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '⚔ 單場戰役微調中心'),
      h('p', null, '對任意單場戰役逐項細修名稱、時代、簡報、時限、雙方總司令、勝負目標與地形障礙；如需調整分隊位置，點右上「開啟此戰視覺化佈陣」即可直達。'),
    ),
    rootGrid,
  );
}
