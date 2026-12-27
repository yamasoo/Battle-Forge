import type { DataPack, PresentationSkin } from '../../types';
import { BGM_PROFILES, BgmPlayer, resolveBgmProfile, type BgmContext } from '../../audio/bgm';
import { BUILTIN_BGM_PROFILE_LABELS, bindBuiltinBgm, builtinBgmAssetId, hasBuiltinBgm, isBuiltinBgmUri } from '../../audio/builtinBgm';
import { ART_BACKGROUNDS, applyBuiltInArtBackground } from '../../data/artCatalog';
import { clearChildren, h } from '../../ui/dom';
import {
  BGM_SLOT_LABELS,
  bindAsSongToPack,
  fetchAsSongs,
  type AsSongBrief,
  type BgmSlot,
} from '../integrations';
import {
  applySharedPortraitToCommander,
  batchUploadDiskSharedAssets,
  saveBackgroundToShared,
  saveBgmToShared,
  savePortraitToShared,
  uploadDiskSharedAsset,
} from '../sharedLibrary';
import {
  AI_BRIGHTNESS_TONE_OPTIONS,
  AI_DARK_BG_OPTIONS,
  AI_PROMPT_ERA_OPTIONS,
  AI_PROMPT_STYLE_OPTIONS,
  MOSS_ASSET_KIND_OPTIONS,
  buildMossLlmRefinePrompt,
  buildMossStructuredPrompt,
  computeProjectAssetChecklist,
  generateProjectAssetsSpecMarkdown,
  getEraFocusPlaceholder,
  inferAiPromptPresetFromPack,
  recommendedBrightnessForKind,
  type AiBrightnessToneKey,
  type AiPromptEraKey,
  type AiPromptStyleKey,
  type DarkBgToneKey,
  type MossAssetKind,
} from '../assetSpecGenerator';
import type { StudioServiceEndpoints } from '../services';

export interface MediaEditorContext {
  pack: DataPack;
  endpoints: StudioServiceEndpoints;
  onCommit: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onToast: (msg: string) => void;
}

const SKIN_CARDS: Array<{ id: PresentationSkin; title: string; desc: string; previewBg: string }> = [
  {
    id: 'default',
    title: '領域原生風格',
    desc: '依目前領域自動繪製海戰碧海、陸戰地形或深空星海。',
    previewBg: 'linear-gradient(135deg, #0d2b45 0%, #1d4e6e 100%)',
  },
  {
    id: 'space-opera',
    title: '宇宙歌劇星海圖',
    desc: '深邃星雲與星域座標格，專為銀英傳等宇宙套殼陣列戰設計。',
    previewBg: 'radial-gradient(circle at 30% 30%, #1e2952 0%, #050b18 75%)',
  },
  {
    id: 'parchment',
    title: '古羊皮紙戰圖',
    desc: '暖黃復古紙張濾鏡與古典兵棋感，適合拿破崙與古代戰役。',
    previewBg: 'linear-gradient(135deg, #d8c39e 0%, #b89b6e 100%)',
  },
  {
    id: 'crt',
    title: '復古雷達螢幕',
    desc: '微光掃描線與戰術螢光屏質感，適合冷戰海戰與指揮中心。',
    previewBg: 'repeating-linear-gradient(0deg, #092018 0px, #092018 2px, #0e3226 3px)',
  },
];

const BGM_SLOTS: BgmSlot[] = ['menu', 'deploy', 'battle', 'climax', 'victory', 'defeat'];

const ACE_STEP_PROFILE_PRESETS: Record<string, { tags: string; bpm: number; keyscale: string; shortLabel: string }> = {
  symphonic_space: {
    tags: 'grand romantic classical symphony orchestra, Mahler and Dvorak style, sweeping strings, solemn French horns, resonant timpani, galactic space opera strategy game BGM, instrumental, no vocals',
    bpm: 108,
    keyscale: 'D minor',
    shortLabel: '古典交響星海',
  },
  naval_march: {
    tags: 'heroic early 20th century naval military brass march, heavy trombones, tubas, crisp marching snare drums, battleship fleet strategy game BGM, instrumental, no vocals',
    bpm: 118,
    keyscale: 'C minor',
    shortLabel: '大艦巨砲軍樂',
  },
  eastern_war: {
    tags: 'epic ancient Chinese historical war soundtrack, thunderous war drums and taiko, dramatic erhu, guzheng, bronze war horns, pentatonic scale, grand strategy battlefield BGM, instrumental, no vocals',
    bpm: 114,
    keyscale: 'D minor',
    shortLabel: '東方五聲戰鼓',
  },
  napoleonic_fife: {
    tags: '19th century Napoleonic military march, bright fifes and piccolos, crisp rhythmic military snare drums, brass fanfare, European line battle wargame BGM, instrumental, no vocals',
    bpm: 120,
    keyscale: 'G major',
    shortLabel: '歐陸軍笛行軍',
  },
  scifi_ambient: {
    tags: 'cinematic hard sci-fi deep space orchestral hybrid, wide atmospheric synth pads, pulsing sub-bass arpeggios, tense tactical starship bridge BGM, instrumental, no vocals',
    bpm: 100,
    keyscale: 'A minor',
    shortLabel: '深空太空脈衝',
  },
};

const ACE_STEP_SLOT_MOOD: Record<BgmSlot, { suffix: string; bpmDelta: number }> = {
  menu: { suffix: 'majestic main title overture, noble theme, loopable', bpmDelta: -10 },
  deploy: { suffix: 'calm tense strategic map planning, steady pulse, loopable', bpmDelta: -8 },
  battle: { suffix: 'intense rhythmic tactical combat march, driving momentum, loopable', bpmDelta: 4 },
  climax: { suffix: 'urgent climactic decisive battle crescendo, dramatic brass and percussion', bpmDelta: 12 },
  victory: { suffix: 'triumphant heroic victory fanfare, uplifting brass resolution', bpmDelta: 0 },
  defeat: { suffix: 'melancholic solemn elegy, slow somber strings, tragic aftermath', bpmDelta: -24 },
};

function readFileAsDataUri(file: File, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) {
      reject(new Error(`檔案過大（${(file.size / 1024 / 1024).toFixed(1)} MB），建議小於 ${Math.round(maxBytes / 1024 / 1024)} MB 以利離線單檔匯出`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('讀取檔案失敗'));
    reader.readAsDataURL(file);
  });
}

function sliceUnitSpritesWithChromaKey(
  dataUri: string,
  gridSize: 2 | 3,
  labels: string[],
  outSize = 128,
): Promise<Array<{ label: string; dataUri: string }>> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cellW = img.naturalWidth / gridSize;
        const cellH = img.naturalHeight / gridSize;
        const trimX = cellW * 0.035;
        const trimY = cellH * 0.035;
        const workW = Math.max(64, Math.round(cellW - trimX * 2));
        const workH = Math.max(64, Math.round(cellH - trimY * 2));

        const workCanvas = document.createElement('canvas');
        workCanvas.width = workW;
        workCanvas.height = workH;
        const wg = workCanvas.getContext('2d', { willReadFrequently: true });

        const outCanvas = document.createElement('canvas');
        outCanvas.width = outSize;
        outCanvas.height = outSize;
        const og = outCanvas.getContext('2d');
        if (!wg || !og) throw new Error('無法建立 Canvas 去背環境');

        const results: Array<{ label: string; dataUri: string }> = [];
        let seq = 0;

        for (let r = 0; r < gridSize; r += 1) {
          for (let c = 0; c < gridSize; c += 1) {
            wg.clearRect(0, 0, workW, workH);
            wg.drawImage(
              img,
              c * cellW + trimX,
              r * cellH + trimY,
              Math.max(1, cellW - trimX * 2),
              Math.max(1, cellH - trimY * 2),
              0,
              0,
              workW,
              workH,
            );

            const imgData = wg.getImageData(0, 0, workW, workH);
            const px = imgData.data;

            // Sample corner pixels: detect chroma-key green screen OR uniform solid dark/light background
            const corners = [
              0,
              (workW - 1) * 4,
              (workH - 1) * workW * 4,
              ((workH - 1) * workW + (workW - 1)) * 4,
            ];
            let greenR = 0;
            let greenG = 0;
            let greenB = 0;
            let greenSamples = 0;
            let avgR = 0;
            let avgG = 0;
            let avgB = 0;
            for (const off of corners) {
              avgR += px[off];
              avgG += px[off + 1];
              avgB += px[off + 2];
              if (px[off + 1] > px[off] + 20 && px[off + 1] > px[off + 2] + 20) {
                greenR += px[off];
                greenG += px[off + 1];
                greenB += px[off + 2];
                greenSamples += 1;
              }
            }
            const isGreenMode = greenSamples >= 2;
            const bgR = isGreenMode ? greenR / greenSamples : avgR / corners.length;
            const bgG = isGreenMode ? greenG / greenSamples : avgG / corners.length;
            const bgB = isGreenMode ? greenB / greenSamples : avgB / corners.length;

            const isBgHard = (idx: number): boolean => {
              const r0 = px[idx];
              const g0 = px[idx + 1];
              const b0 = px[idx + 2];
              const distSq = (r0 - bgR) ** 2 + (g0 - bgG) ** 2 + (b0 - bgB) ** 2;
              if (isGreenMode) {
                const greenDom = g0 - Math.max(r0, b0);
                return greenDom > 26 || (greenDom > 14 && distSq < 9000);
              }
              return distSq <= 34 * 34;
            };

            const bgSoftAlpha = (idx: number): number | null => {
              if (isGreenMode) return null;
              const dr = px[idx] - bgR;
              const dg = px[idx + 1] - bgG;
              const db = px[idx + 2] - bgB;
              const d = Math.sqrt(dr * dr + dg * dg + db * db);
              if (d <= 34) return 0;
              if (d <= 64) return Math.round(((d - 34) / 30) * 255);
              return null;
            };

            // BFS flood-fill from all 4 edges so interior colors stay protected
            const visited = new Uint8Array(workW * workH);
            const queue = new Int32Array(workW * workH);
            let qHead = 0;
            let qTail = 0;
            const push = (x: number, y: number) => {
              const p = y * workW + x;
              if (visited[p]) return;
              const off = p * 4;
              if (isBgHard(off)) {
                visited[p] = 1;
                queue[qTail++] = p;
              } else {
                const softA = bgSoftAlpha(off);
                if (softA !== null) {
                  visited[p] = 1;
                  px[off + 3] = Math.min(px[off + 3], softA);
                }
              }
            };
            for (let x = 0; x < workW; x += 1) {
              push(x, 0);
              push(x, workH - 1);
            }
            for (let y = 0; y < workH; y += 1) {
              push(0, y);
              push(workW - 1, y);
            }
            while (qHead < qTail) {
              const p = queue[qHead++];
              px[p * 4 + 3] = 0;
              const x = p % workW;
              const y = (p - x) / workW;
              if (x > 0) push(x - 1, y);
              if (x + 1 < workW) push(x + 1, y);
              if (y > 0) push(x, y - 1);
              if (y + 1 < workH) push(x, y + 1);
            }

            // Soft green despill on remaining edge pixels (chroma-key green mode only)
            if (isGreenMode) {
              for (let i = 0; i < workW * workH; i += 1) {
                const off = i * 4;
                if (px[off + 3] === 0) continue;
                const maxRB = Math.max(px[off], px[off + 2]);
                if (px[off + 1] > maxRB + 12) {
                  px[off + 1] = Math.round((px[off + 1] + maxRB) * 0.5);
                }
              }
            }

            wg.putImageData(imgData, 0, 0);

            // Supersample downscale to crisp 128x128 transparent PNG
            og.clearRect(0, 0, outSize, outSize);
            og.imageSmoothingEnabled = true;
            og.imageSmoothingQuality = 'high';
            og.drawImage(workCanvas, 0, 0, workW, workH, 0, 0, outSize, outSize);

            const label = labels[seq] || `unit_${String(seq + 1).padStart(2, '0')}`;
            results.push({ label, dataUri: outCanvas.toDataURL('image/png') });
            seq += 1;
          }
        }
        resolve(results);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('無法載入生成的單位精靈圖進行去背切割'));
    img.src = dataUri;
  });
}

function slicePortraitDataUri(
  dataUri: string,
  gridSize: 3 | 4,
  prefix: string,
): Promise<Array<{ label: string; dataUri: string }>> {
  return new Promise((resolve, reject) => {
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
        const results: Array<{ label: string; dataUri: string }> = [];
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
              label: `${prefix || '頭像'}_${String(seq).padStart(2, '0')}.png`,
              dataUri: canvas.toDataURL('image/png'),
            });
            seq += 1;
          }
        }
        resolve(results);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('無法載入生成的頭像網格圖進行切圖'));
    img.src = dataUri;
  });
}

interface LocalBgmTrack {
  id: string;
  title: string;
  rawTitle?: string;
  categoryLabel?: string;
  author?: string;
  license?: string;
  url: string;
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let cur: HTMLElement | null = el;
  while (cur) {
    const oy = window.getComputedStyle(cur).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return document.scrollingElement as HTMLElement | null;
}

/** Where a bound BGM track comes from, in words the user recognises. */
function describeBgmSource(asset: { uri?: string; source?: string }): string {
  const uri = asset.uri ?? '';
  if (isBuiltinBgmUri(uri)) return '內建 MP3';
  if (uri.startsWith('./api/local-bgm/')) return '本機 CC0 曲庫';
  if (uri.startsWith('./api/shared-assets/')) return '全區共用庫';
  if (asset.source === 'as' || uri.startsWith('./api/integrations/as-audio')) return 'Audio Studio';
  if (asset.source === 'inline' || uri.startsWith('data:')) return '本機上傳';
  return '外部連結';
}

export function renderMediaEditor(container: HTMLElement, ctx: MediaEditorContext): void {
  const { pack, endpoints } = ctx;
  const previewPlayer = new BgmPlayer();
  let playingSlot: BgmSlot | null = null;
  let playingProfileId: string | null = null;
  let bgTargetKey = 'default';
  let bgmTargetKey = 'default';
  let asSongs: AsSongBrief[] = [];
  let localTracks: LocalBgmTrack[] = [];
  const inferredPrompt = inferAiPromptPresetFromPack(pack);
  let promptEra: AiPromptEraKey = inferredPrompt.era;
  let promptStyle: AiPromptStyleKey = inferredPrompt.style;
  let promptKind: MossAssetKind = 'portrait_4x4';
  let promptBrightness: AiBrightnessToneKey = recommendedBrightnessForKind(promptKind, promptEra);
  let promptDarkBg: DarkBgToneKey = 'dark_slate';
  let promptFocus = pack.strategic?.factions[0]?.name ?? '';
  let promptSourceMode: 'pack_commanders' | 'era_archetypes' =
    pack.strategic?.commanders?.length ? 'pack_commanders' : 'era_archetypes';
  let promptFactionFilter: number | 'all' = 'all';
  let promptBatchIndex = 0;
  let promptOutputView: 'json' | 'compiled' = 'json';
  let customLlmJsonText: string | null = null;
  let customLlmCompiledText: string | null = null;
  let llmRefining = false;
  let comfyQuality: 'turbo' | 'final' = 'turbo';
  let comfyBusy = false;
  let comfyStatusMsg = '';
  let comfyStatusEl: HTMLElement | null = null;
  let aceBgmSlot: BgmSlot | 'all' = 'battle';
  let aceBgmDuration = 60;
  let aceBgmBusy = false;
  let aceBgmAbort = false;
  let aceBgmStatusMsg = '';
  let aceBgmStatusEl: HTMLElement | null = null;
  let aceBgmResults: Array<{
    profileId: string;
    profileTitle: string;
    slot: BgmSlot;
    audioUrl: string;
    label: string;
    duration: number;
    seed: number;
    elapsedSec: number;
    savedToShared: boolean;
  }> = [];
  let comfyGenerated: {
    kind: MossAssetKind;
    dataUri: string;
    filename: string;
    width: number;
    height: number;
    seed: number;
    elapsedSec: number;
    gridSize?: 2 | 3 | 4;
    matchedCommanders: Array<{ id: number; name: string; faction: number }>;
    matchedTemplates?: Array<{ id: string; label: string }>;
  } | null = null;
  let asStatusText = '尚未載入（若本機有開 Audio Studio，可點右側按鈕載入曲庫）';

  const body = h('div');
  const bgmAceHost = h('div');
  const promptHost = h('div');

  const stopPreview = () => {
    previewPlayer.stop();
    playingSlot = null;
    playingProfileId = null;
  };

  // Automatically stop preview audio when leaving the Media Editor view
  const onHashLeave = () => {
    if (!container.isConnected) {
      stopPreview();
      window.removeEventListener('hashchange', onHashLeave);
    }
  };
  window.addEventListener('hashchange', onHashLeave);

  const paint = () => {
    const scrollParent = findScrollParent(container);
    const savedScrollTop = scrollParent ? scrollParent.scrollTop : window.scrollY;
    clearChildren(body);
    const currentSkin: PresentationSkin = pack.presentation?.skin ?? 'default';
    const bgAssetId = pack.presentation?.backgrounds?.[bgTargetKey];
    const bgAsset = bgAssetId ? pack.assets?.[bgAssetId] : undefined;
    const bgTargetLabel =
      bgTargetKey === 'default'
        ? '全專案預設背景'
        : pack.scenarios.find((s) => s.id === bgTargetKey)?.name ?? bgTargetKey;

    // ── Section 1: Visual Skin & Battlefield Background Art ──
    const bgFileInput = h('input', {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp',
      style: { display: 'none' },
      onChange: async () => {
        const f = bgFileInput.files?.[0];
        bgFileInput.value = '';
        if (!f) return;
        try {
          const dataUri = await readFileAsDataUri(f, 4 * 1024 * 1024);
          const id = `bg_custom_${bgTargetKey}`;
          pack.assets = {
            ...(pack.assets ?? {}),
            [id]: {
              id,
              kind: 'background',
              uri: dataUri,
              mimeType: f.type || 'image/png',
              source: 'inline',
              label: f.name,
            },
          };
          pack.presentation = {
            ...(pack.presentation ?? {}),
            backgrounds: { ...(pack.presentation?.backgrounds ?? {}), [bgTargetKey]: id },
          };
          ctx.onCommit(pack, `設定背景圖（${bgTargetLabel}）`, f.name);
          ctx.onToast(`已將「${f.name}」套用至：${bgTargetLabel}`);
          paint();
        } catch (err) {
          ctx.onToast(err instanceof Error ? err.message : String(err));
        }
      },
    }) as HTMLInputElement;

    const bgUrlInput = h('input', {
      className: 'input',
      style: { flex: '1', minWidth: '220px' },
      placeholder: '或貼上外部圖片網址（https://...）',
      value: bgAsset && !bgAsset.uri.startsWith('data:') ? bgAsset.uri : '',
    }) as HTMLInputElement;

    const artCard = h(
      'div',
      { className: 'studio-card' },
      h('h3', null, '1. 視覺風格皮膚與戰場背景美術'),
      h(
        'div',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: '10px',
            marginBottom: '14px',
          },
        },
        ...SKIN_CARDS.map((card) => {
          const active = currentSkin === card.id;
          return h(
            'button',
            {
              type: 'button',
              className: 'theme-card',
              style: {
                borderColor: active ? 'var(--accent)' : 'var(--line)',
                background: active ? 'var(--accent-soft)' : 'var(--bg-sunken)',
              },
              onClick: () => {
                pack.presentation = {
                  ...(pack.presentation ?? {}),
                  skin: card.id === 'default' ? undefined : card.id,
                };
                ctx.onCommit(pack, '切換視覺風格皮膚', card.title);
                ctx.onToast(`已切換戰場視覺風格：${card.title}`);
                paint();
              },
            },
            h('div', {
              style: {
                height: '36px',
                borderRadius: '6px',
                background: card.previewBg,
                border: '1px solid rgba(255,255,255,0.14)',
              },
            }),
            h('div', { className: 'theme-card-name' }, active ? `✓ ${card.title}` : card.title),
            h('div', { className: 'theme-card-sub' }, card.desc),
          );
        }),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px', padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-sunken)', border: '1px solid var(--line)' } },
        h('strong', { style: { fontSize: '12.5px' } }, '📍 背景圖套用對象：'),
        h(
          'select',
          {
            className: 'select',
            style: { flex: '1', minWidth: '240px', maxWidth: '420px' },
            onChange: (e: Event) => {
              bgTargetKey = (e.target as HTMLSelectElement).value;
              paint();
            },
          },
          h('option', { value: 'default', selected: bgTargetKey === 'default' ? true : undefined }, '🌐 全專案預設背景（所有未個別指定的戰役共用）'),
          ...pack.scenarios.map((sc) => {
            const hasOwn = Boolean(pack.presentation?.backgrounds?.[sc.id]);
            return h(
              'option',
              { value: sc.id, selected: bgTargetKey === sc.id ? true : undefined },
              `${hasOwn ? '🎨 ' : '▫️ '}單場專屬：${sc.name}`,
            );
          }),
        ),
        bgTargetKey !== 'default' && bgAsset
          ? h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  if (pack.presentation?.backgrounds) {
                    delete pack.presentation.backgrounds[bgTargetKey];
                  }
                  ctx.onCommit(pack, '清除單場專屬背景', bgTargetLabel);
                  ctx.onToast(`「${bgTargetLabel}」已改回使用全專案預設背景`);
                  paint();
                },
              },
              '✕ 改回專案預設',
            )
          : null,
      ),
      h('div', { style: { fontSize: '12.5px', fontWeight: '700', marginBottom: '6px' } }, `內建高解析戰場美術背景圖庫（點擊套用至：${bgTargetLabel}）`),
      h(
        'div',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: '8px',
            marginBottom: '14px',
          },
        },
        ...ART_BACKGROUNDS.map((art) => {
          const isUsed = bgAssetId === art.id;
          return h(
            'button',
            {
              type: 'button',
              className: 'theme-card',
              style: {
                borderColor: isUsed ? 'var(--accent)' : 'var(--line)',
                background: isUsed ? 'var(--accent-soft)' : 'var(--bg-sunken)',
              },
              onClick: () => {
                applyBuiltInArtBackground(pack, art.id, bgTargetKey);
                ctx.onCommit(pack, `套用戰場背景圖（${bgTargetLabel}）`, art.title);
                ctx.onToast(`已將「${art.title}」套用至：${bgTargetLabel}`);
                paint();
              },
            },
            h('img', {
              src: art.uri,
              alt: art.title,
              style: {
                width: '100%',
                height: '62px',
                objectFit: 'cover',
                borderRadius: '6px',
                border: '1px solid rgba(255,255,255,0.12)',
              },
            }),
            h('div', { className: 'theme-card-name', style: { fontSize: '12px' } }, isUsed ? `✓ ${art.title}` : art.title),
            h('div', { className: 'theme-card-sub' }, art.description),
          );
        }),
      ),
      h('div', { style: { fontSize: '12.5px', fontWeight: '700', marginBottom: '6px' } }, '或上傳自訂戰場背景底圖（選填・可隨單檔 HTML 離線匯出）'),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        h('button', { className: 'btn btn-primary btn-sm', onClick: () => bgFileInput.click() }, '📁 上傳本機圖片（PNG/JPG/WebP）'),
        bgUrlInput,
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              const url = bgUrlInput.value.trim();
              if (!url) return;
              const id = `bg_custom_${bgTargetKey}`;
              pack.assets = {
                ...(pack.assets ?? {}),
                [id]: { id, kind: 'background', uri: url, source: 'pack', label: url.slice(0, 48) },
              };
              pack.presentation = {
                ...(pack.presentation ?? {}),
                backgrounds: { ...(pack.presentation?.backgrounds ?? {}), [bgTargetKey]: id },
              };
              ctx.onCommit(pack, `綁定背景網址（${bgTargetLabel}）`, url.slice(0, 40));
              ctx.onToast('已套用自訂戰場背景網址');
              paint();
            },
          },
          '套用網址',
        ),
        bgAsset
          ? h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  if (pack.presentation?.backgrounds) {
                    delete pack.presentation.backgrounds[bgTargetKey];
                  }
                  if (bgAssetId && bgAssetId.startsWith('bg_custom_') && pack.assets?.[bgAssetId]) {
                    delete pack.assets[bgAssetId];
                  }
                  ctx.onCommit(pack, `清除自訂戰場背景圖（${bgTargetLabel}）`, '恢復預設背景');
                  ctx.onToast('已恢復預設背景');
                  paint();
                },
              },
              '✕ 清除自訂底圖',
            )
          : null,
        bgFileInput,
      ),
      bgAsset
        ? h(
            'div',
            { style: { marginTop: '10px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' } },
            h('img', {
              src: bgAsset.uri,
              alt: bgAsset.label || '戰場背景預覽',
              style: {
                width: '180px',
                height: '100px',
                objectFit: 'cover',
                borderRadius: '8px',
                border: '1px solid var(--line)',
              },
            }),
            h(
              'div',
              { style: { fontSize: '12px', color: 'var(--fg-muted)' } },
              `目前使用：${bgAsset.label || bgAsset.id}（${bgAsset.uri.startsWith('data:') ? '已內嵌離線資料' : '外部連結'}）`,
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  const res = saveBackgroundToShared({
                    label: bgAsset.label || bgAsset.id,
                    uri: bgAsset.uri,
                    mimeType: bgAsset.mimeType,
                  });
                  ctx.onToast(res.ok ? `已將「${bgAsset.label || bgAsset.id}」收藏至全區共用背景庫` : `收藏失敗：${res.error}`);
                },
              },
              '⭐ 存至全區共用',
            ),
          )
        : h(
            'div',
            { className: 'studio-muted', style: { fontSize: '12px', marginTop: '6px' } },
            '目前使用內建程式繪製背景（會自動隨上方選擇的皮膚變化）。上傳星雲圖、海圖或古地圖即可覆蓋底圖。',
          ),
    );

    // ── Section 2: Per-Scenario & Pack-Default BGM Manager ──
    const isScenarioBgmMode = bgmTargetKey !== 'default';
    const bgmScenarioId = isScenarioBgmMode ? bgmTargetKey : undefined;
    const bgmTargetLabel = isScenarioBgmMode
      ? pack.scenarios.find((s) => s.id === bgmTargetKey)?.name ?? bgmTargetKey
      : '全專案預設配樂';
    const activeSlots: BgmSlot[] = isScenarioBgmMode
      ? ['deploy', 'battle', 'climax', 'victory', 'defeat']
      : BGM_SLOTS;

    const bgmRows = activeSlots.map((slot) => {
      const scBoundId =
        isScenarioBgmMode && slot !== 'menu'
          ? pack.presentation?.scenarioBgm?.[bgmTargetKey]?.[slot]
          : undefined;
      const defaultBoundId = pack.presentation?.bgm?.[slot];
      const boundId = isScenarioBgmMode ? scBoundId : defaultBoundId;
      const asset = boundId ? pack.assets?.[boundId] : undefined;
      const inheritedAsset = !asset && isScenarioBgmMode && defaultBoundId ? pack.assets?.[defaultBoundId] : undefined;
      const isPlaying = playingSlot === slot;

      const audioFileInput = h('input', {
        type: 'file',
        accept: 'audio/flac,audio/mpeg,audio/ogg,audio/wav,audio/mp4,.flac,.mp3,.ogg,.wav,.m4a',
        style: { display: 'none' },
        onChange: async () => {
          const f = audioFileInput.files?.[0];
          audioFileInput.value = '';
          if (!f) return;
          try {
            const dataUri = await readFileAsDataUri(f, 25 * 1024 * 1024);
            const id = isScenarioBgmMode ? `bgm_sc_${bgmTargetKey}_${slot}` : `bgm_local_${slot}`;
            const guessedMime =
              f.type ||
              (f.name.toLowerCase().endsWith('.flac')
                ? 'audio/flac'
                : f.name.toLowerCase().endsWith('.ogg')
                  ? 'audio/ogg'
                  : f.name.toLowerCase().endsWith('.wav')
                    ? 'audio/wav'
                    : 'audio/mpeg');
            pack.assets = {
              ...(pack.assets ?? {}),
              [id]: {
                id,
                kind: 'bgm',
                uri: dataUri,
                mimeType: guessedMime,
                source: 'inline',
                label: f.name,
              },
            };
            if (isScenarioBgmMode && slot !== 'menu') {
              const prevSc = pack.presentation?.scenarioBgm ?? {};
              pack.presentation = {
                ...(pack.presentation ?? {}),
                scenarioBgm: {
                  ...prevSc,
                  [bgmTargetKey]: { ...(prevSc[bgmTargetKey] ?? {}), [slot]: id },
                },
              };
            } else {
              pack.presentation = {
                ...(pack.presentation ?? {}),
                bgm: { ...(pack.presentation?.bgm ?? {}), [slot]: id },
              };
            }
            stopPreview();
            ctx.onCommit(pack, `綁定 ${bgmTargetLabel} · ${BGM_SLOT_LABELS[slot]} BGM`, f.name);
            ctx.onToast(`已將「${f.name}」內嵌至【${bgmTargetLabel} · ${BGM_SLOT_LABELS[slot]}】`);
            paint();
          } catch (err) {
            ctx.onToast(err instanceof Error ? err.message : String(err));
          }
        },
      }) as HTMLInputElement;

      const localSelect =
        localTracks.length > 0
          ? h(
              'select',
              {
                className: 'select',
                style: { maxWidth: '215px', fontSize: '12px' },
                onChange: (e: Event) => {
                  const trackId = (e.target as HTMLSelectElement).value;
                  const track = localTracks.find((t) => t.id === trackId);
                  if (!track) return;
                  pack.assets = {
                    ...(pack.assets ?? {}),
                    [track.id]: {
                      id: track.id,
                      kind: 'bgm',
                      uri: track.url,
                      source: 'pack',
                      label: `${track.title}（${track.license ?? 'CC0'}）`,
                    },
                  };
                  if (isScenarioBgmMode && slot !== 'menu') {
                    const prevSc = pack.presentation?.scenarioBgm ?? {};
                    pack.presentation = {
                      ...(pack.presentation ?? {}),
                      scenarioBgm: {
                        ...prevSc,
                        [bgmTargetKey]: { ...(prevSc[bgmTargetKey] ?? {}), [slot]: track.id },
                      },
                    };
                  } else {
                    pack.presentation = {
                      ...(pack.presentation ?? {}),
                      bgm: { ...(pack.presentation?.bgm ?? {}), [slot]: track.id },
                    };
                  }
                  stopPreview();
                  playingSlot = slot;
                  previewPlayer.setVolume(0.68);
                  previewPlayer.playForContext(pack, slot as BgmContext, bgmScenarioId);
                  ctx.onCommit(pack, `套用公用 CC0 曲目至 ${bgmTargetLabel} · ${BGM_SLOT_LABELS[slot]}`, track.title);
                  ctx.onToast(`已套用並試聽公用曲目：${track.title}`);
                  paint();
                },
              },
              h('option', { value: '' }, `📚 公用 CC0 曲庫（${localTracks.length} 首）…`),
              ...localTracks.map((t) =>
                h('option', { value: t.id, selected: boundId === t.id ? true : undefined }, t.title),
              ),
            )
          : null;

      const asSelect =
        asSongs.length > 0
          ? h(
              'select',
              {
                className: 'select',
                style: { maxWidth: '190px', fontSize: '12px' },
                onChange: (e: Event) => {
                  const songId = (e.target as HTMLSelectElement).value;
                  const song = asSongs.find((s) => s.id === songId);
                  if (!song) return;
                  if (song.playable === false || (!song.proxyAudioUrl && !song.audioPath)) {
                    ctx.onToast(`「${song.title}」尚未在 Audio Studio 產出音檔，請先至 AS 渲染或鎖定草稿`);
                    return;
                  }
                  bindAsSongToPack(pack, song, slot, bgmScenarioId);
                  stopPreview();
                  playingSlot = slot;
                  previewPlayer.setVolume(0.68);
                  previewPlayer.playForContext(pack, slot as BgmContext, bgmScenarioId);
                  ctx.onCommit(pack, `綁定 AS 曲目至 ${bgmTargetLabel} · ${BGM_SLOT_LABELS[slot]}`, song.title);
                  ctx.onToast(`已綁定並試聽 Audio Studio 曲目：${song.title}`);
                  paint();
                },
              },
              h('option', { value: '' }, '🎵 套用 AS 曲目…'),
              ...asSongs.map((s) =>
                h('option', { value: s.id, selected: asset?.label === s.title ? true : undefined }, s.title),
              ),
            )
          : null;

      return h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
            padding: '8px 10px',
            borderRadius: '8px',
            border: '1px solid var(--line)',
            background: isPlaying ? 'var(--accent-soft)' : 'var(--bg-sunken)',
          },
        },
        h(
          'div',
          { style: { minWidth: '180px', flex: '1' } },
          h('div', { style: { fontWeight: '700', fontSize: '13px' } }, `${BGM_SLOT_LABELS[slot]}（${slot}）`),
          h(
            'div',
            { style: { fontSize: '11.5px', color: asset ? 'var(--ok)' : 'var(--fg-muted)' } },
            asset
              ? `🎵 ${isScenarioBgmMode ? '[單場專屬] ' : ''}${asset.label || asset.id}（${describeBgmSource(asset)}）`
              : inheritedAsset
                ? `↳ 繼承全專案預設：${inheritedAsset.label || inheritedAsset.id}`
                : '🎻 內建多聲部交響合成器（依上方曲風）',
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
          h(
            'button',
            {
              className: `btn btn-sm${isPlaying ? ' btn-primary' : ''}`,
              onClick: () => {
                if (isPlaying) {
                  stopPreview();
                } else {
                  stopPreview();
                  playingSlot = slot;
                  previewPlayer.setVolume(0.65);
                  previewPlayer.playForContext(pack, slot as BgmContext, bgmScenarioId);
                }
                paint();
              },
            },
            isPlaying ? '⏹ 停止試聽' : '▶ 試聽',
          ),
          h('button', { className: 'btn btn-sm', onClick: () => audioFileInput.click() }, '📁 上傳音檔（FLAC/MP3/OGG/WAV）'),
          localSelect,
          asSelect,
          asset
            ? h(
                'button',
                {
                  className: 'btn btn-sm',
                  title: '收藏此曲目至全區共用音樂庫，供其他專案一鍵套用',
                  onClick: () => {
                    const res = saveBgmToShared({
                      label: asset.label || asset.id,
                      uri: asset.uri,
                      mimeType: asset.mimeType,
                      source: asset.source,
                    });
                    ctx.onToast(res.ok ? `已將「${asset.label || asset.id}」收藏至全區共用音樂庫` : `收藏失敗：${res.error}`);
                  },
                },
                '⭐ 存至全區',
              )
            : null,
          (() => {
            const profileNow = resolveBgmProfile(pack, bgmScenarioId);
            const builtinId = hasBuiltinBgm(profileNow) ? builtinBgmAssetId(profileNow, slot) : null;
            const projectMode = !(isScenarioBgmMode && slot !== 'menu');
            if (!projectMode) {
              return asset
                ? h(
                    'button',
                    {
                      className: 'btn btn-sm',
                      title: '改回繼承專案預設',
                      onClick: () => {
                        if (pack.presentation?.scenarioBgm?.[bgmTargetKey]) {
                          delete pack.presentation.scenarioBgm[bgmTargetKey][slot];
                        }
                        stopPreview();
                        ctx.onCommit(pack, `重置 ${bgmTargetLabel} · ${BGM_SLOT_LABELS[slot]} BGM`, '改回繼承全專案預設');
                        paint();
                      },
                    },
                    '✕ 改回預設',
                  )
                : null;
            }
            // Already on this style's bundled MP3: nothing to restore.
            if (builtinId && asset?.id === builtinId) return null;
            return h(
              'button',
              {
                className: 'btn btn-sm',
                title: builtinId
                  ? `改用內建 MP3：${BUILTIN_BGM_PROFILE_LABELS[profileNow as keyof typeof BUILTIN_BGM_PROFILE_LABELS] ?? profileNow}`
                  : '此曲風沒有內建 MP3，改回即時合成器',
                onClick: () => {
                  if (builtinId && hasBuiltinBgm(profileNow)) {
                    // Clear the slot first so bindBuiltinBgm treats it as free.
                    if (pack.presentation?.bgm) delete pack.presentation.bgm[slot];
                    bindBuiltinBgm(pack, profileNow, { slots: [slot] });
                  } else if (pack.presentation?.bgm) {
                    delete pack.presentation.bgm[slot];
                  }
                  stopPreview();
                  ctx.onCommit(pack, `恢復內建 · ${BGM_SLOT_LABELS[slot]} BGM`, builtinId ? '內建 MP3' : '即時合成器');
                  paint();
                },
              },
              asset ? '✕ 恢復內建 MP3' : '🎵 套用內建 MP3',
            );
          })(),
          audioFileInput,
        ),
      );
    });

    const currentBgmProfile = resolveBgmProfile(pack, bgmScenarioId);
    const hasScenarioMusicOverride =
      isScenarioBgmMode &&
      (Boolean(pack.presentation?.scenarioBgmProfiles?.[bgmTargetKey]) ||
        Object.keys(pack.presentation?.scenarioBgm?.[bgmTargetKey] ?? {}).length > 0);

    const triggerAceBgmGenerate = async (profileId: string, profileTitle: string) => {
      if (aceBgmBusy) return;
      const preset = ACE_STEP_PROFILE_PRESETS[profileId] ?? ACE_STEP_PROFILE_PRESETS.symphonic_space;
      const targetSlots: BgmSlot[] = aceBgmSlot === 'all' ? [...BGM_SLOTS] : [aceBgmSlot];

      aceBgmBusy = true;
      aceBgmAbort = false;
      aceBgmResults = [];
      let activeSlotIdx = 0;
      let slotStarted = Date.now();
      const totalStarted = Date.now();

      const formatRunningMsg = () => {
        const slot = targetSlots[activeSlotIdx] ?? 'battle';
        const sec = Math.floor((Date.now() - slotStarted) / 1000);
        const batchTag = targetSlots.length > 1 ? `[${activeSlotIdx + 1}/${targetSlots.length}] ` : '';
        return `⏳ ${batchTag}ComfyUI ACE-Step 1.5 作曲中（+${sec}s，${preset.shortLabel}・${BGM_SLOT_LABELS[slot]}・自動存進全區共用 BGM 庫）…`;
      };

      aceBgmStatusMsg = formatRunningMsg();
      paintBgmAceBar();
      const timer = window.setInterval(() => {
        if (!aceBgmBusy) return;
        aceBgmStatusMsg = formatRunningMsg();
        if (aceBgmStatusEl) aceBgmStatusEl.textContent = aceBgmStatusMsg;
      }, 1000);

      try {
        for (let i = 0; i < targetSlots.length; i += 1) {
          if (aceBgmAbort) break;
          activeSlotIdx = i;
          slotStarted = Date.now();
          const slot = targetSlots[i];
          const slotMood = ACE_STEP_SLOT_MOOD[slot] ?? ACE_STEP_SLOT_MOOD.battle;
          const bpm = Math.max(60, Math.min(180, preset.bpm + slotMood.bpmDelta));
          const dur =
            targetSlots.length > 1 && (slot === 'victory' || slot === 'defeat')
              ? Math.min(aceBgmDuration, 45)
              : aceBgmDuration;
          const tags = `${preset.tags}, ${slotMood.suffix}`;
          const sharedLabel = `ACE1.5_${preset.shortLabel}_${BGM_SLOT_LABELS[slot].split('（')[0]}_${dur}s`;

          aceBgmStatusMsg = formatRunningMsg();
          if (aceBgmStatusEl) aceBgmStatusEl.textContent = aceBgmStatusMsg;

          const res = await fetch('./api/integrations/comfy-bgm-generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              comfyUrl: endpoints.comfyUrl || 'http://127.0.0.1:8188',
              tags,
              lyrics: '[Instrumental]',
              bpm,
              duration: dur,
              keyscale: preset.keyscale,
              savePrefix: `bgm_${profileId}_${slot}`,
              saveToShared: true,
              sharedLabel,
              sharedTags: ['ace-step-1.5', profileId, slot],
            }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            audioUrl?: string;
            dataUri?: string;
            sharedItem?: { id: string; uri: string; label: string } | null;
            duration?: number;
            seed?: number;
            elapsedSec?: number;
            error?: string;
          };
          if (!res.ok || !data.ok || !(data.audioUrl || data.dataUri)) {
            throw new Error(`「${BGM_SLOT_LABELS[slot]}」失敗：${data.error || `HTTP ${res.status}`}`);
          }
          const finalUrl = data.audioUrl || data.dataUri || '';
          aceBgmResults.push({
            profileId,
            profileTitle,
            slot,
            audioUrl: finalUrl,
            label: data.sharedItem?.label || sharedLabel,
            duration: data.duration || dur,
            seed: data.seed || 0,
            elapsedSec: data.elapsedSec || 0,
            savedToShared: Boolean(data.sharedItem),
          });
          paintBgmAceBar();
        }

        const totalSec = Math.round((Date.now() - totalStarted) / 1000);
        if (aceBgmAbort) {
          aceBgmStatusMsg = `⏹ 已停止剩餘佇列：目前已完成 ${aceBgmResults.length} / ${targetSlots.length} 首（總耗時 ${totalSec}s，已自動存進全區 BGM 庫）。`;
          ctx.onToast(`⏹ 已停止連出，保留已完成的 ${aceBgmResults.length} 首曲目`);
        } else if (aceBgmResults.length > 1) {
          aceBgmStatusMsg = `✅ 全部 ${aceBgmResults.length} 情境曲目連出完成（總耗時 ${totalSec}s）！皆已自動存入「全區共用素材庫 → BGM 音樂收藏」。`;
          ctx.onToast(`🎵 ACE-Step 1.5 已連出整套 ${aceBgmResults.length} 首共用 BGM！`);
        } else if (aceBgmResults.length === 1) {
          const item = aceBgmResults[0];
          aceBgmStatusMsg = `✅ ACE-Step 1.5 作曲完成（${item.elapsedSec}s，Seed ${item.seed}）！${item.savedToShared ? '已自動存入「全區共用素材庫 → BGM 音樂收藏」（跨專案共用）' : ''}`;
          ctx.onToast(`🎵 ACE-Step 1.5 已產出共用 BGM：${item.label}`);
        }
      } catch (err) {
        aceBgmStatusMsg = `❌ ACE-Step 1.5 作曲中斷：${err instanceof Error ? err.message : String(err)}`;
        ctx.onToast('ACE-Step 1.5 作曲失敗，請確認本機 ComfyUI (:8188) 已啟動');
      } finally {
        window.clearInterval(timer);
        aceBgmBusy = false;
        aceBgmAbort = false;
        paintBgmAceBar();
      }
    };

    const bindAceTrackToPack = (item: (typeof aceBgmResults)[number]) => {
      const slot = item.slot;
      const assetId = `bgm_ace_${item.profileId}_${slot}_${Date.now().toString(36).slice(-4)}`;
      pack.assets = {
        ...(pack.assets ?? {}),
        [assetId]: {
          id: assetId,
          kind: 'bgm',
          uri: item.audioUrl,
          mimeType: 'audio/mpeg',
          source: 'pack',
          label: item.label,
        },
      };
      if (isScenarioBgmMode && slot !== 'menu') {
        const prev = pack.presentation?.scenarioBgm ?? {};
        pack.presentation = {
          ...(pack.presentation ?? {}),
          scenarioBgm: {
            ...prev,
            [bgmTargetKey]: { ...(prev[bgmTargetKey] ?? {}), [slot]: assetId },
          },
        };
      } else {
        pack.presentation = {
          ...(pack.presentation ?? {}),
          bgm: { ...(pack.presentation?.bgm ?? {}), [slot]: assetId },
        };
      }
    };

    const paintBgmAceBar = () => {
      clearChildren(bgmAceHost);
      bgmAceHost.append(
        h(
          'div',
          {
            style: {
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'var(--bg-sunken)',
              border: '1px solid var(--line)',
              marginBottom: '12px',
              fontSize: '12px',
            },
          },
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
            h('strong', null, '🎼 ComfyUI ACE-Step 1.5 共用 BGM 直出設定：'),
            h('span', { className: 'studio-muted' }, '目標情境：'),
            h(
              'select',
              {
                className: 'select',
                style: { width: 'auto' },
                onChange: (e: Event) => {
                  aceBgmSlot = (e.target as HTMLSelectElement).value as BgmSlot | 'all';
                  paintBgmAceBar();
                },
              },
              h(
                'option',
                { value: 'all', selected: aceBgmSlot === 'all' ? true : undefined },
                '🎼 全部 6 情境連出（主選單→佈陣→交戰→高潮→勝利→敗北）',
              ),
              ...BGM_SLOTS.map((s) =>
                h('option', { value: s, selected: s === aceBgmSlot ? true : undefined }, BGM_SLOT_LABELS[s]),
              ),
            ),
            h('span', { className: 'studio-muted' }, '長度：'),
            h(
              'select',
              {
                className: 'select',
                style: { width: 'auto' },
                onChange: (e: Event) => {
                  aceBgmDuration = Number((e.target as HTMLSelectElement).value) || 60;
                  paintBgmAceBar();
                },
              },
              h('option', { value: '45', selected: aceBgmDuration === 45 ? true : undefined }, '45 秒（快速）'),
              h('option', { value: '60', selected: aceBgmDuration === 60 ? true : undefined }, '60 秒（標準循環）'),
              h('option', { value: '90', selected: aceBgmDuration === 90 ? true : undefined }, '90 秒（完整交響）'),
            ),
            ...(aceBgmBusy && aceBgmSlot === 'all'
              ? [
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'btn btn-sm',
                      onClick: () => {
                        aceBgmAbort = true;
                        ctx.onToast('將在目前這首完成後停止剩餘佇列');
                      },
                    },
                    '⏹ 停止剩餘佇列',
                  ),
                ]
              : []),
            h('span', { className: 'studio-muted' }, '（點上方任一曲風卡片的「🎵 ACE 1.5 生曲入全區庫」即可直出 MP3 並跨專案共用）'),
          ),
          (aceBgmStatusEl = h(
            'div',
            {
              className: 'studio-muted',
              style: {
                marginTop: '6px',
                fontWeight: '600',
                display: aceBgmStatusMsg ? 'block' : 'none',
              },
            },
            aceBgmStatusMsg,
          )),
          ...(aceBgmResults.length > 0
            ? [
                h(
                  'div',
                  {
                    style: {
                      marginTop: '8px',
                      padding: '8px',
                      borderRadius: '6px',
                      border: '1px solid var(--accent)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    },
                  },
                  ...(aceBgmResults.length > 1
                    ? [
                        h(
                          'div',
                          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '4px' } },
                          h('strong', null, `✅ 已完成 ${aceBgmResults.length} 首曲目（均已存入全區共用庫）`),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'btn btn-primary btn-sm',
                              onClick: () => {
                                for (const item of aceBgmResults) {
                                  bindAceTrackToPack(item);
                                }
                                ctx.onCommit(pack, '批次套用 ACE-Step 1.5 整套 BGM', `${aceBgmResults.length} 個情境槽位`);
                                ctx.onToast(`✅ 已將整套 ${aceBgmResults.length} 首 ACE-Step 1.5 曲目一鍵套用到本專案！`);
                                paint();
                              },
                            },
                            `✅ 全部 ${aceBgmResults.length} 首一鍵套用到本專案各槽位`,
                          ),
                          h('a', { className: 'btn btn-sm', href: '#/shared' }, '🌐 前往全區 BGM 庫'),
                        ),
                      ]
                    : []),
                  ...aceBgmResults.map((item) =>
                    h(
                      'div',
                      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
                      h('strong', { style: { minWidth: '180px' } }, `🎵 ${item.label}`),
                      h('audio', {
                        controls: true,
                        src: item.audioUrl,
                        style: { height: '28px' },
                      }),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: aceBgmResults.length === 1 ? 'btn btn-primary btn-sm' : 'btn btn-sm',
                          onClick: () => {
                            bindAceTrackToPack(item);
                            ctx.onCommit(pack, `套用 ACE-Step 1.5 共用 BGM（${BGM_SLOT_LABELS[item.slot]}）`, item.label);
                            ctx.onToast(`✅ 已套用「${item.label}」至本專案「${BGM_SLOT_LABELS[item.slot]}」槽位！`);
                            paint();
                          },
                        },
                        `✅ 套用至「${BGM_SLOT_LABELS[item.slot]}」`,
                      ),
                    ),
                  ),
                ),
              ]
            : []),
        ),
      );
    };
    paintBgmAceBar();

    const bgmProfileGrid = h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '8px',
          marginBottom: '10px',
        },
      },
      ...BGM_PROFILES.map((prof) => {
        const active = currentBgmProfile === prof.id;
        const isThisPlaying = playingProfileId === prof.id && playingSlot !== null;
        return h(
          'div',
          {
            className: 'theme-card',
            style: {
              borderColor: active ? 'var(--accent)' : 'var(--line)',
              background: active ? 'var(--accent-soft)' : 'var(--bg-sunken)',
              cursor: 'default',
            },
          },
          h('div', { className: 'theme-card-name', style: { fontSize: '12.5px' } }, active ? `✓ ${prof.title}` : prof.title),
          h('div', { className: 'theme-card-sub' }, prof.subtitle),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' } },
            h(
              'button',
              {
                className: `btn btn-sm${active ? ' btn-primary' : ''}`,
                onClick: () => {
                  if (isThisPlaying) {
                    stopPreview();
                    paint();
                    return;
                  }
                  if (isScenarioBgmMode) {
                    pack.presentation = {
                      ...(pack.presentation ?? {}),
                      scenarioBgmProfiles: {
                        ...(pack.presentation?.scenarioBgmProfiles ?? {}),
                        [bgmTargetKey]: prof.id,
                      },
                    };
                  } else {
                    pack.presentation = { ...(pack.presentation ?? {}), bgmProfile: prof.id };
                    // Switch every slot still on bundled music (or empty) to this style's MP3s;
                    // the user's own uploads / Audio Studio / shared-library tracks are kept.
                    if (hasBuiltinBgm(prof.id)) bindBuiltinBgm(pack, prof.id);
                  }
                  stopPreview();
                  playingSlot = 'battle';
                  playingProfileId = prof.id;
                  previewPlayer.setVolume(0.68);
                  previewPlayer.playForContext(pack, 'battle', bgmScenarioId);
                  ctx.onCommit(pack, `切換配樂曲風（${bgmTargetLabel}）`, prof.title);
                  ctx.onToast(`已套用並試聽「${prof.title}」（再點一次可停止）`);
                  paint();
                },
              },
              isThisPlaying ? '⏹ 停止試聽' : active ? '▶ 試聽此曲風' : '套用並試聽',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'btn btn-sm',
                disabled: aceBgmBusy ? true : undefined,
                onClick: () => void triggerAceBgmGenerate(prof.id, prof.title),
              },
              '🎵 ACE 1.5 生曲入全區庫',
            ),
          ),
        );
      }),
    );

    const bgmCard = h(
      'div',
      { className: 'studio-card', style: { marginTop: '12px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
        h('h3', { style: { margin: '0' } }, '2. 內建多聲部交響／軍樂曲風 ＋ 單場專屬／6 情境自訂 BGM'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          playingSlot
            ? h('button', { className: 'btn btn-sm', onClick: () => { stopPreview(); paint(); } }, '⏹ 全部靜音')
            : null,
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: async () => {
                ctx.onToast(`正在連線 Audio Studio (${endpoints.asUrl}) 讀取曲庫…`);
                const res = await fetchAsSongs(endpoints.asUrl);
                if (!res.online || res.songs.length === 0) {
                  asStatusText = res.error || 'Audio Studio 未啟動或曲庫為空（可直接用「上傳 MP3/OGG/WAV」）';
                  ctx.onToast(asStatusText);
                } else {
                  asSongs = res.songs;
                  asStatusText = `✅ 已連線 Audio Studio，載入 ${asSongs.length} 首曲目，可於下方各槽位直接挑選！`;
                  ctx.onToast(`已載入 Audio Studio ${asSongs.length} 首曲目`);
                }
                paint();
              },
            },
            '🎼 載入 Audio Studio (AS) 曲庫',
          ),
        ),
      ),
      h(
        'div',
        {
          style: {
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: '10px',
            padding: '8px 10px',
            borderRadius: '8px',
            background: 'var(--bg-sunken)',
            border: '1px solid var(--line)',
          },
        },
        h('strong', { style: { fontSize: '12.5px' } }, '🎵 音樂套用對象：'),
        h(
          'select',
          {
            className: 'select',
            style: { flex: '1', minWidth: '240px', maxWidth: '440px' },
            onChange: (e: Event) => {
              stopPreview();
              bgmTargetKey = (e.target as HTMLSelectElement).value;
              paint();
            },
          },
          h(
            'option',
            { value: 'default', selected: bgmTargetKey === 'default' ? true : undefined },
            '🌐 全專案預設配樂（所有未個別指定的戰役共用）',
          ),
          ...pack.scenarios.map((sc) => {
            const hasOwn =
              Boolean(pack.presentation?.scenarioBgmProfiles?.[sc.id]) ||
              Object.keys(pack.presentation?.scenarioBgm?.[sc.id] ?? {}).length > 0;
            return h(
              'option',
              { value: sc.id, selected: bgmTargetKey === sc.id ? true : undefined },
              `${hasOwn ? '🎵 ' : '▫️ '}單場專屬：${sc.name}`,
            );
          }),
        ),
        hasScenarioMusicOverride
          ? h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  if (pack.presentation?.scenarioBgmProfiles) {
                    delete pack.presentation.scenarioBgmProfiles[bgmTargetKey];
                  }
                  if (pack.presentation?.scenarioBgm) {
                    delete pack.presentation.scenarioBgm[bgmTargetKey];
                  }
                  stopPreview();
                  ctx.onCommit(pack, '清除單場專屬配樂', bgmTargetLabel);
                  ctx.onToast(`「${bgmTargetLabel}」已改回繼承全專案預設配樂`);
                  paint();
                },
              },
              '✕ 全部改回專案預設',
            )
          : null,
      ),
      h(
        'div',
        { style: { fontSize: '12px', fontWeight: '700', marginBottom: '6px' } },
        `內建 5 套多聲部管弦／軍樂風格（目前套用至：${bgmTargetLabel}）`,
      ),
      bgmProfileGrid,
      bgmAceHost,
      h('div', { className: 'studio-muted', style: { fontSize: '12px', marginBottom: '10px' } }, asStatusText),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, ...bgmRows),
    );

    // ── Section 3: SFX Profile ──
    const sfxCard = h(
      'div',
      { className: 'studio-card', style: { marginTop: '12px' } },
      h('h3', null, '3. 戰場音效配置（SFX Profile）'),
      h(
        'div',
        { className: 'field', style: { maxWidth: '380px' } },
        h('label', null, '武器開火與命中音效風格'),
        h(
          'select',
          {
            className: 'select',
            onChange: (e: Event) => {
              const v = (e.target as HTMLSelectElement).value;
              pack.presentation = {
                ...(pack.presentation ?? {}),
                sfxProfile: v === 'auto' ? undefined : v,
              };
              ctx.onCommit(pack, '切換戰場音效風格', v);
              ctx.onToast(`音效風格已切換為：${v}`);
            },
          },
          h('option', { value: 'auto', selected: !pack.presentation?.sfxProfile ? true : undefined }, '依領域自動（預設）'),
          h('option', { value: 'naval', selected: pack.presentation?.sfxProfile === 'naval' ? true : undefined }, '海戰重砲與水柱（naval）'),
          h('option', { value: 'land', selected: pack.presentation?.sfxProfile === 'land' ? true : undefined }, '陸戰步槍齊射與野砲（land）'),
          h('option', { value: 'space', selected: pack.presentation?.sfxProfile === 'space' ? true : undefined }, '宇宙光束砲與護盾衝擊（space）'),
        ),
      ),
    );

    // ── Section 4: Project Asset Spec & Missing Asset Scanner (GIN3 feedback) ──
    const checklist = computeProjectAssetChecklist(pack);
    const specCard = h(
      'div',
      { className: 'studio-card', style: { marginTop: '12px' } },
      h(
        'div',
        {
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            marginBottom: '8px',
          },
        },
        h('h3', { style: { margin: '0' } }, '4. 專案資產規格清單與缺檔掃描（ASSETS_SPEC）'),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h(
            'span',
            { className: 'studio-muted', style: { fontSize: '12px', fontWeight: '700' } },
            `已就緒 ${checklist.ready} / ${checklist.total}（待補 ${checklist.missing} 項）`,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'btn primary',
              onClick: () => {
                const md = generateProjectAssetsSpecMarkdown(pack);
                const slug = (pack.strategic?.id || pack.rules.domain || 'project').replace(/[^a-zA-Z0-9_-]/g, '_');
                const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `ASSETS_SPEC_${slug}.md`;
                a.click();
                URL.revokeObjectURL(url);
                ctx.onToast(`已匯出 ASSETS_SPEC_${slug}.md（共 ${checklist.total} 項規格）`);
              },
            },
            '📄 下載 ASSETS_SPEC.md',
          ),
        ),
      ),
      h(
        'p',
        { className: 'studio-muted', style: { fontSize: '12px', marginTop: '0', marginBottom: '8px' } },
        '自動掃描本專案的背景、6 情境 BGM、將領頭像、單位精靈與要塞圖示；缺檔項目會優雅降級為內建圖標／文字徽章／合成音樂，方便分批產圖覆蓋。',
      ),
      h(
        'div',
        {
          style: {
            maxHeight: '240px',
            overflowY: 'auto',
            border: '1px solid var(--studio-border, rgba(148,163,184,0.25))',
            borderRadius: '6px',
          },
        },
        h(
          'table',
          { style: { width: '100%', borderCollapse: 'collapse', fontSize: '12px' } },
          h(
            'thead',
            null,
            h(
              'tr',
              { style: { textAlign: 'left', borderBottom: '1px solid rgba(148,163,184,0.25)' } },
              h('th', { style: { padding: '6px 8px' } }, '狀態'),
              h('th', { style: { padding: '6px 8px' } }, '類別'),
              h('th', { style: { padding: '6px 8px' } }, '建議路徑'),
              h('th', { style: { padding: '6px 8px' } }, '用途'),
            ),
          ),
          h(
            'tbody',
            null,
            ...checklist.rows.slice(0, 60).map((row) =>
              h(
                'tr',
                { style: { borderBottom: '1px solid rgba(148,163,184,0.12)' } },
                h('td', { style: { padding: '5px 8px', whiteSpace: 'nowrap' } }, row.ready ? '✅ 就緒' : '⬜ 待補'),
                h('td', { style: { padding: '5px 8px', whiteSpace: 'nowrap' } }, row.category),
                h('td', { style: { padding: '5px 8px', fontFamily: 'monospace', fontSize: '11px' } }, row.suggestedPath),
                h('td', { style: { padding: '5px 8px' } }, row.purpose),
              ),
            ),
          ),
        ),
      ),
    );

    // ── Section 5: AI Art Direct Generation Workstation (isolated in promptHost to prevent scroll jump) ──
    const paintPromptSection = () => {
      const scrollParent5 = findScrollParent(container);
      const savedTop5 = scrollParent5 ? scrollParent5.scrollTop : window.scrollY;
      clearChildren(promptHost);

      const builtMoss = buildMossStructuredPrompt({
        pack,
        kind: promptKind,
        era: promptEra,
        style: promptStyle,
        darkBg: promptDarkBg,
        brightness: promptBrightness,
        focusLabel: promptFocus,
        portraitSource: promptSourceMode,
        factionFilter: promptFactionFilter,
        onlyMissingPortraits: true,
        batchIndex: promptBatchIndex,
      });
    const activeJsonText = customLlmJsonText ?? builtMoss.jsonText;
    const activeCompiledText = customLlmCompiledText ?? builtMoss.compiledPrompt;
    const displayPromptText = promptOutputView === 'json' ? activeJsonText : activeCompiledText;
    const isPortraitGrid = promptKind === 'portrait_4x4' || promptKind === 'portrait_3x3';

    const resetCustomLlm = () => {
      customLlmJsonText = null;
      customLlmCompiledText = null;
    };

    const promptTextarea = h('textarea', {
      className: 'textarea',
      rows: promptOutputView === 'json' ? '10' : '5',
      style: { width: '100%', fontFamily: 'monospace', fontSize: '11.5px', marginTop: '8px' },
      value: displayPromptText,
      onChange: (e: Event) => {
        const val = (e.target as HTMLTextAreaElement).value;
        if (promptOutputView === 'json') {
          customLlmJsonText = val;
        } else {
          customLlmCompiledText = val;
        }
      },
    }) as HTMLTextAreaElement;

    const strategicFactions = pack.strategic?.factions ?? [];
    const totalCmdsForFilter = (pack.strategic?.commanders ?? []).filter((c) => {
      if (promptFactionFilter !== 'all' && c.faction !== promptFactionFilter) return false;
      const assetsMap = pack.assets ?? {};
      return !(c.portraitAssetId && assetsMap[c.portraitAssetId]);
    }).length;
    const perBatch = promptKind === 'portrait_3x3' ? 9 : 16;
    const batchCount = Math.max(1, Math.ceil(totalCmdsForFilter / perBatch));
    if (promptBatchIndex >= batchCount) promptBatchIndex = 0;

    const triggerLlmRefine = async () => {
      const reqText = promptFocus.trim() || `強化「${pack.strategic?.title || pack.rules.title}」的歷史服飾與光影細節`;
      llmRefining = true;
      comfyStatusMsg = '✨ 正在呼叫 LLM 依需求改寫 MOSS 結構化 JSON…';
      paintPromptSection();
      try {
        const res = await fetch('./api/ai/llm-complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: buildMossLlmRefinePrompt({
              baseResult: builtMoss,
              customRequirement: reqText,
              projectTitle: pack.strategic?.title || pack.rules.title,
            }),
            systemPrompt: 'Output strictly valid JSON matching the exact MOSS prompt schema without markdown fences.',
          }),
        });
        const data = (await res.json()) as { ok?: boolean; content?: string; error?: string };
        if (!res.ok || !data.ok || !data.content) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        const cleaned = data.content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        const parsed = JSON.parse(cleaned) as Record<string, unknown>;
        customLlmJsonText = JSON.stringify(parsed, null, 2);
        customLlmCompiledText =
          typeof parsed.compiled_prompt === 'string' && parsed.compiled_prompt.trim()
            ? parsed.compiled_prompt.trim()
            : builtMoss.compiledPrompt;
        comfyStatusMsg = '✅ LLM 已完成客製化 MOSS JSON 擴寫！可直接按下方「🎨 直接以 ComfyUI (MOSS) 產圖」。';
        ctx.onToast('✨ LLM 已產出客製化 MOSS JSON');
      } catch (err) {
        comfyStatusMsg = `⚠️ LLM 擴寫失敗：${err instanceof Error ? err.message : String(err)}`;
        ctx.onToast('LLM 擴寫失敗，已保留程式直出 JSON');
      } finally {
        llmRefining = false;
        paintPromptSection();
      }
    };

    const triggerComfyGenerate = async () => {
      comfyBusy = true;
      const started = Date.now();
      comfyStatusMsg = `⏳ 已送出至本機 ComfyUI（${endpoints.comfyUrl || 'http://127.0.0.1:8188'}），MOSS ${comfyQuality === 'turbo' ? '4-step Turbo' : '25-step 精修'} ${builtMoss.width}×${builtMoss.height} 繪製中…`;
      paintPromptSection();
      const timer = window.setInterval(() => {
        if (!comfyBusy) return;
        const sec = Math.floor((Date.now() - started) / 1000);
        comfyStatusMsg = `⏳ ComfyUI MOSS 繪製中（+${sec}s，${builtMoss.width}×${builtMoss.height}・首次載入模型約需 20–40 秒）…`;
        if (comfyStatusEl) {
          comfyStatusEl.textContent = comfyStatusMsg;
        }
      }, 1000);

      try {
        const res = await fetch('./api/integrations/comfy-generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            comfyUrl: endpoints.comfyUrl || 'http://127.0.0.1:8188',
            prompt: activeJsonText,
            negative: builtMoss.negativePrompt,
            width: builtMoss.width,
            height: builtMoss.height,
            quality: comfyQuality,
            savePrefix: `${promptKind}_${promptEra}`,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          dataUri?: string;
          filename?: string;
          width?: number;
          height?: number;
          seed?: number;
          elapsedSec?: number;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.dataUri) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        comfyGenerated = {
          kind: promptKind,
          dataUri: data.dataUri,
          filename: data.filename || `${promptKind}.png`,
          width: data.width || builtMoss.width,
          height: data.height || builtMoss.height,
          seed: data.seed || 0,
          elapsedSec: data.elapsedSec || 0,
          gridSize: builtMoss.gridSize,
          matchedCommanders: [...builtMoss.matchedCommanders],
          matchedTemplates: [...(builtMoss.matchedTemplates ?? [])],
        };
        comfyStatusMsg = `✅ 出圖完成！耗時 ${comfyGenerated.elapsedSec}s（${comfyGenerated.width}×${comfyGenerated.height}，Seed ${comfyGenerated.seed}）`;
        ctx.onToast(`🎨 ComfyUI MOSS 出圖完成（${comfyGenerated.elapsedSec}s）`);
      } catch (err) {
        comfyStatusMsg = `❌ ComfyUI 產圖失敗：${err instanceof Error ? err.message : String(err)}`;
        ctx.onToast('ComfyUI 產圖失敗，請確認本機 ComfyUI (:8188) 已啟動');
      } finally {
        window.clearInterval(timer);
        comfyBusy = false;
        paintPromptSection();
      }
    };

    const previewResultBox = comfyGenerated
      ? h(
          'div',
          {
            style: {
              marginTop: '12px',
              padding: '12px',
              borderRadius: '8px',
              border: '1px solid var(--accent)',
              background: 'var(--bg-sunken)',
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' } },
            h(
              'strong',
              { style: { fontSize: '13px' } },
              `🖼 本次直出預覽（${comfyGenerated.width}×${comfyGenerated.height}｜Seed ${comfyGenerated.seed}｜${comfyGenerated.elapsedSec}s）`,
            ),
            h(
              'a',
              {
                className: 'btn btn-sm',
                href: comfyGenerated.dataUri,
                download: comfyGenerated.filename,
              },
              '💾 下載原圖 PNG',
            ),
          ),
          h('img', {
            src: comfyGenerated.dataUri,
            alt: comfyGenerated.filename,
            style: {
              maxWidth: '100%',
              maxHeight: '420px',
              objectFit: 'contain',
              borderRadius: '6px',
              border: '1px solid rgba(255,255,255,0.16)',
              display: 'block',
              marginBottom: '10px',
            },
          }),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
            ...(comfyGenerated.kind === 'portrait_4x4' || comfyGenerated.kind === 'portrait_3x3'
              ? [
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'btn btn-primary btn-sm',
                      onClick: async () => {
                        if (!comfyGenerated) return;
                        const gSize = (comfyGenerated.gridSize === 3 ? 3 : 4) as 3 | 4;
                        const prefix = (promptFocus.trim() || promptEra).slice(0, 18);
                        try {
                          const slices = await slicePortraitDataUri(comfyGenerated.dataUri, gSize, prefix);
                          const diskSaved = await batchUploadDiskSharedAssets(
                            'portraits',
                            slices.map((s) => ({ label: s.label, dataUri: s.dataUri, tags: [promptEra, 'moss'] })),
                          );
                          const finalItems =
                            diskSaved && diskSaved.length > 0
                              ? diskSaved.map((d) => ({ id: d.id, label: d.label, uri: d.uri, savedAt: d.savedAt }))
                              : slices.map((s) => savePortraitToShared({ label: s.label, uri: s.dataUri, tags: [promptEra, 'moss'] }).item);

                          // Auto-bind to matched commanders in order if available
                          let boundCount = 0;
                          if (comfyGenerated.matchedCommanders.length > 0 && pack.strategic) {
                            const count = Math.min(finalItems.length, comfyGenerated.matchedCommanders.length);
                            for (let i = 0; i < count; i += 1) {
                              applySharedPortraitToCommander(pack, finalItems[i], comfyGenerated.matchedCommanders[i].id);
                              boundCount += 1;
                            }
                            ctx.onCommit(pack, 'MOSS 切圖並綁定將領頭像', `${boundCount} 位將領`);
                          }
                          ctx.onToast(
                            boundCount > 0
                              ? `✂ 已自動切出 ${finalItems.length} 張頭像存入全區庫，並依序綁定給 ${boundCount} 位將領！`
                              : `✂ 已自動切出 ${finalItems.length} 張頭像存入全區頭像庫！`,
                          );
                          paint();
                        } catch (err) {
                          ctx.onToast(`切圖匯入失敗：${err instanceof Error ? err.message : String(err)}`);
                        }
                      },
                    },
                    comfyGenerated.matchedCommanders.length > 0
                      ? `✂ 立即切出 ${(comfyGenerated.gridSize ?? 4) ** 2} 張存入全區庫，並依序綁定給本批 ${comfyGenerated.matchedCommanders.length} 位將領`
                      : `✂ 立即切出 ${(comfyGenerated.gridSize ?? 4) ** 2} 張並存入全區頭像庫`,
                  ),
                ]
              : comfyGenerated.kind === 'unit_sprites_3x3' || comfyGenerated.kind === 'unit_sprites_2x2'
                ? [
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-primary btn-sm',
                        onClick: async () => {
                          if (!comfyGenerated) return;
                          const gSize = (comfyGenerated.gridSize === 2 ? 2 : 3) as 2 | 3;
                          const targets =
                            comfyGenerated.matchedTemplates && comfyGenerated.matchedTemplates.length > 0
                              ? comfyGenerated.matchedTemplates
                              : Object.entries(pack.templates)
                                  .slice(0, gSize * gSize)
                                  .map(([id, t]) => ({ id, label: t.classLabel || id }));
                          try {
                            const slices = await sliceUnitSpritesWithChromaKey(
                              comfyGenerated.dataUri,
                              gSize,
                              targets.map((t) => t.label),
                              128,
                            );
                            const bindCount = Math.min(slices.length, targets.length);
                            const uploadPayload = [];
                            for (let i = 0; i < bindCount; i += 1) {
                              const tpl = targets[i];
                              uploadPayload.push({
                                label: `${promptEra}_${tpl.id}.png`,
                                dataUri: slices[i].dataUri,
                                tags: [promptEra, 'unit_sprite', `tpl_${tpl.id}`],
                              });
                            }
                            const uploaded = await batchUploadDiskSharedAssets('sprites', uploadPayload);
                            pack.assets = { ...(pack.assets ?? {}) };
                            for (let i = 0; i < bindCount; i += 1) {
                              const tpl = targets[i];
                              const diskRec = uploaded?.[i];
                              const assetId = `unit_${tpl.id}`;
                              pack.assets[assetId] = {
                                id: assetId,
                                kind: 'sprite',
                                uri: diskRec?.uri ?? slices[i].dataUri,
                                mimeType: 'image/png',
                                source: diskRec ? 'pack' : 'inline',
                                label: `${tpl.label}（128px 去背精靈）`,
                              };
                            }
                            ctx.onCommit(pack, 'MOSS 切圖去背並存入全區精靈庫', `${bindCount} 種兵種／艦種`);
                            ctx.onToast(
                              uploaded
                                ? `✂ 已自動去背縮放 128×128，存入全區公用庫 (sprites/) 並綁定 ${bindCount} 種兵種／艦種！`
                                : `✂ 已自動去背並縮放成 128×128 透明 PNG，依序綁定 ${bindCount} 種兵種／艦種！`,
                            );
                            paint();
                          } catch (err) {
                            ctx.onToast(`單位精靈切圖去背失敗：${err instanceof Error ? err.message : String(err)}`);
                          }
                        },
                      },
                      `✂ 自動切圖＋綠幕去背＋縮放 128×128，並依序綁定本專案 ${Math.min((comfyGenerated.gridSize ?? 3) ** 2, (comfyGenerated.matchedTemplates?.length || Object.keys(pack.templates).length))} 種兵種／艦種`,
                    ),
                  ]
                : comfyGenerated.kind === 'strategic_map' || comfyGenerated.kind === 'tactical_bg'
                ? [
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-primary btn-sm',
                        onClick: async () => {
                          if (!comfyGenerated) return;
                          const label = `${pack.strategic?.title || pack.rules.title}_${comfyGenerated.kind === 'strategic_map' ? '戰略輿圖' : '戰場底圖'}`;
                          const diskRec = await uploadDiskSharedAsset('backgrounds', label, comfyGenerated.dataUri, [promptEra, comfyGenerated.kind]);
                          const finalUri = diskRec?.uri ?? comfyGenerated.dataUri;
                          if (!diskRec) saveBackgroundToShared({ label, uri: comfyGenerated.dataUri });
                          const assetId = `bg_moss_${comfyGenerated.kind}_${Date.now().toString(36).slice(-4)}`;
                          pack.assets = {
                            ...(pack.assets ?? {}),
                            [assetId]: { id: assetId, kind: 'background', uri: finalUri, source: 'pack', label },
                          };
                          pack.presentation = {
                            ...(pack.presentation ?? {}),
                            backgrounds: { ...(pack.presentation?.backgrounds ?? {}), [bgTargetKey]: assetId },
                          };
                          if (comfyGenerated.kind === 'strategic_map' && pack.strategic) {
                            const others = (pack.strategic.assets ?? []).filter((a) => a.kind !== 'strategy_map');
                            pack.strategic.assets = [
                              ...others,
                              { id: assetId, kind: 'strategy_map', path: finalUri, localOnly: true },
                            ];
                          }
                          ctx.onCommit(pack, '套用 MOSS 直出背景圖', label);
                          ctx.onToast(`✅ 已套用「${label}」為本專案背景並備份至全區背景庫！`);
                          paint();
                        },
                      },
                      comfyGenerated.kind === 'strategic_map'
                        ? '✅ 套用為本專案大戰略輿圖＋預設背景（並存全區庫）'
                        : `✅ 套用為「${bgTargetLabel}」背景（並存全區庫）`,
                    ),
                  ]
                : [
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-primary btn-sm',
                        onClick: async () => {
                          if (!comfyGenerated) return;
                          const label = `${pack.strategic?.title || pack.rules.title}_CutIn`;
                          const diskRec = await uploadDiskSharedAsset('backgrounds', label, comfyGenerated.dataUri, [promptEra, 'cutin']);
                          const finalUri = diskRec?.uri ?? comfyGenerated.dataUri;
                          const assetId = `cutin_moss_${Date.now().toString(36).slice(-4)}`;
                          pack.assets = {
                            ...(pack.assets ?? {}),
                            [assetId]: { id: assetId, kind: 'background', uri: finalUri, source: 'pack', label },
                          };
                          if (pack.strategic) {
                            pack.strategic.assets = [
                              ...(pack.strategic.assets ?? []),
                              { id: assetId, kind: 'material', path: finalUri, localOnly: true },
                            ];
                          }
                          ctx.onCommit(pack, '存入 MOSS 會戰 Cut-in 素材', label);
                          ctx.onToast(`✅ 已將 Cut-in 橫幅存入本專案（${assetId}）！`);
                          paint();
                        },
                      },
                      '✅ 存入本專案會戰 Cut-in 演出素材',
                    ),
                  ]),
          ),
        )
      : null;

    const promptCard = h(
      'div',
      { className: 'studio-card', style: { marginTop: '12px' } },
      h('h3', null, '5. ✨ AI 美術直出工作站（ComfyUI MOSS 直連・結構化 JSON・一鍵套用／切圖）'),
      h(
        'div',
        {
          style: {
            fontSize: '12px',
            lineHeight: '1.6',
            padding: '8px 10px',
            borderRadius: '6px',
            border: '1px solid var(--line)',
            background: 'var(--bg-sunken)',
            marginBottom: '10px',
          },
        },
        h('strong', null, '📖 本專案專屬直出流程（免離開 BF 工坊）：'),
        h('div', null, '1. 選好素材類別（頭像 4×4／輿圖 16:9／戰場 16:9／Cut-in 21:9），程式會自動帶入深色低干擾背景與本專案將領，零秒產出 MOSS JSON。'),
        h('div', null, '2. 有特殊構圖需求時可填下方「自訂需求」並按「✨ 用 LLM 細寫 JSON」；沒問題就直接按「🎨 直接以 ComfyUI (MOSS) 產圖」。'),
        h('div', null, '3. 出圖完成後可直接於下方預覽，一鍵套用為本專案地圖／背景，或直接自動切出 9～16 張頭像並依序綁定給本批缺頭像將領！'),
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' } },
        h(
          'div',
          { className: 'field' },
          h('label', null, '素材類別與標準比例'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                promptKind = (e.target as HTMLSelectElement).value as MossAssetKind;
                promptBrightness = recommendedBrightnessForKind(promptKind, promptEra);
                resetCustomLlm();
                paintPromptSection();
              },
            },
            ...MOSS_ASSET_KIND_OPTIONS.map((k) =>
              h(
                'option',
                { value: k.key, selected: k.key === promptKind ? true : undefined },
                `${k.label}｜${k.ratioLabel} (${k.width}×${k.height})`,
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '時代與題材背景'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                promptEra = (e.target as HTMLSelectElement).value as AiPromptEraKey;
                promptBrightness = recommendedBrightnessForKind(promptKind, promptEra);
                resetCustomLlm();
                paintPromptSection();
              },
            },
            ...AI_PROMPT_ERA_OPTIONS.map((o) =>
              h('option', { value: o.key, selected: o.key === promptEra ? true : undefined }, o.label),
            ),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '美術畫風（10 種）'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                promptStyle = (e.target as HTMLSelectElement).value as AiPromptStyleKey;
                resetCustomLlm();
                paintPromptSection();
              },
            },
            ...AI_PROMPT_STYLE_OPTIONS.map((s) =>
              h('option', { value: s.key, selected: s.key === promptStyle ? true : undefined }, s.label),
            ),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '畫面明度／氛圍色調'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                promptBrightness = (e.target as HTMLSelectElement).value as AiBrightnessToneKey;
                resetCustomLlm();
                paintPromptSection();
              },
            },
            ...AI_BRIGHTNESS_TONE_OPTIONS.map((t) =>
              h('option', { value: t.key, selected: t.key === promptBrightness ? true : undefined }, t.label),
            ),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '暗色背景基底（暗影／夜戰用）'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                promptDarkBg = (e.target as HTMLSelectElement).value as DarkBgToneKey;
                resetCustomLlm();
                paintPromptSection();
              },
            },
            ...AI_DARK_BG_OPTIONS.map((b) =>
              h('option', { value: b.key, selected: b.key === promptDarkBg ? true : undefined }, b.label),
            ),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, 'ComfyUI MOSS 出圖模式'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                comfyQuality = (e.target as HTMLSelectElement).value as 'turbo' | 'final';
                paintPromptSection();
              },
            },
            h('option', { value: 'turbo', selected: comfyQuality === 'turbo' ? true : undefined }, '⚡ 4-step Turbo 速出（euler・cfg 1.0）'),
            h('option', { value: 'final', selected: comfyQuality === 'final' ? true : undefined }, '💎 25-step 精修（er_sde・cfg 2.5）'),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '自訂需求／勢力補充（選填）'),
          h('input', {
            className: 'input',
            placeholder: getEraFocusPlaceholder(promptEra),
            value: promptFocus,
            onChange: (e: Event) => {
              promptFocus = (e.target as HTMLInputElement).value;
              resetCustomLlm();
              paintPromptSection();
            },
          }),
        ),
      ),
      ...(isPortraitGrid && pack.strategic?.commanders?.length
        ? [
            h(
              'div',
              {
                style: {
                  display: 'flex',
                  gap: '8px',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  marginTop: '8px',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--line)',
                  fontSize: '12px',
                },
              },
              h('strong', null, '🎖 頭像排格來源：'),
              h(
                'select',
                {
                  className: 'select',
                  style: { width: 'auto' },
                  onChange: (e: Event) => {
                    promptSourceMode = (e.target as HTMLSelectElement).value as 'pack_commanders' | 'era_archetypes';
                    resetCustomLlm();
                    paintPromptSection();
                  },
                },
                h('option', { value: 'pack_commanders', selected: promptSourceMode === 'pack_commanders' ? true : undefined }, '依本專案缺頭像將領自動排格（切圖後可依序對號入座）'),
                h('option', { value: 'era_archetypes', selected: promptSourceMode === 'era_archetypes' ? true : undefined }, '依時代原型隨機生成（通用武將池）'),
              ),
              ...(promptSourceMode === 'pack_commanders'
                ? [
                    h(
                      'select',
                      {
                        className: 'select',
                        style: { width: 'auto' },
                        onChange: (e: Event) => {
                          const v = (e.target as HTMLSelectElement).value;
                          promptFactionFilter = v === 'all' ? 'all' : Number(v);
                          promptBatchIndex = 0;
                          resetCustomLlm();
                          paintPromptSection();
                        },
                      },
                      h('option', { value: 'all', selected: promptFactionFilter === 'all' ? true : undefined }, '全部勢力缺頭像將領'),
                      ...strategicFactions.map((f) =>
                        h('option', { value: String(f.id), selected: promptFactionFilter === f.id ? true : undefined }, `僅「${f.name}」`),
                      ),
                    ),
                    ...(totalCmdsForFilter > 0
                      ? [
                          h(
                            'select',
                            {
                              className: 'select',
                              style: { width: 'auto' },
                              onChange: (e: Event) => {
                                promptBatchIndex = Number((e.target as HTMLSelectElement).value) || 0;
                                resetCustomLlm();
                                paintPromptSection();
                              },
                            },
                            ...Array.from({ length: batchCount }, (_, i) =>
                              h(
                                'option',
                                { value: String(i), selected: promptBatchIndex === i ? true : undefined },
                                `第 ${i + 1} 批（#${i * perBatch + 1}–#${Math.min(totalCmdsForFilter, (i + 1) * perBatch)}）`,
                              ),
                            ),
                          ),
                          h(
                            'span',
                            { className: 'studio-muted' },
                            `本批對位 ${builtMoss.matchedCommanders.length} 位：${builtMoss.matchedCommanders
                              .slice(0, 6)
                              .map((c) => c.name)
                              .join('、')}${builtMoss.matchedCommanders.length > 6 ? '…' : ''}`,
                          ),
                        ]
                      : [
                          h(
                            'span',
                            { className: 'studio-muted' },
                            '此篩選下全部將領皆已有頭像，將自動改以時代原型產出通用頭像',
                          ),
                        ]),
                  ]
                : []),
            ),
          ]
        : (promptKind === 'unit_sprites_3x3' || promptKind === 'unit_sprites_2x2') && (builtMoss.matchedTemplates?.length ?? 0) > 0
          ? [
              h(
                'div',
                {
                  style: {
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: 'var(--bg-sunken)',
                    border: '1px solid var(--line)',
                    fontSize: '12px',
                  },
                },
                h('strong', null, `🚀 本批自動對位 ${builtMoss.matchedTemplates?.length ?? 0} 種兵種／艦種（純綠幕俯視朝右・切圖去背後縮放為 128×128 透明 PNG）：`),
                h(
                  'div',
                  { className: 'studio-muted', style: { marginTop: '4px' } },
                  (builtMoss.matchedTemplates ?? [])
                    .map((t, i) => `(${i + 1}) ${t.label}`)
                    .join(' ｜ '),
                ),
              ),
            ]
          : []),
      h(
        'div',
        { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '10px' } },
        h(
          'button',
          {
            type: 'button',
            className: `btn btn-sm ${promptOutputView === 'json' ? 'btn-primary' : ''}`,
            onClick: () => {
              promptOutputView = 'json';
              paintPromptSection();
            },
          },
          '🧩 MOSS 結構化 JSON',
        ),
        h(
          'button',
          {
            type: 'button',
            className: `btn btn-sm ${promptOutputView === 'compiled' ? 'btn-primary' : ''}`,
            onClick: () => {
              promptOutputView = 'compiled';
              paintPromptSection();
            },
          },
          '⚡ compiled_prompt（單段精簡）',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm',
            disabled: llmRefining || comfyBusy ? true : undefined,
            onClick: () => void triggerLlmRefine(),
          },
          llmRefining ? '⏳ LLM 細寫中…' : '✨ 用 LLM 依自訂需求細寫 JSON',
        ),
        ...(customLlmJsonText
          ? [
              h(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-sm',
                  onClick: () => {
                    resetCustomLlm();
                    paintPromptSection();
                  },
                },
                '↺ 恢復程式直出 JSON',
              ),
            ]
          : []),
      ),
      promptTextarea,
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px', alignItems: 'center' } },
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary',
            disabled: comfyBusy || llmRefining ? true : undefined,
            onClick: () => void triggerComfyGenerate(),
          },
          comfyBusy
            ? '⏳ ComfyUI MOSS 繪製中…'
            : `🎨 直接以 ComfyUI (MOSS) 產圖（${builtMoss.width}×${builtMoss.height}）`,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm',
            onClick: async () => {
              try {
                await navigator.clipboard.writeText(displayPromptText);
                ctx.onToast(`📋 已複製 ${promptOutputView === 'json' ? 'MOSS JSON' : 'compiled_prompt'} 到剪貼簿！`);
              } catch {
                promptTextarea.select();
                ctx.onToast('已全選文字，請按 Ctrl+C 複製');
              }
            },
          },
          promptOutputView === 'json' ? '📋 複製 JSON' : '📋 複製 compiled_prompt',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm',
            onClick: () => {
              const blob = new Blob([activeJsonText], { type: 'application/json;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `moss_${promptKind}_${promptEra}.json`;
              a.click();
              URL.revokeObjectURL(url);
            },
          },
          '💾 下載 .json',
        ),
        h('a', { className: 'btn btn-sm', href: '#/shared' }, '🌐 前往全區共用素材庫'),
      ),
      (comfyStatusEl = h(
        'div',
        {
          className: 'studio-muted',
          style: {
            marginTop: '8px',
            fontSize: '12px',
            fontWeight: '600',
            display: comfyStatusMsg ? 'block' : 'none',
          },
        },
        comfyStatusMsg,
      )),
      ...(previewResultBox ? [previewResultBox] : []),
    );
      promptHost.append(promptCard);
      if (scrollParent5 && savedTop5 > 0) {
        scrollParent5.scrollTop = savedTop5;
      }
    };
    paintPromptSection();

    // ── Section 6: Standalone Game Frontpage Packaging (Intro Splash / Title / Ending) ──
    const fp = pack.presentation?.frontpage ?? {};
    const updateFrontpage = (patch: Partial<NonNullable<NonNullable<DataPack['presentation']>['frontpage']>>, detail: string) => {
      pack.presentation = {
        ...(pack.presentation ?? {}),
        frontpage: {
          ...(pack.presentation?.frontpage ?? {}),
          ...patch,
        },
      };
      ctx.onCommit(pack, '更新門面包裝設定', detail);
    };

    const frontpageCard = h(
      'div',
      { className: 'studio-card', style: { marginTop: '12px' } },
      h('h3', null, '6. 獨立遊戲門面包裝（Intro Splash・標題頁・結局評語）'),
      h(
        'p',
        { className: 'studio-muted', style: { fontSize: '12px', marginTop: '0', marginBottom: '10px' } },
        '匯出獨立發行版或勾選啟用時，遊戲啟動會先顯示「Press Any Key」開頭畫面（自動解鎖瀏覽器音樂播放）→ 勢力／劇本標題選擇頁 → 終局戰報覆蓋層。',
      ),
      h(
        'label',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', marginBottom: '10px', cursor: 'pointer' } },
        h('input', {
          type: 'checkbox',
          checked: fp.enabled ? true : undefined,
          onChange: (e: Event) => {
            const checked = (e.target as HTMLInputElement).checked;
            updateFrontpage({ enabled: checked }, checked ? '啟用開頭與標題頁' : '停用預覽期開頭頁');
            ctx.onToast(checked ? '已啟用開頭與標題頁流程' : '已關閉預覽期開頭頁（正式版仍會顯示）');
          },
        }),
        '在工坊試玩預覽中也啟用 Intro Splash 與標題選擇頁',
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' } },
        h(
          'div',
          { className: 'field' },
          h('label', null, '副標題（Subtitle）'),
          h('input', {
            className: 'input',
            type: 'text',
            placeholder: '例如：GRAND STRATEGY EDITION',
            value: fp.subtitle ?? '',
            onChange: (e: Event) =>
              updateFrontpage({ subtitle: (e.target as HTMLInputElement).value.trim() || undefined }, '副標題'),
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '開頭標語（Intro Tagline）'),
          h('input', {
            className: 'input',
            type: 'text',
            placeholder: '例如：運籌帷幄之中・決勝千里之外',
            value: fp.introTagline ?? '',
            onChange: (e: Event) =>
              updateFrontpage({ introTagline: (e.target as HTMLInputElement).value.trim() || undefined }, '開頭標語'),
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '勝利結局評語'),
          h('input', {
            className: 'input',
            type: 'text',
            placeholder: '留空使用預設統御戰績評語',
            value: fp.victoryMessage ?? '',
            onChange: (e: Event) =>
              updateFrontpage({ victoryMessage: (e.target as HTMLInputElement).value.trim() || undefined }, '勝利評語'),
          }),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '敗北結局評語'),
          h('input', {
            className: 'input',
            type: 'text',
            placeholder: '留空使用預設結局評語',
            value: fp.defeatMessage ?? '',
            onChange: (e: Event) =>
              updateFrontpage({ defeatMessage: (e.target as HTMLInputElement).value.trim() || undefined }, '敗北評語'),
          }),
        ),
      ),
    );

    body.append(artCard, bgmCard, sfxCard, specCard, promptHost, frontpageCard);
    if (scrollParent && savedScrollTop > 0) {
      scrollParent.scrollTop = savedScrollTop;
      requestAnimationFrame(() => {
        scrollParent.scrollTop = savedScrollTop;
      });
    }
  };

  paint();

  // Auto-load local public CC0 BGM library from assets/bgm/ when served by Studio server
  if (typeof fetch !== 'undefined') {
    void fetch('./api/local-bgm')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; tracks?: LocalBgmTrack[] } | null) => {
        if (data?.ok && Array.isArray(data.tracks) && data.tracks.length > 0) {
          localTracks = data.tracks;
          paint();
        }
      })
      .catch(() => undefined);
  }

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '🎨 美術與音樂設定（視覺皮膚・背景圖・BGM 配樂）'),
      h('p', null, '選擇戰場視覺風格、上傳自訂星海／地圖背景，並為 6 個遊戲情境試聽或替換本機 MP3/OGG 與 Audio Studio 曲目；本機上傳素材會隨單檔離線 HTML 一併打包。'),
    ),
    body,
  );
}
