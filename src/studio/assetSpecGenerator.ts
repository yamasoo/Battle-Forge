import type { DataPack } from '../types';

/**
 * Project Asset Specification Generator & Completeness Scanner
 * (fed back from GIN3 / LOGH3 130-asset drop-in production workflow).
 *
 * Inspects any Battle-Forge `DataPack` (tactical or grand strategy) and
 * produces:
 *   1. A structured completeness checklist (ready vs. missing assets)
 *   2. A downloadable `ASSETS_SPEC.md` file listing exact target paths,
 *      recommended dimensions, and usage notes for artists / AI generation.
 */

export interface AssetSpecRow {
  category: '背景圖' | '音樂 BGM' | '將領頭像' | '單位／艦艇' | '據點／城池';
  assetKey: string;
  suggestedPath: string;
  recommendedSpec: string;
  purpose: string;
  ready: boolean;
}

export interface ProjectAssetChecklist {
  total: number;
  ready: number;
  missing: number;
  rows: AssetSpecRow[];
}

const BGM_SLOT_SPECS: Array<{ slot: string; purpose: string }> = [
  { slot: 'menu', purpose: '標題畫面／主選單背景音樂（循環播放）' },
  { slot: 'deploy', purpose: '大戰略星圖／內政與出兵佈陣配樂' },
  { slot: 'battle', purpose: '一般會戰／遭遇戰進行中配樂' },
  { slot: 'climax', purpose: '要塞攻堅／旗艦決戰高潮配樂' },
  { slot: 'victory', purpose: '戰役或會戰勝利結算曲' },
  { slot: 'defeat', purpose: '戰敗或撤退結算曲' },
];

export function computeProjectAssetChecklist(pack: DataPack): ProjectAssetChecklist {
  const rows: AssetSpecRow[] = [];
  const slug = (pack.strategic?.id || pack.rules.domain || 'project').replace(/[^a-zA-Z0-9_-]/g, '_');
  const assetsMap = pack.assets ?? {};
  const strategicAssets = new Map((pack.strategic?.assets ?? []).map((a) => [a.id, a]));

  // 1. Backgrounds
  const defaultBgId = pack.presentation?.backgrounds?.default;
  rows.push({
    category: '背景圖',
    assetKey: 'bg_default',
    suggestedPath: `public/assets/${slug}/bg/bg_battle.png`,
    recommendedSpec: '1920×1080 PNG/JPG（深色低對比，避免干擾前景單位）',
    purpose: '預設戰場／戰略地圖底圖',
    ready: Boolean(defaultBgId && assetsMap[defaultBgId]),
  });
  if (pack.strategic) {
    const hasStratMap =
      Boolean(pack.strategic.assets?.some((a) => a.kind === 'strategy_map')) ||
      Boolean(defaultBgId && assetsMap[defaultBgId]);
    rows.push({
      category: '背景圖',
      assetKey: 'bg_strategy_map',
      suggestedPath: `public/assets/${slug}/bg/bg_strategy.png`,
      recommendedSpec: '1920×1080 PNG/JPG（星圖／輿圖背景）',
      purpose: `${pack.strategic.title} 大戰略全域底圖`,
      ready: hasStratMap,
    });
  }

  // 2. BGM 6 core slots
  const bgmSlots = pack.presentation?.bgm ?? {};
  for (const s of BGM_SLOT_SPECS) {
    const id = (bgmSlots as Record<string, string | undefined>)[s.slot];
    rows.push({
      category: '音樂 BGM',
      assetKey: `bgm_${s.slot}`,
      suggestedPath: `public/assets/${slug}/audio/bgm_${s.slot}.mp3`,
      recommendedSpec: 'MP3 / OGG（128–192 kbps，立體聲，無爆音淡入淡出）',
      purpose: s.purpose,
      ready: Boolean(id && assetsMap[id]),
    });
  }

  // 3. Strategic Commanders (portraits)
  if (pack.strategic && pack.strategic.commanders.length > 0) {
    for (const cmd of pack.strategic.commanders) {
      const pid = cmd.portraitAssetId;
      const ready = Boolean(pid && (assetsMap[pid] || strategicAssets.has(pid)));
      const factionName =
        pack.strategic.factions.find((f) => f.id === cmd.faction)?.name ?? `勢力${cmd.faction}`;
      rows.push({
        category: '將領頭像',
        assetKey: `portrait_${cmd.id}`,
        suggestedPath: `public/assets/${slug}/portraits/cmd_${String(cmd.id).padStart(3, '0')}.png`,
        recommendedSpec: '256×256 PNG（正方形頭像，建議居中構圖）',
        purpose: `[${factionName}] ${cmd.name}${cmd.flagshipOrTitle ? `（${cmd.flagshipOrTitle}）` : ''}`,
        ready,
      });
    }
  }

  // 4. Unit Templates (sprites)
  for (const [tplId, tpl] of Object.entries(pack.templates)) {
    const tplName = tpl.classLabel || tplId;
    const hasSprite = Boolean(
      assetsMap[`unit_${tplId}`] ||
        pack.strategic?.assets?.some((a) => a.kind === 'unit' && a.id === tplId),
    );
    rows.push({
      category: '單位／艦艇',
      assetKey: `unit_${tplId}`,
      suggestedPath: `public/assets/${slug}/units/${tplId}.png`,
      recommendedSpec: '128×128 透明背景 PNG（俯視或 45° 朝右）',
      purpose: `兵種／艦種「${tplName}」精靈圖（無圖時自動降級為幾何圖標）`,
      ready: hasSprite,
    });
  }

  // 5. Strategic Sites (fortresses & major cities)
  if (pack.strategic && pack.strategic.sites.length > 0) {
    const fortresses = pack.strategic.sites.filter((s) => s.isFortress);
    for (const f of fortresses) {
      rows.push({
        category: '據點／城池',
        assetKey: `site_${f.id}`,
        suggestedPath: `public/assets/${slug}/sites/fortress_${f.id}.png`,
        recommendedSpec: '256×256 透明背景 PNG',
        purpose: `要塞／關隘「${f.name}」專屬圖示`,
        ready: Boolean(assetsMap[`site_${f.id}`] || strategicAssets.has(`site_${f.id}`)),
      });
    }
  }

  const ready = rows.filter((r) => r.ready).length;
  return {
    total: rows.length,
    ready,
    missing: rows.length - ready,
    rows,
  };
}

/** Generate a complete `ASSETS_SPEC.md` document for the given DataPack. */
export function generateProjectAssetsSpecMarkdown(pack: DataPack): string {
  const checklist = computeProjectAssetChecklist(pack);
  const title = pack.strategic?.title || `Battle-Forge (${pack.rules.domain})`;
  const lines: string[] = [
    `# ${title} — 美術與音訊資產規格清單（ASSETS_SPEC）`,
    '',
    `> 自動產生自 Battle-Forge 工坊｜目前進度：**${checklist.ready} / ${checklist.total}**（待補 **${checklist.missing}** 項）`,
    '> 本引擎支援 **Drop-in 覆蓋與自動降級**：缺檔項目會優雅降級為內建幾何圖標、提督文字徽章或 WebAudio 合成配樂，可分批補齊並隨時試玩。',
    '',
    '| 狀態 | 類別 | 資產鍵 | 建議路徑 | 建議規格 | 用途說明 |',
    '| :---: | :--- | :--- | :--- | :--- | :--- |',
  ];

  for (const row of checklist.rows) {
    const status = row.ready ? '✅ 就緒' : '⬜ 待補';
    lines.push(
      `| ${status} | ${row.category} | \`${row.assetKey}\` | \`${row.suggestedPath}\` | ${row.recommendedSpec} | ${row.purpose} |`,
    );
  }

  lines.push('');
  return lines.join('\n');
}
