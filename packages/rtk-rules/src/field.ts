import {
  HEX_DIRECTIONS,
  HexGrid,
  IMPASSABLE,
  type Hex,
  type Occupant,
  fromTuple,
  hexAdd,
  hexDistance,
  hexKey,
  hexesInRange,
  movementRange,
  parseHexKey,
} from '@battle-forge/hexgrid';
import { TurnEngine, type TurnRng, type TurnRules } from '@battle-forge/turnkit';
import {
  baseDamage,
  captureRate,
  critRate,
  type Forecast,
  gateDamage,
  hitRate,
  tacticDamage,
  tacticSuccess,
} from './combat.ts';
import { type DuelCommand, DuelSession, defaultDuelPolicy } from './duel.ts';
import {
  DEFAULT_FIELD_CONFIG,
  type FieldConfig,
  type FieldExtra,
  type FieldScenarioSpec,
  type FieldState,
  type FieldUnit,
  type RtkData,
  type TacticSpec,
  type UnitTypeSpec,
} from './types.ts';

/** Ability changes a rule layer applies to a unit standing at `posKey` (戰棋線 bonds, favoured terrain…). */
export interface FieldModifier {
  lead?: number;
  war?: number;
  int?: number;
  /** Multiplies damage this unit deals with attacks. */
  damageMul?: number;
  /** Added to this unit's hit rate when it attacks (999 = sure hit). */
  hit?: number;
  /** Subtracted from the attacker's hit rate when this unit is attacked (999 = sure dodge). */
  avoid?: number;
  /** Multiplies damage this unit takes from attacks. */
  damageTakenMul?: number;
}

/** Optional extension points; the 三國線 battle uses none of them. */
export interface FieldHooks {
  modify?(state: FieldState, unit: FieldUnit, posKey: string): FieldModifier | null;
  /** Tactics this unit may use besides its unit type's own (e.g. shared from a 軍師). */
  extraTactics?(state: FieldState, unit: FieldUnit): string[];
}

export interface FieldContext {
  grid: HexGrid;
  data: RtkData;
  cfg: FieldConfig;
  hooks?: FieldHooks;
}

/** The unit as combat sees it at `posKey`: stats after hooks, plus its damage multiplier. */
export interface CombatView {
  unit: FieldUnit;
  damageMul: number;
  hit: number;
  avoid: number;
  damageTakenMul: number;
}

export function combatView(ctx: FieldContext, state: FieldState, u: FieldUnit, posKey = u.pos): CombatView {
  const m = ctx.hooks?.modify?.(state, u, posKey);
  if (!m) return { unit: u, damageMul: 1, hit: 0, avoid: 0, damageTakenMul: 1 };
  return {
    unit: { ...u, stats: { ...u.stats, lead: u.stats.lead + (m.lead ?? 0), war: u.stats.war + (m.war ?? 0), int: u.stats.int + (m.int ?? 0) } },
    damageMul: m.damageMul ?? 1,
    hit: m.hit ?? 0,
    avoid: m.avoid ?? 0,
    damageTakenMul: m.damageTakenMul ?? 1,
  };
}

const clampHit = (v: number) => Math.max(0, Math.min(100, v));

export function unitTypeOf(ctx: FieldContext, u: FieldUnit): UnitTypeSpec {
  const t = ctx.data.unitTypes[u.unitType];
  if (!t) throw new Error(`unknown unit type ${u.unitType}`);
  return t;
}

export function isActive(u: FieldUnit): boolean {
  return u.alive && u.fate === 'active';
}

export function opponentOf(state: FieldState, side: string): string {
  return side === state.extra.attacker ? state.extra.defender : state.extra.attacker;
}

export function unitAt(state: FieldState, key: string): FieldUnit | undefined {
  return state.units.find((u) => isActive(u) && u.pos === key);
}

export function occupantFor(state: FieldState, side: string, selfId?: string) {
  return (h: Hex): Occupant => {
    const u = unitAt(state, hexKey(h));
    if (!u || u.id === selfId) return null;
    return u.side === side ? 'friend' : 'enemy';
  };
}

/** Closed gates are impassable; broken ones (durability 0) can be walked through. */
export function costOverrideFor(state: FieldState) {
  return (h: Hex, base: number): number => {
    const hp = state.extra.gates[hexKey(h)];
    return hp !== undefined && hp > 0 ? IMPASSABLE : base;
  };
}

export function moveOptions(ctx: FieldContext, state: FieldState, u: FieldUnit) {
  const t = unitTypeOf(ctx, u);
  return movementRange({
    grid: ctx.grid,
    origin: parseHexKey(u.pos),
    move: t.move,
    moveType: t.moveType,
    occupantAt: occupantFor(state, u.side, u.id),
    zoc: ctx.cfg.zoc,
    costOverride: costOverrideFor(state),
  });
}

function inRange(from: Hex, to: Hex, min: number, max: number): boolean {
  const d = hexDistance(from, to);
  return d >= min && d <= max;
}

/** Enemy units this unit could attack from `fromKey`. */
export function attackTargets(ctx: FieldContext, state: FieldState, u: FieldUnit, fromKey = u.pos): FieldUnit[] {
  const t = unitTypeOf(ctx, u);
  const from = parseHexKey(fromKey);
  return state.units.filter((o) => isActive(o) && o.side !== u.side && inRange(from, parseHexKey(o.pos), t.minRange, t.maxRange));
}

/** Closed gates in reach from `fromKey`. */
export function gateTargets(ctx: FieldContext, state: FieldState, u: FieldUnit, fromKey = u.pos): string[] {
  const t = unitTypeOf(ctx, u);
  const from = parseHexKey(fromKey);
  return Object.entries(state.extra.gates)
    .filter(([k, hp]) => hp > 0 && inRange(from, parseHexKey(k), t.minRange, t.maxRange))
    .map(([k]) => k)
    .sort();
}

export interface TacticOption {
  tactic: TacticSpec;
  /** Target hex keys. */
  targets: string[];
}

/** Tactics this unit can use from `fromKey`, with their valid targets. */
export function tacticOptions(ctx: FieldContext, state: FieldState, u: FieldUnit, fromKey = u.pos): TacticOption[] {
  const type = unitTypeOf(ctx, u);
  const from = parseHexKey(fromKey);
  const out: TacticOption[] = [];
  const ids = [...new Set([...(type.tactics ?? []), ...(ctx.hooks?.extraTactics?.(state, u) ?? [])])];
  for (const id of ids) {
    const tactic = ctx.data.tactics[id];
    if (!tactic || u.sp < tactic.cost) continue;
    if (tactic.noRain && state.extra.weather === 'rain') continue;
    if (tactic.casterTerrain && !tactic.casterTerrain.includes(ctx.grid.terrainIdAt(from) ?? '')) continue;
    const targets: string[] = [];
    if (tactic.kind === 'fire') {
      for (const h of hexesInRange(from, tactic.range)) {
        const k = hexKey(h);
        if (ctx.grid.terrainAt(h)?.burnable && !state.extra.fires[k] && hexDistance(from, h) >= 1) targets.push(k);
      }
    } else {
      for (const o of state.units) {
        if (!isActive(o)) continue;
        if (tactic.friendly ? o.side !== u.side : o.side === u.side) continue;
        const pos = o.id === u.id ? fromKey : o.pos;
        if (hexDistance(from, parseHexKey(pos)) <= tactic.range) targets.push(pos);
      }
    }
    if (targets.length) out.push({ tactic, targets: targets.sort() });
  }
  return out;
}

export function canCounter(ctx: FieldContext, _state: FieldState, def: FieldUnit, att: FieldUnit, attPos = att.pos): boolean {
  if (!isActive(def) || def.confused > 0 || def.morale < ctx.cfg.moraleFloor) return false;
  const t = unitTypeOf(ctx, def);
  return inRange(parseHexKey(def.pos), parseHexKey(attPos), t.minRange, t.maxRange);
}

/** What the attack panel shows before confirming. */
export function forecast(ctx: FieldContext, state: FieldState, attacker: FieldUnit, defender: FieldUnit, attPos = attacker.pos): Forecast {
  const at = unitTypeOf(ctx, attacker);
  const dt = unitTypeOf(ctx, defender);
  const A = combatView(ctx, state, attacker, attPos);
  const D = combatView(ctx, state, defender);
  const att = A.unit;
  const def = D.unit;
  const defTerrain = ctx.grid.terrainAt(parseHexKey(def.pos));
  const attTerrain = ctx.grid.terrainAt(parseHexKey(attPos));
  const counter = canCounter(ctx, state, defender, attacker, attPos)
    ? {
        hit: clampHit(hitRate(def, att, attTerrain) + D.hit - A.avoid),
        damage: Math.max(1, Math.round(baseDamage(def, dt, att, at, attTerrain, ctx.cfg) * ctx.cfg.counterRatio * D.damageMul * A.damageTakenMul)),
        crit: critRate(def),
      }
    : null;
  return {
    hit: clampHit(hitRate(att, def, defTerrain) + A.hit - D.avoid),
    damage: Math.max(1, Math.round(baseDamage(att, at, def, dt, defTerrain, ctx.cfg) * A.damageMul * D.damageTakenMul)),
    crit: critRate(att),
    counter,
  };
}

export function canDuel(_state: FieldState, u: FieldUnit, target: FieldUnit | undefined): boolean {
  return (
    !!target &&
    isActive(target) &&
    target.side !== u.side &&
    target.confused === 0 &&
    hexDistance(parseHexKey(u.pos), parseHexKey(target.pos)) === 1
  );
}

/** The seed a duel started now will use; the UI previews the same duel with it. */
export function duelSeed(state: FieldState): number {
  return state.rngState;
}

function say(s: FieldState, msg: string) {
  s.extra.messages.push(msg);
}

function adjustMorale(u: FieldUnit, delta: number) {
  u.morale = Math.max(0, Math.min(100, u.morale + delta));
}

/** Troops reached zero: the officer is captured or escapes. Nobody dies in battle. */
function knockOut(ctx: FieldContext, s: FieldState, loser: FieldUnit, victor: FieldUnit | null, rng: TurnRng) {
  loser.troops = 0;
  loser.alive = false;
  const captured = victor ? rng.chance1rn(captureRate(victor, loser)) : false;
  loser.fate = captured ? 'captured' : 'fled';
  if (captured) s.extra.captured.push(loser.officerId);
  say(s, captured ? `${loser.name}兵力耗盡，被擒！` : `${loser.name}兵力耗盡，敗逃。`);
  if (victor) adjustMorale(victor, ctx.cfg.moraleGainOnRout);
}

function strike(ctx: FieldContext, s: FieldState, att: FieldUnit, def: FieldUnit, scale: number, rng: TurnRng, verb = scale < 1 ? '反擊' : '攻擊') {
  const f = forecast(ctx, s, att, def);
  if (!rng.chance2rn(f.hit)) {
    say(s, `${att.name}的${verb === '攻擊' || verb === '反擊' ? '攻擊' : verb}被${def.name}避開。`);
    return;
  }
  const crit = rng.chance1rn(f.crit);
  const dmg = Math.max(1, Math.round(f.damage * scale * (crit ? ctx.cfg.critMultiplier : 1)));
  def.troops = Math.max(0, def.troops - dmg);
  adjustMorale(def, -ctx.cfg.moraleLossWhenHit);
  say(s, `${att.name}${verb}${def.name}${crit ? '（會心一擊）' : ''}，損兵 ${dmg}。`);
  if (def.troops === 0) knockOut(ctx, s, def, att, rng);
}

/** One extra hit with no counter, for rule layers (戰棋線 援護攻擊). */
export function extraStrike(ctx: FieldContext, s: FieldState, att: FieldUnit, def: FieldUnit, scale: number, rng: TurnRng, verb: string): void {
  if (!isActive(att) || !isActive(def)) return;
  strike(ctx, s, att, def, scale, rng, verb);
}

function applyTactic(ctx: FieldContext, s: FieldState, u: FieldUnit, tactic: TacticSpec, targetKey: string, rng: TurnRng) {
  u.sp -= tactic.cost;
  const target = unitAt(s, targetKey);
  const rate = tacticSuccess(tactic, u, tactic.kind === 'fire' ? (target && target.side !== u.side ? target : null) : (target ?? null));
  if (!rng.chance2rn(rate)) {
    say(s, `${u.name}施展${tactic.name}，失敗了。`);
    return;
  }
  switch (tactic.kind) {
    case 'fire': {
      s.extra.fires[targetKey] = { daysLeft: 3, power: tacticDamage(tactic, u, undefined, ctx.cfg) };
      say(s, `${u.name}施展火計！`);
      if (target && target.side !== u.side) burn(ctx, s, target, s.extra.fires[targetKey].power, u, rng);
      break;
    }
    case 'damage': {
      if (!target) return;
      const dmg = tacticDamage(tactic, u, ctx.grid.terrainAt(parseHexKey(targetKey)), ctx.cfg);
      target.troops = Math.max(0, target.troops - dmg);
      adjustMorale(target, -ctx.cfg.moraleLossWhenHit);
      say(s, `${u.name}施展${tactic.name}，${target.name}損兵 ${dmg}。`);
      if (target.troops === 0) knockOut(ctx, s, target, u, rng);
      break;
    }
    case 'confuse': {
      if (!target) return;
      target.confused = Math.max(target.confused, tactic.power);
      say(s, `${target.name}陷入混亂！`);
      break;
    }
    case 'heal': {
      if (!target) return;
      const amount = Math.max(1, Math.round(tactic.power * (u.stats.int / 70)));
      const before = target.troops;
      target.troops = Math.min(target.maxTroops, target.troops + amount);
      say(s, `${u.name}施展${tactic.name}，${target.name}兵力回復 ${target.troops - before}。`);
      break;
    }
    case 'morale': {
      if (!target) return;
      adjustMorale(target, tactic.power);
      say(s, `${u.name}激勵${target.id === u.id ? '全軍' : target.name}，士氣上升。`);
      break;
    }
  }
}

function burn(ctx: FieldContext, s: FieldState, u: FieldUnit, power: number, by: FieldUnit | null, rng: TurnRng) {
  u.troops = Math.max(0, u.troops - power);
  adjustMorale(u, -ctx.cfg.moraleLossWhenHit);
  say(s, `${u.name}被火焰燒傷，損兵 ${power}。`);
  if (u.troops === 0) knockOut(ctx, s, u, by, rng);
}

function runDuel(_ctx: FieldContext, s: FieldState, u: FieldUnit, target: FieldUnit, commands: DuelCommand[], rng: TurnRng) {
  const seed = rng.getState();
  rng.next(); // the duel owns this slice of randomness; the battle stream moves on
  const session = new DuelSession(seed, { id: u.id, name: u.name, war: u.stats.war }, { id: target.id, name: target.name, war: target.stats.war });
  const log = { day: s.turn, a: u.id, b: target.id, winner: null as string | null, accepted: session.accepted };
  if (!session.accepted) {
    adjustMorale(target, -10);
    say(s, `${target.name}拒絕了${u.name}的一騎討，士氣下降。`);
    s.extra.duels.push(log);
    return;
  }
  say(s, `${u.name}向${target.name}挑戰一騎討！`);
  for (const c of commands) {
    if (session.done) break;
    session.step(c);
  }
  const result = session.done ? session.result! : session.autoPlay(defaultDuelPolicy);
  for (const r of session.rounds) say(s, `　第 ${r.round} 回合：${r.text}`);
  if (result.winner) {
    const w = result.winner === 'a' ? u : target;
    const l = result.winner === 'a' ? target : u;
    log.winner = w.id;
    for (const x of s.units) {
      if (!isActive(x)) continue;
      if (x.side === w.side) adjustMorale(x, 10);
      else if (result.reason === 'ko') adjustMorale(x, -15);
    }
    if (result.reason === 'ko') {
      if (result.loserFate === 'captured') {
        l.alive = false;
        l.fate = 'captured';
        s.extra.captured.push(l.officerId);
        say(s, `${w.name}在一騎討中擒下${l.name}！`);
      } else {
        l.troops = Math.max(1, Math.round(l.troops / 2));
        adjustMorale(l, -30);
        say(s, `${l.name}在一騎討中敗逃，部隊大亂。`);
      }
    } else {
      adjustMorale(l, -10);
    }
  }
  s.extra.duels.push(log);
}

function startOfDay(ctx: FieldContext, s: FieldState, rng: TurnRng) {
  const x = s.extra;
  x.day = s.turn;
  const roll = rng.int(100);
  x.weather = roll < 50 ? 'sunny' : roll < 80 ? 'cloudy' : 'rain';
  if (rng.chance1rn(30)) x.wind = rng.int(6);
  say(s, `第 ${x.day} 天：${{ sunny: '晴', cloudy: '陰', rain: '雨' }[x.weather]}`);

  if (x.weather === 'rain') {
    if (Object.keys(x.fires).length) say(s, '大雨澆熄了火勢。');
    x.fires = {};
  } else {
    const next: Record<string, typeof x.fires[string]> = {};
    for (const k of Object.keys(x.fires).sort()) {
      const f = x.fires[k];
      if (f.daysLeft > 1) next[k] = { ...f, daysLeft: f.daysLeft - 1 };
      const downwind = hexAdd(parseHexKey(k), HEX_DIRECTIONS[x.wind]);
      const dk = hexKey(downwind);
      if (ctx.grid.terrainAt(downwind)?.burnable && !x.fires[dk] && !next[dk] && rng.chance1rn(60)) next[dk] = { daysLeft: 3, power: f.power };
    }
    x.fires = next;
  }

  for (const side of [x.attacker, x.defender]) {
    const troops = s.units.filter((u) => isActive(u) && u.side === side).reduce((a, u) => a + u.troops, 0);
    const cost = Math.ceil(troops / ctx.cfg.troopsPerRation);
    const left = (x.supplies[side] ?? 0) - cost;
    x.supplies[side] = Math.max(0, left);
    if (left < 0) {
      for (const u of s.units) if (isActive(u) && u.side === side) adjustMorale(u, -ctx.cfg.moraleLossNoSupply);
      say(s, `${side === x.attacker ? '攻方' : '守方'}兵糧耗盡，士氣下降。`);
    }
  }
}

export function createFieldRules(ctx: FieldContext): TurnRules<FieldUnit, FieldExtra> {
  return {
    canMove: (s, u, to) => u.confused === 0 && moveOptions(ctx, s, u).destinations.some((h) => hexKey(h) === to),
    canAct: (s, u, action, target, data) => {
      if (u.confused > 0) return false;
      switch (action) {
        case 'attack': {
          if (u.morale < ctx.cfg.moraleFloor) return false;
          return attackTargets(ctx, s, u).some((t) => t.id === target);
        }
        case 'gate':
          return gateTargets(ctx, s, u).includes(target ?? '');
        case 'tactic': {
          if (u.morale < ctx.cfg.moraleFloor) return false;
          const id = (data as { tactic?: string } | undefined)?.tactic;
          return tacticOptions(ctx, s, u).some((o) => o.tactic.id === id && o.targets.includes(target ?? ''));
        }
        case 'duel':
          return u.morale >= ctx.cfg.moraleFloor && canDuel(s, u, s.units.find((t) => t.id === target));
        case 'retreat':
          return (s.extra.retreatHexes[u.side] ?? []).includes(u.pos);
        default:
          return false;
      }
    },
    applyAction: (s, u, action, target, data, rng) => {
      switch (action) {
        case 'attack': {
          const def = s.units.find((t) => t.id === target)!;
          strike(ctx, s, u, def, 1, rng);
          if (isActive(u) && canCounter(ctx, s, def, u)) strike(ctx, s, def, u, ctx.cfg.counterRatio, rng);
          break;
        }
        case 'gate': {
          const dmg = gateDamage(u, unitTypeOf(ctx, u), ctx.cfg);
          const left = Math.max(0, (s.extra.gates[target!] ?? 0) - dmg);
          s.extra.gates[target!] = left;
          say(s, left > 0 ? `${u.name}攻打城門，耐久剩 ${left}。` : `${u.name}攻破了城門！`);
          break;
        }
        case 'tactic': {
          const tactic = ctx.data.tactics[(data as { tactic: string }).tactic];
          applyTactic(ctx, s, u, tactic, target!, rng);
          break;
        }
        case 'duel': {
          const t = s.units.find((x) => x.id === target)!;
          runDuel(ctx, s, u, t, ((data as { commands?: DuelCommand[] } | undefined)?.commands ?? []).slice(0, 10), rng);
          break;
        }
        case 'retreat': {
          u.alive = false;
          u.fate = 'retreated';
          say(s, `${u.name}撤離戰場。`);
          break;
        }
      }
    },
    onPhaseStart: (s, side, rng) => {
      if (side === s.sides[0]) startOfDay(ctx, s, rng);
      for (const u of s.units) {
        if (!isActive(u) || u.side !== side) continue;
        const fire = s.extra.fires[u.pos];
        if (fire) burn(ctx, s, u, fire.power, null, rng);
        if (!isActive(u)) continue;
        const heal = ctx.grid.terrainAt(parseHexKey(u.pos))?.heal ?? 0;
        if (heal && u.troops < u.maxTroops) u.troops = Math.min(u.maxTroops, u.troops + heal);
        if (u.confused > 0) {
          u.acted = true;
          u.confused -= 1;
          if (u.confused === 0) say(s, `${u.name}從混亂中恢復。`);
        }
      }
    },
    checkOver: (s) => {
      const x = s.extra;
      for (const side of [x.attacker, x.defender]) {
        const commander = s.units.find((u) => u.side === side && u.commander);
        if (commander && !isActive(commander)) {
          return { winner: opponentOf(s, side), reason: `commander_${commander.fate}` };
        }
        if (!s.units.some((u) => u.side === side && isActive(u))) return { winner: opponentOf(s, side), reason: 'rout' };
      }
      if (x.castleKey && s.units.some((u) => isActive(u) && u.side === x.attacker && u.pos === x.castleKey)) {
        return { winner: x.attacker, reason: 'castle' };
      }
      return null;
    },
    maxTurns: ctx.cfg.maxDays,
    timeoutWinner: null, // set per battle in createFieldBattle
  };
}

export interface FieldBattle {
  ctx: FieldContext;
  rules: TurnRules<FieldUnit, FieldExtra>;
  initial: FieldState;
  engine: TurnEngine<FieldUnit, FieldExtra>;
  seed: number;
}

/** Build a ready-to-play battle from a scenario. The defender wins if time runs out. */
export function createFieldBattle(
  scenario: FieldScenarioSpec,
  data: RtkData,
  cfg: Partial<FieldConfig> = {},
  seed = scenario.seed ?? 1,
): FieldBattle {
  const config: FieldConfig = { ...DEFAULT_FIELD_CONFIG, ...cfg, maxDays: scenario.maxDays ?? cfg.maxDays ?? DEFAULT_FIELD_CONFIG.maxDays };
  const grid = new HexGrid(scenario.map, data.terrains);
  const ctx: FieldContext = { grid, data, cfg: config };
  const units: FieldUnit[] = scenario.units.map((spec) => {
    const off = data.officers[spec.officerId];
    if (!off) throw new Error(`unknown officer ${spec.officerId}`);
    if (!data.unitTypes[spec.unitType]) throw new Error(`unknown unit type ${spec.unitType}`);
    const pos = fromTuple(spec.pos);
    if (!grid.inBounds(pos)) throw new Error(`${spec.officerId} starts outside the map`);
    return {
      id: spec.officerId,
      officerId: spec.officerId,
      name: off.name,
      glyph: spec.glyph ?? off.name.slice(0, 1),
      stats: { ...off.stats },
      side: spec.side,
      unitType: spec.unitType,
      pos: hexKey(pos),
      troops: spec.troops,
      maxTroops: spec.troops,
      morale: spec.morale ?? config.startMorale,
      sp: off.stats.int,
      commander: !!spec.commander,
      confused: 0,
      fate: 'active',
      behaviour: spec.behaviour ?? 'aggressive',
      guardPos: spec.guardPos ? hexKey(fromTuple(spec.guardPos)) : undefined,
      acted: false,
      alive: true,
    };
  });
  const keys = new Set<string>();
  for (const u of units) {
    if (keys.has(u.pos)) throw new Error(`two units start on ${u.pos}`);
    keys.add(u.pos);
  }
  const initial: FieldState = {
    turn: 1,
    sides: scenario.sides,
    activeSide: 0,
    units,
    pendingMove: null,
    outcome: null,
    rngState: seed >>> 0,
    extra: {
      attacker: scenario.attacker,
      defender: scenario.defender,
      day: 1,
      weather: 'sunny',
      wind: 0,
      fires: {},
      supplies: { ...scenario.supplies },
      gates: Object.fromEntries((scenario.gates ?? []).map((g) => [hexKey(fromTuple(g.pos)), g.hp])),
      castleKey: scenario.castle ? hexKey(fromTuple(scenario.castle)) : null,
      retreatHexes: Object.fromEntries(Object.entries(scenario.retreat ?? {}).map(([side, hs]) => [side, hs.map((h) => hexKey(fromTuple(h)))])),
      captured: [],
      duels: [],
      messages: [],
    },
  };
  const rules = { ...createFieldRules(ctx), timeoutWinner: scenario.defender };
  return { ctx, rules, initial, engine: new TurnEngine(initial, rules, seed), seed };
}
