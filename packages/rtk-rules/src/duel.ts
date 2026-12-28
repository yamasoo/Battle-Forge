import { TurnRng } from '@battle-forge/turnkit';

/**
 * 一騎討: a turn-based mini-game. Each round both officers pick a command at the same time.
 *   全力一擊 (heavy) beats 攻擊 (attack) on damage, but 防守 (guard) blocks it and counters;
 *   虛招 (feint) slips past 防守; 攻擊 and 全力一擊 both punish a 虛招.
 *   撤退 (retreat) tries to end the duel; failing means taking the other side's blow.
 * Nobody dies: at 0 stamina the loser is captured or escapes.
 */
export type DuelCommand = 'attack' | 'heavy' | 'guard' | 'feint' | 'retreat';

export const DUEL_COMMANDS: readonly DuelCommand[] = ['attack', 'heavy', 'guard', 'feint', 'retreat'];

export const DUEL_COMMAND_NAMES: Record<DuelCommand, string> = {
  attack: '攻擊',
  heavy: '全力一擊',
  guard: '防守',
  feint: '虛招',
  retreat: '撤退',
};

export interface Duelist {
  id: string;
  name: string;
  war: number;
}

export interface DuelRound {
  round: number;
  a: DuelCommand;
  b: DuelCommand;
  damageToA: number;
  damageToB: number;
  hpA: number;
  hpB: number;
  text: string;
}

export interface DuelResult {
  /** 'a', 'b' or null for a draw / successful retreat. */
  winner: 'a' | 'b' | null;
  /** What happened to the loser (or to the one who retreated). */
  loserFate: 'captured' | 'fled' | null;
  reason: 'ko' | 'retreat' | 'rounds' | 'refused';
}

export const DUEL_MAX_ROUNDS = 10;

/** Damage multiplier for (my command, their command) -> how hard my blow lands. */
const LANDS: Record<DuelCommand, Record<DuelCommand, number>> = {
  attack: { attack: 1, heavy: 1, guard: 0.4, feint: 1.5, retreat: 1 },
  heavy: { attack: 2, heavy: 2, guard: 0, feint: 2, retreat: 2 },
  guard: { attack: 0, heavy: 1.2, guard: 0, feint: 0, retreat: 0 },
  feint: { attack: 0, heavy: 0, guard: 1.5, feint: 0.5, retreat: 0.5 },
  retreat: { attack: 0, heavy: 0, guard: 0, feint: 0, retreat: 0 },
};

export function duelStamina(war: number): number {
  return 40 + war;
}

/** Chance (%) that the challenged officer accepts. Stronger officers accept more readily. */
export function acceptRate(challenger: Duelist, defender: Duelist): number {
  return Math.max(10, Math.min(95, 60 + (defender.war - challenger.war) * 2));
}

export type DuelPolicy = (self: { hp: number; war: number }, foe: { hp: number; war: number; last: DuelCommand | null }, rng: TurnRng) => DuelCommand;

/** Simple deterministic-under-seed AI: reads the opponent's last move and its own stamina. */
export const defaultDuelPolicy: DuelPolicy = (self, foe, rng) => {
  if (self.hp < 20 && self.war + 10 < foe.war && rng.chance1rn(50)) return 'retreat';
  const roll = rng.int(100);
  switch (foe.last) {
    case 'heavy':
      return roll < 50 ? 'guard' : roll < 80 ? 'attack' : 'feint';
    case 'guard':
      return roll < 55 ? 'feint' : roll < 80 ? 'heavy' : 'attack';
    case 'feint':
      return roll < 50 ? 'heavy' : roll < 85 ? 'attack' : 'guard';
    default:
      return roll < 35 ? 'attack' : roll < 60 ? 'heavy' : roll < 80 ? 'guard' : 'feint';
  }
};

export class DuelSession {
  readonly rounds: DuelRound[] = [];
  readonly accepted: boolean;
  hpA: number;
  hpB: number;
  readonly maxA: number;
  readonly maxB: number;
  result: DuelResult | null = null;
  private readonly rng: TurnRng;
  private lastA: DuelCommand | null = null;
  private lastB: DuelCommand | null = null;

  constructor(
    seed: number,
    readonly a: Duelist,
    readonly b: Duelist,
    private readonly policyB: DuelPolicy = defaultDuelPolicy,
    /** Story duels cannot be refused (the roll is still made, so the dice stay in step). */
    forceAccept = false,
  ) {
    this.rng = new TurnRng(seed);
    this.maxA = this.hpA = duelStamina(a.war);
    this.maxB = this.hpB = duelStamina(b.war);
    this.accepted = this.rng.chance1rn(acceptRate(a, b)) || forceAccept;
    if (!this.accepted) this.result = { winner: null, loserFate: null, reason: 'refused' };
  }

  get done(): boolean {
    return this.result !== null;
  }

  private blow(attacker: Duelist, defender: Duelist, mult: number): number {
    if (mult <= 0) return 0;
    const ratio = Math.pow(attacker.war / Math.max(1, defender.war), 1.5);
    const spread = 0.8 + this.rng.next() * 0.4;
    return Math.max(1, Math.round(10 * ratio * mult * spread));
  }

  /** Play one round with A's command; B's command comes from its policy. */
  step(cmdA: DuelCommand): DuelRound {
    if (this.result) throw new Error('duel is over');
    const cmdB = this.policyB({ hp: this.hpB, war: this.b.war }, { hp: this.hpA, war: this.a.war, last: this.lastA }, this.rng);
    return this.resolve(cmdA, cmdB);
  }

  /** Play one round with both commands given (AI vs AI or tests). */
  resolve(cmdA: DuelCommand, cmdB: DuelCommand): DuelRound {
    if (this.result) throw new Error('duel is over');
    const round = this.rounds.length + 1;
    let dA = 0;
    let dB = 0;
    let text = '';
    const fleeChance = (self: Duelist, foe: Duelist) => Math.max(20, Math.min(90, 50 + self.war - foe.war));

    const aFlees = cmdA === 'retreat' && this.rng.chance1rn(fleeChance(this.a, this.b));
    const bFlees = cmdB === 'retreat' && this.rng.chance1rn(fleeChance(this.b, this.a));
    if (aFlees || bFlees) {
      text = aFlees && bFlees ? '雙方同時收兵。' : `${aFlees ? this.a.name : this.b.name}撥馬退走。`;
      this.result = { winner: aFlees && bFlees ? null : aFlees ? 'b' : 'a', loserFate: aFlees && bFlees ? null : 'fled', reason: 'retreat' };
    } else {
      dB = this.blow(this.a, this.b, LANDS[cmdA][cmdB]);
      dA = this.blow(this.b, this.a, LANDS[cmdB][cmdA]);
      this.hpA = Math.max(0, this.hpA - dA);
      this.hpB = Math.max(0, this.hpB - dB);
      text = `${this.a.name}${DUEL_COMMAND_NAMES[cmdA]}、${this.b.name}${DUEL_COMMAND_NAMES[cmdB]}`;
      if (this.hpA === 0 || this.hpB === 0) {
        const loser = this.hpA === 0 && this.hpB === 0 ? (this.rng.chance1rn(50) ? 'a' : 'b') : this.hpA === 0 ? 'a' : 'b';
        const winner = loser === 'a' ? 'b' : 'a';
        const w = winner === 'a' ? this.a : this.b;
        const l = loser === 'a' ? this.a : this.b;
        const captured = this.rng.chance1rn(Math.max(20, Math.min(90, 50 + w.war - l.war)));
        this.result = { winner, loserFate: captured ? 'captured' : 'fled', reason: 'ko' };
        text += `，${l.name}${captured ? '被擒' : '敗逃'}。`;
      } else if (round >= DUEL_MAX_ROUNDS) {
        this.result = { winner: null, loserFate: null, reason: 'rounds' };
        text += '，不分勝負。';
      } else text += '。';
    }
    const r: DuelRound = { round, a: cmdA, b: cmdB, damageToA: dA, damageToB: dB, hpA: this.hpA, hpB: this.hpB, text };
    this.rounds.push(r);
    this.lastA = cmdA;
    this.lastB = cmdB;
    return r;
  }

  /** Let both sides play by policy until the duel ends (used for AI challenges). */
  autoPlay(policyA: DuelPolicy = defaultDuelPolicy): DuelResult {
    while (!this.result) {
      const cmdA = policyA({ hp: this.hpA, war: this.a.war }, { hp: this.hpB, war: this.b.war, last: this.lastB }, this.rng);
      this.step(cmdA);
    }
    return this.result!;
  }
}
