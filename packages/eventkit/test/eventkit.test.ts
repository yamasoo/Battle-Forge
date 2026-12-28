import { describe, expect, it } from 'vitest';
import { BUILTIN_TRIGGERS, EventRunner, type EventSpec, validateEvents } from '../src/index.ts';

interface Ctx {
  out: string[];
}

const handlers = {
  dialogue: (a: { kind: string; [k: string]: unknown }, ctx: Ctx) => ctx.out.push(`say:${a.text as string}`),
  spawnUnits: (a: { kind: string; [k: string]: unknown }, ctx: Ctx) => ctx.out.push(`spawn:${(a.units as string[]).join('+')}`),
};

const EVENTS: EventSpec[] = [
  { id: 'open', trigger: { kind: 'chapterStart' }, actions: [{ kind: 'dialogue', text: '桃園結義' }] },
  {
    id: 'reinforce',
    trigger: { kind: 'turnStart', side: 'enemy', turn: 4 },
    actions: [{ kind: 'spawnUnits', units: ['zhang_bao', 'zhang_liang'] }, { kind: 'setFlag', flag: 'reinforced' }],
  },
  { id: 'after', trigger: { kind: 'flagSet', flag: 'reinforced' }, actions: [{ kind: 'dialogue', text: '援軍到了' }] },
  { id: 'village', trigger: { kind: 'unitEntersArea', side: 'player', area: ['3,4', '4,4'] }, actions: [{ kind: 'dialogue', text: '村民' }] },
  { id: 'talk', trigger: { kind: 'unitsAdjacent', a: 'liu_bei', b: 'zhao_yun' }, actions: [{ kind: 'dialogue', text: '說服' }] },
  {
    id: 'gated',
    trigger: { kind: 'unitDefeated', unit: 'zhang_jue' },
    condition: { flags: ['reinforced'], notFlags: ['bad_end'] },
    actions: [{ kind: 'dialogue', text: '黃巾平定' }],
  },
  { id: 'every', trigger: { kind: 'turnStart', side: 'player' }, once: false, actions: [{ kind: 'dialogue', text: 'tick' }] },
];

function runner() {
  return new EventRunner<Ctx>(EVENTS, { actions: handlers });
}

describe('EventRunner', () => {
  it('fires matching events in listed order, once by default', () => {
    const r = runner();
    const ctx: Ctx = { out: [] };
    expect(r.emit({ kind: 'chapterStart' }, ctx)).toEqual(['open']);
    expect(r.emit({ kind: 'chapterStart' }, ctx)).toEqual([]);
    expect(ctx.out).toEqual(['say:桃園結義']);
  });

  it('matches parameters and cascades through flagSet', () => {
    const r = runner();
    const ctx: Ctx = { out: [] };
    expect(r.emit({ kind: 'turnStart', side: 'enemy', turn: 3 }, ctx)).toEqual([]);
    expect(r.emit({ kind: 'turnStart', side: 'enemy', turn: 4 }, ctx)).toEqual(['reinforce']);
    expect(ctx.out).toEqual(['spawn:zhang_bao+zhang_liang', 'say:援軍到了']);
    expect(r.hasFlag('reinforced')).toBe(true);
  });

  it('repeatable events fire every time', () => {
    const r = runner();
    const ctx: Ctx = { out: [] };
    r.emit({ kind: 'turnStart', side: 'player', turn: 1 }, ctx);
    r.emit({ kind: 'turnStart', side: 'player', turn: 2 }, ctx);
    expect(ctx.out).toEqual(['say:tick', 'say:tick']);
  });

  it('area, adjacency (either order) and conditions', () => {
    const r = runner();
    const ctx: Ctx = { out: [] };
    expect(r.emit({ kind: 'unitEntersArea', unit: 'x', side: 'enemy', pos: '3,4' }, ctx)).toEqual([]);
    expect(r.emit({ kind: 'unitEntersArea', unit: 'x', side: 'player', pos: '9,9' }, ctx)).toEqual([]);
    expect(r.emit({ kind: 'unitEntersArea', unit: 'x', side: 'player', pos: '4,4' }, ctx)).toEqual(['village']);
    expect(r.emit({ kind: 'unitsAdjacent', a: 'zhao_yun', b: 'liu_bei' }, ctx)).toEqual(['talk']);
    expect(r.emit({ kind: 'unitDefeated', unit: 'zhang_jue' }, ctx)).toEqual([]); // flag not set yet
    r.setFlag('reinforced', ctx);
    expect(r.emit({ kind: 'unitDefeated', unit: 'zhang_jue' }, ctx)).toEqual(['gated']);
  });

  it('state round-trips for saves', () => {
    const r = runner();
    const ctx: Ctx = { out: [] };
    r.emit({ kind: 'chapterStart' }, ctx);
    r.setFlag('reinforced', ctx);
    const saved = r.getState();
    const r2 = runner();
    r2.setState(saved);
    expect(r2.emit({ kind: 'chapterStart' }, ctx)).toEqual([]);
    expect(r2.hasFlag('reinforced')).toBe(true);
  });

  it('unknown actions throw, and runaway cascades are stopped', () => {
    const bad = new EventRunner<Ctx>([{ id: 'x', trigger: { kind: 'chapterStart' }, actions: [{ kind: 'explode' }] }], { actions: {} });
    expect(() => bad.emit({ kind: 'chapterStart' }, { out: [] })).toThrow(/no handler/);
    const loop = new EventRunner<Ctx>(
      [{ id: 'loop', trigger: { kind: 'ping' }, once: false, actions: [{ kind: 'ping' }] }],
      { actions: { ping: (_a, ctx, run) => void run.emit({ kind: 'ping' }, ctx) }, maxDepth: 4 },
    );
    expect(() => loop.emit({ kind: 'ping' }, { out: [] })).toThrow(/deeper than 4/);
  });
});

describe('validateEvents', () => {
  it('passes the sample set', () => {
    const issues = validateEvents(EVENTS, { triggers: BUILTIN_TRIGGERS, actions: ['dialogue', 'spawnUnits'] });
    expect(issues).toEqual([]);
  });

  it('reports duplicates, unknown kinds and flags that are never set', () => {
    const issues = validateEvents(
      [
        { id: 'a', trigger: { kind: 'chapterStart' }, actions: [{ kind: 'dialogue' }] },
        { id: 'a', trigger: { kind: 'nope' }, actions: [{ kind: 'warp' }] },
        { id: 'c', trigger: { kind: 'flagSet', flag: 'ghost' }, condition: { flags: ['ghost2'] }, actions: [] },
      ],
      { triggers: BUILTIN_TRIGGERS, actions: ['dialogue'] },
    );
    const msgs = issues.map((i) => `${i.eventId}:${i.message}`);
    expect(msgs).toContain('a:duplicate event id');
    expect(msgs).toContain('a:unknown trigger "nope"');
    expect(msgs).toContain('a:unknown action "warp"');
    expect(msgs).toContain('c:no actions');
    expect(msgs).toContain('c:flag "ghost2" is never set');
    expect(msgs).toContain('c:flag "ghost" is never set');
  });
});
