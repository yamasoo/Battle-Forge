import type { DataPack, PresentationSkin } from '../../types';
import { BGM_PROFILES, BgmPlayer, resolveBgmProfile, type BgmContext } from '../../audio/bgm';
import { ART_BACKGROUNDS, applyBuiltInArtBackground } from '../../data/artCatalog';
import { clearChildren, h } from '../../ui/dom';
import {
  BGM_SLOT_LABELS,
  bindAsSongToPack,
  fetchAsSongs,
  type AsSongBrief,
  type BgmSlot,
} from '../integrations';
import { saveBackgroundToShared, saveBgmToShared } from '../sharedLibrary';
import {
  AI_PROMPT_ERA_OPTIONS,
  AI_PROMPT_STYLE_OPTIONS,
  buildAiArtPrompt,
  computeProjectAssetChecklist,
  generateProjectAssetsSpecMarkdown,
  inferAiPromptPresetFromPack,
  type AiPromptEraKey,
  type AiPromptKind,
  type AiPromptStyleKey,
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

interface LocalBgmTrack {
  id: string;
  title: string;
  rawTitle?: string;
  categoryLabel?: string;
  author?: string;
  license?: string;
  url: string;
}

export function renderMediaEditor(container: HTMLElement, ctx: MediaEditorContext): void {
  const { pack, endpoints } = ctx;
  const previewPlayer = new BgmPlayer();
  let playingSlot: BgmSlot | null = null;
  let bgTargetKey = 'default';
  let bgmTargetKey = 'default';
  let asSongs: AsSongBrief[] = [];
  let localTracks: LocalBgmTrack[] = [];
  const inferredPrompt = inferAiPromptPresetFromPack(pack);
  let promptEra: AiPromptEraKey = inferredPrompt.era;
  let promptStyle: AiPromptStyleKey = inferredPrompt.style;
  let promptKind: AiPromptKind = 'portrait_3x3';
  let promptFocus = pack.strategic?.factions[0]?.name ?? '';
  let asStatusText = '尚未載入（若本機有開 Audio Studio，可點右側按鈕載入曲庫）';

  const body = h('div');

  const stopPreview = () => {
    previewPlayer.stop();
    playingSlot = null;
  };

  const paint = () => {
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
              ? `🎵 ${isScenarioBgmMode ? '[單場專屬] ' : ''}${asset.label || asset.id}（${asset.source === 'inline' ? '本機內嵌' : asset.source === 'as' ? 'Audio Studio' : '外部'}）`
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
          asset
            ? h(
                'button',
                {
                  className: 'btn btn-sm',
                  title: isScenarioBgmMode ? '改回繼承專案預設' : '恢復內建古典合成器',
                  onClick: () => {
                    if (isScenarioBgmMode && slot !== 'menu') {
                      if (pack.presentation?.scenarioBgm?.[bgmTargetKey]) {
                        delete pack.presentation.scenarioBgm[bgmTargetKey][slot];
                      }
                    } else if (pack.presentation?.bgm) {
                      delete pack.presentation.bgm[slot];
                    }
                    stopPreview();
                    ctx.onCommit(
                      pack,
                      `重置 ${bgmTargetLabel} · ${BGM_SLOT_LABELS[slot]} BGM`,
                      isScenarioBgmMode ? '改回繼承全專案預設' : '恢復內建合成器',
                    );
                    paint();
                  },
                },
                isScenarioBgmMode ? '✕ 改回預設' : '✕ 恢復內建',
              )
            : null,
          audioFileInput,
        ),
      );
    });

    const currentBgmProfile = resolveBgmProfile(pack, bgmScenarioId);
    const hasScenarioMusicOverride =
      isScenarioBgmMode &&
      (Boolean(pack.presentation?.scenarioBgmProfiles?.[bgmTargetKey]) ||
        Object.keys(pack.presentation?.scenarioBgm?.[bgmTargetKey] ?? {}).length > 0);

    const bgmProfileGrid = h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '8px',
          marginBottom: '12px',
        },
      },
      ...BGM_PROFILES.map((prof) => {
        const active = currentBgmProfile === prof.id;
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
            { style: { display: 'flex', gap: '6px', marginTop: '6px' } },
            h(
              'button',
              {
                className: `btn btn-sm${active ? ' btn-primary' : ''}`,
                onClick: () => {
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
                  }
                  stopPreview();
                  playingSlot = 'battle';
                  previewPlayer.setVolume(0.68);
                  previewPlayer.playForContext(pack, 'battle', bgmScenarioId);
                  ctx.onCommit(pack, `切換配樂曲風（${bgmTargetLabel}）`, prof.title);
                  ctx.onToast(`已將「${prof.title}」套用至：${bgmTargetLabel}`);
                  paint();
                },
              },
              active ? '▶ 試聽此曲風' : '套用並試聽',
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

    // ── Section 5: AI Art Prompt Generator (Nano Banana / MOSS / ComfyUI) ──
    const currentPromptText = buildAiArtPrompt({
      era: promptEra,
      style: promptStyle,
      kind: promptKind,
      focusLabel: promptFocus,
    });
    const promptTextarea = h('textarea', {
      className: 'textarea',
      rows: '4',
      readonly: true,
      style: { width: '100%', fontFamily: 'monospace', fontSize: '12px', marginTop: '8px' },
      value: currentPromptText,
    }) as HTMLTextAreaElement;

    const promptCard = h(
      'div',
      { className: 'studio-card', style: { marginTop: '12px' } },
      h('h3', null, '5. ✨ AI 生圖 Prompt 產生器（Nano Banana ／ MS MOSS Turbo ／ ComfyUI 專用）'),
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
        h('strong', null, '📖 使用說明（頭像批量偷吃步）：'),
        h('div', null, '1. 系統已依本專案題材自動帶入時代與畫風，也可手動切換「3×3（切 9 張）」或「4×4（切 16 張）」網格模式，按「📋 一鍵複製 Prompt」。'),
        h('div', null, '2. 貼到 Nano Banana、MS（MOSS-Image 4-step Turbo）或 ComfyUI，出圖比例請選 1:1 正方形（戰場背景圖選 16:9）。'),
        h('div', null, '3. 存檔後點下方「✂ 前往全區頭像庫切圖匯入」，選同一格數即可自動去格線切出 9～16 張風格統一頭像，並一鍵輪替配對給本專案缺頭像的將領！'),
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' } },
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
                paint();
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
          h('label', null, '出圖用途與格數'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                promptKind = (e.target as HTMLSelectElement).value as AiPromptKind;
                paint();
              },
            },
            h('option', { value: 'portrait_3x3', selected: promptKind === 'portrait_3x3' ? true : undefined }, '將領頭像網格 3×3（1:1，切 9 張）'),
            h('option', { value: 'portrait_4x4', selected: promptKind === 'portrait_4x4' ? true : undefined }, '將領頭像網格 4×4（1:1，切 16 張）'),
            h('option', { value: 'portrait_single', selected: promptKind === 'portrait_single' ? true : undefined }, '單一核心名將精繪（1:1，單張）'),
            h('option', { value: 'background_16x9', selected: promptKind === 'background_16x9' ? true : undefined }, '戰場／標題橫幅背景（16:9）'),
          ),
        ),
        h(
          'div',
          { className: 'field' },
          h('label', null, '美術畫風'),
          h(
            'select',
            {
              className: 'select',
              onChange: (e: Event) => {
                promptStyle = (e.target as HTMLSelectElement).value as AiPromptStyleKey;
                paint();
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
          h('label', null, '指定勢力／角色補充（選填）'),
          h('input', {
            className: 'input',
            placeholder: '例如：南明弘光朝廷、大清八旗、史可法',
            value: promptFocus,
            onChange: (e: Event) => {
              promptFocus = (e.target as HTMLInputElement).value;
              paint();
            },
          }),
        ),
      ),
      promptTextarea,
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            onClick: async () => {
              try {
                await navigator.clipboard.writeText(currentPromptText);
                ctx.onToast('📋 已複製生圖 Prompt 到剪貼簿！可直接貼到 Nano Banana / MS / ComfyUI');
              } catch {
                promptTextarea.select();
                ctx.onToast('已全選 Prompt 文字，請按 Ctrl+C 複製');
              }
            },
          },
          '📋 一鍵複製 Prompt',
        ),
        h('a', { className: 'btn btn-sm', href: '#/shared' }, '✂ 前往全區頭像庫切圖匯入'),
      ),
    );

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

    body.append(artCard, bgmCard, sfxCard, specCard, promptCard, frontpageCard);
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
