import type { CombatEvent, CombatEventType, FormationEntity } from '../types';

const KEY_EVENT_TYPES: ReadonlySet<CombatEventType> = new Set([
  'flagship_succession',
  'unit_destroyed',
  'unit_routing',
  'unit_wavering',
  'charge_impact',
  'subsystem_destroyed',
  'battle_ended',
]);

export function isKeyEvent(event: CombatEvent): boolean {
  return KEY_EVENT_TYPES.has(event.type) || event.focusWeight >= 80;
}

/** Key moments kept in time order; when over the limit the most impactful are kept. */
export function selectHighlights(events: CombatEvent[], limit = 12): CombatEvent[] {
  const key = events.filter(isKeyEvent);
  if (key.length <= limit) return [...key].sort((a, b) => a.time - b.time || a.id - b.id);
  return [...key]
    .sort((a, b) => b.focusWeight - a.focusWeight || b.severity - a.severity || a.id - b.id)
    .slice(0, limit)
    .sort((a, b) => a.time - b.time || a.id - b.id);
}

export interface MvpSummary {
  entityId: string;
  name: string;
  kills: number;
}

/** Unit credited with the most destruction events (targetId on unit_destroyed is the attacker). */
export function computeMvp(events: CombatEvent[], entities: FormationEntity[]): MvpSummary | null {
  const kills = new Map<string, number>();
  for (const event of events) {
    if (event.type !== 'unit_destroyed' || !event.targetId) continue;
    kills.set(event.targetId, (kills.get(event.targetId) ?? 0) + 1);
  }
  let best: MvpSummary | null = null;
  for (const [entityId, count] of kills) {
    const entity = entities.find((e) => e.id === entityId);
    if (!entity) continue;
    if (!best || count > best.kills) best = { entityId, name: entity.name, kills: count };
  }
  return best;
}

export interface BattleReportInput {
  scenarioName: string;
  seed: number;
  time: number;
  winner: string;
  reason: string;
  objectives: unknown[];
  highlights: CombatEvent[];
  mvp: MvpSummary | null;
}

export function buildReportJson(input: BattleReportInput): string {
  return JSON.stringify(
    {
      schema: 'battle-forge-report@1',
      scenario: input.scenarioName,
      seed: input.seed,
      timeSec: Number(input.time.toFixed(2)),
      winner: input.winner,
      reason: input.reason,
      objectives: input.objectives,
      mvp: input.mvp,
      highlights: input.highlights.map((e) => ({
        time: Number(e.time.toFixed(2)),
        type: e.type,
        text: e.text,
        focusWeight: e.focusWeight,
        x: Math.round(e.x),
        y: Math.round(e.y),
      })),
    },
    null,
    2,
  );
}
