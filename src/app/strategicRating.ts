import type { BattleOutcome, FormationEntity } from '../types';

export type StrategicGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface StrategicEvaluation {
  grade: StrategicGrade;
  score: number; // 0..100
  objectiveRate: number; // 0..1
  survivalRate: number; // 0..1
  killRatio: number; // enemy loss ratio / max(0.05, blue loss ratio)
  blueShipsRemaining: number;
  blueShipsInitial: number;
  redShipsLost: number;
  redShipsInitial: number;
  verdict: string;
}

function shipCount(ent: FormationEntity): { current: number; initial: number } {
  const initial = ent.stats.maxTroopCount ?? Math.round(ent.stats.maxIntegrity);
  if (!ent.alive) return { current: 0, initial };
  const ratio = Math.max(0, Math.min(1, ent.stats.integrity / Math.max(1, ent.stats.maxIntegrity)));
  return { current: Math.round(initial * ratio), initial };
}

/**
 * Evaluates a battle result by:
 * 1) Strategic objective completion rate (50% weight)
 * 2) Kill/loss exchange ratio (25% weight)
 * 3) Friendly force survival rate (25% weight)
 */
export function evaluateStrategicResult(
  outcome: BattleOutcome,
  entities: FormationEntity[],
): StrategicEvaluation {
  let blueInitial = 0;
  let blueCurrent = 0;
  let redInitial = 0;
  let redCurrent = 0;

  for (const ent of entities) {
    const c = shipCount(ent);
    if (ent.faction === 'blue') {
      blueInitial += c.initial;
      blueCurrent += c.current;
    } else {
      redInitial += c.initial;
      redCurrent += c.current;
    }
  }

  const survivalRate = blueInitial > 0 ? blueCurrent / blueInitial : 0;
  const blueLossRate = 1 - survivalRate;
  const redLost = Math.max(0, redInitial - redCurrent);
  const redLossRate = redInitial > 0 ? redLost / redInitial : 0;
  const killRatio = redLossRate / Math.max(0.05, blueLossRate);

  let objectiveRate = 0;
  if (outcome.objectives && outcome.objectives.length > 0) {
    const blueObjs = outcome.objectives.filter((o) => o.blue.done || o.blue.progress > 0 || !o.red.done);
    const list = blueObjs.length > 0 ? blueObjs : outcome.objectives;
    objectiveRate =
      list.reduce((sum, o) => sum + (o.blue.done ? 1 : o.blue.progress), 0) / list.length;
    if (outcome.winner === 'blue') {
      objectiveRate = Math.max(objectiveRate, 1);
    }
  } else {
    objectiveRate = outcome.winner === 'blue' ? 1 : outcome.winner === 'draw' ? 0.5 : redLossRate * 0.6;
  }

  const objScore = objectiveRate * 50;
  const killScore = Math.min(25, (Math.min(killRatio, 2.5) / 2.5) * 25);
  const survScore = survivalRate * 25;
  const totalScore = Math.round(Math.max(0, Math.min(100, objScore + killScore + survScore)));

  let grade: StrategicGrade = 'D';
  let verdict = '主力覆沒且戰略目標失守，同盟戰線陷入危機。';
  if (totalScore >= 85 && outcome.winner === 'blue') {
    grade = 'S';
    verdict = '奇蹟般的戰略大勝！以最小代價達成戰役目標，足稱「魔術師」手筆。';
  } else if (totalScore >= 70) {
    grade = 'A';
    verdict =
      outcome.winner === 'blue'
        ? '卓越的戰術指揮，圓滿達成戰略目的並有效保存艦隊主力。'
        : '雖未擊潰敵軍，但成功達成保存實力與重創敵軍的戰略目標。';
  } else if (totalScore >= 55) {
    grade = 'B';
    verdict = '達成主要戰略任務或成功實施有序撤退，維繫了同盟軍命脈。';
  } else if (totalScore >= 40) {
    grade = 'C';
    verdict = '慘勝或苦戰撤出，艦隊折損偏高，亟需整補。';
  }

  return {
    grade,
    score: totalScore,
    objectiveRate,
    survivalRate,
    killRatio: Math.round(killRatio * 100) / 100,
    blueShipsRemaining: blueCurrent,
    blueShipsInitial: blueInitial,
    redShipsLost: redLost,
    redShipsInitial: redInitial,
    verdict,
  };
}
