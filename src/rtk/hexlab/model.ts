/**
 * Hex Lab: a small playable field battle that exercises the shared packages
 * (hexgrid + turnkit) before the full Three Kingdoms rules arrive in R1.
 * Pure logic only; the page in main.ts draws it.
 */
import {
  type Hex,
  HexGrid,
  type HexTerrainSpec,
  type Occupant,
  attackRange,
  hexDistance,
  hexKey,
  movementRange,
  offsetToAxial,
  parseHexKey,
  threatRange,
} from '@battle-forge/hexgrid';
import { type TurnRules, type TurnState, type TurnUnit, TurnEngine } from '@battle-forge/turnkit';

export interface LabUnit extends TurnUnit {
  name: string;
  /** One-character label drawn on the map. */
  glyph: string;
  unitType: 'cavalry' | 'foot' | 'archer';
  move: number;
  moveType: string;
  minRange: number;
  maxRange: number;
  troops: number;
  maxTroops: number;
  might: number;
}

export interface LabExtra {
  messages: string[];
}

export type LabState = TurnState<LabUnit, LabExtra>;

export const LAB_TERRAINS: Record<string, HexTerrainSpec> = {
  plain: { id: 'plain', name: '平原', moveCost: { foot: 1, cavalry: 1, archer: 1 } },
  grass: { id: 'grass', name: '草原', moveCost: { foot: 1, cavalry: 1, archer: 1 }, burnable: true },
  forest: { id: 'forest', name: '森林', moveCost: { foot: 2, cavalry: 3, archer: 2 }, defenseBonus: 0.2, blocksSight: true, burnable: true },
  mountain: { id: 'mountain', name: '山地', moveCost: { foot: 3, archer: 3 }, defenseBonus: 0.3, blocksSight: true },
  river: { id: 'river', name: '河川', moveCost: {}, water: true },
  village: { id: 'village', name: '村莊', moveCost: { foot: 1, cavalry: 1, archer: 1 }, defenseBonus: 0.1, heal: 100 },
};

/** 16 x 11 demo map, one character per tile. */
const MAP_ROWS = [
  '..ggg...ff......',
  '.gggg..fff..m...',
  '..gg...ff..mmm..',
  '........f...m...',
  '~~~..~~~~~~..~~~',
  '.....v.....f....',
  '..ff.......ff...',
  '.fff...m....f...',
  '..f...mmm.......',
  '.......m...v....',
  '................',
];
const CODE: Record<string, string> = { '.': 'plain', g: 'grass', f: 'forest', m: 'mountain', '~': 'river', v: 'village' };

export function buildLabGrid(): HexGrid {
  const tiles = MAP_ROWS.flatMap((row) => [...row].map((c) => CODE[c]));
  return new HexGrid({ id: 'hexlab', name: 'Hex Lab', cols: MAP_ROWS[0].length, rows: MAP_ROWS.length, tiles }, LAB_TERRAINS);
}

const TYPE_STATS: Record<LabUnit['unitType'], Pick<LabUnit, 'move' | 'moveType' | 'minRange' | 'maxRange'>> = {
  cavalry: { move: 5, moveType: 'cavalry', minRange: 1, maxRange: 1 },
  foot: { move: 4, moveType: 'foot', minRange: 1, maxRange: 1 },
  archer: { move: 3, moveType: 'archer', minRange: 2, maxRange: 2 },
};

function unit(id: string, name: string, glyph: string, side: string, type: LabUnit['unitType'], col: number, row: number, troops: number, might: number): LabUnit {
  return { id, name, glyph, side, unitType: type, ...TYPE_STATS[type], pos: hexKey(offsetToAxial(col, row)), acted: false, alive: true, troops, maxTroops: troops, might };
}

export function buildLabState(): LabState {
  return {
    turn: 1,
    sides: ['player', 'enemy'],
    activeSide: 0,
    units: [
      unit('liu_bei', '劉備', '劉', 'player', 'foot', 3, 9, 1200, 75),
      unit('guan_yu', '關羽', '關', 'player', 'cavalry', 5, 10, 1500, 97),
      unit('zhang_fei', '張飛', '張', 'player', 'cavalry', 1, 10, 1500, 98),
      unit('jian_yong', '簡雍', '簡', 'player', 'archer', 4, 10, 800, 40),
      unit('cheng_yuanzhi', '程遠志', '程', 'enemy', 'foot', 8, 1, 1500, 60),
      unit('deng_mao', '鄧茂', '鄧', 'enemy', 'cavalry', 10, 2, 1000, 55),
      unit('yellow_archer', '黃巾弓兵', '弓', 'enemy', 'archer', 6, 0, 900, 45),
      unit('yellow_foot', '黃巾兵', '黃', 'enemy', 'foot', 12, 0, 1100, 40),
    ],
    pendingMove: null,
    outcome: null,
    rngState: 194,
    extra: { messages: [] },
  };
}

export function occupantFor(state: LabState, side: string, self?: string) {
  return (h: Hex): Occupant => {
    const k = hexKey(h);
    const u = state.units.find((x) => x.alive && x.pos === k && x.id !== self);
    if (!u) return null;
    return u.side === side ? 'friend' : 'enemy';
  };
}

/** Where a unit may end its move from its current position. */
export function destinationsFor(grid: HexGrid, state: LabState, u: LabUnit) {
  return movementRange({
    grid,
    origin: parseHexKey(u.pos),
    move: u.move,
    moveType: u.moveType,
    occupantAt: occupantFor(state, u.side, u.id),
    zoc: true,
  });
}

export function targetsFrom(grid: HexGrid, state: LabState, u: LabUnit, from: Hex): LabUnit[] {
  const cells = new Set(attackRange(grid, [from], u.minRange, u.maxRange).map(hexKey));
  return state.units.filter((o) => o.alive && o.side !== u.side && cells.has(o.pos));
}

/** Placeholder damage until the R1 formulas: might and troops against terrain defence. */
export function previewDamage(grid: HexGrid, attacker: LabUnit, defender: LabUnit): { damage: number; hit: number } {
  const t = grid.terrainAt(parseHexKey(defender.pos));
  const base = Math.max(1, attacker.might - defender.might / 2) * Math.sqrt(attacker.troops / 1000) * 6;
  const damage = Math.round(base * (1 - (t?.defenseBonus ?? 0)));
  const hit = Math.max(30, Math.min(99, 90 + Math.round((attacker.might - defender.might) / 2) - (t?.avoid ?? 0)));
  return { damage, hit };
}

export function labRules(grid: HexGrid): TurnRules<LabUnit, LabExtra> {
  return {
    canMove: (s, u, to) => destinationsFor(grid, s, u).destinations.some((h) => hexKey(h) === to),
    canAct: (s, u, action, target) => {
      if (action !== 'attack') return false;
      const t = s.units.find((o) => o.id === target);
      return !!t && targetsFrom(grid, s, u, parseHexKey(u.pos)).includes(t);
    },
    applyAction: (s, u, _action, target, _data, rng) => {
      const t = s.units.find((o) => o.id === target)!;
      const strike = (a: LabUnit, d: LabUnit, scale: number) => {
        const p = previewDamage(grid, a, d);
        if (rng.chance(p.hit, '2rn')) {
          const dmg = Math.round(p.damage * scale);
          d.troops = Math.max(0, d.troops - dmg);
          s.extra.messages.push(`${a.name}攻擊${d.name}，損兵 ${dmg}`);
          if (d.troops === 0) {
            d.alive = false;
            s.extra.messages.push(`${d.name}兵力歸零，敗逃`);
          }
        } else s.extra.messages.push(`${a.name}的攻擊落空`);
      };
      strike(u, t, 1);
      const dist = hexDistance(parseHexKey(u.pos), parseHexKey(t.pos));
      if (t.alive && dist >= t.minRange && dist <= t.maxRange) strike(t, u, 0.6);
    },
    onPhaseStart: (s, side) => {
      for (const u of s.units) {
        if (u.side !== side || !u.alive) continue;
        const heal = grid.terrainAt(parseHexKey(u.pos))?.heal ?? 0;
        if (heal && u.troops < u.maxTroops) u.troops = Math.min(u.maxTroops, u.troops + heal);
      }
      s.extra.messages.push(`第 ${s.turn} 天 ${side === 'player' ? '我軍' : '黃巾軍'}行動`);
    },
    checkOver: (s) => {
      if (!s.units.some((u) => u.side === 'enemy' && u.alive)) return { winner: 'player', reason: 'rout' };
      if (!s.units.find((u) => u.id === 'liu_bei')?.alive) return { winner: 'enemy', reason: 'leader' };
      return null;
    },
    maxTurns: 30,
    timeoutWinner: 'enemy',
  };
}

export function createLabEngine(seed = 194): { grid: HexGrid; engine: TurnEngine<LabUnit, LabExtra> } {
  const grid = buildLabGrid();
  return { grid, engine: new TurnEngine(buildLabState(), labRules(grid), seed) };
}

/** Danger zone: every hex the other side could attack next phase. */
export function dangerZone(grid: HexGrid, state: LabState, side: string): Set<string> {
  const foes = state.units.filter((u) => u.alive && u.side !== side);
  return threatRange(
    grid,
    foes.map((u) => ({ pos: parseHexKey(u.pos), move: u.move, moveType: u.moveType, minRange: u.minRange, maxRange: u.maxRange, unit: u })),
    (t) => occupantFor(state, t.unit.side, t.unit.id),
  );
}

/**
 * Very simple enemy turn for the demo: each unit attacks from where it stands if it can,
 * otherwise moves to the reachable hex that is closest to the nearest player unit
 * (preferring one it can attack from), then attacks or waits. Deterministic.
 */
export function runEnemyPhase(grid: HexGrid, engine: TurnEngine<LabUnit, LabExtra>): void {
  const side = engine.activeSide;
  for (const u of engine.readyUnits()) {
    if (engine.state.outcome) return;
    const s = engine.state;
    const foes = s.units.filter((o) => o.alive && o.side !== side);
    if (!foes.length) break;
    const mv = destinationsFor(grid, s, u);
    let best: { h: Hex; score: number } | null = null;
    for (const h of mv.destinations) {
      const canHit = targetsFrom(grid, s, u, h).length > 0;
      const nearest = Math.min(...foes.map((f) => hexDistance(h, parseHexKey(f.pos))));
      const score = (canHit ? 1000 : 0) - nearest * 10 - (mv.costs.get(hexKey(h)) ?? 0);
      if (!best || score > best.score || (score === best.score && hexKey(h) < hexKey(best.h))) best = { h, score };
    }
    if (best && hexKey(best.h) !== u.pos) engine.dispatch({ kind: 'move', unitId: u.id, to: hexKey(best.h) });
    const targets = targetsFrom(grid, engine.state, u, parseHexKey(u.pos)).sort((a, b) => a.troops - b.troops || (a.id < b.id ? -1 : 1));
    if (targets.length) engine.dispatch({ kind: 'act', unitId: u.id, action: 'attack', target: targets[0].id });
    else engine.dispatch({ kind: 'wait', unitId: u.id });
  }
  if (!engine.state.outcome) engine.dispatch({ kind: 'endPhase' });
}
