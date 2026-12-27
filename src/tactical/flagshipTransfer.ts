/**
 * Generic flagship transfer / succession rule.
 *
 * Shared between LOGH3's turn-based tactical engine (Müller 100%, other
 * admirals ~25%, transfers to largest surviving battleship/fast-battleship
 * squadron) and Battle-Forge's realtime battles (`flagship_succession`).
 */

export interface FlagshipCandidate {
  id: string;
  alive: boolean;
  /** Number of surviving ships / strength in this unit. */
  count: number;
  /** Whether this unit is eligible to become the new flagship (e.g. capital ship). */
  eligible: boolean;
}

export interface FlagshipTransferConfig {
  /** Base transfer chance in [0, 1] (LOGH3 default: 0.25). */
  baseChance: number;
  /** If true, transfer always succeeds when an eligible unit exists (e.g. Müller). */
  guaranteed?: boolean;
  /** Morale penalty applied to the fleet on successful transfer. */
  moralePenalty?: number;
}

export interface FlagshipTransferResult {
  transferred: boolean;
  newFlagshipId: string | null;
  moralePenalty: number;
  reason: 'transferred' | 'no_eligible_unit' | 'roll_failed';
}

/**
 * Resolve whether a commander transfers their flag after the flagship is lost.
 * Picks the eligible surviving unit with the highest `count` (tie-break by order).
 */
export function resolveFlagshipTransfer(
  candidates: readonly FlagshipCandidate[],
  config: FlagshipTransferConfig,
  randomRoll: number,
): FlagshipTransferResult {
  let best: FlagshipCandidate | null = null;
  for (const c of candidates) {
    if (!c.alive || !c.eligible || c.count <= 0) continue;
    if (!best || c.count > best.count) {
      best = c;
    }
  }

  if (!best) {
    return {
      transferred: false,
      newFlagshipId: null,
      moralePenalty: 0,
      reason: 'no_eligible_unit',
    };
  }

  const chance = config.guaranteed ? 1 : Math.max(0, Math.min(1, config.baseChance));
  if (randomRoll >= chance) {
    return {
      transferred: false,
      newFlagshipId: null,
      moralePenalty: 0,
      reason: 'roll_failed',
    };
  }

  return {
    transferred: true,
    newFlagshipId: best.id,
    moralePenalty: config.moralePenalty ?? 20,
    reason: 'transferred',
  };
}
