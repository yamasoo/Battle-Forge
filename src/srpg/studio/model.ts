/**
 * 戰棋工坊 data model (pure, no DOM): project, interview, skeleton builders,
 * map editing helpers, validation grouped by step, balance check and hand-off
 * to the 戰棋試玩頁.
 */
import { type HexTuple, axialToOffset, fromTuple, offsetToAxial, toTuple } from '@battle-forge/hexgrid';
import type { OfficerSpec, TacticSpec } from '@battle-forge/rtk-rules';
import {
  type ChapterSpec,
  DEFAULT_CLASSES,
  DEFAULT_ITEMS,
  DEFAULT_LINES,
  DEFAULT_SRPG_RULES,
  DEFAULT_TREASURES,
  type Difficulty,
  type EnemySpec,
  type ItemSpec,
  type Line,
  type BondSpec,
  type RosterJoin,
  type SrpgClassSpec,
  type SrpgModules,
  type SrpgRules,
  SRPG_TACTICS,
  SRPG_TERRAINS,
  type SrpgPack,
  type SrpgSave,
  type TreasureSpec,
  autoPlayBattle,
  createSrpgBattle,
  finishChapter,
  newSave,
  suggestDeployment,
  validatePack,
} from '@battle-forge/srpg-rules';
import type { BfStory, StoryBrief, StoryCharacter } from '@battle-forge/storykit';
import { DEMO_PACK } from '../demo.ts';

export type StepId = 'interview' | 'roster' | 'chapters' | 'map' | 'dialogue' | 'rules' | 'data' | 'assets' | 'check';

export const STEPS: Array<{ id: StepId; title: string; hint: string }> = [
  { id: 'interview', title: '起手問答', hint: '題材、故事大綱、章數與出擊人數' },
  { id: 'roster', title: '武將名冊', hint: '能力、起始成員、途中加入' },
  { id: 'chapters', title: '章節', hint: '順序、目標、獎勵、商店' },
  { id: 'map', title: '地圖與配置', hint: '畫地形、放起點、敵軍、村莊' },
  { id: 'dialogue', title: '對話', hint: '開戰、回合中、結束的劇情' },
  { id: 'rules', title: '規則', hint: '成長、戰鬥係數、擴充模組' },
  { id: 'data', title: '兵種與道具', hint: '兵種、計策、寶物、道具的數值' },
  { id: 'assets', title: '素材', hint: '頭像、背景音樂、地圖小人' },
  { id: 'check', title: '檢查與試玩', hint: '問題清單、平衡模擬、試玩、匯出' },
];

export interface SrpgAnswers {
  title?: string;
  /** plan = write a new story (theme, premise, tone → AI outline); import = read a bf-story file; blank = empty skeleton (older works). */
  base?: 'plan' | 'demo' | 'import' | 'blank';
  theme?: 'romance' | 'history' | 'original';
  /** theme 'history': which era (free text allowed). */
  setting?: string;
  /** Whose story, from which event to which (given to the AI writer). */
  premise?: string;
  tone?: string;
  /** Reference text for the AI writer (knowledge base, local file, pasted 演義 or novel). */
  source?: string;
  /** Story outline under review, before the work is built from it. */
  plan?: BfStory;
  chapterCount?: number;
  /** Story range, e.g. 「赤壁之戰」, given to the AI writer. */
  story?: string;
  lords?: 'taoyuan' | 'custom';
  deployCap?: number;
  notes?: string;
}

/** Rule overrides kept with the work; anything missing falls back to DEFAULT_SRPG_RULES. */
export interface SrpgRuleOverrides {
  levelCap?: number;
  expPerLevel?: number;
  exp?: Partial<SrpgRules['exp']>;
  field?: Partial<SrpgRules['field']>;
  sellRate?: number;
  modules?: SrpgModules;
}

export interface SrpgContent {
  officers: Record<string, OfficerSpec>;
  rules?: SrpgRuleOverrides;
  bonds?: BondSpec[];
  favored?: Record<string, string[]>;
  spirits?: Record<string, string[]>;
  startRoster: RosterJoin[];
  startGold: number;
  chapters: ChapterSpec[];
  lords: string[];
  /** Music per scene (see shared/assets BGM scenes). */
  bgm?: Record<string, string>;
  /** Era / art style and music style used for AI-generated portraits, sprites and music. */
  assetStyle?: { art: string; music: string };
  customBackgrounds?: Record<string, string>;
  customTerrains?: Record<string, string>;
  customIcons?: Record<string, string>;
  animatedSprites?: Record<string, unknown>;
  expressionPortraits?: Record<string, Record<string, string>>;
  terrainPbr?: Record<string, unknown>;
  /** Edits on top of the built-in classes, tactics, treasures and items (same ids replace, new ids add). */
  classes?: Record<string, SrpgClassSpec>;
  tactics?: Record<string, TacticSpec>;
  treasures?: Record<string, TreasureSpec>;
  items?: Record<string, ItemSpec>;
  /** Story layer kept from a bf-story script (premise, briefs, character notes) so it can be exported again. */
  story?: SrpgStoryMeta;
}

export interface SrpgStoryMeta {
  premise?: string;
  tone?: string;
  setting?: BfStory['setting'];
  source?: Record<string, string>;
  /** Battle brief per chapter id. */
  briefs?: Record<string, StoryBrief>;
  people?: Record<string, { side?: StoryCharacter['side']; role?: StoryCharacter['role']; looks?: string; bio?: string; joins?: string }>;
}

export interface SrpgProject {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  answers: SrpgAnswers;
  content: SrpgContent | null;
  chat: Array<{ who: 'ai' | 'user'; text: string; at: string }>;
  visited: StepId[];
}

export const now = () => new Date().toISOString();

export function newProject(id: string, name = '未命名戰棋作品'): SrpgProject {
  return { id, name, createdAt: now(), updatedAt: now(), answers: {}, content: null, chat: [], visited: [] };
}

/** The playable pack: project content on top of the shared classes, tactics and treasures. */
export function toPack(p: SrpgProject): SrpgPack {
  const c = p.content!;
  return {
    id: `studio_${p.id}`,
    name: p.name,
    rules: {
      ...DEFAULT_SRPG_RULES,
      levelCap: c.rules?.levelCap ?? DEFAULT_SRPG_RULES.levelCap,
      expPerLevel: c.rules?.expPerLevel ?? DEFAULT_SRPG_RULES.expPerLevel,
      sellRate: c.rules?.sellRate ?? DEFAULT_SRPG_RULES.sellRate,
      exp: { ...DEFAULT_SRPG_RULES.exp, ...c.rules?.exp },
      field: { ...DEFAULT_SRPG_RULES.field, ...c.rules?.field },
      modules: c.rules?.modules,
      lords: c.lords,
    },
    bonds: c.bonds,
    favored: c.favored,
    spirits: c.spirits,
    terrains: SRPG_TERRAINS,
    lines: DEFAULT_LINES,
    classes: { ...DEFAULT_CLASSES, ...c.classes },
    tactics: { ...SRPG_TACTICS, ...c.tactics },
    treasures: { ...DEFAULT_TREASURES, ...c.treasures },
    items: c.items ? { ...DEFAULT_ITEMS, ...c.items } : undefined,
    bgm: c.bgm,
    customBackgrounds: c.customBackgrounds,
    customTerrains: c.customTerrains,
    customIcons: c.customIcons,
    animatedSprites: c.animatedSprites,
    expressionPortraits: c.expressionPortraits,
    terrainPbr: c.terrainPbr,
    officers: c.officers,
    chapters: c.chapters,
    startRoster: c.startRoster,
    startGold: c.startGold,
  };
}

// ---------------- interview ----------------

export interface Question {
  id: keyof SrpgAnswers;
  text: string;
  kind: 'choice' | 'text' | 'number';
  options?: Array<{ value: string; label: string; hint?: string }>;
  min?: number;
  max?: number;
  placeholder?: string;
  suggest?: string | number;
  /** A choice question that also takes typed text. */
  allowText?: boolean;
}

export const SRPG_HISTORY_SETTINGS: Array<{ value: string; label: string; hint: string }> = [
  { value: '日本戰國時代', label: '日本戰國', hint: '織田信長、武田信玄、上杉謙信…' },
  { value: '春秋戰國', label: '春秋戰國', hint: '七雄爭霸' },
  { value: '楚漢相爭', label: '楚漢相爭', hint: '項羽、劉邦、韓信' },
  { value: '隋末唐初群雄', label: '隋末唐初', hint: '李世民、瓦崗寨' },
  { value: '南宋抗金', label: '南宋抗金', hint: '岳飛、韓世忠' },
  { value: '明末清初', label: '明末清初', hint: '袁崇煥、李自成' },
  { value: '英格蘭玫瑰戰爭', label: '玫瑰戰爭', hint: '約克與蘭開斯特' },
  { value: '亞瑟王傳說', label: '亞瑟王', hint: '圓桌騎士（傳說）' },
];

export const TONES: Array<{ value: string; label: string; hint: string }> = [
  { value: '英雄史詩', label: '英雄史詩', hint: '從無名到天下，越打越強' },
  { value: '悲劇', label: '悲劇', hint: '明知會敗仍要一戰，夥伴會離開' },
  { value: '群像', label: '群像', hint: '多條線、多位主角輪流登場' },
  { value: '輕鬆冒險', label: '輕鬆冒險', hint: '詼諧、節奏明快' },
];

export const THEME_NAMES: Record<NonNullable<SrpgAnswers['theme']>, string> = { romance: '三國演義', history: '其他歷史', original: '原創世界' };

/** Questions for a new story; the last card then offers 「AI 寫故事大綱」 or an empty skeleton. */
function planQuestion(a: SrpgAnswers): Question | null {
  if (!a.theme)
    return {
      id: 'theme',
      text: '故事的題材？',
      kind: 'choice',
      options: [
        { value: 'romance', label: '三國演義', hint: '演義人物與戰役' },
        { value: 'history', label: '其他歷史', hint: '日本戰國、楚漢、玫瑰戰爭…真實人名地名' },
        { value: 'original', label: '原創世界', hint: '自己的國家與人物' },
      ],
    };
  if (a.theme === 'history' && !a.setting) return { id: 'setting', text: '哪個時代？', kind: 'choice', options: SRPG_HISTORY_SETTINGS, allowText: true };
  if (a.premise === undefined)
    return {
      id: 'premise',
      text: '故事跟著誰？從哪裡打到哪裡？（一兩句就好，可留空交給 AI）',
      kind: 'text',
      placeholder: a.theme === 'romance' ? '例如：趙雲的視角，從長坂坡打到漢中' : a.theme === 'history' ? '例如：織田信長從桶狹間到上洛' : '例如：被滅國的王子帶著殘部復國',
      suggest: '',
    };
  if (!a.tone) return { id: 'tone', text: '調性？', kind: 'choice', options: TONES, allowText: true };
  if (!a.chapterCount) return { id: 'chapterCount', text: '預計幾章？（1～12，之後可以再加）', kind: 'number', min: 1, max: 12, suggest: 6 };
  if (!a.deployCap) return { id: 'deployCap', text: '每章最多出擊幾人？（3～8）', kind: 'number', min: 3, max: 8, suggest: 5 };
  return null;
}

export function nextQuestion(p: SrpgProject): Question | null {
  const a = p.answers;
  if (p.content) return null;
  if (!a.title) return { id: 'title', text: '這部戰棋作品要叫什麼名字？', kind: 'text', placeholder: '例如：赤壁英傑傳', suggest: '英傑傳' };
  if (!a.base)
    return {
      id: 'base',
      text: '要從哪裡開始？',
      kind: 'choice',
      options: [
        { value: 'plan', label: '寫新故事', hint: '選題材、主角與調性，AI 先寫大綱給你改，再展開成戰場' },
        { value: 'import', label: '匯入故事劇本', hint: '讀 bf-story 檔（例如 Novel Studio 匯出的）' },
        { value: 'demo', label: '複製「桃園英傑傳」示範', hint: '5 章完整內容（大興山到虎牢關），在上面改' },
      ],
    };
  if (a.base === 'demo' || a.base === 'import') return null;
  if (a.base === 'plan') return planQuestion(a);
  if (!a.chapterCount) return { id: 'chapterCount', text: '預計幾章？（1～12，之後可以再加）', kind: 'number', min: 1, max: 12, suggest: 5 };
  if (a.story === undefined) return { id: 'story', text: '劇情範圍是什麼？（給 AI 寫大綱和對話用，可留空）', kind: 'text', placeholder: '例如：赤壁之戰前後、原創架空戰記', suggest: '' };
  if (!a.lords)
    return {
      id: 'lords',
      text: '主角是誰？主角撤退就判敗北。',
      kind: 'choice',
      options: [
        { value: 'taoyuan', label: '劉備三兄弟', hint: '劉備為主角，關羽、張飛同行' },
        { value: 'custom', label: '原創主角', hint: '建立一名原創主角與兩名夥伴，之後在名冊改名' },
      ],
    };
  if (!a.deployCap) return { id: 'deployCap', text: '每章最多出擊幾人？（3～8）', kind: 'number', min: 3, max: 8, suggest: 4 };
  return null;
}

export function answer(p: SrpgProject, id: keyof SrpgAnswers, value: unknown): SrpgProject {
  const next = structuredClone(p);
  (next.answers as Record<string, unknown>)[id] = value;
  if (id === 'title' && typeof value === 'string' && value.trim()) next.name = value.trim();
  next.updatedAt = now();
  return next;
}

// ---------------- skeletons ----------------

const BLANK_ROWS = [
  '..gg......ff....',
  '.ggg.....fff..m.',
  '..g.......f..mmm',
  '...............m',
  '......v.........',
  '.ff.............',
  'fff......mm.....',
  '.f......mmm..f..',
  '.........m..fff.',
  '................',
  '................',
];
const CODE: Record<string, string> = { '.': 'plain', g: 'grass', f: 'forest', m: 'mountain', '~': 'river', v: 'village' };

export const at = (col: number, row: number): HexTuple => toTuple(offsetToAxial(col, row));
export const offsetOf = (t: HexTuple) => axialToOffset(fromTuple(t));

function templateMap(id: string, name: string) {
  return { id, name, cols: 16, rows: 11, tiles: BLANK_ROWS.flatMap((r) => [...r].map((c) => CODE[c])) };
}

export const GENERIC: Record<string, OfficerSpec> = {
  foe_soldier: { id: 'foe_soldier', name: '敵兵', stats: { lead: 42, war: 48, int: 22, pol: 10, cha: 10 } },
  foe_archer: { id: 'foe_archer', name: '敵弓手', stats: { lead: 38, war: 46, int: 28, pol: 10, cha: 10 } },
  foe_captain: { id: 'foe_captain', name: '敵將', stats: { lead: 56, war: 64, int: 34, pol: 20, cha: 30 } },
};

/** Blank chapters use the generic 敵兵／敵弓手／敵將; make sure they exist. */
export function ensureGenerics(c: SrpgContent): void {
  for (const [id, o] of Object.entries(GENERIC)) if (!c.officers[id]) c.officers[id] = structuredClone(o);
}

const line = (speaker: string, text: string): Line => ({ speaker, text });

export function blankChapter(index: number, deployCap: number, lords: string[], idHint?: string): ChapterSpec {
  const id = idHint ?? `ch${index + 1}`;
  const level = 2 + index * 2;
  const boss = `${id}_boss`;
  const starts = [at(3, 10), at(5, 10), at(7, 10), at(9, 10), at(11, 10), at(4, 9), at(8, 9), at(12, 9)].slice(0, Math.max(deployCap, 1));
  return {
    id,
    title: `第${index + 1}章`,
    summary: '（章節大綱）',
    map: templateMap(id, `第${index + 1}章地圖`),
    deployCap,
    starts,
    forced: [...lords],
    enemies: [
      { id: boss, officerId: 'foe_captain', classId: 'bandit_leader', level: level + 1, pos: at(8, 1) },
      { id: `${id}_s1`, officerId: 'foe_soldier', classId: 'bandit', level, pos: at(6, 3) },
      { id: `${id}_s2`, officerId: 'foe_soldier', classId: 'bandit', level, pos: at(10, 3) },
      { id: `${id}_a1`, officerId: 'foe_archer', classId: 'bowman', level, pos: at(8, 2), behaviour: 'hold' },
    ],
    objective: { kind: 'defeat', units: [boss] },
    objectiveText: '勝利：擊破敵將　敗北：主角撤退',
    maxDays: 20,
    before: [line('', '（開戰前的旁白）')],
    after: [line('', '（戰後的旁白）')],
    villages: [{ hex: at(6, 4), gold: 200, text: '村民送來軍資。' }],
    rewards: { gold: 500 + index * 200 },
    shop: index > 0 ? ['bronze_sword', 'leather_armor', 'war_manual'] : undefined,
    seed: 100 + index,
  };
}

export function buildSkeleton(p: SrpgProject): SrpgProject {
  const next = structuredClone(p);
  const a = p.answers;
  if (a.base === 'demo') {
    next.content = {
      officers: { ...structuredClone(DEMO_PACK.officers), ...structuredClone(GENERIC) },
      startRoster: structuredClone(DEMO_PACK.startRoster),
      startGold: DEMO_PACK.startGold,
      chapters: structuredClone(DEMO_PACK.chapters),
      lords: [...DEMO_PACK.rules.lords],
      rules: { modules: structuredClone(DEMO_PACK.rules.modules) },
      bonds: structuredClone(DEMO_PACK.bonds),
      favored: structuredClone(DEMO_PACK.favored),
      spirits: structuredClone(DEMO_PACK.spirits),
    };
  } else {
    const officers: Record<string, OfficerSpec> = { ...structuredClone(GENERIC) };
    let roster: RosterJoin[];
    let lords: string[];
    const custom = a.base === 'plan' ? a.theme !== 'romance' : a.lords === 'custom';
    if (custom) {
      officers.hero = { id: 'hero', name: '主角', stats: { lead: 72, war: 70, int: 68, pol: 60, cha: 90 } };
      officers.ally_1 = { id: 'ally_1', name: '夥伴甲', stats: { lead: 78, war: 84, int: 40, pol: 30, cha: 50 } };
      officers.ally_2 = { id: 'ally_2', name: '夥伴乙', stats: { lead: 50, war: 40, int: 82, pol: 70, cha: 60 } };
      roster = [
        { officerId: 'hero', classId: 'hero', level: 3 },
        { officerId: 'ally_1', classId: 'light_cav', level: 3 },
        { officerId: 'ally_2', classId: 'advisor', level: 3 },
      ];
      lords = ['hero'];
    } else {
      for (const id of ['liu_bei', 'guan_yu', 'zhang_fei']) officers[id] = structuredClone(DEMO_PACK.officers[id]);
      roster = structuredClone(DEMO_PACK.startRoster);
      lords = ['liu_bei'];
    }
    const n = Math.max(1, Math.min(12, a.chapterCount ?? 3));
    next.content = {
      officers,
      startRoster: roster,
      startGold: 300,
      chapters: Array.from({ length: n }, (_, i) => blankChapter(i, a.deployCap ?? 4, lords)),
      lords,
    };
  }
  next.updatedAt = now();
  return next;
}

// ---------------- editing helpers ----------------

export function uniqueId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  for (let i = 1; ; i++) if (!set.has(`${prefix}${i}`)) return `${prefix}${i}`;
}

export function tileIndex(ch: ChapterSpec, col: number, row: number) {
  return row * ch.map.cols + col;
}

/** Resize keeping the top-left; new cells are plain; units outside are dropped. */
export function resizeMap(ch: ChapterSpec, cols: number, rows: number): ChapterSpec {
  const next = structuredClone(ch);
  cols = Math.max(6, Math.min(40, Math.round(cols)));
  rows = Math.max(6, Math.min(30, Math.round(rows)));
  const tiles: string[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) tiles.push(r < ch.map.rows && c < ch.map.cols ? ch.map.tiles[r * ch.map.cols + c] : 'plain');
  next.map = { ...next.map, cols, rows, tiles };
  const inside = (t: HexTuple) => {
    const o = offsetOf(t);
    return o.col >= 0 && o.row >= 0 && o.col < cols && o.row < rows;
  };
  next.starts = next.starts.filter(inside);
  next.enemies = next.enemies.filter((e) => inside(e.pos));
  next.villages = next.villages?.filter((v) => inside(v.hex));
  next.gates = next.gates?.filter((g) => inside(g.pos));
  for (const r of next.reinforcements ?? []) r.units = r.units.filter((e) => inside(e.pos));
  return next;
}

const same = (a: HexTuple, b: HexTuple) => a[0] === b[0] && a[1] === b[1];

/** What sits on a hex, for the map tool's info line and to stop overlaps. */
export function occupantAt(ch: ChapterSpec, t: HexTuple): { kind: 'start'; index: number } | { kind: 'enemy'; enemy: EnemySpec } | null {
  const i = ch.starts.findIndex((s) => same(s, t));
  if (i >= 0) return { kind: 'start', index: i };
  const e = ch.enemies.find((x) => same(x.pos, t));
  return e ? { kind: 'enemy', enemy: e } : null;
}

/** Remove whatever is placed on this hex (start, enemy, village, gate). */
export function clearHex(ch: ChapterSpec, t: HexTuple): ChapterSpec {
  const next = structuredClone(ch);
  next.starts = next.starts.filter((s) => !same(s, t));
  const gone = next.enemies.filter((e) => same(e.pos, t)).map((e) => e.id);
  next.enemies = next.enemies.filter((e) => !same(e.pos, t));
  if (next.objective.kind === 'defeat') next.objective = { ...next.objective, units: next.objective.units.filter((id) => !gone.includes(id)) };
  next.villages = next.villages?.filter((v) => !same(v.hex, t));
  next.gates = next.gates?.filter((g) => !same(g.pos, t));
  return next;
}

export function placeStart(ch: ChapterSpec, t: HexTuple): ChapterSpec {
  const next = clearHex(ch, t);
  next.starts.push(t);
  return next;
}

export function placeEnemy(ch: ChapterSpec, t: HexTuple, tmpl: Omit<EnemySpec, 'id' | 'pos'>, takenIds: Iterable<string>): ChapterSpec {
  const next = clearHex(ch, t);
  const id = uniqueId(`${ch.id}_${tmpl.officerId}_`, [...takenIds, ...next.enemies.map((e) => e.id)]);
  next.enemies.push({ ...structuredClone(tmpl), id, pos: t });
  return next;
}

// ---------------- validation ----------------

export interface Issue {
  step: StepId;
  level: 'error' | 'warn';
  text: string;
  chapter?: number;
}

/** Saves at the start of each chapter, assuming every earlier chapter was won (joins applied). */
export function savesByChapter(pack: SrpgPack, difficulty: Difficulty = 'normal'): SrpgSave[] {
  const out: SrpgSave[] = [];
  let s = newSave(pack, { difficulty });
  for (let i = 0; i < pack.chapters.length; i++) {
    out.push(structuredClone({ ...s, chapter: i }));
    s = structuredClone(s);
    for (const j of pack.chapters[i].rewards.joins ?? []) {
      if (!pack.officers[j.officerId] || s.roster.some((r) => r.officerId === j.officerId)) continue;
      s.roster.push({ officerId: j.officerId, classId: j.classId, level: j.level, exp: 0, treasures: { ...j.treasures }, status: 'ok' });
    }
  }
  return out;
}

export function validateProject(p: SrpgProject): Issue[] {
  if (!p.content) return [{ step: 'interview', level: 'error', text: '還沒有作品骨架：先完成起手問答。' }];
  const out: Issue[] = [];
  const pack = toPack(p);
  if (!pack.chapters.length) out.push({ step: 'chapters', level: 'error', text: '至少需要一章。' });
  if (!pack.startRoster.length) out.push({ step: 'roster', level: 'error', text: '起始名單是空的。' });
  for (const id of pack.rules.lords) if (!pack.startRoster.some((r) => r.officerId === id)) out.push({ step: 'roster', level: 'error', text: `主角 ${pack.officers[id]?.name ?? id} 不在起始名單。` });
  for (const e of validatePack(pack)) {
    const step: StepId = /^(兵種 [a-z0-9_]+ (的系統|升階|缺少|學到)|道具 )/.test(e) ? 'data' : /羈絆|得意地形|精神/.test(e) ? 'rules' : /敵|兵種|掉落|地圖|地形|出擊位置|城門|目標/.test(e) ? 'map' : /寶物|加入|必出擊/.test(e) ? 'chapters' : 'roster';
    out.push({ step, level: 'error', text: e });
  }
  if (out.some((i) => i.level === 'error')) return out;
  const saves = savesByChapter(pack);
  pack.chapters.forEach((ch, i) => {
    if (ch.starts.length < Math.min(ch.deployCap, saves[i].roster.length)) out.push({ step: 'map', level: 'warn', chapter: i, text: `${ch.title}：起點只有 ${ch.starts.length} 個，少於出擊上限 ${ch.deployCap}。` });
    if (!ch.enemies.length) out.push({ step: 'map', level: 'warn', chapter: i, text: `${ch.title}：沒有敵軍。` });
    if (!ch.before.length) out.push({ step: 'dialogue', level: 'warn', chapter: i, text: `${ch.title}：沒有開戰對話。` });
    if (ch.before.some((l) => /^（.*）$/.test(l.text)) || ch.after.some((l) => /^（.*）$/.test(l.text)))
      out.push({ step: 'dialogue', level: 'warn', chapter: i, text: `${ch.title}：還有範本對話沒改。` });
    try {
      createSrpgBattle(pack, saves[i], ch, suggestDeployment(saves[i], ch));
    } catch (err) {
      out.push({ step: 'map', level: 'error', chapter: i, text: `${ch.title}：無法開戰（${err instanceof Error ? err.message : String(err)}）` });
    }
  });
  return out;
}

export function issuesByStep(issues: Issue[]): Record<StepId, Issue[]> {
  const out = Object.fromEntries(STEPS.map((s) => [s.id, [] as Issue[]])) as Record<StepId, Issue[]>;
  for (const i of issues) out[i.step].push(i);
  return out;
}

// ---------------- balance ----------------

export interface ChapterSim {
  chapter: number;
  title: string;
  wins: number;
  runs: number;
  avgTurns: number;
}

/**
 * Careful stand-in player, several seeds per chapter; each later chapter starts from the
 * first winning run's roster. Stops at the first chapter nobody wins.
 */
export function balanceCheck(pack: SrpgPack, difficulty: Difficulty, runs = 5): ChapterSim[] {
  const out: ChapterSim[] = [];
  let save = newSave(pack, { difficulty });
  for (let i = 0; i < pack.chapters.length; i++) {
    const ch = pack.chapters[i];
    // Same default as the play page: the cleverest deployed officer is 軍師.
    const deploy = suggestDeployment(save, ch);
    save = { ...save, strategist: [...deploy].sort((a, b) => (pack.officers[b]?.stats.int ?? 0) - (pack.officers[a]?.stats.int ?? 0))[0] };
    let wins = 0;
    let turns = 0;
    let next: SrpgSave | null = null;
    for (let r = 1; r <= runs; r++) {
      const b = createSrpgBattle(pack, { ...save, chapter: i }, ch, deploy, r * 31 + i);
      autoPlayBattle(b);
      if (b.engine.state.outcome?.winner === 'player') {
        wins++;
        turns += b.engine.state.turn;
        if (!next) next = finishChapter(pack, { ...save, chapter: i }, b).save;
      }
    }
    out.push({ chapter: i, title: ch.title, wins, runs, avgTurns: wins ? turns / wins : 0 });
    if (!next) break;
    save = next;
  }
  return out;
}

// ---------------- hand-off ----------------

export const SRPG_PLAYTEST_KEY = 'bf.srpg.playtest.v1';
export const EXPORT_FORMAT = 'battle-forge.srpg-pack';

export function exportBundle(p: SrpgProject) {
  return { format: EXPORT_FORMAT, version: 1, name: p.name, id: p.id, content: p.content };
}

/** Rebuild a pack handed over by 戰棋工坊 (null when missing or unusable). */
export function loadPlaytestPack(raw: string | null): SrpgPack | null {
  if (!raw) return null;
  try {
    const b = JSON.parse(raw) as ReturnType<typeof exportBundle>;
    if (b.format !== EXPORT_FORMAT || !b.content) return null;
    const pack = toPack({ ...newProject(b.id, b.name), content: b.content });
    return validatePack(pack).length ? null : pack;
  } catch {
    return null;
  }
}
