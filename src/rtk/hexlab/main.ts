import { type Hex, hexCorners, hexKey, hexToPixel, parseHexKey, pixelToHex } from '@battle-forge/hexgrid';
import { type LabUnit, createLabEngine, dangerZone, destinationsFor, previewDamage, runEnemyPhase, targetsFrom } from './model.ts';

const SIZE = 26;
const PAD = 30;
const TERRAIN_FILL: Record<string, string> = {
  plain: '#d9d2a6',
  grass: '#b8cf8a',
  forest: '#6f9a5b',
  mountain: '#9a8a74',
  river: '#6fa3c9',
  village: '#d6a77a',
};

let { grid, engine } = createLabEngine();
let selected: string | null = null;
let hover: Hex | null = null;
let showDanger = false;

const canvas = document.querySelector<HTMLCanvasElement>('#map')!;
const ctx = canvas.getContext('2d')!;
const info = document.querySelector<HTMLDivElement>('#info')!;
const log = document.querySelector<HTMLUListElement>('#log')!;
const status = document.querySelector<HTMLDivElement>('#status')!;

const origin = (() => {
  const all = grid.allHexes().map((h) => hexToPixel(h, SIZE));
  const minX = Math.min(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxX = Math.max(...all.map((p) => p.x));
  const maxY = Math.max(...all.map((p) => p.y));
  canvas.width = Math.ceil(maxX - minX + SIZE * 2 + PAD * 2);
  canvas.height = Math.ceil(maxY - minY + SIZE * 2 + PAD * 2);
  return { x: PAD + SIZE - minX, y: PAD + SIZE - minY };
})();

function toScreen(h: Hex) {
  const p = hexToPixel(h, SIZE);
  return { x: p.x + origin.x, y: p.y + origin.y };
}

function fromScreen(x: number, y: number): Hex {
  return pixelToHex(x - origin.x, y - origin.y, SIZE);
}

function pathHex(h: Hex) {
  const corners = hexCorners(h, SIZE).map((c) => ({ x: c.x + origin.x, y: c.y + origin.y }));
  ctx.beginPath();
  corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
  ctx.closePath();
}

function selectedUnit(): LabUnit | undefined {
  return selected ? engine.unit(selected) : undefined;
}

function draw(): void {
  const s = engine.state;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const h of grid.allHexes()) {
    pathHex(h);
    ctx.fillStyle = TERRAIN_FILL[grid.terrainIdAt(h) ?? 'plain'];
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (showDanger) {
    for (const k of dangerZone(grid, s, 'player')) {
      pathHex(parseHexKey(k));
      ctx.fillStyle = 'rgba(200,40,40,0.18)';
      ctx.fill();
    }
  }

  const u = selectedUnit();
  if (u && !u.acted) {
    const moved = s.pendingMove?.unitId === u.id;
    if (!moved) {
      for (const h of destinationsFor(grid, s, u).destinations) {
        pathHex(h);
        ctx.fillStyle = 'rgba(40,90,220,0.32)';
        ctx.fill();
      }
    }
    for (const t of targetsFrom(grid, s, u, parseHexKey(u.pos))) {
      pathHex(parseHexKey(t.pos));
      ctx.fillStyle = 'rgba(220,40,40,0.45)';
      ctx.fill();
    }
  }

  if (hover && grid.inBounds(hover)) {
    pathHex(hover);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  for (const unit of s.units) {
    if (!unit.alive) continue;
    const p = toScreen(parseHexKey(unit.pos));
    ctx.beginPath();
    ctx.arc(p.x, p.y, SIZE * 0.62, 0, Math.PI * 2);
    const base = unit.side === 'player' ? '#2f5fb3' : '#b33a2f';
    ctx.fillStyle = unit.acted && unit.side === engine.activeSide ? '#7a7a7a' : base;
    ctx.fill();
    ctx.lineWidth = unit.id === selected ? 3 : 1.5;
    ctx.strokeStyle = unit.id === selected ? '#ffd24a' : '#1b1b1b';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(unit.glyph, p.x, p.y - 1);
    // Troop bar
    const w = SIZE * 1.2;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(p.x - w / 2, p.y + SIZE * 0.55, w, 4);
    ctx.fillStyle = '#7fe07f';
    ctx.fillRect(p.x - w / 2, p.y + SIZE * 0.55, (w * unit.troops) / unit.maxTroops, 4);
  }
  renderPanel();
}

function renderPanel(): void {
  const s = engine.state;
  const side = engine.activeSide === 'player' ? '我軍' : '黃巾軍';
  status.textContent = s.outcome
    ? s.outcome.winner === 'player'
      ? `勝利（第 ${s.turn} 天）`
      : `敗北（${s.outcome.reason === 'timeout' ? '超過 30 天' : '劉備敗逃'}）`
    : `第 ${s.turn} 天・${side}行動中`;

  const u = selectedUnit();
  const t = hover && grid.inBounds(hover) ? grid.terrainAt(hover) : undefined;
  const terrainLine = t ? `${t.name}　防禦 +${Math.round((t.defenseBonus ?? 0) * 100)}%` : '';
  const hoverUnit = hover ? s.units.find((x) => x.alive && x.pos === hexKey(hover!)) : undefined;
  let forecast = '';
  if (u && hoverUnit && hoverUnit.side !== u.side && targetsFrom(grid, s, u, parseHexKey(u.pos)).includes(hoverUnit)) {
    const p = previewDamage(grid, u, hoverUnit);
    forecast = `<div class="forecast">預測：命中 ${p.hit}%・損兵約 ${p.damage}</div>`;
  }
  const show = hoverUnit ?? u;
  info.innerHTML = `
    <div class="terrain">${terrainLine}</div>
    ${
      show
        ? `<div class="unit"><b>${show.name}</b>（${{ cavalry: '騎兵', foot: '步兵', archer: '弓兵' }[show.unitType]}）
           <div>兵力 ${show.troops} / ${show.maxTroops}　武力 ${show.might}</div>
           <div>移動 ${show.move}　射程 ${show.minRange === show.maxRange ? show.maxRange : `${show.minRange}～${show.maxRange}`}</div></div>`
        : '<div class="unit muted">點選我軍部隊</div>'
    }
    ${forecast}`;
  log.innerHTML = s.extra.messages
    .slice(-12)
    .map((m) => `<li>${m}</li>`)
    .join('');
}

function clickHex(h: Hex): void {
  const s = engine.state;
  if (s.outcome || engine.activeSide !== 'player') return;
  const k = hexKey(h);
  const clicked = s.units.find((x) => x.alive && x.pos === k);
  const u = selectedUnit();

  if (u && !u.acted) {
    if (clicked && clicked.side !== u.side) {
      if (engine.dispatch({ kind: 'act', unitId: u.id, action: 'attack', target: clicked.id }).ok) selected = null;
      return draw();
    }
    const moved = s.pendingMove?.unitId === u.id;
    if (!moved && (!clicked || clicked.id === u.id) && engine.dispatch({ kind: 'move', unitId: u.id, to: k }).ok) return draw();
  }
  if (clicked && clicked.side === 'player' && !clicked.acted && (!s.pendingMove || s.pendingMove.unitId === clicked.id)) {
    selected = clicked.id;
  }
  draw();
}

function undoOrCancel(): void {
  const u = selectedUnit();
  if (u && engine.state.pendingMove?.unitId === u.id) engine.dispatch({ kind: 'undoMove', unitId: u.id });
  else if (!engine.state.pendingMove) selected = null;
  draw();
}

function waitSelected(): void {
  const u = selectedUnit();
  if (u && engine.dispatch({ kind: 'wait', unitId: u.id }).ok) selected = null;
  draw();
}

function endTurn(): void {
  if (engine.state.outcome || engine.activeSide !== 'player') return;
  selected = null;
  engine.dispatch({ kind: 'endPhase' });
  draw();
  const next: string = engine.activeSide;
  if (!engine.state.outcome && next === 'enemy') {
    setTimeout(() => {
      runEnemyPhase(grid, engine);
      draw();
    }, 250);
  }
}

function restart(): void {
  ({ grid, engine } = createLabEngine());
  selected = null;
  draw();
}

canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  hover = fromScreen(((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height);
  draw();
});
canvas.addEventListener('mouseleave', () => {
  hover = null;
  draw();
});
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  clickHex(fromScreen(((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height));
});
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  undoOrCancel();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') undoOrCancel();
  else if (e.key === 'w' || e.key === 'W') waitSelected();
  else if (e.key === 'e' || e.key === 'E') endTurn();
  else if (e.key === 'd' || e.key === 'D') {
    showDanger = !showDanger;
    draw();
  }
});
document.querySelector('#btn-wait')!.addEventListener('click', waitSelected);
document.querySelector('#btn-undo')!.addEventListener('click', undoOrCancel);
document.querySelector('#btn-end')!.addEventListener('click', endTurn);
document.querySelector('#btn-danger')!.addEventListener('click', () => {
  showDanger = !showDanger;
  draw();
});
document.querySelector('#btn-restart')!.addEventListener('click', restart);

draw();
