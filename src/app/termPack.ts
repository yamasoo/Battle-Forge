import type { DataPack, DomainId, FactionId, TermPack } from '../types';

export function getActiveTermPack(pack: DataPack): TermPack | null {
  const id = pack.presentation?.termPackId;
  if (!id || !pack.termPacks) return null;
  return pack.termPacks[id] ?? null;
}

export function resolveFactionLabel(pack: DataPack, faction: FactionId): string {
  const tp = getActiveTermPack(pack);
  if (faction === 'blue') return tp?.factions?.blue || '我方';
  return tp?.factions?.red || '敵方';
}

export function resolveDomainLabel(pack: DataPack, domain: DomainId, fallback: string): string {
  const tp = getActiveTermPack(pack);
  return tp?.domains?.[domain] || fallback;
}

export function resolveUnitName(pack: DataPack, templateId: string, fallback: string): string {
  const tp = getActiveTermPack(pack);
  return tp?.units?.[templateId] || fallback;
}

export function resolveUiLabel(pack: DataPack, key: string, fallback: string): string {
  const tp = getActiveTermPack(pack);
  return tp?.ui?.[key] || fallback;
}
