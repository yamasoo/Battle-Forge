import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { cloneDataPack, parseDataPack } from '../src/engine/forgeStore';
import {
  bindAsSongToPack,
  registerNsBookTermPack,
  registerVnAssetRef,
} from '../src/studio/integrations';
import { DEFAULT_SERVICE_ENDPOINTS, parseStudioHash } from '../src/studio/services';

describe('Stage D: TX Suite Cross-Service Integrations', () => {
  it('aligns default service endpoints with t2x-suite contract', () => {
    expect(DEFAULT_SERVICE_ENDPOINTS).toEqual({
      portalUrl: 'http://127.0.0.1:8700',
      nsUrl: 'http://127.0.0.1:8765',
      vnUrl: 'http://127.0.0.1:7866',
      asUrl: 'http://127.0.0.1:8030',
      csUrl: 'http://127.0.0.1:8020',
    });
    expect(parseStudioHash('#/catalog')).toBe('catalog');
  });

  it('binds Audio Studio song into pack.assets and pack.presentation.bgm and passes DataPack validation', () => {
    const pack = cloneDataPack(getDataPack('naval'));
    const ref = bindAsSongToPack(
      pack,
      {
        id: 'ost-01',
        title: '鐵甲交鋒進行曲',
        duration: 142,
        tags: ['orchestral', 'battle'],
        audioPath: '/api/songs/ost-01/audio',
        proxyAudioUrl: './api/integrations/as-audio?base=http%3A%2F%2F127.0.0.1%3A8030&path=%2Fapi%2Fsongs%2Fost-01%2Faudio',
      },
      'battle',
    );

    expect(ref.source).toBe('as');
    expect(pack.presentation?.bgm?.battle).toBe(ref.id);
    expect(pack.assets?.[ref.id]?.label).toBe('鐵甲交鋒進行曲');
    const validated = parseDataPack(pack);
    expect(validated.errors).toEqual([]);
    expect(validated.pack).not.toBeNull();
  });

  it('registers NS TermPack and VN asset reference cleanly into DataPack', () => {
    const pack = cloneDataPack(getDataPack('space'));
    const tpId = registerNsBookTermPack(pack, 'star_chronicle', '星海編年史');
    const vnRef = registerVnAssetRef(pack, 'star_vn_01', '星海視覺小說');

    expect(pack.presentation?.termPackId).toBe(tpId);
    expect(pack.termPacks?.[tpId]?.name).toContain('星海編年史');
    expect(pack.assets?.[vnRef.id]?.source).toBe('vn');

    const validated = parseDataPack(pack);
    expect(validated.errors).toEqual([]);
  });
});
