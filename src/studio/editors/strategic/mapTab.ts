/**
 * Grand-strategy editor: map tab (regions on the canvas, roads, backdrop).
 */
import type { StrategicCampaignPack } from '../../../strategy/pack';
import { h } from '../../../ui/dom';
import { createStarterStrategicPack } from '../../strategicAiWriter';
import { ownerColor } from './shared';
import { strategicUi } from './state';

export function renderMapTab(
  container: HTMLElement,
  pack: StrategicCampaignPack,
  commit: (msg?: string) => void,
  rerender: () => void,
): void {
  const canvas = h('canvas', {
    width: '720',
    height: '400',
    style: {
      width: '100%',
      maxWidth: '720px',
      height: 'auto',
      borderRadius: '8px',
      border: '1px solid var(--line)',
      background: '#0f172a',
      cursor: 'pointer',
      display: 'block',
    },
  }) as HTMLCanvasElement;

  // Ensure every node has coordinates
  pack.graph.nodes.forEach((n, idx) => {
    if (typeof n.x !== 'number') n.x = 90 + (idx % 6) * 105;
    if (typeof n.y !== 'number') n.y = 90 + Math.floor(idx / 6) * 110;
  });

  const paintCanvas = () => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#0f172a';
    g.fillRect(0, 0, canvas.width, canvas.height);

    // Draw edges
    g.strokeStyle = 'rgba(185, 155, 93, 0.65)';
    g.lineWidth = 2;
    for (let u = 0; u < pack.graph.adjacency.length; u += 1) {
      const a = pack.graph.nodes[u];
      if (!a) continue;
      for (const v of pack.graph.adjacency[u] ?? []) {
        if (v <= u) continue;
        const b = pack.graph.nodes[v];
        if (!b) continue;
        g.beginPath();
        g.moveTo(a.x ?? 0, a.y ?? 0);
        g.lineTo(b.x ?? 0, b.y ?? 0);
        g.stroke();
      }
    }

    // Draw nodes
    for (const node of pack.graph.nodes) {
      const reg = pack.regions[node.id];
      const owner = reg?.owner ?? node.owner ?? pack.neutralOwnerId;
      const selected = node.id === strategicUi.selectedRegionIdx;
      const x = node.x ?? 0;
      const y = node.y ?? 0;

      g.beginPath();
      g.arc(x, y, selected ? 16 : 12, 0, Math.PI * 2);
      g.fillStyle = ownerColor(pack, owner);
      g.fill();
      g.lineWidth = selected ? 3 : 1.5;
      g.strokeStyle = selected ? '#fde047' : '#e2e8f0';
      g.stroke();

      g.fillStyle = '#f8fafc';
      g.font = '12px sans-serif';
      g.textAlign = 'center';
      g.fillText(`${node.id}:${node.name}`, x, y + 28);
    }
  };

  let draggingIdx: number | null = null;
  const toCanvasCoords = (ev: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  canvas.addEventListener('mousedown', (ev) => {
    const pt = toCanvasCoords(ev);
    const hit = pack.graph.nodes.find((n) => Math.hypot((n.x ?? 0) - pt.x, (n.y ?? 0) - pt.y) <= 18);
    if (hit) {
      strategicUi.selectedRegionIdx = hit.id;
      draggingIdx = hit.id;
      paintCanvas();
    }
  });
  canvas.addEventListener('mousemove', (ev) => {
    if (draggingIdx === null) return;
    const pt = toCanvasCoords(ev);
    const node = pack.graph.nodes[draggingIdx];
    if (node) {
      node.x = Math.round(Math.max(24, Math.min(canvas.width - 24, pt.x)));
      node.y = Math.round(Math.max(24, Math.min(canvas.height - 34, pt.y)));
      paintCanvas();
    }
  });
  const endDrag = () => {
    if (draggingIdx !== null) {
      draggingIdx = null;
      commit();
      rerender();
    }
  };
  canvas.addEventListener('mouseup', endDrag);
  canvas.addEventListener('mouseleave', endDrag);

  paintCanvas();

  const curNode = pack.graph.nodes[strategicUi.selectedRegionIdx];
  const curNeighbors = new Set(pack.graph.adjacency[strategicUi.selectedRegionIdx] ?? []);
  let connectTargetId = pack.graph.nodes.find((n) => n.id !== strategicUi.selectedRegionIdx)?.id ?? 0;

  container.append(
    h(
      'div',
      { className: 'card' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } },
        h('div', { className: 'card-title', style: { margin: '0' } }, '星圖／州郡拓撲畫布（點擊選取、拖曳調整座標）'),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                const nextId = pack.graph.nodes.length;
                const x = 100 + ((nextId * 95) % 520);
                const y = 80 + ((nextId * 65) % 260);
                pack.graph.nodes.push({ id: nextId, name: `新領地 ${nextId}`, owner: pack.neutralOwnerId, x, y });
                pack.graph.adjacency.push([]);
                pack.regions.push({
                  index: nextId,
                  name: `新領地 ${nextId}`,
                  owner: pack.neutralOwnerId,
                  economy: 20000,
                  growthPerMille: 52,
                  taxPerMille: 30,
                  unrest: 20,
                  defence: 10000,
                  morale: 80,
                });
                strategicUi.selectedRegionIdx = nextId;
                commit(`已新增領地 ${nextId}`);
                rerender();
              },
            },
            '＋ 新增領地節點',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                const starter = createStarterStrategicPack({ genre: 'logh_dual', domain: pack.domain, tacticalMode: 'turn_based_fleet' });
                Object.assign(pack, starter);
                strategicUi.selectedRegionIdx = 0;
                commit('已重設為銀英雙勢力範本');
                rerender();
              },
            },
            '套用銀英範本',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                const starter = createStarterStrategicPack({ genre: 'three_kingdoms', domain: 'land', tacticalMode: 'realtime' });
                Object.assign(pack, starter);
                strategicUi.selectedRegionIdx = 0;
                commit('已重設為三國三勢力範本');
                rerender();
              },
            },
            '套用三國範本',
          ),
        ),
      ),
      canvas,
      curNode
        ? h(
            'div',
            { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' } },
            h('strong', null, `已選節點 #${curNode.id}（${curNode.name}）`),
            h('span', { className: 'studio-muted' }, `鄰接：[${Array.from(curNeighbors).join(', ')}]`),
            h(
              'select',
              {
                className: 'select',
                style: { width: 'auto' },
                onChange: (e: Event) => (connectTargetId = Number((e.target as HTMLSelectElement).value)),
              },
              ...pack.graph.nodes
                .filter((n) => n.id !== strategicUi.selectedRegionIdx)
                .map((n) => h('option', { value: String(n.id) }, `${n.id}: ${n.name}`)),
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  if (connectTargetId === strategicUi.selectedRegionIdx) return;
                  const a = pack.graph.adjacency[strategicUi.selectedRegionIdx] ?? [];
                  const b = pack.graph.adjacency[connectTargetId] ?? [];
                  if (a.includes(connectTargetId)) {
                    pack.graph.adjacency[strategicUi.selectedRegionIdx] = a.filter((x) => x !== connectTargetId);
                    pack.graph.adjacency[connectTargetId] = b.filter((x) => x !== strategicUi.selectedRegionIdx);
                    commit(`已中斷航道 ${strategicUi.selectedRegionIdx} ↔ ${connectTargetId}`);
                  } else {
                    a.push(connectTargetId);
                    b.push(strategicUi.selectedRegionIdx);
                    pack.graph.adjacency[strategicUi.selectedRegionIdx] = a;
                    pack.graph.adjacency[connectTargetId] = b;
                    commit(`已建立航道 ${strategicUi.selectedRegionIdx} ↔ ${connectTargetId}`);
                  }
                  rerender();
                },
              },
              '切換航道／官道連線',
            ),
          )
        : null,
    ),
  );
}
