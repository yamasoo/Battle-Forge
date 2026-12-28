import { describe, expect, it } from 'vitest';
import { DEFAULT_BGM, assetUrl, bgmFor, portraitUrl, resolveAssetValues, withExportAssets } from '../src/shared/assets.ts';

describe('shared assets', () => {
  it('resolves built-in ids and passes URLs through', () => {
    expect(assetUrl('portrait_tk_05')).toBe('./assets/builtin/portraits/tk_05.png');
    expect(assetUrl('sprite_land_cavalry')).toBe('./assets/builtin/sprites/land_cavalry.png');
    expect(assetUrl('https://x/y.png')).toBe('https://x/y.png');
    expect(assetUrl('data:image/png;base64,AA')).toBe('data:image/png;base64,AA');
    expect(assetUrl('unknown')).toBeNull();
    expect(assetUrl(undefined)).toBeNull();
  });

  it('gives famous officers their built-in portrait unless they have their own', () => {
    expect(portraitUrl({ name: '劉備' })).toBe('./assets/builtin/portraits/tk_05.png');
    expect(portraitUrl({ name: '劉備', portraitAssetId: './assets/mine.png' })).toBe('./assets/mine.png');
    expect(portraitUrl({ name: '路人' })).toBeNull();
  });

  it('picks scene music: own choice, none, or the default set', () => {
    expect(bgmFor(undefined, 'battle')).toBe(DEFAULT_BGM.battle);
    expect(bgmFor({ battle: 'none' }, 'battle')).toBeNull();
    expect(bgmFor({ battle: './x.mp3' }, 'battle')).toBe('./x.mp3');
  });

  it('export fills portraits and music as files to embed', () => {
    const a = withExportAssets({ liu: { name: '劉備' }, x: { name: '路人' } }, { defeat: 'none' }, ['battle', 'defeat']);
    expect(a.officers.liu.portraitAssetId).toBe('./assets/builtin/portraits/tk_05.png');
    expect(a.officers.x.portraitAssetId).toBeUndefined();
    expect(a.bgm).toEqual({ battle: DEFAULT_BGM.battle, defeat: 'none' });
    expect(resolveAssetValues({ a: ['portrait_tk_01', 'plain text'], b: { s: 'sprite_land_infantry' } })).toEqual({
      a: ['./assets/builtin/portraits/tk_01.png', 'plain text'],
      b: { s: './assets/builtin/sprites/land_infantry.png' },
    });
  });
});
