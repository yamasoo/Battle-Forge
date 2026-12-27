import { describe, expect, it } from 'vitest';
import { BgmPlayer, resolveBgmProfile } from '../src/audio/bgm';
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
      comfyUrl: 'http://127.0.0.1:8188',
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

  it('supports per-scenario BGM audio & synthesizer profile overrides with pack-default fallback', () => {
    const pack = cloneDataPack(getDataPack('land'));
    // Built-in historical land presets already assign Eastern vs Napoleonic profiles per scenario
    expect(resolveBgmProfile(pack, 'land_hulao_621')).toBe('eastern_war');
    expect(resolveBgmProfile(pack, 'land_austerlitz_1805')).toBe('napoleonic_fife');

    const defaultRef = bindAsSongToPack(
      pack,
      {
        id: 'default-battle',
        title: '全專案通用開戰曲',
        duration: 120,
        tags: [],
        audioPath: '/api/songs/default-battle/audio',
        proxyAudioUrl: './api/integrations/as-audio?id=default-battle',
      },
      'battle',
    );
    const scRef = bindAsSongToPack(
      pack,
      {
        id: 'hulao-special',
        title: '虎牢關專屬戰鼓曲',
        duration: 135,
        tags: [],
        audioPath: '/api/songs/hulao-special/audio',
        proxyAudioUrl: './api/integrations/as-audio?id=hulao-special',
      },
      'battle',
      'land_hulao_621',
    );

    const player = new BgmPlayer();
    expect(player.resolveUri(pack, 'battle', 'land_hulao_621')).toBe(scRef.uri);
    expect(player.resolveUri(pack, 'battle', 'land_austerlitz_1805')).toBe(defaultRef.uri);
    expect(player.resolveUri(pack, 'battle')).toBe(defaultRef.uri);
  });
});
