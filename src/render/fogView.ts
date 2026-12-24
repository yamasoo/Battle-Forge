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
