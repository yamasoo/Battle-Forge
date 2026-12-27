import type { FormationSlotTable } from '../../tactical/formationSlots';
import { resolveFlagshipTransfer } from '../../tactical/flagshipTransfer';
import { resolveIntelLevel, type IntelLevel } from '../../tactical/intelLevel';
import { computeAttackEllipseK, computeFleetMobility } from '../rules';
import type {
  Logh3Admiral,
  Logh3FactionId,
  Logh3FormationTemplate,
  Logh3OwnerId,
  Logh3ShipKindSpec,
} from '../types';
import {
  changeFleetFormation,
  setFleetCommanders,
  syncFleetSquadronPositions,
  totalFleetShips,
  type Logh3FleetOrder,
  type Logh3TacticalFleet,
} from './fleetOrg';
import type { Logh3TacticalMap } from './map';

export type Logh3TurnPhase =
  | 'preparation'
  | 'spotting'
  | 'movement'
  | 'combat'
  | 'cleanup';

export const LOGH3_PHASE_ORDER: readonly Logh3TurnPhase[] = [
  'preparation',
  'spotting',
  'movement',
  'combat',
  'cleanup',
];

export interface Logh3BattleSite {
  id: number;
  name: string;
  owner: Logh3OwnerId;
  isFortress: boolean;
  defence: number;
  maxDefence: number;
  x: number;
  y: number;
  /** Fortress main gun range in world px (default 520). */
  gunRange?: number;
  /** Fortress main gun base power (default 1400). */
  gunPower?: number;
}

export interface Logh3BattleEvent {
  turn: number;
  phase: Logh3TurnPhase;
  kind:
    | 'resupply'
    | 'spotted'
    | 'moved'
    | 'rotated'
    | 'reformed'
    | 'commander_changed'
    | 'volley'
    | 'fortress_gun'
    | 'site_captured'
    | 'flagship_transfer'
    | 'fleet_retreated'
    | 'fleet_annihilated'
    | 'battle_ended';
  fleetId?: string;
  targetFleetId?: string;
  detail: string;
  value?: number;
  /** Optional world-space endpoints & badges for tactical combat VFX rendering. */
  fromX?: number;
  fromY?: number;
  toX?: number;
  toY?: number;
  attackerName?: string;
  defenderName?: string;
  weaponTag?: string;
  defending?: boolean;
}

export interface Logh3RetreatExit {
  targetRegionId: number;
  regionName: string;
  x: number;
  y: number;
}

export interface Logh3BattleConfig {
  map: Logh3TacticalMap;
  slotTable: FormationSlotTable;
  shipKinds: [readonly Logh3ShipKindSpec[], readonly Logh3ShipKindSpec[]];
  mobilityTable?: readonly number[];
  fleets: Logh3TacticalFleet[];
  /** Planets and fortresses present on this tactical map. */
  sites?: Logh3BattleSite[];
  /** Valid friendly/neutral retreat exit points per faction. */
  retreatExits?: Record<Logh3FactionId, Logh3RetreatExit[]>;
  seed?: number;
  /** Base spotting sensor radius in world pixels (default: 720). */
  baseSensorRange?: number;
  /** Base weapon engagement range in world pixels (default: 340). */
  baseCombatRange?: number;
  /** Base flagship transfer chance for non-guaranteed admirals (default: 0.25). */
  flagshipTransferChance?: number;
  /** Enable/disable flagship transfer rule (default: true). */
  enableFlagshipTransfer?: boolean;
  /** Optional enhanced hero movement bonus multiplier (default: 1.0; LOGH3 SP hero = 1.5). */
  heroMoveMultiplier?: number;
  /** Maximum turns per monthly battle before pausing to the strategic map (default: 30). */
  maxTurns?: number;
}

export interface Logh3BattleSnapshot {
  turn: number;
  phase: Logh3TurnPhase;
  ended: boolean;
  winner: Logh3FactionId | 'draw' | null;
  fleets: Logh3TacticalFleet[];
  sites: Logh3BattleSite[];
  /** intel[viewerFaction][targetFleetId] = IntelLevel (0..3) */
  intel: [Record<string, IntelLevel>, Record<string, IntelLevel>];
  events: Logh3BattleEvent[];
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Deterministic 5-phase turn-based tactical battle engine for LOGH3 mode.
 *
 * Phase sequence per turn:
 *   1. preparation — resupply/repair from T/E squadrons, recompute mobility
 *   2. spotting    — update progressive 0..3 intel levels with LOS check
 *   3. movement    — advance fleets along orders & rotate 41-slot formations
 *   4. combat      — resolve attack-ellipse volleys between in-range fleets
 *   5. cleanup     — resolve flagship transfers, annihilations, and victory
 */
export class Logh3BattleEngine {
  readonly map: Logh3TacticalMap;
  readonly slotTable: FormationSlotTable;
  readonly shipKinds: [readonly Logh3ShipKindSpec[], readonly Logh3ShipKindSpec[]];
  readonly mobilityTable?: readonly number[];
  readonly fleets: Logh3TacticalFleet[];
  readonly sites: Logh3BattleSite[];
  readonly retreatExits: Record<Logh3FactionId, Logh3RetreatExit[]>;
  readonly maxTurns: number;

  private readonly rng: () => number;
  private readonly baseSensorRange: number;
  private readonly baseCombatRange: number;
  private readonly flagshipTransferChance: number;
  private readonly enableFlagshipTransfer: boolean;
  private readonly heroMoveMultiplier: number;

  turn = 1;
  phaseIndex = 0;
  ended = false;
  winner: Logh3FactionId | 'draw' | null = null;
  endReason: 'annihilation' | 'turn_limit' | null = null;
  readonly intel: [Record<string, IntelLevel>, Record<string, IntelLevel>] = [{}, {}];
  readonly events: Logh3BattleEvent[] = [];

  constructor(cfg: Logh3BattleConfig) {
    this.map = cfg.map;
    this.slotTable = cfg.slotTable;
    this.shipKinds = cfg.shipKinds;
    this.mobilityTable = cfg.mobilityTable;
    this.fleets = cfg.fleets;
    this.sites = cfg.sites ? cfg.sites.map((s) => ({ ...s })) : [];
    this.retreatExits = {
      0: cfg.retreatExits?.[0] ? [...cfg.retreatExits[0]] : [],
      1: cfg.retreatExits?.[1] ? [...cfg.retreatExits[1]] : [],
    };
    this.maxTurns = Math.max(1, cfg.maxTurns ?? 30);
    this.rng = createMulberry32(cfg.seed ?? 138796);
    this.baseSensorRange = cfg.baseSensorRange ?? 720;
    this.baseCombatRange = cfg.baseCombatRange ?? 340;
    this.flagshipTransferChance = cfg.flagshipTransferChance ?? 0.25;
    this.enableFlagshipTransfer = cfg.enableFlagshipTransfer ?? true;
    this.heroMoveMultiplier = cfg.heroMoveMultiplier ?? 1.0;

    for (const f of this.fleets) {
      this.intel[0][f.id] = f.faction === 0 ? 3 : 0;
      this.intel[1][f.id] = f.faction === 1 ? 3 : 0;
    }
  }

  get currentPhase(): Logh3TurnPhase {
    return LOGH3_PHASE_ORDER[this.phaseIndex];
  }

  setFleetOrder(fleetId: string, order: Logh3FleetOrder): void {
    const fleet = this.fleets.find((f) => f.id === fleetId);
    if (!fleet || !fleet.alive) return;
    fleet.order = { ...order };
  }

  /** Change a tactical fleet's formation immediately and re-project its 41-slot positions. */
  reformFleet(fleetId: string, formation: Logh3FormationTemplate): boolean {
    const fleet = this.fleets.find((f) => f.id === fleetId && f.alive);
    if (!fleet) return false;
    changeFleetFormation(fleet, formation, this.slotTable);
    this.events.push({
      turn: this.turn,
      phase: this.currentPhase,
      kind: 'reformed',
      fleetId: fleet.id,
      fromX: fleet.x,
      fromY: fleet.y,
      attackerName: fleet.admiral.name,
      detail: `${fleet.name} 變換陣形為「${formation.name}」`,
    });
    return true;
  }

  /** Replace or swap a tactical fleet's admiral / adjutant and recompute stats & mobility. */
  setFleetCommand(fleetId: string, admiral: Logh3Admiral, adjutant: Logh3Admiral | null): boolean {
    const fleet = this.fleets.find((f) => f.id === fleetId && f.alive);
    if (!fleet) return false;
    setFleetCommanders(fleet, admiral, adjutant, this.mobilityTable);
    this.events.push({
      turn: this.turn,
      phase: this.currentPhase,
      kind: 'commander_changed',
      fleetId: fleet.id,
      fromX: fleet.x,
      fromY: fleet.y,
      attackerName: admiral.name,
      detail: `${fleet.name} 更換司令為 ${admiral.name}${adjutant ? `（副官：${adjutant.name}）` : ''}`,
    });
    return true;
  }

  getIntelLevel(viewerFaction: Logh3FactionId, targetFleetId: string): IntelLevel {
    return this.intel[viewerFaction][targetFleetId] ?? 0;
  }

  /** Execute the current phase and advance the phase pointer. */
  stepPhase(): Logh3TurnPhase {
    const phase = this.currentPhase;
    if (this.ended) return phase;

    switch (phase) {
      case 'preparation':
        this.runPreparationPhase();
        break;
      case 'spotting':
        this.runSpottingPhase();
        break;
      case 'movement':
        this.runMovementPhase();
        break;
      case 'combat':
        this.runCombatPhase();
        break;
      case 'cleanup':
        this.runCleanupPhase();
        break;
    }

    if (!this.ended) {
      this.phaseIndex += 1;
      if (this.phaseIndex >= LOGH3_PHASE_ORDER.length) {
        this.phaseIndex = 0;
        this.turn += 1;
      }
    }
    return phase;
  }

  /** Execute all remaining phases to complete one full turn. */
  stepTurn(): Logh3BattleSnapshot {
    if (this.ended) return this.snapshot();
    const startTurn = this.turn;
    while (!this.ended && this.turn === startTurn) {
      this.stepPhase();
    }
    return this.snapshot();
  }

  snapshot(): Logh3BattleSnapshot {
    return {
      turn: this.turn,
      phase: this.currentPhase,
      ended: this.ended,
      winner: this.winner,
      fleets: this.fleets,
      sites: this.sites,
      intel: [{ ...this.intel[0] }, { ...this.intel[1] }],
      events: [...this.events],
    };
  }

  private runPreparationPhase(): void {
    for (const fleet of this.fleets) {
      if (!fleet.alive) continue;
      const aliveSquadrons = fleet.squadrons.filter((s) => s.alive);
      fleet.mobility = computeFleetMobility(
        fleet.admiral,
        fleet.adjutant,
        aliveSquadrons.length,
        this.mobilityTable,
      );

      // Supply ships (kind 5 = T) replenish ammo; Repair ships (kind 6 = E) restore a small fraction of ships
      const hasSupply = aliveSquadrons.some((s) => s.shipKind === 5);
      const hasRepair = aliveSquadrons.some((s) => s.shipKind === 6);
      if (hasSupply) {
        for (const sq of aliveSquadrons) {
          sq.ammo = Math.min(100, sq.ammo + 15);
          sq.fuel = Math.min(100, sq.fuel + 10);
        }
      }
      if (hasRepair && fleet.order.kind === 'hold') {
        let repaired = 0;
        for (const sq of aliveSquadrons) {
          if (sq.ships < sq.maxShips) {
            const gain = Math.min(sq.maxShips - sq.ships, Math.max(1, Math.trunc(sq.maxShips * 0.03)));
            sq.ships += gain;
            repaired += gain;
          }
        }
        if (repaired > 0) {
          this.events.push({
            turn: this.turn,
            phase: 'preparation',
            kind: 'resupply',
            fleetId: fleet.id,
            detail: `${fleet.name} repair ships restored ${repaired} ships`,
            value: repaired,
          });
        }
      }
    }
  }

  private runSpottingPhase(): void {
    for (const viewerFaction of [0, 1] as const) {
      const observers = this.fleets.filter((f) => f.alive && f.faction === viewerFaction);
      const enemies = this.fleets.filter((f) => f.alive && f.faction !== viewerFaction);

      for (const enemy of enemies) {
        let bestLevel: IntelLevel = 0;
        for (const obs of observers) {
          const d = Math.hypot(enemy.x - obs.x, enemy.y - obs.y);
          const hasScoutOrder = obs.order.kind === 'scout';
          const hasScoutShip = obs.squadrons.some((s) => s.alive && s.shipKind === 7);
          const range = this.baseSensorRange * (hasScoutOrder ? 1.35 : 1.0);
          if (d > range) continue;
          if (!this.map.hasLineOfSight(obs.x, obs.y, enemy.x, enemy.y)) continue;

          const bonus = (hasScoutOrder ? 1 : 0) + (hasScoutShip ? 1 : 0);
          const level = resolveIntelLevel(d, range, bonus);
          if (level > bestLevel) bestLevel = level;
        }
        const prev = this.intel[viewerFaction][enemy.id] ?? 0;
        this.intel[viewerFaction][enemy.id] = bestLevel;
        if (bestLevel > prev) {
          this.events.push({
            turn: this.turn,
            phase: 'spotting',
            kind: 'spotted',
            targetFleetId: enemy.id,
            detail: `Faction ${viewerFaction} spotted ${enemy.name} (intel level ${bestLevel})`,
            value: bestLevel,
          });
        }
      }
    }
  }

  /** Return the nearest valid retreat exit for `fleet`, or null if surrounded with no escape route. */
  getBestRetreatExit(fleet: Logh3TacticalFleet): Logh3RetreatExit | null {
    const exits = this.retreatExits[fleet.faction] ?? [];
    if (exits.length === 0) return null;
    let best = exits[0];
    let bestD = Math.hypot(best.x - fleet.x, best.y - fleet.y);
    for (let i = 1; i < exits.length; i += 1) {
      const d = Math.hypot(exits[i].x - fleet.x, exits[i].y - fleet.y);
      if (d < bestD) {
        bestD = d;
        best = exits[i];
      }
    }
    return best;
  }

  private runMovementPhase(): void {
    for (const fleet of this.fleets) {
      if (!fleet.alive) continue;

      // Dedicated stationary rotation order (回轉／轉向)
      if (fleet.order.kind === 'rotate' && fleet.order.targetHeadingRad !== undefined) {
        const maxTurn = (0.35 + (fleet.effectiveStats.turning / 150) * 0.9) * 1.45;
        const turnDelta = normalizeAngleDiff(fleet.order.targetHeadingRad, fleet.headingRad);
        const applied = Math.max(-maxTurn, Math.min(maxTurn, turnDelta));
        fleet.headingRad += applied;
        syncFleetSquadronPositions(fleet, this.slotTable);
        const deg = Math.round(((fleet.headingRad * 180) / Math.PI + 360) % 360);
        this.events.push({
          turn: this.turn,
          phase: 'movement',
          kind: 'rotated',
          fleetId: fleet.id,
          fromX: fleet.x,
          fromY: fleet.y,
          attackerName: fleet.admiral.name,
          detail: `${fleet.name} 回轉艦首至 ${deg}°`,
        });
        if (Math.abs(turnDelta) <= maxTurn + 0.02) {
          fleet.order = { kind: 'hold' };
        }
        continue;
      }

      let tx = fleet.order.targetX;
      let ty = fleet.order.targetY;

      if (fleet.order.kind === 'attack' && fleet.order.targetFleetId) {
        const target = this.fleets.find((f) => f.id === fleet.order.targetFleetId && f.alive);
        if (target) {
          tx = target.x;
          ty = target.y;
        }
      } else if (fleet.order.kind === 'occupy' && fleet.order.targetSiteId !== undefined) {
        const site = this.sites.find((s) => s.id === fleet.order.targetSiteId);
        if (site) {
          tx = site.x;
          ty = site.y;
        }
      } else if (fleet.order.kind === 'retreat') {
        const exit =
          (fleet.order.retreatToRegionId !== undefined
            ? (this.retreatExits[fleet.faction] ?? []).find(
                (e) => e.targetRegionId === fleet.order.retreatToRegionId,
              )
            : undefined) ?? this.getBestRetreatExit(fleet);
        if (!exit) continue;
        tx = exit.x;
        ty = exit.y;
        fleet.order.targetX = exit.x;
        fleet.order.targetY = exit.y;
        fleet.order.retreatToRegionId = exit.targetRegionId;
      }
      if (tx === undefined || ty === undefined) continue;

      const directDist = Math.hypot(tx - fleet.x, ty - fleet.y);
      if (directDist < 4 && fleet.order.kind !== 'retreat') continue;

      // Movement allowance scales with fleet mobility and admiral movement stat
      const moveAllowance =
        ((fleet.mobility / 100) * (90 + fleet.effectiveStats.movement * 0.6)) *
        this.heroMoveMultiplier;

      // Stop at stand-off range when attacking
      const desiredTotalStep =
        fleet.order.kind === 'attack'
          ? Math.max(0, directDist - this.baseCombatRange * 0.65)
          : directDist;
      let remaining = Math.min(moveAllowance, desiredTotalStep);

      // Use A* pathfinding to automatically steer around impassable obstacles
      const waypoints = this.map.findPath(fleet.x, fleet.y, tx, ty);
      const firstWp = waypoints[0] ?? { x: tx, y: ty };
      const desiredHeading = Math.atan2(firstWp.y - fleet.y, firstWp.x - fleet.x);
      const maxTurn = 0.35 + (fleet.effectiveStats.turning / 150) * 0.9;
      const turnDelta = normalizeAngleDiff(desiredHeading, fleet.headingRad);
      fleet.headingRad += Math.max(-maxTurn, Math.min(maxTurn, turnDelta));

      if (remaining > 0) {
        let curX = fleet.x;
        let curY = fleet.y;
        for (const wp of waypoints) {
          if (remaining <= 0.5) break;
          const segDx = wp.x - curX;
          const segDy = wp.y - curY;
          const segDist = Math.hypot(segDx, segDy);
          if (segDist < 1) continue;
          const segStep = Math.min(remaining, segDist);
          const ux = segDx / segDist;
          const uy = segDy / segDist;
          const subSteps = Math.max(1, Math.ceil(segStep / 16));
          let blocked = false;
          for (let s = 1; s <= subSteps; s += 1) {
            const cand = this.map.clampWorld(
              curX + ux * (segStep * (s / subSteps)),
              curY + uy * (segStep * (s / subSteps)),
            );
            if (!this.map.isPassable(cand.x, cand.y)) {
              blocked = true;
              break;
            }
            curX = cand.x;
            curY = cand.y;
          }
          remaining -= segStep;
          if (blocked) break;
        }
        fleet.x = curX;
        fleet.y = curY;
        syncFleetSquadronPositions(fleet, this.slotTable);

        this.events.push({
          turn: this.turn,
          phase: 'movement',
          kind: 'moved',
          fleetId: fleet.id,
          detail: `${fleet.name} moved to (${Math.round(fleet.x)}, ${Math.round(fleet.y)})`,
        });
      }

      // Check successful withdrawal once fleet reaches its designated retreat exit
      if (fleet.order.kind === 'retreat' && fleet.order.retreatToRegionId !== undefined) {
        const distToExit = Math.hypot(tx - fleet.x, ty - fleet.y);
        if (distToExit <= 160) {
          const exitInfo = (this.retreatExits[fleet.faction] ?? []).find(
            (e) => e.targetRegionId === fleet.order.retreatToRegionId,
          );
          fleet.retreated = true;
          fleet.retreatToRegionId = fleet.order.retreatToRegionId;
          fleet.alive = false;
          this.events.push({
            turn: this.turn,
            phase: 'movement',
            kind: 'fleet_retreated',
            fleetId: fleet.id,
            fromX: fleet.x,
            fromY: fleet.y,
            toX: fleet.x,
            toY: fleet.y,
            attackerName: fleet.admiral.name,
            detail: `${fleet.name} 成功撤離戰場，退往 ${exitInfo?.regionName ?? '相鄰星域'}！`,
          });
        }
      }
    }
  }

  private runCombatPhase(): void {
    // Snapshot initial surviving ships so volleys in the same turn resolve simultaneously
    const pendingLosses = new Map<string, number>();

    for (const attacker of this.fleets) {
      if (!attacker.alive) continue;
      const target = this.pickCombatTarget(attacker);
      if (!target) continue;

      const d = Math.hypot(target.x - attacker.x, target.y - attacker.y);
      const maxRange = this.fleetMaxRange(attacker);
      if (d > maxRange) continue;
      if (!this.map.hasLineOfSight(attacker.x, attacker.y, target.x, target.y)) continue;

      const angleToTarget = Math.atan2(target.y - attacker.y, target.x - attacker.x);
      const relAngle = Math.abs(normalizeAngleDiff(angleToTarget, attacker.headingRad));
      const defendingBonus = target.order.kind === 'defend' ? 1.25 : 1.0;

      // Target flank/rear exposure multiplier
      const angleFromTarget = Math.atan2(attacker.y - target.y, attacker.x - target.x);
      const targetExposure = Math.abs(normalizeAngleDiff(angleFromTarget, target.headingRad));
      const flankMult = targetExposure > (Math.PI * 2) / 3 ? 1.45 : targetExposure > Math.PI / 3 ? 1.2 : 1.0;

      let totalFirepower = 0;
      const factionSpecs = this.shipKinds[attacker.faction];
      for (const sq of attacker.squadrons) {
        if (!sq.alive || sq.ships <= 0 || sq.ammo <= 0) continue;
        const spec = factionSpecs[sq.shipKind];
        if (!spec || spec.kind === 5 || spec.kind === 6 || spec.kind === 7) continue;

        const weaponAbility =
          spec.kind === 3
            ? attacker.effectiveStats.fighter
            : spec.kind === 4
              ? attacker.effectiveStats.missile
              : attacker.effectiveStats.beam;
        const k = computeAttackEllipseK(spec.semiMajor, spec.semiMinor, relAngle, weaponAbility);
        const sqFire = (sq.ships / spec.fullShips) * k * 1.4;
        totalFirepower += sqFire;
        sq.ammo = Math.max(0, sq.ammo - 8);
      }

      if (totalFirepower <= 0) continue;

      const defenseFactor = Math.max(40, target.effectiveStats.defense * defendingBonus);
      const moraleFactor = 0.6 + (attacker.morale / 100) * 0.4;
      const rawLoss = Math.max(
        1,
        Math.round((totalFirepower * flankMult * moraleFactor * (0.9 + this.rng() * 0.2)) / (defenseFactor / 90)),
      );

      // Distribute losses across living target squadrons (front-most non-flagship first, then flagship)
      const livingTargets = target.squadrons.filter((s) => s.alive && s.ships > 0);
      if (livingTargets.length === 0) continue;
      const perSq = Math.max(1, Math.ceil(rawLoss / livingTargets.length));
      let remaining = rawLoss;
      for (const tsq of livingTargets) {
        if (remaining <= 0) break;
        const hit = Math.min(remaining, perSq);
        pendingLosses.set(tsq.id, (pendingLosses.get(tsq.id) ?? 0) + hit);
        remaining -= hit;
      }

      const hasCarrier = attacker.squadrons.some((s) => s.alive && s.shipKind === 3);
      const hasMissile = attacker.squadrons.some((s) => s.alive && s.shipKind === 4);
      const weaponTag = hasCarrier ? '艦載機＋光線齊射' : hasMissile ? '飛彈＋光線齊射' : '光線砲齊射';

      this.events.push({
        turn: this.turn,
        phase: 'combat',
        kind: 'volley',
        fleetId: attacker.id,
        targetFleetId: target.id,
        fromX: attacker.x,
        fromY: attacker.y,
        toX: target.x,
        toY: target.y,
        attackerName: attacker.admiral.name,
        defenderName: target.admiral.name,
        weaponTag,
        defending: target.order.kind === 'defend',
        detail: `${attacker.name}（${weaponTag}）砲擊 ${target.name}（擊毀 ${rawLoss} 艘${target.order.kind === 'defend' ? ' · 敵防禦陣勢' : ''}）`,
        value: rawLoss,
      });
    }

    // Fortress Gun (要塞砲, e.g. Thor's Hammer): fires at nearest enemy fleet within gunRange
    for (const site of this.sites) {
      if (!site.isFortress || site.defence <= 0 || (site.owner !== 0 && site.owner !== 1)) continue;
      const gunRange = site.gunRange ?? 520;
      const gunPower = site.gunPower ?? 1400;
      let nearestEnemy: Logh3TacticalFleet | null = null;
      let bestDist = gunRange;
      for (const f of this.fleets) {
        if (!f.alive || f.faction === site.owner) continue;
        const d = Math.hypot(f.x - site.x, f.y - site.y);
        if (d <= bestDist && this.map.hasLineOfSight(site.x, site.y, f.x, f.y)) {
          bestDist = d;
          nearestEnemy = f;
        }
      }
      if (!nearestEnemy) continue;
      const livingTargets = nearestEnemy.squadrons.filter((s) => s.alive && s.ships > 0);
      if (livingTargets.length === 0) continue;
      const loss = Math.max(200, Math.round(gunPower * (0.85 + this.rng() * 0.3)));
      const perSq = Math.max(1, Math.ceil(loss / livingTargets.length));
      let rem = loss;
      for (const tsq of livingTargets) {
        if (rem <= 0) break;
        const hit = Math.min(rem, perSq);
        pendingLosses.set(tsq.id, (pendingLosses.get(tsq.id) ?? 0) + hit);
        rem -= hit;
      }
      this.events.push({
        turn: this.turn,
        phase: 'combat',
        kind: 'fortress_gun',
        targetFleetId: nearestEnemy.id,
        fromX: site.x,
        fromY: site.y,
        toX: nearestEnemy.x,
        toY: nearestEnemy.y,
        attackerName: `${site.name}要塞砲`,
        defenderName: nearestEnemy.admiral.name,
        weaponTag: '要塞主砲',
        defending: nearestEnemy.order.kind === 'defend',
        detail: `${site.name}要塞砲砲擊 ${nearestEnemy.name}（擊毀 ${loss} 艘）`,
        value: loss,
      });
    }

    // Planet / Fortress Occupation (行星／要塞占領)
    for (const fleet of this.fleets) {
      if (!fleet.alive || fleet.order.kind !== 'occupy') continue;
      const site =
        (fleet.order.targetSiteId !== undefined
          ? this.sites.find((s) => s.id === fleet.order.targetSiteId)
          : undefined) ??
        this.sites.find((s) => s.owner !== fleet.faction && Math.hypot(s.x - fleet.x, s.y - fleet.y) <= 240);
      if (!site || site.owner === fleet.faction) continue;
      if (Math.hypot(site.x - fleet.x, site.y - fleet.y) > 240) continue;

      const shipPower = Math.max(1, totalFleetShips(fleet) / 3000);
      const siegeDmg = Math.max(
        400,
        Math.round(shipPower * fleet.effectiveStats.occupation * 6),
      );
      site.defence = Math.max(0, site.defence - siegeDmg);
      if (site.defence <= 0) {
        site.owner = fleet.faction;
        site.defence = Math.max(500, Math.trunc(site.maxDefence * 0.25));
        this.events.push({
          turn: this.turn,
          phase: 'combat',
          kind: 'site_captured',
          fleetId: fleet.id,
          fromX: fleet.x,
          fromY: fleet.y,
          toX: site.x,
          toY: site.y,
          attackerName: fleet.admiral.name,
          defenderName: site.name,
          detail: `${fleet.name} 成功占領 ${site.isFortress ? '要塞' : '行星'} ${site.name}！`,
        });
      }
    }

    // Apply simultaneous losses
    for (const fleet of this.fleets) {
      if (!fleet.alive) continue;
      let fleetLoss = 0;
      for (const sq of fleet.squadrons) {
        const loss = pendingLosses.get(sq.id) ?? 0;
        if (loss <= 0) continue;
        const actual = Math.min(sq.ships, loss);
        sq.ships -= actual;
        fleetLoss += actual;
        if (sq.ships <= 0) {
          sq.ships = 0;
          sq.alive = false;
        }
      }
      if (fleetLoss > 0) {
        fleet.morale = Math.max(0, fleet.morale - Math.min(18, Math.ceil(fleetLoss / 350)));
      }
    }
  }

  private runCleanupPhase(): void {
    for (const fleet of this.fleets) {
      if (!fleet.alive) continue;

      const flagship = fleet.squadrons.find((s) => s.isFlagship);
      const flagshipLost = !flagship || !flagship.alive;

      if (flagshipLost) {
        let transferred = false;
        if (this.enableFlagshipTransfer) {
          // LOGH3 rule: eligible capital ships are battleship (0) and fast battleship (1)
          const result = resolveFlagshipTransfer(
            fleet.squadrons.map((sq) => ({
              id: sq.id,
              alive: sq.alive,
              count: sq.ships,
              eligible: !sq.isFlagship && (sq.shipKind === 0 || sq.shipKind === 1),
            })),
            {
              baseChance: this.flagshipTransferChance,
              guaranteed: fleet.guaranteedFlagshipTransfer,
              moralePenalty: 20,
            },
            this.rng(),
          );
          if (result.transferred && result.newFlagshipId) {
            for (const sq of fleet.squadrons) {
              sq.isFlagship = sq.id === result.newFlagshipId;
            }
            fleet.morale = Math.max(10, fleet.morale - result.moralePenalty);
            transferred = true;
            this.events.push({
              turn: this.turn,
              phase: 'cleanup',
              kind: 'flagship_transfer',
              fleetId: fleet.id,
              detail: `${fleet.name} transferred flag to ${result.newFlagshipId}`,
            });
          }
        }

        if (!transferred) {
          fleet.alive = false;
          for (const sq of fleet.squadrons) {
            sq.alive = false;
            sq.ships = 0;
          }
          this.events.push({
            turn: this.turn,
            phase: 'cleanup',
            kind: 'fleet_annihilated',
            fleetId: fleet.id,
            detail: `${fleet.name} was annihilated after flagship loss`,
          });
        }
      } else if (totalFleetShips(fleet) <= 0) {
        fleet.alive = false;
        this.events.push({
          turn: this.turn,
          phase: 'cleanup',
          kind: 'fleet_annihilated',
          fleetId: fleet.id,
          detail: `${fleet.name} has no surviving ships`,
        });
      }
    }

    const empireAlive = this.fleets.some((f) => f.alive && f.faction === 0);
    const allianceAlive = this.fleets.some((f) => f.alive && f.faction === 1);
    if (!empireAlive || !allianceAlive) {
      this.ended = true;
      this.winner = !empireAlive && !allianceAlive ? 'draw' : empireAlive ? 0 : 1;
      this.endReason = 'annihilation';
      this.events.push({
        turn: this.turn,
        phase: 'cleanup',
        kind: 'battle_ended',
        detail: `Battle ended: winner=${String(this.winner)}`,
      });
    } else if (this.turn >= this.maxTurns) {
      this.ended = true;
      this.winner = null;
      this.endReason = 'turn_limit';
      this.events.push({
        turn: this.turn,
        phase: 'cleanup',
        kind: 'battle_ended',
        detail: `本月會戰已達 ${this.maxTurns} 回合上限，艦隊維持現有陣位待下月續戰。`,
      });
    }
  }

  private fleetMaxRange(fleet: Logh3TacticalFleet): number {
    const hasCarrier = fleet.squadrons.some((s) => s.alive && s.shipKind === 3);
    return hasCarrier ? this.baseCombatRange * 1.45 : this.baseCombatRange;
  }

  private pickCombatTarget(attacker: Logh3TacticalFleet): Logh3TacticalFleet | null {
    if (attacker.order.targetFleetId) {
      const explicit = this.fleets.find(
        (f) => f.id === attacker.order.targetFleetId && f.alive && f.faction !== attacker.faction,
      );
      if (explicit) return explicit;
    }
    let nearest: Logh3TacticalFleet | null = null;
    let bestDist = Infinity;
    for (const enemy of this.fleets) {
      if (!enemy.alive || enemy.faction === attacker.faction) continue;
      const d = Math.hypot(enemy.x - attacker.x, enemy.y - attacker.y);
      if (d < bestDist) {
        bestDist = d;
        nearest = enemy;
      }
    }
    return nearest;
  }
}
