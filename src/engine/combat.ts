import type {
  DataPack,
  FloatingText,
  FormationEntity,
  ImpactEffect,
  Projectile,
  WeaponMount,
  WeaponSpec,
} from '../types';
import {
  angleDiff,
  clamp,
  dist,
  getHitArc,
  headingTo,
  pointInOrientedBox,
  SeededRng,
} from './math';
import { CombatEventBus } from './eventBus';
import { getActiveFormation, getSubsystemFactor } from './physics';
import { getTerrainModifiersAt } from './terrain';

export interface CombatContext {
  time: number;
  pack: DataPack;
  entities: FormationEntity[];
  projectiles: Projectile[];
  floatingTexts: FloatingText[];
  impacts: ImpactEffect[];
  eventBus: CombatEventBus;
  rng: SeededRng;
  terrain: DataPack['scenarios'][number]['terrain'];
  nextProjectileId: () => number;
  nextEffectId: () => number;
}

function isTargetInMountArc(
  attacker: FormationEntity,
  target: FormationEntity,
  mountArc: WeaponMount['mountArc'],
): boolean {
  if (mountArc === 'all') return true;
  const bearing = headingTo(attacker.transform, target.transform);
  const rel = Math.abs(angleDiff(attacker.transform.angle, bearing));
  if (mountArc === 'front') return rel <= (55 * Math.PI) / 180;
  if (mountArc === 'rear') return rel >= (125 * Math.PI) / 180;
  return rel >= (28 * Math.PI) / 180 && rel <= (152 * Math.PI) / 180;
}

export function spawnFloatingText(
  ctx: CombatContext,
  text: string,
  x: number,
  y: number,
  color: string,
  scale = 1.0,
): void {
  ctx.floatingTexts.push({
    id: ctx.nextEffectId(),
    text,
    x,
    y,
    color,
    age: 0,
    duration: 2.4,
    scale,
  });
  if (ctx.floatingTexts.length > 60) {
    ctx.floatingTexts.shift();
  }
}

export function spawnImpact(
  ctx: CombatContext,
  kind: ImpactEffect['kind'],
  x: number,
  y: number,
  radius: number,
  angle = 0,
  duration = 1.4,
): void {
  ctx.impacts.push({
    id: ctx.nextEffectId(),
    kind,
    x,
    y,
    angle,
    radius,
    age: 0,
    duration,
  });
  if (ctx.impacts.length > 140) {
    ctx.impacts.shift();
  }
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
  const reloadRate = 0.55 + 0.45 * offenseFactor * commandFactor;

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
    const effectiveRange = spec.kind === 'melee' || spec.kind === 'charge'
      ? spec.range
      : spec.range * (1 + terr.rangeBonus);

    mount.turretAngle = headingTo(attacker.transform, target.transform);

    if (spec.kind === 'melee' && d <= effectiveRange) {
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

    const spreadRad = (spec.spreadDeg * Math.PI) / 180;
    const attackMult =
      form.modifiers.rangedAttack *
      offenseFactor *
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
        shockMorale: spec.shockMorale ?? 0,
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
    const arcMult =
      hitArc === 'rear'
        ? ctx.pack.rules.rearDamageMult
        : hitArc === 'flank'
          ? ctx.pack.rules.flankDamageMult
          : 1.0;
    applyHitToEntity(ctx, attacker, defender, {
      damage: spec.damage * meleeMult * arcMult,
      cohesionDamage: spec.cohesionDamage * meleeMult * arcMult,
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
    return;
  }

  const arcMult =
    hitArc === 'rear'
      ? ctx.pack.rules.rearDamageMult
      : hitArc === 'flank'
        ? ctx.pack.rules.flankDamageMult
        : 1.0;

  // Psychological shock morale wave from heavy cavalry collision
  const shockMorale = (spec.shockMorale ?? 22) * momentumBonus * arcMult * (defender.stance.isDisordered ? 1.45 : 1.0) / chargeDefense;
  const dmg = (spec.damage * momentumBonus * arcMult) / chargeDefense;
  const cohDmg = (spec.cohesionDamage * momentumBonus * arcMult) / chargeDefense;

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

export function updateProjectiles(ctx: CombatContext, dt: number): void {
  const { projectiles, entities } = ctx;

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    if (!p.alive) {
      projectiles.splice(i, 1);
      continue;
    }

    const stepDist = p.speed * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.traveled += stepDist;

    let hitEntity: FormationEntity | null = null;
    const hitPad = p.kind === 'torpedo' ? 28 : p.kind === 'volley' ? 14 : 22;

    for (const ent of entities) {
      if (!ent.alive || ent.faction === p.faction) continue;
      const maxDim = Math.max(ent.geometry.currentLength, ent.geometry.currentWidth) * 0.65 + hitPad;
      const dx = p.x - ent.transform.x;
      const dy = p.y - ent.transform.y;
      if (dx * dx + dy * dy > maxDim * maxDim) continue;

      if (
        pointInOrientedBox(
          p.x,
          p.y,
          ent.transform.x,
          ent.transform.y,
          ent.transform.angle,
          ent.geometry.currentLength,
          ent.geometry.currentWidth,
          hitPad,
        )
      ) {
        hitEntity = ent;
        break;
      }
    }

    if (hitEntity) {
      const attacker = entities.find((e) => e.id === p.ownerId) ?? null;
      const hitArc = getHitArc(hitEntity.transform, hitEntity.transform.angle, {
        x: p.startX,
        y: p.startY,
      });
      applyHitToEntity(ctx, attacker, hitEntity, {
        damage: p.damage,
        cohesionDamage: p.cohesionDamage,
        shockMorale: p.shockMorale,
        penetration: p.penetration,
        subsystemChance: p.subsystemChance,
        caliberLabel: p.caliberLabel,
        hitArc,
        kind: p.kind,
      });
      p.alive = false;
      projectiles.splice(i, 1);
      continue;
    }

    if (p.traveled >= p.maxDist) {
      if (p.kind === 'shell') {
        spawnImpact(ctx, 'splash', p.x, p.y, p.splashRadius * 0.65, 0, 1.8);
      } else if (p.kind === 'artillery') {
        spawnImpact(ctx, 'explosion', p.x, p.y, p.splashRadius * 0.6, 0, 1.3);
      }
      p.alive = false;
      projectiles.splice(i, 1);
    }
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
  const effectiveDefense = Math.max(
    1,
    baseArcArmor * formArcMod * disorderedMult + terr.defenseBonus,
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
    spawnImpact(
      ctx,
      defender.domain === 'space' ? 'shield_hit' : 'splash',
      defender.transform.x,
      defender.transform.y,
      36,
      0,
      0.9,
    );
    if (ctx.rng.next() < 0.45) {
      spawnFloatingText(
        ctx,
        rules.labels.ricochet,
        defender.transform.x,
        defender.transform.y - 24,
        '#94a3b8',
        0.92,
      );
    }
    return;
  }

  let arcMult = 1.0;
  if (hit.hitArc === 'flank') arcMult = rules.flankDamageMult;
  else if (hit.hitArc === 'rear') arcMult = rules.rearDamageMult;

  let artVuln = 1.0;
  if (hit.kind === 'artillery' && defForm.modifiers.artilleryVulnerability) {
    artVuln = defForm.modifiers.artilleryVulnerability;
  }

  const finalDamage = hit.damage * arcMult * artVuln;
  const finalCohesion = hit.cohesionDamage * arcMult * artVuln + hit.shockMorale;

  defender.stats.integrity = clamp(defender.stats.integrity - finalDamage, 0, defender.stats.maxIntegrity);
  defender.stats.cohesion = clamp(defender.stats.cohesion - finalCohesion, 0, defender.stats.maxCohesion);

  if (defender.stats.maxTroopCount !== undefined) {
    defender.stats.troopCount = Math.max(
      0,
      Math.round((defender.stats.integrity / defender.stats.maxIntegrity) * defender.stats.maxTroopCount),
    );
  }

  if (defender.domain === 'naval' && ctx.rng.next() < 0.28) {
    defender.onFire = clamp(defender.onFire + 0.35, 0, 1);
  }

  spawnImpact(
    ctx,
    hit.kind === 'torpedo' ? 'catastrophic' : hit.kind === 'melee' ? 'charge_clash' : 'explosion',
    defender.transform.x + ctx.rng.range(-18, 18),
    defender.transform.y + ctx.rng.range(-18, 18),
    hit.kind === 'torpedo' ? 85 : 44,
    0,
    hit.kind === 'torpedo' ? 2.1 : 1.15,
  );

  const isFlankOrRear = hit.hitArc !== 'front' && defender.domain === 'land';
  const floatLabel =
    hit.kind === 'melee'
      ? '白刃肉搏'
      : isFlankOrRear
        ? rules.labels.flankHit
        : hit.kind === 'torpedo'
          ? `${hit.caliberLabel}命中`
          : rules.labels.penetrate;
  const floatColor = hit.kind === 'torpedo' || isFlankOrRear ? '#fbbf24' : '#f87171';
  spawnFloatingText(ctx, floatLabel, defender.transform.x, defender.transform.y - 28, floatColor, hit.kind === 'torpedo' ? 1.25 : 1.0);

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
  } else if (hit.kind === 'torpedo' || finalDamage >= 16) {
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

  if (defender.stats.integrity <= 0) {
    defender.alive = false;
    defender.onFire = 1.0;
    spawnImpact(ctx, 'catastrophic', defender.transform.x, defender.transform.y, 130, 0, 3.0);
    spawnFloatingText(ctx, rules.labels.destroyed, defender.transform.x, defender.transform.y - 38, '#ef4444', 1.45);
    ctx.eventBus.emit({
      time: ctx.time,
      type: 'unit_destroyed',
      faction: defender.faction,
      entityId: defender.id,
      targetId: attacker?.id,
      severity: 1.0,
      text: `${prefix}${defender.name}：${rules.labels.destroyed}！`,
      focusWeight: 100,
      x: defender.transform.x,
      y: defender.transform.y,
    });
  } else if (
    defender.domain === 'land' &&
    !defender.routing &&
    defender.stats.cohesion <= rules.cohesionRouteThreshold
  ) {
    defender.routing = true;
    defender.alive = false;
    spawnFloatingText(ctx, rules.labels.destroyed, defender.transform.x, defender.transform.y - 36, '#fb923c', 1.35);
    ctx.eventBus.emit({
      time: ctx.time,
      type: 'unit_routing',
      faction: defender.faction,
      entityId: defender.id,
      targetId: attacker?.id,
      severity: 0.95,
      text: `${prefix}${defender.name} 士氣崩潰、全團${rules.labels.destroyed}！`,
      focusWeight: 95,
      x: defender.transform.x,
      y: defender.transform.y,
    });
  }
}
