/**
 * 「素材」step shared by 群雄劇本工坊 and 戰棋工坊: officer portraits, scene music and
 * (戰棋) map sprites. Uses the same local services as the main studio's 美術與音樂 page:
 * ComfyUI (MOSS for images, ACE-Step for music), Audio Studio songs and the shared asset
 * library on disk. Generated files go into the shared library; the work stores only their paths.
 */
import { type AsSongBrief, fetchAsSongs } from '../studio/integrations.ts';
import { loadServiceEndpoints } from '../studio/services.ts';
import { type DiskSharedAssetRecord, fetchDiskSharedAssets, uploadDiskSharedAsset } from '../studio/sharedLibrary.ts';
import { BGM_OPTIONS, BGM_SCENE_NAMES, type BgmScene, BUILTIN_SPRITES, DEFAULT_BGM, PORTRAIT_OPTIONS, assetUrl, bgmFor, portraitUrl } from './assets.ts';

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
}

export interface AssetPanelActions {
  setPortrait(id: string, value: string | undefined): void;
  setBgm(scene: BgmScene, value: string | undefined): void;
  setSprite?(id: string, value: string | undefined): void;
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

// ---------------- panel ----------------

type Picker = { kind: 'portrait'; id: string } | { kind: 'sprite'; id: string } | { kind: 'bgm'; scene: BgmScene } | null;

const st = {
  busy: new Set<string>(),
  msg: '',
  batch: null as { done: number; total: number; stop: boolean } | null,
  picker: null as Picker,
  library: null as DiskSharedAssetRecord[] | null,
  songs: null as AsSongBrief[] | null,
  playing: null as HTMLAudioElement | null,
  playingKey: '',
};

const endpoints = () => loadServiceEndpoints();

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
  const missing = model.officers.filter((o) => !portraitUrl(o));
  const card = (o: PanelOfficer) => {
    const url = portraitUrl(o);
    const busy = st.busy.has(`p:${o.id}`);
    return `<div class="ap-card">
      <div class="ap-face">${url ? `<img src="${esc(url)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('small'),{textContent:'圖片讀不到'}))">` : `<span>${esc(o.name.slice(0, 1))}</span>`}${busy ? '<i class="ap-spin">產生中…</i>' : ''}</div>
      <div class="ap-name" title="${esc(o.role ?? '')}">${esc(o.name)}${o.portraitAssetId ? '' : url ? ' <small>內建</small>' : ''}</div>
      <div class="ap-btns"><button data-ap="gen-p" data-id="${esc(o.id)}" ${busy ? 'disabled' : ''} title="用 ComfyUI 產生">🎨</button><button data-ap="pick-p" data-id="${esc(o.id)}" title="從素材庫或內建挑">📁</button><button data-ap="up-p" data-id="${esc(o.id)}" title="上傳圖片">⬆</button><button data-ap="clr-p" data-id="${esc(o.id)}" ${o.portraitAssetId ? '' : 'disabled'} title="清除">✕</button></div></div>`;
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
  const spriteCard = (s: PanelSprite) => {
    const url = assetUrl(s.spriteAssetId);
    const busy = st.busy.has(`s:${s.id}`);
    return `<div class="ap-card ap-sprite">
      <div class="ap-face ap-checker">${url ? `<img src="${esc(url)}" alt="">` : '<span>色塊</span>'}${busy ? '<i class="ap-spin">產生中…</i>' : ''}</div>
      <div class="ap-name">${esc(s.name)}</div>
      <div class="ap-btns"><button data-ap="gen-s" data-id="${esc(s.id)}" ${busy ? 'disabled' : ''} title="ComfyUI 產生（綠幕自動去背）">🎨</button><button data-ap="pick-s" data-id="${esc(s.id)}" title="從素材庫或內建挑">📁</button><button data-ap="up-s" data-id="${esc(s.id)}" title="上傳（透明 PNG，例如 Sprite Forge 的輸出）">⬆</button><button data-ap="clr-s" data-id="${esc(s.id)}" ${s.spriteAssetId ? '' : 'disabled'}>✕</button></div></div>`;
  };

  root.innerHTML = `${STYLE}
    <div class="box"><h3>風格<span class="grow"></span><span class="muted" style="font-weight:400">ComfyUI ${esc(endpoints().comfyUrl)}・Audio Studio ${esc(endpoints().asUrl)}</span></h3>
      <div class="form"><label class="wide">畫面的時代與畫風（寫進每張圖的提示詞）<input data-ap-style="art" value="${esc(model.artStyle)}"></label>
      <label class="wide">音樂的樂器與氣氛（寫進每首曲子的提示詞）<input data-ap-style="music" value="${esc(model.musicStyle)}"></label></div>
      ${st.msg ? `<div class="ap-msg">${esc(st.msg)}</div>` : ''}</div>
    <div class="box"><h3>武將頭像<span class="muted" style="font-weight:400">（${model.officers.length - missing.length}／${model.officers.length} 有頭像）</span><span class="grow"></span>
      ${st.batch ? `<span>批次 ${st.batch.done}／${st.batch.total}</span><button data-ap="stop">停止</button>` : `<button data-ap="batch" ${missing.length ? '' : 'disabled'}>🎨 產生全部缺少的（${missing.length}）</button>`}</h3>
      <div class="muted" style="font-size:12px;margin-bottom:8px">🎨 用 ComfyUI（MOSS）畫一張；📁 從全區共用素材庫或內建頭像挑；⬆ 上傳自己的圖。產生的圖會存進共用素材庫，其他作品也能用。</div>
      <div class="ap-grid">${model.officers.map(card).join('')}</div></div>
    <div class="box"><h3>背景音樂</h3>
      <div class="muted" style="font-size:12px;margin-bottom:8px">選曲：內建曲、共用素材庫的曲子、Audio Studio 的歌；🎵 用 ComfyUI（ACE-Step）依上面的風格作一首，自動存進共用素材庫。</div>
      <table class="ap-bgm"><tbody>${model.scenes.map(bgmRow).join('')}</tbody></table></div>
    ${
      model.sprites
        ? `<div class="box"><h3>地圖小人（兵種）</h3>
      <div class="muted" style="font-size:12px;margin-bottom:8px">沒有圖的兵種在地圖上畫成色塊加字。🎨 會請 ComfyUI 畫一張綠幕圖，再在瀏覽器自動去背、縮成 96×96；也可以上傳 Sprite Forge 輸出的透明 PNG。</div>
      <div class="ap-grid">${model.sprites.map(spriteCard).join('')}</div></div>`
        : ''
    }
    ${pickerHtml(model)}
    <input type="file" accept="image/*" data-ap-file hidden>`;

  root.onclick = (e) => void onClick(e);
  root.onchange = (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.apStyle) {
      const art = el.dataset.apStyle === 'art' ? el.value : model.artStyle;
      const music = el.dataset.apStyle === 'music' ? el.value : model.musicStyle;
      act.setStyle(art, music);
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
      case 'pick-p':
      case 'pick-s':
      case 'pick-b':
        st.picker = a === 'pick-b' ? { kind: 'bgm', scene } : a === 'pick-p' ? { kind: 'portrait', id } : { kind: 'sprite', id };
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
        else cur.act.setBgm(p.scene, v || undefined);
        return;
      }
      case 'gen-s':
        if (sp) await genSprite(sp);
        return;
      case 'clr-s':
        return cur.act.setSprite?.(id, undefined);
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

  async function genPortrait(o: PanelOfficer): Promise<boolean> {
    st.busy.add(`p:${o.id}`);
    st.msg = `請 ComfyUI 畫 ${o.name}…（第一次載入模型約 20～40 秒）`;
    remount();
    try {
      const p = portraitPrompt(o, cur.model.artStyle);
      const raw = await comfyImage(p.prompt, p.negative, 768, 768, `portrait_${o.id}`);
      const thumb = await squareThumb(raw, 384);
      const uri = await keep('portraits', `${cur.model.title}・${o.name}`, thumb, ['battle-forge', cur.model.title]);
      st.msg = `${o.name} 的頭像完成${uri.startsWith('data:') ? '（伺服器沒有接共用素材庫，先存在作品裡）' : '，已存進共用素材庫'}`;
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

function pickerHtml(model: AssetPanelModel): string {
  const p = st.picker;
  if (!p) return '';
  const lib = st.library;
  let body = '';
  if (p.kind === 'portrait' || p.kind === 'sprite') {
    const builtin =
      p.kind === 'portrait'
        ? PORTRAIT_OPTIONS.map(([id, name]) => ({ value: id, label: `內建・${name}`, url: assetUrl(id)! }))
        : Object.entries(BUILTIN_SPRITES).map(([id, url]) => ({ value: id, label: `內建・${id.replace('sprite_land_', '')}`, url }));
    const own = (lib ?? []).filter((x) => x.category === (p.kind === 'portrait' ? 'portraits' : 'sprites')).map((x) => ({ value: x.uri, label: x.label, url: x.uri }));
    const tile = (x: { value: string; label: string; url: string }) =>
      `<button class="ap-tile ${p.kind === 'sprite' ? 'ap-checker' : ''}" data-ap="use" data-value="${esc(x.value)}" title="${esc(x.label)}"><img src="${esc(x.url)}" alt="" loading="lazy"><span>${esc(x.label)}</span></button>`;
    body = `${lib === null ? '<div class="muted">讀取共用素材庫…</div>' : own.length ? `<h4>共用素材庫</h4><div class="ap-tiles">${own.map(tile).join('')}</div>` : '<div class="muted">共用素材庫裡還沒有這類圖片。</div>'}
      <h4>內建</h4><div class="ap-tiles">${builtin.map(tile).join('')}</div>`;
  } else {
    const row = (value: string, label: string, sub = '') =>
      `<tr><td>${esc(label)}${sub ? ` <span class="muted">${esc(sub)}</span>` : ''}</td><td class="ap-btns">${value && value !== 'none' ? `<button data-ap="play" data-url="${esc(value)}">▶</button>` : ''}<button data-ap="use" data-value="${esc(value)}">選這首</button></td></tr>`;
    const builtin = [['', `預設（${DEFAULT_BGM[p.scene].split('/').pop()}）`], ...BGM_OPTIONS.filter(([v]) => v)] as Array<[string, string]>;
    const own = (lib ?? []).filter((x) => x.category === 'bgm');
    const songs = st.songs ?? [];
    body = `<table class="ap-bgm"><tbody>
      ${builtin.map(([v, l]) => row(v, l)).join('')}
      ${own.length ? `<tr><th colspan="2">共用素材庫</th></tr>${own.map((x) => row(x.uri, x.label, (x.tags ?? []).slice(0, 3).join('、'))).join('')}` : ''}
      ${songs.length ? `<tr><th colspan="2">Audio Studio</th></tr>${songs.map((x) => row(x.proxyAudioUrl, x.title, `${Math.round(x.duration)} 秒`)).join('')}` : st.songs === null ? '<tr><td colspan="2" class="muted">讀取 Audio Studio…</td></tr>' : '<tr><td colspan="2" class="muted">Audio Studio 沒有回應或沒有歌</td></tr>'}
    </tbody></table>`;
  }
  const what = p.kind === 'portrait' ? `${model.officers.find((o) => o.id === p.id)?.name ?? ''} 的頭像` : p.kind === 'sprite' ? `${model.sprites?.find((s) => s.id === p.id)?.name ?? ''} 的地圖小人` : `「${BGM_SCENE_NAMES[p.scene]}」的曲子`;
  return `<div class="ap-modal" data-ap="close"><div class="ap-dialog"><h3>選擇${esc(what)}<span class="grow"></span><button data-ap="close">關閉</button></h3>${body}</div></div>`;
}

const STYLE = `<style>
.ap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 10px; }
.ap-face small { font-size: 12px; }
.ap-card { background: #1e1f24; border: 1px solid #3a3d47; border-radius: 8px; padding: 6px; text-align: center; }
.ap-face { position: relative; aspect-ratio: 1; border-radius: 6px; overflow: hidden; background: #2a2c33; display: flex; align-items: center; justify-content: center; font-size: 34px; color: #6b6e78; }
.ap-face img { width: 100%; height: 100%; object-fit: cover; }
.ap-sprite .ap-face img { object-fit: contain; image-rendering: auto; }
.ap-checker { background-color: #2a2c33; background-image: linear-gradient(45deg, #34363e 25%, transparent 25%, transparent 75%, #34363e 75%), linear-gradient(45deg, #34363e 25%, transparent 25%, transparent 75%, #34363e 75%); background-size: 16px 16px; background-position: 0 0, 8px 8px; }
.ap-spin { position: absolute; inset: auto 0 0 0; background: rgba(0,0,0,.7); color: #ffd24a; font-size: 12px; font-style: normal; padding: 2px; }
.ap-name { font-size: 13px; margin: 4px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ap-name small { color: #9a978f; }
.ap-btns { display: flex; gap: 3px; justify-content: center; flex-wrap: wrap; }
.ap-btns button { padding: 2px 6px; font-size: 13px; min-width: 0; }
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
.ap-tile img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 4px; }
.ap-tile span { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>`;
