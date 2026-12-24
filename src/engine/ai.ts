import type { DataPack, FormationEntity } from '../types';
import { computeDivisionSlot, getDivisionFlagship } from './division';
import { dist, headingTo, wrapAngle } from './math';
import { startStanceTransition, type SteeringIntent } from './physics';

export function pickBestTarget(
  entity: FormationEntity,
  allEntities: FormationEntity[],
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
  for (const other of allEntities) {
    if (!other.alive || other.faction === entity.faction) continue;
    const d = dist(entity.transform, other.transform);
    let weight = d;
    if (entity.unitClass === 'battleship' && other.unitClass === 'battleship') {
      weight *= 0.78;
    }
    if (weight < bestScore) {
      bestScore = weight;
      best = other;
    }
  }
  return best;
}

export function computeSteeringIntent(
  entity: FormationEntity,
  target: FormationEntity | null,
  allEntities: FormationEntity[],
  pack: DataPack,
): SteeringIntent {
  // 1. Follow own manual waypoints (supports multi-waypoint chains!)
  if (entity.orders.waypoints.length > 0) {
    const wp = entity.orders.waypoints[0];
    const d = dist(entity.transform, wp);
    const arriveDist = entity.domain === 'land' ? 32 : 240;
    if (d <= arriveDist) {
      entity.orders.waypoints.shift();
      if (entity.orders.waypoints.length === 0 && entity.orders.mode === 'manual') {
        return { desiredAngle: entity.transform.angle, desiredThrottle: 0.12 };
      }
    } else {
      return {
        desiredAngle: headingTo(entity.transform, wp),
        desiredThrottle: entity.orders.waypoints.length === 1 && d < arriveDist * 2.5 ? 0.55 : 1.0,
      };
    }
  }

  // 2. Division Formation Keeping for subordinate units (when flagship is alive & not locked in close melee)
  if (entity.orders.mode !== 'manual' && !entity.inMelee) {
    const flagship = getDivisionFlagship(entity.divisionId, allEntities);
    if (flagship && flagship.id !== entity.id) {
      const members = allEntities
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
        const matchThrottle = Math.min(1, flagSpeed / Math.max(1, entity.physics.maxSpeed) + 0.08);
        return {
          desiredAngle: flagship.transform.angle,
          desiredThrottle: matchThrottle,
        };
      }
    }
  }

  if (entity.orders.mode === 'manual' || !target) {
    return {
      desiredAngle: entity.transform.angle,
      desiredThrottle: entity.orders.speedOrder === 'auto' ? 0.25 : 0.7,
    };
  }

  // 3. Flagship / Independent Semi-Auto Tactical AI
  const toTarget = headingTo(entity.transform, target.transform);
  const d = dist(entity.transform, target.transform);

  if (entity.domain === 'naval') {
    const preferredRange =
      entity.unitClass === 'battleship'
        ? 16500
        : entity.unitClass === 'cruiser'
          ? 12000
          : 7500;

    if (d > preferredRange * 1.15) {
      const approachOffset = entity.faction === 'blue' ? 0.28 : -0.28;
      return { desiredAngle: wrapAngle(toTarget + approachOffset), desiredThrottle: 1.0 };
    }
    if (d < preferredRange * 0.62) {
      const evadeOffset = entity.faction === 'blue' ? 2.1 : -2.1;
      return { desiredAngle: wrapAngle(toTarget + evadeOffset), desiredThrottle: 0.95 };
    }
    const broadsideOffset = entity.faction === 'blue' ? Math.PI * 0.48 : -Math.PI * 0.48;
    return { desiredAngle: wrapAngle(toTarget + broadsideOffset), desiredThrottle: 0.8 };
  }

  if (entity.domain === 'land') {
    if (entity.unitClass === 'artillery') {
      if (d > 1100) {
        return { desiredAngle: toTarget, desiredThrottle: 0.7 };
      }
      return { desiredAngle: toTarget, desiredThrottle: 0.0 };
    }

    if (entity.unitClass === 'cavalry') {
      if (!entity.orders.stanceLocked && entity.stance.currentId !== 'column' && !entity.stance.targetId) {
        startStanceTransition(entity, 'column', pack.formations);
      }
      const flankAngle = d > 220 ? wrapAngle(toTarget + (entity.faction === 'blue' ? 0.36 : -0.36)) : toTarget;
      return { desiredAngle: flankAngle, desiredThrottle: 1.0 };
    }

    // Infantry AI: form Square if enemy cavalry is charging nearby
    const nearbyCav = allEntities.find(
      (e) =>
        e.alive &&
        e.faction !== entity.faction &&
        e.unitClass === 'cavalry' &&
        dist(entity.transform, e.transform) < 220,
    );
    if (nearbyCav && pack.formations.square) {
      if (!entity.orders.stanceLocked && entity.stance.currentId !== 'square' && !entity.stance.targetId) {
        startStanceTransition(entity, 'square', pack.formations);
      }
      return { desiredAngle: headingTo(entity.transform, nearbyCav.transform), desiredThrottle: 0.05 };
    }

    const primarySpec = entity.weapons[0] ? pack.weapons[entity.weapons[0].weaponId] : null;
    const engageRange = primarySpec ? Math.max(120, primarySpec.range * 0.88) : 160;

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
  const spaceRange = entity.unitClass === 'battleship' ? 15500 : 10500;
  if (d > spaceRange) {
    return { desiredAngle: toTarget, desiredThrottle: 0.95 };
  }
  const orbitOffset = entity.faction === 'blue' ? 1.15 : -1.15;
  return { desiredAngle: wrapAngle(toTarget + orbitOffset), desiredThrottle: 0.7 };
}
