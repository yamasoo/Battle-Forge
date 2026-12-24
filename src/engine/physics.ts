import type {
  DomainRules,
  FormationEntity,
  FormationPreset,
  TerrainPatch,
} from '../types';
import { angleDiff, clamp, lerp, wrapAngle } from './math';
import { getTerrainModifiersAt } from './terrain';

export function getSubsystemFactor(entity: FormationEntity, affects: FormationEntity['subsystems'][number]['affects']): number {
  let factor = 1.0;
  for (const sub of entity.subsystems) {
    if (sub.affects === affects) {
      const ratio = clamp(sub.hp / Math.max(1, sub.maxHp), 0, 1);
      // Even destroyed subsystem leaves minimal limp capability (e.g. 25%) unless propulsion
      const floor = affects === 'maxSpeed' ? 0.2 : 0.35;
      factor *= floor + (1 - floor) * ratio;
    }
  }
  return factor;
}

export function startStanceTransition(
  entity: FormationEntity,
  targetStanceId: string,
  formations: Record<string, FormationPreset>,
): boolean {
  if (!formations[targetStanceId]) return false;
  if (entity.stance.currentId === targetStanceId && !entity.stance.targetId) return false;
  if (entity.stance.targetId === targetStanceId) return false;

  entity.stance.targetId = targetStanceId;
  entity.stance.transitionProgress = 0;
  entity.stance.isDisordered = true;
  return true;
}

export function getActiveFormation(
  entity: FormationEntity,
  formations: Record<string, FormationPreset>,
): FormationPreset {
  return (
    formations[entity.stance.currentId] ??
    Object.values(formations)[0]
  );
}

export function updateStanceAndGeometry(
  entity: FormationEntity,
  formations: Record<string, FormationPreset>,
  dt: number,
): void {
  const current = getActiveFormation(entity, formations);
  if (entity.stance.targetId && formations[entity.stance.targetId]) {
    const target = formations[entity.stance.targetId];
    const cmdEff = getSubsystemFactor(entity, 'commandEfficiency');
    const duration = Math.max(0.5, target.transitionDuration / Math.max(0.35, cmdEff));
    entity.stance.transitionProgress = clamp(
      entity.stance.transitionProgress + dt / duration,
      0,
      1,
    );
    entity.stance.isDisordered = entity.stance.transitionProgress < 1;

    const t = entity.stance.transitionProgress;
    const targetW = entity.geometry.baseWidth * target.geometryScale.width;
    const targetL = entity.geometry.baseLength * target.geometryScale.length;
    const startW = entity.geometry.baseWidth * current.geometryScale.width;
    const startL = entity.geometry.baseLength * current.geometryScale.length;

    entity.geometry.currentWidth = lerp(startW, targetW, t);
    entity.geometry.currentLength = lerp(startL, targetL, t);

    if (entity.stance.transitionProgress >= 1) {
      entity.stance.currentId = entity.stance.targetId;
      entity.stance.targetId = null;
      entity.stance.isDisordered = false;
    }
  } else {
    const desiredW = entity.geometry.baseWidth * current.geometryScale.width;
    const desiredL = entity.geometry.baseLength * current.geometryScale.length;
    entity.geometry.currentWidth = lerp(entity.geometry.currentWidth, desiredW, clamp(dt * 4, 0, 1));
    entity.geometry.currentLength = lerp(entity.geometry.currentLength, desiredL, clamp(dt * 4, 0, 1));
  }
}

export interface SteeringIntent {
  desiredAngle: number;
  desiredThrottle: number; // 0..1
}

export function updateEntityPhysics(
  entity: FormationEntity,
  intent: SteeringIntent,
  rules: DomainRules,
  formations: Record<string, FormationPreset>,
  terrain: TerrainPatch[],
  dt: number,
): void {
  if (!entity.alive) {
    entity.transform.vx *= Math.max(0, 1 - dt * 0.45);
    entity.transform.vy *= Math.max(0, 1 - dt * 0.45);
    entity.transform.x += entity.transform.vx * dt;
    entity.transform.y += entity.transform.vy * dt;
    entity.sinkingProgress = clamp(entity.sinkingProgress + dt * 0.08, 0, 1);
    return;
  }

  updateStanceAndGeometry(entity, formations, dt);

  const form = getActiveFormation(entity, formations);
  const { modifiers: terr } = getTerrainModifiersAt(rules, terrain, entity.transform.x, entity.transform.y);

  const propulsionFactor = getSubsystemFactor(entity, 'maxSpeed');
  const commandFactor = getSubsystemFactor(entity, 'commandEfficiency');
  const staminaFactor = entity.domain === 'land' ? 0.55 + 0.45 * (entity.stats.stamina / 100) : 1.0;

  let cavPenalty = 1.0;
  if (entity.unitClass === 'cavalry' && terr.cavalryPenalty > 0) {
    cavPenalty = clamp(1 - terr.cavalryPenalty, 0.3, 1);
  }

  let speedMult = form.modifiers.speed * terr.speedMult * propulsionFactor * staminaFactor * cavPenalty;
  if (entity.stance.isDisordered) speedMult *= 0.72;

  // Apply explicit player speed order
  let throttle = intent.desiredThrottle;
  if (entity.orders.speedOrder === 'stop') throttle = 0;
  else if (entity.orders.speedOrder === 'half') throttle = Math.min(throttle, 0.5);
  else if (entity.orders.speedOrder === 'full') throttle = 1.0;

  const effectiveMaxSpeed = entity.physics.maxSpeed * speedMult;
  const effectiveTurnRate =
    entity.physics.turnRate *
    form.modifiers.turnRate *
    (0.55 + 0.45 * commandFactor) *
    (entity.stance.isDisordered ? 0.65 : 1.0);

  // Rotate toward desiredAngle
  const diff = angleDiff(entity.transform.angle, intent.desiredAngle);
  const maxStep = effectiveTurnRate * dt;
  const deltaAngle = clamp(diff, -maxStep, maxStep);
  entity.transform.angularVelocity = deltaAngle / Math.max(dt, 1e-5);
  entity.transform.angle = wrapAngle(entity.transform.angle + deltaAngle);

  const cos = Math.cos(entity.transform.angle);
  const sin = Math.sin(entity.transform.angle);
  const accel = entity.physics.acceleration * propulsionFactor * throttle;

  if (entity.physics.dragMode === 'directional') {
    // Project velocity onto entity local forward & lateral axes
    const vForward = entity.transform.vx * cos + entity.transform.vy * sin;
    const vLateral = -entity.transform.vx * sin + entity.transform.vy * cos;

    const targetForward = effectiveMaxSpeed * throttle;
    let nextForward = vForward;
    if (nextForward < targetForward) {
      nextForward = Math.min(targetForward, nextForward + accel * dt);
    } else {
      const brake = Math.max(entity.physics.acceleration * 0.85, entity.physics.forwardDrag * effectiveMaxSpeed);
      nextForward = Math.max(targetForward, nextForward - brake * dt);
    }

    // Lateral drag cancels sideways drift rapidly for ships & ground regiments
    const latDecay = Math.pow(1 - clamp(entity.physics.lateralDrag, 0.05, 0.99), dt * 4);
    const nextLateral = vLateral * latDecay;

    entity.transform.vx = cos * nextForward - sin * nextLateral;
    entity.transform.vy = sin * nextForward + cos * nextLateral;
  } else {
    // Newtonian low-damping physics for space fleets
    entity.transform.vx += cos * accel * dt;
    entity.transform.vy += sin * accel * dt;

    // Gentle RCS stabilization when near max speed
    const speed = Math.hypot(entity.transform.vx, entity.transform.vy);
    const damping = clamp(1 - entity.physics.forwardDrag * dt, 0.9, 1);
    entity.transform.vx *= damping;
    entity.transform.vy *= damping;

    if (speed > effectiveMaxSpeed && speed > 0.001) {
      const cap = lerp(speed, effectiveMaxSpeed, clamp(dt * 1.5, 0, 1));
      const ratio = cap / speed;
      entity.transform.vx *= ratio;
      entity.transform.vy *= ratio;
    }
  }

  entity.transform.x = clamp(entity.transform.x + entity.transform.vx * dt, 120, rules.worldWidth - 120);
  entity.transform.y = clamp(entity.transform.y + entity.transform.vy * dt, 120, rules.worldHeight - 120);

  // Stamina & charge momentum (especially meaningful for land cavalry/infantry)
  const currentSpeed = Math.hypot(entity.transform.vx, entity.transform.vy);
  const speedRatio = effectiveMaxSpeed > 0.01 ? clamp(currentSpeed / entity.physics.maxSpeed, 0, 1.3) : 0;

  if (entity.domain === 'land') {
    if (speedRatio > 0.65) {
      entity.stats.stamina = clamp(entity.stats.stamina - dt * 1.2 * speedRatio, 10, 100);
    } else {
      entity.stats.stamina = clamp(entity.stats.stamina + dt * 1.6, 0, 100);
    }
    if (entity.unitClass === 'cavalry' && speedRatio > 0.72 && !entity.stance.isDisordered) {
      entity.chargeMomentum = clamp(entity.chargeMomentum + dt * 0.35, 0, 1);
    } else {
      entity.chargeMomentum = clamp(entity.chargeMomentum - dt * 0.5, 0, 1);
    }
  }

  // Terrain cohesion drain (e.g. crossing river or hitting reef)
  if (terr.cohesionDrain > 0 && currentSpeed > 0.5) {
    entity.stats.cohesion = clamp(entity.stats.cohesion - terr.cohesionDrain * dt, 0, entity.stats.maxCohesion);
  }
}
