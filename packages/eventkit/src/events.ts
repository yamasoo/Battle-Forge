/**
 * Declarative events: "when this happens (trigger), if these flags hold
 * (condition), do these things (actions)". Everything is plain JSON so the
 * Studio can edit it with forms and an AI writer can generate it.
 */

export interface EventTrigger {
  kind: string;
  [param: string]: unknown;
}

export interface EventAction {
  kind: string;
  [param: string]: unknown;
}

export interface EventCondition {
  /** All of these flags must be set. */
  flags?: string[];
  /** None of these flags may be set. */
  notFlags?: string[];
}

export interface EventSpec {
  id: string;
  trigger: EventTrigger;
  condition?: EventCondition;
  /** Fire at most once (default true). */
  once?: boolean;
  actions: EventAction[];
}

/** Something that happened in the game, matched against triggers. */
export interface EventSignal {
  kind: string;
  [field: string]: unknown;
}

export type TriggerMatcher = (trigger: EventTrigger, signal: EventSignal) => boolean;
export type ActionHandler<C> = (action: EventAction, ctx: C, runner: EventRunner<C>) => void;

export interface EventRunnerState {
  flags: string[];
  fired: string[];
}

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Default: every trigger parameter that is set must equal the signal's field. */
export const matchParams: TriggerMatcher = (trigger, signal) => {
  for (const [k, v] of Object.entries(trigger)) {
    if (k === 'kind' || v === undefined) continue;
    if (!sameValue(signal[k], v)) return false;
  }
  return true;
};

/** Built-in matchers for triggers whose parameters are not plain equality. */
export const BUILTIN_MATCHERS: Record<string, TriggerMatcher> = {
  /** { area: string[] position keys, unit?, side? } vs signal { unit, side, pos } */
  unitEntersArea: (t, s) => {
    const area = (t.area as string[] | undefined) ?? [];
    if (!area.includes(s.pos as string)) return false;
    if (t.unit !== undefined && t.unit !== s.unit) return false;
    if (t.side !== undefined && t.side !== s.side) return false;
    return true;
  },
  /** { a, b } vs signal { a, b } in either order */
  unitsAdjacent: (t, s) => (t.a === s.a && t.b === s.b) || (t.a === s.b && t.b === s.a),
  battleBetween: (t, s) => (t.a === s.a && t.b === s.b) || (t.a === s.b && t.b === s.a),
  /** { unit, ratio } vs signal { unit, ratio } - fires once the ratio drops below */
  hpBelow: (t, s) => t.unit === s.unit && typeof s.ratio === 'number' && s.ratio < (t.ratio as number),
};

/** Triggers and actions the runner understands without extra handlers. */
export const BUILTIN_TRIGGERS = [
  'chapterStart',
  'chapterEnd',
  'turnStart',
  'monthStart',
  'unitEntersArea',
  'unitsAdjacent',
  'battleBetween',
  'unitDefeated',
  'hpBelow',
  'flagSet',
  'officerDebut',
  'cityCaptured',
  'rulerDied',
] as const;

export interface EventRunnerOptions<C> {
  matchers?: Record<string, TriggerMatcher>;
  actions: Record<string, ActionHandler<C>>;
  /** Max nested flagSet cascades before stopping (protects against loops). */
  maxDepth?: number;
}

export class EventRunner<C> {
  private flags = new Set<string>();
  private fired = new Set<string>();
  private readonly matchers: Record<string, TriggerMatcher>;
  private readonly actions: Record<string, ActionHandler<C>>;
  private readonly maxDepth: number;
  private depth = 0;

  constructor(
    private readonly events: readonly EventSpec[],
    opts: EventRunnerOptions<C>,
  ) {
    this.matchers = { ...BUILTIN_MATCHERS, ...opts.matchers };
    this.actions = {
      setFlag: (a, ctx, r) => r.setFlag(a.flag as string, ctx),
      clearFlag: (a) => this.flags.delete(a.flag as string),
      ...opts.actions,
    };
    this.maxDepth = opts.maxDepth ?? 8;
  }

  hasFlag(flag: string): boolean {
    return this.flags.has(flag);
  }

  /** Set a flag and fire any `flagSet` events listening for it. */
  setFlag(flag: string, ctx: C): void {
    if (this.flags.has(flag)) return;
    this.flags.add(flag);
    this.emit({ kind: 'flagSet', flag }, ctx);
  }

  /**
   * Run every matching event for this signal, in the order they are listed.
   * Returns the ids of events that fired.
   */
  emit(signal: EventSignal, ctx: C): string[] {
    if (this.depth >= this.maxDepth) throw new Error(`event cascade deeper than ${this.maxDepth} at ${signal.kind}`);
    this.depth++;
    const firedNow: string[] = [];
    try {
      for (const ev of this.events) {
        if (ev.trigger.kind !== signal.kind) continue;
        if ((ev.once ?? true) && this.fired.has(ev.id)) continue;
        const match = this.matchers[ev.trigger.kind] ?? matchParams;
        if (!match(ev.trigger, signal)) continue;
        if (!this.conditionHolds(ev.condition)) continue;
        this.fired.add(ev.id);
        firedNow.push(ev.id);
        for (const action of ev.actions) {
          const handler = this.actions[action.kind];
          if (!handler) throw new Error(`event ${ev.id}: no handler for action "${action.kind}"`);
          handler(action, ctx, this);
        }
      }
    } finally {
      this.depth--;
    }
    return firedNow;
  }

  private conditionHolds(c: EventCondition | undefined): boolean {
    if (!c) return true;
    if (c.flags?.some((f) => !this.flags.has(f))) return false;
    if (c.notFlags?.some((f) => this.flags.has(f))) return false;
    return true;
  }

  getState(): EventRunnerState {
    return { flags: [...this.flags].sort(), fired: [...this.fired].sort() };
  }

  setState(s: EventRunnerState): void {
    this.flags = new Set(s.flags);
    this.fired = new Set(s.fired);
  }
}

export interface EventIssue {
  eventId: string;
  message: string;
}

/**
 * Check a list of events before export: duplicate ids, unknown trigger/action
 * kinds, and flags that are required but never set anywhere.
 */
export function validateEvents(
  events: readonly EventSpec[],
  known: { triggers: readonly string[]; actions: readonly string[]; initialFlags?: readonly string[] },
): EventIssue[] {
  const issues: EventIssue[] = [];
  const ids = new Set<string>();
  const setFlags = new Set<string>(known.initialFlags ?? []);
  for (const ev of events) {
    for (const a of ev.actions) if (a.kind === 'setFlag' && typeof a.flag === 'string') setFlags.add(a.flag);
  }
  const actionKinds = new Set(['setFlag', 'clearFlag', ...known.actions]);
  const triggerKinds = new Set(known.triggers);
  for (const ev of events) {
    if (ids.has(ev.id)) issues.push({ eventId: ev.id, message: 'duplicate event id' });
    ids.add(ev.id);
    if (!triggerKinds.has(ev.trigger.kind)) issues.push({ eventId: ev.id, message: `unknown trigger "${ev.trigger.kind}"` });
    if (!ev.actions.length) issues.push({ eventId: ev.id, message: 'no actions' });
    for (const a of ev.actions) {
      if (!actionKinds.has(a.kind)) issues.push({ eventId: ev.id, message: `unknown action "${a.kind}"` });
    }
    const needed = [...(ev.condition?.flags ?? []), ...(ev.trigger.kind === 'flagSet' ? [ev.trigger.flag as string] : [])];
    for (const f of needed) {
      if (!setFlags.has(f)) issues.push({ eventId: ev.id, message: `flag "${f}" is never set` });
    }
  }
  return issues;
}
