import {
  canInspectEnemyDetail,
  INTEL_LABELS,
  type IntelLabel,
  type IntelLevel,
} from '../tactical/intelLevel';
import type { FactionId } from '../types';

export const FOG_CONTACT_LIMIT = 8;

/** Minimal entity shape needed by the fog helpers. */
export interface FogContactEntity {
  id: string;
  name: string;
  faction: FactionId;
  alive: boolean;
}

export interface FogContactViewEntity extends FogContactEntity {
  transform: { x: number; y: number };
}

export interface LastKnownPosition {
  x: number;
  y: number;
  time: number;
}

export interface FogContact {
  id: string;
  name: string;
  x: number;
  y: number;
  ageSec: number;
}

export interface MinimapEnemyBlip {
  id: string;
  x: number;
  y: number;
  kind: 'spotted' | 'lastKnown';
}

export type FogSpotCheck = (id: string) => boolean;
export type FogLastKnownLookup = (id: string) => LastKnownPosition | null;

function finitePosition(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}

/**
 * Ghost contacts: alive red entities that are not currently spotted but have a last-known
 * position handed to us by the simulation. Newest contacts come first, capped at `limit`.
 */
export function collectFogContacts(
  entities: readonly FogContactEntity[],
  isSpotted: FogSpotCheck,
  getLastKnown: FogLastKnownLookup,
  now: number,
  limit: number = FOG_CONTACT_LIMIT,
): FogContact[] {
  const found: Array<FogContact & { order: number }> = [];
  for (const ent of entities) {
    if (!ent.alive || ent.faction === 'blue') continue;
    if (isSpotted(ent.id)) continue;
    const lastKnown = getLastKnown(ent.id);
    if (!lastKnown || !finitePosition(lastKnown.x, lastKnown.y)) continue;
    const ageSec =
      Number.isFinite(now) && Number.isFinite(lastKnown.time)
        ? Math.max(0, now - lastKnown.time)
        : 0;
    found.push({ id: ent.id, name: ent.name, x: lastKnown.x, y: lastKnown.y, ageSec, order: found.length });
  }
  found.sort((a, b) => a.ageSec - b.ageSec || a.order - b.order);
  const cap = Number.isNaN(limit) ? FOG_CONTACT_LIMIT : Math.max(0, Math.floor(limit));
  return found.slice(0, cap).map(({ id, name, x, y, ageSec }) => ({ id, name, x, y, ageSec }));
}

export function fogContactLabel(name: string, ageSec: number): string {
  const wholeSeconds = Number.isFinite(ageSec) ? Math.max(0, Math.round(ageSec)) : 0;
  return `敵 ${name}｜最後接觸 ${wholeSeconds}s前`;
}

export interface ProgressiveIntelContact {
  id: string;
  name: string;
  x: number;
  y: number;
  intelLevel: IntelLevel;
  intelLabel: IntelLabel;
  canInspectDetail: boolean;
  isLive: boolean;
  ageSec: number;
}

export type FogIntelLevelLookup = (id: string) => IntelLevel;

/**
 * Collect progressive 0..3 reconnaissance intel for alive enemy entities:
 *   - level 1..3: live contact with progressive detail (1=contact, 2=strength, 3=full)
 *   - level 0 + lastKnown: ghost contact from previous detection
 *   - level 0 + never seen: omitted
 */
export function collectProgressiveIntel(
  entities: readonly FogContactViewEntity[],
  getIntelLevel: FogIntelLevelLookup,
  getLastKnown: FogLastKnownLookup,
  now: number,
): ProgressiveIntelContact[] {
  const result: ProgressiveIntelContact[] = [];
  for (const ent of entities) {
    if (!ent.alive || ent.faction === 'blue') continue;
    const level = getIntelLevel(ent.id);
    if (level >= 1) {
      if (!finitePosition(ent.transform.x, ent.transform.y)) continue;
      result.push({
        id: ent.id,
        name: ent.name,
        x: ent.transform.x,
        y: ent.transform.y,
        intelLevel: level,
        intelLabel: INTEL_LABELS[level],
        canInspectDetail: canInspectEnemyDetail(level),
        isLive: true,
        ageSec: 0,
      });
      continue;
    }
    const lastKnown = getLastKnown(ent.id);
    if (!lastKnown || !finitePosition(lastKnown.x, lastKnown.y)) continue;
    const ageSec =
      Number.isFinite(now) && Number.isFinite(lastKnown.time)
        ? Math.max(0, now - lastKnown.time)
        : 0;
    result.push({
      id: ent.id,
      name: ent.name,
      x: lastKnown.x,
      y: lastKnown.y,
      intelLevel: 0,
      intelLabel: INTEL_LABELS[0],
      canInspectDetail: false,
      isLive: false,
      ageSec,
    });
  }
  return result;
}

export function progressiveIntelLabel(name: string, level: IntelLevel, ageSec = 0): string {
  if (level >= 3) return `敵 ${name}｜完全情報`;
  if (level === 2) return `敵 ${name}｜兵力確認`;
  if (level === 1) return `敵艦影接觸`;
  return fogContactLabel(name, ageSec);
}

/**
 * Red blips for the minimap: spotted enemies at their live position, unseen ones at their
 * last-known position, never-contacted enemies omitted. Blue units are handled separately.
 */
export function collectMinimapEnemyBlips(
  entities: readonly FogContactViewEntity[],
  isSpotted: FogSpotCheck,
  getLastKnown: FogLastKnownLookup,
): MinimapEnemyBlip[] {
  const blips: MinimapEnemyBlip[] = [];
  for (const ent of entities) {
    if (!ent.alive || ent.faction === 'blue') continue;
    if (isSpotted(ent.id)) {
      if (finitePosition(ent.transform.x, ent.transform.y)) {
        blips.push({ id: ent.id, x: ent.transform.x, y: ent.transform.y, kind: 'spotted' });
      }
      continue;
    }
    const lastKnown = getLastKnown(ent.id);
    if (!lastKnown || !finitePosition(lastKnown.x, lastKnown.y)) continue;
    blips.push({ id: ent.id, x: lastKnown.x, y: lastKnown.y, kind: 'lastKnown' });
  }
  return blips;
}
