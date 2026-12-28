/**
 * bf-story：故事劇本交換格式。
 *
 * 只描述「故事層」：人物、章節大綱、戰況簡報、對話、分支與結局。
 * 不含格子座標、兵種數值、AI 行為；那些由各工坊依簡報展開。
 * Novel Studio 等寫作工具輸出這個格式，Battle Forge 的戰棋工坊（之後也包括群雄劇本工坊）讀進來。
 *
 * parseStory 很寬鬆：能修的就修（id 轉小寫、說話者用名字也行、缺的欄位補預設），
 * 修不了的才算錯誤。
 */

export const STORY_FORMAT = 'bf-story';
export const STORY_VERSION = 1;

export type StorySide = 'player' | 'enemy' | 'ally' | 'neutral';
export type StoryRole = 'lord' | 'companion' | 'advisor' | 'rival' | 'boss' | 'other';
export type StoryObjective = 'rout' | 'defeat' | 'reach' | 'survive';
export type StoryTheme = 'romance' | 'history' | 'original';

/** Terrain words a battle brief may use; each workshop turns them into its own map. */
export const TERRAIN_TAGS = ['plain', 'grass', 'forest', 'mountain', 'river', 'village', 'castle', 'pass'] as const;
export type TerrainTag = (typeof TERRAIN_TAGS)[number];

export const TERRAIN_NAMES: Record<TerrainTag, string> = {
  plain: '平原',
  grass: '草原',
  forest: '森林',
  mountain: '山地',
  river: '河川',
  village: '村莊',
  castle: '城池',
  pass: '關隘',
};
export const SIDE_NAMES: Record<StorySide, string> = { player: '我方', enemy: '敵方', ally: '友軍', neutral: '中立' };
export const ROLE_NAMES: Record<StoryRole, string> = { lord: '主角', companion: '夥伴', advisor: '軍師', rival: '宿敵', boss: '敵將', other: '其他' };
export const OBJECTIVE_NAMES: Record<StoryObjective, string> = { rout: '全滅敵軍', defeat: '擊破敵將', reach: '抵達地點', survive: '堅守回合' };

export interface StoryStats {
  lead: number;
  war: number;
  int: number;
  pol: number;
  cha: number;
}

export interface StoryCharacter {
  id: string;
  name: string;
  side: StorySide;
  role?: StoryRole;
  /** Chapter id from which this character fights for the player; missing (player side) = from the start. */
  joins?: string;
  /** 統率、武力、智力、政治、魅力，1～100；缺的由工坊依定位估計。 */
  stats?: Partial<StoryStats>;
  /** Appearance, for portraits (any language). */
  looks?: string;
  bio?: string;
  /** Last words if the character falls. */
  deathQuote?: string;
}

export interface StoryLine {
  /** Character id, or '' for narration. */
  speaker: string;
  text: string;
  mood?: string;
}

export interface StoryBrief {
  objective: StoryObjective;
  /** Shown to the player, e.g. 「勝利：擊破夏侯惇　敗北：劉備撤退」. */
  objectiveText?: string;
  /** Turn limit (survive: turns to hold). */
  turns?: number;
  /** Enemy commanders (character ids); the first is the target for `defeat`. */
  enemyLeaders?: string[];
  /** Friendly computer units (character ids). */
  allies?: string[];
  terrain?: TerrainTag[];
  /** Free description of the field, for the map designer or AI. */
  terrainNote?: string;
  /** 1 easy … 5 hard. */
  difficulty?: number;
  ambush?: boolean;
  /** For `reach`: where to go, in words (e.g. 「北方的渡口」). */
  goal?: string;
}

export interface StoryFlag {
  flag: string;
  /** In words, e.g. 「十回合內獲勝」; workshops can map `withinTurns` / `survives`. */
  when?: string;
  withinTurns?: number;
  /** Character id that must still be standing. */
  survives?: string;
}

export interface StoryChapter {
  id: string;
  title: string;
  summary: string;
  /** Dramatic tension 1 … 5, for pacing. */
  tension?: number;
  battle?: StoryBrief;
  before?: StoryLine[];
  after?: StoryLine[];
  /** Lines at the start of a turn during the battle. */
  talks?: Array<{ turn: number; lines: StoryLine[] }>;
  flags?: StoryFlag[];
  /** Branching after a win: first matching rule wins; missing = next chapter in order. */
  next?: Array<{ chapter: string; ifFlag?: string; unlessFlag?: string }>;
  /** Winning this chapter ends the story. */
  ending?: boolean;
}

export interface BfStory {
  format: typeof STORY_FORMAT;
  version: number;
  title: string;
  /** One-sentence premise (logline). */
  premise?: string;
  setting?: { theme?: StoryTheme; era?: string; period?: string };
  /** 英雄史詩、悲劇、群像… */
  tone?: string;
  characters: StoryCharacter[];
  chapters: StoryChapter[];
  /** Which tool wrote it, e.g. { tool: 'Novel Studio', book: '同盟雙星' }. */
  source?: Record<string, string>;
}

export interface StoryIssue {
  level: 'error' | 'warning';
  text: string;
}

export interface ParsedStory {
  story: BfStory | null;
  issues: StoryIssue[];
}

const SIDES: StorySide[] = ['player', 'enemy', 'ally', 'neutral'];
const ROLES: StoryRole[] = ['lord', 'companion', 'advisor', 'rival', 'boss', 'other'];
const OBJECTIVES: StoryObjective[] = ['rout', 'defeat', 'reach', 'survive'];
const THEMES: StoryTheme[] = ['romance', 'history', 'original'];
const STAT_KEYS: Array<keyof StoryStats> = ['lead', 'war', 'int', 'pol', 'cha'];

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = Math.round(Number(v));
  return v === undefined || v === null || v === '' || !Number.isFinite(n) ? undefined : Math.max(lo, Math.min(hi, n));
};
const pick = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(str(v) as T) ? (str(v) as T) : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Lower-case ascii id; falls back to `fallback` when nothing usable is left. */
export function storyId(v: unknown, fallback: string): string {
  const id = str(v)
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return id && /^[a-z]/.test(id) ? id : id ? `${fallback}_${id}` : fallback;
}

function unique(id: string, taken: Set<string>): string {
  if (!taken.has(id)) return id;
  for (let i = 2; ; i++) if (!taken.has(`${id}_${i}`)) return `${id}_${i}`;
}

/** Terrain words in Chinese or English → tags. */
const TERRAIN_WORDS: Array<[RegExp, TerrainTag]> = [
  [/plain|平原|平地|曠野/i, 'plain'],
  [/grass|草/i, 'grass'],
  [/forest|wood|森|林/i, 'forest'],
  [/mountain|hill|山|丘/i, 'mountain'],
  [/river|water|lake|河|江|川|水|渡/i, 'river'],
  [/village|town|村|鎮/i, 'village'],
  [/castle|city|fort|城|寨|營/i, 'castle'],
  [/pass|gate|關|隘|峽|谷/i, 'pass'],
];

export function terrainTags(v: unknown): TerrainTag[] {
  const words = Array.isArray(v) ? v.map(str) : str(v).split(/[,，、\s]+/);
  const out = new Set<TerrainTag>();
  for (const w of words) {
    if (!w) continue;
    const exact = pick(w, TERRAIN_TAGS);
    if (exact) out.add(exact);
    else for (const [re, tag] of TERRAIN_WORDS) if (re.test(w)) out.add(tag);
  }
  return [...out];
}

/**
 * Read a bf-story object (already parsed from JSON). Fixes what it can and reports
 * the rest. `story` is null only when nothing playable is left (no title, chapters or characters).
 */
export function parseStory(raw: unknown): ParsedStory {
  const issues: StoryIssue[] = [];
  const err = (text: string) => issues.push({ level: 'error', text });
  const warn = (text: string) => issues.push({ level: 'warning', text });
  const r = obj(raw);
  if (!Object.keys(r).length) return { story: null, issues: [{ level: 'error', text: '不是 JSON 物件' }] };
  if (r.format !== undefined && r.format !== STORY_FORMAT) warn(`format 是「${str(r.format)}」，不是 ${STORY_FORMAT}，照樣嘗試讀取`);
  const version = num(r.version, 1, 999) ?? STORY_VERSION;
  if (version > STORY_VERSION) warn(`檔案版本 ${version} 比工坊支援的 ${STORY_VERSION} 新，未知欄位會被略過`);

  const title = str(r.title);
  if (!title) err('缺少作品名稱 title');

  // characters
  const chars: StoryCharacter[] = [];
  const charIds = new Set<string>();
  const byName = new Map<string, string>();
  arr(r.characters).forEach((x, i) => {
    const c = obj(x);
    const name = str(c.name);
    if (!name) return warn(`第 ${i + 1} 位人物沒有名字，略過`);
    const id = unique(storyId(c.id, `char${i + 1}`), charIds);
    charIds.add(id);
    byName.set(name, id);
    const side = pick(c.side, SIDES) ?? 'enemy';
    if (!pick(c.side, SIDES)) warn(`${name} 沒有標明陣營，當作敵方`);
    const stats: Partial<StoryStats> = {};
    const s = obj(c.stats);
    for (const k of STAT_KEYS) {
      const v = num(s[k], 1, 100);
      if (v !== undefined) stats[k] = v;
    }
    const ch: StoryCharacter = { id, name, side };
    const role = pick(c.role, ROLES);
    if (role) ch.role = role;
    if (str(c.joins)) ch.joins = storyId(c.joins, 'ch');
    if (Object.keys(stats).length) ch.stats = stats;
    for (const k of ['looks', 'bio', 'deathQuote'] as const) if (str(c[k])) ch[k] = str(c[k]);
    chars.push(ch);
  });
  if (!chars.length) err('沒有任何人物 characters');
  const charRef = (v: unknown): string | undefined => {
    const s = str(v);
    if (!s) return undefined;
    if (charIds.has(s)) return s;
    if (byName.has(s)) return byName.get(s);
    const id = storyId(s, '');
    return id && charIds.has(id) ? id : undefined;
  };
  if (!chars.some((c) => c.side === 'player')) err('沒有我方人物（side: "player"）');
  const lords = chars.filter((c) => c.side === 'player' && c.role === 'lord');
  if (chars.some((c) => c.side === 'player') && !lords.length) {
    const first = chars.find((c) => c.side === 'player' && !c.joins) ?? chars.find((c) => c.side === 'player')!;
    first.role = 'lord';
    warn(`沒有指定主角（role: "lord"），用 ${first.name}`);
  }

  // chapters
  const chapters: StoryChapter[] = [];
  const chapterIds = new Set<string>();
  arr(r.chapters).forEach((x, i) => {
    const c = obj(x);
    const id = unique(storyId(c.id, `ch${i + 1}`), chapterIds);
    chapterIds.add(id);
    const chTitle = str(c.title) || `第${i + 1}章`;
    const lines = (v: unknown, where: string): StoryLine[] =>
      arr(v).flatMap((l) => {
        const o = obj(l);
        const text = str(o.text);
        if (!text) return [];
        const sp = str(o.speaker);
        const speaker = sp ? (charRef(sp) ?? '') : '';
        if (sp && !speaker) warn(`${chTitle}${where}：說話者「${sp}」不在人物表，改成旁白`);
        const line: StoryLine = { speaker, text };
        if (str(o.mood)) line.mood = str(o.mood);
        return [line];
      });
    const chapter: StoryChapter = { id, title: chTitle, summary: str(c.summary) };
    if (!chapter.summary) warn(`${chTitle} 沒有大綱 summary`);
    const tension = num(c.tension, 1, 5);
    if (tension) chapter.tension = tension;
    const b = obj(c.battle);
    if (Object.keys(b).length) {
      const brief: StoryBrief = { objective: pick(b.objective, OBJECTIVES) ?? 'defeat' };
      if (str(b.objectiveText)) brief.objectiveText = str(b.objectiveText);
      const turns = num(b.turns, 3, 99);
      if (turns) brief.turns = turns;
      const leaders = arr(b.enemyLeaders).map((v) => [str(v), charRef(v)] as const);
      for (const [n, ref] of leaders) if (!ref) warn(`${chTitle}：敵將「${n}」不在人物表，略過`);
      const ls = leaders.flatMap(([, ref]) => (ref ? [ref] : []));
      if (ls.length) brief.enemyLeaders = ls;
      const al = arr(b.allies).flatMap((v) => (charRef(v) ? [charRef(v)!] : []));
      if (al.length) brief.allies = al;
      const terrain = terrainTags(b.terrain);
      if (terrain.length) brief.terrain = terrain;
      if (str(b.terrainNote)) brief.terrainNote = str(b.terrainNote);
      const diff = num(b.difficulty, 1, 5);
      if (diff) brief.difficulty = diff;
      if (b.ambush === true) brief.ambush = true;
      if (str(b.goal)) brief.goal = str(b.goal);
      if (brief.objective === 'defeat' && !brief.enemyLeaders?.length) warn(`${chTitle}：目標是擊破敵將，但沒有列出敵將，會用通用敵將`);
      chapter.battle = brief;
    } else warn(`${chTitle} 沒有戰況簡報 battle，會用一般的擊破敵將戰`);
    const before = lines(c.before, '開戰對話');
    const after = lines(c.after, '戰後對話');
    if (before.length) chapter.before = before;
    if (after.length) chapter.after = after;
    const talks = arr(c.talks).flatMap((t) => {
      const o = obj(t);
      const ls = lines(o.lines, '回合插話');
      return ls.length ? [{ turn: num(o.turn, 1, 99) ?? 2, lines: ls }] : [];
    });
    if (talks.length) chapter.talks = talks;
    const flags = arr(c.flags).flatMap((f) => {
      const o = obj(f);
      const flag = storyId(o.flag, '');
      if (!flag) return [];
      const out: StoryFlag = { flag };
      if (str(o.when)) out.when = str(o.when);
      const within = num(o.withinTurns, 1, 99);
      if (within) out.withinTurns = within;
      const sv = charRef(o.survives);
      if (sv) out.survives = sv;
      return [out];
    });
    if (flags.length) chapter.flags = flags;
    const next = arr(c.next).flatMap((n) => {
      const o = obj(n);
      const to = storyId(o.chapter, '');
      if (!to) return [];
      const rule: { chapter: string; ifFlag?: string; unlessFlag?: string } = { chapter: to };
      if (str(o.ifFlag)) rule.ifFlag = storyId(o.ifFlag, 'f');
      if (str(o.unlessFlag)) rule.unlessFlag = storyId(o.unlessFlag, 'f');
      return [rule];
    });
    if (next.length) chapter.next = next;
    if (c.ending === true) chapter.ending = true;
    chapters.push(chapter);
  });
  if (!chapters.length) err('沒有任何章節 chapters');

  // cross references
  for (const ch of chapters)
    for (const n of ch.next ?? []) if (!chapterIds.has(n.chapter)) err(`${ch.title}：分支要去的章節「${n.chapter}」不存在`);
  for (const c of chars) {
    if (c.joins && !chapterIds.has(c.joins)) {
      warn(`${c.name} 加入的章節「${c.joins}」不存在，改成一開始就在隊上`);
      delete c.joins;
    }
    if (c.joins && c.side !== 'player') warn(`${c.name} 有 joins 但不是我方，加入後會成為我方`);
  }
  const flagSet = new Set(chapters.flatMap((c) => (c.flags ?? []).map((f) => f.flag)));
  for (const ch of chapters)
    for (const n of ch.next ?? [])
      for (const f of [n.ifFlag, n.unlessFlag]) if (f && !flagSet.has(f)) warn(`${ch.title}：分支用的旗標「${f}」沒有任何章節會設定`);

  const setting: BfStory['setting'] = {};
  const st = obj(r.setting);
  const theme = pick(st.theme, THEMES);
  if (theme) setting.theme = theme;
  if (str(st.era)) setting.era = str(st.era);
  if (str(st.period)) setting.period = str(st.period);

  if (issues.some((i) => i.level === 'error') && (!title || !chapters.length || !chars.length)) return { story: null, issues };
  const story: BfStory = { format: STORY_FORMAT, version: STORY_VERSION, title: title || '未命名', characters: chars, chapters };
  if (str(r.premise)) story.premise = str(r.premise);
  if (Object.keys(setting).length) story.setting = setting;
  if (str(r.tone)) story.tone = str(r.tone);
  const src = obj(r.source);
  const source = Object.fromEntries(Object.entries(src).filter(([, v]) => str(v)).map(([k, v]) => [k, str(v)]));
  if (Object.keys(source).length) story.source = source;
  return { story, issues };
}

/** Parse a JSON string (a file or pasted text). */
export function parseStoryText(text: string): ParsedStory {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { story: null, issues: [{ level: 'error', text: `不是合法的 JSON：${e instanceof Error ? e.message : String(e)}` }] };
  }
  return parseStory(raw);
}

/** Player characters fighting from chapter `chapterId` on (order as in `chapters`). */
export function playerCastAt(story: BfStory, chapterId: string): StoryCharacter[] {
  const idx = story.chapters.findIndex((c) => c.id === chapterId);
  const order = new Map(story.chapters.map((c, i) => [c.id, i]));
  return story.characters.filter((c) => (c.side === 'player' || c.joins) && (c.joins ? (order.get(c.joins) ?? 0) <= idx : c.side === 'player'));
}

/** Short text for the user: 「5 章、9 名人物（我方 4）、2 個結局」. */
export function storySummary(s: BfStory): string {
  const mine = s.characters.filter((c) => c.side === 'player' || c.joins).length;
  const endings = s.chapters.filter((c) => c.ending).length;
  return `${s.chapters.length} 章、${s.characters.length} 名人物（我方 ${mine}）${endings ? `、${endings} 個結局` : ''}`;
}

/** Field reference for writing tools and AI prompts (Traditional Chinese). */
export const STORY_GUIDE = [
  `{"format":"${STORY_FORMAT}","version":${STORY_VERSION},"title":"作品名","premise":"一句話故事前提","tone":"調性","setting":{"theme":"romance|history|original","era":"時代","period":"起訖"},`,
  ' "characters":[{"id":"英文小寫 id","name":"名字","side":"player|enemy|ally|neutral","role":"lord|companion|advisor|rival|boss|other","joins":"從哪一章起加入我方（章節 id，一開始就在則省略）","stats":{"lead":70,"war":70,"int":60,"pol":50,"cha":50},"looks":"外觀","bio":"簡介","deathQuote":"陣亡台詞"}],',
  ' "chapters":[{"id":"ch1","title":"第1章　標題","summary":"劇情大綱","tension":1~5,',
  '   "battle":{"objective":"rout|defeat|reach|survive","objectiveText":"勝利：…　敗北：…","turns":20,"enemyLeaders":["敵將 id"],"allies":["友軍 id"],"terrain":["plain|grass|forest|mountain|river|village|castle|pass"],"terrainNote":"地形描述","difficulty":1~5,"ambush":false,"goal":"reach 的目的地"},',
  '   "before":[{"speaker":"人物 id，旁白用空字串","text":"台詞"}],"talks":[{"turn":2,"lines":[…]}],"after":[…],',
  '   "flags":[{"flag":"英文旗標","withinTurns":10,"survives":"人物 id","when":"說明"}],"next":[{"chapter":"章節 id","ifFlag":"旗標"}],"ending":false}]}',
].join('\n');
