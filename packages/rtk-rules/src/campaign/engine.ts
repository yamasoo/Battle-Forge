import { type EventAction, EventRunner, type EventSignal, type EventTrigger, matchParams, validateEvents } from '@battle-forge/eventkit';
import { TurnRng } from '@battle-forge/turnkit';
import { DuelSession, defaultDuelPolicy } from '../duel.ts';
import type { RtkData } from '../types.ts';
import { type BattleResolver, type CampaignBattleInput, type CampaignBattleResult, autoResolveBattle, replayCampaignBattle } from './battle.ts';
import {
  COMMAND_NAMES,
  type CampaignCity,
  type CampaignCommand,
  type CampaignFaction,
  type CampaignOfficer,
  type CampaignRules,
  type CampaignScenarioSpec,
  type CampaignState,
  CAMPAIGN_ACTIONS,
  CAMPAIGN_TRIGGERS,
  DEFAULT_CAMPAIGN_RULES,
  type EventRequirements,
  type OfficerStatus,
  type PendingBattle,
} from './types.ts';

export type CommandResult = { ok: true; message: string } | { ok: false; reason: string };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const clone = <T>(v: T): T => structuredClone(v);

/** Build the starting state from a scenario and the officer roster. */
export function createCampaignState(spec: CampaignScenarioSpec, data: RtkData): CampaignState {
  const issues = validateEvents(spec.events ?? [], { triggers: CAMPAIGN_TRIGGERS, actions: CAMPAIGN_ACTIONS });
  if (issues.length) throw new Error(`scenario ${spec.id} events: ${issues.map((i) => `${i.eventId}: ${i.message}`).join('; ')}`);
  const factions: Record<string, CampaignFaction> = {};
  for (const f of spec.factions) {
    factions[f.id] = { id: f.id, name: f.name, color: f.color, ruler: f.ruler, alive: true, relations: {} };
  }
  for (const f of spec.factions) {
    for (const g of spec.factions) {
      if (f.id !== g.id) factions[f.id].relations[g.id] = { alliance: f.alliances?.includes(g.id) || g.alliances?.includes(f.id) ? 12 : 0, truce: 0 };
    }
  }
  const cities: Record<string, CampaignCity> = {};
  for (const c of spec.cities) cities[c.id] = { ...c, owner: c.owner ?? null, governor: c.governor ?? null, commandsUsed: 0, adjacent: [...c.adjacent] };
  for (const c of Object.values(cities)) {
    for (const a of c.adjacent) {
      if (!cities[a]) throw new Error(`city ${c.id}: unknown neighbour ${a}`);
      if (!cities[a].adjacent.includes(c.id)) cities[a].adjacent.push(c.id);
    }
  }
  const officers: Record<string, CampaignOfficer> = {};
  for (const o of spec.officers) {
    const base = data.officers[o.id];
    if (!base) throw new Error(`unknown officer ${o.id}`);
    if (!cities[o.city]) throw new Error(`officer ${o.id}: unknown city ${o.city}`);
    const debutYear = o.debutYear ?? o.born + 16;
    const faction = o.faction ?? null;
    if (faction && !factions[faction]) throw new Error(`officer ${o.id}: unknown faction ${faction}`);
    if (faction && debutYear > spec.startYear) throw new Error(`officer ${o.id} serves ${faction} but debuts in ${debutYear}; set debutYear or remove the faction`);
    const status = debutYear > spec.startYear ? 'unborn' : faction ? 'serving' : 'free';
    officers[o.id] = {
      id: o.id,
      name: base.name,
      stats: { ...base.stats },
      status,
      faction: status === 'serving' ? faction : null,
      city: o.city,
      loyalty: o.loyalty ?? 80,
      affinity: o.affinity ?? 75,
      born: o.born,
      debutYear,
      deathYear: o.deathYear,
      hidden: o.hidden ?? status === 'free',
      kin: o.kin ?? [],
      acted: false,
    };
  }
  for (const f of Object.values(factions)) {
    const r = officers[f.ruler];
    if (!r || r.faction !== f.id) throw new Error(`faction ${f.id}: ruler ${f.ruler} must serve it`);
    r.loyalty = 100;
  }
  for (const c of Object.values(cities)) {
    if (!c.governor && c.owner) {
      const here = Object.values(officers).filter((o) => o.status === 'serving' && o.faction === c.owner && o.city === c.id);
      c.governor = pickGovernor(factions[c.owner], here)?.id ?? null;
    }
  }
  return {
    year: spec.startYear,
    month: spec.startMonth,
    playerFaction: spec.playerFaction,
    factions,
    cities,
    officers,
    rngState: (spec.seed ?? 194) >>> 0,
    log: [],
    battles: [],
    eventSpecs: structuredClone(spec.events ?? []),
    events: { flags: [], fired: [] },
    outcome: null,
  };
}

/** True when the game state still matches an event's preconditions. */
export function requirementsHold(state: CampaignState, req: EventRequirements | undefined): boolean {
  if (!req) return true;
  if (req.factionAlive?.some((f) => !state.factions[f]?.alive)) return false;
  if (req.factionDead?.some((f) => state.factions[f]?.alive)) return false;
  for (const [id, statuses] of Object.entries(req.officerStatus ?? {})) if (!statuses.includes(state.officers[id]?.status as OfficerStatus)) return false;
  for (const [id, f] of Object.entries(req.officerFaction ?? {})) {
    const o = state.officers[id];
    if (!o || o.status !== 'serving' || o.faction !== f) return false;
  }
  for (const [id, owner] of Object.entries(req.cityOwner ?? {})) if ((state.cities[id]?.owner ?? null) !== owner) return false;
  return true;
}

/** Trigger params must match the signal; `requires` is checked against the live state the signal carries. */
function campaignMatcher(t: EventTrigger, sig: EventSignal): boolean {
  const { requires, ...params } = t as EventTrigger & { requires?: EventRequirements };
  return matchParams(params as EventTrigger, sig) && requirementsHold(sig.state as CampaignState, requires);
}

function pickGovernor(f: CampaignFaction, here: CampaignOfficer[]): CampaignOfficer | undefined {
  const ruler = here.find((o) => o.id === f.ruler);
  if (ruler) return ruler;
  return [...here].sort((a, b) => b.stats.lead + b.stats.pol - (a.stats.lead + a.stats.pol) || a.id.localeCompare(b.id))[0];
}

export interface CampaignEngineOptions {
  rules?: Partial<CampaignRules>;
  battleResolver?: BattleResolver;
  /**
   * When true, marches the player's faction takes part in are not resolved at once:
   * they wait in `state.pendingBattles` until a `fight` command plays them.
   */
  manualBattles?: boolean;
}

/**
 * Month-by-month campaign. Commands apply at once (as in 三國志 2/3);
 * `endMonth` runs month-end and next-month processing. Every accepted command
 * is logged, so the same scenario + seed + log replays the whole game exactly.
 */
export class CampaignEngine {
  readonly state: CampaignState;
  readonly log: CampaignCommand[] = [];
  readonly rules: CampaignRules;
  private readonly rng: TurnRng;
  private readonly resolve: BattleResolver;
  private readonly manual: boolean;

  constructor(
    initial: CampaignState,
    readonly data: RtkData,
    opts: CampaignEngineOptions = {},
  ) {
    this.state = clone(initial);
    this.rules = { ...DEFAULT_CAMPAIGN_RULES, ...opts.rules };
    this.rng = new TurnRng(initial.rngState);
    this.resolve = opts.battleResolver ?? autoResolveBattle;
    this.manual = !!opts.manualBattles;
    const actions: Record<string, (a: EventAction) => void> = {};
    for (const k of CAMPAIGN_ACTIONS) actions[k] = (a) => this.eventAction(a);
    const matchers = Object.fromEntries(['monthStart', 'cityCaptured', 'rulerDied', 'officerDebut'].map((k) => [k, campaignMatcher]));
    this.events = new EventRunner<unknown>(this.state.eventSpecs, { actions, matchers });
    this.events.setState(this.state.events);
  }

  private readonly events: EventRunner<unknown>;

  /** Fire scenario events for something that just happened. */
  private emit(signal: EventSignal) {
    // The state rides along (not compared) so `requires` can look at it.
    this.events.emit({ ...signal, state: this.state }, null);
    this.state.events = this.events.getState();
  }

  private eventAction(a: EventAction) {
    const s = this.state;
    switch (a.kind) {
      case 'log':
        this.say(String(a.text));
        return;
      case 'joinFaction': {
        const o = s.officers[a.officer as string];
        const f = s.factions[a.faction as string];
        if (!o || !f?.alive || (o.status !== 'free' && o.status !== 'unborn')) return;
        const want = a.city as string | undefined;
        const city = want && s.cities[want]?.owner === f.id ? want : s.officers[f.ruler].city;
        Object.assign(o, { status: 'serving', faction: f.id, city, hidden: false, loyalty: 90 });
        this.say(`${o.name}加入${f.name}`);
        return;
      }
      case 'independence': {
        const o = s.officers[a.officer as string];
        const c = s.cities[a.city as string];
        const nf = a.faction as { id: string; name: string; color: string };
        if (!o || o.status !== 'serving' || !c || c.owner !== o.faction || s.factions[nf.id]) return;
        const old = o.faction!;
        if (s.factions[old].ruler === o.id) return;
        s.factions[nf.id] = { id: nf.id, name: nf.name, color: nf.color, ruler: o.id, alive: true, relations: {} };
        for (const other of Object.values(s.factions)) {
          if (other.id === nf.id) continue;
          s.factions[nf.id].relations[other.id] = { alliance: 0, truce: 0 };
          other.relations[nf.id] = { alliance: 0, truce: 0 };
        }
        this.vacateGovernorships(o.id);
        o.faction = nf.id;
        o.city = c.id;
        o.loyalty = 100;
        for (const id of (a.followers as string[] | undefined) ?? []) {
          const fo = s.officers[id];
          if (!fo) continue;
          if (fo.status === 'serving' && fo.faction === old && fo.id !== s.factions[old].ruler) {
            this.vacateGovernorships(fo.id);
            Object.assign(fo, { faction: nf.id, city: c.id, loyalty: 90 });
          } else if (fo.status === 'free' || fo.status === 'unborn') Object.assign(fo, { status: 'serving', faction: nf.id, city: c.id, hidden: false, loyalty: 90 });
        }
        // Officers of the old lord in that city who did not follow move out, or roam free.
        const fallback = c.adjacent.map((id) => s.cities[id]).find((n) => n.owner === old);
        for (const x of this.officersIn(c.id, old)) {
          if (fallback) x.city = fallback.id;
          else this.makeFree(x);
        }
        c.owner = nf.id;
        c.governor = o.id;
        this.say(`${o.name}在${c.name}自立，建立${nf.name}`);
        return;
      }
      case 'setRelation': {
        const fa = s.factions[a.a as string];
        const fb = s.factions[a.b as string];
        if (!fa || !fb) return;
        const rel = { alliance: Number(a.alliance ?? 0), truce: Number(a.truce ?? 0) };
        fa.relations[fb.id] = { ...rel };
        fb.relations[fa.id] = { ...rel };
        return;
      }
      case 'breakAlliances': {
        const f = s.factions[a.faction as string];
        if (!f) return;
        for (const other of Object.values(s.factions)) {
          if (other.id === f.id) continue;
          other.relations[f.id] = { alliance: 0, truce: 0 };
          f.relations[other.id] = { alliance: 0, truce: 0 };
        }
        return;
      }
      case 'loyaltyShift': {
        const f = s.factions[a.faction as string];
        if (!f?.alive) return;
        const d = Number(a.delta ?? 0);
        for (const o of this.servingOf(f.id)) if (o.id !== f.ruler) o.loyalty = clamp(o.loyalty + d, 0, 100);
        return;
      }
      case 'addResources': {
        const c = s.cities[a.city as string];
        if (!c?.owner) return;
        c.gold += Number(a.gold ?? 0);
        c.food += Number(a.food ?? 0);
        c.troops += Number(a.troops ?? 0);
        return;
      }
      case 'setLoyalty': {
        const o = s.officers[a.officer as string];
        if (!o || o.status !== 'serving') return;
        o.loyalty = clamp(Math.round(Number(a.value ?? o.loyalty)), 0, 100);
        return;
      }
      case 'transferCity': {
        const c = s.cities[a.city as string];
        const f = s.factions[a.faction as string];
        if (!c || !f?.alive || c.owner === f.id) return;
        const old = c.owner;
        // The old lord's officers there move to a neighbouring city of theirs, or roam free.
        if (old) {
          const fallback = c.adjacent.map((id) => s.cities[id]).find((n) => n.owner === old);
          for (const x of this.officersIn(c.id, old)) {
            if (fallback) x.city = fallback.id;
            else this.makeFree(x);
          }
        }
        c.owner = f.id;
        if (a.troops !== undefined) c.troops = Math.max(0, Math.round(Number(a.troops)));
        c.governor = pickGovernor(f, this.officersIn(c.id, f.id))?.id ?? null;
        this.say(`${c.name}歸屬${f.name}`);
        if (old) this.handleRulerLoss(old);
        return;
      }
      case 'startDuel': {
        const oa = s.officers[a.a as string];
        const ob = s.officers[a.b as string];
        if (!oa || !ob || oa.status !== 'serving' || ob.status !== 'serving') return;
        // A story duel: always accepted, both sides play the default duel AI.
        const d = new DuelSession(Math.floor(this.rng.next() * 0x7fffffff), { id: oa.id, name: oa.name, war: oa.stats.war }, { id: ob.id, name: ob.name, war: ob.stats.war }, defaultDuelPolicy, true);
        const r = d.autoPlay();
        const winner = r.winner === 'a' ? oa : r.winner === 'b' ? ob : null;
        const loser = r.winner === 'a' ? ob : r.winner === 'b' ? oa : null;
        this.say(winner ? `${oa.name}與${ob.name}單挑，${winner.name}獲勝` : `${oa.name}與${ob.name}單挑，不分勝負`);
        if (a.captureLoser && winner && loser && r.loserFate === 'captured' && winner.faction && winner.faction !== loser.faction) {
          const lostFaction = loser.faction!;
          this.imprison(loser, winner.faction, winner.city);
          this.say(`${loser.name}被俘`);
          this.handleRulerLoss(lostFaction);
        }
        return;
      }
    }
  }

  static replay(initial: CampaignState, data: RtkData, log: readonly CampaignCommand[], opts: CampaignEngineOptions = {}): CampaignEngine {
    const e = new CampaignEngine(initial, data, opts);
    for (const c of log) {
      const r = e.dispatch(c);
      if (!r.ok) throw new Error(`replay failed at ${JSON.stringify(c)}: ${r.reason}`);
    }
    return e;
  }

  snapshot(): CampaignState {
    return clone(this.state);
  }

  // ---------- queries ----------

  city(id: string): CampaignCity {
    const c = this.state.cities[id];
    if (!c) throw new Error(`no city ${id}`);
    return c;
  }

  officer(id: string): CampaignOfficer {
    const o = this.state.officers[id];
    if (!o) throw new Error(`no officer ${id}`);
    return o;
  }

  /** Serving officers of `faction` in `city`. */
  officersIn(city: string, faction: string): CampaignOfficer[] {
    return Object.values(this.state.officers)
      .filter((o) => o.status === 'serving' && o.faction === faction && o.city === city)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  freeOfficersIn(city: string, includeHidden = false): CampaignOfficer[] {
    return Object.values(this.state.officers)
      .filter((o) => o.status === 'free' && o.city === city && (includeHidden || !o.hidden))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  prisonersIn(city: string): CampaignOfficer[] {
    return Object.values(this.state.officers)
      .filter((o) => o.status === 'prisoner' && o.city === city)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  commandsPerMonth(city: CampaignCity): number {
    const gov = city.governor ? this.state.officers[city.governor] : undefined;
    let n = 1;
    if (city.population >= 300000) n++;
    if (gov && gov.stats.pol >= 80) n++;
    return Math.min(n, this.rules.maxCommandsPerCity);
  }

  commandsLeft(cityId: string): number {
    const c = this.city(cityId);
    return Math.max(0, this.commandsPerMonth(c) - c.commandsUsed);
  }

  citiesOf(faction: string): CampaignCity[] {
    return Object.values(this.state.cities)
      .filter((c) => c.owner === faction)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  age(o: CampaignOfficer): number {
    return this.state.year - o.born;
  }

  // ---------- dispatch ----------

  dispatch(cmd: CampaignCommand): CommandResult {
    if (this.state.outcome) return { ok: false, reason: 'game is over' };
    const r = cmd.kind === 'endMonth' ? this.endMonth() : cmd.kind === 'fight' ? this.fight(cmd) : this.applyCityCommand(cmd);
    if (r.ok) {
      this.log.push(clone(cmd));
      this.state.rngState = this.rng.getState();
      if (r.message) this.say(r.message);
      this.checkOutcome();
    }
    return r;
  }

  private say(msg: string) {
    this.state.log.push(`${this.state.year}年${this.state.month}月　${msg}`);
  }

  private fail(reason: string): CommandResult {
    return { ok: false, reason };
  }

  private applyCityCommand(cmd: Exclude<CampaignCommand, { kind: 'endMonth' | 'fight' }>): CommandResult {
    const s = this.state;
    const city = s.cities[cmd.city];
    if (!city) return this.fail(`no city ${cmd.city}`);
    const faction = city.owner;
    if (!faction) return this.fail(`${city.name} has no owner`);
    if (this.commandsLeft(city.id) <= 0) return this.fail(`${city.name} has no commands left this month`);

    // Commands with a doer must use a serving officer of this city who has not acted yet.
    let doer: CampaignOfficer | undefined;
    if ('officer' in cmd) {
      doer = s.officers[cmd.officer];
      if (!doer || doer.status !== 'serving' || doer.faction !== faction || doer.city !== city.id) return this.fail(`${cmd.officer} is not in ${city.name}`);
      if (doer.acted) return this.fail(`${doer.name} already acted this month`);
    }
    if (cmd.kind === 'march') {
      for (const id of cmd.officers) {
        const o = s.officers[id];
        if (!o || o.status !== 'serving' || o.faction !== faction || o.city !== city.id) return this.fail(`${id} is not in ${city.name}`);
        if (o.acted) return this.fail(`${o.name} already acted this month`);
      }
    }

    const r = this.run(cmd, city, faction, doer);
    if (r.ok) {
      city.commandsUsed += 1;
      if (doer) doer.acted = true;
      if (cmd.kind === 'march') for (const id of cmd.officers) if (s.officers[id].status === 'serving') s.officers[id].acted = true;
    }
    return r;
  }

  private spend(city: CampaignCity, gold: number): boolean {
    if (city.gold < gold) return false;
    city.gold -= gold;
    return true;
  }

  /** Gain from a domestic command: ability-based with a little luck. */
  private gain(ability: number, scale: number): number {
    return Math.max(1, Math.round((ability / 10) * scale * (0.8 + this.rng.next() * 0.4)));
  }

  private run(cmd: Exclude<CampaignCommand, { kind: 'endMonth' | 'fight' }>, city: CampaignCity, faction: string, doer?: CampaignOfficer): CommandResult {
    const s = this.state;
    const name = COMMAND_NAMES[cmd.kind];
    switch (cmd.kind) {
      // ----- 內政 -----
      case 'develop':
      case 'commerce': {
        const field = cmd.kind === 'develop' ? 'agriculture' : 'commerce';
        const max = cmd.kind === 'develop' ? city.agricultureMax : city.commerceMax;
        if (city[field] >= max) return this.fail(`${city.name} ${name} is already at its maximum`);
        if (!this.spend(city, 50)) return this.fail('not enough gold (50)');
        const g = this.gain(doer!.stats.pol, 4);
        city[field] = Math.min(max, city[field] + g);
        return { ok: true, message: `${doer!.name}在${city.name}${name}，+${g}` };
      }
      case 'floodControl': {
        if (city.floodControl >= 100) return this.fail('flood control is already 100');
        if (!this.spend(city, 50)) return this.fail('not enough gold (50)');
        const g = Math.max(1, Math.round(this.gain(doer!.stats.pol, 1)));
        city.floodControl = Math.min(100, city.floodControl + g);
        return { ok: true, message: `${doer!.name}在${city.name}治水，+${g}` };
      }
      case 'fortify': {
        if (city.defense >= city.defenseMax) return this.fail('defense is at its maximum');
        if (!this.spend(city, 100)) return this.fail('not enough gold (100)');
        const g = this.gain((doer!.stats.lead + doer!.stats.pol) / 2, 20);
        city.defense = Math.min(city.defenseMax, city.defense + g);
        return { ok: true, message: `${doer!.name}修築${city.name}城牆，+${g}` };
      }
      case 'giveRice': {
        const amount = Math.floor(cmd.amount);
        if (amount <= 0 || amount > city.food) return this.fail('not enough food');
        city.food -= amount;
        const g = Math.max(1, Math.round((amount / 200) * (doer!.stats.cha / 70)));
        city.loyalty = Math.min(100, city.loyalty + g);
        return { ok: true, message: `${doer!.name}在${city.name}施米 ${amount}，民忠 +${g}` };
      }
      // ----- 軍事 -----
      case 'draft': {
        const amount = Math.floor(cmd.amount);
        const cap = Math.floor(city.population / 10);
        if (amount <= 0) return this.fail('amount must be positive');
        if (amount > cap) return this.fail(`at most ${cap} can be drafted`);
        const cost = Math.ceil(amount / 10);
        if (!this.spend(city, cost)) return this.fail(`not enough gold (${cost})`);
        city.troops += amount;
        city.population -= amount;
        city.training = Math.round((city.training * (city.troops - amount)) / Math.max(1, city.troops));
        city.loyalty = Math.max(0, city.loyalty - Math.ceil(amount / 1000));
        return { ok: true, message: `${doer!.name}在${city.name}徵兵 ${amount}` };
      }
      case 'train': {
        if (city.troops <= 0) return this.fail('no troops to train');
        if (city.training >= 100) return this.fail('training is already 100');
        const g = Math.max(1, Math.round(doer!.stats.lead / 6));
        city.training = Math.min(100, city.training + g);
        return { ok: true, message: `${doer!.name}訓練${city.name}的部隊，+${g}` };
      }
      case 'moveOfficer': {
        const t = s.cities[cmd.target];
        if (!t || t.owner !== faction || !city.adjacent.includes(t.id)) return this.fail('target must be an adjacent city you own');
        if (doer!.id === city.governor) city.governor = null;
        doer!.city = t.id;
        if (!t.governor) t.governor = doer!.id;
        if (!city.governor) city.governor = pickGovernor(s.factions[faction], this.officersIn(city.id, faction))?.id ?? null;
        return { ok: true, message: `${doer!.name}移動到${t.name}` };
      }
      case 'transport': {
        const t = s.cities[cmd.target];
        if (!t || t.owner !== faction || !city.adjacent.includes(t.id)) return this.fail('target must be an adjacent city you own');
        const gold = Math.max(0, Math.floor(cmd.gold));
        const food = Math.max(0, Math.floor(cmd.food));
        const troops = Math.max(0, Math.floor(cmd.troops));
        if (gold > city.gold || food > city.food || troops > city.troops) return this.fail('not enough to send');
        if (gold + food + troops === 0) return this.fail('nothing to send');
        city.gold -= gold;
        city.food -= food;
        city.troops -= troops;
        t.training = Math.round((t.training * t.troops + city.training * troops) / Math.max(1, t.troops + troops));
        t.gold += gold;
        t.food += food;
        t.troops += troops;
        return { ok: true, message: `${doer!.name}從${city.name}輸送到${t.name}：金 ${gold}、糧 ${food}、兵 ${troops}` };
      }
      case 'march':
        return this.march(cmd, city, faction);
      // ----- 人事 -----
      case 'search': {
        const hidden = this.freeOfficersIn(city.id, true).filter((o) => o.hidden);
        const chance = clamp(Math.round(doer!.stats.int / 2 + doer!.stats.cha / 4), 10, 90);
        if (hidden.length && this.rng.chance1rn(chance)) {
          const found = hidden[this.rng.int(hidden.length)];
          found.hidden = false;
          return { ok: true, message: `${doer!.name}在${city.name}找到了在野的${found.name}` };
        }
        if (this.rng.chance1rn(30)) {
          const gold = 50 + this.rng.int(150);
          city.gold += gold;
          return { ok: true, message: `${doer!.name}在${city.name}搜索，得到金 ${gold}` };
        }
        return { ok: true, message: `${doer!.name}在${city.name}搜索，沒有收穫` };
      }
      case 'recruit': {
        const t = s.officers[cmd.target];
        if (!t) return this.fail(`no officer ${cmd.target}`);
        let chance: number;
        if (t.status === 'free' && !t.hidden && t.city === city.id) {
          chance = 40 + (doer!.stats.cha - 50) + this.affinityBonus(t, faction);
        } else if (t.status === 'prisoner' && t.faction === faction && t.city === city.id) {
          chance = 30 + (doer!.stats.cha - 50) + this.affinityBonus(t, faction) - (this.isRulerOrKin(t) ? 100 : 0);
        } else if (t.status === 'serving' && t.faction !== faction && city.adjacent.includes(t.city)) {
          chance = (doer!.stats.cha - t.loyalty) + this.affinityBonus(t, faction) - (this.isRulerOrKin(t) ? 100 : 0);
        } else return this.fail(`${t.name} cannot be recruited from ${city.name}`);
        if (!this.rng.chance1rn(clamp(Math.round(chance), 0, 95))) return { ok: true, message: `${doer!.name}登用${t.name}，被拒絕了` };
        const from = t.faction;
        t.status = 'serving';
        t.faction = faction;
        t.city = city.id;
        t.hidden = false;
        t.loyalty = clamp(60 + Math.round(doer!.stats.cha / 5), 0, 99);
        if (from && from !== faction) this.vacateGovernorships(t.id);
        return { ok: true, message: `${t.name}加入了${s.factions[faction].name}` };
      }
      case 'reward': {
        const t = s.officers[cmd.target];
        if (!t || t.status !== 'serving' || t.faction !== faction || t.city !== city.id) return this.fail('reward an officer of this city');
        if (t.id === s.factions[faction].ruler) return this.fail('the ruler needs no reward');
        if (!this.spend(city, 100)) return this.fail('not enough gold (100)');
        const g = Math.max(1, Math.round((100 - t.loyalty) / 6));
        t.loyalty = Math.min(100, t.loyalty + g);
        return { ok: true, message: `褒賞${t.name}，忠誠 +${g}` };
      }
      case 'appoint': {
        const t = s.officers[cmd.target];
        if (!t || t.status !== 'serving' || t.faction !== faction || t.city !== city.id) return this.fail('appoint an officer of this city');
        city.governor = t.id;
        return { ok: true, message: `任命${t.name}為${city.name}太守` };
      }
      case 'release': {
        const t = s.officers[cmd.target];
        if (!t || t.status !== 'prisoner' || t.faction !== faction || t.city !== city.id) return this.fail('release a prisoner held here');
        t.status = 'free';
        t.faction = null;
        t.hidden = false;
        this.returnToFormerFaction(t);
        for (const o of this.servingOf(faction)) if (o.id !== s.factions[faction].ruler) o.loyalty = Math.min(100, o.loyalty + 1);
        return { ok: true, message: `釋放了${t.name}` };
      }
      case 'execute': {
        const t = s.officers[cmd.target];
        if (!t || t.status !== 'prisoner' || t.faction !== faction || t.city !== city.id) return this.fail('execute a prisoner held here');
        t.status = 'dead';
        t.faction = null;
        for (const o of this.servingOf(faction)) if (o.id !== s.factions[faction].ruler) o.loyalty = Math.max(0, o.loyalty - 3);
        return { ok: true, message: `處斬了${t.name}，眾將心生不安` };
      }
      // ----- 外交 -----
      case 'alliance':
      case 'truce':
      case 'demandSurrender': {
        const other = s.factions[cmd.faction];
        if (!other || !other.alive || other.id === faction) return this.fail('pick another living faction');
        const cost = cmd.kind === 'alliance' ? 300 : cmd.kind === 'truce' ? 150 : 0;
        if (!this.spend(city, cost)) return this.fail(`not enough gold (${cost})`);
        const mine = this.strength(faction);
        const theirs = this.strength(other.id);
        const rel = s.factions[faction].relations[other.id];
        if (cmd.kind === 'demandSurrender') {
          if (this.rng.chance1rn(clamp(Math.round(((mine / Math.max(1, theirs)) - 3) * 15 + (doer!.stats.cha - 70) / 2), 0, 80))) {
            this.absorbFaction(other.id, faction);
            return { ok: true, message: `${other.name}接受勸降，歸順${s.factions[faction].name}` };
          }
          return { ok: true, message: `${other.name}拒絕了勸降` };
        }
        const chance = clamp(Math.round(30 + (doer!.stats.cha - 60) + (doer!.stats.int - 60) / 2 + (theirs > mine ? -10 : 10)), 5, 90);
        if (!this.rng.chance1rn(chance)) return { ok: true, message: `${other.name}拒絕了${name}` };
        const months = 12;
        rel[cmd.kind === 'alliance' ? 'alliance' : 'truce'] = months;
        other.relations[faction][cmd.kind === 'alliance' ? 'alliance' : 'truce'] = months;
        return { ok: true, message: `與${other.name}${cmd.kind === 'alliance' ? '結為同盟' : '停戰'} ${months} 個月` };
      }
      // ----- 計略 -----
      case 'rumor':
      case 'incite': {
        const t = s.cities[cmd.target];
        if (!t || !t.owner || t.owner === faction || !city.adjacent.includes(t.id)) return this.fail('target an adjacent enemy city');
        if (!this.spend(city, 50)) return this.fail('not enough gold (50)');
        const def = this.bestDefenderInt(t);
        if (!this.rng.chance1rn(clamp(Math.round(50 + doer!.stats.int - def), 5, 90))) return { ok: true, message: `${name}${t.name}失敗` };
        if (cmd.kind === 'rumor') {
          const d = 5 + this.rng.int(10);
          t.loyalty = Math.max(0, t.loyalty - d);
          return { ok: true, message: `${t.name}流言四起，民忠 -${d}` };
        }
        const lost = Math.round(t.troops * (0.05 + this.rng.next() * 0.1));
        const dd = Math.round(t.defense * 0.1);
        t.troops -= lost;
        t.defense -= dd;
        return { ok: true, message: `${t.name}發生暴動，兵 -${lost}、城防 -${dd}` };
      }
      case 'sowDiscord': {
        const t = s.officers[cmd.target];
        if (!t || t.status !== 'serving' || !t.faction || t.faction === faction || !city.adjacent.includes(t.city)) return this.fail('target an officer in an adjacent enemy city');
        if (this.isRulerOrKin(t)) return this.fail('cannot sow discord with a ruler');
        if (!this.spend(city, 50)) return this.fail('not enough gold (50)');
        if (!this.rng.chance1rn(clamp(Math.round(50 + doer!.stats.int - t.stats.int), 5, 90))) return { ok: true, message: `離間${t.name}失敗` };
        const d = 8 + this.rng.int(8);
        t.loyalty = Math.max(0, t.loyalty - d);
        return { ok: true, message: `${t.name}對主公起疑，忠誠 -${d}` };
      }
      case 'rivalry': {
        const a = s.factions[cmd.faction];
        const b = s.factions[cmd.against];
        if (!a || !b || a.id === b.id || a.id === faction || b.id === faction || !a.alive || !b.alive) return this.fail('pick two other factions');
        if (!this.spend(city, 100)) return this.fail('not enough gold (100)');
        if (!this.rng.chance1rn(clamp(Math.round(30 + doer!.stats.int - 60), 5, 80))) return { ok: true, message: '二虎競食之計被識破' };
        a.relations[b.id] = { alliance: 0, truce: 0 };
        b.relations[a.id] = { alliance: 0, truce: 0 };
        return { ok: true, message: `${a.name}與${b.name}反目` };
      }
    }
  }

  private affinityBonus(o: CampaignOfficer, faction: string): number {
    const ruler = this.state.officers[this.state.factions[faction].ruler];
    const d = Math.abs(o.affinity - ruler.affinity);
    const dist = Math.min(d, 150 - d);
    return 20 - Math.round(dist / 2);
  }

  private isRulerOrKin(o: CampaignOfficer): boolean {
    return Object.values(this.state.factions).some((f) => {
      if (!f.alive) return false;
      const r = this.state.officers[f.ruler];
      return f.ruler === o.id || r.kin.includes(o.id) || o.kin.includes(r.id);
    });
  }

  private servingOf(faction: string): CampaignOfficer[] {
    return Object.values(this.state.officers)
      .filter((o) => o.status === 'serving' && o.faction === faction)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Rough military weight used by diplomacy and the AI. */
  factionStrength(faction: string): number {
    return this.strength(faction);
  }

  private strength(faction: string): number {
    return this.citiesOf(faction).reduce((s, c) => s + c.troops + c.defense, 0) + this.servingOf(faction).length * 500;
  }

  private bestDefenderInt(city: CampaignCity): number {
    if (!city.owner) return 50;
    return Math.max(50, ...this.officersIn(city.id, city.owner).map((o) => o.stats.int));
  }

  private vacateGovernorships(officerId: string) {
    for (const c of Object.values(this.state.cities)) {
      if (c.governor !== officerId) continue;
      c.governor = c.owner ? (pickGovernor(this.state.factions[c.owner], this.officersIn(c.id, c.owner).filter((o) => o.id !== officerId))?.id ?? null) : null;
    }
  }

  /** A released officer roams free in the city where he was held. */
  private returnToFormerFaction(o: CampaignOfficer) {
    o.status = 'free';
    o.faction = null;
  }

  private absorbFaction(loser: string, winner: string) {
    const s = this.state;
    for (const c of this.citiesOf(loser)) c.owner = winner;
    for (const o of this.servingOf(loser)) {
      o.faction = winner;
      o.loyalty = Math.min(o.loyalty, 60);
    }
    for (const o of Object.values(s.officers)) if (o.status === 'prisoner' && o.faction === loser) o.faction = winner;
    s.factions[loser].alive = false;
  }

  private march(cmd: Extract<CampaignCommand, { kind: 'march' }>, from: CampaignCity, faction: string): CommandResult {
    const s = this.state;
    const target = s.cities[cmd.target];
    if (!target || !from.adjacent.includes(target.id)) return this.fail('march to an adjacent city');
    if (target.owner === faction) return this.fail('use 移動 or 輸送 for your own cities');
    if (target.owner) {
      const rel = s.factions[faction].relations[target.owner];
      if (rel && (rel.alliance > 0 || rel.truce > 0)) return this.fail(`you have an alliance or truce with ${s.factions[target.owner].name}`);
    }
    const troops = Math.floor(cmd.troops);
    const food = Math.floor(cmd.food);
    if (!cmd.officers.length || cmd.officers.length > 5) return this.fail('send 1 to 5 officers');
    if (troops <= 0 || troops > from.troops) return this.fail('not enough troops');
    if (food < 0 || food > from.food) return this.fail('not enough food');
    from.troops -= troops;
    from.food -= food;
    const march: PendingBattle = { id: 0, from: from.id, target: target.id, attacker: faction, officers: [...cmd.officers], troops, food, training: from.training };
    const defenders = target.owner ? this.officersIn(target.id, target.owner) : [];
    const player = s.playerFaction;
    if (this.manual && player && defenders.length && (faction === player || target.owner === player)) {
      const list = (s.pendingBattles ??= []);
      march.id = list.reduce((m, p) => Math.max(m, p.id), 0) + 1;
      list.push(march);
      return { ok: true, message: `${s.factions[faction].name}軍從${from.name}向${target.name}進發` };
    }
    return this.resolveMarch(march, null);
  }

  /** Pending battles waiting for the player, oldest first. */
  pendingBattles(): PendingBattle[] {
    return this.state.pendingBattles ?? [];
  }

  /**
   * The battle a pending march would be fought as right now. `fight` builds the
   * same input from the same state, so a battle played from this replays exactly.
   * Returns null when the march would not come to a fight (the city emptied, changed hands...).
   */
  pendingBattleInput(id: number): CampaignBattleInput | null {
    const p = this.pendingBattles().find((b) => b.id === id);
    if (!p) return null;
    const plan = this.battlePlan(p);
    return plan.kind === 'battle' ? plan.input(this.rng.getState()) : null;
  }

  private fight(cmd: Extract<CampaignCommand, { kind: 'fight' }>): CommandResult {
    const s = this.state;
    const list = s.pendingBattles ?? [];
    const i = list.findIndex((b) => b.id === cmd.battle);
    if (i < 0) return this.fail(`no pending battle ${cmd.battle}`);
    const p = list[i];
    const plan = this.battlePlan(p);
    let result: CampaignBattleResult | null = null;
    if (plan.kind === 'battle') {
      const input = plan.input(this.rng.getState());
      result = cmd.log.length ? replayCampaignBattle(input, this.data, cmd.log as never) : this.resolve(input, this.data);
      if (!result) return this.fail('the battle log does not match this battle');
    }
    list.splice(i, 1);
    if (!list.length) delete s.pendingBattles;
    return this.resolveMarch(p, result);
  }

  /** What a march turns into given the state now. */
  private battlePlan(p: PendingBattle):
    | { kind: 'lost' }
    | { kind: 'home' }
    | { kind: 'occupy' }
    | { kind: 'battle'; input: (seed: number) => CampaignBattleInput } {
    const s = this.state;
    const target = s.cities[p.target];
    const attackers = p.officers.map((id) => s.officers[id]).filter((o) => o && o.status === 'serving' && o.faction === p.attacker);
    if (!attackers.length || !s.factions[p.attacker]?.alive) return { kind: 'lost' };
    if (target.owner === p.attacker) return { kind: 'home' };
    if (target.owner) {
      const rel = s.factions[p.attacker].relations[target.owner];
      if (rel && (rel.alliance > 0 || rel.truce > 0)) return { kind: 'home' };
    }
    const defenders = target.owner ? this.officersIn(target.id, target.owner) : [];
    if (!defenders.length) return { kind: 'occupy' };
    const governor = target.governor ? s.officers[target.governor] : undefined;
    const ordered = governor && defenders.includes(governor) ? [governor, ...defenders.filter((o) => o.id !== governor.id)] : defenders;
    return {
      kind: 'battle',
      input: (seed) => ({
        cityName: target.name,
        attacker: { faction: p.attacker, officers: attackers, troops: p.troops, food: p.food, training: p.training },
        defender: { faction: target.owner!, officers: ordered.slice(0, 5), troops: target.troops, food: target.food, training: target.training },
        defense: target.defense,
        seed,
      }),
    };
  }

  /**
   * Settle a march. `result` is the battle already fought for it (from `fight`),
   * or null to fight it now with the battle resolver.
   */
  private resolveMarch(p: PendingBattle, fought: CampaignBattleResult | null): CommandResult {
    const s = this.state;
    const target = s.cities[p.target];
    const from = s.cities[p.from];
    const faction = p.attacker;
    const plan = this.battlePlan(p);
    const report = { year: s.year, month: s.month, from: from.id, city: target.id, attacker: faction, defender: target.owner, winner: null as string | null, captured: [] as string[], days: 0 };
    if (plan.kind === 'lost') {
      this.say(`${target.name}方面的${s.factions[faction]?.name ?? ''}軍潰散`);
      return { ok: true, message: '' };
    }
    const attackers = p.officers.map((id) => s.officers[id]).filter((o) => o.status === 'serving' && o.faction === faction);
    if (plan.kind === 'home') {
      // The target is ours or friendly now: the army joins it if ours, otherwise marches home.
      const home = target.owner === faction ? target : from.owner === faction ? from : this.citiesOf(faction)[0];
      if (home) {
        home.troops += p.troops;
        home.food += p.food;
        for (const o of attackers) o.city = home.id;
      }
      return { ok: true, message: `${s.factions[faction].name}軍不戰而回` };
    }
    // An empty or ownerless city falls without a fight.
    if (plan.kind === 'occupy') {
      this.takeCity(target, faction, attackers, p.troops, p.food);
      report.winner = faction;
      s.battles.push(report);
      return { ok: true, message: `${s.factions[faction].name}佔領了${target.name}` };
    }

    let result = fought;
    let input: CampaignBattleInput;
    if (!result) {
      const seed = this.rng.getState();
      this.rng.next();
      input = plan.input(seed);
      result = this.resolve(input, this.data);
    } else {
      input = plan.input(this.rng.getState());
      this.rng.next();
    }
    const defenders = target.owner ? this.officersIn(target.id, target.owner) : [];
    report.days = result.days;
    const sum = (ids: string[]) => ids.reduce((a, id) => a + (result.troopsLeft[id] ?? 0), 0);
    const attackLeft = sum(attackers.map((o) => o.id));
    const fought5 = input.defender!.officers.map((o) => o.id);
    const defendLeft = sum(fought5);
    // Only the losing side's officers end up as prisoners; the winner's knocked-out officers make it home.
    for (const [id, fate] of Object.entries(result.fates)) {
      if (fate !== 'captured') continue;
      const isAttacker = attackers.some((a) => a.id === id);
      const lost = (result.winner === 'attacker') !== isAttacker;
      if (!lost) continue;
      this.imprison(s.officers[id], isAttacker ? target.owner! : faction, target.id);
      report.captured.push(id);
    }
    if (result.gateBroken) target.defense = 0;
    if (result.winner === 'attacker') {
      const loser = target.owner!;
      const survivors = attackers.filter((o) => o.status === 'serving');
      // Defenders who were not captured flee to a neighbouring city of their own, or roam free.
      const retreatTo = target.adjacent.map((id) => s.cities[id]).find((c) => c.owner === loser);
      for (const o of defenders) {
        if (o.status !== 'serving') continue;
        if (retreatTo) o.city = retreatTo.id;
        else this.makeFree(o);
      }
      if (retreatTo) {
        retreatTo.troops += Math.round(defendLeft / 2);
        if (!retreatTo.governor) retreatTo.governor = pickGovernor(s.factions[loser], this.officersIn(retreatTo.id, loser))?.id ?? null;
      }
      target.gold = Math.round(target.gold / 2);
      target.food = Math.round(target.food / 2);
      this.takeCity(target, faction, survivors, attackLeft, p.food);
      report.winner = faction;
      this.say(`${s.factions[faction].name}攻下${target.name}（${result.days} 天）`);
      this.handleRulerLoss(loser);
    } else {
      target.troops = defendLeft;
      // The beaten army goes home if home is still ours.
      const home = from.owner === faction ? from : this.citiesOf(faction)[0];
      if (home) {
        home.troops += attackLeft;
        for (const o of attackers) if (o.status === 'serving') o.city = home.id;
      }
      report.winner = target.owner;
      this.say(`${s.factions[faction].name}進攻${target.name}失敗（${result.days} 天）`);
      this.handleRulerLoss(faction);
    }
    s.battles.push(report);
    for (const id of report.captured) this.say(`${s.officers[id].name}被俘`);
    return { ok: true, message: '' };
  }

  private takeCity(target: CampaignCity, faction: string, officers: CampaignOfficer[], troops: number, food: number) {
    const from = target.owner;
    target.owner = faction;
    target.troops = troops;
    target.food += food;
    target.loyalty = Math.max(0, target.loyalty - 10);
    for (const o of officers) o.city = target.id;
    target.governor = pickGovernor(this.state.factions[faction], this.officersIn(target.id, faction))?.id ?? null;
    // Prisoners held in the city by the old owner walk free.
    for (const p of this.prisonersIn(target.id)) if (p.faction !== faction) this.makeFree(p);
    this.emit({ kind: 'cityCaptured', city: target.id, by: faction, from });
  }

  private imprison(o: CampaignOfficer, captor: string, city: string) {
    this.vacateGovernorships(o.id);
    o.status = 'prisoner';
    o.faction = captor;
    o.city = city;
  }

  private makeFree(o: CampaignOfficer) {
    this.vacateGovernorships(o.id);
    o.status = 'free';
    o.faction = null;
    o.hidden = false;
  }

  // ---------- month processing ----------

  private endMonth(): CommandResult {
    const s = this.state;
    if (s.pendingBattles?.length) return this.fail('fight the pending battles first');
    this.monthEnd();
    s.month += 1;
    if (s.month > 12) {
      s.month = 1;
      s.year += 1;
    }
    this.monthStart();
    return { ok: true, message: '' };
  }

  private monthEnd() {
    const s = this.state;
    const r = this.rules;
    // Loyalty drift and defections.
    for (const f of Object.values(s.factions)) {
      if (!f.alive) continue;
      const ruler = s.officers[f.ruler];
      for (const o of this.servingOf(f.id)) {
        if (o.id === f.ruler) continue;
        const delta = Math.round((ruler.stats.cha - 70) / 20 + this.affinityBonus(o, f.id) / 20 + (this.rng.next() - 0.6) * 2);
        o.loyalty = clamp(o.loyalty + delta, 0, 100);
        if (o.loyalty < r.defectBelow && !this.isRulerOrKin(o) && this.rng.chance1rn(r.defectBelow - o.loyalty + 5)) {
          this.makeFree(o);
          this.say(`${o.name}離開了${f.name}`);
        }
      }
    }
    // Upkeep: soldiers eat, officers draw salaries.
    for (const c of Object.values(s.cities)) {
      if (!c.owner) continue;
      const eat = Math.ceil(c.troops / r.troopsPerFood);
      if (c.food >= eat) c.food -= eat;
      else {
        const desert = Math.round(c.troops * 0.1);
        c.food = 0;
        c.troops -= desert;
        if (desert > 0) this.say(`${c.name}糧食不足，${desert} 名士兵逃亡`);
      }
      const pay = this.officersIn(c.id, c.owner).length * r.salary;
      c.gold = Math.max(0, c.gold - pay);
    }
    // Truces and alliances run down.
    for (const f of Object.values(s.factions)) {
      for (const rel of Object.values(f.relations)) {
        if (rel.alliance > 0) rel.alliance--;
        if (rel.truce > 0) rel.truce--;
      }
    }
    // Natural deaths, checked each December for the coming year.
    if (r.lifespan && s.month === 12) {
      for (const o of Object.values(s.officers)) {
        if (o.status === 'dead' || o.status === 'unborn') continue;
        if (s.year + 1 > o.deathYear || (s.year + 1 === o.deathYear && this.rng.chance1rn(50))) this.die(o);
      }
    }
  }

  private die(o: CampaignOfficer) {
    const s = this.state;
    const wasRulerOf = Object.values(s.factions).find((f) => f.alive && f.ruler === o.id);
    this.vacateGovernorships(o.id);
    o.status = 'dead';
    this.say(`${o.name}病逝，享年 ${s.year + 1 - o.born}`);
    o.faction = null;
    if (wasRulerOf) {
      this.succession(wasRulerOf);
      this.emit({ kind: 'rulerDied', faction: wasRulerOf.id, officer: o.id });
    }
  }

  /** Called after a battle: a captured ruler hands power to an heir. */
  private handleRulerLoss(faction: string) {
    const f = this.state.factions[faction];
    if (!f?.alive) return;
    const r = this.state.officers[f.ruler];
    if (r.status !== 'serving' || r.faction !== faction) this.succession(f);
  }

  private succession(f: CampaignFaction) {
    const s = this.state;
    const old = s.officers[f.ruler];
    const candidates = this.servingOf(f.id).filter((o) => o.id !== old.id);
    const kin = candidates.filter((o) => old.kin.includes(o.id) || o.kin.includes(old.id));
    const pool = kin.length ? kin : candidates;
    const heir = [...pool].sort((a, b) => b.stats.cha + b.loyalty - (a.stats.cha + a.loyalty) || a.id.localeCompare(b.id))[0];
    if (!heir) {
      this.destroyFaction(f);
      return;
    }
    f.ruler = heir.id;
    heir.loyalty = 100;
    for (const o of candidates) if (o.id !== heir.id) o.loyalty = Math.max(0, o.loyalty - (kin.length ? 3 : 10));
    this.say(`${heir.name}繼承${f.name}`);
  }

  private destroyFaction(f: CampaignFaction) {
    f.alive = false;
    for (const c of this.citiesOf(f.id)) {
      c.owner = null;
      c.governor = null;
    }
    for (const o of this.servingOf(f.id)) this.makeFree(o);
    this.say(`${f.name}滅亡`);
  }

  private monthStart() {
    const s = this.state;
    const r = this.rules;
    for (const o of Object.values(s.officers)) o.acted = false;
    for (const c of Object.values(s.cities)) c.commandsUsed = 0;
    // Debuts.
    for (const o of Object.values(s.officers)) {
      if (o.status === 'unborn' && s.year >= o.debutYear && s.month === 1) {
        o.status = 'free';
        o.hidden = true;
        this.emit({ kind: 'officerDebut', officer: o.id });
      }
    }
    for (const c of Object.values(s.cities)) {
      if (!c.owner) continue;
      // Income: gold in January, food in July.
      if (s.month === 1) {
        const g = Math.round((c.commerce * c.population) / r.goldDivisor / 100) + Math.round(c.commerce / 2);
        c.gold += g;
      }
      if (s.month === 7) {
        const f = Math.round((c.agriculture * c.population) / r.foodDivisor / 100) + c.agriculture * 6;
        c.food += f;
      }
      // Population grows with loyalty.
      c.population = Math.max(10000, Math.round(c.population * (1 + (c.loyalty - 50) / 20000)));
      // Disasters: floods in summer, plague any time; flood control makes both rarer.
      const risk = Math.max(0, 100 - c.floodControl) / 25;
      if ((s.month >= 6 && s.month <= 8 && this.rng.next() * 100 < risk * 2) || this.rng.next() * 100 < risk / 3) {
        const flood = s.month >= 6 && s.month <= 8;
        if (flood) {
          const loss = Math.round(c.agriculture * 0.15);
          c.agriculture -= loss;
          this.say(`${c.name}發生水災，農業 -${loss}`);
        } else {
          const loss = Math.round(c.population * 0.05);
          c.population -= loss;
          this.say(`${c.name}爆發疫病，人口 -${loss}`);
        }
      }
    }
    // A faction with no cities left is gone.
    for (const f of Object.values(s.factions)) if (f.alive && !this.citiesOf(f.id).length) this.destroyFaction(f);
    this.emit({ kind: 'monthStart', year: s.year, month: s.month });
  }

  private checkOutcome() {
    const s = this.state;
    // An empty playerFaction is a spectator game (AI vs AI): only unification ends it.
    if (s.playerFaction && !s.factions[s.playerFaction]?.alive) {
      s.outcome = { winner: null, reason: 'player_destroyed' };
      return;
    }
    const owners = new Set(Object.values(s.cities).map((c) => c.owner));
    if (owners.size === 1 && !owners.has(null)) s.outcome = { winner: [...owners][0], reason: 'unified' };
  }
}
