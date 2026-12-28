/**
 * 戰棋工坊的 AI 編劇：章節大綱、對話、敵軍配置。每次回覆都先套到副本、
 * 用正式規則檢查（能不能開戰），不通過就把錯誤送回去，最多 3 次；使用者按「套用」才寫入。
 */
import type { ChapterSpec, EnemySpec, Line } from '@battle-forge/srpg-rules';
import { DEFAULT_CLASSES } from '@battle-forge/srpg-rules';
import { type BfStory, STORY_FORMAT, STORY_GUIDE, parseStory, storySummary } from '@battle-forge/storykit';
import { type LlmCall, MAX_REPAIR_ROUNDS, SOURCE_LIMIT, extractJson, serverLlm, sourceExcerpt } from '../../rtk/studio/ai.ts';

export { SOURCE_LIMIT };
import { type SrpgProject, at, blankChapter, ensureGenerics, now, offsetOf, uniqueId, validateProject } from './model.ts';

export type { LlmCall };

export const SRPG_SYSTEM = [
  '你是三國題材戰棋遊戲（英傑傳風格）的編劇與關卡設計助手，只輸出一個合法 JSON 物件，不要任何說明文字。',
  '對話用繁體中文，口吻貼近《三國演義》白話改寫，每句 40 字以內。',
  'id 只用小寫英文、數字與底線。',
].join('\n');

export const srpgLlm = (fetchImpl: typeof fetch = fetch) => serverLlm(fetchImpl, SRPG_SYSTEM);

export interface AiResult<T> {
  ok: boolean;
  value: T | null;
  rounds: number;
  errors: string[];
}

const str = (v: unknown, d = '') => (typeof v === 'string' && v.trim() ? v.trim() : d);
const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

function blocking(p: SrpgProject, chapter?: number): string[] {
  return validateProject(p)
    .filter((i) => i.level === 'error' && (chapter === undefined || i.chapter === undefined || i.chapter === chapter))
    .map((i) => i.text);
}

async function loop<T>(call: LlmCall, prompt: string, apply: (raw: unknown) => { project: SrpgProject; summary: string; extra?: T }, check: (p: SrpgProject) => string[]) {
  let errors: string[] = [];
  for (let round = 1; round <= MAX_REPAIR_ROUNDS; round++) {
    try {
      const r = apply(extractJson(await call(prompt, errors, round)));
      errors = check(r.project);
      if (!errors.length) return { ok: true, value: r, rounds: round, errors: [] };
    } catch (err) {
      errors = [err instanceof Error ? err.message : String(err)];
    }
  }
  return { ok: false, value: null, rounds: MAX_REPAIR_ROUNDS, errors };
}

function cast(p: SrpgProject) {
  const c = p.content!;
  return Object.values(c.officers)
    .map((o) => `${o.id}=${o.name}`)
    .join('、');
}

// ---------------- chapter outline ----------------

export function outlinePrompt(p: SrpgProject, request: string): string {
  const c = p.content!;
  return [
    `作品：「${p.name}」；劇情範圍：${p.answers.story || p.answers.premise || '未指定'}`,
    `目前章節：${JSON.stringify(c.chapters.map((ch) => ({ id: ch.id, title: ch.title, summary: ch.summary, objective: ch.objectiveText })))}`,
    `人物：${cast(p)}`,
    `使用者要求：${request}`,
    '輸出 {"chapters":[{"id":"沿用既有 id 表示修改；新 id 表示新增","title":"第N章　標題","summary":"一兩句大綱","objectiveText":"勝利：…　敗北：…"}]}。只改標題、大綱、目標說明，不要刪章。',
  ].join('\n');
}

export async function aiOutline(p: SrpgProject, request: string, call: LlmCall): Promise<AiResult<{ project: SrpgProject; summary: string }>> {
  return loop(
    call,
    outlinePrompt(p, request),
    (raw) => {
      const list = (raw as { chapters?: Array<Record<string, unknown>> }).chapters;
      if (!Array.isArray(list)) throw new Error('需要 chapters 陣列');
      const next = structuredClone(p);
      const c = next.content!;
      const added: string[] = [];
      const changed: string[] = [];
      for (const x of list) {
        const id = str(x.id).toLowerCase().replace(/[^a-z0-9_]/g, '_');
        const cur = c.chapters.find((ch) => ch.id === id);
        const target = cur ?? blankChapter(c.chapters.length, p.answers.deployCap ?? 4, c.lords, id && !c.chapters.some((ch) => ch.id === id) ? id : uniqueId('ch', c.chapters.map((ch) => ch.id)));
        if (x.title) target.title = str(x.title, target.title);
        if (x.summary) target.summary = str(x.summary, target.summary);
        if (x.objectiveText) target.objectiveText = str(x.objectiveText, target.objectiveText);
        if (cur) changed.push(target.title);
        else {
          ensureGenerics(c);
          c.chapters.push(target);
          added.push(target.title);
        }
      }
      next.updatedAt = now();
      return { project: next, summary: [added.length ? `新增 ${added.join('、')}` : '', changed.length ? `修改 ${changed.join('、')}` : ''].filter(Boolean).join('；') || '沒有變更' };
    },
    (np) => blocking(np),
  );
}

// ---------------- dialogue ----------------

export function dialoguePrompt(p: SrpgProject, index: number, request: string): string {
  const ch = p.content!.chapters[index];
  const enemies = ch.enemies.map((e) => p.content!.officers[e.officerId]?.name ?? e.officerId);
  return [
    `作品：「${p.name}」；${ch.title}：${ch.summary}`,
    `勝敗條件：${ch.objectiveText}；時限 ${ch.maxDays} 回合`,
    `我方可能出場：${p.content!.startRoster.map((r) => r.officerId).concat(p.content!.chapters.slice(0, index).flatMap((c) => (c.rewards.joins ?? []).map((j) => j.officerId))).join('、')}；敵方：${[...new Set(enemies)].join('、')}`,
    `人物 id 與名字：${cast(p)}`,
    `使用者要求：${request || '寫這一章的開戰對話（4～6 句）、第 2 或第 3 回合的一段插話（1～2 句）與結束對話（2～4 句）'}`,
    '輸出 {"before":[{"speaker":"人物 id，旁白用空字串","text":"…"}],"talks":[{"turn":2,"lines":[…]}],"after":[…]}。speaker 必須是上面的人物 id 或空字串。',
  ].join('\n');
}

function normalizeLines(raw: unknown, officers: Record<string, { name: string }>): Line[] {
  if (!Array.isArray(raw)) return [];
  const byName = new Map(Object.entries(officers).map(([id, o]) => [o.name, id]));
  return raw
    .map((l) => {
      const x = l as { speaker?: unknown; text?: unknown };
      let speaker = str(x.speaker);
      if (speaker && !officers[speaker]) speaker = byName.get(speaker) ?? '';
      return { speaker, text: str(x.text) };
    })
    .filter((l) => l.text);
}

export async function aiDialogue(p: SrpgProject, index: number, request: string, call: LlmCall): Promise<AiResult<{ project: SrpgProject; summary: string }>> {
  return loop(
    call,
    dialoguePrompt(p, index, request),
    (raw) => {
      const r = raw as { before?: unknown; after?: unknown; talks?: unknown };
      const next = structuredClone(p);
      const ch = next.content!.chapters[index];
      const offs = next.content!.officers;
      const before = normalizeLines(r.before, offs);
      const after = normalizeLines(r.after, offs);
      if (!before.length && !after.length) throw new Error('需要 before 或 after 對話');
      if (before.length) ch.before = before;
      if (after.length) ch.after = after;
      if (Array.isArray(r.talks)) {
        ch.talks = (r.talks as Array<{ turn?: unknown; lines?: unknown }>)
          .map((t) => ({ turn: int(t.turn, 1, ch.maxDays, 2), lines: normalizeLines(t.lines, offs) }))
          .filter((t) => t.lines.length);
      }
      next.updatedAt = now();
      return { project: next, summary: `開戰 ${ch.before.length} 句、回合插話 ${ch.talks?.length ?? 0} 段、結束 ${ch.after.length} 句` };
    },
    (np) => blocking(np, index),
  );
}

// ---------------- enemy placement ----------------

const CLASS_LIST = Object.values(DEFAULT_CLASSES)
  .map((c) => `${c.id}=${c.name}`)
  .join('、');

export function enemiesPrompt(p: SrpgProject, index: number, request: string): string {
  const ch = p.content!.chapters[index];
  const rows: string[] = [];
  const CH: Record<string, string> = { plain: '.', grass: 'g', forest: 'f', mountain: 'm', river: '~', village: 'v', wall: '#', gate: 'G', town: 't', castle: 'C' };
  for (let r = 0; r < ch.map.rows; r++) rows.push(ch.map.tiles.slice(r * ch.map.cols, (r + 1) * ch.map.cols).map((t) => CH[t] ?? '?').join(''));
  return [
    `${ch.title}：${ch.summary}；${ch.objectiveText}`,
    `地圖（${ch.map.cols} 欄 × ${ch.map.rows} 列；. 平原 g 草原 f 森林 m 山 ~ 河 v 村 # 牆 G 門 t 城內 C 本城；河與牆不能站）：\n${rows.join('\n')}`,
    `我方起點（欄,列）：${ch.starts.map((s) => `${offsetOf(s).col},${offsetOf(s).row}`).join(' ')}`,
    `目前敵軍：${JSON.stringify(ch.enemies.map((e) => ({ id: e.id, officerId: e.officerId, classId: e.classId, level: e.level, col: offsetOf(e.pos).col, row: offsetOf(e.pos).row })))}`,
    `可用兵種：${CLASS_LIST}；既有人物：${cast(p)}`,
    `使用者要求：${request}`,
    '輸出 {"officers":[{"id","name","lead","war","int","pol","cha"}],"enemies":[{"id","officerId","classId","level","col","row","behaviour":"aggressive|guard|hold","boss":true}]}。enemies 是這章完整的敵軍名單（會取代目前的）；新的人物放 officers；boss=true 的是勝利目標；不要放在我方起點或不能站的格子。',
  ].join('\n');
}

export async function aiEnemies(p: SrpgProject, index: number, request: string, call: LlmCall): Promise<AiResult<{ project: SrpgProject; summary: string }>> {
  return loop(
    call,
    enemiesPrompt(p, index, request),
    (raw) => {
      const r = raw as { officers?: Array<Record<string, unknown>>; enemies?: Array<Record<string, unknown>> };
      if (!Array.isArray(r.enemies) || !r.enemies.length) throw new Error('需要 enemies 陣列');
      const next = structuredClone(p);
      const c = next.content!;
      const ch: ChapterSpec = c.chapters[index];
      for (const o of r.officers ?? []) {
        const id = str(o.id).toLowerCase().replace(/[^a-z0-9_]/g, '_');
        if (!id || c.officers[id]) continue;
        c.officers[id] = { id, name: str(o.name, id), stats: { lead: int(o.lead, 1, 100, 50), war: int(o.war, 1, 100, 50), int: int(o.int, 1, 100, 40), pol: int(o.pol, 1, 100, 30), cha: int(o.cha, 1, 100, 30) } };
      }
      const taken = new Set<string>(c.startRoster.map((x) => x.officerId));
      const enemies: EnemySpec[] = [];
      const bosses: string[] = [];
      for (const e of r.enemies) {
        const officerId = str(e.officerId);
        if (!c.officers[officerId]) throw new Error(`人物 ${officerId} 不存在，請放進 officers`);
        const classId = str(e.classId);
        if (!DEFAULT_CLASSES[classId]) throw new Error(`兵種 ${classId} 不存在`);
        let id = str(e.id, `${ch.id}_${officerId}`).toLowerCase().replace(/[^a-z0-9_]/g, '_');
        if (taken.has(id)) id = uniqueId(`${id}_`, taken);
        taken.add(id);
        const col = int(e.col, 0, ch.map.cols - 1, 0);
        const row = int(e.row, 0, ch.map.rows - 1, 0);
        const behaviour = ['aggressive', 'guard', 'hold'].includes(str(e.behaviour)) ? (str(e.behaviour) as EnemySpec['behaviour']) : 'aggressive';
        const pos = at(col, row);
        enemies.push({ id, officerId, classId, level: int(e.level, 1, 50, 3), pos, behaviour, guardPos: behaviour === 'guard' ? pos : undefined });
        if (e.boss) bosses.push(id);
      }
      ch.enemies = enemies;
      if (ch.objective.kind === 'defeat' || ch.objective.kind === 'rout') ch.objective = bosses.length ? { kind: 'defeat', units: bosses } : { kind: 'rout' };
      next.updatedAt = now();
      return { project: next, summary: `敵軍 ${enemies.length} 隊${bosses.length ? `，目標：${bosses.map((b) => c.officers[enemies.find((e) => e.id === b)!.officerId].name).join('、')}` : '（全滅）'}` };
    },
    (np) => blocking(np, index),
  );
}

// ---------------- from source text (演義原文) ----------------

export function sourcePrompt(p: SrpgProject, source: string, request: string): string {
  const src = sourceExcerpt(source);
  const c = p.content!;
  return [
    `作品：「${p.name}」；劇情範圍：${p.answers.story || p.answers.premise || '依原文'}`,
    `目前章節：${JSON.stringify(c.chapters.map((ch) => ({ id: ch.id, title: ch.title })))}`,
    `已有人物（id=名字）：${cast(p)}`,
    `使用者要求：${request || '依原文把劇情分成幾章戰役，寫每章的標題、大綱、勝敗說明與開戰、結束對話'}`,
    `原文${src.cut ? '（節錄開頭）' : ''}：\n<<<原文\n${src.text}\n原文>>>`,
    '輸出 {"officers":[{"id":"新人物 id","name":"名字","lead":70,"war":70,"int":60,"pol":50,"cha":50}],',
    ' "chapters":[{"id":"沿用既有 id 表示改寫；新 id 表示新增","title":"第N章　標題","summary":"一兩句大綱","objectiveText":"勝利：…　敗北：…","before":[{"speaker":"人物 id 或名字，旁白用空字串","text":"…"}],"after":[…]}]}',
    'officers 只列原文出現、名單裡還沒有的人物（能力 1～100，依原文表現估計）。每章對話 before 4～6 句、after 2～4 句。地圖與敵軍之後由使用者配置，不要輸出。',
  ].join('\n');
}

/**
 * Turn pasted 演義 or novel text into chapters (titles, outlines, objectives, opening and
 * closing dialogue) and the characters they need. Maps and enemies stay for the user to place.
 */
export async function aiFromSource(p: SrpgProject, source: string, request: string, call: LlmCall): Promise<AiResult<{ project: SrpgProject; summary: string }>> {
  return loop(
    call,
    sourcePrompt(p, source, request),
    (raw) => {
      const r = raw as { officers?: Array<Record<string, unknown>>; chapters?: Array<Record<string, unknown>> };
      if (!Array.isArray(r.chapters) || !r.chapters.length) throw new Error('需要 chapters 陣列');
      const next = structuredClone(p);
      const c = next.content!;
      const newPeople: string[] = [];
      for (const o of r.officers ?? []) {
        const name = str(o.name);
        if (!name || Object.values(c.officers).some((x) => x.name === name)) continue;
        const want = str(o.id, 'officer').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'officer';
        const id = c.officers[want] ? uniqueId(want, Object.keys(c.officers)) : want;
        c.officers[id] = { id, name, stats: { lead: int(o.lead, 1, 100, 60), war: int(o.war, 1, 100, 60), int: int(o.int, 1, 100, 60), pol: int(o.pol, 1, 100, 50), cha: int(o.cha, 1, 100, 50) } };
        newPeople.push(name);
      }
      const added: string[] = [];
      const changed: string[] = [];
      for (const x of r.chapters) {
        const id = str(x.id).toLowerCase().replace(/[^a-z0-9_]/g, '_');
        const cur = c.chapters.find((ch) => ch.id === id);
        const target = cur ?? blankChapter(c.chapters.length, p.answers.deployCap ?? 4, c.lords, id && !c.chapters.some((ch) => ch.id === id) ? id : uniqueId('ch', c.chapters.map((ch) => ch.id)));
        if (x.title) target.title = str(x.title, target.title);
        if (x.summary) target.summary = str(x.summary, target.summary);
        if (x.objectiveText) target.objectiveText = str(x.objectiveText, target.objectiveText);
        const before = normalizeLines(x.before, c.officers);
        const after = normalizeLines(x.after, c.officers);
        if (before.length) target.before = before;
        if (after.length) target.after = after;
        if (cur) changed.push(target.title);
        else {
          ensureGenerics(c);
          c.chapters.push(target);
          added.push(target.title);
        }
      }
      next.updatedAt = now();
      const summary = [
        added.length ? `新增 ${added.length} 章（${added.join('、')}）` : '',
        changed.length ? `改寫 ${changed.join('、')}` : '',
        newPeople.length ? `新人物 ${newPeople.join('、')}` : '',
      ]
        .filter(Boolean)
        .join('；');
      return { project: next, summary: summary || '沒有變更' };
    },
    (np) => blocking(np),
  );
}

// ---------------- story outline (bf-story) ----------------

/**
 * The first AI step for a new story: premise, cast and a chapter outline with a battle brief
 * per chapter, as a bf-story script. Plan first, write later (Re3 / DOC / Dramatron style):
 * the user reviews and edits this outline before any map or dialogue is built from it.
 */
export function storyPlanPrompt(p: SrpgProject, request: string): string {
  const a = p.answers;
  const theme = a.theme ?? 'romance';
  const n = a.chapterCount ?? 6;
  const world =
    theme === 'romance'
      ? '題材：《三國演義》，用演義的真實人名、地名與事件。'
      : theme === 'history'
        ? `題材：真實歷史「${a.setting ?? '未指定'}」。人名、地名、勢力、事件都用真實歷史，不要改名或虛構替代名稱；細節可以戲劇化，但不要違背大事。`
        : '題材：原創世界，自創國名、地名與人名（取名要好念、有風格）。';
  const src = a.source?.trim() ? sourceExcerpt(a.source) : null;
  return [
    `作品：「${p.name}」`,
    world,
    `故事前提：${a.premise || '請自行構思一個適合戰棋的主線'}；調性：${a.tone ?? '英雄史詩'}；共 ${n} 章；每章最多出擊 ${a.deployCap ?? 5} 人。`,
    request ? `使用者補充：${request}` : '',
    src ? `參考資料${src.cut ? '（節錄開頭）' : ''}，優先依照這裡寫：\n<<<參考\n${src.text}\n參考>>>` : '',
    '規劃方式：先定一句故事前提，再定人物，最後排章節。',
    `- 張力 tension 依調性排出起伏：開頭 1～2，中段逐步升高，第 ${Math.max(1, n - 1)}～${n} 章是高潮（4～5）；悲劇可以在中後段有一次大挫敗。難度 difficulty 大致跟著張力。`,
    '- 人物 6～14 名：我方主角 1 名（role "lord"），夥伴與軍師 2～5 名（部分用 joins 在後面的章節加入），每章至少一名有名有姓的敵將（role "boss" 或 "rival"）。stats 依形象估計（1～100）。',
    '- 每章一場戰鬥，battle 寫清楚勝利條件、敵將、地形詞（只能用 plain grass forest mountain river village castle pass）、回合限制；目標要有變化（擊破敵將、全滅、抵達、堅守）。',
    '- 每章 before 3～5 句、after 2～3 句；可以有 1 段 talks。對話用繁體中文，每句 40 字以內，speaker 用人物 id，旁白用空字串。',
    '- 如果故事有抉擇或隱藏條件，用 flags（例如 withinTurns）和 next 做分支，分支的結局章加 "ending": true；沒有就不要硬加。',
    'id 一律小寫英文、數字、底線。只輸出下面格式的一個 JSON 物件：',
    STORY_GUIDE,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function aiStoryPlan(
  p: SrpgProject,
  request: string,
  call: LlmCall,
  /** Called before each try: 1, then 2 and 3 when the previous answer had to be fixed. */
  onRound?: (round: number, errors: string[]) => void,
): Promise<AiResult<{ story: BfStory; summary: string; warnings: string[] }>> {
  const want = p.answers.chapterCount ?? 6;
  let errors: string[] = [];
  for (let round = 1; round <= MAX_REPAIR_ROUNDS; round++) {
    onRound?.(round, errors);
    try {
      const raw = extractJson(await call(storyPlanPrompt(p, request), errors, round)) as Record<string, unknown>;
      raw.title ||= p.name;
      raw.format = STORY_FORMAT;
      const r = parseStory(raw);
      errors = r.issues.filter((i) => i.level === 'error').map((i) => i.text);
      if (r.story && r.story.chapters.length < Math.max(1, Math.ceil(want / 2))) errors.push(`只有 ${r.story.chapters.length} 章，要 ${want} 章左右`);
      if (r.story && !errors.length) {
        const s = r.story;
        s.title = p.name;
        s.setting = { ...s.setting, theme: p.answers.theme, ...(p.answers.setting ? { era: p.answers.setting } : {}) };
        if (p.answers.tone && !s.tone) s.tone = p.answers.tone;
        const warnings = r.issues.filter((i) => i.level === 'warning').map((i) => i.text);
        return { ok: true, value: { story: s, summary: storySummary(s), warnings }, rounds: round, errors: [] };
      }
    } catch (err) {
      errors = [err instanceof Error ? err.message : String(err)];
    }
  }
  return { ok: false, value: null, rounds: MAX_REPAIR_ROUNDS, errors };
}
