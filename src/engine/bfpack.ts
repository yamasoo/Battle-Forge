import type { BfPackManifest, DataPack } from '../types';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION, parseDataPack } from './forgeStore';
import { createZip, decodeUtf8, encodeUtf8, readZip, type ZipEntryInput } from './zip';

export interface BfPackBuildResult {
  bytes: Uint8Array;
  manifest: BfPackManifest;
}

export interface BfPackReadResult {
  pack: DataPack | null;
  manifest: BfPackManifest | null;
  assets: Record<string, Uint8Array>;
  errors: string[];
}

export function buildBfPackArchive(
  sourcePack: DataPack,
  assetFiles: Record<string, Uint8Array> = {},
): BfPackBuildResult {
  const pack = cloneDataPack(sourcePack);
  if (!pack.formatVersion) {
    pack.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  }

  const manifest: BfPackManifest = {
    formatVersion: pack.formatVersion,
    title: pack.rules.title,
    domain: pack.rules.domain,
    exportedAt: new Date().toISOString(),
    scenarioCount: pack.scenarios.length,
    campaignCount: pack.campaigns?.length ?? 0,
    assetCount: Object.keys(pack.assets ?? {}).length + Object.keys(assetFiles).length,
    packFile: 'pack.json',
  };

  const entries: ZipEntryInput[] = [
    { name: 'manifest.json', data: encodeUtf8(JSON.stringify(manifest, null, 2)) },
    { name: 'pack.json', data: encodeUtf8(JSON.stringify(pack, null, 2)) },
  ];

  for (const [relPath, data] of Object.entries(assetFiles)) {
    const clean = relPath.replace(/^\/+/, '').replace(/^assets\//, '');
    entries.push({ name: `assets/${clean}`, data });
  }

  return {
    bytes: createZip(entries),
    manifest,
  };
}

export function readBfPackArchive(bytes: Uint8Array): BfPackReadResult {
  let entries;
  try {
    entries = readZip(bytes);
  } catch (err) {
    return {
      pack: null,
      manifest: null,
      assets: {},
      errors: [err instanceof Error ? err.message : String(err)],
    };
  }

  let manifest: BfPackManifest | null = null;
  let packRaw: unknown = null;
  const assets: Record<string, Uint8Array> = {};

  for (const entry of entries) {
    if (entry.name === 'manifest.json') {
      try {
        manifest = JSON.parse(decodeUtf8(entry.data)) as BfPackManifest;
      } catch {
        return { pack: null, manifest: null, assets, errors: ['manifest.json 格式無效'] };
      }
    } else if (entry.name === 'pack.json') {
      try {
        packRaw = JSON.parse(decodeUtf8(entry.data));
      } catch {
        return { pack: null, manifest, assets, errors: ['pack.json 不是有效的 JSON'] };
      }
    } else if (entry.name.startsWith('assets/') && entry.data.length > 0) {
      assets[entry.name.slice('assets/'.length)] = entry.data;
    }
  }

  if (packRaw === null) {
    return { pack: null, manifest, assets, errors: ['.bfpack 內缺少 pack.json'] };
  }

  const { pack, errors } = parseDataPack(packRaw);
  return { pack, manifest, assets, errors };
}

/**
 * Helper to detect whether a byte array starts with PKZIP magic bytes (`PK\x03\x04`).
 */
export function isZipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}
