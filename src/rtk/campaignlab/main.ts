import {
  COMMAND_GROUPS,
  COMMAND_NAMES,
  CampaignEngine,
  type CampaignCommand,
  type CampaignCommandKind,
  type CampaignOfficer,
  type CampaignRules,
  type FactionAiOptions,
  type CampaignScenarioSpec,
  DEFAULT_TACTICS,
  DEFAULT_TERRAINS,
  DEFAULT_UNIT_TYPES,
  type RtkData,
  type PendingBattle,
  buildCampaignBattle,
  createCampaignState,
  finishBattleByAi,
  runAiFactions,
} from '@battle-forge/rtk-rules';
import { BgmPlayer, bgmFor } from '../../shared/assets.ts';
import { type FieldView, OUTCOME_REASON, mountFieldView } from '../fieldview/view.ts';
import { RTK194, RTK194_CITY_POS, RTK194_OFFICERS } from '../scenarios/rtk194.ts';
import { PLAYTEST_KEY, type PlaytestBundle } from '../studio/model.ts';
import { CAMPAIGN_194, CAMPAIGN_DATA, CITY_POS } from './scenario.ts';

interface LabScenario {
  spec: CampaignScenarioSpec;
  data: RtkData;
  pos: Record<string, { x: number; y: number }>;
  rules?: Partial<CampaignRules>;
  ai?: FactionAiOptions;
}
const SCENARIOS: LabScenario[] = [
  { spec: RTK194, data: { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: RTK194_OFFICERS }, pos: RTK194_CITY_POS },
  { spec: CAMPAIGN_194, data: CAMPAIGN_DATA, pos: CITY_POS },
];
/** 群雄劇本工坊「試玩」hands its project over through localStorage and ?custom=1. */
/** A single-file export carries its scenario in window.__BF_EMBEDDED_GAME__. */
const embeddedGame = (window as unknown as { __BF_EMBEDDED_GAME__?: { kind: string; bundle: PlaytestBundle } }).__BF_EMBEDDED_GAME__;
const isEmbedded = embeddedGame?.kind === 'rtk';
function customScenario(): LabScenario | null {
  if (!isEmbedded && !new URLSearchParams(location.search).has('custom')) return null;
  try {
    const b = isEmbedded ? embeddedGame!.bundle : (JSON.parse(localStorage.getItem(PLAYTEST_KEY) ?? 'null') as PlaytestBundle | null);
    if (!b?.spec) return null;
    const data = { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: b.roster };
    createCampaignState(b.spec, data);
    return { spec: { ...b.spec, name: isEmbedded ? b.name : `【工坊】${b.name}` }, data, pos: b.positions, rules: b.rules, ai: b.ai };
  } catch (err) {
    console.warn('custom scenario failed to load', err);
    return null;
  }
}
const custom = customScenario();
// An exported game plays only its own scenario.
if (custom && isEmbedded) SCENARIOS.splice(0, SCENARIOS.length, custom);
else if (custom) SCENARIOS.unshift(custom);
let scenarioIndex = 0;
/** 「親自指揮戰鬥」: battles the player takes part in open on the hex map. */
const manualBattles = () => document.querySelector<HTMLInputElement>('#manual')?.checked ?? true;
let playAs = SCENARIOS[0].spec.playerFaction;
const pos = () => SCENARIOS[scenarioIndex].pos;
function newEngine() {
  const sc = SCENARIOS[scenarioIndex];
  return new CampaignEngine(createCampaignState({ ...sc.spec, playerFaction: playAs }, sc.data), sc.data, { rules: sc.rules, manualBattles: manualBattles() });
}
/** Headlines worth showing from computer turns; routine domestic work stays out of the log. */
const NEWS = /攻下|進攻|佔領|被俘|病逝|繼承|滅亡|自立|稱帝|離開|加入|出山|投奔|投效|同盟|停戰|反目|勸降|水災|疫病|逃亡|斷交|借兵/;
const news: string[] = [];

const GROUP_NAMES = { domestic: '內政', military: '軍事', personnel: '人事', diplomacy: '外交', scheme: '計略' } as const;
type Group = keyof typeof GROUP_NAMES;

let engine = newEngine();
const me = () => engine.state.playerFaction;
let selectedCity = engine.citiesOf(me())[0]?.id ?? Object.keys(engine.state.cities)[0];
let group: Group = 'domestic';
let kind: CampaignCommandKind = 'develop';
let message = '';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const mapEl = $<HTMLDivElement>('#map');
const cityEl = $<HTMLDivElement>('#city');
const officersEl = $<HTMLDivElement>('#officers');
const cmdEl = $<HTMLDivElement>('#command');
const logEl = $<HTMLUListElement>('#log');
const headEl = $<HTMLDivElement>('#head');

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function factionName(id: string | null) {
  return id ? (engine.state.factions[id]?.name ?? id) : '空城';
}
function factionColor(id: string | null) {
  return id ? (engine.state.factions[id]?.color ?? '#888') : '#77746c';
}

function renderMap() {
  const s = engine.state;
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const c of Object.values(s.cities)) {
    for (const a of c.adjacent) {
      const k = [c.id, a].sort().join('-');
      if (seen.has(k)) continue;
      seen.add(k);
      const p = pos()[c.id];
      const q = pos()[a];
      lines.push(`<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" />`);
    }
  }
  const nodes = Object.values(s.cities).map((c) => {
    const p = pos()[c.id];
    const sel = c.id === selectedCity;
    return `<g class="node" data-city="${c.id}">
      <circle cx="${p.x}" cy="${p.y}" r="${sel ? 3.4 : 2.8}" fill="${factionColor(c.owner)}" stroke="${sel ? '#ffd24a' : '#1b1b1b'}" stroke-width="${sel ? 0.9 : 0.5}" />
      <text x="${p.x}" y="${p.y + 6.2}" text-anchor="middle">${esc(c.name)}</text>
      ${me() && c.owner === me() ? `<text class="left" x="${p.x}" y="${p.y + 1}" text-anchor="middle">${engine.commandsLeft(c.id)}</text>` : ''}
    </g>`;
  });
  mapEl.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet"><g class="links">${lines.join('')}</g>${nodes.join('')}</svg>
    <div class="legend">${Object.values(s.factions)
      .filter((f) => f.alive)
      .map((f) => `<span><i style="background:${f.color}"></i>${esc(f.name)}（${engine.citiesOf(f.id).length}）</span>`)
      .join('')}<span><i style="background:#77746c"></i>空城</span></div>`;
  mapEl.querySelectorAll<SVGGElement>('.node').forEach((n) =>
    n.addEventListener('click', () => {
      selectedCity = n.dataset.city!;
      message = '';
      render();
    }),
  );
}

function stat(label: string, value: string | number) {
  return `<div><span>${label}</span><b>${value}</b></div>`;
}

function renderCity() {
  const c = engine.city(selectedCity);
  const gov = c.governor ? engine.officer(c.governor).name : '—';
  cityEl.innerHTML = `<h2>${esc(c.name)} <small style="color:${factionColor(c.owner)}">${esc(factionName(c.owner))}</small></h2>
    <div class="stats">
      ${stat('太守', gov)}${stat('人口', c.population.toLocaleString())}${stat('民忠', c.loyalty)}
      ${stat('金', c.gold)}${stat('糧', c.food)}${stat('兵', c.troops)}
      ${stat('農業', `${c.agriculture}/${c.agricultureMax}`)}${stat('商業', `${c.commerce}/${c.commerceMax}`)}${stat('治水', c.floodControl)}
      ${stat('城防', `${c.defense}/${c.defenseMax}`)}${stat('訓練', c.training)}${stat('本月指令', c.owner === me() ? `剩 ${engine.commandsLeft(c.id)}` : '—')}
    </div>`;
}

function officerRow(o: CampaignOfficer, extra = '') {
  const s = o.stats;
  const age = engine.age(o);
  return `<tr class="${o.acted ? 'acted' : ''}"><td>${esc(o.name)}${o.id === engine.state.factions[o.faction ?? '']?.ruler ? '★' : ''}</td>
    <td>${s.lead}</td><td>${s.war}</td><td>${s.int}</td><td>${s.pol}</td><td>${s.cha}</td><td>${o.status === 'serving' ? o.loyalty : '—'}</td><td>${age}</td><td>${extra}</td></tr>`;
}

function renderOfficers() {
  const c = engine.city(selectedCity);
  const serving = c.owner ? engine.officersIn(c.id, c.owner) : [];
  const free = engine.freeOfficersIn(c.id);
  const prisoners = engine.prisonersIn(c.id);
  const head = '<tr><th>武將</th><th>統</th><th>武</th><th>智</th><th>政</th><th>魅</th><th>忠</th><th>歲</th><th></th></tr>';
  officersEl.innerHTML = `<table>${head}
    ${serving.map((o) => officerRow(o, o.acted ? '已行動' : '')).join('')}
    ${free.map((o) => officerRow(o, '在野')).join('')}
    ${prisoners.map((o) => officerRow(o, `俘虜（${esc(factionName(o.faction))}）`)).join('')}
  </table>${serving.length + free.length + prisoners.length ? '' : '<p class="muted">沒有武將</p>'}`;
}

/** Officers of the player in the selected city who can still act. */
function readyOfficers() {
  return engine.officersIn(selectedCity, me()).filter((o) => !o.acted);
}

function options(items: Array<[string, string]>) {
  return items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
}

function officerSelect(name: string, list: CampaignOfficer[]) {
  return list.length ? `<label>${name === 'officer' ? '執行武將' : '對象'}<select name="${name}">${options(list.map((o) => [o.id, o.name]))}</select></label>` : '';
}

function cityTargetSelect(filter: (id: string) => boolean) {
  const c = engine.city(selectedCity);
  const list = c.adjacent.filter(filter).map((id) => [id, `${engine.city(id).name}（${factionName(engine.city(id).owner)}）`] as [string, string]);
  return list.length ? `<label>目標城<select name="target">${options(list)}</select></label>` : '';
}

function factionSelect(name: string, label: string) {
  const list = Object.values(engine.state.factions)
    .filter((f) => f.alive && f.id !== me())
    .map((f) => [f.id, f.name] as [string, string]);
  return `<label>${label}<select name="${name}">${options(list)}</select></label>`;
}

const num = (name: string, label: string, value: number) => `<label>${label}<input type="number" name="${name}" value="${value}" min="0" step="100" /></label>`;

function commandForm(): string {
  const c = engine.city(selectedCity);
  const ready = readyOfficers();
  const mine = (id: string) => engine.city(id).owner === me();
  const enemy = (id: string) => !!engine.city(id).owner && engine.city(id).owner !== me();
  switch (kind) {
    case 'develop':
    case 'commerce':
    case 'floodControl':
    case 'fortify':
    case 'train':
    case 'search':
      return officerSelect('officer', ready);
    case 'giveRice':
      return officerSelect('officer', ready) + num('amount', '糧食', Math.min(2000, c.food));
    case 'draft':
      return officerSelect('officer', ready) + num('amount', '兵數', Math.min(2000, Math.floor(c.population / 10)));
    case 'moveOfficer':
      return officerSelect('officer', ready) + cityTargetSelect(mine);
    case 'transport':
      return officerSelect('officer', ready) + cityTargetSelect(mine) + num('gold', '金', 0) + num('food', '糧', 0) + num('troops', '兵', 0);
    case 'march':
      return `<fieldset><legend>出征武將（最多 5 名）</legend>${ready
        .map((o) => `<label class="check"><input type="checkbox" name="officers" value="${o.id}" />${esc(o.name)}</label>`)
        .join('')}</fieldset>${cityTargetSelect((id) => !mine(id))}${num('troops', '兵', Math.min(5000, c.troops))}${num('food', '糧', Math.min(3000, c.food))}`;
    case 'recruit': {
      const targets = [
        ...engine.freeOfficersIn(c.id),
        ...engine.prisonersIn(c.id).filter((p) => p.faction === me()),
        ...c.adjacent.flatMap((id) => {
          const n = engine.city(id);
          return n.owner && n.owner !== me() ? engine.officersIn(id, n.owner) : [];
        }),
      ];
      return officerSelect('officer', ready) + officerSelect('target', targets);
    }
    case 'reward':
      return officerSelect('officer', ready) + officerSelect('target', engine.officersIn(c.id, me()).filter((o) => o.id !== engine.state.factions[me()].ruler));
    case 'appoint':
      return officerSelect('target', engine.officersIn(c.id, me()));
    case 'release':
    case 'execute':
      return officerSelect('target', engine.prisonersIn(c.id).filter((p) => p.faction === me()));
    case 'alliance':
    case 'truce':
    case 'demandSurrender':
      return officerSelect('officer', ready) + factionSelect('faction', '對象勢力');
    case 'rumor':
    case 'incite':
      return officerSelect('officer', ready) + cityTargetSelect(enemy);
    case 'sowDiscord':
      return (
        officerSelect('officer', ready) +
        officerSelect(
          'target',
          c.adjacent.flatMap((id) => {
            const n = engine.city(id);
            return n.owner && n.owner !== me() ? engine.officersIn(id, n.owner) : [];
          }),
        )
      );
    case 'rivalry':
      return officerSelect('officer', ready) + factionSelect('faction', '挑撥') + factionSelect('against', '對付');
    case 'endMonth':
    case 'fight':
      return '';
  }
}

function renderCommand() {
  const c = engine.city(selectedCity);
  if (engine.state.outcome) {
    const o = engine.state.outcome;
    cmdEl.innerHTML = `<p class="big">${o.reason === 'unified' ? `${esc(factionName(o.winner))}統一天下` : `${esc(factionName(me()))}滅亡`}</p><button id="restart">重新開始</button>`;
    $('#restart').addEventListener('click', restart);
    return;
  }
  if (!me()) {
    cmdEl.innerHTML = '<p class="muted">觀戰模式：所有勢力都由電腦操作。按「結束本月」或「快轉一年」推進。</p>';
    return;
  }
  if (c.owner !== me()) {
    cmdEl.innerHTML = `<p class="muted">這不是你的城。選擇${esc(factionName(me()))}的城下達指令。</p>${message ? `<p class="msg">${esc(message)}</p>` : ''}`;
    return;
  }
  const tabs = (Object.keys(GROUP_NAMES) as Group[])
    .map((g) => `<button data-group="${g}" class="${g === group ? 'on' : ''}">${GROUP_NAMES[g]}</button>`)
    .join('');
  const kinds = COMMAND_GROUPS[group].map((k) => `<button data-kind="${k}" class="${k === kind ? 'on' : ''}">${COMMAND_NAMES[k]}</button>`).join('');
  const left = engine.commandsLeft(c.id);
  cmdEl.innerHTML = `<div class="tabs">${tabs}</div><div class="kinds">${kinds}</div>
    <form id="cmd-form">${commandForm()}<button type="submit" ${left ? '' : 'disabled'}>執行${COMMAND_NAMES[kind]}</button></form>
    ${left ? '' : '<p class="muted">這座城本月的指令已用完。</p>'}
    ${message ? `<p class="msg">${esc(message)}</p>` : ''}`;
  cmdEl.querySelectorAll<HTMLButtonElement>('[data-group]').forEach((b) =>
    b.addEventListener('click', () => {
      group = b.dataset.group as Group;
      kind = COMMAND_GROUPS[group][0];
      message = '';
      renderCommand();
    }),
  );
  cmdEl.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      kind = b.dataset.kind as CampaignCommandKind;
      message = '';
      renderCommand();
    }),
  );
  $<HTMLFormElement>('#cmd-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submit(new FormData(e.target as HTMLFormElement));
  });
}

function submit(f: FormData) {
  const str = (k: string) => String(f.get(k) ?? '');
  const n = (k: string) => Number(f.get(k) ?? 0);
  const city = selectedCity;
  let cmd: CampaignCommand;
  switch (kind) {
    case 'giveRice':
    case 'draft':
      cmd = { kind, city, officer: str('officer'), amount: n('amount') };
      break;
    case 'march':
      cmd = { kind, city, officers: f.getAll('officers').map(String), target: str('target'), troops: n('troops'), food: n('food') };
      break;
    case 'transport':
      cmd = { kind, city, officer: str('officer'), target: str('target'), gold: n('gold'), food: n('food'), troops: n('troops') };
      break;
    case 'moveOfficer':
    case 'recruit':
    case 'reward':
    case 'rumor':
    case 'incite':
    case 'sowDiscord':
      cmd = { kind, city, officer: str('officer'), target: str('target') } as CampaignCommand;
      break;
    case 'appoint':
    case 'release':
    case 'execute':
      cmd = { kind, city, target: str('target') };
      break;
    case 'alliance':
    case 'truce':
    case 'demandSurrender':
      cmd = { kind, city, officer: str('officer'), faction: str('faction') };
      break;
    case 'rivalry':
      cmd = { kind, city, officer: str('officer'), faction: str('faction'), against: str('against') };
      break;
    default:
      cmd = { kind, city, officer: str('officer') } as CampaignCommand;
  }
  const before = engine.state.log.length;
  const r = engine.dispatch(cmd);
  message = r.ok ? (engine.state.log.slice(before).join('　') || '完成') : `無法執行：${r.reason}`;
  if (r.ok) news.push(...engine.state.log.slice(before));
  if (r.ok && cmd.kind === 'march' && engine.city(cmd.target).owner === me()) selectedCity = cmd.target;
  render();
  if (r.ok && engine.pendingBattles().length) fightPending(() => {
    if (cmd.kind === 'march' && engine.city(cmd.target).owner === me()) selectedCity = cmd.target;
    render();
  });
}

function renderHead() {
  const s = engine.state;
  if (!me()) {
    headEl.textContent = `${s.year} 年 ${s.month} 月　觀戰中　存活勢力 ${Object.values(s.factions).filter((f) => f.alive).length}`;
    return;
  }
  const mine = engine.citiesOf(me());
  const gold = mine.reduce((a, c) => a + c.gold, 0);
  const food = mine.reduce((a, c) => a + c.food, 0);
  const troops = mine.reduce((a, c) => a + c.troops, 0);
  headEl.textContent = `${s.year} 年 ${s.month} 月　${factionName(me())}：城 ${mine.length}　金 ${gold}　糧 ${food}　兵 ${troops}`;
}

function renderLog() {
  logEl.innerHTML = news
    .slice(-80)
    .map((m) => `<li>${esc(m)}</li>`)
    .join('');
  logEl.scrollTop = logEl.scrollHeight;
}

const bgm = new BgmPlayer();
const sceneBgm = () => SCENARIOS[scenarioIndex].spec.bgm;
function render() {
  if (layer.hidden) bgm.play(bgmFor(sceneBgm(), 'map'));
  renderHead();
  renderMap();
  renderCity();
  renderOfficers();
  renderCommand();
  renderLog();
}

function restart() {
  view?.destroy();
  view = null;
  onField = null;
  layer.hidden = true;
  monthsLeft = 0;
  aiMoved = false;
  engine = newEngine();
  selectedCity = engine.citiesOf(me())[0]?.id ?? Object.keys(engine.state.cities)[0];
  message = '';
  news.length = 0;
  render();
}

/** Months still to play from 「結束本月」/「快轉一年」, and whether the computer already moved this month. */
let monthsLeft = 0;
let aiMoved = false;

/** Computer factions take their turns, the player fights any battles they started, then the month ends. */
function advance(months: number) {
  if (battleOpen()) return;
  monthsLeft = months;
  stepMonths();
}

function stepMonths() {
  const sc = SCENARIOS[scenarioIndex];
  while (monthsLeft > 0 && !engine.state.outcome) {
    if (!aiMoved) {
      const before = engine.state.log.length;
      runAiFactions(engine, sc.ai);
      aiMoved = true;
      news.push(...engine.state.log.slice(before).filter((l) => NEWS.test(l)));
    }
    if (engine.pendingBattles().length) {
      render();
      return fightPending(stepMonths);
    }
    if (engine.state.outcome) break;
    const before = engine.state.log.length;
    engine.dispatch({ kind: 'endMonth' });
    news.push(...engine.state.log.slice(before).filter((l) => NEWS.test(l)));
    aiMoved = false;
    monthsLeft--;
  }
  monthsLeft = 0;
  message = '';
  render();
}

// ---- Battles on the hex map ----
const layer = $<HTMLDivElement>('#battle-layer');
const battleRoot = $<HTMLDivElement>('#battle-root');
const battleTitle = $<HTMLDivElement>('#battle-title');
const battleResult = $<HTMLDivElement>('#battle-result');
let view: FieldView | null = null;
const battleOpen = () => !layer.hidden;

/** Fight every pending battle in turn, then call `done`. */
/** The battle on screen, so a save made mid-battle can record it. */
let onField: { id: number; battle: ReturnType<typeof buildCampaignBattle> } | null = null;

function fightPending(done: () => void, resumeLog: unknown[] = []) {
  const p = engine.pendingBattles()[0];
  if (!p) return done();
  const input = engine.pendingBattleInput(p.id);
  if (!input) {
    // The march no longer leads to a fight (the city emptied or changed hands): settle it at once.
    settle(p, []);
    return fightPending(done);
  }
  const battle = buildCampaignBattle(input, engine.data);
  for (const c of resumeLog) if (battle.engine.state.outcome || !battle.engine.dispatch(c as never).ok) break;
  onField = { id: p.id, battle };
  const human = p.attacker === me() ? 'attacker' : 'defender';
  const army = (f: string) => { const n = factionName(f); return n.endsWith("軍") ? n : `${n}軍`; };
  const names = { attacker: army(p.attacker), defender: army(input.defender!.faction) };
  const target = engine.city(p.target);
  battleTitle.innerHTML = `<b>${esc(target.name)}之戰</b>　${esc(names.attacker)}進攻 ${esc(names.defender)}　<span class="muted">你指揮${human === 'attacker' ? '攻方' : '守方'}${input.defense > 0 ? '・攻城戰' : '・野戰'}</span>`;
  battleResult.innerHTML = '';
  layer.hidden = false;
  bgm.play(bgmFor(sceneBgm(), input.defense > 0 ? 'siege' : 'battle'));
  view = mountFieldView(battleRoot, {
    battle,
    human,
    sideNames: names,
    extraButtons: [{ id: 'save', label: '存檔', onClick: openSaves }, { id: 'auto', label: '交給電腦打完', onClick: () => {
      finishBattleByAi(battle);
      view?.draw();
    } }],
    onOutcome: (b) => {
      const o = b.engine.state.outcome!;
      const won = o.winner === human;
      bgm.play(bgmFor(sceneBgm(), won ? 'victory' : 'defeat'));
      battleResult.innerHTML = `<span class="big">${won ? '勝利' : '敗北'}</span>　${esc(OUTCOME_REASON[o.reason] ?? o.reason)}　<button id="battle-back">返回大地圖</button>`;
      $('#battle-back').addEventListener('click', () => {
        settle(p, b.engine.log);
        view?.destroy();
        view = null;
        onField = null;
        layer.hidden = true;
        fightPending(done);
      });
    },
  });
}

function settle(p: PendingBattle, log: unknown[]) {
  const before = engine.state.log.length;
  const r = engine.dispatch({ kind: 'fight', battle: p.id, log });
  // A log that no longer fits (should not happen) falls back to the computer fighting it.
  if (!r.ok) engine.dispatch({ kind: 'fight', battle: p.id, log: [] });
  news.push(...engine.state.log.slice(before));
}

// ---- Saves: three slots per scenario, the whole campaign state (plus a battle in progress) ----
const SAVE_FORMAT = 1;
interface CampaignSaveRecord {
  formatVersion: number;
  scenarioId: string;
  scenarioName: string;
  playAs: string;
  manual: boolean;
  state: ReturnType<CampaignEngine['snapshot']>;
  /** Computer factions already moved this month (the month is waiting for battles). */
  aiMoved: boolean;
  /** A battle left part-way: its pending id and the field commands so far. */
  battle?: { id: number; log: unknown[] };
  savedAt: number;
}
const saveKey = (i: number) => `bf.rtk.campaign.v1.${SCENARIOS[scenarioIndex].spec.id}.slot${i}`;
function peekCampaignSave(i: number): CampaignSaveRecord | null {
  try {
    const r = JSON.parse(localStorage.getItem(saveKey(i)) ?? 'null') as CampaignSaveRecord | null;
    return r && r.formatVersion <= SAVE_FORMAT && r.scenarioId === SCENARIOS[scenarioIndex].spec.id ? r : null;
  } catch {
    return null;
  }
}
function writeCampaignSave(i: number) {
  const rec: CampaignSaveRecord = {
    formatVersion: SAVE_FORMAT,
    scenarioId: SCENARIOS[scenarioIndex].spec.id,
    scenarioName: SCENARIOS[scenarioIndex].spec.name,
    playAs: me(),
    manual: manualBattles(),
    state: engine.snapshot(),
    aiMoved,
    battle: onField && !onField.battle.engine.state.outcome ? { id: onField.id, log: structuredClone(onField.battle.engine.log) } : undefined,
    savedAt: Date.now(),
  };
  try {
    localStorage.setItem(saveKey(i), JSON.stringify(rec));
    return true;
  } catch {
    return false;
  }
}
function loadCampaignSave(rec: CampaignSaveRecord) {
  const sc = SCENARIOS[scenarioIndex];
  view?.destroy();
  view = null;
  onField = null;
  layer.hidden = true;
  playAs = rec.playAs;
  factionSel.value = playAs;
  $<HTMLInputElement>('#manual').checked = rec.manual;
  engine = new CampaignEngine(rec.state, sc.data, { rules: sc.rules, manualBattles: rec.manual });
  aiMoved = rec.aiMoved;
  monthsLeft = 0;
  selectedCity = engine.citiesOf(me())[0]?.id ?? Object.keys(engine.state.cities)[0];
  message = '已讀取存檔';
  news.length = 0;
  news.push(...engine.state.log.slice(-30).filter((l) => NEWS.test(l)));
  render();
  if (engine.pendingBattles().length) {
    // Carry on: battles the computer started finish the month; the player's own march just returns to the map.
    const after = aiMoved
      ? () => {
          monthsLeft = 1;
          stepMonths();
        }
      : render;
    const log = rec.battle && rec.battle.id === engine.pendingBattles()[0].id ? rec.battle.log : [];
    fightPending(after, log);
  }
}
const saveDialog = $<HTMLDivElement>('#save-dialog');
function openSaves() {
  const when = (t: number) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const rows = [1, 2, 3]
    .map((i) => {
      const r = peekCampaignSave(i);
      const what = r
        ? `${r.state.year} 年 ${r.state.month} 月　${esc(factionName(r.playAs) || '觀戰')}${r.battle ? '　<span class="msg">戰鬥中</span>' : ''}　<span class="muted">${when(r.savedAt)}</span>`
        : '<span class="muted">空</span>';
      return `<tr><td>存檔 ${i}</td><td>${what}</td><td><button data-save="${i}">存到這裡</button> <button data-load="${i}" ${r ? '' : 'disabled'}>讀取</button> <button data-del="${i}" ${r ? '' : 'disabled'}>刪除</button></td></tr>`;
    })
    .join('');
  saveDialog.innerHTML = `<div class="save-card"><h2>存檔／讀檔　<small class="muted">${esc(SCENARIOS[scenarioIndex].spec.name)}</small></h2>
    <table>${rows}</table>
    <p class="muted">存下整個戰役（含這個月還沒打的仗；在戰場上存會連戰鬥進度一起存）。</p>
    <p class="msg" id="save-msg"></p><button id="save-close">關閉</button></div>`;
  saveDialog.hidden = false;
}
saveDialog.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  if (el.id === 'save-close' || el === saveDialog) {
    saveDialog.hidden = true;
    return;
  }
  const b = el.closest<HTMLButtonElement>('button');
  if (!b) return;
  if (b.dataset.save) {
    const i = Number(b.dataset.save);
    if (peekCampaignSave(i) && !confirm(`覆蓋存檔 ${i}？`)) return;
    const ok = writeCampaignSave(i);
    openSaves();
    $('#save-msg').textContent = ok ? `已存到存檔 ${i}` : '存檔失敗（瀏覽器空間不足或被封鎖）';
  } else if (b.dataset.load) {
    const r = peekCampaignSave(Number(b.dataset.load));
    if (!r || (engine.log.length && !confirm('讀取存檔會放棄目前沒存的進度，確定？'))) return;
    saveDialog.hidden = true;
    loadCampaignSave(r);
  } else if (b.dataset.del) {
    const i = Number(b.dataset.del);
    if (!confirm(`刪除存檔 ${i}？`)) return;
    localStorage.removeItem(saveKey(i));
    openSaves();
  }
});
$('#save-btn').addEventListener('click', openSaves);
{
  const b = $<HTMLButtonElement>('#bgm-btn');
  const show = () => (b.textContent = bgm.muted ? '♪ 音樂：關' : '♪ 音樂：開');
  show();
  b.addEventListener('click', () => {
    bgm.setMuted(!bgm.muted);
    show();
  });
}

$('#end-month').addEventListener('click', () => advance(1));
$('#year').addEventListener('click', () => advance(12));
$('#restart-btn').addEventListener('click', restart);

const scenarioSel = $<HTMLSelectElement>('#scenario');
const factionSel = $<HTMLSelectElement>('#faction');
function fillFactions() {
  const sc = SCENARIOS[scenarioIndex].spec;
  factionSel.innerHTML = options([...sc.factions.map((f) => [f.id, f.name] as [string, string]), ['', '觀戰（電腦對電腦）']]);
  factionSel.value = playAs;
}
if (isEmbedded && custom) {
  scenarioSel.hidden = true;
  document.title = custom.spec.name;
  $('h1').textContent = custom.spec.name;
}
scenarioSel.innerHTML = options(SCENARIOS.map((sc, i) => [String(i), sc.spec.name]));
scenarioSel.addEventListener('change', () => {
  scenarioIndex = Number(scenarioSel.value);
  playAs = SCENARIOS[scenarioIndex].spec.playerFaction;
  fillFactions();
  restart();
});
$<HTMLInputElement>('#manual').addEventListener('change', restart);
factionSel.addEventListener('change', () => {
  playAs = factionSel.value;
  restart();
});
fillFactions();

if (import.meta.env.DEV) (window as unknown as { __campaign: unknown }).__campaign = { get engine() { return engine; }, render };

render();
