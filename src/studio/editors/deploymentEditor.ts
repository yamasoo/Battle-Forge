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
    width: 960,
    height: 630,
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

  // Canvas labels were tuned for a 720px-wide backing store; keep their on-screen size now that it is 960px.
  const labelPx = (px: number): number => Math.round(px * (canvas.width / 720) * 10) / 10;
  const statusLine = h('div', { style: { fontSize: '12px', marginTop: '6px' } });
  const toolbarEl = h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' } });
  const zoomReadout = h('span', { style: { fontFamily: 'var(--font-mono)', fontSize: '12px', minWidth: '42px', textAlign: 'center', color: 'var(--fg-muted)' } }, '1.0×');
  const inspectorEl = h('div', { className: 'studio-card' });

  // Interactive viewport camera (pan + zoom centered in world coordinates)
  let camZoom = 1;
  let camPanX = pack.rules.worldWidth / 2;
  let camPanY = pack.rules.worldHeight / 2;

  const getPxPerMeter = (): number => {
    const worldW = Math.max(1, pack.rules.worldWidth);
    const worldH = Math.max(1, pack.rules.worldHeight);
    const baseScale = Math.min((canvas.width - 28) / worldW, (canvas.height - 28) / worldH);
    return baseScale * camZoom;
  };

  const worldToCanvas = (wx: number, wy: number) => {
    const ppm = getPxPerMeter();
    return {
      cx: (wx - camPanX) * ppm + canvas.width / 2,
      cy: (wy - camPanY) * ppm + canvas.height / 2,
    };
  };

  const canvasToWorld = (cx: number, cy: number) => {
    const ppm = getPxPerMeter();
    return {
      wx: Math.round((cx - canvas.width / 2) / ppm + camPanX),
      wy: Math.round((cy - canvas.height / 2) / ppm + camPanY),
    };
  };

  const clampZoom = (z: number) => Math.max(0.5, Math.min(18, z));

  const fitFullWorld = () => {
    camZoom = 1;
    camPanX = pack.rules.worldWidth / 2;
    camPanY = pack.rules.worldHeight / 2;
    zoomReadout.textContent = `${camZoom.toFixed(1)}×`;
    drawCanvas();
  };

  const fitToUnits = () => {
    const sc = getScenario();
    if (!sc || sc.units.length === 0) {
      fitFullWorld();
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const u of sc.units) {
      minX = Math.min(minX, u.x);
      maxX = Math.max(maxX, u.x);
      minY = Math.min(minY, u.y);
      maxY = Math.max(maxY, u.y);
    }
    for (const obj of sc.objectives ?? []) {
      if (obj.x !== undefined && obj.y !== undefined) {
        const r = obj.radius ?? 320;
        minX = Math.min(minX, obj.x - r);
        maxX = Math.max(maxX, obj.x + r);
        minY = Math.min(minY, obj.y - r);
        maxY = Math.max(maxY, obj.y + r);
      }
    }
    const unitLen = avgUnitLen();
    const spanX = Math.max(unitLen * 8, (maxX - minX) * 1.38 + unitLen * 4);
    const spanY = Math.max(unitLen * 6, (maxY - minY) * 1.38 + unitLen * 4);
    const worldW = Math.max(1, pack.rules.worldWidth);
    const worldH = Math.max(1, pack.rules.worldHeight);
    const baseScale = Math.min((canvas.width - 28) / worldW, (canvas.height - 28) / worldH);
    const targetPpm = Math.min((canvas.width - 48) / spanX, (canvas.height - 48) / spanY);
    camZoom = clampZoom(targetPpm / Math.max(1e-6, baseScale));
    camPanX = (minX + maxX) / 2;
    camPanY = (minY + maxY) / 2;
    zoomReadout.textContent = `${camZoom.toFixed(1)}×`;
    drawCanvas();
  };

  const zoomAt = (factor: number, anchorCx = canvas.width / 2, anchorCy = canvas.height / 2) => {
    const before = canvasToWorld(anchorCx, anchorCy);
    camZoom = clampZoom(camZoom * factor);
    const ppm = getPxPerMeter();
    camPanX = before.wx - (anchorCx - canvas.width / 2) / ppm;
    camPanY = before.wy - (anchorCy - canvas.height / 2) / ppm;
    zoomReadout.textContent = `${camZoom.toFixed(1)}×`;
    drawCanvas();
  };

  const drawCanvas = () => {
    const g = canvas.getContext('2d');
    const sc = getScenario();
    if (!g || !sc) return;

    const W = canvas.width;
    const H = canvas.height;
    const worldW = pack.rules.worldWidth;
    const worldH = pack.rules.worldHeight;
    const ppm = getPxPerMeter();
    const unitLen = avgUnitLen();
    const minSpacing = unitLen * 2.5;

    g.clearRect(0, 0, W, H);
    g.fillStyle = pack.presentation?.skin === 'space-opera' || pack.rules.domain === 'space' ? '#050b18' : '#0a1826';
    g.fillRect(0, 0, W, H);

    // World boundary rectangle
    const topLeft = worldToCanvas(0, 0);
    const botRight = worldToCanvas(worldW, worldH);
    g.fillStyle = 'rgba(255, 255, 255, 0.015)';
    g.fillRect(topLeft.cx, topLeft.cy, botRight.cx - topLeft.cx, botRight.cy - topLeft.cy);
    g.strokeStyle = 'rgba(148, 184, 218, 0.35)';
    g.lineWidth = 1.5;
    g.strokeRect(topLeft.cx, topLeft.cy, botRight.cx - topLeft.cx, botRight.cy - topLeft.cy);

    // Dynamic world-space grid
    const rawStep = 90 / Math.max(1e-6, ppm);
    const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawStep))));
    const norm = rawStep / pow10;
    const gridStep = (norm < 2 ? 1 : norm < 5 ? 2 : 5) * pow10;

    const visMin = canvasToWorld(0, 0);
    const visMax = canvasToWorld(W, H);
    const startX = Math.max(0, Math.floor(visMin.wx / gridStep) * gridStep);
    const endX = Math.min(worldW, Math.ceil(visMax.wx / gridStep) * gridStep);
    const startY = Math.max(0, Math.floor(visMin.wy / gridStep) * gridStep);
    const endY = Math.min(worldH, Math.ceil(visMax.wy / gridStep) * gridStep);

    g.strokeStyle = 'rgba(148, 184, 218, 0.12)';
    g.lineWidth = 1;
    for (let x = startX; x <= endX; x += gridStep) {
      const p0 = worldToCanvas(x, Math.max(0, visMin.wy));
      const p1 = worldToCanvas(x, Math.min(worldH, visMax.wy));
      g.beginPath();
      g.moveTo(p0.cx, p0.cy);
      g.lineTo(p1.cx, p1.cy);
      g.stroke();
    }
    for (let y = startY; y <= endY; y += gridStep) {
      const p0 = worldToCanvas(Math.max(0, visMin.wx), y);
      const p1 = worldToCanvas(Math.min(worldW, visMax.wx), y);
      g.beginPath();
      g.moveTo(p0.cx, p0.cy);
      g.lineTo(p1.cx, p1.cy);
      g.stroke();
    }

    // World center crosshair
    const mid = worldToCanvas(worldW / 2, worldH / 2);
    g.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(mid.cx, topLeft.cy);
    g.lineTo(mid.cx, botRight.cy);
    g.moveTo(topLeft.cx, mid.cy);
    g.lineTo(botRight.cx, mid.cy);
    g.stroke();
    g.setLineDash([]);

    // Terrain
    for (const t of sc.terrain ?? []) {
      const { cx, cy } = worldToCanvas(t.x, t.y);
      const rx = t.rx * ppm;
      const ry = t.ry * ppm;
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
      const r = Math.max(14, (obj.radius ?? 320) * ppm);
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
      g.font = `bold ${labelPx(11)}px sans-serif`;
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

    // Preset / historical tactical routes (initialWaypoints)
    for (const u of sc.units) {
      const wps = u.initialWaypoints;
      if (!wps || wps.length === 0) continue;
      const start = worldToCanvas(u.x, u.y);
      g.save();
      g.strokeStyle = u.faction === 'blue' ? 'rgba(56, 189, 248, 0.72)' : 'rgba(248, 113, 113, 0.65)';
      g.fillStyle = u.faction === 'blue' ? 'rgba(56, 189, 248, 0.85)' : 'rgba(248, 113, 113, 0.78)';
      g.lineWidth = 1.6;
      g.setLineDash([5, 4]);
      g.beginPath();
      g.moveTo(start.cx, start.cy);
      let prev = start;
      for (const wp of wps) {
        const pt = worldToCanvas(wp.x, wp.y);
        g.lineTo(pt.cx, pt.cy);
        prev = pt;
      }
      g.stroke();
      g.setLineDash([]);
      const lastWp = wps[wps.length - 1];
      const prevWp = wps.length >= 2 ? wps[wps.length - 2] : { x: u.x, y: u.y };
      const ang = Math.atan2(lastWp.y - prevWp.y, lastWp.x - prevWp.x);
      g.beginPath();
      g.moveTo(prev.cx + Math.cos(ang) * 7, prev.cy + Math.sin(ang) * 7);
      g.lineTo(prev.cx + Math.cos(ang + 2.5) * 6, prev.cy + Math.sin(ang + 2.5) * 6);
      g.lineTo(prev.cx + Math.cos(ang - 2.5) * 6, prev.cy + Math.sin(ang - 2.5) * 6);
      g.closePath();
      g.fill();
      g.restore();
    }

    // Units
    sc.units.forEach((u, idx) => {
      const { cx, cy } = worldToCanvas(u.x, u.y);
      const isSel = selection?.kind === 'unit' && selection.index === idx;
      const tpl = pack.templates[u.templateId];
      const uLen = tpl ? Math.max(tpl.geometry.baseLength, tpl.geometry.baseWidth) : unitLen;
      const boxW = Math.max(14, Math.min(64, uLen * ppm));
      const boxH = Math.max(14, Math.min(64, uLen * ppm * 0.82));
      const rad = ((u.angleDeg ?? 0) * Math.PI) / 180;

      g.save();
      g.translate(cx, cy);
      g.rotate(rad);
      g.fillStyle = u.faction === 'blue' ? 'rgba(56, 189, 248, 0.8)' : 'rgba(248, 113, 113, 0.8)';
      g.strokeStyle = isSel ? '#facc15' : '#e2e8f0';
      g.lineWidth = isSel ? 2.5 : 1.2;
      g.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
      g.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
      // Heading arrow
      g.fillStyle = '#facc15';
      g.beginPath();
      g.moveTo(boxW / 2 + 6, 0);
      g.lineTo(boxW / 2 - 2, -4);
      g.lineTo(boxW / 2 - 2, 4);
      g.closePath();
      g.fill();
      g.restore();

      g.fillStyle = isSel ? '#facc15' : '#e2e8f0';
      g.font = isSel ? `bold ${labelPx(11)}px sans-serif` : `${labelPx(10.5)}px sans-serif`;
      g.textAlign = 'center';
      g.fillText(u.name.slice(0, 14), cx, cy + boxH / 2 + 13);
    });

    // HUD scale hint (bottom-left of canvas)
    g.fillStyle = 'rgba(15, 23, 42, 0.72)';
    g.fillRect(8, H - 24, 240, 18);
    g.fillStyle = '#cbd5e1';
    g.font = `${labelPx(10.5)}px monospace`;
    g.textAlign = 'left';
    g.fillText(`縮放 ${camZoom.toFixed(1)}× ｜ 格距 ${Math.round(gridStep)} ｜ 滾輪縮放・拖拉空白平移`, 14, H - 11);

    statusLine.textContent =
      crampedPairs === 0
        ? `✅ 佈陣健康：世界 ${worldW}×${worldH}，同陣營分隊間距皆 ≥ ${Math.round(minSpacing)}。滾輪縮放、拖拉空白平移、拖拉方塊或目標圈微調位置。`
        : `⚠️ 偵測到 ${crampedPairs} 組同陣營分隊過近（< ${Math.round(minSpacing)}，紅虛線標示），請放大拖開或點擊「自動展開間距」。`;
    statusLine.style.color = crampedPairs === 0 ? 'var(--ok)' : 'var(--warn)';
  };

  // Dragging & panning & wheel zoom interaction on canvas
  let dragging: Selection = null;
  let panning = false;
  let panStartCx = 0;
  let panStartCy = 0;
  let panOriginX = 0;
  let panOriginY = 0;

  const getCanvasPos = (ev: MouseEvent | WheelEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      cx: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      cy: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  canvas.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const { cx, cy } = getCanvasPos(ev);
      const factor = ev.deltaY < 0 ? 1.2 : 1 / 1.2;
      zoomAt(factor, cx, cy);
    },
    { passive: false },
  );

  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

  canvas.addEventListener('mousedown', (ev) => {
    const sc = getScenario();
    if (!sc) return;
    const { cx, cy } = getCanvasPos(ev);

    // Middle or right mouse button always pans
    if (ev.button === 1 || ev.button === 2) {
      panning = true;
      panStartCx = cx;
      panStartCy = cy;
      panOriginX = camPanX;
      panOriginY = camPanY;
      canvas.style.cursor = 'grabbing';
      return;
    }

    const ppm = getPxPerMeter();
    // Check units first
    for (let i = sc.units.length - 1; i >= 0; i--) {
      const p = worldToCanvas(sc.units[i].x, sc.units[i].y);
      const hitR = Math.max(16, Math.min(34, avgUnitLen() * ppm * 0.55));
      if (Math.hypot(cx - p.cx, cy - p.cy) <= hitR) {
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
      const r = Math.max(14, (obj.radius ?? 320) * ppm);
      if (Math.hypot(cx - p.cx, cy - p.cy) <= r + 4) {
        selection = { kind: 'objective', index: i };
        dragging = selection;
        canvas.style.cursor = 'grabbing';
        drawCanvas();
        paintInspector();
        return;
      }
    }

    // Clicked empty space -> pan canvas
    panning = true;
    panStartCx = cx;
    panStartCy = cy;
    panOriginX = camPanX;
    panOriginY = camPanY;
    canvas.style.cursor = 'grabbing';
  });

  canvas.addEventListener('mousemove', (ev) => {
    const { cx, cy } = getCanvasPos(ev);
    if (panning) {
      const ppm = getPxPerMeter();
      camPanX = panOriginX - (cx - panStartCx) / ppm;
      camPanY = panOriginY - (cy - panStartCy) / ppm;
      drawCanvas();
      return;
    }
    if (!dragging) return;
    const sc = getScenario();
    if (!sc) return;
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
    if (panning) {
      panning = false;
      canvas.style.cursor = 'grab';
      return;
    }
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
          fitToUnits();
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
        'div',
        { style: { display: 'inline-flex', gap: '4px', alignItems: 'center', padding: '2px 6px', borderRadius: '8px', border: '1px solid var(--line)', background: 'var(--bg-elev)' } },
        h('button', { className: 'btn btn-sm', title: '縮小視野', onClick: () => zoomAt(1 / 1.35) }, '－'),
        zoomReadout,
        h('button', { className: 'btn btn-sm', title: '放大看細部', onClick: () => zoomAt(1.35) }, '＋'),
        h('button', { className: 'btn btn-sm', title: '自動聚焦所有部隊與目標區', onClick: () => fitToUnits() }, '🎯 聚焦部隊'),
        h('button', { className: 'btn btn-sm', title: '顯示整個世界地圖', onClick: () => fitFullWorld() }, '🗺 全圖'),
      ),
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
            h('label', { title: '對應資料欄位 commanderId' }, '分隊將領'),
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
            h('label', { title: '對應資料欄位 tag。勝利條件可用標籤指定目標，例如 flagship（旗艦）、retreat_core（撤退核心）' }, '目標標籤（勝利條件用，可留空）'),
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
            h('label', { title: '對應資料欄位 unitTag，需與單位的「目標標籤」相同' }, '要擊沉／保護的單位標籤'),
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

  fitToUnits();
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
      { className: 'deploy-layout' },
      h('div', { className: 'studio-card' }, canvas, statusLine),
      inspectorEl,
    ),
  );
}
