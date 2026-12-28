import {
  COMMAND_GROUPS,
  COMMAND_NAMES,
  CampaignEngine,
  type CampaignCommand,
  type CampaignCommandKind,
  type CampaignOfficer,
  createCampaignState,
} from '@battle-forge/rtk-rules';
import { CAMPAIGN_194, CAMPAIGN_DATA, CITY_POS } from './scenario.ts';

const GROUP_NAMES = { domestic: '內政', military: '軍事', personnel: '人事', diplomacy: '外交', scheme: '計略' } as const;
type Group = keyof typeof GROUP_NAMES;

let engine = new CampaignEngine(createCampaignState(CAMPAIGN_194, CAMPAIGN_DATA), CAMPAIGN_DATA);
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
      const p = CITY_POS[c.id];
      const q = CITY_POS[a];
      lines.push(`<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" />`);
    }
  }
  const nodes = Object.values(s.cities).map((c) => {
    const p = CITY_POS[c.id];
    const sel = c.id === selectedCity;
    return `<g class="node" data-city="${c.id}">
      <circle cx="${p.x}" cy="${p.y}" r="${sel ? 4.6 : 3.8}" fill="${factionColor(c.owner)}" stroke="${sel ? '#ffd24a' : '#1b1b1b'}" stroke-width="${sel ? 0.9 : 0.5}" />
      <text x="${p.x}" y="${p.y + 8}" text-anchor="middle">${esc(c.name)}</text>
      ${c.owner === me() ? `<text class="left" x="${p.x}" y="${p.y + 1.2}" text-anchor="middle">${engine.commandsLeft(c.id)}</text>` : ''}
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
      return '';
  }
}

function renderCommand() {
  const c = engine.city(selectedCity);
  if (engine.state.outcome) {
    const o = engine.state.outcome;
    cmdEl.innerHTML = `<p class="big">${o.reason === 'unified' ? `${esc(factionName(o.winner))}統一天下` : '劉備軍滅亡'}</p><button id="restart">重新開始</button>`;
    $('#restart').addEventListener('click', restart);
    return;
  }
  if (c.owner !== me()) {
    cmdEl.innerHTML = `<p class="muted">這不是你的城。選擇綠色的城下達指令。</p>${message ? `<p class="msg">${esc(message)}</p>` : ''}`;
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
  if (r.ok && cmd.kind === 'march' && engine.city(cmd.target).owner === me()) selectedCity = cmd.target;
  render();
}

function renderHead() {
  const s = engine.state;
  const mine = engine.citiesOf(me());
  const gold = mine.reduce((a, c) => a + c.gold, 0);
  const food = mine.reduce((a, c) => a + c.food, 0);
  const troops = mine.reduce((a, c) => a + c.troops, 0);
  headEl.textContent = `${s.year} 年 ${s.month} 月　${factionName(me())}：城 ${mine.length}　金 ${gold}　糧 ${food}　兵 ${troops}`;
}

function renderLog() {
  logEl.innerHTML = engine.state.log
    .slice(-60)
    .map((m) => `<li>${esc(m)}</li>`)
    .join('');
  logEl.scrollTop = logEl.scrollHeight;
}

function render() {
  renderHead();
  renderMap();
  renderCity();
  renderOfficers();
  renderCommand();
  renderLog();
}

function restart() {
  engine = new CampaignEngine(createCampaignState(CAMPAIGN_194, CAMPAIGN_DATA), CAMPAIGN_DATA);
  selectedCity = engine.citiesOf(me())[0].id;
  message = '';
  render();
}

$('#end-month').addEventListener('click', () => {
  const before = engine.state.log.length;
  engine.dispatch({ kind: 'endMonth' });
  message = engine.state.log.slice(before).join('　');
  render();
});
$('#restart-btn').addEventListener('click', restart);

if (import.meta.env.DEV) (window as unknown as { __campaign: unknown }).__campaign = { get engine() { return engine; }, render };

render();
