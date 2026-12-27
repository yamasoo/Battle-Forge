import type { BgmProfileId, DataPack } from '../types';

/**
 * The 30 MP3s bundled in `public/assets/builtin/bgm/` (5 styles × 6 game situations).
 * Any pack can bind them; exports inline or copy them automatically.
 */
export const BUILTIN_BGM_SLOTS = [
  ['menu', '主選單'],
  ['deploy', '佈陣待機'],
  ['battle', '常態交戰'],
  ['climax', '決戰高潮'],
  ['victory', '戰役勝利'],
  ['defeat', '戰役敗北'],
] as const;

export type BuiltinBgmSlot = (typeof BUILTIN_BGM_SLOTS)[number][0];

export const BUILTIN_BGM_PROFILE_LABELS: Partial<Record<BgmProfileId, string>> = {
  symphonic_space: '古典交響・星海史詩',
  naval_march: '大艦巨砲・海上軍樂',
  eastern_war: '東方戰鼓・五聲古戰場',
  napoleonic_fife: '歐陸線列・軍笛進行曲',
  scifi_ambient: '深空星海・太空脈衝',
};

export function hasBuiltinBgm(profile: string | undefined): profile is BgmProfileId {
  return Boolean(profile && profile in BUILTIN_BGM_PROFILE_LABELS);
}

export function builtinBgmAssetId(profile: string, slot: string): string {
  return `builtin_bgm_${profile}_${slot}`;
}

export function isBuiltinBgmUri(uri: string | undefined): boolean {
  return Boolean(uri && /(^|\/)assets\/builtin\/bgm\//.test(uri));
}

/** Asset records + slot bindings for one bundled style. */
export function buildBuiltinBgmAssets(profile: BgmProfileId, profileLabel = BUILTIN_BGM_PROFILE_LABELS[profile] ?? profile) {
  const assets: NonNullable<DataPack['assets']> = {};
  const bgm: Record<BuiltinBgmSlot, string> = {} as Record<BuiltinBgmSlot, string>;
  for (const [slot, slotLabel] of BUILTIN_BGM_SLOTS) {
    const id = builtinBgmAssetId(profile, slot);
    assets[id] = {
      id,
      kind: 'bgm',
      uri: `./assets/builtin/bgm/${profile}_${slot}.mp3`,
      mimeType: 'audio/mpeg',
      source: 'pack',
      label: `${profileLabel}・${slotLabel}`,
    };
    bgm[slot] = id;
  }
  return { assets, bgm };
}

/** Domain → bundled style used when a pack does not say which one it wants. */
export function defaultBgmProfileForDomain(domain: string, skin?: string): BgmProfileId {
  if (skin === 'space-opera') return 'symphonic_space';
  if (domain === 'naval') return 'naval_march';
  if (domain === 'space') return 'scifi_ambient';
  return 'eastern_war';
}

/**
 * Bind the bundled MP3s of `profile` to every slot that is empty or still points at another
 * bundled style. Slots holding the user's own music (uploads, Audio Studio, shared library)
 * are left alone. Returns how many slots changed.
 */
export function bindBuiltinBgm(pack: DataPack, profile: BgmProfileId, opts: { slots?: readonly string[] } = {}): number {
  const { assets } = buildBuiltinBgmAssets(profile);
  pack.assets = { ...(pack.assets ?? {}) };
  const bgm: Record<string, string> = { ...(pack.presentation?.bgm ?? {}) };
  let changed = 0;
  for (const [slot] of BUILTIN_BGM_SLOTS) {
    if (opts.slots && !opts.slots.includes(slot)) continue;
    const current = bgm[slot] ? pack.assets[bgm[slot]] : undefined;
    const replaceable = !current || isBuiltinBgmUri(current.uri);
    if (!replaceable) continue;
    const id = builtinBgmAssetId(profile, slot);
    pack.assets[id] = assets[id];
    if (bgm[slot] !== id) {
      bgm[slot] = id;
      changed++;
    }
  }
  pack.presentation = { ...(pack.presentation ?? {}), bgm };
  return changed;
}

/**
 * A minimal pack carrying only the audio settings of `source` (BGM assets, bindings and
 * style), used by modes that play music but run battles from another pack.
 */
export function extractAudioPack(base: DataPack, source: Pick<DataPack, 'assets' | 'presentation'> | null | undefined): DataPack {
  const out: DataPack = { ...base, assets: { ...(base.assets ?? {}) }, presentation: { ...(base.presentation ?? {}) } };
  if (!source) return out;
  for (const [id, a] of Object.entries(source.assets ?? {})) {
    if (a && a.kind === 'bgm') out.assets![id] = a;
  }
  const p = source.presentation ?? {};
  out.presentation = {
    ...out.presentation,
    bgmProfile: p.bgmProfile ?? out.presentation?.bgmProfile,
    bgm: { ...(p.bgm ?? {}) },
    scenarioBgm: p.scenarioBgm,
    scenarioBgmProfiles: p.scenarioBgmProfiles,
  };
  return out;
}
