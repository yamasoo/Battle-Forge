import type { DataPack } from '../../types';
import { ART_BACKGROUNDS } from '../../data/artCatalog';
import { clearChildren, h } from '../../ui/dom';
import { BGM_SLOT_LABELS, fetchAsSongs, type BgmSlot } from '../integrations';
import type { StudioServiceEndpoints } from '../services';
import {
  applySharedBackgroundToPack,
  applySharedBgmToPack,
  applySharedCommanderToPack,
  applySharedPortraitToCommander,
  applySharedTemplateToPack,
  autoAssignSharedPortraitsToPack,
  batchUploadDiskSharedAssets,
  deleteDiskSharedAsset,
  fetchDiskSharedAssets,
  loadSharedLibrary,
  removeSharedItem,
  saveBackgroundToShared,
  saveBgmToShared,
  saveCommanderToShared,
  savePortraitToShared,
  saveTemplateToShared,
  uploadDiskSharedAsset,
  type DiskSharedAssetRecord,
  type SharedBackgroundItem,
  type SharedBgmItem,
  type SharedCategory,
  type SharedPortraitItem,
} from '../sharedLibrary';

export interface SharedLibraryEditorContext {
  pack: DataPack;
  endpoints?: StudioServiceEndpoints;
  onCommit: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onToast: (msg: string) => void;
}

const BGM_SLOTS: BgmSlot[] = ['battle', 'deploy', 'climax', 'menu', 'victory', 'defeat'];

/** Slice a 2x2 / 3x3 / 4x4 portrait contact sheet into individual square PNG data URIs (with 2% inner trim). */
function slicePortraitGridFile(
  file: File,
  gridSize: 2 | 3 | 4,
  prefix: string,
): Promise<Array<{ label: string; dataUri: string }>> {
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

function readFileAsDataUri(file: File, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) {
      reject(new Error(`檔案過大（${(file.size / 1024 / 1024).toFixed(1)} MB），請小於 ${Math.round(maxBytes / 1024 / 1024)} MB`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('讀取檔案失敗'));
    reader.readAsDataURL(file);
  });
}

export function renderSharedLibraryEditor(container: HTMLElement, ctx: SharedLibraryEditorContext): void {
  const { pack } = ctx;
  let activeTab: SharedCategory = 'portraits';
  let targetScenarioKey = 'default';
  let targetBgmSlot: BgmSlot = 'battle';
  let previewAudio: HTMLAudioElement | null = null;
  let playingId: string | null = null;
  let diskItems: DiskSharedAssetRecord[] = [];
  let diskOnline = false;
  let gridSliceSize: 2 | 3 | 4 = 3;
  let gridSlicePrefix = '明末武將';
  let autoAssignFaction: number | 'all' = 'all';

  const refreshDiskAssets = async () => {
    const fetched = await fetchDiskSharedAssets();
    if (fetched !== null) {
      diskOnline = true;
      diskItems = fetched;
      paint();
    }
  };
  void refreshDiskAssets();

  const stopPreview = () => {
    if (previewAudio) {
      try {
        previewAudio.pause();
      } catch {
        // ignore
      }
      previewAudio = null;
    }
    playingId = null;
  };

  const body = h('div');

  const paint = () => {
    clearChildren(body);
    const localLib = loadSharedLibrary();
    const mergeByUri = <T extends { id: string; uri: string }>(diskList: T[], localList: T[]): T[] => {
      const seen = new Set(diskList.map((x) => x.uri));
      return [...diskList, ...localList.filter((x) => !seen.has(x.uri))];
    };
    const mergedBgs = mergeByUri<SharedBackgroundItem>(
      diskItems.filter((x) => x.category === 'backgrounds'),
      localLib.backgrounds,
    );
    const mergedPortraits = mergeByUri<SharedPortraitItem>(
      diskItems.filter((x) => x.category === 'portraits'),
      localLib.portraits,
    );
    const mergedBgm = mergeByUri<SharedBgmItem>(
      diskItems.filter((x) => x.category === 'bgm'),
      localLib.bgm,
    );
    const lib = {
      ...localLib,
      backgrounds: mergedBgs,
      portraits: mergedPortraits,
      bgm: mergedBgm,
    };

    const tabs: Array<{ id: SharedCategory; label: string; count: number }> = [
      { id: 'portraits', label: '👤 將領頭像庫', count: lib.portraits.length },
      { id: 'backgrounds', label: '🎨 戰場背景圖', count: lib.backgrounds.length },
      { id: 'bgm', label: '🎵 BGM 音樂收藏', count: lib.bgm.length },
      { id: 'templates', label: '⚓ 單位與武器範本', count: lib.templates.length },
      { id: 'commanders', label: '🎖️ 將領名錄範本', count: lib.commanders.length },
    ];

    const tabBar = h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '12px' } },
      ...tabs.map((t) =>
        h(
          'button',
          {
            className: `btn btn-sm${activeTab === t.id ? ' btn-primary' : ''}`,
            onClick: () => {
              stopPreview();
              activeTab = t.id;
              paint();
            },
          },
          `${t.label}（${t.count}）`,
        ),
      ),
      h(
        'a',
        { className: 'btn btn-sm', href: '#/media', style: { marginLeft: 'auto' } },
        '✨ 前往專案「美術與音樂」直出 MOSS 頭像／背景',
      ),
    );

    const scenarioPicker = h(
      'select',
      {
        className: 'select',
        style: { maxWidth: '300px' },
        onChange: (e: Event) => {
          targetScenarioKey = (e.target as HTMLSelectElement).value;
        },
      },
      h('option', { value: 'default', selected: targetScenarioKey === 'default' ? true : undefined }, '🌐 套用為目前專案預設'),
      ...pack.scenarios.map((sc) =>
        h('option', { value: sc.id, selected: targetScenarioKey === sc.id ? true : undefined }, `🎯 單場專屬：${sc.name}`),
      ),
    );

    const slotPicker = h(
      'select',
      {
        className: 'select',
        style: { maxWidth: '170px' },
        onChange: (e: Event) => {
          targetBgmSlot = (e.target as HTMLSelectElement).value as BgmSlot;
        },
      },
      ...BGM_SLOTS.map((s) =>
        h('option', { value: s, selected: targetBgmSlot === s ? true : undefined }, `${BGM_SLOT_LABELS[s]}（${s}）`),
      ),
    );

    const card = h('div', { className: 'studio-card' });

    if (activeTab === 'portraits') {
      const portraitUpload = h('input', {
        type: 'file',
        accept: 'image/png,image/jpeg,image/webp',
        multiple: true,
        style: { display: 'none' },
        onChange: async () => {
          const files = Array.from(portraitUpload.files ?? []);
          portraitUpload.value = '';
          if (files.length === 0) return;
          let added = 0;
          for (const f of files) {
            try {
              const dataUri = await readFileAsDataUri(f, 8 * 1024 * 1024);
              const uploaded = await uploadDiskSharedAsset('portraits', f.name, dataUri);
              if (uploaded) {
                diskOnline = true;
                diskItems = [uploaded, ...diskItems];
                added += 1;
              } else {
                const res = savePortraitToShared({ label: f.name, uri: dataUri, mimeType: f.type || 'image/png' });
                if (res.ok) added += 1;
              }
            } catch (err) {
              ctx.onToast(err instanceof Error ? err.message : String(err));
            }
          }
          ctx.onToast(`已新增 ${added} 張將領頭像至${diskOnline ? '本機磁碟共用庫（local/shared-assets/）' : '瀏覽器共用庫'}`);
          paint();
        },
      }) as HTMLInputElement;

      const gridSliceUpload = h('input', {
        type: 'file',
        accept: 'image/png,image/jpeg,image/webp',
        style: { display: 'none' },
        onChange: async () => {
          const f = gridSliceUpload.files?.[0];
          gridSliceUpload.value = '';
          if (!f) return;
          try {
            ctx.onToast(`正在將「${f.name}」裁切為 ${gridSliceSize}×${gridSliceSize}（${gridSliceSize * gridSliceSize} 張頭像）…`);
            const sliced = await slicePortraitGridFile(f, gridSliceSize, gridSlicePrefix.trim() || f.name.replace(/\.[^.]+$/, ''));
            const uploaded = await batchUploadDiskSharedAssets('portraits', sliced);
            if (uploaded && uploaded.length > 0) {
              diskOnline = true;
              diskItems = [...uploaded, ...diskItems];
              ctx.onToast(`✂ 切圖完成！已一次存入 ${uploaded.length} 張頭像到本機磁碟共用庫`);
            } else {
              let okCount = 0;
              for (const s of sliced) {
                if (savePortraitToShared({ label: s.label, uri: s.dataUri, mimeType: 'image/png' }).ok) okCount += 1;
              }
              ctx.onToast(`✂ 切圖完成！已存入 ${okCount} 張頭像`);
            }
            paint();
          } catch (err) {
            ctx.onToast(err instanceof Error ? err.message : String(err));
          }
        },
      }) as HTMLInputElement;

      const stratCmds = pack.strategic?.commanders ?? [];
      const stratFactions = pack.strategic?.factions ?? [];

      card.append(
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
          h(
            'div',
            null,
            h('h3', { style: { margin: '0' } }, '全區將領頭像庫（磁碟儲存・支援九宮格／16 宮格一鍵切圖）'),
            h(
              'div',
              { className: 'studio-muted', style: { fontSize: '12px', marginTop: '2px' } },
              diskOnline
                ? '💾 已連線本機磁碟儲存（local/shared-assets/portraits/），不受瀏覽器 5 MB 限制。'
                : '💡 搭配 MS（MOSS-Image 4-step Turbo）一次生一張 3×3 或 4×4 頭像拼貼圖，點下方「網格切圖匯入」即可秒切 9～16 張風格統一頭像。',
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            h('button', { className: 'btn btn-primary btn-sm', onClick: () => portraitUpload.click() }, '📁 上傳單張／多張頭像'),
            portraitUpload,
          ),
        ),
        // Grid slicer toolbar
        h(
          'div',
          {
            style: {
              display: 'flex',
              gap: '8px',
              flexWrap: 'wrap',
              alignItems: 'center',
              padding: '8px 10px',
              borderRadius: '6px',
              border: '1px solid var(--line)',
              background: 'var(--bg-sunken)',
              marginBottom: '10px',
            },
          },
          h('strong', { style: { fontSize: '12px' } }, '✂ 網格切圖匯入（MOSS 拼貼偷吃步）：'),
          h(
            'select',
            {
              className: 'select',
              style: { width: 'auto' },
              onChange: (e: Event) => (gridSliceSize = Number((e.target as HTMLSelectElement).value) as 2 | 3 | 4),
            },
            h('option', { value: '2', selected: gridSliceSize === 2 ? true : undefined }, '2×2（切 4 張）'),
            h('option', { value: '3', selected: gridSliceSize === 3 ? true : undefined }, '3×3（切 9 張）'),
            h('option', { value: '4', selected: gridSliceSize === 4 ? true : undefined }, '4×4（切 16 張）'),
          ),
          h('input', {
            className: 'input',
            style: { width: '140px' },
            placeholder: '命名前綴（如：明末武將）',
            value: gridSlicePrefix,
            onInput: (e: Event) => (gridSlicePrefix = (e.target as HTMLInputElement).value),
          }),
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => gridSliceUpload.click() }, '✂ 選擇拼貼圖並自動裁切'),
          gridSliceUpload,
        ),
        // Auto-assign pool to current strategic project
        ...(pack.strategic && lib.portraits.length > 0
          ? [
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    gap: '8px',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--line)',
                    marginBottom: '12px',
                  },
                },
                h('strong', { style: { fontSize: '12px' } }, '⚡ 大眾臉池自動配對：'),
                h(
                  'select',
                  {
                    className: 'select',
                    style: { width: 'auto' },
                    onChange: (e: Event) => {
                      const v = (e.target as HTMLSelectElement).value;
                      autoAssignFaction = v === 'all' ? 'all' : Number(v);
                    },
                  },
                  h('option', { value: 'all', selected: autoAssignFaction === 'all' ? true : undefined }, '全部缺頭像將領'),
                  ...stratFactions.map((f) =>
                    h('option', { value: String(f.id), selected: autoAssignFaction === f.id ? true : undefined }, `僅「${f.name}」缺頭像將領`),
                  ),
                ),
                h(
                  'button',
                  {
                    className: 'btn btn-sm',
                    onClick: () => {
                      const count = autoAssignSharedPortraitsToPack(pack, lib.portraits, autoAssignFaction);
                      if (count === 0) {
                        ctx.onToast('目前所選範圍內沒有缺少頭像的將領');
                        return;
                      }
                      ctx.onCommit(pack, '批次配對將領頭像', `已為 ${count} 位將領自動分配頭像`);
                      ctx.onToast(`✅ 已為 ${count} 位缺頭像將領輪替分配頭像！`);
                    },
                  },
                  '✨ 一鍵輪替配對給缺頭像將領',
                ),
              ),
            ]
          : []),
        lib.portraits.length === 0
          ? h(
              'div',
              { className: 'studio-muted', style: { fontSize: '12.5px', padding: '12px 0' } },
              '目前尚未收藏將領頭像。你可以點上方「上傳單張／多張頭像」，或用 MOSS-Image 4-step Turbo 生一張 3×3／4×4 頭像拼貼圖後按「✂ 選擇拼貼圖並自動裁切」。',
            )
          : h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '10px' } },
              ...lib.portraits.map((item) =>
                h(
                  'div',
                  { className: 'theme-card', style: { cursor: 'default', padding: '8px' } },
                  h('img', {
                    src: item.uri,
                    alt: item.label,
                    style: { width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--line)' },
                  }),
                  h('div', { className: 'theme-card-name', style: { fontSize: '11.5px', marginTop: '4px' } }, item.label),
                  stratCmds.length > 0
                    ? h(
                        'select',
                        {
                          className: 'select',
                          style: { width: '100%', marginTop: '4px', fontSize: '11px', padding: '2px 4px' },
                          onChange: (e: Event) => {
                            const raw = (e.target as HTMLSelectElement).value;
                            if (!raw) return;
                            const cmdId = Number(raw);
                            if (applySharedPortraitToCommander(pack, item, cmdId)) {
                              const cName = stratCmds.find((c) => c.id === cmdId)?.name ?? `#${cmdId}`;
                              ctx.onCommit(pack, '指定將領頭像', `${item.label} → ${cName}`);
                              ctx.onToast(`已將頭像套用給將領「${cName}」`);
                            }
                            (e.target as HTMLSelectElement).value = '';
                          },
                        },
                        h('option', { value: '' }, '指定給將領…'),
                        ...stratCmds.map((c) => h('option', { value: String(c.id) }, c.name)),
                      )
                    : null,
                  h(
                    'button',
                    {
                      className: 'btn btn-sm',
                      style: { width: '100%', marginTop: '4px', fontSize: '11px' },
                      onClick: async () => {
                        if (item.diskStored) {
                          await deleteDiskSharedAsset(item.id);
                          diskItems = diskItems.filter((x) => x.id !== item.id);
                        } else {
                          removeSharedItem('portraits', item.id);
                        }
                        ctx.onToast(`已移除頭像：${item.label}`);
                        paint();
                      },
                    },
                    '刪除',
                  ),
                ),
              ),
            ),
      );
    } else if (activeTab === 'backgrounds') {
      const bgUpload = h('input', {
        type: 'file',
        accept: 'image/png,image/jpeg,image/webp',
        style: { display: 'none' },
        onChange: async () => {
          const f = bgUpload.files?.[0];
          bgUpload.value = '';
          if (!f) return;
          try {
            const uri = await readFileAsDataUri(f, 12 * 1024 * 1024);
            const uploaded = await uploadDiskSharedAsset('backgrounds', f.name, uri);
            if (uploaded) {
              diskOnline = true;
              diskItems = [uploaded, ...diskItems];
              ctx.onToast(`已將「${f.name}」存至本機磁碟共用背景庫`);
            } else {
              const res = saveBackgroundToShared({ label: f.name, uri, mimeType: f.type || 'image/png' });
              ctx.onToast(res.ok ? `已將「${f.name}」加入全區共用背景庫` : `儲存失敗：${res.error}`);
            }
            paint();
          } catch (err) {
            ctx.onToast(err instanceof Error ? err.message : String(err));
          }
        },
      }) as HTMLInputElement;

      card.append(
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
          h('h3', { style: { margin: '0' } }, '全區共用背景圖（跨專案一鍵套用・複製隔離）'),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
            scenarioPicker,
            h('button', { className: 'btn btn-primary btn-sm', onClick: () => bgUpload.click() }, '📁 上傳圖片至全區庫'),
            bgUpload,
          ),
        ),
        lib.backgrounds.length === 0
          ? h(
              'div',
              { className: 'studio-muted', style: { fontSize: '12.5px', padding: '12px 0' } },
              '目前尚未收藏自訂背景圖。你可以點右上方「上傳圖片至全區庫」，或在各專案「美術與音樂」點「⭐ 存至全區共用」。下方亦可直接套用 8 張內建全區通用戰場美術圖：',
            )
          : h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '10px', marginBottom: '14px' } },
              ...lib.backgrounds.map((item) =>
                h(
                  'div',
                  { className: 'theme-card', style: { cursor: 'default' } },
                  h('img', {
                    src: item.uri,
                    alt: item.label,
                    style: { width: '100%', height: '84px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--line)' },
                  }),
                  h('div', { className: 'theme-card-name', style: { fontSize: '12.5px' } }, item.label),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px', marginTop: '6px' } },
                    h(
                      'button',
                      {
                        className: 'btn btn-primary btn-sm',
                        onClick: () => {
                          applySharedBackgroundToPack(pack, item, targetScenarioKey);
                          ctx.onCommit(pack, '從全區庫套用背景圖', item.label);
                          ctx.onToast(`已將「${item.label}」複製套用至目前專案`);
                        },
                      },
                      '套用到目前專案',
                    ),
                    h(
                      'button',
                      {
                        className: 'btn btn-sm',
                        onClick: async () => {
                          if (item.diskStored) {
                            await deleteDiskSharedAsset(item.id);
                            diskItems = diskItems.filter((x) => x.id !== item.id);
                          } else {
                            removeSharedItem('backgrounds', item.id);
                          }
                          ctx.onToast(`已從全區庫移除：${item.label}`);
                          paint();
                        },
                      },
                      '刪除',
                    ),
                  ),
                ),
              ),
            ),
        h('div', { style: { fontSize: '12px', fontWeight: '700', marginBottom: '6px' } }, '內建全區通用戰場美術圖（8 張離線向量）'),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: '8px' } },
          ...ART_BACKGROUNDS.map((art) =>
            h(
              'button',
              {
                type: 'button',
                className: 'theme-card',
                onClick: () => {
                  applySharedBackgroundToPack(pack, { id: art.id, label: art.title, uri: art.uri, mimeType: 'image/svg+xml', savedAt: '' }, targetScenarioKey);
                  ctx.onCommit(pack, '套用內建全區背景圖', art.title);
                  ctx.onToast(`已將「${art.title}」套用至目前專案`);
                },
              },
              h('img', {
                src: art.uri,
                alt: art.title,
                style: { width: '100%', height: '62px', objectFit: 'cover', borderRadius: '6px' },
              }),
              h('div', { className: 'theme-card-name', style: { fontSize: '12px' } }, art.title),
              h('div', { className: 'theme-card-sub' }, art.description),
            ),
          ),
        ),
      );
    } else if (activeTab === 'bgm') {
      const bgmUpload = h('input', {
        type: 'file',
        accept: 'audio/flac,audio/mpeg,audio/ogg,audio/wav,audio/mp4,.flac,.mp3,.ogg,.wav,.m4a',
        style: { display: 'none' },
        onChange: async () => {
          const f = bgmUpload.files?.[0];
          bgmUpload.value = '';
          if (!f) return;
          try {
            const uri = await readFileAsDataUri(f, 30 * 1024 * 1024);
            const uploaded = await uploadDiskSharedAsset('bgm', f.name, uri);
            if (uploaded) {
              diskOnline = true;
              diskItems = [uploaded, ...diskItems];
              ctx.onToast(`已將「${f.name}」存至本機磁碟音樂庫`);
            } else {
              const res = saveBgmToShared({ label: f.name, uri, mimeType: f.type || 'audio/mpeg', source: 'inline' });
              ctx.onToast(res.ok ? `已將「${f.name}」加入全區音樂收藏` : `儲存失敗：${res.error}`);
            }
            paint();
          } catch (err) {
            ctx.onToast(err instanceof Error ? err.message : String(err));
          }
        },
      }) as HTMLInputElement;

      card.append(
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
          h('h3', { style: { margin: '0' } }, '全區 BGM 音樂收藏（磁碟儲存・FLAC／MP3／OGG／WAV／CC0／AS）'),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
            scenarioPicker,
            slotPicker,
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: async () => {
                  try {
                    const res = await fetch('./api/local-bgm');
                    if (!res.ok) throw new Error('無法讀取本機 CC0 曲庫');
                    const data = (await res.json()) as {
                      ok?: boolean;
                      tracks?: Array<{ title: string; url: string }>;
                    };
                    const tracks = data.tracks ?? [];
                    if (tracks.length === 0) {
                      ctx.onToast('assets/bgm/ 目前沒有音檔');
                      return;
                    }
                    let count = 0;
                    for (const t of tracks) {
                      if (saveBgmToShared({ label: t.title, uri: t.url, source: 'pack' }).ok) count += 1;
                    }
                    ctx.onToast(`✅ 已匯入 ${count} 首本機 CC0 曲庫音樂至全區收藏`);
                    paint();
                  } catch (err) {
                    ctx.onToast(err instanceof Error ? err.message : String(err));
                  }
                },
              },
              '📥 匯入本機 CC0 曲庫',
            ),
            ctx.endpoints
              ? h(
                  'button',
                  {
                    className: 'btn btn-sm',
                    onClick: async () => {
                      const res = await fetchAsSongs(ctx.endpoints!.asUrl);
                      const playable = res.songs.filter((s) => s.playable && s.proxyAudioUrl);
                      if (!res.online || playable.length === 0) {
                        ctx.onToast(res.error || 'Audio Studio 未啟動或尚無可播放曲目（:8030）');
                        return;
                      }
                      let count = 0;
                      for (const s of playable) {
                        if (saveBgmToShared({ label: s.title, uri: s.proxyAudioUrl, source: 'as' }).ok) count += 1;
                      }
                      ctx.onToast(`✅ 已匯入 ${count} 首 Audio Studio 曲目至全區收藏`);
                      paint();
                    },
                  },
                  '🎵 匯入 AS 曲庫',
                )
              : null,
            h('button', { className: 'btn btn-primary btn-sm', onClick: () => bgmUpload.click() }, '📁 上傳音檔至全區庫'),
            bgmUpload,
          ),
        ),
        lib.bgm.length === 0
          ? h(
              'div',
              { className: 'studio-muted', style: { fontSize: '12.5px', padding: '12px 0' } },
              '目前尚未收藏任何全區 BGM。可點右上角「上傳音檔至全區庫」，或在任一專案的「美術與音樂」頁面點「⭐ 存至全區共用」。',
            )
          : h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
              ...lib.bgm.map((item) => {
                const isPlaying = playingId === item.id;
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
                    { style: { flex: '1', minWidth: '180px' } },
                    h('div', { style: { fontWeight: '700', fontSize: '13px' } }, `🎵 ${item.label}`),
                    h('div', { className: 'studio-muted', style: { fontSize: '11.5px' } }, item.source === 'as' ? '來源：Audio Studio' : '來源：本機內嵌音檔'),
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                    h(
                      'button',
                      {
                        className: `btn btn-sm${isPlaying ? ' btn-primary' : ''}`,
                        onClick: () => {
                          if (isPlaying) {
                            stopPreview();
                          } else {
                            stopPreview();
                            previewAudio = new Audio(item.uri);
                            previewAudio.volume = 0.65;
                            playingId = item.id;
                            void previewAudio.play().catch(() => ctx.onToast('瀏覽器無法直接播放此音檔'));
                          }
                          paint();
                        },
                      },
                      isPlaying ? '⏹ 停止' : '▶ 試聽',
                    ),
                    h(
                      'button',
                      {
                        className: 'btn btn-primary btn-sm',
                        onClick: () => {
                          applySharedBgmToPack(pack, item, targetBgmSlot, targetScenarioKey === 'default' ? undefined : targetScenarioKey);
                          ctx.onCommit(pack, '從全區庫套用 BGM', `${item.label} → ${BGM_SLOT_LABELS[targetBgmSlot]}`);
                          ctx.onToast(`已將「${item.label}」複製套用至目前專案`);
                        },
                      },
                      '套用到目前專案',
                    ),
                    h(
                      'button',
                      {
                        className: 'btn btn-sm',
                        onClick: async () => {
                          stopPreview();
                          if (item.diskStored) {
                            await deleteDiskSharedAsset(item.id);
                            diskItems = diskItems.filter((x) => x.id !== item.id);
                          } else {
                            removeSharedItem('bgm', item.id);
                          }
                          ctx.onToast(`已從全區庫移除：${item.label}`);
                          paint();
                        },
                      },
                      '刪除',
                    ),
                  ),
                );
              }),
            ),
      );
    } else if (activeTab === 'templates') {
      const tplIds = Object.keys(pack.templates);
      let pickTplId = tplIds[0] ?? '';
      card.append(
        h('h3', { style: { marginTop: '0' } }, '全區單位與武器範本庫（跨專案複用自訂兵種／艦艇）'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '12px', padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-sunken)', border: '1px solid var(--line)' } },
          h('strong', { style: { fontSize: '12.5px' } }, '⭐ 從目前專案收藏單位：'),
          h(
            'select',
            {
              className: 'select',
              style: { flex: '1', minWidth: '220px', maxWidth: '380px' },
              onChange: (e: Event) => (pickTplId = (e.target as HTMLSelectElement).value),
            },
            ...tplIds.map((id) => h('option', { value: id }, `${pack.templates[id].classLabel}（${id}）`)),
          ),
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                if (!pickTplId) return;
                const res = saveTemplateToShared(pack, pickTplId);
                ctx.onToast(res.ok ? `已將「${pack.templates[pickTplId].classLabel}」與其武器存至全區範本庫` : `儲存失敗：${res.error}`);
                paint();
              },
            },
            '＋ 收藏此單位（含武器）',
          ),
        ),
        lib.templates.length === 0
          ? h('div', { className: 'studio-muted', style: { fontSize: '12.5px', padding: '10px 0' } }, '尚未收藏任何自訂單位範本。點上方按鈕可把目前專案調好的艦艇／兵種存到全區共用庫。')
          : h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '8px' } },
              ...lib.templates.map((item) =>
                h(
                  'div',
                  { className: 'theme-card', style: { cursor: 'default' } },
                  h('div', { className: 'theme-card-name' }, item.label),
                  h(
                    'div',
                    { className: 'theme-card-sub' },
                    `領域：${item.domain} · HP ${item.template.stats.maxIntegrity} · 隨附武器 ${Object.keys(item.weapons).length} 種`,
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px', marginTop: '6px' } },
                    h(
                      'button',
                      {
                        className: 'btn btn-primary btn-sm',
                        onClick: () => {
                          const r = applySharedTemplateToPack(pack, item);
                          ctx.onCommit(pack, '從全區庫匯入單位範本', `${item.label}（+${r.addedWeapons} 武器）`);
                          ctx.onToast(`已匯入「${item.template.classLabel}」至目前專案（補齊 ${r.addedWeapons} 種武器）`);
                        },
                      },
                      '複製到目前專案',
                    ),
                    h(
                      'button',
                      {
                        className: 'btn btn-sm',
                        onClick: () => {
                          removeSharedItem('templates', item.id);
                          paint();
                        },
                      },
                      '刪除',
                    ),
                  ),
                ),
              ),
            ),
      );
    } else {
      const cmdList = Object.values(pack.commanders ?? {});
      let pickCmdId = cmdList[0]?.id ?? '';
      card.append(
        h('h3', { style: { marginTop: '0' } }, '全區將領名錄範本（跨專案複用名將與主動戰術技能）'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '12px', padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-sunken)', border: '1px solid var(--line)' } },
          h('strong', { style: { fontSize: '12.5px' } }, '⭐ 從目前專案收藏將領：'),
          cmdList.length > 0
            ? h(
                'select',
                {
                  className: 'select',
                  style: { flex: '1', minWidth: '220px', maxWidth: '360px' },
                  onChange: (e: Event) => (pickCmdId = (e.target as HTMLSelectElement).value),
                },
                ...cmdList.map((c) => h('option', { value: c.id }, `${c.name}${c.title ? `（${c.title}）` : ''}`)),
              )
            : h('span', { className: 'studio-muted', style: { fontSize: '12px' } }, '目前專案尚無將領'),
          cmdList.length > 0
            ? h(
                'button',
                {
                  className: 'btn btn-primary btn-sm',
                  onClick: () => {
                    const c = pack.commanders?.[pickCmdId];
                    if (!c) return;
                    const res = saveCommanderToShared(c);
                    ctx.onToast(res.ok ? `已將將領「${c.name}」存至全區共用名錄` : `儲存失敗：${res.error}`);
                    paint();
                  },
                },
                '＋ 收藏此將領',
              )
            : null,
          cmdList.length > 0
            ? h(
                'button',
                {
                  className: 'btn btn-sm',
                  onClick: () => {
                    for (const c of cmdList) saveCommanderToShared(c);
                    ctx.onToast(`已將目前專案全部 ${cmdList.length} 位將領收藏至全區名錄`);
                    paint();
                  },
                },
                `全部收藏（${cmdList.length} 位）`,
              )
            : null,
        ),
        lib.commanders.length === 0
          ? h('div', { className: 'studio-muted', style: { fontSize: '12.5px', padding: '10px 0' } }, '尚未收藏任何將領範本。例如可把銀英同盟篇的兩軍名將一鍵全部收藏，切到帝國篇直接套用！')
          : h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '8px' } },
              ...lib.commanders.map((item) =>
                h(
                  'div',
                  { className: 'theme-card', style: { cursor: 'default' } },
                  h('div', { className: 'theme-card-name' }, item.label),
                  h(
                    'div',
                    { className: 'theme-card-sub' },
                    `${item.commander.tier === 'fleet' ? '艦隊司令' : '分隊將領'} · 統帥 ${item.commander.leadership} / 指揮 ${item.commander.command} / 技能 ${item.commander.skills?.length ?? 0}`,
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px', marginTop: '6px' } },
                    h(
                      'button',
                      {
                        className: 'btn btn-primary btn-sm',
                        onClick: () => {
                          applySharedCommanderToPack(pack, item);
                          ctx.onCommit(pack, '從全區庫匯入將領', item.label);
                          ctx.onToast(`已將「${item.commander.name}」複製加入目前專案`);
                        },
                      },
                      '複製到目前專案',
                    ),
                    h(
                      'button',
                      {
                        className: 'btn btn-sm',
                        onClick: () => {
                          removeSharedItem('commanders', item.id);
                          paint();
                        },
                      },
                      '刪除',
                    ),
                  ),
                ),
              ),
            ),
      );
    }

    body.append(tabBar, card);
  };

  paint();

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '🌐 全區共用素材庫（跨專案複用・複製隔離）'),
      h(
        'p',
        null,
        '此處存放跨專案共用的背景圖、BGM 音樂收藏、單位與武器範本與將領名錄。套用到專案時皆會「複製一份進該專案」，修改單一專案絕不會影響其他專案，且離線匯出依然完整自包含。',
      ),
    ),
    body,
  );
}
