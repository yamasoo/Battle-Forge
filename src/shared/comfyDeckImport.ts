/**
 * Lightweight zero-dependency importer for comfy-deck asset ZIP packs
 * (schema: "comfy-deck.asset.v1", plus legacy sprite_64x96.json fallback).
 * Supports ZIP_STORED (method 0) and ZIP_DEFLATED (method 8 via Web DecompressionStream).
 */
import type { AnimatedSpriteAsset, SpriteDirection, TerrainPbrAsset } from './assets.ts';

export type ImportedComfyAsset =
  | {
      kind: 'character_sprite';
      name: string;
      sprite: AnimatedSpriteAsset;
      sheetUrl?: string;
    }
  | {
      kind: 'portrait_set';
      name: string;
      portraits: Record<string, string>;
      avatarUrl?: string;
    }
  | {
      kind: 'terrain_pbr';
      name: string;
      terrain: TerrainPbrAsset;
    };

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function toDataUri(bytes: Uint8Array, mime = 'image/png'): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const DS = (globalThis as unknown as { DecompressionStream?: new (fmt: string) => TransformStream<Uint8Array, Uint8Array> }).DecompressionStream;
  if (!DS) throw new Error('目前環境不支援解壓縮 DEFLATE ZIP，請使用 comfy-deck 預設匯出的未壓縮 ZIP');
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DS('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Extract files from a ZIP ArrayBuffer into a map of posix path -> Uint8Array. */
export async function unzipEntries(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const dec = new TextDecoder('utf-8');
  // Locate End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('這不是有效的 ZIP 檔案');
  const cdCount = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < cdCount; n++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) throw new Error('ZIP 目錄區段格式錯誤');
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen)).replace(/\\/g, '/');
    ptr += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) out.set(name, slice);
    else if (method === 8) out.set(name, await inflateRaw(slice));
  }
  return out;
}

const DEFAULT_ROWS: SpriteDirection[] = ['front', 'left', 'right', 'back'];

function parseJson<T>(bytes: Uint8Array | undefined): T | null {
  if (!bytes) return null;
  return JSON.parse(new TextDecoder('utf-8').decode(bytes)) as T;
}

/** Parse a comfy-deck exported ZIP into a Battle-Forge ready asset object. */
export async function parseComfyDeckZip(buf: ArrayBuffer, fallbackName = 'hero'): Promise<ImportedComfyAsset> {
  const files = await unzipEntries(buf);
  const manifest = parseJson<{
    schema?: string;
    kind?: string;
    name?: string;
    directions?: SpriteDirection[];
    play_order?: number[];
    frame_ms?: number;
    palette?: string[];
    sheet?: string;
    variants?: Record<string, { cell: [number, number]; foot: number; albedo: string; normal?: string }>;
    portraits?: Record<string, string>;
    avatar?: string;
    albedo?: string;
    normal?: string;
    roughness?: string;
    elevation?: number;
  }>(files.get('manifest.json'));

  if (manifest?.kind === 'character_sprite' && manifest.variants) {
    const v = manifest.variants['64x96'] ?? Object.values(manifest.variants)[0];
    if (!v || !files.has(v.albedo)) throw new Error('manifest.json 缺少對應的精靈圖 PNG');
    const sprite: AnimatedSpriteAsset = {
      name: manifest.name || fallbackName,
      albedoUrl: toDataUri(files.get(v.albedo)!),
      normalUrl: v.normal && files.has(v.normal) ? toDataUri(files.get(v.normal)!) : undefined,
      cell: v.cell,
      rows: manifest.directions?.length === 4 ? manifest.directions : DEFAULT_ROWS,
      playOrder: manifest.play_order?.length ? manifest.play_order : [0, 1, 2, 1],
      frameMs: manifest.frame_ms || 160,
      foot: v.foot || Math.round(v.cell[1] * 0.9375),
      palette: manifest.palette,
    };
    const sheetBytes = manifest.sheet ? files.get(manifest.sheet) : undefined;
    return {
      kind: 'character_sprite',
      name: manifest.name || fallbackName,
      sprite,
      sheetUrl: sheetBytes ? toDataUri(sheetBytes) : undefined,
    };
  }

  if (manifest?.kind === 'portrait_set' && manifest.portraits) {
    const portraits: Record<string, string> = {};
    for (const [mood, fname] of Object.entries(manifest.portraits)) {
      const b = files.get(fname);
      if (b) portraits[mood] = toDataUri(b);
    }
    if (!Object.keys(portraits).length) throw new Error('表情立繪包裡找不到圖片');
    const av = manifest.avatar ? files.get(manifest.avatar) : undefined;
    return { kind: 'portrait_set', name: manifest.name || fallbackName, portraits, avatarUrl: av ? toDataUri(av) : undefined };
  }

  if (manifest?.kind === 'terrain_pbr' && manifest.albedo && files.has(manifest.albedo)) {
    return {
      kind: 'terrain_pbr',
      name: manifest.name || fallbackName,
      terrain: {
        albedoUrl: toDataUri(files.get(manifest.albedo)!),
        normalUrl: manifest.normal && files.has(manifest.normal) ? toDataUri(files.get(manifest.normal)!) : undefined,
        roughnessUrl: manifest.roughness && files.has(manifest.roughness) ? toDataUri(files.get(manifest.roughness)!) : undefined,
        elevation: manifest.elevation,
      },
    };
  }

  // Legacy fallback: comfy-deck v0 sprite ZIP without manifest.json (has sprite_64x96.json + sprite_64x96.png)
  const legacyAtlas = parseJson<{
    image?: string;
    cell?: [number, number];
    rows?: SpriteDirection[];
    play_order?: number[];
    frame_ms?: number;
    foot?: number;
    palette?: string[];
  }>(files.get('sprite_64x96.json') ?? files.get('sprite_32x48.json'));
  if (legacyAtlas?.image && files.has(legacyAtlas.image)) {
    const normalName = legacyAtlas.image.replace(/\.png$/i, '_normal.png');
    return {
      kind: 'character_sprite',
      name: fallbackName,
      sprite: {
        name: fallbackName,
        albedoUrl: toDataUri(files.get(legacyAtlas.image)!),
        normalUrl: files.has(normalName) ? toDataUri(files.get(normalName)!) : undefined,
        cell: legacyAtlas.cell ?? [64, 96],
        rows: legacyAtlas.rows?.length === 4 ? legacyAtlas.rows : DEFAULT_ROWS,
        playOrder: legacyAtlas.play_order?.length ? legacyAtlas.play_order : [0, 1, 2, 1],
        frameMs: legacyAtlas.frame_ms ?? 160,
        foot: legacyAtlas.foot ?? 90,
        palette: legacyAtlas.palette,
      },
    };
  }

  throw new Error('找不到 comfy-deck 的 manifest.json 或 sprite_64x96.json');
}
