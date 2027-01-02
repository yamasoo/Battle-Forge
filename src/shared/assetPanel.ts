/**
 * 「素材」step shared by 群雄劇本工坊 and 戰棋工坊: officer portraits, scene music and
 * (戰棋) map sprites. Uses the same local services as the main studio's 美術與音樂 page:
 * ComfyUI (MOSS for images, ACE-Step for music), Audio Studio songs and the shared asset
 * library on disk. Generated files go into the shared library; the work stores only their paths.
 */
import { type AsSongBrief, fetchAsSongs } from '../studio/integrations.ts';
import { loadServiceEndpoints } from '../studio/services.ts';
import { type DiskSharedAssetRecord, batchUploadDiskSharedAssets, fetchDiskSharedAssets, uploadDiskSharedAsset } from '../studio/sharedLibrary.ts';
import {
  BGM_OPTIONS,
  BGM_SCENE_NAMES,
  type BgmScene,
  BUILTIN_BACKGROUNDS,
  BUILTIN_ICONS,
  BUILTIN_SPRITES,
  BUILTIN_TERRAIN_HEX,
  DEFAULT_BGM,
  FIRE_OVERLAY_URL,
  PORTRAIT_OPTIONS,
  assetUrl,
  bgmFor,
  defaultSpriteForUnit,
  portraitUrl,
} from './assets.ts';
import { mountMossStation } from './mossStation.ts';

export interface PanelOfficer {
  id: string;
  name: string;
  portraitAssetId?: string;
  /** e.g. 君主・曹操軍, used in the prompt. */
  role?: string;
  stats?: { lead: number; war: number; int: number };
}

export interface PanelSprite {
  id: string;
  name: string;
  spriteAssetId?: string;
  /** cavalry / foot / archer / strategist … picks the prompt wording. */
  kind: string;
}

export interface AssetPanelModel {
  title: string;
  /** Era and art style for image prompts (editable). */
  artStyle: string;
  /** Instruments and mood for music prompts (editable). */
  musicStyle: string;
  officers: PanelOfficer[];
  bgm: Record<string, string> | undefined;
  scenes: BgmScene[];
  sprites?: PanelSprite[];
  customBackgrounds?: Record<string, string>;
  customTerrains?: Record<string, string>;
  customIcons?: Record<string, string>;
}

export interface AssetPanelActions {
  setPortrait(id: string, value: string | undefined): void;
  setBgm(scene: BgmScene, value: string | undefined): void;
  setSprite?(id: string, value: string | undefined): void;
  setBackground?(key: string, value: string | undefined): void;
  setTerrain?(key: string, value: string | undefined): void;
  setIcon?(key: string, value: string | undefined): void;
  setStyle(art: string, music: string): void;
  toast(msg: string): void;
}

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// ---------------- prompts (pure) ----------------

function archetype(o: PanelOfficer): string {
  const s = o.stats;
  if (!s) return 'a seasoned officer';
  if (s.war >= 85 && s.war >= s.int) return 'a fierce battle-hardened general in ornate armor';
  if (s.int >= 85) return 'a wise strategist in scholar robes';
  if (s.lead >= 85) return 'a commanding warlord in fine armor';
  return 'a seasoned officer in practical armor';
}

/** One head-and-shoulders portrait for MOSS. */
export function portraitPrompt(o: PanelOfficer, artStyle: string): { prompt: string; negative: string } {
  return {
    prompt: [
      `A single centered head-and-shoulders bust portrait of ${o.name}${o.role ? ` (${o.role})` : ''}, ${archetype(o)}.`,
      `Setting and style: ${artStyle}.`,
      'Painterly historical character illustration, expressive face, dramatic soft rim light, dark muted background, square composition.',
      'Strictly one person, no text, no name, no watermark, no frame, no border.',
    ].join(' '),
    negative: 'text, letters, watermark, multiple people, grid, collage, frame, border, blurry, deformed hands, modern clothing',
  };
}

const SPRITE_WORDS: Record<string, string> = {
  cavalry: 'cavalry rider on a horse',
  archer: 'archer squad with bows',
  strategist: 'strategist officer in robes with a feather fan',
  lord: 'mounted lord with a banner',
  bandit: 'bandit warriors with axes',
  foot: 'spear infantry squad',
};

/** One map sprite on a flat green screen (cut out in the browser afterwards). */
export function spritePrompt(s: PanelSprite, artStyle: string): { prompt: string; negative: string } {
  return {
    prompt: [
      `A single isolated top-down three-quarter view wargame miniature of a ${SPRITE_WORDS[s.kind] ?? SPRITE_WORDS.foot} (${s.name}), ${artStyle}.`,
      'Centered with generous margin, facing right, crisp hard edges, clean readable silhouette, even studio lighting.',
      'CRITICAL BACKGROUND: solid flat uniform chroma-key bright green (#00FF00), no shadows, no gradients, no scenery.',
      'No text, no green on the figure.',
    ].join(' '),
    negative: 'text, watermark, scenery, ground, shadow, gradient background, multiple units, grid, green clothing, cropped',
  };
}

const SCENE_MOOD: Record<BgmScene, { mood: string; bpm: number; key: string }> = {
  menu: { mood: 'majestic calm main theme, slow and grand', bpm: 80, key: 'D minor' },
  prep: { mood: 'tense preparation before battle, marching drums', bpm: 100, key: 'A minor' },
  map: { mood: 'strategic contemplation, steady and noble', bpm: 90, key: 'D minor' },
  battle: { mood: 'driving battle music, energetic percussion', bpm: 132, key: 'E minor' },
  siege: { mood: 'heavy siege battle, pounding war drums', bpm: 120, key: 'C minor' },
  boss: { mood: 'epic climactic final battle, intense and heroic', bpm: 144, key: 'D minor' },
  duel: { mood: 'one-on-one duel, sharp and urgent', bpm: 150, key: 'B minor' },
  victory: { mood: 'triumphant victory fanfare', bpm: 110, key: 'D major' },
  defeat: { mood: 'sorrowful lament after defeat, slow', bpm: 70, key: 'A minor' },
};

/** ACE-Step request for one scene. */
export function bgmRequest(scene: BgmScene, musicStyle: string, title: string) {
  const m = SCENE_MOOD[scene];
  return {
    tags: `${musicStyle}, ${m.mood}, instrumental, game soundtrack, loopable`,
    lyrics: '[Instrumental]',
    bpm: m.bpm,
    duration: scene === 'victory' || scene === 'defeat' ? 30 : 75,
    keyscale: m.key,
    savePrefix: `bgm_${scene}`,
    saveToShared: true,
    sharedLabel: `${title}・${BGM_SCENE_NAMES[scene]}`,
    sharedTags: ['battle-forge', scene, title],
  };
}

// ---------------- image helpers (browser) ----------------

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error('圖片讀不到'));
    img.src = src;
  });
}

/** Square crop (cover) and scale down, so portraits stay small in projects and exports. */
export async function squareThumb(src: string, size = 384, mime = 'image/jpeg'): Promise<string> {
  const img = await loadImg(src);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
  return c.toDataURL(mime, 0.9);
}

/** Remove a flat green screen, crop to the figure and fit it into a transparent square. */
export async function chromaKeySprite(src: string, size = 96): Promise<string> {
  const img = await loadImg(src);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h);
  const px = d.data;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const gr = px[i + 1];
    const b = px[i + 2];
    const greenness = gr - Math.max(r, b);
    if (greenness > 60 && gr > 90) px[i + 3] = 0;
    else {
      if (greenness > 15) {
        // Soften the green fringe and pull the spill out.
        px[i + 3] = Math.max(0, 255 - greenness * 3);
        px[i + 1] = Math.max(r, b);
      }
      const p = i / 4;
      const x = p % w;
      const y = (p - x) / w;
      if (px[i + 3] > 40) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  g.putImageData(d, 0, 0);
  if (x1 < 0) throw new Error('去背後沒有剩下東西，背景可能不是純綠');
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const k = (size * 0.92) / Math.max(bw, bh);
  out.getContext('2d')!.drawImage(c, x0, y0, bw, bh, (size - bw * k) / 2, (size - bh * k) / 2, bw * k, bh * k);
  return out.toDataURL('image/png');
}

/** Slice a 2x2 / 3x3 / 4x4 portrait contact sheet into individual square PNG data URIs (with 2.5% inner trim). */
function slicePortraitGridFile(file: File, gridSize: 2 | 3 | 4, prefix: string): Promise<Array<{ label: string; dataUri: string; tags: string[] }>> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const cellW = img.naturalWidth / gridSize;
        const cellH = img.naturalHeight / gridSize;
        const trimX = cellW * 0.025;
        const trimY = cellH * 0.025;
        const outSize = 256;
        const canvas = document.createElement('canvas');
        canvas.width = outSize;
        canvas.height = outSize;
        const g = canvas.getContext('2d');
        if (!g) throw new Error('無法建立 Canvas 切圖環境');
        const results: Array<{ label: string; dataUri: string; tags: string[] }> = [];
        const cleanPrefix = prefix.trim() || file.name.replace(/\.[^.]+$/, '') || '頭像';
        let seq = 1;
        for (let r = 0; r < gridSize; r += 1) {
          for (let c = 0; c < gridSize; c += 1) {
            g.clearRect(0, 0, outSize, outSize);
            g.drawImage(
              img,
              c * cellW + trimX,
              r * cellH + trimY,
              Math.max(1, cellW - trimX * 2),
              Math.max(1, cellH - trimY * 2),
              0,
              0,
              outSize,
              outSize,
            );
            results.push({
              label: `${cleanPrefix}_${String(seq).padStart(2, '0')}.png`,
              dataUri: canvas.toDataURL('image/png'),
              tags: ['battle-forge', 'grid-slice', cleanPrefix],
            });
            seq += 1;
          }
        }
        URL.revokeObjectURL(url);
        resolve(results);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('無法載入圖片進行切圖'));
    };
    img.src = url;
  });
}

// ---------------- panel ----------------

type Picker =
  | { kind: 'portrait'; id: string }
  | { kind: 'sprite'; id: string }
  | { kind: 'background'; key: string }
  | { kind: 'terrain'; key: string }
  | { kind: 'icon'; key: string }
  | { kind: 'bgm'; scene: BgmScene }
  | null;

const st = {
  busy: new Set<string>(),
  msg: '',
  batch: null as { done: number; total: number; stop: boolean } | null,
  picker: null as Picker,
  pickerQuery: '',
  portraitFilter: 'all' as 'all' | 'missing' | 'unbound' | 'bound',
  spriteFilter: 'all' as 'all' | 'unbound' | 'bound',
  autoMode: 'missing' as 'missing' | 'unbound',
  gridSize: 3 as 2 | 3 | 4,
  gridPrefix: '三國武將',
  autoFilter: 'three_kingdoms',
  useLlmPrompt: true,
  refWork: '',
  library: null as DiskSharedAssetRecord[] | null,
  songs: null as AsSongBrief[] | null,
  playing: null as HTMLAudioElement | null,
  playingKey: '',
};

const endpoints = () => loadServiceEndpoints();

/** Ask local/configured LLM to write a rich character-specific English portrait prompt before image generation. */
async function buildPortraitPromptWithLlm(
  o: PanelOfficer,
  workTitle: string,
  artStyle: string,
  refWork: string,
): Promise<{ prompt: string; negative: string; usedLlm: boolean }> {
  const fallback = portraitPrompt(o, artStyle);
  const s = o.stats;
  const statText = s ? `統率 ${s.lead}、武力 ${s.war}、智力 ${s.int}` : '未指定';
  const req = [
    `Write ONE detailed English image-generation prompt (single paragraph, ~70-120 words, no markdown, no quotes, no preamble) for a centered square head-and-shoulders bust portrait.`,
    `Character name: ${o.name}`,
    `Work / Scenario title: ${workTitle}`,
    o.role ? `Role / Faction: ${o.role}` : '',
    `Stats hint: ${statText}`,
    `World / Art style: ${artStyle}`,
    refWork.trim() ? `Reference work / visual style inspiration (capture its aesthetic tone without naming copyrighted characters or logos): ${refWork.trim()}` : '',
    `Describe concrete age, facial features, expression, eyes, beard/hairstyle, historically or genre-appropriate headgear/armor/robes, lighting (dramatic soft rim light), and a dark muted low-distraction background suitable for a game portrait UI. Strictly one person, no text, no watermark, no border.`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const res = await fetch('./api/ai/llm-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: req,
        systemPrompt: 'Output only one English image-generation prompt paragraph. Do not include labels, markdown, quotes, or explanations.',
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; content?: string };
    const text = (data.content ?? '').replace(/^```[\w]*\s*/i, '').replace(/\s*```$/i, '').replace(/^["']|["']$/g, '').trim();
    if (res.ok && data.ok && text.length >= 25) {
      return { prompt: text, negative: fallback.negative, usedLlm: true };
    }
  } catch {
    // Graceful fallback when LLM service is offline
  }
  return { ...fallback, usedLlm: false };
}

async function comfyImage(prompt: string, negative: string, width: number, height: number, prefix: string): Promise<string> {
  const res = await fetch('./api/integrations/comfy-generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ comfyUrl: endpoints().comfyUrl, prompt, negative, width, height, quality: 'turbo', savePrefix: prefix }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; dataUri?: string; error?: string };
  if (!res.ok || !data.ok || !data.dataUri) throw new Error(data.error || `ComfyUI 沒有回應（HTTP ${res.status}）`);
  return data.dataUri;
}

/** Keep a generated or uploaded file in the shared library; fall back to embedding it when there is no server. */
async function keep(category: 'portraits' | 'sprites', label: string, dataUri: string, tags: string[]): Promise<string> {
  const item = await uploadDiskSharedAsset(category, label, dataUri, tags);
  return item?.uri ?? dataUri;
}

/** The panel on screen: async work (ComfyUI, batches) always reads and writes the latest one. */
let cur: { root: HTMLElement; model: AssetPanelModel; act: AssetPanelActions };
const remount = () => {
  if (cur.root.isConnected) mountAssetPanel(cur.root, cur.model, cur.act);
};

export function mountAssetPanel(root: HTMLElement, model: AssetPanelModel, act: AssetPanelActions) {
  cur = { root, model, act };
  const boundPortraits = model.officers.filter((o) => !!o.portraitAssetId);
  const builtinPortraits = model.officers.filter((o) => !o.portraitAssetId && !!portraitUrl(o));
  const missing = model.officers.filter((o) => !portraitUrl(o));
  const unboundPortraits = model.officers.filter((o) => !o.portraitAssetId);
  const filteredOfficers = model.officers.filter((o) => {
    if (st.portraitFilter === 'missing') return !portraitUrl(o);
    if (st.portraitFilter === 'unbound') return !o.portraitAssetId;
    if (st.portraitFilter === 'bound') return !!o.portraitAssetId;
    return true;
  });
  const card = (o: PanelOfficer) => {
    const url = portraitUrl(o);
    const isBound = !!o.portraitAssetId;
    const badge = isBound
      ? '<i class="ap-badge ap-bound">已綁定</i>'
      : url
        ? '<i class="ap-badge ap-builtin">內建預設</i>'
        : '<i class="ap-badge ap-miss">缺圖</i>';
    const busy = st.busy.has(`p:${o.id}`);
    return `<div class="ap-card ${isBound ? 'is-bound' : url ? 'is-builtin' : 'is-miss'}">
      <div class="ap-face">${url ? `<img src="${esc(url)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('small'),{textContent:'圖片讀不到'}))">` : `<span>${esc(o.name.slice(0, 1))}</span>`}${badge}${busy ? '<i class="ap-spin">產生中…</i>' : ''}</div>
      <div class="ap-name" title="${esc(o.role ?? '')}">${esc(o.name)}</div>
      <div class="ap-btns"><button data-ap="gen-p" data-id="${esc(o.id)}" ${busy ? 'disabled' : ''} title="用 ComfyUI 產生">🎨</button><button data-ap="pick-p" data-id="${esc(o.id)}" title="從素材庫或內建挑">📁</button><button data-ap="up-p" data-id="${esc(o.id)}" title="上傳圖片">⬆</button><button data-ap="clr-p" data-id="${esc(o.id)}" ${o.portraitAssetId ? '' : 'disabled'} title="清除綁定">✕</button></div></div>`;
  };
  const bgmRow = (scene: BgmScene) => {
    const v = model.bgm?.[scene] ?? '';
    const url = bgmFor(model.bgm, scene);
    const label = !v ? '預設（內建東方戰陣）' : v === 'none' ? '無' : (BGM_OPTIONS.find(([x]) => x === v)?.[1] ?? st.library?.find((x) => x.uri === v)?.label ?? st.songs?.find((x) => x.proxyAudioUrl === v)?.title ?? decodeURIComponent(v.split(/[/=]/).pop() ?? v));
    const busy = st.busy.has(`b:${scene}`);
    return `<tr><td>${BGM_SCENE_NAMES[scene]}</td><td class="ap-track">${esc(label)}</td>
      <td class="ap-btns">${url ? `<button data-ap="play" data-url="${esc(url)}">${st.playingKey === url ? '■' : '▶'}</button>` : ''}
      <button data-ap="pick-b" data-scene="${scene}">選曲</button><button data-ap="gen-b" data-scene="${scene}" ${busy ? 'disabled' : ''}>${busy ? '作曲中…' : '🎵 AI 作曲'}</button>
      <button data-ap="clr-b" data-scene="${scene}" ${v ? '' : 'disabled'}>預設</button></td></tr>`;
  };
  const allSprites = model.sprites ?? [];
  const boundSprites = allSprites.filter((s) => !!s.spriteAssetId);
  const builtinSprites = allSprites.filter((s) => !s.spriteAssetId && !!assetUrl(defaultSpriteForUnit({ id: s.id, line: s.kind, moveType: s.kind })));
  const missingSprites = allSprites.filter((s) => !s.spriteAssetId && !assetUrl(defaultSpriteForUnit({ id: s.id, line: s.kind, moveType: s.kind })));
  const filteredSprites = allSprites.filter((s) => {
    if (st.spriteFilter === 'unbound') return !s.spriteAssetId;
    if (st.spriteFilter === 'bound') return !!s.spriteAssetId;
    return true;
  });
  const spriteCard = (s: PanelSprite) => {
    const customUrl = assetUrl(s.spriteAssetId);
    const defaultUrl = assetUrl(defaultSpriteForUnit({ id: s.id, line: s.kind, moveType: s.kind }));
    const url = customUrl ?? defaultUrl;
    const isBound = !!s.spriteAssetId;
    const badge = isBound
      ? '<i class="ap-badge ap-bound">已綁定</i>'
      : url
        ? '<i class="ap-badge ap-builtin">內建預設</i>'
        : '<i class="ap-badge ap-miss">色塊</i>';
    const busy = st.busy.has(`s:${s.id}`);
    return `<div class="ap-card ap-sprite ${isBound ? 'is-bound' : url ? 'is-builtin' : 'is-miss'}">
      <div class="ap-face ap-checker">${url ? `<img src="${esc(url)}" alt="">` : '<span>色塊</span>'}${badge}${busy ? '<i class="ap-spin">產生中…</i>' : ''}</div>
      <div class="ap-name">${esc(s.name)}</div>
      <div class="ap-btns"><button data-ap="gen-s" data-id="${esc(s.id)}" ${busy ? 'disabled' : ''} title="ComfyUI 產生（綠幕自動去背）">🎨</button><button data-ap="pick-s" data-id="${esc(s.id)}" title="從素材庫或內建挑">📁</button><button data-ap="up-s" data-id="${esc(s.id)}" title="上傳（透明 PNG，例如 Sprite Forge 的輸出）">⬆</button><button data-ap="clr-s" data-id="${esc(s.id)}" ${s.spriteAssetId ? '' : 'disabled'} title="清除綁定">✕</button></div></div>`;
  };
  const autoTargetCount = st.autoMode === 'unbound' ? unboundPortraits.length : missing.length;
  const builtinGallery = () => {
    const miniCard = (
      kind: 'terrain' | 'background' | 'icon',
      key: string,
      defaultUrl: string,
      boundUrl: string | undefined,
      checker = false,
    ) => {
      const url = boundUrl ?? defaultUrl;
      const isBound = !!boundUrl;
      const badge = isBound
        ? '<i class="ap-badge ap-bound">已綁定</i>'
        : '<i class="ap-badge ap-builtin">內建預設</i>';
      const pickAct = kind === 'terrain' ? 'pick-t' : kind === 'background' ? 'pick-bg' : 'pick-i';
      const clrAct = kind === 'terrain' ? 'clr-t' : kind === 'background' ? 'clr-bg' : 'clr-i';
      return `<div class="ap-mini ${isBound ? 'is-bound' : ''}">
        <div class="ap-mini-img ${checker ? 'ap-checker' : ''}" style="position:relative">
          <img src="${esc(url)}" alt="" loading="lazy" onerror="this.style.opacity='0.25'">${badge}
        </div>
        <div class="ap-mini-lbl" title="${esc(key)}">${esc(key)}</div>
        <div class="ap-btns" style="margin-top:3px">
          <button data-ap="${pickAct}" data-id="${esc(key)}" title="從全區共用素材庫選取綁定">📁</button>
          <button data-ap="${clrAct}" data-id="${esc(key)}" ${isBound ? '' : 'disabled'} title="清除自訂綁定，回復內建預設">✕</button>
        </div>
      </div>`;
    };
    const previewTile = (label: string, url: string, checker = false) =>
      `<div class="ap-mini"><div class="ap-mini-img ${checker ? 'ap-checker' : ''}"><img src="${esc(url)}" alt="" loading="lazy" onerror="this.style.opacity='0.25'"></div><div class="ap-mini-lbl" title="${esc(label)}">${esc(label)}</div></div>`;
    const libItems = st.library ?? [];
    const libBgs = libItems.filter((it) => it.category === 'backgrounds' && !(it.tags ?? []).includes('terrain')).slice(-12).reverse();
    const libTerrains = libItems.filter((it) => it.category === 'backgrounds' && (it.tags ?? []).includes('terrain')).slice(-16).reverse();
    const libIcons = libItems.filter((it) => it.category === 'sprites' && (it.tags ?? []).includes('icon')).slice(-16).reverse();
    const sharedBlock =
      libBgs.length || libTerrains.length || libIcons.length
        ? `<div class="box" style="border-color:#4b6b53"><h3>全區共用素材庫・最新產出<span class="muted" style="font-weight:400">（背景 ${libBgs.length}・地形磚 ${libTerrains.length}・圖示 ${libIcons.length}）</span><span class="grow"></span>
            <button data-ap="apply-lib-all" class="moss-primary" title="依檔名／順序將最新產出的背景、地形磚與圖示一鍵綁定覆寫進目前專案">⚡ 一鍵全部覆寫進本專案</button></h3>
            <div class="muted" style="font-size:12px;margin-bottom:8px">以下為剛剛透過 MOSS 工作站存入共用庫的素材；點上方按鈕可一次全部覆寫進本專案，也可個別點下面按鈕或單張卡片上的 <strong>📁</strong> 微調。</div>
            ${libBgs.length ? `<h4>最新背景圖（${libBgs.length}） <button data-ap="apply-lib-bg" style="font-size:12px;padding:2px 8px">⚡ 一鍵覆寫背景</button></h4><div class="ap-minis ap-minis-wide">${libBgs.map((it) => previewTile(it.label, it.uri)).join('')}</div>` : ''}
            ${libTerrains.length ? `<h4>最新地形磚（${libTerrains.length}） <button data-ap="apply-lib-terrain" style="font-size:12px;padding:2px 8px">⚡ 一鍵覆寫地形磚</button></h4><div class="ap-minis">${libTerrains.map((it) => previewTile(it.label, it.uri)).join('')}</div>` : ''}
            ${libIcons.length ? `<h4>最新圖示（${libIcons.length}） <button data-ap="apply-lib-icon" style="font-size:12px;padding:2px 8px">⚡ 一鍵覆寫圖示</button></h4><div class="ap-minis">${libIcons.map((it) => previewTile(it.label, it.uri, true)).join('')}</div>` : ''}
          </div>`
        : '';
    const terrainKeys = [...Object.keys(BUILTIN_TERRAIN_HEX), 'fire_overlay'];
    const bgKeys = Object.keys(BUILTIN_BACKGROUNDS);
    const iconKeys = Object.keys(BUILTIN_ICONS);
    const terrainItems = [
      ...Object.entries(BUILTIN_TERRAIN_HEX).map(([k, u]) => miniCard('terrain', k, u, model.customTerrains?.[k], true)),
      miniCard('terrain', 'fire_overlay', FIRE_OVERLAY_URL, model.customTerrains?.fire_overlay, true),
    ];
    const bgItems = Object.entries(BUILTIN_BACKGROUNDS).map(([k, u]) => miniCard('background', k, u, model.customBackgrounds?.[k]));
    const iconItems = Object.entries(BUILTIN_ICONS).map(([k, u]) => miniCard('icon', k, u, model.customIcons?.[k], true));
    const boundT = terrainKeys.filter((k) => !!model.customTerrains?.[k]).length;
    const boundBg = bgKeys.filter((k) => !!model.customBackgrounds?.[k]).length;
    const boundI = iconKeys.filter((k) => !!model.customIcons?.[k]).length;
    return `${sharedBlock}<div class="box"><h3>地形磚・背景・圖示（可綁定覆寫）<span class="muted" style="font-weight:400">（已綁定：地形 ${boundT}／${terrainKeys.length}・背景 ${boundBg}／${bgKeys.length}・圖示 ${boundI}／${iconKeys.length}）</span></h3>
      <div class="muted" style="font-size:12px;margin-bottom:8px">每張卡片都可以按 <strong>📁</strong> 從全區共用素材庫選取綁定到本專案，或按 <strong>✕</strong> 清除回復 <code>public/assets/builtin/</code> 內建預設。</div>
      <h4>六角地形磚與疊層（${terrainItems.length}）</h4>
      <div class="ap-minis">${terrainItems.join('')}</div>
      <h4>背景圖（${bgItems.length}）</h4>
      <div class="ap-minis ap-minis-wide">${bgItems.join('')}</div>
      <h4>寶物・道具・計策圖示（${iconItems.length}）</h4>
      <div class="ap-minis">${iconItems.join('')}</div></div>`;
  };

  root.innerHTML = `${STYLE}
    <div class="box"><h3>風格<span class="grow"></span><span class="muted" style="font-weight:400">ComfyUI ${esc(endpoints().comfyUrl)}・Audio Studio ${esc(endpoints().asUrl)}</span></h3>
      <div class="form"><label class="wide">畫面的時代與畫風（寫進每張圖的提示詞）<input data-ap-style="art" value="${esc(model.artStyle)}"></label>
      <label class="wide">音樂的樂器與氣氛（寫進每首曲子的提示詞）<input data-ap-style="music" value="${esc(model.musicStyle)}"></label></div>
      ${st.msg ? `<div class="ap-msg">${esc(st.msg)}</div>` : ''}</div>
    <div data-ap-moss-station></div>
    <div class="box"><h3>武將頭像<span class="muted" style="font-weight:400">（已綁定 ${boundPortraits.length}・內建預設 ${builtinPortraits.length}・缺圖 ${missing.length} ／ 共 ${model.officers.length}）</span><span class="grow"></span>
      <button data-ap="up-multi-p" title="一次上傳多張頭像到全區共用素材庫">📂 批次上傳</button>
      ${st.batch ? `<span>批次 ${st.batch.done}／${st.batch.total}</span><button data-ap="stop">停止</button>` : `<button data-ap="batch" ${missing.length ? '' : 'disabled'}>🎨 產生全部缺少的（${missing.length}）</button>`}</h3>
      <div class="ap-filters">
        <span>篩選：</span>
        <button data-ap="pf" data-val="all" class="${st.portraitFilter === 'all' ? 'on' : ''}">全部（${model.officers.length}）</button>
        <button data-ap="pf" data-val="missing" class="${st.portraitFilter === 'missing' ? 'on' : ''}">缺圖（${missing.length}）</button>
        <button data-ap="pf" data-val="unbound" class="${st.portraitFilter === 'unbound' ? 'on' : ''}">未綁定（${unboundPortraits.length}）</button>
        <button data-ap="pf" data-val="bound" class="${st.portraitFilter === 'bound' ? 'on' : ''}">已綁定（${boundPortraits.length}）</button>
      </div>
      <div class="ap-toolbar">
        <span>✂ 網格切圖匯入：</span>
        <select data-ap-grid-size>
          <option value="2" ${st.gridSize === 2 ? 'selected' : ''}>2×2（4 張）</option>
          <option value="3" ${st.gridSize === 3 ? 'selected' : ''}>3×3（9 張）</option>
          <option value="4" ${st.gridSize === 4 ? 'selected' : ''}>4×4（16 張）</option>
        </select>
        <input data-ap-grid-prefix value="${esc(st.gridPrefix)}" placeholder="前綴名稱（如 三國武將）" style="width:140px">
        <button data-ap="slice-grid">選擇拼貼圖並自動裁切</button>
      </div>
      <div class="ap-toolbar">
        <span>🪄 自動補齊：</span>
        <select data-ap-auto-mode>
          <option value="missing" ${st.autoMode === 'missing' ? 'selected' : ''}>僅補缺圖（${missing.length}）</option>
          <option value="unbound" ${st.autoMode === 'unbound' ? 'selected' : ''}>補所有未綁定（含內建預設 ${unboundPortraits.length}）</option>
        </select>
        <input data-ap-auto-filter value="${esc(st.autoFilter)}" placeholder="關鍵字篩選（如 three_kingdoms，留空＝全部）" style="width:220px">
        <button data-ap="auto-assign" ${autoTargetCount ? '' : 'disabled'}>從共用庫自動填入（${autoTargetCount} 位）</button>
      </div>
      <div class="ap-toolbar">
        <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
          <input type="checkbox" data-ap-llm-prompt ${st.useLlmPrompt ? 'checked' : ''}> ✨ 單張 🎨 產圖前先用 AI 寫 Prompt（帶入人名／作品名／能力值）
        </label>
        <input data-ap-ref-work value="${esc(st.refWork)}" placeholder="參考作品／風格（如：信長之野望、FFT、聖火降魔錄）" style="flex:1;min-width:220px">
      </div>
      <div class="muted" style="font-size:12px;margin-bottom:8px">🎨 用 ComfyUI（MOSS）畫一張；📁 從全區共用素材庫或內建頭像挑（支援關鍵字篩選與「已使用」標記）；⬆ 上傳自己的圖。切圖／上傳／產生的圖會直接存進全區共用素材庫。</div>
      <div class="ap-grid">${filteredOfficers.length ? filteredOfficers.map(card).join('') : '<div class="muted" style="grid-column:1/-1;padding:12px 0">此篩選條件下沒有符合的武將。</div>'}</div></div>
    <div class="box"><h3>背景音樂</h3>
      <div class="muted" style="font-size:12px;margin-bottom:8px">選曲：內建曲、共用素材庫的曲子、Audio Studio 的歌；🎵 用 ComfyUI（ACE-Step）依上面的風格作一首，自動存進共用素材庫。</div>
      <table class="ap-bgm"><tbody>${model.scenes.map(bgmRow).join('')}</tbody></table></div>
    ${
      model.sprites
        ? `<div class="box"><h3>地圖小人（兵種）<span class="muted" style="font-weight:400">（已綁定 ${boundSprites.length}・內建預設 ${builtinSprites.length}・色塊 ${missingSprites.length} ／ 共 ${allSprites.length}）</span></h3>
      <div class="ap-filters">
        <span>篩選：</span>
        <button data-ap="sf" data-val="all" class="${st.spriteFilter === 'all' ? 'on' : ''}">全部（${allSprites.length}）</button>
        <button data-ap="sf" data-val="unbound" class="${st.spriteFilter === 'unbound' ? 'on' : ''}">未綁定（${allSprites.length - boundSprites.length}）</button>
        <button data-ap="sf" data-val="bound" class="${st.spriteFilter === 'bound' ? 'on' : ''}">已綁定（${boundSprites.length}）</button>
      </div>
      <div class="muted" style="font-size:12px;margin-bottom:8px">未指定時預設套用對應的內建兵種圖。🎨 會請 ComfyUI 畫一張綠幕圖，再在瀏覽器自動去背、縮成 96×96；也可以上傳 Sprite Forge 輸出的透明 PNG。</div>
      <div class="ap-grid">${filteredSprites.length ? filteredSprites.map(spriteCard).join('') : '<div class="muted" style="grid-column:1/-1;padding:12px 0">此篩選條件下沒有符合的兵種。</div>'}</div></div>`
        : ''
    }
    ${builtinGallery()}
    ${pickerHtml(model)}
    <input type="file" accept="image/*" data-ap-file hidden>
    <input type="file" accept="image/*" multiple data-ap-multi-file hidden>
    <input type="file" accept="image/*" data-ap-grid-file hidden>`;

  const mossHost = root.querySelector<HTMLElement>('[data-ap-moss-station]');
  if (mossHost) {
    mountMossStation(
      mossHost,
      { title: model.title, officers: model.officers, sprites: model.sprites },
      {
        setPortrait: act.setPortrait,
        setSprite: act.setSprite,
        setBackground: act.setBackground,
        setTerrain: act.setTerrain,
        setIcon: act.setIcon,
        onLibraryChanged: () => {
          st.library = null;
          void loadLibrary(false).then(() => {
            if (root.isConnected) mountAssetPanel(root, model, act);
          });
        },
        toast: act.toast,
      },
    );
  }

  root.onclick = (e) => void onClick(e);
  root.oninput = (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.apPickerQuery !== undefined) {
      st.pickerQuery = el.value;
      const bodyEl = root.querySelector('.ap-picker-body');
      if (bodyEl) bodyEl.innerHTML = pickerBodyHtml();
    } else if (el.dataset.apGridPrefix !== undefined) {
      st.gridPrefix = el.value;
    } else if (el.dataset.apAutoFilter !== undefined) {
      st.autoFilter = el.value;
    } else if (el.dataset.apRefWork !== undefined) {
      st.refWork = el.value;
    }
  };
  root.onchange = (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.dataset.apStyle) {
      const art = el.dataset.apStyle === 'art' ? el.value : model.artStyle;
      const music = el.dataset.apStyle === 'music' ? el.value : model.musicStyle;
      act.setStyle(art, music);
    } else if (el.dataset.apGridSize !== undefined) {
      const n = Number(el.value);
      st.gridSize = n === 2 || n === 4 ? n : 3;
    } else if (el.dataset.apAutoMode !== undefined) {
      st.autoMode = el.value === 'unbound' ? 'unbound' : 'missing';
      remount();
    } else if (el.dataset.apLlmPrompt !== undefined) {
      st.useLlmPrompt = (el as HTMLInputElement).checked;
    }
  };

  async function onClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ap]');
    if (!b) return;
    const a = b.dataset.ap!;
    const id = b.dataset.id ?? '';
    const scene = b.dataset.scene as BgmScene;
    const o = cur.model.officers.find((x) => x.id === id);
    const sp = cur.model.sprites?.find((x) => x.id === id);
    switch (a) {
      case 'pf':
        st.portraitFilter = (b.dataset.val as typeof st.portraitFilter) ?? 'all';
        return remount();
      case 'sf':
        st.spriteFilter = (b.dataset.val as typeof st.spriteFilter) ?? 'all';
        return remount();
      case 'gen-p':
        if (o) await genPortrait(o);
        return;
      case 'batch':
        return void batch();
      case 'stop':
        if (st.batch) st.batch.stop = true;
        return;
      case 'clr-p':
        return cur.act.setPortrait(id, undefined);
      case 'up-p':
      case 'up-s':
        return upload(a === 'up-p' ? 'portrait' : 'sprite', id);
      case 'up-multi-p':
        return uploadMultiPortraits();
      case 'slice-grid':
        return sliceGridPortraits();
      case 'auto-assign':
        return void autoAssignPortraits();
      case 'apply-lib-all':
        return applyLatestShared('all');
      case 'apply-lib-bg':
        return applyLatestShared('bg');
      case 'apply-lib-terrain':
        return applyLatestShared('terrain');
      case 'apply-lib-icon':
        return applyLatestShared('icon');
      case 'pick-p':
      case 'pick-s':
      case 'pick-t':
      case 'pick-bg':
      case 'pick-i':
      case 'pick-b':
        st.picker =
          a === 'pick-b'
            ? { kind: 'bgm', scene }
            : a === 'pick-p'
              ? { kind: 'portrait', id }
              : a === 'pick-s'
                ? { kind: 'sprite', id }
                : a === 'pick-t'
                  ? { kind: 'terrain', key: id }
                  : a === 'pick-bg'
                    ? { kind: 'background', key: id }
                    : { kind: 'icon', key: id };
        remount();
        await loadLibrary(a === 'pick-b');
        return remount();
      case 'close':
        // Clicks inside the dialog bubble up to the backdrop: only the backdrop itself or a 關閉 button closes it.
        if (b.classList.contains('ap-modal') && e.target !== b) return;
        st.picker = null;
        return remount();
      case 'use': {
        const v = b.dataset.value ?? '';
        const p = st.picker;
        st.picker = null;
        if (!p) return;
        if (p.kind === 'portrait') cur.act.setPortrait(p.id, v || undefined);
        else if (p.kind === 'sprite') cur.act.setSprite?.(p.id, v || undefined);
        else if (p.kind === 'terrain') cur.act.setTerrain?.(p.key, v || undefined);
        else if (p.kind === 'background') cur.act.setBackground?.(p.key, v || undefined);
        else if (p.kind === 'icon') cur.act.setIcon?.(p.key, v || undefined);
        else cur.act.setBgm(p.scene, v || undefined);
        return;
      }
      case 'gen-s':
        if (sp) await genSprite(sp);
        return;
      case 'clr-s':
        return cur.act.setSprite?.(id, undefined);
      case 'clr-t':
        return cur.act.setTerrain?.(id, undefined);
      case 'clr-bg':
        return cur.act.setBackground?.(id, undefined);
      case 'clr-i':
        return cur.act.setIcon?.(id, undefined);
      case 'gen-b':
        return void genBgm(scene);
      case 'clr-b':
        return cur.act.setBgm(scene, undefined);
      case 'play':
        return play(b.dataset.url ?? '');
    }
  }

  async function loadLibrary(music: boolean) {
    if (st.library === null) st.library = (await fetchDiskSharedAssets()) ?? [];
    if (music && st.songs === null) {
      const r = await fetchAsSongs(endpoints().asUrl);
      st.songs = r.online ? r.songs : [];
    }
  }

  function applyLatestShared(scope: 'all' | 'bg' | 'terrain' | 'icon') {
    const lib = st.library ?? [];
    let countBg = 0;
    let countT = 0;
    let countI = 0;
    if ((scope === 'all' || scope === 'bg') && cur.act.setBackground) {
      const bgs = lib.filter((it) => it.category === 'backgrounds' && !(it.tags ?? []).includes('terrain'));
      const keys = Object.keys(BUILTIN_BACKGROUNDS).sort((a, b) => b.length - a.length);
      const picked = new Map<string, string>();
      for (const it of bgs) {
        const lower = `${it.label} ${(it.tags ?? []).join(' ')}`.toLowerCase();
        const hit = keys.find((k) => lower.includes(k.toLowerCase()));
        if (hit) picked.set(hit, it.uri);
      }
      for (const [k, uri] of picked) {
        cur.act.setBackground(k, uri);
        countBg += 1;
      }
    }
    if ((scope === 'all' || scope === 'terrain') && cur.act.setTerrain) {
      const ts = lib.filter((it) => it.category === 'backgrounds' && (it.tags ?? []).includes('terrain'));
      const keys = [...Object.keys(BUILTIN_TERRAIN_HEX), 'fire_overlay'].sort((a, b) => b.length - a.length);
      const picked = new Map<string, string>();
      for (const it of ts) {
        const lower = it.label.toLowerCase();
        const hit = keys.find((k) => lower.includes(k.toLowerCase()));
        if (hit) picked.set(hit, it.uri);
      }
      for (const [k, uri] of picked) {
        cur.act.setTerrain(k, uri);
        countT += 1;
      }
    }
    if ((scope === 'all' || scope === 'icon') && cur.act.setIcon) {
      const icons = lib.filter((it) => it.category === 'sprites' && (it.tags ?? []).includes('icon')).slice(-16);
      const slots = Object.keys(BUILTIN_ICONS);
      const matched = new Map<string, string>();
      for (const it of icons) {
        const lower = it.label.toLowerCase();
        const exact = slots.find((k) => lower.includes(k.toLowerCase()));
        if (exact) matched.set(exact, it.uri);
      }
      if (matched.size > 0) {
        for (const [k, uri] of matched) {
          cur.act.setIcon(k, uri);
          countI += 1;
        }
      } else {
        for (let i = 0; i < Math.min(icons.length, slots.length); i += 1) {
          cur.act.setIcon(slots[i], icons[i].uri);
          countI += 1;
        }
      }
    }
    const parts = [
      countBg ? `背景 ${countBg}` : '',
      countT ? `地形 ${countT}` : '',
      countI ? `圖示 ${countI}` : '',
    ].filter(Boolean);
    cur.act.toast(parts.length ? `⚡ 已一鍵覆寫綁定：${parts.join('・')}` : '共用素材庫中沒有可自動對應的新素材');
  }

  async function genPortrait(o: PanelOfficer): Promise<boolean> {
    st.busy.add(`p:${o.id}`);
    st.msg = st.useLlmPrompt
      ? `✨ 先請 AI（LLM）依「${o.name}」／「${cur.model.title}」${st.refWork.trim() ? `／「${st.refWork.trim()}」` : ''} 撰寫繪圖 Prompt…`
      : `請 ComfyUI 畫 ${o.name}…（第一次載入模型約 20～40 秒）`;
    remount();
    try {
      const p = st.useLlmPrompt
        ? await buildPortraitPromptWithLlm(o, cur.model.title, cur.model.artStyle, st.refWork)
        : { ...portraitPrompt(o, cur.model.artStyle), usedLlm: false };
      if (st.useLlmPrompt) {
        st.msg = p.usedLlm
          ? `🎨 AI Prompt 完成，送交 ComfyUI 繪製 ${o.name}…（${p.prompt.slice(0, 90)}…）`
          : `⚠️ LLM 未回應，改用內建規則送交 ComfyUI 繪製 ${o.name}…`;
        remount();
      }
      const raw = await comfyImage(p.prompt, p.negative, 768, 768, `portrait_${o.id}`);
      const thumb = await squareThumb(raw, 384);
      const uri = await keep('portraits', `${cur.model.title}・${o.name}`, thumb, ['battle-forge', cur.model.title, ...(p.usedLlm ? ['llm-prompt'] : [])]);
      st.msg = `${o.name} 的頭像完成${p.usedLlm ? '（AI 客製 Prompt）' : ''}${uri.startsWith('data:') ? '（伺服器沒有接共用素材庫，先存在作品裡）' : '，已存進共用素材庫'}`;
      st.busy.delete(`p:${o.id}`);
      cur.act.setPortrait(o.id, uri);
      return true;
    } catch (err) {
      st.busy.delete(`p:${o.id}`);
      st.msg = `${o.name}：${err instanceof Error ? err.message : String(err)}（請確認 ComfyUI 已啟動、伺服器的服務設定正確）`;
      remount();
      return false;
    }
  }

  async function batch() {
    const todo = cur.model.officers.filter((x) => !portraitUrl(x));
    st.batch = { done: 0, total: todo.length, stop: false };
    remount();
    for (const o of todo) {
      if (st.batch?.stop) break;
      const ok = await genPortrait(cur.model.officers.find((x) => x.id === o.id) ?? o);
      if (!ok) break;
      if (st.batch) st.batch.done++;
    }
    st.batch = null;
    remount();
  }

  async function genSprite(s: PanelSprite) {
    st.busy.add(`s:${s.id}`);
    st.msg = `請 ComfyUI 畫 ${s.name} 的地圖小人…`;
    remount();
    try {
      const p = spritePrompt(s, cur.model.artStyle);
      const raw = await comfyImage(p.prompt, p.negative, 768, 768, `sprite_${s.id}`);
      const cut = await chromaKeySprite(raw, 96);
      const uri = await keep('sprites', `${cur.model.title}・${s.name}`, cut, ['battle-forge', 'sprite', cur.model.title]);
      st.msg = `${s.name} 的地圖小人完成（已去背）`;
      st.busy.delete(`s:${s.id}`);
      cur.act.setSprite?.(s.id, uri);
    } catch (err) {
      st.busy.delete(`s:${s.id}`);
      st.msg = `${s.name}：${err instanceof Error ? err.message : String(err)}`;
      remount();
    }
  }

  async function genBgm(scene: BgmScene) {
    st.busy.add(`b:${scene}`);
    st.msg = `請 ComfyUI（ACE-Step）作「${BGM_SCENE_NAMES[scene]}」的曲子，約需 30～90 秒…`;
    remount();
    try {
      const res = await fetch('./api/integrations/comfy-bgm-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comfyUrl: endpoints().comfyUrl, ...bgmRequest(scene, cur.model.musicStyle, cur.model.title) }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; audioUrl?: string; error?: string };
      if (!res.ok || !data.ok || !data.audioUrl) throw new Error(data.error || `HTTP ${res.status}`);
      st.library = null;
      st.msg = `「${BGM_SCENE_NAMES[scene]}」作好了，已存進共用素材庫`;
      st.busy.delete(`b:${scene}`);
      cur.act.setBgm(scene, data.audioUrl);
    } catch (err) {
      st.busy.delete(`b:${scene}`);
      st.msg = `作曲失敗：${err instanceof Error ? err.message : String(err)}`;
      remount();
    }
  }

  function upload(kind: 'portrait' | 'sprite', id: string) {
    const input = root.querySelector<HTMLInputElement>('[data-ap-file]')!;
    input.onchange = async () => {
      const f = input.files?.[0];
      input.value = '';
      if (!f) return;
      const raw = await new Promise<string>((ok) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.readAsDataURL(f);
      });
      try {
        const name = kind === 'portrait' ? cur.model.officers.find((x) => x.id === id)?.name : cur.model.sprites?.find((x) => x.id === id)?.name;
        const data = kind === 'portrait' ? await squareThumb(raw, 384) : raw;
        const uri = await keep(kind === 'portrait' ? 'portraits' : 'sprites', `${cur.model.title}・${name ?? id}`, data, ['battle-forge', 'upload']);
        if (kind === 'portrait') cur.act.setPortrait(id, uri);
        else cur.act.setSprite?.(id, uri);
      } catch (err) {
        cur.act.toast(err instanceof Error ? err.message : String(err));
      }
    };
    input.click();
  }

  function uploadMultiPortraits() {
    const input = root.querySelector<HTMLInputElement>('[data-ap-multi-file]')!;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      input.value = '';
      if (!files.length) return;
      st.msg = `正在上傳 ${files.length} 張頭像到全區共用素材庫…`;
      remount();
      const items: Array<{ label: string; dataUri: string; tags: string[] }> = [];
      for (const f of files) {
        const raw = await new Promise<string>((ok) => {
          const r = new FileReader();
          r.onload = () => ok(String(r.result));
          r.readAsDataURL(f);
        });
        const thumb = await squareThumb(raw, 384);
        items.push({ label: f.name, dataUri: thumb, tags: ['battle-forge', 'upload', cur.model.title] });
      }
      const saved = await batchUploadDiskSharedAssets('portraits', items);
      if (saved && saved.length > 0) {
        st.library = [...saved, ...(st.library ?? [])];
        st.msg = `已批次上傳 ${saved.length} 張頭像到全區共用素材庫（可用上方「自動補齊缺圖」或點 📁 選取）`;
        cur.act.toast(`已批次上傳 ${saved.length} 張頭像`);
      } else {
        let count = 0;
        for (const it of items) {
          const up = await uploadDiskSharedAsset('portraits', it.label, it.dataUri, it.tags);
          if (up) {
            st.library = [up, ...(st.library ?? [])];
            count += 1;
          }
        }
        st.msg = count ? `已上傳 ${count} 張頭像到全區共用素材庫` : '批次上傳失敗，請確認本機伺服器已連線';
      }
      remount();
    };
    input.click();
  }

  function sliceGridPortraits() {
    const input = root.querySelector<HTMLInputElement>('[data-ap-grid-file]')!;
    input.onchange = async () => {
      const f = input.files?.[0];
      input.value = '';
      if (!f) return;
      try {
        const n = st.gridSize;
        st.msg = `正在將「${f.name}」裁切為 ${n}×${n}（${n * n} 張頭像）並存入全區共用素材庫…`;
        remount();
        const sliced = await slicePortraitGridFile(f, n, st.gridPrefix);
        const uploaded = await batchUploadDiskSharedAssets('portraits', sliced);
        if (uploaded && uploaded.length > 0) {
          st.library = [...uploaded, ...(st.library ?? [])];
          st.autoFilter = st.gridPrefix.trim() || st.autoFilter;
          st.msg = `✂ 切圖完成！已一次存入 ${uploaded.length} 張頭像，並將自動補齊篩選設為「${st.autoFilter}」`;
          cur.act.toast(`✂ 已切圖並存入 ${uploaded.length} 張頭像`);
        } else {
          st.msg = '切圖上傳失敗：請確認本機伺服器（studio_server.py）已啟動';
        }
      } catch (err) {
        st.msg = `切圖失敗：${err instanceof Error ? err.message : String(err)}`;
      }
      remount();
    };
    input.click();
  }

  async function autoAssignPortraits() {
    st.msg = '正在讀取全區共用素材庫並自動補齊缺圖…';
    remount();
    if (st.library === null) st.library = (await fetchDiskSharedAssets()) ?? [];
    const kw = st.autoFilter.trim().toLowerCase();
    const pool = (st.library ?? []).filter((x) => {
      if (x.category !== 'portraits') return false;
      if (!kw) return true;
      return `${x.label} ${(x.tags ?? []).join(' ')}`.toLowerCase().includes(kw);
    });
    if (!pool.length) {
      st.msg = kw ? `共用庫中找不到符合「${st.autoFilter}」的頭像，可清空篩選或先切圖匯入` : '共用素材庫中目前沒有頭像';
      return remount();
    }
    const used = new Set(cur.model.officers.map((o) => o.portraitAssetId).filter(Boolean));
    const fresh = pool.filter((x) => !used.has(x.uri));
    const order = fresh.length ? fresh : pool;
    const targets =
      st.autoMode === 'unbound'
        ? cur.model.officers.filter((o) => !o.portraitAssetId)
        : cur.model.officers.filter((o) => !portraitUrl(o));
    let assigned = 0;
    for (let i = 0; i < targets.length; i += 1) {
      const pick = order[i % order.length];
      cur.act.setPortrait(targets[i].id, pick.uri);
      assigned += 1;
    }
    st.msg = assigned ? `🪄 已從共用庫自動填入 ${assigned} 位${st.autoMode === 'unbound' ? '未綁定' : '缺圖'}武將（候選池 ${pool.length} 張${fresh.length ? `，優先使用未重複 ${fresh.length} 張` : ''}）` : `目前沒有${st.autoMode === 'unbound' ? '未綁定' : '缺圖'}武將`;
    cur.act.toast(st.msg);
    remount();
  }

  function play(url: string) {
    st.playing?.pause();
    if (st.playingKey === url) {
      st.playing = null;
      st.playingKey = '';
      return remount();
    }
    const au = new Audio(url);
    au.volume = 0.6;
    au.onerror = () => {
      st.msg = '這首曲子讀不到（內建曲要先 git lfs pull；Audio Studio 要開著）';
      st.playingKey = '';
      remount();
    };
    void au.play().catch(() => undefined);
    st.playing = au;
    st.playingKey = url;
    remount();
  }
}

function pickerBodyHtml(): string {
  const p = st.picker;
  if (!p) return '';
  const lib = st.library;
  const kw = st.pickerQuery.trim().toLowerCase();
  const hit = (text: string) => !kw || text.toLowerCase().includes(kw);
  if (p.kind === 'portrait' || p.kind === 'sprite') {
    const usedSet = new Set<string>(
      p.kind === 'portrait'
        ? cur.model.officers.map((o) => o.portraitAssetId).filter((v): v is string => !!v)
        : (cur.model.sprites ?? []).map((s) => s.spriteAssetId).filter((v): v is string => !!v),
    );
    const builtin = (
      p.kind === 'portrait'
        ? PORTRAIT_OPTIONS.map(([id, name]) => ({ value: id, label: `內建・${name}`, url: assetUrl(id)! }))
        : Object.entries(BUILTIN_SPRITES).map(([id, url]) => ({ value: id, label: `內建・${id.replace(/^sprite_/, '')}`, url }))
    ).filter((x) => hit(x.label));
    const own = (lib ?? [])
      .filter((x) => x.category === (p.kind === 'portrait' ? 'portraits' : 'sprites'))
      .filter((x) => hit(`${x.label} ${(x.tags ?? []).join(' ')}`))
      .map((x) => ({ value: x.uri, label: x.label, url: x.uri }));
    const tile = (x: { value: string; label: string; url: string }) => {
      const used = usedSet.has(x.value);
      return `<button class="ap-tile ${p.kind === 'sprite' ? 'ap-checker' : ''} ${used ? 'is-used' : ''}" data-ap="use" data-value="${esc(x.value)}" title="${esc(x.label)}${used ? '（本專案已使用）' : ''}"><div class="ap-tile-img"><img src="${esc(x.url)}" alt="" loading="lazy">${used ? '<i class="ap-badge ap-used">已使用</i>' : ''}</div><span>${esc(x.label)}</span></button>`;
    };
    return `${lib === null ? '<div class="muted">讀取共用素材庫…</div>' : own.length ? `<h4>共用素材庫（${own.length}）</h4><div class="ap-tiles">${own.map(tile).join('')}</div>` : `<div class="muted">${kw ? `沒有符合「${esc(st.pickerQuery)}」的素材。` : '共用素材庫裡還沒有這類圖片。'}</div>`}
      ${builtin.length ? `<h4>內建（${builtin.length}）</h4><div class="ap-tiles">${builtin.map(tile).join('')}</div>` : ''}`;
  }
  if (p.kind === 'terrain' || p.kind === 'background' || p.kind === 'icon') {
    const usedSet = new Set<string>(
      Object.values(
        p.kind === 'terrain'
          ? (cur.model.customTerrains ?? {})
          : p.kind === 'background'
            ? (cur.model.customBackgrounds ?? {})
            : (cur.model.customIcons ?? {}),
      ),
    );
    const builtinMap =
      p.kind === 'terrain'
        ? { ...BUILTIN_TERRAIN_HEX, fire_overlay: FIRE_OVERLAY_URL }
        : p.kind === 'background'
          ? BUILTIN_BACKGROUNDS
          : BUILTIN_ICONS;
    const builtin = Object.entries(builtinMap)
      .map(([k, url]) => ({ value: '', label: `內建預設・${k}`, url, key: k }))
      .filter((x) => hit(x.label));
    const own = (lib ?? [])
      .filter((x) => {
        if (p.kind === 'icon') return x.category === 'sprites' && (x.tags ?? []).includes('icon');
        if (p.kind === 'terrain') return x.category === 'backgrounds' && (x.tags ?? []).includes('terrain');
        return x.category === 'backgrounds' && !(x.tags ?? []).includes('terrain');
      })
      .filter((x) => hit(`${x.label} ${(x.tags ?? []).join(' ')}`))
      .map((x) => ({ value: x.uri, label: x.label, url: x.uri }));
    const tile = (x: { value: string; label: string; url: string }) => {
      const used = !!x.value && usedSet.has(x.value);
      return `<button class="ap-tile ${p.kind !== 'background' ? 'ap-checker' : ''} ${used ? 'is-used' : ''}" data-ap="use" data-value="${esc(x.value)}" title="${esc(x.label)}${used ? '（本專案已使用）' : ''}"><div class="ap-tile-img" ${p.kind === 'background' ? 'style="aspect-ratio:16/9"' : ''}><img src="${esc(x.url)}" alt="" loading="lazy">${used ? '<i class="ap-badge ap-used">已使用</i>' : ''}</div><span>${esc(x.label)}</span></button>`;
    };
    return `${lib === null ? '<div class="muted">讀取共用素材庫…</div>' : own.length ? `<h4>共用素材庫（${own.length}）</h4><div class="ap-tiles">${own.map(tile).join('')}</div>` : `<div class="muted">${kw ? `沒有符合「${esc(st.pickerQuery)}」的素材。` : '共用素材庫裡還沒有這類圖片。'}</div>`}
      ${builtin.length ? `<h4>內建預設（點選可回復預設）</h4><div class="ap-tiles">${builtin.slice(0, 16).map(tile).join('')}</div>` : ''}`;
  }
  const row = (value: string, label: string, sub = '') =>
    `<tr><td>${esc(label)}${sub ? ` <span class="muted">${esc(sub)}</span>` : ''}</td><td class="ap-btns">${value && value !== 'none' ? `<button data-ap="play" data-url="${esc(value)}">▶</button>` : ''}<button data-ap="use" data-value="${esc(value)}">選這首</button></td></tr>`;
  const builtin = ([['', `預設（${DEFAULT_BGM[p.scene].split('/').pop()}）`], ...BGM_OPTIONS.filter(([v]) => v)] as Array<[string, string]>).filter(([, l]) => hit(l));
  const own = (lib ?? []).filter((x) => x.category === 'bgm' && hit(`${x.label} ${(x.tags ?? []).join(' ')}`));
  const songs = (st.songs ?? []).filter((x) => hit(x.title));
  return `<table class="ap-bgm"><tbody>
    ${builtin.map(([v, l]) => row(v, l)).join('')}
    ${own.length ? `<tr><th colspan="2">共用素材庫（${own.length}）</th></tr>${own.map((x) => row(x.uri, x.label, (x.tags ?? []).slice(0, 3).join('、'))).join('')}` : ''}
    ${songs.length ? `<tr><th colspan="2">Audio Studio（${songs.length}）</th></tr>${songs.map((x) => row(x.proxyAudioUrl, x.title, `${Math.round(x.duration)} 秒`)).join('')}` : st.songs === null ? '<tr><td colspan="2" class="muted">讀取 Audio Studio…</td></tr>' : '<tr><td colspan="2" class="muted">Audio Studio 沒有回應或沒有符合的歌</td></tr>'}
  </tbody></table>`;
}

function pickerHtml(model: AssetPanelModel): string {
  const p = st.picker;
  if (!p) return '';
  const what =
    p.kind === 'portrait'
      ? `${model.officers.find((o) => o.id === p.id)?.name ?? ''} 的頭像`
      : p.kind === 'sprite'
        ? `${model.sprites?.find((s) => s.id === p.id)?.name ?? ''} 的地圖小人`
        : p.kind === 'terrain'
          ? `地形磚「${p.key}」`
          : p.kind === 'background'
            ? `背景圖「${p.key}」`
            : p.kind === 'icon'
              ? `圖示「${p.key}」`
              : `「${BGM_SCENE_NAMES[p.scene]}」的曲子`;
  return `<div class="ap-modal" data-ap="close"><div class="ap-dialog"><h3>選擇${esc(what)}<span class="grow"></span><button data-ap="close">關閉</button></h3>
    <div class="ap-search"><input data-ap-picker-query value="${esc(st.pickerQuery)}" placeholder="搜尋名稱或標籤（如 three_kingdoms、三國、battle）…"></div>
    <div class="ap-picker-body">${pickerBodyHtml()}</div></div></div>`;
}

const STYLE = `<style>
.ap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 10px; }
.ap-filters { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; font-size: 13px; }
.ap-filters button { background: #2a2c33; color: #c9c5b8; border: 1px solid #4a4d58; border-radius: 999px; padding: 3px 10px; font-size: 12px; cursor: pointer; }
.ap-filters button.on { background: #3b4b38; border-color: #6fbf73; color: #e9f5e9; font-weight: 600; }
.ap-toolbar { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; padding: 7px 10px; border-radius: 6px; border: 1px solid #3a3d47; background: #1e1f24; margin-bottom: 8px; font-size: 13px; }
.ap-toolbar select, .ap-toolbar input { background: #2a2c33; color: #e9e6dc; border: 1px solid #4a4d58; border-radius: 4px; padding: 3px 6px; font: inherit; }
.ap-search { margin-bottom: 8px; }
.ap-search input { width: 100%; box-sizing: border-box; background: #1e1f24; color: #e9e6dc; border: 1px solid #4a4d58; border-radius: 6px; padding: 6px 10px; font: inherit; }
.ap-face small { font-size: 12px; }
.ap-card { background: #1e1f24; border: 1px solid #3a3d47; border-radius: 8px; padding: 6px; text-align: center; }
.ap-card.is-bound { border-color: #4a7c4e; }
.ap-card.is-miss { border-color: #7c5838; }
.ap-face { position: relative; aspect-ratio: 1; border-radius: 6px; overflow: hidden; background: #2a2c33; display: flex; align-items: center; justify-content: center; font-size: 34px; color: #6b6e78; }
.ap-face img { width: 100%; height: 100%; object-fit: cover; }
.ap-sprite .ap-face img { object-fit: contain; image-rendering: auto; }
.ap-badge { position: absolute; top: 4px; left: 4px; font-size: 10px; font-style: normal; font-weight: 600; padding: 1px 5px; border-radius: 4px; line-height: 1.4; pointer-events: none; }
.ap-badge.ap-bound { background: rgba(46, 125, 50, 0.9); color: #e8f5e9; }
.ap-badge.ap-builtin { background: rgba(47, 95, 179, 0.85); color: #e3eeff; }
.ap-badge.ap-miss { background: rgba(183, 110, 28, 0.9); color: #fff3e0; }
.ap-badge.ap-used { background: rgba(156, 39, 176, 0.88); color: #f8e5fb; top: 3px; left: 3px; }
.ap-checker { background-color: #2a2c33; background-image: linear-gradient(45deg, #34363e 25%, transparent 25%, transparent 75%, #34363e 75%), linear-gradient(45deg, #34363e 25%, transparent 25%, transparent 75%, #34363e 75%); background-size: 16px 16px; background-position: 0 0, 8px 8px; }
.ap-spin { position: absolute; inset: auto 0 0 0; background: rgba(0,0,0,.7); color: #ffd24a; font-size: 12px; font-style: normal; padding: 2px; }
.ap-name { font-size: 13px; margin: 4px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ap-name small { color: #9a978f; }
.ap-btns { display: flex; gap: 3px; justify-content: center; flex-wrap: wrap; }
.ap-btns button { padding: 2px 6px; font-size: 13px; min-width: 0; }
.ap-minis { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 8px; margin-bottom: 10px; }
.ap-minis-wide { grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
.ap-mini { background: #1e1f24; border: 1px solid #3a3d47; border-radius: 6px; padding: 4px; text-align: center; }
.ap-mini-img { aspect-ratio: 1; border-radius: 4px; overflow: hidden; background: #2a2c33; }
.ap-minis-wide .ap-mini-img { aspect-ratio: 16/9; }
.ap-mini-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ap-mini-lbl { font-size: 11px; color: #c9c5b8; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ap-bgm { width: 100%; border-collapse: collapse; }
.ap-bgm td, .ap-bgm th { padding: 5px 6px; border-bottom: 1px solid #33353d; text-align: left; }
.ap-bgm td.ap-btns { justify-content: flex-end; display: flex; }
.ap-track { color: #c9c5b8; }
.ap-msg { margin-top: 8px; color: #ffd24a; font-size: 13px; }
.ap-modal { position: fixed; inset: 0; background: rgba(0,0,0,.6); display: flex; align-items: center; justify-content: center; z-index: 50; }
.ap-dialog { background: #24262c; border: 1px solid #4a4d58; border-radius: 10px; padding: 14px 18px; width: min(860px, 94vw); max-height: 86vh; overflow: auto; }
.ap-dialog h3 { display: flex; align-items: center; margin: 0 0 8px; }
.ap-dialog h4 { margin: 12px 0 6px; color: #c9c5b8; }
.ap-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
.ap-tile { display: flex; flex-direction: column; gap: 4px; padding: 4px; }
.ap-tile.is-used { border-color: #9c27b0; }
.ap-tile-img { position: relative; width: 100%; aspect-ratio: 1; }
.ap-tile img { width: 100%; height: 100%; object-fit: cover; border-radius: 4px; display: block; }
.ap-tile span { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>`;
