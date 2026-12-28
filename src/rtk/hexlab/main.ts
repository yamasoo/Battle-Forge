import { type Hex, hexCorners, hexKey, hexToPixel, parseHexKey, pixelToHex, threatRange } from '@battle-forge/hexgrid';
import {
  DUEL_COMMANDS,
  DUEL_COMMAND_NAMES,
  type DuelCommand,
  DuelSession,
  type FieldBattle,
  type FieldUnit,
  attackTargets,
  canDuel,
  createFieldBattle,
  duelSeed,
  forecast,
  gateTargets,
  isActive,
  moveOptions,
  occupantFor,
  runAiPhase,
  tacticOptions,
  unitTypeOf,
} from '@battle-forge/rtk-rules';
import type { Command } from '@battle-forge/turnkit';
import { LAB_DATA, LAB_SCENARIOS } from './scenarios.ts';

const SIZE = 26;
const PAD = 30;
const FILL: Record<string, string> = {
  plain: '#d9d2a6',
  grass: '#b8cf8a',
  forest: '#6f9a5b',
  mountain: '#9a8a74',
  river: '#6fa3c9',
  village: '#d6a77a',
  wall: '#55565c',
  gate: '#8a5a32',
  town: '#cfc6b0',
  castle: '#e3c66b',
};
const WEATHER = { sunny: '晴', cloudy: '陰', rain: '雨' } as const;
const WIND = ['東', '東北', '西北', '西', '西南', '東南'];
const REASON: Record<string, string> = {
  rout: '全軍潰散',
  castle: '攻下本城',
  timeout: '超過 30 天',
  commander_captured: '總大將被擒',
  commander_fled: '總大將敗逃',
  commander_retreated: '總大將撤退',
};

type Mode = { kind: 'attack' } | { kind: 'tactic'; tactic: string } | { kind: 'duel' } | { kind: 'gate' };

let scenarioIndex = 0;
let battle: FieldBattle = createFieldBattle(LAB_SCENARIOS[0], LAB_DATA);
let selected: string | null = null;
let mode: Mode = { kind: 'attack' };
let hover: Hex | null = null;
let showDanger = false;
let busy = false;

const canvas = document.querySelector<HTMLCanvasElement>('#map')!;
const g = canvas.getContext('2d')!;
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const info = $<HTMLDivElement>('#info');
const actions = $<HTMLDivElement>('#actions');
const log = $<HTMLUListElement>('#log');
const status = $<HTMLDivElement>('#status');
const hud = $<HTMLDivElement>('#hud');
const picker = $<HTMLSelectElement>('#scenario');
const duelBox = $<HTMLDivElement>('#duel');

let origin = { x: 0, y: 0 };
function layout() {
  const all = battle.ctx.grid.allHexes().map((h) => hexToPixel(h, SIZE));
  const minX = Math.min(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxX = Math.max(...all.map((p) => p.x));
  const maxY = Math.max(...all.map((p) => p.y));
  canvas.width = Math.ceil(maxX - minX + SIZE * 2 + PAD * 2);
  canvas.height = Math.ceil(maxY - minY + SIZE * 2 + PAD * 2);
  origin = { x: PAD + SIZE - minX, y: PAD + SIZE - minY };
}

const engine = () => battle.engine;
const state = () => battle.engine.state;
const ctx = () => battle.ctx;
const toScreen = (h: Hex) => {
  const p = hexToPixel(h, SIZE);
  return { x: p.x + origin.x, y: p.y + origin.y };
};
const fromScreen = (x: number, y: number) => pixelToHex(x - origin.x, y - origin.y, SIZE);

function hexPath(h: Hex, inset = 0) {
  const c = hexToPixel(h, SIZE);
  g.beginPath();
  hexCorners(h, SIZE - inset).forEach((p, i) => {
    // hexCorners is centred on the hex at that size; re-centre on the SIZE layout.
    const inner = hexToPixel(h, SIZE - inset);
    const x = p.x - inner.x + c.x + origin.x;
    const y = p.y - inner.y + c.y + origin.y;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  });
  g.closePath();
}

function fillHex(h: Hex, color: string) {
  hexPath(h);
  g.fillStyle = color;
  g.fill();
}

function selectedUnit(): FieldUnit | undefined {
  return selected ? engine().unit(selected) : undefined;
}

function canControl(u: FieldUnit | undefined): u is FieldUnit {
  return !!u && isActive(u) && u.side === 'player' && !u.acted && engine().activeSide === 'player' && !state().outcome;
}

/** Hexes the current mode can target, for highlighting and clicks. */
function modeTargets(u: FieldUnit): Set<string> {
  const s = state();
  switch (mode.kind) {
    case 'attack':
      return u.morale < ctx().cfg.moraleFloor ? new Set() : new Set(attackTargets(ctx(), s, u).map((t) => t.pos));
    case 'gate':
      return new Set(gateTargets(ctx(), s, u));
    case 'duel':
      return new Set(s.units.filter((t) => canDuel(s, u, t)).map((t) => t.pos));
    case 'tactic': {
      const id = mode.tactic;
      return new Set(tacticOptions(ctx(), s, u).find((o) => o.tactic.id === id)?.targets ?? []);
    }
  }
}

function drawText(text: string, x: number, y: number, color: string, font: string) {
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y);
}

function draw() {
  const s = state();
  const grid = battle.ctx.grid;
  g.clearRect(0, 0, canvas.width, canvas.height);
  for (const h of grid.allHexes()) {
    const id = grid.terrainIdAt(h) ?? 'plain';
    const k = hexKey(h);
    const broken = id === 'gate' && (s.extra.gates[k] ?? 0) <= 0;
    hexPath(h);
    g.fillStyle = broken ? '#b9a27f' : FILL[id];
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = 1;
    g.stroke();
    if (id === 'castle') {
      hexPath(h, 5);
      g.strokeStyle = '#7a5a10';
      g.lineWidth = 2;
      g.stroke();
    }
  }
  for (const [side, keys] of Object.entries(s.extra.retreatHexes)) {
    for (const k of keys) {
      hexPath(parseHexKey(k), 4);
      g.setLineDash([4, 3]);
      g.strokeStyle = side === 'player' ? '#2f5fb3' : '#b33a2f';
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
    }
  }
  for (const k of Object.keys(s.extra.fires)) {
    fillHex(parseHexKey(k), 'rgba(255,110,20,0.55)');
  }
  if (showDanger) {
    const foes = s.units.filter((u) => isActive(u) && u.side !== 'player');
    const zone = threatRange(
      grid,
      foes.map((u) => {
        const t = unitTypeOf(ctx(), u);
        return { pos: parseHexKey(u.pos), move: t.move, moveType: t.moveType, minRange: t.minRange, maxRange: t.maxRange, unit: u };
      }),
      (t) => occupantFor(s, t.unit.side, t.unit.id),
    );
    for (const k of zone) {
      hexPath(parseHexKey(k), 3);
      g.strokeStyle = 'rgba(200,30,60,0.75)';
      g.lineWidth = 2;
      g.stroke();
    }
  }

  const u = selectedUnit();
  if (canControl(u)) {
    if (s.pendingMove?.unitId !== u.id) for (const h of moveOptions(ctx(), s, u).destinations) fillHex(h, 'rgba(40,90,220,0.30)');
    const color = mode.kind === 'tactic' ? 'rgba(150,60,200,0.45)' : mode.kind === 'duel' ? 'rgba(255,200,40,0.55)' : 'rgba(220,40,40,0.45)';
    for (const k of modeTargets(u)) fillHex(parseHexKey(k), color);
  }
  if (hover && grid.inBounds(hover)) {
    hexPath(hover);
    g.strokeStyle = '#fff';
    g.lineWidth = 2.5;
    g.stroke();
  }
  // Labels on top of overlays.
  for (const [k, hp] of Object.entries(s.extra.gates)) {
    const p = toScreen(parseHexKey(k));
    drawText(hp > 0 ? `門${hp}` : '門破', p.x, p.y, '#fff', 'bold 11px sans-serif');
  }
  for (const k of Object.keys(s.extra.fires)) {
    const p = toScreen(parseHexKey(k));
    drawText('火', p.x, p.y - SIZE * 0.5, '#fff3c4', 'bold 12px sans-serif');
  }
  for (const unit of s.units) {
    if (!isActive(unit)) continue;
    const p = toScreen(parseHexKey(unit.pos));
    g.beginPath();
    g.arc(p.x, p.y, SIZE * 0.62, 0, Math.PI * 2);
    const base = unit.side === 'player' ? '#2f5fb3' : '#b33a2f';
    g.fillStyle = unit.acted && unit.side === engine().activeSide ? '#7a7a7a' : base;
    g.fill();
    g.lineWidth = unit.id === selected ? 3 : unit.commander ? 2.5 : 1.5;
    g.strokeStyle = unit.id === selected ? '#ffd24a' : unit.commander ? '#f3e2a0' : '#1b1b1b';
    g.stroke();
    drawText(unit.glyph, p.x, p.y - 1, '#fff', 'bold 15px "Noto Sans TC", "Microsoft JhengHei", sans-serif');
    if (unit.confused > 0) drawText('亂', p.x + SIZE * 0.55, p.y - SIZE * 0.55, '#ffd24a', 'bold 11px sans-serif');
    const w = SIZE * 1.2;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(p.x - w / 2, p.y + SIZE * 0.55, w, 4);
    g.fillStyle = '#7fe07f';
    g.fillRect(p.x - w / 2, p.y + SIZE * 0.55, (w * unit.troops) / unit.maxTroops, 4);
  }
  g.textBaseline = 'alphabetic';
  renderPanels();
}

function unitCard(x: FieldUnit) {
  const t = unitTypeOf(ctx(), x);
  return `<div class="unit"><b>${x.name}</b>（${t.name}${x.commander ? '・總大將' : ''}）
    <div>兵力 ${x.troops} / ${x.maxTroops}　士氣 ${x.morale}　策略 ${x.sp}</div>
    <div>統 ${x.stats.lead}　武 ${x.stats.war}　智 ${x.stats.int}</div>
    <div>移動 ${t.move}　射程 ${t.minRange === t.maxRange ? t.maxRange : `${t.minRange}～${t.maxRange}`}${x.confused ? '　<span class="warn">混亂中</span>' : ''}</div></div>`;
}

function renderPanels() {
  const s = state();
  const x = s.extra;
  status.textContent = s.outcome
    ? `${s.outcome.winner === 'player' ? '勝利' : '敗北'}：${REASON[s.outcome.reason] ?? s.outcome.reason}`
    : `${engine().activeSide === 'player' ? '我軍' : '敵軍'}行動中`;
  hud.textContent = `第 ${x.day} 天 / ${battle.ctx.cfg.maxDays}　${WEATHER[x.weather]}　風向 ${WIND[x.wind]}　兵糧 我 ${x.supplies.player ?? 0}・敵 ${x.supplies.enemy ?? 0}`;

  const u = selectedUnit();
  const grid = battle.ctx.grid;
  const t = hover && grid.inBounds(hover) ? grid.terrainAt(hover) : undefined;
  const hk = hover ? hexKey(hover) : '';
  const hoverUnit = hover ? s.units.find((o) => isActive(o) && o.pos === hk) : undefined;
  let fc = '';
  if (canControl(u) && hoverUnit && hoverUnit.side !== u.side && mode.kind === 'attack' && modeTargets(u).has(hoverUnit.pos)) {
    const f = forecast(ctx(), s, u, hoverUnit);
    fc = `<div class="forecast">攻擊：命中 ${f.hit}%・損兵約 ${f.damage}・會心 ${f.crit}%<br>${
      f.counter ? `反擊：命中 ${f.counter.hit}%・損兵約 ${f.counter.damage}` : '對方無法反擊'
    }</div>`;
  }
  const show = hoverUnit ?? u;
  const capt = x.captured.map((id) => s.units.find((o) => o.officerId === id)?.name ?? id);
  info.innerHTML = `<div class="terrain">${t ? `${t.name}　防禦 +${Math.round((t.defenseBonus ?? 0) * 100)}%${x.fires[hk] ? '　燃燒中' : ''}` : '&nbsp;'}</div>
    ${show ? unitCard(show) : '<div class="muted">點選我軍部隊</div>'}${fc}
    ${s.outcome && capt.length ? `<div class="warn">俘虜：${capt.join('、')}</div>` : ''}`;

  if (canControl(u)) {
    const opts = tacticOptions(ctx(), s, u);
    const lowMorale = u.morale < ctx().cfg.moraleFloor;
    const duelable = !lowMorale && s.units.some((o) => canDuel(s, u, o));
    const gates = gateTargets(ctx(), s, u).length > 0;
    const retreat = (x.retreatHexes[u.side] ?? []).includes(u.pos);
    const btn = (id: string, label: string, on: boolean, active = false) =>
      `<button data-act="${id}" ${on ? '' : 'disabled'} class="${active ? 'on' : ''}">${label}</button>`;
    actions.innerHTML = [
      btn('attack', '攻擊', !lowMorale, mode.kind === 'attack'),
      ...opts.map((o) => btn(`tactic:${o.tactic.id}`, `${o.tactic.name}（${o.tactic.cost}）`, !lowMorale, mode.kind === 'tactic' && mode.tactic === o.tactic.id)),
      btn('duel', '一騎討', duelable, mode.kind === 'duel'),
      btn('gate', '攻城門', gates, mode.kind === 'gate'),
      btn('retreat', '撤退', retreat),
      btn('wait', '待機 W', true),
      btn('undo', '撤回 Esc', s.pendingMove?.unitId === u.id),
    ].join('');
  } else actions.innerHTML = '<span class="muted">選取部隊後在這裡選行動</span>';

  log.innerHTML = x.messages
    .slice(-40)
    .map((m) => `<li>${m}</li>`)
    .join('');
  log.scrollTop = log.scrollHeight;
}

function act(cmd: Command) {
  const r = engine().dispatch(cmd);
  if (r.ok && cmd.kind !== 'move' && cmd.kind !== 'undoMove') {
    selected = null;
    mode = { kind: 'attack' };
  }
  draw();
  return r.ok;
}

function clickHex(h: Hex) {
  if (busy) return;
  const s = state();
  const k = hexKey(h);
  const clicked = s.units.find((o) => isActive(o) && o.pos === k);
  const u = selectedUnit();
  if (canControl(u)) {
    if (modeTargets(u).has(k)) {
      if (mode.kind === 'attack' && clicked) return void act({ kind: 'act', unitId: u.id, action: 'attack', target: clicked.id });
      if (mode.kind === 'gate') return void act({ kind: 'act', unitId: u.id, action: 'gate', target: k });
      if (mode.kind === 'tactic') return void act({ kind: 'act', unitId: u.id, action: 'tactic', target: k, data: { tactic: mode.tactic } });
      if (mode.kind === 'duel' && clicked) return openDuel(u, clicked);
    }
    const moved = s.pendingMove?.unitId === u.id;
    if (!moved && !clicked && engine().dispatch({ kind: 'move', unitId: u.id, to: k }).ok) {
      mode = { kind: 'attack' };
      return draw();
    }
  }
  if (clicked && canControl(clicked) && (!s.pendingMove || s.pendingMove.unitId === clicked.id)) {
    selected = clicked.id;
    mode = { kind: 'attack' };
  }
  draw();
}

function undoOrCancel() {
  const u = selectedUnit();
  if (mode.kind !== 'attack') mode = { kind: 'attack' };
  else if (u && state().pendingMove?.unitId === u.id) engine().dispatch({ kind: 'undoMove', unitId: u.id });
  else if (!state().pendingMove) selected = null;
  draw();
}

function waitSelected() {
  const u = selectedUnit();
  if (canControl(u)) act({ kind: 'wait', unitId: u.id });
}

function enemyTurns() {
  if (state().outcome || engine().activeSide === 'player') return;
  busy = true;
  setTimeout(() => {
    runAiPhase(ctx(), engine());
    busy = false;
    draw();
    enemyTurns();
  }, 300);
}

function endTurn() {
  if (busy || state().outcome || engine().activeSide !== 'player') return;
  selected = null;
  mode = { kind: 'attack' };
  engine().dispatch({ kind: 'endPhase' });
  draw();
  enemyTurns();
}

// ---- Duel window: plays the same duel the engine will resolve (same seed) ----
function openDuel(a: FieldUnit, b: FieldUnit) {
  const session = new DuelSession(duelSeed(state()), { id: a.id, name: a.name, war: a.stats.war }, { id: b.id, name: b.name, war: b.stats.war });
  const commands: DuelCommand[] = [];
  const finish = () => {
    duelBox.hidden = true;
    act({ kind: 'act', unitId: a.id, action: 'duel', target: b.id, data: { commands } });
  };
  const render = () => {
    const bar = (hp: number, max: number) => `<div class="bar"><span style="width:${(100 * hp) / max}%"></span></div>`;
    const r = session.result;
    duelBox.innerHTML = `<div class="duel-card">
      <h2>一騎討</h2>
      <div class="duelists">
        <div><b>${a.name}</b>（武 ${a.stats.war}）${bar(session.hpA, session.maxA)}${session.hpA} / ${session.maxA}</div>
        <div><b>${b.name}</b>（武 ${b.stats.war}）${bar(session.hpB, session.maxB)}${session.hpB} / ${session.maxB}</div>
      </div>
      <ol class="rounds">${session.rounds.map((x) => `<li>${x.text}</li>`).join('')}</ol>
      ${
        !session.accepted
          ? `<p>${b.name}拒絕應戰，士氣下降。</p><button id="duel-close">返回戰場</button>`
          : r
            ? `<p>${r.winner ? `${r.winner === 'a' ? a.name : b.name}獲勝` : '不分勝負'}</p><button id="duel-close">返回戰場</button>`
            : `<div class="cmds">${DUEL_COMMANDS.map((c) => `<button data-cmd="${c}">${DUEL_COMMAND_NAMES[c]}</button>`).join('')}</div>
               <p class="muted">防守擋全力一擊，虛招破防守，攻擊與全力一擊克虛招。最多 10 回合。</p>`
      }</div>`;
    duelBox.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((el) =>
      el.addEventListener('click', () => {
        const c = el.dataset.cmd as DuelCommand;
        commands.push(c);
        session.step(c);
        render();
      }),
    );
    duelBox.querySelector('#duel-close')?.addEventListener('click', finish);
  };
  duelBox.hidden = false;
  render();
}

// ---- Wiring ----
function pointer(e: MouseEvent) {
  const r = canvas.getBoundingClientRect();
  return fromScreen(((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height);
}
canvas.addEventListener('mousemove', (e) => {
  hover = pointer(e);
  draw();
});
canvas.addEventListener('mouseleave', () => {
  hover = null;
  draw();
});
canvas.addEventListener('click', (e) => clickHex(pointer(e)));
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  undoOrCancel();
});
actions.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
  const u = selectedUnit();
  if (!el || el.disabled || !canControl(u)) return;
  const a = el.dataset.act!;
  if (a === 'wait') return waitSelected();
  if (a === 'undo') return undoOrCancel();
  if (a === 'retreat') return void act({ kind: 'act', unitId: u.id, action: 'retreat' });
  if (a.startsWith('tactic:')) mode = { kind: 'tactic', tactic: a.slice(7) };
  else mode = { kind: a as 'attack' | 'duel' | 'gate' };
  draw();
});
window.addEventListener('keydown', (e) => {
  if (!duelBox.hidden) return;
  if (e.key === 'Escape') undoOrCancel();
  else if (e.key === 'w' || e.key === 'W') waitSelected();
  else if (e.key === 'e' || e.key === 'E') endTurn();
  else if (e.key === 'd' || e.key === 'D') {
    showDanger = !showDanger;
    draw();
  }
});
$('#btn-end').addEventListener('click', endTurn);
$('#btn-danger').addEventListener('click', () => {
  showDanger = !showDanger;
  draw();
});
function restart() {
  duelBox.hidden = true;
  battle = createFieldBattle(LAB_SCENARIOS[scenarioIndex], LAB_DATA);
  selected = null;
  mode = { kind: 'attack' };
  busy = false;
  layout();
  draw();
}
$('#btn-restart').addEventListener('click', restart);
picker.innerHTML = LAB_SCENARIOS.map((sc, i) => `<option value="${i}">${sc.name}</option>`).join('');
picker.addEventListener('change', () => {
  scenarioIndex = Number(picker.value);
  restart();
});

layout();
draw();

// Dev-only handle for browser tests; stripped from production builds.
if (import.meta.env.DEV) {
  (window as unknown as { __hexlab: unknown }).__hexlab = {
    get battle() {
      return battle;
    },
    openDuel,
    draw,
  };
}
