import type { DataPack } from '../types';

/** Where Studio leaves the active project's music for the strategic / LOGH3 preview tab. */
export const STUDIO_PREVIEW_AUDIO_KEY = 'bf.studio.strategic.preview.audio.v1';

export type PreviewAudio = Pick<DataPack, 'assets' | 'presentation'>;

/** Only the music part of a pack: BGM assets plus the BGM settings in `presentation`. */
export function pickPackAudio(pack: DataPack): PreviewAudio {
  const assets: NonNullable<DataPack['assets']> = {};
  for (const [id, a] of Object.entries(pack.assets ?? {})) if (a?.kind === 'bgm') assets[id] = a;
  const p = pack.presentation ?? {};
  return {
    assets,
    presentation: {
      bgmProfile: p.bgmProfile,
      bgm: p.bgm,
      scenarioBgm: p.scenarioBgm,
      scenarioBgmProfiles: p.scenarioBgmProfiles,
    },
  };
}

export function writeStudioPreviewAudio(pack: DataPack, store: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  if (!store) return;
  try {
    store.setItem(STUDIO_PREVIEW_AUDIO_KEY, JSON.stringify(pickPackAudio(pack)));
  } catch {
    // Preview falls back to the bundled music for the campaign's style.
  }
}

export function readStudioPreviewAudio(store: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null): PreviewAudio | null {
  try {
    const raw = store?.getItem(STUDIO_PREVIEW_AUDIO_KEY);
    return raw ? (JSON.parse(raw) as PreviewAudio) : null;
  } catch {
    return null;
  }
}
