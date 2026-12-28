import { TurnRng } from './rng.ts';

/** Minimum a unit needs for the turn engine. Rule sets add their own fields. */
export interface TurnUnit {
  id: string;
  side: string;
  /** Position key (e.g. a hex key "q,r"); the engine never interprets it. */
  pos: string;
  acted: boolean;
  alive: boolean;
}

export interface BattleOutcome {
  winner: string | null;
  reason: string;
}

export interface TurnState<U extends TurnUnit = TurnUnit, X = unknown> {
  turn: number;
  /** Side order, e.g. ["player", "enemy", "ally"]. */
  sides: string[];
  activeSide: number;
  units: U[];
  /** A unit that has moved this phase but not yet acted; its move can be undone. */
  pendingMove: { unitId: string; from: string } | null;
  outcome: BattleOutcome | null;
  rngState: number;
  /** Present only in CT mode (rules.ctSpeed given): Charge Time per unit and the unit whose turn it is. */
  ct?: CtState;
  /** Rule-specific data (weather, fires, supplies...). */
  extra: X;
}

/**
 * CT (Final Fantasy Tactics style): every tick each unit gains CT equal to its speed; at 100 it takes a
 * turn of its own. Ending the turn after moving and acting leaves CT 0, after only one of them 20, after
 * neither 40, so a unit that holds back comes round sooner. `ticksPerTurn` ticks make one turn (day).
 */
export interface CtState {
  values: Record<string, number>;
  clock: number;
  active: string | null;
  moved: boolean;
  acted: boolean;
}

export type Command =
  | { kind: 'move'; unitId: string; to: string }
  | { kind: 'undoMove'; unitId: string }
  | { kind: 'act'; unitId: string; action: string; target?: string; data?: unknown }
  | { kind: 'wait'; unitId: string }
  | { kind: 'endPhase' };

export interface TurnRules<U extends TurnUnit = TurnUnit, X = unknown> {
  /** Is `to` a legal destination for this unit right now? */
  canMove(state: TurnState<U, X>, unit: U, to: string): boolean;
  canAct?(state: TurnState<U, X>, unit: U, action: string, target: string | undefined, data: unknown): boolean;
  /** Resolve an action (attack, tactic, item...). Mutate `state` in place; use only `rng` for chance. */
  applyAction(state: TurnState<U, X>, unit: U, action: string, target: string | undefined, data: unknown, rng: TurnRng): void;
  /** CT mode: a unit's speed (CT gained per tick). Giving this switches the engine from side phases to CT. */
  ctSpeed?(state: TurnState<U, X>, unit: U): number;
  /** CT mode: ticks per turn (default 10). */
  ctTicksPerTurn?: number;
  /** CT mode: skip this unit's turn when it comes round (e.g. confused). */
  ctSkip?(state: TurnState<U, X>, unit: U): boolean;
  /** Actions that do not use up the unit's turn (e.g. 戰棋線 精神指令); the unit may still move and act. */
  isFreeAction?(action: string): boolean;
  /** Start-of-phase effects (healing, fire spread, reinforcements). */
  onPhaseStart?(state: TurnState<U, X>, side: string, rng: TurnRng): void;
  /** Return an outcome when the battle is decided. */
  checkOver?(state: TurnState<U, X>): BattleOutcome | null;
  /** Battle ends after this many full rounds. */
  maxTurns?: number;
  /** Who wins when maxTurns runs out (e.g. the defender). */
  timeoutWinner?: string | null;
}

export type DispatchResult = { ok: true } | { ok: false; reason: string };

function clone<T>(v: T): T {
  return structuredClone(v);
}

/**
 * Side-phase turn engine: every unit of the active side moves once (undoable)
 * and then acts or waits; ending the phase hands over to the next side.
 * Every accepted command is logged, so seed + initial state + log replays exactly.
 */
export class TurnEngine<U extends TurnUnit = TurnUnit, X = unknown> {
  readonly state: TurnState<U, X>;
  readonly log: Command[] = [];
  private readonly rng: TurnRng;

  constructor(
    initial: TurnState<U, X>,
    private readonly rules: TurnRules<U, X>,
    seed?: number,
  ) {
    this.state = clone(initial);
    this.rng = new TurnRng(seed ?? initial.rngState);
    this.state.rngState = this.rng.getState();
    if (this.state.turn < 1) this.state.turn = 1;
    if (this.rules.ctSpeed) {
      if (!this.state.ct) {
        this.state.ct = { values: {}, clock: 0, active: null, moved: false, acted: false };
        for (const side of this.state.sides) this.rules.onPhaseStart?.(this.state, side, this.rng);
        this.ctAdvance();
      }
    } else this.rules.onPhaseStart?.(this.state, this.activeSide, this.rng);
    this.sync();
  }

  /** True when the engine runs in CT mode. */
  get ctMode(): boolean {
    return !!this.rules.ctSpeed;
  }

  /**
   * Upcoming turns in CT mode (the active unit first), by simulating ticks on a copy.
   * Ignores reinforcements and speed changes that have not happened yet.
   */
  ctForecast(count = 8): string[] {
    const ct = this.state.ct;
    if (!ct || !this.rules.ctSpeed) return [];
    const alive = this.state.units.filter((u) => u.alive);
    const values = { ...ct.values };
    const out: string[] = ct.active ? [ct.active] : [];
    if (ct.active) values[ct.active] = this.ctCost(ct.moved, ct.acted);
    for (let guard = 0; out.length < count && guard < 2000 && alive.length; guard++) {
      for (const u of alive) values[u.id] = (values[u.id] ?? 0) + Math.max(1, this.rules.ctSpeed(this.state, u));
      for (;;) {
        const ready = alive.filter((u) => (values[u.id] ?? 0) >= 100).sort((a, b) => values[b.id] - values[a.id] || alive.indexOf(a) - alive.indexOf(b));
        if (!ready.length || out.length >= count) break;
        out.push(ready[0].id);
        values[ready[0].id] = this.ctCost(false, true);
      }
    }
    return out;
  }

  private ctCost(moved: boolean, acted: boolean): number {
    return moved && acted ? 0 : moved || acted ? 20 : 40;
  }

  /** Tick until a unit reaches 100 CT and make it the active one; new turns run every side's phase-start effects. */
  private ctAdvance(): void {
    const s = this.state;
    const ct = s.ct!;
    const per = this.rules.ctTicksPerTurn ?? 10;
    for (let guard = 0; guard < 10000; guard++) {
      if (s.outcome) return;
      const alive = s.units.filter((u) => u.alive);
      if (!alive.length) return;
      const ready = alive.filter((u) => (ct.values[u.id] ?? 0) >= 100).sort((a, b) => ct.values[b.id] - ct.values[a.id] || alive.indexOf(a) - alive.indexOf(b));
      if (ready.length) {
        const u = ready[0];
        ct.active = u.id;
        ct.moved = false;
        ct.acted = false;
        s.pendingMove = null;
        s.activeSide = Math.max(0, s.sides.indexOf(u.side));
        for (const o of s.units) o.acted = o.id !== u.id;
        if (this.rules.ctSkip?.(s, u)) {
          ct.values[u.id] = this.ctCost(false, false);
          u.acted = true;
          continue;
        }
        return;
      }
      // Ticks 1..per are turn 1, per+1..2·per turn 2, and so on.
      if (ct.clock > 0 && ct.clock % per === 0) {
        s.turn += 1;
        if (this.rules.maxTurns !== undefined && s.turn > this.rules.maxTurns) {
          s.outcome = { winner: this.rules.timeoutWinner ?? null, reason: 'timeout' };
          return;
        }
        for (const side of s.sides) this.rules.onPhaseStart?.(s, side, this.rng);
        this.checkOver();
        if (s.outcome) return;
      }
      ct.clock += 1;
      for (const u of s.units.filter((x) => x.alive)) ct.values[u.id] = (ct.values[u.id] ?? 0) + Math.max(1, this.rules.ctSpeed!(s, u));
    }
  }

  /** Rebuild an engine by replaying a command log from the same starting point. */
  static replay<U extends TurnUnit, X>(
    initial: TurnState<U, X>,
    rules: TurnRules<U, X>,
    seed: number,
    log: readonly Command[],
  ): TurnEngine<U, X> {
    const e = new TurnEngine(initial, rules, seed);
    for (const cmd of log) {
      const r = e.dispatch(cmd);
      if (!r.ok) throw new Error(`replay failed at ${JSON.stringify(cmd)}: ${r.reason}`);
    }
    return e;
  }

  get activeSide(): string {
    return this.state.sides[this.state.activeSide];
  }

  unit(id: string): U | undefined {
    return this.state.units.find((u) => u.id === id);
  }

  /** Units of the active side that can still do something this phase. */
  readyUnits(): U[] {
    return this.state.units.filter((u) => u.side === this.activeSide && u.alive && !u.acted);
  }

  snapshot(): TurnState<U, X> {
    return clone(this.state);
  }

  dispatch(cmd: Command): DispatchResult {
    if (this.state.outcome) return { ok: false, reason: 'battle is over' };
    const r = this.apply(cmd);
    if (r.ok) {
      this.log.push(clone(cmd));
      this.sync();
    }
    return r;
  }

  private apply(cmd: Command): DispatchResult {
    const s = this.state;
    if (cmd.kind === 'endPhase') {
      this.endPhase();
      return { ok: true };
    }
    const u = this.unit(cmd.unitId);
    if (!u) return { ok: false, reason: `no unit ${cmd.unitId}` };
    if (u.side !== this.activeSide) return { ok: false, reason: `${u.id} is not on the active side` };
    if (!u.alive) return { ok: false, reason: `${u.id} is out of action` };
    if (u.acted) return { ok: false, reason: `${u.id} has already acted` };
    const pending = s.pendingMove;

    switch (cmd.kind) {
      case 'move': {
        if (pending && pending.unitId !== u.id) return { ok: false, reason: `${pending.unitId} must act or wait first` };
        if (pending) return { ok: false, reason: `${u.id} already moved; undo first` };
        if (cmd.to !== u.pos && !this.rules.canMove(s, u, cmd.to)) return { ok: false, reason: `illegal move to ${cmd.to}` };
        s.pendingMove = { unitId: u.id, from: u.pos };
        u.pos = cmd.to;
        if (s.ct) s.ct.moved = cmd.to !== s.pendingMove.from;
        return { ok: true };
      }
      case 'undoMove': {
        if (!pending || pending.unitId !== u.id) return { ok: false, reason: `${u.id} has no move to undo` };
        u.pos = pending.from;
        s.pendingMove = null;
        if (s.ct) s.ct.moved = false;
        return { ok: true };
      }
      case 'act': {
        if (pending && pending.unitId !== u.id) return { ok: false, reason: `${pending.unitId} must act or wait first` };
        if (this.rules.canAct && !this.rules.canAct(s, u, cmd.action, cmd.target, cmd.data)) {
          return { ok: false, reason: `illegal action ${cmd.action}` };
        }
        this.rules.applyAction(s, u, cmd.action, cmd.target, cmd.data, this.rng);
        if (!this.rules.isFreeAction?.(cmd.action)) {
          u.acted = true;
          s.pendingMove = null;
          if (s.ct) s.ct.acted = true;
        }
        this.checkOver();
        return { ok: true };
      }
      case 'wait': {
        if (pending && pending.unitId !== u.id) return { ok: false, reason: `${pending.unitId} must act or wait first` };
        u.acted = true;
        s.pendingMove = null;
        this.checkOver();
        return { ok: true };
      }
    }
  }

  private endPhase(): void {
    const s = this.state;
    if (s.ct) {
      // CT mode: ending the phase ends the active unit's turn.
      s.pendingMove = null;
      if (s.ct.active) {
        s.ct.values[s.ct.active] = this.ctCost(s.ct.moved, s.ct.acted);
        const u = this.unit(s.ct.active);
        if (u) u.acted = true;
      }
      s.ct.active = null;
      this.ctAdvance();
      this.checkOver();
      return;
    }
    s.pendingMove = null;
    for (const u of s.units) if (u.side === this.activeSide) u.acted = true;
    s.activeSide += 1;
    if (s.activeSide >= s.sides.length) {
      s.activeSide = 0;
      s.turn += 1;
      if (this.rules.maxTurns !== undefined && s.turn > this.rules.maxTurns) {
        s.outcome = { winner: this.rules.timeoutWinner ?? null, reason: 'timeout' };
        return;
      }
    }
    for (const u of s.units) if (u.side === this.activeSide) u.acted = false;
    this.rules.onPhaseStart?.(s, this.activeSide, this.rng);
    this.checkOver();
  }

  private checkOver(): void {
    const o = this.rules.checkOver?.(this.state);
    if (o) this.state.outcome = o;
  }

  private sync(): void {
    this.state.rngState = this.rng.getState();
  }
}
