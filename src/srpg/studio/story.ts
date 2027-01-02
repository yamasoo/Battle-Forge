/**
 * bf-story ⇄ 戰棋作品。
 *
 * storyToContent：故事劇本（人物、章節、戰況簡報、對話、分支）→ 可以直接開打的戰棋內容。
 * 地圖依簡報的地形詞產生（河要有渡口、關隘留出中間的路、城池有城門），
 * 敵軍依敵將、難度與章節順序配置，伏兵變成第 3 回合的援軍。之後都可以在工坊改。
 *
 * contentToStory：反過來把作品匯出成 bf-story，給 Novel Studio 等寫作工具接著寫。
 */
import type { HexTuple } from '@battle-forge/hexgrid';
import type { OfficerSpec } from '@battle-forge/rtk-rules';
import type { ChapterSpec, EnemySpec, Line, Objective, Reinforcement, RosterJoin } from '@battle-forge/srpg-rules';
import {
  type BfStory,
  OBJECTIVE_NAMES,
  STORY_FORMAT,
  STORY_VERSION,
  type StoryBrief,
  type StoryCharacter,
  type StoryChapter,
  type StoryLine,
  type StoryStats,
  type TerrainTag,
} from '@battle-forge/storykit';
import { GENERIC, type SrpgContent, type SrpgProject, at, offsetOf } from './model.ts';

export const MAP_COLS = 16;
export const MAP_ROWS = 12;

const ROLE_STATS: Record<string, StoryStats> = {
  lord: { lead: 72, war: 70, int: 68, pol: 62, cha: 90 },
  companion: { lead: 76, war: 84, int: 45, pol: 35, cha: 55 },
  advisor: { lead: 52, war: 35, int: 88, pol: 76, cha: 62 },
  rival: { lead: 78, war: 80, int: 66, pol: 50, cha: 60 },
  boss: { lead: 72, war: 74, int: 55, pol: 40, cha: 50 },
  other: { lead: 58, war: 58, int: 55, pol: 50, cha: 50 },
};

function statsOf(c: StoryCharacter): StoryStats {
  const base = ROLE_STATS[c.role ?? (c.side === 'player' ? 'companion' : 'boss')];
  return { ...base, ...c.stats };
}

/** A player class that fits the character; companions alternate so the army is mixed. */
function playerClass(c: StoryCharacter, s: StoryStats, nth: number): string {
  if (c.role === 'lord') return 'hero';
  if (c.role === 'advisor' || s.int >= s.war + 15) return 'advisor';
  return ['light_cav', 'militia', 'bowman'][nth % 3];
}

/** Enemy commander class by stats and level (tier 2 from level 15). */
function leaderClass(s: StoryStats, level: number): string {
  const up = level >= 15;
  if (s.int >= s.war + 15) return up ? 'tactician' : 'advisor';
  if (s.war >= s.lead) return up ? 'heavy_cav' : 'light_cav';
  return up ? 'heavy_foot' : 'militia';
}

// ---------------- maps ----------------

/** Small deterministic random numbers (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BriefMap {
  tiles: string[];
  starts: HexTuple[];
  /** Where enemy units stand, best (boss) first. */
  enemySpots: HexTuple[];
  /** Hidden spots on the flanks for an ambush. */
  ambushSpots: HexTuple[];
  /** Goal for `reach`. */
  goal: HexTuple;
  gates: Array<{ pos: HexTuple; hp: number }>;
  villages: HexTuple[];
}

const BLOCK = new Set(['river', 'wall', 'mountain']);

/**
 * Lay out a field from the brief's terrain words. Players start at the bottom, the enemy
 * holds the top; a river always leaves two fords, a pass leaves a three-wide road, and a
 * castle gets a wall with a gate.
 */
export function briefMap(brief: StoryBrief | undefined, seed: number, cols = MAP_COLS, rows = MAP_ROWS): BriefMap {
  const R = rng(seed * 7919 + 13);
  const tags = new Set<TerrainTag>(brief?.terrain ?? ['plain', 'forest']);
  const t: string[] = Array(cols * rows).fill(tags.has('grass') && !tags.has('plain') ? 'grass' : 'plain');
  const idx = (c: number, r: number) => r * cols + c;
  const set = (c: number, r: number, v: string) => {
    if (c >= 0 && r >= 0 && c < cols && r < rows) t[idx(c, r)] = v;
  };
  const get = (c: number, r: number) => t[idx(c, r)];
  const mid = Math.floor(cols / 2);
  // keep the bottom two rows (starts) and the top rows' middle (enemy) free of blocking terrain
  const freeZone = (c: number, r: number) => r >= rows - 2 || (r <= 1 && Math.abs(c - mid) <= 2);

  const blob = (kind: string, cx: number, cy: number, size: number) => {
    for (let i = 0; i < size; i++) {
      const c = cx + Math.round((R() - 0.5) * 3);
      const r = cy + Math.round((R() - 0.5) * 3);
      if (c >= 0 && r >= 0 && c < cols && r < rows && !freeZone(c, r) && get(c, r) !== 'river') set(c, r, kind);
    }
  };

  if (tags.has('grass') && tags.has('plain')) for (let i = 0; i < 4; i++) blob('grass', Math.floor(R() * cols), 2 + Math.floor(R() * (rows - 4)), 6);
  if (tags.has('mountain')) {
    blob('mountain', 1 + Math.floor(R() * 3), 3 + Math.floor(R() * 4), 6);
    blob('mountain', cols - 2 - Math.floor(R() * 3), 3 + Math.floor(R() * 4), 6);
  }
  if (tags.has('pass')) {
    const r0 = Math.floor(rows / 2) - 1;
    for (let r = r0; r <= r0 + 1; r++) for (let c = 0; c < cols; c++) if (Math.abs(c - mid) > 1) set(c, r, 'mountain');
  }
  const forests = (tags.has('forest') ? 3 : 0) + (brief?.ambush ? 2 : 0);
  for (let i = 0; i < forests; i++) {
    const left = i % 2 === 0;
    blob('forest', left ? 1 + Math.floor(R() * 4) : cols - 2 - Math.floor(R() * 4), 2 + Math.floor(R() * (rows - 5)), 5);
  }
  if (tags.has('river')) {
    const r = tags.has('pass') ? Math.floor(rows / 2) + 2 : Math.floor(rows / 2);
    const fords = [2 + Math.floor(R() * 4), cols - 3 - Math.floor(R() * 4)];
    for (let c = 0; c < cols; c++) set(c, r, fords.includes(c) ? 'plain' : 'river');
  }
  const gates: BriefMap['gates'] = [];
  let goal = at(mid, 0);
  if (tags.has('castle')) {
    const wr = 2;
    for (let c = mid - 3; c <= mid + 3; c++) set(c, wr, c === mid ? 'gate' : 'wall');
    for (let r = 0; r < wr; r++) for (let c = mid - 3; c <= mid + 3; c++) set(c, r, r === 0 && c === mid ? 'castle' : 'town');
    gates.push({ pos: at(mid, wr), hp: 1200 });
    goal = at(mid, 0);
  }
  // 抵達 without a castle: a corner of the far edge, so the enemy is beside the road, not on the goal
  const escape = brief?.objective === 'reach' && !tags.has('castle');
  let goalCol = mid;
  if (escape) {
    goalCol = R() < 0.5 ? 1 : cols - 2;
    for (let r = 0; r <= 1; r++) for (let c = goalCol - 1; c <= goalCol + 1; c++) if (c >= 0 && c < cols && BLOCK.has(get(c, r))) set(c, r, 'plain');
    goal = at(goalCol, 0);
  }
  const villages: HexTuple[] = [];
  if (tags.has('village')) {
    for (const c of [2 + Math.floor(R() * 3), cols - 3 - Math.floor(R() * 3)]) {
      let r = rows - 4 - Math.floor(R() * 3);
      while (r > 0 && BLOCK.has(get(c, r))) r--;
      set(c, r, 'village');
      villages.push(at(c, r));
    }
  }
  // players: bottom two rows, centred
  const starts: HexTuple[] = [];
  for (const r of [rows - 1, rows - 2]) for (const d of [0, -2, 2, -4, 4, -1, 1, -3, 3]) starts.push(at(mid + d, r));
  for (const s of starts) {
    const o = offsetOf(s);
    set(o.col, o.row, 'plain');
  }
  // enemy spots: from the top middle outwards, on standable ground
  const enemySpots: HexTuple[] = [];
  const top = tags.has('castle') ? 0 : 1;
  // escape: the enemy comes from the side away from the goal
  const centre = escape ? (goalCol < mid ? cols - 4 : 3) : mid;
  for (let r = top; r < Math.floor(rows / 2) + (escape ? 2 : 0); r++)
    for (const d of [0, -2, 2, -1, 1, -3, 3, -4, 4, -5, 5]) {
      const c = centre + d;
      if (c < 0 || c >= cols) continue;
      if (escape && Math.abs(c - goalCol) + r < 6) continue;
      const v = get(c, r);
      if (!BLOCK.has(v) && v !== 'gate' && v !== 'village') enemySpots.push(at(c, r));
    }
  const ambushSpots: HexTuple[] = [];
  for (let r = 2; r < rows - 3; r++)
    for (const c of [0, 1, cols - 1, cols - 2]) {
      const v = get(c, r);
      if (!BLOCK.has(v)) ambushSpots.push(at(c, r));
    }
  ambushSpots.sort((a, b) => (get(offsetOf(b).col, offsetOf(b).row) === 'forest' ? 1 : 0) - (get(offsetOf(a).col, offsetOf(a).row) === 'forest' ? 1 : 0));
  return { tiles: t, starts, enemySpots, ambushSpots, goal, gates, villages };
}

// ---------------- story → content ----------------

const toLine = (l: StoryLine): Line => ({ speaker: l.speaker, text: l.text });

export interface StoryBuildOptions {
  deployCap?: number;
}

export function storyToContent(story: BfStory, opts: StoryBuildOptions = {}): SrpgContent {
  const officers: Record<string, OfficerSpec> = { ...structuredClone(GENERIC) };
  for (const c of story.characters) officers[c.id] = { id: c.id, name: c.name, stats: statsOf(c) };
  const lords = story.characters.filter((c) => c.side === 'player' && c.role === 'lord').map((c) => c.id);
  const deployCap = Math.max(lords.length, Math.min(8, opts.deployCap ?? 4));
  const chapterIndex = new Map(story.chapters.map((c, i) => [c.id, i]));

  let nth = 0;
  const joinOf = (c: StoryCharacter, level: number): RosterJoin => {
    const j: RosterJoin = { officerId: c.id, classId: playerClass(c, statsOf(c), c.role === 'lord' ? 0 : nth++), level };
    if (c.deathQuote) j.deathQuote = c.deathQuote;
    return j;
  };
  const startRoster: RosterJoin[] = [];
  const joinsAfter = new Map<number, RosterJoin[]>();
  for (const c of story.characters) {
    if (c.side !== 'player' && !c.joins) continue;
    const k = c.joins ? (chapterIndex.get(c.joins) ?? 0) : 0;
    if (k === 0) startRoster.push(joinOf(c, 3));
    else joinsAfter.set(k - 1, [...(joinsAfter.get(k - 1) ?? []), joinOf(c, 2 + k * 2)]);
  }
  // lords first, so they get the first start hexes
  startRoster.sort((a, b) => Number(lords.includes(b.officerId)) - Number(lords.includes(a.officerId)));

  let army = startRoster.length;
  const chapters = story.chapters.map((sc, i) => {
    const out = chapterFromStory(sc, i, { officers, lords, deployCap, joins: joinsAfter.get(i), army: Math.min(deployCap, army) });
    army += joinsAfter.get(i)?.length ?? 0;
    return out;
  });
  const briefs = Object.fromEntries(story.chapters.flatMap((c) => (c.battle ? [[c.id, structuredClone(c.battle)]] : [])));
  return {
    officers,
    startRoster,
    startGold: 300,
    chapters,
    lords,
    story: {
      premise: story.premise,
      tone: story.tone,
      setting: story.setting,
      source: story.source,
      briefs,
      people: Object.fromEntries(story.characters.map((c) => [c.id, { side: c.side, role: c.role, looks: c.looks, bio: c.bio, joins: c.joins }])),
    },
  };
}

interface ChapterCtx {
  officers: Record<string, OfficerSpec>;
  lords: string[];
  deployCap: number;
  joins?: RosterJoin[];
  /** How many player units fight this chapter (roster so far, capped by deployCap). */
  army: number;
}

function chapterFromStory(sc: StoryChapter, i: number, ctx: ChapterCtx, seed = 100 + i): ChapterSpec {
  const b: StoryBrief = sc.battle ?? { objective: 'defeat' };
  const m = briefMap(b, seed);
  const diff = b.difficulty ?? Math.min(4, 2 + Math.floor(i / 3));
  const level = Math.max(1, 2 + Math.round(i * 1.2) + (diff - 3));
  const spots = [...m.enemySpots];
  const take = () => spots.shift() ?? at(MAP_COLS / 2, 1);
  const enemies: EnemySpec[] = [];
  const used = new Set<string>();
  const uid = (base: string) => {
    let id = `${sc.id}_${base}`;
    for (let k = 2; used.has(id); k++) id = `${sc.id}_${base}_${k}`;
    used.add(id);
    return id;
  };
  const leaders = (b.enemyLeaders ?? []).filter((id) => ctx.officers[id]);
  const bosses: string[] = [];
  if (leaders.length) {
    leaders.forEach((oid, k) => {
      const st = ctx.officers[oid].stats;
      const lv = level + (k === 0 ? 2 : 1);
      const id = uid(oid);
      enemies.push({ id, officerId: oid, classId: leaderClass(st as StoryStats, lv), level: lv, pos: take(), behaviour: k === 0 && b.objective !== 'survive' ? 'guard' : 'aggressive' });
      if (k === 0) bosses.push(id);
    });
  } else {
    const id = uid('boss');
    enemies.push({ id, officerId: 'foe_captain', classId: level >= 15 ? 'heavy_foot' : 'bandit_leader', level: level + 2, pos: take(), behaviour: 'guard' });
    bosses.push(id);
  }
  for (const e of enemies) if (e.behaviour === 'guard') e.guardPos = e.pos;
  // enemy numbers follow the player's army: about 1.2× on difficulty 1 up to 2× on 5
  const total = Math.round(Math.max(2, ctx.army) * (1.2 + 0.2 * (diff - 1)));
  const ambushCount = b.ambush ? Math.max(1, Math.round(ctx.army / 2)) : 0;
  const soldiers = Math.max(2, total - enemies.length - Math.floor(ambushCount / 2));
  const foot = level >= 15 ? 'heavy_foot' : 'militia';
  const bow = level >= 15 ? 'crossbow' : 'bowman';
  const mix = [foot, bow, foot, 'light_cav'];
  for (let k = 0; k < soldiers; k++) {
    const cls = mix[k % mix.length];
    enemies.push({ id: uid(`s${k + 1}`), officerId: cls === bow ? 'foe_archer' : 'foe_soldier', classId: cls, level, pos: take(), behaviour: cls === bow ? 'hold' : 'aggressive' });
  }
  const reinforcements: Reinforcement[] = [];
  if (b.ambush) {
    const units: EnemySpec[] = [];
    for (let k = 0; k < ambushCount; k++) {
      const pos = m.ambushSpots[k];
      if (!pos) break;
      units.push({ id: uid(`amb${k + 1}`), officerId: 'foe_soldier', classId: k % 2 ? bow : 'light_cav', level, pos, behaviour: 'aggressive' });
    }
    if (units.length) reinforcements.push({ turn: 3, units, lines: [{ speaker: '', text: '伏兵從兩側殺出！' }] });
  }
  const allies: EnemySpec[] = (b.allies ?? [])
    .filter((id) => ctx.officers[id])
    .map((oid, k) => ({ id: uid(`ally_${oid}`), officerId: oid, classId: leaderClass(ctx.officers[oid].stats as StoryStats, level), level, side: 'ally', pos: m.starts[ctx.deployCap + k] ?? m.starts.at(-1 - k)!, behaviour: 'aggressive' }));

  const turns = b.turns ?? (b.objective === 'survive' ? 10 : b.terrain?.includes('castle') ? 30 : 25);
  let objective: Objective;
  if (b.objective === 'rout') objective = { kind: 'rout' };
  else if (b.objective === 'reach') objective = { kind: 'reach', hex: m.goal };
  else if (b.objective === 'survive') objective = { kind: 'survive', orDefeat: bosses };
  else objective = { kind: 'defeat', units: bosses };
  const bossName = ctx.officers[enemies[0].officerId]?.name ?? '敵將';
  const lordNames = ctx.lords.map((id) => ctx.officers[id]?.name ?? id).join('或');
  const winText =
    b.objective === 'rout' ? '全滅敵軍' : b.objective === 'reach' ? `抵達${b.goal || '目的地'}` : b.objective === 'survive' ? `堅守 ${turns} 回合` : `擊破${bossName}`;
  const chapter: ChapterSpec = {
    id: sc.id,
    title: sc.title,
    summary: sc.summary || OBJECTIVE_NAMES[b.objective],
    map: { id: sc.id, name: `${sc.title}地圖`, cols: MAP_COLS, rows: MAP_ROWS, tiles: m.tiles },
    deployCap: ctx.deployCap,
    starts: m.starts.slice(0, Math.max(ctx.deployCap, 1)),
    forced: [...ctx.lords],
    enemies,
    objective,
    objectiveText: b.objectiveText || `勝利：${winText}　敗北：${lordNames || '主角'}撤退`,
    maxDays: turns,
    before: (sc.before ?? []).map(toLine),
    after: (sc.after ?? []).map(toLine),
    rewards: { gold: 500 + i * 200, joins: ctx.joins?.length ? ctx.joins : undefined },
    shop: i > 0 ? ['bronze_sword', 'leather_armor', 'war_manual'] : undefined,
    seed: 100 + i,
  };
  if (!chapter.before.length) chapter.before = [{ speaker: '', text: `（${sc.title}開戰前的旁白）` }];
  if (!chapter.after.length) chapter.after = [{ speaker: '', text: `（${sc.title}戰後的旁白）` }];
  if (!chapter.rewards.joins) delete chapter.rewards.joins;
  if (!chapter.shop) delete chapter.shop;
  if (sc.talks?.length) chapter.talks = sc.talks.map((t) => ({ turn: Math.min(t.turn, turns), lines: t.lines.map(toLine) }));
  if (reinforcements.length) chapter.reinforcements = reinforcements;
  if (allies.length) chapter.allies = allies;
  if (m.gates.length) chapter.gates = m.gates;
  if (m.villages.length) chapter.villages = m.villages.map((hex, k) => ({ hex, gold: 150 + 50 * k, text: '村民送來軍資。' }));
  if (sc.flags?.length) chapter.winFlags = sc.flags.map((f) => ({ flag: f.flag, withinTurns: f.withinTurns, survives: f.survives }));
  if (sc.next?.length) chapter.next = sc.next.map((n) => ({ ...n }));
  if (sc.ending) chapter.ending = true;
  return chapter;
}

/** A new project's content straight from a story script. */
export function projectFromStory(p: SrpgProject, story: BfStory, opts: StoryBuildOptions = {}): SrpgProject {
  const next = structuredClone(p);
  next.content = storyToContent(story, opts);
  if (!p.answers.title) next.name = story.title;
  next.answers = { ...next.answers, title: next.answers.title ?? story.title };
  next.updatedAt = new Date().toISOString();
  return next;
}

/**
 * Lay the chapter's field out again from its battle brief (map, starts, enemies, allies,
 * ambush, objective, turn limit), keeping its story: dialogue, events, rewards, branches.
 * `variant` picks another random layout of the same brief.
 */
export function rebuildFromBrief(p: SrpgProject, index: number, brief: StoryBrief, variant = 0): SrpgProject {
  const next = structuredClone(p);
  const c = next.content!;
  const cur = c.chapters[index];
  const army = c.startRoster.length + c.chapters.slice(0, index).reduce((n, x) => n + (x.rewards.joins?.length ?? 0), 0);
  const fresh = chapterFromStory(
    { id: cur.id, title: cur.title, summary: cur.summary, battle: brief },
    index,
    { officers: c.officers, lords: c.lords, deployCap: cur.deployCap, joins: cur.rewards.joins, army: Math.min(cur.deployCap, army) },
    100 + index + variant * 977,
  );
  for (const k of ['map', 'starts', 'enemies', 'objective', 'objectiveText', 'maxDays'] as const) (cur as unknown as Record<string, unknown>)[k] = fresh[k];
  for (const k of ['allies', 'reinforcements', 'gates', 'villages'] as const) {
    if (fresh[k]) (cur as unknown as Record<string, unknown>)[k] = fresh[k];
    else delete cur[k];
  }
  // events tied to the old layout (areas, units that are gone) go; turn events stay
  const ids = new Set([...cur.enemies, ...(cur.allies ?? [])].map((e) => e.id).concat(Object.keys(c.officers)));
  cur.events = cur.events?.filter((e) => e.on.kind === 'turn' || (e.on.kind === 'defeated' && ids.has(e.on.unit)));
  if (!cur.events?.length) delete cur.events;
  c.story ??= {};
  c.story.briefs = { ...c.story.briefs, [cur.id]: structuredClone(brief) };
  next.updatedAt = new Date().toISOString();
  return next;
}

// ---------------- content → story ----------------

const fromLine = (l: Line): StoryLine => ({ speaker: l.speaker, text: l.text });

/** The work as a bf-story script (briefs kept from the original story when there is one). */
export function contentToStory(p: SrpgProject): BfStory {
  const c = p.content!;
  const meta = c.story;
  const joinedAt = new Map<string, string>();
  c.chapters.forEach((ch, i) => {
    const nextCh = c.chapters[i + 1];
    if (nextCh) for (const j of ch.rewards.joins ?? []) joinedAt.set(j.officerId, nextCh.id);
  });
  const starters = new Set(c.startRoster.map((r) => r.officerId));
  const enemyIds = new Set(c.chapters.flatMap((ch) => [...ch.enemies, ...(ch.reinforcements ?? []).flatMap((r) => r.units)].map((e) => e.officerId)));
  const allyIds = new Set(c.chapters.flatMap((ch) => (ch.allies ?? []).map((e) => e.officerId)));
  const characters: StoryCharacter[] = Object.values(c.officers)
    .filter((o) => !GENERIC[o.id])
    .map((o) => {
      const old = meta?.people?.[o.id];
      const player = starters.has(o.id) || joinedAt.has(o.id);
      const side = player ? 'player' : (old?.side ?? (enemyIds.has(o.id) ? 'enemy' : allyIds.has(o.id) ? 'ally' : 'neutral'));
      const ch: StoryCharacter = { id: o.id, name: o.name, side, stats: { ...o.stats } };
      const role = c.lords.includes(o.id) ? 'lord' : (old?.role ?? (side === 'enemy' ? 'boss' : side === 'player' ? 'companion' : undefined));
      if (role) ch.role = role;
      if (joinedAt.has(o.id)) ch.joins = joinedAt.get(o.id);
      if (old?.looks) ch.looks = old.looks;
      if (old?.bio) ch.bio = old.bio;
      const dq = [...c.startRoster, ...c.chapters.flatMap((x) => x.rewards.joins ?? [])].find((j) => j.officerId === o.id)?.deathQuote;
      if (dq) ch.deathQuote = dq;
      return ch;
    });
  const chapters: StoryChapter[] = c.chapters.map((ch) => {
    const sc: StoryChapter = { id: ch.id, title: ch.title, summary: ch.summary };
    const old = meta?.briefs?.[ch.id];
    const leaders = ch.objective.kind === 'defeat' ? ch.objective.units : ch.objective.kind === 'survive' ? (ch.objective.orDefeat ?? []) : [];
    const leaderOfficers = leaders.map((u) => ch.enemies.find((e) => e.id === u)?.officerId).filter((x): x is string => !!x && !GENERIC[x]);
    const named = ch.enemies.map((e) => e.officerId).filter((x) => !GENERIC[x]);
    sc.battle = {
      ...old,
      objective: ch.objective.kind,
      objectiveText: ch.objectiveText,
      turns: ch.maxDays,
      enemyLeaders: [...new Set([...leaderOfficers, ...named])],
    };
    if (!sc.battle.enemyLeaders!.length) delete sc.battle.enemyLeaders;
    const allies = (ch.allies ?? []).map((e) => e.officerId).filter((x) => !GENERIC[x]);
    if (allies.length) sc.battle.allies = [...new Set(allies)];
    else delete sc.battle.allies;
    const real = (ls: Line[]) => ls.filter((l) => !/^（.*）$/.test(l.text)).map(fromLine);
    if (real(ch.before).length) sc.before = real(ch.before);
    if (real(ch.after).length) sc.after = real(ch.after);
    if (ch.talks?.length) sc.talks = ch.talks.map((t) => ({ turn: t.turn, lines: t.lines.map(fromLine) }));
    if (ch.winFlags?.length) sc.flags = ch.winFlags.map((f) => ({ flag: f.flag, ...(f.withinTurns ? { withinTurns: f.withinTurns } : {}), ...(f.survives ? { survives: f.survives } : {}) }));
    if (ch.next?.length) sc.next = ch.next.map((n) => ({ ...n }));
    if (ch.ending) sc.ending = true;
    return sc;
  });
  const story: BfStory = { format: STORY_FORMAT, version: STORY_VERSION, title: p.name, characters, chapters, source: { ...meta?.source, tool: 'Battle Forge 戰棋工坊' } };
  if (meta?.premise) story.premise = meta.premise;
  if (meta?.tone) story.tone = meta.tone;
  if (meta?.setting) story.setting = meta.setting;
  return story;
}
