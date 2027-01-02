import { mountAssetPanel } from '../../shared/assetPanel.ts';
import { BGM_OPTIONS, BGM_SCENE_NAMES, BUILTIN_SPRITES, type AnimatedSpriteAsset, type BgmScene, type TerrainPbrAsset, portraitField, resolveAssetValues, withExportAssets } from '../../shared/assets.ts';
import { parseComfyDeckZip } from '../../shared/comfyDeckImport.ts';
import { exportGameHtml } from '../../shared/exportGame.ts';
import { savePlaytest } from '../playtestHandoff.ts';
/**
 * 戰棋工坊：left = steps, middle = the current step (AI helper on top, list, then the
 * selected item's form), right = chapter flow and problems. Step 1 asks questions to build
 * a skeleton; every later step expands it chapter by chapter.
 */
import { type HexTuple, hexCorners, hexToPixel, pixelToHex, toTuple } from '@battle-forge/hexgrid';
import {
  type ChapterSpec,
  DEFAULT_CLASSES,
  DEFAULT_ITEMS,
  DEFAULT_LINES,
  DEFAULT_TREASURES,
  DEFAULT_MODULES,
  DEFAULT_SRPG_RULES,
  DIFFICULTIES,
  type Difficulty,
  DEFAULT_LINE_SPIRITS,
  MODULE_INFO,
  SPIRITS,
  SRPG_TACTICS,
  SRPG_TERRAINS,
  type EnemySpec,
  type ItemSpec,
  type Line,
  type SrpgClassSpec,
  type TreasureSlot,
  type TreasureSpec,
} from '@battle-forge/srpg-rules';
import type { TacticSpec } from '@battle-forge/rtk-rules';
import { DEMO_PACK } from '../demo.ts';
import { type LlmCall, SOURCE_LIMIT, aiDialogue, aiEnemies, aiFromSource, aiOutline, aiStoryPlan, srpgLlm } from './ai.ts';
import {
  type BfStory,
  OBJECTIVE_NAMES,
  ROLE_NAMES,
  SIDE_NAMES,
  type StoryBrief,
  type StoryObjective,
  TERRAIN_NAMES,
  TERRAIN_TAGS,
  parseStoryText,
  storySummary,
} from '@battle-forge/storykit';
import { type CsKbBrief, fetchCsContext, fetchCsKbs } from '../../studio/integrations.ts';
import { loadServiceEndpoints } from '../../studio/services.ts';
import { contentToStory, projectFromStory, rebuildFromBrief } from './story.ts';
import {
  type ChapterSim,
  EXPORT_FORMAT,
  GENERIC,
  type Issue,
  STEPS,
  THEME_NAMES,
  type SrpgProject,
  type StepId,
  answer,
  balanceCheck,
  blankChapter,
  buildSkeleton,
  clearHex,
  ensureGenerics,
  exportBundle,
  issuesByStep,
  newProject,
  nextQuestion,
  now,
  occupantAt,
  offsetOf,
  placeEnemy,
  placeStart,
  resizeMap,
  tileIndex,
  toPack,
  uniqueId,
  validateProject,
} from './model.ts';
import { SrpgProjectStore } from './store.ts';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const opt = (value: string, label: string, sel: string | null | undefined) => `<option value="${esc(value)}"${value === (sel ?? '') ? ' selected' : ''}>${esc(label)}</option>`;

const TERRAIN_LIST: Array<[string, string, string]> = [
  ['plain', '平原', '#d9d2a6'], ['grass', '草原', '#b8cf8a'], ['forest', '森林', '#6f9a5b'], ['mountain', '山地', '#9a8a74'], ['river', '河川', '#6fa3c9'],
  ['village', '村莊', '#d6a77a'], ['wall', '城牆', '#55565c'], ['gate', '城門', '#8a5a32'], ['town', '城內', '#cfc6b0'], ['castle', '本城', '#e3c66b'],
];
const FILL = Object.fromEntries(TERRAIN_LIST.map(([id, , c]) => [id, c]));
const SLOT_NAME: Record<TreasureSlot, string> = { weapon: '武器', horse: '坐騎', book: '書' };
const BEHAVIOUR: Record<string, string> = { aggressive: '進攻', guard: '守點', hold: '不動' };

let store: SrpgProjectStore;
let project: SrpgProject = newProject('tmp');
let step: StepId = 'interview';
let history: SrpgProject[] = [];
let chapterIdx = 0;
let selOfficer = '';
let selEnemy = '';
let tool = 'terrain:plain';
let enemyTmpl: Omit<EnemySpec, 'id' | 'pos'> = { officerId: 'foe_soldier', classId: 'bandit', level: 3, behaviour: 'aggressive' };
let hoverHex: HexTuple | null = null;
let painting = false;
let llm: LlmCall | null = null;
let llmName = '';
let busy = '';
let aiError = '';
let pending: { project: SrpgProject; summary: string; request: string } | null = null;
let sims: Partial<Record<Difficulty, ChapterSim[]>> = {};

// ---------------- state ----------------

function commit(next: SrpgProject, note?: string) {
  history.push(project);
  if (history.length > 40) history.shift();
  project = { ...next, updatedAt: now() };
  store.save(project);
  sims = {};
  if (note) toast(note);
  render();
}
function edit(fn: (p: SrpgProject) => void, note?: string) {
  const next = structuredClone(project);
  fn(next);
  commit(next, note);
}
function undo() {
  const prev = history.pop();
  if (!prev) return toast('沒有可以復原的動作');
  project = prev;
  pending = null;
  store.save(project);
  render();
  toast('已復原');
}
let toastTimer = 0;
function toast(text: string) {
  const el = $('#toast');
  el.textContent = text;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.style.display = 'none'), 2200);
}

const C = () => project.content!;
const ch = () => C().chapters[Math.min(chapterIdx, C().chapters.length - 1)];
/** Built-in classes / treasures / tactics / items with this work's edits on top. */
const CLS = (): Record<string, SrpgClassSpec> => ({ ...DEFAULT_CLASSES, ...project.content?.classes });
const TRS = (): Record<string, TreasureSpec> => ({ ...DEFAULT_TREASURES, ...project.content?.treasures });
const TCS = (): Record<string, TacticSpec> => ({ ...SRPG_TACTICS, ...project.content?.tactics });
const ITS = (): Record<string, ItemSpec> => ({ ...DEFAULT_ITEMS, ...project.content?.items });
const offName = (id: string) => C()?.officers[id]?.name ?? id;
const editCh = (fn: (c: ChapterSpec, p: SrpgProject) => void, note?: string) =>
  edit((p) => {
    fn(p.content!.chapters[chapterIdx], p);
  }, note);

/** Who is in the army at the start of chapter i (start roster + earlier joins). */
function armyAt(i: number): string[] {
  const ids = C().startRoster.map((r) => r.officerId);
  for (const c of C().chapters.slice(0, i)) for (const j of c.rewards.joins ?? []) if (!ids.includes(j.officerId)) ids.push(j.officerId);
  return ids;
}

// ---------------- left ----------------

function renderSteps(by: Record<StepId, Issue[]>) {
  const locked = !project.content;
  $('#steps').innerHTML = `<ol>${STEPS.map((s, i) => {
    const errs = by[s.id].filter((x) => x.level === 'error').length;
    const warns = by[s.id].length - errs;
    const done = s.id === 'interview' ? !!project.content : project.visited.includes(s.id);
    return `<li><button data-step="${s.id}" class="${s.id === step ? 'on' : ''} ${done ? 'done' : ''}" ${locked && s.id !== 'interview' ? 'disabled title="先完成起手問答"' : ''}>
      <span class="n">${done && s.id !== step ? '✓' : i + 1}</span><span class="t">${s.title}</span>
      <span>${errs ? `<span class="badge">${errs}</span>` : warns ? `<span class="badge w">${warns}</span>` : ''}</span><span class="h">${s.hint}</span></button></li>`;
  }).join('')}</ol>
  <div class="foot">${locked ? '先回答幾個問題建立骨架，其他步驟才會打開。' : '由上而下逐步擴充；章節、地圖、對話三步都以「目前章節」為單位，在右邊點章節即可切換。'}</div>`;
}

// ---------------- middle ----------------

function stepHeader(extra = '') {
  const i = STEPS.findIndex((s) => s.id === step);
  const prev = STEPS[i - 1];
  const next = STEPS[i + 1];
  return `<div class="step-head"><h2>${i + 1}. ${STEPS[i].title}</h2><span class="muted">${STEPS[i].hint}</span><span class="grow"></span>${extra}
    ${prev ? `<button data-step="${prev.id}">← ${prev.title}</button>` : ''}${next ? `<button data-step="${next.id}" ${project.content ? '' : 'disabled'}>${next.title} →</button>` : ''}</div>`;
}

function chapterPicker() {
  return `<select id="chapter-pick">${C().chapters.map((c, i) => opt(String(i), c.title, String(chapterIdx))).join('')}</select>`;
}

function aiBox(examples: string[], label = '請 AI 擴充') {
  const head = `<h3>🤖 ${label}<span class="grow"></span><span class="muted" style="font-weight:400">${llm ? esc(llmName) : '未連線'}</span></h3>`;
  if (!llm) return `<div class="box">${head}<div class="muted">AI 服務沒有連線（要從 Battle Forge 伺服器開啟並設定 AI）。下面的表格與工具一樣可以手動編輯。</div></div>`;
  return `<div class="box">${head}
    <form data-form="ai" class="row"><input name="req" style="flex:1" placeholder="想加什麼或改什麼？" ${busy ? 'disabled' : ''}/><button class="primary" ${busy ? 'disabled' : ''}>${busy ? `處理中… <span class="busy-clock">${busyClock()}</span> 秒` : '送出'}</button></form>
    <div class="chips">${examples.map((e) => `<button data-example="${esc(e)}">${esc(e)}</button>`).join('')}</div>
    ${aiError ? `<div class="err" style="margin-top:6px">${esc(aiError)}</div>` : ''}
    ${pending ? `<div class="proposal"><b>AI 提案：</b>${esc(pending.summary)}<div class="row" style="margin-top:6px"><button class="primary" data-action="accept">套用</button><button data-action="discard">放棄</button></div></div>` : ''}</div>`;
}

let sourceText = '';
/** 從原文產生: paste 演義 or a novel; the AI writes chapters, new characters and dialogue (maps stay manual). */
function sourceBox() {
  if (!llm) return '';
  return `<div class="box"><h3>📜 從原文產生章節</h3>
    <div class="muted" style="font-size:12px;margin-bottom:6px">貼上演義原文或小說章節，AI 依內容切成幾章戰役，寫標題、大綱、勝敗說明、開戰與結束對話，並補上原文出現的新人物。地圖與敵軍仍由你在「地圖與配置」放置。最多讀 ${SOURCE_LIMIT} 字。</div>
    <form data-form="source"><textarea name="src" rows="6" style="width:100%" placeholder="例如：第一回　宴桃園豪傑三結義　斬黃巾英雄首立功……" ${busy ? 'disabled' : ''}>${esc(sourceText)}</textarea>
    <div class="row" style="margin-top:6px"><input name="req" style="flex:1" placeholder="補充要求（選填），例如：分成三章，最後一章打張角" ${busy ? 'disabled' : ''}/><button class="primary" ${busy ? 'disabled' : ''}>${busy ? `處理中… <span class="busy-clock">${busyClock()}</span> 秒` : '產生'}</button></div></form></div>`;
}

function renderInterview() {
  const a = project.answers;
  const BASE: Record<string, string> = { plan: '寫新故事', import: '匯入故事劇本', demo: '複製示範', blank: '空白' };
  const LABEL: Array<[keyof typeof a, string, (v: unknown) => string]> = [
    ['title', '作品名稱', String],
    ['base', '起點', (v) => BASE[String(v)] ?? String(v)],
    ['theme', '題材', (v) => THEME_NAMES[v as 'romance'] ?? String(v)],
    ['setting', '時代', String],
    ['premise', '故事前提', (v) => String(v) || '（交給 AI）'],
    ['tone', '調性', String],
    ['chapterCount', '章數', String],
    ['story', '劇情範圍', (v) => String(v) || '（未指定）'],
    ['lords', '主角', (v) => (v === 'custom' ? '原創主角' : '劉備三兄弟')],
    ['deployCap', '出擊人數', String],
  ];
  const got = LABEL.filter(([k]) => a[k] !== undefined);
  const summary = got.length
    ? `<div class="box"><h3>目前的設定</h3><div class="answers">${got.map(([k, l, f]) => `<div><span class="muted">${l}</span><b>${esc(f(a[k]))}</b></div>`).join('')}</div></div>`
    : `<div class="bubble ai" style="margin-bottom:12px">我先問幾個問題，建立作品的骨架（名冊與章節），之後再一章一章補地圖、敵軍與對話。</div>`;
  const q = nextQuestion(project);
  let card: string;
  if (project.content) {
    const c = C();
    card = `<div class="box ask"><div class="q">✅ 骨架完成：${c.chapters.length} 章、${c.startRoster.length} 名起始武將、人物 ${Object.keys(c.officers).length} 名。</div>
      <div class="muted">接著由上而下：武將名冊 → 章節 → 地圖與配置 → 對話，最後檢查與試玩。</div>
      <div class="row" style="margin-top:10px"><button class="primary" data-step="roster">開始：武將名冊 →</button><button class="danger" data-action="reinterview">重新問答</button></div></div>`;
  } else if (q) {
    const input =
      q.kind === 'choice'
        ? `<div class="opts">${q.options!.map((o) => `<button data-answer="${esc(o.value)}">${esc(o.label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</button>`).join('')}</div>${
            q.allowText ? `<form class="row" data-form="answer" style="margin-top:8px"><input name="v" type="text" style="flex:1" placeholder="或自己輸入…" required /><button>確定</button></form>` : ''
          }`
        : `<form class="row" data-form="answer"><input name="v" ${q.kind === 'number' ? `type="number" min="${q.min}" max="${q.max}"` : 'type="text" style="flex:1"'} value="${esc(q.suggest ?? '')}" placeholder="${esc(q.placeholder ?? '')}" ${q.kind === 'number' ? 'required' : ''} autofocus/><button class="primary">確定</button></form>`;
    card = `<div class="box ask"><div class="q">${esc(q.text)}</div>${input}<div class="muted" style="margin-top:10px;font-size:12px">答錯了可以按上方「↶ 復原」</div></div>`;
  } else if (a.plan) {
    card = renderPlan(a.plan);
  } else if (a.base === 'import') {
    card = renderImport();
  } else if (a.base === 'plan') {
    card = `<div class="box ask"><div class="q">問題都回答完了。下一步先寫故事大綱：人物表、每章劇情與戰況簡報。你看過、改好之後，才依大綱展開成地圖、敵軍與對話。</div>
      ${busy ? `<div class="row"><span id="plan-busy" class="muted">⏳ ${esc(busy)}</span><button data-action="plan-cancel">取消</button></div>` : `<div class="opts">
        <button class="primary" data-action="plan-ai" ${llm ? '' : 'disabled'}>🤖 請 AI 寫故事大綱<small>${llm ? `用 ${esc(llmName)}，格式不對會自動修正最多 3 次` : '需要從 Battle Forge 伺服器開啟並設定 AI'}</small></button>
        <button data-action="plan-blank">自己寫大綱<small>先給一份空白大綱表，人物與章節自己填</small></button>
        <button data-action="build">直接建空白骨架<small>跳過大綱，章節與地圖用範本</small></button></div>`}
      <label class="muted" style="display:block;margin-top:10px">給 AI 的補充說明（選填）
        <input id="plan-req" style="width:100%" placeholder="例如：中段要有一次大敗、最後依是否救出某人分成兩個結局" /></label>
      ${referenceBox()}
      ${aiError ? `<div class="err" style="margin-top:6px">${esc(aiError)}</div>` : ''}</div>`;
  } else {
    card = `<div class="box ask"><div class="q">問題都回答完了。</div><div class="row"><button class="primary" data-action="build">建立骨架</button></div></div>`;
  }
  return `${stepHeader()}${summary}${card}`;
}

// ---------------- 故事大綱（bf-story） ----------------

const endpoints = loadServiceEndpoints();
let csKbs: CsKbBrief[] | null = null;
let csKb = '';
let csNote = '';
let planWarnings: string[] = [];
let planToken = 0;
let importText = '';
let importIssues: string[] = [];

/** Reference material for the AI writer: a Chat Studio knowledge base, a local text file, or pasted text. */
function referenceBox(): string {
  const kbRow =
    csKbs === null
      ? `<button data-action="cs-connect">連線 CS 知識庫</button><span class="muted">從 Chat Studio（${esc(endpoints.csUrl)}）讀資料</span>`
      : csKbs.length
        ? `<select id="cs-kb">${opt('', '全部知識庫', csKb)}${csKbs.map((k) => opt(k.id, k.name, csKb)).join('')}</select>
           <input id="cs-query" placeholder="要查什麼？例如：長坂坡 趙雲" style="flex:1;min-width:160px" />
           <button data-action="cs-load">載入</button>`
        : '<span class="muted">CS 知識庫沒有回應或是空的，可以改用本機檔案或直接貼上。</span>';
  return `<div class="ref"><div class="muted" style="margin-top:12px">參考資料（選填，AI 會優先照這裡寫；最多讀 ${SOURCE_LIMIT} 字）</div>
    <div class="row" style="margin-top:6px;flex-wrap:wrap;gap:6px">${kbRow}
      <button data-action="ref-file">讀本機檔案（.txt／.md）</button><input id="ref-file" type="file" accept=".txt,.md,.markdown,text/plain" hidden /></div>
    ${csNote ? `<div class="muted" style="font-size:12px;margin-top:4px">${esc(csNote)}</div>` : ''}
    <textarea id="plan-source" rows="5" style="margin-top:6px;width:100%" placeholder="也可以直接貼上史料、演義原文或小說章節">${esc(project.answers.source ?? '')}</textarea></div>`;
}

function addReference(text: string, from: string) {
  const box = document.querySelector<HTMLTextAreaElement>('#plan-source');
  const cur = box?.value.trim() ?? project.answers.source ?? '';
  const next = `${cur ? `${cur}\n\n` : ''}【${from}】\n${text.trim()}`;
  project = { ...project, answers: { ...project.answers, source: next } };
  store.save(project);
  csNote = `已加入「${from}」（${text.trim().length} 字，合計 ${next.length} 字${next.length > SOURCE_LIMIT ? `，AI 只會讀前 ${SOURCE_LIMIT} 字` : ''}）`;
  render();
}

function renderImport(): string {
  return `<div class="box ask"><div class="q">匯入故事劇本（bf-story）</div>
    <div class="muted" style="font-size:12px">Novel Studio 或其他寫作工具匯出的 <code>.bf-story.json</code>。只含人物、章節、戰況簡報與對話；讀進來後先在大綱表確認，再展開成戰場。</div>
    <div class="row" style="margin-top:8px"><button data-action="story-file">選擇檔案…</button><input id="story-file" type="file" accept=".json,application/json" hidden /><span class="muted">或貼上 JSON：</span></div>
    <textarea id="story-text" rows="8" style="width:100%;margin-top:6px;font-family:monospace;font-size:12px" placeholder='{"format":"bf-story","version":1,"title":"…","characters":[…],"chapters":[…]}'>${esc(importText)}</textarea>
    <div class="row" style="margin-top:6px"><button class="primary" data-action="story-read">讀取</button></div>
    ${importIssues.length ? `<ul style="margin:6px 0 0;padding-left:18px">${importIssues.map((t) => `<li class="err">${esc(t)}</li>`).join('')}</ul>` : ''}</div>`;
}

function readStory(text: string) {
  importText = text;
  const r = parseStoryText(text);
  importIssues = r.issues.filter((i) => i.level === 'error').map((i) => i.text);
  if (!r.story || importIssues.length) return render();
  planWarnings = r.issues.filter((i) => i.level === 'warning').map((i) => i.text);
  importText = '';
  const s = r.story;
  edit((p) => {
    p.answers.plan = s;
    if (!p.answers.title || p.name === '未命名戰棋作品') {
      p.answers.title = s.title;
      p.name = s.title;
    }
  }, `已讀取：${storySummary(s)}`);
}

const planChars = (s: BfStory) => s.characters;

function renderPlan(s: BfStory): string {
  const chOpts = (sel?: string) => opt('', '一開始', sel ?? '') + s.chapters.map((c) => opt(c.id, c.title, sel ?? '')).join('');
  const rows = planChars(s)
    .map(
      (c, i) => `<tr>
      <td><input data-pc="${i}:name" value="${esc(c.name)}" style="width:7em"/></td>
      <td><select data-pc="${i}:side">${(Object.keys(SIDE_NAMES) as Array<keyof typeof SIDE_NAMES>).map((k) => opt(k, SIDE_NAMES[k], c.side)).join('')}</select></td>
      <td><select data-pc="${i}:role">${opt('', '—', c.role ?? '')}${(Object.keys(ROLE_NAMES) as Array<keyof typeof ROLE_NAMES>).map((k) => opt(k, ROLE_NAMES[k], c.role ?? '')).join('')}</select></td>
      <td>${c.side === 'player' || c.joins ? `<select data-pc="${i}:joins">${chOpts(c.joins)}</select>` : '<span class="muted">—</span>'}</td>
      <td><input data-pc="${i}:bio" value="${esc(c.bio ?? c.looks ?? '')}" placeholder="簡介或外觀" style="width:100%"/></td>
      <td><button class="link" data-pc-del="${i}" title="刪除">✕</button></td></tr>`,
    )
    .join('');
  const foes = planChars(s).filter((c) => c.side !== 'player' && !c.joins);
  const friends = planChars(s).filter((c) => c.side === 'ally' || c.side === 'neutral');
  const chapters = s.chapters
    .map((ch, i) => {
      const b = ch.battle ?? { objective: 'defeat' as StoryObjective };
      const lines = (ch.before?.length ?? 0) + (ch.after?.length ?? 0) + (ch.talks ?? []).reduce((n, t) => n + t.lines.length, 0);
      return `<div class="box plan-ch">
        <div class="row"><b style="min-width:2em">${i + 1}</b><input data-pch="${i}:title" value="${esc(ch.title)}" style="flex:1"/>
          <span class="muted" title="張力">張力</span><input data-pch="${i}:tension" type="number" min="1" max="5" value="${ch.tension ?? ''}" style="width:3.5em"/>
          <button data-plan-move="${i}:-1" ${i ? '' : 'disabled'}>↑</button><button data-plan-move="${i}:1" ${i < s.chapters.length - 1 ? '' : 'disabled'}>↓</button><button class="link" data-plan-chdel="${i}">刪除</button></div>
        <textarea data-pch="${i}:summary" rows="2" style="width:100%;margin-top:4px" placeholder="這一章發生什麼事">${esc(ch.summary)}</textarea>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:4px">
          <label>目標 <select data-pb="${i}:objective">${(Object.keys(OBJECTIVE_NAMES) as StoryObjective[]).map((k) => opt(k, OBJECTIVE_NAMES[k], b.objective)).join('')}</select></label>
          ${b.objective === 'reach' ? `<input data-pb="${i}:goal" value="${esc(b.goal ?? '')}" placeholder="目的地，例如：南方渡口" style="width:9em"/>` : ''}
          <label>回合 <input data-pb="${i}:turns" type="number" min="3" max="99" value="${b.turns ?? ''}" placeholder="20" style="width:4em"/></label>
          <label>難度 <input data-pb="${i}:difficulty" type="number" min="1" max="5" value="${b.difficulty ?? ''}" placeholder="自動" style="width:4em"/></label>
          <label><input type="checkbox" data-pb="${i}:ambush" ${b.ambush ? 'checked' : ''}/> 伏兵</label></div>
        <div class="row" style="flex-wrap:wrap;gap:4px;margin-top:4px"><span class="muted">地形</span>${TERRAIN_TAGS.map((t) => `<label class="chip"><input type="checkbox" data-pbt="${i}:${t}" ${b.terrain?.includes(t) ? 'checked' : ''}/>${TERRAIN_NAMES[t]}</label>`).join('')}</div>
        <div class="row" style="flex-wrap:wrap;gap:4px;margin-top:4px"><span class="muted">敵將</span>${foes.length ? foes.map((c) => `<label class="chip"><input type="checkbox" data-pbl="${i}:${c.id}" ${b.enemyLeaders?.includes(c.id) ? 'checked' : ''}/>${esc(c.name)}</label>`).join('') : '<span class="muted">（人物表裡沒有敵方人物）</span>'}</div>
        ${friends.length ? `<div class="row" style="flex-wrap:wrap;gap:4px;margin-top:4px"><span class="muted">友軍</span>${friends.map((c) => `<label class="chip"><input type="checkbox" data-pba="${i}:${c.id}" ${b.allies?.includes(c.id) ? 'checked' : ''}/>${esc(c.name)}</label>`).join('')}</div>` : ''}
        <div class="muted" style="font-size:12px;margin-top:4px">對話 ${lines} 句${ch.next?.length ? `；分支 → ${ch.next.map((n) => s.chapters.find((x) => x.id === n.chapter)?.title ?? n.chapter).join('、')}` : ''}${ch.ending ? '；結局' : ''}（對話與分支建好後在「對話」「章節」步驟改）</div></div>`;
    })
    .join('');
  return `<div class="box ask"><div class="q">📖 故事大綱：${esc(storySummary(s))}</div>
    <div class="muted" style="font-size:12px">先把故事改到滿意：人物、每章劇情、目標與地形。按「依大綱建立作品」才會產生地圖、敵軍與對話（之後每一章都還能再改）。</div>
    ${planWarnings.length ? `<details style="margin-top:6px"><summary class="warn">${planWarnings.length} 個提醒</summary><ul style="margin:4px 0;padding-left:18px">${planWarnings.map((w) => `<li class="warn">${esc(w)}</li>`).join('')}</ul></details>` : ''}
    <label class="muted" style="display:block;margin-top:8px">故事前提<textarea data-plan="premise" rows="2" style="width:100%">${esc(s.premise ?? '')}</textarea></label>
    <label class="muted">調性 <input data-plan="tone" value="${esc(s.tone ?? '')}" style="width:10em"/></label>
    <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
      <button class="primary" data-action="plan-build" ${busy ? 'disabled' : ''}>依大綱建立作品 →</button>
      <button data-action="plan-export">下載 bf-story</button>
      <button class="danger" data-action="plan-drop">捨棄大綱</button></div>
    ${llm ? (busy ? `<div class="row" style="margin-top:8px"><span id="plan-busy" class="muted">⏳ ${esc(busy)}</span><button data-action="plan-cancel">取消</button></div>` : `<form class="row" data-form="plan-ai" style="margin-top:8px"><input name="req" style="flex:1" placeholder="請 AI 重寫大綱，例如：加一章夜襲、讓宿敵早點登場"/><button>🤖 重寫</button></form>`) : ''}
    ${aiError ? `<div class="err" style="margin-top:6px">${esc(aiError)}</div>` : ''}</div>
    <div class="box"><h3>人物（${s.characters.length}）<span class="grow"></span><button data-action="plan-addchar">＋ 人物</button></h3>
      <table class="plan-chars"><thead><tr><th>名字</th><th>陣營</th><th>定位</th><th>加入</th><th>簡介</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3 style="margin:12px 0 6px">章節（${s.chapters.length}）</h3>${chapters}
    <div class="row"><button data-action="plan-addch">＋ 章節</button></div>`;
}

function editPlan(fn: (s: BfStory) => void, note?: string) {
  edit((p) => fn(p.answers.plan!), note);
}

async function runPlanAi(request: string) {
  if (!llm) return;
  const src = document.querySelector<HTMLTextAreaElement>('#plan-source')?.value.trim();
  if (src !== undefined && src !== (project.answers.source ?? '')) project = { ...project, answers: { ...project.answers, source: src } };
  const base = project.answers.plan ? { ...project, answers: { ...project.answers, premise: project.answers.plan.premise ?? project.answers.premise } } : project;
  const req = project.answers.plan ? `改寫下面這份大綱：${JSON.stringify({ premise: project.answers.plan.premise, characters: project.answers.plan.characters.map((c) => ({ id: c.id, name: c.name, side: c.side, role: c.role, joins: c.joins })), chapters: project.answers.plan.chapters.map((c) => ({ id: c.id, title: c.title, summary: c.summary, battle: c.battle })) })}\n要求：${request || '整體再精煉'}` : request;
  const token = ++planToken;
  const started = Date.now();
  let roundNote = '';
  const status = () => `AI 正在寫故事大綱…已 ${Math.round((Date.now() - started) / 1000)} 秒${roundNote}`;
  busy = status();
  aiError = '';
  render();
  // the busy line is rewritten in place each second, so the page is not rebuilt while waiting
  const tick = setInterval(() => {
    if (token !== planToken) return clearInterval(tick);
    busy = status();
    const el = document.querySelector('#plan-busy');
    if (el) el.textContent = `⏳ ${busy}`;
  }, 1000);
  try {
    const r = await aiStoryPlan(base, req, llm, (round, errs) => {
      roundNote = round > 1 ? `（第 ${round} 次：上一次的格式有問題，正在修正：${errs.slice(0, 2).join('；')}）` : '（本機模型寫一整份大綱可能要一兩分鐘）';
    });
    if (token !== planToken) return;
    if (r.ok) {
      planWarnings = r.value!.warnings;
      const st = r.value!.story;
      busy = '';
      return edit((p) => (p.answers.plan = st), `AI 大綱：${r.value!.summary}`);
    }
    aiError = `AI 的大綱沒通過檢查（試了 ${r.rounds} 次）：${r.errors.slice(0, 3).join('；')}`;
  } catch (err) {
    if (token !== planToken) return;
    aiError = err instanceof Error ? err.message : String(err);
  } finally {
    clearInterval(tick);
    if (token === planToken) {
      busy = '';
      render();
    }
  }
}

/** An empty outline sized by the answers, for writing by hand. */
function blankPlan(): BfStory {
  const a = project.answers;
  const n = a.chapterCount ?? 6;
  return {
    format: 'bf-story',
    version: 1,
    title: project.name,
    premise: a.premise || '',
    tone: a.tone,
    setting: { theme: a.theme, era: a.setting },
    characters: [
      { id: 'hero', name: '主角', side: 'player', role: 'lord' },
      { id: 'friend', name: '夥伴', side: 'player', role: 'companion' },
      { id: 'rival', name: '宿敵', side: 'enemy', role: 'rival' },
    ],
    chapters: Array.from({ length: n }, (_, i) => ({
      id: `ch${i + 1}`,
      title: `第${i + 1}章`,
      summary: '',
      tension: Math.min(5, 1 + Math.round((i / Math.max(1, n - 1)) * 4)),
      battle: { objective: 'defeat' as StoryObjective, enemyLeaders: i === n - 1 ? ['rival'] : [], terrain: ['plain', 'forest'] as StoryBrief['terrain'] },
    })),
  };
}

function planChange(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): boolean {
  const d = el.dataset;
  const val = el.value;
  const checked = (el as HTMLInputElement).checked;
  if (d.plan) return editPlan((s) => ((s as unknown as Record<string, string>)[d.plan!] = val)), true;
  if (d.pc) {
    const [i, k] = d.pc.split(':');
    editPlan((s) => {
      const c = s.characters[Number(i)];
      if (k === 'name') c.name = val.trim() || c.name;
      else if (k === 'side') c.side = val as typeof c.side;
      else if (k === 'role') c.role = (val || undefined) as typeof c.role;
      else if (k === 'joins') c.joins = val || undefined;
      else if (k === 'bio') c.bio = val.trim() || undefined;
      if (c.role === undefined) delete c.role;
      if (c.joins === undefined) delete c.joins;
      if (c.bio === undefined) delete c.bio;
    });
    return true;
  }
  if (d.pch) {
    const [i, k] = d.pch.split(':');
    editPlan((s) => {
      const ch = s.chapters[Number(i)];
      if (k === 'tension') ch.tension = Math.max(1, Math.min(5, Math.round(Number(val)))) || undefined;
      else (ch as unknown as Record<string, string>)[k] = val;
    });
    return true;
  }
  const brief = (i: string, s: BfStory) => (s.chapters[Number(i)].battle ??= { objective: 'defeat' });
  if (d.pb) {
    const [i, k] = d.pb.split(':');
    editPlan((s) => {
      const b = brief(i, s);
      if (k === 'objective') b.objective = val as StoryObjective;
      else if (k === 'goal') b.goal = val.trim() || undefined;
      else if (k === 'ambush') b.ambush = checked || undefined;
      else if (k === 'turns') b.turns = Math.round(Number(val)) >= 3 ? Math.round(Number(val)) : undefined;
      else if (k === 'difficulty') b.difficulty = Math.round(Number(val)) >= 1 ? Math.min(5, Math.round(Number(val))) : undefined;
      for (const key of Object.keys(b) as Array<keyof StoryBrief>) if (b[key] === undefined) delete b[key];
    });
    return true;
  }
  for (const [attr, field] of [['pbt', 'terrain'], ['pbl', 'enemyLeaders'], ['pba', 'allies']] as const) {
    const v = d[attr];
    if (!v) continue;
    const [i, id] = v.split(':');
    editPlan((s) => {
      const b = brief(i, s);
      const list = new Set<string>((b[field] as string[] | undefined) ?? []);
      if (checked) list.add(id);
      else list.delete(id);
      (b as unknown as Record<string, string[] | undefined>)[field] = list.size ? [...list] : undefined;
      if (!list.size) delete b[field];
    });
    return true;
  }
  return false;
}

function planClick(d: DOMStringMap): boolean {
  if (d.pcDel !== undefined) {
    const i = Number(d.pcDel);
    const c = project.answers.plan!.characters[i];
    if (c.role === 'lord' && project.answers.plan!.characters.filter((x) => x.role === 'lord').length <= 1) return toast('至少要有一名主角'), true;
    editPlan((s) => {
      s.characters.splice(i, 1);
      for (const ch of s.chapters) {
        for (const k of ['enemyLeaders', 'allies'] as const) if (ch.battle?.[k]) ch.battle[k] = ch.battle[k]!.filter((x) => x !== c.id);
        for (const ls of [ch.before, ch.after, ...(ch.talks ?? []).map((t) => t.lines)]) for (const l of ls ?? []) if (l.speaker === c.id) l.speaker = '';
      }
    });
    return true;
  }
  if (d.planMove) {
    const [i, dir] = d.planMove.split(':').map(Number);
    editPlan((s) => ([s.chapters[i], s.chapters[i + dir]] = [s.chapters[i + dir], s.chapters[i]]));
    return true;
  }
  if (d.planChdel !== undefined) {
    if (project.answers.plan!.chapters.length <= 1) return toast('至少要有一章'), true;
    editPlan((s) => {
      const [gone] = s.chapters.splice(Number(d.planChdel), 1);
      for (const ch of s.chapters) ch.next = ch.next?.filter((n) => n.chapter !== gone.id);
      for (const c of s.characters) if (c.joins === gone.id) delete c.joins;
    });
    return true;
  }
  return false;
}


function renderRoster() {
  const c = C();
  const ids = Object.keys(c.officers);
  if (!selOfficer || !c.officers[selOfficer]) selOfficer = c.startRoster[0]?.officerId ?? ids[0];
  const roleOf = (id: string) => {
    if (c.lords.includes(id)) return '<span class="warn">主角</span>';
    if (c.startRoster.some((r) => r.officerId === id)) return '起始';
    const j = c.chapters.findIndex((x) => (x.rewards.joins ?? []).some((y) => y.officerId === id));
    if (j >= 0) return `第 ${j + 1} 章後加入`;
    const e = c.chapters.findIndex((x) => x.enemies.some((y) => y.officerId === id) || (x.reinforcements ?? []).some((r) => r.units.some((y) => y.officerId === id)));
    return e >= 0 ? `<span class="muted">敵（第 ${e + 1} 章）</span>` : '<span class="muted">未使用</span>';
  };
  const rows = ids
    .map((id) => {
      const o = c.officers[id];
      return `<tr data-select-officer="${id}" class="${id === selOfficer ? 'sel' : ''}"><td>${esc(o.name)}</td><td>${roleOf(id)}</td>${(['lead', 'war', 'int', 'pol', 'cha'] as const).map((k) => `<td class="num">${o.stats[k]}</td>`).join('')}</tr>`;
    })
    .join('');
  const o = c.officers[selOfficer];
  const start = c.startRoster.find((r) => r.officerId === selOfficer);
  const classOpts = (sel: string) => Object.values(CLS()).filter((k) => k.tier === 1 || k.id === sel).map((k) => opt(k.id, `${k.name}（${k.tier} 階）`, sel)).join('');
  const treasureSel = (slot: TreasureSlot, cur?: string) =>
    `<select data-start-treasure="${slot}">${opt('', '—', cur ?? '')}${Object.values(TRS()).filter((t) => t.slot === slot).map((t) => opt(t.id, t.name, cur ?? '')).join('')}</select>`;
  const demoLeft = Object.values(DEMO_PACK.officers).filter((x) => !c.officers[x.id]);
  const detail = o
    ? `<div class="box"><h3>${esc(o.name)}<span class="grow"></span>
        ${start ? `<button data-action="unstart">移出起始名單</button>` : `<button data-action="start">加入起始名單</button>`}
        ${c.lords.includes(selOfficer) ? `<button data-action="unlord">取消主角</button>` : `<button data-action="lord" ${start ? '' : 'disabled title="主角要在起始名單"'}>設為主角</button>`}
        <button class="danger" data-action="del-officer">刪除</button></h3>
      <div class="form">
        <label>名字<input data-o="name" value="${esc(o.name)}"/></label>
        ${portraitField(o, 'data-o="portrait"', esc)}
        ${(['lead', 'war', 'int', 'pol', 'cha'] as const).map((k) => `<label>${{ lead: '統率', war: '武力', int: '智力', pol: '政治', cha: '魅力' }[k]}<input type="number" min="1" max="100" data-stat="${k}" value="${o.stats[k]}"/></label>`).join('')}
        ${
          start
            ? `<h4 class="wide" style="margin:6px 0 0">起始設定</h4>
          <label>兵種<select data-start="classId">${classOpts(start.classId)}</select></label>
          <label>等級<input type="number" min="1" max="50" data-start="level" value="${start.level}"/></label>
          ${(['weapon', 'horse', 'book'] as TreasureSlot[]).map((s) => `<label>${SLOT_NAME[s]}${treasureSel(s, start.treasures?.[s])}</label>`).join('')}
          <label class="wide">陣亡遺言（鐵人模式）<input data-start="deathQuote" value="${esc(start.deathQuote ?? '')}"/></label>`
            : ''
        }
      </div></div>`
    : '';
  return `${stepHeader()}
    <div class="box"><h3>人物（${ids.length}）<span class="grow"></span>
      <button data-action="add-officer">＋ 新人物</button>
      <select id="demo-officer" ${demoLeft.length ? '' : 'disabled'}>${demoLeft.map((x) => opt(x.id, x.name, '')).join('')}</select><button data-action="add-demo-officer" ${demoLeft.length ? '' : 'disabled'}>從示範加入</button></h3>
      <div class="muted" style="font-size:12px;margin-bottom:6px">途中加入的武將在「章節」步驟的獎勵設定；敵將在「地圖與配置」放置。</div>
      <div class="list"><table><thead><tr><th>人物</th><th>用途</th><th class="num">統</th><th class="num">武</th><th class="num">智</th><th class="num">政</th><th class="num">魅</th></tr></thead><tbody>${rows}</tbody></table></div></div>${detail}`;
}

function objectiveForm(c: ChapterSpec) {
  const o = c.objective;
  const enemyChecks = (sel: string[]) =>
    c.enemies.map((e) => `<label><input type="checkbox" data-obj-unit="${e.id}" ${sel.includes(e.id) ? 'checked' : ''}/>${esc(offName(e.officerId))}<span class="muted">（${e.id}）</span></label>`).join('') || '<span class="muted">這章還沒有敵軍，先到「地圖與配置」放置</span>';
  return `<label>勝利條件<select data-ch="objective">${opt('defeat', '擊破指定敵將', o.kind)}${opt('rout', '全滅敵軍', o.kind)}${opt('survive', '撐過時限（或擊破指定敵將）', o.kind)}${opt('reach', '抵達指定地點', o.kind)}</select></label>
    ${o.kind === 'defeat' || o.kind === 'survive' ? `<div class="wide"><h4>${o.kind === 'defeat' ? '要擊破的敵將' : '擊破即提前勝利（可不選）'}</h4><div class="links">${enemyChecks(o.kind === 'defeat' ? o.units : (o.orDefeat ?? []))}</div></div>` : ''}
    ${o.kind === 'reach' ? `<label>目標格（欄,列）<input data-ch="reach" value="${offsetOf(o.hex).col},${offsetOf(o.hex).row}"/></label>` : ''}`;
}

function renderChapters() {
  const c = C();
  const cur = ch();
  const army = armyAt(chapterIdx);
  const rows = c.chapters
    .map((x, i) => `<tr data-select-chapter="${i}" class="${i === chapterIdx ? 'sel' : ''}"><td>${esc(x.title)}</td><td style="white-space:normal">${esc(x.summary)}</td><td class="num">${x.enemies.length}</td><td class="num">${x.maxDays}</td><td><button data-move="${i}:-1" ${i ? '' : 'disabled'}>↑</button><button data-move="${i}:1" ${i < c.chapters.length - 1 ? '' : 'disabled'}>↓</button></td></tr>`)
    .join('');
  const joinsNow = cur.rewards.joins ?? [];
  const candidates = Object.values(c.officers).filter((o) => !army.includes(o.id) && !joinsNow.some((j) => j.officerId === o.id));
  const shopRows = Object.values(TRS())
    .filter((t) => t.price !== undefined)
    .map((t) => `<label><input type="checkbox" data-shop="${t.id}" ${cur.shop?.includes(t.id) ? 'checked' : ''}/>${esc(t.name)} ${t.price}</label>`)
    .join('');
  return `${stepHeader()}${aiBox(['依劇情範圍補完所有章節的標題與大綱', '在最後加一章', '把第一章的大綱寫得更具體'], '請 AI 寫章節大綱')}${sourceBox()}
    <div class="box"><h3>章節（${c.chapters.length}）<span class="grow"></span><button data-action="add-chapter">＋ 新章節</button><button data-action="dup-chapter">複製本章</button><button class="danger" data-action="del-chapter" ${c.chapters.length > 1 ? '' : 'disabled'}>刪除本章</button></h3>
      <div class="list"><table><thead><tr><th>章</th><th>大綱</th><th class="num">敵</th><th class="num">時限</th><th>順序</th></tr></thead><tbody>${rows}</tbody></table></div></div>
    <div class="box"><h3>${esc(cur.title)}</h3><div class="form">
      <label>標題<input data-ch="title" value="${esc(cur.title)}"/></label>
      <label class="wide">大綱<input data-ch="summary" value="${esc(cur.summary)}"/></label>
      ${objectiveForm(cur)}
      <label class="wide">勝敗說明（畫面上顯示）<input data-ch="objectiveText" value="${esc(cur.objectiveText)}"/></label>
      <label>時限（回合）<input type="number" min="3" max="60" data-ch="maxDays" value="${cur.maxDays}"/></label>
      <label>本章音樂<select data-chbgm>${BGM_OPTIONS.map(([v, l]) => opt(v, v ? l : '沿用作品設定', cur.bgm ?? '')).join('')}</select></label>
      <label>出擊上限<input type="number" min="1" max="12" data-ch="deployCap" value="${cur.deployCap}"/></label>
      <label style="flex-direction:row;align-items:center;gap:6px;color:var(--text)"><input type="checkbox" data-ch="ironman" ${cur.ironman ? 'checked' : ''}/>這章固定鐵人（陣亡不復活）</label>
      <div class="wide"><h4>必須出擊</h4><div class="links">${army.map((id) => `<label><input type="checkbox" data-forced="${id}" ${cur.forced.includes(id) ? 'checked' : ''}/>${esc(offName(id))}</label>`).join('')}</div></div>
      <h4 class="wide" style="margin:6px 0 0">勝利獎勵</h4>
      <label>金<input type="number" min="0" data-ch="gold" value="${cur.rewards.gold}"/></label>
      <label class="wide">寶物<span class="links">${Object.values(TRS()).map((t) => `<label><input type="checkbox" data-reward="${t.id}" ${cur.rewards.treasures?.includes(t.id) ? 'checked' : ''}/>${esc(t.name)}</label>`).join('')}</span></label>
      <div class="wide"><h4>戰後加入</h4>
        ${joinsNow.map((j, i) => `<div class="row"><b>${esc(offName(j.officerId))}</b><select data-join="${i}:classId">${Object.values(CLS()).filter((k) => k.tier === 1).map((k) => opt(k.id, k.name, j.classId)).join('')}</select>Lv<input type="number" min="1" max="50" data-join="${i}:level" value="${j.level}" style="width:60px"/><button data-unjoin="${i}">移除</button></div>`).join('')}
        <div class="row"><select id="join-pick" ${candidates.length ? '' : 'disabled'}>${candidates.map((o) => opt(o.id, o.name, '')).join('')}</select><button data-action="add-join" ${candidates.length ? '' : 'disabled'}>＋ 加入</button></div></div>
      <div class="wide"><h4>開戰前的商店</h4><div class="links">${shopRows}</div></div>
      <div class="wide"><h4>這一章的規則</h4><div class="muted" style="font-size:12px;margin-bottom:4px">「沿用」＝照「規則」步驟的設定；也可以只在這一章打開或關閉，例如 CT 行動順序只用在魔王戰。</div>
        <div class="form">${(Object.keys(MODULE_INFO) as Array<keyof typeof MODULE_INFO>)
          .map((k) => {
            const base = !!(C().rules?.modules?.[k] as { on?: boolean } | undefined)?.on;
            const v = cur.modules?.[k];
            return `<label title="${esc(MODULE_INFO[k].text)}">${MODULE_INFO[k].name}<select data-chmod="${k}">${opt('', `沿用（${base ? '開' : '關'}）`, v === undefined ? '' : String(v))}${opt('true', '這章開', v === undefined ? '' : String(v))}${opt('false', '這章關', v === undefined ? '' : String(v))}</select></label>`;
          })
          .join('')}</div></div>
      ${branchBox(cur)}
    </div></div>`;
}

/** 分支與旗標: flags won under a condition, and which chapter comes next. */
function branchBox(cur: ChapterSpec) {
  const deployed = [...new Set([...cur.forced, ...C().startRoster.map((r) => r.officerId)])];
  const wf = (cur.winFlags ?? [])
    .map(
      (w, i) => `<div class="row">旗標<input data-wf="${i}:flag" value="${esc(w.flag)}" style="width:120px"/>
      在 <input type="number" min="0" max="${cur.maxDays}" data-wf="${i}:withinTurns" value="${w.withinTurns ?? 0}" style="width:56px"/> 回合內打贏（0＝不限）
      且<select data-wf="${i}:survives">${opt('', '不限', w.survives ?? '')}${deployed.map((id) => opt(id, `${offName(id)}未撤退`, w.survives ?? '')).join('')}</select>
      <button data-wf-del="${i}">刪除</button></div>`,
    )
    .join('');
  const br = (cur.next ?? [])
    .map(
      (b, i) => `<div class="row">${i ? '否則若' : '若'} 有旗標<input data-br="${i}:ifFlag" value="${esc(b.ifFlag ?? '')}" style="width:100px"/>
      沒有旗標<input data-br="${i}:unlessFlag" value="${esc(b.unlessFlag ?? '')}" style="width:100px"/>
      → 下一章<select data-br="${i}:chapter">${C().chapters.map((c) => opt(c.id, c.title, b.chapter)).join('')}</select>
      <button data-br-del="${i}">刪除</button></div>`,
    )
    .join('');
  return `<div class="wide"><h4>分支與旗標</h4>
    <div class="muted" style="font-size:12px;margin-bottom:4px">打贏時：先記下符合條件的旗標（戰場事件也能設旗標），再由上往下找第一條符合的分支；都不符合就照順序進下一章。</div>
    ${wf}<div class="row"><button data-action="add-winflag">＋ 勝利條件旗標</button></div>
    ${br}<div class="row"><button data-action="add-branch">＋ 分支</button>
    <label><input type="checkbox" data-ending ${cur.ending ? 'checked' : ''}/> 這章打贏就是結局（之後的章節屬於其他路線）</label></div></div>`;
}

// ---- map editor ----
const SIZE = 22;
const PAD = 14;
let origin = { x: 0, y: 0 };
function mapLayout(c: ChapterSpec, canvas: HTMLCanvasElement) {
  const pts: Array<{ x: number; y: number }> = [];
  for (let r = 0; r < c.map.rows; r++) for (let q = 0; q < c.map.cols; q++) pts.push(hexToPixel(fromOffset(q, r), SIZE));
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  canvas.width = Math.ceil(Math.max(...pts.map((p) => p.x)) - minX + SIZE * 2 + PAD * 2);
  canvas.height = Math.ceil(Math.max(...pts.map((p) => p.y)) - minY + SIZE * 2 + PAD * 2);
  origin = { x: PAD + SIZE - minX, y: PAD + SIZE - minY };
}
const fromOffset = (col: number, row: number) => ({ q: col - (row - (row & 1)) / 2, r: row });

function drawMap() {
  const canvas = document.querySelector<HTMLCanvasElement>('#editor-map');
  if (!canvas) return;
  const c = ch();
  mapLayout(c, canvas);
  const g = canvas.getContext('2d')!;
  const path = (col: number, row: number, inset = 0) => {
    const h = fromOffset(col, row);
    const ctr = hexToPixel(h, SIZE);
    const inner = hexToPixel(h, SIZE - inset);
    g.beginPath();
    hexCorners(h, SIZE - inset).forEach((p, i) => {
      const x = p.x - inner.x + ctr.x + origin.x;
      const y = p.y - inner.y + ctr.y + origin.y;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.closePath();
  };
  const center = (t: HexTuple) => {
    const p = hexToPixel({ q: t[0], r: t[1] }, SIZE);
    return { x: p.x + origin.x, y: p.y + origin.y };
  };
  const label = (t: string, x: number, y: number, color: string, font: string) => {
    g.fillStyle = color;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t, x, y);
  };
  for (let r = 0; r < c.map.rows; r++)
    for (let q = 0; q < c.map.cols; q++) {
      path(q, r);
      g.fillStyle = FILL[c.map.tiles[tileIndex(c, q, r)]] ?? '#f0f';
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.2)';
      g.lineWidth = 1;
      g.stroke();
    }
  for (const v of c.villages ?? []) {
    const o = offsetOf(v.hex);
    path(o.col, o.row, 3);
    g.strokeStyle = '#e3b22b';
    g.lineWidth = 3;
    g.stroke();
  }
  for (const ev of c.events ?? []) {
    if (ev.on.kind !== 'enter') continue;
    const o = offsetOf(ev.on.hex);
    path(o.col, o.row, 5);
    g.setLineDash([3, 3]);
    g.strokeStyle = '#3fbf6f';
    g.lineWidth = 2.5;
    g.stroke();
    g.setLineDash([]);
  }
  for (const gt of c.gates ?? []) {
    const p = center(gt.pos);
    label(`門${gt.hp}`, p.x, p.y, '#fff', 'bold 10px sans-serif');
  }
  if (c.objective.kind === 'reach') {
    const o = offsetOf(c.objective.hex);
    path(o.col, o.row, 4);
    g.setLineDash([4, 3]);
    g.strokeStyle = '#ffd24a';
    g.lineWidth = 2;
    g.stroke();
    g.setLineDash([]);
  }
  c.starts.forEach((s, i) => {
    const p = center(s);
    g.beginPath();
    g.arc(p.x, p.y, SIZE * 0.55, 0, Math.PI * 2);
    g.fillStyle = i < c.deployCap ? '#2f5fb3' : '#4a5a7a';
    g.fill();
    label(String(i + 1), p.x, p.y, '#fff', 'bold 12px sans-serif');
  });
  const bosses = c.objective.kind === 'defeat' ? c.objective.units : c.objective.kind === 'survive' ? (c.objective.orDefeat ?? []) : [];
  const drawEnemy = (e: EnemySpec, reinf: number | null) => {
    const p = center(e.pos);
    g.beginPath();
    g.arc(p.x, p.y, SIZE * 0.58, 0, Math.PI * 2);
    g.fillStyle = reinf ? '#7a3a8a' : '#b33a2f';
    g.fill();
    g.lineWidth = e.id === selEnemy ? 3 : bosses.includes(e.id) ? 2.5 : 1.2;
    g.strokeStyle = e.id === selEnemy ? '#ffd24a' : bosses.includes(e.id) ? '#f3e2a0' : '#1b1b1b';
    g.stroke();
    label(offName(e.officerId).slice(0, 1), p.x, p.y - 1, '#fff', 'bold 13px "Noto Sans TC", sans-serif');
    label(String(e.level), p.x - SIZE * 0.55, p.y - SIZE * 0.5, '#fff', 'bold 9px sans-serif');
    if (reinf) label(`T${reinf}`, p.x + SIZE * 0.5, p.y - SIZE * 0.5, '#ffd24a', 'bold 9px sans-serif');
  };
  for (const e of c.enemies) drawEnemy(e, null);
  for (const r of c.reinforcements ?? []) for (const e of r.units) drawEnemy(e, r.turn);
  if (hoverHex) {
    const o = offsetOf(hoverHex);
    path(o.col, o.row);
    g.strokeStyle = '#fff';
    g.lineWidth = 2.5;
    g.stroke();
  }
}

function allEnemyIds() {
  return C().chapters.flatMap((c) => [...c.enemies, ...(c.reinforcements ?? []).flatMap((r) => r.units)].map((e) => e.id));
}

function findEnemy(c: ChapterSpec, id: string): { e: EnemySpec; turn: number } | null {
  const e = c.enemies.find((x) => x.id === id);
  if (e) return { e, turn: 0 };
  for (const r of c.reinforcements ?? []) {
    const x = r.units.find((u) => u.id === id);
    if (x) return { e: x, turn: r.turn };
  }
  return null;
}

let briefVariant = 0;
/** The chapter's battle brief from the story outline, with a button to lay the field out again from it. */
function briefBox(c: ChapterSpec): string {
  const b = C().story?.briefs?.[c.id];
  if (!b) return '';
  const name = (id: string) => C().officers[id]?.name ?? id;
  const bits = [
    OBJECTIVE_NAMES[b.objective] + (b.goal ? `（${b.goal}）` : ''),
    b.turns ? `${b.turns} 回合` : '',
    b.enemyLeaders?.length ? `敵將 ${b.enemyLeaders.map(name).join('、')}` : '',
    b.allies?.length ? `友軍 ${b.allies.map(name).join('、')}` : '',
    b.terrain?.length ? `地形 ${b.terrain.map((t) => TERRAIN_NAMES[t]).join('、')}` : '',
    b.difficulty ? `難度 ${b.difficulty}` : '',
    b.ambush ? '有伏兵' : '',
  ].filter(Boolean);
  return `<div class="box"><h3>📋 戰況簡報<span class="grow"></span><button data-action="brief-rebuild">依簡報重排戰場</button></h3>
    <div>${esc(bits.join('；'))}</div>${b.terrainNote ? `<div class="muted" style="font-size:12px">${esc(b.terrainNote)}</div>` : ''}
    <div class="muted" style="font-size:12px;margin-top:4px">重排會換掉這章的地圖、起點、敵軍與勝敗條件（每按一次換一種配置），對話、獎勵與分支保留；可以按「↶ 復原」。</div></div>`;
}

function renderMap() {
  const c = ch();
  const toolBtn = (id: string, label: string, sw?: string) => `<button data-tool="${id}" class="${tool === id ? 'on' : ''}">${sw ? `<span class="sw" style="background:${sw}"></span>` : ''}${label}</button>`;
  const found = selEnemy ? findEnemy(c, selEnemy) : null;
  const officerOpts = (sel: string) => Object.values(C().officers).filter((o) => !armyAt(C().chapters.length).includes(o.id)).map((o) => opt(o.id, o.name, sel)).join('');
  const classOpts = (sel: string) => Object.values(CLS()).map((k) => opt(k.id, k.name, sel)).join('');
  const enemyRows = [...c.enemies.map((e) => ({ e, turn: 0 })), ...(c.reinforcements ?? []).flatMap((r) => r.units.map((e) => ({ e, turn: r.turn })))]
    .map(({ e, turn }) => `<tr data-select-enemy="${e.id}" class="${e.id === selEnemy ? 'sel' : ''}"><td>${esc(offName(e.officerId))}</td><td>${esc(CLS()[e.classId]?.name ?? e.classId)}</td><td class="num">${e.level}</td><td>${BEHAVIOUR[e.behaviour ?? 'aggressive']}</td><td>${turn ? `第 ${turn} 回合援軍` : '開場'}</td><td>${e.drop ? esc(TRS()[e.drop]?.name ?? e.drop) : ''}</td></tr>`)
    .join('');
  return `${stepHeader(chapterPicker())}${briefBox(c)}${aiBox(['依大綱重新配置敵軍', '加兩隊騎兵從側翼包抄', '讓敵將守在城裡，城門外放步兵'], '請 AI 配置敵軍')}
    <div class="box"><h3>工具<span class="grow"></span><span class="muted" style="font-weight:400">地圖 ${c.map.cols}×${c.map.rows}</span>
      <input type="number" id="map-cols" min="6" max="40" value="${c.map.cols}" style="width:60px"/>×<input type="number" id="map-rows" min="6" max="30" value="${c.map.rows}" style="width:60px"/><button data-action="resize">改大小</button></h3>
      <div class="tools">${TERRAIN_LIST.map(([id, l, color]) => toolBtn(`terrain:${id}`, l, color)).join('')}</div>
      <div class="tools" style="margin-top:6px">${toolBtn('start', '我方起點')}${toolBtn('enemy', '放敵軍')}${toolBtn('village', '村莊（含獎勵）')}${toolBtn('gate', '城門（耐久 1500）')}${toolBtn('event', '事件區域')}${toolBtn('select', '選取')}${toolBtn('erase', '清除放置物')}</div>
      ${
        tool === 'enemy'
          ? `<div class="row" style="margin-top:8px">放置：<select data-tmpl="officerId">${officerOpts(enemyTmpl.officerId)}</select><select data-tmpl="classId">${classOpts(enemyTmpl.classId)}</select>Lv<input type="number" min="1" max="50" data-tmpl="level" value="${enemyTmpl.level}" style="width:60px"/><select data-tmpl="behaviour">${Object.entries(BEHAVIOUR).map(([k, v]) => opt(k, v, enemyTmpl.behaviour)).join('')}</select></div>`
          : ''
      }
      <div class="muted" style="font-size:12px;margin-top:6px">地形可以按住拖曳連續畫；起點依放置順序編號，前 ${c.deployCap} 個會用到。藍＝起點、紅＝開場敵軍、紫＝援軍、金框＝村莊、綠虛線＝事件區域（我方部隊走進去就觸發）。</div>
    </div>
    <canvas id="editor-map"></canvas>
    <div class="box" style="margin-top:12px"><h3>敵軍（${c.enemies.length} 隊開場、${(c.reinforcements ?? []).reduce((a, r) => a + r.units.length, 0)} 隊援軍）</h3>
      <div class="list"><table><thead><tr><th>敵將</th><th>兵種</th><th class="num">Lv</th><th>行動</th><th>登場</th><th>掉落</th></tr></thead><tbody>${enemyRows || '<tr><td colspan="6" class="muted">還沒有敵軍：選「放敵軍」工具後點地圖</td></tr>'}</tbody></table></div></div>
    ${
      found
        ? `<div class="box"><h3>${esc(offName(found.e.officerId))}<span class="muted" style="font-weight:400">（${found.e.id}）</span><span class="grow"></span><button class="danger" data-action="del-enemy">刪除</button></h3><div class="form">
        <label>人物<select data-enemy="officerId">${officerOpts(found.e.officerId)}</select></label>
        <label>兵種<select data-enemy="classId">${classOpts(found.e.classId)}</select></label>
        <label>等級<input type="number" min="1" max="50" data-enemy="level" value="${found.e.level}"/></label>
        <label>行動<select data-enemy="behaviour">${Object.entries(BEHAVIOUR).map(([k, v]) => opt(k, v, found.e.behaviour ?? 'aggressive')).join('')}</select></label>
        <label>登場回合（0＝開場）<input type="number" min="0" max="${c.maxDays}" data-enemy="turn" value="${found.turn}"/></label>
        <label>擊倒掉落<select data-enemy="drop">${opt('', '—', found.e.drop ?? '')}${Object.values(TRS()).map((t) => opt(t.id, t.name, found.e.drop ?? '')).join('')}</select></label>
        ${(['weapon', 'horse', 'book'] as TreasureSlot[]).map((s) => `<label>${SLOT_NAME[s]}<select data-enemy-treasure="${s}">${opt('', '—', found.e.treasures?.[s] ?? '')}${Object.values(TRS()).filter((t) => t.slot === s).map((t) => opt(t.id, t.name, found.e.treasures?.[s] ?? '')).join('')}</select></label>`).join('')}
      </div></div>`
        : ''
    }
    ${(c.villages ?? []).length ? `<div class="box"><h3>村莊</h3>${(c.villages ?? []).map((v, i) => `<div class="row"><span class="muted">${offsetOf(v.hex).col},${offsetOf(v.hex).row}</span><select data-village="${i}:treasure">${opt('', '（無寶物）', v.treasure ?? '')}${Object.values(TRS()).map((t) => opt(t.id, t.name, v.treasure ?? '')).join('')}</select>金<input type="number" min="0" data-village="${i}:gold" value="${v.gold ?? 0}" style="width:70px"/><input data-village="${i}:text" value="${esc(v.text)}" style="flex:1"/></div>`).join('')}</div>` : ''}
    ${(c.gates ?? []).length ? `<div class="box"><h3>城門</h3>${(c.gates ?? []).map((gt, i) => `<div class="row"><span class="muted">${offsetOf(gt.pos).col},${offsetOf(gt.pos).row}</span>耐久<input type="number" min="1" data-gate="${i}" value="${gt.hp}" style="width:80px"/></div>`).join('')}</div>` : ''}
    ${eventsBox(c)}`;
}

const WEATHER_NAME: Record<string, string> = { sunny: '晴', cloudy: '陰', rain: '雨' };
/** 戰場事件: when (turn / an enemy falls / a unit reaches an area), then lines, weather and a story flag. */
function eventsBox(c: ChapterSpec) {
  const units = [...c.enemies, ...(c.allies ?? []), ...(c.reinforcements ?? []).flatMap((r) => r.units)];
  const rows = (c.events ?? [])
    .map((ev, i) => {
      const on = ev.on;
      const when =
        on.kind === 'turn'
          ? `第 <input type="number" min="1" max="${c.maxDays}" data-ev="${i}:turn" value="${on.turn}" style="width:56px"/> 回合開始`
          : on.kind === 'defeated'
            ? `<select data-ev="${i}:unit">${units.map((e) => opt(e.id, `${offName(e.officerId)}（${e.id}）`, on.unit)).join('')}</select> 被擊倒`
            : `部隊走進 <span class="muted">${offsetOf(on.hex).col},${offsetOf(on.hex).row}</span> 周圍 <input type="number" min="0" max="5" data-ev="${i}:radius" value="${on.radius ?? 0}" style="width:48px"/> 格`;
      const line = ev.lines?.[0];
      return `<div class="row" style="flex-wrap:wrap;gap:6px;border-top:1px solid #33353d;padding-top:6px">
        <select data-ev="${i}:kind">${opt('turn', '回合', on.kind)}${opt('defeated', '擊倒', on.kind)}${opt('enter', '進入區域', on.kind)}</select>${when}
        →<select data-ev="${i}:speaker">${opt('', '旁白', line?.speaker ?? '')}${Object.values(C().officers).map((o) => opt(o.id, o.name, line?.speaker ?? '')).join('')}</select>
        <input data-ev="${i}:text" value="${esc(line?.text ?? '')}" placeholder="對話（可留空）" style="flex:1;min-width:180px"/>
        天候<select data-ev="${i}:weather">${opt('', '不變', ev.weather ?? '')}${Object.entries(WEATHER_NAME).map(([k, v]) => opt(k, v, ev.weather ?? '')).join('')}</select>
        設定旗標<input data-ev="${i}:setFlag" value="${esc(ev.setFlag ?? '')}" placeholder="例：救出村民" style="width:110px"/>
        需要旗標<input data-ev="${i}:ifFlag" value="${esc(ev.ifFlag ?? '')}" style="width:90px"/>
        <button data-ev-del="${i}">刪除</button></div>`;
    })
    .join('');
  return `<div class="box"><h3>戰場事件<span class="grow"></span><button data-action="add-event">＋ 回合事件</button></h3>
    <div class="muted" style="font-size:12px">每個事件只觸發一次。「進入區域」用上方「事件區域」工具點地圖放置。設定的旗標在打贏這章時存進進度，可以在「章節」步驟用來決定下一章。</div>
    ${rows || '<div class="muted">還沒有事件。</div>'}</div>`;
}

const MOOD_OPTS: Array<[string, string]> = [
  ['', '預設表情'],
  ['neutral', '平常'],
  ['smile', '微笑'],
  ['angry', '生氣'],
  ['surprised', '驚訝'],
  ['sad', '悲傷'],
  ['hurt', '受傷'],
];

function linesEditor(key: string, lines: Line[], speakers: string[]) {
  return `<div class="lines">${lines
    .map(
      (l, i) => `<div class="row"><select data-line="${key}:${i}:speaker">${opt('', '旁白', l.speaker)}${speakers.map((id) => opt(id, offName(id), l.speaker)).join('')}</select>
      <select data-line="${key}:${i}:mood" title="立繪表情" style="width:88px">${MOOD_OPTS.map(([v, label]) => opt(v, label, l.mood ?? '')).join('')}</select>
      <input type="text" data-line="${key}:${i}:text" value="${esc(l.text)}"/><button data-line-move="${key}:${i}:-1" ${i ? '' : 'disabled'}>↑</button><button data-line-del="${key}:${i}">✕</button></div>`,
    )
    .join('')}<button data-line-add="${key}">＋ 一句</button></div>`;
}

function renderDialogue() {
  const c = ch();
  const speakers = [...new Set([...armyAt(chapterIdx + 1), ...c.enemies.map((e) => e.officerId), ...(c.reinforcements ?? []).flatMap((r) => r.units.map((e) => e.officerId))])];
  return `${stepHeader(chapterPicker())}${aiBox(['寫這一章的開戰、回合插話與結束對話', '讓張飛的台詞更有個性', '結束對話預告下一章'], '請 AI 寫對話')}
    <div class="box"><h3>開戰前</h3>${linesEditor('before', c.before, speakers)}</div>
    <div class="box"><h3>回合中<span class="grow"></span><button data-action="add-talk">＋ 回合插話</button></h3>${(c.talks ?? [])
      .map((t, i) => `<div style="margin-bottom:8px"><div class="row">第 <input type="number" min="1" max="${c.maxDays}" data-talk-turn="${i}" value="${t.turn}" style="width:60px"/> 回合開始時<button data-talk-del="${i}">刪除這段</button></div>${linesEditor(`talk${i}`, t.lines, speakers)}</div>`)
      .join('') || '<span class="muted">沒有回合插話</span>'}</div>
    ${(c.reinforcements ?? []).map((r, i) => `<div class="box"><h3>第 ${r.turn} 回合援軍出現時</h3>${linesEditor(`reinf${i}`, r.lines ?? [], speakers)}</div>`).join('')}
    <div class="box"><h3>勝利後</h3>${linesEditor('after', c.after, speakers)}</div>`;
}

const EXP_LABEL: Record<string, string> = { attack: '攻擊', tactic: '計策', support: '支援（回復、村莊）', kill: '擊倒', commanderKill: '擊倒目標敵將', counter: '反擊' };

// ---------------- 兵種與道具 ----------------

type DataTab = 'classes' | 'tactics' | 'treasures' | 'items';
let dataTab: DataTab = 'classes';
let dataSel = '';
const DATA_TABS: Array<[DataTab, string]> = [
  ['classes', '兵種'],
  ['tactics', '計策'],
  ['treasures', '寶物'],
  ['items', '道具'],
];
const BUILTIN_OF: Record<DataTab, () => Record<string, { id: string; name: string }>> = {
  classes: () => DEFAULT_CLASSES,
  tactics: () => SRPG_TACTICS,
  treasures: () => DEFAULT_TREASURES,
  items: () => DEFAULT_ITEMS,
};
const MERGED_OF: Record<DataTab, () => Record<string, { id: string; name: string }>> = { classes: CLS, tactics: TCS, treasures: TRS, items: ITS };
const MOVE_TYPES: Array<[string, string]> = [
  ['foot', '步行'],
  ['cavalry', '騎馬'],
  ['archer', '弓（步行）'],
];
const TACTIC_KIND: Record<string, string> = { fire: '火計', damage: '傷害', confuse: '混亂', morale: '士氣', heal: '回復' };
const ITEM_EFFECT: Record<string, string> = { heal: '回復兵力（比例）', sp: '回復策略（點）', morale: '提升士氣（點）', cure: '解除混亂' };

/** Where an id is used, so a custom entry in use is not deleted. */
function dataUses(tab: DataTab, id: string): string[] {
  const c = C();
  const out: string[] = [];
  if (tab === 'classes') {
    if (c.startRoster.some((r) => r.classId === id)) out.push('起始名單');
    c.chapters.forEach((ch) => {
      if ([...ch.enemies, ...(ch.allies ?? []), ...(ch.reinforcements ?? []).flatMap((r) => r.units)].some((e) => e.classId === id) || (ch.rewards.joins ?? []).some((j) => j.classId === id)) out.push(ch.title);
    });
    if (Object.values(CLS()).some((k) => k.upgradesTo === id)) out.push('其他兵種的升階');
  } else if (tab === 'tactics') {
    if (Object.values(CLS()).some((k) => k.learn?.some((l) => l.tactic === id))) out.push('兵種習得');
  } else if (tab === 'treasures') {
    if (c.startRoster.some((r) => Object.values(r.treasures ?? {}).includes(id))) out.push('起始裝備');
    c.chapters.forEach((ch) => {
      if (ch.rewards.treasures?.includes(id) || ch.shop?.includes(id) || ch.villages?.some((v) => v.treasure === id) || ch.enemies.some((e) => e.drop === id)) out.push(ch.title);
    });
  }
  return out;
}

function renderData() {
  const merged = MERGED_OF[dataTab]();
  const builtin = BUILTIN_OF[dataTab]();
  const own = (project.content?.[dataTab] ?? {}) as Record<string, unknown>;
  if (!merged[dataSel]) dataSel = Object.keys(merged)[0] ?? '';
  const tabs = DATA_TABS.map(([id, l]) => `<button data-datatab="${id}" class="${dataTab === id ? 'on' : ''}">${l}</button>`).join('');
  const tag = (id: string) => (!builtin[id] ? '<span class="ok">新增</span>' : own[id] ? '<span class="warn">已修改</span>' : '<span class="muted">內建</span>');
  const list = Object.values(merged)
    .map((x) => `<tr data-datasel="${x.id}" class="${x.id === dataSel ? 'sel' : ''}"><td>${esc(x.name)}</td><td class="muted">${esc(x.id)}</td><td>${tag(x.id)}</td></tr>`)
    .join('');
  const n = (key: string, v: number | undefined, step = 1, min = 0) => `<input type="number" step="${step}" min="${min}" data-dv="${key}" value="${v ?? ''}"/>`;
  let form = '';
  if (dataTab === 'classes' && merged[dataSel]) {
    const k = merged[dataSel] as SrpgClassSpec;
    const others = Object.values(CLS()).filter((x) => x.id !== k.id && x.line === k.line && x.tier === k.tier + 1);
    form = `<label>名稱<input data-dv="name" value="${esc(k.name)}"/></label>
      <label>系統<select data-dv="line">${Object.values(DEFAULT_LINES).map((l) => opt(l.id, l.name, k.line)).join('')}</select></label>
      <label>階級<select data-dv="tier">${[1, 2, 3].map((t) => opt(String(t), `${t} 階`, String(k.tier))).join('')}</select></label>
      <label>升階到<select data-dv="upgradesTo">${opt('', '—（最高階）', k.upgradesTo ?? '')}${others.map((x) => opt(x.id, x.name, k.upgradesTo ?? '')).join('')}</select></label>
      <label>升階等級${n('upgradeLevel', k.upgradeLevel, 1, 2)}</label>
      <label>移動力${n('move', k.move, 1, 1)}</label>
      <label>移動方式<select data-dv="moveType">${MOVE_TYPES.map(([v, l]) => opt(v, l, k.moveType)).join('')}</select></label>
      <label>最小射程${n('minRange', k.minRange, 1, 1)}</label>
      <label>最大射程${n('maxRange', k.maxRange, 1, 1)}</label>
      <label>攻擊${n('attack', k.attack)}</label>
      <label>防禦${n('defense', k.defense)}</label>
      <label>攻城倍率${n('siege', k.siege, 0.1)}</label>
      <label>Lv1 兵力${n('troopsBase', k.troopsBase, 10, 1)}</label>
      <label>每級兵力${n('troopsPerLevel', k.troopsPerLevel, 1)}</label>
      <label class="wide">習得計策（計策 id:等級，逗號分隔）<input data-dv="learn" value="${esc((k.learn ?? []).map((l) => `${l.tactic}:${l.level}`).join(', '))}" placeholder="fire:1, heal:3"/>
        <span class="muted" style="font-size:11px">可用：${Object.values(TCS()).map((t) => `${t.id}=${esc(t.name)}`).join('、')}</span></label>
      <label class="wide">地圖小人圖<input data-dv="spriteAssetId" value="${esc(k.spriteAssetId ?? '')}" placeholder="sprite_land_cavalry、./assets/... 或 https://...（留空＝色塊）"/>
        <span class="muted" style="font-size:11px">內建：${Object.keys(BUILTIN_SPRITES).join('、')}。兵種相剋由「系統」決定（騎克步、步克弓、弓克騎）。</span></label>`;
  } else if (dataTab === 'tactics' && merged[dataSel]) {
    const t = merged[dataSel] as TacticSpec;
    form = `<label>名稱<input data-dv="name" value="${esc(t.name)}"/></label>
      <label>種類<input value="${TACTIC_KIND[t.kind] ?? t.kind}" disabled/></label>
      <label>策略點${n('cost', t.cost, 1, 0)}</label>
      <label>射程${n('range', t.range, 1, 1)}</label>
      <label>基本成功率 %${n('successBase', t.successBase, 1, 0)}</label>
      <label>威力${n('power', t.power, 1, 0)}</label>`;
  } else if (dataTab === 'treasures' && merged[dataSel]) {
    const t = merged[dataSel] as TreasureSpec;
    form = `<label>名稱<input data-dv="name" value="${esc(t.name)}"/></label>
      <label>部位<select data-dv="slot">${(['weapon', 'horse', 'book'] as TreasureSlot[]).map((x) => opt(x, SLOT_NAME[x], t.slot)).join('')}</select></label>
      ${(['lead', 'war', 'int'] as const).map((k) => `<label>${{ lead: '統率', war: '武力', int: '智力' }[k]} +${n(`stats.${k}`, t.stats?.[k], 1, 0)}</label>`).join('')}
      <label>移動 +${n('move', t.move, 1, 0)}</label>
      <label>兵力 +${n('troops', t.troops, 10, 0)}</label>
      <label>價格（空白＝不賣）${n('price', t.price, 10, 0)}</label>
      <label class="wide">說明<input data-dv="description" value="${esc(t.description ?? '')}"/></label>`;
  } else if (dataTab === 'items' && merged[dataSel]) {
    const it = merged[dataSel] as ItemSpec;
    form = `<label>名稱<input data-dv="name" value="${esc(it.name)}"/></label>
      <label>效果<select data-dv="effect">${Object.entries(ITEM_EFFECT).map(([v, l]) => opt(v, l, it.effect)).join('')}</select></label>
      <label>數值${n('amount', it.amount, it.effect === 'heal' ? 0.05 : 1, 0)}</label>
      <label>價格（空白＝不賣）${n('price', it.price, 10, 0)}</label>
      <label class="wide">說明<input data-dv="text" value="${esc(it.text)}"/></label>`;
  }
  const uses = dataSel ? dataUses(dataTab, dataSel) : [];
  const canDelete = !!dataSel && !builtin[dataSel] && !uses.length;
  return `${stepHeader()}
    <div class="box"><div class="tabs">${tabs}</div>
      <div class="muted" style="font-size:12px;margin-top:6px">內建資料可以直接改數值（只影響這個作品）；「複製新增」會用目前選的當範本。改壞了按「還原內建」。</div></div>
    <div class="box"><div class="list"><table><thead><tr><th>名稱</th><th>id</th><th></th></tr></thead><tbody>${list}</tbody></table></div>
      <div class="row" style="margin-top:8px"><button data-action="data-copy" ${dataSel ? '' : 'disabled'}>複製新增</button>
      <button data-action="data-reset" ${builtin[dataSel] && own[dataSel] ? '' : 'disabled'}>還原內建</button>
      <button class="danger" data-action="data-del" ${canDelete ? '' : 'disabled'} title="${uses.length ? `使用中：${esc(uses.join('、'))}` : ''}">刪除</button></div></div>
    ${dataSel ? `<div class="box"><h3>${esc(merged[dataSel].name)}<span class="muted" style="font-weight:400">（${esc(dataSel)}）</span></h3><div class="form">${form}</div>${uses.length ? `<div class="muted" style="font-size:12px;margin-top:6px">使用中：${esc(uses.join('、'))}</div>` : ''}</div>` : ''}`;
}

/** Edit one field of the selected class / tactic / treasure / item (copying the built-in entry on first edit). */
function editData(key: string, raw: string) {
  edit((p) => {
    const c = p.content!;
    const bag = ((c as unknown as Record<string, Record<string, Record<string, unknown>>>)[dataTab] ??= {});
    const cur = (bag[dataSel] ??= structuredClone(MERGED_OF[dataTab]()[dataSel]) as unknown as Record<string, unknown>);
    const numVal = raw === '' ? undefined : Number(raw);
    if (key === 'learn') {
      cur.learn = raw
        .split(/[,，、\s]+/)
        .map((x) => x.split(/[:：]/))
        .filter(([t, l]) => t && TCS()[t.trim()] && Number(l) >= 1)
        .map(([t, l]) => ({ tactic: t.trim(), level: Math.round(Number(l)) }));
    } else if (key.startsWith('stats.')) {
      const st = ((cur.stats as Record<string, number> | undefined) ?? {}) as Record<string, number | undefined>;
      st[key.slice(6)] = numVal || undefined;
      cur.stats = st;
    } else if (['name', 'line', 'moveType', 'slot', 'effect', 'description', 'text'].includes(key)) cur[key] = raw;
    else if (key === 'upgradesTo' || key === 'spriteAssetId') cur[key] = raw.trim() || undefined;
    else if (key === 'tier') cur.tier = Number(raw);
    else cur[key] = numVal !== undefined && Number.isFinite(numVal) ? numVal : undefined;
  });
}

// ---------------- 素材 ----------------

const SRPG_ART = 'late Eastern Han dynasty China, Romance of the Three Kingdoms, wuxia historical drama costume';
const SRPG_MUSIC = 'traditional Chinese orchestra, guzheng, erhu, dizi, war drums';

/** Opens the tab first (a pop-up blocker only allows it during the click), then sends it to the game. */
async function openPlaytest(json: string) {
  const tab = window.open('', '_blank');
  try {
    await savePlaytest(json);
  } catch (err) {
    tab?.close();
    alert(`作品無法交給試玩頁：瀏覽器的儲存空間不夠（約 ${(json.length / 1e6).toFixed(1)} MB）。請減少內嵌的圖片，或清出磁碟空間後再試。\n${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const url = new URL('./srpg.html?custom=1', location.href).href;
  if (tab) tab.location.href = url;
  else toast('瀏覽器擋住了新分頁，請允許這個網站開啟彈出式視窗後再按一次');
}

function mountComfyDeckBox() {
  const host = document.querySelector<HTMLElement>('#comfy-deck-panel');
  if (!host) return;
  const c = C();
  const officers = Object.values(c.officers).filter((o) => !(o.id in GENERIC));
  const classes = Object.values(CLS());
  const sprites = (c.animatedSprites ?? {}) as Record<string, AnimatedSpriteAsset>;
  const terrains = Object.entries((c.terrainPbr ?? {}) as Record<string, TerrainPbrAsset>);
  const terrainRows = terrains
    .map(
      ([id, t]) => `<div class="row" style="gap:8px;align-items:center;margin-top:6px">
        <img src="${esc(t.albedoUrl)}" alt="" style="height:48px;image-rendering:pixelated;border-radius:4px"/>
        <span><b>地形・${esc(id)}</b>（3D 模式使用${t.normalUrl ? '・含法線貼圖' : ''}）</span>
        <span class="grow"></span>
        <button data-cd-del-terrain="${esc(id)}">移除</button></div>`,
    )
    .join('');
  const boundRows = Object.entries(sprites)
    .map(([key, sp]) => {
      const label = c.officers[key]?.name ? `武將・${c.officers[key].name}` : CLS()[key]?.name ? `兵種・${CLS()[key].name}` : key;
      return `<div class="row" style="gap:8px;align-items:center;margin-top:6px">
        <img src="${esc(sp.albedoUrl)}" alt="" style="height:48px;image-rendering:pixelated;border-radius:4px;background:repeating-conic-gradient(#8883 0 25%,#0000 0 50%) 0/10px 10px"/>
        <span><b>${esc(label)}</b>（${sp.cell[0]}×${sp.cell[1]}${sp.normalUrl ? '・含 HD-2D 法線貼圖' : ''}）</span>
        <span class="grow"></span>
        <button data-cd-del="${esc(key)}">移除</button></div>`;
    })
    .join('');
  host.innerHTML = `<div class="box"><h3>comfy-deck 資產包匯入（4 向動態精靈／表情立繪／HD-2D 地形）</h3>
    <div class="muted" style="font-size:12px;margin-bottom:8px">直接選擇 comfy-deck「遊戲工具箱」下載的 ZIP，自動載入 4 向走路精靈圖與 HD-2D 法線貼圖，在戰棋試玩頁立刻看到動態效果。</div>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <label style="display:flex;align-items:center;gap:6px">綁定對象
        <select id="cd-target">
          <optgroup label="指定武將（優先於兵種）">${officers.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}（${esc(o.id)}）</option>`).join('')}</optgroup>
          <optgroup label="指定兵種">${classes.map((k) => `<option value="${esc(k.id)}">${esc(k.name)}（${esc(k.id)}）</option>`).join('')}</optgroup>
        </select>
      </label>
      <input type="file" id="cd-zip" accept=".zip" style="display:none"/>
      <button class="primary" id="cd-pick">匯入 comfy-deck ZIP…</button>
    </div>
    ${boundRows ? `<div style="margin-top:8px">${boundRows}</div>` : '<div class="muted" style="font-size:12px;margin-top:6px">尚未匯入任何 4 向動態精靈圖。</div>'}
    ${terrainRows}
  </div>`;
  const input = host.querySelector<HTMLInputElement>('#cd-zip')!;
  host.querySelector<HTMLButtonElement>('#cd-pick')!.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    const target = host.querySelector<HTMLSelectElement>('#cd-target')!.value;
    try {
      const res = await parseComfyDeckZip(await f.arrayBuffer(), f.name.replace(/\.zip$/i, ''));
      if (res.kind === 'character_sprite') {
        edit((p) => {
          p.content!.animatedSprites = { ...p.content!.animatedSprites, [target]: res.sprite };
        }, `已綁定 4 向動態精靈「${res.name}」${res.sprite.normalUrl ? '（含法線貼圖）' : ''}`);
      } else if (res.kind === 'portrait_set') {
        edit((p) => {
          p.content!.expressionPortraits = { ...p.content!.expressionPortraits, [target]: res.portraits };
          if (res.avatarUrl && p.content!.officers[target]) p.content!.officers[target].portraitAssetId = res.avatarUrl;
        }, `已綁定 ${Object.keys(res.portraits).length} 種表情立繪`);
      } else if (res.kind === 'terrain_pbr') {
        edit((p) => {
          p.content!.terrainPbr = { ...p.content!.terrainPbr, [res.name]: res.terrain };
        }, `已匯入 PBR 地形貼圖「${res.name}」`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  });
  host.querySelectorAll<HTMLButtonElement>('[data-cd-del-terrain]').forEach((btn) =>
    btn.addEventListener('click', () => {
      edit((p) => {
        const next = { ...p.content!.terrainPbr };
        delete next[btn.dataset.cdDelTerrain!];
        p.content!.terrainPbr = next;
      }, '已移除地形貼圖');
    }),
  );
  host.querySelectorAll<HTMLButtonElement>('[data-cd-del]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const key = btn.dataset.cdDel!;
      edit((p) => {
        const next = { ...p.content!.animatedSprites };
        delete next[key];
        p.content!.animatedSprites = next;
      }, '已移除動態精靈');
    }),
  );
}

function mountSrpgAssets() {
  mountComfyDeckBox();
  const c = C();
  const lords = new Set(c.lords);
  const player = new Set([...c.startRoster.map((r) => r.officerId), ...c.chapters.flatMap((ch) => (ch.rewards.joins ?? []).map((j) => j.officerId))]);
  mountAssetPanel($('#asset-panel'), {
    title: project.name,
    artStyle: c.assetStyle?.art ?? SRPG_ART,
    musicStyle: c.assetStyle?.music ?? SRPG_MUSIC,
    officers: Object.values(c.officers)
      .filter((o) => !(o.id in GENERIC))
      .sort((a, b) => Number(lords.has(b.id)) - Number(lords.has(a.id)) || Number(player.has(b.id)) - Number(player.has(a.id)))
      .map((o) => ({ id: o.id, name: o.name, portraitAssetId: o.portraitAssetId, stats: o.stats, role: lords.has(o.id) ? '主角' : player.has(o.id) ? '我軍' : '敵將' })),
    bgm: c.bgm,
    scenes: ['menu', 'prep', 'battle', 'boss', 'victory', 'defeat'],
    sprites: Object.values(CLS()).map((k) => ({ id: k.id, name: k.name, spriteAssetId: k.spriteAssetId, kind: k.line === 'cavalry' || k.moveType === 'cavalry' ? (k.line === 'lord' ? 'lord' : 'cavalry') : k.line })),
    customBackgrounds: c.customBackgrounds,
    customTerrains: c.customTerrains,
    customIcons: c.customIcons,
  }, {
    setPortrait: (id, v) => edit((p) => (p.content!.officers[id].portraitAssetId = v), v ? '已設定頭像' : '已清除頭像'),
    setBgm: (scene, v) =>
      edit((p) => {
        const cc = p.content!;
        cc.bgm = { ...cc.bgm };
        if (v) cc.bgm[scene] = v;
        else delete cc.bgm[scene];
      }),
    setSprite: (id, v) =>
      edit((p) => {
        const cc = p.content!;
        cc.classes = { ...cc.classes, [id]: { ...CLS()[id], spriteAssetId: v } };
      }, v ? '已設定地圖小人' : '已清除地圖小人'),
    setBackground: (key, v) =>
      edit((p) => {
        const cc = p.content!;
        cc.customBackgrounds = { ...cc.customBackgrounds };
        if (v) cc.customBackgrounds[key] = v;
        else delete cc.customBackgrounds[key];
      }, v ? `已綁定背景「${key}」` : `已清除背景「${key}」`),
    setTerrain: (key, v) =>
      edit((p) => {
        const cc = p.content!;
        cc.customTerrains = { ...cc.customTerrains };
        if (v) cc.customTerrains[key] = v;
        else delete cc.customTerrains[key];
      }, v ? `已綁定地形「${key}」` : `已清除地形「${key}」`),
    setIcon: (key, v) =>
      edit((p) => {
        const cc = p.content!;
        cc.customIcons = { ...cc.customIcons };
        if (v) cc.customIcons[key] = v;
        else delete cc.customIcons[key];
      }, v ? `已綁定圖示「${key}」` : `已清除圖示「${key}」`),
    setStyle: (art, music) => edit((p) => (p.content!.assetStyle = { art, music })),
    toast,
  });
}

function renderRules() {
  const c = C();
  const r = c.rules ?? {};
  const mods = (k: keyof typeof DEFAULT_MODULES) => ({ ...DEFAULT_MODULES[k], ...(r.modules?.[k] ?? {}) }) as Record<string, number | boolean>;
  const num = (attr: string, value: number, step = 1, min = 0) => `<input type="number" ${attr} value="${value}" step="${step}" min="${min}"/>`;
  const army = [...new Set(c.chapters.flatMap((_, i) => armyAt(i + 1)))];
  const terrains = ['plain', 'grass', 'forest', 'mountain', 'village', 'town', 'gate', 'castle'];
  const moduleBox = (k: keyof typeof DEFAULT_MODULES) => {
    const m = mods(k);
    const info = MODULE_INFO[k];
    const params =
      k === 'bonds'
        ? `<label>每名統率 +${num('data-mod="bonds:lead"', m.lead as number)}</label><label>每名武力 +${num('data-mod="bonds:war"', m.war as number)}</label><label>最多算幾名${num('data-mod="bonds:maxAllies"', m.maxAllies as number, 1, 1)}</label>`
        : k === 'assist'
          ? `<label>援護傷害比例${num('data-mod="assist:ratio"', m.ratio as number, 0.05, 0.05)}</label><label>援護者得到經驗${num('data-mod="assist:exp"', m.exp as number)}</label>`
          : k === 'favoredTerrain'
            ? `<label>傷害倍率${num('data-mod="favoredTerrain:damageMul"', m.damageMul as number, 0.05, 1)}</label>`
            : k === 'spirit'
              ? `<label>每章可用次數${num('data-mod="spirit:uses"', m.uses as number, 1, 1)}</label>`
              : k === 'ct'
                ? `<label>每回合刻數${num('data-mod="ct:ticksPerTurn"', m.ticksPerTurn as number, 1, 4)}</label>`
                : k === 'chant'
                  ? `<label>詠唱威力倍率${num('data-mod="chant:powerMul"', m.powerMul as number, 0.1, 1)}</label>`
                  : k === 'command'
                    ? `<label>指揮範圍（格）${num('data-mod="command:range"', m.range as number, 1, 1)}</label><label>統率 +${num('data-mod="command:lead"', m.lead as number)}</label><label>武力 +${num('data-mod="command:war"', m.war as number)}</label>`
                    : k === 'will'
                ? `<label>開場氣力${num('data-mod="will:start"', m.start as number, 5, 50)}</label><label>上限${num('data-mod="will:max"', m.max as number, 5, 100)}</label><label>必殺門檻${num('data-mod="will:specialAt"', m.specialAt as number, 5, 100)}</label><label>必殺傷害倍率${num('data-mod="will:specialMul"', m.specialMul as number, 0.1, 1)}</label><label>必殺消耗氣力${num('data-mod="will:specialCost"', m.specialCost as number, 5, 0)}</label>`
                : '';
    return `<div class="box"><h3><label style="display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" data-mod="${k}:on" ${m.on ? 'checked' : ''}/>${info.name}</label><span class="muted" style="font-weight:400">參考：${info.from}</span></h3>
      <div class="muted" style="font-size:13px;margin-bottom:6px">${info.text}</div>${params ? `<div class="form">${params}</div>` : ''}
      ${
        k === 'bonds' && m.on
          ? `<h4 style="margin-top:8px">羈絆（${(c.bonds ?? []).length}）</h4>${(c.bonds ?? []).map((b, i) => `<div class="row">${esc(offName(b.a))} ♥ ${esc(offName(b.b))}<input data-bond-name="${i}" value="${esc(b.name ?? '')}" placeholder="名稱，例如桃園結義"/><button data-bond-del="${i}">✕</button></div>`).join('')}
             <div class="row" style="margin-top:6px"><select id="bond-a">${army.map((id) => opt(id, offName(id), '')).join('')}</select>♥<select id="bond-b">${army.map((id) => opt(id, offName(id), army[1] ?? '')).join('')}</select><button data-action="add-bond">＋ 羈絆</button></div>`
          : ''
      }
      ${
        k === 'favoredTerrain' && m.on
          ? `<h4 style="margin-top:8px">我方武將的得意地形</h4><table><thead><tr><th>武將</th>${terrains.map((t) => `<th>${esc(SRPG_TERRAINS[t].name)}</th>`).join('')}</tr></thead><tbody>${army
              .map((id) => `<tr><td>${esc(offName(id))}</td>${terrains.map((t) => `<td><input type="checkbox" data-fav="${id}:${t}" ${c.favored?.[id]?.includes(t) ? 'checked' : ''}/></td>`).join('')}</tr>`)
              .join('')}</tbody></table><div class="muted" style="font-size:12px">敵將的得意地形可以在 JSON 裡加，之後再做成表格。</div>`
          : ''
      }
      ${
        k === 'spirit' && m.on
          ? `<h4 style="margin-top:8px">我方武將的精神指令</h4><table><thead><tr><th>武將</th>${Object.values(SPIRITS).map((sp) => `<th title="${esc(sp.text)}">${esc(sp.name)}</th>`).join('')}<th></th></tr></thead><tbody>${army
              .map((id) => {
                const own = c.spirits?.[id];
                const line = CLS()[c.startRoster.find((r) => r.officerId === id)?.classId ?? c.chapters.flatMap((x) => x.rewards.joins ?? []).find((j) => j.officerId === id)?.classId ?? '']?.line ?? '';
                const list = own ?? DEFAULT_LINE_SPIRITS[line] ?? [];
                return `<tr><td>${esc(offName(id))}</td>${Object.keys(SPIRITS).map((sp) => `<td><input type="checkbox" data-spirit="${id}:${sp}" ${list.includes(sp) ? 'checked' : ''}/></td>`).join('')}<td class="muted">${own ? '' : '（兵種預設）'}</td></tr>`;
              })
              .join('')}</tbody></table>`
          : ''
      }</div>`;
  };
  return `${stepHeader()}
    <div class="box"><div class="muted">這裡的數字只套用在這部作品；模組在這裡設定的是全作品的預設，個別章節可以在「章節」步驟另外開或關。改完到「檢查與試玩」跑平衡檢查，確認每章在三種難易度都打得過。</div></div>
    <div class="box"><h3>成長與經驗</h3><div class="form">
      <label>等級上限${num('data-rule="levelCap"', r.levelCap ?? DEFAULT_SRPG_RULES.levelCap, 1, 1)}</label>
      <label>每級所需經驗${num('data-rule="expPerLevel"', r.expPerLevel ?? DEFAULT_SRPG_RULES.expPerLevel, 10, 10)}</label>
      ${Object.entries(EXP_LABEL).map(([k, l]) => `<label>${l}${num(`data-exp="${k}"`, (r.exp as Record<string, number> | undefined)?.[k] ?? (DEFAULT_SRPG_RULES.exp as Record<string, number>)[k])}</label>`).join('')}
    </div></div>
    <div class="box"><h3>戰鬥與經濟</h3><div class="form">
      <label>傷害係數 k<span class="muted" style="font-size:11px">越大越快分出勝負</span>${num('data-field="k"', r.field?.k ?? DEFAULT_SRPG_RULES.field.k!, 0.1, 0.1)}</label>
      <label>反擊比例${num('data-field="counterRatio"', r.field?.counterRatio ?? DEFAULT_SRPG_RULES.field.counterRatio!, 0.05, 0)}</label>
      <label>會心倍率${num('data-field="critMultiplier"', r.field?.critMultiplier ?? DEFAULT_SRPG_RULES.field.critMultiplier!, 0.1, 1)}</label>
      <label>寶物賣價比例${num('data-rule="sellRate"', r.sellRate ?? DEFAULT_SRPG_RULES.sellRate, 0.05, 0)}</label>
      <label>起始金錢${num('data-startgold', c.startGold, 50, 0)}</label>
    </div></div>
    <div class="box"><h3>背景音樂</h3><div class="muted" style="font-size:12px;margin-bottom:6px">預設用內建「東方戰陣」曲；最後一章與「撐過 N 回合」的章節播決戰曲。每章也可以在「章節」步驟另外指定。</div><div class="form">
      ${(['menu', 'prep', 'battle', 'boss', 'victory', 'defeat'] as BgmScene[])
        .map((k) => `<label>${BGM_SCENE_NAMES[k]}<select data-bgm="${k}">${BGM_OPTIONS.map(([v, l]) => opt(v, l, c.bgm?.[k] ?? '')).join('')}</select></label>`)
        .join('')}
    </div></div>
    <h3 style="margin:16px 0 8px">擴充模組</h3>
    ${(Object.keys(MODULE_INFO) as Array<keyof typeof DEFAULT_MODULES>).map(moduleBox).join('')}`;
}

function renderCheck(issues: Issue[]) {
  const errs = issues.filter((i) => i.level === 'error');
  const simTable = (Object.keys(DIFFICULTIES) as Difficulty[])
    .map((d) => {
      const r = sims[d];
      if (!r) return '';
      const pack = C().chapters;
      return `<tr><td>${DIFFICULTIES[d].name}</td>${pack.map((_, i) => {
        const x = r.find((y) => y.chapter === i);
        if (!x) return '<td class="muted">—</td>';
        const cls = x.wins === 0 ? 'err' : x.wins < x.runs / 2 ? 'warn' : 'ok';
        return `<td class="${cls}">${x.wins}/${x.runs}${x.wins ? ` <span class="muted">${x.avgTurns.toFixed(0)}回</span>` : ''}</td>`;
      }).join('')}</tr>`;
    })
    .join('');
  return `${stepHeader()}
    <div class="box"><h3>問題清單<span class="grow"></span>${errs.length ? `<span class="err">${errs.length} 個錯誤</span>` : '<span class="ok">可以試玩</span>'}</h3>
      ${issues.length ? `<ul style="margin:0;padding-left:18px">${issues.map((i) => `<li class="${i.level === 'error' ? 'err' : 'warn'}">${esc(i.text)} <button class="link" data-goto="${i.step}:${i.chapter ?? ''}">前往</button></li>`).join('')}</ul>` : '<div class="ok">沒有發現問題。</div>'}</div>
    <div class="box"><h3>平衡檢查<span class="grow"></span><button data-action="sim" ${errs.length || busy ? 'disabled' : ''}>${busy ? '模擬中…' : '三種難易度各跑 5 次'}</button></h3>
      <div class="muted" style="font-size:12px;margin-bottom:6px">電腦扮演謹慎的玩家（主角留在後方，前 3 回合守住陣線）逐章挑戰，下一章沿用第一次勝利後的名冊。戰棋應該每個難易度都打得過：紅色＝5 次都沒過，請降低敵軍等級或數量。</div>
      ${simTable ? `<table><thead><tr><th>難易度</th>${C().chapters.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody>${simTable}</tbody></table>` : ''}</div>
    <div class="box"><h3>試玩與匯出</h3><div class="row">
      <button class="primary" data-action="playtest" ${errs.length ? 'disabled' : ''}>▶ 在戰棋試玩頁開啟</button>
      <button data-action="export-html" ${errs.length || exporting ? 'disabled' : ''}>${exporting ? '匯出中…' : '匯出單檔遊戲 HTML'}</button>
      <button data-action="export" ${errs.length ? 'disabled' : ''}>匯出作品 JSON</button>
      <button data-action="export-story" title="人物、章節、戰況簡報、對話與分支，給 Novel Studio 等寫作工具接著寫">匯出故事劇本（bf-story）</button>
      <button data-action="mark-done">標記完成</button></div>
      <div class="muted" style="font-size:12px;margin-top:6px">試玩頁的進度與內建示範分開保存。單檔 HTML 可以直接雙擊開啟、傳給別人玩，不需要伺服器；存檔留在玩家自己的瀏覽器。</div></div>`;
}

// ---------------- right ----------------

function renderPreview(issues: Issue[]) {
  if (!project.content) {
    $('#map').innerHTML = '<div class="empty">章節流程會在建立骨架後出現在這裡。</div>';
    $('#issues').innerHTML = '';
    return;
  }
  const view = pending?.project.content ?? C();
  const flow = view.chapters
    .map((c, i) => {
      const joins = (c.rewards.joins ?? []).map((j) => view.officers[j.officerId]?.name ?? j.officerId);
      return `<li data-select-chapter="${i}" class="${i === chapterIdx ? 'on' : ''}"><b>${esc(c.title)}</b><div class="m">敵 ${c.enemies.length}${(c.reinforcements ?? []).length ? `＋援軍 ${(c.reinforcements ?? []).reduce((a, r) => a + r.units.length, 0)}` : ''}・出擊 ${c.deployCap}・${c.maxDays} 回合${joins.length ? `・戰後加入 ${esc(joins.join('、'))}` : ''}</div></li>`;
    })
    .join('');
  let hexInfo = '';
  if (step === 'map' && hoverHex) {
    const c = ch();
    const o = offsetOf(hoverHex);
    const t = c.map.tiles[tileIndex(c, o.col, o.row)];
    const occ = occupantAt(c, hoverHex);
    hexInfo = `<div class="box" style="font-size:13px">格 ${o.col},${o.row}：${esc(TERRAIN_LIST.find((x) => x[0] === t)?.[1] ?? t)}${occ ? `；${occ.kind === 'start' ? `起點 ${occ.index + 1}` : `${esc(offName(occ.enemy.officerId))} Lv${occ.enemy.level}`}` : ''}</div>`;
  }
  $('#map').innerHTML = `${hexInfo}<h4>${pending ? '提案預覽：' : ''}章節流程（點一下切換目前章節）</h4><ul class="flow">${flow}</ul>`;
  const here = issues.filter((i) => i.step === step && (i.chapter === undefined || step === 'check' || i.chapter === chapterIdx));
  const other = issues.length - here.length;
  $('#issues').innerHTML = `<h4>這一步的問題</h4>${here.length ? `<ul>${here.map((i) => `<li class="${i.level === 'error' ? 'err' : 'warn'}"><span>${i.level === 'error' ? '✖' : '⚠'}</span><span>${esc(i.text)}</span></li>`).join('')}</ul>` : '<div class="ok" style="font-size:13px">沒有問題</div>'}${other ? `<div class="muted" style="font-size:12px;margin-top:8px">其他地方還有 ${other} 個，<button class="link" data-step="check">看全部</button></div>` : ''}`;
}

function render() {
  const issues = validateProject(project);
  renderSteps(issuesByStep(issues));
  if (project.content) chapterIdx = Math.min(chapterIdx, C().chapters.length - 1);
  const w = $('#work');
  w.innerHTML =
    step === 'interview' || !project.content ? renderInterview()
    : step === 'roster' ? renderRoster()
    : step === 'chapters' ? renderChapters()
    : step === 'map' ? renderMap()
    : step === 'dialogue' ? renderDialogue()
    : step === 'rules' ? renderRules()
    : step === 'data' ? renderData()
    : step === 'assets' ? `${stepHeader()}<div id="comfy-deck-panel"></div><div id="asset-panel"></div>`
    : renderCheck(issues);
  if (step === 'map' && project.content) drawMap();
  if (step === 'assets' && project.content) mountSrpgAssets();
  renderPreview(issues);
  const metas = store.list();
  const unsaved = !metas.some((m) => m.id === project.id);
  $<HTMLSelectElement>('#project').innerHTML = (unsaved ? opt(project.id, `${project.name}（尚未儲存）`, project.id) : '') + metas.map((m) => opt(m.id, m.name, project.id)).join('');
  const del = $<HTMLButtonElement>('#delete-project');
  del.disabled = unsaved;
  del.title = unsaved ? '這個作品還沒編輯過，沒有存起來，不需要刪除' : `刪除作品「${project.name}」`;
  $<HTMLButtonElement>('#undo').disabled = !history.length;
  $('#ai-status').innerHTML = llm ? `<span class="ok">● AI：${esc(llmName)}</span>` : '<span class="muted">● AI 未連線</span>';
  w.querySelector<HTMLInputElement>('form[data-form="answer"] input')?.focus();
}

function goStep(id: StepId) {
  if (id !== 'interview' && !project.content) return;
  step = id;
  pending = null;
  aiError = '';
  if (id !== 'interview' && !project.visited.includes(id)) {
    project.visited.push(id);
    store.save(project);
  }
  render();
  $('#work').scrollTop = 0;
}

// ---------------- map clicks ----------------

function mapHex(e: MouseEvent): HexTuple | null {
  const canvas = e.target as HTMLCanvasElement;
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) * canvas.width) / r.width - origin.x;
  const y = ((e.clientY - r.top) * canvas.height) / r.height - origin.y;
  const h = pixelToHex(x, y, SIZE);
  const t = toTuple(h);
  const o = offsetOf(t);
  const c = ch();
  return o.col >= 0 && o.row >= 0 && o.col < c.map.cols && o.row < c.map.rows ? t : null;
}

/** Paint terrain straight into the project while dragging; one undo step per stroke. */
let strokeStart: SrpgProject | null = null;
function paint(t: HexTuple) {
  const terr = tool.slice(8);
  const c = project.content!.chapters[chapterIdx];
  const o = offsetOf(t);
  const i = tileIndex(c, o.col, o.row);
  if (c.map.tiles[i] === terr) return;
  c.map.tiles[i] = terr;
  drawMap();
}

function applyTool(t: HexTuple) {
  const c = ch();
  const occ = occupantAt(c, t);
  if (tool === 'select') {
    if (occ?.kind === 'enemy') selEnemy = occ.enemy.id;
    return render();
  }
  if (tool === 'erase') return editCh((x, p) => (p.content!.chapters[chapterIdx] = clearHex(x, t)));
  if (tool === 'start') return editCh((x, p) => (p.content!.chapters[chapterIdx] = placeStart(x, t)));
  if (tool === 'enemy') {
    if (!C().officers[enemyTmpl.officerId]) return toast('先選一名人物');
    return edit((p) => {
      const next = placeEnemy(ch(), t, { ...enemyTmpl, guardPos: enemyTmpl.behaviour === 'guard' ? t : undefined }, allEnemyIds());
      p.content!.chapters[chapterIdx] = next;
      selEnemy = next.enemies[next.enemies.length - 1].id;
    });
  }
  if (tool === 'village')
    return editCh((x) => {
      const o = offsetOf(t);
      x.map.tiles[tileIndex(x, o.col, o.row)] = 'village';
      x.villages = (x.villages ?? []).filter((v) => !(v.hex[0] === t[0] && v.hex[1] === t[1]));
      x.villages.push({ hex: t, gold: 200, text: '村民送來軍資。' });
    }, '已放置村莊，在下方設定獎勵');
  if (tool === 'event')
    return editCh((x) => {
      x.events ??= [];
      x.events.push({ id: uniqueId('ev', x.events.map((e) => e.id)), on: { kind: 'enter', hex: t, radius: 1 }, lines: [{ speaker: '', text: '' }] });
    }, '已放置事件區域，在下方「戰場事件」設定內容');
  if (tool === 'gate')
    return editCh((x) => {
      const o = offsetOf(t);
      x.map.tiles[tileIndex(x, o.col, o.row)] = 'gate';
      x.gates = (x.gates ?? []).filter((gt) => !(gt.pos[0] === t[0] && gt.pos[1] === t[1]));
      x.gates.push({ pos: t, hp: 1500 });
    });
}

// ---------------- actions ----------------

function answerCurrent(raw: string) {
  const q = nextQuestion(project);
  if (!q) return;
  let v: unknown = raw;
  if (q.kind === 'number') {
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n)) return toast('請輸入數字');
    v = Math.max(q.min ?? n, Math.min(q.max ?? n, n));
  }
  let next = answer(project, q.id, v);
  next.chat.push({ who: 'ai', text: q.text, at: now() }, { who: 'user', text: String(v), at: now() });
  if (!nextQuestion(next) && (next.answers.base === 'blank' || next.answers.base === 'demo')) {
    next = buildSkeleton(next);
    toast('骨架已建立');
  }
  commit(next);
}

let busySince = 0;
const busyClock = () => (busySince ? Math.round((Date.now() - busySince) / 1000) : 0);
setInterval(() => {
  if (!busySince) return;
  for (const el of document.querySelectorAll('.busy-clock')) el.textContent = String(busyClock());
}, 1000);

async function runAi(request: string, source?: string) {
  if (!llm || (!request.trim() && !source?.trim())) return;
  busy = 'AI';
  busySince = Date.now();
  aiError = '';
  pending = null;
  render();
  try {
    const r = source?.trim()
      ? await aiFromSource(project, source, request, llm)
      : step === 'chapters'
        ? await aiOutline(project, request, llm) : step === 'dialogue' ? await aiDialogue(project, chapterIdx, request, llm) : await aiEnemies(project, chapterIdx, request, llm);
    if (r.ok) pending = { ...r.value!, request: request || (source?.trim() ? '從原文產生章節' : request) };
    else aiError = `AI 的提案沒通過檢查（試了 ${r.rounds} 次）：${r.errors.slice(0, 3).join('；')}`;
  } catch (err) {
    aiError = err instanceof Error ? err.message : String(err);
  } finally {
    busy = '';
    busySince = 0;
    render();
  }
}

let exporting = false;

/** The work as a game file: default portraits and music filled in as files to embed. */
function srpgExportBundle() {
  const b = exportBundle(project);
  const c = structuredClone(b.content!);
  const a = withExportAssets(c.officers, c.bgm, ['menu', 'prep', 'battle', 'boss', 'victory', 'defeat']);
  c.officers = a.officers as typeof c.officers;
  c.bgm = a.bgm;
  return resolveAssetValues({ ...b, content: c });
}

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function onClick(ev: MouseEvent) {
  const t = (ev.target as HTMLElement).closest<HTMLElement>(
    '[data-step],[data-answer],[data-action],[data-example],[data-select-officer],[data-select-chapter],[data-select-enemy],[data-move],[data-tool],[data-unjoin],[data-line-add],[data-line-del],[data-line-move],[data-talk-del],[data-goto],[data-bond-del],[data-ev-del],[data-wf-del],[data-br-del],[data-datatab],[data-datasel],[data-pc-del],[data-plan-move],[data-plan-chdel]',
  );
  if (!t) return;
  const d = t.dataset;
  if (d.step) return goStep(d.step as StepId);
  if (d.goto) {
    const [s, c] = d.goto.split(':');
    if (c) chapterIdx = Number(c);
    return goStep(s as StepId);
  }
  if (d.answer !== undefined) return answerCurrent(d.answer);
  if (project.answers.plan && !project.content && planClick(d)) return;
  if (d.example) {
    const input = document.querySelector<HTMLInputElement>('form[data-form="ai"] input');
    if (input) (input.value = d.example), input.focus();
    return;
  }
  if (d.selectOfficer) return (selOfficer = d.selectOfficer), render();
  if (d.selectChapter) return (chapterIdx = Number(d.selectChapter)), (selEnemy = ''), render();
  if (d.selectEnemy) return (selEnemy = d.selectEnemy), render();
  if (d.tool) return (tool = d.tool), render();
  if (d.move) {
    const [i, dir] = d.move.split(':').map(Number);
    return edit((p) => {
      const cs = p.content!.chapters;
      [cs[i], cs[i + dir]] = [cs[i + dir], cs[i]];
      chapterIdx = i + dir;
    });
  }
  if (d.unjoin) return editCh((c) => c.rewards.joins!.splice(Number(d.unjoin), 1));
  if (d.lineAdd) return editCh((c) => linesRef(c, d.lineAdd!).push({ speaker: '', text: '' }));
  if (d.lineDel) {
    const [k, i] = d.lineDel.split(':');
    return editCh((c) => linesRef(c, k).splice(Number(i), 1));
  }
  if (d.lineMove) {
    const [k, i, dir] = d.lineMove.split(':');
    return editCh((c) => {
      const ls = linesRef(c, k);
      const a = Number(i);
      const b = a + Number(dir);
      [ls[a], ls[b]] = [ls[b], ls[a]];
    });
  }
  if (d.talkDel) return editCh((c) => c.talks!.splice(Number(d.talkDel), 1));
  if (d.evDel) return editCh((c) => c.events!.splice(Number(d.evDel), 1));
  if (d.datatab) {
    dataTab = d.datatab as DataTab;
    dataSel = '';
    return render();
  }
  if (d.datasel) {
    dataSel = d.datasel;
    return render();
  }
  if (d.wfDel) return editCh((c) => c.winFlags!.splice(Number(d.wfDel), 1));
  if (d.brDel) return editCh((c) => c.next!.splice(Number(d.brDel), 1));
  if (d.bondDel) return edit((p) => p.content!.bonds!.splice(Number(d.bondDel), 1));
  switch (d.action) {
    case 'build':
      return commit(buildSkeleton(project), '骨架已建立');
    case 'plan-cancel':
      planToken++;
      busy = '';
      return render(), toast('已取消（AI 那邊可能還會跑完，結果會丟掉）');
    case 'plan-ai':
      return void runPlanAi(document.querySelector<HTMLInputElement>('#plan-req')?.value.trim() ?? '');
    case 'plan-blank':
      planWarnings = [];
      return edit((p) => (p.answers.plan = blankPlan()), '已建立空白大綱');
    case 'plan-build': {
      const plan = project.answers.plan!;
      const r = parseStoryText(JSON.stringify(plan));
      const errs = r.issues.filter((i) => i.level === 'error');
      if (!r.story || errs.length) return toast(`大綱還有問題：${errs.map((i) => i.text).slice(0, 2).join('；')}`);
      planWarnings = [];
      const next = projectFromStory(project, r.story, { deployCap: project.answers.deployCap });
      delete next.answers.plan;
      step = 'chapters';
      if (!next.visited.includes('chapters')) next.visited.push('chapters');
      return commit(next, `已依大綱建立：${storySummary(r.story)}`);
    }
    case 'plan-export':
      return download(`${project.name.replace(/[\\/:*?"<>|]/g, '_')}.bf-story.json`, JSON.stringify(project.answers.plan, null, 2));
    case 'plan-drop':
      if (!confirm('捨棄這份大綱？（可以用「復原」找回）')) return;
      planWarnings = [];
      return edit((p) => delete p.answers.plan);
    case 'plan-addchar':
      return editPlan((s) => {
        const id = uniqueId('char', s.characters.map((c) => c.id));
        s.characters.push({ id, name: '新人物', side: 'enemy', role: 'boss' });
      });
    case 'plan-addch':
      return editPlan((s) => {
        const id = uniqueId('ch', s.chapters.map((c) => c.id));
        s.chapters.push({ id, title: `第${s.chapters.length + 1}章`, summary: '', battle: { objective: 'defeat', terrain: ['plain'] } });
      });
    case 'story-file':
      return void document.querySelector<HTMLInputElement>('#story-file')?.click();
    case 'story-read':
      return readStory(document.querySelector<HTMLTextAreaElement>('#story-text')?.value ?? '');
    case 'export-story':
      return download(`${project.name.replace(/[\\/:*?"<>|]/g, '_')}.bf-story.json`, JSON.stringify(contentToStory(project), null, 2));
    case 'brief-rebuild': {
      const b = C().story?.briefs?.[ch().id];
      if (!b) return;
      briefVariant++;
      selEnemy = '';
      return commit(rebuildFromBrief(project, chapterIdx, b, briefVariant), '已依簡報重排戰場');
    }
    case 'cs-connect':
      csNote = '連線中…';
      render();
      void fetchCsKbs(endpoints.csUrl).then((r) => {
        csKbs = r.online ? r.kbs : [];
        csNote = r.online ? `已連線，${r.kbs.length} 個知識庫` : `CS 沒有回應${r.error ? `：${r.error}` : ''}`;
        render();
      });
      return;
    case 'cs-load': {
      csKb = document.querySelector<HTMLSelectElement>('#cs-kb')?.value ?? '';
      const q = document.querySelector<HTMLInputElement>('#cs-query')?.value.trim() ?? '';
      const kbName = csKbs?.find((k) => k.id === csKb)?.name ?? '全部知識庫';
      csNote = '讀取中…';
      render();
      void fetchCsContext(endpoints.csUrl, q || project.answers.premise || project.answers.setting || project.name, csKb).then((r) => {
        if (!r.ok || !r.context.trim()) {
          csNote = `沒有讀到內容${r.error ? `：${r.error}` : ''}`;
          return render();
        }
        addReference(r.context, `CS 知識庫・${kbName}${q ? `：${q}` : ''}`);
      });
      return;
    }
    case 'ref-file':
      return void document.querySelector<HTMLInputElement>('#ref-file')?.click();
    case 'reinterview':
      if (!confirm('重新問答會清掉目前的作品內容（可以用「復原」找回）。確定？')) return;
      return edit((p) => {
        p.answers = {};
        p.content = null;
        p.visited = [];
      });
    case 'accept':
      if (!pending) return;
      chapterIdx = Math.min(chapterIdx, pending.project.content!.chapters.length - 1);
      return commit(pending.project, '已套用 AI 提案'), (pending = null);
    case 'discard':
      pending = null;
      return render();
    case 'add-officer':
      return edit((p) => {
        const id = uniqueId('officer_', Object.keys(p.content!.officers));
        p.content!.officers[id] = { id, name: '新人物', stats: { lead: 60, war: 60, int: 60, pol: 50, cha: 50 } };
        selOfficer = id;
      });
    case 'add-demo-officer': {
      const id = $<HTMLSelectElement>('#demo-officer').value;
      return edit((p) => {
        p.content!.officers[id] = structuredClone(DEMO_PACK.officers[id]);
        selOfficer = id;
      });
    }
    case 'del-officer': {
      const used = C().startRoster.some((r) => r.officerId === selOfficer) || C().chapters.some((c) => c.enemies.some((e) => e.officerId === selOfficer) || (c.rewards.joins ?? []).some((j) => j.officerId === selOfficer));
      if (used) return toast('這個人物還在名單或章節裡，先移除再刪');
      return edit((p) => {
        delete p.content!.officers[selOfficer];
        selOfficer = '';
      });
    }
    case 'start':
      return edit((p) => p.content!.startRoster.push({ officerId: selOfficer, classId: 'militia', level: 3 }));
    case 'unstart':
      if (C().lords.includes(selOfficer)) return toast('主角不能移出起始名單');
      return edit((p) => (p.content!.startRoster = p.content!.startRoster.filter((r) => r.officerId !== selOfficer)));
    case 'lord':
      return edit((p) => {
        p.content!.lords.push(selOfficer);
        for (const c of p.content!.chapters) if (!c.forced.includes(selOfficer)) c.forced.push(selOfficer);
      });
    case 'unlord':
      if (C().lords.length <= 1) return toast('至少要有一名主角');
      return edit((p) => (p.content!.lords = p.content!.lords.filter((x) => x !== selOfficer)));
    case 'add-chapter':
      return edit((p) => {
        const cs = p.content!.chapters;
        ensureGenerics(p.content!);
        cs.push(blankChapter(cs.length, project.answers.deployCap ?? 4, p.content!.lords, uniqueId('ch', cs.map((c) => c.id))));
        chapterIdx = cs.length - 1;
      }, '已新增章節（範本地圖）');
    case 'dup-chapter':
      return edit((p) => {
        const cs = p.content!.chapters;
        const copy = structuredClone(cs[chapterIdx]);
        copy.id = uniqueId(`${copy.id}_`, cs.map((c) => c.id));
        copy.title = `${copy.title}（副本）`;
        const taken = new Set(allEnemyIds());
        const rename = (e: EnemySpec) => {
          const old = e.id;
          e.id = uniqueId(`${copy.id}_${e.officerId}_`, taken);
          taken.add(e.id);
          return [old, e.id] as const;
        };
        const map = new Map([...copy.enemies.map(rename), ...(copy.reinforcements ?? []).flatMap((r) => r.units.map(rename))]);
        if (copy.objective.kind === 'defeat') copy.objective.units = copy.objective.units.map((id) => map.get(id) ?? id);
        if (copy.objective.kind === 'survive') copy.objective.orDefeat = copy.objective.orDefeat?.map((id) => map.get(id) ?? id);
        copy.rewards.joins = [];
        cs.splice(chapterIdx + 1, 0, copy);
        chapterIdx += 1;
      }, '已複製章節');
    case 'del-chapter':
      if (!confirm(`刪除「${ch().title}」？`)) return;
      return edit((p) => {
        p.content!.chapters.splice(chapterIdx, 1);
        chapterIdx = Math.max(0, chapterIdx - 1);
      });
    case 'add-join': {
      const id = $<HTMLSelectElement>('#join-pick').value;
      return editCh((c) => (c.rewards.joins ??= []).push({ officerId: id, classId: 'militia', level: Math.max(1, 2 + chapterIdx * 2) }));
    }
    case 'data-copy': {
      const src = MERGED_OF[dataTab]()[dataSel];
      if (!src) return;
      const id = uniqueId(`${dataSel.replace(/\d+$/, '')}_`, Object.keys(MERGED_OF[dataTab]()));
      return edit((p) => {
        const bag = ((p.content! as unknown as Record<string, Record<string, unknown>>)[dataTab] ??= {});
        bag[id] = { ...structuredClone(src), id, name: `${src.name}（新）` };
        dataSel = id;
      }, '已複製，改名稱與數值吧');
    }
    case 'data-reset':
      return edit((p) => {
        delete (p.content! as unknown as Record<string, Record<string, unknown> | undefined>)[dataTab]?.[dataSel];
      }, '已還原內建數值');
    case 'data-del':
      if (!confirm('刪除這個項目？')) return;
      return edit((p) => {
        delete (p.content! as unknown as Record<string, Record<string, unknown> | undefined>)[dataTab]?.[dataSel];
        dataSel = '';
      });
    case 'add-event':
      return editCh((c) => {
        c.events ??= [];
        c.events.push({ id: uniqueId('ev', c.events.map((e) => e.id)), on: { kind: 'turn', turn: 2 }, lines: [{ speaker: '', text: '' }] });
      });
    case 'add-winflag':
      return editCh((c) => (c.winFlags ??= []).push({ flag: `flag_${(c.winFlags?.length ?? 0) + 1}`, withinTurns: undefined }));
    case 'add-branch':
      return editCh((c) => (c.next ??= []).push({ chapter: C().chapters[Math.min(chapterIdx + 1, C().chapters.length - 1)].id }));
    case 'resize':
      return edit((p) => {
        p.content!.chapters[chapterIdx] = resizeMap(ch(), Number($<HTMLInputElement>('#map-cols').value), Number($<HTMLInputElement>('#map-rows').value));
      });
    case 'del-enemy':
      return editCh((c) => {
        c.enemies = c.enemies.filter((e) => e.id !== selEnemy);
        for (const r of c.reinforcements ?? []) r.units = r.units.filter((e) => e.id !== selEnemy);
        c.reinforcements = (c.reinforcements ?? []).filter((r) => r.units.length);
        if (c.objective.kind === 'defeat') c.objective.units = c.objective.units.filter((id) => id !== selEnemy);
        if (c.objective.kind === 'survive') c.objective.orDefeat = c.objective.orDefeat?.filter((id) => id !== selEnemy);
        selEnemy = '';
      });
    case 'add-bond': {
      const a = $<HTMLSelectElement>('#bond-a').value;
      const b = $<HTMLSelectElement>('#bond-b').value;
      if (a === b) return toast('羈絆要選兩個不同的人');
      if ((C().bonds ?? []).some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))) return toast('這兩人已經有羈絆');
      return edit((p) => (p.content!.bonds ??= []).push({ a, b }));
    }
    case 'add-talk':
      return editCh((c) => (c.talks ??= []).push({ turn: 2, lines: [{ speaker: '', text: '' }] }));
    case 'sim':
      busy = 'sim';
      render();
      setTimeout(() => {
        const pack = toPack(project);
        for (const d of Object.keys(DIFFICULTIES) as Difficulty[]) sims[d] = balanceCheck(pack, d, 5);
        busy = '';
        render();
      }, 30);
      return;
    case 'playtest':
      void openPlaytest(JSON.stringify(exportBundle(project)));
      return;
    case 'export-html':
      exporting = true;
      render();
      void exportGameHtml('srpg', srpgExportBundle(), project.name).then((err) => {
        exporting = false;
        render();
        if (err) alert(err);
      });
      return;
    case 'export':
      return download(`${project.name.replace(/[\\/:*?"<>|]/g, '_')}.json`, JSON.stringify(exportBundle(project), null, 2));
    case 'mark-done':
      return edit((p) => {
        if (!p.visited.includes('check')) p.visited.push('check');
      }, '已標記完成');
  }
}

function linesRef(c: ChapterSpec, key: string): Line[] {
  if (key === 'before') return c.before;
  if (key === 'after') return c.after;
  if (key.startsWith('talk')) return c.talks![Number(key.slice(4))].lines;
  const r = c.reinforcements![Number(key.slice(5))];
  return (r.lines ??= []);
}

function onChange(ev: Event) {
  const el = ev.target as HTMLInputElement | HTMLSelectElement;
  const d = el.dataset;
  const num = () => Math.round(Number(el.value));
  if (el.id === 'chapter-pick') return (chapterIdx = Number(el.value)), (selEnemy = ''), render();
  if (el.id === 'ref-file' || el.id === 'story-file') {
    const f = (el as HTMLInputElement).files?.[0];
    (el as HTMLInputElement).value = '';
    if (!f) return;
    if (el.id === 'story-file') return void f.text().then(readStory);
    return void f.text().then((t) => addReference(t.slice(0, SOURCE_LIMIT * 2), `本機檔案・${f.name}`));
  }
  if (el.id === 'plan-source') {
    project = { ...project, answers: { ...project.answers, source: el.value } };
    return store.save(project);
  }
  if (project.answers.plan && !project.content && planChange(el)) return;
  if (d.tmpl) {
    (enemyTmpl as unknown as Record<string, unknown>)[d.tmpl] = d.tmpl === 'level' ? Math.max(1, num()) : el.value;
    return;
  }
  if (d.o || d.stat)
    return edit((p) => {
      const o = p.content!.officers[selOfficer];
      if (d.stat) o.stats[d.stat as 'lead'] = Math.max(1, Math.min(100, num()));
      else if (d.o === 'portrait') o.portraitAssetId = el.value === '__url' ? './assets/' : el.value || undefined;
      else if (d.o === 'url:portrait') o.portraitAssetId = el.value.trim() || undefined;
      else o.name = el.value || o.name;
    });
  if (d.start || d.startTreasure)
    return edit((p) => {
      const r = p.content!.startRoster.find((x) => x.officerId === selOfficer)!;
      if (d.startTreasure) {
        r.treasures ??= {};
        if (el.value) r.treasures[d.startTreasure as TreasureSlot] = el.value;
        else delete r.treasures[d.startTreasure as TreasureSlot];
      } else if (d.start === 'level') r.level = Math.max(1, Math.min(50, num()));
      else if (d.start === 'deathQuote') r.deathQuote = el.value || undefined;
      else r.classId = el.value;
    });
  if (d.ch)
    return editCh((c) => {
      switch (d.ch) {
        case 'title':
        case 'summary':
        case 'objectiveText':
          c[d.ch] = el.value;
          break;
        case 'maxDays':
          c.maxDays = Math.max(3, Math.min(60, num()));
          break;
        case 'deployCap':
          c.deployCap = Math.max(1, Math.min(12, num()));
          break;
        case 'ironman':
          c.ironman = (el as HTMLInputElement).checked || undefined;
          break;
        case 'gold':
          c.rewards.gold = Math.max(0, num());
          break;
        case 'objective': {
          const k = el.value;
          const keep = c.objective.kind === 'defeat' ? c.objective.units : c.objective.kind === 'survive' ? (c.objective.orDefeat ?? []) : [];
          c.objective =
            k === 'defeat' ? { kind: 'defeat', units: keep.length ? keep : c.enemies.slice(0, 1).map((e) => e.id) }
            : k === 'survive' ? { kind: 'survive', orDefeat: keep }
            : k === 'reach' ? { kind: 'reach', hex: c.enemies[0]?.pos ?? c.starts[0] }
            : { kind: 'rout' };
          break;
        }
        case 'reach': {
          const [col, row] = el.value.split(/[,，\s]+/).map(Number);
          if (Number.isFinite(col) && Number.isFinite(row)) c.objective = { kind: 'reach', hex: toTuple(fromOffset(col, row)) };
          break;
        }
      }
    });
  if (d.chmod)
    return editCh((c) => {
      const k = d.chmod as keyof typeof MODULE_INFO;
      if (el.value === '') {
        if (c.modules) delete c.modules[k];
        if (c.modules && !Object.keys(c.modules).length) delete c.modules;
      } else (c.modules ??= {})[k] = el.value === 'true';
    });
  if (d.objUnit)
    return editCh((c) => {
      const on = (el as HTMLInputElement).checked;
      const upd = (list: string[]) => (on ? [...new Set([...list, d.objUnit!])] : list.filter((x) => x !== d.objUnit));
      if (c.objective.kind === 'defeat') c.objective.units = upd(c.objective.units);
      else if (c.objective.kind === 'survive') c.objective.orDefeat = upd(c.objective.orDefeat ?? []);
    });
  if (d.forced) return editCh((c) => (c.forced = (el as HTMLInputElement).checked ? [...c.forced, d.forced!] : c.forced.filter((x) => x !== d.forced)));
  if (d.reward)
    return editCh((c) => {
      const list = c.rewards.treasures ?? [];
      c.rewards.treasures = (el as HTMLInputElement).checked ? [...list, d.reward!] : list.filter((x) => x !== d.reward);
    });
  if (d.shop)
    return editCh((c) => {
      const list = c.shop ?? [];
      c.shop = (el as HTMLInputElement).checked ? [...list, d.shop!] : list.filter((x) => x !== d.shop);
    });
  if (d.join) {
    const [i, k] = d.join.split(':');
    return editCh((c) => {
      const j = c.rewards.joins![Number(i)];
      if (k === 'level') j.level = Math.max(1, Math.min(50, num()));
      else j.classId = el.value;
    });
  }
  if (d.enemy || d.enemyTreasure)
    return editCh((c) => {
      const f = findEnemy(c, selEnemy);
      if (!f) return;
      const e = f.e;
      if (d.enemyTreasure) {
        e.treasures ??= {};
        if (el.value) e.treasures[d.enemyTreasure as TreasureSlot] = el.value;
        else delete e.treasures[d.enemyTreasure as TreasureSlot];
        return;
      }
      switch (d.enemy) {
        case 'officerId':
        case 'classId':
          e[d.enemy] = el.value;
          break;
        case 'level':
          e.level = Math.max(1, Math.min(50, num()));
          break;
        case 'behaviour':
          e.behaviour = el.value as EnemySpec['behaviour'];
          e.guardPos = e.behaviour === 'guard' ? e.pos : undefined;
          break;
        case 'drop':
          e.drop = el.value || undefined;
          break;
        case 'turn': {
          const turn = Math.max(0, num());
          c.enemies = c.enemies.filter((x) => x.id !== e.id);
          for (const r of c.reinforcements ?? []) r.units = r.units.filter((x) => x.id !== e.id);
          if (turn <= 1) c.enemies.push(e);
          else {
            c.reinforcements ??= [];
            let r = c.reinforcements.find((x) => x.turn === turn);
            if (!r) c.reinforcements.push((r = { turn, units: [] }));
            r.units.push(e);
          }
          c.reinforcements = (c.reinforcements ?? []).filter((r) => r.units.length).sort((a, b) => a.turn - b.turn);
          break;
        }
      }
    });
  if (d.village) {
    const [i, k] = d.village.split(':');
    return editCh((c) => {
      const v = c.villages![Number(i)];
      if (k === 'treasure') v.treasure = el.value || undefined;
      else if (k === 'gold') v.gold = Math.max(0, num()) || undefined;
      else v.text = el.value;
    });
  }
  if (d.gate) return editCh((c) => (c.gates![Number(d.gate)].hp = Math.max(1, num())));
  if (d.dv) return editData(d.dv, el.value);
  if (d.bgm)
    return edit((p) => {
      const c = p.content!;
      c.bgm = { ...c.bgm, [d.bgm!]: el.value };
      if (!el.value) delete c.bgm[d.bgm!];
    });
  if (d.chbgm !== undefined) return editCh((c) => (c.bgm = el.value || undefined));
  if (d.ev) {
    const [i, k] = d.ev.split(':');
    return editCh((c) => {
      const ev = c.events![Number(i)];
      const units = [...c.enemies, ...(c.allies ?? []), ...(c.reinforcements ?? []).flatMap((r) => r.units)];
      if (k === 'kind') {
        const hex = ev.on.kind === 'enter' ? ev.on.hex : c.starts[0] ?? [0, 0];
        ev.on = el.value === 'turn' ? { kind: 'turn', turn: 2 } : el.value === 'defeated' ? { kind: 'defeated', unit: units[0]?.id ?? '' } : { kind: 'enter', hex, radius: 1 };
      } else if (k === 'turn' && ev.on.kind === 'turn') ev.on.turn = Math.max(1, num());
      else if (k === 'unit' && ev.on.kind === 'defeated') ev.on.unit = el.value;
      else if (k === 'radius' && ev.on.kind === 'enter') ev.on.radius = Math.max(0, num());
      else if (k === 'speaker' || k === 'text') {
        const line = (ev.lines ??= [{ speaker: '', text: '' }])[0] ?? (ev.lines[0] = { speaker: '', text: '' });
        line[k] = el.value;
      } else if (k === 'weather') ev.weather = (el.value || undefined) as typeof ev.weather;
      else if (k === 'setFlag' || k === 'ifFlag') ev[k] = el.value.trim() || undefined;
    });
  }
  if (d.wf) {
    const [i, k] = d.wf.split(':');
    return editCh((c) => {
      const w = c.winFlags![Number(i)];
      if (k === 'flag') w.flag = el.value.trim();
      else if (k === 'withinTurns') w.withinTurns = num() > 0 ? num() : undefined;
      else w.survives = el.value || undefined;
    });
  }
  if (d.br) {
    const [i, k] = d.br.split(':');
    return editCh((c) => {
      const br = c.next![Number(i)];
      if (k === 'chapter') br.chapter = el.value;
      else (br as unknown as Record<string, string | undefined>)[k] = el.value.trim() || undefined;
    });
  }
  if (d.ending !== undefined) return editCh((c) => (c.ending = (el as HTMLInputElement).checked || undefined));
  if (d.line) {
    const [k, i, field] = d.line.split(':');
    return editCh((c) => {
      (linesRef(c, k)[Number(i)] as unknown as Record<string, string>)[field] = el.value;
    });
  }
  if (d.spirit)
    return edit((p) => {
      const [id, sp] = d.spirit!.split(':');
      const c = p.content!;
      const line = CLS()[c.startRoster.find((r) => r.officerId === id)?.classId ?? c.chapters.flatMap((x) => x.rewards.joins ?? []).find((j) => j.officerId === id)?.classId ?? '']?.line ?? '';
      const cur = c.spirits?.[id] ?? DEFAULT_LINE_SPIRITS[line] ?? [];
      (c.spirits ??= {})[id] = (el as HTMLInputElement).checked ? [...new Set([...cur, sp])] : cur.filter((x) => x !== sp);
    });
  if (d.rule || d.exp || d.field || d.mod || d.startgold !== undefined || d.fav || d.bondName !== undefined)
    return edit((p) => {
      const c = p.content!;
      const r = (c.rules ??= {});
      const v = Number(el.value);
      if (d.startgold !== undefined) c.startGold = Math.max(0, Math.round(v));
      else if (d.rule) (r as Record<string, number>)[d.rule] = d.rule === 'sellRate' ? Math.max(0, v) : Math.max(1, Math.round(v));
      else if (d.exp) (r.exp ??= {})[d.exp as 'attack'] = Math.max(0, Math.round(v));
      else if (d.field) (r.field ??= {})[d.field as 'k'] = Math.max(0, v);
      else if (d.mod) {
        const [k, key] = d.mod.split(':') as [keyof typeof DEFAULT_MODULES, string];
        const mods = (r.modules ??= {});
        const cur = { ...DEFAULT_MODULES[k], ...(mods[k] ?? {}) } as Record<string, number | boolean>;
        cur[key] = key === 'on' ? (el as HTMLInputElement).checked : v;
        (mods as Record<string, unknown>)[k] = cur;
      } else if (d.fav) {
        const [id, t] = d.fav.split(':');
        const fav = (c.favored ??= {});
        const list = fav[id] ?? [];
        fav[id] = (el as HTMLInputElement).checked ? [...new Set([...list, t])] : list.filter((x) => x !== t);
        if (!fav[id].length) delete fav[id];
      } else if (d.bondName !== undefined) c.bonds![Number(d.bondName)].name = el.value || undefined;
    });
  if (d.talkTurn) return editCh((c) => (c.talks![Number(d.talkTurn)].turn = Math.max(1, num())));
  if (el.id === 'project') {
    const p = store.load(el.value);
    if (p) openProject(p);
  }
}

function onSubmit(ev: SubmitEvent) {
  ev.preventDefault();
  const form = ev.target as HTMLFormElement;
  if (form.dataset.form === 'answer') answerCurrent((form.elements.namedItem('v') as HTMLInputElement).value.trim());
  else if (form.dataset.form === 'plan-ai') void runPlanAi((form.elements.namedItem('req') as HTMLInputElement).value.trim());
  else if (form.dataset.form === 'source') {
    sourceText = (form.elements.namedItem('src') as HTMLTextAreaElement).value;
    void runAi((form.elements.namedItem('req') as HTMLInputElement).value, sourceText);
  } else void runAi((form.elements.namedItem('req') as HTMLInputElement).value);
}

function openProject(p: SrpgProject) {
  project = p;
  history = [];
  pending = null;
  aiError = '';
  sims = {};
  chapterIdx = 0;
  selOfficer = '';
  selEnemy = '';
  step = p.content ? (p.visited.at(-1) ?? 'roster') : 'interview';
  localStorage.setItem('bf.srpg.lastProject', p.id);
  render();
}

async function importFile(file: File) {
  try {
    const text = await file.text();
    const b = JSON.parse(text) as ReturnType<typeof exportBundle>;
    if ((b as { format?: string }).format === 'bf-story') {
      const r = parseStoryText(text);
      if (!r.story) throw new Error(r.issues.map((i) => i.text).slice(0, 2).join('；'));
      const p = store.create(r.story.title);
      p.answers = { title: r.story.title, base: 'import', plan: r.story };
      planWarnings = r.issues.map((i) => i.text);
      store.save(p);
      openProject(p);
      return toast(`已讀取故事劇本：${storySummary(r.story)}，確認大綱後建立作品`);
    }
    if (b.format !== EXPORT_FORMAT || !b.content) throw new Error('不是戰棋工坊匯出的作品檔');
    const p = store.create(b.name);
    p.content = b.content;
    p.answers = { title: b.name, base: 'blank' };
    store.save(p);
    openProject(p);
    toast('已匯入');
  } catch (err) {
    toast(`匯入失敗：${err instanceof Error ? err.message : String(err)}`);
  }
}

async function detectLlm() {
  try {
    const res = await fetch('./api/llm/providers');
    if (!res.ok) return;
    const data = (await res.json()) as { ok?: boolean; activeId?: string; providers?: Array<{ id: string; name?: string; model?: string }> };
    const active = data.providers?.find((x) => x.id === data.activeId);
    if (!data.ok || !active) return;
    llm = srpgLlm();
    llmName = `${active.name ?? active.id}${active.model ? ` · ${active.model}` : ''}`;
    render();
  } catch {
    /* no server: manual editing only */
  }
}

async function start() {
  store = (await SrpgProjectStore.open()).store;
  // Opened from Battle Forge 工坊: ?project=<id> opens that work, ?new=1&name=… starts a new one.
  const q = new URLSearchParams(location.search);
  const last = q.get('project') ?? localStorage.getItem('bf.srpg.lastProject');
  const list = store.list();
  const p = q.has('new') ? store.create(q.get('name')?.trim() || undefined) : (last && store.load(last)) || (list[0] && store.load(list[0].id)) || store.draft();
  if (q.has('project') || q.has('new')) window.history.replaceState(null, '', location.pathname);
  for (const id of ['#steps', '#work', '#preview']) $(id).addEventListener('click', onClick);
  $('#work').addEventListener('change', onChange);
  $('#work').addEventListener('submit', onSubmit);
  $('#project').addEventListener('change', onChange);
  const work = $('#work');
  work.addEventListener('mousedown', (e) => {
    if ((e.target as HTMLElement).id !== 'editor-map') return;
    const t = mapHex(e);
    if (!t) return;
    if (tool.startsWith('terrain:')) {
      painting = true;
      strokeStart = structuredClone(project);
      paint(t);
    } else applyTool(t);
  });
  work.addEventListener('mousemove', (e) => {
    if ((e.target as HTMLElement).id !== 'editor-map') return;
    const t = mapHex(e);
    hoverHex = t;
    if (painting && t) paint(t);
    else drawMap();
    renderPreview(validateProjectCached());
  });
  window.addEventListener('mouseup', () => {
    if (!painting) return;
    painting = false;
    const before = strokeStart!;
    strokeStart = null;
    const after = project;
    project = before;
    commit(after);
  });
  $('#new-project').addEventListener('click', () => openProject(store.draft()));
  $('#undo').addEventListener('click', undo);
  $('#delete-project').addEventListener('click', () => {
    if (!confirm(`刪除作品「${project.name}」？這無法復原。`)) return;
    store.remove(project.id);
    const rest = store.list();
    openProject((rest[0] && store.load(rest[0].id)) || store.draft());
  });
  $('#import').addEventListener('click', () => $<HTMLInputElement>('#import-file').click());
  $<HTMLInputElement>('#import-file').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) void importFile(f);
    (e.target as HTMLInputElement).value = '';
  });
  document.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      e.preventDefault();
      undo();
    }
  });
  openProject(p);
  void detectLlm();
  if (import.meta.env.DEV)
    (window as unknown as { __srpgStudio: unknown }).__srpgStudio = {
      get project() {
        return project;
      },
      setLlm: (f: LlmCall, name = 'test') => ((llm = f), (llmName = name), render()),
    };
}

/** Hovering the map re-renders the right column often; reuse the last validation while the project is unchanged. */
let cache: { p: SrpgProject; issues: Issue[] } | null = null;
function validateProjectCached() {
  if (!cache || cache.p !== project) cache = { p: project, issues: validateProject(project) };
  return cache.issues;
}

void start();
