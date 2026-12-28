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
  /** Rule-specific data (weather, fires, supplies...). */
  extra: X;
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
    this.rules.onPhaseStart?.(this.state, this.activeSide, this.rng);
    this.sync();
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
        return { ok: true };
      }
      case 'undoMove': {
        if (!pending || pending.unitId !== u.id) return { ok: false, reason: `${u.id} has no move to undo` };
        u.pos = pending.from;
        s.pendingMove = null;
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
