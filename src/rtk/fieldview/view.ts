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
import { bgUrl, FIRE_OVERLAY_URL, loadedImage, playTacticalSfx, portraitUrl, sfxForAction, terrainHexUrl, unitSpriteUrl } from '../../shared/assets.ts';

/**
 * The hex field-battle screen (map, unit panel, actions, log, duel window),
 * usable on its own page (Hex Lab) or inside the campaign as a battle overlay.
 * One side is played by hand; every other side is played by the computer.
 */
export interface FieldViewOptions {
  battle: FieldBattle;
  /** The side the player controls. */
  human: string;
  /** Display names per side, e.g. { attacker: '曹操軍' }. */
  sideNames?: Record<string, string>;
  /** Extra buttons in the control card (label + handler). */
  extraButtons?: { id: string; label: string; onClick: () => void }[];
  /** Called once when the battle is decided. */
  onOutcome?: (b: FieldBattle) => void;
  /** Called whenever the status line changes (for a page header). */
  onStatus?: (status: string, hud: string) => void;
  /** Hide the built-in status/hud line (the page shows it itself). */
  hideStatus?: boolean;
}

export interface FieldView {
  readonly battle: FieldBattle;
  draw(): void;
  openDuel(a: FieldUnit, b: FieldUnit): void;
  destroy(): void;
}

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
export const OUTCOME_REASON: Record<string, string> = {
  rout: '全軍潰散',
  castle: '攻下本城',
  timeout: '超過天數上限',
  commander_captured: '總大將被擒',
  commander_fled: '總大將敗逃',
  commander_retreated: '總大將撤退',
};

/** How fast computer phases play out; the choice is remembered per browser. */
export const SPEEDS = [
  { id: 'normal', name: '中', ms: 300 },
  { id: 'fast', name: '快', ms: 120 },
  { id: 'slow', name: '慢', ms: 700 },
  { id: 'instant', name: '略過', ms: 0 },
] as const;
const SPEED_KEY = 'bf.battle.speed';
export function readSpeed(): (typeof SPEEDS)[number] {
  let id = 'normal';
  try {
    id = localStorage.getItem(SPEED_KEY) ?? 'normal';
  } catch {
    /* storage blocked */
  }
  return SPEEDS.find((x) => x.id === id) ?? SPEEDS[0];
}
export function writeSpeed(id: string) {
  try {
    localStorage.setItem(SPEED_KEY, id);
  } catch {
    /* storage blocked */
  }
}
/** Turn helpers: wait automatically after a move with nothing left to do; end the turn once every unit has acted. */
export interface AutoTurn {
  wait: boolean;
  end: boolean;
}
const AUTO_KEY = 'bf.battle.auto';
export function readAuto(): AutoTurn {
  try {
    const v = JSON.parse(localStorage.getItem(AUTO_KEY) ?? '{}') as Partial<AutoTurn>;
    return { wait: v.wait !== false, end: v.end !== false };
  } catch {
    return { wait: true, end: true };
  }
}
export function writeAuto(a: AutoTurn) {
  try {
    localStorage.setItem(AUTO_KEY, JSON.stringify(a));
  } catch {
    /* storage blocked */
  }
}
/** Two checkboxes for the toolbar; `data-auto` is wait / end. */
export function autoToggles(a: AutoTurn): string {
  return `<label class="speed" title="移動後沒有可攻擊、計策、道具等目標時自動待機"><input type="checkbox" data-auto="wait" ${a.wait ? 'checked' : ''}/>自動待機</label>
    <label class="speed" title="我軍全部行動完自動結束回合"><input type="checkbox" data-auto="end" ${a.end ? 'checked' : ''}/>自動結束回合</label>`;
}
/** Hook the toggles up; `set` receives the new settings. */
export function bindAutoToggles(root: ParentNode, set: (a: AutoTurn) => void) {
  for (const el of root.querySelectorAll<HTMLInputElement>('input[data-auto]'))
    el.addEventListener('change', () => {
      const a = readAuto();
      a[el.dataset.auto as keyof AutoTurn] = el.checked;
      writeAuto(a);
      set(a);
    });
}

/** Units of `side` that can still act, in a stable order, for Tab cycling. */
export function nextReady<T extends { id: string; side: string; acted: boolean }>(units: T[], side: string, current: string | null, active: (u: T) => boolean): T | undefined {
  const ready = units.filter((u) => u.side === side && !u.acted && active(u)).sort((a, b) => a.id.localeCompare(b.id));
  if (!ready.length) return undefined;
  const i = ready.findIndex((u) => u.id === current);
  return ready[(i + 1) % ready.length];
}

const CSS = `
.fv label.speed { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: #c9c5b8; }
.fv label.speed select { background: #1e1f24; color: #e9e6dc; border: 1px solid #4a4d58; border-radius: 6px; padding: 3px 4px; font: inherit; }
.fv { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 16px; }
.fv .fv-status { width: 100%; display: flex; gap: 16px; flex-wrap: wrap; }
.fv .fv-status b { color: #ffd24a; }
.fv .fv-status span { color: #c9c5b8; font-size: 14px; }
.fv canvas { background: #2a2c33; border-radius: 8px; max-width: 100%; height: auto; cursor: pointer; }
.fv aside { width: 300px; display: flex; flex-direction: column; gap: 12px; }
.fv .card { background: #2a2c33; border-radius: 8px; padding: 12px; font-size: 14px; line-height: 1.6; }
.fv .muted { color: #9a978f; }
.fv .warn { color: #ffd24a; }
.fv .terrain { color: #c9c5b8; }
.fv .unit img.face { float: right; width: 64px; height: 64px; object-fit: cover; border-radius: 6px; margin-left: 8px; border: 1px solid #4a4d58; }
.fv .forecast { margin-top: 6px; color: #ff9c8a; font-weight: 600; }
.fv .buttons, .fv .fv-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.fv button { background: #3b3e48; color: #e9e6dc; border: 1px solid #4a4d58; border-radius: 6px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; }
.fv button:hover:not(:disabled) { background: #474a56; }
.fv button:disabled { opacity: 0.4; cursor: default; }
.fv button.on { border-color: #ffd24a; color: #ffd24a; }
.fv .fv-log { margin: 0; padding: 0; list-style: none; font-size: 13px; max-height: 240px; overflow: auto; }
.fv .fv-log li + li { border-top: 1px solid #33353d; }
.fv kbd { background: #3b3e48; border-radius: 4px; padding: 0 4px; font-size: 12px; }
.fv-duel { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; z-index: 30; }
.fv-duel[hidden] { display: none; }
.fv-duel .duel-card { background: linear-gradient(rgba(22,24,30,0.72), rgba(22,24,30,0.88)), #2a2c33; background-size: cover; background-position: center; color: #e9e6dc; border: 1px solid #6a5a38; border-radius: 10px; padding: 18px 22px; width: min(560px, 92vw); box-shadow: 0 16px 40px rgba(0,0,0,0.55); }
.fv-duel h2 { margin: 0 0 10px; font-size: 18px; color: #ffd24a; }
.fv-duel .duelists { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; font-size: 14px; }
.fv-duel .duelist { display: flex; gap: 10px; align-items: center; }
.fv-duel .duelist img.face { width: 56px; height: 56px; object-fit: cover; border-radius: 6px; border: 1px solid #6a5a38; flex-shrink: 0; }
.fv-duel .duelist > div { flex: 1; min-width: 0; }
.fv-duel .bar { height: 8px; background: #1b1b1b; border-radius: 4px; overflow: hidden; margin: 4px 0; }
.fv-duel .bar span { display: block; height: 100%; background: #e0a43c; }
.fv-duel .rounds { font-size: 13px; max-height: 180px; overflow: auto; padding-left: 22px; }
.fv-duel .cmds { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.fv-duel button { background: #3b3e48; color: #e9e6dc; border: 1px solid #4a4d58; border-radius: 6px; padding: 8px 14px; font: inherit; font-size: 15px; cursor: pointer; }
`;

function ensureStyles() {
  if (document.getElementById('fv-style')) return;
  const el = document.createElement('style');
  el.id = 'fv-style';
  el.textContent = CSS;
  document.head.append(el);
}

type Mode = { kind: 'attack' } | { kind: 'tactic'; tactic: string } | { kind: 'duel' } | { kind: 'gate' };

export function mountFieldView(root: HTMLElement, opts: FieldViewOptions): FieldView {
  ensureStyles();
  const { battle, human } = opts;
  const sideName = (side: string) => opts.sideNames?.[side] ?? (side === human ? '我軍' : '敵軍');
  root.innerHTML = `<div class="fv">
    ${opts.hideStatus ? '' : '<div class="fv-status"><b data-r="status"></b><span data-r="hud"></span></div>'}
    <canvas></canvas>
    <aside>
      <div class="card" data-r="info"></div>
      <div class="card fv-actions" data-r="actions"></div>
      <div class="card buttons">
        <button data-b="danger">危險範圍 <kbd>D</kbd></button>
        <button data-b="end">結束回合 <kbd>E</kbd></button>
        <label class="speed">敵方速度 <select data-b="speed">${SPEEDS.map((o) => `<option value="${o.id}">${o.name}</option>`).join('')}</select></label>
        ${autoToggles(readAuto())}
        ${(opts.extraButtons ?? []).map((b) => `<button data-x="${b.id}">${b.label}</button>`).join('')}
      </div>
      <div class="card muted">選取我軍 → 點藍色格移動 → 在上方選行動、點目標。紅色 = 可攻擊，紫色 = 計策目標，黃色 = 可一騎討。虛線格是撤退點。右鍵或 Esc 取消、撤回移動。<kbd>Tab</kbd> 下一支未行動部隊，按住 <kbd>Space</kbd> 加快敵方回合。</div>
      <div class="card"><ul class="fv-log" data-r="log"></ul></div>
    </aside>
  </div>`;
  const duelBox = document.createElement('div');
  duelBox.className = 'fv-duel';
  duelBox.hidden = true;
  document.body.append(duelBox);

  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const canvas = q<HTMLCanvasElement>('canvas');
  const g = canvas.getContext('2d')!;
  const info = q<HTMLDivElement>('[data-r="info"]');
  const actions = q<HTMLDivElement>('[data-r="actions"]');
  const logEl = q<HTMLUListElement>('[data-r="log"]');
  const statusEl = root.querySelector<HTMLElement>('[data-r="status"]');
  const hudEl = root.querySelector<HTMLElement>('[data-r="hud"]');

  let selected: string | null = null;
  let mode: Mode = { kind: 'attack' };
  let hover: Hex | null = null;
  let showDanger = false;
  let busy = false;
  let reported = false;
  let destroyed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const engine = () => battle.engine;
  const state = () => battle.engine.state;
  const ctx = () => battle.ctx;

  let origin = { x: 0, y: 0 };
  {
    const all = battle.ctx.grid.allHexes().map((h) => hexToPixel(h, SIZE));
    const minX = Math.min(...all.map((p) => p.x));
    const minY = Math.min(...all.map((p) => p.y));
    const maxX = Math.max(...all.map((p) => p.x));
    const maxY = Math.max(...all.map((p) => p.y));
    canvas.width = Math.ceil(maxX - minX + SIZE * 2 + PAD * 2);
    canvas.height = Math.ceil(maxY - minY + SIZE * 2 + PAD * 2);
    origin = { x: PAD + SIZE - minX, y: PAD + SIZE - minY };
  }
  const toScreen = (h: Hex) => {
    const p = hexToPixel(h, SIZE);
    return { x: p.x + origin.x, y: p.y + origin.y };
  };
  const fromScreen = (x: number, y: number) => pixelToHex(x - origin.x, y - origin.y, SIZE);

  function hexPath(h: Hex, inset = 0) {
    const c = hexToPixel(h, SIZE);
    g.beginPath();
    hexCorners(h, SIZE - inset).forEach((p, i) => {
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
  const selectedUnit = (): FieldUnit | undefined => (selected ? engine().unit(selected) : undefined);
  const canControl = (u: FieldUnit | undefined): u is FieldUnit =>
    !!u && isActive(u) && u.side === human && !u.acted && engine().activeSide === human && !state().outcome;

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
    if (destroyed) return;
    const s = state();
    const grid = battle.ctx.grid;
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const h of grid.allHexes()) {
      const id = grid.terrainIdAt(h) ?? 'plain';
      const k = hexKey(h);
      const broken = id === 'gate' && (s.extra.gates[k] ?? 0) <= 0;
      hexPath(h);
      g.fillStyle = broken ? '#b9a27f' : (FILL[id] ?? '#d9d2a6');
      g.fill();
      const tile = loadedImage(terrainHexUrl(id, broken), draw);
      if (tile) {
        const p = toScreen(h);
        g.save();
        hexPath(h);
        g.clip();
        g.drawImage(tile, p.x - SIZE, p.y - SIZE, SIZE * 2, SIZE * 2);
        g.restore();
      }
      hexPath(h);
      g.strokeStyle = 'rgba(0,0,0,0.22)';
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
        g.strokeStyle = side === human ? '#2f5fb3' : '#b33a2f';
        g.lineWidth = 2;
        g.stroke();
        g.setLineDash([]);
      }
    }
    const fireImg = loadedImage(FIRE_OVERLAY_URL, draw);
    for (const k of Object.keys(s.extra.fires)) {
      const h = parseHexKey(k);
      fillHex(h, fireImg ? 'rgba(255,110,20,0.25)' : 'rgba(255,110,20,0.55)');
      if (fireImg) {
        const p = toScreen(h);
        g.save();
        hexPath(h);
        g.clip();
        g.drawImage(fireImg, p.x - SIZE, p.y - SIZE, SIZE * 2, SIZE * 2);
        g.restore();
      }
    }
    if (showDanger) {
      const foes = s.units.filter((u) => isActive(u) && u.side !== human);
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
      const base = unit.side === human ? '#2f5fb3' : '#b33a2f';
      const done = unit.acted && unit.side === engine().activeSide;
      const ringFill = done ? 'rgba(100,100,100,0.22)' : unit.side === human ? 'rgba(47,95,179,0.22)' : 'rgba(179,58,47,0.22)';
      // A unit type with a map sprite is drawn with it (greyed once it has acted); otherwise the officer's glyph disc.
      const sprite = loadedImage(unitSpriteUrl(battle.ctx.data.unitTypes[unit.unitType]), draw);
      if (sprite) {
        g.beginPath();
        g.ellipse(p.x, p.y + SIZE * 0.42, SIZE * 0.48, SIZE * 0.2, 0, 0, Math.PI * 2);
        g.fillStyle = 'rgba(0,0,0,0.38)';
        g.fill();
        g.beginPath();
        g.arc(p.x, p.y, SIZE * 0.56, 0, Math.PI * 2);
        g.fillStyle = ringFill;
        g.fill();
        g.lineWidth = unit.id === selected ? 3 : unit.commander ? 2.5 : 2;
        g.strokeStyle = unit.id === selected ? '#ffd24a' : unit.commander ? '#f3e2a0' : done ? '#8a8a8a' : base;
        g.stroke();
        g.save();
        if (done) g.filter = 'grayscale(1) brightness(0.8)';
        const k = (SIZE * 1.48) / Math.max(sprite.naturalWidth, sprite.naturalHeight);
        g.drawImage(sprite, p.x - (sprite.naturalWidth * k) / 2, p.y - (sprite.naturalHeight * k) / 2 - 2, sprite.naturalWidth * k, sprite.naturalHeight * k);
        g.restore();
        g.save();
        g.font = 'bold 11px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(0,0,0,0.85)';
        g.strokeText(unit.glyph, p.x + SIZE * 0.48, p.y - SIZE * 0.45);
        g.fillStyle = '#fff';
        g.fillText(unit.glyph, p.x + SIZE * 0.48, p.y - SIZE * 0.45);
        g.restore();
      } else {
        g.beginPath();
        g.arc(p.x, p.y, SIZE * 0.62, 0, Math.PI * 2);
        g.fillStyle = done ? '#7a7a7a' : base;
        g.fill();
        g.lineWidth = unit.id === selected ? 3 : unit.commander ? 2.5 : 1.5;
        g.strokeStyle = unit.id === selected ? '#ffd24a' : unit.commander ? '#f3e2a0' : '#1b1b1b';
        g.stroke();
        drawText(unit.glyph, p.x, p.y - 1, '#fff', 'bold 15px "Noto Sans TC", "Microsoft JhengHei", sans-serif');
      }
      if (unit.confused > 0) drawText('亂', p.x + SIZE * 0.55, p.y - SIZE * 0.55, '#ffd24a', 'bold 11px sans-serif');
      const w = SIZE * 1.2;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(p.x - w / 2, p.y + SIZE * 0.55, w, 4);
      g.fillStyle = '#7fe07f';
      g.fillRect(p.x - w / 2, p.y + SIZE * 0.55, (w * unit.troops) / unit.maxTroops, 4);
    }
    g.textBaseline = 'alphabetic';
    renderPanels();
    if (s.outcome && !reported) {
      reported = true;
      opts.onOutcome?.(battle);
    }
  }

  function unitCard(x: FieldUnit) {
    const t = unitTypeOf(ctx(), x);
    const face = portraitUrl(battle.ctx.data.officers[x.officerId]);
    return `<div class="unit">${face ? `<img class="face" src="${face}" alt="" onerror="this.remove()">` : ''}<b>${x.name}</b>（${sideName(x.side)}・${t.name}${x.commander ? '・總大將' : ''}）
      <div>兵力 ${x.troops} / ${x.maxTroops}　士氣 ${x.morale}　策略 ${x.sp}</div>
      <div>統 ${x.stats.lead}　武 ${x.stats.war}　智 ${x.stats.int}</div>
      <div>移動 ${t.move}　射程 ${t.minRange === t.maxRange ? t.maxRange : `${t.minRange}～${t.maxRange}`}${x.confused ? '　<span class="warn">混亂中</span>' : ''}</div></div>`;
  }

  function renderPanels() {
    const s = state();
    const x = s.extra;
    const statusText = s.outcome
      ? `${s.outcome.winner === human ? '勝利' : '敗北'}：${OUTCOME_REASON[s.outcome.reason] ?? s.outcome.reason}`
      : `${sideName(engine().activeSide)}行動中`;
    const supplies = s.sides.map((side) => `${sideName(side)} ${x.supplies[side] ?? 0}`).join('・');
    const hudText = `第 ${x.day} 天 / ${battle.ctx.cfg.maxDays}　${WEATHER[x.weather]}　風向 ${WIND[x.wind]}　兵糧 ${supplies}`;
    if (statusEl) statusEl.textContent = statusText;
    if (hudEl) hudEl.textContent = hudText;
    opts.onStatus?.(statusText, hudText);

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
      const opts2 = tacticOptions(ctx(), s, u);
      const lowMorale = u.morale < ctx().cfg.moraleFloor;
      const duelable = !lowMorale && s.units.some((o) => canDuel(s, u, o));
      const gates = gateTargets(ctx(), s, u).length > 0;
      const retreat = (x.retreatHexes[u.side] ?? []).includes(u.pos);
      const btn = (id: string, label: string, on: boolean, active = false) =>
        `<button data-act="${id}" ${on ? '' : 'disabled'} class="${active ? 'on' : ''}">${label}</button>`;
      actions.innerHTML = [
        btn('attack', '攻擊', !lowMorale, mode.kind === 'attack'),
        ...opts2.map((o) => btn(`tactic:${o.tactic.id}`, `${o.tactic.name}（${o.tactic.cost}）`, !lowMorale, mode.kind === 'tactic' && mode.tactic === o.tactic.id)),
        btn('duel', '一騎討', duelable, mode.kind === 'duel'),
        btn('gate', '攻城門', gates, mode.kind === 'gate'),
        btn('retreat', '撤退', retreat),
        btn('wait', '待機 W', true),
        btn('undo', '撤回 Esc', s.pendingMove?.unitId === u.id),
      ].join('');
    } else actions.innerHTML = '<span class="muted">選取部隊後在這裡選行動</span>';
    q<HTMLButtonElement>('[data-b="end"]').disabled = !!s.outcome || engine().activeSide !== human;

    logEl.innerHTML = x.messages
      .slice(-40)
      .map((m) => `<li>${m}</li>`)
      .join('');
    logEl.scrollTop = logEl.scrollHeight;
  }

  let auto = readAuto();
  /** Anything left for this unit after moving (attack, tactic, duel, gate, retreat). */
  function hasAction(u: FieldUnit): boolean {
    const s = state();
    const low = u.morale < ctx().cfg.moraleFloor;
    if (!low && attackTargets(ctx(), s, u).length) return true;
    if (!low && tacticOptions(ctx(), s, u).some((o) => o.targets.length)) return true;
    if (!low && s.units.some((o) => canDuel(s, u, o))) return true;
    if (gateTargets(ctx(), s, u).length) return true;
    return (state().extra.retreatHexes[u.side] ?? []).includes(u.pos);
  }
  let autoEndTimer: ReturnType<typeof setTimeout> | null = null;
  function maybeAutoEnd() {
    if (!auto.end || busy || state().outcome || engine().activeSide !== human) return;
    if (nextReady(state().units, human, null, isActive)) return;
    if (autoEndTimer) clearTimeout(autoEndTimer);
    autoEndTimer = setTimeout(() => {
      autoEndTimer = null;
      if (!destroyed && !nextReady(state().units, human, null, isActive)) endTurn();
    }, 350);
  }
  function act(cmd: Command) {
    const r = engine().dispatch(cmd);
    if (r.ok) {
      const sfx = sfxForAction(cmd as { kind?: string; action?: string; data?: Record<string, unknown> });
      if (sfx) playTacticalSfx(sfx);
    }
    const done = r.ok && cmd.kind !== 'move' && cmd.kind !== 'undoMove';
    if (done) {
      selected = null;
      mode = { kind: 'attack' };
    }
    draw();
    if (done) maybeAutoEnd();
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
        playTacticalSfx('move');
        mode = { kind: 'attack' };
        const mu = engine().unit(u.id);
        if (auto.wait && mu && canControl(mu) && !hasAction(mu)) return void act({ kind: 'wait', unitId: u.id });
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
  let speed = readSpeed();
  let rushing = false;
  /** Computer sides take their phases one at a time (speed setting; hold Space to rush) so the player can follow. */
  function computerTurns() {
    if (destroyed || state().outcome || engine().activeSide === human) return;
    busy = true;
    if (speed.ms === 0) {
      let guard = 0;
      while (!state().outcome && engine().activeSide !== human && guard++ < 50) runAiPhase(ctx(), engine());
      busy = false;
      draw();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (destroyed) return;
      runAiPhase(ctx(), engine());
      busy = false;
      draw();
      computerTurns();
    }, rushing ? Math.min(40, speed.ms) : speed.ms);
  }
  function selectNext() {
    if (busy || state().outcome || engine().activeSide !== human || state().pendingMove) return;
    const n = nextReady(state().units, human, selected, isActive);
    if (!n) return;
    selected = n.id;
    mode = { kind: 'attack' };
    draw();
  }
  function endTurn() {
    if (busy || state().outcome || engine().activeSide !== human) return;
    selected = null;
    mode = { kind: 'attack' };
    engine().dispatch({ kind: 'endPhase' });
    draw();
    computerTurns();
  }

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
      const faceA = portraitUrl(battle.ctx.data.officers[a.officerId]);
      const faceB = portraitUrl(battle.ctx.data.officers[b.officerId]);
      duelBox.innerHTML = `<div class="duel-card" style="background-image:linear-gradient(rgba(20,22,28,0.68),rgba(20,22,28,0.88)),url('${bgUrl('duel_bg')}')">
        <h2>一騎討</h2>
        <div class="duelists">
          <div class="duelist">${faceA ? `<img class="face" src="${faceA}" alt="" onerror="this.remove()">` : ''}<div><b>${a.name}</b>（武 ${a.stats.war}）${bar(session.hpA, session.maxA)}${session.hpA} / ${session.maxA}</div></div>
          <div class="duelist">${faceB ? `<img class="face" src="${faceB}" alt="" onerror="this.remove()">` : ''}<div><b>${b.name}</b>（武 ${b.stats.war}）${bar(session.hpB, session.maxB)}${session.hpB} / ${session.maxB}</div></div>
        </div>
        <ol class="rounds">${session.rounds.map((x) => `<li>${x.text}</li>`).join('')}</ol>
        ${
          !session.accepted
            ? `<p>${b.name}拒絕應戰，士氣下降。</p><button data-close>返回戰場</button>`
            : r
              ? `<p>${r.winner ? `${r.winner === 'a' ? a.name : b.name}獲勝` : '不分勝負'}</p><button data-close>返回戰場</button>`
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
      duelBox.querySelector('[data-close]')?.addEventListener('click', finish);
    };
    duelBox.hidden = false;
    render();
  }

  // ---- Wiring ----
  const pointer = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return fromScreen(((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height);
  };
  canvas.addEventListener('mousemove', (e) => {
    hover = pointer(e);
    draw();
  });
  canvas.addEventListener('mouseleave', () => {
    hover = null;
    draw();
  });
  // Touch: a long press shows a hex's info (like hovering) instead of clicking it.
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let longPressed = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    longPressed = false;
    const h = pointer(e);
    pressTimer = setTimeout(() => {
      longPressed = true;
      hover = h;
      draw();
    }, 450);
  });
  const cancelPress = () => {
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = null;
  };
  canvas.addEventListener('pointerup', cancelPress);
  canvas.addEventListener('pointercancel', cancelPress);
  canvas.addEventListener('click', (e) => {
    if (longPressed) {
      longPressed = false;
      return;
    }
    clickHex(pointer(e));
  });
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
  const toggleDanger = () => {
    showDanger = !showDanger;
    draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!duelBox.hidden || !root.isConnected) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea')) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      return selectNext();
    }
    if (e.key === ' ') {
      e.preventDefault();
      rushing = true;
      return;
    }
    if (e.key === 'Escape') undoOrCancel();
    else if (e.key === 'w' || e.key === 'W') waitSelected();
    else if (e.key === 'e' || e.key === 'E') endTurn();
    else if (e.key === 'd' || e.key === 'D') toggleDanger();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ') rushing = false;
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  const speedSel = q<HTMLSelectElement>('[data-b="speed"]');
  speedSel.value = speed.id;
  speedSel.addEventListener('change', () => {
    writeSpeed(speedSel.value);
    speed = readSpeed();
  });
  bindAutoToggles(root, (a) => (auto = a));
  q('[data-b="end"]').addEventListener('click', endTurn);
  q('[data-b="danger"]').addEventListener('click', toggleDanger);
  for (const b of opts.extraButtons ?? []) q(`[data-x="${b.id}"]`).addEventListener('click', b.onClick);

  draw();
  // If the computer moves first (the player defends), let it start.
  computerTurns();

  return {
    battle,
    draw,
    openDuel,
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      duelBox.remove();
      root.innerHTML = '';
    },
  };
}
