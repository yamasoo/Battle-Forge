import { type Hex, hexDistance, hexKey, parseHexKey } from '@battle-forge/hexgrid';
import type { TurnEngine } from '@battle-forge/turnkit';
import { gateDamage, tacticDamage, tacticSuccess } from './combat.ts';
import {
  type FieldContext,
  attackTargets,
  forecast,
  gateTargets,
  isActive,
  moveOptions,
  tacticOptions,
  unitAt,
  unitTypeOf,
} from './field.ts';
import type { FieldExtra, FieldState, FieldUnit } from './types.ts';

export interface AiChoice {
  to: string;
  action: { action: string; target?: string; data?: unknown } | null;
  score: number;
}

/** Candidate destinations allowed by the unit's behaviour. */
function allowedDestinations(ctx: FieldContext, s: FieldState, u: FieldUnit): Hex[] {
  if (u.behaviour === 'hold') return [parseHexKey(u.pos)];
  const all = moveOptions(ctx, s, u).destinations;
  if (u.behaviour === 'guard' && u.guardPos) {
    const g = parseHexKey(u.guardPos);
    const near = all.filter((h) => hexDistance(h, g) <= 2);
    return near.length ? near : [parseHexKey(u.pos)];
  }
  return all;
}

/**
 * Score every (destination, action) pair and return the best. Deterministic:
 * ties are broken by destination key and action order, never by chance.
 */
export function chooseAction(ctx: FieldContext, s: FieldState, u: FieldUnit): AiChoice {
  const foes = s.units.filter((o) => isActive(o) && o.side !== u.side);
  const isAttacker = u.side === s.extra.attacker;
  const castle = s.extra.castleKey ? parseHexKey(s.extra.castleKey) : null;
  const closedGates = Object.entries(s.extra.gates)
    .filter(([, hp]) => hp > 0)
    .map(([k]) => parseHexKey(k));
  let best: AiChoice | null = null;

  const consider = (c: AiChoice) => {
    if (!best || c.score > best.score + 1e-9 || (Math.abs(c.score - best.score) <= 1e-9 && c.to < best.to)) best = c;
  };

  for (const dest of allowedDestinations(ctx, s, u)) {
    const to = hexKey(dest);
    const terrain = ctx.grid.terrainAt(dest);
    // Position value: cover, and for the attacker, getting closer to the castle / gates / enemies.
    let position = (terrain?.defenseBonus ?? 0) * 150;
    if (s.extra.fires[to]) position -= 400;
    const nearestFoe = foes.length ? Math.min(...foes.map((f) => hexDistance(dest, parseHexKey(f.pos)))) : 0;
    if (isAttacker && castle) {
      const goal = closedGates.length ? Math.min(...closedGates.map((g) => hexDistance(dest, g))) : hexDistance(dest, castle);
      position -= goal * 25;
    } else if (u.behaviour === 'aggressive') {
      position -= nearestFoe * 12;
    }
    if (isAttacker && castle && to === s.extra.castleKey) position += 5000;

    consider({ to, action: null, score: position });

    if (u.morale >= ctx.cfg.moraleFloor) {
      for (const t of attackTargets(ctx, s, u, to)) {
        const f = forecast(ctx, s, u, t, to);
        const dealt = (f.hit / 100) * f.damage * (1 + (f.crit / 100) * (ctx.cfg.critMultiplier - 1));
        let score = position + dealt;
        if (f.damage >= t.troops) score += t.commander ? 3000 : 600;
        if (t.commander) score += 80;
        if (f.counter) score -= (f.counter.hit / 100) * f.counter.damage * 0.7;
        consider({ to, action: { action: 'attack', target: t.id }, score });
      }
      for (const opt of tacticOptions(ctx, s, u, to)) {
        for (const target of opt.targets) {
          const victim = unitAt(s, target);
          const t = opt.tactic;
          let value = 0;
          if (t.kind === 'fire') {
            const hit = victim && victim.side !== u.side ? victim : null;
            if (!hit) continue; // only burn an occupied hex
            value = (tacticSuccess(t, u, hit) / 100) * tacticDamage(t, u, undefined, ctx.cfg) * 2.2;
          } else if (t.kind === 'damage' && victim) {
            value = (tacticSuccess(t, u, victim) / 100) * tacticDamage(t, u, ctx.grid.terrainAt(parseHexKey(target)), ctx.cfg);
          } else if (t.kind === 'confuse' && victim) {
            value = (tacticSuccess(t, u, victim) / 100) * Math.min(250, victim.troops / 6) * t.power;
          } else if (t.kind === 'heal' && (victim || target === to)) {
            const who = target === to ? u : victim!;
            const missing = who.maxTroops - who.troops;
            if (missing < who.maxTroops * 0.3) continue;
            value = (tacticSuccess(t, u, null) / 100) * Math.min(missing, t.power * (u.stats.int / 70)) * 1.2;
          } else if (t.kind === 'morale' && (victim || target === to)) {
            const who = target === to ? u : victim!;
            if (who.morale >= 50) continue;
            value = (tacticSuccess(t, u, null) / 100) * (60 - who.morale) * 6;
          }
          if (value > 0) consider({ to, action: { action: 'tactic', target, data: { tactic: t.id } }, score: position + value - t.cost });
        }
      }
    }
    if (isAttacker) {
      for (const g of gateTargets(ctx, s, u, to)) {
        const value = gateDamage(u, unitTypeOf(ctx, u), ctx.cfg) * 0.5 + 150;
        consider({ to, action: { action: 'gate', target: g }, score: position + value });
      }
    }
  }
  return best ?? { to: u.pos, action: null, score: 0 };
}

/**
 * Run the active side's whole phase with the AI, then end the phase.
 * Order: units that can strike from where they stand first, then the rest by id.
 */
export function runAiPhase(ctx: FieldContext, engine: TurnEngine<FieldUnit, FieldExtra>): void {
  const order = engine
    .readyUnits()
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const unit of order) {
    if (engine.state.outcome) return;
    const u = engine.unit(unit.id);
    if (!u || !isActive(u) || u.acted) continue;
    const choice = chooseAction(ctx, engine.state, u);
    if (choice.to !== u.pos) {
      const r = engine.dispatch({ kind: 'move', unitId: u.id, to: choice.to });
      if (!r.ok) {
        engine.dispatch({ kind: 'wait', unitId: u.id });
        continue;
      }
    }
    if (engine.state.outcome) return;
    const done =
      choice.action && engine.dispatch({ kind: 'act', unitId: u.id, action: choice.action.action, target: choice.action.target, data: choice.action.data }).ok;
    if (!done && !engine.unit(u.id)!.acted && !engine.state.outcome) engine.dispatch({ kind: 'wait', unitId: u.id });
  }
  if (!engine.state.outcome) engine.dispatch({ kind: 'endPhase' });
}
