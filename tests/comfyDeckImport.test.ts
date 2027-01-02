import { describe, expect, it } from 'vitest';
import { animatedSpriteFor, portraitUrl, setActiveAssetOverrides } from '../src/shared/assets.ts';
import { parseComfyDeckZip, unzipEntries } from '../src/shared/comfyDeckImport.ts';

/** Build a minimal uncompressed ZIP (ZIP_STORED, method 0) matching Python zipfile.ZIP_STORED. */
function makeStoredZip(entries: Record<string, Uint8Array>): ArrayBuffer {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const [name, data] of Object.entries(entries)) {
    const nameBytes = enc.encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    localParts.push(local);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += local.length;
  }

  const cdSize = cdParts.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, cdParts.length, true);
  ev.setUint16(10, cdParts.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = new Uint8Array(offset + cdSize + 22);
  let pos = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    total.set(p, pos);
    pos += p.length;
  }
  return total.buffer;
}

describe('comfy-deck asset ZIP import & overrides', () => {
  it('parses comfy-deck.asset.v1 character_sprite ZIP with normal map', async () => {
    const enc = new TextEncoder();
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const manifest = {
      schema: 'comfy-deck.asset.v1',
      kind: 'character_sprite',
      name: 'knight',
      directions: ['front', 'left', 'right', 'back'],
      play_order: [0, 1, 2, 1],
      frame_ms: 160,
      variants: {
        '64x96': { cell: [64, 96], foot: 90, albedo: 'sprite_64x96.png', normal: 'sprite_64x96_normal.png' },
      },
    };
    const zip = makeStoredZip({
      'manifest.json': enc.encode(JSON.stringify(manifest)),
      'sprite_64x96.png': fakePng,
      'sprite_64x96_normal.png': fakePng,
    });

    const entries = await unzipEntries(zip);
    expect(entries.size).toBe(3);

    const parsed = await parseComfyDeckZip(zip);
    expect(parsed.kind).toBe('character_sprite');
    if (parsed.kind === 'character_sprite') {
      expect(parsed.name).toBe('knight');
      expect(parsed.sprite.cell).toEqual([64, 96]);
      expect(parsed.sprite.albedoUrl.startsWith('data:image/png;base64,')).toBe(true);
      expect(parsed.sprite.normalUrl?.startsWith('data:image/png;base64,')).toBe(true);

      setActiveAssetOverrides({
        animatedSprites: { liubei: parsed.sprite },
        portraits: { liubei: { neutral: 'data:image/png;base64,AA==', angry: 'data:image/png;base64,BB==' } },
      });
      expect(animatedSpriteFor('liubei', 'lord')).toBe(parsed.sprite);
      expect(animatedSpriteFor('unknown', 'lord')).toBeNull();
      expect(portraitUrl({ id: 'liubei', name: '劉備' }, 'angry')).toBe('data:image/png;base64,BB==');
      expect(portraitUrl({ id: 'liubei', name: '劉備' })).toBe('data:image/png;base64,AA==');
      setActiveAssetOverrides(null);
    }
  });
});
