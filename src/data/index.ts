import navalRaw from './naval.json';
import landRaw from './land.json';
import spaceRaw from './space.json';
import type { DataPack, DomainId } from '../types';

export const BUILTIN_DATA_PACKS: Record<DomainId, DataPack> = {
  naval: navalRaw as unknown as DataPack,
  land: landRaw as unknown as DataPack,
  space: spaceRaw as unknown as DataPack,
};

export function getDataPack(domain: DomainId): DataPack {
  return BUILTIN_DATA_PACKS[domain];
}
