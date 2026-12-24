import type {
  BattleOutcome,
  CombatEvent,
  DataPack,
  DivisionFormationId,
  FactionId,
  FormationEntity,
  OrderMode,
  Projectile,
  ScenarioConfig,
  SideSummary,
  SpeedOrder,
  Vec2,
} from '../types';
import { CombatEventBus, VisualCueBus } from './eventBus';
import { computeSteeringIntent, pickBestTarget } from './ai';
import { resolveUnitState, tryFireWeapons, updateProjectiles, type CombatContext } from './combat';
import { getDivisionFlagship, getDivisionFormationLabel } from './division';
import { clamp, SeededRng } from './math';
import { separateUnits, startStanceTransition, updateEntityPhysics } from './physics';

export type SimSpeed = 1 | 2 | 5 | 15;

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

  public time = 0;
  public paused = false;
  public speed: SimSpeed = 1;
  public seed: number;
  public readonly fixedDt = 1 / 30;

  private accumulator = 0;
  private rng: SeededRng;
  private projSeq = 1;
  private divisionLeads = new Map<string, FormationEntity>();
  private contested = false;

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
    this.divisionLeads.clear();
    this.eventBus.clear();

    const divCounter = new Map<string, number>();

    this.entities = scenario.units.map((u) => {
      const tpl = pack.templates[u.templateId];
      if (!tpl) {
        throw new Error(`Missing unit template: ${u.templateId}`);
      }
      const stanceId = u.stanceId ?? tpl.defaultStance;
      const form = pack.formations[stanceId] ?? Object.values(pack.formations)[0];
      const roleIdx = divCounter.get(u.divisionId) ?? 0;
      divCounter.set(u.divisionId, roleIdx + 1);

      return {
        id: u.id,
        name: u.name,
        classLabel: tpl.classLabel,
        faction: u.faction,
        domain: pack.rules.domain,
        unitClass: tpl.unitClass,
        divisionId: u.divisionId,
        divisionName: u.divisionName,
        divisionRoleIndex: roleIdx,
        alive: true,
        routing: false,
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
          const spec = pack.weapons[w.weaponId];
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
          waypoints: [],
          targetEntityId: null,
          holdFire: false,
          divisionId: u.divisionId,
          divisionFormation: u.divisionFormation ?? 'line_ahead',
        },
      };
    });

    const { blueTotal, redTotal } = this.getCounts();
    this.contested = blueTotal > 0 && redTotal > 0;
  }

  public advanceRealTime(realDtSeconds: number): number {
    if (this.paused || this.outcome) return 0;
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
    if (this.outcome) return;
    this.time += dt;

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
    };

    // Decide, move, then fire, each for everyone at once, so that neither side gains
    // from being listed first in the scenario
    const decisions = this.entities
      .filter((entity) => entity.alive)
      .map((entity) => {
        const target = pickBestTarget(entity, this.entities);
        return { entity, target, intent: computeSteeringIntent(entity, target, this.entities, this.pack) };
      });
    const intents = new Map(decisions.map((d) => [d.entity, d.intent]));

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

    separateUnits(this.entities, this.pack.rules, dt);
    this.updateDivisionLeads();
    this.checkOutcome();
  }

  /** When a flagship is lost, the next unit in line takes over its route and orders. */
  private updateDivisionLeads(): void {
    const leads = new Map<string, FormationEntity>();
    for (const e of this.entities) {
      if (!e.alive) continue;
      const lead = leads.get(e.divisionId);
      if (!lead || e.divisionRoleIndex < lead.divisionRoleIndex) leads.set(e.divisionId, e);
    }

    for (const [divisionId, lead] of leads) {
      const previous = this.divisionLeads.get(divisionId);
      this.divisionLeads.set(divisionId, lead);
      if (!previous || previous === lead) continue;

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
    if (blueAlive > 0 && redAlive > 0) return;

    const winner = blueAlive > 0 ? 'blue' : redAlive > 0 ? 'red' : 'draw';
    this.outcome = {
      winner,
      time: this.time,
      blue: this.summarizeSide('blue'),
      red: this.summarizeSide('red'),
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

  public getEntity(id: string): FormationEntity | undefined {
    return this.entities.find((e) => e.id === id);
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
      // Flagship follows the multi-waypoint path; subordinates keep formation relative to flagship!
      flagship.orders.mode = 'manual';
      if (appendWaypoint) {
        flagship.orders.waypoints.push({ x: point.x, y: point.y });
      } else {
        flagship.orders.waypoints = [{ x: point.x, y: point.y }];
      }
      for (const m of members) {
        if (m.id !== flagship.id) {
          m.orders.mode = 'division';
          m.orders.waypoints = [];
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

  public getRecentEvents(limit = 16): CombatEvent[] {
    return this.eventBus.getRecent(limit);
  }
}
