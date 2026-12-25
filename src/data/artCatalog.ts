import type { DataPack, PresentationSkin } from '../types';

export interface BuiltInArtBackground {
  id: string;
  title: string;
  category: 'space' | 'naval' | 'land';
  recommendedSkin: PresentationSkin;
  description: string;
  uri: string;
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
}

/**
 * 8 high-resolution vector art battlefield backgrounds (zero external network, crisp at any zoom,
 * lightweight enough to bundle inside standalone offline HTML exports).
 */
export const ART_BACKGROUNDS: BuiltInArtBackground[] = [
  {
    id: 'bg_nebula_imperial',
    title: '費沙星域・紫金星雲海圖',
    category: 'space',
    recommendedSkin: 'space-opera',
    description: '深邃宇宙星雲、恆星光暈與星域座標經緯，適合銀河英雄傳說帝國與同盟戰役。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <defs>
          <radialGradient id="g1" cx="28%" cy="32%" r="55%">
            <stop offset="0%" stop-color="#3b2667" stop-opacity="0.72"/>
            <stop offset="55%" stop-color="#111936" stop-opacity="0.4"/>
            <stop offset="100%" stop-color="#040712" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="g2" cx="76%" cy="68%" r="48%">
            <stop offset="0%" stop-color="#854d0e" stop-opacity="0.42"/>
            <stop offset="50%" stop-color="#1e3a5f" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#040712" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="star" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#fff8dc" stop-opacity="1"/>
            <stop offset="35%" stop-color="#fcd34d" stop-opacity="0.55"/>
            <stop offset="100%" stop-color="#fcd34d" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="1600" height="900" fill="#040814"/>
        <rect width="1600" height="900" fill="url(#g1)"/>
        <rect width="1600" height="900" fill="url(#g2)"/>
        <g stroke="#60a5fa" stroke-opacity="0.11" stroke-width="1" fill="none">
          <circle cx="800" cy="450" r="180"/><circle cx="800" cy="450" r="340"/><circle cx="800" cy="450" r="520"/>
          <line x1="0" y1="450" x2="1600" y2="450"/><line x1="800" y1="0" x2="800" y2="900"/>
          <line x1="200" y1="0" x2="200" y2="900"/><line x1="500" y1="0" x2="500" y2="900"/>
          <line x1="1100" y1="0" x2="1100" y2="900"/><line x1="1400" y1="0" x2="1400" y2="900"/>
        </g>
        <circle cx="1220" cy="240" r="85" fill="url(#star)"/>
        <g fill="#e2e8f0" fill-opacity="0.82">
          <circle cx="140" cy="120" r="1.8"/><circle cx="290" cy="240" r="1.3"/><circle cx="430" cy="90" r="2.1"/>
          <circle cx="620" cy="180" r="1.4"/><circle cx="910" cy="110" r="1.9"/><circle cx="1050" cy="310" r="1.5"/>
          <circle cx="1380" cy="160" r="2.2"/><circle cx="1490" cy="410" r="1.4"/><circle cx="210" cy="680" r="1.9"/>
          <circle cx="480" cy="760" r="1.5"/><circle cx="740" cy="640" r="1.8"/><circle cx="990" cy="790" r="2.0"/>
          <circle cx="1310" cy="670" r="1.6"/><circle cx="1450" cy="820" r="1.9"/><circle cx="340" cy="490" r="1.3"/>
        </g>
      </svg>
    `),
  },
  {
    id: 'bg_nebula_corridor',
    title: '伊謝爾倫迴廊・液態青光星帶',
    category: 'space',
    recommendedSkin: 'space-opera',
    description: '高能粒子雲夾道與冷冽青藍星海，適合伊謝爾倫攻防戰與狹窄星域會戰。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <defs>
          <linearGradient id="corr" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0c4a6e" stop-opacity="0.72"/>
            <stop offset="28%" stop-color="#040b18" stop-opacity="0.95"/>
            <stop offset="72%" stop-color="#040b18" stop-opacity="0.95"/>
            <stop offset="100%" stop-color="#0c4a6e" stop-opacity="0.72"/>
          </linearGradient>
          <radialGradient id="fort" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.65"/>
            <stop offset="40%" stop-color="#0284c7" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#040b18" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="1600" height="900" fill="#030712"/>
        <rect width="1600" height="900" fill="url(#corr)"/>
        <ellipse cx="800" cy="450" rx="580" ry="200" fill="url(#fort)"/>
        <path d="M0 150 Q400 240 800 180 T1600 160" stroke="#38bdf8" stroke-opacity="0.22" stroke-width="2" fill="none"/>
        <path d="M0 750 Q400 660 800 720 T1600 740" stroke="#38bdf8" stroke-opacity="0.22" stroke-width="2" fill="none"/>
        <g fill="#bae6fd" fill-opacity="0.78">
          <circle cx="180" cy="320" r="1.6"/><circle cx="420" cy="410" r="2.0"/><circle cx="670" cy="290" r="1.4"/>
          <circle cx="960" cy="360" r="1.8"/><circle cx="1180" cy="470" r="2.1"/><circle cx="1410" cy="380" r="1.5"/>
          <circle cx="290" cy="590" r="1.7"/><circle cx="710" cy="610" r="1.5"/><circle cx="1290" cy="590" r="1.9"/>
        </g>
      </svg>
    `),
  },
  {
    id: 'bg_ocean_tsushima',
    title: '對馬海峽・深藍戰術海圖',
    category: 'naval',
    recommendedSkin: 'default',
    description: '深邃海藍漸層、細膩海浪紋理與古典羅盤海圖刻度，適合對馬、日德蘭與大艦巨砲海戰。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <defs>
          <linearGradient id="sea" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0a2540"/>
            <stop offset="50%" stop-color="#0f3554"/>
            <stop offset="100%" stop-color="#071c30"/>
          </linearGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#sea)"/>
        <g stroke="#7dd3fc" stroke-opacity="0.1" stroke-width="1" fill="none">
          <path d="M0 180 Q200 160 400 180 T800 180 T1200 180 T1600 180"/>
          <path d="M0 360 Q200 340 400 360 T800 360 T1200 360 T1600 360"/>
          <path d="M0 540 Q200 520 400 540 T800 540 T1200 540 T1600 540"/>
          <path d="M0 720 Q200 700 400 720 T800 720 T1200 720 T1600 720"/>
          <circle cx="1360" cy="720" r="90"/><circle cx="1360" cy="720" r="65"/>
          <line x1="1360" y1="610" x2="1360" y2="830"/><line x1="1250" y1="720" x2="1470" y2="720"/>
        </g>
        <g stroke="#bae6fd" stroke-opacity="0.08" stroke-width="1">
          <line x1="0" y1="450" x2="1600" y2="450"/><line x1="800" y1="0" x2="800" y2="900"/>
        </g>
      </svg>
    `),
  },
  {
    id: 'bg_ocean_sunset',
    title: '大東溝黃海・暮色殘陽海域',
    category: 'naval',
    recommendedSkin: 'default',
    description: '黃昏赤金雲霞映照深藍海面，重現甲午黃海海戰與大西洋追擊戰的悲壯氛圍。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <defs>
          <radialGradient id="sun" cx="72%" cy="22%" r="58%">
            <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.45"/>
            <stop offset="42%" stop-color="#7c2d12" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#0b1d33" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="1600" height="900" fill="#0b1d33"/>
        <rect width="1600" height="900" fill="url(#sun)"/>
        <g stroke="#fde68a" stroke-opacity="0.11" stroke-width="1.2" fill="none">
          <path d="M0 240 Q260 220 520 240 T1040 240 T1600 240"/>
          <path d="M0 480 Q260 460 520 480 T1040 480 T1600 480"/>
          <path d="M0 700 Q260 680 520 700 T1040 700 T1600 700"/>
        </g>
      </svg>
    `),
  },
  {
    id: 'bg_parchment_east',
    title: '東方古戰圖・水墨宣紙山河',
    category: 'land',
    recommendedSkin: 'parchment',
    description: '淡雅宣紙底色配水墨遠山與兵書方格，適合唐初虎牢關、明末寧遠與日本戰國會戰。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <defs>
          <linearGradient id="inkpaper" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#3c352a"/>
            <stop offset="50%" stop-color="#2e2920"/>
            <stop offset="100%" stop-color="#231f19"/>
          </linearGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#inkpaper)"/>
        <path d="M0 680 Q240 520 480 620 T980 580 T1600 660 L1600 900 L0 900 Z" fill="#181510" fill-opacity="0.48"/>
        <path d="M0 240 Q320 140 680 210 T1320 170 T1600 230 L1600 0 L0 0 Z" fill="#181510" fill-opacity="0.35"/>
        <g stroke="#d6c5a3" stroke-opacity="0.1" stroke-width="1">
          <line x1="0" y1="300" x2="1600" y2="300"/><line x1="0" y1="600" x2="1600" y2="600"/>
          <line x1="400" y1="0" x2="400" y2="900"/><line x1="800" y1="0" x2="800" y2="900"/>
          <line x1="1200" y1="0" x2="1200" y2="900"/>
        </g>
      </svg>
    `),
  },
  {
    id: 'bg_parchment_europe',
    title: '歐陸兵棋・古典等高線戰圖',
    category: 'land',
    recommendedSkin: 'parchment',
    description: '古典參謀部等高線與羅盤玫瑰，適合拿破崙奧斯特利茨、滑鐵盧與普法戰爭。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <rect width="1600" height="900" fill="#2a2d24"/>
        <g stroke="#d4c79c" stroke-opacity="0.16" stroke-width="1.3" fill="none">
          <ellipse cx="780" cy="440" rx="220" ry="140"/>
          <ellipse cx="780" cy="440" rx="340" ry="220"/>
          <ellipse cx="780" cy="440" rx="480" ry="310"/>
          <ellipse cx="1320" cy="240" rx="180" ry="120"/>
          <ellipse cx="260" cy="680" rx="210" ry="130"/>
        </g>
        <g stroke="#e5dcc2" stroke-opacity="0.09" stroke-width="1">
          <line x1="0" y1="450" x2="1600" y2="450"/><line x1="800" y1="0" x2="800" y2="900"/>
        </g>
      </svg>
    `),
  },
  {
    id: 'bg_savanna_zulu',
    title: '納塔爾草原・赤土高地戰場',
    category: 'land',
    recommendedSkin: 'default',
    description: '溫暖赤土、乾燥草坡與等高線輪廓，適合英國祖魯戰爭羅克渡口與荒野防禦戰。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <defs>
          <radialGradient id="sav" cx="50%" cy="45%" r="65%">
            <stop offset="0%" stop-color="#5c3d24"/>
            <stop offset="65%" stop-color="#3b2818"/>
            <stop offset="100%" stop-color="#24180f"/>
          </radialGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#sav)"/>
        <g stroke="#f59e0b" stroke-opacity="0.12" stroke-width="1.2" fill="none">
          <ellipse cx="520" cy="450" rx="210" ry="160"/>
          <ellipse cx="520" cy="450" rx="330" ry="250"/>
          <path d="M0 780 Q500 710 1000 770 T1600 740"/>
        </g>
      </svg>
    `),
  },
  {
    id: 'bg_deep_orbit',
    title: '木衛三深空・巨行星大氣弧光',
    category: 'space',
    recommendedSkin: 'default',
    description: '深空藍光行星地平線、軌道環線與星塵，適合原生牛頓慣性星海艦隊戰。',
    uri: svgDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">
        <defs>
          <radialGradient id="planet" cx="50%" cy="135%" r="85%">
            <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.55"/>
            <stop offset="35%" stop-color="#1e3a8a" stop-opacity="0.3"/>
            <stop offset="62%" stop-color="#020617" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="1600" height="900" fill="#020617"/>
        <rect width="1600" height="900" fill="url(#planet)"/>
        <ellipse cx="800" cy="1160" rx="920" ry="420" fill="none" stroke="#38bdf8" stroke-opacity="0.32" stroke-width="2.5"/>
        <g fill="#e0f2fe" fill-opacity="0.78">
          <circle cx="190" cy="140" r="1.7"/><circle cx="480" cy="210" r="1.4"/><circle cx="760" cy="110" r="2.0"/>
          <circle cx="1120" cy="170" r="1.6"/><circle cx="1390" cy="260" r="2.1"/><circle cx="940" cy="320" r="1.3"/>
        </g>
      </svg>
    `),
  },
];

export function applyBuiltInArtBackground(
  pack: DataPack,
  bgId: string,
  targetScenarioId: string = 'default',
): BuiltInArtBackground | null {
  const art = ART_BACKGROUNDS.find((a) => a.id === bgId);
  if (!art) return null;
  pack.assets = {
    ...(pack.assets ?? {}),
    [art.id]: {
      id: art.id,
      kind: 'background',
      uri: art.uri,
      mimeType: 'image/svg+xml',
      source: 'inline',
      label: art.title,
    },
  };
  const key = targetScenarioId || 'default';
  pack.presentation = {
    ...(pack.presentation ?? {}),
    ...(key === 'default'
      ? { skin: art.recommendedSkin === 'default' ? undefined : art.recommendedSkin }
      : {}),
    backgrounds: {
      ...(pack.presentation?.backgrounds ?? {}),
      [key]: art.id,
    },
  };
  return art;
}
