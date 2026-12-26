import { getDataPack } from '../../data';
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
 * Already-downloaded CC0 1.0 BGM tracks from Battle-Forge's `assets/bgm/` library,
 * mapped to LOGH3 strategic & tactical audio contexts.
 *
 * `BgmPlayer` automatically plays these URIs via HTMLAudioElement and seamlessly
 * falls back to the built-in `symphonic_space` WebAudio synthesizer if a file is
 * unavailable in an offline single-file build.
 */
export const LOGH3_CC0_BGM_TRACKS = {
  menu: {
    id: 'logh3_cc0_menu',
    title: 'Dark Intro (CC0)',
    uri: encodeURI('/assets/bgm/space_scifi/dark-intro - Dark Intro_0.ogg'),
  },
  deploy: {
    id: 'logh3_cc0_deploy',
    title: 'Covert Operations (CC0)',
    uri: encodeURI('/assets/bgm/strategy_deploy/covert-operations - covert_operations.mp3'),
  },
  battle: {
    id: 'logh3_cc0_battle',
    title: 'Battle Theme 0 (CC0)',
    uri: encodeURI('/assets/bgm/naval_march/battle-theme-0 - Battle.mp3'),
  },
  climax: {
    id: 'logh3_cc0_climax',
    title: 'Doom in the Morning (CC0)',
    uri: encodeURI('/assets/bgm/naval_march/doom-in-the-morning - MorningAttack.mp3'),
  },
  victory: {
    id: 'logh3_cc0_victory',
    title: 'Medieval Victory Theme (CC0)',
    uri: encodeURI('/assets/bgm/land_medieval/medieval-victory-theme - victory_0.mp3'),
  },
  defeat: {
    id: 'logh3_cc0_defeat',
    title: 'Dark Intro (CC0)',
    uri: encodeURI('/assets/bgm/space_scifi/dark-intro - Dark Intro_0.ogg'),
  },
} as const;

/** Build a DataPack configured with Battle-Forge's downloaded CC0 BGM assets for LOGH3 mode. */
export function createLogh3BgmPack(): DataPack {
  const base = getDataPack('space');
  return {
    ...base,
    assets: {
      ...(base.assets ?? {}),
      [LOGH3_CC0_BGM_TRACKS.menu.id]: {
        id: LOGH3_CC0_BGM_TRACKS.menu.id,
        kind: 'bgm',
        uri: LOGH3_CC0_BGM_TRACKS.menu.uri,
        mimeType: 'audio/ogg',
      },
      [LOGH3_CC0_BGM_TRACKS.deploy.id]: {
        id: LOGH3_CC0_BGM_TRACKS.deploy.id,
        kind: 'bgm',
        uri: LOGH3_CC0_BGM_TRACKS.deploy.uri,
        mimeType: 'audio/mpeg',
      },
      [LOGH3_CC0_BGM_TRACKS.battle.id]: {
        id: LOGH3_CC0_BGM_TRACKS.battle.id,
        kind: 'bgm',
        uri: LOGH3_CC0_BGM_TRACKS.battle.uri,
        mimeType: 'audio/mpeg',
      },
      [LOGH3_CC0_BGM_TRACKS.climax.id]: {
        id: LOGH3_CC0_BGM_TRACKS.climax.id,
        kind: 'bgm',
        uri: LOGH3_CC0_BGM_TRACKS.climax.uri,
        mimeType: 'audio/mpeg',
      },
      [LOGH3_CC0_BGM_TRACKS.victory.id]: {
        id: LOGH3_CC0_BGM_TRACKS.victory.id,
        kind: 'bgm',
        uri: LOGH3_CC0_BGM_TRACKS.victory.uri,
        mimeType: 'audio/mpeg',
      },
      [LOGH3_CC0_BGM_TRACKS.defeat.id]: {
        id: LOGH3_CC0_BGM_TRACKS.defeat.id,
        kind: 'bgm',
        uri: LOGH3_CC0_BGM_TRACKS.defeat.uri,
        mimeType: 'audio/ogg',
      },
    },
    presentation: {
      ...(base.presentation ?? {}),
      skin: 'space-opera',
      bgmProfile: 'symphonic_space',
      bgm: {
        menu: LOGH3_CC0_BGM_TRACKS.menu.id,
        deploy: LOGH3_CC0_BGM_TRACKS.deploy.id,
        battle: LOGH3_CC0_BGM_TRACKS.battle.id,
        climax: LOGH3_CC0_BGM_TRACKS.climax.id,
        victory: LOGH3_CC0_BGM_TRACKS.victory.id,
        defeat: LOGH3_CC0_BGM_TRACKS.defeat.id,
      },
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
