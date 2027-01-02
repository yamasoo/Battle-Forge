/**
 * The LLM side of 群雄劇本工坊: build a skeleton from the interview answers, and
 * expand one step at a time ("add three advisers to 曹操軍"). Every answer is
 * normalized, applied to a copy, validated, and sent back with the errors for
 * up to three repair rounds. Nothing touches the project until the user accepts.
 */
import type { CampaignScenarioSpec, OfficerSpec } from '@battle-forge/rtk-rules';
import { type InterviewAnswers, type RtkProject, type StepId, now, validateProject } from './model.ts';

export type LlmCall = (prompt: string, previousErrors: string[], round: number) => Promise<string>;

export const MAX_REPAIR_ROUNDS = 3;

const SYSTEM = [
  '你是三國題材戰略遊戲的劇本設計助手，只輸出一個合法 JSON 物件，不要任何說明文字。',
  '能力值都是 1～100 的整數：lead 統率、war 武力、int 智力、pol 政治、cha 魅力。',
  '地圖座標 x、y 是 0～100，x 由西向東、y 由北向南。',
  'id 只用小寫英文、數字與底線。名稱用繁體中文。',
].join('\n');

/** Ask the Studio server's configured LLM. Throws on network or provider errors. */
export function serverLlm(fetchImpl: typeof fetch = fetch, systemPrompt = SYSTEM): LlmCall {
  return async (prompt, previousErrors) => {
    const res = await fetchImpl('./api/ai/llm-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, systemPrompt, previousErrors }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; content?: string; error?: string };
    if (!res.ok || !data.ok) throw new Error(data.error || `AI 服務回應 ${res.status}`);
    return data.content ?? '';
  };
}

export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('回覆裡沒有 JSON 物件');
  return JSON.parse(text.slice(start, end + 1));
}

const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const str = (v: unknown, d = '') => (typeof v === 'string' && v.trim() ? v.trim() : d);
const idOf = (v: unknown, d: string) => {
  const s = str(v, d).toLowerCase().replace(/[^a-z0-9_]/g, '_');
  return s || d;
};

// ---------------- skeleton ----------------

/** How much pasted source text goes into one prompt (characters). */
export const SOURCE_LIMIT = 8000;

/** Trim pasted source text to the prompt budget, cutting at a paragraph or sentence end. */
export function sourceExcerpt(text: string | undefined, limit = SOURCE_LIMIT): { text: string; cut: boolean } {
  const t = (text ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (t.length <= limit) return { text: t, cut: false };
  const head = t.slice(0, limit);
  const end = Math.max(head.lastIndexOf('\n'), head.lastIndexOf('。'));
  return { text: head.slice(0, end > limit * 0.6 ? end + 1 : limit), cut: true };
}

export function skeletonPrompt(a: InterviewAnswers): string {
  const src = sourceExcerpt(a.source);
  return [
    `請設計一個${a.theme === 'history' ? '歷史' : '三國'}戰略遊戲劇本：「${a.title ?? '群雄割據'}」。`,
    a.theme === 'history'
      ? `題材：${a.setting ?? '歷史'}${a.period ? `，從「${a.period}」開始` : ''}。一律使用真實的歷史人物、勢力與地名（中文常用譯名），不要改名、不要虛構，也不要套用三國的人名地名；startYear 與出生、死亡年都用西元；能力依史實表現評估。`
      : `題材：${a.theme === 'original' ? '原創世界（虛構地名與人名，但風格像三國）' : '《三國演義》'}；地區：${a.region ?? '全國'}。`,
    `城市 ${a.cityCount ?? 10} 座、勢力 ${a.factionCount ?? 4} 個；每個勢力 3～6 名武將，另外 2～4 名在野武將。`,
    a.notes ? `使用者補充：${a.notes}` : '',
    src.text
      ? `以下是使用者提供的參考資料${src.cut ? '（節錄開頭）' : ''}，請優先依資料決定開始年份、勢力與君主、各城歸屬、登場武將（能力依資料表現估計），並把裡面的重要情節寫成 events（trigger 用 monthStart 指定年月，actions 用 log／joinFaction／independence／setRelation／transferCity／startDuel 等）：\n<<<原文\n${src.text}\n原文>>>`
      : '',
    '輸出格式：',
    '{"startYear":194,',
    ' "factions":[{"id":"cao","name":"曹操軍","color":"#2f5fb3","ruler":"cao_cao"}],',
    ' "cities":[{"id":"chenliu","name":"陳留","owner":"cao","x":52,"y":43,"size":3,"troops":13000,"defense":1300,"adjacent":["xuchang"]}],',
    ' "officers":[{"id":"cao_cao","name":"曹操","lead":96,"war":72,"int":92,"pol":94,"cha":96,"born":155,"death":220,"faction":"cao","city":"chenliu"}],',
    ' "events":[{"id":"taoyuan","trigger":{"kind":"monthStart","year":194,"month":3},"actions":[{"kind":"log","text":"劉備三讓徐州"},{"kind":"transferCity","city":"xiapi","faction":"liu"}]}]}',
    'size 是 1～3（小中大），沒有主人的城 owner 用 null。在野武將 faction 用 null。每個勢力的君主要在自己的城裡。',
  ]
    .filter(Boolean)
    .join('\n');
}

const SIZE = {
  1: { population: 150000, agriculture: 240, commerce: 200, gold: 600, food: 8000 },
  2: { population: 260000, agriculture: 330, commerce: 290, gold: 1000, food: 12000 },
  3: { population: 400000, agriculture: 420, commerce: 400, gold: 1600, food: 18000 },
} as const;

type RawCity = { id?: unknown; name?: unknown; owner?: unknown; x?: unknown; y?: unknown; size?: unknown; troops?: unknown; defense?: unknown; adjacent?: unknown };
type RawOfficer = Record<string, unknown>;

function cityFromRaw(c: RawCity, i: number) {
  const size = int(c.size, 1, 3, 2) as 1 | 2 | 3;
  const t = SIZE[size];
  const owner = c.owner === null || c.owner === undefined || c.owner === '' ? null : idOf(c.owner, '');
  return {
    id: idOf(c.id, `city${i + 1}`),
    name: str(c.name, `城${i + 1}`),
    owner: owner || null,
    adjacent: Array.isArray(c.adjacent) ? c.adjacent.map((x) => idOf(x, '')).filter(Boolean) : [],
    population: t.population,
    agriculture: t.agriculture,
    agricultureMax: Math.round(t.agriculture * 2.2),
    commerce: t.commerce,
    commerceMax: Math.round(t.commerce * 2.2),
    floodControl: 50,
    defense: int(c.defense, 0, 5000, owner ? 800 : 400),
    defenseMax: 2000 + 500 * size,
    gold: owner ? t.gold : 200,
    food: owner ? t.food : 2000,
    troops: owner ? int(c.troops, 0, 60000, 8000) : 0,
    training: owner ? 50 : 0,
    loyalty: 60,
  };
}

function officerFromRaw(o: RawOfficer, i: number, startYear: number): { spec: CampaignScenarioSpec['officers'][number]; roster: OfficerSpec } {
  const id = idOf(o.id, `officer${i + 1}`);
  const born = int(o.born, startYear - 80, startYear + 30, startYear - 30);
  const faction = o.faction === null || o.faction === undefined || o.faction === '' ? null : idOf(o.faction, '');
  const debut = o.debut ?? o.debutYear;
  return {
    spec: {
      id,
      faction: faction || null,
      city: idOf(o.city, ''),
      born,
      deathYear: Math.max(born + 20, int(o.death ?? o.deathYear, born + 20, born + 100, born + 60)),
      loyalty: o.loyalty === undefined ? undefined : int(o.loyalty, 0, 100, 80),
      hidden: faction ? undefined : true,
      debutYear: debut === undefined ? (faction ? Math.min(born + 16, startYear) : undefined) : int(debut, born, born + 60, born + 16),
      kin: Array.isArray(o.kin) ? o.kin.map((x) => idOf(x, '')).filter(Boolean) : undefined,
    },
    roster: {
      id,
      name: str(o.name, `武將${i + 1}`),
      stats: { lead: int(o.lead, 1, 100, 60), war: int(o.war, 1, 100, 60), int: int(o.int, 1, 100, 60), pol: int(o.pol, 1, 100, 60), cha: int(o.cha, 1, 100, 60) },
    },
  };
}

/** Turn the LLM's skeleton JSON into project parts, filling sensible defaults. */
export function normalizeSkeleton(raw: unknown, a: InterviewAnswers): Pick<RtkProject, 'scenario' | 'roster' | 'positions'> {
  const r = (raw ?? {}) as { startYear?: unknown; factions?: unknown; cities?: RawCity[]; officers?: RawOfficer[]; events?: unknown };
  if (!Array.isArray(r.cities) || !Array.isArray(r.factions) || !Array.isArray(r.officers)) throw new Error('JSON 需要 factions、cities、officers 三個陣列');
  // Any era: 春秋 (-770) to modern times.
  const startYear = int(r.startYear, -1000, 2100, 194);
  const cities = r.cities.map(cityFromRaw);
  const ids = new Set(cities.map((c) => c.id));
  for (const c of cities) c.adjacent = c.adjacent.filter((x) => ids.has(x) && x !== c.id);
  for (const c of cities) for (const x of c.adjacent) {
    const o = cities.find((y) => y.id === x)!;
    if (!o.adjacent.includes(c.id)) o.adjacent.push(c.id);
  }
  const positions: RtkProject['positions'] = {};
  r.cities.forEach((c, i) => (positions[cities[i].id] = { x: int(c.x, 0, 100, 50), y: int(c.y, 0, 100, 50) }));
  const factions = (r.factions as Array<Record<string, unknown>>).map((f, i) => ({
    id: idOf(f.id, `f${i + 1}`),
    name: str(f.name, `勢力${i + 1}`),
    color: /^#[0-9a-f]{6}$/i.test(str(f.color)) ? str(f.color) : ['#2f5fb3', '#b33a2f', '#2f7a3f', '#8a3fb3', '#b38a2f', '#16a085'][i % 6],
    ruler: idOf(f.ruler, ''),
  }));
  const roster: Record<string, OfficerSpec> = {};
  const officers = r.officers.map((o, i) => {
    const x = officerFromRaw(o, i, startYear);
    roster[x.spec.id] = x.roster;
    return x.spec;
  });
  return {
    scenario: {
      id: 'custom',
      name: a.title ?? '劇本',
      startYear,
      startMonth: 1,
      playerFaction: factions[0]?.id ?? '',
      factions,
      cities,
      officers,
      events: Array.isArray(r.events) ? (r.events as CampaignScenarioSpec['events']) : [],
      seed: 194,
    },
    roster,
    positions,
  };
}

export interface AiResult<T> {
  ok: boolean;
  value: T | null;
  rounds: number;
  errors: string[];
}

/** Errors that block loading; warnings do not trigger a repair round. */
function blocking(p: RtkProject): string[] {
  return validateProject(p)
    .filter((i) => i.level === 'error')
    .map((i) => i.text);
}

export async function aiSkeleton(p: RtkProject, call: LlmCall): Promise<AiResult<RtkProject>> {
  const prompt = skeletonPrompt(p.answers);
  let errors: string[] = [];
  for (let round = 1; round <= MAX_REPAIR_ROUNDS; round++) {
    try {
      const built = normalizeSkeleton(extractJson(await call(prompt, errors, round)), p.answers);
      const next: RtkProject = { ...structuredClone(p), ...built, updatedAt: now() };
      errors = blocking(next);
      if (!errors.length) return { ok: true, value: next, rounds: round, errors: [] };
    } catch (err) {
      errors = [err instanceof Error ? err.message : String(err)];
    }
  }
  return { ok: false, value: null, rounds: MAX_REPAIR_ROUNDS, errors };
}

// ---------------- step-by-step expansion ----------------

export interface ProjectPatch {
  factions?: Array<Record<string, unknown>>;
  cities?: RawCity[];
  officers?: RawOfficer[];
  events?: CampaignScenarioSpec['events'];
}

export interface PatchSummary {
  added: Record<'factions' | 'cities' | 'officers' | 'events', string[]>;
  updated: Record<'factions' | 'cities' | 'officers' | 'events', string[]>;
}

/** Compact view of the project so the prompt stays small. */
export function projectBrief(p: RtkProject): string {
  const s = p.scenario!;
  return JSON.stringify({
    startYear: s.startYear,
    factions: s.factions,
    cities: s.cities.map((c) => ({ id: c.id, name: c.name, owner: c.owner, troops: c.troops, adjacent: c.adjacent, ...p.positions[c.id] })),
    officers: s.officers.map((o) => ({ id: o.id, name: p.roster[o.id]?.name, ...p.roster[o.id]?.stats, faction: o.faction, city: o.city, born: o.born, death: o.deathYear })),
    events: (s.events ?? []).map((e) => ({ id: e.id, trigger: e.trigger.kind })),
  });
}

const STEP_FOCUS: Record<StepId, string> = {
  interview: '整體',
  factions: '勢力（factions）',
  cities: '城市（cities，含 x、y、adjacent）',
  officers: '武將（officers）',
  events: '事件（events，觸發 monthStart/cityCaptured/rulerDied/officerDebut；動作 log/joinFaction/independence/setRelation/breakAlliances/loyaltyShift/addResources/setLoyalty/transferCity/startDuel）',
  rules: '整體',
  assets: '整體',
  check: '整體',
};

export function expansionPrompt(p: RtkProject, step: StepId, request: string): string {
  return [
    `目前的劇本：${projectBrief(p)}`,
    `使用者在「${STEP_FOCUS[step]}」步驟要求：${request}`,
    '只輸出要新增或修改的部分，格式：{"factions":[],"cities":[],"officers":[],"events":[]}。',
    '沿用既有 id 表示修改該項（只需給要改的欄位）；新的 id 表示新增。不要刪除東西。',
    '武將欄位：id,name,lead,war,int,pol,cha,born,death,faction,city,loyalty,debut；城市欄位：id,name,owner,x,y,size,troops,defense,adjacent。',
  ].join('\n');
}

/** Merge a patch into a copy of the project. */
export function applyPatch(p: RtkProject, patch: ProjectPatch): { project: RtkProject; summary: PatchSummary } {
  const next = structuredClone(p);
  const s = next.scenario!;
  const summary: PatchSummary = {
    added: { factions: [], cities: [], officers: [], events: [] },
    updated: { factions: [], cities: [], officers: [], events: [] },
  };
  for (const [i, f] of (patch.factions ?? []).entries()) {
    const id = idOf(f.id, `f${s.factions.length + i + 1}`);
    const cur = s.factions.find((x) => x.id === id);
    if (cur) {
      if (f.name) cur.name = str(f.name, cur.name);
      if (f.color) cur.color = str(f.color, cur.color);
      if (f.ruler) cur.ruler = idOf(f.ruler, cur.ruler);
      summary.updated.factions.push(cur.name);
    } else {
      s.factions.push({ id, name: str(f.name, id), color: str(f.color, '#888888'), ruler: idOf(f.ruler, '') });
      summary.added.factions.push(str(f.name, id));
    }
  }
  for (const [i, c] of (patch.cities ?? []).entries()) {
    const id = idOf(c.id, `city${s.cities.length + i + 1}`);
    const cur = s.cities.find((x) => x.id === id);
    if (cur) {
      if (c.name !== undefined) cur.name = str(c.name, cur.name);
      if (c.owner !== undefined) cur.owner = c.owner === null ? null : idOf(c.owner, '');
      if (c.troops !== undefined) cur.troops = int(c.troops, 0, 60000, cur.troops);
      if (c.defense !== undefined) cur.defense = int(c.defense, 0, 5000, cur.defense);
      if (Array.isArray(c.adjacent)) for (const a of c.adjacent.map((x) => idOf(x, ''))) if (a && !cur.adjacent.includes(a)) cur.adjacent.push(a);
      if (c.x !== undefined || c.y !== undefined) next.positions[id] = { x: int(c.x, 0, 100, next.positions[id]?.x ?? 50), y: int(c.y, 0, 100, next.positions[id]?.y ?? 50) };
      summary.updated.cities.push(cur.name);
    } else {
      const nc = cityFromRaw({ ...c, id }, s.cities.length);
      s.cities.push(nc);
      next.positions[id] = { x: int(c.x, 0, 100, 50), y: int(c.y, 0, 100, 50) };
      summary.added.cities.push(nc.name);
    }
  }
  // Links are always two-way and only between existing cities.
  const ids = new Set(s.cities.map((c) => c.id));
  for (const c of s.cities) c.adjacent = c.adjacent.filter((x) => ids.has(x) && x !== c.id);
  for (const c of s.cities) for (const x of c.adjacent) {
    const o = s.cities.find((y) => y.id === x)!;
    if (!o.adjacent.includes(c.id)) o.adjacent.push(c.id);
  }
  for (const [i, o] of (patch.officers ?? []).entries()) {
    const id = idOf(o.id, `officer${s.officers.length + i + 1}`);
    const cur = s.officers.find((x) => x.id === id);
    if (cur) {
      const r = next.roster[id];
      if (o.name) r.name = str(o.name, r.name);
      for (const k of ['lead', 'war', 'int', 'pol', 'cha'] as const) if (o[k] !== undefined) r.stats[k] = int(o[k], 1, 100, r.stats[k]);
      if (o.faction !== undefined) cur.faction = o.faction === null ? null : idOf(o.faction, '');
      if (o.city !== undefined) cur.city = idOf(o.city, cur.city);
      if (o.loyalty !== undefined) cur.loyalty = int(o.loyalty, 0, 100, cur.loyalty ?? 80);
      summary.updated.officers.push(r.name);
    } else {
      const x = officerFromRaw({ ...o, id }, s.officers.length, s.startYear);
      s.officers.push(x.spec);
      next.roster[id] = x.roster;
      summary.added.officers.push(x.roster.name);
    }
  }
  for (const ev of patch.events ?? []) {
    if (!ev || typeof ev.id !== 'string') continue;
    const events = (s.events ??= []);
    const at = events.findIndex((e) => e.id === ev.id);
    if (at >= 0) {
      events[at] = ev;
      summary.updated.events.push(ev.id);
    } else {
      events.push(ev);
      summary.added.events.push(ev.id);
    }
  }
  next.updatedAt = now();
  return { project: next, summary };
}

export function describeSummary(sum: PatchSummary): string {
  const NAMES = { factions: '勢力', cities: '城', officers: '武將', events: '事件' } as const;
  const parts: string[] = [];
  for (const k of Object.keys(NAMES) as Array<keyof typeof NAMES>) {
    if (sum.added[k].length) parts.push(`新增${NAMES[k]} ${sum.added[k].length}：${sum.added[k].join('、')}`);
    if (sum.updated[k].length) parts.push(`修改${NAMES[k]} ${sum.updated[k].length}：${sum.updated[k].join('、')}`);
  }
  return parts.join('；') || '沒有變更';
}

export async function aiExpand(p: RtkProject, step: StepId, request: string, call: LlmCall): Promise<AiResult<{ project: RtkProject; summary: PatchSummary }>> {
  const prompt = expansionPrompt(p, step, request);
  let errors: string[] = [];
  for (let round = 1; round <= MAX_REPAIR_ROUNDS; round++) {
    try {
      const patch = extractJson(await call(prompt, errors, round)) as ProjectPatch;
      const result = applyPatch(p, patch);
      errors = blocking(result.project);
      if (!errors.length) return { ok: true, value: result, rounds: round, errors: [] };
    } catch (err) {
      errors = [err instanceof Error ? err.message : String(err)];
    }
  }
  return { ok: false, value: null, rounds: MAX_REPAIR_ROUNDS, errors };
}
