import type { DomainId, TerrainPatch } from '../types';
import type { StrategicDoctrine } from './doctrine';
import type { ThresholdRateRow } from './economy';
import type { StrategicGraph } from './graph';
import { validateStrategicScenarioSpec, type StrategicScenarioSpec } from './scenario';

/**
 * Domain-agnostic Universal Grand-Strategy Campaign Pack Schema (pure JSON).
 *
 * Supports N factions (e.g. 2-faction LOGH, 3+ faction Romance of the Three Kingdoms),
 * custom commander stat dictionaries, regions + fortified sites, diminishing growth
 * curves, AI strategic doctrines, per-region tactical maps, and dual-axis tactical
 * engine dispatch (`realtime` vs. `turn_based_fleet`).
 */

export type TacticalMode = 'realtime' | 'turn_based_fleet';

export interface StrategicFactionSpec {
  /** Faction index (0..N-1). */
  id: number;
  name: string;
  shortName?: string;
  color: string;
  capitalRegionId?: number;
  paletteId?: 'empire' | 'alliance' | string;
  playable?: boolean;
}

export interface StrategicCommanderSpec {
  id: number;
  /** Faction index (0..N-1). */
  faction: number;
  name: string;
  bio?: string;
  /** Genre-specific title or flagship name (LOGH: flagship, Three Kingdoms: courtesy name/rank). */
  flagshipOrTitle?: string;
  /** Optional asset id referencing the pack's asset manifest. */
  portraitAssetId?: string;
  alive: boolean;
  regionId: number;
  /** Cross-genre attribute dictionary (e.g. LOGH 10 stats or Three Kingdoms 5 stats). */
  stats: Record<string, number>;
}

export interface RegionSpec {
  index: number;
  name: string;
  /** Current owner (faction index 0..N-1 or `neutralOwnerId`). */
  owner: number;
  economy: number;
  growthPerMille: number;
  taxPerMille: number;
  unrest: number;
  defence: number;
  morale: number;
  /** Standby unit/ship stocks indexed by faction: `garrisonByFaction[factionId][unitKind]`. */
  garrisonByFaction?: number[][];
}

export interface SiteSpec {
  id: number;
  regionId: number;
  name: string;
  owner: number;
  /** True for fortresses / mountain passes (enables defensive fire & garrison recovery). */
  isFortress: boolean;
  defence: number;
  maxDefence: number;
  economy: number;
  growthRate: number;
  recoveryRate: number;
  x: number;
  y: number;
  /** Optional site-specific stockpiles (e.g. `{ missiles: 20000, fighters: 20000 }` or `{ grain: 5000 }`). */
  resources?: Record<string, number>;
}

export interface RegionTacticalMapSpec {
  regionId: number;
  cols: number;
  rows: number;
  /** Compact [tileId, count, ...] run-length pairs for grid-based tactical maps. */
  rle?: number[];
  /** Rally / spawn coordinates [x, y]. */
  rallyPoints?: [number, number][];
  /** Semantic terrain tags for procedural map generation (e.g. ['corridor', 'nebula']). */
  terrainTags?: string[];
  /** Optional Battle-Forge realtime terrain patches for this region's battlefield. */
  terrainPatches?: TerrainPatch[];
}

export interface StrategicAssetEntry {
  id: string;
  kind: 'portrait' | 'unit' | 'strategy_map' | 'material' | 'audio' | 'original_data';
  path: string;
  sha256?: string;
  /** True for local-only copyrighted or derived assets that must never enter public bundles. */
  localOnly: boolean;
}

export interface StrategicCampaignPack {
  schemaVersion: 1;
  id: string;
  title: string;
  domain: DomainId;
  /** Which tactical engine runs encounters in this strategic campaign. */
  tacticalMode: TacticalMode;
  factions: StrategicFactionSpec[];
  /** Owner id representing neutral/unclaimed territory (typically `factions.length`). */
  neutralOwnerId: number;
  graph: StrategicGraph;
  regions: RegionSpec[];
  sites: SiteSpec[];
  commanders: StrategicCommanderSpec[];
  scenarios: StrategicScenarioSpec[];
  growthTable: ThresholdRateRow[];
  doctrines: StrategicDoctrine[];
  tacticalMaps?: RegionTacticalMapSpec[];
  assets?: StrategicAssetEntry[];
}

/** Validate a StrategicCampaignPack and return human-readable issues (empty = valid). */
export function validateStrategicCampaignPack(pack: StrategicCampaignPack): string[] {
  const errors: string[] = [];
  if (pack.schemaVersion !== 1) errors.push(`Unsupported schemaVersion: ${String(pack.schemaVersion)}`);
  if (!pack.id.trim()) errors.push('Pack id is required');
  if (!pack.title.trim()) errors.push('Pack title is required');
  if (!Array.isArray(pack.factions) || pack.factions.length < 2) {
    errors.push('At least 2 factions are required');
  }
  const nodeCount = pack.graph?.nodes?.length ?? 0;
  if (nodeCount === 0) errors.push('Strategic graph must contain at least 1 node');
  if (pack.regions.length !== nodeCount) {
    errors.push(`Region count (${pack.regions.length}) must match graph node count (${nodeCount})`);
  }

  const factionIds = new Set(pack.factions.map((f) => f.id));
  const validOwner = (owner: number) => owner === pack.neutralOwnerId || factionIds.has(owner);

  for (const reg of pack.regions) {
    if (!validOwner(reg.owner)) {
      errors.push(`Region ${reg.index} (${reg.name}) has unknown owner ${reg.owner}`);
    }
  }
  for (const site of pack.sites) {
    if (site.regionId < 0 || site.regionId >= nodeCount) {
      errors.push(`Site ${site.id} (${site.name}) references invalid regionId ${site.regionId}`);
    }
  }
  for (const cmd of pack.commanders) {
    if (!factionIds.has(cmd.faction)) {
      errors.push(`Commander ${cmd.id} (${cmd.name}) has unknown faction ${cmd.faction}`);
    }
  }
  for (const scen of pack.scenarios) {
    const scenErrs = validateStrategicScenarioSpec(scen, nodeCount, pack.factions.length);
    for (const err of scenErrs) {
      errors.push(`Scenario ${scen.id}: ${err}`);
    }
  }
  return errors;
}

/** Distribution safety gate: public exports must never include `localOnly` assets. */
export function findStrategicExportViolations(pack: Pick<StrategicCampaignPack, 'assets'>): string[] {
  const bad: string[] = [];
  for (const asset of pack.assets ?? []) {
    if (asset.localOnly) {
      bad.push(`localOnly asset "${asset.id}" (${asset.path}) cannot be included in public exports`);
    }
  }
  return bad;
}
