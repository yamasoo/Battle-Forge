import type { DataPack, ObjectiveConfig, ScenarioConfig, ScenarioUnitSpawn } from '../../types';
import { clearChildren, h } from '../../ui/dom';

export interface DeploymentEditorContext {
  pack: DataPack;
  initialScenarioId?: string;
  onCommit: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onToast: (msg: string) => void;
}

type Selection =
  | { kind: 'unit'; index: number }
  | { kind: 'objective'; index: number }
  | null;

export function renderDeploymentEditor(container: HTMLElement, ctx: DeploymentEditorContext): void {
  const { pack } = ctx;
  let scenarioId =
    (ctx.initialScenarioId && pack.scenarios.some((s) => s.id === ctx.initialScenarioId)
      ? ctx.initialScenarioId
      : pack.scenarios[0]?.id) ?? '';
  let selection: Selection = { kind: 'unit', index: 0 };

  const getScenario = (): ScenarioConfig | null =>
    pack.scenarios.find((s) => s.id === scenarioId) ?? pack.scenarios[0] ?? null;

  const avgUnitLen = (): number => {
    const tpls = Object.values(pack.templates);
    if (tpls.length === 0) return 120;
    return tpls.reduce((acc, t) => acc + Math.max(t.geometry.baseLength, t.geometry.baseWidth), 0) / tpls.length;
  };

  const canvas = h('canvas', {
    width: 720,
    height: 472,
    style: {
      width: '100%',
      height: 'auto',
      borderRadius: '10px',
      border: '1px solid var(--line)',
      background: '#07111f',
      cursor: 'grab',
      display: 'block',
    },
  }) as HTMLCanvasElement;

  const statusLine = h('div', { style: { fontSize: '12px', marginTop: '6px' } });
  const toolbarEl = h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' } });
  const inspectorEl = h('div', { className: 'studio-card' });

  const worldToCanvas = (wx: number, wy: number) => ({
    cx: (wx / Math.max(1, pack.rules.worldWidth)) * canvas.width,
    cy: (wy / Math.max(1, pack.rules.worldHeight)) * canvas.height,
  });

  const canvasToWorld = (cx: number, cy: number) => ({
    wx: Math.round((cx / canvas.width) * pack.rules.worldWidth),
    wy: Math.round((cy / canvas.height) * pack.rules.worldHeight),
  });

  const drawCanvas = () => {
    const g = canvas.getContext('2d');
    const sc = getScenario();
    if (!g || !sc) return;

    const W = canvas.width;
    const H = canvas.height;
    const worldW = pack.rules.worldWidth;
    const worldH = pack.rules.worldHeight;
    const unitLen = avgUnitLen();
    const minSpacing = unitLen * 2.5;

    g.clearRect(0, 0, W, H);
    g.fillStyle = pack.presentation?.skin === 'space-opera' || pack.rules.domain === 'space' ? '#050b18' : '#0a1826';
    g.fillRect(0, 0, W, H);

    // Grid (8x6)
    g.strokeStyle = 'rgba(148, 184, 218, 0.12)';
    g.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const x = (W / 8) * i;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    for (let j = 1; j < 6; j++) {
      const y = (H / 6) * j;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }

    // Center crosshair
    g.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(W / 2, 0);
    g.lineTo(W / 2, H);
    g.moveTo(0, H / 2);
    g.lineTo(W, H / 2);
    g.stroke();
    g.setLineDash([]);

    // Terrain
    for (const t of sc.terrain ?? []) {
      const { cx, cy } = worldToCanvas(t.x, t.y);
      const rx = (t.rx / worldW) * W;
      const ry = (t.ry / worldH) * H;
      g.fillStyle = t.kind === 'hill' || t.kind === 'reef' ? 'rgba(148, 163, 184, 0.26)' : 'rgba(56, 189, 248, 0.12)';
      g.strokeStyle = 'rgba(148, 184, 218, 0.35)';
      g.beginPath();
      g.ellipse(cx, cy, Math.max(8, rx), Math.max(6, ry), 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // Objectives with coordinates
    (sc.objectives ?? []).forEach((obj, idx) => {
      if (obj.x === undefined || obj.y === undefined) return;
      const { cx, cy } = worldToCanvas(obj.x, obj.y);
      const r = Math.max(14, ((obj.radius ?? 320) / worldW) * W);
      const isSel = selection?.kind === 'objective' && selection.index === idx;
      g.save();
      g.fillStyle = isSel ? 'rgba(250, 204, 21, 0.24)' : 'rgba(56, 189, 248, 0.14)';
      g.strokeStyle = isSel ? '#facc15' : '#38bdf8';
      g.lineWidth = isSel ? 2.5 : 1.5;
      g.setLineDash([5, 4]);
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#facc15';
      g.font = 'bold 11px sans-serif';
      g.textAlign = 'center';
      g.fillText(`★ ${obj.kind}`, cx, cy - r - 4);
      g.restore();
    });

    // Cramped unit warning lines
    let crampedPairs = 0;
    for (let i = 0; i < sc.units.length; i++) {
      for (let j = i + 1; j < sc.units.length; j++) {
        const a = sc.units[i];
        const b = sc.units[j];
        if (a.faction !== b.faction) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < minSpacing) {
          crampedPairs++;
          const pa = worldToCanvas(a.x, a.y);
          const pb = worldToCanvas(b.x, b.y);
          g.strokeStyle = 'rgba(248, 113, 113, 0.85)';
          g.lineWidth = 1.5;
          g.setLineDash([3, 3]);
          g.beginPath();
          g.moveTo(pa.cx, pa.cy);
          g.lineTo(pb.cx, pb.cy);
          g.stroke();
          g.setLineDash([]);
        }
      }
    }

    // Units
    sc.units.forEach((u, idx) => {
      const { cx, cy } = worldToCanvas(u.x, u.y);
      const isSel = selection?.kind === 'unit' && selection.index === idx;
      const boxW = Math.max(12, (unitLen / worldW) * W);
      const boxH = Math.max(12, (unitLen / worldH) * H);
      const rad = ((u.angleDeg ?? 0) * Math.PI) / 180;

      g.save();
      g.translate(cx, cy);
      g.rotate(rad);
      g.fillStyle = u.faction === 'blue' ? 'rgba(56, 189, 248, 0.78)' : 'rgba(248, 113, 113, 0.78)';
      g.strokeStyle = isSel ? '#facc15' : '#e2e8f0';
      g.lineWidth = isSel ? 2.5 : 1.2;
      g.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
      g.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
      // Heading arrow
      g.fillStyle = '#facc15';
      g.beginPath();
      g.moveTo(boxW / 2 + 5, 0);
      g.lineTo(boxW / 2 - 2, -4);
      g.lineTo(boxW / 2 - 2, 4);
      g.closePath();
      g.fill();
      g.restore();

      g.fillStyle = isSel ? '#facc15' : '#e2e8f0';
      g.font = isSel ? 'bold 10.5px sans-serif' : '10px sans-serif';
      g.textAlign = 'center';
      g.fillText(u.name.slice(0, 12), cx, cy + boxH / 2 + 12);
    });

    statusLine.textContent =
      crampedPairs === 0
        ? `✅ 佈陣健康：世界 ${worldW}×${worldH}（中心 ${Math.round(worldW / 2)}, ${Math.round(worldH / 2)}），同陣營分隊間距皆 ≥ ${Math.round(minSpacing)}。直接拖拉方塊或目標圈即可微調位置。`
        : `⚠️ 偵測到 ${crampedPairs} 組同陣營分隊過近（< ${Math.round(minSpacing)}，紅虛線標示），請拖開或點擊「自動展開間距」。`;
    statusLine.style.color = crampedPairs === 0 ? 'var(--ok)' : 'var(--warn)';
  };

  // Dragging interaction on canvas
  let dragging: Selection = null;
  const getCanvasPos = (ev: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      cx: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      cy: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  canvas.addEventListener('mousedown', (ev) => {
    const sc = getScenario();
    if (!sc) return;
    const { cx, cy } = getCanvasPos(ev);

    // Check units first
    for (let i = sc.units.length - 1; i >= 0; i--) {
      const p = worldToCanvas(sc.units[i].x, sc.units[i].y);
      if (Math.hypot(cx - p.cx, cy - p.cy) <= 16) {
        selection = { kind: 'unit', index: i };
        dragging = selection;
        canvas.style.cursor = 'grabbing';
        drawCanvas();
        paintInspector();
        return;
      }
    }
    // Check objective circles
    const objs = sc.objectives ?? [];
    for (let i = objs.length - 1; i >= 0; i--) {
      const obj = objs[i];
      if (obj.x === undefined || obj.y === undefined) continue;
      const p = worldToCanvas(obj.x, obj.y);
      const r = Math.max(14, ((obj.radius ?? 320) / pack.rules.worldWidth) * canvas.width);
      if (Math.hypot(cx - p.cx, cy - p.cy) <= r + 4) {
        selection = { kind: 'objective', index: i };
        dragging = selection;
        canvas.style.cursor = 'grabbing';
        drawCanvas();
        paintInspector();
        return;
      }
    }
  });

  canvas.addEventListener('mousemove', (ev) => {
    if (!dragging) return;
    const sc = getScenario();
    if (!sc) return;
    const { cx, cy } = getCanvasPos(ev);
    const { wx, wy } = canvasToWorld(cx, cy);
    const pad = Math.round(avgUnitLen());
    const clampedX = Math.max(pad, Math.min(pack.rules.worldWidth - pad, wx));
    const clampedY = Math.max(pad, Math.min(pack.rules.worldHeight - pad, wy));
    if (dragging.kind === 'unit') {
      const u = sc.units[dragging.index];
      if (u) {
        u.x = clampedX;
        u.y = clampedY;
      }
    } else if (dragging.kind === 'objective') {
      const obj = (sc.objectives ?? [])[dragging.index];
      if (obj) {
        obj.x = clampedX;
        obj.y = clampedY;
      }
    }
    drawCanvas();
  });

  const finishDrag = () => {
    if (!dragging) return;
    dragging = null;
    canvas.style.cursor = 'grab';
    const sc = getScenario();
    if (sc) {
      ctx.onCommit(pack, '拖拉調整戰場佈陣', sc.name);
      paintInspector();
    }
  };
  canvas.addEventListener('mouseup', finishDrag);
  canvas.addEventListener('mouseleave', finishDrag);

  const paintToolbar = () => {
    clearChildren(toolbarEl);
    const sc = getScenario();
    const scSelect = h(
      'select',
      {
        className: 'select',
        style: { maxWidth: '300px' },
        onChange: (e: Event) => {
          scenarioId = (e.target as HTMLSelectElement).value;
          selection = { kind: 'unit', index: 0 };
          paintAll();
        },
      },
      ...pack.scenarios.map((s) =>
        h('option', { value: s.id, selected: s.id === sc?.id ? true : undefined }, s.name),
      ),
    );

    const addUnit = (faction: 'blue' | 'red') => {
      if (!sc) return;
      const tplId = Object.keys(pack.templates)[0];
      const cx = Math.round(pack.rules.worldWidth * (faction === 'blue' ? 0.32 : 0.68));
      const cy = Math.round(pack.rules.worldHeight * 0.5 + (Math.random() - 0.5) * 700);
      const u: ScenarioUnitSpawn = {
        id: `${faction[0]}_${Date.now().toString(36).slice(-4)}`,
        name: faction === 'blue' ? `我方新分隊 #${sc.units.length + 1}` : `敵方新分隊 #${sc.units.length + 1}`,
        faction,
        templateId: tplId,
        divisionId: faction === 'blue' ? 'b_main' : 'r_main',
        divisionName: faction === 'blue' ? '我方主力分隊' : '敵方主力分隊',
        x: cx,
        y: cy,
        angleDeg: faction === 'blue' ? 0 : 180,
      };
      sc.units.push(u);
      selection = { kind: 'unit', index: sc.units.length - 1 };
      ctx.onCommit(pack, '新增戰場分隊', `${sc.name}: ${u.name}`);
      paintAll();
    };

    toolbarEl.append(
      scSelect,
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            const tplId = Object.keys(pack.templates)[0];
            const cx = Math.round(pack.rules.worldWidth / 2);
            const cy = Math.round(pack.rules.worldHeight / 2);
            const spread = Math.round(avgUnitLen() * 3.2);
            const offset = Math.round(pack.rules.worldWidth * 0.18);
            const id = `sc_${Date.now().toString(36)}`;
            const nextSc: ScenarioConfig = {
              id,
              name: `新戰役 #${pack.scenarios.length + 1}`,
              era: sc?.era ?? '自訂紀元',
              description: '自訂戰術會戰，請於右側調整分隊與目標。',
              domain: pack.rules.domain,
              terrain: [],
              timeLimitSec: 420,
              objectives: [{ id: `${id}_elim`, kind: 'eliminate', label: '擊潰敵軍主力' }],
              units: [
                { id: 'b1', name: '我方旗艦分隊', faction: 'blue', templateId: tplId, divisionId: 'b_main', divisionName: '我方本隊', x: cx - offset, y: cy - spread / 2, angleDeg: 0 },
                { id: 'b2', name: '我方支援分隊', faction: 'blue', templateId: tplId, divisionId: 'b_main', divisionName: '我方本隊', x: cx - offset, y: cy + spread / 2, angleDeg: 0 },
                { id: 'r1', name: '敵方旗艦分隊', faction: 'red', templateId: tplId, divisionId: 'r_main', divisionName: '敵方本隊', x: cx + offset, y: cy - spread / 2, angleDeg: 180 },
                { id: 'r2', name: '敵方支援分隊', faction: 'red', templateId: tplId, divisionId: 'r_main', divisionName: '敵方本隊', x: cx + offset, y: cy + spread / 2, angleDeg: 180 },
              ],
            };
            pack.scenarios.push(nextSc);
            scenarioId = id;
            selection = { kind: 'unit', index: 0 };
            ctx.onCommit(pack, '新增空白戰役', nextSc.name);
            ctx.onToast(`已新增戰役：${nextSc.name}`);
            paintAll();
          },
        },
        '＋ 新增戰役',
      ),
      h('button', { className: 'btn btn-sm', onClick: () => addUnit('blue') }, '＋ 我軍分隊'),
      h('button', { className: 'btn btn-sm', onClick: () => addUnit('red') }, '＋ 敵軍分隊'),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            if (!sc) return;
            sc.objectives = sc.objectives ?? [];
            const obj: ObjectiveConfig = {
              id: `obj_${Date.now().toString(36).slice(-4)}`,
              kind: 'escort',
              label: '突圍至右下方安全宙域',
              faction: 'blue',
              x: Math.round(pack.rules.worldWidth * 0.64),
              y: Math.round(pack.rules.worldHeight * 0.7),
              radius: Math.round(avgUnitLen() * 3),
            };
            sc.objectives.push(obj);
            selection = { kind: 'objective', index: sc.objectives.length - 1 };
            ctx.onCommit(pack, '新增目標區', obj.label);
            paintAll();
          },
        },
        '＋ 目標區',
      ),
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: () => {
            if (!sc) return;
            const minSep = avgUnitLen() * 2.8;
            const pad = avgUnitLen() * 1.5;
            for (let pass = 0; pass < 8; pass++) {
              for (let i = 0; i < sc.units.length; i++) {
                for (let j = i + 1; j < sc.units.length; j++) {
                  const a = sc.units[i];
                  const b = sc.units[j];
                  if (a.faction !== b.faction) continue;
                  const dx = b.x - a.x;
                  const dy = b.y - a.y;
                  const d = Math.hypot(dx, dy) || 1;
                  if (d < minSep) {
                    const push = (minSep - d) * 0.52;
                    const ux = dx / d;
                    const uy = dy / d;
                    a.x = Math.round(Math.max(pad, Math.min(pack.rules.worldWidth - pad, a.x - ux * push)));
                    a.y = Math.round(Math.max(pad, Math.min(pack.rules.worldHeight - pad, a.y - uy * push)));
                    b.x = Math.round(Math.max(pad, Math.min(pack.rules.worldWidth - pad, b.x + ux * push)));
                    b.y = Math.round(Math.max(pad, Math.min(pack.rules.worldHeight - pad, b.y + uy * push)));
                  }
                }
              }
            }
            ctx.onCommit(pack, '自動展開分隊間距', sc.name);
            ctx.onToast('已自動拉開過近分隊至安全間距');
            paintAll();
          },
        },
        '📐 自動展開過近間距',
      ),
    );
  };

  const paintInspector = () => {
    clearChildren(inspectorEl);
    const sc = getScenario();
    if (!sc) return;

    // Objective quick selector pills
    const objPills = h(
      'div',
      { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' } },
      ...(sc.objectives ?? []).map((o, idx) =>
        h(
          'button',
          {
            className: `btn btn-sm ${selection?.kind === 'objective' && selection.index === idx ? 'btn-primary' : ''}`,
            onClick: () => {
              selection = { kind: 'objective', index: idx };
              drawCanvas();
              paintInspector();
            },
          },
          `★ ${o.kind}: ${o.label.slice(0, 10)}`,
        ),
      ),
    );

    if (selection?.kind === 'unit' && sc.units[selection.index]) {
      const u = sc.units[selection.index];
      const idx = selection.index;
      const cmds = Object.values(pack.commanders ?? {}).filter((c) => c.faction === u.faction);
      const tpls = Object.values(pack.templates);
      const formations = Object.values(pack.formations);

      inspectorEl.append(
        h('h3', null, `選中分隊：${u.name}`),
        objPills,
        h(
          'div',
          { className: 'field' },
          h('label', null, '分隊名稱'),
          h('input', {
            className: 'input',
            value: u.name,
            onChange: (e: Event) => {
              u.name = (e.target as HTMLInputElement).value.trim() || u.name;
              ctx.onCommit(pack, '更新分隊名稱', u.name);
              drawCanvas();
            },
          }),
        ),
        h(
          'div',
          { className: 'studio-grid-2', style: { marginTop: '6px' } },
          h(
            'div',
            { className: 'field' },
            h('label', null, '單位模板'),
            h(
              'select',
              {
                className: 'select',
                onChange: (e: Event) => {
                  u.templateId = (e.target as HTMLSelectElement).value;
                  ctx.onCommit(pack, '變更單位模板', `${u.name} -> ${u.templateId}`);
                },
              },
              ...tpls.map((t) => h('option', { value: t.templateId, selected: u.templateId === t.templateId ? true : undefined }, t.classLabel)),
            ),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '分隊將領（commanderId）'),
            h(
              'select',
              {
                className: 'select',
                onChange: (e: Event) => {
                  u.commanderId = (e.target as HTMLSelectElement).value || undefined;
                  ctx.onCommit(pack, '指派分隊將領', `${u.name} -> ${u.commanderId ?? '無'}`);
                },
              },
              h('option', { value: '' }, '（無指定將領）'),
              ...cmds.map((c) => h('option', { value: c.id, selected: u.commanderId === c.id ? true : undefined }, c.name)),
            ),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '所屬分艦隊名稱'),
            h('input', {
              className: 'input',
              value: u.divisionName,
              onChange: (e: Event) => {
                u.divisionName = (e.target as HTMLInputElement).value.trim() || u.divisionName;
                ctx.onCommit(pack, '更新分艦隊名稱', u.divisionName);
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '初始陣型'),
            h(
              'select',
              {
                className: 'select',
                onChange: (e: Event) => {
                  u.stanceId = (e.target as HTMLSelectElement).value || undefined;
                  ctx.onCommit(pack, '變更初始陣型', `${u.name} -> ${u.stanceId ?? '預設'}`);
                },
              },
              h('option', { value: '' }, '（模板預設）'),
              ...formations.map((f) => h('option', { value: f.id, selected: u.stanceId === f.id ? true : undefined }, f.name)),
            ),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, 'X 座標'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(Math.round(u.x)),
              onChange: (e: Event) => {
                u.x = Number((e.target as HTMLInputElement).value) || u.x;
                ctx.onCommit(pack, '修改單位座標', u.name);
                drawCanvas();
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, 'Y 座標'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(Math.round(u.y)),
              onChange: (e: Event) => {
                u.y = Number((e.target as HTMLInputElement).value) || u.y;
                ctx.onCommit(pack, '修改單位座標', u.name);
                drawCanvas();
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '朝向角度（度）'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(u.angleDeg ?? 0),
              onChange: (e: Event) => {
                u.angleDeg = Number((e.target as HTMLInputElement).value) || 0;
                ctx.onCommit(pack, '修改朝向角度', u.name);
                drawCanvas();
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '特殊標籤（如 retreat_core / flagship）'),
            h('input', {
              className: 'input',
              value: u.tag ?? '',
              onChange: (e: Event) => {
                u.tag = (e.target as HTMLInputElement).value.trim() || undefined;
                ctx.onCommit(pack, '更新單位標籤', `${u.name}: ${u.tag ?? ''}`);
              },
            }),
          ),
        ),
        h(
          'div',
          { style: { marginTop: '10px', display: 'flex', gap: '8px' } },
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                if (sc.units.length <= 2) {
                  ctx.onToast('戰役至少需保留 2 支單位');
                  return;
                }
                sc.units.splice(idx, 1);
                selection = { kind: 'unit', index: Math.max(0, idx - 1) };
                ctx.onCommit(pack, '刪除戰場分隊', u.name);
                paintAll();
              },
            },
            '🗑 刪除此分隊',
          ),
        ),
      );
      return;
    }

    if (selection?.kind === 'objective' && sc.objectives?.[selection.index]) {
      const obj = sc.objectives[selection.index];
      const idx = selection.index;
      inspectorEl.append(
        h('h3', null, `編輯戰略目標：${obj.kind}`),
        objPills,
        h(
          'div',
          { className: 'field' },
          h('label', null, '目標說明文字'),
          h('input', {
            className: 'input',
            value: obj.label,
            onChange: (e: Event) => {
              obj.label = (e.target as HTMLInputElement).value.trim() || obj.label;
              ctx.onCommit(pack, '更新目標文字', obj.label);
              drawCanvas();
            },
          }),
        ),
        h(
          'div',
          { className: 'studio-grid-2', style: { marginTop: '6px' } },
          h(
            'div',
            { className: 'field' },
            h('label', null, '目標類型'),
            h(
              'select',
              {
                className: 'select',
                onChange: (e: Event) => {
                  obj.kind = (e.target as HTMLSelectElement).value as ObjectiveConfig['kind'];
                  ctx.onCommit(pack, '變更目標類型', obj.kind);
                  drawCanvas();
                },
              },
              h('option', { value: 'escort', selected: obj.kind === 'escort' ? true : undefined }, '護送撤退（escort）'),
              h('option', { value: 'hold_point', selected: obj.kind === 'hold_point' ? true : undefined }, '堅守據點（hold_point）'),
              h('option', { value: 'destroy_flagship', selected: obj.kind === 'destroy_flagship' ? true : undefined }, '擊破旗艦（destroy_flagship）'),
              h('option', { value: 'eliminate', selected: obj.kind === 'eliminate' ? true : undefined }, '殲滅敵軍（eliminate）'),
            ),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '區域半徑（radius）'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(obj.radius ?? 340),
              onChange: (e: Event) => {
                obj.radius = Number((e.target as HTMLInputElement).value) || 340;
                ctx.onCommit(pack, '修改目標半徑', `${obj.label}: ${obj.radius}`);
                drawCanvas();
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, 'X 座標'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(Math.round(obj.x ?? pack.rules.worldWidth / 2)),
              onChange: (e: Event) => {
                obj.x = Number((e.target as HTMLInputElement).value);
                ctx.onCommit(pack, '修改目標座標', obj.label);
                drawCanvas();
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, 'Y 座標'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(Math.round(obj.y ?? pack.rules.worldHeight / 2)),
              onChange: (e: Event) => {
                obj.y = Number((e.target as HTMLInputElement).value);
                ctx.onCommit(pack, '修改目標座標', obj.label);
                drawCanvas();
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '目標單位標籤（unitTag，如 retreat_core）'),
            h('input', {
              className: 'input',
              value: obj.unitTag ?? '',
              onChange: (e: Event) => {
                obj.unitTag = (e.target as HTMLInputElement).value.trim() || undefined;
                ctx.onCommit(pack, '更新目標單位標籤', obj.unitTag ?? '');
              },
            }),
          ),
          h(
            'div',
            { className: 'field' },
            h('label', null, '堅守秒數（holdSec）'),
            h('input', {
              className: 'input',
              type: 'number',
              value: String(obj.holdSec ?? 45),
              onChange: (e: Event) => {
                obj.holdSec = Number((e.target as HTMLInputElement).value) || undefined;
                ctx.onCommit(pack, '更新堅守秒數', String(obj.holdSec ?? ''));
              },
            }),
          ),
        ),
        h(
          'div',
          { style: { marginTop: '10px' } },
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                sc.objectives?.splice(idx, 1);
                selection = { kind: 'unit', index: 0 };
                ctx.onCommit(pack, '刪除目標區', obj.label);
                paintAll();
              },
            },
            '🗑 刪除此目標',
          ),
        ),
      );
      return;
    }

    inspectorEl.append(h('div', { className: 'studio-muted' }, '點擊左側戰場上的分隊方塊或目標圈以檢視與編輯。'), objPills);
  };

  const paintAll = () => {
    paintToolbar();
    drawCanvas();
    paintInspector();
  };

  paintAll();

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '視覺化佈陣與目標區編輯器'),
      h('p', null, '直接在世界座標畫布上拖拉藍紅分隊與撤退／佔領目標圈，即時偵測過近間距並指派分隊將領。'),
    ),
    toolbarEl,
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'minmax(380px, 1.35fr) minmax(280px, 1fr)', gap: '12px', alignItems: 'start' } },
      h('div', { className: 'studio-card' }, canvas, statusLine),
      inspectorEl,
    ),
  );
}
