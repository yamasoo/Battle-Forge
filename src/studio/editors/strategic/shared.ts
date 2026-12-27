/**
 * Small helpers shared by the grand-strategy editor tabs.
 */
import type { StrategicCampaignPack } from '../../../strategy/pack';

export function ownerColor(pack: StrategicCampaignPack, owner: number): string {
  const f = pack.factions.find((x) => x.id === owner);
  return f?.color ?? '#94a3b8';
}

export function ownerName(pack: StrategicCampaignPack, owner: number): string {
  const f = pack.factions.find((x) => x.id === owner);
  return f ? f.name : '中立';
}
