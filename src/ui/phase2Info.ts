import type { DomainRules } from '../types';

export interface StatusRules {
  labels: Pick<
    DomainRules['labels'],
    'statusHealthy' | 'statusLight' | 'statusModerate' | 'statusHeavy' | 'statusDestroyed'
  >;
}

export interface StatusEntity {
  alive: boolean;
  routing: boolean;
  wavering?: number;
  inMelee?: boolean;
  stats: { integrity: number; maxIntegrity: number };
}

export interface UnitStatus {
  text: string;
  className: string;
}

export type CohesionTone = 'ok' | 'warn' | 'err';

export interface CohesionBar {
  pct: number;
  tickPct: number;
  tone: CohesionTone;
}

const STATUS_BADGE = 'bf-status-badge';

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** Badge text/style for the selected unit. Routing and the wavering countdown outrank hull damage. */
export function resolveUnitStatus(ent: StatusEntity, rules: StatusRules): UnitStatus {
  if (!ent.alive || ent.routing) {
    return { text: rules.labels.statusDestroyed, className: `${STATUS_BADGE} err` };
  }
  if (ent.wavering !== undefined && ent.wavering > 0) {
    return {
      text: `動搖 ${ent.wavering.toFixed(1)}s`,
      className: `${STATUS_BADGE} ${ent.wavering <= 1 ? 'err' : 'warn'}`,
    };
  }
  const hpRatio = ent.stats.integrity / Math.max(1, ent.stats.maxIntegrity);
  let text = rules.labels.statusHealthy;
  let className = STATUS_BADGE;
  if (hpRatio < 0.3) {
    text = rules.labels.statusHeavy;
    className = `${STATUS_BADGE} err`;
  } else if (hpRatio < 0.6) {
    text = rules.labels.statusModerate;
    className = `${STATUS_BADGE} warn`;
  } else if (hpRatio < 0.88) {
    text = rules.labels.statusLight;
    className = `${STATUS_BADGE} warn`;
  }
  if (ent.inMelee) text = '肉搏接戰';
  return { text, className };
}

/** Cohesion bar fill percentage, route-threshold tick position and colour tone. */
export function cohesionBar(cohesion: number, maxCohesion: number, threshold: number): CohesionBar {
  const max = Math.max(1, maxCohesion);
  const pct = clampPct((cohesion / max) * 100);
  const tickPct = clampPct((threshold / max) * 100);
  const tone: CohesionTone = pct > 60 ? 'ok' : pct > 35 ? 'warn' : 'err';
  return { pct, tickPct, tone };
}

/** Land headcount shown in the HUD; a routed or dead unit never reports surviving troops. */
export function displayedTroopCount(ent: {
  alive: boolean;
  routing: boolean;
  stats: { troopCount?: number };
}): number | undefined {
  if (ent.stats.troopCount === undefined) return undefined;
  return ent.alive && !ent.routing ? ent.stats.troopCount : 0;
}
