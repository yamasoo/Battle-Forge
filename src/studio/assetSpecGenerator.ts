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
  | 'sengoku'
  | 'suikoden_eastern'
  | 'classical_antiquity'
  | 'logh_empire'
  | 'logh_alliance'
  | 'napoleonic'
  | 'medieval'
  | 'fft_medieval'
  | 'fire_emblem'
  | 'langrisser_anime'
  | 'high_fantasy'
  | 'dark_fantasy'
  | 'mecha_srw'
  | 'steampunk_airship'
  | 'naval_dreadnought'
  | 'scifi_space';

export type AiPromptKind = 'portrait_3x3' | 'portrait_4x4' | 'portrait_single' | 'background_16x9';

export type AiPromptStyleKey =
  | 'koei_oil'
  | 'ink_oil'
  | 'gongbi_scroll'
  | 'ukiyoe_woodblock'
  | 'european_baroque'
  | 'retro_anime'
  | 'modern_anime_cg'
  | 'gritty_realism'
  | 'vintage_engraving'
  | 'scifi_concept';

export type AiBrightnessToneKey =
  | 'dark_cinematic'
  | 'balanced_dusk'
  | 'bright_daylight'
  | 'moonlit_night';

export const AI_BRIGHTNESS_TONE_OPTIONS: Array<{
  key: AiBrightnessToneKey;
  label: string;
  lightingText: string;
  mapToneText: string;
  tacticalToneText: string;
  cutinLightingText: string;
  banBright: boolean;
}> = [
  {
    key: 'dark_cinematic',
    label: '🌑 深色暗影（頭像預設・深色 UI 百搭）',
    lightingText: 'low-key warm lantern rim lighting, deep chiaroscuro shadows, rich contrast',
    mapToneText: 'low-key dark aged tone with subtle warm bronze highlights so bright UI markers stand out cleanly',
    tacticalToneText: 'moody dark overcast dusk lighting with clear readable terrain contours and muted low-key earth tones',
    cutinLightingText: 'explosive fiery orange-gold rim lighting cutting through deep obsidian smoke and dark shadow',
    banBright: true,
  },
  {
    key: 'balanced_dusk',
    label: '🌅 均衡黃昏／史詩中調（地圖／戰場推薦）',
    lightingText: 'warm golden-hour directional lighting, balanced midtone clarity, soft atmospheric shadows',
    mapToneText: 'warm medium-toned antique parchment and soft sepia ink relief, clearly legible mountains and rivers without harsh glare',
    tacticalToneText: 'clear late-afternoon overcast sunlight with well-defined earth, grass, and river textures, balanced medium exposure',
    cutinLightingText: 'dramatic golden-hour sunset and fiery battle smoke with strong midtone readability and dynamic highlights',
    banBright: false,
  },
  {
    key: 'bright_daylight',
    label: '☀️ 明亮古卷／晴日白晝（經典光榮地圖感）',
    lightingText: 'crisp natural daylight illumination, clear facial and armor detail, balanced sunlit highlights',
    mapToneText: 'classic warm ivory-tan antique silk cartography in clear daylight, rich readable hand-painted topography and rivers',
    tacticalToneText: 'bright clear daylight tactical terrain with distinct autumn plains, crisp rivers, and natural sunlit earth shadows',
    cutinLightingText: 'vivid daylight battlefield atmosphere with blazing sunlit dust, crisp steel reflections, and dramatic clouds',
    banBright: false,
  },
  {
    key: 'moonlit_night',
    label: '🌙 蒼藍夜戰／火光高反差（夜襲／星海／Cut-in）',
    lightingText: 'cool silver moonlight paired with dramatic warm torchlight rim glow, deep midnight shadows',
    mapToneText: 'deep midnight-indigo nocturnal war map with subtle silver-blue river sheen and faint lantern-lit terrain',
    tacticalToneText: 'cool moonlit nocturnal battlefield with clear silver-blue terrain highlights and subtle distant campfire haze',
    cutinLightingText: 'blazing orange-gold muzzle flashes and flying embers against a deep indigo-black moonlit night sky',
    banBright: true,
  },
];

export function recommendedBrightnessForKind(kind: MossAssetKind, era?: AiPromptEraKey): AiBrightnessToneKey {
  if (kind === 'portrait_4x4' || kind === 'portrait_3x3') return 'dark_cinematic';
  if (kind === 'unit_sprites_3x3' || kind === 'unit_sprites_2x2') return 'bright_daylight';
  if (kind === 'battle_cutin') return 'moonlit_night';
  if (era === 'logh_empire' || era === 'logh_alliance' || era === 'scifi_space') {
    return 'moonlit_night';
  }
  return 'balanced_dusk';
}

function getEraDomainKind(era: AiPromptEraKey): 'space' | 'naval' | 'land' {
  if (era === 'logh_empire' || era === 'logh_alliance' || era === 'scifi_space') return 'space';
  if (era === 'naval_dreadnought') return 'naval';
  return 'land';
}

export function getEraFocusPlaceholder(era: AiPromptEraKey): string {
  switch (era) {
    case 'logh_empire':
      return '例如：伊謝爾倫要塞、帝國軍黑銀旗艦、黃金獅子旗艦隊';
    case 'logh_alliance':
      return '例如：同盟軍第十三艦隊、巴米利恩星域、宇宙要塞防禦戰';
    case 'scifi_space':
      return '例如：小行星帶軌道防線、軌道磁軌砲艦隊、星門星域圖';
    case 'naval_dreadnought':
      return '例如：日德蘭北海霧海、無畏艦主砲齊射、太平洋群島海圖';
    case 'three_kingdoms':
      return '例如：赤壁長江水寨、曹魏虎豹騎、蜀漢五虎將';
    case 'sengoku':
      return '例如：桶狹間奇襲、織田鐵砲隊、甲斐赤備騎兵';
    case 'suikoden_eastern':
      return '例如：梁山聚義廳、水泊蘆葦盪、江湖俠客義軍';
    case 'classical_antiquity':
      return '例如：坎尼會戰、羅馬重裝軍團、迦太基戰象';
    case 'fft_medieval':
      return '例如：獅子戰爭修道院、教會異端審判官、傭兵騎士團';
    case 'fire_emblem':
      return '例如：聖城騎士團、飛馬騎士小隊、古代龍石王國';
    case 'langrisser_anime':
      return '例如：光輝軍團聖劍騎士、帝國魔導師、魔族暗黑騎士';
    case 'high_fantasy':
      return '例如：精靈王國森林防線、矮人符文重步兵、皇家龍騎兵';
    case 'dark_fantasy':
      return '例如：猩紅古堡吸血伯爵、骸骨騎士軍團、黑魔法祭司';
    case 'mecha_srw':
      return '例如：軌道母艦王牌駕駛員、重裝機甲突擊隊、新人類指揮官';
    case 'steampunk_airship':
      return '例如：黃銅空艇艦隊、發條裝甲衛隊、雲海自由都市';
    case 'napoleonic':
      return '例如：滑鐵盧泥濘高地、近衛砲兵齊射、歐陸會戰古地圖';
    case 'medieval':
      return '例如：阿金庫爾雨夜泥地、長弓齊射、百年戰爭古羊皮紙地圖';
    default:
      return '例如：鄭氏水師海將、揚州夜戰雪景、紅衣大砲齊射';
  }
}

export const AI_PROMPT_ERA_OPTIONS: Array<{ key: AiPromptEraKey; label: string }> = [
  { key: 'late_ming', label: '明末／南明逐鹿（17 世紀東亞）' },
  { key: 'three_kingdoms', label: '三國群雄（東漢末年）' },
  { key: 'sengoku', label: '日本戰國（信長之野望風・大名家臣）' },
  { key: 'suikoden_eastern', label: '東方江湖／水滸封神（群俠義軍）' },
  { key: 'classical_antiquity', label: '古典地中海帝國（羅馬／希臘／迦太基）' },
  { key: 'medieval', label: '中世紀百年戰爭（騎士與長弓）' },
  { key: 'fft_medieval', label: '宮廷陰謀戰棋（FFT／皇家騎士團風）' },
  { key: 'fire_emblem', label: '王家騎士團 SRPG（聖火降魔錄風）' },
  { key: 'langrisser_anime', label: '華麗奇幻戰棋（夢幻模擬戰風）' },
  { key: 'high_fantasy', label: '王道高奇幻（劍與魔法・精靈／龍騎）' },
  { key: 'dark_fantasy', label: '暗黑哥德奇幻（亡靈・吸血伯爵）' },
  { key: 'napoleonic', label: '拿破崙線列陸戰（18–19 世紀歐陸）' },
  { key: 'steampunk_airship', label: '蒸氣龐克空戰（黃銅飛空艇・發條艦隊）' },
  { key: 'naval_dreadnought', label: '大艦巨砲海戰（20 世紀初海軍）' },
  { key: 'mecha_srw', label: '超級機器人／機甲戰線（王牌駕駛員）' },
  { key: 'logh_empire', label: '銀河英雄傳說・帝國軍（黑銀軍服）' },
  { key: 'logh_alliance', label: '銀河英雄傳說・同盟軍（藍灰貝雷帽）' },
  { key: 'scifi_space', label: '純星海艦隊戰（硬科幻太空軍）' },
];

export const AI_PROMPT_STYLE_OPTIONS: Array<{ key: AiPromptStyleKey; label: string }> = [
  { key: 'koei_oil', label: '古典歷史油畫（光榮三國志／信長風）' },
  { key: 'ink_oil', label: '東方水墨×寫實油畫（明清史詩厚塗）' },
  { key: 'gongbi_scroll', label: '傳統工筆重彩國畫（古卷軸・礦物金粉）' },
  { key: 'ukiyoe_woodblock', label: '日式浮世繪／戰國木版畫（粗墨線・版畫色塊）' },
  { key: 'european_baroque', label: '歐洲巴洛克軍事油畫（古典戰爭名畫）' },
  { key: 'retro_anime', label: '80–90 年代賽璐璐動畫（銀英經典 OVA 風）' },
  { key: 'modern_anime_cg', label: '現代高精細日系戰棋 CG（厚塗精緻立繪）' },
  { key: 'gritty_realism', label: '寫實電影劇照質感（戰地硝煙攝影風）' },
  { key: 'vintage_engraving', label: '復古銅版畫／手繪羊皮紙兵棋輿圖' },
  { key: 'scifi_concept', label: '電影級硬科幻概念美術（太空艦隊／機甲）' },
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
  sengoku: {
    portrait:
      '16th-century Japanese Sengoku period daimyo, samurai generals, and strategists wearing lacquered o-yoroi and tosei-gusoku armor, horned kabuto helmets, silk haori surcoats, or monk-strategist robes',
    bg: 'misty Japanese Sengoku mountain castle battlefield with fluttering sashimono clan banners, pine forests, and dramatic dusk clouds',
    lighting: 'warm bonfire rim lighting, dark cedar-slate background',
  },
  suikoden_eastern: {
    portrait:
      'classic East Asian wuxia and outlaw-rebellion heroes, marsh-bandit captains, and wandering martial strategists wearing layered hemp and brocade tunics, leather bracers, headscarves, fur-lined cloaks, and Daoist robes',
    bg: 'misty reed marshes, wooden lake fortress, and dramatic ancient Chinese mountain pass under stormy clouds',
    lighting: 'warm lantern rim light against dark ink-mist background',
  },
  classical_antiquity: {
    portrait:
      'classical Mediterranean antiquity generals and statesmen (Roman, Greek, and Carthaginian era) wearing sculpted bronze or iron muscle cuirasses, plumed galeae helmets, purple-and-crimson wool cloaks, and laurel wreaths',
    bg: 'sun-baked Mediterranean coastal valley with stone colonnades, dust clouds, and disciplined shield formations in the distance',
    lighting: 'dramatic bronze-gold twilight rim lighting, dark umber-stone background',
  },
  fft_medieval: {
    portrait:
      'classic late-medieval political-intrigue tactical RPG nobles, mercenary knights, church inquisitors, and court strategists wearing weathered muted-tone plate armor, heavy wool tabards, hoods, and gothic cloaks',
    bg: 'overcast rain-soaked medieval stone abbey courtyard and misty highland fortress with tattered heraldic pennants',
    lighting: 'soft painterly overcast chiaroscuro, muted parchment-charcoal background',
  },
  fire_emblem: {
    portrait:
      'heroic royal-fantasy tactical RPG lords, paladins, pegasus knights, mages, and tacticians wearing clean color-coded steel armor with gold filigree, crisp shoulder pauldrons, flowing capes, and royal circlets',
    bg: 'grand sunlit castle ramparts overlooking green valleys and distant snow-capped peaks with fluttering royal banners',
    lighting: 'crisp heroic rim lighting, deep slate-blue atmospheric background',
  },
  langrisser_anime: {
    portrait:
      'classic 1990s high-fantasy Japanese tactical RPG commanders, holy knights, dark knights, and arcane generals wearing dramatic ornate oversized pauldrons, jewel-trimmed breastplates, flowing capes, and expressive hair silhouettes',
    bg: 'epic fantasy citadel battlefield with towering marble arches, glowing rune skies, and armies clashing below',
    lighting: 'dramatic heroic spotlight rim glow, deep midnight-indigo background',
  },
  high_fantasy: {
    portrait:
      'high-fantasy realm commanders across human knights, elven archers, dwarven warlords, dragon riders, and court wizards wearing ornate enchanted armor, silver-leaf mantles, horned helms, or runic robes',
    bg: 'sprawling fantasy kingdom valley with towering citadel spires, ancient forests, mountain passes, and distant dragon silhouettes',
    lighting: 'rich atmospheric rim lighting, dark emerald-slate background',
  },
  dark_fantasy: {
    portrait:
      'gothic dark-fantasy lords, cursed death knights, vampire counts, necromancers, and plague inquisitors wearing blackened spiked plate armor, tattered crimson velvet cloaks, iron crowns, and glowing relic amulets',
    bg: 'moonlit gothic castle ruins, dead twisted woods, and foggy battlefield lit by eerie pale fires and crimson skies',
    lighting: 'cold moonlight and blood-ember rim glow, deep obsidian background',
  },
  mecha_srw: {
    portrait:
      'classic super-robot and real-robot tactical RPG ace pilots, spaceship captains, and military commanders wearing sleek color-coded flight suits, high-collar bridge uniforms, tactical headsets, and crisp officer jackets',
    bg: 'orbital space colony hangar and starlit battlefront with towering armored mecha silhouettes and thruster glows',
    lighting: 'sharp cockpit neon-blue and amber rim lighting, dark metallic hangar background',
  },
  steampunk_airship: {
    portrait:
      'Victorian steampunk sky-fleet admirals, airship captains, and clockwork engineers wearing brass-buttoned greatcoats, aviator goggles, leather flight harnesses, tricornes, and intricate clockwork monocles',
    bg: 'high-altitude golden cloud sea filled with massive brass-and-wood dirigible airships, billowing steam, and floating harbor spires',
    lighting: 'warm gaslamp brass rim lighting, deep stormy indigo-sky background',
  },
};

const STYLE_PROMPTS: Record<AiPromptStyleKey, string> = {
  koei_oil: 'Classic Koei historical strategy game painterly oil portrait style, rich museum-grade brushwork',
  ink_oil: 'Dramatic classical oil painting fused with traditional Chinese ink-wash (shuimo) brushwork, textured canvas impasto',
  gongbi_scroll: 'Traditional Chinese Gongbi fine-brushwork mineral-pigment scroll painting, delicate ink linework, subtle gold leaf accents',
  ukiyoe_woodblock: 'Traditional Japanese Ukiyo-e Sengoku woodblock print style, bold sumi-ink contours, layered mineral woodblock colors, washi paper grain',
  european_baroque: '19th-century European Baroque and Romantic military history oil painting, Meissonier and Delacroix museum masterpiece brushwork',
  retro_anime: 'Classic 1980s-1990s Japanese OVA anime cel-shaded style, clean hand-drawn linework, subtle film grain',
  modern_anime_cg: 'High-detail modern Japanese tactical RPG key visual CG illustration, crisp painterly cel-blending, sharp ornate armor detail',
  gritty_realism: 'Gritty historical cinema still frame, realistic weathered textures, natural film lens depth, raw authentic battlefield atmosphere',
  vintage_engraving: 'Antique hand-tinted copperplate engraving and classic tabletop wargame parchment illustration, fine cross-hatching and muted sepia ink',
  scifi_concept: 'Cinematic realistic hard sci-fi concept art painting style, sharp metallic detail, atmospheric lighting',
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

export type MossAssetKind =
  | 'portrait_4x4'
  | 'portrait_3x3'
  | 'unit_sprites_3x3'
  | 'unit_sprites_2x2'
  | 'strategic_map'
  | 'tactical_bg'
  | 'battle_cutin'
  | 'terrain_tiles_2x2'
  | 'terrain_tile'
  | 'item_icons_4x4'
  | 'scene_backdrop';

export type DarkBgToneKey = 'dark_slate' | 'obsidian_black' | 'midnight_navy' | 'aged_umber';

export const MOSS_ASSET_KIND_OPTIONS: Array<{
  key: MossAssetKind;
  label: string;
  width: number;
  height: number;
  ratioLabel: string;
  gridSize?: 2 | 3 | 4;
}> = [
  { key: 'portrait_4x4', label: '👤 武將頭像 4×4 網格（16 位不撞臉）', width: 1024, height: 1024, ratioLabel: '1:1', gridSize: 4 },
  { key: 'portrait_3x3', label: '👤 武將頭像 3×3 網格（9 位不撞臉）', width: 1024, height: 1024, ratioLabel: '1:1', gridSize: 3 },
  { key: 'unit_sprites_3x3', label: '🚀 單位／艦艇精靈 3×3（綠幕去背・縮放 128px）', width: 1024, height: 1024, ratioLabel: '1:1', gridSize: 3 },
  { key: 'unit_sprites_2x2', label: '🚀 單位／艦艇精靈 2×2（旗艦／要塞・綠幕去背）', width: 1024, height: 1024, ratioLabel: '1:1', gridSize: 2 },
  { key: 'strategic_map', label: '🗺 大戰略全域輿圖底圖（無字）', width: 1344, height: 768, ratioLabel: '16:9' },
  { key: 'tactical_bg', label: '⚔ 即時會戰戰場底圖（高空俯視）', width: 1344, height: 768, ratioLabel: '16:9' },
  { key: 'battle_cutin', label: '🔥 會戰演出 Cut-in 橫幅（電影寬景）', width: 1536, height: 640, ratioLabel: '21:9' },
  { key: 'terrain_tiles_2x2', label: '🧱 地形磚 2×2 網格（4 塊切出 256px）', width: 1024, height: 1024, ratioLabel: '1:1', gridSize: 2 },
  { key: 'terrain_tile', label: '🧱 單塊地形磚特寫（無字・可裁六角）', width: 512, height: 512, ratioLabel: '1:1' },
  { key: 'item_icons_4x4', label: '🎒 道具／裝備／計策圖示 4×4（16 枚切出 128px）', width: 1024, height: 1024, ratioLabel: '1:1', gridSize: 4 },
  { key: 'scene_backdrop', label: '🖼 純場景背景圖（無人物・無對話框）', width: 1344, height: 768, ratioLabel: '16:9' },
];

export const AI_DARK_BG_OPTIONS: Array<{ key: DarkBgToneKey; label: string; promptText: string }> = [
  {
    key: 'dark_slate',
    label: '🌑 深石板灰（預設・最百搭）',
    promptText: 'dark muted slate-grey background with subtle aged ink patina',
  },
  {
    key: 'obsidian_black',
    label: '⬛ 深炭黑（強光影反差）',
    promptText: 'deep obsidian-black and dark charcoal smoked background with subtle vignette',
  },
  {
    key: 'midnight_navy',
    label: '🌌 深夜海軍藍（銀英／海戰／科幻）',
    promptText: 'deep midnight navy-blue dark shadow background with faint ambient steel haze',
  },
  {
    key: 'aged_umber',
    label: '🪵 深古銅暗褐（三國／明末古畫）',
    promptText: 'dark aged umber and smoked dark sepia parchment background with subtle warm vignette',
  },
];

const ERA_DETAIL_META: Record<
  AiPromptEraKey,
  {
    eraLabel: string;
    mapTerrain: string;
    tacticalTerrain: string;
    cutinFocal: string;
    cutinSupport: string;
    attireWarrior: string[];
    attireScholar: string[];
    attireMarshal: string[];
  }
> = {
  late_ming: {
    eraLabel: '1640s late Ming / early Qing Dynasty China (明末 崇禎至弘光年間)',
    mapTerrain: 'softly rendered mountain ranges in muted ink silhouettes, winding Yangtze and Yellow River channels in dark slate-teal, eastern Bohai and China Sea coastline',
    tacticalTerrain: 'wide dark wet mud and withered autumn grass battleground framed at edges by sparse dark pines, low earthen embankments, distant weathered stone city rampart, and narrow dark river bend',
    cutinFocal: 'a panoramic row of heavy late Ming cast-iron red-barbarian cannons (Hongyi dapao) unleashing a thunderous synchronized salvo of fire and dense gunpowder smoke',
    cutinSupport: 'silhouetted Ming artillerymen in conical iron helmets and dark studded brigandine bracing in the ember glow, fluttering torn crimson war banner in dark wind',
    attireWarrior: [
      'iron conical helmet with tall red horsehair tassel, dark studded brigandine armor (bujia) with brass rivets, red fabric trim',
      'ornate iron phoenix-crest helmet (fengchi kui) with brass wings, heavy mountain-scale armor (shanwen jia), lion-head pauldron',
      'broad-brimmed Ming iron helmet with red tassel and chin strap, dark studded brigandine armor with leather neck guard',
      'riveted iron helmet with ear flaps, heavy dark lamellar armor, deep green silk collar wrap',
      'dented iron siege helmet with brass rivets, weathered dark iron brigandine with tarnished studs, wool neck scarf',
      'winged iron helmet with crimson crest, layered lamellar and quilted brigandine armor, circular brass breastplate',
    ],
    attireScholar: [
      'black gauze official cap (futou) with horizontal wings, deep crimson mandarin silk robe with embroidered rank badge, white inner collar',
      'Ming black official hat (futou), deep indigo-purple silk robe with golden embroidered crane patch, layered silk collar',
      'Ming scholar cap, dark violet embroidered silk robe worn over subtle inner brigandine collar, brass belt clasp visible',
      'dark bronze scholar official cap, deep teal-black silk robe with muted gold rank square, solemn wartime sash',
    ],
    attireMarshal: [
      'tall gilded ceremonial iron helmet with crimson plume, gold-lacquered mountain-scale armor, dark brocade shoulder guards',
      'elaborate iron marshal helmet with gold spire and red tassel, antique mountain-scale armor with bronze dragon medallions',
      'ornate dark steel commander helmet with fur-trimmed ear guards, heavy gilded brigandine armor and dark crimson cloak',
    ],
  },
  three_kingdoms: {
    eraLabel: '208 AD Three Kingdoms era China (東漢末年・三國群雄)',
    mapTerrain: 'muted ink-wash Central Plains and Bashu mountain ridges, winding Yellow River and Yangtze River corridors in dark slate-blue, subtle ancient province terrain contours',
    tacticalTerrain: 'wide dark packed-earth and mist-shrouded riverbank plain framed by distant timber stockades, dark reeds, and low rocky hills',
    cutinFocal: 'a ferocious charge of armored Three Kingdoms heavy cavalry and war-chariots breaking through torchlit battle smoke with flashing halberds and glaives',
    cutinSupport: 'silhouetted ancient Chinese generals in ornate bronze lamellar armor under fluttering tattered silk war banners in flying embers',
    attireWarrior: [
      'crested iron warrior helmet with crimson plume, heavy bronze-and-iron lamellar armor, dark red cloak',
      'ornate tiger-crest iron helmet, layered dark steel scale armor, leather-bound shoulder plates',
      'open-faced iron cavalry helmet with cheek guards, weathered iron lamellar chestplate, dark fur trim',
      'silk headband with iron brow-guard, dark heavy lamellar armor with bronze rivets, fierce battle-worn mantle',
    ],
    attireScholar: [
      'traditional Han silk scholar headdress (jin), dark charcoal-blue flowing strategist robes with subtle brocade trim',
      'dignified black official cap, deep crimson and dark bronze layered silk strategist robe, crisp inner collar',
      'dark taoist-scholar crown, muted slate-green embroidered silk robes, refined advisor attire',
    ],
    attireMarshal: [
      'gilded dragon-crest ceremonial helmet, ornate gold-and-iron lamellar grand marshal armor, deep crimson cape',
      'elaborate phoenix-wing bronze helmet, imperial-grade gilded scale armor with beast shoulder pauldrons',
    ],
  },
  logh_empire: {
    eraLabel: 'Galactic Empire Space Opera Fleet Era (銀河帝國軍・宇宙艦隊紀元)',
    mapTerrain: 'deep-space galactic star chart with dark obsidian void, faint golden stellar corridors, muted nebula clouds, subtle navigation grid lines',
    tacticalTerrain: 'vast pitch-dark deep-space void with distant faint starfields, muted golden cosmic dust wisps along the periphery, uncluttered central space for fleet formations',
    cutinFocal: 'a massive formation of sleek silver-white imperial dreadnought battleships firing synchronized emerald-and-gold beam cannon salvos across dark space',
    cutinSupport: 'glowing plasma trails, distant shield flares, dark starfield and nebula dust in dramatic widescreen perspective',
    attireWarrior: [
      'crisp jet-black high-collar imperial naval uniform with silver braiding and sharp metal rank tabs',
      'black imperial fleet commander uniform with silver aiguillettes, polished dark steel collar insignia',
      'stern black imperial vanguard officer uniform with silver shoulder epaulets and dark cloak clasp',
    ],
    attireScholar: [
      'refined black imperial staff-officer uniform with silver trim, high stiff collar, neat monocle or tactical visor',
      'aristocratic black naval strategist uniform with silver-white lapel piping and crisp white cravat',
    ],
    attireMarshal: [
      'ornate black imperial fleet admiral uniform with heavy gold bullion epaulets, white shoulder cape, and imperial star medallion',
      'grand marshal black ceremonial naval tunic with gold chest braiding, high collar, and flowing white cape',
    ],
  },
  logh_alliance: {
    eraLabel: 'Free Planets Alliance Space Opera Fleet Era (自由行星同盟軍・宇宙艦隊紀元)',
    mapTerrain: 'deep-space tactical star chart with dark midnight-blue void, faint cyan-violet nebula bands, subtle astronomical grid coordinates',
    tacticalTerrain: 'expansive pitch-dark starfield void with faint indigo-blue nebula clouds along the outer margins, clean dark center for fleet maneuvers',
    cutinFocal: 'rows of rugged angular dark-slate alliance starships unleashing dense synchronized blue-white neutron beam volleys through dark space',
    cutinSupport: 'intense muzzle flashes illuminating armored ship hulls, glowing engine plumes, and distant cosmic dust clouds',
    attireWarrior: [
      'dark slate-blue alliance naval jacket with white ascot scarf and dark green military beret',
      'weathered navy-blue alliance fleet commander uniform with white scarf and silver collar rank bars',
      'practical dark blue-grey alliance tactical jacket with shoulder strap and navy beret',
    ],
    attireScholar: [
      'slightly relaxed dark slate-blue alliance admiral uniform with white ascot scarf and tilted black beret',
      'neat dark blue alliance staff strategist tunic with crisp white scarf and subtle rank pins',
    ],
    attireMarshal: [
      'distinguished dark navy alliance fleet admiral uniform with gold-trimmed shoulder tabs, white scarf, and command beret',
      'veteran alliance grand commander jacket with silver-gold rank insignia and dark blue capelet',
    ],
  },
  napoleonic: {
    eraLabel: '1815 Napoleonic Wars Europe (拿破崙線列陸戰紀元)',
    mapTerrain: 'antique dark European military campaign map with muted sepia-charcoal topography, faint river valleys, low-contrast hachured hills',
    tacticalTerrain: 'high-angle dark overcast European rolling hills, wet mud roads, muted dark olive fields, sparse hedgerows along edges, clean open central battlefield',
    cutinFocal: 'a battery of 19th-century bronze Napoleonic field cannons roaring with orange-gold muzzle flashes through thick dark black-powder smoke',
    cutinSupport: 'silhouetted artillerymen in shakos and dark greatcoats, tattered tricolor-inspired dark crimson regimental banner in stormy dusk',
    attireWarrior: [
      'dark navy double-breasted military coat with gold epaulets, tall leather shako with brass plate',
      'dark crimson hussar pelisse with gold frogging and fur-trimmed collar, battle-worn officer sash',
      'steel cuirassier breastplate over dark blue tunic, crested horsehair helmet',
    ],
    attireScholar: [
      'dark blue staff officer coat with gold collar embroidery, black bicorne hat tucked or worn straight',
      'sober dark grey-blue military engineer tunic with brass buttons and crisp white cravat',
    ],
    attireMarshal: [
      'ornate dark navy marshal coat heavily embroidered with gold oak-leaf braiding, grand gold bullion epaulets, black bicorne hat',
      'ceremonial dark coat with crimson sash, silver star medal, and gilded collar trim',
    ],
  },
  medieval: {
    eraLabel: '15th-Century Medieval European Warfare (中世紀百年戰爭)',
    mapTerrain: 'dark weathered medieval vellum campaign map with muted charcoal-umber hills, dark slate rivers, faint castle silhouettes without text',
    tacticalTerrain: 'high-angle dark rain-soaked muddy valley floor bordered by dense dark oak woods and low stone walls at the margins, open center for melee blocks',
    cutinFocal: 'a thunderous volley of flaming arrows and charging steel-clad medieval knights crashing through dark storm mist and torchlight',
    cutinSupport: 'silhouetted men-at-arms in bascinet helmets and dark heraldic surcoats, tattered pennants whipping in heavy rain',
    attireWarrior: [
      'open-faced steel bascinet helmet with chainmail aventail, dark burnished steel plate gorget and weathered surcoat',
      'steel sallet helmet with raised visor, heavy dark iron plate pauldrons, crimson heraldic tabard',
      'mail coif and battered iron kettle hat, dark padded gambeson and leather brigandine',
    ],
    attireScholar: [
      'dark velvet noble chaperon hood, fur-trimmed charcoal wool cloak with silver brooch over mail collar',
      'austere dark robe and leather-bound tactician mantle, iron signet clasp',
    ],
    attireMarshal: [
      'ornate gilded crown-banded steel helmet, fluted dark steel knightly plate armor, deep crimson mantle',
      'noble lord in engraved steel gorget and dark heraldic brocade surcoat with gold trim',
    ],
  },
  naval_dreadnought: {
    eraLabel: 'Early 20th-Century Dreadnought Naval Warfare (大艦巨砲海戰紀元)',
    mapTerrain: 'dark antique naval hydrographic sea chart with deep midnight-slate ocean depths, faint coastline contours, subtle compass rhumb lines',
    tacticalTerrain: 'high-angle top-down dark stormy ocean surface with deep navy-charcoal swells, subtle whitecap foam, overcast gloom, clean uncluttered sea surface',
    cutinFocal: 'a line of massive steel dreadnought battleships unleashing a blinding orange-gold main-turret broadside across pitch-dark stormy seas',
    cutinSupport: 'towering water plumes, dense dark funnel smoke, rain-lashed steel decks lit by explosive cannon flash',
    attireWarrior: [
      'dark navy double-breasted battleship captain coat with gold sleeve stripes and peaked naval cap',
      'heavy dark wool naval bridge greatcoat with raised collar, binoculars strap, weathered peaked officer cap',
      'dark slate-navy destroyer commander tunic with brass buttons and crisp white collared shirt',
    ],
    attireScholar: [
      'neat dark navy naval intelligence & fleet staff uniform, gold braid cuffs, round spectacles',
      'crisp dark blue naval tactical officer uniform with subtle silver-gold rank insignia',
    ],
    attireMarshal: [
      'grand admiral dark navy dress uniform with heavy gold bullion epaulets, gold-embroidered peaked cap visor, ribbon bars',
      'senior fleet commander in dark storm greatcoat over gilded admiral epaulets and white scarf',
    ],
  },
  scifi_space: {
    eraLabel: 'Hard Sci-Fi Deep-Space Fleet Warfare (硬科幻星海艦隊戰)',
    mapTerrain: 'dark tactical orbital star-sector chart in deep obsidian and muted cyan-slate contours, faint gravity-well rings, zero text',
    tacticalTerrain: 'pitch-dark deep-space tactical expanse with faint distant asteroid dust and icy planetary ring sheen along the corners, clean central void',
    cutinFocal: 'a wedge of angular dark-titanium railgun cruisers firing blinding cyan-and-amber hypervelocity kinetic salvos through dark orbital debris',
    cutinSupport: 'glowing thruster arcs, tactical shield ripples, deep-space starfield in high-contrast cinematic darkness',
    attireWarrior: [
      'matte dark titanium tactical bridge uniform with subtle amber rank pips and armored collar',
      'charcoal-slate deep-space vanguard jumpsuit with reinforced shoulder harness and cybernetic earpiece',
      'dark graphite armored fleet officer jacket with muted cyan status trim',
    ],
    attireScholar: [
      'sleek minimalist dark navy-grey fleet strategist uniform with high collar and translucent tactical eyepiece',
      'dark obsidian orbital intelligence officer tunic with clean geometric seam lines',
    ],
    attireMarshal: [
      'commanding matte-black fleet admiral coat with subtle brushed-gold shoulder plates and high armored collar',
      'senior star-sector marshal uniform in deep charcoal and dark silver trim with glowing rank insignia',
    ],
  },
  sengoku: {
    eraLabel: '16th-century Japanese Sengoku period (日本戰國・大名與家臣團)',
    mapTerrain: 'sumi-ink Japanese archipelago mountain ridges, terraced castle valleys, dark indigo inland sea coastline, subtle antique hand-drawn provincial borders, zero text',
    tacticalTerrain: 'misty dark bamboo and cedar-framed mountain pass with packed-earth road, shallow rocky stream, and low wooden palisades',
    cutinFocal: 'a synchronized volley of Sengoku arquebus matchlocks erupting in orange muzzle flashes and drifting smoke as crimson armored samurai cavalry charge behind',
    cutinSupport: 'silhouetted samurai warriors with horned kabuto helmets and fluttering sashimono clan banners under dark storm clouds',
    attireWarrior: [
      'black-lacquered kabuto helmet with golden crescent maedate crest, crimson-laced tosei-gusoku armor, dark haori vest',
      'antler-crested samurai helmet, heavy iron-and-lacquer o-yoroi armor, dark indigo shoulder plates',
      'weathered iron jingasa war hat with clan mon emblem, dark laced lamellar cuirass, practical neck guard',
      'tall demonic-horn kabuto helmet, battle-worn obsidian armor with crimson cords and fur shoulder trim',
    ],
    attireScholar: [
      'clean shaved-brow monk-strategist attire, deep charcoal-and-gold kesa silk robes over dark kimono',
      'dignified Sengoku court advisor wearing dark green silk hitatare robe and tall black eboshi cap',
      'composed clan diplomat in muted indigo crested kamishimo jacket with crisp white inner collar',
    ],
    attireMarshal: [
      'ornate gilded sun-crest kabuto helmet, gold-and-crimson lacquered daimyo armor, flowing dark brocade jinbaori surcoat',
      'iconic gilded horned grand-daimyo helmet, heavy imperial-grade lacquered gusoku armor and crimson silk cloak',
    ],
  },
  suikoden_eastern: {
    eraLabel: 'Classic East Asian wuxia & outlaw rebellion (東方江湖／水滸封神)',
    mapTerrain: 'traditional ink-wash lakes, sprawling reed marshes, misty mountain strongholds, and winding ancient river routes in muted sepia-teal tones, zero text',
    tacticalTerrain: 'dark damp reed marshbank framed by weathered timber dock pilings, misty crags, and bamboo thickets',
    cutinFocal: 'a fierce band of outlaw martial heroes leaping from torchlit reed boats with gleaming broadswords, iron staffs, and roaring embers',
    cutinSupport: 'billowing ragged rebellion banners, splashing dark water, misty lantern glow along the riverbank',
    attireWarrior: [
      'red silk headband, layered dark indigo hemp warrior tunic with studded leather chestguard and heavy bracers',
      'fur-lined wolf-pelt shoulder cloak over weathered brigandine vest, iron-buckled belt, rugged scarf',
      'classic martial-arts hero robe in deep crimson and charcoal with braided sash and forearm steel guards',
      'broad bamboo rain hat pushed back, dark charcoal hooded cloak over padded leather skirmisher armor',
    ],
    attireScholar: [
      'traditional Daoist feather-fan strategist in dark slate-blue flowing robe with cloud-pattern sash and jade hairpiece',
      'wise tavern-scholar advisor in muted plum linen robe with embroidered collar and calm bearing',
      'composed rebel tactician wearing deep teal scholar robe and simple black cloth cap',
    ],
    attireMarshal: [
      'noble outlaw chief wearing ornate embroidered crimson-and-gold silk coat over concealed scale armor, fur-trimmed mantle',
      'charismatic marshland leader in gilded dark-bronze breastplate, sweeping emerald cloak, and silk headband',
    ],
  },
  classical_antiquity: {
    eraLabel: 'Classical Mediterranean Antiquity (古典地中海帝國・羅馬／希臘／迦太基)',
    mapTerrain: 'antique sepia-parchment Mediterranean coastline, Alpine and Apennine mountain reliefs, deep cobalt-slate sea lanes, subtle ancient road contours, zero text',
    tacticalTerrain: 'wide dusty Mediterranean olive-grove valley bordered by low dry-stone walls, cypress silhouettes, and ancient marble ruins',
    cutinFocal: 'a disciplined Roman heavy-infantry shield wall locking curved scutum shields behind gleaming pila javelins as bronze-armored cavalry wheel through swirling golden dust',
    cutinSupport: 'silhouetted legion eagles, fluttering purple-and-crimson vexillum standards, fiery sunset horizon',
    attireWarrior: [
      'crested bronze Corinthian or Attic helmet, sculpted bronze muscle cuirass, crimson wool cloak clasp',
      'iron Roman galea helmet with transverse horsehair crest, polished lorica segmentata plate armor, dark red tunic',
      'weathered bronze cheek-guard helmet, riveted scale armor, dark leather pteruges shoulder strips',
      'silver-inlaid cavalry helmet, dark steel cuirass with lion-head embossed pauldrons, deep blue mantle',
    ],
    attireScholar: [
      'dignified classical senator and strategist wearing crisp ivory-and-purple bordered toga over dark tunic, laurel band',
      'elderly Greek tactician in deep indigo himation cloak, neat beard, refined bronze brooch',
      'sharp Carthaginian diplomat in rich plum-and-gold embroidered robe with dark silk scarf',
    ],
    attireMarshal: [
      'golden laurel wreath and gilded eagle-crest helmet, ornate gold-relief imperial cuirass, rich Tyrian purple commander cloak',
      'commanding silver-and-gold sculpted breastplate, dark crimson paludamentum cape with jeweled fibula clasp',
    ],
  },
  fft_medieval: {
    eraLabel: 'Late-medieval political-intrigue tactical RPG (宮廷陰謀戰棋・FFT／皇家騎士團風)',
    mapTerrain: 'muted weathered antique tapestry map of highlands, stone abbeys, winding rivers, and fortified border duchies in sepia-ochre ink, zero text',
    tacticalTerrain: 'rain-slicked dark cobblestone abbey terrace bordered by mossy castle battlements, autumn grass, and distant misty spires',
    cutinFocal: 'two rival armored noble knights clashing long-blades amidst driving rain, flying sparks, and fluttering tattered house banners in somber cathedral light',
    cutinSupport: 'stone gargoyle silhouettes, heavy overcast storm sky, muted charcoal-and-gold heraldic accents',
    attireWarrior: [
      'weathered muted-steel fluted plate armor with high gorget, heavy wool surcoat in faded navy and cream, leather straps',
      'darkened mercenary brigandine over chainmail coif, worn olive hooded cloak, scarred iron pauldrons',
      'ornate noble temple-knight plate in tarnished silver and burgundy tabard, crisp heraldic lion clasp',
      'practical dark iron kettle-helm, heavy quilted gambeson with riveted shoulder plates, ragged scarf',
    ],
    attireScholar: [
      'austere medieval church inquisitor in heavy charcoal-and-gold trimmed cassock, high collar, bronze rosary medallion',
      'weary royal court chancellor wearing dark burgundy velvet houppelande, fur collar, and quill-stained gloves',
      'hooded tactical scholar-mage in muted slate-blue layered cloak with subtle brass rune clasps',
    ],
    attireMarshal: [
      'noble duke-commander in dark gilded gothic plate armor, heavy crimson velvet mantle lined with ermine, stern crest',
      'veteran lion-order general in polished charcoal-steel full plate, gold-trimmed surcoat, draped weathered cape',
    ],
  },
  fire_emblem: {
    eraLabel: 'Heroic royal-fantasy tactical RPG (王家騎士團 SRPG・聖火降魔錄風)',
    mapTerrain: 'classic richly painted fantasy continent parchment map with emerald valleys, sapphire seas, mountain passes, and tiny castle silhouettes, zero text',
    tacticalTerrain: 'clear storybook-painted green valley battlefield bordered by stone castle bridges, wildflowers, and sunlit forest edges',
    cutinFocal: 'a heroic royal lord knight lunging forward with a gleaming sacred blade alongside soaring pegasus knights silhouetted against blazing sunset clouds',
    cutinSupport: 'fluttering cerulean-and-gold royal banners, crisp arcane sparkles, sweeping epic fantasy horizon',
    attireWarrior: [
      'polished silver-and-cobalt knight plate armor with gold filigree trim, crisp royal cape, open visor or circlet',
      'sky-knight steel breastplate with feathered white shoulder guards, teal scarf, agile leather bracers',
      'crimson-and-steel cavalier armor with sculpted pauldrons, sturdy leather riding cloak, brass buckle',
      'forest-green ranger tunic with asymmetric steel shoulder plate, braided leather baldric, bow quiver strap',
    ],
    attireScholar: [
      'elegant royal tactician in deep sapphire hooded coat with gold geometric embroidery and crisp white collar',
      'refined sage robes in ivory and indigo with ornate silver trim, jewel brooch, and warm scholarly bearing',
      'dark violet royal mage tunic with high collar, brass rune clasp, and flowing shoulder mantle',
    ],
    attireMarshal: [
      'noble crowned lord wearing royal cobalt-and-gold ceremonial plate armor, sweeping crimson-lined cape, sacred crest',
      'legendary paladin general in gleaming white-and-gold etched plate, ornate lion pauldrons, majestic royal mantle',
    ],
  },
  langrisser_anime: {
    eraLabel: 'Classic 1990s ornate high-fantasy tactical RPG (華麗奇幻戰棋・夢幻模擬戰風)',
    mapTerrain: 'dramatic classic fantasy continent map in rich indigo, parchment gold, and deep emerald ridges with glowing citadel landmarks, zero text',
    tacticalTerrain: 'grand ruined marble courtyard flanked by crumbling classical columns, lush dark vines, and misty cliff horizons',
    cutinFocal: 'a gleaming holy sword unleashing a radiant golden slash against dark armored imperial knights under roaring lightning clouds',
    cutinSupport: 'dramatic oversized ornate pauldrons, sweeping crimson capes, arcane rune circles shimmering in the mist',
    attireWarrior: [
      'dramatic oversized silver-and-gold winged pauldrons, sculpted royal-blue breastplate, sweeping white cape',
      'sharp crimson-and-black imperial knight armor with spiked golden trim, high collar, dramatic mantle',
      'ornate dark-emerald dragon-knight cuirass with curved horn motifs, jeweled chest emblem, layered cape',
      'gleaming ivory paladin plate with prominent shoulder wings, sapphire sash, bold heroic silhouette',
    ],
    attireScholar: [
      'aristocratic high-mage robe in deep purple and gleaming gold piping, dramatic standing collar, gem-encrusted clasp',
      'classic fantasy royal strategist wearing emerald velvet cloak over white tunic, golden headband circlet',
    ],
    attireMarshal: [
      'legendary radiant-general armor with massive gilded sculpted pauldrons, jeweled royal crown, billowing crimson cape',
      'commanding dark-empire supreme general plate in obsidian and antique gold, sweeping lined mantle, menacing elegance',
    ],
  },
  high_fantasy: {
    eraLabel: 'High-Fantasy sword & sorcery warfare (王道高奇幻・劍與魔法・精靈／龍騎)',
    mapTerrain: 'richly illustrated high-fantasy realm atlas showing snowy northern peaks, ancient elven forests, dwarven citadels, and deep coastal bays, zero text',
    tacticalTerrain: 'sprawling misty highland battlefield framed by ancient mossy boulders, tall elven pines, and distant castle towers',
    cutinFocal: 'armored human knights, agile elven archers, and a sweeping armored dragon rider charging together amidst crackling blue-gold spellfire',
    cutinSupport: 'glowing enchanted rune banners, drifting arcane embers, dramatic towering mountain spires',
    attireWarrior: [
      'enchanted steel plate armor etched with glowing pale-blue runes, deep emerald fur-trimmed cloak, ornate belt',
      'graceful elven silver-leaf scale armor, forest-green layered mantle, delicate pointed ear silhouette, golden brooch',
      'heavy dwarven bronze-and-iron forged plate with geometric knotwork engravings, thick braided beard, wolf pelt',
      'dragon-scale dark crimson cuirass, horned steel pauldrons, weathered leather flight harness and scarred collar',
    ],
    attireScholar: [
      'archmage robes in midnight navy and silver star embroidery, high ornate collar, glowing sapphire crystal amulet',
      'wise elven lorekeeper wearing ivory-and-emerald woven silk mantle with golden branch circlet',
    ],
    attireMarshal: [
      'sovereign-grade gilded mithril plate armor, flowing royal velvet mantle, radiant sun-and-sword medallion',
      'ancient realm warlord in ornate bronze-gold dragon-crested armor, heavy fur-lined imperial cloak',
    ],
  },
  dark_fantasy: {
    eraLabel: 'Gothic dark-fantasy undead & cursed legions (暗黑哥德奇幻・亡靈・吸血伯爵)',
    mapTerrain: 'ominous charcoal-and-crimson parchment cartography of blighted moors, ruined gothic cathedrals, ash-covered peaks, and dead rivers, zero text',
    tacticalTerrain: 'fog-choked moonlit graveyard battlefield framed by twisted dead oaks, broken iron fences, and ancient mossy crypts',
    cutinFocal: 'a towering obsidian death-knight on a shadowy steed raising a cursed rune blade through rolling crimson mist and eerie pale green soulfire',
    cutinSupport: 'gothic cathedral silhouettes, fluttering tattered velvet banners, blood-moon glare through dark storm clouds',
    attireWarrior: [
      'blackened spiked gothic plate armor with etched skull motifs, tattered dark crimson cloak, tarnished iron collar',
      'weathered bone-inlaid death-knight armor, glowing pale cyan eye-shadow rim, ragged charcoal hood',
      'crimson-lacquered vampire-order breastplate, high baroque steel gorget, dark velvet shoulder mantle',
      'dark leather plague-inquisitor coat with riveted iron chestplate, wide-brimmed dark hat, brass lantern clasp',
    ],
    attireScholar: [
      'gaunt necromancer in tattered obsidian hooded robes, silver skeletal brooch, subtle pale-green arcane glow',
      'aristocratic vampire count wearing high-collared black-and-crimson brocade coat, silver cravat, pale noble features',
    ],
    attireMarshal: [
      'dread-lord supreme obsidian full plate crowned with jagged black iron spires, sweeping blood-red velvet cape',
      'ancient lich-king or vampire sovereign regalia in dark antique gold, heavy layered gothic mantle, glowing relic seal',
    ],
  },
  mecha_srw: {
    eraLabel: 'Classic Super-Robot & Real-Robot Tactical Mecha (超級機器人／機甲戰線)',
    mapTerrain: 'crisp dark-mode orbital and planetary tactical holo-map with glowing cyan contour lines, space colony vectors, and theater grids, zero text',
    tacticalTerrain: 'dark metallic orbital colony deck and scorched lunar crater horizon with caution stripes and distant hangar silhouettes',
    cutinFocal: 'a dynamic widescreen lineup of sleek armored humanoid mecha bursting from a catapult launch rail with blazing amber thrusters and beam sabers',
    cutinSupport: 'high-speed motion streaks, glowing targeting HUD arcs, sparks and dark space backdrop',
    attireWarrior: [
      'sleek white-and-navy ace pilot flight suit with reinforced chest harness, glowing collar telemetry strip, tactical headset',
      'crimson custom-squadron pilot jacket with sharp high collar, metallic shoulder emblem, crisp racing stripes',
      'tactical special-forces pilot suit in charcoal and amber with communication mic and armored collar ring',
    ],
    attireScholar: [
      'crisp naval-style spaceship captain uniform in dark navy and gold braid, high stiff collar, calm command posture',
      'technical chief-engineer jacket in slate-grey and orange trim, sleek tactical glasses, headset slung on neck',
    ],
    attireMarshal: [
      'supreme space-fleet commander dress coat in pure white and gold epaulets over dark crimson sash, authoritative poise',
      'veteran ace-squadron admiral uniform in matte black and polished silver trim, flowing shoulder cape',
    ],
  },
  steampunk_airship: {
    eraLabel: 'Victorian Steampunk Sky-Fleet Warfare (蒸氣龐克空戰・黃銅飛空艇)',
    mapTerrain: 'ornate Victorian antique sepia atlas with wind-rose compass lines, floating cloud-island contours, and brass latitude arcs, zero text',
    tacticalTerrain: 'high-altitude twilight cloud sea framed by riveted brass airship decks, wooden rigging railings, and drifting golden steam plumes',
    cutinFocal: 'a majestic broadside duel between massive brass-clad dirigible dreadnought airships firing glowing amber flak cannons amidst sunlit thunderclouds',
    cutinSupport: 'spinning copper propellers, billowing white steam trails, silhouetted sky-pirates and navy officers on open decks',
    attireWarrior: [
      'brass-buttoned dark navy sky-navy greatcoat, leather aviation harness, pushed-up brass aviator goggles, woolen scarf',
      'weathered brown leather sky-privateer jacket with riveted copper shoulder guard, feathered tricorne hat',
      'clockwork-armored deck officer vest over crisp linen shirt, glowing amber boiler gauge clasp, utility straps',
    ],
    attireScholar: [
      'eccentric royal airship engineer in tweed waistcoat, multi-lens brass clockwork monocle, velvet high-collar coat',
      'dignified guild cartographer wearing deep burgundy Victorian tailcoat, silk cravat, brass pocket-compass chain',
    ],
    attireMarshal: [
      'grand sky-admiral uniform in dark indigo and lavish antique gold braid, heavy epaulet fringe, plumed naval bicorne',
      'wealthy sky-city commodore wearing mahogany-and-brass ceremonial armored coat, crimson sash, velvet cloak',
    ],
  },
};

const FACE_VARIATIONS: Array<{ age: string; features: string }> = [
  { age: 'late 20s', features: 'sharp intense gaze, clean-shaven except thin mustache, determined jaw, faint battle scar on cheek' },
  { age: 'late 40s', features: 'dense dark beard, wind-chapped skin, fierce penetrating stare, furrowed brow' },
  { age: 'early 50s', features: 'scholarly solemn face, dignified thin goatee and mustache, observant tired eyes' },
  { age: 'early 40s', features: 'rugged sun-darkened face, thick full beard, squinting eyes, weathered cheeks' },
  { age: 'late 60s', features: 'weathered wizened face, long flowing white beard and mustache, wise battle-hardened eyes' },
  { age: 'mid-40s', features: 'broad resolute face, bushy dark eyebrows, neatly trimmed beard, stern stoic mouth' },
  { age: '60s', features: 'aged intellectual face, wispy salt-and-pepper beard, deep eye wrinkles, calm gravity' },
  { age: 'late 50s', features: 'severe face with diagonal scar across cheek, grey-streaked beard, grizzled expression' },
  { age: 'early 30s', features: 'noble fierce features, youthful mustache, high cheekbones, confident piercing gaze' },
  { age: 'mid-50s', features: 'lean weathered face, salt-and-pepper beard, sharp discerning eyes, furrowed forehead' },
  { age: 'late 40s', features: 'refined yet hardened face, neat mustache and trimmed goatee, calm resolute expression' },
  { age: 'early 60s', features: 'rough windburned skin, patchy grey-white beard, intense squinting gaze' },
  { age: 'early 70s', features: 'deep wrinkles, long thin white beard, heavy eyelids, solemn authoritative face' },
  { age: 'late 20s', features: 'lean energetic face, youthful fierce expression, slight stubble, bright sharp eyes' },
  { age: '50s', features: 'thoughtful grave expression, well-kept dark beard, dignified authoritative demeanor' },
  { age: 'late 40s', features: 'thick square jaw, prominent mustache and chin beard, unwavering resolute gaze' },
];

export interface MossPromptCellSpec {
  cell: string;
  commanderId?: number;
  commanderName?: string;
  role: string;
  features: string;
  attire: string;
}

export interface MossPromptBuildResult {
  kind: MossAssetKind;
  width: number;
  height: number;
  ratioLabel: string;
  gridSize?: 2 | 3 | 4;
  jsonObject: Record<string, unknown>;
  jsonText: string;
  compiledPrompt: string;
  negativePrompt: string;
  matchedCommanders: Array<{ id: number; name: string; faction: number }>;
  matchedTemplates?: Array<{ id: string; label: string }>;
}

/** Pick a commander's visual archetype bucket from their strategic stats (5-stat or 10-stat). */
function classifyCommanderArchetype(cmd: {
  stats: Record<string, number | undefined>;
}): 'marshal' | 'scholar' | 'warrior' {
  const s = cmd.stats || {};
  const martial = s.martial ?? s.attack ?? s.bravery ?? 65;
  const intel = s.intel ?? s.tactics ?? s.defense ?? 65;
  const politics = s.politics ?? s.governance ?? s.operations ?? 60;
  const command = s.command ?? s.leadership ?? 70;
  if (command >= 88 && (intel >= 78 || martial >= 82)) return 'marshal';
  if (intel + politics >= martial * 2 + 12) return 'scholar';
  return 'warrior';
}

/** Default pure-environment scene presets (modeled after scripts/tmp_gen_rtk_srpg_assets.py). */
export const SCENE_BACKDROP_PRESETS: Array<{
  key: string;
  label: string;
  land: string;
  naval: string;
  space: string;
}> = [
  {
    key: 'duel_bg',
    label: '一騎討／決戰場地（黃昏空曠戰場）',
    land: 'dusty golden sunset battlefield clearing surrounded by silhouetted distant spears, fluttering war banners, and misty hills, dramatic warm rim lighting, completely empty center foreground',
    naval: 'dramatic golden-hour ocean horizon surrounded by distant silhouetted dreadnought fleets and sea mist, sweeping dark swells in foreground, empty center',
    space: 'deep-space asteroid clearing illuminated by warm amber nebula glow, distant drifting debris and starfield haze, completely empty center foreground',
  },
  {
    key: 'srpg_title_bg',
    label: '主視覺風景（黎明要塞／峽谷遠景）',
    land: 'sweeping dramatic vista of an ancient fortified river canyon citadel at dawn, golden clouds breaking over misty mountains and terraced watchtowers, clean dark upper-left sky',
    naval: 'sweeping dramatic vista of a steel harbor fortress and anchored ironclad fleet at dawn, golden rays breaking through storm clouds over calm sea, clean dark upper-left sky',
    space: 'sweeping dramatic vista of an enormous orbital star fortress hovering above a gas giant at dawn, golden starlight flaring behind dark nebula clouds, clean dark upper-left sky',
  },
  {
    key: 'srpg_prep_bg',
    label: '整備／軍議室（夜間燈籠與作戰桌）',
    land: 'empty wooden war-council command tent interior at night, warm flickering lantern light illuminating an unrolled parchment map table, wooden weapon racks, and folded cloth banners, dark navy-amber shadows',
    naval: 'empty steel battleship chart room interior at night, warm brass lamp light illuminating a wooden navigation table with nautical charts and brass compass, dark mahogany shadows',
    space: 'empty starship bridge tactical briefing room at night, cool blue ambient glow illuminating a translucent holographic star-map table and dark steel bulkheads',
  },
  {
    key: 'srpg_dialogue_bg',
    label: '靜景／庭院廊下（午後安靜空景）',
    land: 'tranquil stone courtyard pavilion overlooking autumn maple trees and misty rolling hills, soft afternoon golden light, open cobblestone foreground, peaceful atmosphere',
    naval: 'quiet wooden harbor pier and stone lighthouse terrace overlooking calm afternoon sea waves and distant seagulls, soft golden sunlight, open foreground',
    space: 'quiet curved observation deck overlooking a calm glowing blue planet curve and distant starlight, sleek minimalist dark metal floor, soft serene lighting',
  },
];

/** Default single terrain tile presets (modeled after scripts/tmp_gen_rtk_srpg_assets.py). */
export const TERRAIN_TILE_PRESETS: Array<{ key: string; label: string; desc: string }> = [
  { key: 'plain', label: '平原（plain）', desc: 'flat dry sunlit loess plain soil with subtle wind dust tracks, warm ochre earth palette' },
  { key: 'grass', label: '草地（grass）', desc: 'lush sunlit green grassland meadow with tiny wildflowers and a thin dirt footpath' },
  { key: 'forest', label: '森林（forest）', desc: 'dense pine and bamboo forest canopy seen closely from directly above over mossy earth, dappled sunlight' },
  { key: 'mountain', label: '山地（mountain）', desc: 'close-up rugged rocky cliff peak and stone ridges with sparse highland pines, earthy grey-ochre palette' },
  { key: 'river', label: '河川（river）', desc: 'clear rushing blue-jade river water with gentle white ripples and sandy pebble riverbank' },
  { key: 'village', label: '村莊（village）', desc: 'small farming village cluster with thatched-roof cottages, courtyard, and dirt road' },
  { key: 'wall', label: '城牆（wall）', desc: 'sturdy grey stone fortress rampart wall section with crenellations and wooden walkway' },
  { key: 'gate', label: '關門（gate）', desc: 'fortified wooden-and-stone mountain pass gatehouse with dark tiled roof and closed double doors' },
  { key: 'town', label: '城鎮（town）', desc: 'bustling walled market town rooftops with dark tiled roofs, red lantern lane, and stone plaza' },
  { key: 'castle', label: '城堡（castle）', desc: 'grand fortified citadel castle keep with tiered curved roofs, heavy stone bastions, and crimson banners' },
  { key: 'gate_broken', label: '破門（gate_broken）', desc: 'breached shattered stone pass gate with splintered wooden doors, rubble, and faint smoke wisps' },
];

/** 2x2 terrain grid batch presets for cutting 4 tiles at once. */
export const TERRAIN_BATCH_PRESETS: Array<{ key: string; label: string; keys: [string, string, string, string] }> = [
  { key: 'basic', label: '批次 1：平原・草地・森林・山地', keys: ['plain', 'grass', 'forest', 'mountain'] },
  { key: 'water_fort', label: '批次 2：河川・村莊・城牆・關門', keys: ['river', 'village', 'wall', 'gate'] },
  { key: 'urban_siege', label: '批次 3：城鎮・城堡・破門・平原', keys: ['town', 'castle', 'gate_broken', 'plain'] },
];

/** Era-aware 16-item icon sets for item_icons_4x4 (never hardcoded to Three Kingdoms). */
export function getIconItemsForEra(era: AiPromptEraKey): Array<{ key: string; desc: string }> {
  if (era === 'sengoku') {
    return [
      { key: 'clan_seal', desc: 'golden samurai clan mon lacquer seal' },
      { key: 'war_scroll', desc: 'rolled Japanese washi war strategy scroll' },
      { key: 'teppo_musket', desc: 'ornate Sengoku matchlock teppo musket' },
      { key: 'tachi_katana', desc: 'curved ceremonial tachi katana sword' },
      { key: 'kabuto_helmet', desc: 'horned samurai kabuto helmet crest' },
      { key: 'sashimono_banner', desc: 'crimson vertical samurai sashimono flag' },
      { key: 'warhorse_saddle', desc: 'lacquered warhorse stirrup and saddle emblem' },
      { key: 'domaru_armor', desc: 'gilded laced do-maru samurai breastplate' },
      { key: 'haori_coat', desc: 'black silk commander haori coat' },
      { key: 'ofuda_talisman', desc: 'golden lightning paper ofuda talisman' },
      { key: 'ration_pouch', desc: 'woven bamboo wrapped rice-ball provisions pouch' },
      { key: 'sake_gourd', desc: 'glazed ceramic sake gourd flask' },
      { key: 'crest_fire', desc: 'blazing fire-arrow flame crest' },
      { key: 'crest_heal', desc: 'emerald green medicinal herb pouch crest' },
      { key: 'crest_rally', desc: 'lacquered taiko war drum rally crest' },
      { key: 'crest_guard', desc: 'iron castle gate shield guard crest' },
    ];
  }
  if (era === 'late_ming') {
    return [
      { key: 'ming_seal', desc: 'carved imperial jade and gold edict seal' },
      { key: 'military_tome', desc: 'bound woodblock Ming military treatise' },
      { key: 'nautical_compass', desc: 'ornate brass maritime feng-shui compass' },
      { key: 'hand_cannon', desc: 'bronze Ming swivel cannon barrel' },
      { key: 'dadao_saber', desc: 'heavy curved Ming broad saber blade' },
      { key: 'general_helmet', desc: 'iron plumed Ming general helmet' },
      { key: 'warhorse_emblem', desc: 'armored steed bridle medallion' },
      { key: 'brigandine_armor', desc: 'crimson studded brigandine armor plate' },
      { key: 'official_robe', desc: 'indigo silk embroidered scholar official robe' },
      { key: 'rocket_arrow', desc: 'bundled Ming fire-rocket arrow quiver' },
      { key: 'herb_bundle', desc: 'dried medicinal herb bundle' },
      { key: 'medicine_jar', desc: 'blue-and-white porcelain tonic jar' },
      { key: 'crest_fire', desc: 'explosive cannon fireburst crest' },
      { key: 'crest_heal', desc: 'jade lotus recovery crest' },
      { key: 'crest_rally', desc: 'crimson command pennant rally crest' },
      { key: 'crest_guard', desc: 'stone bastion wall shield crest' },
    ];
  }
  if (era === 'suikoden_eastern') {
    return [
      { key: 'jade_token', desc: 'engraved brotherhood jade waist token' },
      { key: 'marsh_map', desc: 'ink-drawn mountain marsh scroll map' },
      { key: 'twin_axes', desc: 'heavy forged twin battle axes' },
      { key: 'steel_staff', desc: 'iron-capped wooden quarterstaff weapon' },
      { key: 'willow_saber', desc: 'curved outlaw willow-leaf saber' },
      { key: 'bamboo_hat', desc: 'conical woven wandering hero bamboo hat' },
      { key: 'tiger_cloak', desc: 'striped fur shoulder cloak clasp' },
      { key: 'leather_vest', desc: 'studded leather martial vest armor' },
      { key: 'wine_jar', desc: 'sealed clay bandit tavern wine jar' },
      { key: 'throwing_dart', desc: 'steel crescent throwing darts pouch' },
      { key: 'herb_plaster', desc: 'bundled green mountain healing herbs' },
      { key: 'elixir_gourd', desc: 'golden lacquer medicine gourd' },
      { key: 'crest_fire', desc: 'wildfire torch flame crest' },
      { key: 'crest_heal', desc: 'glowing bamboo leaf recovery crest' },
      { key: 'crest_rally', desc: 'heroic war gong rally crest' },
      { key: 'crest_guard', desc: 'wooden marsh palisade shield crest' },
    ];
  }
  if (era === 'logh_empire' || era === 'logh_alliance' || era === 'scifi_space') {
    return [
      { key: 'fleet_insignia', desc: 'polished metallic fleet commander insignia pin' },
      { key: 'data_pad', desc: 'illuminated encrypted tactical data tablet' },
      { key: 'star_chart', desc: 'glowing holographic star sector map cube' },
      { key: 'railgun_module', desc: 'sleek electromagnetic railgun turret module' },
      { key: 'plasma_lance', desc: 'glowing cyan plasma beam emitter core' },
      { key: 'fighter_wing', desc: 'metallic space interceptor wing emblem' },
      { key: 'reactor_core', desc: 'glowing amber fusion reactor cell' },
      { key: 'shield_matrix', desc: 'hexagonal energy deflector shield module' },
      { key: 'admiral_clasp', desc: 'silver-gold braided admiral uniform cloak clasp' },
      { key: 'sensor_beacon', desc: 'compact deep-space recon sensor beacon' },
      { key: 'nanite_medkit', desc: 'white futuristic nanite medical kit' },
      { key: 'fuel_canister', desc: 'sealed pressurized deuterium fuel canister' },
      { key: 'crest_fire', desc: 'radiant beam barrage burst crest' },
      { key: 'crest_heal', desc: 'cyan repair drone cross crest' },
      { key: 'crest_rally', desc: 'golden fleet signal transmission crest' },
      { key: 'crest_guard', desc: 'steel orbital fortress shield crest' },
    ];
  }
  if (era === 'naval_dreadnought') {
    return [
      { key: 'brass_sextant', desc: 'polished brass marine sextant instrument' },
      { key: 'ship_logbook', desc: 'leather-bound admiralty ship logbook' },
      { key: 'nautical_chart', desc: 'rolled sea lane nautical chart' },
      { key: 'naval_turret', desc: 'twin steel battleship main gun turret' },
      { key: 'torpedo_emblem', desc: 'sleek bronze naval torpedo emblem' },
      { key: 'scout_plane', desc: 'compact biplane floatplane scout emblem' },
      { key: 'ship_anchor', desc: 'heavy cast-iron battleship anchor emblem' },
      { key: 'armor_belt', desc: 'riveted steel hull armor plate' },
      { key: 'captain_cap', desc: 'navy-gold braided captain peaked cap' },
      { key: 'flare_cartridge', desc: 'crimson maritime signal flare pistol' },
      { key: 'ship_medkit', desc: 'canvas naval infirmary first-aid kit' },
      { key: 'oil_drum', desc: 'sealed steel bunker fuel drum' },
      { key: 'crest_fire', desc: 'broadside salvo muzzle flash crest' },
      { key: 'crest_heal', desc: 'brass damage-control wrench crest' },
      { key: 'crest_rally', desc: 'semaphore signal flags rally crest' },
      { key: 'crest_guard', desc: 'riveted bulkhead shield crest' },
    ];
  }
  if (era === 'mecha_srw') {
    return [
      { key: 'pilot_badge', desc: 'metallic ace pilot wing identification badge' },
      { key: 'mission_disk', desc: 'armored tactical flight-data cartridge' },
      { key: 'blueprint_pad', desc: 'glowing mecha schematic holo slate' },
      { key: 'beam_saber', desc: 'sleek mecha beam saber hilt emitting cyan arc' },
      { key: 'rail_rifle', desc: 'heavy angular mecha rail rifle' },
      { key: 'thruster_wing', desc: 'paired high-output vernier wing binders' },
      { key: 'targeting_visor', desc: 'illuminated cockpit optical visor unit' },
      { key: 'chest_armor', desc: 'painted titanium composite armor plate' },
      { key: 'flight_helmet', desc: 'futuristic pilot flight helmet with visor' },
      { key: 'emp_pod', desc: 'compact EMP electronic jammer pod' },
      { key: 'repair_kit', desc: 'industrial field mecha repair toolbox' },
      { key: 'energy_pack', desc: 'glowing capacitor battery power cell' },
      { key: 'crest_fire', desc: 'overdrive plasma flame crest' },
      { key: 'crest_heal', desc: 'emerald nanobot mend crest' },
      { key: 'crest_rally', desc: 'golden command aura crest' },
      { key: 'crest_guard', desc: 'hexagonal barrier field crest' },
    ];
  }
  if (era === 'steampunk_airship') {
    return [
      { key: 'brass_compass', desc: 'ornate clockwork brass pocket compass' },
      { key: 'captain_log', desc: 'riveted leather airship captain journal' },
      { key: 'sky_chart', desc: 'aged parchment sky-route blueprint' },
      { key: 'brass_cannon', desc: 'revolving multi-barrel brass deck cannon' },
      { key: 'harpoon_spear', desc: 'clockwork bronze boarding harpoon gun' },
      { key: 'propeller', desc: 'twin brass airship propeller emblem' },
      { key: 'steam_valve', desc: 'copper pressure gauge and valve wheel' },
      { key: 'bronze_plate', desc: 'riveted bronze automaton armor plate' },
      { key: 'aviator_goggles', desc: 'leather strap brass aviator goggles' },
      { key: 'tesla_coil', desc: 'glowing glass Tesla lightning coil grenade' },
      { key: 'tonic_vial', desc: 'amber apothecary healing tonic bottle' },
      { key: 'ether_flask', desc: 'pressurized glowing blue ether flask' },
      { key: 'crest_fire', desc: 'fiery steam boiler spark crest' },
      { key: 'crest_heal', desc: 'interlocked golden gear mend crest' },
      { key: 'crest_rally', desc: 'brass airhorn rally crest' },
      { key: 'crest_guard', desc: 'riveted iron airship shield crest' },
    ];
  }
  if (era === 'classical_antiquity' || era === 'medieval' || era === 'fft_medieval' || era === 'napoleonic') {
    const isNap = era === 'napoleonic';
    return [
      { key: 'royal_seal', desc: isNap ? 'golden imperial eagle wax seal' : 'carved golden royal signet crest' },
      { key: 'tactics_codex', desc: 'leather-bound illuminated military codex' },
      { key: 'campaign_map', desc: 'rolled parchment continental campaign map' },
      { key: 'primary_weapon', desc: isNap ? 'ornate brass-hilted cavalry saber' : 'forged steel knightly broadsword' },
      { key: 'ranged_weapon', desc: isNap ? 'wood-stock flintlock musket with bayonet' : 'sturdy longbow or steel halberd' },
      { key: 'helmet_emblem', desc: isNap ? 'plumed hussar shako helmet crest' : 'crested steel knight helm emblem' },
      { key: 'banner_emblem', desc: 'crimson heraldic war pennant' },
      { key: 'armor_piece', desc: isNap ? 'braided gold epaulette cuirass' : 'polished steel plate cuirass' },
      { key: 'cloak_clasp', desc: 'jeweled velvet commander cloak clasp' },
      { key: 'signal_item', desc: isNap ? 'brass field artillery spyglass' : 'gilded warhorn signal instrument' },
      { key: 'supply_pack', desc: 'linen field bandage and herb satchel' },
      { key: 'elixir_flask', desc: 'glass medicinal elixir bottle' },
      { key: 'crest_fire', desc: isNap ? 'blazing artillery burst crest' : 'flaming torch siege crest' },
      { key: 'crest_heal', desc: 'emerald laurel healing crest' },
      { key: 'crest_rally', desc: 'radiant golden trumpet rally crest' },
      { key: 'crest_guard', desc: 'heraldic heater shield guard crest' },
    ];
  }
  if (era === 'fire_emblem' || era === 'langrisser_anime' || era === 'high_fantasy' || era === 'dark_fantasy') {
    const isDark = era === 'dark_fantasy';
    return [
      { key: 'magic_crest', desc: isDark ? 'obsidian blood-ruby sigil ring' : 'radiant golden royal signet ring' },
      { key: 'grimoire', desc: isDark ? 'chained dark leather necromancy grimoire' : 'jeweled arcane spellbook tome' },
      { key: 'rune_scroll', desc: 'glowing rune-inscribed parchment scroll' },
      { key: 'magic_sword', desc: isDark ? 'jagged cursed crimson greatsword' : 'gleaming enchanted steel longsword' },
      { key: 'lance_axe', desc: 'ornate winged steel knight lance' },
      { key: 'war_bow', desc: 'carved silver-inlaid recurve bow' },
      { key: 'staff_wand', desc: isDark ? 'twisted bone shadow staff with violet orb' : 'golden crystal healing staff' },
      { key: 'shield_plate', desc: 'engraved dragon-wing tower shield' },
      { key: 'magic_cloak', desc: 'embroidered arcane silk mantle clasp' },
      { key: 'gem_stone', desc: isDark ? 'glowing amethyst soul crystal' : 'luminous sapphire dragonstone gem' },
      { key: 'herb_pouch', desc: 'glowing green vulnerary herb pouch' },
      { key: 'potion_bottle', desc: 'crystalline ruby elixir potion flask' },
      { key: 'crest_fire', desc: 'arcane crimson meteor flame crest' },
      { key: 'crest_heal', desc: 'luminous emerald blessing crest' },
      { key: 'crest_rally', desc: 'radiant golden valor crest' },
      { key: 'crest_guard', desc: 'runic silver barrier shield crest' },
    ];
  }
  // Default: Three Kingdoms (exact proven items from scripts/tmp_gen_rtk_srpg_assets.py)
  return [
    { key: 'seal_imperial', desc: 'imperial jade seal' },
    { key: 'book_art_of_war', desc: 'ancient bamboo art-of-war scroll' },
    { key: 'book_tactics', desc: 'leather-bound tactics manual' },
    { key: 'spear_sky', desc: 'ornate twin-bladed halberd spear' },
    { key: 'blade_crescent', desc: 'curved crescent glaive blade' },
    { key: 'horse_red_hare', desc: 'red warhorse bridle emblem' },
    { key: 'horse_shadow', desc: 'dark shadow steed saddle emblem' },
    { key: 'armor_mirror', desc: 'polished bronze mirror breastplate' },
    { key: 'robe_crane', desc: 'white crane-feather strategist robe' },
    { key: 'scroll_thunder', desc: 'golden thunder talisman scroll' },
    { key: 'herb_restore', desc: 'bundled green healing herbs' },
    { key: 'elixir_full', desc: 'glowing porcelain elixir gourd' },
    { key: 'spirit_fire', desc: 'blazing fire tactic flame crest' },
    { key: 'spirit_heal', desc: 'serene emerald healing lotus crest' },
    { key: 'spirit_boost', desc: 'radiant golden rally drum crest' },
    { key: 'spirit_guard', desc: 'iron fortress shield guard crest' },
  ];
}

/**
 * Deterministically build a ready-to-run MOSS-Image structured JSON prompt (plus compiled_prompt)
 * with dark-background priority, exact scene aspect ratio, and optional active-pack commander slotting.
 */
export function buildMossStructuredPrompt(opts: {
  pack: DataPack;
  kind: MossAssetKind;
  era: AiPromptEraKey;
  style: AiPromptStyleKey;
  darkBg: DarkBgToneKey;
  brightness?: AiBrightnessToneKey;
  focusLabel?: string;
  portraitSource?: 'pack_commanders' | 'era_archetypes';
  factionFilter?: number | 'all';
  onlyMissingPortraits?: boolean;
  batchIndex?: number;
  scenePreset?: string;
  terrainPreset?: string;
}): MossPromptBuildResult {
  const kindMeta = MOSS_ASSET_KIND_OPTIONS.find((k) => k.key === opts.kind) ?? MOSS_ASSET_KIND_OPTIONS[0];
  const eraMeta = ERA_DETAIL_META[opts.era];
  const eraDomain = getEraDomainKind(opts.era);
  const styleText = STYLE_PROMPTS[opts.style];
  const bgMeta = AI_DARK_BG_OPTIONS.find((b) => b.key === opts.darkBg) ?? AI_DARK_BG_OPTIONS[0];
  const brightKey = opts.brightness ?? recommendedBrightnessForKind(opts.kind, opts.era);
  const brightMeta =
    AI_BRIGHTNESS_TONE_OPTIONS.find((t) => t.key === brightKey) ?? AI_BRIGHTNESS_TONE_OPTIONS[0];
  const focus = (opts.focusLabel ?? '').trim();

  if (opts.kind === 'portrait_4x4' || opts.kind === 'portrait_3x3') {
    const grid = kindMeta.gridSize ?? 4;
    const total = grid * grid;
    const batchIdx = Math.max(0, opts.batchIndex ?? 0);

    // Optional pack commander slotting
    let pool: Array<{ id: number; name: string; faction: number; factionName: string; archetype: 'marshal' | 'scholar' | 'warrior'; title?: string }> = [];
    if (opts.portraitSource !== 'era_archetypes' && opts.pack.strategic?.commanders?.length) {
      const assetsMap = opts.pack.assets ?? {};
      const factionMap = new Map(opts.pack.strategic.factions.map((f) => [f.id, f.name]));
      const filtered = opts.pack.strategic.commanders.filter((c) => {
        if (opts.factionFilter !== undefined && opts.factionFilter !== 'all' && c.faction !== opts.factionFilter) {
          return false;
        }
        if (opts.onlyMissingPortraits && c.portraitAssetId && assetsMap[c.portraitAssetId]) {
          return false;
        }
        return true;
      });
      pool = filtered.slice(batchIdx * total, (batchIdx + 1) * total).map((c) => ({
        id: c.id,
        name: c.name,
        faction: c.faction,
        factionName: factionMap.get(c.faction) ?? `Faction ${c.faction}`,
        archetype: classifyCommanderArchetype(c),
        title: c.flagshipOrTitle,
      }));
    }

    const cellSpecsByRow: Record<string, MossPromptCellSpec[]> = {};
    const compiledRowSummaries: string[] = [];
    const matchedCommanders: Array<{ id: number; name: string; faction: number }> = [];

    for (let r = 0; r < grid; r += 1) {
      const rowKey = `row_${r + 1}`;
      const rowItems: MossPromptCellSpec[] = [];
      const rowDesc: string[] = [];

      for (let c = 0; c < grid; c += 1) {
        const idx = r * grid + c;
        const cellNum = idx + 1;
        const posHint = cellNum === 1 ? ' (top-left)' : cellNum === total ? ' (bottom-right)' : '';
        const face = FACE_VARIATIONS[idx % FACE_VARIATIONS.length];
        const cmd = pool[idx];

        let archetype: 'marshal' | 'scholar' | 'warrior';
        let roleText: string;
        if (cmd) {
          archetype = cmd.archetype;
          matchedCommanders.push({ id: cmd.id, name: cmd.name, faction: cmd.faction });
          const roleNoun =
            archetype === 'marshal'
              ? 'grand marshal / supreme commander'
              : archetype === 'scholar'
                ? 'scholar-official / chief strategist'
                : 'frontline battlefield general';
          roleText = `${roleNoun} (${cmd.factionName}${cmd.title ? `, ${cmd.title}` : ''}), ${face.age}`;
        } else {
          archetype = idx % 4 === 2 ? 'scholar' : idx % 5 === 0 ? 'marshal' : 'warrior';
          roleText =
            archetype === 'marshal'
              ? `Veteran grand marshal, ${face.age}`
              : archetype === 'scholar'
                ? `Wartime scholar-strategist / advisor, ${face.age}`
                : `Battle-hardened frontline commander, ${face.age}`;
        }

        const attirePool =
          archetype === 'marshal'
            ? eraMeta.attireMarshal
            : archetype === 'scholar'
              ? eraMeta.attireScholar
              : eraMeta.attireWarrior;
        const attireText = attirePool[idx % attirePool.length];

        rowItems.push({
          cell: `${cellNum}${posHint}`,
          ...(cmd ? { commanderId: cmd.id, commanderName: cmd.name } : {}),
          role: roleText,
          features: face.features,
          attire: attireText,
        });
        rowDesc.push(`(${cellNum}) ${roleText} with ${face.features}, wearing ${attireText}`);
      }

      cellSpecsByRow[rowKey] = rowItems;
      compiledRowSummaries.push(`Row ${r + 1}: ${rowDesc.join('; ')}.`);
    }

    const negativeList = [
      'no text, no names, no letters, no characters, no numbers, no labels, no watermarks, no logos',
      'no identical faces, no cloned features, no duplicated expressions',
      'no misaligned cells, no uneven borders, no overlapping panels',
      ...(brightMeta.banBright
        ? ['no bright white background, no neon background, no cluttered bright background']
        : ['no harsh neon colors, no blown-out pure white background']),
    ];
    const compiledPrompt = [
      `A strictly aligned ${grid}x${grid} square grid of ${total} entirely distinct portraits from ${eraMeta.eraLabel}, centered head-and-shoulders bust portraits in ${total} equal square cells separated by thin uniform dark charcoal borders.`,
      focus ? `Special faction/theme focus: ${focus}.` : '',
      compiledRowSummaries.join(' '),
      `${styleText}, ${brightMeta.lightingText}, ${bgMeta.promptText}. Strictly no text, no names, no numbers, no watermarks.`,
    ]
      .filter(Boolean)
      .join(' ');

    const jsonObject: Record<string, unknown> = {
      task: 'character_portrait_grid',
      era: eraMeta.eraLabel,
      ...(focus ? { custom_focus: focus } : {}),
      layout: {
        grid_type: `${grid}x${grid}`,
        total_subjects: total,
        aspect_ratio: '1:1 square',
        resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
        framing: 'tight head-and-shoulders bust portraits, centered, individual square frames',
        border: `thin uniform dark charcoal borders separating ${total} equal square cells`,
      },
      style: {
        medium: styleText,
        lighting: brightMeta.lightingText,
        background: bgMeta.promptText,
        texture: 'rich painterly brushwork, weathered material grain, crisp facial definition',
      },
      cell_specifications: cellSpecsByRow,
      constraints: { negative: negativeList },
      compiled_prompt: compiledPrompt,
    };

    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      gridSize: grid,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders,
    };
  }

  if (opts.kind === 'unit_sprites_3x3' || opts.kind === 'unit_sprites_2x2') {
    const grid = kindMeta.gridSize ?? 3;
    const total = grid * grid;
    const isSpace = eraDomain === 'space';
    const isNaval = eraDomain === 'naval';
    const tplEntries = Object.entries(opts.pack.templates ?? {}).slice(0, total);
    const matchedTemplates = tplEntries.map(([id, tpl]) => ({
      id,
      label: tpl.classLabel || id,
    }));

    const describeUnitSprite = (idx: number, tplId?: string, label?: string): string => {
      const hint = `${tplId ?? ''} ${label ?? ''}`.toLowerCase();
      if (isSpace) {
        const isEmpire = /empire|帝國|imperial|lancer/.test(hint);
        const hullTone = isEmpire
          ? 'sleek silver-white and black armored Galactic Empire dreadnought hull with sharp needle prow'
          : 'rugged angular dark slate-blue and gunmetal space alliance cruiser hull with twin cannon nacelles';
        if (/carrier|空母|航母/.test(hint)) return `top-down ${hullTone}, wide flat flight-deck space carrier with launch bays, facing strictly right`;
        if (/heavy|旗艦|重砲|重裝|flagship/.test(hint)) return `top-down ${hullTone}, massive heavy flagship dreadnought with prominent forward beam arrays, facing strictly right`;
        if (/fast|高速|突擊|槍騎|lancer|destroyer/.test(hint)) return `top-down ${hullTone}, slim streamlined high-speed strike cruiser with twin thrusters, facing strictly right`;
        return `top-down ${hullTone}, standard main battle line starship with balanced forward turrets, facing strictly right`;
      }
      if (isNaval) {
        if (/carrier|航母/.test(hint)) return 'top-down early 20th-century steel aircraft carrier with long flat flight deck, facing strictly right';
        if (/destroyer|驅逐|torpedo/.test(hint)) return 'top-down sleek narrow steel destroyer warship with torpedo tubes and twin funnels, facing strictly right';
        if (/cruiser|巡洋/.test(hint)) return 'top-down armored steel battlecruiser with twin main gun turrets and superstructure, facing strictly right';
        return 'top-down heavy steel dreadnought battleship with quadruple main gun turrets and armored deck, facing strictly right';
      }
      // Land tactical unit token/sprite
      if (/cav|騎|hussar|lancer|dragoon/.test(hint)) {
        return `top-down overhead miniature wargame token of armored ${eraMeta.eraLabel} heavy cavalry riders with lances and banner, facing strictly right`;
      }
      if (/art|砲|炮|cannon|gun|siege/.test(hint)) {
        return `top-down overhead miniature wargame token of ${eraMeta.eraLabel} heavy bronze/iron field artillery cannon battery with crew, facing strictly right`;
      }
      if (/arch|bow|弓|弩|musket|火槍|銃|skirmish/.test(hint)) {
        return `top-down overhead miniature wargame token of ${eraMeta.eraLabel} ranged archers/musketeers skirmish formation, facing strictly right`;
      }
      if (/guard|重|elite|flag|親衛|督/.test(hint)) {
        return `top-down overhead miniature wargame token of elite heavy armored ${eraMeta.eraLabel} imperial guard infantry with tall crimson war banner, facing strictly right`;
      }
      const fallbackRoles = [
        'mainline pike and shield infantry formation',
        'heavy armored shock vanguard formation',
        'fast flanking cavalry squadron',
        'heavy field artillery battery',
        'ranged crossbow and arquebus unit',
        'command headquarters banner guard',
        'fortified siege assault detachment',
        'light reconnaissance scouts',
        'veteran reserve battalion',
      ];
      return `top-down overhead miniature wargame token of ${eraMeta.eraLabel} ${fallbackRoles[idx % fallbackRoles.length]}, facing strictly right`;
    };

    const cellSpecsByRow: Record<string, Array<{ cell: string; templateId?: string; unitLabel?: string; subject: string }>> = {};
    const rowSummaries: string[] = [];

    for (let r = 0; r < grid; r += 1) {
      const rowKey = `row_${r + 1}`;
      const rowItems: Array<{ cell: string; templateId?: string; unitLabel?: string; subject: string }> = [];
      const rowParts: string[] = [];
      for (let c = 0; c < grid; c += 1) {
        const idx = r * grid + c;
        const tpl = matchedTemplates[idx];
        const desc = describeUnitSprite(idx, tpl?.id, tpl?.label);
        rowItems.push({
          cell: `${idx + 1}`,
          ...(tpl ? { templateId: tpl.id, unitLabel: tpl.label } : {}),
          subject: desc,
        });
        rowParts.push(`(${idx + 1}) ${desc}`);
      }
      cellSpecsByRow[rowKey] = rowItems;
      rowSummaries.push(`Row ${r + 1}: ${rowParts.join('; ')}.`);
    }

    const negativeList = [
      'no text, no labels, no numbers, no letters, no watermarks, no grid lines inside sprites',
      'no drop shadow, no cast shadow, no ground floor, no water waves, no stars in background, no glow halo',
      'no green paint on the unit itself, no tilted angle, no left-facing units, no cropped edges',
    ];
    const compiledPrompt = [
      `A strictly aligned ${grid}x${grid} square grid of ${total} isolated top-down orthogonal wargame unit sprites for ${eraMeta.eraLabel}, every single unit centered cleanly inside its square cell with generous margin and facing strictly to the RIGHT (heading 0 degrees right).`,
      `CRITICAL BACKGROUND: solid uniform flat chroma-key bright green screen (#00FF00) background in every cell, completely flat unlit chroma green with zero shadows, zero gradients, zero textures, separated by razor-thin uniform dark borders so each sprite can be cleanly cut out to transparent PNG.`,
      focus ? `Faction/theme focus: ${focus}.` : '',
      rowSummaries.join(' '),
      `${styleText}, crisp hard edges, clean high-contrast miniature silhouette, even top-down studio lighting. Strictly no text, no shadows, no background scenery, no green on the units.`,
    ]
      .filter(Boolean)
      .join(' ');

    const jsonObject: Record<string, unknown> = {
      task: 'unit_sprite_sheet_grid',
      era: eraMeta.eraLabel,
      domain: eraDomain,
      ...(focus ? { custom_focus: focus } : {}),
      layout: {
        grid_type: `${grid}x${grid}`,
        total_subjects: total,
        aspect_ratio: '1:1 square',
        resolution_hint: `${kindMeta.width}x${kindMeta.height} (slice & downscale to 128x128 transparent PNG)`,
        perspective: 'strictly top-down orthogonal 90-degree overhead game sprite view',
        orientation: 'ALL units strictly facing RIGHT (nose/front pointing right, 3 o-clock)',
        margin: 'centered in each cell with 15% empty green padding around every silhouette',
      },
      style: {
        medium: `clean top-down strategy game sprite art, ${styleText}`,
        lighting: 'even neutral top-down studio illumination, zero cast shadows',
        background: 'flat solid chroma-key bright neon green (#00FF00) background for clean alpha cutout',
        edges: 'crisp sharp silhouettes with zero glowing aura or fog',
      },
      cell_specifications: cellSpecsByRow,
      constraints: { negative: negativeList },
      compiled_prompt: compiledPrompt,
    };

    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      gridSize: grid,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders: [],
      matchedTemplates,
    };
  }

  if (opts.kind === 'strategic_map') {
    const isSpace = eraDomain === 'space';
    const isNaval = eraDomain === 'naval';
    const spaceTone =
      brightKey === 'bright_daylight'
        ? 'luminous golden-blue galactic core nebula with crisp starfields and subtle tactical astro-grid'
        : brightKey === 'balanced_dusk'
          ? 'rich deep-space starfield with glowing warm amber and indigo nebula bands, clear star-corridor contrast'
          : 'deep obsidian-navy cosmic void with faint silver-gold star clusters and subtle holographic sector grid';
    const navalTone =
      brightKey === 'bright_daylight'
        ? 'classic clear parchment-and-slate maritime hydrographic sea chart with crisp coastlines and bathymetry lines'
        : brightKey === 'balanced_dusk'
          ? 'weathered muted slate-blue and warm sepia naval nautical chart with readable ocean contours and islands'
          : 'dark midnight-slate naval sea chart with low-key bathymetric contours and muted brass grid lines';
    const domainTone = isSpace ? spaceTone : isNaval ? navalTone : brightMeta.mapToneText;
    const domainMedium = isSpace
      ? `galactic strategic star-chart illustration blended with ${styleText}`
      : isNaval
        ? `historical maritime hydrographic sea chart blended with ${styleText}`
        : `antique cartography blended with ${styleText}`;
    const domainDecor = isSpace
      ? 'faint astronomical coordinate grid lines, subtle nebula dust corridors, zero planetary labels'
      : isNaval
        ? 'minimal antique naval compass rose tucked in the lower-right corner, faint rhumb navigation lines'
        : 'minimal antique compass rose tucked subtly in the lower-right corner, faint grid latitude lines';
    const domainTexture = isSpace
      ? 'crisp deep-space starlight grain, smooth cosmic nebula gradients, subtle tactical radar grid'
      : isNaval
        ? 'weathered nautical chart linen grain, fine bathymetric contour lines'
        : 'aged scroll/chart grain, crisp readable terrain contours';
    const negativeList = [
      'no text, no Chinese characters, no English letters, no labels, no city names, no numbers, no legends',
      ...(isSpace
        ? ['no terrestrial land map, no parchment paper, no mountains, no rivers, no trees, no medieval borders']
        : isNaval
          ? ['no inland mountains, no forest trees, no soldiers, no bright neon colors']
          : brightMeta.banBright
            ? ['no bright white paper, no high contrast glare, no neon colors, no saturated greens']
            : ['no harsh neon colors, no oversaturated modern graphics, no pitch-black unreadable shadows']),
      'no modern map pins, no arrows, no UI frames, no watermarks',
    ];
    const mapBgBase = isSpace
      ? spaceTone
      : brightMeta.banBright
        ? bgMeta.promptText
        : domainTone;
    const compiledPrompt = [
      isSpace
        ? `A top-down orthographic galactic star-sector strategic map background for ${eraMeta.eraLabel}, 16:9 widescreen.`
        : isNaval
          ? `A top-down orthographic maritime naval strategic sea-chart background for ${eraMeta.eraLabel}, 16:9 widescreen.`
          : `A top-down orthographic antique grand strategy war map background for ${eraMeta.eraLabel}, 16:9 widescreen.`,
      `${domainTone}.`,
      `${eraMeta.mapTerrain}.`,
      focus ? `Sector / regional focus: ${focus}.` : '',
      `${domainMedium}, subtle vignette around edges. Strictly no text, no labels, no icons, no watermarks${isSpace ? ', no terrestrial land, no parchment, no rivers' : ''}.`,
    ]
      .filter(Boolean)
      .join(' ');

    const jsonObject: Record<string, unknown> = {
      task: 'strategic_map_background',
      era: eraMeta.eraLabel,
      domain: eraDomain,
      ...(focus ? { custom_focus: focus } : {}),
      layout: {
        aspect_ratio: '16:9 widescreen',
        resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
        perspective: 'top-down flat orthographic tactical map view',
        composition: 'broad unified widescreen map canvas with balanced negative space for UI nodes and route lines, subtle vignette around edges',
      },
      style: {
        medium: domainMedium,
        lighting: isSpace ? 'ambient starlight and distant nebula glow' : brightMeta.lightingText,
        background: mapBgBase,
        texture: domainTexture,
      },
      map_elements: {
        terrain: eraMeta.mapTerrain,
        tone_control: domainTone,
        decorations: domainDecor,
      },
      constraints: { negative: negativeList },
      compiled_prompt: compiledPrompt,
    };

    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders: [],
    };
  }

  if (opts.kind === 'tactical_bg') {
    const isSpace = eraDomain === 'space';
    const isNaval = eraDomain === 'naval';
    const domainTacTone = isSpace
      ? brightKey === 'bright_daylight'
        ? 'expansive cosmic starfield illuminated by a vibrant distant golden-blue nebula, clean open void for fleet icons'
        : brightKey === 'balanced_dusk'
          ? 'deep-space tactical expanse with glowing distant amber-violet nebula wisps along edges, crisp dark starfield center'
          : 'pitch-dark deep-space void with pinpoint distant stars and faint indigo nebula haze along outer edges'
      : isNaval
        ? brightKey === 'bright_daylight'
          ? 'clear daytime North Sea ocean expanse with crisp deep-blue waves and whitecap foam, uncluttered water surface'
          : brightKey === 'balanced_dusk'
            ? 'overcast late-afternoon steel-blue ocean swells with subtle atmospheric sea mist, clean open water surface'
            : 'dark stormy night ocean surface with deep navy-charcoal swells and faint moonlight glints on waves'
        : brightMeta.tacticalToneText;
    const negativeList = [
      isSpace
        ? 'no starships, no fleets, no laser beams, no explosions, no planets blocking center, no land, no grass, no earth, no clouds'
        : isNaval
          ? 'no warships, no boats, no explosions, no land, no trees, no grass, no mud'
          : 'no soldiers, no horses, no ships, no cannons, no banners, no units, no people, no explosions in center',
      'no text, no labels, no grid numbers, no UI overlay, no watermarks',
      ...(isSpace
        ? ['no daytime blue sky, no terrestrial ground, no bright white glare']
        : brightMeta.banBright
          ? ['no bright sunny daylight, no neon green grass, no high-contrast clutter']
          : ['no pitch-black unreadable shadows, no neon colors, no isometric buildings blocking center']),
    ];
    const tacBgBase = isSpace ? domainTacTone : brightMeta.banBright ? bgMeta.promptText : domainTacTone;
    const compiledPrompt = [
      isSpace
        ? `A top-down deep-space tactical fleet battlefield background set in ${eraMeta.eraLabel}, 16:9 widescreen.`
        : isNaval
          ? `A high-angle top-down open-ocean naval battlefield background set in ${eraMeta.eraLabel}, 16:9 widescreen.`
          : `A high-angle top-down tactical wargame battlefield background set in ${eraMeta.eraLabel}, 16:9 widescreen.`,
      `${eraMeta.tacticalTerrain}.`,
      focus ? `Battlefield theme: ${focus}.` : '',
      `${domainTacTone}, ${styleText}, clean uncluttered center so foreground units and firing arcs remain distinct. No units, no ships, no soldiers, no text, no watermarks.`,
    ]
      .filter(Boolean)
      .join(' ');

    const jsonObject: Record<string, unknown> = {
      task: 'tactical_battlefield_background',
      era: eraMeta.eraLabel,
      domain: eraDomain,
      ...(focus ? { custom_focus: focus } : {}),
      layout: {
        aspect_ratio: '16:9 widescreen',
        resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
        perspective: isSpace
          ? 'flat overhead cosmic tactical space-sector view'
          : "high-angle top-down tactical bird's-eye view (80-degree overhead)",
        composition: 'open uncluttered central combat expanse with subtle flanking environmental detail near outer margins',
      },
      style: {
        medium: isSpace
          ? `cosmic space-opera tactical backdrop, ${styleText}`
          : isNaval
            ? `painterly maritime wargame ocean mat, ${styleText}`
            : `painterly historical wargame terrain mat, ${styleText}`,
        lighting: isSpace ? 'distant starlight and subtle nebula rim glow' : brightMeta.lightingText,
        background: tacBgBase,
        texture: isSpace
          ? 'fine starfield sparkle and smooth cosmic dust gradients'
          : isNaval
            ? 'rich painted ocean wave swells and sea spray texture'
            : 'rich matte brushwork, clearly readable earth and vegetation detail',
      },
      terrain_details: {
        overview: eraMeta.tacticalTerrain,
        tone_control: domainTacTone,
      },
      constraints: { negative: negativeList },
      compiled_prompt: compiledPrompt,
    };

    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders: [],
    };
  }

  if (opts.kind === 'terrain_tiles_2x2') {
    const batch =
      TERRAIN_BATCH_PRESETS.find((b) => b.key === opts.terrainPreset) ?? TERRAIN_BATCH_PRESETS[0];
    const presetMap = new Map(TERRAIN_TILE_PRESETS.map((p) => [p.key, p]));
    const cells = batch.keys.map((k, idx) => {
      const p = presetMap.get(k) ?? TERRAIN_TILE_PRESETS[idx];
      return {
        cell: idx + 1,
        row: Math.floor(idx / 2) + 1,
        col: (idx % 2) + 1,
        key: p.key,
        terrain: p.desc,
      };
    });
    const negativeList = [
      'no world map, no continent, no zoomed-out landscape, no horizon, no sky, no multiple tiny biomes mixed inside one cell',
      'no text, no labels, no hex borders, no people, no soldiers, no horses, no UI frames, no watermarks',
    ];
    const compiledPrompt = [
      `A strictly aligned 2x2 grid sheet of 4 close-up square strategy RPG ground terrain tiles set in ${eraMeta.eraLabel}, 1:1 square.`,
      focus ? `Style note: ${focus}.` : '',
      `Top-left cell: macro close-up of ${cells[0].terrain}.`,
      `Top-right cell: macro close-up of ${cells[1].terrain}.`,
      `Bottom-left cell: macro close-up of ${cells[2].terrain}.`,
      `Bottom-right cell: macro close-up of ${cells[3].terrain}.`,
      `${styleText}, top-down slightly angled painterly tile material filling each square cell edge to edge, thin dark divider line between the 4 equal cells. No world map, no miniature mountains across a continent, no text, no units.`,
    ]
      .filter(Boolean)
      .join(' ');
    const jsonObject: Record<string, unknown> = {
      task: 'terrain_tile_grid_2x2',
      era: eraMeta.eraLabel,
      domain: eraDomain,
      grid: { rows: 2, cols: 2, total: 4 },
      layout: {
        aspect_ratio: '1:1 square',
        resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
        framing: '4 equal square cells, each a macro close-up of one single terrain type filling its entire cell',
        divider: 'thin uniform dark line separating the 4 quadrants',
      },
      cells,
      style: {
        medium: `painterly strategy game terrain tile set, ${styleText}`,
        lighting: brightMeta.lightingText,
      },
      constraints: { negative: negativeList },
      compiled_prompt: compiledPrompt,
    };
    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      gridSize: 2,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders: [],
      matchedTemplates: cells.map((c) => ({ id: c.key, label: c.key })),
    };
  }

  if (opts.kind === 'terrain_tile') {
    const preset =
      TERRAIN_TILE_PRESETS.find((p) => p.key === opts.terrainPreset) ?? TERRAIN_TILE_PRESETS[0];
    const tileDesc = focus || preset.desc;
    const negativeList = [
      'no world map, no continent, no zoomed-out miniature landscape, no horizon, no sky, no multiple biomes scattered across the image',
      'no text, no labels, no hex borders, no grid lines, no people, no soldiers, no horses, no UI frames, no watermarks',
    ];
    const compiledPrompt = [
      `Macro close-up of ONE single top-down slightly angled tactical strategy game terrain tile filling the entire square frame, ${eraMeta.eraLabel}.`,
      `Single uniform subject filling 100% of the canvas: ${tileDesc}.`,
      `${styleText}, seamless painterly ground texture, muted readable tones so unit sprites stand out clearly.`,
      `No world map, no zoomed-out terrain vista, no text, no borders, no units.`,
    ].join(' ');
    const jsonObject: Record<string, unknown> = {
      task: 'single_terrain_tile_macro',
      era: eraMeta.eraLabel,
      domain: eraDomain,
      tile_key: preset.key,
      terrain_subject: tileDesc,
      layout: {
        aspect_ratio: '1:1 square',
        resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
        zoom: 'close-up single tile texture filling 100% of the frame',
        perspective: 'top-down slightly angled tactical tile',
      },
      style: {
        medium: `painterly strategy map tile, ${styleText}`,
        lighting: brightMeta.lightingText,
      },
      constraints: { negative: negativeList },
      compiled_prompt: compiledPrompt,
    };
    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders: [],
      matchedTemplates: [{ id: preset.key, label: preset.key }],
    };
  }

  if (opts.kind === 'item_icons_4x4') {
    const eraItems = getIconItemsForEra(opts.era);
    const items = eraItems.map((entry, idx) => ({
      cell: idx + 1,
      row: Math.floor(idx / 4) + 1,
      col: (idx % 4) + 1,
      key: entry.key,
      item: entry.desc,
    }));
    const negativeList = [
      'no text, no letters, no numbers, no price tags, no UI borders inside cells, no watermarks',
      'no messy overlapping objects, no blurry low-detail smudges, no bright distracting backgrounds',
    ];
    const compiledPrompt = [
      `A clean 4x4 grid sheet of 16 distinct RPG equipment, item, and tactic icons set in ${eraMeta.eraLabel}, 1:1 square.`,
      focus ? `Theme focus: ${focus}.` : '',
      `Each cell contains one centered isolated painted icon on a uniform ${bgMeta.promptText}: ${eraItems.map((i) => i.desc).join(', ')}.`,
      `${styleText}, crisp readable silhouette, warm metallic and jewel accents, uniform padding inside every grid cell, no text or numbers.`,
    ]
      .filter(Boolean)
      .join(' ');
    const jsonObject: Record<string, unknown> = {
      task: 'item_and_tactic_icon_grid_4x4',
      era: eraMeta.eraLabel,
      domain: eraDomain,
      grid: { rows: 4, cols: 4, total: 16 },
      ...(focus ? { custom_focus: focus } : {}),
      layout: {
        aspect_ratio: '1:1 square',
        resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
        framing: 'one centered icon per equal cell with generous dark margin',
      },
      style: {
        medium: `detailed painted RPG icon sheet, ${styleText}`,
        background: bgMeta.promptText,
        lighting: 'crisp studio rim lighting for small-size 128px readability',
      },
      items,
      constraints: { negative: negativeList },
      compiled_prompt: compiledPrompt,
    };
    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      gridSize: 4,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders: [],
      matchedTemplates: eraItems.map((i) => ({ id: i.key, label: i.key })),
    };
  }

  if (opts.kind === 'scene_backdrop') {
    const preset =
      SCENE_BACKDROP_PRESETS.find((p) => p.key === opts.scenePreset) ?? SCENE_BACKDROP_PRESETS[0];
    const presetScene =
      eraDomain === 'space' ? preset.space : eraDomain === 'naval' ? preset.naval : preset.land;
    const backdropDesc = focus || presetScene;
    const negativeList = [
      'people, characters, human figures, portraits, busts, faces, heroes, foreground soldiers',
      'dialogue box, text box, speech bubble, subtitle, UI, HUD, menu buttons, frame, border',
      'text, Japanese text, Chinese text, English letters, logos, watermarks, signature',
    ];
    // Pure environment description ONLY — sent as compiledPrompt (never raw JSON with negative tokens)
    const compiledPrompt = [
      `Wide cinematic 16:9 empty environment landscape painting set in ${eraMeta.eraLabel}.`,
      `Scene: ${backdropDesc}.`,
      `${brightMeta.lightingText}, ${styleText}, rich atmospheric depth, completely uninhabited empty scenery.`,
    ].join(' ');
    const jsonObject: Record<string, unknown> = {
      task: 'empty_environment_landscape',
      era: eraMeta.eraLabel,
      domain: eraDomain,
      scene: backdropDesc,
      layout: {
        aspect_ratio: '16:9 widescreen',
        resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
        composition: 'wide panoramic empty scenery, open foreground',
      },
      style: {
        medium: `painterly historical environment illustration, ${styleText}`,
        lighting: brightMeta.lightingText,
        atmosphere: brightMeta.tacticalToneText,
      },
      compiled_prompt: compiledPrompt,
    };
    return {
      kind: opts.kind,
      width: kindMeta.width,
      height: kindMeta.height,
      ratioLabel: kindMeta.ratioLabel,
      jsonObject,
      jsonText: JSON.stringify(jsonObject, null, 2),
      compiledPrompt,
      negativePrompt: negativeList.join(', '),
      matchedCommanders: [],
      matchedTemplates: [{ id: preset.key, label: preset.key }],
    };
  }

  // battle_cutin (21:9)
  const isSpaceCutin = eraDomain === 'space';
  const negativeList = [
    'no text, no calligraphy, no Chinese characters, no sound effect words, no borders, no UI bars, no watermarks',
    ...(isSpaceCutin
      ? ['no bright white background, no daytime blue sky, no terrestrial ground, no horses, no wooden ships, no parchment']
      : brightMeta.banBright
        ? ['no bright white background, no daytime blue sky, no modern artifacts']
        : ['no flat empty white background, no modern artifacts']),
  ];
  const cutinLighting = isSpaceCutin
    ? 'blinding emerald, cyan, and golden energy-beam discharges illuminating sleek metallic starship hulls in deep space'
    : brightMeta.cutinLightingText;
  const cutinBg = isSpaceCutin
    ? 'pitch-dark deep-space starfield and faint luminous cosmic nebula fading into black at left and right edges'
    : brightMeta.banBright
      ? bgMeta.promptText
      : 'atmospheric battle sky and billowing smoke';
  const cutinTexture = isSpaceCutin
    ? 'crisp metallic hull sheen, glowing plasma energy arcs, sharp cinematic space-opera light bloom'
    : 'bold impasto sparks, glowing embers, dramatic motion contrast';
  const compiledPrompt = [
    `A dramatic 21:9 ultra-wide cinematic battle cut-in illustration for ${eraMeta.eraLabel}.`,
    `Dynamic low-angle diagonal action thrusting left to right: ${eraMeta.cutinFocal}.`,
    `${eraMeta.cutinSupport}.`,
    focus ? `Specific action/unit focus: ${focus}.` : '',
    `${styleText}, ${cutinLighting}, ${cutinBg}, subtle vignette at left and right edges. No text, no UI, no watermarks.`,
  ]
    .filter(Boolean)
    .join(' ');

  const jsonObject: Record<string, unknown> = {
    task: 'battle_cutin_banner',
    era: eraMeta.eraLabel,
    domain: eraDomain,
    ...(focus ? { custom_focus: focus } : {}),
    layout: {
      aspect_ratio: '21:9 ultra-wide cinematic banner',
      resolution_hint: `${kindMeta.width}x${kindMeta.height}`,
      perspective: 'dynamic low-angle three-quarter cinematic action shot',
      composition: 'panoramic diagonal forward-thrusting action from left to right, subtle dark vignette fading at left and right edges',
    },
    style: {
      medium: styleText,
      lighting: cutinLighting,
      background: cutinBg,
      texture: cutinTexture,
    },
    subject_details: {
      focal_point: eraMeta.cutinFocal,
      supporting_elements: eraMeta.cutinSupport,
    },
    constraints: { negative: negativeList },
    compiled_prompt: compiledPrompt,
  };

  return {
    kind: opts.kind,
    width: kindMeta.width,
    height: kindMeta.height,
    ratioLabel: kindMeta.ratioLabel,
    jsonObject,
    jsonText: JSON.stringify(jsonObject, null, 2),
    compiledPrompt,
    negativePrompt: negativeList.join(', '),
    matchedCommanders: [],
  };
}

/** Build an LLM refinement prompt that customizes a baseline MOSS JSON per user's Chinese creative request. */
export function buildMossLlmRefinePrompt(opts: {
  baseResult: MossPromptBuildResult;
  customRequirement: string;
  projectTitle: string;
}): string {
  return [
    `你是一位專精 MOSS-Image (Qwen3.5 CLIP) 結構化提示詞的歷史遊戲美術總監。`,
    `請依據使用者的客製化需求，改寫下方的基準 MOSS JSON，輸出「完全相同頂層欄位結構」的嚴格合法 JSON（不要輸出 Markdown 圍欄或額外解釋）：`,
    `- 專案名稱：${opts.projectTitle}`,
    `- 素材類型：${opts.baseResult.kind}（尺寸 ${opts.baseResult.width}×${opts.baseResult.height}，比例 ${opts.baseResult.ratioLabel}）`,
    `- 使用者客製需求：${opts.customRequirement}`,
    `- 硬性規範：`,
    `  1. 必須維持深色低干擾背景優先（dark muted / obsidian / dark umber / deep navy），嚴禁亮白背景。`,
    `  2. 所有視覺描述欄位與 compiled_prompt 請以精準英文撰寫（MOSS 畫質最穩），嚴格保留 no text, no letters, no watermarks。`,
    `  3. 若是 4x4 或 3x3 頭像網格，每個 cell 都必須有獨一無二的年齡、五官、表情與服飾，絕不可重複，並同步更新 compiled_prompt 涵蓋所有格子。`,
    ``,
    `基準 MOSS JSON：`,
    opts.baseResult.jsonText,
  ].join('\n');
}
