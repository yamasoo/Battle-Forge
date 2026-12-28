/** Between chapters: the roster and 輸送隊 carry over; results, shop and equipment. */
import { isActive } from '@battle-forge/rtk-rules';
import { PLAYER, type SrpgBattle, itemsOf, srpgOf } from './battle.ts';
import { DEFAULT_START_ITEMS, SPIRITS } from './defaults.ts';
import { SLOTS, classForLevel, classOf } from './growth.ts';
import type { ChapterSpec, Difficulty, RosterJoin, RosterOfficer, SrpgPack, SrpgSave, TreasureSlot } from './types.ts';

function joinToRoster(pack: SrpgPack, j: RosterJoin): RosterOfficer {
  if (!pack.officers[j.officerId]) throw new Error(`unknown officer ${j.officerId}`);
  return {
    officerId: j.officerId,
    classId: classForLevel(pack, j.classId, j.level),
    level: j.level,
    exp: 0,
    treasures: { ...j.treasures },
    status: 'ok',
    deathQuote: j.deathQuote,
  };
}

export function newSave(pack: SrpgPack, opts: { ironman?: boolean; difficulty?: Difficulty } = {}): SrpgSave {
  return {
    packId: pack.id,
    difficulty: opts.difficulty ?? 'normal',
    chapter: 0,
    roster: pack.startRoster.map((j) => joinToRoster(pack, j)),
    gold: pack.startGold,
    inventory: [],
    items: { ...(pack.startItems ?? DEFAULT_START_ITEMS) },
    ironman: !!opts.ironman,
    visited: [],
    history: [],
  };
}

export interface ChapterReport {
  result: 'win' | 'lose';
  reason: string;
  turns: number;
  /** Per deployed officer. */
  officers: Array<{
    officerId: string;
    name: string;
    expGained: number;
    levelBefore: number;
    levelAfter: number;
    classBefore: string;
    classAfter: string;
    /** 'ok' = stayed, 'retreated' = knocked out (casual), 'dead' = iron-man death. */
    fate: 'ok' | 'retreated' | 'dead';
    deathQuote?: string;
  }>;
  gold: number;
  treasures: string[];
  joined: string[];
}

/**
 * Close a finished battle. A win applies experience, rewards and new officers and
 * moves to the next chapter; a loss keeps the save where it was (retry the chapter).
 */
export function finishChapter(pack: SrpgPack, save: SrpgSave, b: SrpgBattle): { save: SrpgSave; report: ChapterReport } {
  const s = b.engine.state;
  if (!s.outcome) throw new Error('battle is not over');
  const x = srpgOf(s);
  const win = s.outcome.winner === PLAYER;
  const ironman = save.ironman || !!b.chapter.ironman;
  const next = structuredClone(save);
  const report: ChapterReport = { result: win ? 'win' : 'lose', reason: s.outcome.reason, turns: s.turn, officers: [], gold: 0, treasures: [], joined: [] };
  for (const id of b.deployed) {
    const u = s.units.find((o) => o.id === id)!;
    const r = next.roster.find((o) => o.officerId === id)!;
    const down = !isActive(u);
    const dead = win && ironman && down && !pack.rules.lords.includes(id);
    report.officers.push({
      officerId: id,
      name: pack.officers[id].name,
      expGained: x.gained[id] ?? 0,
      levelBefore: r.level,
      levelAfter: win ? x.levels[id] : r.level,
      classBefore: r.classId,
      classAfter: win ? x.classes[id] : r.classId,
      fate: dead ? 'dead' : down ? 'retreated' : 'ok',
      deathQuote: dead ? r.deathQuote : undefined,
    });
    if (!win) continue;
    r.level = x.levels[id];
    r.exp = x.exp[id] ?? r.exp;
    r.classId = x.classes[id];
    if (dead) {
      r.status = 'dead';
      // An iron-man death returns equipment to the 輸送隊.
      for (const slot of SLOTS) {
        const t = r.treasures[slot];
        if (t) next.inventory.push(t);
      }
      r.treasures = {};
    }
  }
  if (win) {
    report.gold = b.chapter.rewards.gold + x.gold;
    report.treasures = [...x.found, ...(b.chapter.rewards.treasures ?? [])];
    next.gold += report.gold;
    next.inventory.push(...report.treasures);
    // Consumables used in a won battle stay used; a lost battle is replayed from the old save.
    if (x.items) next.items = Object.fromEntries(Object.entries(x.items).filter(([, n]) => n > 0));
    for (const key of x.visited) next.visited.push(`${b.chapter.id}:${key}`);
    for (const j of b.chapter.rewards.joins ?? []) {
      if (next.roster.some((r) => r.officerId === j.officerId)) continue;
      next.roster.push(joinToRoster(pack, j));
      report.joined.push(j.officerId);
    }
    // Story flags: those set by chapter events, plus win conditions that held.
    const flags = new Set([...(next.flags ?? []), ...(x.flags ?? [])]);
    for (const w of b.chapter.winFlags ?? []) {
      if (w.withinTurns !== undefined && s.turn > w.withinTurns) continue;
      if (w.survives) {
        const u = s.units.find((o) => o.id === w.survives || x.officerOf[o.id] === w.survives);
        if (!u || !isActive(u)) continue;
      }
      flags.add(w.flag);
    }
    if (flags.size) next.flags = [...flags];
    next.chapter = nextChapterIndex(pack, b.chapter, next.chapter, flags);
  }
  next.history.push({ chapter: b.chapter.id, result: win ? 'win' : 'lose', turns: s.turn });
  return { save: next, report };
}

/**
 * Index of the chapter after a won `chapter` (played at index `at`): the first branch whose
 * flag test passes, else the next chapter in order. An ending chapter finishes the story.
 */
export function nextChapterIndex(pack: SrpgPack, chapter: ChapterSpec, at: number, flags: Set<string>): number {
  if (chapter.ending) return pack.chapters.length;
  for (const br of chapter.next ?? []) {
    if (br.ifFlag && !flags.has(br.ifFlag)) continue;
    if (br.unlessFlag && flags.has(br.unlessFlag)) continue;
    const i = pack.chapters.findIndex((c) => c.id === br.chapter);
    if (i >= 0) return i;
  }
  return Math.min(pack.chapters.length, at + 1);
}

export function currentChapter(pack: SrpgPack, save: SrpgSave) {
  return pack.chapters[save.chapter] ?? null;
}

/** Shop stock before the current chapter. */
export function shopStock(pack: SrpgPack, save: SrpgSave): string[] {
  return (currentChapter(pack, save)?.shop ?? []).filter((id) => pack.treasures[id]?.price !== undefined);
}

export function buy(pack: SrpgPack, save: SrpgSave, treasureId: string): SrpgSave {
  const t = pack.treasures[treasureId];
  if (!t || t.price === undefined || !shopStock(pack, save).includes(treasureId)) throw new Error('這個商品現在買不到');
  if (save.gold < t.price) throw new Error('金錢不足');
  const next = structuredClone(save);
  next.gold -= t.price;
  next.inventory.push(treasureId);
  return next;
}

/** Consumables for sale: every item of the pack with a price (shops always stock them). */
export function itemStock(pack: SrpgPack): string[] {
  return Object.values(itemsOf(pack))
    .filter((i) => i.price !== undefined)
    .map((i) => i.id);
}

export function buyItem(pack: SrpgPack, save: SrpgSave, itemId: string, count = 1): SrpgSave {
  const it = itemsOf(pack)[itemId];
  if (!it || it.price === undefined) throw new Error('這個道具買不到');
  if (count < 1 || save.gold < it.price * count) throw new Error('金錢不足');
  const next = structuredClone(save);
  next.gold -= it.price * count;
  next.items = { ...next.items, [itemId]: (next.items?.[itemId] ?? 0) + count };
  return next;
}

export function sellItem(pack: SrpgPack, save: SrpgSave, itemId: string): SrpgSave {
  if ((save.items?.[itemId] ?? 0) <= 0) throw new Error('沒有這個道具');
  const it = itemsOf(pack)[itemId];
  const next = structuredClone(save);
  next.items = { ...next.items, [itemId]: next.items![itemId] - 1 };
  if (!next.items[itemId]) delete next.items[itemId];
  next.gold += Math.floor((it?.price ?? 0) * pack.rules.sellRate);
  return next;
}

export function sell(pack: SrpgPack, save: SrpgSave, treasureId: string): SrpgSave {
  const at = save.inventory.indexOf(treasureId);
  if (at < 0) throw new Error('輸送隊沒有這個寶物');
  const t = pack.treasures[treasureId];
  const next = structuredClone(save);
  next.inventory.splice(at, 1);
  next.gold += Math.floor((t?.price ?? 0) * pack.rules.sellRate);
  return next;
}

/** Equip from the 輸送隊 (the old item goes back), or pass null to unequip. */
export function equip(pack: SrpgPack, save: SrpgSave, officerId: string, slot: TreasureSlot, treasureId: string | null): SrpgSave {
  const next = structuredClone(save);
  const r = next.roster.find((o) => o.officerId === officerId);
  if (!r || r.status !== 'ok') throw new Error('沒有這名武將');
  if (treasureId) {
    const t = pack.treasures[treasureId];
    if (!t) throw new Error('沒有這個寶物');
    if (t.slot !== slot) throw new Error(`${t.name}不能裝在這一格`);
    const at = next.inventory.indexOf(treasureId);
    if (at < 0) throw new Error('輸送隊沒有這個寶物');
    next.inventory.splice(at, 1);
  }
  const old = r.treasures[slot];
  if (old) next.inventory.push(old);
  if (treasureId) r.treasures[slot] = treasureId;
  else delete r.treasures[slot];
  return next;
}

/** Validate a pack: every reference resolves and every chapter can start. */
export function validatePack(pack: SrpgPack): string[] {
  const errs: string[] = [];
  for (const c of Object.values(pack.classes)) {
    if (!pack.lines[c.line]) errs.push(`兵種 ${c.id} 的系統 ${c.line} 不存在`);
    if (c.upgradesTo && !pack.classes[c.upgradesTo]) errs.push(`兵種 ${c.id} 升階到不存在的 ${c.upgradesTo}`);
    if (c.upgradesTo && c.upgradeLevel === undefined) errs.push(`兵種 ${c.id} 缺少升階等級`);
    for (const l of c.learn ?? []) if (!pack.tactics[l.tactic]) errs.push(`兵種 ${c.id} 學到不存在的計策 ${l.tactic}`);
  }
  for (const b of pack.bonds ?? []) {
    if (!pack.officers[b.a] || !pack.officers[b.b]) errs.push(`羈絆 ${b.a}－${b.b} 的人物不存在`);
    if (b.a === b.b) errs.push(`羈絆不能是同一人（${b.a}）`);
  }
  for (const [id, ts] of Object.entries(pack.favored ?? {})) {
    if (!pack.officers[id]) errs.push(`得意地形的人物 ${id} 不存在`);
    for (const t of ts) if (!pack.terrains[t]) errs.push(`${pack.officers[id]?.name ?? id} 的得意地形 ${t} 不存在`);
  }
  for (const [id, list] of Object.entries(pack.spirits ?? {})) {
    if (!pack.officers[id]) errs.push(`精神指令的人物 ${id} 不存在`);
    for (const sp of list) if (!SPIRITS[sp]) errs.push(`${pack.officers[id]?.name ?? id} 的精神指令 ${sp} 不存在`);
  }
  for (const t of Object.values(pack.treasures)) for (const id of t.tactics ?? []) if (!pack.tactics[id]) errs.push(`寶物 ${t.id} 給了不存在的計策 ${id}`);
  const known = new Set(pack.startRoster.map((j) => j.officerId));
  for (const j of pack.startRoster) {
    if (!pack.officers[j.officerId]) errs.push(`起始武將 ${j.officerId} 不存在`);
    if (!pack.classes[j.classId]) errs.push(`起始武將 ${j.officerId} 的兵種 ${j.classId} 不存在`);
  }
  for (const id of pack.rules.lords) if (!known.has(id)) errs.push(`主角 ${id} 不在起始名單`);
  for (const ch of pack.chapters) {
    const ids = new Set<string>();
    for (const e of [...ch.enemies, ...(ch.reinforcements ?? []).flatMap((r) => r.units)]) {
      if (ids.has(e.id)) errs.push(`${ch.title}：敵軍 id ${e.id} 重複`);
      ids.add(e.id);
      if (!pack.officers[e.officerId]) errs.push(`${ch.title}：敵將 ${e.officerId} 不存在`);
      if (!pack.classes[e.classId]) errs.push(`${ch.title}：兵種 ${e.classId} 不存在`);
      if (e.drop && !pack.treasures[e.drop]) errs.push(`${ch.title}：掉落寶物 ${e.drop} 不存在`);
      if (known.has(e.id)) errs.push(`${ch.title}：敵軍 id ${e.id} 和我方武將相同`);
    }
    for (const g of ch.gates ?? []) if (g.hp <= 0) errs.push(`${ch.title}：城門耐久要大於 0`);
    const evIds = new Set<string>();
    for (const ev of ch.events ?? []) {
      if (evIds.has(ev.id)) errs.push(`${ch.title}：事件 ${ev.id} 重複`);
      evIds.add(ev.id);
      if (ev.on.kind === 'defeated') {
        const known = [...ch.enemies, ...(ch.allies ?? []), ...(ch.reinforcements ?? []).flatMap((r) => r.units)].some((e) => e.id === (ev.on as { unit: string }).unit || e.officerId === (ev.on as { unit: string }).unit);
        if (!known && !pack.officers[ev.on.unit]) errs.push(`${ch.title}：事件 ${ev.id} 指定的部隊 ${ev.on.unit} 不存在`);
      }
    }
    for (const br of ch.next ?? []) if (!pack.chapters.some((c) => c.id === br.chapter)) errs.push(`${ch.title}：分支指向不存在的章節 ${br.chapter}`);
    for (const id of ch.forced) if (!known.has(id)) errs.push(`${ch.title}：必出擊的 ${id} 這時還沒加入`);
    const goal = ch.objective.kind === 'defeat' ? ch.objective.units : ch.objective.kind === 'survive' ? (ch.objective.orDefeat ?? []) : [];
    for (const id of goal) if (!ids.has(id)) errs.push(`${ch.title}：目標 ${id} 不在敵軍裡`);
    if (ch.starts.length < Math.min(ch.deployCap, 1)) errs.push(`${ch.title}：沒有出擊位置`);
    if (ch.map.tiles.length !== ch.map.cols * ch.map.rows) errs.push(`${ch.title}：地圖格數不對`);
    for (const t of ch.map.tiles) if (!pack.terrains[t]) {
      errs.push(`${ch.title}：未知地形 ${t}`);
      break;
    }
    for (const id of [...(ch.rewards.treasures ?? []), ...(ch.shop ?? []), ...(ch.villages ?? []).flatMap((v) => (v.treasure ? [v.treasure] : []))])
      if (!pack.treasures[id]) errs.push(`${ch.title}：寶物 ${id} 不存在`);
    for (const j of ch.rewards.joins ?? []) {
      if (!pack.officers[j.officerId]) errs.push(`${ch.title}：加入的 ${j.officerId} 不存在`);
      known.add(j.officerId);
    }
  }
  return errs;
}

export function className(pack: SrpgPack, id: string): string {
  return classOf(pack, id).name;
}
