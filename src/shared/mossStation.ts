/**
 * Full AI 美術直出工作站（ComfyUI MOSS 直連・結構化 JSON・一鍵套用／切圖）
 * Shared by 群雄劇本工坊 (rtk-studio) and 戰棋工坊 (srpg-studio).
 * Directly reuses the main studio's assetSpecGenerator + imageSlicing engines.
 */
import type { DataPack } from '../types';
import {
  AI_BRIGHTNESS_TONE_OPTIONS,
  AI_DARK_BG_OPTIONS,
  AI_PROMPT_ERA_OPTIONS,
  AI_PROMPT_STYLE_OPTIONS,
  MOSS_ASSET_KIND_OPTIONS,
  SCENE_BACKDROP_PRESETS,
  TERRAIN_BATCH_PRESETS,
  TERRAIN_TILE_PRESETS,
  buildMossLlmRefinePrompt,
  buildMossStructuredPrompt,
  getEraFocusPlaceholder,
  recommendedBrightnessForKind,
  type AiBrightnessToneKey,
  type AiPromptEraKey,
  type AiPromptStyleKey,
  type DarkBgToneKey,
  type MossAssetKind,
} from '../studio/assetSpecGenerator.ts';
import {
  sliceGridDataUri,
  slicePortraitDataUri,
  sliceUnitSpritesWithChromaKey,
} from '../studio/editors/media/imageSlicing.ts';
import { loadServiceEndpoints } from '../studio/services.ts';
import { batchUploadDiskSharedAssets, uploadDiskSharedAsset } from '../studio/sharedLibrary.ts';
import { portraitUrl } from './assets.ts';

export interface MossOfficer {
  id: string;
  name: string;
  portraitAssetId?: string;
  role?: string;
  stats?: { lead: number; war: number; int: number };
}

export interface MossSprite {
  id: string;
  name: string;
  spriteAssetId?: string;
  kind: string;
}

export interface MossStationModel {
  title: string;
  officers: MossOfficer[];
  sprites?: MossSprite[];
}

export interface MossStationActions {
  setPortrait(id: string, value: string | undefined): void;
  setSprite?(id: string, value: string | undefined): void;
  setBackground?(key: string, value: string | undefined): void;
  setTerrain?(key: string, value: string | undefined): void;
  setIcon?(key: string, value: string | undefined): void;
  onLibraryChanged?(): void;
  toast(msg: string): void;
}

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const state = {
  lastTitle: '',
  kind: 'portrait_4x4' as MossAssetKind,
  era: 'three_kingdoms' as AiPromptEraKey,
  style: 'koei_oil' as AiPromptStyleKey,
  brightness: 'dark_cinematic' as AiBrightnessToneKey,
  darkBg: 'obsidian_slate' as DarkBgToneKey,
  quality: 'turbo' as 'turbo' | 'final',
  focus: '',
  scenePreset: 'duel_bg',
  terrainBatchPreset: 'basic',
  terrainTilePreset: 'plain',
  terrainBatchKeys: TERRAIN_TILE_PRESETS.map((p) => p.key) as string[],
  terrainGridBatchKeys: TERRAIN_BATCH_PRESETS.map((p) => p.key) as string[],
  sceneBatchKeys: SCENE_BACKDROP_PRESETS.map((p) => p.key) as string[],
  autoSliceOnGenerate: true,
  batchRunning: false,
  batchCancel: false,
  onlyMissing: true,
  batchIndex: 0,
  viewMode: 'json' as 'json' | 'compiled',
  customJson: '',
  customCompiled: '',
  busy: false,
  llmBusy: false,
  statusMsg: '',
  generated: null as {
    kind: MossAssetKind;
    dataUri: string;
    filename: string;
    width: number;
    height: number;
    seed: number;
    elapsedSec: number;
    gridSize?: number;
    matchedIds: string[];
    matchedLabels: string[];
  } | null,
};

function inferPresetFromTitle(title: string): { era: AiPromptEraKey; style: AiPromptStyleKey } {
  const t = title.toLowerCase();
  if (/信長|戰國|太閣|幕府|織田|武田|上杉/.test(t)) return { era: 'sengoku', style: 'koei_oil' };
  if (/明|南明|崇禎|弘光|鄭成功|李自成/.test(t)) return { era: 'late_ming', style: 'ink_oil' };
  if (/水滸|梁山|封神|武俠|江湖/.test(t)) return { era: 'suikoden_eastern', style: 'ink_oil' };
  if (/羅馬|希臘|迦太基|古典|斯巴達/.test(t)) return { era: 'classical_antiquity', style: 'european_baroque' };
  if (/fft|皇家騎士|三角戰略|獅子戰爭|宮廷/.test(t)) return { era: 'fft_medieval', style: 'koei_oil' };
  if (/聖火|飛馬|火炎之紋章|fire emblem/.test(t)) return { era: 'fire_emblem', style: 'modern_anime_cg' };
  if (/夢幻模擬|光輝|聖劍|langrisser/.test(t)) return { era: 'langrisser_anime', style: 'retro_anime' };
  if (/暗黑|亡靈|吸血|哥德|惡魔/.test(t)) return { era: 'dark_fantasy', style: 'gritty_realism' };
  if (/奇幻|精靈|矮人|魔法|龍騎|fantasy/.test(t)) return { era: 'high_fantasy', style: 'modern_anime_cg' };
  if (/機戰|鋼彈|機甲|機器人|mecha|srw/.test(t)) return { era: 'mecha_srw', style: 'retro_anime' };
  if (/蒸氣|飛空艇|空艇|steampunk/.test(t)) return { era: 'steampunk_airship', style: 'european_baroque' };
  if (/銀英|銀河.*帝國|萊因哈特/.test(t)) return { era: 'logh_empire', style: 'retro_anime' };
  if (/同盟|楊威利/.test(t)) return { era: 'logh_alliance', style: 'retro_anime' };
  if (/拿破崙|滑鐵盧|線列/.test(t)) return { era: 'napoleonic', style: 'european_baroque' };
  if (/海戰|無畏|大艦|日德蘭|naval/.test(t)) return { era: 'naval_dreadnought', style: 'gritty_realism' };
  if (/科幻|星海|太空|艦隊|scifi|space/.test(t)) return { era: 'scifi_space', style: 'scifi_concept' };
  return { era: 'three_kingdoms', style: 'koei_oil' };
}

/** Build a lightweight synthetic DataPack so we can reuse buildMossStructuredPrompt directly. */
function toSyntheticPack(model: MossStationModel): {
  pack: DataPack;
  officerIdByCmdId: Map<number, string>;
} {
  const officerIdByCmdId = new Map<number, string>();
  const assets: NonNullable<DataPack['assets']> = {};
  const commanders = model.officers.map((o, idx) => {
    const numId = idx + 1;
    officerIdByCmdId.set(numId, o.id);
    const hasPortrait = Boolean(portraitUrl(o));
    const assetKey = hasPortrait ? `portrait_${numId}` : undefined;
    if (assetKey) {
      assets[assetKey] = {
        id: assetKey,
        kind: 'portrait',
        uri: portraitUrl(o)!,
        mimeType: 'image/png',
        source: 'pack',
        label: o.name,
      };
    }
    return {
      id: numId,
      name: o.name,
      faction: 1,
      portraitAssetId: assetKey,
      flagshipOrTitle: o.role,
      leadership: o.stats?.lead ?? 70,
      command: o.stats?.lead ?? 70,
      intel: o.stats?.int ?? 60,
      politics: 50,
      loyalty: 80,
      locationSiteId: 1,
    };
  });

  const templates: DataPack['templates'] = {};
  for (const s of model.sprites ?? []) {
    templates[s.id] = {
      id: s.id,
      classLabel: s.name,
      domain: 'land',
      maxHp: 100,
      attack: 10,
      defense: 10,
      move: 4,
      range: 1,
    } as unknown as DataPack['templates'][string];
  }

  const pack = {
    rules: {
      domain: 'land',
      title: model.title,
    },
    templates,
    assets,
    strategic: {
      id: 'workshop',
      title: model.title,
      factions: [{ id: 1, name: model.title, color: '#2f5fb3' }],
      sites: [],
      commanders,
    },
  } as unknown as DataPack;

  return { pack, officerIdByCmdId };
}

function resetLlm() {
  state.customJson = '';
  state.customCompiled = '';
}

export function mountMossStation(root: HTMLElement, model: MossStationModel, act: MossStationActions) {
  if (state.lastTitle !== model.title) {
    state.lastTitle = model.title;
    const inferred = inferPresetFromTitle(model.title);
    state.era = inferred.era;
    state.style = inferred.style;
    state.brightness = recommendedBrightnessForKind(state.kind, state.era);
    state.batchIndex = 0;
    resetLlm();
  }
  const { pack, officerIdByCmdId } = toSyntheticPack(model);
  const endpoints = loadServiceEndpoints();
  const isPortraitGrid = state.kind === 'portrait_4x4' || state.kind === 'portrait_3x3';
  const isSpriteGrid = state.kind === 'unit_sprites_3x3' || state.kind === 'unit_sprites_2x2';

  const totalOfficers = state.onlyMissing
    ? model.officers.filter((o) => !portraitUrl(o)).length
    : model.officers.length;
  const perBatch = state.kind === 'portrait_3x3' ? 9 : 16;
  const batchCount = Math.max(1, Math.ceil(Math.max(1, totalOfficers) / perBatch));
  if (state.batchIndex >= batchCount) state.batchIndex = 0;

  const built = buildMossStructuredPrompt({
    pack,
    kind: state.kind,
    era: state.era,
    style: state.style,
    darkBg: state.darkBg,
    brightness: state.brightness,
    focusLabel: state.focus,
    portraitSource: model.officers.length ? 'pack_commanders' : 'era_archetypes',
    onlyMissingPortraits: state.onlyMissing,
    batchIndex: state.batchIndex,
    scenePreset: state.scenePreset,
    terrainPreset: state.kind === 'terrain_tiles_2x2' ? state.terrainBatchPreset : state.terrainTilePreset,
  });

  const activeJsonText = state.customJson || built.jsonText;
  const activeCompiledText = state.customCompiled || built.compiledPrompt;
  const displayText = state.viewMode === 'json' ? activeJsonText : activeCompiledText;

  const matchedOfficerIds = built.matchedCommanders
    .map((c) => officerIdByCmdId.get(c.id))
    .filter((id): id is string => Boolean(id));
  const matchedSpriteIds = (built.matchedTemplates ?? []).map((t) => t.id);

  const rerender = () => {
    if (root.isConnected) mountMossStation(root, model, act);
  };

  root.innerHTML = `${STATION_CSS}
    <div class="box moss-box">
      <h3>✨ AI 美術直出工作站（ComfyUI MOSS 直連・結構化 JSON・一鍵套用／切圖）</h3>
      <div class="moss-guide">
        <strong>📖 本專案專屬直出流程（免離開工坊）：</strong>
        <div>1. 選好素材類別（頭像 4×4／3×3、兵種小人 3×3／2×2、輿圖／戰場／背景 16:9、Cut-in 21:9、地形磚 1:1、道具圖示 4×4），程式自動帶入深色低干擾背景與本專案將領，零秒產出 MOSS JSON。</div>
        <div>2. 有特殊構圖需求時可填「自訂需求」並按「✨ 用 LLM 依自訂需求細寫 JSON」；沒問題就直接按「🎨 直接以 ComfyUI (MOSS) 產圖」。</div>
        <div>3. 出圖完成後可直接預覽，一鍵切出 9～16 張頭像並依序綁定給本批缺頭像將領（或自動去背綁定兵種小人）！</div>
      </div>

      <div class="moss-grid">
        <label>素材類別與標準比例
          <select data-ms="kind">${MOSS_ASSET_KIND_OPTIONS.map((k) => `<option value="${esc(k.key)}" ${k.key === state.kind ? 'selected' : ''}>${esc(k.label)}｜${esc(k.ratioLabel)} (${k.width}×${k.height})</option>`).join('')}</select>
        </label>
        <label>時代與題材背景
          <select data-ms="era">${AI_PROMPT_ERA_OPTIONS.map((o) => `<option value="${esc(o.key)}" ${o.key === state.era ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
        </label>
        <label>美術畫風（10 種）
          <select data-ms="style">${AI_PROMPT_STYLE_OPTIONS.map((s) => `<option value="${esc(s.key)}" ${s.key === state.style ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
        </label>
        <label>畫面明度／氛圍色調
          <select data-ms="brightness">${AI_BRIGHTNESS_TONE_OPTIONS.map((t) => `<option value="${esc(t.key)}" ${t.key === state.brightness ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>
        </label>
        <label>暗色背景基底（暗影／夜戰用）
          <select data-ms="darkBg">${AI_DARK_BG_OPTIONS.map((b) => `<option value="${esc(b.key)}" ${b.key === state.darkBg ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select>
        </label>
        <label>ComfyUI MOSS 出圖模式
          <select data-ms="quality">
            <option value="turbo" ${state.quality === 'turbo' ? 'selected' : ''}>⚡ 4-step Turbo 速出（euler・cfg 1.0）</option>
            <option value="final" ${state.quality === 'final' ? 'selected' : ''}>💎 25-step 精修（er_sde・cfg 2.5）</option>
          </select>
        </label>
        ${
          state.kind === 'scene_backdrop'
            ? `<label>預設場景（對應臨時腳本 4 張純背景）
                <select data-ms="scenePreset">${SCENE_BACKDROP_PRESETS.map((p) => `<option value="${esc(p.key)}" ${p.key === state.scenePreset ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
              </label>`
            : state.kind === 'terrain_tiles_2x2'
              ? `<label>地形磚 2×2 批次（對應臨時腳本 11 種地形）
                  <select data-ms="terrainBatchPreset">${TERRAIN_BATCH_PRESETS.map((p) => `<option value="${esc(p.key)}" ${p.key === state.terrainBatchPreset ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
                </label>`
              : state.kind === 'terrain_tile'
                ? `<label>單塊地形磚種類
                    <select data-ms="terrainTilePreset">${TERRAIN_TILE_PRESETS.map((p) => `<option value="${esc(p.key)}" ${p.key === state.terrainTilePreset ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
                  </label>`
                : ''
        }
        <label class="moss-wide">自訂需求／勢力補充（選填）
          <input data-ms-input="focus" value="${esc(state.focus)}" placeholder="${esc(getEraFocusPlaceholder(state.era))}">
        </label>
      </div>

      ${
        isPortraitGrid && model.officers.length
          ? `<div class="moss-batch">
              <label style="display:inline-flex;align-items:center;gap:5px;flex-direction:row">
                <input type="checkbox" data-ms="onlyMissing" ${state.onlyMissing ? 'checked' : ''}> 僅帶入缺頭像將領
              </label>
              <span>目前批次：</span>
              <select data-ms="batchIndex">
                ${Array.from({ length: batchCount }, (_, i) => `<option value="${i}" ${i === state.batchIndex ? 'selected' : ''}>第 ${i + 1}／${batchCount} 批（每批最多 ${perBatch} 位）</option>`).join('')}
              </select>
              <span class="muted">本批共 ${built.matchedCommanders.length} 位：${esc(built.matchedCommanders.slice(0, 6).map((c) => c.name).join('、'))}${built.matchedCommanders.length > 6 ? '…' : ''}</span>
            </div>`
          : ''
      }

      ${
        state.kind === 'terrain_tile'
          ? `<div class="moss-batch">
              <span><strong>批次逐張產出多種地形（自動存庫）：</strong></span>
              <button type="button" data-ms-act="terrain-all">全選</button>
              <button type="button" data-ms-act="terrain-none">清空</button>
              <div style="display:flex;gap:8px;flex-wrap:wrap;width:100%;margin-top:4px">
                ${TERRAIN_TILE_PRESETS.map((p) => `<label style="display:inline-flex;align-items:center;gap:4px;flex-direction:row;cursor:pointer"><input type="checkbox" data-ms-terrain-key="${esc(p.key)}" ${state.terrainBatchKeys.includes(p.key) ? 'checked' : ''}> ${esc(p.label)}</label>`).join('')}
              </div>
            </div>`
          : state.kind === 'terrain_tiles_2x2'
            ? `<div class="moss-batch">
                <span><strong>分次／一次產出 2×2 地形批次（自動切塊 256×256 並存庫）：</strong></span>
                <button type="button" data-ms-act="tgrid-all">全選</button>
                <button type="button" data-ms-act="tgrid-none">清空</button>
                <div style="display:flex;gap:10px;flex-wrap:wrap;width:100%;margin-top:4px">
                  ${TERRAIN_BATCH_PRESETS.map((p) => `<label style="display:inline-flex;align-items:center;gap:4px;flex-direction:row;cursor:pointer"><input type="checkbox" data-ms-tgrid-key="${esc(p.key)}" ${state.terrainGridBatchKeys.includes(p.key) ? 'checked' : ''}> ${esc(p.label)}</label>`).join('')}
                </div>
              </div>`
            : state.kind === 'scene_backdrop'
              ? `<div class="moss-batch">
                  <span><strong>分次／一次產出 4 個預設純場景（自動存庫）：</strong></span>
                  <button type="button" data-ms-act="scene-all">全選</button>
                  <button type="button" data-ms-act="scene-none">清空</button>
                  <div style="display:flex;gap:10px;flex-wrap:wrap;width:100%;margin-top:4px">
                    ${SCENE_BACKDROP_PRESETS.map((p) => `<label style="display:inline-flex;align-items:center;gap:4px;flex-direction:row;cursor:pointer"><input type="checkbox" data-ms-scene-key="${esc(p.key)}" ${state.sceneBatchKeys.includes(p.key) ? 'checked' : ''}> ${esc(p.label)}</label>`).join('')}
                  </div>
                </div>`
              : state.kind === 'item_icons_4x4'
                ? `<div class="moss-batch">
                    <label style="display:inline-flex;align-items:center;gap:6px;flex-direction:row;cursor:pointer">
                      <input type="checkbox" data-ms="autoSliceOnGenerate" ${state.autoSliceOnGenerate ? 'checked' : ''}>
                      <strong>產完自動切出 16 枚圖示（128×128）並存入全區素材庫</strong>
                    </label>
                  </div>`
                : ''
      }

      <div class="moss-tabs">
        <button data-ms-act="view-json" class="${state.viewMode === 'json' ? 'active' : ''}">🧩 MOSS 結構化 JSON</button>
        <button data-ms-act="view-compiled" class="${state.viewMode === 'compiled' ? 'active' : ''}">⚡ compiled_prompt（單段精簡）</button>
        <button data-ms-act="llm-refine" ${state.llmBusy || state.busy ? 'disabled' : ''}>${state.llmBusy ? '✨ 細寫中…' : '✨ 用 LLM 依自訂需求細寫 JSON'}</button>
      </div>

      <textarea class="moss-text" data-ms-text spellcheck="false">${esc(displayText)}</textarea>

      <div class="moss-actions">
        <button class="moss-primary" data-ms-act="generate" ${state.busy ? 'disabled' : ''}>${state.busy && !state.batchRunning ? '⏳ ComfyUI 產圖中…' : `🎨 直接以 ComfyUI (MOSS) 產圖（${built.width}×${built.height}）`}</button>
        ${
          state.kind === 'terrain_tile'
            ? state.batchRunning
              ? `<button data-ms-act="batch-stop">⏹ 停止批次</button>`
              : `<button class="moss-primary" data-ms-act="batch-terrains" ${state.busy || !state.terrainBatchKeys.length ? 'disabled' : ''}>🚀 批次逐張產出 ${state.terrainBatchKeys.length} 種地形（自動存庫）</button>`
            : state.kind === 'terrain_tiles_2x2'
              ? state.batchRunning
                ? `<button data-ms-act="batch-stop">⏹ 停止批次</button>`
                : `<button class="moss-primary" data-ms-act="batch-tgrid" ${state.busy || !state.terrainGridBatchKeys.length ? 'disabled' : ''}>🚀 批次產出 ${state.terrainGridBatchKeys.length} 批（自動切塊存庫）</button>`
              : state.kind === 'scene_backdrop'
                ? state.batchRunning
                  ? `<button data-ms-act="batch-stop">⏹ 停止批次</button>`
                  : `<button class="moss-primary" data-ms-act="batch-scenes" ${state.busy || !state.sceneBatchKeys.length ? 'disabled' : ''}>🚀 批次產出 ${state.sceneBatchKeys.length} 張場景（自動存庫）</button>`
                : ''
        }
        <button data-ms-act="copy">📋 複製 JSON</button>
        <button data-ms-act="download">💾 下載 .json</button>
        <a class="moss-link" href="./studio.html#/shared" target="_blank" rel="noopener">🌐 前往全區共用素材庫</a>
      </div>

      ${state.statusMsg ? `<div class="moss-status" data-ms-status>${esc(state.statusMsg)}</div>` : ''}

      ${
        state.generated
          ? `<div class="moss-preview">
              <img src="${esc(state.generated.dataUri)}" alt="MOSS output">
              <div class="moss-preview-meta">
                <div><strong>${esc(state.generated.filename)}</strong>（${state.generated.width}×${state.generated.height}・耗時 ${state.generated.elapsedSec}s・Seed ${state.generated.seed}）</div>
                <div class="moss-actions" style="margin-top:8px">
                  ${
                    state.generated.kind === 'portrait_4x4' || state.generated.kind === 'portrait_3x3'
                      ? `<button class="moss-primary" data-ms-act="slice-portraits">${
                          state.generated.matchedIds.length
                            ? `✂ 立即切出 ${(state.generated.gridSize ?? 4) ** 2} 張存入全區庫，並依序綁定給本批 ${state.generated.matchedIds.length} 位將領`
                            : `✂ 立即切出 ${(state.generated.gridSize ?? 4) ** 2} 張並存入全區頭像庫`
                        }</button>`
                      : state.generated.kind === 'unit_sprites_3x3' || state.generated.kind === 'unit_sprites_2x2'
                        ? `<button class="moss-primary" data-ms-act="slice-sprites">✂ 立即切圖去背（128×128）並存入全區精靈庫</button>`
                        : state.generated.kind === 'item_icons_4x4'
                          ? `<button class="moss-primary" data-ms-act="slice-icons">✂ 立即切出 16 枚圖示（128×128）存入全區素材庫</button>`
                          : state.generated.kind === 'terrain_tiles_2x2'
                            ? `<button class="moss-primary" data-ms-act="slice-terrains">✂ 立即切出 4 塊地形磚（256×256）存入全區素材庫</button>`
                            : `<button class="moss-primary" data-ms-act="save-bg">💾 存入全區背景圖庫（backgrounds/）</button>`
                  }
                  <a class="moss-link" href="${esc(state.generated.dataUri)}" download="${esc(state.generated.filename)}">⬇ 下載原圖</a>
                </div>
              </div>
            </div>`
          : ''
      }
    </div>`;

  // Bind change/input
  root.onchange = (e) => {
    const el = e.target as HTMLSelectElement | HTMLInputElement;
    if (el.dataset.msTerrainKey) {
      const tk = el.dataset.msTerrainKey;
      const checked = (el as HTMLInputElement).checked;
      if (checked && !state.terrainBatchKeys.includes(tk)) state.terrainBatchKeys.push(tk);
      if (!checked) state.terrainBatchKeys = state.terrainBatchKeys.filter((k) => k !== tk);
      rerender();
      return;
    }
    if (el.dataset.msTgridKey) {
      const gk = el.dataset.msTgridKey;
      const checked = (el as HTMLInputElement).checked;
      if (checked && !state.terrainGridBatchKeys.includes(gk)) state.terrainGridBatchKeys.push(gk);
      if (!checked) state.terrainGridBatchKeys = state.terrainGridBatchKeys.filter((k) => k !== gk);
      rerender();
      return;
    }
    if (el.dataset.msSceneKey) {
      const sk = el.dataset.msSceneKey;
      const checked = (el as HTMLInputElement).checked;
      if (checked && !state.sceneBatchKeys.includes(sk)) state.sceneBatchKeys.push(sk);
      if (!checked) state.sceneBatchKeys = state.sceneBatchKeys.filter((k) => k !== sk);
      rerender();
      return;
    }
    const key = el.dataset.ms;
    if (!key) return;
    if (key === 'kind') {
      state.kind = el.value as MossAssetKind;
      state.brightness = recommendedBrightnessForKind(state.kind, state.era);
      resetLlm();
    } else if (key === 'era') {
      state.era = el.value as AiPromptEraKey;
      state.brightness = recommendedBrightnessForKind(state.kind, state.era);
      resetLlm();
    } else if (key === 'style') {
      state.style = el.value as AiPromptStyleKey;
      resetLlm();
    } else if (key === 'brightness') {
      state.brightness = el.value as AiBrightnessToneKey;
      resetLlm();
    } else if (key === 'darkBg') {
      state.darkBg = el.value as DarkBgToneKey;
      resetLlm();
    } else if (key === 'quality') {
      state.quality = el.value as 'turbo' | 'final';
    } else if (key === 'autoSliceOnGenerate') {
      state.autoSliceOnGenerate = (el as HTMLInputElement).checked;
    } else if (key === 'scenePreset') {
      state.scenePreset = el.value;
      resetLlm();
    } else if (key === 'terrainBatchPreset') {
      state.terrainBatchPreset = el.value;
      resetLlm();
    } else if (key === 'terrainTilePreset') {
      state.terrainTilePreset = el.value;
      resetLlm();
    } else if (key === 'onlyMissing') {
      state.onlyMissing = (el as HTMLInputElement).checked;
      state.batchIndex = 0;
      resetLlm();
    } else if (key === 'batchIndex') {
      state.batchIndex = Number(el.value) || 0;
      resetLlm();
    }
    rerender();
  };

  root.oninput = (e) => {
    const el = e.target as HTMLInputElement | HTMLTextAreaElement;
    if (el.dataset.msInput === 'focus') {
      state.focus = el.value;
      resetLlm();
    } else if (el.dataset.msText !== undefined) {
      if (state.viewMode === 'json') state.customJson = el.value;
      else state.customCompiled = el.value;
    }
  };

  root.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ms-act]');
    if (!b) return;
    const a = b.dataset.msAct!;
    if (a === 'view-json') {
      state.viewMode = 'json';
      rerender();
    } else if (a === 'view-compiled') {
      state.viewMode = 'compiled';
      rerender();
    } else if (a === 'copy') {
      void navigator.clipboard?.writeText(displayText);
      act.toast('已複製到剪貼簿');
    } else if (a === 'download') {
      const blob = new Blob([activeJsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `moss_${state.kind}_${state.era}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } else if (a === 'llm-refine') {
      void runLlmRefine();
    } else if (a === 'generate') {
      void runComfyGenerate();
    } else if (a === 'batch-terrains') {
      void runBatchTerrains();
    } else if (a === 'batch-tgrid') {
      void runBatchTerrainGrids();
    } else if (a === 'batch-scenes') {
      void runBatchScenes();
    } else if (a === 'batch-stop') {
      state.batchCancel = true;
      state.statusMsg = '⏹ 正在停止批次產圖（等待當前這張完成）…';
      rerender();
    } else if (a === 'terrain-all') {
      state.terrainBatchKeys = TERRAIN_TILE_PRESETS.map((p) => p.key);
      rerender();
    } else if (a === 'terrain-none') {
      state.terrainBatchKeys = [];
      rerender();
    } else if (a === 'tgrid-all') {
      state.terrainGridBatchKeys = TERRAIN_BATCH_PRESETS.map((p) => p.key);
      rerender();
    } else if (a === 'tgrid-none') {
      state.terrainGridBatchKeys = [];
      rerender();
    } else if (a === 'scene-all') {
      state.sceneBatchKeys = SCENE_BACKDROP_PRESETS.map((p) => p.key);
      rerender();
    } else if (a === 'scene-none') {
      state.sceneBatchKeys = [];
      rerender();
    } else if (a === 'slice-portraits') {
      void runSlicePortraits();
    } else if (a === 'slice-sprites') {
      void runSliceSprites();
    } else if (a === 'slice-icons') {
      void runSliceIcons();
    } else if (a === 'slice-terrains') {
      void runSliceTerrains();
    } else if (a === 'save-bg') {
      void runSaveBackground();
    }
  };

  async function runLlmRefine() {
    const reqText = state.focus.trim() || `強化「${model.title}」的歷史服飾與光影細節`;
    state.llmBusy = true;
    state.statusMsg = '✨ 正在呼叫 LLM 依需求改寫 MOSS 結構化 JSON…';
    rerender();
    try {
      const res = await fetch('./api/ai/llm-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: buildMossLlmRefinePrompt({
            baseResult: built,
            customRequirement: reqText,
            projectTitle: model.title,
          }),
          systemPrompt: 'Output strictly valid JSON matching the exact MOSS prompt schema without markdown fences.',
        }),
      });
      const data = (await res.json()) as { ok?: boolean; content?: string; error?: string };
      if (!res.ok || !data.ok || !data.content) throw new Error(data.error || `HTTP ${res.status}`);
      const cleaned = data.content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      state.customJson = JSON.stringify(parsed, null, 2);
      state.customCompiled =
        typeof parsed.compiled_prompt === 'string' && parsed.compiled_prompt.trim()
          ? parsed.compiled_prompt.trim()
          : built.compiledPrompt;
      state.statusMsg = '✅ LLM 已完成客製化 MOSS JSON 擴寫！可直接按「🎨 直接以 ComfyUI (MOSS) 產圖」。';
      act.toast('✨ LLM 已產出客製化 MOSS JSON');
    } catch (err) {
      state.statusMsg = `⚠️ LLM 擴寫失敗：${err instanceof Error ? err.message : String(err)}`;
      act.toast('LLM 擴寫失敗，已保留程式直出 JSON');
    } finally {
      state.llmBusy = false;
      rerender();
    }
  }

  async function runComfyGenerate() {
    state.busy = true;
    const started = Date.now();
    const comfyUrl = endpoints.comfyUrl || 'http://127.0.0.1:8188';
    state.statusMsg = `⏳ 已送出至本機 ComfyUI（${comfyUrl}），MOSS ${state.quality === 'turbo' ? '4-step Turbo' : '25-step 精修'} ${built.width}×${built.height} 繪製中…`;
    rerender();
    const timer = window.setInterval(() => {
      if (!state.busy) return;
      const sec = Math.floor((Date.now() - started) / 1000);
      const el = root.querySelector('[data-ms-status]');
      if (el) el.textContent = `⏳ ComfyUI MOSS 繪製中（+${sec}s，${built.width}×${built.height}・首次載入模型約需 20–40 秒）…`;
    }, 1000);
    try {
      const res = await fetch('./api/integrations/comfy-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comfyUrl,
          prompt:
            state.kind === 'scene_backdrop' || state.kind === 'terrain_tile' || state.kind === 'terrain_tiles_2x2'
              ? activeCompiledText
              : activeJsonText,
          negative: built.negativePrompt,
          width: built.width,
          height: built.height,
          quality: state.quality,
          savePrefix: `${state.kind}_${state.era}`,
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
      if (!res.ok || !data.ok || !data.dataUri) throw new Error(data.error || `HTTP ${res.status}`);
      state.generated = {
        kind: state.kind,
        dataUri: data.dataUri,
        filename: data.filename || `${state.kind}.png`,
        width: data.width || built.width,
        height: data.height || built.height,
        seed: data.seed || 0,
        elapsedSec: data.elapsedSec || 0,
        gridSize: built.gridSize,
        matchedIds: isPortraitGrid ? matchedOfficerIds : isSpriteGrid ? matchedSpriteIds : [],
        matchedLabels: isPortraitGrid
          ? built.matchedCommanders.map((c) => c.name)
          : (built.matchedTemplates ?? []).map((t) => t.label),
      };
      state.statusMsg = `✅ 出圖完成！耗時 ${state.generated.elapsedSec}s（${state.generated.width}×${state.generated.height}，Seed ${state.generated.seed}）`;
      act.toast(`🎨 ComfyUI MOSS 出圖完成（${state.generated.elapsedSec}s）`);
      if (state.autoSliceOnGenerate && state.generated.kind === 'item_icons_4x4') {
        await runSliceIcons();
      }
    } catch (err) {
      state.statusMsg = `❌ ComfyUI 產圖失敗：${err instanceof Error ? err.message : String(err)}`;
      act.toast('ComfyUI 產圖失敗，請確認本機 ComfyUI (:8188) 已啟動');
    } finally {
      window.clearInterval(timer);
      state.busy = false;
      rerender();
    }
  }

  async function runSlicePortraits() {
    if (!state.generated) return;
    const gSize = (state.generated.gridSize === 3 ? 3 : 4) as 3 | 4;
    const prefix = (state.focus.trim() || state.era).slice(0, 18);
    try {
      const slices = await slicePortraitDataUri(state.generated.dataUri, gSize, prefix);
      const uploaded = await batchUploadDiskSharedAssets(
        'portraits',
        slices.map((s) => ({ label: s.label, dataUri: s.dataUri, tags: [state.era, 'moss', model.title] })),
      );
      const uris = uploaded && uploaded.length ? uploaded.map((d) => d.uri) : slices.map((s) => s.dataUri);
      let bound = 0;
      const count = Math.min(uris.length, state.generated.matchedIds.length);
      for (let i = 0; i < count; i += 1) {
        act.setPortrait(state.generated.matchedIds[i], uris[i]);
        bound += 1;
      }
      act.onLibraryChanged?.();
      state.statusMsg = bound
        ? `✂ 已自動切出 ${uris.length} 張頭像存入全區庫，並依序綁定給 ${bound} 位將領！`
        : `✂ 已自動切出 ${uris.length} 張頭像存入全區頭像庫！`;
      act.toast(state.statusMsg);
      rerender();
    } catch (err) {
      act.toast(`切圖失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function runSliceSprites() {
    if (!state.generated) return;
    const gSize = (state.generated.gridSize === 2 ? 2 : 3) as 2 | 3;
    const targets = state.generated.matchedIds.length
      ? state.generated.matchedIds.map((id, i) => ({ id, label: state.generated!.matchedLabels[i] || id }))
      : (model.sprites ?? []).slice(0, gSize * gSize).map((s) => ({ id: s.id, label: s.name }));
    try {
      const slices = await sliceUnitSpritesWithChromaKey(
        state.generated.dataUri,
        gSize,
        targets.map((t) => t.label),
        128,
      );
      const uploaded = await batchUploadDiskSharedAssets(
        'sprites',
        slices.map((s, i) => ({
          label: `${state.era}_${targets[i]?.id ?? i + 1}.png`,
          dataUri: s.dataUri,
          tags: [state.era, 'unit_sprite', 'moss'],
        })),
      );
      const uris = uploaded && uploaded.length ? uploaded.map((d) => d.uri) : slices.map((s) => s.dataUri);
      let bound = 0;
      if (act.setSprite) {
        for (let i = 0; i < Math.min(uris.length, targets.length); i += 1) {
          act.setSprite(targets[i].id, uris[i]);
          bound += 1;
        }
      }
      act.onLibraryChanged?.();
      state.statusMsg = `✂ 已自動去背縮放 128×128，存入全區精靈庫（${uris.length} 張）${bound ? ` 並綁定 ${bound} 種兵種` : ''}！`;
      act.toast(state.statusMsg);
      rerender();
    } catch (err) {
      act.toast(`去背切圖失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function runSliceIcons() {
    if (!state.generated) return;
    const labels = state.generated.matchedLabels.map((k) => `icon_${state.era}_${k}.png`);
    try {
      const slices = await sliceGridDataUri(state.generated.dataUri, 4, 128, 0.04, labels, `icon_${state.era}`);
      const uploaded = await batchUploadDiskSharedAssets(
        'sprites',
        slices.map((s) => ({
          label: s.label,
          dataUri: s.dataUri,
          tags: ['icon', state.era, 'moss', model.title],
        })),
      );
      if (act.setIcon && uploaded) {
        for (let i = 0; i < Math.min(uploaded.length, state.generated.matchedLabels.length); i += 1) {
          act.setIcon(state.generated.matchedLabels[i], uploaded[i].uri);
        }
      }
      act.onLibraryChanged?.();
      state.statusMsg = `✂ 已自動切出 ${uploaded?.length ?? slices.length} 枚圖示（128×128）存入全區素材庫${act.setIcon && uploaded ? '並綁定到本專案' : ''}！`;
      act.toast(state.statusMsg);
      rerender();
    } catch (err) {
      act.toast(`圖示切塊失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function runSliceTerrains() {
    if (!state.generated) return;
    const labels = state.generated.matchedLabels.map((k) => `terrain_${state.era}_${k}.png`);
    try {
      const slices = await sliceGridDataUri(state.generated.dataUri, 2, 256, 0.03, labels, `terrain_${state.era}`);
      const uploaded = await batchUploadDiskSharedAssets(
        'backgrounds',
        slices.map((s) => ({
          label: s.label,
          dataUri: s.dataUri,
          tags: ['terrain', state.era, 'moss', model.title],
        })),
      );
      if (act.setTerrain && uploaded) {
        for (let i = 0; i < Math.min(uploaded.length, state.generated.matchedLabels.length); i += 1) {
          act.setTerrain(state.generated.matchedLabels[i], uploaded[i].uri);
        }
      }
      act.onLibraryChanged?.();
      state.statusMsg = `✂ 已自動切出 ${uploaded?.length ?? slices.length} 塊地形磚（256×256）存入全區素材庫${act.setTerrain && uploaded ? '並綁定到本專案' : ''}！`;
      act.toast(state.statusMsg);
      rerender();
    } catch (err) {
      act.toast(`地形磚切塊失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function runSaveBackground() {
    if (!state.generated) return;
    const suffix =
      state.generated.kind === 'scene_backdrop'
        ? state.scenePreset
        : state.generated.kind === 'terrain_tile'
          ? `terrain_${state.terrainTilePreset}`
          : state.generated.kind;
    const extraTags = state.generated.kind === 'terrain_tile' ? ['terrain'] : [];
    const up = await uploadDiskSharedAsset(
      'backgrounds',
      `${model.title}_${suffix}.png`,
      state.generated.dataUri,
      [state.era, state.kind, ...extraTags, 'moss'],
    );
    if (up) {
      if (state.generated.kind === 'scene_backdrop') act.setBackground?.(state.scenePreset, up.uri);
      else if (state.generated.kind === 'terrain_tile') act.setTerrain?.(state.terrainTilePreset, up.uri);
    }
    act.onLibraryChanged?.();
    state.statusMsg = up ? `💾 已存入全區背景圖庫（${up.label}）${(state.generated.kind === 'scene_backdrop' || state.generated.kind === 'terrain_tile') ? '並自動綁定到本專案' : ''}！` : '存入失敗，請確認本機伺服器已啟動。';
    act.toast(state.statusMsg);
    rerender();
  }

  async function runBatchTerrains() {
    const queue = TERRAIN_TILE_PRESETS.filter((p) => state.terrainBatchKeys.includes(p.key));
    if (!queue.length) return;
    const comfyUrl = endpoints.comfyUrl || 'http://127.0.0.1:8188';
    state.busy = true;
    state.batchRunning = true;
    state.batchCancel = false;
    let done = 0;
    let failed = 0;
    rerender();
    try {
      for (let i = 0; i < queue.length; i += 1) {
        if (state.batchCancel) break;
        const preset = queue[i];
        state.terrainTilePreset = preset.key;
        state.statusMsg = `⏳ 批次地形磚產圖中（${i + 1}／${queue.length}）：${preset.label}…`;
        rerender();
        const tileBuilt = buildMossStructuredPrompt({
          pack,
          kind: 'terrain_tile',
          era: state.era,
          style: state.style,
          darkBg: state.darkBg,
          brightness: state.brightness,
          focusLabel: '',
          terrainPreset: preset.key,
        });
        try {
          const res = await fetch('./api/integrations/comfy-generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              comfyUrl,
              prompt: tileBuilt.compiledPrompt,
              negative: tileBuilt.negativePrompt,
              width: tileBuilt.width,
              height: tileBuilt.height,
              quality: state.quality,
              savePrefix: `terrain_${state.era}_${preset.key}`,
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
          if (!res.ok || !data.ok || !data.dataUri) throw new Error(data.error || `HTTP ${res.status}`);
          state.generated = {
            kind: 'terrain_tile',
            dataUri: data.dataUri,
            filename: data.filename || `terrain_${state.era}_${preset.key}.png`,
            width: data.width || tileBuilt.width,
            height: data.height || tileBuilt.height,
            seed: data.seed || 0,
            elapsedSec: data.elapsedSec || 0,
            matchedIds: [],
            matchedLabels: [preset.key],
          };
          const up = await uploadDiskSharedAsset(
            'backgrounds',
            `terrain_${state.era}_${preset.key}.png`,
            data.dataUri,
            ['terrain', state.era, 'terrain_tile', 'moss', model.title],
          );
          if (up) act.setTerrain?.(preset.key, up.uri);
          done += 1;
        } catch (err) {
          failed += 1;
          act.toast(`❌ ${preset.label} 失敗：${err instanceof Error ? err.message : String(err)}`);
        }
      }
      act.onLibraryChanged?.();
      state.statusMsg = state.batchCancel
        ? `⏹ 批次已手動停止：已完成存入 ${done}／${queue.length} 種地形${failed ? `（失敗 ${failed}）` : ''}。`
        : `✅ 批次地形磚完成！已自動存入 ${done}／${queue.length} 種地形至全區素材庫（backgrounds/，標籤 terrain）${failed ? `（失敗 ${failed}）` : ''}。`;
      act.toast(state.statusMsg);
    } finally {
      state.busy = false;
      state.batchRunning = false;
      state.batchCancel = false;
      rerender();
    }
  }

  async function runBatchTerrainGrids() {
    const queue = TERRAIN_BATCH_PRESETS.filter((p) => state.terrainGridBatchKeys.includes(p.key));
    if (!queue.length) return;
    const comfyUrl = endpoints.comfyUrl || 'http://127.0.0.1:8188';
    state.busy = true;
    state.batchRunning = true;
    state.batchCancel = false;
    let totalSaved = 0;
    let failed = 0;
    rerender();
    try {
      for (let i = 0; i < queue.length; i += 1) {
        if (state.batchCancel) break;
        const batch = queue[i];
        state.terrainBatchPreset = batch.key;
        state.statusMsg = `⏳ 批次 2×2 地形產圖並切塊中（${i + 1}／${queue.length}）：${batch.label}…`;
        rerender();
        const gridBuilt = buildMossStructuredPrompt({
          pack,
          kind: 'terrain_tiles_2x2',
          era: state.era,
          style: state.style,
          darkBg: state.darkBg,
          brightness: state.brightness,
          focusLabel: state.focus,
          terrainPreset: batch.key,
        });
        try {
          const res = await fetch('./api/integrations/comfy-generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              comfyUrl,
              prompt: gridBuilt.compiledPrompt,
              negative: gridBuilt.negativePrompt,
              width: gridBuilt.width,
              height: gridBuilt.height,
              quality: state.quality,
              savePrefix: `terrain_2x2_${state.era}_${batch.key}`,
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
          if (!res.ok || !data.ok || !data.dataUri) throw new Error(data.error || `HTTP ${res.status}`);
          const labels = batch.keys.map((k) => `terrain_${state.era}_${k}.png`);
          state.generated = {
            kind: 'terrain_tiles_2x2',
            dataUri: data.dataUri,
            filename: data.filename || `terrain_2x2_${state.era}_${batch.key}.png`,
            width: data.width || gridBuilt.width,
            height: data.height || gridBuilt.height,
            seed: data.seed || 0,
            elapsedSec: data.elapsedSec || 0,
            gridSize: 2,
            matchedIds: [],
            matchedLabels: [...batch.keys],
          };
          const slices = await sliceGridDataUri(data.dataUri, 2, 256, 0.03, labels, `terrain_${state.era}`);
          const uploaded = await batchUploadDiskSharedAssets(
            'backgrounds',
            slices.map((s) => ({
              label: s.label,
              dataUri: s.dataUri,
              tags: ['terrain', state.era, 'moss', model.title],
            })),
          );
          if (act.setTerrain && uploaded) {
            for (let j = 0; j < Math.min(uploaded.length, batch.keys.length); j += 1) {
              act.setTerrain(batch.keys[j], uploaded[j].uri);
            }
          }
          totalSaved += uploaded?.length ?? slices.length;
        } catch (err) {
          failed += 1;
          act.toast(`❌ ${batch.label} 失敗：${err instanceof Error ? err.message : String(err)}`);
        }
      }
      act.onLibraryChanged?.();
      state.statusMsg = state.batchCancel
        ? `⏹ 批次已手動停止：已自動切出並存入 ${totalSaved} 塊地形磚${failed ? `（失敗批數 ${failed}）` : ''}。`
        : `✅ 2×2 地形批次完成！已自動切出並存入 ${totalSaved} 塊地形磚（256×256）至全區素材庫（backgrounds/，標籤 terrain）${failed ? `（失敗批數 ${failed}）` : ''}。`;
      act.toast(state.statusMsg);
    } finally {
      state.busy = false;
      state.batchRunning = false;
      state.batchCancel = false;
      rerender();
    }
  }

  async function runBatchScenes() {
    const queue = SCENE_BACKDROP_PRESETS.filter((p) => state.sceneBatchKeys.includes(p.key));
    if (!queue.length) return;
    const comfyUrl = endpoints.comfyUrl || 'http://127.0.0.1:8188';
    state.busy = true;
    state.batchRunning = true;
    state.batchCancel = false;
    let done = 0;
    let failed = 0;
    rerender();
    try {
      for (let i = 0; i < queue.length; i += 1) {
        if (state.batchCancel) break;
        const preset = queue[i];
        state.scenePreset = preset.key;
        state.statusMsg = `⏳ 批次純場景產圖中（${i + 1}／${queue.length}）：${preset.label}…`;
        rerender();
        const sceneBuilt = buildMossStructuredPrompt({
          pack,
          kind: 'scene_backdrop',
          era: state.era,
          style: state.style,
          darkBg: state.darkBg,
          brightness: state.brightness,
          focusLabel: '',
          scenePreset: preset.key,
        });
        try {
          const res = await fetch('./api/integrations/comfy-generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              comfyUrl,
              prompt: sceneBuilt.compiledPrompt,
              negative: sceneBuilt.negativePrompt,
              width: sceneBuilt.width,
              height: sceneBuilt.height,
              quality: state.quality,
              savePrefix: `scene_${state.era}_${preset.key}`,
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
          if (!res.ok || !data.ok || !data.dataUri) throw new Error(data.error || `HTTP ${res.status}`);
          state.generated = {
            kind: 'scene_backdrop',
            dataUri: data.dataUri,
            filename: data.filename || `${model.title}_${preset.key}.png`,
            width: data.width || sceneBuilt.width,
            height: data.height || sceneBuilt.height,
            seed: data.seed || 0,
            elapsedSec: data.elapsedSec || 0,
            matchedIds: [],
            matchedLabels: [preset.key],
          };
          const up = await uploadDiskSharedAsset(
            'backgrounds',
            `${model.title}_${preset.key}.png`,
            data.dataUri,
            [state.era, 'scene_backdrop', preset.key, 'moss'],
          );
          if (up) act.setBackground?.(preset.key, up.uri);
          done += 1;
        } catch (err) {
          failed += 1;
          act.toast(`❌ ${preset.label} 失敗：${err instanceof Error ? err.message : String(err)}`);
        }
      }
      act.onLibraryChanged?.();
      state.statusMsg = state.batchCancel
        ? `⏹ 批次已手動停止：已完成存入 ${done}／${queue.length} 張場景${failed ? `（失敗 ${failed}）` : ''}。`
        : `✅ 批次預設場景完成！已自動存入 ${done}／${queue.length} 張純場景至全區素材庫（backgrounds/）${failed ? `（失敗 ${failed}）` : ''}。`;
      act.toast(state.statusMsg);
    } finally {
      state.busy = false;
      state.batchRunning = false;
      state.batchCancel = false;
      rerender();
    }
  }
}

const STATION_CSS = `<style>
.moss-box { border: 1px solid #594b3a; }
.moss-guide { font-size: 12px; line-height: 1.6; padding: 8px 10px; border-radius: 6px; border: 1px solid #3a3d47; background: #1a1b20; margin-bottom: 10px; color: #d8d3c8; }
.moss-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; margin-bottom: 10px; }
.moss-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #c9c5b8; }
.moss-grid select, .moss-grid input { background: #1e1f24; color: #e9e6dc; border: 1px solid #4a4d58; border-radius: 6px; padding: 5px 8px; font: inherit; font-size: 13px; }
.moss-wide { grid-column: 1 / -1; }
.moss-batch { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; padding: 7px 10px; border-radius: 6px; border: 1px solid #3a3d47; background: #1e1f24; margin-bottom: 10px; font-size: 12px; }
.moss-batch select { background: #2a2c33; color: #e9e6dc; border: 1px solid #4a4d58; border-radius: 4px; padding: 3px 6px; font: inherit; }
.moss-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
.moss-tabs button { padding: 5px 10px; font-size: 12px; border-radius: 6px; border: 1px solid #4a4d58; background: #24262c; color: #e9e6dc; cursor: pointer; }
.moss-tabs button.active { background: #7c3527; border-color: #9e4b3a; color: #fff; font-weight: 600; }
.moss-text { width: 100%; min-height: 190px; box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; background: #141519; color: #e6e2d6; border: 1px solid #3f424c; border-radius: 6px; padding: 8px; margin-bottom: 8px; }
.moss-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.moss-primary { background: #7c3527 !important; border-color: #9e4b3a !important; color: #fff !important; font-weight: 600; }
.moss-link { display: inline-flex; align-items: center; padding: 5px 10px; font-size: 13px; border-radius: 6px; border: 1px solid #4a4d58; background: #24262c; color: #e9e6dc; text-decoration: none; }
.moss-status { margin-top: 8px; font-size: 13px; color: #ffd24a; }
.moss-preview { margin-top: 10px; display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-start; padding: 10px; border-radius: 8px; background: #1a1b20; border: 1px solid #3a3d47; }
.moss-preview img { max-width: 280px; border-radius: 6px; border: 1px solid #4a4d58; }
.moss-preview-meta { flex: 1; min-width: 220px; font-size: 13px; }
</style>`;
