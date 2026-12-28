/**
 * A chapter battle: the 三國線 field rules (troops = HP, counters, tactics,
 * fire, duels) with 戰棋線 additions layered on top — levels and experience
 * during the fight, class upgrades, villages, treasure drops, reinforcements,
 * scripted talk and chapter objectives.
 */
import { type HexTuple, fromTuple, hexDistance, hexKey, hexNeighbors, parseHexKey } from '@battle-forge/hexgrid';
import {
  DEFAULT_FIELD_CONFIG,
  type FieldContext,
  type FieldExtra,
  type FieldScenarioSpec,
  type FieldState,
  type FieldUnit,
  type OfficerSpec,
  type RtkData,
  type UnitTypeSpec,
  attackTargets,
  createFieldBattle,
  extraStrike,
  forecast,
  isActive,
} from '@battle-forge/rtk-rules';
import { type TurnRules, TurnEngine } from '@battle-forge/turnkit';
import { DEFAULT_ITEMS, DEFAULT_LINE_SPIRITS, DEFAULT_MODULES, DIFFICULTIES, SPIRITS } from './defaults.ts';
import { type Growable, classOf, effectiveStats, gainExp, knownTactics, maxSp, maxTroops, moveOf } from './growth.ts';
import type { ChapterSpec, EnemySpec, ItemSpec, Line, ModuleId, RosterOfficer, SrpgModules, SrpgPack, SrpgSave } from './types.ts';

/** Module settings with defaults filled in; a chapter may switch modules on or off for itself. */
export function modulesOf(pack: SrpgPack, chapter?: ChapterSpec | null): Required<SrpgModules> {
  const m = pack.rules.modules ?? {};
  const out = Object.fromEntries(
    (Object.keys(DEFAULT_MODULES) as ModuleId[]).map((k) => [k, { ...DEFAULT_MODULES[k], ...(m[k] ?? {}) }]),
  ) as Required<SrpgModules>;
  for (const [k, on] of Object.entries(chapter?.modules ?? {}) as Array<[ModuleId, boolean | undefined]>) {
    if (on !== undefined && out[k]) (out[k] as { on: boolean }).on = on;
  }
  return out;
}

/** The 精神指令 an officer knows: the pack's list, else the class line's default. */
export function spiritsOf(pack: SrpgPack, officerId: string, classId: string): string[] {
  const own = pack.spirits?.[officerId];
  const list = own ?? DEFAULT_LINE_SPIRITS[pack.classes[classId]?.line ?? ''] ?? [];
  return list.filter((id) => SPIRITS[id]);
}

export interface SpiritEffects {
  sureHit?: boolean;
  valor?: boolean;
  dodge?: boolean;
  guard?: boolean;
  special?: boolean;
}

/** Officers bonded with `officerId`. */
export function bondedWith(pack: SrpgPack, officerId: string): string[] {
  return (pack.bonds ?? []).flatMap((b) => (b.a === officerId ? [b.b] : b.b === officerId ? [b.a] : []));
}

export const PLAYER = 'player';
export const ENEMY = 'enemy';

/** 戰棋線 bookkeeping kept inside the battle state, so undo and replay carry it. */
export interface SrpgExtra {
  /** Unit id -> level / experience / class (players change during the fight). */
  levels: Record<string, number>;
  exp: Record<string, number>;
  classes: Record<string, string>;
  /** Experience earned this chapter, for the result screen. */
  gained: Record<string, number>;
  levelUps: Array<{ unit: string; level: number; classId: string; upgraded: boolean }>;
  /** Unit id -> officer id (generic soldiers share an officer). */
  officerOf: Record<string, string>;
  drops: Record<string, string>;
  /** Treasures picked up (drops and villages). */
  found: string[];
  gold: number;
  /** Village hex keys visited in this battle. */
  visited: string[];
  /** Turns whose reinforcements / talk already ran. */
  reinforced: number[];
  talked: number[];
  /** Story lines waiting for the UI to show (speaker, text). */
  script: Line[];
  /** 氣力 per unit (modules.will). */
  will: Record<string, number>;
  /** 精神指令 uses left this chapter (modules.spirit). */
  spiritLeft: Record<string, number>;
  /** Active 精神 effects. */
  effects: Record<string, SpiritEffects>;
  /** 詠唱 in progress: goes off at the start of the caster's side's turn `due` or later. */
  chants: Array<{ caster: string; tactic: string; target: string; due: number }>;
  /** Chapter events already fired, and flags set in this battle. */
  fired?: string[];
  flags?: string[];
  /** Consumables left (start = the save's counts); missing in battles saved before items. */
  items?: Record<string, number>;
  /** Strategy points each unit starts with: the cap for 豆. */
  spMax?: Record<string, number>;
}

/** The pack's consumables (DEFAULT_ITEMS when it lists none). */
export const itemsOf = (pack: SrpgPack): Record<string, ItemSpec> => pack.items ?? DEFAULT_ITEMS;

/** Hexes (unit ids) a unit can use an item on: itself and adjacent friendly units. */
export function itemTargets(s: FieldState, u: FieldUnit): string[] {
  const here = parseHexKey(u.pos);
  return s.units
    .filter((o) => isActive(o) && o.side === u.side && (o.id === u.id || hexDistance(here, parseHexKey(o.pos)) === 1))
    .map((o) => o.id);
}

/** Whether an item would do anything for this unit (no healing at full troops, etc.). */
export function itemUseful(pack: SrpgPack, s: FieldState, item: string, target: FieldUnit): boolean {
  const it = itemsOf(pack)[item];
  if (!it) return false;
  const x = srpgOf(s);
  switch (it.effect) {
    case 'heal':
      return target.troops < target.maxTroops;
    case 'sp':
      return target.sp < (x.spMax?.[target.id] ?? target.sp + 1);
    case 'morale':
      return target.morale < 100;
    case 'cure':
      return target.confused > 0;
  }
}

export type SrpgFieldExtra = FieldExtra & { srpg: SrpgExtra };
export type SrpgState = FieldState & { extra: SrpgFieldExtra };

export interface SrpgBattle {
  pack: SrpgPack;
  chapter: ChapterSpec;
  ctx: FieldContext;
  rules: TurnRules<FieldUnit, FieldExtra>;
  initial: FieldState;
  engine: TurnEngine<FieldUnit, FieldExtra>;
  seed: number;
  /** Deployed roster officers, in start-hex order. */
  deployed: string[];
}

export const srpgOf = (s: FieldState): SrpgExtra => (s.extra as SrpgFieldExtra).srpg;

/** Unit types are per unit (class + move bonus + learned tactics), registered on demand. */
function typeId(unitId: string, classId: string, level: number) {
  return `${classId}@${unitId}@${level}`;
}

function ensureType(pack: SrpgPack, data: RtkData, lineOf: Map<string, string>, unitId: string, g: Growable): string {
  const id = typeId(unitId, g.classId, g.level);
  if (data.unitTypes[id]) return id;
  const c = classOf(pack, g.classId);
  const t: UnitTypeSpec = {
    id,
    name: c.name,
    move: moveOf(pack, g),
    moveType: c.moveType,
    minRange: c.minRange,
    maxRange: c.maxRange,
    attack: c.attack,
    defense: c.defense,
    siege: c.siege,
    spriteAssetId: c.spriteAssetId,
    tactics: knownTactics(pack, g),
    counters: {},
  };
  data.unitTypes[id] = t;
  lineOf.set(id, c.line);
  // Counters are per line; fill both directions against every type already registered.
  const lines = pack.lines;
  for (const [otherId, otherLine] of lineOf) {
    const other = data.unitTypes[otherId];
    const mine = lines[c.line]?.counters?.[otherLine];
    const theirs = lines[otherLine]?.counters?.[c.line];
    if (mine !== undefined) t.counters![otherId] = mine;
    if (theirs !== undefined) other.counters![id] = theirs;
  }
  return id;
}

interface BattleUnitPlan {
  id: string;
  side: string;
  growable: Growable;
  pos: HexTuple;
  name: string;
  glyph?: string;
  behaviour?: EnemySpec['behaviour'];
  guardPos?: HexTuple;
  commander: boolean;
}

function enemyPlan(pack: SrpgPack, e: EnemySpec, commanders: Set<string>, levelOffset = 0): BattleUnitPlan {
  const off = pack.officers[e.officerId];
  if (!off) throw new Error(`unknown officer ${e.officerId}`);
  const level = Math.max(1, Math.min(pack.rules.levelCap, e.level + levelOffset));
  return {
    id: e.id,
    side: e.side ?? ENEMY,
    growable: { officerId: e.officerId, classId: e.classId, level, treasures: e.treasures },
    pos: e.pos,
    name: off.name,
    glyph: e.glyph,
    behaviour: e.behaviour,
    guardPos: e.guardPos,
    commander: commanders.has(e.id),
  };
}

/** Free hex at or nearest to `want` (breadth-first, deterministic). */
function freeHexNear(s: FieldState, ctx: FieldContext, want: HexTuple): string | null {
  const start = fromTuple(want);
  const taken = new Set(s.units.filter(isActive).map((u) => u.pos));
  const seen = new Set([hexKey(start)]);
  const queue = [start];
  while (queue.length) {
    const h = queue.shift()!;
    const k = hexKey(h);
    if (ctx.grid.inBounds(h) && !taken.has(k) && !(ctx.grid.terrainAt(h)?.water) && Object.keys(ctx.grid.terrainAt(h)?.moveCost ?? {}).length) return k;
    for (const n of hexNeighbors(h)) {
      const nk = hexKey(n);
      if (!seen.has(nk) && ctx.grid.inBounds(n)) {
        seen.add(nk);
        queue.push(n);
      }
    }
  }
  return null;
}

function makeFieldUnit(pack: SrpgPack, ctx: FieldContext, lineOf: Map<string, string>, p: BattleUnitPlan, pos: string, cfgMorale: number): FieldUnit {
  const stats = effectiveStats(pack, p.growable);
  const troops = maxTroops(pack, p.growable);
  return {
    id: p.id,
    officerId: p.id,
    name: p.name,
    glyph: p.glyph ?? p.name.slice(0, 1),
    stats,
    side: p.side,
    unitType: ensureType(pack, ctx.data, lineOf, p.id, p.growable),
    pos,
    troops,
    maxTroops: troops,
    morale: cfgMorale,
    sp: maxSp(pack, p.growable),
    commander: p.commander,
    confused: 0,
    fate: 'active',
    behaviour: p.behaviour ?? 'aggressive',
    guardPos: p.guardPos ? hexKey(fromTuple(p.guardPos)) : undefined,
    acted: false,
    alive: true,
  };
}

export function deployableOfficers(save: SrpgSave): RosterOfficer[] {
  return save.roster.filter((r) => r.status === 'ok');
}

/** Check a deployment before the battle: forced officers in, cap respected, everyone alive. */
export function validateDeployment(pack: SrpgPack, save: SrpgSave, chapter: ChapterSpec, deploy: string[]): string[] {
  const errs: string[] = [];
  const ok = new Set(deployableOfficers(save).map((r) => r.officerId));
  if (new Set(deploy).size !== deploy.length) errs.push('同一名武將不能出擊兩次');
  for (const id of deploy) if (!ok.has(id)) errs.push(`${pack.officers[id]?.name ?? id}不能出擊`);
  for (const id of chapter.forced) if (ok.has(id) && !deploy.includes(id)) errs.push(`${pack.officers[id]?.name ?? id}必須出擊`);
  const cap = Math.min(chapter.deployCap, chapter.starts.length);
  if (deploy.length > cap) errs.push(`最多出擊 ${cap} 人`);
  if (!deploy.length) errs.push('至少要出擊 1 人');
  return errs;
}

/** Default deployment: forced officers, then the highest levels, up to the cap. */
export function suggestDeployment(save: SrpgSave, chapter: ChapterSpec): string[] {
  const cap = Math.min(chapter.deployCap, chapter.starts.length);
  const ok = deployableOfficers(save);
  const out = chapter.forced.filter((id) => ok.some((r) => r.officerId === id));
  for (const r of [...ok].sort((a, b) => b.level - a.level || a.officerId.localeCompare(b.officerId))) {
    if (out.length >= cap) break;
    if (!out.includes(r.officerId)) out.push(r.officerId);
  }
  return out;
}

function commanderIds(chapter: ChapterSpec): Set<string> {
  const o = chapter.objective;
  return new Set(o.kind === 'defeat' ? o.units : o.kind === 'survive' ? (o.orDefeat ?? []) : []);
}

export function createSrpgBattle(pack: SrpgPack, save: SrpgSave, chapter: ChapterSpec, deploy: string[], seed = chapter.seed ?? 1): SrpgBattle {
  const errs = validateDeployment(pack, save, chapter, deploy);
  if (errs.length) throw new Error(errs.join('；'));
  const cfg = { ...DEFAULT_FIELD_CONFIG, ...pack.rules.field, troopScaling: false, maxDays: chapter.maxDays };
  const commanders = commanderIds(chapter);
  const diff = DIFFICULTIES[save.difficulty ?? 'normal'];
  /** Enemy stats and troops after the difficulty adjustment. */
  const statsFor = (p: BattleUnitPlan) => {
    const st = effectiveStats(pack, p.growable);
    if (p.side === PLAYER) return st;
    return { ...st, lead: Math.max(1, st.lead + diff.enemyStats), war: Math.max(1, st.war + diff.enemyStats), int: Math.max(1, st.int + diff.enemyStats) };
  };
  const troopsFor = (p: BattleUnitPlan) => (p.side === PLAYER ? maxTroops(pack, p.growable) : Math.max(1, Math.round(maxTroops(pack, p.growable) * diff.enemyTroops)));
  const plans: BattleUnitPlan[] = [
    ...deploy.map((id, i): BattleUnitPlan => {
      const r = save.roster.find((x) => x.officerId === id)!;
      return { id, side: PLAYER, growable: r, pos: chapter.starts[i], name: pack.officers[id].name, commander: false };
    }),
    ...chapter.enemies.map((e) => enemyPlan(pack, e, commanders, diff.enemyLevel)),
  ];
  const ids = new Set<string>();
  for (const p of plans) {
    if (ids.has(p.id)) throw new Error(`duplicate unit id ${p.id}`);
    ids.add(p.id);
  }
  // Placeholder data for createFieldBattle; the real per-unit types and officers are filled below.
  const data: RtkData = { terrains: pack.terrains, unitTypes: {}, tactics: pack.tactics, officers: {} };
  const lineOf = new Map<string, string>();
  const officers: Record<string, OfficerSpec> = {};
  for (const p of plans) {
    officers[p.id] = { id: p.id, name: p.name, stats: statsFor(p) };
    ensureType(pack, data, lineOf, p.id, p.growable);
  }
  data.officers = officers;
  const scenario: FieldScenarioSpec = {
    id: chapter.id,
    name: chapter.title,
    map: chapter.map,
    attacker: PLAYER,
    defender: ENEMY,
    sides: [PLAYER, ENEMY],
    units: plans.map((p) => ({
      officerId: p.id,
      unitType: typeId(p.id, p.growable.classId, p.growable.level),
      troops: troopsFor(p),
      side: p.side,
      pos: p.pos,
      commander: p.commander,
      behaviour: p.behaviour,
      guardPos: p.guardPos,
      glyph: p.glyph,
    })),
    // 戰棋線 has no rations.
    supplies: { [PLAYER]: 1e9, [ENEMY]: 1e9 },
    gates: chapter.gates,
    maxDays: chapter.maxDays,
    seed,
  };
  const base = createFieldBattle(scenario, data, cfg, seed);
  const ctx = base.ctx;
  const mods = modulesOf(pack, chapter);
  const strategistId = mods.strategist.on && save.strategist && deploy.includes(save.strategist) ? save.strategist : null;
  ctx.hooks = {
    modify: (s, u, posKey) => {
      const x = srpgOf(s);
      const officer = x.officerOf[u.id] ?? u.id;
      let lead = 0;
      let war = 0;
      let damageMul = 1;
      if (mods.bonds.on) {
        const friends = new Set(bondedWith(pack, officer));
        if (friends.size) {
          const here = parseHexKey(posKey);
          const n = s.units.filter((o) => o.id !== u.id && o.side === u.side && isActive(o) && friends.has(x.officerOf[o.id] ?? o.id) && hexDistance(here, parseHexKey(o.pos)) === 1).length;
          const k = Math.min(n, mods.bonds.maxAllies);
          lead += k * mods.bonds.lead;
          war += k * mods.bonds.war;
        }
      }
      if (mods.favoredTerrain.on) {
        const t = ctx.grid.terrainIdAt(parseHexKey(posKey));
        if (t && pack.favored?.[officer]?.includes(t)) damageMul *= mods.favoredTerrain.damageMul;
      }
      if (mods.command.on) {
        const isCommander = (o: FieldUnit) => (o.side === PLAYER ? pack.rules.lords.includes(x.officerOf[o.id] ?? o.id) : o.commander);
        if (!isCommander(u)) {
          const here = parseHexKey(posKey);
          if (s.units.some((o) => o.id !== u.id && o.side === u.side && isActive(o) && isCommander(o) && hexDistance(here, parseHexKey(o.pos)) <= mods.command.range)) {
            lead += mods.command.lead;
            war += mods.command.war;
          }
        }
      }
      let hit = 0;
      let avoid = 0;
      let damageTakenMul = 1;
      if (mods.will.on) damageMul *= 1 + ((x.will?.[u.id] ?? mods.will.start) - 100) / 250;
      const fx = x.effects?.[u.id];
      if (fx) {
        if (fx.sureHit) hit = 999;
        if (fx.valor) damageMul *= 2;
        if (fx.special) damageMul *= mods.will.specialMul;
        if (fx.dodge) avoid = 999;
        if (fx.guard) damageTakenMul = 0.25;
      }
      damageMul = Math.round(damageMul * 1000) / 1000;
      return lead || war || hit || avoid || damageMul !== 1 || damageTakenMul !== 1 ? { lead, war, damageMul, hit, avoid, damageTakenMul } : null;
    },
    extraTactics: (s, u) => {
      if (!strategistId || u.side !== PLAYER || u.id === strategistId) return [];
      const adv = s.units.find((o) => o.id === strategistId);
      return adv && isActive(adv) ? (ctx.data.unitTypes[adv.unitType]?.tactics ?? []) : [];
    },
  };
  const initial = structuredClone(base.initial);
  for (const u of initial.units) {
    const p = plans.find((x) => x.id === u.id)!;
    u.sp = maxSp(pack, p.growable);
  }
  const srpg: SrpgExtra = {
    levels: Object.fromEntries(plans.map((p) => [p.id, p.growable.level])),
    exp: Object.fromEntries(plans.filter((p) => p.side === PLAYER).map((p) => [p.id, save.roster.find((r) => r.officerId === p.id)!.exp])),
    classes: Object.fromEntries(plans.map((p) => [p.id, p.growable.classId])),
    gained: {},
    levelUps: [],
    officerOf: Object.fromEntries(plans.map((p) => [p.id, p.growable.officerId])),
    drops: Object.fromEntries(chapter.enemies.filter((e) => e.drop).map((e) => [e.id, e.drop!])),
    found: [],
    gold: 0,
    visited: [],
    reinforced: [],
    talked: [],
    script: [],
    will: {},
    spiritLeft: {},
    effects: {},
    chants: [],
    items: { ...(save.items ?? {}) },
    fired: [],
    flags: [],
    spMax: Object.fromEntries(initial.units.map((u) => [u.id, u.sp])),
  };
  (initial.extra as SrpgFieldExtra).srpg = srpg;
  const modsEarly = modulesOf(pack, chapter);
  for (const p of plans) {
    if (modsEarly.will.on) srpg.will[p.id] = modsEarly.will.start;
    if (modsEarly.spirit.on && p.side === PLAYER) srpg.spiritLeft[p.id] = modsEarly.spirit.uses;
  }
  initial.extra.messages = [];

  const treasuresOfUnit = (id: string) => (save.roster.find((r) => r.officerId === id)?.treasures ?? {});
  const villageAt = (key: string) =>
    (chapter.villages ?? []).find((v) => hexKey(fromTuple(v.hex)) === key && !save.visited.includes(`${chapter.id}:${key}`));

  /** Fire chapter events whose trigger holds now; `turn` is set at the start of a player turn. */
  const fireEvents = (s: FieldState, turn: number | null) => {
    const x = srpgOf(s);
    if (!chapter.events?.length || !x.fired) return;
    const flags = new Set([...(save.flags ?? []), ...(x.flags ?? [])]);
    for (const ev of chapter.events) {
      if (x.fired.includes(ev.id)) continue;
      if (ev.ifFlag && !flags.has(ev.ifFlag)) continue;
      const on = ev.on;
      let hit = false;
      if (on.kind === 'turn') hit = turn !== null && turn >= on.turn;
      else if (on.kind === 'defeated') hit = s.units.some((u) => (u.id === on.unit || x.officerOf[u.id] === on.unit) && !isActive(u));
      else {
        const c = fromTuple(on.hex);
        const side = on.side === 'enemy' ? ENEMY : PLAYER;
        hit = s.units.some(
          (u) => u.side === side && isActive(u) && s.pendingMove?.unitId !== u.id && hexDistance(parseHexKey(u.pos), c) <= (on.radius ?? 0),
        );
      }
      if (!hit) continue;
      x.fired.push(ev.id);
      if (ev.lines) x.script.push(...ev.lines.filter((l) => l.text.trim()));
      if (ev.weather) {
        s.extra.weather = ev.weather;
        s.extra.messages.push(`天候轉為${ev.weather === 'rain' ? '雨' : ev.weather === 'cloudy' ? '陰' : '晴'}。`);
      }
      if (ev.setFlag && !x.flags!.includes(ev.setFlag)) {
        x.flags!.push(ev.setFlag);
        flags.add(ev.setFlag);
      }
    }
  };

  const rules: TurnRules<FieldUnit, FieldExtra> = {
    ...base.rules,
    isFreeAction: (action) => action === 'spirit',
    ...(mods.ct.on
      ? {
          ctSpeed: (_s: FieldState, u: FieldUnit) => (ctx.data.unitTypes[u.unitType]?.move ?? 4) * 2 + Math.floor(u.stats.war / 25),
          ctTicksPerTurn: mods.ct.ticksPerTurn,
          ctSkip: (_s: FieldState, u: FieldUnit) => {
            if (u.confused <= 0) return false;
            return true;
          },
        }
      : {}),
    canAct: (s, u, action, target, d) => {
      if (action === 'visit') return u.side === PLAYER && !!villageAt(u.pos) && !srpgOf(s).visited.includes(u.pos);
      if (action === 'spirit') {
        const x = srpgOf(s);
        const id = (d as { spirit?: string } | undefined)?.spirit ?? '';
        const sp = SPIRITS[id];
        if (!mods.spirit.on || u.side !== PLAYER || !sp || (x.spiritLeft[u.id] ?? 0) <= 0) return false;
        if (!spiritsOf(pack, x.officerOf[u.id] ?? u.id, x.classes[u.id]).includes(id)) return false;
        const fx = x.effects[u.id] ?? {};
        return sp.kind === 'focus' ? true : !fx[sp.kind];
      }
      if (action === 'special') {
        const x = srpgOf(s);
        return mods.will.on && (x.will[u.id] ?? 0) >= mods.will.specialAt && base.rules.canAct!(s, u, 'attack', target, d);
      }
      if (action === 'retreat') return false;
      if (action === 'item') {
        const id = (d as { item?: string } | undefined)?.item ?? '';
        const t = s.units.find((o) => o.id === target);
        return u.side === PLAYER && !!itemsOf(pack)[id] && (srpgOf(s).items?.[id] ?? 0) > 0 && !!t && itemTargets(s, u).includes(t.id) && itemUseful(pack, s, id, t);
      }
      return base.rules.canAct!(s, u, action, target, d);
    },
    applyAction: (s, u, action, target, d, rng) => {
      const x = srpgOf(s);
      if (action === 'visit') {
        const v = villageAt(u.pos)!;
        x.visited.push(u.pos);
        if (v.treasure) x.found.push(v.treasure);
        if (v.gold) x.gold += v.gold;
        s.extra.messages.push(`${u.name}拜訪村莊：${v.text}`);
        award(s, u, pack.rules.exp.support);
        return;
      }
      if (action === 'item') {
        const it = itemsOf(pack)[(d as { item: string }).item];
        const t = s.units.find((o) => o.id === target)!;
        x.items![it.id] -= 1;
        let what = '';
        if (it.effect === 'heal') {
          const n = Math.min(t.maxTroops - t.troops, Math.max(1, Math.ceil(t.maxTroops * it.amount)));
          t.troops += n;
          what = `兵力 +${n}`;
        } else if (it.effect === 'sp') {
          const cap = x.spMax?.[t.id] ?? t.sp + it.amount;
          const n = Math.min(cap - t.sp, it.amount);
          t.sp += n;
          what = `策略 +${n}`;
        } else if (it.effect === 'morale') {
          const n = Math.min(100 - t.morale, it.amount);
          t.morale += n;
          what = `士氣 +${n}`;
        } else {
          t.confused = 0;
          what = '解除混亂';
        }
        s.extra.messages.push(`${u.name}${t.id === u.id ? '' : `對${t.name}`}使用${it.name}：${what}。`);
        award(s, u, pack.rules.exp.support);
        return;
      }
      if (action === 'spirit') {
        const sp = SPIRITS[(d as { spirit: string }).spirit];
        x.spiritLeft[u.id] -= 1;
        const fx = (x.effects[u.id] ??= {});
        if (sp.kind === 'focus') {
          if (mods.will.on) x.will[u.id] = Math.min(mods.will.max, (x.will[u.id] ?? mods.will.start) + 15);
          else u.morale = Math.min(100, u.morale + 15);
        } else fx[sp.kind] = true;
        s.extra.messages.push(`${u.name}使用精神「${sp.name}」：${sp.text}。`);
        return;
      }
      if (action === 'special') {
        (x.effects[u.id] ??= {}).special = true;
        x.will[u.id] = (x.will[u.id] ?? 0) - mods.will.specialCost;
        s.extra.messages.push(`${u.name}發動必殺！`);
        action = 'attack';
      }
      if (action === 'tactic' && mods.chant.on) {
        const t = pack.tactics[(d as { tactic: string }).tactic];
        if (t && !t.friendly) {
          u.sp -= t.cost;
          x.chants.push({ caster: u.id, tactic: t.id, target: target!, due: s.turn + 1 });
          s.extra.messages.push(`${u.name}開始詠唱${t.name}，下回合在那一格發動。`);
          return;
        }
      }
      const before = new Map(s.units.map((o) => [o.id, { troops: o.troops, active: isActive(o), morale: o.morale, confused: o.confused }]));
      base.rules.applyAction(s, u, action, target, d, rng);
      if (action === 'attack') {
        // One-shot effects are used up by this exchange (both sides).
        for (const id of [u.id, target ?? '']) {
          const fx = x.effects[id];
          if (fx) {
            delete fx.sureHit;
            delete fx.valor;
            delete fx.special;
          }
        }
        if (mods.will.on) {
          const cap = (id: string, add: number) => (x.will[id] = Math.max(0, Math.min(mods.will.max, (x.will[id] ?? mods.will.start) + add)));
          let kills = 0;
          for (const o of s.units) {
            const b = before.get(o.id);
            if (!b) continue;
            if (o.side !== u.side && b.active && !isActive(o)) kills++;
            if (o.troops < b.troops) cap(o.id, o.id === u.id ? 1 : 2);
          }
          cap(u.id, 2 + kills * 5);
        }
      }
      let enemyLoss = 0;
      let kills = 0;
      let bossKills = 0;
      let support = 0;
      let targetLevel = x.levels[u.id];
      const victim = s.units.find((o) => o.id === target) ?? s.units.find((o) => o.pos === target && o.id !== u.id);
      if (victim) targetLevel = x.levels[victim.id] ?? targetLevel;
      for (const o of s.units) {
        const b = before.get(o.id);
        if (!b) continue;
        if (o.side !== u.side) {
          enemyLoss += Math.max(0, b.troops - o.troops);
          if (b.confused < o.confused) support += 1;
          if (b.active && !isActive(o)) {
            kills += 1;
            if (o.commander) bossKills += 1;
            if (u.side === PLAYER && x.drops[o.id]) {
              x.found.push(x.drops[o.id]);
              s.extra.messages.push(`${u.name}得到了${pack.treasures[x.drops[o.id]]?.name ?? x.drops[o.id]}！`);
            }
          }
        } else if (o.troops > b.troops || o.morale > b.morale) support += 1;
      }
      const ex = pack.rules.exp;
      const factor = Math.max(0.25, Math.min(2.5, 1 + (targetLevel - x.levels[u.id]) * 0.1));
      if (u.side === PLAYER) {
        let gain = 0;
        if (action === 'attack' || action === 'duel') gain = ex.attack;
        else if (action === 'gate') gain = Math.round(ex.attack / 2);
        else if (action === 'tactic') gain = enemyLoss > 0 || support > 0 ? ex.tactic : 1;
        if (support && !enemyLoss) gain = Math.max(gain, ex.support);
        if (victim && enemyLoss) gain += Math.round((20 * enemyLoss) / Math.max(1, victim.maxTroops));
        gain += kills * ex.kill + bossKills * ex.commanderKill;
        award(s, u, Math.round(gain * factor));
      }
      // 援護攻擊: one adjacent ally who can reach the target strikes once more.
      if (mods.assist.on && action === 'attack' && victim && isActive(victim) && isActive(u)) {
        const helpers = s.units
          .filter((o) => o.id !== u.id && o.side === u.side && isActive(o) && o.confused === 0 && hexDistance(parseHexKey(o.pos), parseHexKey(victim.pos)) === 1 && attackTargets(ctx, s, o).some((t) => t.id === victim.id))
          .map((o) => ({ o, dmg: forecast(ctx, s, o, victim).damage }))
          .sort((a, b) => b.dmg - a.dmg || a.o.id.localeCompare(b.o.id));
        const h = helpers[0]?.o;
        if (h) {
          const wasActive = isActive(victim);
          extraStrike(ctx, s, h, victim, mods.assist.ratio, rng, '援護攻擊');
          if (h.side === PLAYER) award(s, h, mods.assist.exp + (wasActive && !isActive(victim) ? pack.rules.exp.kill : 0));
          if (wasActive && !isActive(victim) && h.side === PLAYER && x.drops[victim.id] && !x.found.includes(x.drops[victim.id])) {
            x.found.push(x.drops[victim.id]);
            s.extra.messages.push(`${h.name}得到了${pack.treasures[x.drops[victim.id]]?.name ?? x.drops[victim.id]}！`);
          }
        }
      }
      // The defender earns a little for striking back.
      if (victim && victim.side === PLAYER && isActive(victim) && action === 'attack') {
        const dealt = before.get(u.id)!.troops - u.troops;
        if (dealt > 0) award(s, victim, Math.round(ex.counter * Math.max(0.25, Math.min(2.5, 1 + (x.levels[u.id] - x.levels[victim.id]) * 0.1))) + (isActive(u) ? 0 : ex.kill));
      }
    },
    onPhaseStart: (s, side, rng) => {
      base.rules.onPhaseStart?.(s, side, rng);
      // 詠唱 that is due goes off now, on whatever stands on the target hex.
      const xs = srpgOf(s);
      for (const c of [...(xs.chants ?? [])]) {
        const caster = s.units.find((o) => o.id === c.caster);
        if (!caster || caster.side !== side || s.turn < c.due) continue;
        xs.chants.splice(xs.chants.indexOf(c), 1);
        if (!isActive(caster) || caster.confused > 0) {
          s.extra.messages.push(`${caster.name}的詠唱中斷了。`);
          continue;
        }
        const t = pack.tactics[c.tactic];
        const id = `${c.tactic}~chant`;
        if (!ctx.data.tactics[id]) ctx.data.tactics[id] = { ...t, id, power: Math.round(t.power * mods.chant.powerMul) };
        const pre = new Map(s.units.map((o) => [o.id, { troops: o.troops, active: isActive(o) }]));
        caster.sp += t.cost;
        s.extra.messages.push(`${caster.name}詠唱完成：`);
        base.rules.applyAction(s, caster, 'tactic', c.target, { tactic: id }, rng);
        if (caster.side === PLAYER) {
          let loss = 0;
          let kills = 0;
          for (const o of s.units) {
            const b = pre.get(o.id);
            if (!b || o.side === caster.side) continue;
            loss += Math.max(0, b.troops - o.troops);
            if (b.active && !isActive(o)) kills++;
          }
          award(s, caster, (loss ? pack.rules.exp.tactic : 1) + kills * pack.rules.exp.kill);
        }
      }
      for (const u of s.units) {
        const fx = srpgOf(s).effects?.[u.id];
        if (u.side === side && fx) {
          delete fx.dodge;
          delete fx.guard;
        }
      }
      if (side !== PLAYER) return;
      const x = srpgOf(s);
      fireEvents(s, s.turn);
      for (const t of chapter.talks ?? []) {
        if (t.turn === s.turn && !x.talked.includes(t.turn)) {
          x.talked.push(t.turn);
          x.script.push(...t.lines);
        }
      }
      for (const r of chapter.reinforcements ?? []) {
        if (r.turn !== s.turn || x.reinforced.includes(r.turn)) continue;
        x.reinforced.push(r.turn);
        if (r.lines) x.script.push(...r.lines);
        for (const e of r.units) {
          const at = freeHexNear(s, ctx, e.pos);
          if (!at) continue;
          const p = enemyPlan(pack, e, commanders, diff.enemyLevel);
          ctx.data.officers[p.id] = { id: p.id, name: p.name, stats: statsFor(p) };
          const fu = makeFieldUnit(pack, ctx, lineOf, p, at, cfg.startMorale);
          fu.stats = statsFor(p);
          fu.troops = fu.maxTroops = troopsFor(p);
          fu.acted = side !== fu.side || !!s.ct;
          s.units.push(fu);
          x.levels[p.id] = p.growable.level;
          x.classes[p.id] = p.growable.classId;
          x.officerOf[p.id] = p.growable.officerId;
          if (mods.will.on) x.will[p.id] = mods.will.start;
          if (e.drop) x.drops[p.id] = e.drop;
          s.extra.messages.push(`${p.name}的援軍出現了！`);
        }
      }
    },
    checkOver: (s) => {
      fireEvents(s, null);
      const players = s.units.filter((u) => u.side === PLAYER);
      for (const u of players) if (pack.rules.lords.includes(u.id) && !isActive(u)) return { winner: ENEMY, reason: 'lord_down' };
      if (!players.some(isActive)) return { winner: ENEMY, reason: 'rout' };
      const foes = s.units.filter((u) => u.side === ENEMY);
      if (!foes.some(isActive) && !(chapter.reinforcements ?? []).some((r) => r.turn > s.turn)) return { winner: PLAYER, reason: 'rout' };
      const o = chapter.objective;
      if (o.kind === 'defeat' && o.units.every((id) => { const t = s.units.find((u) => u.id === id); return t && !isActive(t); }))
        return { winner: PLAYER, reason: 'defeat' };
      if (o.kind === 'survive' && o.orDefeat?.length && o.orDefeat.every((id) => { const t = s.units.find((u) => u.id === id); return t && !isActive(t); }))
        return { winner: PLAYER, reason: 'defeat' };
      if (o.kind === 'reach') {
        const k = hexKey(fromTuple(o.hex));
        if (players.some((u) => isActive(u) && u.pos === k && (!o.units || o.units.includes(u.id)))) return { winner: PLAYER, reason: 'reach' };
      }
      return null;
    },
    maxTurns: chapter.maxDays,
    timeoutWinner: chapter.objective.kind === 'survive' ? PLAYER : ENEMY,
  };

  /** Add experience to a player unit and apply any level-ups at once. */
  function award(s: FieldState, u: FieldUnit, amount: number) {
    if (u.side !== PLAYER || amount <= 0) return;
    const x = srpgOf(s);
    x.gained[u.id] = (x.gained[u.id] ?? 0) + amount;
    const r = gainExp(pack, { level: x.levels[u.id], exp: x.exp[u.id] ?? 0, classId: x.classes[u.id] }, amount);
    x.exp[u.id] = r.exp;
    if (!r.levelsGained) return;
    const g: Growable = { officerId: x.officerOf[u.id], classId: r.classId, level: r.level, treasures: treasuresOfUnit(u.id) };
    const oldG: Growable = { officerId: x.officerOf[u.id], classId: x.classes[u.id], level: x.levels[u.id], treasures: treasuresOfUnit(u.id) };
    const troopGain = maxTroops(pack, g) - maxTroops(pack, oldG);
    const spGain = maxSp(pack, g) - maxSp(pack, oldG);
    x.levels[u.id] = r.level;
    x.classes[u.id] = r.classId;
    u.stats = effectiveStats(pack, g);
    u.maxTroops += troopGain;
    if (isActive(u)) u.troops = Math.min(u.maxTroops, u.troops + Math.max(0, troopGain));
    u.sp += Math.max(0, spGain);
    u.unitType = ensureType(pack, ctx.data, lineOf, u.id, g);
    x.levelUps.push({ unit: u.id, level: r.level, classId: r.classId, upgraded: r.upgradedTo.length > 0 });
    s.extra.messages.push(`${u.name}升到 Lv.${r.level}！`);
    for (const c of r.upgradedTo) s.extra.messages.push(`${u.name}升階為${classOf(pack, c).name}！`);
  }

  const engine = new TurnEngine(initial, rules, seed);
  return { pack, chapter, ctx, rules, initial, engine, seed, deployed: deploy };
}

/** Rebuild a battle from its command log (for loading a save made mid-battle). */
export function replaySrpgBattle(pack: SrpgPack, save: SrpgSave, chapter: ChapterSpec, deploy: string[], seed: number, log: Parameters<TurnEngine['dispatch']>[0][]): SrpgBattle {
  const b = createSrpgBattle(pack, save, chapter, deploy, seed);
  for (const cmd of log) {
    const r = b.engine.dispatch(cmd);
    if (!r.ok) throw new Error(`replay failed at ${JSON.stringify(cmd)}: ${r.reason}`);
  }
  return b;
}

/** Villages a unit standing at `key` could visit now. */
export function canVisit(b: SrpgBattle, unitId: string): boolean {
  const u = b.engine.unit(unitId);
  return !!u && b.rules.canAct!(b.engine.state, u, 'visit', undefined, undefined);
}

/** Distance helper for the UI (objective arrows). */
export function distanceToObjective(b: SrpgBattle, unitId: string): number | null {
  const o = b.chapter.objective;
  const u = b.engine.unit(unitId);
  if (!u || o.kind !== 'reach') return null;
  return hexDistance(parseHexKey(u.pos), fromTuple(o.hex));
}
