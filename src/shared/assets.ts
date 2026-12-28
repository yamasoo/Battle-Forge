/**
 * Art and music for the 三國 and 戰棋 lines: portraits, map sprites and BGM.
 * A value is either a URL (./assets/..., data:, http) or a built-in asset id
 * (portrait_tk_05, sprite_land_cavalry). Anything missing falls back to the
 * coloured discs and glyphs the maps always had.
 */

const BUILTIN = './assets/builtin';

/** Built-in 三國 portraits by officer name (the same set the Battle Forge 三國 domain uses). */
export const BUILTIN_TK_PORTRAITS: Record<string, string> = {
  曹操: 'portrait_tk_01',
  張遼: 'portrait_tk_02',
  夏侯惇: 'portrait_tk_03',
  司馬懿: 'portrait_tk_04',
  劉備: 'portrait_tk_05',
  關羽: 'portrait_tk_06',
  張飛: 'portrait_tk_07',
  諸葛亮: 'portrait_tk_08',
  孫權: 'portrait_tk_09',
  周瑜: 'portrait_tk_10',
  甘寧: 'portrait_tk_11',
  陸遜: 'portrait_tk_12',
};

/** Built-in map sprites (one still image per unit type). */
export const BUILTIN_SPRITES: Record<string, string> = {
  sprite_land_cavalry: `${BUILTIN}/sprites/land_cavalry.png`,
  sprite_land_infantry: `${BUILTIN}/sprites/land_infantry.png`,
  sprite_land_longbowmen: `${BUILTIN}/sprites/land_longbowmen.png`,
  sprite_land_artillery: `${BUILTIN}/sprites/land_artillery.png`,
};

/** Turn an asset value into a URL, or null when there is none. */
export function assetUrl(value: string | undefined | null): string | null {
  if (!value) return null;
  if (/^(\.\/|\/|data:|https?:|blob:)/.test(value)) return value;
  const tk = /^portrait_tk_(\d{2})$/.exec(value);
  if (tk) return `${BUILTIN}/portraits/tk_${tk[1]}.png`;
  return BUILTIN_SPRITES[value] ?? null;
}

/** An officer's portrait: their own, else the built-in one for that name. */
export function portraitUrl(o: { name?: string; portraitAssetId?: string } | undefined): string | null {
  if (!o) return null;
  return assetUrl(o.portraitAssetId) ?? assetUrl(o.name ? BUILTIN_TK_PORTRAITS[o.name] : undefined);
}

/** Picker options for the workshops: built-in portraits. */
export const PORTRAIT_OPTIONS: Array<[string, string]> = Object.entries(BUILTIN_TK_PORTRAITS).map(([name, id]) => [id, name]);

// ---------------- BGM ----------------

export type BgmScene = 'menu' | 'prep' | 'map' | 'battle' | 'siege' | 'boss' | 'duel' | 'victory' | 'defeat';
export type BgmMap = Partial<Record<BgmScene, string>>;

/** The eastern_war set that ships with Battle Forge. */
export const DEFAULT_BGM: Required<BgmMap> = {
  menu: `${BUILTIN}/bgm/eastern_war_menu.mp3`,
  prep: `${BUILTIN}/bgm/eastern_war_deploy.mp3`,
  map: `${BUILTIN}/bgm/eastern_war_menu.mp3`,
  battle: `${BUILTIN}/bgm/eastern_war_battle.mp3`,
  siege: `${BUILTIN}/bgm/eastern_war_climax.mp3`,
  boss: `${BUILTIN}/bgm/eastern_war_climax.mp3`,
  duel: `${BUILTIN}/bgm/eastern_war_climax.mp3`,
  victory: `${BUILTIN}/bgm/eastern_war_victory.mp3`,
  defeat: `${BUILTIN}/bgm/eastern_war_defeat.mp3`,
};

export const BGM_SCENE_NAMES: Record<BgmScene, string> = {
  menu: '標題',
  prep: '出擊準備',
  map: '大地圖',
  battle: '野戰',
  siege: '攻城',
  boss: '決戰',
  duel: '一騎討',
  victory: '勝利',
  defeat: '敗北',
};

/** Built-in tracks a workshop can pick from. */
export const BGM_OPTIONS: Array<[string, string]> = [
  ['', '預設'],
  ['none', '無'],
  ...['menu', 'deploy', 'battle', 'climax', 'victory', 'defeat'].map((k) => [`${BUILTIN}/bgm/eastern_war_${k}.mp3`, `東方戰陣・${k}`] as [string, string]),
];

/** The track for a scene: the work's own choice ('none' = silence), else the default. */
export function bgmFor(map: BgmMap | undefined, scene: BgmScene): string | null {
  const v = map?.[scene];
  if (v === 'none') return null;
  return v || DEFAULT_BGM[scene];
}

const MUTE_KEY = 'bf.bgm.muted';

/**
 * One looping track at a time. Browsers only allow sound after a click, so the
 * first track waits for the player's first interaction. Muting is remembered.
 */
export class BgmPlayer {
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private unlocked = false;
  muted: boolean;

  constructor() {
    let m = false;
    try {
      m = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      /* storage blocked */
    }
    this.muted = m;
    const unlock = () => {
      this.unlocked = true;
      this.apply();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  /** Switch to a track (same track keeps playing; null stops). */
  play(url: string | null) {
    if (url === this.url) return;
    this.url = url;
    this.audio?.pause();
    this.audio = null;
    if (!url) return;
    const a = new Audio(url);
    a.loop = true;
    a.volume = 0.5;
    // A missing file (e.g. assets not pulled with Git LFS) just stays silent.
    a.addEventListener('error', () => {
      if (this.audio === a) this.audio = null;
    });
    this.audio = a;
    this.apply();
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    } catch {
      /* storage blocked */
    }
    this.apply();
  }

  private apply() {
    if (!this.audio) return;
    if (this.muted || !this.unlocked) this.audio.pause();
    else void this.audio.play().catch(() => undefined);
  }
}

// ---------------- images ----------------

const images = new Map<string, HTMLImageElement | 'error'>();

/** A loaded image for a URL, or null while it loads / if it failed. `onLoad` runs once it is ready. */
export function loadedImage(url: string | null, onLoad: () => void): HTMLImageElement | null {
  if (!url) return null;
  const got = images.get(url);
  if (got === 'error') return null;
  if (got) return got.complete && got.naturalWidth ? got : null;
  const img = new Image();
  images.set(url, img);
  img.onload = onLoad;
  img.onerror = () => images.set(url, 'error');
  img.src = url;
  return null;
}

/** Collect the asset URLs a bundle points at, so an export can carry them (resolved, ready to inline). */
export function resolveAssetValues<T>(value: T): T {
  if (typeof value === 'string') return (/^(portrait|sprite)_/.test(value) ? (assetUrl(value) ?? value) : value) as T;
  if (Array.isArray(value)) return value.map((v) => resolveAssetValues(v)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveAssetValues(v)])) as T;
  return value;
}

/**
 * Workshop form field for an officer's portrait: built-in faces or a URL, with a preview.
 * `attr` is the data attribute the page's change handler reads (e.g. 'data-o="portrait"').
 */
export function portraitField(o: { name: string; portraitAssetId?: string }, attr: string, esc: (v: unknown) => string): string {
  const cur = o.portraitAssetId ?? '';
  const builtin = PORTRAIT_OPTIONS.some(([id]) => id === cur);
  const preview = portraitUrl(o);
  const opts = [
    `<option value="" ${cur ? '' : 'selected'}>${BUILTIN_TK_PORTRAITS[o.name] ? `預設（${esc(o.name)}）` : '無（用文字）'}</option>`,
    ...PORTRAIT_OPTIONS.map(([id, name]) => `<option value="${id}" ${cur === id ? 'selected' : ''}>內建・${esc(name)}</option>`),
    `<option value="__url" ${cur && !builtin ? 'selected' : ''}>自訂圖片網址…</option>`,
  ].join('');
  return `<label class="wide">頭像<span style="display:flex;gap:8px;align-items:center">${preview ? `<img src="${esc(preview)}" alt="" style="width:40px;height:40px;object-fit:cover;border-radius:6px" onerror="this.style.display='none'">` : ''}
    <select ${attr}>${opts}</select>${cur && !builtin ? `<input ${attr.replace('"', '"url:')} value="${esc(cur)}" placeholder="./assets/... 或 https://..." style="flex:1">` : ''}</span></label>`;
}

/**
 * Before a single-file export: give every officer their default portrait and every scene its
 * track explicitly, as file paths, so the server can embed the files and the game plays offline.
 */
export function withExportAssets(officers: Record<string, { name: string; portraitAssetId?: string }>, bgm: BgmMap | undefined, scenes: BgmScene[]) {
  const outOfficers = Object.fromEntries(
    Object.entries(officers).map(([id, o]) => {
      const url = portraitUrl(o);
      return [id, url ? { ...o, portraitAssetId: url } : o];
    }),
  );
  const outBgm: Record<string, string> = {};
  for (const k of scenes) outBgm[k] = bgmFor(bgm, k) ?? 'none';
  for (const [k, v] of Object.entries(bgm ?? {})) if (!(k in outBgm)) outBgm[k] = v;
  return { officers: outOfficers, bgm: outBgm };
}
