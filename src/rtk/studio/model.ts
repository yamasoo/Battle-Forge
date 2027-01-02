/**
 * 群雄劇本工坊 data model. Pure functions only (no DOM), so the whole
 * "ask → build skeleton → expand step by step" loop can be tested.
 */
import {
  CampaignEngine,
  type CampaignRules,
  type CampaignScenarioSpec,
  DEFAULT_CAMPAIGN_RULES,
  DEFAULT_FACTION_AI,
  DEFAULT_TACTICS,
  DEFAULT_TERRAINS,
  DEFAULT_UNIT_TYPES,
  type FactionAiOptions,
  type OfficerSpec,
  type RtkData,
  createCampaignState,
  runAiMonth,
} from '@battle-forge/rtk-rules';
import { RTK194, RTK194_CITY_POS, RTK194_OFFICERS } from '../scenarios/rtk194.ts';

export type CityPos = { x: number; y: number };

export type StepId = 'interview' | 'factions' | 'cities' | 'officers' | 'events' | 'rules' | 'assets' | 'check';

export const STEPS: Array<{ id: StepId; title: string; hint: string }> = [
  { id: 'interview', title: '起手問答', hint: 'AI 問你幾個問題，建立劇本骨架' },
  { id: 'factions', title: '勢力', hint: '名稱、顏色、君主、玩家勢力' },
  { id: 'cities', title: '城市與地圖', hint: '位置、相鄰、規模與兵力' },
  { id: 'officers', title: '武將', hint: '能力、所屬、登場與壽命' },
  { id: 'events', title: '事件', hint: '歷史事件與觸發條件' },
  { id: 'rules', title: '規則', hint: '經濟、壽命、AI 難度' },
  { id: 'assets', title: '素材', hint: '武將頭像、背景音樂' },
  { id: 'check', title: '檢查與試玩', hint: '問題清單、模擬、試玩、匯出' },
];

export type Theme = 'romance' | 'history' | 'original';

/** Historical settings often used for strategy games; real people and places, written by the AI. */
export const HISTORY_SETTINGS: Array<{ value: string; label: string; hint: string }> = [
  { value: '日本戰國時代', label: '日本戰國', hint: '織田信長、武田信玄、上杉謙信…（1560 前後）' },
  { value: '春秋戰國', label: '春秋戰國', hint: '七雄爭霸、合縱連橫' },
  { value: '楚漢相爭', label: '楚漢相爭', hint: '項羽、劉邦、韓信' },
  { value: '隋末唐初群雄', label: '隋末群雄', hint: '李淵、李密、竇建德、王世充' },
  { value: '五代十國', label: '五代十國', hint: '後梁、後唐、吳越、南唐…' },
  { value: '南宋與蒙古', label: '宋元之際', hint: '南宋、金、蒙古' },
  { value: '明末清初', label: '明末清初', hint: '大明、後金、李自成、張獻忠' },
  { value: '英格蘭玫瑰戰爭', label: '玫瑰戰爭', hint: '約克與蘭開斯特' },
];
export type Region = 'all' | 'central' | 'north' | 'south' | 'west';
export type Difficulty = 'easy' | 'normal' | 'hard';

export interface InterviewAnswers {
  title?: string;
  theme?: Theme;
  region?: Region;
  cityCount?: number;
  factionCount?: number;
  difficulty?: Difficulty;
  lifespan?: boolean;
  /** Round 2, after the skeleton exists. */
  playerFaction?: string;
  keepEvents?: boolean;
  /** Free text the user typed for the AI writer. */
  notes?: string;
  /** 演義 or novel text pasted for the AI writer to base the scenario on. */
  source?: string;
  /** theme 'history': which historical setting (free text allowed), and an optional period. */
  setting?: string;
  period?: string;
}

export interface ChatTurn {
  who: 'ai' | 'user';
  text: string;
  at: string;
}

export interface RtkProject {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  answers: InterviewAnswers;
  /** Null until the interview produced a skeleton. */
  scenario: CampaignScenarioSpec | null;
  roster: Record<string, OfficerSpec>;
  positions: Record<string, CityPos>;
  rules: CampaignRules;
  ai: FactionAiOptions;
  chat: ChatTurn[];
  /** Steps the user has visited after the skeleton, for the progress marks. */
  visited: StepId[];
  /** Era / art style and music style for AI-generated portraits and music. */
  assetStyle?: { art: string; music: string };
  unitSprites?: Record<string, string>;
  customBackgrounds?: Record<string, string>;
  customTerrains?: Record<string, string>;
  customIcons?: Record<string, string>;
}

export function now(): string {
  return new Date().toISOString();
}

export function newProject(id: string, name = '未命名三國劇本'): RtkProject {
  return {
    id,
    name,
    createdAt: now(),
    updatedAt: now(),
    answers: {},
    scenario: null,
    roster: {},
    positions: {},
    rules: { ...DEFAULT_CAMPAIGN_RULES },
    ai: { ...DEFAULT_FACTION_AI },
    chat: [],
    visited: [],
  };
}

export function rtkData(p: Pick<RtkProject, 'roster'>): RtkData {
  return { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: p.roster };
}

// ---------------- interview ----------------

export type QuestionKind = 'choice' | 'text' | 'number' | 'toggle';

export interface Question {
  id: keyof InterviewAnswers;
  text: string;
  kind: QuestionKind;
  options?: Array<{ value: string; label: string; hint?: string }>;
  min?: number;
  max?: number;
  placeholder?: string;
  /** Pre-filled suggestion. */
  suggest?: string | number | boolean;
  /** A choice question that also takes a typed answer. */
  allowText?: boolean;
}

/** Round 1 builds the skeleton; round 2 asks about what was built. */
export function interviewRound(p: RtkProject): 1 | 2 | 'done' {
  const a = p.answers;
  if (!p.scenario) return 1;
  if (a.playerFaction === undefined || a.keepEvents === undefined) return 2;
  return 'done';
}

/**
 * The next question(s) to ask, one card at a time, top to bottom.
 * Returns [] when the current round is complete.
 */
export function nextQuestions(p: RtkProject): Question[] {
  const a = p.answers;
  const round = interviewRound(p);
  if (round === 1) {
    if (!a.title) return [{ id: 'title', text: '這個劇本要叫什麼名字？', kind: 'text', placeholder: '例如：群雄割據・中原篇', suggest: '群雄割據' }];
    if (!a.theme)
      return [
        {
          id: 'theme',
          text: '要用什麼背景？',
          kind: 'choice',
          options: [
            { value: 'romance', label: '三國演義', hint: '內建 194 年名冊與地圖，離線也能建立' },
            { value: 'history', label: '其他歷史背景', hint: '日本戰國、春秋戰國、楚漢…真實人名地名，由 AI 建立' },
            { value: 'original', label: '原創世界', hint: '虛構的城市與人名' },
          ],
        },
      ];
    if (a.theme === 'history' && !a.setting)
      return [
        {
          id: 'setting',
          text: '哪個時代？（也可以直接輸入，例如「北條五代」「三十年戰爭」）',
          kind: 'choice',
          options: HISTORY_SETTINGS,
          allowText: true,
        },
      ];
    if (a.theme === 'history' && a.period === undefined)
      return [{ id: 'period', text: '從哪一年、哪個事件開始？（可留空，由 AI 挑一個好玩的時間點）', kind: 'text', placeholder: '例如：1560 年桶狹間之戰前', suggest: '' }];
    if (a.theme === 'romance' && !a.region)
      return [
        {
          id: 'region',
          text: '要涵蓋哪個地區？',
          kind: 'choice',
          options: [
            { value: 'all', label: '全國', hint: '28 城、14 勢力' },
            { value: 'central', label: '中原', hint: '曹操、呂布、劉備、袁術' },
            { value: 'north', label: '河北', hint: '袁紹、公孫瓚、孔融' },
            { value: 'south', label: '荊揚', hint: '劉表、袁術、孫策、劉繇、王朗' },
            { value: 'west', label: '西部', hint: '李傕、馬騰、張魯、劉璋' },
          ],
        },
      ];
    if (!a.cityCount) {
      const max = a.theme === 'romance' ? (a.region === 'all' ? 28 : 14) : 30;
      return [{ id: 'cityCount', text: `要幾座城？（6～${max}）`, kind: 'number', min: 6, max, suggest: Math.min(max, a.region === 'all' ? 28 : 10) }];
    }
    if (!a.factionCount) {
      const max = Math.max(2, Math.min(14, Math.floor(a.cityCount / 2)));
      return [{ id: 'factionCount', text: `要幾個勢力？（2～${max}）`, kind: 'number', min: 2, max, suggest: Math.min(max, 4) }];
    }
    if (!a.difficulty)
      return [
        {
          id: 'difficulty',
          text: '電腦勢力要多積極？',
          kind: 'choice',
          options: [
            { value: 'easy', label: '保守', hint: '兵力 1.8 倍才進攻' },
            { value: 'normal', label: '普通', hint: '1.5 倍' },
            { value: 'hard', label: '積極', hint: '1.25 倍就進攻' },
          ],
        },
      ];
    if (a.lifespan === undefined) return [{ id: 'lifespan', text: '武將會不會老死？', kind: 'toggle', suggest: true }];
    return [];
  }
  if (round === 2) {
    if (a.playerFaction === undefined) {
      const fs = p.scenario!.factions;
      return [
        {
          id: 'playerFaction',
          text: '骨架建好了。你想扮演哪個勢力？',
          kind: 'choice',
          options: [...fs.map((f) => ({ value: f.id, label: f.name })), { value: '', label: '不指定（觀戰）' }],
        },
      ];
    }
    if (a.keepEvents === undefined) {
      const evs = p.scenario!.events ?? [];
      const sample = evs
        .map((e) => (e.actions as Array<{ kind: string; text?: string }>).find((x) => x.kind === 'log')?.text?.split(/[，。]/)[0])
        .filter(Boolean)
        .slice(0, 3)
        .join('、');
      return [
        {
          id: 'keepEvents',
          text: evs.length ? `骨架帶了 ${evs.length} 個歷史事件${sample ? `（${sample}${evs.length > 3 ? '…' : ''}）` : ''}，要保留嗎？` : '目前沒有歷史事件，之後可以在「事件」步驟加。要繼續嗎？',
          kind: 'toggle',
          suggest: true,
        },
      ];
    }
  }
  return [];
}

const ANSWER_LABEL: Partial<Record<keyof InterviewAnswers, string>> = {
  title: '劇本名稱',
  theme: '題材',
  setting: '時代',
  period: '開始時間點',
  region: '地區',
  cityCount: '城數',
  factionCount: '勢力數',
  difficulty: '電腦積極度',
  lifespan: '武將壽命',
  playerFaction: '玩家勢力',
  keepEvents: '歷史事件',
};
const VALUE_LABEL: Record<string, string> = {
  romance: '三國演義', history: '其他歷史背景', original: '原創世界', all: '全國', central: '中原', north: '河北', south: '荊揚', west: '西部', easy: '保守', normal: '普通', hard: '積極',
};

/** The answers so far, as label/value pairs for the summary at the top of step 1. */
export function answerSummary(p: RtkProject): Array<{ id: keyof InterviewAnswers; label: string; value: string }> {
  const out: Array<{ id: keyof InterviewAnswers; label: string; value: string }> = [];
  for (const [id, label] of Object.entries(ANSWER_LABEL) as Array<[keyof InterviewAnswers, string]>) {
    const v = p.answers[id];
    if (v === undefined) continue;
    let value: string;
    if (id === 'playerFaction') value = v ? (p.scenario?.factions.find((f) => f.id === v)?.name ?? String(v)) : '觀戰';
    else if (id === 'lifespan') value = v ? '會老死' : '不會';
    else if (id === 'keepEvents') value = v ? '保留' : '不要';
    else if (id === 'period' && !v) value = '由 AI 決定';
    else value = VALUE_LABEL[String(v)] ?? String(v);
    out.push({ id, label, value });
  }
  return out;
}

/** Summary line the AI says back after an answer, so the chat reads naturally. */
export function acknowledge(q: Question, value: unknown): string {
  if (q.kind === 'choice') return `好，${q.options?.find((o) => o.value === value)?.label ?? String(value)}。`;
  if (q.kind === 'toggle') return value ? '好，開啟。' : '好，不用。';
  return `好，${String(value)}。`;
}

export function answer(p: RtkProject, id: keyof InterviewAnswers, value: unknown): RtkProject {
  const next = structuredClone(p);
  (next.answers as Record<string, unknown>)[id] = value;
  if (id === 'title' && typeof value === 'string' && value.trim()) next.name = value.trim();
  if (id === 'difficulty') next.ai = { ...next.ai, attackRatio: value === 'easy' ? 1.8 : value === 'hard' ? 1.25 : 1.5 };
  if (id === 'lifespan') next.rules = { ...next.rules, lifespan: !!value };
  if (id === 'playerFaction' && next.scenario) next.scenario.playerFaction = String(value);
  if (id === 'keepEvents' && next.scenario && !value) next.scenario.events = [];
  next.updatedAt = now();
  return next;
}

// ---------------- offline skeletons ----------------

const REGION_CENTER: Record<Exclude<Region, 'all'>, CityPos> = {
  central: { x: 62, y: 46 },
  north: { x: 72, y: 18 },
  south: { x: 60, y: 72 },
  west: { x: 18, y: 55 },
};

function dist(a: CityPos, b: CityPos) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Collect every officer/faction/city id an event refers to (not ids it creates). */
export function eventRefs(ev: unknown): { factions: string[]; officers: string[]; cities: string[] } {
  const out = { factions: [] as string[], officers: [] as string[], cities: [] as string[] };
  const walk = (v: unknown, key = '') => {
    if (Array.isArray(v)) {
      for (const x of v) {
        if (typeof x === 'string') {
          if (key === 'followers') out.officers.push(x);
          else if (key === 'factionAlive' || key === 'factionDead') out.factions.push(x);
        } else walk(x, key);
      }
      return;
    }
    if (!v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (typeof x === 'string') {
        if (k === 'faction' || k === 'a' || k === 'b' || k === 'by') out.factions.push(x);
        else if (k === 'officer') out.officers.push(x);
        else if (k === 'city') out.cities.push(x);
      } else if (k === 'officerStatus' || k === 'officerFaction') {
        out.officers.push(...Object.keys(x as object));
        if (k === 'officerFaction') out.factions.push(...Object.values(x as Record<string, string>));
      } else if (k === 'cityOwner') {
        out.cities.push(...Object.keys(x as object));
        out.factions.push(...(Object.values(x as Record<string, string | null>).filter(Boolean) as string[]));
      } else if (k === 'faction' && x && typeof x === 'object') {
        // independence creates this faction; not a reference
      } else walk(x, k);
    }
  };
  walk(ev);
  return out;
}

/** A region of the 194 map, grown outward from its centre so it stays connected. */
export function buildRomanceSkeleton(a: InterviewAnswers): Pick<RtkProject, 'scenario' | 'roster' | 'positions'> {
  const all = RTK194.cities;
  const count = Math.max(2, Math.min(a.cityCount ?? 10, all.length));
  let chosen: string[];
  if (!a.region || a.region === 'all' || count >= all.length) chosen = all.slice(0, count).map((c) => c.id);
  else {
    const centre = REGION_CENTER[a.region];
    const byDist = [...all].sort((x, y) => dist(RTK194_CITY_POS[x.id], centre) - dist(RTK194_CITY_POS[y.id], centre));
    chosen = [byDist[0].id];
    while (chosen.length < count) {
      const frontier = new Set<string>();
      for (const id of chosen) for (const n of all.find((c) => c.id === id)!.adjacent) if (!chosen.includes(n)) frontier.add(n);
      if (!frontier.size) break;
      const nextId = [...frontier].sort((x, y) => dist(RTK194_CITY_POS[x], centre) - dist(RTK194_CITY_POS[y], centre) || x.localeCompare(y))[0];
      chosen.push(nextId);
    }
  }
  const inSet = new Set(chosen);
  // Factions that own a chosen city, biggest first; keep the requested number.
  const owned = new Map<string, number>();
  for (const c of all) if (inSet.has(c.id) && c.owner) owned.set(c.owner, (owned.get(c.owner) ?? 0) + 1);
  const keep = new Set(
    [...owned.entries()]
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .slice(0, Math.max(2, a.factionCount ?? owned.size))
      .map(([f]) => f),
  );
  const cities = all
    .filter((c) => inSet.has(c.id))
    .map((c) => ({ ...structuredClone(c), owner: c.owner && keep.has(c.owner) ? c.owner : null, adjacent: c.adjacent.filter((n) => inSet.has(n)) }))
    .map((c) => (c.owner ? c : { ...c, troops: 0, training: 0 }));
  const firstCityOf = (f: string) => cities.find((c) => c.owner === f)?.id;
  const factions = RTK194.factions.filter((f) => keep.has(f.id)).map((f) => ({ ...f }));
  const rulers = new Set(factions.map((f) => f.ruler));
  const officers = RTK194.officers
    .filter((o) => inSet.has(o.city) || (o.faction && keep.has(o.faction)))
    .map((o) => {
      const x = structuredClone(o);
      if (x.faction && !keep.has(x.faction)) {
        x.faction = null;
        x.hidden = true;
      }
      if (!inSet.has(x.city)) x.city = x.faction ? firstCityOf(x.faction)! : chosen[0];
      return x;
    })
    // A faction's ruler must stand in one of its cities.
    .map((x) => (rulers.has(x.id) && cities.find((c) => c.id === x.city)?.owner !== x.faction ? { ...x, city: firstCityOf(x.faction!)! } : x));
  const ids = new Set(officers.map((o) => o.id));
  const cityIds = new Set(cities.map((c) => c.id));
  // Keep events whose people and places all exist; a faction created by a kept
  // event (孫策自立 → 孫策軍) counts as existing for later events.
  const allowed = new Set(keep);
  let events: NonNullable<CampaignScenarioSpec['events']> = [];
  for (let changed = true; changed; ) {
    changed = false;
    events = (RTK194.events ?? []).filter((ev) => {
      const r = eventRefs(ev);
      return r.factions.every((f) => allowed.has(f)) && r.officers.every((o) => ids.has(o)) && r.cities.every((c) => cityIds.has(c));
    });
    for (const ev of events)
      for (const a of ev.actions as Array<{ kind: string; faction?: { id?: string } }>)
        if (a.kind === 'independence' && a.faction?.id && !allowed.has(a.faction.id)) {
          allowed.add(a.faction.id);
          changed = true;
        }
  }
  const scenario: CampaignScenarioSpec = {
    id: 'custom',
    name: a.title ?? '群雄割據',
    startYear: RTK194.startYear,
    startMonth: 1,
    playerFaction: factions.find((f) => f.id === 'liu')?.id ?? factions[0].id,
    factions,
    cities,
    officers,
    events,
    seed: 194,
  };
  const roster: Record<string, OfficerSpec> = {};
  for (const o of officers) roster[o.id] = structuredClone(RTK194_OFFICERS[o.id]);
  const positions: Record<string, CityPos> = {};
  // Stretch the region to fill the map preview.
  const ps = chosen.map((id) => RTK194_CITY_POS[id]);
  const minX = Math.min(...ps.map((p) => p.x));
  const maxX = Math.max(...ps.map((p) => p.x));
  const minY = Math.min(...ps.map((p) => p.y));
  const maxY = Math.max(...ps.map((p) => p.y));
  for (const id of chosen) {
    const p = RTK194_CITY_POS[id];
    positions[id] = {
      x: Math.round(8 + ((p.x - minX) / Math.max(1, maxX - minX)) * 84),
      y: Math.round(8 + ((p.y - minY) / Math.max(1, maxY - minY)) * 80),
    };
  }
  return { scenario, roster, positions };
}

/** Small deterministic generator so original worlds look the same for the same answers. */
function mulberry(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = '趙錢孫李周吳鄭王馮陳褚衛蔣沈韓楊朱秦尤許何呂施張孔曹嚴華金魏陶姜謝鄒蘇潘葛范彭魯韋馬方任袁柳鮑史唐費薛雷賀倪湯殷羅郝安常樂于傅齊康伍余元顧孟黃穆蕭尹姚邵汪祁毛狄米貝明臧計伏成戴宋茅龐熊紀舒屈項祝董梁杜阮藍閔席季麻強賈路婁危江童顏郭梅盛林刁鍾徐邱駱高夏蔡田樊胡凌霍虞萬支柯管盧莫經房裘解應宗丁宣鄧單杭洪包諸左石崔吉龔程邢裴陸榮翁荀甄';
const GIVEN = '仲伯叔季文武德明義忠信勇威雄昭烈光宏遠靖安平定世子元公孝仁禮智達成正興霸奉翼休伯允玄元直雲飛羽備操權瑜肅蒙遜統亮懿昂淵琰攸彧嘉昱禎儀通超慈寧典續邈岱舉';
const PLACE_A = '青臨安平陽長宣永昌南北東西洛涼雍并徐揚荊益幽冀兗豫交廣漢建定隴武寧襄樂高';
const PLACE_B = '陽城平安州陵川原京都關江郡口谷山水亭';
const COLORS = ['#2f5fb3', '#b33a2f', '#2f7a3f', '#8a3fb3', '#b38a2f', '#16a085', '#a04000', '#5d6d7e', '#c9b23a', '#af7ac5', '#d68910', '#7fb3d5', '#85929e', '#c0392b'];

export function buildOriginalSkeleton(a: InterviewAnswers, seed = 1): Pick<RtkProject, 'scenario' | 'roster' | 'positions'> {
  const rnd = mulberry(seed * 9973 + (a.cityCount ?? 10) * 31 + (a.factionCount ?? 4));
  const pick = (s: string) => s[Math.floor(rnd() * s.length)];
  const n = Math.max(4, Math.min(30, a.cityCount ?? 10));
  const fCount = Math.max(2, Math.min(14, a.factionCount ?? 4, Math.floor(n / 2)));
  const usedNames = new Set<string>();
  const uniq = (make: () => string) => {
    for (let i = 0; i < 50; i++) {
      const s = make();
      if (!usedNames.has(s)) {
        usedNames.add(s);
        return s;
      }
    }
    const s = make() + usedNames.size;
    usedNames.add(s);
    return s;
  };
  // Cities on a jittered grid.
  const cols = Math.ceil(Math.sqrt(n * 1.4));
  const rows = Math.ceil(n / cols);
  const positions: Record<string, CityPos> = {};
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `c${i + 1}`;
    ids.push(id);
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    positions[id] = {
      x: Math.round(10 + (cx + 0.5 + (rnd() - 0.5) * 0.5) * (80 / cols)),
      y: Math.round(10 + (cy + 0.5 + (rnd() - 0.5) * 0.5) * (80 / rows)),
    };
  }
  // Link each city to its two nearest, then make sure everything is connected.
  const links = new Set<string>();
  const link = (x: string, y: string) => links.add([x, y].sort().join('|'));
  for (const id of ids) {
    const near = ids.filter((o) => o !== id).sort((x, y) => dist(positions[id], positions[x]) - dist(positions[id], positions[y]));
    link(id, near[0]);
    if (near[1] && rnd() < 0.8) link(id, near[1]);
  }
  const component = (start: string) => {
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const c = stack.pop()!;
      for (const l of links) {
        const [x, y] = l.split('|');
        const o = x === c ? y : y === c ? x : null;
        if (o && !seen.has(o)) {
          seen.add(o);
          stack.push(o);
        }
      }
    }
    return seen;
  };
  for (let guard = 0; guard < n; guard++) {
    const seen = component(ids[0]);
    if (seen.size === n) break;
    let bestPair: [string, string] | null = null;
    for (const x of seen) for (const y of ids) if (!seen.has(y) && (!bestPair || dist(positions[x], positions[y]) < dist(positions[bestPair[0]], positions[bestPair[1]]))) bestPair = [x, y];
    link(bestPair![0], bestPair![1]);
  }
  const adjacent = (id: string) =>
    [...links]
      .map((l) => l.split('|'))
      .filter(([x, y]) => x === id || y === id)
      .map(([x, y]) => (x === id ? y : x));
  // Faction capitals spread apart; each faction grows to 1-3 cities.
  const capitals: string[] = [ids[Math.floor(rnd() * n)]];
  while (capitals.length < fCount) {
    const far = ids.filter((id) => !capitals.includes(id)).sort((x, y) => Math.min(...capitals.map((c) => dist(positions[y], positions[c]))) - Math.min(...capitals.map((c) => dist(positions[x], positions[c]))))[0];
    capitals.push(far);
  }
  const owner: Record<string, string | null> = Object.fromEntries(ids.map((id) => [id, null]));
  capitals.forEach((c, i) => (owner[c] = `f${i + 1}`));
  for (let round = 0; round < 2; round++) {
    capitals.forEach((c, i) => {
      const free = adjacent(c).filter((x) => owner[x] === null);
      if (free.length && rnd() < 0.7) owner[free[0]] = `f${i + 1}`;
    });
  }
  const roster: Record<string, OfficerSpec> = {};
  const officers: CampaignScenarioSpec['officers'] = [];
  const makeOfficer = (faction: string | null, city: string, born: number, strong: boolean) => {
    const id = `o${officers.length + 1}`;
    const name = uniq(() => pick(SURNAMES) + pick(GIVEN) + (rnd() < 0.3 ? pick(GIVEN) : ''));
    const base = strong ? 60 : 35;
    const r = () => Math.round(base + rnd() * (100 - base));
    roster[id] = { id, name, stats: { lead: r(), war: r(), int: r(), pol: r(), cha: r() } };
    officers.push({ id, faction, city, born, deathYear: born + 50 + Math.floor(rnd() * 25), hidden: faction ? undefined : true, affinity: Math.floor(rnd() * 150) });
    return id;
  };
  const factions: CampaignScenarioSpec['factions'] = capitals.map((c, i) => {
    const fid = `f${i + 1}`;
    const ruler = makeOfficer(fid, c, 150 + Math.floor(rnd() * 20), true);
    for (let k = 0; k < 3; k++) makeOfficer(fid, c, 150 + Math.floor(rnd() * 25), rnd() < 0.5);
    return { id: fid, name: `${roster[ruler].name.slice(0, 1)}氏`, color: COLORS[i % COLORS.length], ruler };
  });
  for (let k = 0; k < Math.ceil(n / 3); k++) makeOfficer(null, ids[Math.floor(rnd() * n)], 160 + Math.floor(rnd() * 20), rnd() < 0.4);
  const start = 194;
  const cities: CampaignScenarioSpec['cities'] = ids.map((id) => {
    const size = rnd();
    const pop = Math.round((120000 + size * 280000) / 1000) * 1000;
    const agri = Math.round(220 + size * 220);
    const comm = Math.round(180 + size * 220);
    const o = owner[id];
    return {
      id,
      name: uniq(() => pick(PLACE_A) + pick(PLACE_B)),
      owner: o,
      adjacent: adjacent(id),
      population: pop,
      agriculture: agri,
      agricultureMax: Math.round(agri * 2.2),
      commerce: comm,
      commerceMax: Math.round(comm * 2.2),
      floodControl: 50,
      defense: o ? 600 + Math.round(size * 900) : 400,
      defenseMax: 2500,
      gold: o ? 800 + Math.round(size * 800) : 200,
      food: o ? 9000 + Math.round(size * 9000) : 2000,
      troops: o ? 6000 + Math.round(size * 8000) : 0,
      training: o ? 50 : 0,
      loyalty: 60,
    };
  });
  return {
    scenario: { id: 'custom', name: a.title ?? '原創劇本', startYear: start, startMonth: 1, playerFaction: 'f1', factions, cities, officers, events: [], seed },
    roster,
    positions,
  };
}

/** Build the skeleton offline from the round-1 answers. */
export function buildSkeleton(p: RtkProject): RtkProject {
  const next = structuredClone(p);
  const built = p.answers.theme === 'original' ? buildOriginalSkeleton(p.answers) : buildRomanceSkeleton(p.answers);
  next.scenario = built.scenario;
  next.roster = built.roster;
  next.positions = built.positions;
  next.updatedAt = now();
  return next;
}

// ---------------- validation ----------------

export interface Issue {
  step: StepId;
  level: 'error' | 'warn';
  text: string;
}

/** Problems found in the project, each pointing at the step that fixes it. */
export function validateProject(p: RtkProject): Issue[] {
  const out: Issue[] = [];
  const s = p.scenario;
  if (!s) return [{ step: 'interview', level: 'error', text: '還沒有劇本骨架：先完成起手問答。' }];
  if (s.factions.length < 2) out.push({ step: 'factions', level: 'error', text: '至少需要 2 個勢力。' });
  for (const f of s.factions) {
    if (!s.cities.some((c) => c.owner === f.id)) out.push({ step: 'factions', level: 'error', text: `${f.name}沒有任何城。` });
    if (!f.name.trim()) out.push({ step: 'factions', level: 'error', text: `勢力 ${f.id} 沒有名稱。` });
  }
  if (s.playerFaction && !s.factions.some((f) => f.id === s.playerFaction)) out.push({ step: 'factions', level: 'error', text: '玩家勢力不存在。' });
  for (const c of s.cities) {
    if (!p.positions[c.id]) out.push({ step: 'cities', level: 'error', text: `${c.name}沒有地圖位置。` });
    if (!c.adjacent.length) out.push({ step: 'cities', level: 'warn', text: `${c.name}沒有相鄰城，無法出征或被攻打。` });
    if (c.owner && c.troops < 1000) out.push({ step: 'cities', level: 'warn', text: `${c.name}兵力不到 1000。` });
  }
  const officerCount = new Map<string, number>();
  for (const o of s.officers) if (o.faction) officerCount.set(o.faction, (officerCount.get(o.faction) ?? 0) + 1);
  for (const f of s.factions) if ((officerCount.get(f.id) ?? 0) < 2) out.push({ step: 'officers', level: 'warn', text: `${f.name}只有 ${officerCount.get(f.id) ?? 0} 名武將。` });
  for (const o of s.officers) {
    if (!p.roster[o.id]) out.push({ step: 'officers', level: 'error', text: `武將 ${o.id} 缺少能力資料。` });
    if (o.deathYear <= o.born) out.push({ step: 'officers', level: 'error', text: `${p.roster[o.id]?.name ?? o.id}的死亡年早於出生年。` });
  }
  try {
    createCampaignState(s, rtkData(p));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const step: StepId = /event/.test(msg) ? 'events' : /officer|ruler|debut/.test(msg) ? 'officers' : /city|neighbour/.test(msg) ? 'cities' : 'factions';
    out.push({ step, level: 'error', text: `載入失敗：${msg}` });
  }
  return out;
}

export function issuesByStep(issues: Issue[]): Record<StepId, Issue[]> {
  const out = Object.fromEntries(STEPS.map((s) => [s.id, [] as Issue[]])) as Record<StepId, Issue[]>;
  for (const i of issues) out[i.step].push(i);
  return out;
}

// ---------------- small edits used by the editors ----------------

export function uniqueId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  for (let i = 1; ; i++) if (!set.has(`${prefix}${i}`)) return `${prefix}${i}`;
}

/** Make a link two-way (or remove it). */
export function setLink(p: RtkProject, a: string, b: string, on: boolean): RtkProject {
  const next = structuredClone(p);
  const ca = next.scenario!.cities.find((c) => c.id === a)!;
  const cb = next.scenario!.cities.find((c) => c.id === b)!;
  const add = (c: typeof ca, id: string) => {
    if (!c.adjacent.includes(id)) c.adjacent.push(id);
  };
  const del = (c: typeof ca, id: string) => (c.adjacent = c.adjacent.filter((x) => x !== id));
  if (on) {
    add(ca, b);
    add(cb, a);
  } else {
    del(ca, b);
    del(cb, a);
  }
  next.updatedAt = now();
  return next;
}

/** Officers from the 194 roster not yet in the project, for "add from the 演義 roster". */
export function romanceRosterAvailable(p: RtkProject): OfficerSpec[] {
  const have = new Set(p.scenario?.officers.map((o) => o.id) ?? []);
  return Object.values(RTK194_OFFICERS)
    .filter((o) => !have.has(o.id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function addRosterOfficer(p: RtkProject, officerId: string, faction: string | null, city: string): RtkProject {
  const next = structuredClone(p);
  const src = RTK194.officers.find((o) => o.id === officerId)!;
  next.roster[officerId] = structuredClone(RTK194_OFFICERS[officerId]);
  next.scenario!.officers.push({ ...structuredClone(src), faction, city, hidden: faction ? undefined : true, debutYear: faction ? Math.min(src.debutYear ?? src.born + 16, next.scenario!.startYear) : src.debutYear });
  next.updatedAt = now();
  return next;
}

/** Everything the 內政試玩頁 needs to play this project. */
export interface PlaytestBundle {
  name: string;
  spec: CampaignScenarioSpec;
  roster: Record<string, OfficerSpec>;
  positions: Record<string, CityPos>;
  rules: CampaignRules;
  ai: FactionAiOptions;
}

export function toPlaytest(p: RtkProject): PlaytestBundle {
  return { name: p.name, spec: structuredClone(p.scenario!), roster: p.roster, positions: p.positions, rules: p.rules, ai: p.ai };
}

export const PLAYTEST_KEY = 'bf.rtk.playtest.v1';

// ---------------- quick balance check ----------------

export interface SimResult {
  seed: number;
  years: number;
  /** Cities held at the end, biggest first. */
  holdings: Array<{ faction: string; name: string; cities: number }>;
  battles: number;
  outcome: string | null;
}

/** Computer-vs-computer run used by step 7 to show whether the setup is lopsided. */
export function quickSim(p: RtkProject, years = 10, seed = 1): SimResult {
  const data = rtkData(p);
  const e = new CampaignEngine(createCampaignState({ ...p.scenario!, playerFaction: '', seed }, data), data, { rules: p.rules });
  for (let m = 0; m < years * 12 && !e.state.outcome; m++) runAiMonth(e, p.ai);
  const count = new Map<string, number>();
  for (const c of Object.values(e.state.cities)) if (c.owner) count.set(c.owner, (count.get(c.owner) ?? 0) + 1);
  return {
    seed,
    years,
    holdings: [...count.entries()].sort((a, b) => b[1] - a[1]).map(([f, n]) => ({ faction: f, name: e.state.factions[f]?.name ?? f, cities: n })),
    battles: e.state.log.filter((l) => /進攻/.test(l)).length,
    outcome: e.state.outcome ? JSON.stringify(e.state.outcome) : null,
  };
}
