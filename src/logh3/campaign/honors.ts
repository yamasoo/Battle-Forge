import type { Logh3Admiral, Logh3FactionId } from '../types';
import type { Logh3BattleEngine } from '../tactical/phaseEngine';
import type { Logh3CampaignState } from './state';

export const EMPIRE_RANK_LADDER = [
  { minMerit: 0, title: '少將' },
  { minMerit: 400, title: '中將' },
  { minMerit: 1000, title: '上將' },
  { minMerit: 2000, title: '一級上將' },
  { minMerit: 3500, title: '元帥' },
] as const;

export const ALLIANCE_RANK_LADDER = [
  { minMerit: 0, title: '准將' },
  { minMerit: 400, title: '少將' },
  { minMerit: 1000, title: '中將' },
  { minMerit: 2000, title: '上將' },
  { minMerit: 3500, title: '元帥' },
] as const;

export interface AdmiralBattleHonorOutcome {
  admiralId: number;
  admiralName: string;
  meritGained: number;
  newMerit: number;
  promotedTo?: string;
  fate: 'survived' | 'kia' | 'captured';
}

export function resolveRankForMerit(faction: Logh3FactionId, merit: number): string {
  const ladder = faction === 0 ? EMPIRE_RANK_LADDER : ALLIANCE_RANK_LADDER;
  let rank: string = ladder[0].title;
  for (const step of ladder) {
    if (merit >= step.minMerit) rank = step.title;
  }
  return rank;
}

/**
 * Deterministic pseudo-random roll in [0, 1) from integer inputs so post-battle
 * KIA/POW fate is reproducible across replays unless a custom `rollFn` is passed.
 */
function deterministicRoll(a: number, b: number, c: number): number {
  let x = (a * 374761393 + b * 668265263 + c * 1442695041) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * Resolve post-battle merit awards, rank promotions, and KIA / POW fate for
 * admirals who participated in a tactical battle.
 */
export function applyPostBattleAdmiralHonors(
  state: Logh3CampaignState,
  engine: Logh3BattleEngine,
  regionId: number,
  rollFn?: (admiral: Logh3Admiral) => number,
): AdmiralBattleHonorOutcome[] {
  const outcomes: AdmiralBattleHonorOutcome[] = [];

  // Aggregate volley damage dealt per fleet from battle events
  const damageByFleetName = new Map<string, number>();
  for (const ev of engine.events) {
    if (ev.kind === 'volley' && ev.attackerName && ev.value) {
      damageByFleetName.set(
        ev.attackerName,
        (damageByFleetName.get(ev.attackerName) ?? 0) + Math.max(0, ev.value),
      );
    }
  }

  for (const tf of engine.fleets) {
    const adm = state.admirals.find((a) => a.id === tf.admiral.id);
    if (!adm || !adm.alive) continue;

    const prevRank = adm.rank ?? resolveRankForMerit(adm.faction, adm.merit ?? 0);
    const dmgDealt = damageByFleetName.get(tf.name) ?? 0;
    const winBonus = engine.winner === tf.faction ? 300 : 0;
    const meritGained = Math.max(25, Math.round(dmgDealt / 10) + winBonus);

    adm.merit = (adm.merit ?? 0) + meritGained;
    const nextRank = resolveRankForMerit(adm.faction, adm.merit);
    let promotedTo: string | undefined;
    if (nextRank !== prevRank) {
      adm.rank = nextRank;
      promotedTo = nextRank;
      state.events.push({
        year: state.year,
        month: state.month,
        kind: 'battle',
        regionId,
        detail: `${adm.name} 因戰功卓著晉升為 ${nextRank}（累積功績 ${adm.merit}）`,
      });
    } else {
      adm.rank = nextRank;
    }

    let fate: AdmiralBattleHonorOutcome['fate'] = 'survived';
    if (!tf.alive) {
      const roll = rollFn ? rollFn(adm) : deterministicRoll(state.turn, regionId, adm.id);
      if (roll < 0.25) {
        fate = 'kia';
        adm.alive = false;
        adm.fleetSlot = 0xff;
        state.events.push({
          year: state.year,
          month: state.month,
          kind: 'battle',
          regionId,
          detail: `${tf.name} 全軍覆沒，司令 ${adm.name} 壯烈戰死`,
        });
      } else if (roll < 0.45) {
        fate = 'captured';
        adm.captured = true;
        adm.alive = false;
        adm.fleetSlot = 0xff;
        state.events.push({
          year: state.year,
          month: state.month,
          kind: 'battle',
          regionId,
          detail: `${tf.name} 敗潰，司令 ${adm.name} 遭敵軍俘虜`,
        });
      }
    }

    outcomes.push({
      admiralId: adm.id,
      admiralName: adm.name,
      meritGained,
      newMerit: adm.merit,
      promotedTo,
      fate,
    });
  }

  return outcomes;
}
