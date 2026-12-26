import type { Logh3FactionId } from '../types';
import { totalFleetShips, type Logh3TacticalFleet } from './fleetOrg';
import type { Logh3BattleEngine } from './phaseEngine';

/**
 * Simple deterministic tactical AI for LOGH3 Phase 3 MVP.
 *
 * Issues orders for all living fleets of `faction`:
 * - If any enemy is spotted (intel >= 1), advance and engage the nearest
 *   spotted enemy (or weakest if multiple are within close range).
 * - If no enemy is spotted yet, advance toward the map center / rally point
 *   in scout posture to establish contact.
 */
export function runLogh3TacticalAI(
  engine: Logh3BattleEngine,
  faction: Logh3FactionId,
): void {
  const friendlies = engine.fleets.filter((f) => f.alive && f.faction === faction);
  const enemies = engine.fleets.filter((f) => f.alive && f.faction !== faction);
  if (friendlies.length === 0 || enemies.length === 0) return;

  const rally = engine.map.rallyPoints[0] ?? {
    x: engine.map.worldW / 2,
    y: engine.map.worldH / 2,
  };

  for (const fleet of friendlies) {
    const spottedEnemies = enemies.filter((e) => engine.getIntelLevel(faction, e.id) >= 1);

    if (spottedEnemies.length === 0) {
      engine.setFleetOrder(fleet.id, {
        kind: 'scout',
        targetX: rally.x,
        targetY: rally.y,
      });
      continue;
    }

    // Score targets by distance and weakness (prefer closer & weaker targets)
    let chosen: Logh3TacticalFleet = spottedEnemies[0];
    let bestScore = Infinity;
    for (const enemy of spottedEnemies) {
      const dist = Math.hypot(enemy.x - fleet.x, enemy.y - fleet.y);
      const ships = totalFleetShips(enemy);
      const score = dist + ships * 0.015;
      if (score < bestScore) {
        bestScore = score;
        chosen = enemy;
      }
    }

    engine.setFleetOrder(fleet.id, {
      kind: 'attack',
      targetFleetId: chosen.id,
      targetX: chosen.x,
      targetY: chosen.y,
    });
  }
}
