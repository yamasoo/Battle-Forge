import type { DataPack, FormationEntity } from '../types';
import { computeDivisionSlot, getDivisionFlagship } from './division';
import { angleDiff, dist, headingTo, wrapAngle } from './math';
import { SpatialGrid, spatialIndexConfig } from './spatialGrid';
import { startStanceTransition, type SteeringIntent } from './physics';

/**
 * Lookups built once per simulation step and shared by every unit's decision. Each one gives the
 * same answer as the whole-list scan it replaces (tests/spatial-index.test.ts checks this).
 */
export interface StepIndex {
  entities: FormationEntity[];
  /** Alive members of each division, sorted by role (flagship first), list order on ties. */
  divisions: Map<string, FormationEntity[]>;
  /** Unit positions, for "anyone within R?" questions. */
  grid: SpatialGrid;
}

/** Kept as an alias for callers of the first version. */
export type TargetIndex = StepIndex;

export function buildStepIndex(entities: FormationEntity[], worldWidth: number, worldHeight: number): StepIndex | null {
  if (!spatialIndexConfig.enabled || entities.length < spatialIndexConfig.minEntities) return null;
  const divisions = new Map<string, FormationEntity[]>();
  const grid = new SpatialGrid(Math.max(220, Math.max(worldWidth, worldHeight, 1) / 64), entities.length);
  entities.forEach((e, i) => {
    if (!e.alive) return;
    const list = divisions.get(e.divisionId);
    if (list) list.push(e);
    else divisions.set(e.divisionId, [e]);
    grid.insert(i, e.transform.x, e.transform.y, e.transform.x, e.transform.y);
  });
  for (const list of divisions.values()) list.sort((a, b) => a.divisionRoleIndex - b.divisionRoleIndex);
  return { entities, divisions, grid };
}

/** @deprecated use buildStepIndex */
export const buildTargetIndex = buildStepIndex;

function targetWeight(entity: FormationEntity, other: FormationEntity): number {
  const d = dist(entity.transform, other.transform);
  let weight = d;
  if (entity.unitClass === 'battleship' && other.unitClass === 'battleship') {
    weight *= 0.78;
  }
  return weight;
}

export function pickBestTarget(
  entity: FormationEntity,
  allEntities: FormationEntity[],
  _index?: StepIndex | null,
): FormationEntity | null {
  if (entity.orders.targetEntityId) {
    const manual = allEntities.find(
      (e) => e.id === entity.orders.targetEntityId && e.alive && e.faction !== entity.faction,
    );
    if (manual) return manual;
    entity.orders.targetEntityId = null;
  }

  let best: FormationEntity | null = null;
  let bestScore = Infinity;
  const ex = entity.transform.x;
  const ey = entity.transform.y;
  const isBattleship = entity.unitClass === 'battleship';
  for (const other of allEntities) {
    if (!other.alive || other.faction === entity.faction) continue;
    if (bestScore < Infinity) {
      // Cheap squared-distance check first: skip units that are clearly farther than the best
      // so far. The 1e-9 slack covers the rounding difference between this and Math.hypot,
      // so a unit with an equal or better weight is never skipped and the result is unchanged.
      const dx = other.transform.x - ex;
      const dy = other.transform.y - ey;
      const f = isBattleship && other.unitClass === 'battleship' ? 0.78 : 1;
      if ((dx * dx + dy * dy) * f * f * (1 - 1e-9) > bestScore * bestScore) continue;
    }
    const weight = targetWeight(entity, other);
    if (weight < bestScore) {
      bestScore = weight;
      best = other;
    }
  }
  return best;
}

/**
 * Distance the AI tries to fight at: the longest ideal range among all mounted
 * weapons that can still fire. Weapons with no ammo left are ignored.
 */
export function getEngageRange(entity: FormationEntity, pack: DataPack): number {
  let engageRange = 0;
  for (const mount of entity.weapons) {
    if (mount.ammo === 0) continue;
    const spec = pack.weapons[mount.weaponId];
    if (!spec) continue;
    const ideal = Math.max(
      spec.range * pack.rules.engageRangeRatio,
      Math.min(spec.range, spec.minRange * 1.1),
    );
    if (ideal > engageRange) engageRange = ideal;
  }
  return engageRange;
}

/**
 * Picks +1 or -1 for an angular offset so the resulting heading is the one closer
 * to where the unit already points. Purely geometric: it never reads the unit's
 * faction, so swapping blue/red labels leaves every order, and every trajectory,
 * unchanged. Staying nearer the current heading also keeps the choice stable once
 * the unit has settled on its offset.
 */
function turnSide(entity: FormationEntity, target: FormationEntity, toTarget: number, offset: number): number {
  const heading = entity.transform.angle;
  const plus = Math.abs(angleDiff(heading, toTarget + offset));
  const minus = Math.abs(angleDiff(heading, toTarget - offset));
  if (Math.abs(plus - minus) > 1e-9) return plus < minus ? 1 : -1;
  // Dead-on bearing: break the tie without favouring a label. Target to the
  // north turns +, to the south turns -, so mirrored fleets stay mirrored.
  const dy = target.transform.y - entity.transform.y;
  return dy <= 0 ? 1 : -1;
}

/**
 * Stand still, turning the primary weapon toward the target if one was assigned
 * or is within reach; otherwise keep the given heading.
 */
function holdPosition(
  entity: FormationEntity,
  target: FormationEntity | null,
  pack: DataPack,
  heading: number,
): SteeringIntent {
  const mount = entity.weapons[0];
  const spec = mount ? pack.weapons[mount.weaponId] : undefined;
  if (!target || !mount || !spec || mount.mountArc === 'all') {
    return { desiredAngle: heading, desiredThrottle: 0 };
  }
  const assigned = entity.orders.targetEntityId === target.id;
  if (!assigned && dist(entity.transform, target.transform) > spec.range) {
    return { desiredAngle: heading, desiredThrottle: 0 };
  }
  const toTarget = headingTo(entity.transform, target.transform);
  if (mount.mountArc === 'front') return { desiredAngle: toTarget, desiredThrottle: 0 };
  if (mount.mountArc === 'rear') return { desiredAngle: wrapAngle(toTarget + Math.PI), desiredThrottle: 0 };
  // Broadside: present whichever side needs the smaller turn
  const side = angleDiff(toTarget, entity.transform.angle) >= 0 ? 1 : -1;
  return { desiredAngle: wrapAngle(toTarget + (side * Math.PI) / 2), desiredThrottle: 0 };
}

export function computeSteeringIntent(
  entity: FormationEntity,
  target: FormationEntity | null,
  allEntities: FormationEntity[],
  pack: DataPack,
  index?: StepIndex | null,
): SteeringIntent {
  const stepIndex = index && index.entities === allEntities ? index : null;
  // 1. Follow own manual/synchronized division waypoints (supports multi-waypoint chains!)
  if (entity.orders.waypoints.length > 0) {
    const wp = entity.orders.waypoints[0];
    const d = dist(entity.transform, wp);
    const arriveDist = Math.max(entity.domain === 'land' ? 56 : 240, entity.geometry.currentLength * 0.65);
    if (d <= arriveDist) {
      entity.orders.waypoints.shift();
      if (entity.orders.waypoints.length === 0 && entity.orders.mode === 'manual') {
        return holdPosition(entity, target, pack, entity.transform.angle);
      }
    } else {
      let throttle = entity.orders.waypoints.length === 1 && d < arriveDist * 2.5 ? 0.55 : 1.0;

      // Synchronized whole-division pacing: match slowest member speed & hold back if ahead of peers
      const peers = allEntities.filter(
        (m) => m.alive && m.divisionId === entity.divisionId && m.orders.waypoints.length > 0,
      );
      if (peers.length > 1) {
        let minMaxSpeed = entity.physics.maxSpeed;
        let sumDist = 0;
        for (const p of peers) {
          if (p.physics.maxSpeed < minMaxSpeed) minMaxSpeed = p.physics.maxSpeed;
          sumDist += dist(p.transform, p.orders.waypoints[0]);
        }
        const syncCap = Math.max(0.45, Math.min(1, minMaxSpeed / Math.max(1, entity.physics.maxSpeed)));
        throttle = Math.min(throttle, syncCap);
        const avgDist = sumDist / peers.length;
        // If this unit is significantly ahead of the division average, ease throttle to stay abreast
        if (d < avgDist - Math.max(45, entity.geometry.currentLength * 0.45)) {
          throttle *= 0.55;
        }
      }

      return {
        desiredAngle: headingTo(entity.transform, wp),
        desiredThrottle: throttle,
      };
    }
  }

  // 2. Division Formation Keeping for subordinate units (when flagship is alive & not locked in close melee)
  if (entity.orders.mode !== 'manual' && !entity.inMelee) {
    const indexedMembers = stepIndex?.divisions.get(entity.divisionId);
    const flagship = stepIndex ? (indexedMembers?.[0] ?? null) : getDivisionFlagship(entity.divisionId, allEntities);
    if (flagship && flagship.id !== entity.id) {
      const members =
        indexedMembers ??
        allEntities
          .filter((e) => e.alive && e.divisionId === entity.divisionId)
          .sort((a, b) => a.divisionRoleIndex - b.divisionRoleIndex);
      const slotIndex = members.findIndex((m) => m.id === entity.id);
      if (slotIndex > 0) {
        const divForm = flagship.orders.divisionFormation ?? entity.orders.divisionFormation ?? 'line_ahead';
        const slot = computeDivisionSlot(flagship, slotIndex, divForm, pack.rules.divisionSpacing);
        const slotDist = dist(entity.transform, slot);
        const tightTol = entity.domain === 'land' ? 28 : 160;
        if (slotDist > tightTol) {
          const desiredThrottle = slotDist > tightTol * 3 ? 1.0 : 0.78;
          return {
            desiredAngle: headingTo(entity.transform, slot),
            desiredThrottle,
          };
        }
        // In slot: match flagship heading & approximate speed
        const flagSpeed = Math.hypot(flagship.transform.vx, flagship.transform.vy);
        if (flagSpeed < entity.physics.maxSpeed * 0.06) {
          return holdPosition(entity, target, pack, flagship.transform.angle);
        }
        const matchThrottle = Math.min(1, flagSpeed / Math.max(1, entity.physics.maxSpeed) + 0.08);
        return {
          desiredAngle: flagship.transform.angle,
          desiredThrottle: matchThrottle,
        };
      }
    }
  }

  if (entity.orders.mode === 'manual' || !target) {
    return holdPosition(entity, target, pack, entity.transform.angle);
  }

  // 3. Flagship / Independent Semi-Auto Tactical AI
  const toTarget = headingTo(entity.transform, target.transform);
  const d = dist(entity.transform, target.transform);
  const engageRange = getEngageRange(entity, pack);

  if (entity.domain === 'naval') {
    if (d > engageRange * 1.15) {
      const approach = 0.28;
      return { desiredAngle: wrapAngle(toTarget + turnSide(entity, target, toTarget, approach) * approach), desiredThrottle: 1.0 };
    }
    if (d < engageRange * 0.62) {
      const evade = 2.1;
      return { desiredAngle: wrapAngle(toTarget + turnSide(entity, target, toTarget, evade) * evade), desiredThrottle: 0.95 };
    }
    const broadside = Math.PI * 0.48;
    return { desiredAngle: wrapAngle(toTarget + turnSide(entity, target, toTarget, broadside) * broadside), desiredThrottle: 0.8 };
  }

  if (entity.domain === 'land') {
    if (entity.unitClass === 'artillery') {
      if (d > engageRange) {
        return { desiredAngle: toTarget, desiredThrottle: 0.7 };
      }
      return { desiredAngle: toTarget, desiredThrottle: 0.0 };
    }

    if (entity.unitClass === 'cavalry') {
      if (!entity.orders.stanceLocked && entity.stance.currentId !== 'column' && !entity.stance.targetId) {
        startStanceTransition(entity, 'column', pack.formations);
      }
      const flank = 0.36;
      const flankAngle = d > 220 ? wrapAngle(toTarget + turnSide(entity, target, toTarget, flank) * flank) : toTarget;
      return { desiredAngle: flankAngle, desiredThrottle: 1.0 };
    }

    // Infantry AI: form Square if enemy cavalry is charging nearby
    const isCavThreat = (e: FormationEntity) =>
      e.alive && e.faction !== entity.faction && e.unitClass === 'cavalry' && dist(entity.transform, e.transform) < 220;
    let nearbyCav: FormationEntity | undefined;
    if (stepIndex) {
      // Grid candidates come back in list order, so the first match equals Array.find's.
      const { x, y } = entity.transform;
      for (const i of stepIndex.grid.query(x - 220, y - 220, x + 220, y + 220)) {
        if (isCavThreat(stepIndex.entities[i])) {
          nearbyCav = stepIndex.entities[i];
          break;
        }
      }
    } else {
      nearbyCav = allEntities.find(isCavThreat);
    }
    if (nearbyCav && pack.formations.square) {
      if (!entity.orders.stanceLocked && entity.stance.currentId !== 'square' && !entity.stance.targetId) {
        startStanceTransition(entity, 'square', pack.formations);
      }
      return { desiredAngle: headingTo(entity.transform, nearbyCav.transform), desiredThrottle: 0.05 };
    }

    if (d > engageRange) {
      if (!entity.orders.stanceLocked) {
        if (d > engageRange * 2.4 && pack.formations.column && entity.stance.currentId !== 'column' && !entity.stance.targetId) {
          startStanceTransition(entity, 'column', pack.formations);
        } else if (d <= engageRange * 1.5 && pack.formations.line && entity.stance.currentId !== 'line' && !entity.stance.targetId) {
          startStanceTransition(entity, 'line', pack.formations);
        }
      }
      return { desiredAngle: toTarget, desiredThrottle: 0.92 };
    }

    if (!entity.orders.stanceLocked && pack.formations.line && entity.stance.currentId !== 'line' && !entity.stance.targetId) {
      startStanceTransition(entity, 'line', pack.formations);
    }
    // Close slightly for volley/bayonet pressure
    return { desiredAngle: toTarget, desiredThrottle: d > engageRange * 0.6 ? 0.25 : 0.0 };
  }

  // Space fleet AI
  if (d > engageRange) {
    return { desiredAngle: toTarget, desiredThrottle: 0.95 };
  }
  const orbitOffset = turnSide(entity, target, toTarget, 1.15) * 1.15;
  return { desiredAngle: wrapAngle(toTarget + orbitOffset), desiredThrottle: 0.7 };
}
