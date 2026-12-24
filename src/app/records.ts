import type { BattleOutcome, CombatEvent, FactionId } from '../types';

export interface ScenarioRecord {
  scenarioId: string;
  scenarioName: string;
  plays: number;
  wins: number;
  draws: number;
  bestStars: number;
  bestTimeSec: number | null;
  enemyLosses: number;
  updatedAt: number;
}

export interface RecordsState {
  scenarios: Record<string, ScenarioRecord>;
  totalEnemyLosses: number;
}

export const RECORDS_STORAGE_KEY = 'battle_forge_records_v1';

export function emptyRecords(): RecordsState {
  return { scenarios: {}, totalEnemyLosses: 0 };
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function normalizeRecords(raw: unknown): RecordsState {
  const state = emptyRecords();
  if (!raw || typeof raw !== 'object') return state;
  const source = raw as Record<string, unknown>;
  const scenarios = source.scenarios;
  if (scenarios && typeof scenarios === 'object') {
    for (const [id, value] of Object.entries(scenarios as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const rec = value as Record<string, unknown>;
      state.scenarios[id] = {
        scenarioId: typeof rec.scenarioId === 'string' ? rec.scenarioId : id,
        scenarioName: typeof rec.scenarioName === 'string' ? rec.scenarioName : id,
        plays: toCount(rec.plays),
        wins: toCount(rec.wins),
        draws: toCount(rec.draws),
        bestStars: Math.min(3, toCount(rec.bestStars)),
        bestTimeSec: typeof rec.bestTimeSec === 'number' && Number.isFinite(rec.bestTimeSec) ? rec.bestTimeSec : null,
        enemyLosses: toCount(rec.enemyLosses),
        updatedAt: typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0,
      };
    }
  }
  state.totalEnemyLosses = toCount(source.totalEnemyLosses);
  return state;
}

export function loadRecords(): RecordsState {
  if (typeof localStorage === 'undefined') return emptyRecords();
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    return normalizeRecords(raw ? JSON.parse(raw) : null);
  } catch {
    return emptyRecords();
  }
}

export function saveRecords(state: RecordsState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(normalizeRecords(state)));
  } catch {
    // Records are advisory; never break the battle over storage errors.
  }
}

/** 1★ victory, +1★ for keeping at least half the side's strength, +1★ for beating 60% of the clock. */
export function computeStars(outcome: BattleOutcome, timeLimitSec?: number): number {
  if (outcome.winner !== 'blue') return 0;
  let stars = 1;
  if (outcome.blue.strength >= 0.5) stars += 1;
  const reference = timeLimitSec && timeLimitSec > 0 ? timeLimitSec * 0.6 : 240;
  if (outcome.time <= reference) stars += 1;
  return Math.max(1, Math.min(3, stars));
}

export function formatStars(stars: number): string {
  const filled = Math.max(0, Math.min(3, Math.round(stars)));
  return `${'★'.repeat(filled)}${'☆'.repeat(3 - filled)}`;
}

/** Enemy units destroyed or routed during the battle (used for the kill tally). */
export function countEnemyLosses(
  events: CombatEvent[],
  factionOf: (entityId: string) => FactionId | undefined,
): number {
  let count = 0;
  for (const event of events) {
    if (event.type !== 'unit_destroyed' && event.type !== 'unit_routing') continue;
    const faction = factionOf(event.entityId);
    if (faction === 'red') count++;
  }
  return count;
}

export interface RecordBattleInput {
  scenarioId: string;
  scenarioName: string;
  outcome: BattleOutcome;
  timeLimitSec?: number;
  enemyLosses: number;
  now?: number;
}

export function recordBattleOutcome(
  state: RecordsState,
  input: RecordBattleInput,
): { state: RecordsState; stars: number; newBestStars: boolean } {
  const stars = computeStars(input.outcome, input.timeLimitSec);
  const previous = state.scenarios[input.scenarioId];
  const newBestStars = stars > (previous?.bestStars ?? 0);
  const record: ScenarioRecord = {
    scenarioId: input.scenarioId,
    scenarioName: input.scenarioName,
    plays: (previous?.plays ?? 0) + 1,
    wins: (previous?.wins ?? 0) + (input.outcome.winner === 'blue' ? 1 : 0),
    draws: (previous?.draws ?? 0) + (input.outcome.winner === 'draw' ? 1 : 0),
    bestStars: Math.max(previous?.bestStars ?? 0, stars),
    bestTimeSec:
      input.outcome.winner === 'blue'
        ? previous?.bestTimeSec == null
          ? input.outcome.time
          : Math.min(previous.bestTimeSec, input.outcome.time)
        : previous?.bestTimeSec ?? null,
    enemyLosses: (previous?.enemyLosses ?? 0) + Math.max(0, input.enemyLosses),
    updatedAt: input.now ?? Date.now(),
  };
  return {
    state: {
      scenarios: { ...state.scenarios, [input.scenarioId]: record },
      totalEnemyLosses: state.totalEnemyLosses + Math.max(0, input.enemyLosses),
    },
    stars,
    newBestStars: newBestStars && stars > 0,
  };
}

export function getScenarioRecord(scenarioId: string): ScenarioRecord | null {
  return loadRecords().scenarios[scenarioId] ?? null;
}