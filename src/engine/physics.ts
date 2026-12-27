import type {
  DomainRules,
  FormationEntity,
  FormationPreset,
  TerrainPatch,
} from '../types';
import { angleDiff, clamp, lerp, wrapAngle } from './math';
import { SpatialGrid, spatialIndexConfig } from './spatialGrid';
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

/**
 * How well a crew works the ship: full until cohesion drops below half, then down to
 * `crewEfficiencyFloor`. Only domains whose cohesion means crew morale are affected.
 */
export function getCohesionFactor(entity: FormationEntity, rules: DomainRules): number {
  if (rules.cohesionRole !== 'crew') return 1;
  const ratio = entity.stats.cohesion / Math.max(1, entity.stats.maxCohesion);
  return lerp(rules.crewEfficiencyFloor, 1, clamp(ratio / 0.5, 0, 1));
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
    const cmdTrans = entity.commanders?.mods.transitionMult ?? 1.0;
    const duration = Math.max(0.4, target.transitionDuration / Math.max(0.35, cmdEff * cmdTrans));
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

  const cmdSpeed = entity.commanders?.mods.speedMult ?? 1.0;
  const cmdTurn = entity.commanders?.mods.turnMult ?? 1.0;
  let speedMult = form.modifiers.speed * terr.speedMult * propulsionFactor * staminaFactor * cavPenalty * cmdSpeed;
  if (entity.stance.isDisordered) speedMult *= 0.72;

  // Explicit player speed order; it sets the pace of a move, it does not start one
  let throttle = intent.desiredThrottle;
  if (entity.orders.speedOrder === 'stop') throttle = 0;
  else if (entity.orders.speedOrder === 'half') throttle = Math.min(throttle, 0.5);
  else if (entity.orders.speedOrder === 'full' && throttle > 0.1) throttle = 1.0;

  const effectiveMaxSpeed = entity.physics.maxSpeed * speedMult;
  const effectiveTurnRate =
    entity.physics.turnRate *
    form.modifiers.turnRate *
    cmdTurn *
    (0.55 + 0.45 * commandFactor) *
    getCohesionFactor(entity, rules) *
    (entity.stance.isDisordered ? 0.65 : 1.0);

  // Rotate toward desiredAngle; ease forward throttle during sharp turns on directional-drag units to prevent wide circling
  const diff = angleDiff(entity.transform.angle, intent.desiredAngle);
  if (entity.physics.dragMode === 'directional' && Math.abs(diff) > 0.72 && throttle > 0.15) {
    const turnScale = clamp(Math.cos(diff) * 0.75 + 0.25, 0.14, 1);
    throttle *= turnScale;
  }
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

    // Told to hold position: burn against the drift until stopped
    if (throttle <= 0 && speed > 0) {
      const ratio = Math.max(0, speed - entity.physics.acceleration * propulsionFactor * 0.5 * dt) / speed;
      entity.transform.vx *= ratio;
      entity.transform.vy *= ratio;
    }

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

/** Enemies may interpenetrate up to half their depth so that melee contact stays possible. */
const FRIENDLY_BOX_SCALE = 0.95;
const ENEMY_BOX_SCALE = 0.5;

/**
 * Smallest push that separates two oriented boxes (separating axis theorem),
 * directed from `a` to `b`, or null if they do not overlap.
 */
function boxOverlap(a: FormationEntity, b: FormationEntity, scale: number): { x: number; y: number } | null {
  const dx = b.transform.x - a.transform.x;
  const dy = b.transform.y - a.transform.y;
  // Same bounding-circle test as below, done before any allocation (most pairs stop here).
  const quickReach =
    Math.hypot(a.geometry.currentLength * 0.5 * scale, a.geometry.currentWidth * 0.5 * scale) +
    Math.hypot(b.geometry.currentLength * 0.5 * scale, b.geometry.currentWidth * 0.5 * scale);
  if (dx * dx + dy * dy >= quickReach * quickReach) return null;
  const halves = [a, b].map((e) => ({
    cos: Math.cos(e.transform.angle),
    sin: Math.sin(e.transform.angle),
    length: e.geometry.currentLength * 0.5 * scale,
    width: e.geometry.currentWidth * 0.5 * scale,
  }));
  const reach = halves.reduce((sum, h) => sum + Math.hypot(h.length, h.width), 0);
  if (dx * dx + dy * dy >= reach * reach) return null;

  let best = Infinity;
  let push = { x: 0, y: 0 };
  for (const h of halves) {
    for (const [ax, ay] of [[h.cos, h.sin], [-h.sin, h.cos]]) {
      const radius = halves.reduce(
        (sum, o) =>
          sum + o.length * Math.abs(o.cos * ax + o.sin * ay) + o.width * Math.abs(-o.sin * ax + o.cos * ay),
        0,
      );
      const along = dx * ax + dy * ay;
      const depth = radius - Math.abs(along);
      if (depth <= 0) return null;
      if (depth < best) {
        best = depth;
        const dir = along < 0 ? -1 : 1;
        push = { x: ax * dir * depth, y: ay * dir * depth };
      }
    }
  }
  return push;
}

/** Ease overlapping units apart; the lighter one gives more ground. */
export function separateUnits(entities: FormationEntity[], rules: DomainRules, dt: number): void {
  if (spatialIndexConfig.enabled && entities.length >= spatialIndexConfig.minEntities) {
    if (separateUnitsWithGrid(entities, rules, dt)) return;
  }
  separateUnitsPlain(entities, rules, dt);
}

function separatePair(a: FormationEntity, b: FormationEntity, rules: DomainRules, rate: number): boolean {
  const push = boxOverlap(a, b, a.faction === b.faction ? FRIENDLY_BOX_SCALE : ENEMY_BOX_SCALE);
  if (!push) return false;
  const shareA = b.physics.mass / Math.max(1e-6, a.physics.mass + b.physics.mass);
  for (const [e, share] of [[a, -shareA], [b, 1 - shareA]] as const) {
    e.transform.x = clamp(e.transform.x + push.x * share * rate, 120, rules.worldWidth - 120);
    e.transform.y = clamp(e.transform.y + push.y * share * rate, 120, rules.worldHeight - 120);
  }
  return true;
}

function separateUnitsPlain(entities: FormationEntity[], rules: DomainRules, dt: number): void {
  const rate = clamp(dt * 2, 0, 1);
  for (let i = 0; i < entities.length; i++) {
    const a = entities[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < entities.length; j++) {
      const b = entities[j];
      if (!b.alive) continue;
      separatePair(a, b, rules, rate);
    }
  }
}

/**
 * Same result as separateUnitsPlain, visiting only pairs that started within reach + margin.
 * A pair left out began more than `margin` apart beyond their reach; as long as no unit moves
 * more than margin/2 during this pass, it can never touch, so skipping it changes nothing.
 * If some unit does move further, positions are restored and the plain pass runs instead.
 */
function separateUnitsWithGrid(entities: FormationEntity[], rules: DomainRules, dt: number): boolean {
  const rate = clamp(dt * 2, 0, 1);
  const n = entities.length;
  const radius = new Float64Array(n);
  let maxR = 0;
  for (let i = 0; i < n; i++) {
    const e = entities[i];
    if (!e.alive) continue;
    radius[i] = Math.hypot(e.geometry.currentLength * 0.5, e.geometry.currentWidth * 0.5);
    if (radius[i] > maxR) maxR = radius[i];
  }
  if (maxR <= 0) return true;
  const margin = Math.max(8, maxR * 0.25);
  const grid = new SpatialGrid(2 * maxR + margin, n);
  const startX = new Float64Array(n);
  const startY = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const e = entities[i];
    startX[i] = e.transform.x;
    startY[i] = e.transform.y;
    if (!e.alive) continue;
    grid.insert(i, startX[i] - radius[i], startY[i] - radius[i], startX[i] + radius[i], startY[i] + radius[i]);
  }
  const limit2 = (margin / 2) * (margin / 2);
  const cand: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = entities[i];
    if (!a.alive) continue;
    const reach = radius[i] + maxR + margin;
    grid.query(startX[i] - reach, startY[i] - reach, startX[i] + reach, startY[i] + reach, cand);
    for (const j of cand) {
      if (j <= i) continue;
      const b = entities[j];
      if (!b.alive) continue;
      if (!separatePair(a, b, rules, rate)) continue;
      for (const k of [i, j]) {
        const e = entities[k];
        const mx = e.transform.x - startX[k];
        const my = e.transform.y - startY[k];
        if (mx * mx + my * my > limit2) {
          for (let r = 0; r < n; r++) {
            entities[r].transform.x = startX[r];
            entities[r].transform.y = startY[r];
          }
          return false;
        }
      }
    }
  }
  return true;
}
