import type { CampaignEngine } from './engine.ts';
import type { CampaignCity, CampaignCommand, CampaignOfficer } from './types.ts';

/**
 * Computer factions. Each city decides its commands from three questions:
 * am I threatened, is there something weak next door, and what is lacking at home.
 * Decisions are deterministic; the commands go through the engine like the
 * player's, so they land in the command log and replay exactly.
 */
export interface FactionAiOptions {
  /** Attack when our weighted strength is at least this many times the target's. */
  attackRatio: number;
  /** Keep this share of troops at home after a march when other enemies are adjacent. */
  garrisonShare: number;
}

export const DEFAULT_FACTION_AI: FactionAiOptions = {
  attackRatio: 1.5,
  garrisonShare: 0.3,
};

type Stat = keyof CampaignOfficer['stats'];

function best(list: CampaignOfficer[], stat: Stat): CampaignOfficer | undefined {
  return [...list].sort((a, b) => b.stats[stat] - a.stats[stat] || a.id.localeCompare(b.id))[0];
}

export function isHostile(e: CampaignEngine, faction: string, other: string | null): boolean {
  if (!other || other === faction) return false;
  const rel = e.state.factions[faction]?.relations[other];
  return !rel || (rel.alliance === 0 && rel.truce === 0);
}

/** Troops weighted by training: what a city can actually put in the field. */
function fieldPower(troops: number, training: number): number {
  return troops * (0.6 + training / 250);
}

function defensePower(c: CampaignCity): number {
  return fieldPower(c.troops, c.training) + c.defense * 2.5;
}

export function threatTo(e: CampaignEngine, city: CampaignCity): number {
  let t = 0;
  for (const id of city.adjacent) {
    const n = e.state.cities[id];
    if (isHostile(e, city.owner!, n.owner)) t = Math.max(t, fieldPower(n.troops, n.training));
  }
  return t;
}

function isFront(e: CampaignEngine, city: CampaignCity): boolean {
  return city.adjacent.some((id) => {
    const n = e.state.cities[id];
    return n.owner === null || isHostile(e, city.owner!, n.owner);
  });
}

/** Months of food the city has for its troops plus `extra` more. */
function foodMonths(e: CampaignEngine, city: CampaignCity, extra = 0): number {
  const eat = (city.troops + extra) / e.rules.troopsPerFood;
  return eat > 0 ? city.food / eat : Infinity;
}

/** Only draft what the granary can feed until the next harvest (and a little more). */
function canFeed(e: CampaignEngine, city: CampaignCity, extra: number): boolean {
  const toHarvest = ((7 - e.state.month + 12) % 12) || 12;
  return foodMonths(e, city, extra) >= toHarvest + 2;
}

function tryDo(e: CampaignEngine, cmd: CampaignCommand): boolean {
  return e.dispatch(cmd).ok;
}

/** Run one faction's whole month of commands (not the month end). */
export function runFactionAi(e: CampaignEngine, faction: string, opts: FactionAiOptions = DEFAULT_FACTION_AI): void {
  const f = e.state.factions[faction];
  if (!f?.alive || e.state.outcome) return;
  const s = e.state;

  // Once a year, look for a friend against the strongest hostile neighbour.
  if (s.month === 1) diplomacy(e, faction);

  for (const city of e.citiesOf(faction)) {
    if (e.state.outcome) return;
    const ready = () => e.officersIn(city.id, faction).filter((o) => !o.acted);
    const left = () => e.commandsLeft(city.id) > 0 && ready().length > 0;
    const front = isFront(e, city);
    const threat = threatTo(e, city);

    // 1. Attack or expand.
    if (left() && city.troops >= 2000) march(e, city, faction, opts);

    // 2. Defend.
    if (left() && threat > fieldPower(city.troops, city.training) * 1.1) {
      const cap = Math.floor(city.population / 10);
      const amount = Math.min(cap, 3000, city.gold * 5);
      const fed = Math.floor(amount / 100) * 100;
      if (fed >= 500 && canFeed(e, city, fed)) tryDo(e, { kind: 'draft', city: city.id, officer: best(ready(), 'cha')!.id, amount: fed });
    }
    if (left() && front && city.troops > 0 && city.training < 70) tryDo(e, { kind: 'train', city: city.id, officer: best(ready(), 'lead')!.id });
    if (left() && front && threat > 0 && city.defense < city.defenseMax * 0.6 && city.gold >= 300)
      tryDo(e, { kind: 'fortify', city: city.id, officer: best(ready(), 'lead')!.id });

    // 3. People.
    if (left()) {
      const target = [...e.freeOfficersIn(city.id), ...e.prisonersIn(city.id).filter((p) => p.faction === faction)][0];
      if (target) tryDo(e, { kind: 'recruit', city: city.id, officer: best(ready(), 'cha')!.id, target: target.id });
    }
    if (left() && city.gold >= 400) {
      const unhappy = e.officersIn(city.id, faction).filter((o) => o.id !== f.ruler && o.loyalty < 65).sort((a, b) => a.loyalty - b.loyalty)[0];
      if (unhappy) tryDo(e, { kind: 'reward', city: city.id, officer: best(ready(), 'cha')!.id, target: unhappy.id });
    }
    if (left() && city.loyalty < 50 && city.food > 8000) tryDo(e, { kind: 'giveRice', city: city.id, officer: best(ready(), 'cha')!.id, amount: 2000 });
    if (left() && s.month % 4 === 1 && ready().length >= 3) tryDo(e, { kind: 'search', city: city.id, officer: best(ready(), 'int')!.id });

    // 4. Rear cities feed the front.
    if (!front && left()) supplyFront(e, city, faction);

    // 5. Build up.
    let guard = 0;
    while (left() && guard++ < 4) {
      const doer = best(ready(), 'pol')!;
      const options: Array<[number, CampaignCommand]> = [];
      if (city.agriculture < city.agricultureMax && city.gold >= 50) options.push([1 - city.agriculture / city.agricultureMax + 0.05, { kind: 'develop', city: city.id, officer: doer.id }]);
      if (city.commerce < city.commerceMax && city.gold >= 50) options.push([1 - city.commerce / city.commerceMax, { kind: 'commerce', city: city.id, officer: doer.id }]);
      if (city.floodControl < 70 && city.gold >= 50) options.push([(70 - city.floodControl) / 100, { kind: 'floodControl', city: city.id, officer: doer.id }]);
      if (front && city.troops > 0 && city.training < 90) options.push([0.2, { kind: 'train', city: city.id, officer: best(ready(), 'lead')!.id }]);
      if (front && city.population > 150000 && city.gold > 600 && city.troops < 15000 && canFeed(e, city, 2000))
        options.push([0.35, { kind: 'draft', city: city.id, officer: doer.id, amount: Math.min(2000, Math.floor(city.population / 20 / 100) * 100) }]);
      options.sort((a, b) => b[0] - a[0]);
      if (!options.length || !tryDo(e, options[0][1])) break;
    }
  }
}

function march(e: CampaignEngine, city: CampaignCity, faction: string, opts: FactionAiOptions) {
  const s = e.state;
  const ready = e.officersIn(city.id, faction).filter((o) => !o.acted);
  if (!ready.length) return;
  let pick: { target: CampaignCity; score: number } | null = null;
  for (const id of city.adjacent) {
    const t = s.cities[id];
    if (t.owner === faction) continue;
    if (t.owner && !isHostile(e, faction, t.owner)) continue;
    const defenders = t.owner ? e.officersIn(t.id, t.owner).length : 0;
    const defence = defenders ? defensePower(t) : 0;
    const ours = fieldPower(city.troops * (1 - opts.garrisonShare), city.training);
    const ratio = defence === 0 ? 99 : ours / defence;
    if (ratio < opts.attackRatio) continue;
    const score = ratio + t.population / 1e6 + (defence === 0 ? 2 : 0);
    if (!pick || score > pick.score || (score === pick.score && t.id < pick.target.id)) pick = { target: t, score };
  }
  if (!pick) return;
  const t = pick.target;
  const empty = !t.owner || !e.officersIn(t.id, t.owner).length;
  // Send the best fighters; keep the governor home unless he is the only one.
  const byPower = [...ready].sort((a, b) => b.stats.war + b.stats.lead - (a.stats.war + a.stats.lead) || a.id.localeCompare(b.id));
  const stay = city.governor && ready.length > 1 ? city.governor : null;
  const party = byPower.filter((o) => o.id !== stay).slice(0, empty ? 1 : 4);
  if (!party.length) return;
  const share = empty ? 0.25 : isFront(e, city) && threatTo(e, city) > 0 ? 1 - opts.garrisonShare : 0.85;
  const troops = Math.max(1000, Math.floor((city.troops * share) / 100) * 100);
  const food = Math.min(city.food, Math.ceil(troops * 0.4));
  tryDo(e, { kind: 'march', city: city.id, officers: party.map((o) => o.id), target: t.id, troops: Math.min(troops, city.troops), food });
}

function supplyFront(e: CampaignEngine, city: CampaignCity, faction: string) {
  const ready = e.officersIn(city.id, faction).filter((o) => !o.acted);
  const fronts = city.adjacent.map((id) => e.state.cities[id]).filter((c) => c.owner === faction && isFront(e, c));
  if (!fronts.length || !ready.length) return;
  const target = [...fronts].sort((a, b) => threatTo(e, b) - threatTo(e, a) || a.id.localeCompare(b.id))[0];
  const hungry = fronts.find((c) => foodMonths(e, c) < 4);
  if (hungry && foodMonths(e, city) > 8) {
    const food = Math.floor(city.food / 2);
    tryDo(e, { kind: 'transport', city: city.id, officer: ready[0].id, target: hungry.id, gold: 0, food, troops: 0 });
    return;
  }
  if (city.troops > 4000 || city.food > 20000) {
    const keep = Math.max(2000, Math.ceil(city.troops / e.rules.troopsPerFood) * 6);
    const troops = Math.max(0, city.troops - 2000);
    const food = Math.max(0, city.food - keep);
    if (troops + food > 0) {
      tryDo(e, { kind: 'transport', city: city.id, officer: ready[0].id, target: target.id, gold: 0, food, troops });
      return;
    }
  }
  if (e.officersIn(city.id, faction).length > 3) {
    const mover = [...ready].filter((o) => o.id !== city.governor).sort((a, b) => b.stats.war - a.stats.war || a.id.localeCompare(b.id))[0];
    if (mover) tryDo(e, { kind: 'moveOfficer', city: city.id, officer: mover.id, target: target.id });
  }
}

function diplomacy(e: CampaignEngine, faction: string) {
  const s = e.state;
  const capital = e.citiesOf(faction).find((c) => c.id === s.officers[s.factions[faction].ruler].city) ?? e.citiesOf(faction)[0];
  if (!capital || e.commandsLeft(capital.id) <= 0) return;
  const doer = e
    .officersIn(capital.id, faction)
    .filter((o) => !o.acted)
    .sort((a, b) => b.stats.cha + b.stats.int - (a.stats.cha + a.stats.int) || a.id.localeCompare(b.id))[0];
  if (!doer || capital.gold < 800) return;
  const mine = e.factionStrength(faction);
  // Neighbours: factions owning a city next to one of ours.
  const neighbours = new Set<string>();
  for (const c of e.citiesOf(faction)) for (const id of c.adjacent) {
    const o = s.cities[id].owner;
    if (o && o !== faction) neighbours.add(o);
  }
  const hostile = [...neighbours].filter((n) => isHostile(e, faction, n)).sort((a, b) => e.factionStrength(b) - e.factionStrength(a) || a.localeCompare(b));
  if (hostile.length < 2) return;
  const [strongest] = hostile;
  if (e.factionStrength(strongest) < mine * 1.3) return;
  // Make peace with the strongest so we can fight the others.
  tryDo(e, { kind: 'truce', city: capital.id, officer: doer.id, faction: strongest });
}

/** Every computer faction acts, in a fixed order (the month does not end). */
export function runAiFactions(e: CampaignEngine, opts?: FactionAiOptions, includePlayer = false): void {
  const order = Object.keys(e.state.factions).sort();
  for (const id of order) {
    if (e.state.outcome) return;
    if (!includePlayer && id === e.state.playerFaction) continue;
    runFactionAi(e, id, opts);
  }
}

/**
 * Every computer faction acts, then the month ends. If computer armies are
 * marching on the player (manual battles), the month waits for those fights.
 */
export function runAiMonth(e: CampaignEngine, opts?: FactionAiOptions, includePlayer = false): void {
  runAiFactions(e, opts, includePlayer);
  if (!e.state.outcome && !e.pendingBattles().length) e.dispatch({ kind: 'endMonth' });
}
