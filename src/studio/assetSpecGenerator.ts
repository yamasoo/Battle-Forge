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

export type AiPromptEraKey =
  | 'late_ming'
  | 'three_kingdoms'
  | 'logh_empire'
  | 'logh_alliance'
  | 'napoleonic'
  | 'medieval'
  | 'naval_dreadnought'
  | 'scifi_space';

export type AiPromptKind = 'portrait_3x3' | 'portrait_4x4' | 'portrait_single' | 'background_16x9';

export type AiPromptStyleKey = 'koei_oil' | 'ink_oil' | 'retro_anime' | 'scifi_concept';

export const AI_PROMPT_ERA_OPTIONS: Array<{ key: AiPromptEraKey; label: string }> = [
  { key: 'late_ming', label: '明末／南明逐鹿（17 世紀東亞）' },
  { key: 'three_kingdoms', label: '三國群雄（東漢末年）' },
  { key: 'logh_empire', label: '銀河英雄傳說・帝國軍（黑銀軍服）' },
  { key: 'logh_alliance', label: '銀河英雄傳說・同盟軍（藍灰貝雷帽）' },
  { key: 'napoleonic', label: '拿破崙線列陸戰（18–19 世紀歐陸）' },
  { key: 'medieval', label: '中世紀百年戰爭（騎士與長弓）' },
  { key: 'naval_dreadnought', label: '大艦巨砲海戰（20 世紀初海軍）' },
  { key: 'scifi_space', label: '純星海艦隊戰（硬科幻太空軍）' },
];

export const AI_PROMPT_STYLE_OPTIONS: Array<{ key: AiPromptStyleKey; label: string }> = [
  { key: 'koei_oil', label: '古典歷史油畫（光榮三國志風）' },
  { key: 'ink_oil', label: '東方水墨×寫實油畫（明清史詩風）' },
  { key: 'retro_anime', label: '80–90 年代賽璐璐動畫（銀英經典風）' },
  { key: 'scifi_concept', label: '電影級科幻寫實概念美術' },
];

const ERA_SUBJECTS: Record<AiPromptEraKey, { portrait: string; bg: string; lighting: string }> = {
  late_ming: {
    portrait:
      'late Ming / early Qing Dynasty Chinese military commanders, marshals, and strategists (1640s), wearing Ming brigandine armor (bujia), iron phoenix helmets, red-tasseled caps, Manchu Eight Banners fur-trimmed helmets, or Ming mandarin robes',
    bg: '17th-century late Ming China grand strategic battlefield near the Yangtze River and fortified city walls with smoke, banners, and overcast dramatic skies',
    lighting: 'warm lantern rim lighting, dark muted slate background',
  },
  three_kingdoms: {
    portrait:
      'Three Kingdoms era Chinese generals and strategists (208 AD), wearing ornate bronze and iron lamellar armor, silk robes, and scholar caps across diverse ages',
    bg: 'Three Kingdoms era ancient Chinese riverfront battlefield at Red Cliffs with mist, war banners, timber stockades, and dramatic twilight clouds',
    lighting: 'rich warm highlights, dark atmospheric background',
  },
  logh_empire: {
    portrait:
      'aristocratic space empire fleet admirals wearing crisp black high-collar Prussian-inspired naval uniforms with silver braiding, gold epaulets, and white capes, stoic noble European-style faces',
    bg: 'vast deep-space galactic corridor battlefield with distant golden nebula, imperial dreadnought silhouettes, and stark starfield',
    lighting: 'dramatic starship bridge lighting, dark navy background',
  },
  logh_alliance: {
    portrait:
      'democratic space alliance fleet admirals wearing dark slate-blue uniforms with white ascot scarves and dark green or navy military berets, calm tactical expressions',
    bg: 'expansive deep-space starfield and blue-violet cosmic nebula with alliance fleet formations in the distance',
    lighting: 'subtle bridge console rim lighting, dark blue-black background',
  },
  napoleonic: {
    portrait:
      'Napoleonic era European army generals and marshals (1815 Waterloo period), wearing dark blue, crimson, or white double-breasted military coats, gold bullion epaulets, bicorne hats, and shakos',
    bg: '19th-century European rolling hills battlefield at Waterloo with musket smoke drifting over green fields and stormy skies',
    lighting: 'dramatic smoky battlefield rim light, dark umber background',
  },
  medieval: {
    portrait:
      '15th-century medieval European knights, noble lords, and longbow captains (1415 Agincourt era), wearing steel plate gorgets, open-faced bascinet helmets, mail coifs, and heraldic surcoats',
    bg: 'muddy 15th-century medieval European valley battlefield bordered by dense woods under heavy overcast rain clouds',
    lighting: 'overcast stormy lighting, dark stone background',
  },
  naval_dreadnought: {
    portrait:
      'early 20th-century battleship fleet admirals and dreadnought captains (1916-1943), wearing dark navy double-breasted dress uniforms with gold sleeve stripes, peaked naval officer caps, and binoculars straps',
    bg: 'vast stormy North Sea ocean horizon with distant steel dreadnought silhouettes, dark clouds, and rolling waves',
    lighting: 'cool ocean overcast lighting, dark steel-blue background',
  },
  scifi_space: {
    portrait:
      'hard sci-fi deep-space fleet commanders and tactical officers wearing sleek minimalist dark titanium and slate futuristic naval bridge uniforms with subtle glowing rank pips',
    bg: 'deep-space asteroid belt and icy planetary ring battlefield illuminated by a distant star',
    lighting: 'cool cyan and amber cockpit rim lighting, dark starfield background',
  },
};

const STYLE_PROMPTS: Record<AiPromptStyleKey, string> = {
  koei_oil: 'Classic Koei historical strategy game painterly oil portrait style, rich brushwork',
  ink_oil: 'Dramatic oil painting fused with traditional Chinese ink-wash portrait style, textured canvas',
  retro_anime: 'Classic 1980s-1990s Japanese OVA anime cel-shaded style, clean crisp linework',
  scifi_concept: 'Cinematic realistic sci-fi concept art painting style, sharp detail',
};

/** Infer the best default Era + Style preset from the active Battle-Forge DataPack. */
export function inferAiPromptPresetFromPack(pack: DataPack): { era: AiPromptEraKey; style: AiPromptStyleKey } {
  const titleBlob = `${pack.rules.title} ${pack.rules.subtitle ?? ''} ${pack.strategic?.title ?? ''}`.toLowerCase();
  if (/明|南明|清|崇禎|弘光|鄭成功|李自成/.test(titleBlob)) {
    return { era: 'late_ming', style: 'ink_oil' };
  }
  if (/三國|赤壁|魏|蜀|吳/.test(titleBlob)) {
    return { era: 'three_kingdoms', style: 'koei_oil' };
  }
  if (pack.presentation?.skin === 'space-opera' || /銀英|帝國|同盟|羅嚴克拉姆|logh/.test(titleBlob)) {
    return {
      era: /同盟|楊威利|alliance/.test(titleBlob) ? 'logh_alliance' : 'logh_empire',
      style: 'retro_anime',
    };
  }
  if (pack.rules.domain === 'naval') return { era: 'naval_dreadnought', style: 'koei_oil' };
  if (pack.rules.domain === 'space') return { era: 'scifi_space', style: 'scifi_concept' };
  if (/阿金庫爾|百年戰爭|中世紀|agincourt/.test(titleBlob)) return { era: 'medieval', style: 'koei_oil' };
  return { era: 'napoleonic', style: 'koei_oil' };
}

/** Generate a copy-ready Nano Banana / MOSS-Image / ComfyUI prompt tailored to era, style, and grid layout. */
export function buildAiArtPrompt(opts: {
  era: AiPromptEraKey;
  style: AiPromptStyleKey;
  kind: AiPromptKind;
  focusLabel?: string;
}): string {
  const eraInfo = ERA_SUBJECTS[opts.era];
  const styleText = STYLE_PROMPTS[opts.style];
  const focusClause = opts.focusLabel?.trim() ? ` Focus theme / faction: ${opts.focusLabel.trim()}.` : '';

  if (opts.kind === 'background_16x9') {
    return `Wide 16:9 panoramic illustration of ${eraInfo.bg}.${focusClause} ${styleText}, atmospheric depth, clean composition suitable as a strategy game map backdrop or title screen. No text, no UI elements, no logos, no watermarks.`;
  }
  if (opts.kind === 'portrait_single') {
    return `A single centered head-and-shoulders bust portrait of a commander from ${eraInfo.portrait}.${focusClause} ${styleText}, ${eraInfo.lighting}, square 1:1 composition. No text, no names, no numbers, no watermarks.`;
  }
  const grid = opts.kind === 'portrait_4x4' ? '4x4' : '3x3';
  const count = opts.kind === 'portrait_4x4' ? 16 : 9;
  return `A strictly aligned ${grid} square grid of ${count} distinct ${eraInfo.portrait}, centered head-and-shoulders bust portraits.${focusClause} Diverse ages, facial features, expressions, and headgear across every cell. ${styleText}, ${eraInfo.lighting}, thin uniform dark border between equal square cells, 1:1 square aspect ratio. No text, no names, no numbers, no watermarks.`;
}
