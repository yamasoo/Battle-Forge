/**
 * Art and music for the 三國 and 戰棋 lines: portraits, map sprites and BGM.
 * A value is either a URL (./assets/..., data:, http) or a built-in asset id
 * (portrait_tk_05, sprite_land_cavalry). Anything missing falls back to the
 * coloured discs and glyphs the maps always had.
 */

const BUILTIN = './assets/builtin';

/** Built-in 三國 portraits by officer name (original TK 12 + RTK 194 core 18 + SRPG 18 = 48). */
export const BUILTIN_TK_PORTRAITS: Record<string, string> = {
  // Original Battle Forge 三國 12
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
  // RTK 194 core 18
  趙雲: 'portrait_rtk_zhaoyun',
  荀彧: 'portrait_rtk_xunyu',
  典韋: 'portrait_rtk_dianwei',
  袁術: 'portrait_rtk_yuanshu',
  糜竺: 'portrait_rtk_mizhu',
  孫乾: 'portrait_rtk_sunqian',
  陳登: 'portrait_rtk_chendeng',
  曹仁: 'portrait_rtk_caoren',
  曹丕: 'portrait_rtk_caopi',
  陳宮: 'portrait_rtk_chengong',
  紀靈: 'portrait_rtk_jiling',
  張勳: 'portrait_rtk_zhangxun',
  徐庶: 'portrait_rtk_xushu',
  龐統: 'portrait_rtk_pangtong',
  馬超: 'portrait_rtk_machao',
  黃忠: 'portrait_rtk_huangzhong',
  魏延: 'portrait_rtk_weiyan',
  姜維: 'portrait_rtk_jiangwei',
  // SRPG demo 18
  呂布: 'portrait_srpg_lubu',
  簡雍: 'portrait_srpg_jianyong',
  鄒靖: 'portrait_srpg_zoujing',
  程遠志: 'portrait_srpg_chengyuanzhi',
  鄧茂: 'portrait_srpg_dengmao',
  龔景: 'portrait_srpg_gongjing',
  裴元紹: 'portrait_srpg_peiyuanshao',
  張寶: 'portrait_srpg_zhangbao',
  高昇: 'portrait_srpg_gaosheng',
  華雄: 'portrait_srpg_huaxiong',
  胡軫: 'portrait_srpg_huzhen',
  趙岑: 'portrait_srpg_zhaocen',
  高順: 'portrait_srpg_gaoshun',
  李儒: 'portrait_srpg_liru',
  張梁: 'portrait_srpg_zhangliang',
  黃巾小帥: 'portrait_srpg_yt_captain',
  黃巾妖人: 'portrait_srpg_yt_mystic',
  西涼騎兵: 'portrait_srpg_xiliang_elite',
};

/** Built-in map sprites (one still image per unit type). */
export const BUILTIN_SPRITES: Record<string, string> = {
  sprite_tk_cavalry: `${BUILTIN}/sprites/tk_cavalry.png`,
  sprite_tk_infantry: `${BUILTIN}/sprites/tk_infantry.png`,
  sprite_tk_longbowmen: `${BUILTIN}/sprites/tk_longbowmen.png`,
  sprite_tk_artillery: `${BUILTIN}/sprites/tk_artillery.png`,
  sprite_land_cavalry: `${BUILTIN}/sprites/land_cavalry.png`,
  sprite_land_infantry: `${BUILTIN}/sprites/land_infantry.png`,
  sprite_land_longbowmen: `${BUILTIN}/sprites/land_longbowmen.png`,
  sprite_land_artillery: `${BUILTIN}/sprites/land_artillery.png`,
  // Expanded RTK / SRPG class sprites (16)
  sprite_advisor: `${BUILTIN}/sprites/advisor.png`,
  sprite_tactician: `${BUILTIN}/sprites/tactician.png`,
  sprite_grand_tactician: `${BUILTIN}/sprites/grand_tactician.png`,
  sprite_hero: `${BUILTIN}/sprites/hero.png`,
  sprite_champion: `${BUILTIN}/sprites/champion.png`,
  sprite_warlord: `${BUILTIN}/sprites/warlord.png`,
  sprite_bandit: `${BUILTIN}/sprites/bandit.png`,
  sprite_bandit_leader: `${BUILTIN}/sprites/bandit_leader.png`,
  sprite_heavy_cav: `${BUILTIN}/sprites/heavy_cav.png`,
  sprite_tiger_cav: `${BUILTIN}/sprites/tiger_cav.png`,
  sprite_heavy_foot: `${BUILTIN}/sprites/heavy_foot.png`,
  sprite_guard_foot: `${BUILTIN}/sprites/guard_foot.png`,
  sprite_crossbow: `${BUILTIN}/sprites/crossbow.png`,
  sprite_repeater: `${BUILTIN}/sprites/repeater.png`,
  sprite_siege_ram: `${BUILTIN}/sprites/siege_ram.png`,
  sprite_tower_archer: `${BUILTIN}/sprites/tower_archer.png`,
};

/** Built-in hex & square terrain tiles (11 terrains + broken gate + fire overlay). */
export const BUILTIN_TERRAIN: Record<string, string> = {
  plain: `${BUILTIN}/terrain/plain.png`,
  grass: `${BUILTIN}/terrain/grass.png`,
  forest: `${BUILTIN}/terrain/forest.png`,
  mountain: `${BUILTIN}/terrain/mountain.png`,
  river: `${BUILTIN}/terrain/river.png`,
  village: `${BUILTIN}/terrain/village.png`,
  wall: `${BUILTIN}/terrain/wall.png`,
  gate: `${BUILTIN}/terrain/gate.png`,
  gate_broken: `${BUILTIN}/terrain/gate_broken.png`,
  town: `${BUILTIN}/terrain/town.png`,
  castle: `${BUILTIN}/terrain/castle.png`,
};

export const BUILTIN_TERRAIN_HEX: Record<string, string> = {
  plain: `${BUILTIN}/terrain/plain_hex.png`,
  grass: `${BUILTIN}/terrain/grass_hex.png`,
  forest: `${BUILTIN}/terrain/forest_hex.png`,
  mountain: `${BUILTIN}/terrain/mountain_hex.png`,
  river: `${BUILTIN}/terrain/river_hex.png`,
  village: `${BUILTIN}/terrain/village_hex.png`,
  wall: `${BUILTIN}/terrain/wall_hex.png`,
  gate: `${BUILTIN}/terrain/gate_hex.png`,
  gate_broken: `${BUILTIN}/terrain/gate_broken_hex.png`,
  town: `${BUILTIN}/terrain/town_hex.png`,
  castle: `${BUILTIN}/terrain/castle_hex.png`,
};

export const FIRE_OVERLAY_URL = `${BUILTIN}/terrain/fire_overlay.png`;

export type SpriteDirection = 'front' | 'left' | 'right' | 'back';

export interface AnimatedSpriteAction {
  albedoUrl: string;
  normalUrl?: string;
  frames: number;
  cell: [number, number];
  fps: number;
}

export interface AnimatedSpriteAsset {
  name?: string;
  albedoUrl: string;
  normalUrl?: string;
  cell: [number, number];
  rows: SpriteDirection[];
  playOrder: number[];
  frameMs: number;
  foot: number;
  palette?: string[];
  actions?: Record<string, AnimatedSpriteAction>;
}

export interface TerrainPbrAsset {
  albedoUrl: string;
  normalUrl?: string;
  roughnessUrl?: string;
  elevation?: number;
}

export interface AssetOverrides {
  backgrounds?: Record<string, string>;
  terrains?: Record<string, string>;
  icons?: Record<string, string>;
  animatedSprites?: Record<string, AnimatedSpriteAsset>;
  portraits?: Record<string, Record<string, string>>;
  terrainPbr?: Record<string, TerrainPbrAsset>;
}

let activeOverrides: AssetOverrides = {};

/** Set per-project custom asset overrides so play views prefer bound shared-library assets over builtins. */
export function setActiveAssetOverrides(next?: AssetOverrides | null): void {
  activeOverrides = next
    ? {
        backgrounds: next.backgrounds ?? {},
        terrains: next.terrains ?? {},
        icons: next.icons ?? {},
        animatedSprites: next.animatedSprites ?? {},
        portraits: next.portraits ?? {},
        terrainPbr: next.terrainPbr ?? {},
      }
    : {};
}

export function animatedSpriteFor(officerId?: string, classId?: string): AnimatedSpriteAsset | null {
  const map = activeOverrides.animatedSprites;
  if (!map) return null;
  if (officerId && map[officerId]) return map[officerId];
  if (classId && map[classId]) return map[classId];
  return null;
}

export function terrainPbrFor(terrainId: string): TerrainPbrAsset | null {
  return activeOverrides.terrainPbr?.[terrainId] ?? null;
}

export function fireOverlayUrl(): string {
  return activeOverrides.terrains?.fire_overlay || FIRE_OVERLAY_URL;
}

export function bgUrl(key: string): string {
  return activeOverrides.backgrounds?.[key] || BUILTIN_BACKGROUNDS[key] || '';
}

export function terrainHexUrl(terrainId: string, broken = false): string | null {
  const key = terrainId === 'gate' && broken ? 'gate_broken' : terrainId;
  return activeOverrides.terrains?.[key] ?? BUILTIN_TERRAIN_HEX[key] ?? null;
}

/** Built-in backgrounds for RTK duel & SRPG screens. */
export const BUILTIN_BACKGROUNDS: Record<string, string> = {
  duel_bg: `${BUILTIN}/backgrounds/duel_bg.png`,
  srpg_title_bg: `${BUILTIN}/backgrounds/srpg_title_bg.png`,
  srpg_prep_bg: `${BUILTIN}/backgrounds/srpg_prep_bg.png`,
  srpg_dialogue_bg: `${BUILTIN}/backgrounds/srpg_dialogue_bg.png`,
};

/** Built-in icons for treasures, items, tactics and spirits (16). */
export const BUILTIN_ICONS: Record<string, string> = {
  seal_imperial: `${BUILTIN}/icons/seal_imperial.png`,
  book_art_of_war: `${BUILTIN}/icons/book_art_of_war.png`,
  book_tactics: `${BUILTIN}/icons/book_tactics.png`,
  spear_sky: `${BUILTIN}/icons/spear_sky.png`,
  blade_crescent: `${BUILTIN}/icons/blade_crescent.png`,
  horse_red_hare: `${BUILTIN}/icons/horse_red_hare.png`,
  horse_shadow: `${BUILTIN}/icons/horse_shadow.png`,
  armor_mirror: `${BUILTIN}/icons/armor_mirror.png`,
  robe_crane: `${BUILTIN}/icons/robe_crane.png`,
  scroll_thunder: `${BUILTIN}/icons/scroll_thunder.png`,
  herb_restore: `${BUILTIN}/icons/herb_restore.png`,
  elixir_full: `${BUILTIN}/icons/elixir_full.png`,
  spirit_fire: `${BUILTIN}/icons/spirit_fire.png`,
  spirit_heal: `${BUILTIN}/icons/spirit_heal.png`,
  spirit_boost: `${BUILTIN}/icons/spirit_boost.png`,
  spirit_guard: `${BUILTIN}/icons/spirit_guard.png`,
};

/** Pick an icon URL (project override first, else built-in) for a treasure, item, tactic, or spirit id/name. */
export function iconFor(id: string | undefined, name?: string): string | null {
  if (!id && !name) return null;
  const pick = (k: string) => activeOverrides.icons?.[k] || BUILTIN_ICONS[k];
  if (id && (activeOverrides.icons?.[id] || BUILTIN_ICONS[id])) return pick(id);
  const key = `${id ?? ''} ${name ?? ''}`.toLowerCase();
  if (/seal|玉璽/.test(key)) return pick('seal_imperial');
  if (/art_of_war|孫子|兵法/.test(key)) return pick('book_art_of_war');
  if (/tactic.*book|孟德|六韜|兵書/.test(key)) return pick('book_tactics');
  if (/sky|方天|畫戟|spear|矛|槍/.test(key)) return pick('spear_sky');
  if (/crescent|青龍|偃月|刀|blade|sword|劍/.test(key)) return pick('blade_crescent');
  if (/red_hare|赤兔/.test(key)) return pick('horse_red_hare');
  if (/shadow|絕影|的盧|horse|馬/.test(key)) return pick('horse_shadow');
  if (/armor|mirror|鎧|甲/.test(key)) return pick('armor_mirror');
  if (/robe|crane|鶴氅|道袍/.test(key)) return pick('robe_crane');
  if (/thunder|雷|scroll|符/.test(key)) return pick('scroll_thunder');
  if (/elixir|仙丹|靈藥|full/.test(key)) return pick('elixir_full');
  if (/herb|藥|草|heal|治療|回復|restore|recover/.test(key)) return pick('herb_restore');
  if (/fire|火|炎|flare/.test(key)) return pick('spirit_fire');
  if (/guard|鐵壁|防|fortify|shield|dodge|必閃/.test(key)) return pick('spirit_guard');
  if (/valor|熱血|surehit|sure_hit|必中|rally|鼓舞|boost|氣合|ambush|伏兵/.test(key)) return pick('spirit_boost');
  if (/confus|混亂|calm|鎮靜/.test(key)) return pick('spirit_heal');
  return null;
}

/** Default built-in sprite id for a unit type / move type when none is explicitly set. */
export function defaultSpriteForUnit(unitType: { id?: string; moveType?: string; line?: string } | undefined): string | null {
  if (!unitType) return null;
  const id = (unitType.id ?? '').toLowerCase();
  const key = `${unitType.line ?? ''} ${unitType.moveType ?? ''} ${id}`.toLowerCase();
  // Exact / specialized class sprites first
  if (/grand_tactician/.test(id)) return 'sprite_grand_tactician';
  if (/tactician/.test(id)) return 'sprite_tactician';
  if (/advisor|strategist/.test(key)) return 'sprite_advisor';
  if (/warlord/.test(id)) return 'sprite_warlord';
  if (/champion/.test(id)) return 'sprite_champion';
  if (/hero|lord/.test(id)) return 'sprite_hero';
  if (/bandit_leader|chieftain|rebel_lead/.test(key)) return 'sprite_bandit_leader';
  if (/bandit|thief|outlaw|mountain/.test(key)) return 'sprite_bandit';
  if (/tiger_cav/.test(key)) return 'sprite_tiger_cav';
  if (/heavy_cav/.test(key)) return 'sprite_heavy_cav';
  if (/guard_foot|guard_inf|royal_guard/.test(key)) return 'sprite_guard_foot';
  if (/heavy_foot|heavy_inf/.test(key)) return 'sprite_heavy_foot';
  if (/repeater/.test(key)) return 'sprite_repeater';
  if (/crossbow/.test(key)) return 'sprite_crossbow';
  if (/siege_ram|ram/.test(key)) return 'sprite_siege_ram';
  if (/tower_archer|tower/.test(key)) return 'sprite_tower_archer';
  // Generic TK fallbacks
  if (/artillery|catapult|siege/.test(key)) return 'sprite_tk_artillery';
  if (/cavalry|cav|horse|rider/.test(key)) return 'sprite_tk_cavalry';
  if (/archer|bow/.test(key)) return 'sprite_tk_longbowmen';
  if (/foot|infantry|militia|guard/.test(key)) return 'sprite_tk_infantry';
  return null;
}

/** Turn an asset value into a URL, or null when there is none. */
export function assetUrl(value: string | undefined | null): string | null {
  if (!value) return null;
  if (/^(\.\/|\/|data:|https?:|blob:)/.test(value)) return value;
  const tk = /^portrait_tk_(\d{2})$/.exec(value);
  if (tk) return `${BUILTIN}/portraits/tk_${tk[1]}.png`;
  const rtk = /^portrait_(rtk_[a-z0-9_]+)$/.exec(value);
  if (rtk) return `${BUILTIN}/portraits/${rtk[1]}.png`;
  const srpg = /^portrait_(srpg_[a-z0-9_]+)$/.exec(value);
  if (srpg) return `${BUILTIN}/portraits/${srpg[1]}.png`;
  const terr = /^terrain_([a-z_]+)$/.exec(value);
  if (terr) return BUILTIN_TERRAIN_HEX[terr[1]] ?? BUILTIN_TERRAIN[terr[1]] ?? null;
  const bg = /^bg_([a-z0-9_]+)$/.exec(value);
  if (bg) return BUILTIN_BACKGROUNDS[bg[1]] ?? null;
  const ic = /^icon_([a-z0-9_]+)$/.exec(value);
  if (ic) return BUILTIN_ICONS[ic[1]] ?? null;
  return BUILTIN_SPRITES[value] ?? null;
}

/** A unit type's map sprite URL: its own binding, else the matching built-in sprite. */
export function unitSpriteUrl(unitType: { id?: string; moveType?: string; line?: string; spriteAssetId?: string } | undefined): string | null {
  if (!unitType) return null;
  return assetUrl(unitType.spriteAssetId) ?? assetUrl(defaultSpriteForUnit(unitType));
}

/** An officer's portrait: mood expression override first, else their own, else the built-in one for that name. */
export function portraitUrl(o: { id?: string; name?: string; portraitAssetId?: string } | undefined, mood?: string): string | null {
  if (!o) return null;
  const exprs = o.id ? activeOverrides.portraits?.[o.id] : undefined;
  if (exprs) {
    const picked = (mood && exprs[mood]) || exprs.neutral;
    if (picked) return assetUrl(picked) ?? picked;
  }
  return assetUrl(o.portraitAssetId) ?? assetUrl(o.name ? BUILTIN_TK_PORTRAITS[o.name] : undefined);
}

/** Picker options for the workshops: built-in portraits (48 total). */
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

const BGM_STYLE_NAMES: Array<[string, string]> = [
  ['eastern_war', '東方戰陣'],
  ['napoleonic_fife', '歐陸軍笛'],
  ['naval_march', '海上軍樂'],
  ['scifi_ambient', '深空脈衝'],
  ['symphonic_space', '古典交響'],
];
const BGM_SLOT_LABELS: Array<[string, string]> = [
  ['menu', '標題'],
  ['deploy', '佈陣'],
  ['battle', '交戰'],
  ['climax', '決戰'],
  ['victory', '勝利'],
  ['defeat', '敗北'],
];

/** Built-in tracks a workshop can pick from (all 5 bundled styles × 6 slots = 30 MP3s). */
export const BGM_OPTIONS: Array<[string, string]> = [
  ['', '預設'],
  ['none', '無'],
  ...BGM_STYLE_NAMES.flatMap(([profile, pLabel]) =>
    BGM_SLOT_LABELS.map(([slot, sLabel]) => [`${BUILTIN}/bgm/${profile}_${slot}.mp3`, `${pLabel}・${sLabel}`] as [string, string]),
  ),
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
  if (typeof value === 'string') return (/^(portrait|sprite|terrain|bg|icon)_/.test(value) ? (assetUrl(value) ?? value) : value) as T;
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

// ---------------- tactical SFX (lightweight WebAudio) ----------------

export type TacticalSfxKind = 'move' | 'attack' | 'gate' | 'fire' | 'heal' | 'tactic' | 'duel' | 'click';

let sfxCtx: AudioContext | null = null;
function getSfxCtx(): AudioContext | null {
  try {
    if (localStorage.getItem(MUTE_KEY) === '1') return null;
  } catch {
    /* ignore */
  }
  const Ctor = (globalThis as unknown as Record<string, unknown>).AudioContext ?? (globalThis as unknown as Record<string, unknown>).webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  if (!sfxCtx) sfxCtx = new (Ctor as new () => AudioContext)();
  if (sfxCtx.state === 'suspended') void sfxCtx.resume().catch(() => undefined);
  return sfxCtx;
}

/** Play a lightweight synthesized WebAudio sound effect for 戰棋 / SRPG actions (respects BGM mute). */
export function playTacticalSfx(kind: TacticalSfxKind): void {
  const ctx = getSfxCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const tone = (freq: number, endFreq: number, dur: number, type: OscillatorType, vol = 0.14) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  };
  switch (kind) {
    case 'click':
      tone(660, 520, 0.06, 'triangle', 0.08);
      break;
    case 'move':
      tone(220, 140, 0.1, 'sine', 0.09);
      break;
    case 'attack':
      tone(320, 75, 0.16, 'sawtooth', 0.15);
      break;
    case 'gate':
      tone(150, 42, 0.28, 'square', 0.16);
      break;
    case 'fire':
      tone(520, 120, 0.26, 'sawtooth', 0.11);
      break;
    case 'heal':
      tone(440, 880, 0.24, 'sine', 0.11);
      break;
    case 'tactic':
      tone(580, 310, 0.2, 'triangle', 0.12);
      break;
    case 'duel':
      tone(780, 260, 0.22, 'sawtooth', 0.16);
      break;
  }
}

export function sfxForAction(cmd: { kind?: string; action?: string; data?: Record<string, unknown> }): TacticalSfxKind | null {
  if (cmd.kind === 'move') return 'move';
  if (cmd.kind !== 'act') return null;
  if (cmd.action === 'attack' || cmd.action === 'special') return 'attack';
  if (cmd.action === 'gate') return 'gate';
  if (cmd.action === 'duel') return 'duel';
  if (cmd.action === 'item') return 'heal';
  if (cmd.action === 'tactic') {
    const t = String(cmd.data?.tactic ?? '');
    if (t === 'fire') return 'fire';
    if (t === 'heal' || t === 'rally') return 'heal';
    return 'tactic';
  }
  return 'click';
}
