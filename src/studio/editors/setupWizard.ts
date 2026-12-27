import type {
  CampaignChapterSpec,
  CommanderSpec,
  DataPack,
  ObjectiveConfig,
  ScenarioConfig,
  ScenarioUnitSpawn,
} from '../../types';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION, parseDataPack } from '../../engine/forgeStore';
import { clearChildren, h } from '../../ui/dom';
import { computePackDiff, runAiDraftWithRepair, type AiDraftResult } from '../aiWriter';
import { runCampaignQualityAudit } from '../campaignSkill';
import {
  fetchCsContext,
  fetchCsKbs,
  fetchNsBookContext,
  fetchNsBooks,
  type CsKbBrief,
  type NsBookBrief,
} from '../integrations';
import { fetchLlmConfig } from './llmSettingsEditor';
import type { RunningJobHandle } from '../jobsPanel';
import type { StudioServiceEndpoints } from '../services';

export interface SetupWizardContext {
  pack: DataPack;
  endpoints: StudioServiceEndpoints;
  onApplyPack: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onStartJob?: (title: string, detail: string) => RunningJobHandle;
  onToast: (msg: string) => void;
}

export interface WizardAnswers {
  projectTitle: string;
  era: string;
  blueFaction: string;
  redFaction: string;
  blueFleetCmd: string;
  redFleetCmd: string;
  blueDivCmds: string;
  redDivCmds: string;
  shellMode: 'space_opera_land' | 'native';
  chapterCount: number;
  tone: 'mixed' | 'blitz' | 'underdog' | 'defense';
  chapterTitlesText: string;
  extraNotes: string;
  knowledgeBase: string;
  kbSourceLabel: string;
}

const LOGH_EMPIRE_KB_SAMPLE = [
  '【參考資料庫：銀河英雄傳說・銀河帝國軍（羅嚴克拉姆元帥府）戰役史】',
  '主視角陣營：銀河帝國軍（羅嚴克拉姆元帥府）',
  '主要敵方：自由行星同盟軍（第2、4、6、13 艦隊）／門閥貴族聯合軍',
  '帝國總司令：萊因哈特·馮·羅嚴克拉姆、齊格飛·吉爾菲艾斯',
  '帝國名將：沃夫岡·米達麥亞（疾風之狼）、奧斯卡·馮·羅嚴塔爾（金銀妖瞳）、弗里茲·約瑟夫·畢典菲爾特（黑色槍騎兵）、奈特哈爾·繆拉（鐵壁）、阿達爾貝特·馮·法倫海特、恩斯特·梅克林格',
  '經典 5 場戰役脈絡：',
  '1. 亞斯提星域會戰：以兩萬艘劣勢兵力採各個擊破戰術，迅速擊破同盟第4、第6艦隊並壓迫第2艦隊。',
  '2. 亞姆立札星域會戰：誘敵深入焦土補給線後展開總反攻，吉爾菲艾斯繞背奇襲包圍同盟遠征軍。',
  '3. 利普修達特戰役（亞姆立札後帝國內戰）：討伐門閥貴族聯合軍，米達麥亞疾風突襲奪取關鍵要點。',
  '4. 蘭提馬里歐星域會戰：帝國雙璧正面迎戰比克古同盟正規軍，完成兩翼包夾。',
  '5. 巴米利恩星域會戰：萊因哈特親率本隊與楊威利正面對決，堅守至鐵壁繆拉與雙璧援軍合圍。',
].join('\n');

function splitNames(raw: string): string[] {
  return raw
    .split(/[、,，\n/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Generates a complete, Skill-compliant multi-chapter campaign draft directly from the Wizard's
 * mounted knowledge base and interview answers (works 100% offline without an LLM, and also serves
 * as a structured baseline that users can refine in Commanders / Deployment / Campaigns tabs).
 */
export function buildWizardStructuredDraft(basePack: DataPack, ans: WizardAnswers): DataPack {
  const next = cloneDataPack(basePack);
  next.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  next.rules.title = ans.projectTitle.trim() || next.rules.title;
  next.rules.subtitle = `${ans.blueFaction} vs ${ans.redFaction} · ${ans.chapterCount} 場連續戰役`;

  // 1. Shell & TermPack
  const termId = `wizard_${Date.now().toString(36).slice(-4)}`;
  next.termPacks = {
    ...(next.termPacks ?? {}),
    [termId]: {
      id: termId,
      name: `${next.rules.title}・用語包`,
      factions: {
        blue: ans.blueFaction.trim() || '我方主力',
        red: ans.redFaction.trim() || '敵方主力',
      },
      ui: {
        battleTitle: next.rules.title,
      },
    },
  };
  if (ans.shellMode === 'space_opera_land') {
    next.presentation = { ...(next.presentation ?? {}), skin: 'space-opera', termPackId: termId };
    next.rules.distanceUnit = 'ls';
    next.rules.distanceScale = 0.002;
    next.rules.divisionSpacing = Math.max(320, next.rules.divisionSpacing || 340);
    next.rules.exponentialHitFalloff = next.rules.exponentialHitFalloff ?? 1.75;
    next.rules.overlapBrawlEnabled = true;
  } else {
    next.presentation = { ...(next.presentation ?? {}), termPackId: termId };
  }

  // 2. Dual-tier Commanders (Fleet + Division + Average fallbacks)
  const commanders: Record<string, CommanderSpec> = {};
  const blueFleetId = 'cmd_wiz_blue_fleet';
  const redFleetId = 'cmd_wiz_red_fleet';
  commanders[blueFleetId] = {
    id: blueFleetId,
    name: ans.blueFleetCmd.trim() || `${ans.blueFaction}總司令`,
    title: '艦隊總司令',
    tier: 'fleet',
    faction: 'blue',
    leadership: 94,
    command: 94,
    attack: 92,
    defense: 90,
    mobility: 92,
    melee: 86,
  };
  commanders[redFleetId] = {
    id: redFleetId,
    name: ans.redFleetCmd.trim() || `${ans.redFaction}總司令`,
    title: '敵軍總司令',
    tier: 'fleet',
    faction: 'red',
    leadership: 92,
    command: 92,
    attack: 90,
    defense: 90,
    mobility: 90,
    melee: 85,
  };

  const blueDivNames = splitNames(ans.blueDivCmds);
  const redDivNames = splitNames(ans.redDivCmds);
  const blueDivIds: string[] = [];
  const redDivIds: string[] = [];

  blueDivNames.forEach((name, i) => {
    const id = `cmd_wiz_bdiv_${i + 1}`;
    blueDivIds.push(id);
    commanders[id] = {
      id,
      name,
      title: '主力分艦隊司令',
      tier: 'division',
      faction: 'blue',
      leadership: 85 + (i % 3) * 3,
      command: 86 + ((i + 1) % 3) * 3,
      attack: 88 - (i % 2) * 3,
      defense: 82 + (i % 3) * 3,
      mobility: 86 + (i % 2) * 5,
      melee: 84 + (i % 3) * 2,
    };
  });
  redDivNames.forEach((name, i) => {
    const id = `cmd_wiz_rdiv_${i + 1}`;
    redDivIds.push(id);
    commanders[id] = {
      id,
      name,
      title: '敵方分艦隊司令',
      tier: 'division',
      faction: 'red',
      leadership: 82 + (i % 3) * 3,
      command: 83 + ((i + 1) % 3) * 3,
      attack: 84 - (i % 2) * 2,
      defense: 82 + (i % 3) * 3,
      mobility: 82 + (i % 2) * 4,
      melee: 80 + (i % 3) * 3,
    };
  });

  // Always include baseline 70 average commanders per Skill rules
  commanders.cmd_wiz_avg_blue = {
    id: 'cmd_wiz_avg_blue',
    name: `${ans.blueFaction}標準分隊司令`,
    title: '平均型將領',
    tier: 'division',
    faction: 'blue',
    leadership: 70,
    command: 70,
    attack: 70,
    defense: 70,
    mobility: 70,
    melee: 70,
  };
  commanders.cmd_wiz_avg_red = {
    id: 'cmd_wiz_avg_red',
    name: `${ans.redFaction}標準分隊司令`,
    title: '平均型將領',
    tier: 'division',
    faction: 'red',
    leadership: 70,
    command: 70,
    attack: 70,
    defense: 70,
    mobility: 70,
    melee: 70,
  };
  next.commanders = commanders;

  // 3. Scenarios & Chapters (world-centered positive coords, safe >= 2.8x unitLen spacing)
  const count = Math.max(1, Math.min(7, Math.round(ans.chapterCount || 5)));
  const rawTitles = ans.chapterTitlesText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const tplList = Object.values(next.templates);
  const mainTpl = tplList[0]?.templateId ?? Object.keys(next.templates)[0];
  const heavyTpl = tplList[1]?.templateId ?? mainTpl;
  const fastTpl = tplList[2]?.templateId ?? mainTpl;
  const avgLen =
    tplList.length > 0
      ? tplList.reduce((acc, t) => acc + Math.max(t.geometry.baseLength, t.geometry.baseWidth), 0) / tplList.length
      : 120;

  const worldW = next.rules.worldWidth;
  const worldH = next.rules.worldHeight;
  const cx = Math.round(worldW / 2);
  const cy = Math.round(worldH / 2);
  const sepY = Math.round(Math.max(avgLen * 3.1, 340));
  const sepX = Math.round(Math.max(avgLen * 2.9, 320));
  const halfGap = Math.round(Math.min(worldW * 0.22, Math.max(avgLen * 10, 1100)));

  const scenarios: ScenarioConfig[] = [];
  const chapters: CampaignChapterSpec[] = [];

  for (let i = 0; i < count; i++) {
    const chNum = i + 1;
    const chTitle = rawTitles[i] || `第 ${chNum} 章：${ans.projectTitle} 會戰 #${chNum}`;
    const scenId = `wiz_ch${chNum}_${Date.now().toString(36).slice(-3)}`;

    // Pick varied objectives per Skill rules
    const objMode =
      ans.tone === 'blitz'
        ? i % 2 === 0
          ? 'destroy_flagship'
          : 'eliminate'
        : ans.tone === 'defense'
          ? i % 2 === 0
            ? 'hold_point'
            : 'escort'
          : (['escort', 'hold_point', 'eliminate', 'destroy_flagship', 'hold_point'] as const)[i % 5];

    const objectives: ObjectiveConfig[] = [];
    if (objMode === 'escort') {
      objectives.push({
        id: `${scenId}_escort`,
        kind: 'escort',
        label: `突破敵軍側翼，護送核心分隊抵達右下方戰略點`,
        faction: 'blue',
        unitTag: 'retreat_core',
        x: Math.round(cx + halfGap * 0.82),
        y: Math.round(cy + sepY * 2.1),
        radius: Math.round(avgLen * 3),
      });
      objectives.push({ id: `${scenId}_elim`, kind: 'eliminate', label: `擊潰${ans.redFaction}主力` });
    } else if (objMode === 'hold_point') {
      objectives.push({
        id: `${scenId}_hold`,
        kind: 'hold_point',
        label: `死守中央戰略航道 45 秒`,
        faction: 'blue',
        x: cx,
        y: cy,
        radius: Math.round(avgLen * 3.2),
        holdSec: 45,
      });
      objectives.push({ id: `${scenId}_elim`, kind: 'eliminate', label: `擊潰${ans.redFaction}進攻群` });
    } else if (objMode === 'destroy_flagship') {
      objectives.push({
        id: `${scenId}_flagship`,
        kind: 'destroy_flagship',
        label: `集火擊破${ans.redFaction}總旗艦分隊`,
        faction: 'blue',
      });
    } else {
      objectives.push({
        id: `${scenId}_elim`,
        kind: 'eliminate',
        label: `各個擊破並殲滅${ans.redFaction}主力艦隊`,
      });
    }

    const blueCount = ans.tone === 'underdog' ? 5 : 6;
    const redCount = ans.tone === 'blitz' ? 5 : 6;
    const units: ScenarioUnitSpawn[] = [];

    for (let b = 0; b < blueCount; b++) {
      const row = b - (blueCount - 1) / 2;
      const colShift = b % 2 === 0 ? 0 : -sepX;
      const cmdId = blueDivIds[b % Math.max(1, blueDivIds.length)] ?? 'cmd_wiz_avg_blue';
      const cmdName = commanders[cmdId]?.name;
      units.push({
        id: `b${b + 1}`,
        name: b === 0 ? `${ans.blueFaction}旗艦本隊` : cmdName && b < blueDivIds.length ? `${cmdName}分艦隊` : `${ans.blueFaction}第 ${b + 1} 分隊`,
        faction: 'blue',
        templateId: b === 0 ? heavyTpl : b >= blueCount - 2 ? fastTpl : mainTpl,
        divisionId: b < 3 ? 'b_core' : 'b_wing',
        divisionName: b < 3 ? `${ans.blueFaction}主力本隊` : `${ans.blueFaction}側翼機動群`,
        x: Math.round(Math.max(avgLen * 2, cx - halfGap + colShift)),
        y: Math.round(Math.max(avgLen * 2, Math.min(worldH - avgLen * 2, cy + row * sepY))),
        angleDeg: 0,
        commanderId: cmdId,
        tag: b === 0 ? 'retreat_core' : undefined,
      });
    }

    for (let r = 0; r < redCount; r++) {
      const row = r - (redCount - 1) / 2;
      const colShift = r % 2 === 0 ? 0 : sepX;
      const cmdId = redDivIds[r % Math.max(1, redDivIds.length)] ?? 'cmd_wiz_avg_red';
      const cmdName = commanders[cmdId]?.name;
      units.push({
        id: `r${r + 1}`,
        name: r === 0 ? `${ans.redFaction}旗艦本隊` : cmdName && r < redDivIds.length ? `${cmdName}分艦隊` : `${ans.redFaction}第 ${r + 1} 分隊`,
        faction: 'red',
        templateId: r === 0 ? heavyTpl : r >= redCount - 2 ? fastTpl : mainTpl,
        divisionId: r < 3 ? 'r_core' : 'r_wing',
        divisionName: r < 3 ? `${ans.redFaction}主力本隊` : `${ans.redFaction}翼衛群`,
        x: Math.round(Math.min(worldW - avgLen * 2, cx + halfGap + colShift)),
        y: Math.round(Math.max(avgLen * 2, Math.min(worldH - avgLen * 2, cy + row * sepY))),
        angleDeg: 180,
        commanderId: cmdId,
      });
    }

    const briefing = `${chTitle}：${ans.blueFaction}（總司令：${commanders[blueFleetId].name}）對陣${ans.redFaction}（總司令：${commanders[redFleetId].name}）。主要目標：${objectives[0].label}。`;
    scenarios.push({
      id: scenId,
      name: chTitle,
      era: ans.era.trim() || '自訂戰役紀元',
      description: briefing,
      domain: next.rules.domain,
      fleetCommanders: { blue: blueFleetId, red: redFleetId },
      terrain: [],
      timeLimitSec: 420,
      objectives,
      units,
    });

    chapters.push({
      id: `ch_${chNum}`,
      title: chTitle,
      scenarioId: scenId,
      unlockAfter: i > 0 ? [`ch_${chNum - 1}`] : undefined,
      briefing,
      debriefWin: `${ans.blueFaction}於「${chTitle}」達成戰略目標，士氣大振！`,
      debriefLose: `「${chTitle}」戰況失利，請重新檢討陣型與將領配置。`,
      seed: 79700 + chNum,
    });
  }

  next.scenarios = scenarios;
  next.campaigns = [
    {
      id: `camp_${Date.now().toString(36)}`,
      title: next.rules.title,
      subtitle: chapters.map((c) => c.title.replace(/^第\s*\d+\s*章[：:]?\s*/, '')).join(' → '),
      description:
        ans.extraNotes.trim() ||
        `${ans.blueFaction}主視角 ${count} 場連續戰役（資料來源：${ans.kbSourceLabel || '開戰訪談設定'}）。`,
      chapters,
    },
  ];
  return next;
}

export interface InterviewTurnResult {
  question: string;
  hint: string;
  options: string[];
  done: boolean;
  summary: string;
  extracted: Partial<WizardAnswers>;
}

interface InterviewMessage {
  role: 'ai' | 'user';
  text: string;
  hint?: string;
  options?: string[];
  stepLabel?: string;
}

interface OfflinePresetTemplate {
  key: string;
  label: string;
  projectTitle: string;
  era: string;
  blueFaction: string;
  redFaction: string;
  blueFleetCmd: string;
  redFleetCmd: string;
  blueDivCmds: string;
  redDivCmds: string;
  shellMode: 'space_opera_land' | 'native';
  tone: WizardAnswers['tone'];
  chapters: string[];
}

const OFFLINE_PRESETS: OfflinePresetTemplate[] = [
  {
    key: 'logh_empire',
    label: '銀河英雄傳說・銀河帝國軍（萊因哈特＋帝國雙璧）',
    projectTitle: '銀河英雄傳說：帝國軍戰役',
    era: '宇宙曆 796–799 年',
    blueFaction: '銀河帝國軍',
    redFaction: '自由行星同盟軍',
    blueFleetCmd: '萊因哈特·馮·羅嚴克拉姆',
    redFleetCmd: '楊威利',
    blueDivCmds: '米達麥亞、羅嚴塔爾、吉爾菲艾斯、畢典菲爾特、繆拉、法倫海特',
    redDivCmds: '比克古、阿典納瓦、費雪、伍蘭夫、波羅汀',
    shellMode: 'space_opera_land',
    tone: 'blitz',
    chapters: [
      '第一章：亞斯提星域會戰（各個擊破）',
      '第二章：亞姆立札星域會戰（大包圍殲滅）',
      '第三章：利普修達特會戰（疾風突襲）',
      '第四章：蘭提馬里歐星域會戰（帝國雙璧進擊）',
      '第五章：巴米利恩星域會戰（死守待援）',
      '第六章：迴廊之戰（突破狹口）',
      '第七章：濕婆星域決戰（最終決戰）',
    ],
  },
  {
    key: 'logh_alliance',
    label: '銀河英雄傳說・自由行星同盟軍（楊威利逆境突圍）',
    projectTitle: '銀河英雄傳說：同盟軍戰役',
    era: '宇宙曆 796–800 年',
    blueFaction: '自由行星同盟軍',
    redFaction: '銀河帝國軍',
    blueFleetCmd: '楊威利',
    redFleetCmd: '萊因哈特·馮·羅嚴克拉姆',
    blueDivCmds: '費雪、阿典納瓦、比克古、先寇布、波布蘭、卡介倫',
    redDivCmds: '米達麥亞、羅嚴塔爾、畢典菲爾特、繆拉、法倫海特、梅克林格',
    shellMode: 'space_opera_land',
    tone: 'underdog',
    chapters: [
      '第一章：亞斯提星域會戰（劣勢撤退保全）',
      '第二章：亞姆立札星域會戰（殿後掩護突圍）',
      '第三章：第八次伊謝爾倫攻防戰（要塞防禦）',
      '第四章：巴米利恩星域會戰（直取敵軍旗艦）',
      '第五章：馬爾・亞迪特星域會戰（最後尊嚴）',
      '第六章：迴廊之戰（奇襲消耗戰）',
      '第七章：伊謝爾倫再奪還（反攻作戰）',
    ],
  },
  {
    key: 'ww2_pacific',
    label: '二戰海戰・大艦巨砲決戰（太平洋主力艦隊）',
    projectTitle: '太平洋大艦巨砲海戰',
    era: '1941–1944 二戰海戰',
    blueFaction: '盟軍特遣艦隊',
    redFaction: '聯合艦隊主力',
    blueFleetCmd: '尼米茲上將',
    redFleetCmd: '山本五十六',
    blueDivCmds: '海爾賽、史普魯恩斯、李少將、金凱德、米契爾',
    redDivCmds: '南雲忠一、栗田健男、近藤信竹、小澤治三郎、西村祥治',
    shellMode: 'native',
    tone: 'mixed',
    chapters: [
      '第一章：珊瑚海前哨遭遇戰',
      '第二章：中途島主力決戰',
      '第三章：瓜達康納爾夜間砲戰',
      '第四章：菲律賓海防空攔截戰',
      '第五章：雷伊泰灣海峽總決戰',
      '第六章：蘇里高海峽伏擊戰',
      '第七章：沖繩海域最終護航戰',
    ],
  },
  {
    key: 'napoleonic',
    label: '近代歐陸陸戰・線列步騎砲會戰（拿破崙戰爭）',
    projectTitle: '歐陸帝國線列會戰',
    era: '1805–1815 拿破崙戰爭',
    blueFaction: '法蘭西帝國大軍',
    redFaction: '反法同盟聯軍',
    blueFleetCmd: '拿破崙・波拿巴',
    redFleetCmd: '威靈頓公爵',
    blueDivCmds: '達武、內伊、繆拉、拉納、馬塞納、蘇爾特',
    redDivCmds: '布呂歇爾、庫圖佐夫、卡爾大公、巴克萊、皮克頓',
    shellMode: 'native',
    tone: 'mixed',
    chapters: [
      '第一章：奧斯特利茨高地奪取戰',
      '第二章：耶拿—奧爾施泰特雙翼突襲',
      '第三章：弗里德蘭河畔包圍戰',
      '第四章：博羅季諾要塞攻防戰',
      '第五章：滑鐵盧最終決戰',
      '第六章：萊比錫諸國會戰',
      '第七章：瓦格拉姆砲兵決戰',
    ],
  },
];

const INTERVIEW_SYSTEM_PROMPT = [
  '你是 Battle-Forge 戰術戰役設計顧問，正在透過「一問一答互動式訪談」幫玩家從零規劃一套多章節戰役。',
  '全程使用繁體中文，語氣友善精簡，絕不要丟給玩家一堆填空題。',
  '你必須只輸出一個合法 JSON 物件（不要任何 markdown 圍欄或額外文字），結構如下：',
  '{',
  '  "question": "這次只問 1 個關鍵問題（1~2 句）",',
  '  "hint": "給新手的一句小提醒（可空字串）",',
  '  "options": ["具體可直接點擊的選項1", "選項2", "選項3"],',
  '  "done": false,',
  '  "summary": "若 done 為 true，用 2 句話總結已定案的戰役企劃",',
  '  "extracted": {',
  '    "projectTitle": "戰役專案標題（若已知）",',
  '    "era": "時代或紀元",',
  '    "blueFaction": "玩家扮演陣營",',
  '    "redFaction": "主要敵對陣營",',
  '    "blueFleetCmd": "我方總司令",',
  '    "redFleetCmd": "敵方總司令",',
  '    "blueDivCmds": "我方分艦隊將領（頓號分隔，4~6名）",',
  '    "redDivCmds": "敵方分艦隊將領（頓號分隔，4~6名）",',
  '    "shellMode": "space_opera_land 或 native",',
  '    "chapterCount": 5,',
  '    "tone": "mixed | blitz | underdog | defense",',
  '    "chapterTitles": ["第一章：...", "第二章：..."],',
  '    "extraNotes": "補充戰術重點"',
  '  }',
  '}',
  '規則：',
  '1. 若有提供背景資料庫，優先從資料庫提取勢力、將領與戰役名稱，直接做成選項讓玩家點選確認。',
  '2. 每次只問一個最關鍵的尚未決定的面向（順序：1.題材與玩家陣營 → 2.物理風格與外殼 → 3.核心將領與敵手 → 4.章節數與戰役脈絡 → 5.確認完成）。',
  '3. 當使用者已回答 4 輪以上、或要求立即彙整時，務必把 extracted 所有欄位補齊（包含完整 chapterTitles 陣列與雙方將領），並設 done: true。',
].join('\n');

/**
 * Tolerantly parses the LLM's JSON reply for one interactive interview turn.
 */
export function parseInterviewTurnResponse(raw: string): InterviewTurnResult | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }

  const options = Array.isArray(obj.options)
    ? obj.options.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 5)
    : [];
  const extRaw = obj.extracted && typeof obj.extracted === 'object' ? (obj.extracted as Record<string, unknown>) : {};
  const extracted: Partial<WizardAnswers> = {};

  const strField = (k: string): string | undefined => {
    const v = extRaw[k];
    if (typeof v !== 'string') return undefined;
    const t = v.trim();
    return t ? t : undefined;
  };
  if (strField('projectTitle')) extracted.projectTitle = strField('projectTitle');
  if (strField('era')) extracted.era = strField('era');
  if (strField('blueFaction')) extracted.blueFaction = strField('blueFaction');
  if (strField('redFaction')) extracted.redFaction = strField('redFaction');
  if (strField('blueFleetCmd')) extracted.blueFleetCmd = strField('blueFleetCmd');
  if (strField('redFleetCmd')) extracted.redFleetCmd = strField('redFleetCmd');
  if (strField('blueDivCmds')) extracted.blueDivCmds = strField('blueDivCmds');
  if (strField('redDivCmds')) extracted.redDivCmds = strField('redDivCmds');
  if (strField('extraNotes')) extracted.extraNotes = strField('extraNotes');

  if (extRaw.shellMode === 'space_opera_land' || extRaw.shellMode === 'native') {
    extracted.shellMode = extRaw.shellMode;
  }
  if (
    extRaw.tone === 'mixed' ||
    extRaw.tone === 'blitz' ||
    extRaw.tone === 'underdog' ||
    extRaw.tone === 'defense'
  ) {
    extracted.tone = extRaw.tone;
  }
  const chCount = Number(extRaw.chapterCount);
  if (Number.isFinite(chCount) && chCount >= 1 && chCount <= 7) {
    extracted.chapterCount = Math.round(chCount);
  }
  if (Array.isArray(extRaw.chapterTitles)) {
    const lines = extRaw.chapterTitles.map((x) => String(x ?? '').trim()).filter(Boolean);
    if (lines.length > 0) extracted.chapterTitlesText = lines.join('\n');
  } else if (strField('chapterTitlesText')) {
    extracted.chapterTitlesText = strField('chapterTitlesText');
  }

  return {
    question: String(obj.question ?? '').trim(),
    hint: String(obj.hint ?? '').trim(),
    options,
    done: Boolean(obj.done),
    summary: String(obj.summary ?? '').trim(),
    extracted,
  };
}

export function renderSetupWizard(container: HTMLElement, ctx: SetupWizardContext): void {
  const { pack, endpoints } = ctx;
  const term = pack.presentation?.termPackId ? pack.termPacks?.[pack.presentation.termPackId] : undefined;

  const answers: WizardAnswers = {
    projectTitle: pack.rules.title || '新戰役專案',
    era: pack.scenarios[0]?.era || '',
    blueFaction: term?.factions?.blue || '我方艦隊',
    redFaction: term?.factions?.red || '敵方艦隊',
    blueFleetCmd: '',
    redFleetCmd: '',
    blueDivCmds: '',
    redDivCmds: '',
    shellMode: pack.presentation?.skin === 'space-opera' ? 'space_opera_land' : 'native',
    chapterCount: 5,
    tone: 'mixed',
    chapterTitlesText: '',
    extraNotes: '',
    knowledgeBase: '',
    kbSourceLabel: '',
  };

  let nsBooks: NsBookBrief[] = [];
  let selectedNsBookId = '';
  let selectedProviderId = '';
  let draftPack: DataPack | null = null;
  let lastDraftMode: 'structured' | 'llm' = 'structured';
  let lastErrors: string[] = [];
  let appliedOnce = false;
  let csKbs: CsKbBrief[] = [];
  let selectedCsKbId = '';
  let csQuery = '';

  const csBox = h('div', { style: { marginTop: '8px' } });
  const nsBox = h('div', { style: { marginTop: '8px' } });
  const kbTextarea = h('textarea', {
    className: 'textarea',
    style: { minHeight: '110px', marginTop: '8px', fontSize: '12px' },
    placeholder: '可從上方掛載 NS 書庫、匯入 .md/.txt 檔，或直接貼上世界觀、勢力、將領與戰役列表…',
    value: answers.knowledgeBase,
    onInput: (e: Event) => {
      answers.knowledgeBase = (e.target as HTMLTextAreaElement).value;
    },
  }) as HTMLTextAreaElement;

  const kbStatusBadge = h('span', { className: 'studio-muted', style: { fontSize: '12px' } }, '尚未掛載外部資料庫（可直接填寫訪談或點下方按鈕掛載）');
  const previewBox = h('div', { style: { marginTop: '12px' } });
  const liveProgressBox = h('div', { style: { marginTop: '10px' } });
  const nextStepsBox = h('div', { style: { marginTop: '12px' } });
  let llmRunning = false;
  let llmLogs: string[] = [];

  const paintLiveProgress = () => {
    clearChildren(liveProgressBox);
    if (!llmRunning && llmLogs.length === 0) return;
    liveProgressBox.append(
      h(
        'div',
        {
          className: 'studio-card',
          style: {
            borderColor: llmRunning ? 'var(--accent)' : 'var(--line)',
            background: 'var(--bg-sunken)',
          },
        },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' } },
          h('strong', { style: { fontSize: '12.5px' } }, llmRunning ? '⏳ LLM 後台生成進行中（請稍候，約需 10–40 秒）' : '📋 最近一次 LLM 生成日誌'),
          h('span', { className: `chip ${llmRunning ? 'chip-accent' : ''}` }, llmRunning ? '執行中' : '已結束'),
        ),
        ...llmLogs.map((line) => h('div', { style: { fontSize: '12px', color: 'var(--fg-muted)', padding: '2px 0' } }, line)),
      ),
    );
  };

  const fileInput = h('input', {
    type: 'file',
    accept: '.md,.txt,.json,.yaml,.yml',
    style: { display: 'none' },
    onChange: async () => {
      const f = fileInput.files?.[0];
      fileInput.value = '';
      if (!f) return;
      try {
        const text = await f.text();
        answers.knowledgeBase = text.slice(0, 8000);
        answers.kbSourceLabel = `本機檔案：${f.name}`;
        kbTextarea.value = answers.knowledgeBase;
        kbStatusBadge.textContent = `✅ 已掛載本機參考檔「${f.name}」（${answers.knowledgeBase.length} 字）`;
        kbStatusBadge.style.color = 'var(--ok)';
        ctx.onToast(`已載入參考資料：${f.name}`);
      } catch (err) {
        ctx.onToast(`讀取檔案失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    },
  }) as HTMLInputElement;

  const paintCsBox = () => {
    clearChildren(csBox);
    if (csKbs.length === 0) return;
    const sel = h(
      'select',
      {
        className: 'select',
        style: { maxWidth: '280px' },
        onChange: (e: Event) => (selectedCsKbId = (e.target as HTMLSelectElement).value),
      },
      h('option', { value: '', selected: !selectedCsKbId ? true : undefined }, '（全部 CS 知識庫跨庫檢索）'),
      ...csKbs.map((k) =>
        h(
          'option',
          { value: k.id, selected: k.id === selectedCsKbId ? true : undefined },
          `${k.name}（${k.chunksCount > 0 ? `${k.filesCount} 檔 · ${k.chunksCount} 段` : '尚未索引'}）`,
        ),
      ),
    );
    csBox.append(
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        sel,
        h('input', {
          className: 'input',
          style: { width: '190px' },
          placeholder: '檢索關鍵字（留空取精華段落）',
          value: csQuery,
          onInput: (e: Event) => (csQuery = (e.target as HTMLInputElement).value),
        }),
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: async () => {
              ctx.onToast('正在從 Chat Studio 載入知識庫內容…');
              const res = await fetchCsContext(endpoints.csUrl, csQuery, selectedCsKbId);
              if (!res.ok) {
                ctx.onToast(res.error || '無法讀取 CS 知識庫內容');
                return;
              }
              const kbName = csKbs.find((k) => k.id === selectedCsKbId)?.name || csQuery || '跨庫檢索';
              answers.knowledgeBase = res.context;
              answers.kbSourceLabel = `CS 知識庫：${kbName}（${res.sources.join('＋')}）`;
              kbTextarea.value = answers.knowledgeBase;
              kbStatusBadge.textContent = `✅ 已掛載 CS 知識庫「${kbName}」（${res.sources.join('、')}，共 ${res.context.length} 字）`;
              kbStatusBadge.style.color = 'var(--ok)';
              ctx.onToast(`已掛載 CS 知識庫：${kbName}`);
            },
          },
          '📥 載入此 CS 知識庫',
        ),
      ),
    );
  };

  const paintNsBox = () => {
    clearChildren(nsBox);
    if (nsBooks.length === 0) return;
    const sel = h(
      'select',
      {
        className: 'select',
        style: { maxWidth: '280px' },
        onChange: (e: Event) => (selectedNsBookId = (e.target as HTMLSelectElement).value),
      },
      ...nsBooks.map((b) =>
        h('option', { value: b.id, selected: b.id === selectedNsBookId ? true : undefined }, `${b.name}（${b.chaptersWritten} 章）`),
      ),
    );
    nsBox.append(
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        sel,
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: async () => {
              const targetId = selectedNsBookId || nsBooks[0]?.id;
              if (!targetId) return;
              ctx.onToast('正在從 Novel Studio 讀取該書設定集與大綱…');
              const res = await fetchNsBookContext(endpoints.nsUrl, targetId);
              if (!res.ok) {
                ctx.onToast(res.error || '無法讀取該書內容');
                return;
              }
              const bookName = nsBooks.find((b) => b.id === targetId)?.name || targetId;
              answers.knowledgeBase = res.context;
              answers.kbSourceLabel = `NS 書庫：${bookName}（${res.sources.join('＋')}）`;
              kbTextarea.value = answers.knowledgeBase;
              kbStatusBadge.textContent = `✅ 已掛載 NS 書庫「${bookName}」（${res.sources.join('、')}，共 ${res.context.length} 字）`;
              kbStatusBadge.style.color = 'var(--ok)';
              ctx.onToast(`已掛載 NS 書庫：${bookName}`);
            },
          },
          '📥 載入此書設定集與大綱',
        ),
      ),
    );
  };

  const paintNextSteps = () => {
    clearChildren(nextStepsBox);
    if (!appliedOnce) return;
    nextStepsBox.append(
      h(
        'div',
        { className: 'studio-card', style: { borderColor: 'var(--ok)' } },
        h('h3', null, '🚀 預設戰役已建立！接下來像 NS 寫書一樣一步步往下細修：'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h('a', { className: 'btn btn-sm', href: '#/commanders' }, '② 微調雙層將領六圍'),
          h('a', { className: 'btn btn-sm', href: '#/deploy' }, '③ 視覺化畫布拖拉佈陣與目標區'),
          h('a', { className: 'btn btn-sm', href: '#/campaigns' }, '④ 編輯章節簡報與解鎖鏈'),
          h('a', { className: 'btn btn-sm', href: '#/media' }, '⑤ 美術背景與 BGM 配樂'),
          h('a', { className: 'btn btn-sm', href: '#/rules' }, '⑥ 調整外殼與物理參數'),
          h('a', { className: 'btn btn-primary btn-sm', href: '#/preview' }, '▶ 立即內嵌試玩'),
          h('a', { className: 'btn btn-sm', href: '#/export' }, '⬇ 匯出獨立雙擊遊戲'),
        ),
      ),
    );
  };

  const paintPreview = () => {
    clearChildren(previewBox);
    if (lastErrors.length > 0 && !draftPack) {
      previewBox.append(
        h(
          'div',
          { className: 'studio-card', style: { borderColor: 'var(--err)' } },
          h('h3', null, '草稿驗證未通過'),
          ...lastErrors.slice(0, 5).map((e) => h('div', { style: { fontSize: '12px', color: 'var(--err)' } }, `• ${e}`)),
        ),
      );
      return;
    }
    if (!draftPack) return;
    const diff = computePackDiff(pack, draftPack);
    const audit = runCampaignQualityAudit(draftPack);
    const cmdCount = Object.keys(draftPack.commanders ?? {}).length;

    previewBox.append(
      h(
        'div',
        { className: 'studio-card', style: { borderColor: 'var(--accent)' } },
        h(
          'h3',
          null,
          `✨ 預設戰役草案已生成（${lastDraftMode === 'llm' ? '本機 LLM ＋ Skill 驗證' : '離線結構化引擎'} · 品質稽核 ${audit.score} 分）`,
        ),
        h(
          'div',
          { style: { fontSize: '12.5px', lineHeight: '1.6', marginBottom: '8px' } },
          `將建立 ${draftPack.scenarios.length} 場戰役、${cmdCount} 位雙層將領、${draftPack.campaigns?.[0]?.chapters.length ?? 0} 章破關串聯，陣營為「${answers.blueFaction} vs ${answers.redFaction}」。`,
        ),
        h(
          'div',
          { style: { fontSize: '12px', color: 'var(--fg-muted)', marginBottom: '10px' } },
          `新增／更新劇本：${[...diff.addedScenarios, ...diff.updatedScenarios].slice(0, 6).join('、')}`,
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                if (!draftPack) return;
                ctx.onApplyPack(
                  draftPack,
                  '套用開戰精靈預設戰役',
                  `${draftPack.rules.title}（${draftPack.scenarios.length} 戰 / ${cmdCount} 將領）`,
                );
                appliedOnce = true;
                ctx.onToast(`已套用「${draftPack.rules.title}」預設戰役！可前往各分頁細修或直接試玩`);
                paintNextSteps();
              },
            },
            '✅ 確認套用為本專案預設戰役',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                draftPack = null;
                paintPreview();
              },
            },
            '放棄草稿',
          ),
        ),
      ),
    );
  };

  // Collapsible semantic-colored step card builder (info = KB, accent = Interview, ok = Generate)
  const stepOpen: Record<string, boolean> = { s1: true, s2: true, s3: true };
  const stepBodies: Record<string, HTMLElement> = {};
  const stepChevrons: Record<string, HTMLElement> = {};

  const makeStepCard = (
    key: 's1' | 's2' | 's3',
    tone: 'info' | 'accent' | 'ok',
    badgeText: string,
    titleText: string,
    bodyNodes: Array<HTMLElement | null>,
  ): HTMLElement => {
    const chev = h('span', { className: 'wizard-step-chev' }, '▾');
    stepChevrons[key] = chev;
    const body = h('div', { className: 'wizard-step-body' }, ...bodyNodes.filter((n): n is HTMLElement => n !== null));
    stepBodies[key] = body;

    const headBtn = h(
      'button',
      {
        type: 'button',
        className: 'wizard-step-head',
        'aria-expanded': 'true',
        onClick: () => {
          stepOpen[key] = !stepOpen[key];
          body.style.display = stepOpen[key] ? '' : 'none';
          chev.textContent = stepOpen[key] ? '▾' : '▸';
          headBtn.setAttribute('aria-expanded', String(stepOpen[key]));
        },
      },
      h('span', { className: `wizard-step-badge tone-${tone}` }, badgeText),
      h('span', { className: 'wizard-step-title' }, titleText),
      chev,
    );

    return h('div', { className: `studio-card wizard-step-card tone-${tone}` }, headBtn, body);
  };

  const setAllSteps = (open: boolean) => {
    for (const key of ['s1', 's2', 's3'] as const) {
      stepOpen[key] = open;
      if (stepBodies[key]) stepBodies[key].style.display = open ? '' : 'none';
      if (stepChevrons[key]) stepChevrons[key].textContent = open ? '▾' : '▸';
    }
  };

  // Step 1: Mount Knowledge Base (tone: info)
  const step1Card = makeStepCard(
    's1',
    'info',
    'STEP 1 · 資料庫',
    '掛載背景資料庫（仿 NS 開書設定集）',
    [
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: async () => {
              ctx.onToast(`正在連線 Chat Studio (${endpoints.csUrl}) 讀取知識庫清單…`);
              const res = await fetchCsKbs(endpoints.csUrl);
              if (!res.online || res.kbs.length === 0) {
                ctx.onToast(res.error || 'Chat Studio 未啟動或尚無知識庫（請確認 :8020）');
                return;
              }
              csKbs = res.kbs;
              const indexed = csKbs.find((k) => k.chunksCount > 0);
              selectedCsKbId = indexed ? indexed.id : csKbs[0].id;
              paintCsBox();
              ctx.onToast(`已讀取 CS 知識庫共 ${csKbs.length} 座，請選擇並載入內容`);
            },
          },
          '🧠 讀取 Chat Studio 知識庫（CS）',
        ),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: async () => {
              ctx.onToast(`正在連線 Novel Studio (${endpoints.nsUrl}) 讀取書庫清單…`);
              const res = await fetchNsBooks(endpoints.nsUrl);
              if (!res.online || res.books.length === 0) {
                ctx.onToast(res.error || 'Novel Studio 未啟動或書庫為空（可改用本機檔案匯入）');
                return;
              }
              nsBooks = res.books;
              selectedNsBookId = nsBooks[0].id;
              paintNsBox();
              ctx.onToast(`已讀取 NS 書庫共 ${nsBooks.length} 本書，請選擇並載入設定集`);
            },
          },
          '📚 讀取 Novel Studio 書庫（NS）',
        ),
        h('button', { className: 'btn btn-sm', onClick: () => fileInput.click() }, '📄 匯入本機參考檔（.md / .txt / .json）'),
        h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: () => {
              answers.knowledgeBase = LOGH_EMPIRE_KB_SAMPLE;
              answers.kbSourceLabel = '內建銀英帝國軍戰役史參考';
              kbTextarea.value = answers.knowledgeBase;
              kbStatusBadge.textContent = '✅ 已掛載「銀英傳：銀河帝國軍戰役史」參考資料庫（5 場戰役＋雙璧名將）';
              kbStatusBadge.style.color = 'var(--ok)';
              ctx.onToast('已載入銀英傳：帝國軍戰役參考資料庫');
            },
          },
          '⚡ 載入「銀英・帝國軍」範本資料庫',
        ),
        fileInput,
      ),
      csBox,
      nsBox,
      h('div', { style: { marginTop: '6px' } }, kbStatusBadge),
      kbTextarea,
    ],
  );

  // Step 2: Interactive Guided Interview (AI Chat OR Offline Step-by-Step + Collapsible Spec Drawer) (tone: accent)
  let interviewMode: 'idle' | 'ai' | 'offline' = 'idle';
  let interviewBusy = false;
  let interviewDone = false;
  let interviewRound = 0;
  let offlineStep = 0;
  let messages: InterviewMessage[] = [];
  let detailsOpen = false;

  const applyExtracted = (ext: Partial<WizardAnswers>) => {
    if (ext.projectTitle) answers.projectTitle = ext.projectTitle;
    if (ext.era) answers.era = ext.era;
    if (ext.blueFaction) answers.blueFaction = ext.blueFaction;
    if (ext.redFaction) answers.redFaction = ext.redFaction;
    if (ext.blueFleetCmd) answers.blueFleetCmd = ext.blueFleetCmd;
    if (ext.redFleetCmd) answers.redFleetCmd = ext.redFleetCmd;
    if (ext.blueDivCmds) answers.blueDivCmds = ext.blueDivCmds;
    if (ext.redDivCmds) answers.redDivCmds = ext.redDivCmds;
    if (ext.shellMode) answers.shellMode = ext.shellMode;
    if (ext.chapterCount) answers.chapterCount = ext.chapterCount;
    if (ext.tone) answers.tone = ext.tone;
    if (ext.chapterTitlesText) answers.chapterTitlesText = ext.chapterTitlesText;
    if (ext.extraNotes) answers.extraNotes = ext.extraNotes;
  };

  // Backing form inputs (tucked inside collapsible drawer; always synced with interview state)
  const inpTitle = h('input', { className: 'input', value: answers.projectTitle, onInput: (e: Event) => { answers.projectTitle = (e.target as HTMLInputElement).value; paintSummaryBar(); } }) as HTMLInputElement;
  const inpEra = h('input', { className: 'input', value: answers.era, onInput: (e: Event) => { answers.era = (e.target as HTMLInputElement).value; paintSummaryBar(); } }) as HTMLInputElement;
  const inpBlueFaction = h('input', { className: 'input', value: answers.blueFaction, onInput: (e: Event) => { answers.blueFaction = (e.target as HTMLInputElement).value; paintSummaryBar(); } }) as HTMLInputElement;
  const inpRedFaction = h('input', { className: 'input', value: answers.redFaction, onInput: (e: Event) => { answers.redFaction = (e.target as HTMLInputElement).value; paintSummaryBar(); } }) as HTMLInputElement;
  const inpBlueFleet = h('input', { className: 'input', value: answers.blueFleetCmd, onInput: (e: Event) => { answers.blueFleetCmd = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
  const inpRedFleet = h('input', { className: 'input', value: answers.redFleetCmd, onInput: (e: Event) => { answers.redFleetCmd = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
  const inpBlueDivs = h('input', { className: 'input', value: answers.blueDivCmds, onInput: (e: Event) => { answers.blueDivCmds = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
  const inpRedDivs = h('input', { className: 'input', value: answers.redDivCmds, onInput: (e: Event) => { answers.redDivCmds = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
  const selShell = h(
    'select',
    { className: 'select', onChange: (e: Event) => { answers.shellMode = (e.target as HTMLSelectElement).value as WizardAnswers['shellMode']; paintSummaryBar(); } },
    h('option', { value: 'space_opera_land', selected: answers.shellMode === 'space_opera_land' ? true : undefined }, '宇宙戰殼 × 陸戰陣列（星海圖＋光秒＋指數衰減＋貼身亂戰）'),
    h('option', { value: 'native', selected: answers.shellMode === 'native' ? true : undefined }, '維持目前專案原生領域設定'),
  ) as HTMLSelectElement;
  const selCount = h(
    'select',
    { className: 'select', style: { width: '96px' }, onChange: (e: Event) => { answers.chapterCount = Number((e.target as HTMLSelectElement).value) || 5; paintSummaryBar(); } },
    h('option', { value: '3' }, '3 場'),
    h('option', { value: '5', selected: true }, '5 場'),
    h('option', { value: '7' }, '7 場'),
  ) as HTMLSelectElement;
  const selTone = h(
    'select',
    { className: 'select', style: { flex: '1' }, onChange: (e: Event) => { answers.tone = (e.target as HTMLSelectElement).value as WizardAnswers['tone']; } },
    h('option', { value: 'mixed', selected: true }, '混合多目標（撤退／堅守／殲滅／斬首，推薦）'),
    h('option', { value: 'blitz' }, '強勢奇襲・各個擊破（攻勢節奏）'),
    h('option', { value: 'underdog' }, '以弱勝強・艱難突圍（逆境節奏）'),
    h('option', { value: 'defense' }, '陣地防禦・殿後堅守'),
  ) as HTMLSelectElement;
  const txtChapters = h('textarea', {
    className: 'textarea',
    style: { minHeight: '96px', fontSize: '12.5px' },
    value: answers.chapterTitlesText,
    onInput: (e: Event) => { answers.chapterTitlesText = (e.target as HTMLTextAreaElement).value; paintSummaryBar(); },
  }) as HTMLTextAreaElement;
  const inpExtra = h('input', {
    className: 'input',
    placeholder: '例如：強調雙翼包夾、最後一戰拖延等援軍…',
    value: answers.extraNotes,
    onInput: (e: Event) => { answers.extraNotes = (e.target as HTMLInputElement).value; },
  }) as HTMLInputElement;

  const syncFormInputs = () => {
    inpTitle.value = answers.projectTitle;
    inpEra.value = answers.era;
    inpBlueFaction.value = answers.blueFaction;
    inpRedFaction.value = answers.redFaction;
    inpBlueFleet.value = answers.blueFleetCmd;
    inpRedFleet.value = answers.redFleetCmd;
    inpBlueDivs.value = answers.blueDivCmds;
    inpRedDivs.value = answers.redDivCmds;
    selShell.value = answers.shellMode;
    selCount.value = String(answers.chapterCount);
    selTone.value = answers.tone;
    txtChapters.value = answers.chapterTitlesText;
    inpExtra.value = answers.extraNotes;
  };

  const chatBox = h('div', { className: 'interview-chat' });
  const summaryBar = h('div', { className: 'interview-summary-bar' });
  const detailsWrap = h('div', { className: 'interview-details-box', style: { display: 'none' } });
  const chatInput = h('input', {
    className: 'input',
    style: { flex: '1' },
    placeholder: '請先點上方「開始 AI 互動訪談」或「免 LLM 快速引導」，也可直接輸入想法…',
    onKeydown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void handleUserReply(chatInput.value);
      }
    },
  }) as HTMLInputElement;
  const sendBtn = h(
    'button',
    {
      className: 'btn btn-primary btn-sm',
      onClick: () => void handleUserReply(chatInput.value),
    },
    '送出回答',
  ) as HTMLButtonElement;
  const finalizeBtn = h(
    'button',
    {
      className: 'btn btn-sm',
      style: { display: 'none' },
      onClick: () => void requestAiInterviewTurn('請依目前討論直接幫我補齊所有剩餘將領與各章戰役標題，並完成企劃彙整。', true),
    },
    '✨ 立即彙整企劃',
  ) as HTMLButtonElement;

  const paintSummaryBar = () => {
    clearChildren(summaryBar);
    const chLines = answers.chapterTitlesText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length;
    const isReady = interviewDone || (chLines > 0 && Boolean(answers.blueFleetCmd));
    summaryBar.className = `interview-summary-bar${isReady ? ' is-ready' : ''}`;

    const summaryText = isReady
      ? `✅ 企劃就緒：${answers.projectTitle} ｜ ${answers.blueFaction} vs ${answers.redFaction} ｜ ${answers.chapterCount} 場（已排 ${chLines || answers.chapterCount} 章）`
      : `📋 目前企劃：${answers.projectTitle}（${answers.blueFaction} vs ${answers.redFaction}）— 進行上方訪談即可自動填妥將領與章節`;

    summaryBar.append(
      h('span', { style: { fontWeight: isReady ? '700' : '500' } }, summaryText),
      h(
        'button',
        {
          type: 'button',
          className: 'btn btn-sm',
          onClick: () => {
            detailsOpen = !detailsOpen;
            detailsWrap.style.display = detailsOpen ? '' : 'none';
            paintSummaryBar();
          },
        },
        detailsOpen ? '▾ 收合企劃細項' : '▸ 檢視／微調企劃細項（12 欄）',
      ),
    );
  };

  const paintChat = () => {
    clearChildren(chatBox);
    if (messages.length === 0) {
      chatBox.append(
        h(
          'div',
          { className: 'interview-empty' },
          h('strong', null, '不知道要填什麼？沒關係，用聊的或用點的就好！'),
          h('br'),
          '1. 點上方「💬 開始 AI 互動訪談」：AI 會先讀你步驟 1 掛載的資料庫，一次只問你 1 個問題並附上推薦選項，聊 3～5 句就自動填完所有將領與各章戰役。',
          h('br'),
          '2. 還沒設 API Key？點「⚡ 免 LLM 快速引導」：一題一題點選題材、外殼、章節數與調性，一樣 10 秒完成整套企劃。',
        ),
      );
    } else {
      messages.forEach((m, idx) => {
        const isLatestAi = m.role === 'ai' && idx === messages.length - 1;
        const msgEl = h(
          'div',
          { className: `interview-msg role-${m.role}` },
          m.stepLabel ? h('div', { className: 'interview-msg-meta' }, m.stepLabel) : null,
          h('div', { className: 'interview-bubble' }, m.text),
          m.hint ? h('div', { className: 'interview-hint' }, `💡 ${m.hint}`) : null,
          isLatestAi && m.options && m.options.length > 0 && !interviewDone
            ? h(
                'div',
                { className: 'interview-options' },
                ...m.options.map((opt) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'interview-opt-btn',
                      disabled: interviewBusy,
                      onClick: () => void handleUserReply(opt),
                    },
                    opt,
                  ),
                ),
              )
            : null,
        );
        chatBox.append(msgEl);
      });
      if (interviewBusy) {
        chatBox.append(
          h(
            'div',
            { className: 'interview-msg role-ai' },
            h('div', { className: 'interview-bubble', style: { opacity: '0.75' } }, '⏳ AI 顧問正在閱讀資料並思考下一個問題…'),
          ),
        );
      }
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    sendBtn.disabled = interviewBusy;
    chatInput.disabled = interviewBusy;
    finalizeBtn.style.display = interviewMode === 'ai' && !interviewDone && messages.length > 0 ? '' : 'none';
    finalizeBtn.disabled = interviewBusy;
    chatInput.placeholder = interviewDone
      ? '訪談已完成！可直接往下進 STEP 3 生成，或再補一句話微調…'
      : interviewMode === 'idle'
        ? '直接輸入你想做的戰役想法（例如：三國赤壁之戰 3 場），或點上方按鈕開始訪談…'
        : '點上方建議選項，或在這裡輸入你的回答後按 Enter…';
  };

  const requestAiInterviewTurn = async (userReply: string | null, forceFinalize = false) => {
    if (interviewBusy) return;
    interviewMode = 'ai';
    interviewBusy = true;
    interviewDone = false;
    if (userReply) {
      messages.push({ role: 'user', text: userReply, stepLabel: '你的回答' });
    }
    interviewRound += 1;
    paintChat();

    const job = ctx.onStartJob?.(
      `開戰訪談（第 ${interviewRound} 輪）`,
      forceFinalize ? '正在請 AI 彙整完整戰役企劃…' : '等待 AI 顧問提出下一題…',
    );

    const historyText = messages
      .map((m) => `${m.role === 'ai' ? '顧問' : '玩家'}：${m.text}`)
      .join('\n');
    const kbSnippet = answers.knowledgeBase.trim().slice(0, 3500);
    const prompt = [
      `目前第 ${interviewRound} 輪訪談（目標 4~5 輪完成）。${forceFinalize ? '【玩家要求本輪立即收尾，請補齊 extracted 所有欄位並設 done: true】' : ''}`,
      kbSnippet ? `【玩家在步驟 1 掛載的背景資料庫】\n${kbSnippet}` : '【步驟 1 尚未掛載背景資料庫，請依玩家回答與常見戰史／科幻題材提供具體選項】',
      `【目前已萃取的企劃欄位】\n${JSON.stringify({
        projectTitle: answers.projectTitle,
        era: answers.era,
        blueFaction: answers.blueFaction,
        redFaction: answers.redFaction,
        blueFleetCmd: answers.blueFleetCmd,
        redFleetCmd: answers.redFleetCmd,
        shellMode: answers.shellMode,
        chapterCount: answers.chapterCount,
        tone: answers.tone,
      })}`,
      historyText ? `【目前訪談對話紀錄】\n${historyText}` : '【這是開場第一題，請親切開場並問最關鍵的第一個問題（若資料庫已有題材，請直接問玩家想演哪一方／哪個時期）】',
    ].join('\n\n');

    try {
      const resp = await fetch('./api/ai/llm-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: selectedProviderId || undefined,
          systemPrompt: INTERVIEW_SYSTEM_PROMPT,
          prompt,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; content?: string; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      const parsed = parseInterviewTurnResponse(data.content || '');
      if (!parsed) {
        throw new Error('AI 回覆格式無法解析，請重試或改用「免 LLM 快速引導」');
      }
      applyExtracted(parsed.extracted);
      syncFormInputs();

      if (parsed.done || forceFinalize) {
        interviewDone = true;
        messages.push({
          role: 'ai',
          stepLabel: 'AI 企劃顧問 · 訪談完成',
          text:
            parsed.summary ||
            `企劃已完成！已為你整理好「${answers.projectTitle}」（${answers.blueFaction} vs ${answers.redFaction}，共 ${answers.chapterCount} 場），請直接前往下方 STEP 3 生成戰役底稿！`,
          hint: '如需微調將領或章節名稱，可點下方「檢視／微調企劃細項」。',
        });
        job?.finish('ok', `訪談完成：${answers.projectTitle}`);
        ctx.onToast('開戰訪談完成！所有企劃欄位已自動填妥，請前往 STEP 3 生成');
      } else {
        messages.push({
          role: 'ai',
          stepLabel: `AI 企劃顧問 · 第 ${Math.min(interviewRound, 5)} / 5 題`,
          text: parsed.question || '請問這套戰役你想主打哪一方陣營與風格？',
          hint: parsed.hint,
          options: parsed.options,
        });
        job?.finish('ok', `第 ${interviewRound} 題已送達`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      messages.push({
        role: 'ai',
        stepLabel: '連線提示',
        text: `無法連線至已選 LLM（${msg}）。\n你可以先點上方「⚡ 免 LLM 快速引導」直接點選完成，或前往設定頁檢查 API Key。`,
      });
      job?.finish('err', msg);
      ctx.onToast(`AI 訪談連線失敗：${msg}`);
    } finally {
      interviewBusy = false;
      paintSummaryBar();
      paintChat();
    }
  };

  const startOfflineInterview = () => {
    interviewMode = 'offline';
    interviewDone = false;
    offlineStep = 1;
    const kbHasLogh = /銀河|帝國|同盟|萊因哈特|楊威利/.test(answers.knowledgeBase);
    const orderedPresets = kbHasLogh
      ? OFFLINE_PRESETS
      : [...OFFLINE_PRESETS];
    messages = [
      {
        role: 'ai',
        stepLabel: '快速引導 · 第 1 / 4 題',
        text: kbHasLogh
          ? '我看到你步驟 1 掛載了銀河英雄傳說相關資料！請問這套戰役你想以哪一個世界觀與主視角開局？'
          : '先決定大方向就好！請問你想做哪一種題材與主視角的戰役？（也可以直接在下方輸入你自己的題材）',
        hint: '點選下方任一個選項，我會自動幫你配好對應的陣營、雙層將領與經典章節清單。',
        options: orderedPresets.map((p) => p.label),
      },
    ];
    paintChat();
    paintSummaryBar();
  };

  const handleOfflineReply = (reply: string) => {
    messages.push({ role: 'user', text: reply, stepLabel: '你的選擇' });

    if (offlineStep === 1) {
      const matched = OFFLINE_PRESETS.find((p) => p.label === reply || reply.includes(p.projectTitle));
      if (matched) {
        applyExtracted({
          projectTitle: matched.projectTitle,
          era: matched.era,
          blueFaction: matched.blueFaction,
          redFaction: matched.redFaction,
          blueFleetCmd: matched.blueFleetCmd,
          redFleetCmd: matched.redFleetCmd,
          blueDivCmds: matched.blueDivCmds,
          redDivCmds: matched.redDivCmds,
          shellMode: matched.shellMode,
          tone: matched.tone,
          chapterTitlesText: matched.chapters.slice(0, answers.chapterCount).join('\n'),
        });
      } else {
        answers.projectTitle = reply.slice(0, 32);
        answers.extraNotes = reply;
      }
      syncFormInputs();
      offlineStep = 2;
      messages.push({
        role: 'ai',
        stepLabel: '快速引導 · 第 2 / 4 題',
        text: `太棒了，我們就做「${answers.projectTitle}」！接下來請問要套用哪一種戰場外殼與物理底座？`,
        hint: '像銀英傳這類艦隊陣列對決推薦選「宇宙戰殼 × 陸戰陣列」。',
        options: [
          '宇宙戰殼 × 陸戰陣列（星海圖＋光秒＋指數命中衰減＋貼身亂戰）',
          '維持目前專案原生領域（海戰／陸戰／牛頓宇宙）',
        ],
      });
    } else if (offlineStep === 2) {
      answers.shellMode = reply.includes('原生') ? 'native' : 'space_opera_land';
      syncFormInputs();
      offlineStep = 3;
      messages.push({
        role: 'ai',
        stepLabel: '快速引導 · 第 3 / 4 題',
        text: '這套戰役你預計規劃幾場連續關卡？',
        hint: '5 場最剛好，破關模式約 30–45 分鐘可完整體驗起承轉合。',
        options: ['3 場（精華短篇）', '5 場（經典戰役，推薦）', '7 場（史詩長篇）'],
      });
    } else if (offlineStep === 3) {
      const n = reply.includes('3') ? 3 : reply.includes('7') ? 7 : 5;
      answers.chapterCount = n;
      const matched = OFFLINE_PRESETS.find((p) => p.projectTitle === answers.projectTitle);
      if (matched) {
        answers.chapterTitlesText = matched.chapters.slice(0, n).join('\n');
      }
      syncFormInputs();
      offlineStep = 4;
      messages.push({
        role: 'ai',
        stepLabel: '快速引導 · 第 4 / 4 題',
        text: '最後一題：整套戰役你偏好哪種遊玩節奏與目標調性？',
        hint: '選完就會自動填妥整套企劃，直接可以到 STEP 3 生成！',
        options: [
          '混合多目標（撤退／堅守／殲滅／斬首，推薦）',
          '強勢奇襲・各個擊破（攻勢節奏）',
          '以弱勝強・艱難突圍（逆境節奏）',
          '陣地防禦・殿後堅守',
        ],
      });
    } else {
      answers.tone = reply.includes('奇襲')
        ? 'blitz'
        : reply.includes('弱')
          ? 'underdog'
          : reply.includes('防禦')
            ? 'defense'
            : 'mixed';
      syncFormInputs();
      interviewDone = true;
      messages.push({
        role: 'ai',
        stepLabel: '快速引導 · 訪談完成',
        text: `✅ 企劃已全部幫你填妥！\n• 專案：${answers.projectTitle}（${answers.era || '自訂紀元'}）\n• 陣營：${answers.blueFaction} vs ${answers.redFaction}\n• 總司令：${answers.blueFleetCmd || '預設'} vs ${answers.redFleetCmd || '預設'}\n• 章節：共 ${answers.chapterCount} 場\n\n現在直接往下按 STEP 3 的生成按鈕即可產出整套戰役！`,
        hint: '如果想改任何將領名字或章節標題，隨時可展開下方「檢視／微調企劃細項」。',
      });
      ctx.onToast('快速引導完成！已自動填妥所有企劃欄位，請前往 STEP 3 生成');
    }

    paintSummaryBar();
    paintChat();
  };

  const handleUserReply = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || interviewBusy) return;
    chatInput.value = '';
    if (interviewMode === 'offline') {
      handleOfflineReply(text);
    } else {
      await requestAiInterviewTurn(text, false);
    }
  };

  detailsWrap.append(
    h(
      'div',
      { className: 'studio-grid-2' },
      h('div', { className: 'field' }, h('label', null, '1. 戰役專案標題'), inpTitle),
      h('div', { className: 'field' }, h('label', null, '2. 時代／紀元背景'), inpEra),
      h('div', { className: 'field' }, h('label', null, '3. 玩家扮演陣營（Blue）'), inpBlueFaction),
      h('div', { className: 'field' }, h('label', null, '4. 主要敵對陣營（Red）'), inpRedFaction),
      h('div', { className: 'field' }, h('label', null, '5. 我方艦隊總司令'), inpBlueFleet),
      h('div', { className: 'field' }, h('label', null, '6. 敵方艦隊總司令'), inpRedFleet),
      h('div', { className: 'field' }, h('label', null, '7. 我方分艦隊將領名單（頓號分隔）'), inpBlueDivs),
      h('div', { className: 'field' }, h('label', null, '8. 敵方分艦隊將領名單（頓號分隔）'), inpRedDivs),
      h('div', { className: 'field' }, h('label', null, '9. 物理底座與視覺外殼'), selShell),
      h('div', { className: 'field' }, h('label', null, '10. 戰役章節數與整體調性'), h('div', { style: { display: 'flex', gap: '8px' } }, selCount, selTone)),
    ),
    h('div', { className: 'field', style: { marginTop: '8px' } }, h('label', null, '11. 各章戰役標題（每行一戰，可自由增刪）'), txtChapters),
    h('div', { className: 'field', style: { marginTop: '8px' } }, h('label', null, '12. 補充戰術需求（給 AI 的額外指示，選填）'), inpExtra),
  );

  paintSummaryBar();
  paintChat();

  const step2Card = makeStepCard(
    's2',
    'accent',
    'STEP 2 · 互動訪談',
    '開戰訪談（一題一題問，點選項就能自動填完企劃）',
    [
      h(
        'div',
        { className: 'interview-toolbar' },
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
          h(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                messages = [];
                interviewRound = 0;
                interviewDone = false;
                void requestAiInterviewTurn(null, false);
              },
            },
            '💬 開始 AI 互動訪談（依資料庫提問）',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'btn btn-sm',
              onClick: () => startOfflineInterview(),
            },
            '⚡ 免 LLM 快速引導（4 題點選）',
          ),
          finalizeBtn,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm',
            onClick: () => {
              interviewMode = 'idle';
              interviewDone = false;
              interviewRound = 0;
              offlineStep = 0;
              messages = [];
              paintChat();
              paintSummaryBar();
            },
          },
          '↻ 重新訪談',
        ),
      ),
      chatBox,
      h('div', { className: 'interview-input-row' }, chatInput, sendBtn),
      summaryBar,
      detailsWrap,
    ],
  );

  // Step 3: Generate Draft (Offline Structured OR Configured Cloud/Local LLM + 3-Round Repair) (tone: ok)
  const providerSelect = h('select', {
    className: 'select',
    style: { flex: '1', maxWidth: '340px' },
    onChange: (e: Event) => (selectedProviderId = (e.target as HTMLSelectElement).value),
  }) as HTMLSelectElement;
  providerSelect.append(h('option', { value: '' }, '（使用設定頁預設 LLM）'));
  void fetchLlmConfig().then((cfg) => {
    if (!cfg) return;
    clearChildren(providerSelect);
    for (const p of cfg.providers) {
      const chosen = (selectedProviderId || cfg.activeId) === p.id;
      providerSelect.append(
        h('option', { value: p.id, selected: chosen ? true : undefined }, `${p.name} · ${p.model || '預設'}`),
      );
    }
    if (!selectedProviderId) selectedProviderId = cfg.activeId;
  });

  const step3Card = makeStepCard(
    's3',
    'ok',
    'STEP 3 · AI 產出',
    '產生預設戰役底稿（依 Skill 紅線自動排版與驗證）',
    [
    h(
      'div',
      { className: 'field', style: { marginBottom: '10px' } },
      h('label', null, '使用 LLM 供應商（支援雲端 Gemini / OpenAI / Claude / DeepSeek / OpenRouter 與本機 LLM）'),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        providerSelect,
        h('a', { className: 'btn btn-sm', href: '#/settings' }, '⚙ 前往設定與測試 LLM'),
      ),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: () => {
            const candidate = buildWizardStructuredDraft(pack, answers);
            const validated = parseDataPack(candidate);
            lastDraftMode = 'structured';
            draftPack = validated.pack;
            lastErrors = validated.errors;
            ctx.onToast(draftPack ? '已依訪談與資料庫生成完整預設戰役底稿！請檢視後套用' : `生成驗證失敗：${lastErrors[0] ?? ''}`);
            paintPreview();
          },
        },
        '⚡ 立即生成預設戰役底稿（免 LLM・100% 符合 Skill）',
      ),
      (() => {
        const llmBtn = h(
          'button',
          {
            className: 'btn btn-sm',
            onClick: async () => {
              if (llmRunning) return;
              llmRunning = true;
              llmLogs = [`• 開始連線至所選 LLM（${selectedProviderId || '預設供應商'}），準備送出訪談＋資料庫＋Skill 提示詞…`];
              llmBtn.disabled = true;
              llmBtn.textContent = '⏳ LLM 生成中（第 1/3 輪）…';
              draftPack = null;
              lastErrors = [];
              paintPreview();
              paintLiveProgress();
              liveProgressBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

              const job = ctx.onStartJob?.(
                '開戰精靈 LLM 生成',
                `第 1/3 輪：呼叫 ${selectedProviderId || '預設 LLM'} 生成 ${answers.chapterCount} 章戰役…`,
              );
              ctx.onToast('已送出 LLM 生成任務，請於下方或右側任務佇列檢視即時進度');

              // Start from the structured shell/commanders baseline so the LLM inherits the new factions & commanders
              const seededBase = buildWizardStructuredDraft(pack, answers);
              const res: AiDraftResult = await runAiDraftWithRepair(
                seededBase,
                {
                  title: answers.projectTitle,
                  brief: `主視角：${answers.blueFaction} vs ${answers.redFaction}。調性：${answers.tone}。各章標題：\n${answers.chapterTitlesText}\n補充：${answers.extraNotes}`,
                  chapterCount: answers.chapterCount,
                  contextNote: answers.knowledgeBase.slice(0, 3500),
                },
                async (prompt, previousErrors, round) => {
                  const statusMsg =
                    round === 1
                      ? `第 1/3 輪：等待 ${selectedProviderId || 'LLM'} 回傳戰役 JSON…`
                      : `第 ${round}/3 輪自動修復：修正上輪 ${previousErrors.length} 項契約錯誤（${previousErrors[0]?.slice(0, 40) ?? ''}）…`;
                  llmBtn.textContent = `⏳ LLM 生成中（第 ${round}/3 輪）…`;
                  llmLogs.push(`• ${statusMsg}`);
                  paintLiveProgress();
                  job?.update(statusMsg);

                  const resp = await fetch('./api/ai/llm-complete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      providerId: selectedProviderId || undefined,
                      prompt,
                      previousErrors,
                    }),
                  });
                  const data = (await resp.json()) as { ok?: boolean; content?: string; error?: string };
                  if (!resp.ok || !data.ok) {
                    const errText = data.error || `LLM 呼叫失敗（HTTP ${resp.status}）`;
                    llmLogs.push(`• ❌ 第 ${round} 輪請求失敗：${errText}`);
                    paintLiveProgress();
                    throw new Error(errText);
                  }
                  llmLogs.push(`• ✓ 第 ${round} 輪收到回覆（${(data.content ?? '').length} 字），正在進行 DataPack 契約驗證…`);
                  paintLiveProgress();
                  return data.content ?? '';
                },
              );

              llmRunning = false;
              llmBtn.disabled = false;
              llmBtn.textContent = '🤖 呼叫已選 LLM 依資料庫生成（3 輪 Skill 修復）';
              lastDraftMode = 'llm';
              draftPack = res.candidatePack;
              lastErrors = res.errors;
              if (res.ok) {
                llmLogs.push(`• ✅ 第 ${res.rounds} 輪通過驗證！已產出預設戰役草案，請點擊下方確認套用。`);
                job?.finish('ok', `第 ${res.rounds} 輪驗證通過（${res.candidatePack?.scenarios.length ?? 0} 戰），待確認套用`);
                ctx.onToast(`LLM 第 ${res.rounds} 輪驗證通過！請檢視後套用`);
              } else {
                llmLogs.push(`• ❌ 3 輪皆未通過：${res.errors[0] ?? '請檢查模型輸出或改用離線生成'}`);
                job?.finish('err', res.errors[0] ?? 'LLM 生成失敗');
                ctx.onToast(`LLM 失敗：${res.errors[0] ?? '請至設定頁檢查金鑰並測試連線'}`);
              }
              paintLiveProgress();
              paintPreview();
              previewBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            },
          },
          '🤖 呼叫已選 LLM 依資料庫生成（3 輪 Skill 修復）',
        ) as HTMLButtonElement;
        return llmBtn;
      })(),
    ),
    ],
  );

  container.append(
    h(
      'div',
      { className: 'studio-hero', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h('h1', null, '🧭 開戰引導精靈（掛載資料庫 ＋ AI 建置預設戰役）'),
        h('p', null, '仿照 Novel Studio 開書流程：先掛載 NS 書庫或參考資料 → 回答關鍵設計訪談 → 產出整套合規預設戰役底稿，再逐一前往將領、視覺化佈陣與章節頁細修。'),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '6px' } },
        h('button', { className: 'btn btn-sm', onClick: () => setAllSteps(true) }, '▾ 全部展開'),
        h('button', { className: 'btn btn-sm', onClick: () => setAllSteps(false) }, '▸ 全部折疊'),
      ),
    ),
    step1Card,
    step2Card,
    step3Card,
    liveProgressBox,
    previewBox,
    nextStepsBox,
  );
}
