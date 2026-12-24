import type {
  FactionId,
  FormationEntity,
  ObjectiveConfig,
  ObjectiveSideState,
  ObjectiveState,
} from '../types';
import { dist } from './math';

const DEFAULT_HOLD_SEC = 10;
const STRENGTH_EPSILON = 1e-6;

export function objectiveKey(objectiveId: string, faction: FactionId): string {
  return `${objectiveId}:${faction}`;
}

/** The lead unit of the side's first division, in scenario order. */
export function getPrimaryFlagship(
  entities: FormationEntity[],
  faction: FactionId,
): FormationEntity | null {
  let fallback: FormationEntity | null = null;
  for (const entity of entities) {
    if (entity.faction !== faction) continue;
    if (!fallback) fallback = entity;
    if (entity.divisionRoleIndex === 0) return entity;
  }
  return fallback;
}

function hasHoldPoint(objective: ObjectiveConfig): boolean {
  return (
    objective.kind === 'hold_point' &&
    typeof objective.x === 'number' &&
    typeof objective.y === 'number' &&
    typeof objective.radius === 'number' &&
    objective.radius > 0
  );
}

export function holdDuration(objective: ObjectiveConfig): number {
  return objective.holdSec !== undefined && objective.holdSec > 0 ? objective.holdSec : DEFAULT_HOLD_SEC;
}

function idleState(): ObjectiveSideState {
  return { progress: 0, done: false };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function evaluateForSide(
  objective: ObjectiveConfig,
  faction: FactionId,
  entities: FormationEntity[],
  holdProgress: Map<string, number>,
): ObjectiveSideState {
  if (objective.faction && objective.faction !== faction) return idleState();
  const enemyFaction: FactionId = faction === 'blue' ? 'red' : 'blue';

  if (objective.kind === 'eliminate') {
    const enemies = entities.filter((e) => e.faction === enemyFaction);
    if (enemies.length === 0) return idleState();
    const alive = enemies.filter((e) => e.alive).length;
    const progress = 1 - alive / enemies.length;
    return { progress, done: alive === 0 };
  }

  if (objective.kind === 'destroy_flagship') {
    const flagship = getPrimaryFlagship(entities, enemyFaction);
    if (!flagship) return idleState();
    if (!flagship.alive) return { progress: 1, done: true };
    const integrity = Math.max(0, flagship.stats.integrity) / Math.max(1, flagship.stats.maxIntegrity);
    return { progress: Math.max(0, Math.min(1, 1 - integrity)), done: false };
  }

  if (objective.kind === 'escort') {
    const tag = objective.unitTag ?? 'convoy';
    const tagged = entities.filter((e) => e.faction === faction && e.tag === tag);
    if (tagged.length === 0) return idleState();
    const aliveTagged = tagged.filter((e) => e.alive);
    if (aliveTagged.length === 0) return { progress: 0, done: false, failed: true };
    if (!isFiniteNumber(objective.x) || !isFiniteNumber(objective.y) || !isFiniteNumber(objective.radius) || objective.radius <= 0) {
      return idleState();
    }
    const center = { x: objective.x, y: objective.y };
    const arrived = aliveTagged.filter((e) => dist(e.transform, center) <= (objective.radius as number)).length;
    return { progress: arrived / tagged.length, done: arrived >= 1 };
  }

  if (hasHoldPoint(objective)) {
    const required = holdDuration(objective);
    const held = holdProgress.get(objectiveKey(objective.id, faction)) ?? 0;
    return { progress: Math.max(0, Math.min(1, held / required)), done: held >= required };
  }

  return idleState();
}

export function evaluateObjective(
  objective: ObjectiveConfig,
  entities: FormationEntity[],
  holdProgress: Map<string, number>,
): ObjectiveState {
  return {
    id: objective.id,
    kind: objective.kind,
    label: objective.label,
    blue: evaluateForSide(objective, 'blue', entities, holdProgress),
    red: evaluateForSide(objective, 'red', entities, holdProgress),
  };
}

export function evaluateObjectives(
  objectives: ObjectiveConfig[] | undefined,
  entities: FormationEntity[],
  holdProgress: Map<string, number>,
): ObjectiveState[] {
  if (!objectives || objectives.length === 0) return [];
  return objectives.map((objective) => evaluateObjective(objective, entities, holdProgress));
}

/**
 * A side only makes progress on a hold point while it is the sole occupant; a
 * contested or empty circle freezes the timer for everyone.
 */
export function updateHoldProgress(
  objectives: ObjectiveConfig[] | undefined,
  entities: FormationEntity[],
  holdProgress: Map<string, number>,
  dt: number,
): void {
  if (!objectives || objectives.length === 0 || dt <= 0) return;
  for (const objective of objectives) {
    if (!hasHoldPoint(objective)) continue;
    const cx = objective.x as number;
    const cy = objective.y as number;
    const radius = objective.radius as number;
    const inside = (faction: FactionId) =>
      entities.some((e) => e.alive && e.faction === faction && dist(e.transform, { x: cx, y: cy }) <= radius);
    const blueIn = inside('blue');
    const redIn = inside('red');
    if (blueIn === redIn) continue;
    const holder: FactionId = blueIn ? 'blue' : 'red';
    const key = objectiveKey(objective.id, holder);
    const next = Math.min(holdDuration(objective), (holdProgress.get(key) ?? 0) + dt);
    holdProgress.set(key, next);
  }
}

/** Fallback winner when the clock runs out: remaining strength, then surviving units. */
export function compareRemainingStrength(blueStrength: number, blueAlive: number, redStrength: number, redAlive: number): FactionId | 'draw' {
  if (Math.abs(blueStrength - redStrength) > STRENGTH_EPSILON) {
    return blueStrength > redStrength ? 'blue' : 'red';
  }
  if (blueAlive !== redAlive) return blueAlive > redAlive ? 'blue' : 'red';
  return 'draw';
}
