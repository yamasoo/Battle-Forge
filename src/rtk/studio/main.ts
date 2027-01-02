import { mountAssetPanel } from '../../shared/assetPanel.ts';
import { BGM_OPTIONS, BGM_SCENE_NAMES, type BgmScene, portraitField, resolveAssetValues, withExportAssets } from '../../shared/assets.ts';
import { exportGameHtml } from '../../shared/exportGame.ts';
/**
 * 群雄劇本工坊: left = steps, middle = the current step (AI helper on top, list,
 * then the selected item's form), right = live map and problem list.
 * Step 1 asks questions to build a skeleton; every later step expands it.
 */
import { type CsKbBrief, fetchCsContext, fetchCsKbs } from '../../studio/integrations.ts';
import { loadServiceEndpoints } from '../../studio/services.ts';
import { DEFAULT_TACTICS, DEFAULT_TERRAINS, DEFAULT_UNIT_TYPES, simulateDuels, simulateMatchup } from '@battle-forge/rtk-rules';
import type { CampaignRules, CampaignScenarioSpec, DuelOdds, MatchupResult } from '@battle-forge/rtk-rules';
import { RTK194 } from '../scenarios/rtk194.ts';
import { type LlmCall, SOURCE_LIMIT, aiExpand, aiSkeleton, describeSummary, serverLlm, type PatchSummary } from './ai.ts';
import {
  type Issue,
  PLAYTEST_KEY,
  type RtkProject,
  STEPS,
  type SimResult,
  type StepId,
  acknowledge,
  addRosterOfficer,
  answer,
  answerSummary,
  buildSkeleton,
  interviewRound,
  issuesByStep,
  newProject,
  nextQuestions,
  now,
  quickSim,
  romanceRosterAvailable,
  setLink,
  toPlaytest,
  uniqueId,
  validateProject,
} from './model.ts';
import { RtkProjectStore } from './store.ts';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const opt = (value: string, label: string, sel: string | null | undefined) => `<option value="${esc(value)}"${value === (sel ?? '') ? ' selected' : ''}>${esc(label)}</option>`;

let store: RtkProjectStore;
let project: RtkProject = newProject('tmp');
let step: StepId = 'interview';
let history: RtkProject[] = [];
/** Which row is open in each list. */
const selected: Partial<Record<StepId, string>> = {};
let officerFilter = '*';
let llm: LlmCall | null = null;
let llmName = '';
let busy = '';
/** 平衡工具 settings and last results (兵種對打, 一騎討). */
const tool = {
  a: { unitType: 'cavalry', lead: 70, war: 70, troops: 3000 },
  b: { unitType: 'foot', lead: 70, war: 70, troops: 3000 },
  duelA: 80,
  duelB: 70,
  matchup: null as MatchupResult | null,
  duel: null as DuelOdds | null,
};
function toolHtml() {
  const types = Object.values(DEFAULT_UNIT_TYPES);
  const side = (k: 'a' | 'b', label: string) => {
    const v = tool[k];
    return `<div class="row"><b>${label}</b>
      <select data-tool="${k}.unitType">${types.map((t) => `<option value="${t.id}" ${t.id === v.unitType ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
      <label>統 <input type="number" min="1" max="120" data-tool="${k}.lead" value="${v.lead}" style="width:56px"></label>
      <label>武 <input type="number" min="1" max="120" data-tool="${k}.war" value="${v.war}" style="width:56px"></label>
      <label>兵 <input type="number" min="100" max="30000" step="100" data-tool="${k}.troops" value="${v.troops}" style="width:76px"></label></div>`;
  };
  const pct = (n: number, d: number) => `${Math.round((n / d) * 100)}%`;
  const m = tool.matchup;
  const d = tool.duel;
  return `<div class="box"><h3>平衡工具</h3>
    <div class="muted" style="font-size:12px;margin-bottom:6px">在空曠平原上讓兩支部隊由電腦對打，看兵種相剋與能力差距的效果；每次用不同種子，結果可重現。</div>
    ${side('a', '甲（先動）')}${side('b', '乙')}
    <div class="row"><button data-action="matchup" ${busy ? 'disabled' : ''}>${busy === 'matchup' ? '模擬中…' : '對打 1000 次'}</button>
    ${m ? `<span>甲勝 <b>${pct(m.winsA, m.runs)}</b>　乙勝 <b>${pct(m.winsB, m.runs)}</b>　30 天未分 ${pct(m.draws, m.runs)}　平均 ${m.avgDays} 天　勝方剩兵 ${Math.round(m.avgWinnerTroops * 100)}%</span>` : ''}</div>
    <div class="row" style="margin-top:8px"><b>一騎討</b>
      <label>挑戰者武力 <input type="number" min="1" max="120" data-tool="duelA" value="${tool.duelA}" style="width:56px"></label>
      <label>對手武力 <input type="number" min="1" max="120" data-tool="duelB" value="${tool.duelB}" style="width:56px"></label>
      <button data-action="duel-odds" ${busy ? 'disabled' : ''}>挑戰 1000 次</button>
      ${d ? `<span>挑戰者勝率 <b>${Math.round(d.winRateA * 100)}%</b>（拒絕 ${d.refused}、平手或撤退 ${d.draws}）</span>` : ''}</div></div>`;
}
let pending: { project: RtkProject; summary: PatchSummary; request: string } | null = null;
let aiError = '';
let sims: SimResult[] = [];

// ---------------- state ----------------

function save() {
  store.save(project);
}

/** Every edit goes through here so it can be undone and is saved at once. */
function commit(next: RtkProject, note?: string) {
  history.push(project);
  if (history.length > 40) history.shift();
  project = { ...next, updatedAt: now() };
  save();
  sims = [];
  if (note) toast(note);
  render();
}

function undo() {
  const prev = history.pop();
  if (!prev) return toast('沒有可以復原的動作');
  project = prev;
  pending = null;
  save();
  render();
  toast('已復原');
}

function edit(fn: (p: RtkProject) => void, note?: string) {
  const next = structuredClone(project);
  fn(next);
  commit(next, note);
}

function say(who: 'ai' | 'user', text: string, p = project) {
  p.chat.push({ who, text, at: now() });
}

let toastTimer = 0;
function toast(text: string) {
  const el = $('#toast');
  el.textContent = text;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.style.display = 'none'), 2200);
}

const sc = () => project.scenario;
const factionName = (id: string | null | undefined) => (id ? (sc()?.factions.find((f) => f.id === id)?.name ?? id) : '在野／空城');
const factionColor = (id: string | null | undefined) => (id ? (sc()?.factions.find((f) => f.id === id)?.color ?? '#888') : '#5a5c63');
const cityName = (id: string) => sc()?.cities.find((c) => c.id === id)?.name ?? id;
const officerName = (id: string) => project.roster[id]?.name ?? id;

// ---------------- left: steps ----------------

function stepDone(id: StepId): boolean {
  if (id === 'interview') return interviewRound(project) === 'done';
  return project.visited.includes(id);
}

function renderSteps(issues: Record<StepId, Issue[]>) {
  const locked = !sc();
  $('#steps').innerHTML = `
    <ol>${STEPS.map((s, i) => {
      const errs = issues[s.id].filter((x) => x.level === 'error').length;
      const warns = issues[s.id].length - errs;
      const dis = locked && s.id !== 'interview';
      return `<li><button data-step="${s.id}" class="${s.id === step ? 'on' : ''} ${stepDone(s.id) ? 'done' : ''}" ${dis ? 'disabled title="先完成起手問答"' : ''}>
        <span class="n">${stepDone(s.id) && s.id !== step ? '✓' : i + 1}</span>
        <span class="t">${s.title}</span>
        <span>${errs ? `<span class="badge">${errs}</span>` : warns ? `<span class="badge w">${warns}</span>` : ''}</span>
        <span class="h">${s.hint}</span></button></li>`;
    }).join('')}</ol>
    <div class="foot">${locked ? '先在「起手問答」回答幾個問題，建立基本架構後，其他步驟才會打開。' : '由上而下逐步擴充；每一步都可以請 AI 補內容，也可以直接改表格。'}</div>`;
}

// ---------------- middle: the current step ----------------

function stepHeader() {
  const i = STEPS.findIndex((s) => s.id === step);
  const s = STEPS[i];
  const prev = STEPS[i - 1];
  const next = STEPS[i + 1];
  const canNext = next && !!sc();
  return `<div class="step-head"><h2>${i + 1}. ${s.title}</h2><span class="muted">${s.hint}</span><span class="grow"></span>
    ${prev ? `<button data-step="${prev.id}">← ${prev.title}</button>` : ''}
    ${next ? `<button data-step="${next.id}" ${canNext ? '' : 'disabled'} class="${step === 'interview' && interviewRound(project) === 'done' ? 'primary' : ''}">${next.title} →</button>` : ''}</div>`;
}

// ---------------- 參考資料（知識庫・本機檔案・原文） ----------------

const endpoints = loadServiceEndpoints();
let csKbs: CsKbBrief[] | null = null;
let csKb = '';
let csNote = '';

/** Reference material for the AI writer: a Chat Studio knowledge base, a local text file, or pasted text. */
function referenceBox(): string {
  const kbRow =
    csKbs === null
      ? `<button data-action="cs-connect">連線 CS 知識庫</button><span class="muted">從 Chat Studio（${esc(endpoints.csUrl)}）讀資料</span>`
      : csKbs.length
        ? `<select id="cs-kb">${opt('', '全部知識庫', csKb)}${csKbs.map((k) => opt(k.id, k.name, csKb)).join('')}</select>
           <input id="cs-query" placeholder="要查什麼？例如：織田信長 家臣 1560" style="flex:1;min-width:160px" />
           <button data-action="cs-load">載入</button>`
        : '<span class="muted">CS 知識庫沒有回應或是空的，可以改用本機檔案或直接貼上。</span>';
  return `<div class="ref"><div class="muted" style="margin-top:12px">參考資料（選填，AI 會優先照這裡寫；最多讀 ${SOURCE_LIMIT} 字）</div>
    <div class="row" style="margin-top:6px;flex-wrap:wrap;gap:6px">${kbRow}
      <button data-action="ref-file">讀本機檔案（.txt／.md）</button><input id="ref-file" type="file" accept=".txt,.md,.markdown,text/plain" hidden /></div>
    ${csNote ? `<div class="muted" style="font-size:12px;margin-top:4px">${esc(csNote)}</div>` : ''}
    <textarea id="source" rows="6" style="margin-top:6px;width:100%" placeholder="也可以直接貼上史料、演義原文或小說章節">${esc(project.answers.source ?? '')}</textarea></div>`;
}

/** Append text to the reference box, keeping what the user already pasted. */
function addReference(text: string, from: string) {
  const box = document.querySelector<HTMLTextAreaElement>('#source');
  const cur = box?.value.trim() ?? project.answers.source ?? '';
  const next = `${cur ? `${cur}\n\n` : ''}【${from}】\n${text.trim()}`;
  project = { ...project, answers: { ...project.answers, source: next } };
  if (box) box.value = next;
  csNote = `已加入「${from}」（${text.trim().length} 字，合計 ${next.length} 字${next.length > SOURCE_LIMIT ? `，AI 只會讀前 ${SOURCE_LIMIT} 字` : ''}）`;
  render();
}

function renderInterview(): string {
  // Answers stay as a compact summary at the top; the question being asked is always the last card.
  const answers = answerSummary(project);
  const summary = answers.length
    ? `<div class="box"><h3>目前的設定 <span class="grow"></span><span class="muted" style="font-weight:400;font-size:12px">要改答案可以按「↶ 復原」或「重新問答」</span></h3>
       <div class="answers">${answers.map((a) => `<div><span class="muted">${esc(a.label)}</span><b>${esc(a.value)}</b></div>`).join('')}</div></div>`
    : '';
  const notes = project.chat.filter((c) => c.who === 'ai' && /^(用內建產生器建立|AI 設計好|從「|好，我們重新)/.test(c.text)).slice(-2);
  const chat = summary + notes.map((c) => `<div class="bubble ai">${esc(c.text)}</div>`).join('');
  const round = interviewRound(project);
  const qs = nextQuestions(project);
  let card = '';
  if (busy) card = `<div class="box ask"><div class="q">⏳ ${esc(busy)}</div></div>`;
  else if (qs.length) {
    const q = qs[0];
    let input = '';
    if (q.kind === 'choice')
      input = `<div class="opts">${q.options!.map((o) => `<button data-answer="${esc(o.value)}">${esc(o.label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</button>`).join('')}</div>${
        q.allowText ? `<form class="row" data-form="answer" style="margin-top:8px"><input name="v" type="text" style="flex:1" placeholder="或自己輸入…" required /><button>確定</button></form>` : ''
      }`;
    else if (q.kind === 'toggle') input = `<div class="row"><button class="primary" data-answer="true">是</button><button data-answer="false">否</button></div>`;
    else
      input = `<form class="row" data-form="answer"><input name="v" ${q.kind === 'number' ? `type="number" min="${q.min}" max="${q.max}"` : 'type="text" style="flex:1"'} value="${esc(q.suggest ?? '')}" placeholder="${esc(q.placeholder ?? '')}" ${q.suggest === '' ? '' : 'required'} autofocus /><button class="primary">確定</button></form>`;
    card = `<div class="box ask"><div class="q">${esc(q.text)}</div>${input}
      <div class="row muted" style="margin-top:10px;font-size:12px">第 ${round} 輪問題 · 答錯了可以按上方「↶ 復原」</div></div>`;
  } else if (round === 1) {
    const a = project.answers;
    const original = a.theme === 'original';
    const history = a.theme === 'history';
    // Real history outside the built-in 194 data can only be written by the AI.
    const offlineHint = history ? '這個時代沒有內建資料，需要 AI' : original ? '隨機產生城市與人名，離線可用' : '從 194 年資料取出你選的地區';
    card = `<div class="box ask"><div class="q">問題都回答完了。要怎麼建立劇本骨架？</div>
      <div class="opts">
        <button data-build="offline" ${history ? 'disabled' : ''} class="${(original || history) && llm ? '' : 'primary'}">用內建產生器<small>${offlineHint}</small></button>
        <button data-build="ai" ${llm ? '' : 'disabled'} class="${(original || history) && llm ? 'primary' : ''}">請 AI 設計<small>${llm ? `用 ${esc(llmName)}，會檢查並自動修正最多 3 次` : '需要啟動 Battle Forge 伺服器並設定 AI'}</small></button>
      </div>
      <label class="muted" style="display:block;margin-top:10px">給 AI 的補充說明（選填）
        <textarea id="notes" rows="2" placeholder="${history ? '例如：玩家扮演織田家，要有桶狹間之戰與上洛事件' : '例如：以荊州為舞台，加入幾位原創女將'}">${esc(a.notes ?? '')}</textarea></label>
      ${referenceBox()}
      ${aiError ? `<div class="err" style="margin-top:6px">${esc(aiError)}</div>` : ''}</div>`;
  } else {
    const s = sc()!;
    card = `<div class="box ask"><div class="q">✅ 基本架構完成：${s.cities.length} 城、${s.factions.length} 勢力、${s.officers.length} 名武將、${s.events?.length ?? 0} 個事件。</div>
      <div class="muted">接下來由上而下逐步擴充：勢力 → 城市 → 武將 → 事件 → 規則，最後檢查與試玩。每一步都可以請 AI 補內容。</div>
      <div class="row" style="margin-top:10px"><button class="primary" data-step="factions">開始：勢力 →</button><button data-action="reinterview" class="danger">重新問答</button></div></div>`;
  }
  const intro = project.chat.length ? '' : `<div class="bubble ai">你好，我會先問幾個問題，幫你建立劇本的基本架構（城市、勢力、武將、事件），之後再一步一步補細節。</div>`;
  return `${stepHeader()}<div class="chat">${intro}${chat}</div>${card}`;
}

const AI_EXAMPLES: Partial<Record<StepId, string[]>> = {
  factions: ['把勢力顏色調得更好分辨', '新增一個以空城為據點的小勢力'],
  cities: ['把邊境的城兵力加強一點', '在地圖空白處加兩座小城並連上'],
  officers: ['幫每個勢力加一名軍師', '多加幾名在野武將，分散到各城', '調整能力讓君主更有特色'],
  events: ['加一個 196 年的歷史事件', '君主死後部將獨立的事件'],
};

function renderAiBox(): string {
  const ex = AI_EXAMPLES[step] ?? [];
  const head = `<h3>🤖 請 AI 擴充這一步 <span class="grow"></span><span class="muted" style="font-weight:400">${llm ? esc(llmName) : '未連線'}</span></h3>`;
  if (!llm)
    return `<div class="box">${head}<div class="muted">AI 服務沒有連線（需要從 Battle Forge 伺服器開啟，並在工坊的 AI 設定填好）。下面的表格和按鈕一樣可以直接新增與修改。</div></div>`;
  const prop = pending
    ? `<div class="proposal"><div><b>AI 提案：</b>${esc(describeSummary(pending.summary))}</div><div class="muted" style="font-size:12px;margin:4px 0">右邊地圖顯示套用後的樣子。</div>
       <div class="row"><button class="primary" data-action="accept">套用</button><button data-action="discard">放棄</button></div></div>`
    : '';
  return `<div class="box">${head}
    <form data-form="expand" class="row"><input name="req" style="flex:1" placeholder="想加什麼或改什麼？" ${busy ? 'disabled' : ''} /><button class="primary" ${busy ? 'disabled' : ''}>${busy ? '處理中…' : '送出'}</button></form>
    ${ex.length ? `<div class="chips">${ex.map((e) => `<button data-example="${esc(e)}">${esc(e)}</button>`).join('')}</div>` : ''}
    ${aiError ? `<div class="err" style="margin-top:6px">${esc(aiError)}</div>` : ''}${prop}</div>`;
}

function renderFactions(): string {
  const s = sc()!;
  const sel = selected.factions ?? s.factions[0]?.id;
  const rows = s.factions
    .map((f) => {
      const cities = s.cities.filter((c) => c.owner === f.id).length;
      const offs = s.officers.filter((o) => o.faction === f.id).length;
      return `<tr data-select="${f.id}" class="${f.id === sel ? 'sel' : ''}"><td><span class="dot" style="background:${esc(f.color)}"></span>${esc(f.name)}${f.id === s.playerFaction ? ' <span class="warn">★玩家</span>' : ''}</td><td>${esc(officerName(f.ruler))}</td><td class="num">${cities}</td><td class="num">${offs}</td></tr>`;
    })
    .join('');
  const f = s.factions.find((x) => x.id === sel);
  const freeCities = s.cities.filter((c) => !c.owner);
  const detail = f
    ? `<div class="box"><h3>${esc(f.name)} <span class="grow"></span><button data-action="set-player" ${f.id === s.playerFaction ? 'disabled' : ''}>設為玩家勢力</button><button class="danger" data-action="del-faction">刪除</button></h3>
      <div class="form">
        <label>名稱<input data-f="name" value="${esc(f.name)}" /></label>
        <label>顏色<input type="color" data-f="color" value="${esc(f.color)}" /></label>
        <label>君主<select data-f="ruler">${s.officers.filter((o) => o.faction === f.id).map((o) => opt(o.id, officerName(o.id), f.ruler)).join('')}</select></label>
        <label>同盟<select data-f="alliances" multiple size="3">${s.factions.filter((x) => x.id !== f.id).map((x) => `<option value="${x.id}" ${f.alliances?.includes(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      </div></div>`
    : '';
  return `${stepHeader()}${renderAiBox()}
    <div class="box"><h3>勢力（${s.factions.length}）<span class="grow"></span>
      <select id="new-faction-city" ${freeCities.length ? '' : 'disabled'}>${freeCities.map((c) => opt(c.id, `據點：${c.name}`, '')).join('') || '<option>沒有空城</option>'}</select>
      <button data-action="add-faction" ${freeCities.length ? '' : 'disabled'}>＋ 新勢力</button></h3>
    <div class="list"><table><thead><tr><th>勢力</th><th>君主</th><th class="num">城</th><th class="num">武將</th></tr></thead><tbody>${rows}</tbody></table></div></div>${detail}`;
}

const CITY_GROUPS: Array<[string, Array<[string, string]>]> = [
  ['人口與內政', [['population', '人口'], ['loyalty', '民忠'], ['agriculture', '農業'], ['agricultureMax', '農業上限'], ['commerce', '商業'], ['commerceMax', '商業上限'], ['floodControl', '治水']]],
  ['軍事與存糧', [['troops', '兵'], ['training', '訓練'], ['defense', '城防'], ['defenseMax', '城防上限'], ['gold', '金'], ['food', '糧']]],
];

function renderCities(): string {
  const s = sc()!;
  const sel = selected.cities ?? s.cities[0]?.id;
  const rows = s.cities
    .map((c) => `<tr data-select="${c.id}" class="${c.id === sel ? 'sel' : ''}"><td>${esc(c.name)}</td><td><span class="dot" style="background:${factionColor(c.owner)}"></span>${esc(factionName(c.owner))}</td><td class="num">${c.troops.toLocaleString()}</td><td class="num">${c.defense}</td><td class="num">${c.adjacent.length}</td><td class="num">${s.officers.filter((o) => o.city === c.id).length}</td></tr>`)
    .join('');
  const c = s.cities.find((x) => x.id === sel);
  const pos = c ? project.positions[c.id] : null;
  const detail = c
    ? `<div class="box"><h3>${esc(c.name)} <span class="grow"></span><span class="muted" style="font-weight:400">在右邊地圖點城可切換</span><button class="danger" data-action="del-city">刪除</button></h3>
      <div class="form">
        <label>名稱<input data-c="name" value="${esc(c.name)}" /></label>
        <label>主人<select data-c="owner">${opt('', '空城', c.owner)}${s.factions.map((f) => opt(f.id, f.name, c.owner)).join('')}</select></label>
        <label>地圖位置 X（西→東）<input type="number" min="0" max="100" data-pos="x" value="${pos?.x ?? 50}" /></label>
        <label>地圖位置 Y（北→南）<input type="number" min="0" max="100" data-pos="y" value="${pos?.y ?? 50}" /></label>
        ${CITY_GROUPS.map(([title, fields]) => `<h4 class="wide" style="margin:6px 0 0">${title}</h4>${fields.map(([k, l]) => `<label>${l}<input type="number" min="0" data-c="${k}" value="${(c as unknown as Record<string, number>)[k]}" /></label>`).join('')}`).join('')}
        <div class="wide"><h4 style="margin-top:6px">相鄰城（雙向，勾選即連線）</h4><div class="links">${s.cities
          .filter((x) => x.id !== c.id)
          .map((x) => `<label><input type="checkbox" data-link="${x.id}" ${c.adjacent.includes(x.id) ? 'checked' : ''} />${esc(x.name)}</label>`)
          .join('')}</div></div>
      </div></div>`
    : '';
  return `${stepHeader()}${renderAiBox()}
    <div class="box"><h3>城市（${s.cities.length}）<span class="grow"></span><button data-action="add-city">＋ 新城</button></h3>
    <div class="list"><table><thead><tr><th>城</th><th>主人</th><th class="num">兵</th><th class="num">城防</th><th class="num">相鄰</th><th class="num">武將</th></tr></thead><tbody>${rows}</tbody></table></div></div>${detail}`;
}

const STAT_LABEL = { lead: '統率', war: '武力', int: '智力', pol: '政治', cha: '魅力' } as const;

function renderOfficers(): string {
  const s = sc()!;
  const list = s.officers.filter((o) => officerFilter === '*' || (officerFilter === '' ? !o.faction : o.faction === officerFilter));
  const sel = selected.officers && s.officers.some((o) => o.id === selected.officers) ? selected.officers : list[0]?.id;
  const rows = list
    .map((o) => {
      const st = project.roster[o.id]?.stats;
      const age = s.startYear - o.born;
      return `<tr data-select="${o.id}" class="${o.id === sel ? 'sel' : ''}"><td>${esc(officerName(o.id))}${s.factions.some((f) => f.ruler === o.id) ? ' <span class="warn">君</span>' : ''}</td><td><span class="dot" style="background:${factionColor(o.faction)}"></span>${esc(factionName(o.faction))}</td><td>${esc(cityName(o.city))}</td>${(['lead', 'war', 'int', 'pol', 'cha'] as const).map((k) => `<td class="num">${st?.[k] ?? '?'}</td>`).join('')}<td class="num">${age}</td></tr>`;
    })
    .join('');
  const o = s.officers.find((x) => x.id === sel);
  const r = o ? project.roster[o.id] : null;
  const detail =
    o && r
      ? `<div class="box"><h3>${esc(r.name)} <span class="grow"></span><button class="danger" data-action="del-officer">刪除</button></h3>
      <div class="form">
        <label>名稱<input data-o="name" value="${esc(r.name)}" /></label>
        ${portraitField(r, 'data-o="portrait"', esc)}
        <label>所屬<select data-o="faction">${opt('', '在野', o.faction)}${s.factions.map((f) => opt(f.id, f.name, o.faction)).join('')}</select></label>
        <label>所在城<select data-o="city">${s.cities.map((c) => opt(c.id, c.name, o.city)).join('')}</select></label>
        ${(Object.keys(STAT_LABEL) as Array<keyof typeof STAT_LABEL>).map((k) => `<label>${STAT_LABEL[k]}<input type="number" min="1" max="100" data-stat="${k}" value="${r.stats[k]}" /></label>`).join('')}
        <label>出生年<input type="number" data-o="born" value="${o.born}" /></label>
        <label>登場年（預設 出生+16）<input type="number" data-o="debutYear" value="${o.debutYear ?? ''}" placeholder="${o.born + 16}" /></label>
        <label>死亡年<input type="number" data-o="deathYear" value="${o.deathYear}" /></label>
        <label>忠誠<input type="number" min="0" max="100" data-o="loyalty" value="${o.loyalty ?? ''}" placeholder="預設" /></label>
      </div></div>`
      : '';
  const avail = romanceRosterAvailable(project);
  return `${stepHeader()}${renderAiBox()}
    <div class="box"><h3>武將（${list.length}／${s.officers.length}）<span class="grow"></span>
      <select id="officer-filter">${opt('*', '全部', officerFilter)}${s.factions.map((f) => opt(f.id, f.name, officerFilter)).join('')}${opt('', '在野', officerFilter)}</select></h3>
    <div class="row" style="margin-bottom:8px"><button data-action="add-officer">＋ 新武將</button>
      <select id="roster-pick" ${avail.length ? '' : 'disabled'}>${avail.map((x) => opt(x.id, x.name, '')).join('')}</select><button data-action="add-roster" ${avail.length ? '' : 'disabled'}>從演義名冊加入</button>
      <span class="muted" style="font-size:12px">加入到目前篩選的勢力（或在野）</span></div>
    <div class="list"><table><thead><tr><th>武將</th><th>所屬</th><th>城</th>${Object.values(STAT_LABEL).map((l) => `<th class="num">${l.slice(0, 1)}</th>`).join('')}<th class="num">年齡</th></tr></thead><tbody>${rows || '<tr><td colspan="9" class="muted">沒有武將</td></tr>'}</tbody></table></div></div>${detail}`;
}

function triggerText(ev: NonNullable<CampaignScenarioSpec['events']>[number]): string {
  const t = ev.trigger as { kind: string; year?: number; month?: number };
  const when = t.year ? `${t.year} 年${t.month ? ` ${t.month} 月` : ''}` : '';
  const K: Record<string, string> = { monthStart: '每月初', cityCaptured: '攻下城時', rulerDied: '君主死亡時', officerDebut: '武將登場時', flagSet: '旗標設定時' };
  return `${K[t.kind] ?? t.kind}${when ? `（${when}）` : ''}`;
}

const EVENT_TEMPLATE = (id: string, year: number) => ({
  id,
  once: true,
  trigger: { kind: 'monthStart', year, month: 1 },
  actions: [{ kind: 'log', text: '（事件說明）' }],
});

function renderEvents(): string {
  const s = sc()!;
  const evs = s.events ?? [];
  const sel = selected.events && evs.some((e) => e.id === selected.events) ? selected.events : evs[0]?.id;
  const rows = evs
    .map((e) => {
      const log = (e.actions as Array<{ kind: string; text?: string }>).find((a) => a.kind === 'log')?.text ?? '';
      return `<tr data-select="${esc(e.id)}" class="${e.id === sel ? 'sel' : ''}"><td>${esc(e.id)}</td><td>${esc(triggerText(e))}</td><td style="white-space:normal">${esc(log)}</td></tr>`;
    })
    .join('');
  const e = evs.find((x) => x.id === sel);
  const detail = e
    ? `<div class="box"><h3>${esc(e.id)} <span class="grow"></span><button class="danger" data-action="del-event">刪除</button></h3>
      <div class="muted" style="font-size:12px;margin-bottom:6px">觸發：monthStart／cityCaptured／rulerDied／officerDebut／flagSet；條件 requires：factionAlive、factionDead、officerStatus、officerFaction、cityOwner；動作：log、joinFaction、independence、setRelation、breakAlliances、loyaltyShift、addResources、setLoyalty（officer、value）、transferCity（city、faction、troops）、startDuel（a、b、captureLoser）。</div>
      <textarea id="event-json" rows="14" spellcheck="false" style="font-family:ui-monospace,Consolas,monospace;font-size:12px">${esc(JSON.stringify(e, null, 2))}</textarea>
      <div class="row" style="margin-top:6px"><button class="primary" data-action="save-event">儲存事件</button><span id="event-msg" class="err"></span></div></div>`
    : '';
  return `${stepHeader()}${renderAiBox()}
    <div class="box"><h3>事件（${evs.length}）<span class="grow"></span><button data-action="add-event">＋ 新事件</button></h3>
    <div class="list"><table><thead><tr><th>ID</th><th>觸發</th><th>內容</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="muted">還沒有事件</td></tr>'}</tbody></table></div></div>${detail}`;
}

const RULE_FIELDS: Array<[keyof CampaignRules, string, string]> = [
  ['goldDivisor', '金收入除數', '每年 1 月：商業×人口÷此數；越大越窮'],
  ['foodDivisor', '糧收入除數', '每年 7 月：農業×人口÷此數'],
  ['troopsPerFood', '每多少兵吃 1 糧', '每月兵糧消耗'],
  ['salary', '武將月俸', '每名在職武將每月的金'],
  ['maxCommandsPerCity', '每城每月指令數', ''],
  ['defectBelow', '忠誠低於此值可能出走', ''],
];

// ---------------- 素材 ----------------

/** Default prompt styles from the interview's 題材. */
function defaultAssetStyle(a: RtkProject['answers']): { art: string; music: string } {
  const set = a.setting ?? '';
  if (a.theme === 'history') {
    const japan = /日本|戰國時代|幕府|北條|武田|織田/.test(set);
    const europe = /英格蘭|玫瑰|歐洲|十字軍|三十年/.test(set);
    return {
      art: `${set}${a.period ? `, ${a.period}` : ''}, historically accurate costume and armor`,
      music: japan ? 'traditional Japanese instruments, shamisen, shakuhachi, koto, taiko drums' : europe ? 'medieval European orchestra, lute, horns, choir, war drums' : 'traditional Chinese orchestra, guzheng, erhu, dizi, war drums',
    };
  }
  if (a.theme === 'original') return { art: 'original ancient East Asian fantasy kingdoms, historical drama costume', music: 'cinematic East Asian orchestra, war drums' };
  return { art: 'late Eastern Han dynasty China, Romance of the Three Kingdoms, historical drama costume', music: 'traditional Chinese orchestra, guzheng, erhu, dizi, war drums' };
}

function mountRtkAssets() {
  const s = sc()!;
  const style = project.assetStyle ?? defaultAssetStyle(project.answers);
  const fname = (id: string | null | undefined) => s.factions.find((f) => f.id === id)?.name;
  const rulers = new Set(s.factions.map((f) => f.ruler));
  mountAssetPanel($('#asset-panel'), {
    title: project.name,
    artStyle: style.art,
    musicStyle: style.music,
    officers: s.officers
      .map((o) => ({ o, r: project.roster[o.id] }))
      .filter((x) => x.r)
      .sort((a, b) => Number(rulers.has(b.o.id)) - Number(rulers.has(a.o.id)) || (a.o.faction ?? '~').localeCompare(b.o.faction ?? '~'))
      .map(({ o, r }) => ({ id: o.id, name: r.name, portraitAssetId: r.portraitAssetId, stats: r.stats, role: `${rulers.has(o.id) ? '君主・' : ''}${fname(o.faction) ?? '在野'}` })),
    bgm: s.bgm,
    scenes: ['map', 'battle', 'siege', 'victory', 'defeat'],
    sprites: Object.values(DEFAULT_UNIT_TYPES).map((t) => ({
      id: t.id,
      name: t.name,
      spriteAssetId: project.unitSprites?.[t.id],
      kind: t.moveType,
    })),
    customBackgrounds: project.customBackgrounds,
    customTerrains: project.customTerrains,
    customIcons: project.customIcons,
  }, {
    setPortrait: (id, v) => edit((p) => (p.roster[id].portraitAssetId = v), v ? '已設定頭像' : '已清除頭像'),
    setSprite: (id, v) =>
      edit((p) => {
        p.unitSprites = { ...p.unitSprites };
        if (v) p.unitSprites[id] = v;
        else delete p.unitSprites[id];
      }, v ? '已設定兵種圖' : '已清除兵種圖'),
    setBackground: (key, v) =>
      edit((p) => {
        p.customBackgrounds = { ...p.customBackgrounds };
        if (v) p.customBackgrounds[key] = v;
        else delete p.customBackgrounds[key];
      }, v ? `已綁定背景「${key}」` : `已清除背景「${key}」`),
    setTerrain: (key, v) =>
      edit((p) => {
        p.customTerrains = { ...p.customTerrains };
        if (v) p.customTerrains[key] = v;
        else delete p.customTerrains[key];
      }, v ? `已綁定地形「${key}」` : `已清除地形「${key}」`),
    setIcon: (key, v) =>
      edit((p) => {
        p.customIcons = { ...p.customIcons };
        if (v) p.customIcons[key] = v;
        else delete p.customIcons[key];
      }, v ? `已綁定圖示「${key}」` : `已清除圖示「${key}」`),
    setBgm: (scene, v) =>
      edit((p) => {
        const sp = p.scenario!;
        sp.bgm = { ...sp.bgm };
        if (v) sp.bgm[scene] = v;
        else delete sp.bgm[scene];
      }),
    setStyle: (art, music) => edit((p) => (p.assetStyle = { art, music })),
    toast,
  });
}

function renderRules(): string {
  const s = sc()!;
  return `${stepHeader()}
    <div class="box"><h3>劇本</h3><div class="form">
      <label>劇本名稱<input data-s="name" value="${esc(s.name)}" /></label>
      <label>開始年<input type="number" data-s="startYear" value="${s.startYear}" /></label>
      <label>開始月<input type="number" min="1" max="12" data-s="startMonth" value="${s.startMonth}" /></label>
      <label>亂數種子<input type="number" data-s="seed" value="${s.seed ?? 1}" /></label>
    </div></div>
    <div class="box"><h3>經濟與人事</h3><div class="form">
      <label class="wide" style="flex-direction:row;align-items:center;gap:8px;color:var(--text)"><input type="checkbox" data-rule="lifespan" ${project.rules.lifespan ? 'checked' : ''} /> 武將壽命（會老死）</label>
      ${RULE_FIELDS.map(([k, l, h]) => `<label title="${esc(h)}">${l}<input type="number" min="1" data-rule="${k}" value="${project.rules[k]}" />${h ? `<span class="muted" style="font-size:11px">${esc(h)}</span>` : ''}</label>`).join('')}
    </div></div>
    <div class="box"><h3>電腦勢力</h3><div class="form">
      <label>進攻門檻（兵力倍數）<input type="number" step="0.05" min="1" data-ai="attackRatio" value="${project.ai.attackRatio}" /><span class="muted" style="font-size:11px">越小越積極；保守 1.8／普通 1.5／積極 1.25</span></label>
      <label>出征後留守比例<input type="number" step="0.05" min="0" max="0.9" data-ai="garrisonShare" value="${project.ai.garrisonShare}" /></label>
    </div></div>
    <div class="box"><h3>背景音樂</h3><div class="muted" style="font-size:12px;margin-bottom:6px">預設用內建「東方戰陣」曲；選「無」就不播。</div><div class="form">
      ${(['map', 'battle', 'siege', 'victory', 'defeat'] as BgmScene[])
        .map((k) => `<label>${BGM_SCENE_NAMES[k]}<select data-bgm="${k}">${BGM_OPTIONS.map(([v, l]) => opt(v, l, s.bgm?.[k] ?? '')).join('')}</select></label>`)
        .join('')}
    </div></div>`;
}

function renderCheck(issues: Issue[]): string {
  const errs = issues.filter((i) => i.level === 'error');
  const simHtml = sims.length
    ? `<table><thead><tr><th>種子</th><th>10 年後</th><th class="num">戰役</th></tr></thead><tbody>${sims
        .map((r) => `<tr><td>${r.seed}</td><td style="white-space:normal">${r.holdings.map((h) => `${esc(h.name)} ${h.cities}`).join('、')}</td><td class="num">${r.battles}</td></tr>`)
        .join('')}</tbody></table>
       <div class="muted" style="font-size:12px;margin-top:6px">如果每次都是同一個勢力一家獨大，可以回到「城市」降低它的兵力，或到「規則」調整進攻門檻。</div>`
    : `<div class="muted">讓電腦對電腦跑 10 年（3 個種子），看看會不會太快被某一家統一。</div>`;
  return `${stepHeader()}
    <div class="box"><h3>問題清單 <span class="grow"></span>${errs.length ? `<span class="err">${errs.length} 個錯誤</span>` : '<span class="ok">可以載入</span>'}</h3>
      ${issues.length ? `<ul style="margin:0;padding-left:18px">${issues.map((i) => `<li class="${i.level === 'error' ? 'err' : 'warn'}">${esc(i.text)} <button class="link" data-step="${i.step}">前往${STEPS.find((s) => s.id === i.step)!.title}</button></li>`).join('')}</ul>` : '<div class="ok">沒有發現問題。</div>'}</div>
    <div class="box"><h3>平衡快速檢查 <span class="grow"></span><button data-action="sim" ${errs.length || busy ? 'disabled' : ''}>${busy === 'sim' ? '模擬中…' : '跑 10 年 × 3'}</button></h3>${simHtml}</div>
    ${toolHtml()}
    <div class="box"><h3>試玩與匯出</h3>
      <div class="row"><button class="primary" data-action="playtest" ${errs.length ? 'disabled' : ''}>▶ 在內政試玩頁開啟</button>
      <button data-action="export-html" ${errs.length || exporting ? 'disabled' : ''}>${exporting ? '匯出中…' : '匯出單檔遊戲 HTML'}</button>
      <button data-action="export" ${errs.length ? 'disabled' : ''}>匯出劇本 JSON</button>
      <button data-action="mark-done">標記此劇本完成</button></div>
      <div class="muted" style="font-size:12px;margin-top:6px">單檔 HTML 可以直接雙擊開啟、傳給別人玩，不需要伺服器。匯出的 JSON 包含劇本、武將能力、地圖座標與規則，可以再匯入或交給 SLG Studio 使用。</div></div>`;
}

// ---------------- right: preview ----------------

function renderPreview(issues: Issue[]) {
  const view = pending?.project ?? project;
  const s = view.scenario;
  if (!s) {
    $('#map').innerHTML = `<div class="empty">地圖會在建立骨架後出現在這裡。</div>`;
    $('#issues').innerHTML = '';
    return;
  }
  const P = view.positions;
  const lines: string[] = [];
  for (const c of s.cities) for (const n of c.adjacent) if (c.id < n && P[c.id] && P[n]) lines.push(`<line x1="${P[c.id].x}" y1="${P[c.id].y}" x2="${P[n].x}" y2="${P[n].y}" />`);
  const color = (id: string | null | undefined) => (id ? (s.factions.find((f) => f.id === id)?.color ?? '#888') : '#5a5c63');
  const selCity = step === 'cities' ? selected.cities ?? s.cities[0]?.id : null;
  const nodes = s.cities
    .filter((c) => P[c.id])
    .map((c) => {
      const r = 1.6 + Math.min(2.2, c.troops / 12000);
      return `<g><circle data-city="${c.id}" cx="${P[c.id].x}" cy="${P[c.id].y}" r="${r.toFixed(2)}" fill="${color(c.owner)}" class="${c.id === selCity ? 'sel' : ''}"><title>${esc(c.name)}｜${esc(factionName(c.owner))}｜兵 ${c.troops}</title></circle><text x="${P[c.id].x + r + 0.6}" y="${P[c.id].y + 1}">${esc(c.name)}</text></g>`;
    })
    .join('');
  $('#map').innerHTML = `<h4>${pending ? '提案預覽' : '地圖'}（${s.cities.length} 城）</h4><svg viewBox="-2 -2 112 104" role="img" aria-label="劇本地圖">${lines.join('')}${nodes}</svg>
    <div class="legend">${s.factions.map((f) => `<span><span class="dot" style="background:${esc(f.color)}"></span>${esc(f.name)} ${s.cities.filter((c) => c.owner === f.id).length}</span>`).join('')}</div>`;
  const here = issues.filter((i) => i.step === step);
  const other = issues.length - here.length;
  $('#issues').innerHTML = `<h4>這一步的問題</h4>${
    here.length ? `<ul>${here.map((i) => `<li class="${i.level === 'error' ? 'err' : 'warn'}"><span>${i.level === 'error' ? '✖' : '⚠'}</span><span>${esc(i.text)}</span></li>`).join('')}</ul>` : '<div class="ok" style="font-size:13px">沒有問題</div>'
  }${other ? `<div class="muted" style="font-size:12px;margin-top:8px">其他步驟還有 ${other} 個，<button class="link" data-step="check">看全部</button></div>` : ''}`;
}

// ---------------- render ----------------

function render() {
  const issues = validateProject(project);
  const by = issuesByStep(issues);
  renderSteps(by);
  const w = $('#work');
  w.innerHTML =
    step === 'interview' ? renderInterview()
    : !sc() ? renderInterview()
    : step === 'factions' ? renderFactions()
    : step === 'cities' ? renderCities()
    : step === 'officers' ? renderOfficers()
    : step === 'events' ? renderEvents()
    : step === 'rules' ? renderRules()
    : step === 'assets' ? `${stepHeader()}<div id="asset-panel"></div>`
    : renderCheck(issues);
  if (step === 'assets' && sc()) mountRtkAssets();
  renderPreview(issues);
  const sel = $<HTMLSelectElement>('#project');
  const metas = store.list();
  const unsaved = !metas.some((m) => m.id === project.id);
  sel.innerHTML = (unsaved ? opt(project.id, `${project.name}（尚未儲存）`, project.id) : '') + metas.map((m) => opt(m.id, m.name, project.id)).join('');
  const del = $<HTMLButtonElement>('#delete-project');
  del.disabled = unsaved;
  del.title = unsaved ? '這個劇本還沒編輯過，沒有存起來，不需要刪除' : `刪除劇本「${project.name}」`;
  $<HTMLButtonElement>('#undo').disabled = !history.length;
  $('#ai-status').innerHTML = llm ? `<span class="ok">● AI：${esc(llmName)}</span>` : '<span class="muted">● AI 未連線（內建產生器可用）</span>';
  if (step === 'interview') w.querySelector<HTMLInputElement>('form[data-form="answer"] input')?.focus();
  const chat = w.querySelector('.chat');
  if (chat) chat.lastElementChild?.scrollIntoView({ block: 'nearest' });
}

function goStep(id: StepId) {
  if (id !== 'interview' && !sc()) return;
  step = id;
  pending = null;
  aiError = '';
  if (id !== 'interview' && !project.visited.includes(id)) {
    project.visited.push(id);
    save();
  }
  render();
  $('#work').scrollTop = 0;
}

// ---------------- actions ----------------

function answerCurrent(raw: string) {
  const q = nextQuestions(project)[0];
  if (!q) return;
  let v: unknown = raw;
  if (q.kind === 'toggle') v = raw === 'true';
  if (q.kind === 'number') {
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n)) return toast('請輸入數字');
    v = Math.max(q.min ?? n, Math.min(q.max ?? n, n));
  }
  const label = q.kind === 'choice' ? (q.options!.find((o) => o.value === raw)?.label ?? raw) : q.kind === 'toggle' ? (v ? '是' : '否') : String(v);
  const next = answer(project, q.id, v);
  say('ai', q.text, next);
  say('user', label, next);
  if (q.kind !== 'text') say('ai', acknowledge(q, v), next);
  commit(next);
}

async function build(mode: 'offline' | 'ai') {
  const notes = $<HTMLTextAreaElement>('#notes')?.value.trim();
  const source = $<HTMLTextAreaElement>('#source')?.value.trim();
  let base = structuredClone(project);
  if (notes) base.answers.notes = notes;
  if (source) base.answers.source = source;
  aiError = '';
  if (mode === 'offline') {
    const next = buildSkeleton(base);
    const s = next.scenario!;
    say('ai', `用內建產生器建立了骨架：${s.cities.length} 城、${s.factions.length} 勢力、${s.officers.length} 名武將、${s.events?.length ?? 0} 個事件。`, next);
    commit(next);
    return;
  }
  busy = 'AI 正在設計劇本骨架…（會自動檢查並修正）';
  render();
  try {
    const r = await aiSkeleton(base, llm!);
    if (!r.ok) {
      aiError = `AI 試了 ${r.rounds} 次仍有問題：${r.errors.slice(0, 3).join('；')}。可以改用內建產生器。`;
      return;
    }
    base = r.value!;
    const s = base.scenario!;
    say('ai', `AI 設計好骨架了（第 ${r.rounds} 次通過檢查）：${s.cities.length} 城、${s.factions.length} 勢力、${s.officers.length} 名武將。`, base);
    commit(base);
  } catch (err) {
    aiError = err instanceof Error ? err.message : String(err);
  } finally {
    busy = '';
    render();
  }
}

async function expand(request: string) {
  if (!llm || !request.trim()) return;
  busy = 'AI 處理中';
  aiError = '';
  pending = null;
  render();
  try {
    const r = await aiExpand(project, step, request, llm);
    if (r.ok) pending = { ...r.value!, request };
    else aiError = `AI 的提案沒通過檢查（試了 ${r.rounds} 次）：${r.errors.slice(0, 3).join('；')}`;
  } catch (err) {
    aiError = err instanceof Error ? err.message : String(err);
  } finally {
    busy = '';
    render();
  }
}

function acceptPending() {
  if (!pending) return;
  const next = pending.project;
  say('user', pending.request, next);
  say('ai', `已套用：${describeSummary(pending.summary)}`, next);
  pending = null;
  commit(next, '已套用 AI 提案');
}

let exporting = false;

/** The scenario as a game file: default portraits and music filled in as files to embed. */
function rtkExportBundle() {
  const b = toPlaytest(project);
  const a = withExportAssets(b.roster, b.spec.bgm, ['map', 'battle', 'siege', 'victory', 'defeat']);
  return resolveAssetValues({ ...b, roster: a.officers as typeof b.roster, spec: { ...b.spec, bgm: a.bgm } });
}

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportProject() {
  const bundle = { format: 'battle-forge.rtk-scenario', version: 1, ...toPlaytest(project) };
  download(`${project.name.replace(/[\\/:*?"<>|]/g, '_')}.json`, JSON.stringify(bundle, null, 2));
}

async function importFile(file: File) {
  try {
    const data = JSON.parse(await file.text()) as { format?: string; name?: string; spec?: CampaignScenarioSpec; roster?: RtkProject['roster']; positions?: RtkProject['positions']; rules?: CampaignRules; ai?: RtkProject['ai'] };
    if (data.format !== 'battle-forge.rtk-scenario' || !data.spec) throw new Error('不是群雄劇本工坊匯出的劇本檔');
    const p = store.create(data.name ?? '匯入的劇本');
    Object.assign(p, { scenario: data.spec, roster: data.roster ?? {}, positions: data.positions ?? {}, rules: { ...p.rules, ...data.rules }, ai: { ...p.ai, ...data.ai } });
    p.answers = { title: p.name, theme: 'romance', playerFaction: data.spec.playerFaction, keepEvents: true };
    say('ai', `從「${file.name}」匯入。`, p);
    openProject(p);
    save();
    toast('已匯入');
  } catch (err) {
    toast(`匯入失敗：${err instanceof Error ? err.message : String(err)}`);
  }
}

function openProject(p: RtkProject) {
  project = p;
  history = [];
  pending = null;
  aiError = '';
  sims = [];
  for (const k of Object.keys(selected)) delete selected[k as StepId];
  step = p.scenario ? (interviewRound(p) === 'done' ? (p.visited.at(-1) ?? 'factions') : 'interview') : 'interview';
  localStorage.setItem('bf.rtk.lastProject', p.id);
  render();
}

function removeCity(p: RtkProject, id: string) {
  const s = p.scenario!;
  const c = s.cities.find((x) => x.id === id)!;
  s.cities = s.cities.filter((x) => x.id !== id);
  for (const x of s.cities) x.adjacent = x.adjacent.filter((n) => n !== id);
  for (const o of s.officers.filter((o) => o.city === id)) o.city = (s.cities.find((x) => x.owner === o.faction && o.faction) ?? s.cities[0]).id;
  delete p.positions[id];
  return c.name;
}

function onClick(ev: MouseEvent) {
  const t = (ev.target as HTMLElement).closest<HTMLElement>('[data-step],[data-answer],[data-build],[data-action],[data-select],[data-example],[data-city]');
  if (!t) return;
  if (t.dataset.step) return goStep(t.dataset.step as StepId);
  if (t.dataset.answer !== undefined) return answerCurrent(t.dataset.answer);
  if (t.dataset.build) return void build(t.dataset.build as 'offline' | 'ai');
  if (t.dataset.example) {
    const input = document.querySelector<HTMLInputElement>('form[data-form="expand"] input');
    if (input) (input.value = t.dataset.example), input.focus();
    return;
  }
  if (t.dataset.city) {
    if (step !== 'cities') goStep('cities');
    selected.cities = t.dataset.city;
    return render();
  }
  if (t.dataset.select) {
    selected[step] = t.dataset.select;
    return render();
  }
  const s = sc();
  switch (t.dataset.action) {
    case 'accept':
      return acceptPending();
    case 'discard':
      pending = null;
      return render();
    case 'reinterview':
      if (!confirm('重新問答會清掉目前的劇本內容（可以用「復原」找回）。確定？')) return;
      return edit((p) => {
        p.answers = {};
        p.scenario = null;
        p.roster = {};
        p.positions = {};
        p.visited = [];
        say('ai', '好，我們重新開始。', p);
      });
    case 'set-player':
      return edit((p) => {
        p.scenario!.playerFaction = selected.factions ?? p.scenario!.factions[0].id;
        p.answers.playerFaction = p.scenario!.playerFaction;
      }, '已設為玩家勢力');
    case 'add-faction': {
      const city = $<HTMLSelectElement>('#new-faction-city').value;
      return edit((p) => {
        const sp = p.scenario!;
        const fid = uniqueId('faction', sp.factions.map((f) => f.id));
        const oid = uniqueId('officer', Object.keys(p.roster));
        p.roster[oid] = { id: oid, name: '新君主', stats: { lead: 70, war: 60, int: 60, pol: 60, cha: 75 } };
        sp.officers.push({ id: oid, faction: fid, city, born: sp.startYear - 35, deathYear: sp.startYear + 25 });
        sp.factions.push({ id: fid, name: '新勢力', color: '#7d8c99', ruler: oid });
        const c = sp.cities.find((x) => x.id === city)!;
        c.owner = fid;
        c.troops = Math.max(c.troops, 6000);
        c.training = Math.max(c.training, 40);
        selected.factions = fid;
      }, '已新增勢力，記得改名稱與君主');
    }
    case 'del-faction': {
      const fid = selected.factions ?? s!.factions[0].id;
      if (!confirm(`刪除「${factionName(fid)}」？它的城會變空城，武將變在野。`)) return;
      return edit((p) => {
        const sp = p.scenario!;
        sp.factions = sp.factions.filter((f) => f.id !== fid);
        for (const f of sp.factions) f.alliances = f.alliances?.filter((x) => x !== fid);
        for (const c of sp.cities) if (c.owner === fid) (c.owner = null), (c.troops = 0), (c.training = 0);
        for (const o of sp.officers) if (o.faction === fid) (o.faction = null), (o.hidden = true);
        if (sp.playerFaction === fid) sp.playerFaction = sp.factions[0]?.id ?? '';
        delete selected.factions;
      });
    }
    case 'add-city':
      return edit((p) => {
        const sp = p.scenario!;
        const id = uniqueId('city', sp.cities.map((c) => c.id));
        const near = sp.cities
          .map((c) => ({ c, d: Math.hypot((p.positions[c.id]?.x ?? 50) - 50, (p.positions[c.id]?.y ?? 50) - 50) }))
          .sort((a, b) => a.d - b.d)[0]?.c;
        sp.cities.push({ id, name: '新城', owner: null, adjacent: near ? [near.id] : [], population: 150000, agriculture: 250, agricultureMax: 550, commerce: 220, commerceMax: 480, floodControl: 50, defense: 400, defenseMax: 2000, gold: 200, food: 2000, troops: 0, training: 0, loyalty: 60 });
        if (near) near.adjacent.push(id);
        p.positions[id] = { x: 50, y: 50 };
        selected.cities = id;
      }, '已在地圖中央新增城，請調整位置與相鄰');
    case 'del-city': {
      const id = selected.cities ?? s!.cities[0].id;
      if (!confirm(`刪除「${cityName(id)}」？在城裡的武將會移到別的城。`)) return;
      return edit((p) => {
        const n = removeCity(p, id);
        delete selected.cities;
        toast(`已刪除 ${n}`);
      });
    }
    case 'add-officer':
      return edit((p) => {
        const sp = p.scenario!;
        const id = uniqueId('officer', Object.keys(p.roster));
        const faction = officerFilter === '*' ? null : officerFilter || null;
        const city = (faction ? sp.cities.find((c) => c.owner === faction) : null) ?? sp.cities[0];
        p.roster[id] = { id, name: '新武將', stats: { lead: 60, war: 60, int: 60, pol: 60, cha: 60 } };
        sp.officers.push({ id, faction, city: city.id, born: sp.startYear - 25, deathYear: sp.startYear + 40, hidden: faction ? undefined : true });
        selected.officers = id;
      }, '已新增武將');
    case 'add-roster': {
      const id = $<HTMLSelectElement>('#roster-pick').value;
      const faction = officerFilter === '*' ? null : officerFilter || null;
      const city = ((faction ? s!.cities.find((c) => c.owner === faction) : null) ?? s!.cities[0]).id;
      const name = $<HTMLSelectElement>('#roster-pick').selectedOptions[0]?.textContent ?? id;
      selected.officers = id;
      return commit(addRosterOfficer(project, id, faction, city), `已加入${name}`);
    }
    case 'del-officer': {
      const id = selected.officers;
      if (!id) return;
      if (s!.factions.some((f) => f.ruler === id)) return toast('他是君主，先在「勢力」換君主再刪除');
      return edit((p) => {
        p.scenario!.officers = p.scenario!.officers.filter((o) => o.id !== id);
        delete p.roster[id];
        delete selected.officers;
      });
    }
    case 'add-event':
      return edit((p) => {
        const sp = p.scenario!;
        const id = uniqueId('event', (sp.events ?? []).map((e) => e.id));
        (sp.events ??= []).push(EVENT_TEMPLATE(id, sp.startYear + 1) as NonNullable<CampaignScenarioSpec['events']>[number]);
        selected.events = id;
      }, '已新增事件範本');
    case 'save-event': {
      const msg = $('#event-msg');
      try {
        const ev = JSON.parse($<HTMLTextAreaElement>('#event-json').value);
        if (!ev.id || !ev.trigger?.kind || !Array.isArray(ev.actions)) throw new Error('需要 id、trigger.kind 與 actions');
        const next = structuredClone(project);
        const evs = next.scenario!.events!;
        evs[evs.findIndex((e) => e.id === selected.events || e.id === evs[0].id)] = ev;
        const bad = validateProject(next).find((i) => i.level === 'error' && i.step === 'events');
        if (bad) throw new Error(bad.text);
        selected.events = ev.id;
        commit(next, '事件已儲存');
      } catch (err) {
        msg.textContent = err instanceof Error ? err.message : String(err);
      }
      return;
    }
    case 'del-event':
      return edit((p) => {
        p.scenario!.events = (p.scenario!.events ?? []).filter((e) => e.id !== selected.events);
        delete selected.events;
      });
    case 'matchup':
      busy = 'matchup';
      render();
      setTimeout(() => {
        const data = { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: {} };
        const side = (v: typeof tool.a) => ({ unitType: v.unitType, troops: v.troops, stats: { lead: v.lead, war: v.war, int: 60, pol: 50, cha: 50 } });
        tool.matchup = simulateMatchup(data, side(tool.a), side(tool.b), 1000, 1);
        busy = '';
        render();
      }, 20);
      return;
    case 'duel-odds':
      tool.duel = simulateDuels(tool.duelA, tool.duelB, 1000, 1);
      return render();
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
      void fetchCsContext(endpoints.csUrl, q || project.answers.setting || project.name, csKb).then((r) => {
        if (!r.ok || !r.context.trim()) {
          csNote = `沒有讀到內容${r.error ? `：${r.error}` : ''}`;
          return render();
        }
        addReference(r.context, `CS 知識庫・${kbName}${q ? `：${q}` : ''}`);
      });
      return;
    }
    case 'ref-file':
      document.querySelector<HTMLInputElement>('#ref-file')?.click();
      return;
    case 'sim':
      busy = 'sim';
      render();
      setTimeout(() => {
        sims = [1, 2, 3].map((seed) => quickSim(project, 10, seed));
        busy = '';
        render();
      }, 20);
      return;
    case 'playtest':
      localStorage.setItem(PLAYTEST_KEY, JSON.stringify(toPlaytest(project)));
      window.open('./campaignlab.html?custom=1', '_blank');
      return;
    case 'export-html':
      exporting = true;
      render();
      void exportGameHtml('rtk', rtkExportBundle(), project.name).then((err) => {
        exporting = false;
        render();
        if (err) alert(err);
      });
      return;
    case 'export':
      return exportProject();
    case 'mark-done':
      return edit((p) => {
        if (!p.visited.includes('check')) p.visited.push('check');
      }, '已標記完成');
  }
}

/** Form fields commit on change (blur / Enter), so typing never loses focus. */
function onChange(ev: Event) {
  const el = ev.target as HTMLInputElement | HTMLSelectElement;
  if (el.id === 'ref-file') {
    const f = (el as HTMLInputElement).files?.[0];
    (el as HTMLInputElement).value = '';
    if (f) void f.text().then((t) => addReference(t.slice(0, SOURCE_LIMIT * 2), `本機檔案・${f.name}`));
    return;
  }
  if (el.dataset.tool) {
    const [k, f] = el.dataset.tool.split('.') as [keyof typeof tool, string | undefined];
    if (f) {
      const side = tool[k] as Record<string, unknown>;
      side[f] = f === 'unitType' ? el.value : Math.max(1, Math.round(Number(el.value) || 1));
      tool.matchup = null;
    } else {
      (tool as Record<string, unknown>)[k] = Math.max(1, Math.round(Number(el.value) || 1));
      tool.duel = null;
    }
    return render();
  }
  if (el.id === 'officer-filter') {
    officerFilter = el.value;
    delete selected.officers;
    return render();
  }
  if (el.id === 'project') {
    const p = store.load(el.value);
    if (p) openProject(p);
    return;
  }
  const num = () => Math.round(Number(el.value));
  const d = el.dataset;
  if (d.f) {
    const fid = selected.factions ?? sc()!.factions[0].id;
    return edit((p) => {
      const f = p.scenario!.factions.find((x) => x.id === fid)!;
      if (d.f === 'alliances') {
        f.alliances = [...(el as HTMLSelectElement).selectedOptions].map((o) => o.value);
        for (const other of p.scenario!.factions) if (other.id !== fid) {
          const has = f.alliances.includes(other.id);
          other.alliances = (other.alliances ?? []).filter((x) => x !== fid).concat(has ? [fid] : []);
        }
      } else (f as Record<string, unknown>)[d.f!] = el.value;
    });
  }
  if (d.c || d.pos || d.link) {
    const cid = selected.cities ?? sc()!.cities[0].id;
    if (d.link) return commit(setLink(project, cid, d.link, (el as HTMLInputElement).checked));
    return edit((p) => {
      if (d.pos) {
        p.positions[cid] = { ...(p.positions[cid] ?? { x: 50, y: 50 }), [d.pos]: Math.max(0, Math.min(100, num())) };
        return;
      }
      const c = p.scenario!.cities.find((x) => x.id === cid)! as unknown as Record<string, unknown>;
      if (d.c === 'name') c.name = el.value;
      else if (d.c === 'owner') c.owner = el.value || null;
      else c[d.c!] = Math.max(0, num());
    });
  }
  if (d.o || d.stat) {
    const oid = selected.officers;
    if (!oid) return;
    return edit((p) => {
      const o = p.scenario!.officers.find((x) => x.id === oid)! as unknown as Record<string, unknown>;
      if (d.stat) p.roster[oid].stats[d.stat as keyof typeof STAT_LABEL] = Math.max(1, Math.min(100, num()));
      else if (d.o === 'name') p.roster[oid].name = el.value;
      else if (d.o === 'portrait') p.roster[oid].portraitAssetId = el.value === '__url' ? './assets/' : el.value || undefined;
      else if (d.o === 'url:portrait') p.roster[oid].portraitAssetId = el.value.trim() || undefined;
      else if (d.o === 'faction') {
        o.faction = el.value || null;
        o.hidden = el.value ? undefined : true;
      } else if (d.o === 'city') o.city = el.value;
      else if (d.o === 'debutYear' || d.o === 'loyalty') o[d.o] = el.value === '' ? undefined : num();
      else o[d.o!] = num();
    });
  }
  if (d.bgm)
    return edit((p) => {
      const sp = p.scenario!;
      sp.bgm = { ...sp.bgm, [d.bgm!]: el.value };
      if (!el.value) delete sp.bgm[d.bgm!];
    });
  if (d.s)
    return edit((p) => {
      const sp = p.scenario! as unknown as Record<string, unknown>;
      sp[d.s!] = d.s === 'name' ? el.value : num();
      if (d.s === 'name') p.name = el.value || p.name;
    });
  if (d.rule)
    return edit((p) => {
      (p.rules as unknown as Record<string, unknown>)[d.rule!] = d.rule === 'lifespan' ? (el as HTMLInputElement).checked : Math.max(1, num());
    });
  if (d.ai)
    return edit((p) => {
      (p.ai as unknown as Record<string, number>)[d.ai!] = Number(el.value);
    });
}

function onSubmit(ev: SubmitEvent) {
  const form = ev.target as HTMLFormElement;
  ev.preventDefault();
  const v = (form.elements.namedItem(form.dataset.form === 'answer' ? 'v' : 'req') as HTMLInputElement).value;
  if (form.dataset.form === 'answer') answerCurrent(v.trim());
  else void expand(v);
}

async function detectLlm() {
  try {
    const res = await fetch('./api/llm/providers');
    if (!res.ok) return;
    const data = (await res.json()) as { ok?: boolean; activeId?: string; providers?: Array<{ id: string; name?: string; model?: string }> };
    const active = data.providers?.find((p) => p.id === data.activeId);
    if (!data.ok || !active) return;
    llm = serverLlm();
    llmName = `${active.name ?? active.id}${active.model ? ` · ${active.model}` : ''}`;
    render();
  } catch {
    /* no server: offline generator only */
  }
}

async function start() {
  store = (await RtkProjectStore.open()).store;
  // Opened from Battle Forge 工坊: ?project=<id> opens that work, ?new=1&name=… starts a new one.
  const q = new URLSearchParams(location.search);
  const last = q.get('project') ?? localStorage.getItem('bf.rtk.lastProject');
  const list = store.list();
  const p = q.has('new') ? store.create(q.get('name')?.trim() || undefined) : (last && store.load(last)) || (list[0] && store.load(list[0].id)) || store.draft();
  if (q.has('project') || q.has('new')) window.history.replaceState(null, '', location.pathname);
  for (const id of ['#steps', '#work', '#preview']) $(id).addEventListener('click', onClick);
  $('#work').addEventListener('change', onChange);
  $('#work').addEventListener('submit', onSubmit);
  $('#project').addEventListener('change', onChange);
  $('#new-project').addEventListener('click', () => openProject(store.draft()));
  $('#undo').addEventListener('click', undo);
  $('#delete-project').addEventListener('click', () => {
    if (!confirm(`刪除劇本「${project.name}」？這無法復原。`)) return;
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
  if (import.meta.env.DEV) (window as unknown as { __rtkStudio: unknown }).__rtkStudio = { get project() { return project; }, setLlm: (f: LlmCall, name = 'test') => ((llm = f), (llmName = name), render()), RTK194 };
}

void start();
