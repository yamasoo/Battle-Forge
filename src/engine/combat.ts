import type {
  DataPack,
  FormationEntity,
  ImpactKind,
  Projectile,
  WeaponSpec,
} from '../types';
import {
  clamp,
  dist,
  distToOrientedBox,
  getHitArc,
  headingTo,
  SeededRng,
  segmentOrientedBoxEntry,
} from './math';
import type { CombatEventBus, VisualCueBus } from './eventBus';
import { getActiveFormation, getCohesionFactor, getSubsystemFactor } from './physics';
import { getTerrainModifiersAt } from './terrain';
import { effectiveWeaponRange, isTargetInMountArc } from './weapons';

export interface CombatContext {
  time: number;
  pack: DataPack;
  entities: FormationEntity[];
  projectiles: Projectile[];
  visuals: VisualCueBus;
  eventBus: CombatEventBus;
  rng: SeededRng;
  terrain: DataPack['scenarios'][number]['terrain'];
  nextProjectileId: () => number;
  /** Optional id → entity index for the current step; avoids a list scan per projectile hit. */
  entityById?: Map<string, FormationEntity>;
}

function findOwner(ctx: CombatContext, ownerId: string): FormationEntity | null {
  return (ctx.entityById ? ctx.entityById.get(ownerId) : ctx.entities.find((e) => e.id === ownerId)) ?? null;
}

/** `chance` thins out frequent labels on the display side, without touching the battle RNG. */
export function spawnFloatingText(
  ctx: CombatContext,
  text: string,
  x: number,
  y: number,
  color: string,
  scale = 1.0,
  chance?: number,
): void {
  ctx.visuals.emit({ type: 'text', text, x, y, color, scale, chance });
}

export function spawnImpact(
  ctx: CombatContext,
  kind: ImpactKind,
  x: number,
  y: number,
  radius: number,
  angle = 0,
  duration = 1.4,
  jitter?: number,
): void {
  ctx.visuals.emit({ type: 'impact', kind, x, y, radius, angle, duration, jitter });
}

export function tryFireWeapons(
  ctx: CombatContext,
  attacker: FormationEntity,
  target: FormationEntity | null,
  dt: number,
): void {
  if (!attacker.alive || attacker.routing) return;

  const form = getActiveFormation(attacker, ctx.pack.formations);
  const { modifiers: terr } = getTerrainModifiersAt(
    ctx.pack.rules,
    ctx.terrain,
    attacker.transform.x,
    attacker.transform.y,
  );
  const offenseFactor = getSubsystemFactor(attacker, 'firepower');
  const commandFactor = getSubsystemFactor(attacker, 'commandEfficiency');
  const reloadRate =
    (0.55 + 0.45 * offenseFactor * commandFactor) * getCohesionFactor(attacker, ctx.pack.rules);

  attacker.inMelee = false;

  for (const mount of attacker.weapons) {
    if (mount.cooldown > 0) {
      mount.cooldown = Math.max(0, mount.cooldown - dt * reloadRate);
    }
    if (!target || !target.alive || attacker.orders.holdFire) continue;

    const spec = ctx.pack.weapons[mount.weaponId];
    if (!spec) continue;
    if (mount.ammo === 0) continue;

    const d = dist(attacker.transform, target.transform);
    const effectiveRange = effectiveWeaponRange(spec, terr.rangeBonus);

    mount.turretAngle = headingTo(attacker.transform, target.transform);

    const overlapRadius = (attacker.geometry.currentLength + target.geometry.currentLength) * 0.65;
    const isOverlapping = Boolean(ctx.pack.rules.overlapBrawlEnabled) && d <= overlapRadius;

    if ((spec.kind === 'melee' && d <= effectiveRange) || isOverlapping) {
      attacker.inMelee = true;
    }

    if (mount.cooldown > 0) continue;
    if (d > effectiveRange || d < spec.minRange) continue;
    if (!isTargetInMountArc(attacker, target, mount.mountArc)) continue;

    // Close-quarters melee or cavalry shock charge
    if (spec.projectileSpeed <= 0 || spec.kind === 'charge' || spec.kind === 'melee') {
      resolveChargeOrMelee(ctx, attacker, target, spec);
      mount.cooldown = spec.reloadTime;
      continue;
    }

    // Ranged salvo with lead prediction
    const flightTime = d / Math.max(1, spec.projectileSpeed);
    const leadX = target.transform.x + target.transform.vx * flightTime * 0.72;
    const leadY = target.transform.y + target.transform.vy * flightTime * 0.72;
    const aimAngle = Math.atan2(leadY - attacker.transform.y, leadX - attacker.transform.x);

    const cmdAttack = attacker.commanders?.mods.attackMult ?? 1.0;
    const falloffK = ctx.pack.rules.exponentialHitFalloff ?? 0;
    const rangeRatio = clamp(d / Math.max(1, effectiveRange), 0, 1);
    // Exponential hit-rate falloff: high accuracy up close, steep drop near max range
    const expHitMult = falloffK > 0 ? Math.exp(-falloffK * rangeRatio) : 1.0;
    // Overlapping brawl prevents heavy main batteries from concentrating fire
    const brawlPenalty =
      isOverlapping && (spec.kind === 'shell' || spec.kind === 'plasma' || spec.kind === 'artillery')
        ? 0.28
        : 1.0;

    const spreadRad = (spec.spreadDeg * Math.PI) / 180 * (falloffK > 0 ? 0.75 + rangeRatio * 1.15 : 1.0);
    const attackMult =
      form.modifiers.rangedAttack *
      offenseFactor *
      cmdAttack *
      expHitMult *
      brawlPenalty *
      (attacker.stance.isDisordered ? ctx.pack.rules.disorderedAttackMult : 1.0);

    const salvo = Math.max(1, spec.salvoCount);
    for (let i = 0; i < salvo; i++) {
      let offsetAngle: number;
      if (spec.kind === 'torpedo') {
        const frac = salvo === 1 ? 0 : i / (salvo - 1) - 0.5;
        offsetAngle = frac * spreadRad * 1.6;
      } else {
        offsetAngle = (ctx.rng.next() - 0.5) * spreadRad * (attacker.stance.isDisordered ? 1.8 : 1.0);
      }

      const fireAngle = aimAngle + offsetAngle;
      const distJitter = spec.kind === 'torpedo' ? 1.0 : ctx.rng.range(0.95, 1.05);
      const travelDist = Math.min(effectiveRange * 1.06, d * distJitter);
      const tx = attacker.transform.x + Math.cos(fireAngle) * travelDist;
      const ty = attacker.transform.y + Math.sin(fireAngle) * travelDist;

      const hullOffset = ((i / Math.max(1, salvo - 1)) - 0.5) * attacker.geometry.currentLength * 0.55;
      const sx = attacker.transform.x + Math.cos(attacker.transform.angle) * hullOffset;
      const sy = attacker.transform.y + Math.sin(attacker.transform.angle) * hullOffset;

      ctx.projectiles.push({
        id: ctx.nextProjectileId(),
        ownerId: attacker.id,
        faction: attacker.faction,
        weaponId: spec.id,
        kind: spec.kind,
        x: sx,
        y: sy,
        startX: sx,
        startY: sy,
        targetX: tx,
        targetY: ty,
        vx: Math.cos(fireAngle) * spec.projectileSpeed,
        vy: Math.sin(fireAngle) * spec.projectileSpeed,
        speed: spec.projectileSpeed,
        maxDist: spec.kind === 'torpedo' ? effectiveRange : travelDist,
        traveled: 0,
        damage: spec.damage * attackMult,
        cohesionDamage: spec.cohesionDamage * attackMult,
        shockMorale: (spec.shockMorale ?? 0) * expHitMult * brawlPenalty,
        penetration: spec.penetration,
        splashRadius: spec.splashRadius,
        subsystemChance: spec.subsystemChance,
        caliberLabel: spec.caliberLabel,
        alive: true,
      });
    }

    if (mount.ammo > 0) {
      mount.ammo = Math.max(0, mount.ammo - salvo);
    }
    mount.cooldown = spec.reloadTime * ctx.rng.range(0.92, 1.08);

    if (spec.kind === 'volley' || spec.kind === 'artillery') {
      spawnImpact(ctx, 'volley_smoke', attacker.transform.x, attacker.transform.y, attacker.geometry.currentWidth * 0.45, aimAngle, 2.2);
    } else if (spec.kind === 'shell' || spec.kind === 'plasma') {
      spawnImpact(ctx, 'muzzle', attacker.transform.x, attacker.transform.y, 28, aimAngle, 0.45);
    } else if (spec.kind === 'torpedo') {
      const prefix = attacker.faction === 'red' ? '敵 ' : '';
      ctx.eventBus.emit({
        time: ctx.time,
        type: 'torpedo_launch',
        faction: attacker.faction,
        entityId: attacker.id,
        targetId: target.id,
        severity: 0.45,
        text: `${prefix}${attacker.name} 發射 ${salvo} 枚${spec.caliberLabel}`,
        focusWeight: 48,
        x: attacker.transform.x,
        y: attacker.transform.y,
      });
    }
  }
}

function resolveChargeOrMelee(
  ctx: CombatContext,
  attacker: FormationEntity,
  defender: FormationEntity,
  spec: WeaponSpec,
): void {
  const formAtt = getActiveFormation(attacker, ctx.pack.formations);
  const formDef = getActiveFormation(defender, ctx.pack.formations);
  const hitArc = getHitArc(defender.transform, defender.transform.angle, attacker.transform);
  const chargeDefense = formDef.modifiers.chargeDefense ?? 1.0;

  spawnImpact(ctx, 'charge_clash', defender.transform.x, defender.transform.y, 48, attacker.transform.angle, 1.0);

  if (spec.kind === 'melee') {
    const meleeMult = formAtt.modifiers.meleeAttack ?? 1.0;
    // The flank / rear multiplier is applied once, in applyHitToEntity
    applyHitToEntity(ctx, attacker, defender, {
      damage: spec.damage * meleeMult,
      cohesionDamage: spec.cohesionDamage * meleeMult,
      shockMorale: spec.shockMorale ?? 0,
      penetration: spec.penetration,
      subsystemChance: spec.subsystemChance,
      caliberLabel: spec.caliberLabel,
      hitArc,
      kind: 'melee',
    });
    if (ctx.rng.next() < 0.35) {
      ctx.eventBus.emit({
        time: ctx.time,
        type: 'melee_clash',
        faction: attacker.faction,
        entityId: attacker.id,
        targetId: defender.id,
        severity: 0.55,
        text: `${attacker.name} 與 ${defender.name} 展開近距白刃肉搏`,
        focusWeight: 64,
        x: defender.transform.x,
        y: defender.transform.y,
      });
    }
    return;
  }

  // Cavalry Shock Charge!
  const speedRatio = clamp(Math.hypot(attacker.transform.vx, attacker.transform.vy) / Math.max(1, attacker.physics.maxSpeed), 0.25, 1.2);
  const momentumBonus = 0.6 + Math.max(attacker.chargeMomentum, speedRatio * 0.7) * (formAtt.modifiers.chargeImpact ?? 1.35);

  if (chargeDefense >= 1.8 && hitArc === 'front') {
    // Cavalry charge blunted by Infantry Square
    attacker.stats.cohesion = clamp(attacker.stats.cohesion - 24, 0, attacker.stats.maxCohesion);
    attacker.stats.integrity = clamp(attacker.stats.integrity - 12, 0, attacker.stats.maxIntegrity);
    attacker.chargeMomentum = 0;

    spawnFloatingText(ctx, '衝鋒受阻', attacker.transform.x, attacker.transform.y - 30, '#f59e0b', 1.15);
    ctx.eventBus.emit({
      time: ctx.time,
      type: 'charge_impact',
      faction: defender.faction,
      entityId: defender.id,
      targetId: attacker.id,
      severity: 0.76,
      text: `${defender.name} 以方陣刺刀牆擋下 ${attacker.name} 衝鋒！`,
      focusWeight: 84,
      x: defender.transform.x,
      y: defender.transform.y,
    });
    resolveUnitState(ctx, attacker, defender);
    return;
  }

  // Shock is the one part applyHitToEntity does not scale by arc, so it is scaled here
  const arcMult =
    hitArc === 'rear'
      ? ctx.pack.rules.rearDamageMult
      : hitArc === 'flank'
        ? ctx.pack.rules.flankDamageMult
        : 1.0;

  // Psychological shock morale wave from heavy cavalry collision
  const shockMorale = (spec.shockMorale ?? 22) * momentumBonus * arcMult * (defender.stance.isDisordered ? 1.45 : 1.0) / chargeDefense;
  const dmg = (spec.damage * momentumBonus) / chargeDefense;
  const cohDmg = (spec.cohesionDamage * momentumBonus) / chargeDefense;

  if (shockMorale >= 14) {
    spawnFloatingText(ctx, '騎兵震撼！', defender.transform.x, defender.transform.y - 44, '#fb923c', 1.25);
    ctx.eventBus.emit({
      time: ctx.time,
      type: 'charge_impact',
      faction: attacker.faction,
      entityId: attacker.id,
      targetId: defender.id,
      severity: 0.85,
      text: `${attacker.name} 高速衝撞 ${defender.name}，造成強烈士氣震撼（-${Math.round(shockMorale)} 士氣）！`,
      focusWeight: 90,
      x: defender.transform.x,
      y: defender.transform.y,
    });
  }

  applyHitToEntity(ctx, attacker, defender, {
    damage: dmg,
    cohesionDamage: cohDmg,
    shockMorale,
    penetration: spec.penetration * momentumBonus,
    subsystemChance: spec.subsystemChance,
    caliberLabel: spec.caliberLabel,
    hitArc,
    kind: spec.kind,
  });
  attacker.chargeMomentum = 0;
}

const BLAST_KINDS: ReadonlySet<WeaponSpec['kind']> = new Set(['shell', 'artillery', 'torpedo', 'plasma']);

function hitPadding(kind: WeaponSpec['kind']): number {
  return kind === 'torpedo' ? 28 : kind === 'volley' ? 14 : 22;
}

export function updateProjectiles(ctx: CombatContext, dt: number): void {
  const { projectiles, entities } = ctx;

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    const stepTime = Math.min(dt, Math.max(0, p.maxDist - p.traveled) / Math.max(1e-6, p.speed));
    const nextX = p.x + p.vx * stepTime;
    const nextY = p.y + p.vy * stepTime;

    // Test the whole path covered this step so fast rounds cannot skip over thin units
    let hitEntity: FormationEntity | null = null;
    let hitAt = Infinity;
    for (const ent of entities) {
      if (!ent.alive || ent.faction === p.faction) continue;
      const entry = segmentOrientedBoxEntry(
        p.x,
        p.y,
        nextX,
        nextY,
        ent.transform.x,
        ent.transform.y,
        ent.transform.angle,
        ent.geometry.currentLength,
        ent.geometry.currentWidth,
        hitPadding(p.kind),
      );
      if (entry !== null && entry < hitAt) {
        hitAt = entry;
        hitEntity = ent;
      }
    }

    const travel = hitEntity ? hitAt : 1;
    p.x += (nextX - p.x) * travel;
    p.y += (nextY - p.y) * travel;
    p.traveled += p.speed * stepTime * travel;

    if (hitEntity) {
      const attacker = findOwner(ctx, p.ownerId);
      applyHitToEntity(ctx, attacker, hitEntity, {
        damage: p.damage,
        cohesionDamage: p.cohesionDamage,
        shockMorale: p.shockMorale,
        penetration: p.penetration,
        subsystemChance: p.subsystemChance,
        caliberLabel: p.caliberLabel,
        hitArc: getHitArc(hitEntity.transform, hitEntity.transform.angle, { x: p.startX, y: p.startY }),
        kind: p.kind,
      });
      applyBlast(ctx, p, hitEntity);
      p.alive = false;
      projectiles.splice(i, 1);
    } else if (p.traveled >= p.maxDist - 1e-6) {
      if (p.kind === 'shell') {
        spawnImpact(ctx, 'splash', p.x, p.y, p.splashRadius * 0.65, 0, 1.8);
      } else if (p.kind === 'artillery') {
        spawnImpact(ctx, 'explosion', p.x, p.y, p.splashRadius * 0.6, 0, 1.3);
      }
      // A torpedo that runs out of fuel sinks instead of exploding
      if (p.kind !== 'torpedo') applyBlast(ctx, p, null);
      p.alive = false;
      projectiles.splice(i, 1);
    }
  }
}

/** Blast damage to enemies near the point of impact, fading to nothing at `splashRadius`. */
function applyBlast(ctx: CombatContext, p: Projectile, directHit: FormationEntity | null): void {
  if (!BLAST_KINDS.has(p.kind) || p.splashRadius <= 0) return;
  const attacker = findOwner(ctx, p.ownerId);
  for (const ent of ctx.entities) {
    if (!ent.alive || ent === directHit || ent.faction === p.faction) continue;
    const { x, y, angle } = ent.transform;
    const d = distToOrientedBox(p.x, p.y, x, y, angle, ent.geometry.currentLength, ent.geometry.currentWidth);
    if (d >= p.splashRadius) continue;
    const mult = ctx.pack.rules.splashDamageMult * (1 - d / p.splashRadius);
    applyHitToEntity(ctx, attacker, ent, {
      damage: p.damage * mult,
      cohesionDamage: p.cohesionDamage * mult,
      shockMorale: p.shockMorale * mult,
      penetration: p.penetration,
      subsystemChance: p.subsystemChance * mult,
      caliberLabel: p.caliberLabel,
      hitArc: getHitArc(ent.transform, angle, p),
      kind: p.kind,
      isBlast: true,
    });
  }
}

export function applyHitToEntity(
  ctx: CombatContext,
  attacker: FormationEntity | null,
  defender: FormationEntity,
  hit: {
    damage: number;
    cohesionDamage: number;
    shockMorale: number;
    penetration: number;
    subsystemChance: number;
    caliberLabel: string;
    hitArc: 'front' | 'flank' | 'rear';
    kind: WeaponSpec['kind'];
    isBlast?: boolean;
  },
): void {
  const rules = ctx.pack.rules;
  const defForm = getActiveFormation(defender, ctx.pack.formations);
  const { modifiers: terr } = getTerrainModifiersAt(
    rules,
    ctx.terrain,
    defender.transform.x,
    defender.transform.y,
  );

  const baseArcArmor = defender.stats.defenseArcs[hit.hitArc];
  const formArcMod = defForm.modifiers.defenseArc[hit.hitArc] ?? 1.0;
  const disorderedMult = defender.stance.isDisordered ? rules.disorderedDefenseMult : 1.0;
  const cmdDef = defender.commanders?.mods.defenseMult ?? 1.0;
  const effectiveDefense = Math.max(
    1,
    baseArcArmor * formArcMod * disorderedMult * cmdDef + terr.defenseBonus,
  );

  const penRoll = hit.penetration * ctx.rng.range(0.84, 1.18);
  const penetrated = hit.kind === 'melee' || hit.kind === 'charge' || penRoll >= effectiveDefense;

  const prefix = defender.faction === 'red' ? '敵 ' : '';

  if (!penetrated) {
    defender.stats.cohesion = clamp(
      defender.stats.cohesion - hit.cohesionDamage * 0.25,
      0,
      defender.stats.maxCohesion,
    );
    if (hit.isBlast) {
      resolveUnitState(ctx, defender, attacker);
      return;
    }
    spawnImpact(
      ctx,
      defender.domain === 'space' ? 'shield_hit' : 'splash',
      defender.transform.x,
      defender.transform.y,
      36,
      0,
      0.9,
    );
    spawnFloatingText(
      ctx,
      rules.labels.ricochet,
      defender.transform.x,
      defender.transform.y - 24,
      '#94a3b8',
      0.92,
      0.45,
    );
    resolveUnitState(ctx, defender, attacker);
    return;
  }

  let arcMult = 1.0;
  if (hit.hitArc === 'flank') arcMult = rules.flankDamageMult;
  else if (hit.hitArc === 'rear') arcMult = rules.rearDamageMult;

  let artVuln = 1.0;
  if (hit.kind === 'artillery' && defForm.modifiers.artilleryVulnerability) {
    artVuln = defForm.modifiers.artilleryVulnerability;
  }

  // A shield soaks up most of the damage until it is drained
  const shielded = rules.cohesionRole === 'shield' && defender.stats.cohesion > 0;
  const cmdMelee = hit.kind === 'melee' && attacker?.commanders ? attacker.commanders.mods.meleeMult : 1.0;
  const cmdResilience = defender.commanders?.mods.moraleResilienceMult ?? 1.0;
  // Extra morale shock on flank/rear hits applies to rout-based (land / space-opera) formations only,
  // scaled per projectile so multi-salvo volleys feel painful without instant 1-volley routs.
  const arcShock = rules.cohesionRole === 'rout' ? (hit.hitArc === 'rear' ? 1.5 : hit.hitArc === 'flank' ? 0.5 : 0) : 0;
  const finalDamage = (hit.damage * cmdMelee * arcMult * artVuln * (shielded ? 1 - rules.shieldAbsorb : 1)) / Math.max(0.75, Math.sqrt(cmdDef));
  const finalCohesion = (hit.cohesionDamage * cmdMelee * arcMult * artVuln + hit.shockMorale + arcShock) / cmdResilience;

  defender.stats.integrity = clamp(defender.stats.integrity - finalDamage, 0, defender.stats.maxIntegrity);
  defender.stats.cohesion = clamp(defender.stats.cohesion - finalCohesion, 0, defender.stats.maxCohesion);
  const prevHitTime = defender.lastHitArc?.time ?? -99;
  if (!hit.isBlast) {
    defender.lastHitArc = { arc: hit.hitArc, time: ctx.time };
  }

  if (!hit.isBlast && defender.domain === 'naval' && ctx.rng.next() < 0.28) {
    defender.onFire = clamp(defender.onFire + 0.35, 0, 1);
  }

  if (!hit.isBlast) {
    spawnImpact(
      ctx,
      shielded ? 'shield_hit' : hit.kind === 'torpedo' ? 'catastrophic' : hit.kind === 'melee' ? 'charge_clash' : 'explosion',
      defender.transform.x,
      defender.transform.y,
      hit.kind === 'torpedo' ? 85 : hit.hitArc === 'rear' ? 56 : 44,
      0,
      hit.kind === 'torpedo' ? 2.1 : 1.15,
      18,
    );
  }

  const isFlankOrRear = hit.hitArc !== 'front';
  const arcSuffix = hit.hitArc === 'rear' ? '·背後奇襲！' : hit.hitArc === 'flank' ? '·側翼重創！' : '';
  const isSpaceOpera = ctx.pack.presentation?.skin === 'space-opera';
  const floatLabel =
    hit.kind === 'melee'
      ? (isSpaceOpera ? `近戰／艦載機${arcSuffix}` : `白刃肉搏${arcSuffix}`)
      : hit.hitArc === 'rear'
        ? `⚡ 背後奇襲！`
        : hit.hitArc === 'flank'
          ? `⚠ ${rules.labels.flankHit}！`
          : hit.kind === 'torpedo'
            ? `${hit.caliberLabel}命中`
            : shielded
              ? '護盾吸收'
              : `${rules.labels.penetrate}`;
  const floatColor =
    hit.hitArc === 'rear'
      ? '#fde047'
      : hit.hitArc === 'flank' || hit.kind === 'torpedo'
        ? '#fb923c'
        : shielded
          ? '#7dd3fc'
          : '#f87171';
  const floatScale = hit.hitArc === 'rear' ? 1.28 : hit.hitArc === 'flank' ? 1.15 : hit.kind === 'torpedo' ? 1.25 : 1.0;
  if (!hit.isBlast) spawnFloatingText(ctx, floatLabel, defender.transform.x, defender.transform.y - 28, floatColor, floatScale);
  // Deterministic throttle (no rng consumption) so seeded determinism & fairness stay exact
  if (!hit.isBlast && isFlankOrRear && ctx.time - prevHitTime > 4.0) {
    ctx.eventBus.emit({
      time: ctx.time,
      type: 'flank_hit',
      faction: attacker?.faction,
      entityId: defender.id,
      targetId: attacker?.id,
      severity: hit.hitArc === 'rear' ? 0.85 : 0.6,
      text: `${prefix}${defender.name} 遭受${hit.hitArc === 'rear' ? '背後奇襲' : '側翼重創'}！`,
      focusWeight: hit.hitArc === 'rear' ? 76 : 58,
      x: defender.transform.x,
      y: defender.transform.y,
    });
  }

  if (defender.subsystems.length > 0 && ctx.rng.next() < hit.subsystemChance) {
    const sub = defender.subsystems[Math.floor(ctx.rng.next() * defender.subsystems.length)];
    const subDmg = finalDamage * ctx.rng.range(0.9, 1.5);
    const prevHp = sub.hp;
    sub.hp = clamp(sub.hp - subDmg, 0, sub.maxHp);
    const pct = Math.round((sub.hp / Math.max(1, sub.maxHp)) * 100);

    if (sub.hp <= 0 && prevHp > 0) {
      sub.status = 'destroyed';
      ctx.eventBus.emit({
        time: ctx.time,
        type: 'subsystem_destroyed',
        faction: defender.faction,
        entityId: defender.id,
        targetId: attacker?.id,
        subsystem: sub.id,
        severity: 0.85,
        text: `${prefix}${defender.name} ${sub.label}喪失機能！`,
        focusWeight: 86,
        x: defender.transform.x,
        y: defender.transform.y,
      });
    } else if (sub.hp < sub.maxHp * 0.85) {
      sub.status = 'damaged';
      const detail =
        sub.id === 'propulsion'
          ? `${prefix}${defender.name} ${sub.label}受損、出力 ${pct}%`
          : sub.id === 'command'
            ? `${prefix}${defender.name} ${sub.label}中彈、指揮混亂`
            : `${prefix}${defender.name} 遭${hit.caliberLabel}命中${sub.label}`;
      ctx.eventBus.emit({
        time: ctx.time,
        type: 'subsystem_damaged',
        faction: defender.faction,
        entityId: defender.id,
        targetId: attacker?.id,
        subsystem: sub.id,
        severity: 0.65,
        text: detail,
        focusWeight: hit.kind === 'torpedo' ? 88 : 68,
        x: defender.transform.x,
        y: defender.transform.y,
      });
    }
  } else if (!hit.isBlast && (hit.kind === 'torpedo' || finalDamage >= 16)) {
    ctx.eventBus.emit({
      time: ctx.time,
      type: 'hit_penetrate',
      faction: defender.faction,
      entityId: defender.id,
      targetId: attacker?.id,
      severity: 0.6,
      text: `${prefix}${defender.name} 遭${hit.caliberLabel}${rules.labels.penetrate}（${hit.hitArc === 'rear' ? '後方' : hit.hitArc === 'flank' ? '側面' : '正面'}）`,
      focusWeight: hit.kind === 'torpedo' ? 90 : 62,
      x: defender.transform.x,
      y: defender.transform.y,
    });
  }

  resolveUnitState(ctx, defender, attacker);
}

/**
 * Take a unit out of the battle once its integrity or (where cohesion means morale)
 * its cohesion is spent. Every source of damage has to go through here.
 */
export function resolveUnitState(
  ctx: CombatContext,
  unit: FormationEntity,
  attacker: FormationEntity | null,
): void {
  if (!unit.alive) return;
  const rules = ctx.pack.rules;
  const { stats } = unit;
  const prefix = unit.faction === 'red' ? '敵 ' : '';
  const { x, y } = unit.transform;

  if (stats.maxTroopCount !== undefined) {
    stats.troopCount = Math.round((stats.integrity / Math.max(1, stats.maxIntegrity)) * stats.maxTroopCount);
  }

  if (stats.integrity <= 0) {
    unit.alive = false;
    unit.onFire = 1.0;
    spawnImpact(ctx, 'catastrophic', x, y, 130, 0, 3.0);
    spawnFloatingText(ctx, rules.labels.destroyed, x, y - 38, '#ef4444', 1.45);
    ctx.eventBus.emit({
      time: ctx.time,
      type: 'unit_destroyed',
      faction: unit.faction,
      entityId: unit.id,
      targetId: attacker?.id,
      severity: 1.0,
      text: `${prefix}${unit.name}：${rules.labels.destroyed}！`,
      focusWeight: 100,
      x,
      y,
    });
  }
}
