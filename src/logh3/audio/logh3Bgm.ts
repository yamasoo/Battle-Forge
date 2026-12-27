import { getDataPack } from '../../data';
import { buildBuiltinBgmAssets } from '../../audio/builtinBgm';
import type { DataPack } from '../../types';
import type { Logh3AssetLoader } from '../assets/loader';

export const LOGH3_CUSTOM_BGM_PATHS = {
  menu: '/assets/logh3/audio/bgm_title.mp3',
  deploy: '/assets/logh3/audio/bgm_strategy_empire.mp3',
  battle: '/assets/logh3/audio/bgm_battle_normal.mp3',
  climax: '/assets/logh3/audio/bgm_battle_climax.mp3',
  victory: '/assets/logh3/audio/bgm_victory.mp3',
  defeat: '/assets/logh3/audio/bgm_defeat.mp3',
} as const;

/**
 * LOGH3 battles and campaign map use the bundled「古典交響・星海史詩」MP3s
 * (`public/assets/builtin/bgm/symphonic_space_*.mp3`). These ship with the project and are
 * inlined/copied by every export. (Earlier versions pointed at CC0 files under `assets/bgm/`,
 * a git-ignored local folder, so released games silently fell back to the synthesizer.)
 */
export function createLogh3BgmPack(): DataPack {
  const base = getDataPack('space');
  const { assets, bgm } = buildBuiltinBgmAssets('symphonic_space');
  return {
    ...base,
    assets: { ...(base.assets ?? {}), ...assets },
    presentation: {
      ...(base.presentation ?? {}),
      skin: 'space-opera',
      bgmProfile: 'symphonic_space',
      bgm,
    },
  };
}

/**
 * Probe `/assets/logh3/audio/bgm_*.mp3` and automatically override matching
 * CC0 fallback tracks in `bgmPack` when the user has placed custom BGM files.
 */
export async function applyCustomLogh3BgmOverrides(
  bgmPack: DataPack,
  loader: Logh3AssetLoader,
  faction: 0 | 1 = 0,
): Promise<number> {
  const slots: Array<[keyof typeof LOGH3_CUSTOM_BGM_PATHS, string]> = [
    ['menu', LOGH3_CUSTOM_BGM_PATHS.menu],
    [
      'deploy',
      faction === 0
        ? '/assets/logh3/audio/bgm_strategy_empire.mp3'
        : '/assets/logh3/audio/bgm_strategy_alliance.mp3',
    ],
    ['battle', LOGH3_CUSTOM_BGM_PATHS.battle],
    ['climax', LOGH3_CUSTOM_BGM_PATHS.climax],
    ['victory', LOGH3_CUSTOM_BGM_PATHS.victory],
    ['defeat', LOGH3_CUSTOM_BGM_PATHS.defeat],
  ];

  let overridden = 0;
  await Promise.all(
    slots.map(async ([slot, path]) => {
      const url = await loader.probeAudio(path);
      if (!url) return;
      const assetId = `logh3_custom_${slot}`;
      bgmPack.assets = {
        ...(bgmPack.assets ?? {}),
        [assetId]: { id: assetId, kind: 'bgm', uri: url, mimeType: 'audio/mpeg' },
      };
      bgmPack.presentation = {
        ...(bgmPack.presentation ?? {}),
        bgm: { ...(bgmPack.presentation?.bgm ?? {}), [slot]: assetId },
      };
      overridden += 1;
    }),
  );
  return overridden;
}
