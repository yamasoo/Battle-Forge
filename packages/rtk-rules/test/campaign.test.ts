import { describe, expect, it } from 'vitest';
import {
  CampaignEngine,
  type CampaignCommand,
  type CampaignScenarioSpec,
  type CampaignState,
  DEFAULT_TACTICS,
  DEFAULT_TERRAINS,
  DEFAULT_UNIT_TYPES,
  type RtkData,
  autoResolveBattle,
  buildCampaignBattle,
  finishBattleByAi,
  runAiFactions,
  runAiPhase,
  createCampaignState,
  isHostile,
  runAiMonth,
  runFactionAi,
  splitTroops,
  unitTypeFor,
} from '../src/index.ts';

const off = (id: string, name: string, lead: number, war: number, int: number, pol: number, cha: number) => ({ id, name, stats: { lead, war, int, pol, cha } });

const DATA: RtkData = {
  terrains: DEFAULT_TERRAINS,
  unitTypes: DEFAULT_UNIT_TYPES,
  tactics: DEFAULT_TACTICS,
  officers: Object.fromEntries(
    [
      off('lord_a', '甲公', 80, 70, 75, 80, 95),
      off('gen_a', '甲將', 85, 92, 50, 40, 60),
      off('adv_a', '甲謀', 55, 30, 92, 85, 70),
      off('son_a', '甲子', 60, 55, 60, 60, 70),
      off('lord_b', '乙公', 70, 60, 60, 60, 60),
      off('gen_b', '乙將', 70, 75, 40, 30, 40),
      off('lord_c', '丙公', 60, 50, 50, 50, 50),
      off('hermit', '隱士', 50, 40, 90, 80, 75),
      off('youth', '少年', 70, 85, 60, 50, 60),
    ].map((o) => [o.id, o]),
  ),
};

const city = (id: string, name: string, adjacent: string[], owner: string | null, extra: Record<string, number> = {}) => ({
  id,
  name,
  adjacent,
  owner,
  population: 300000,
  agriculture: 300,
  agricultureMax: 800,
  commerce: 300,
  commerceMax: 800,
  floodControl: 60,
  defense: 0,
  defenseMax: 1500,
  gold: 2000,
  food: 20000,
  troops: 8000,
  training: 60,
  loyalty: 70,
  ...extra,
});

function scenario(over: Partial<CampaignScenarioSpec> = {}): CampaignScenarioSpec {
  return {
    id: 'test',
    name: 'Test',
    startYear: 194,
    startMonth: 1,
    playerFaction: 'a',
    factions: [
      { id: 'a', name: '甲', color: '#36f', ruler: 'lord_a' },
      { id: 'b', name: '乙', color: '#f63', ruler: 'lord_b' },
      { id: 'c', name: '丙', color: '#3c6', ruler: 'lord_c' },
    ],
    cities: [
      city('home', '本城', ['east', 'empty'], 'a'),
      city('east', '東城', ['far'], 'b', { troops: 3000 }),
      city('far', '遠城', [], 'c'),
      city('empty', '空城', [], null, { troops: 0 }),
    ],
    officers: [
      { id: 'lord_a', faction: 'a', city: 'home', born: 155, deathYear: 220, kin: ['son_a'], affinity: 75 },
      { id: 'gen_a', faction: 'a', city: 'home', born: 160, deathYear: 220, loyalty: 90, affinity: 76 },
      { id: 'adv_a', faction: 'a', city: 'home', born: 163, deathYear: 212, loyalty: 85, affinity: 74 },
      { id: 'son_a', faction: 'a', city: 'home', born: 180, debutYear: 193, deathYear: 230, loyalty: 100, affinity: 75 },
      { id: 'lord_b', faction: 'b', city: 'east', born: 150, deathYear: 210, affinity: 20 },
      { id: 'gen_b', faction: 'b', city: 'east', born: 165, deathYear: 215, loyalty: 70, affinity: 22 },
      { id: 'lord_c', faction: 'c', city: 'far', born: 150, deathYear: 230, affinity: 120 },
      { id: 'hermit', city: 'home', born: 170, deathYear: 230, hidden: true, affinity: 70 },
      { id: 'youth', city: 'home', born: 180, debutYear: 196, deathYear: 240, affinity: 75 },
    ],
    seed: 7,
    ...over,
  };
}

function engine(over: Partial<CampaignScenarioSpec> = {}, rules = {}) {
  const init = createCampaignState(scenario(over), DATA);
  return { init, e: new CampaignEngine(init, DATA, { rules }) };
}

function endMonths(e: CampaignEngine, n: number) {
  for (let i = 0; i < n; i++) expect(e.dispatch({ kind: 'endMonth' }).ok).toBe(true);
}

describe('campaign setup', () => {
  it('builds state, links neighbours both ways and picks governors', () => {
    const { e } = engine();
    expect(e.city('east').adjacent).toContain('home');
    expect(e.city('home').governor).toBe('lord_a');
    expect(e.officer('youth').status).toBe('unborn');
    expect(e.officer('hermit')).toMatchObject({ status: 'free', hidden: true });
    expect(e.officer('lord_a').loyalty).toBe(100);
  });

  it('rejects a ruler who does not serve the faction', () => {
    const bad = scenario();
    bad.factions[0].ruler = 'gen_b';
    expect(() => createCampaignState(bad, DATA)).toThrow(/ruler/);
  });

  it('rejects an officer who serves a faction before their debut year', () => {
    const bad = scenario();
    bad.officers.find((o) => o.id === 'son_a')!.debutYear = 199;
    expect(() => createCampaignState(bad, DATA)).toThrow(/debuts in 199/);
  });
});

describe('commands', () => {
  it('each officer acts once a month and each city has a command budget', () => {
    const { e } = engine();
    expect(e.commandsPerMonth(e.city('home'))).toBe(3); // 300k people + governor politics 80
    expect(e.dispatch({ kind: 'develop', city: 'home', officer: 'adv_a' }).ok).toBe(true);
    expect(e.dispatch({ kind: 'commerce', city: 'home', officer: 'adv_a' })).toMatchObject({ ok: false });
    expect(e.dispatch({ kind: 'commerce', city: 'home', officer: 'lord_a' }).ok).toBe(true);
    expect(e.dispatch({ kind: 'train', city: 'home', officer: 'gen_a' }).ok).toBe(true);
    expect(e.dispatch({ kind: 'floodControl', city: 'home', officer: 'son_a' })).toMatchObject({ ok: false }); // budget used
    endMonths(e, 1);
    expect(e.dispatch({ kind: 'floodControl', city: 'home', officer: 'son_a' })).toMatchObject({ ok: true });
  });

  it('domestic gains scale with politics and stop at the cap; gold is spent', () => {
    const { e } = engine();
    const before = e.city('home').agriculture;
    e.dispatch({ kind: 'develop', city: 'home', officer: 'adv_a' });
    const gain = e.city('home').agriculture - before;
    expect(gain).toBeGreaterThanOrEqual(25);
    expect(gain).toBeLessThanOrEqual(42);
    expect(e.city('home').gold).toBe(1950);
    e.city('home').agriculture = 800;
    endMonths(e, 1);
    expect(e.dispatch({ kind: 'develop', city: 'home', officer: 'adv_a' })).toMatchObject({ ok: false });
  });

  it('drafting costs gold and population; giving rice raises loyalty', () => {
    const { e } = engine();
    const c = e.city('home');
    expect(e.dispatch({ kind: 'draft', city: 'home', officer: 'gen_a', amount: 2000 }).ok).toBe(true);
    expect(c.troops).toBe(10000);
    expect(c.population).toBe(298000);
    expect(c.gold).toBe(1800);
    expect(e.dispatch({ kind: 'draft', city: 'home', officer: 'lord_a', amount: 999999 })).toMatchObject({ ok: false });
    const l = c.loyalty;
    expect(e.dispatch({ kind: 'giveRice', city: 'home', officer: 'lord_a', amount: 2000 }).ok).toBe(true);
    expect(c.loyalty).toBeGreaterThan(l);
  });

  it('gold arrives in January and food in July; troops eat every month', () => {
    const { e } = engine({ startMonth: 12 });
    const c = e.city('home');
    const g = c.gold;
    endMonths(e, 1); // -> January
    expect(c.gold).toBeGreaterThan(g);
    const f = c.food;
    endMonths(e, 5); // -> June: food only goes down
    expect(c.food).toBeLessThan(f);
    const f6 = c.food;
    endMonths(e, 1); // -> July harvest
    expect(c.food).toBeGreaterThan(f6);
  });

  it('marching into an empty city takes it without a battle', () => {
    const { e } = engine();
    expect(e.dispatch({ kind: 'march', city: 'home', officers: ['gen_a'], target: 'empty', troops: 2000, food: 1000 }).ok).toBe(true);
    expect(e.city('empty')).toMatchObject({ owner: 'a', troops: 2000, governor: 'gen_a' });
    expect(e.officer('gen_a').city).toBe('empty');
    expect(e.state.battles.at(-1)).toMatchObject({ city: 'empty', winner: 'a' });
  });

  it('attacking a defended city fights a real battle; losers can be taken prisoner', () => {
    const { e } = engine();
    const r = e.dispatch({ kind: 'march', city: 'home', officers: ['gen_a', 'lord_a'], target: 'east', troops: 7000, food: 5000 });
    expect(r.ok).toBe(true);
    const rep = e.state.battles.at(-1)!;
    expect(rep.days).toBeGreaterThan(0);
    expect(['a', 'b']).toContain(rep.winner);
    for (const id of rep.captured) expect(e.officer(id).status).toBe('prisoner');
    if (rep.winner === 'a') expect(e.city('east').owner).toBe('a');
    else expect(e.city('east').owner).toBe('b');
    // Officers who marched cannot act again this month.
    expect(e.dispatch({ kind: 'train', city: e.officer('gen_a').city, officer: 'gen_a' })).toMatchObject({ ok: false });
  });

  it('alliances block attacks and expire after 12 months', () => {
    const { e } = engine({ factions: [
      { id: 'a', name: '甲', color: '#36f', ruler: 'lord_a', alliances: ['b'] },
      { id: 'b', name: '乙', color: '#f63', ruler: 'lord_b' },
      { id: 'c', name: '丙', color: '#3c6', ruler: 'lord_c' },
    ] });
    expect(e.dispatch({ kind: 'march', city: 'home', officers: ['gen_a'], target: 'east', troops: 1000, food: 100 })).toMatchObject({ ok: false });
    endMonths(e, 12);
    expect(e.state.factions.a.relations.b.alliance).toBe(0);
    expect(e.dispatch({ kind: 'march', city: 'home', officers: ['gen_a'], target: 'east', troops: 1000, food: 100 }).ok).toBe(true);
  });

  it('schemes hit adjacent enemy cities and officers', () => {
    const { e } = engine({ seed: 3 });
    const l = e.city('east').loyalty;
    let landed = false;
    for (let m = 0; m < 6 && !landed; m++) {
      e.dispatch({ kind: 'rumor', city: 'home', officer: 'adv_a', target: 'east' });
      landed = e.city('east').loyalty < l;
      endMonths(e, 1);
    }
    expect(landed).toBe(true);
    expect(e.dispatch({ kind: 'rumor', city: 'home', officer: 'adv_a', target: 'far' })).toMatchObject({ ok: false }); // not adjacent
    expect(e.dispatch({ kind: 'sowDiscord', city: 'home', officer: 'adv_a', target: 'lord_b' })).toMatchObject({ ok: false }); // rulers are immune
  });
});

describe('officer ecology', () => {
  it('search finds hidden officers, who can then be recruited', () => {
    const { e } = engine({ seed: 11 });
    let months = 0;
    while (e.officer('hermit').hidden && months++ < 24) {
      e.dispatch({ kind: 'search', city: 'home', officer: 'adv_a' });
      endMonths(e, 1);
    }
    expect(e.officer('hermit').hidden).toBe(false);
    expect(e.freeOfficersIn('home').map((o) => o.id)).toContain('hermit');
    let tries = 0;
    while (e.officer('hermit').status === 'free' && tries++ < 24) {
      e.dispatch({ kind: 'recruit', city: 'home', officer: 'lord_a', target: 'hermit' });
      endMonths(e, 1);
    }
    expect(e.officer('hermit')).toMatchObject({ status: 'serving', faction: 'a', city: 'home' });
  });

  it('young officers debut as free and hidden in January of their debut year', () => {
    const { e } = engine({ startMonth: 11 });
    endMonths(e, 2); // -> Jan 195
    expect(e.officer('youth').status).toBe('unborn');
    endMonths(e, 12); // -> Jan 196
    expect(e.officer('youth')).toMatchObject({ status: 'free', hidden: true });
  });

  it('prisoners can be recruited, released or executed; execution unsettles your own officers', () => {
    const { e } = engine();
    const p = e.officer('gen_b');
    p.status = 'prisoner';
    p.faction = 'a';
    p.city = 'home';
    e.city('east').governor = 'lord_b';
    const before = e.officer('gen_a').loyalty;
    expect(e.dispatch({ kind: 'execute', city: 'home', target: 'gen_b' }).ok).toBe(true);
    expect(e.officer('gen_b').status).toBe('dead');
    expect(e.officer('gen_a').loyalty).toBe(before - 3);
    expect(e.dispatch({ kind: 'release', city: 'home', target: 'gen_b' })).toMatchObject({ ok: false });
  });

  it('officers die in their death year when lifespans are on, never when off', () => {
    const on = engine({ startYear: 211, startMonth: 11 }).e;
    endMonths(on, 14); // through Dec 212
    expect(on.officer('adv_a').status).toBe('dead');
    const off = engine({ startYear: 211, startMonth: 11 }, { lifespan: false }).e;
    endMonths(off, 14);
    expect(off.officer('adv_a').status).toBe('serving');
  });

  it('a dead ruler is succeeded by kin first', () => {
    const { e } = engine({ startYear: 219, startMonth: 11 });
    endMonths(e, 3); // lord_a dies around the end of 219/220
    if (e.officer('lord_a').status !== 'dead') endMonths(e, 12);
    expect(e.officer('lord_a').status).toBe('dead');
    expect(e.state.factions.a.ruler).toBe('son_a');
    expect(e.state.factions.a.alive).toBe(true);
  });

  it('a faction with nobody left to lead is destroyed and its cities fall empty', () => {
    const { e } = engine({ startYear: 209, startMonth: 11 });
    endMonths(e, 14);
    expect(e.officer('lord_b').status).toBe('dead');
    // gen_b inherits; once gen_b dies too the faction ends.
    if (e.state.factions.b.alive) {
      expect(e.state.factions.b.ruler).toBe('gen_b');
      endMonths(e, 72);
    }
    expect(e.state.factions.b.alive).toBe(false);
    expect(e.city('east').owner).toBeNull();
  });

  it('very low loyalty makes officers leave over time', () => {
    const { e } = engine();
    const g = e.officer('gen_a');
    g.loyalty = 5;
    g.affinity = 0; // far from the ruler's 75
    let m = 0;
    while (g.status === 'serving' && m++ < 24) endMonths(e, 1);
    expect(g.status).toBe('free');
  });
});

describe('determinism and outcomes', () => {
  it('replaying the command log reproduces the campaign exactly', () => {
    const { init, e } = engine({ seed: 99 });
    e.dispatch({ kind: 'develop', city: 'home', officer: 'adv_a' });
    e.dispatch({ kind: 'search', city: 'home', officer: 'son_a' });
    e.dispatch({ kind: 'march', city: 'home', officers: ['gen_a'], target: 'east', troops: 6000, food: 3000 });
    endMonths(e, 7);
    e.dispatch({ kind: 'draft', city: 'home', officer: 'lord_a', amount: 1000 });
    endMonths(e, 3);
    const again = CampaignEngine.replay(init, DATA, e.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(e.snapshot()));
  });

  it('owning every city wins; losing every city ends the game', () => {
    const { e } = engine({
      cities: [city('home', '本城', ['empty'], 'a'), city('empty', '空城', [], null, { troops: 0 })],
      factions: [{ id: 'a', name: '甲', color: '#36f', ruler: 'lord_a' }],
      officers: [
        { id: 'lord_a', faction: 'a', city: 'home', born: 155, deathYear: 220 },
        { id: 'gen_a', faction: 'a', city: 'home', born: 160, deathYear: 220 },
      ],
    });
    e.dispatch({ kind: 'march', city: 'home', officers: ['gen_a'], target: 'empty', troops: 1000, food: 0 });
    expect(e.state.outcome).toEqual({ winner: 'a', reason: 'unified' });
    expect(e.dispatch({ kind: 'endMonth' })).toMatchObject({ ok: false });
  });
});

describe('battle bridge', () => {
  it('picks unit types from abilities and splits troops by leadership', () => {
    const s: CampaignState = createCampaignState(scenario(), DATA);
    expect(unitTypeFor(s.officers.gen_a)).toBe('cavalry');
    expect(unitTypeFor(s.officers.adv_a)).toBe('archer');
    expect(unitTypeFor(s.officers.son_a)).toBe('foot');
    const parts = splitTroops([s.officers.gen_a, s.officers.adv_a], 1000);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(parts[0]).toBeGreaterThan(parts[1]);
  });

  it('a walled city is fought as a siege and the result is deterministic', () => {
    const s = createCampaignState(scenario(), DATA);
    const input = {
      cityName: '東城',
      attacker: { faction: 'a', officers: [s.officers.gen_a, s.officers.lord_a], troops: 9000, food: 6000, training: 80 },
      defender: { faction: 'b', officers: [s.officers.lord_b, s.officers.gen_b], troops: 4000, food: 6000, training: 50 },
      defense: 800,
      seed: 5,
    };
    const r1 = autoResolveBattle(input, DATA);
    const r2 = autoResolveBattle(input, DATA);
    expect(r1).toEqual(r2);
    expect(r1.days).toBeGreaterThan(1);
    expect(Object.keys(r1.fates).sort()).toEqual(['gen_a', 'gen_b', 'lord_a', 'lord_b']);
  });
});

describe('scenario events', () => {
  it('fire on their month only when requirements hold, once', () => {
    const { e } = engine({
      startMonth: 1,
      events: [
        {
          id: 'hermit_joins',
          trigger: { kind: 'monthStart', year: 194, month: 3, requires: { factionAlive: ['a'], officerStatus: { hermit: ['free'] } } },
          actions: [{ kind: 'joinFaction', officer: 'hermit', faction: 'a' }, { kind: 'log', text: '隱士出山' }],
        },
        { id: 'never', trigger: { kind: 'monthStart', year: 194, month: 3, requires: { factionDead: ['b'] } }, actions: [{ kind: 'log', text: 'x' }] },
        { id: 'gift', trigger: { kind: 'cityCaptured', city: 'empty', by: 'a' }, actions: [{ kind: 'addResources', city: 'empty', gold: 777 }] },
      ],
    });
    endMonths(e, 1);
    expect(e.officer('hermit').status).toBe('free');
    endMonths(e, 1); // -> March
    expect(e.officer('hermit')).toMatchObject({ status: 'serving', faction: 'a', city: 'home' });
    expect(e.state.events.fired).toEqual(['hermit_joins']);
    expect(e.state.log.some((l) => l.includes('隱士出山'))).toBe(true);
    e.dispatch({ kind: 'march', city: 'home', officers: ['gen_a'], target: 'empty', troops: 1000, food: 0 });
    expect(e.city('empty').gold).toBe(2000 + 777);
  });

  it('independence creates a new faction in a city of the old lord', () => {
    const { e } = engine({
      events: [
        {
          id: 'rebel',
          trigger: { kind: 'monthStart', year: 194, month: 2, requires: { officerFaction: { gen_a: 'a' } } },
          actions: [{ kind: 'independence', officer: 'gen_a', city: 'home', faction: { id: 'd', name: '丁', color: '#999' }, followers: ['adv_a'] }],
        },
      ],
    });
    endMonths(e, 1);
    expect(e.state.factions.d).toMatchObject({ ruler: 'gen_a', alive: true });
    expect(e.city('home').owner).toBe('d');
    expect(e.officer('adv_a').faction).toBe('d');
    // The old lord's remaining officers had nowhere to go and roam free; with no city left faction a ends next month.
    expect(e.officer('lord_a').status).toBe('free');
  });

  it('bad events are rejected when the scenario loads', () => {
    expect(() => createCampaignState(scenario({ events: [{ id: 'x', trigger: { kind: 'monthStart' }, actions: [{ kind: 'teleport' }] }] }), DATA)).toThrow(/unknown action/);
  });

  it('event progress survives replay', () => {
    const spec = { events: [{ id: 'g', trigger: { kind: 'monthStart', month: 2 }, actions: [{ kind: 'addResources', city: 'home', gold: 5 }] }] };
    const { init, e } = engine(spec);
    endMonths(e, 3);
    const again = CampaignEngine.replay(init, DATA, e.log);
    expect(again.state.events).toEqual(e.state.events);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(e.snapshot()));
  });
});

describe('faction AI', () => {
  it('computer factions develop, recruit and go to war, and it all replays', () => {
    const { init, e } = engine({ seed: 21 });
    for (let m = 0; m < 48 && !e.state.outcome; m++) runAiMonth(e, undefined, true);
    const kinds = new Set(e.log.map((c) => c.kind));
    for (const k of ['develop', 'commerce', 'march', 'endMonth']) expect(kinds.has(k as never)).toBe(true);
    expect(e.state.battles.length).toBeGreaterThan(0);
    const again = CampaignEngine.replay(init, DATA, e.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(e.snapshot()));
  }, 60_000);

  it('the player faction is skipped unless asked', () => {
    const { e } = engine();
    runAiMonth(e);
    expect(e.log.some((c) => 'city' in c && c.city === 'home')).toBe(false);
  });

  it('takes an empty neighbouring city when it has troops to spare', () => {
    const { e } = engine();
    runFactionAi(e, 'a');
    expect(e.city('empty').owner).toBe('a');
  });

  it('keeps truces: no attack on a faction it has a truce with', () => {
    const { e } = engine();
    e.state.factions.a.relations.b.truce = 6;
    e.state.factions.b.relations.a.truce = 6;
    for (let m = 0; m < 5; m++) runAiMonth(e, undefined, true);
    expect(e.state.battles.filter((b) => (b.attacker === 'a' && b.defender === 'b') || (b.attacker === 'b' && b.defender === 'a'))).toEqual([]);
    expect(isHostile(e, 'a', 'b')).toBe(false);
  });
});

describe('battles fought by hand', () => {
  const manual = (over: Partial<CampaignScenarioSpec> = {}) => {
    const init = createCampaignState(scenario(over), DATA);
    return { init, e: new CampaignEngine(init, DATA, { manualBattles: true }) };
  };
  const marchEast: CampaignCommand = { kind: 'march', city: 'home', officers: ['gen_a', 'lord_a'], target: 'east', troops: 7000, food: 5000 };

  it('a player march waits as a pending battle and holds the month', () => {
    const { e } = manual();
    expect(e.dispatch(marchEast).ok).toBe(true);
    expect(e.city('home').troops).toBe(1000);
    expect(e.pendingBattles()).toHaveLength(1);
    expect(e.city('east').owner).toBe('b');
    expect(e.dispatch({ kind: 'endMonth' })).toMatchObject({ ok: false });
    const input = e.pendingBattleInput(1)!;
    expect(input.attacker.officers.map((o) => o.id)).toEqual(['gen_a', 'lord_a']);
    expect(input.defender!.officers[0].id).toBe('lord_b');
  });

  it('fighting with the field log settles the march and replays exactly', () => {
    const { init, e } = manual();
    e.dispatch(marchEast);
    const b = buildCampaignBattle(e.pendingBattleInput(1)!, DATA);
    // The "player" plays the attacker with the computer's moves; the defender is the computer too.
    let guard = 0;
    while (!b.engine.state.outcome && guard++ < 120) runAiPhase(b.ctx, b.engine);
    expect(b.engine.state.outcome).not.toBeNull();
    expect(e.dispatch({ kind: 'fight', battle: 1, log: b.engine.log }).ok).toBe(true);
    expect(e.pendingBattles()).toHaveLength(0);
    const rep = e.state.battles.at(-1)!;
    expect(rep.winner).toBe(b.engine.state.outcome!.winner === 'attacker' ? 'a' : 'b');
    expect(e.dispatch({ kind: 'endMonth' }).ok).toBe(true);
    const again = CampaignEngine.replay(init, DATA, e.log, { manualBattles: true });
    expect(again.state).toEqual(e.state);
  });

  it('an empty log lets the computer fight it; a log that does not fit is refused', () => {
    const { e } = manual();
    e.dispatch(marchEast);
    expect(e.dispatch({ kind: 'fight', battle: 1, log: [{ kind: 'move', unitId: 'nobody', to: '0,0' }] })).toMatchObject({ ok: false });
    expect(e.dispatch({ kind: 'fight', battle: 1, log: [] }).ok).toBe(true);
    expect(e.state.battles.at(-1)!.days).toBeGreaterThan(0);
  });

  it('a half-played battle is finished by the computer', () => {
    const { e } = manual();
    e.dispatch(marchEast);
    const b = buildCampaignBattle(e.pendingBattleInput(1)!, DATA);
    runAiPhase(b.ctx, b.engine);
    expect(b.engine.state.outcome).toBeNull();
    expect(e.dispatch({ kind: 'fight', battle: 1, log: b.engine.log }).ok).toBe(true);
    finishBattleByAi(b);
    expect(e.state.battles.at(-1)!.winner).toBe(b.engine.state.outcome!.winner === 'attacker' ? 'a' : 'b');
  });

  it('computer armies marching on the player wait for the player too', () => {
    const { e } = manual({
      playerFaction: 'b',
      cities: [
        city('home', '本城', ['east', 'empty'], 'a', { troops: 20000 }),
        city('east', '東城', ['far'], 'b', { troops: 1500 }),
        city('far', '遠城', [], 'c'),
        city('empty', '空城', [], null, { troops: 0 }),
      ],
    });
    runAiFactions(e);
    const p = e.pendingBattles().find((x) => x.target === 'east');
    expect(['a', 'c']).toContain(p?.attacker);
    runAiMonth(e);
    expect(e.state.month).toBe(1);
    for (const x of e.pendingBattles()) expect(e.dispatch({ kind: 'fight', battle: x.id, log: [] }).ok).toBe(true);
    expect(e.dispatch({ kind: 'endMonth' }).ok).toBe(true);
  });

  it('computer-only marches still resolve at once', () => {
    const { e } = manual({ playerFaction: 'c' });
    e.dispatch(marchEast);
    expect(e.pendingBattles()).toHaveLength(0);
    expect(e.state.battles.at(-1)!.days).toBeGreaterThan(0);
  });

  it('a saved snapshot (with a pending battle) plays on exactly like the original', () => {
    const { e } = manual();
    e.dispatch(marchEast);
    const saved = JSON.parse(JSON.stringify(e.snapshot()));
    const loaded = new CampaignEngine(saved, DATA, { manualBattles: true });
    expect(loaded.pendingBattleInput(1)).toEqual(e.pendingBattleInput(1));
    for (const x of [e, loaded]) {
      x.dispatch({ kind: 'fight', battle: 1, log: [] });
      x.dispatch({ kind: 'endMonth' });
      runAiMonth(x);
    }
    expect(loaded.state).toEqual(e.state);
  });
});

describe('more scenario event actions', () => {
  it('setLoyalty, transferCity and a story duel', () => {
    const { init, e } = engine({
      events: [
        {
          id: 'story',
          trigger: { kind: 'monthStart', year: 194, month: 2 },
          actions: [
            { kind: 'setLoyalty', officer: 'gen_a', value: 40 },
            { kind: 'transferCity', city: 'east', faction: 'a', troops: 1000 },
            { kind: 'startDuel', a: 'gen_a', b: 'lord_c', captureLoser: true },
          ],
        },
      ],
    });
    expect(e.dispatch({ kind: 'endMonth' }).ok).toBe(true);
    expect(e.officer('gen_a').loyalty).toBeLessThanOrEqual(40);
    expect(e.city('east')).toMatchObject({ owner: 'a', troops: 1000 });
    // b's officers left the city: no neighbouring city of theirs, so they roam free.
    expect(e.officer('gen_b').faction).not.toBe('b');
    expect(e.state.log.some((l) => l.includes('單挑'))).toBe(true);
    const again = CampaignEngine.replay(init, DATA, e.log);
    expect(again.state).toEqual(e.state);
  });
});
