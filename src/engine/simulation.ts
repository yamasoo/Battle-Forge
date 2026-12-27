import type {
  BattleOutcome,
  BattlePhase,
  CombatEvent,
  DataPack,
  DivisionFormationId,
  FactionId,
  FormationEntity,
  ObjectiveState,
  OrderMode,
  Projectile,
  ScenarioConfig,
  ScenarioUnitSpawn,
  SideSummary,
  SpeedOrder,
  Vec2,
} from '../types';
import { CombatEventBus, VisualCueBus } from './eventBus';
import { buildStepIndex, computeSteeringIntent, pickBestTarget } from './ai';
import { SpatialGrid, spatialIndexConfig } from './spatialGrid';
import { resolveUnitState, tryFireWeapons, updateProjectiles, type CombatContext } from './combat';
import { assignDivisionSlotsByLayout, getDivisionFlagship, getDivisionFormationLabel } from './division';
import { clamp, dist, headingTo, SeededRng } from './math';
import {
  applySkillToModifiers,
  NEUTRAL_COMMANDER_MODS,
  resolveCommanderModifiers,
  resolveCommanderSkills,
  resolveEntityCommanders,
} from './commanders';
import { compareRemainingStrength, evaluateObjectives, updateHoldProgress } from './objectives';
import { resolveFlagshipTransfer } from '../tactical/flagshipTransfer';
import { resolveIntelLevel, type IntelLevel } from '../tactical/intelLevel';
import { separateUnits, startStanceTransition, updateEntityPhysics, type SteeringIntent } from './physics';

export type SimSpeed = number;

export function resolveTimePaceScale(pack: DataPack): number {
  const explicit = pack.rules.timePaceScale;
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0.05) {
    return clamp(explicit, 0.1, 3.0);
  }
  if (pack.presentation?.skin === 'space-opera') return 0.28;
  if (pack.rules.domain === 'naval') return 0.75;
  if (pack.rules.domain === 'space') return 0.65;
  return 0.36;
}

export function resolveSpeedPresets(pack: DataPack): number[] {
  const explicit = pack.rules.speedPresets;
  if (Array.isArray(explicit) && explicit.length >= 2) {
    const clean = explicit
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n >= 0.1 && n <= 30)
      .slice(0, 5);
    if (clean.length >= 2) return clean;
  }
  if (pack.presentation?.skin === 'space-opera') return [0.5, 1, 2, 4];
  if (pack.rules.domain === 'naval') return [1, 3, 6, 12];
  if (pack.rules.domain === 'space') return [1, 2, 5, 10];
  return [0.5, 1, 2, 5];
}

const MORALE_WAVER_RATIO = 0.35;
const MORALE_WAVER_SECONDS = 2;

export class BattleSimulation {
  public pack: DataPack;
  public scenario: ScenarioConfig;
  public entities: FormationEntity[] = [];
  public projectiles: Projectile[] = [];
  public eventBus = new CombatEventBus(160);
  /** Presentation cues (hit labels, smoke, explosions) for whoever draws the battle. */
  public readonly visuals = new VisualCueBus();
  /** Set once one side has nothing left; the simulation then stands still. */
  public outcome: BattleOutcome | null = null;
  /** deployment: players may plan but time does not advance. */
  public phase: BattlePhase = 'battle';

  public time = 0;
  public paused = false;
  public speed: SimSpeed = 1;
  public seed: number;
  public readonly fixedDt = 1 / 30;

  private accumulator = 0;
  /** Increments every step(); per-step caches compare against it. */
  private stepCounter = 0;
  private spottedCache: Set<FormationEntity> | null = null;
  private spottedCacheStep = -1;
  private entityMap = new Map<string, FormationEntity>();
  private entityMapFor: FormationEntity[] | null = null;
  private entityMapSize = -1;
  private rng: SeededRng;
  private projSeq = 1;
  private divisionLeads = new Map<string, FormationEntity>();
  private contested = false;
  private objectiveHold = new Map<string, number>();
  private lastKnownEnemies = new Map<string, { x: number; y: number; time: number }>();
  private spawnedReinforcements = new Set<number>();
  private activeSkillBuffs: Record<FactionId, { skill: import('../types').CommanderSkillSpec; commanderName: string; remainingSec: number } | null> = {
    blue: null,
    red: null,
  };
  private skillCooldowns = new Map<string, number>();

  /** `scenario` is an index into the pack's scenarios or a scenario of its own. */
  constructor(pack: DataPack, scenario: number | ScenarioConfig = 0, seed = 2026) {
    this.pack = pack;
    this.scenario = typeof scenario === 'number' ? pack.scenarios[scenario] ?? pack.scenarios[0] : scenario;
    this.seed = seed;
    this.rng = new SeededRng(seed);
    this.loadScenario(pack, this.scenario, seed);
  }

  public loadScenario(pack: DataPack, scenario: ScenarioConfig, seed = 2026): void {
    this.pack = pack;
    this.scenario = scenario;
    this.seed = seed;
    this.rng = new SeededRng(seed);
    this.time = 0;
    this.accumulator = 0;
    this.projectiles = [];
    this.projSeq = 1;
    this.outcome = null;
    this.phase = 'battle';
    this.divisionLeads.clear();
    this.objectiveHold.clear();
    this.lastKnownEnemies.clear();
    this.spawnedReinforcements.clear();
    this.activeSkillBuffs = { blue: null, red: null };
    this.skillCooldowns.clear();
    this.eventBus.clear();

    const divCounter = new Map<string, number>();
    this.entities = scenario.units.map((u) => this.createEntity(u, divCounter));
    assignDivisionSlotsByLayout(this.entities, this.pack.rules.divisionSpacing);

    const { blueTotal, redTotal } = this.getCounts();
    this.contested = blueTotal > 0 && redTotal > 0;
  }

  /** Builds a live entity from a scenario spawn; shared by the initial roster and reinforcements. */
  private createEntity(u: ScenarioUnitSpawn, divCounter: Map<string, number>): FormationEntity {
    const tpl = this.pack.templates[u.templateId];
    if (!tpl) {
      throw new Error(`Missing unit template: ${u.templateId}`);
    }
    const stanceId = u.stanceId ?? tpl.defaultStance;
    const form = this.pack.formations[stanceId] ?? Object.values(this.pack.formations)[0];
    const roleIdx = divCounter.get(u.divisionId) ?? 0;
    divCounter.set(u.divisionId, roleIdx + 1);
    const visionRange = (tpl.visionRange ?? this.pack.rules.defaultVisionRange) * (this.scenario.visionMultiplier ?? 1);
    const fleetCmdId = this.scenario.fleetCommanders?.[u.faction];
    const commanders = resolveEntityCommanders(this.pack, u.faction, fleetCmdId, u.commanderId);

    return {
      id: u.id,
      name: u.name,
      classLabel: tpl.classLabel,
      faction: u.faction,
      domain: this.pack.rules.domain,
      unitClass: tpl.unitClass,
      templateId: u.templateId,
      divisionId: u.divisionId,
      divisionName: u.divisionName,
      divisionRoleIndex: roleIdx,
      alive: true,
      routing: false,
      rallyTimer: 0,
      rallyCount: 0,
      wavering: 0,
      sinkingProgress: 0,
      onFire: 0,
      chargeMomentum: 0,
      inMelee: false,
      transform: {
        x: u.x,
        y: u.y,
        angle: (u.angleDeg * Math.PI) / 180,
        vx: 0,
        vy: 0,
        angularVelocity: 0,
      },
      geometry: {
        ...tpl.geometry,
        currentWidth: tpl.geometry.baseWidth * form.geometryScale.width,
        currentLength: tpl.geometry.baseLength * form.geometryScale.length,
      },
      physics: { ...tpl.physics },
      stance: {
        currentId: form.id,
        targetId: null,
        transitionProgress: 1.0,
        isDisordered: false,
      },
      stats: {
        integrity: tpl.stats.maxIntegrity,
        maxIntegrity: tpl.stats.maxIntegrity,
        cohesion: tpl.stats.maxCohesion,
        maxCohesion: tpl.stats.maxCohesion,
        stamina: 100,
        commandEfficiency: 1.0,
        defenseArcs: { ...tpl.stats.defenseArcs },
        troopCount: tpl.stats.troopCount,
        maxTroopCount: tpl.stats.maxTroopCount,
      },
      subsystems: tpl.subsystems.map((s) => ({
        id: s.id,
        label: s.label,
        hp: s.maxHp,
        maxHp: s.maxHp,
        status: 'ok',
        affects: s.affects,
      })),
      weapons: tpl.weapons.map((w) => {
        const spec = this.pack.weapons[w.weaponId];
        return {
          weaponId: w.weaponId,
          mountArc: w.mountArc,
          cooldown: this.rng.range(0.5, 2.5),
          ammo: w.ammo ?? spec?.ammoDefault ?? -1,
          turretAngle: (u.angleDeg * Math.PI) / 180,
        };
      }),
      orders: {
        mode: 'ai_auto',
        speedOrder: 'auto',
        waypoints: Array.isArray(u.initialWaypoints)
          ? u.initialWaypoints
              .filter((pt) => pt && Number.isFinite(pt.x) && Number.isFinite(pt.y))
              .map((pt) => ({ x: pt.x, y: pt.y }))
          : [],
        targetEntityId: null,
        holdFire: false,
        divisionId: u.divisionId,
        divisionFormation: u.divisionFormation ?? 'line_ahead',
      },
      tag: u.tag,
      visionRange,
      commanders,
    };
  }

  public advanceRealTime(realDtSeconds: number): number {
    if (this.paused || this.outcome || this.phase !== 'battle') return 0;
    const clampedReal = Math.min(realDtSeconds, 0.1);
    this.accumulator += clampedReal * this.speed;
    let steps = 0;
    const maxStepsPerFrame = 30;
    while (!this.outcome && this.accumulator >= this.fixedDt && steps < maxStepsPerFrame) {
      this.step(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }
    // Running slower than asked: drop the backlog instead of chasing it for seconds
    this.accumulator = Math.min(this.accumulator, this.fixedDt);
    return steps;
  }

  public step(dt = this.fixedDt): void {
    this.stepCounter++;
    if (this.outcome || this.phase === 'deployment') return;
    this.time += dt;
    this.updateCommanderSkills(dt);
    this.spawnReinforcements();

    const combatCtx: CombatContext = {
      time: this.time,
      pack: this.pack,
      entities: this.entities,
      projectiles: this.projectiles,
      visuals: this.visuals,
      eventBus: this.eventBus,
      rng: this.rng,
      terrain: this.scenario.terrain,
      nextProjectileId: () => this.projSeq++,
      entityById: new Map(this.entities.map((e) => [e.id, e])),
    };

    // Decide, move, then fire, each for everyone at once, so that neither side gains
    // from being listed first in the scenario
    const stepIndex = buildStepIndex(this.entities, this.pack.rules.worldWidth, this.pack.rules.worldHeight);
    const decisions = this.entities
      .filter((entity) => entity.alive)
      .map((entity) => {
        const target = pickBestTarget(entity, this.entities, stepIndex);
        return { entity, target, intent: computeSteeringIntent(entity, target, this.entities, this.pack, stepIndex) };
      });
    const intents = new Map(decisions.map((d) => [d.entity, d.intent]));
    this.applyEscortNavigation(intents);

    for (const entity of this.entities) {
      updateEntityPhysics(
        entity,
        intents.get(entity) ?? { desiredAngle: entity.transform.angle, desiredThrottle: 0 },
        this.pack.rules,
        this.pack.formations,
        this.scenario.terrain,
        dt,
      );
    }

    for (const { entity, target } of decisions) {
      if (entity.onFire > 0) {
        entity.onFire = clamp(entity.onFire - dt * 0.015, 0, 1);
        entity.stats.integrity = clamp(entity.stats.integrity - entity.onFire * dt * 0.6, 0, entity.stats.maxIntegrity);
      }
      // Fire and terrain can finish a unit off without a hit
      resolveUnitState(combatCtx, entity, null);
      tryFireWeapons(combatCtx, entity, target, dt);
    }

    updateProjectiles(combatCtx, dt);
    this.updateMoraleBreak(dt);

    separateUnits(this.entities, this.pack.rules, dt);
    this.updateDivisionLeads();
    this.updateVisibility();
    updateHoldProgress(this.scenario.objectives, this.entities, this.objectiveHold, dt);
    this.checkOutcome();
  }

  /** Spawns every wave whose clock has come, once per scenario load. */
  private spawnReinforcements(): void {
    const waves = this.scenario.reinforcements;
    if (!waves || waves.length === 0) return;
    const divCounter = new Map<string, number>();
    for (const e of this.entities) {
      divCounter.set(e.divisionId, (divCounter.get(e.divisionId) ?? 0) + 1);
    }
    for (let i = 0; i < waves.length; i++) {
      const wave = waves[i];
      if (this.spawnedReinforcements.has(i) || wave.timeSec > this.time) continue;
      this.spawnedReinforcements.add(i);
      const spawned = wave.units.map((u) => this.createEntity(u, divCounter));
      if (spawned.length === 0) continue;
      this.entities.push(...spawned);
      const { blueTotal, redTotal } = this.getCounts();
      this.contested = blueTotal > 0 && redTotal > 0;
      const first = spawned[0];
      const side = wave.faction === 'red' ? '敵' : '我';
      this.eventBus.emit({
        time: this.time,
        type: 'reinforcements',
        faction: wave.faction,
        entityId: first.id,
        severity: 0.8,
        text: `增援抵達：${wave.label ?? `${side}方增援`}（${spawned.length} 支）`,
        focusWeight: 85,
        x: first.transform.x,
        y: first.transform.y,
      });
    }
  }

  /**
   * Convoy autopilot: AI-controlled tagged units head for their side's escort zone.
   * Manual orders and player waypoints always take priority.
   */
  private applyEscortNavigation(intents: Map<FormationEntity, SteeringIntent>): void {
    const escorts = (this.scenario.objectives ?? []).filter((o) => o.kind === 'escort');
    if (escorts.length === 0) return;
    for (const entity of intents.keys()) {
      if (!entity.tag || entity.orders.mode !== 'ai_auto' || entity.orders.waypoints.length > 0) continue;
      const objective = escorts.find(
        (o) =>
          o.faction === entity.faction &&
          (o.unitTag !== undefined ? o.unitTag === entity.tag : entity.tag === 'convoy') &&
          typeof o.x === 'number' && Number.isFinite(o.x) &&
          typeof o.y === 'number' && Number.isFinite(o.y) &&
          typeof o.radius === 'number' && Number.isFinite(o.radius) && o.radius > 0,
      );
      if (!objective) continue;
      intents.set(entity, {
        desiredAngle: headingTo(entity.transform, { x: objective.x as number, y: objective.y as number }),
        desiredThrottle: 1,
      });
    }
  }

  /**
   * Fog of war is a player-side (blue) simplification: the AI stays omniscient and
   * target selection still sees every unit. We only record what blue can currently see.
   */
  private updateVisibility(): void {
    for (const entity of this.entities) {
      if (!entity.alive || entity.faction !== 'red') continue;
      if (this.isEnemySpotted(entity.id)) {
        this.lastKnownEnemies.set(entity.id, { x: entity.transform.x, y: entity.transform.y, time: this.time });
      }
    }
  }

  /** True when the player can see the unit: always for blue, otherwise within a living blue unit's vision. */
  public isEnemySpotted(entityId: string): boolean {
    const entity = this.getEntity(entityId);
    if (!entity) return false;
    if (entity.faction === 'blue') return true;
    if (spatialIndexConfig.enabled && this.entities.length >= spatialIndexConfig.minEntities) {
      // The renderer asks this for every unit several times per frame. Units only move inside
      // step(), so the answer is computed once per step (lazily) and reused until the next one.
      if (!this.spottedCache || this.spottedCacheStep !== this.stepCounter) {
        this.spottedCache = this.computeSpottedSet();
        this.spottedCacheStep = this.stepCounter;
      }
      return this.spottedCache.has(entity);
    }
    return this.entities.some(
      (b) => b.alive && b.faction === 'blue' && dist(b.transform, entity.transform) <= b.visionRange,
    );
  }

  /** Every non-blue unit that some living blue unit can see (same test as the plain scan). */
  private computeSpottedSet(): Set<FormationEntity> {
    const blues = this.entities.filter((b) => b.alive && b.faction === 'blue');
    const out = new Set<FormationEntity>();
    if (blues.length === 0) return out;
    let maxVision = 0;
    for (const b of blues) if (b.visionRange > maxVision) maxVision = b.visionRange;
    const grid = new SpatialGrid(Math.max(1, maxVision), blues.length);
    blues.forEach((b, i) => grid.insert(i, b.transform.x, b.transform.y, b.transform.x, b.transform.y));
    const cand: number[] = [];
    for (const e of this.entities) {
      if (e.faction === 'blue') continue;
      const { x, y } = e.transform;
      grid.query(x - maxVision, y - maxVision, x + maxVision, y + maxVision, cand);
      for (const i of cand) {
        const b = blues[i];
        if (dist(b.transform, e.transform) <= b.visionRange) {
          out.add(e);
          break;
        }
      }
    }
    return out;
  }

  /**
   * Progressive 0..3 reconnaissance intel level for a unit from the player's
   * (blue) perspective (`0=none`, `1=contact`, `2=strength`, `3=full`).
   */
  public getEnemyIntelLevel(entityId: string): IntelLevel {
    const entity = this.getEntity(entityId);
    if (!entity) return 0;
    if (entity.faction === 'blue') return 3;
    let best: IntelLevel = 0;
    for (const b of this.entities) {
      if (!b.alive || b.faction !== 'blue') continue;
      const lvl = resolveIntelLevel(dist(b.transform, entity.transform), b.visionRange);
      if (lvl > best) best = lvl;
      if (best === 3) break;
    }
    return best;
  }

  /** Last position where the player spotted this enemy, or null if never contacted. */
  public getLastKnownEnemy(entityId: string): { x: number; y: number; time: number } | null {
    const known = this.lastKnownEnemies.get(entityId);
    return known ? { ...known } : null;
  }

  /** When a flagship is lost, the next unit in line takes over its route and orders. */
  private updateDivisionLeads(): void {
    const membersByDivision = new Map<string, FormationEntity[]>();
    for (const e of this.entities) {
      if (!e.alive) continue;
      const list = membersByDivision.get(e.divisionId) ?? [];
      list.push(e);
      membersByDivision.set(e.divisionId, list);
    }

    const transferCfg = this.pack.rules.flagshipTransfer;

    for (const [divisionId, members] of membersByDivision) {
      members.sort((a, b) => a.divisionRoleIndex - b.divisionRoleIndex);
      let lead = members[0];
      const previous = this.divisionLeads.get(divisionId);

      if (!previous) {
        this.divisionLeads.set(divisionId, lead);
        continue;
      }
      if (previous.alive && members.includes(previous)) {
        this.divisionLeads.set(divisionId, previous);
        continue;
      }

      // Previous flagship was lost: optionally apply probabilistic flagship transfer rule
      if (transferCfg) {
        const result = resolveFlagshipTransfer(
          members.map((m) => ({
            id: m.id,
            alive: m.alive,
            count: Math.max(1, Math.round(m.stats.integrity)),
            eligible: true,
          })),
          transferCfg,
          this.rng.next(),
        );
        if (result.transferred && result.newFlagshipId) {
          lead = members.find((m) => m.id === result.newFlagshipId) ?? lead;
          if (result.moralePenalty > 0) {
            for (const m of members) {
              m.stats.cohesion = Math.max(0, m.stats.cohesion - result.moralePenalty);
            }
          }
        } else {
          // Flagship transfer failed: command efficiency drops across surviving division members
          for (const m of members) {
            m.stats.commandEfficiency = Math.max(0.5, m.stats.commandEfficiency - 0.25);
          }
          this.divisionLeads.set(divisionId, lead);
          this.eventBus.emit({
            time: this.time,
            type: 'flagship_succession',
            faction: lead.faction,
            entityId: lead.id,
            targetId: previous.id,
            severity: 0.75,
            text: `${lead.faction === 'red' ? '敵 ' : ''}${previous.name} 旗艦移轉失敗，${lead.divisionName} 指揮效率下降！`,
            focusWeight: 65,
            x: lead.transform.x,
            y: lead.transform.y,
          });
          continue;
        }
      }

      this.divisionLeads.set(divisionId, lead);
      if (previous === lead) continue;

      const inherited = previous.orders;
      lead.orders.divisionFormation = inherited.divisionFormation;
      // A unit the player steers individually keeps its own orders
      if (lead.orders.mode !== 'manual') {
        lead.orders.mode = inherited.mode === 'division' ? 'ai_auto' : inherited.mode;
        lead.orders.waypoints = inherited.waypoints.map((wp) => ({ ...wp }));
        lead.orders.speedOrder = inherited.speedOrder;
        lead.orders.targetEntityId ??= inherited.targetEntityId;
      }
      this.eventBus.emit({
        time: this.time,
        type: 'flagship_succession',
        faction: lead.faction,
        entityId: lead.id,
        targetId: previous.id,
        severity: 0.5,
        text: `${lead.faction === 'red' ? '敵 ' : ''}${lead.name} 接替 ${previous.name} 指揮${lead.divisionName}`,
        focusWeight: 40,
        x: lead.transform.x,
        y: lead.transform.y,
      });
    }
  }

  private summarizeSide(faction: FactionId): SideSummary {
    const units = this.entities.filter((e) => e.faction === faction);
    const alive = units.filter((e) => e.alive);
    const full = units.reduce((sum, e) => sum + e.stats.maxIntegrity, 0);
    const left = alive.reduce((sum, e) => sum + e.stats.integrity, 0);
    return { total: units.length, alive: alive.length, strength: left / Math.max(1, full) };
  }

  private checkOutcome(): void {
    // A battle that never had two sides (drills, tests) has nothing to win
    if (!this.contested) return;
    const { blueAlive, redAlive } = this.getCounts();
    let blueReady = 0;
    let redReady = 0;
    for (const e of this.entities) {
      if (!e.alive || e.routing) continue;
      if (e.faction === 'blue') blueReady++;
      else redReady++;
    }
    if (blueAlive === 0 || redAlive === 0 || blueReady === 0 || redReady === 0) {
      const winner = blueReady > 0 ? 'blue' : redReady > 0 ? 'red' : 'draw';
      this.endBattle(winner, 'elimination');
      return;
    }

    const states = evaluateObjectives(this.scenario.objectives, this.entities, this.objectiveHold);
    const blueDone = states.some((s) => s.blue.done);
    const redDone = states.some((s) => s.red.done);
    if (blueDone || redDone) {
      this.endBattle(blueDone && redDone ? 'draw' : blueDone ? 'blue' : 'red', 'objective', states);
      return;
    }

    const blueFailed = states.some((s) => s.blue.failed);
    const redFailed = states.some((s) => s.red.failed);
    if (blueFailed || redFailed) {
      this.endBattle(blueFailed && redFailed ? 'draw' : blueFailed ? 'red' : 'blue', 'objective', states);
      return;
    }

    const limit = this.scenario.timeLimitSec;
    if (limit !== undefined && limit > 0 && this.time >= limit) {
      const blue = this.summarizeSide('blue');
      const red = this.summarizeSide('red');
      const winner = compareRemainingStrength(blue.strength, blue.alive, red.strength, red.alive);
      this.endBattle(winner, 'time_limit', states);
    }
  }

  private endBattle(winner: FactionId | 'draw', reason: BattleOutcome['reason'], objectives?: ObjectiveState[]): void {
    this.phase = 'ended';
    this.outcome = {
      winner,
      time: this.time,
      blue: this.summarizeSide('blue'),
      red: this.summarizeSide('red'),
      reason,
      objectives: objectives ?? evaluateObjectives(this.scenario.objectives, this.entities, this.objectiveHold),
    };
    const last = this.entities.find((e) => e.alive) ?? this.entities[0];
    this.eventBus.emit({
      time: this.time,
      type: 'battle_ended',
      faction: winner === 'draw' ? undefined : winner,
      entityId: last.id,
      severity: 1.0,
      text: winner === 'blue' ? '會戰結束：我方勝利' : winner === 'red' ? '會戰結束：我方敗北' : '會戰結束：兩敗俱傷',
      focusWeight: 100,
      x: last.transform.x,
      y: last.transform.y,
    });
  }

  // --- Player Command API ---

  /**
   * Land morale:
   *   - Entering the wavering band starts a 2s countdown; recovering above cancels it.
   *   - Breaking triggers a temporary rout (if integrity > 18% and rallyCount < 2):
   *     the regiment flees away from enemies and regroups after a commander-scaled
   *     rally timer, suffering commander-scaled troop/cohesion losses.
   *   - Higher commander moraleResilienceMult = faster rally, smaller desertion loss,
   *     and higher rallied cohesion.
   */
  private updateMoraleBreak(dt: number): void {
    const rules = this.pack.rules;
    if (rules.cohesionRole !== 'rout') return;
    for (const unit of this.entities) {
      if (!unit.alive) continue;

      if (unit.routing) {
        // Flee away from nearest enemy while counting down rallyTimer
        let nearestEnemy: FormationEntity | null = null;
        let nearestDist = Infinity;
        for (const other of this.entities) {
          if (!other.alive || other.faction === unit.faction) continue;
          if (nearestDist < Infinity) {
            // Skip clearly farther units before the costly Math.hypot (slack keeps it exact).
            const dx = other.transform.x - unit.transform.x;
            const dy = other.transform.y - unit.transform.y;
            if ((dx * dx + dy * dy) * (1 - 1e-9) > nearestDist * nearestDist) continue;
          }
          const d = dist(unit.transform, other.transform);
          if (d < nearestDist) {
            nearestDist = d;
            nearestEnemy = other;
          }
        }
        const fleeAngle = nearestEnemy
          ? Math.atan2(
              unit.transform.y - nearestEnemy.transform.y,
              unit.transform.x - nearestEnemy.transform.x,
            )
          : unit.faction === 'blue'
            ? Math.PI
            : 0;
        const fleeSpeed = unit.physics.maxSpeed * 0.85;
        unit.transform.angle = fleeAngle;
        unit.transform.vx = Math.cos(fleeAngle) * fleeSpeed;
        unit.transform.vy = Math.sin(fleeAngle) * fleeSpeed;
        unit.transform.x = clamp(unit.transform.x + unit.transform.vx * dt, 60, rules.worldWidth - 60);
        unit.transform.y = clamp(unit.transform.y + unit.transform.vy * dt, 60, rules.worldHeight - 60);

        // Chased units rally much slower
        const rallyRate = nearestDist < 160 ? 0.35 : 1.0;
        unit.rallyTimer = Math.max(0, (unit.rallyTimer ?? 0) - dt * rallyRate);
        if (unit.rallyTimer <= 0) {
          this.rallyRoutedUnit(unit);
        }
        continue;
      }

      const waverLine = Math.max(rules.cohesionRouteThreshold, unit.stats.maxCohesion * MORALE_WAVER_RATIO);
      if (unit.stats.cohesion <= waverLine) {
        if (unit.wavering <= 0) {
          unit.wavering = MORALE_WAVER_SECONDS;
          const prefix = unit.faction === 'red' ? '敵 ' : '';
          this.visuals.emit({
            type: 'text',
            text: '動搖！',
            x: unit.transform.x,
            y: unit.transform.y - 30,
            color: '#fbbf24',
            scale: 1.1,
          });
          this.eventBus.emit({
            time: this.time,
            type: 'unit_wavering',
            faction: unit.faction,
            entityId: unit.id,
            severity: 0.7,
            text: `${prefix}${unit.name} 動搖！${MORALE_WAVER_SECONDS} 秒內未穩住將潰逃`,
            focusWeight: 78,
            x: unit.transform.x,
            y: unit.transform.y,
          });
        } else {
          unit.wavering = Math.max(0, unit.wavering - dt);
          if (unit.wavering <= 0) this.breakUnitMorale(unit);
        }
      } else if (unit.wavering > 0) {
        unit.wavering = 0;
      }
    }
  }

  private breakUnitMorale(unit: FormationEntity): void {
    const rules = this.pack.rules;
    const prefix = unit.faction === 'red' ? '敵 ' : '';
    const rallyCount = unit.rallyCount ?? 0;
    const canRally =
      unit.stats.integrity > unit.stats.maxIntegrity * 0.18 &&
      rallyCount < 2;

    if (canRally) {
      const cmdResilience = clamp(unit.commanders?.mods.moraleResilienceMult ?? 1.0, 0.7, 1.8);
      const rallySec = clamp(16 / cmdResilience, 8, 22);
      unit.routing = true;
      unit.wavering = 0;
      unit.stats.cohesion = 0;
      unit.rallyTimer = rallySec;
      this.visuals.emit({
        type: 'text',
        text: '潰散撤退！',
        x: unit.transform.x,
        y: unit.transform.y - 34,
        color: '#fb923c',
        scale: 1.25,
      });
      this.eventBus.emit({
        time: this.time,
        type: 'unit_routing',
        faction: unit.faction,
        entityId: unit.id,
        severity: 0.85,
        text: `${prefix}${unit.name} 陣線潰散撤退（約 ${Math.round(rallySec)} 秒後嘗試重整）`,
        focusWeight: 88,
        x: unit.transform.x,
        y: unit.transform.y,
      });
      return;
    }

    // Permanent shatter: below 18% strength or already rallied twice
    unit.routing = true;
    unit.alive = false;
    unit.wavering = 0;
    unit.rallyTimer = 0;
    unit.stats.cohesion = 0;
    if (unit.stats.maxTroopCount !== undefined) unit.stats.troopCount = 0;
    this.visuals.emit({
      type: 'text',
      text: rules.labels.destroyed,
      x: unit.transform.x,
      y: unit.transform.y - 36,
      color: '#fb923c',
      scale: 1.35,
    });
    this.eventBus.emit({
      time: this.time,
      type: 'unit_routing',
      faction: unit.faction,
      entityId: unit.id,
      severity: 0.95,
      text: `${prefix}${unit.name} 徹底崩潰、無法重整！`,
      focusWeight: 95,
      x: unit.transform.x,
      y: unit.transform.y,
    });
  }

  private rallyRoutedUnit(unit: FormationEntity): void {
    const prefix = unit.faction === 'red' ? '敵 ' : '';
    const rallyCount = unit.rallyCount ?? 0;
    const cmdResilience = clamp(unit.commanders?.mods.moraleResilienceMult ?? 1.0, 0.7, 1.8);

    // Higher commander command/resilience -> less desertion attrition & higher rallied cohesion
    const desertionFrac = clamp(0.18 / cmdResilience, 0.06, 0.26);
    unit.stats.integrity = Math.max(1, unit.stats.integrity * (1 - desertionFrac));
    if (unit.stats.maxTroopCount !== undefined) {
      unit.stats.troopCount = Math.max(
        1,
        Math.round((unit.stats.integrity / Math.max(1, unit.stats.maxIntegrity)) * unit.stats.maxTroopCount),
      );
    }

    const rallyCohRatio = clamp((0.52 - 0.14 * rallyCount) * cmdResilience, 0.28, 0.72);
    unit.stats.cohesion = unit.stats.maxCohesion * rallyCohRatio;
    unit.routing = false;
    unit.wavering = 0;
    unit.rallyTimer = 0;
    unit.rallyCount = rallyCount + 1;

    const lossPct = Math.round(desertionFrac * 100);
    const cohPct = Math.round(rallyCohRatio * 100);
    this.visuals.emit({
      type: 'text',
      text: '重整歸隊！',
      x: unit.transform.x,
      y: unit.transform.y - 34,
      color: '#fde047',
      scale: 1.25,
    });
    this.eventBus.emit({
      time: this.time,
      type: 'unit_wavering',
      faction: unit.faction,
      entityId: unit.id,
      severity: 0.75,
      text: `${prefix}${unit.name} 重整歸隊！（潰散折損 ${lossPct}% 兵力，組織度恢復至 ${cohPct}%）`,
      focusWeight: 82,
      x: unit.transform.x,
      y: unit.transform.y,
    });
  }

  /** Live progress of the scenario's victory conditions, for the HUD and result screen. */
  public getObjectiveStates(): ObjectiveState[] {
    return evaluateObjectives(this.scenario.objectives, this.entities, this.objectiveHold);
  }

  /** Freeze the battle before the first shot so the player can plan. */
  public beginDeployment(): void {
    if (this.outcome) return;
    this.phase = 'deployment';
    this.paused = true;
    this.accumulator = 0;
  }

  /** Leave the deployment phase and let time run. */
  public startBattle(): void {
    if (this.phase !== 'deployment' || this.outcome) return;
    this.phase = 'battle';
    this.paused = false;
  }

  public getEntity(id: string): FormationEntity | undefined {
    // id -> unit map, rebuilt whenever the roster array changes (spawns replace/extend it).
    if (this.entityMapFor !== this.entities || this.entityMapSize !== this.entities.length) {
      this.entityMap = new Map();
      for (const e of this.entities) if (!this.entityMap.has(e.id)) this.entityMap.set(e.id, e);
      this.entityMapFor = this.entities;
      this.entityMapSize = this.entities.length;
    }
    return this.entityMap.get(id);
  }

  public getDivisionMembers(divisionId: string): FormationEntity[] {
    return this.entities
      .filter((e) => e.divisionId === divisionId && e.alive)
      .sort((a, b) => a.divisionRoleIndex - b.divisionRoleIndex);
  }

  /**
   * Format distance according to domain rules (m / km / 光秒 ls).
   */
  public formatDistance(logicalMeters: number): string {
    const unit = this.pack.rules.distanceUnit;
    if (unit === 'ls') {
      const ls = logicalMeters * (this.pack.rules.distanceScale ?? 1 / 30000);
      return `${ls.toFixed(2)} 光秒`;
    }
    if (unit === 'km') {
      return `${(logicalMeters / 1000).toFixed(1)} 公里`;
    }
    return `${Math.round(logicalMeters)} 公尺`;
  }

  public setWaypointOrder(
    entityId: string,
    point: Vec2,
    applyToDivision = false,
    appendWaypoint = false,
  ): void {
    const ent = this.getEntity(entityId);
    if (!ent || !ent.alive) return;

    if (applyToDivision) {
      const flagship = getDivisionFlagship(ent.divisionId, this.entities) ?? ent;
      const members = this.getDivisionMembers(ent.divisionId);
      const prevFlagRef =
        appendWaypoint && flagship.orders.waypoints.length > 0
          ? flagship.orders.waypoints[flagship.orders.waypoints.length - 1]
          : { x: flagship.transform.x, y: flagship.transform.y };

      flagship.orders.mode = 'manual';
      if (appendWaypoint) {
        flagship.orders.waypoints.push({ x: point.x, y: point.y });
      } else {
        flagship.orders.waypoints = [{ x: point.x, y: point.y }];
      }

      // Synchronize whole-division movement: every member receives an offset waypoint
      // preserving the fleet's current spread so the entire division moves together as one block.
      for (const m of members) {
        if (m.id !== flagship.id) {
          m.orders.mode = 'division';
          const prevMemberRef =
            appendWaypoint && m.orders.waypoints.length > 0
              ? m.orders.waypoints[m.orders.waypoints.length - 1]
              : { x: m.transform.x, y: m.transform.y };
          const dx = prevMemberRef.x - prevFlagRef.x;
          const dy = prevMemberRef.y - prevFlagRef.y;
          const shifted = { x: point.x + dx, y: point.y + dy };
          if (appendWaypoint) {
            m.orders.waypoints.push(shifted);
          } else {
            m.orders.waypoints = [shifted];
          }
        }
      }
      this.eventBus.emit({
        time: this.time,
        type: 'order_issued',
        faction: ent.faction,
        entityId: flagship.id,
        severity: 0.2,
        text: `${ent.divisionName}：${appendWaypoint ? `新增第 ${flagship.orders.waypoints.length} 航路轉折點` : '已指定分隊航路'}`,
        focusWeight: 15,
        x: point.x,
        y: point.y,
      });
      return;
    }

    ent.orders.mode = 'manual';
    if (appendWaypoint) {
      ent.orders.waypoints.push({ x: point.x, y: point.y });
    } else {
      ent.orders.waypoints = [{ x: point.x, y: point.y }];
    }
    this.eventBus.emit({
      time: this.time,
      type: 'order_issued',
      faction: ent.faction,
      entityId: ent.id,
      severity: 0.2,
      text: `${ent.name}：${appendWaypoint ? `新增第 ${ent.orders.waypoints.length} 轉折點` : '已指定航路'}`,
      focusWeight: 15,
      x: point.x,
      y: point.y,
    });
  }

  public clearWaypoints(entityId: string, applyToDivision = false): void {
    const ent = this.getEntity(entityId);
    if (!ent) return;
    const targets = applyToDivision ? this.getDivisionMembers(ent.divisionId) : [ent];
    for (const m of targets) {
      m.orders.waypoints = [];
    }
  }

  public setDivisionFormation(divisionId: string, formation: DivisionFormationId): void {
    const members = this.getDivisionMembers(divisionId);
    if (members.length === 0) return;
    const flagship = members[0];
    for (const m of members) {
      m.orders.divisionFormation = formation;
      if (m.id !== flagship.id) {
        m.orders.mode = 'division';
        m.orders.waypoints = [];
      }
    }
    this.eventBus.emit({
      time: this.time,
      type: 'formation_change',
      faction: flagship.faction,
      entityId: flagship.id,
      severity: 0.3,
      text: `${flagship.divisionName} 切換分隊陣型為「${getDivisionFormationLabel(formation)}」`,
      focusWeight: 28,
      x: flagship.transform.x,
      y: flagship.transform.y,
    });
  }

  public setTargetOrder(entityId: string, targetId: string | null, applyToDivision = false): void {
    const ent = this.getEntity(entityId);
    if (!ent || !ent.alive) return;
    const target = targetId ? this.getEntity(targetId) : null;
    const targets = applyToDivision ? this.getDivisionMembers(ent.divisionId) : [ent];
    for (const m of targets) {
      m.orders.targetEntityId = target ? target.id : null;
    }
    if (target) {
      this.eventBus.emit({
        time: this.time,
        type: 'order_issued',
        faction: ent.faction,
        entityId: ent.id,
        targetId: target.id,
        severity: 0.25,
        text: `${applyToDivision ? ent.divisionName : ent.name}：鎖定目標 ${target.name}`,
        focusWeight: 25,
        x: target.transform.x,
        y: target.transform.y,
      });
    }
  }

  public setModeOrder(entityId: string, mode: OrderMode, applyToDivision = false): void {
    const ent = this.getEntity(entityId);
    if (!ent) return;
    const targets = applyToDivision ? this.getDivisionMembers(ent.divisionId) : [ent];
    for (const m of targets) {
      m.orders.mode = mode;
      if (mode === 'ai_auto') {
        m.orders.waypoints = [];
        m.orders.stanceLocked = false;
      }
    }
  }

  public setSpeedOrder(entityId: string, speedOrder: SpeedOrder, applyToDivision = false): void {
    const ent = this.getEntity(entityId);
    if (!ent) return;
    const targets = applyToDivision ? this.getDivisionMembers(ent.divisionId) : [ent];
    for (const m of targets) {
      m.orders.speedOrder = speedOrder;
    }
  }

  public setHoldFire(entityId: string, holdFire: boolean, applyToDivision = false): void {
    const ent = this.getEntity(entityId);
    if (!ent) return;
    const targets = applyToDivision ? this.getDivisionMembers(ent.divisionId) : [ent];
    for (const m of targets) {
      m.orders.holdFire = holdFire;
    }
  }

  public setStanceOrder(entityId: string, stanceId: string, applyToDivision = false): void {
    const ent = this.getEntity(entityId);
    if (!ent || !ent.alive) return;
    const preset = this.pack.formations[stanceId];
    if (!preset) return;
    const targets = applyToDivision ? this.getDivisionMembers(ent.divisionId) : [ent];
    let changed = false;
    for (const m of targets) {
      m.orders.stanceLocked = true;
      if (startStanceTransition(m, stanceId, this.pack.formations)) {
        changed = true;
      }
    }
    if (changed) {
      this.eventBus.emit({
        time: this.time,
        type: 'formation_change',
        faction: ent.faction,
        entityId: ent.id,
        severity: 0.3,
        text: `${applyToDivision ? ent.divisionName : ent.name} 開始變陣為「${preset.shortLabel}」`,
        focusWeight: 30,
        x: ent.transform.x,
        y: ent.transform.y,
      });
    }
  }

  public getCounts(): { blueAlive: number; redAlive: number; blueTotal: number; redTotal: number } {
    let blueAlive = 0;
    let redAlive = 0;
    let blueTotal = 0;
    let redTotal = 0;
    for (const e of this.entities) {
      if (e.faction === 'blue') {
        blueTotal++;
        if (e.alive) blueAlive++;
      } else {
        redTotal++;
        if (e.alive) redAlive++;
      }
    }
    return { blueAlive, redAlive, blueTotal, redTotal };
  }

  private refreshFactionCommanderMods(faction: FactionId): void {
    const buff = this.activeSkillBuffs[faction];
    for (const ent of this.entities) {
      if (ent.faction !== faction) continue;
      const baseMods = ent.commanders
        ? resolveCommanderModifiers(ent.commanders.fleet, ent.commanders.division)
        : { ...NEUTRAL_COMMANDER_MODS };
      const finalMods = applySkillToModifiers(baseMods, buff?.skill.kind);
      if (ent.commanders) {
        ent.commanders.mods = finalMods;
      } else if (buff) {
        ent.commanders = { mods: finalMods };
      }
    }
  }

  private updateCommanderSkills(dt: number): void {
    for (const [key, cd] of this.skillCooldowns.entries()) {
      const next = cd - dt;
      if (next <= 0) this.skillCooldowns.delete(key);
      else this.skillCooldowns.set(key, next);
    }
    for (const faction of ['blue', 'red'] as const) {
      const buff = this.activeSkillBuffs[faction];
      if (!buff) continue;
      buff.remainingSec -= dt;
      if (buff.remainingSec <= 0) {
        this.activeSkillBuffs[faction] = null;
        this.refreshFactionCommanderMods(faction);
      }
    }
  }

  public getAvailableSkills(faction: FactionId): Array<{
    skill: import('../types').CommanderSkillSpec;
    commanderName: string;
    activeRemaining: number;
    cooldownRemaining: number;
  }> {
    const seen = new Set<string>();
    const list: Array<{
      skill: import('../types').CommanderSkillSpec;
      commanderName: string;
      activeRemaining: number;
      cooldownRemaining: number;
    }> = [];
    const collectFrom = (cmd?: import('../types').CommanderSpec) => {
      if (!cmd) return;
      for (const sk of resolveCommanderSkills(cmd)) {
        if (seen.has(sk.id)) continue;
        seen.add(sk.id);
        const active = this.activeSkillBuffs[faction];
        const activeRemaining = active && active.skill.id === sk.id ? active.remainingSec : 0;
        const cooldownRemaining = this.skillCooldowns.get(`${faction}:${sk.id}`) ?? 0;
        list.push({ skill: sk, commanderName: cmd.name, activeRemaining, cooldownRemaining });
      }
    };
    const fleetCmdId = this.scenario.fleetCommanders?.[faction];
    if (fleetCmdId && this.pack.commanders?.[fleetCmdId]) {
      collectFrom(this.pack.commanders[fleetCmdId]);
    }
    for (const ent of this.entities) {
      if (ent.faction === faction && ent.alive && ent.commanders?.division) {
        collectFrom(ent.commanders.division);
      }
      if (list.length >= 4) break;
    }
    return list;
  }

  public activateCommanderSkill(faction: FactionId, skillId: string): boolean {
    if (this.phase !== 'battle' || this.outcome) return false;
    const avail = this.getAvailableSkills(faction).find((x) => x.skill.id === skillId);
    if (!avail || avail.cooldownRemaining > 0 || avail.activeRemaining > 0) return false;

    const { skill, commanderName } = avail;
    this.activeSkillBuffs[faction] = { skill, commanderName, remainingSec: skill.durationSec };
    this.skillCooldowns.set(`${faction}:${skill.id}`, skill.cooldownSec);
    this.refreshFactionCommanderMods(faction);

    let flagship: FormationEntity | null = null;
    for (const ent of this.entities) {
      if (!ent.alive || ent.faction !== faction) continue;
      if (!flagship) flagship = ent;
      if (skill.kind === 'triple_salvo') {
        for (const w of ent.weapons) w.cooldown = Math.max(0, w.cooldown * 0.45);
      } else if (skill.kind === 'rally_cry') {
        ent.stats.cohesion = clamp(ent.stats.cohesion + 28, 0, ent.stats.maxCohesion);
        ent.wavering = 0;
        ent.routing = false;
      } else if (skill.kind === 'iron_wall') {
        ent.stats.cohesion = clamp(ent.stats.cohesion + 15, 0, ent.stats.maxCohesion);
      }
    }

    if (flagship) {
      this.visuals.emit({
        type: 'text',
        text: `⚡ ${commanderName}：${skill.name}！`,
        x: flagship.transform.x,
        y: flagship.transform.y - 46,
        color: '#fde047',
        scale: 1.32,
      });
      this.eventBus.emit({
        time: this.time,
        type: 'commander_skill',
        faction,
        entityId: flagship.id,
        severity: 0.85,
        text: `【將領技能】${commanderName} 發動「${skill.name}」！${skill.description}`,
        focusWeight: 82,
        x: flagship.transform.x,
        y: flagship.transform.y,
      });
    }
    return true;
  }

  public getRecentEvents(limit = 16): CombatEvent[] {
    return this.eventBus.getRecent(limit);
  }
}
