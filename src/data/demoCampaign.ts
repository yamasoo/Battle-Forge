import { getDataPack } from './index';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION } from '../engine/forgeStore';
import type { DataPack, ScenarioConfig } from '../types';

/**
 * Builds a 3-chapter continuous Campaign Demo ("星海同盟遠征軍"):
 * Uses the `land` domain's dense formation, flank charge, and morale-rout physics
 * reskinned via `space-opera` presentation + `TermPack` terminology overrides.
 */
export function buildDemoCampaignPack(): DataPack {
  const pack = cloneDataPack(getDataPack('land'));
  const baseScen = pack.scenarios[0];
  const tplKeys = Object.keys(pack.templates);
  const infId = tplKeys.find((k) => k.includes('inf') || k.includes('line')) ?? tplKeys[0];
  const cavId = tplKeys.find((k) => k.includes('cav') || k.includes('hussar') || k.includes('cuirassier')) ?? tplKeys[1] ?? tplKeys[0];
  const artId = tplKeys.find((k) => k.includes('art') || k.includes('cannon')) ?? tplKeys[2] ?? tplKeys[0];

  pack.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  pack.rules.title = '星海同盟遠征軍（3 章戰役示範）';

  pack.termPacks = {
    ...(pack.termPacks ?? {}),
    space_opera_alliance: {
      id: 'space_opera_alliance',
      name: '銀河戰役名詞包（密集陣型力學換皮）',
      domains: {
        land: '星海會戰（密集陣列）',
      },
      factions: {
        blue: '自由同盟軍',
        red: '銀河帝國軍',
      },
      units: {
        [infId]: '標準戰艦分隊',
        [cavId]: '高速巡洋艦突擊隊',
        [artId]: '長程粒子砲艦隊',
      },
      ui: {
        battleTitle: '星海同盟遠征戰役',
      },
    },
  };

  pack.presentation = {
    ...(pack.presentation ?? {}),
    skin: 'space-opera',
    termPackId: 'space_opera_alliance',
  };

  const cx = Math.round(pack.rules.worldWidth / 2);
  const cy = Math.round(pack.rules.worldHeight / 2);

  const ch1Scenario: ScenarioConfig = {
    id: 'demo_ch1_outpost',
    name: '第一章：前哨星域遭遇戰',
    era: '宇宙曆 796 年',
    description: '同盟先遣艦隊於走廊入口遭遇帝國前衛分艦隊，奪取航道控制點即可打開進軍大門。',
    domain: 'land',
    terrain: baseScen ? JSON.parse(JSON.stringify(baseScen.terrain)) : [],
    timeLimitSec: 420,
    objectives: [
      { id: 'obj_ch1_elim', kind: 'eliminate', label: '擊潰敵方前衛分艦隊' },
      { id: 'obj_ch1_hold', kind: 'hold_point', label: '控制中央躍遷航標', x: cx, y: cy, radius: 220, holdSec: 30 },
    ],
    units: [
      { id: 'b1', name: '第 13 艦隊・旗艦本隊', faction: 'blue', templateId: infId, divisionId: 'b_main', divisionName: '同盟本隊', x: cx - 520, y: cy - 120, angleDeg: 0 },
      { id: 'b2', name: '第 13 艦隊・右翼縱隊', faction: 'blue', templateId: infId, divisionId: 'b_main', divisionName: '同盟本隊', x: cx - 520, y: cy + 160, angleDeg: 0 },
      { id: 'b3', name: '分遣高速巡洋艦隊', faction: 'blue', templateId: cavId, divisionId: 'b_flank', divisionName: '同盟游擊隊', x: cx - 640, y: cy - 340, angleDeg: 5 },
      { id: 'r1', name: '帝國先鋒・左翼艦隊', faction: 'red', templateId: infId, divisionId: 'r_main', divisionName: '帝國前衛', x: cx + 520, y: cy - 120, angleDeg: 180 },
      { id: 'r2', name: '帝國先鋒・右翼艦隊', faction: 'red', templateId: infId, divisionId: 'r_main', divisionName: '帝國前衛', x: cx + 520, y: cy + 160, angleDeg: 180 },
      { id: 'r3', name: '帝國高速斥候隊', faction: 'red', templateId: cavId, divisionId: 'r_flank', divisionName: '帝國斥候', x: cx + 640, y: cy + 340, angleDeg: 175 },
    ],
  };

  const ch2Scenario: ScenarioConfig = {
    id: 'demo_ch2_pincer',
    name: '第二章：雙翼包抄會戰',
    era: '宇宙曆 796 年',
    description: '帝國主力展開鶴翼陣企圖合圍，必須善用高速突擊分隊撕裂側翼並保護長程砲艦。',
    domain: 'land',
    terrain: [],
    timeLimitSec: 480,
    objectives: [
      { id: 'obj_ch2_flag', kind: 'destroy_flagship', label: '擊破帝國主力旗艦' },
    ],
    units: [
      { id: 'b1', name: '同盟中央旗艦縱隊', faction: 'blue', templateId: infId, divisionId: 'b_center', divisionName: '中央主力', x: cx - 540, y: cy, angleDeg: 0 },
      { id: 'b2', name: '同盟北翼突擊分隊', faction: 'blue', templateId: cavId, divisionId: 'b_north', divisionName: '北翼突擊隊', x: cx - 440, y: cy - 320, angleDeg: 12 },
      { id: 'b3', name: '同盟南翼突擊分隊', faction: 'blue', templateId: cavId, divisionId: 'b_south', divisionName: '南翼突擊隊', x: cx - 440, y: cy + 320, angleDeg: -12 },
      { id: 'b4', name: '同盟長程砲擊支援群', faction: 'blue', templateId: artId, divisionId: 'b_art', divisionName: '支援砲群', x: cx - 760, y: cy, angleDeg: 0 },
      { id: 'r1', name: '帝國主力旗艦群', faction: 'red', templateId: infId, divisionId: 'r_center', divisionName: '帝國中央軍', x: cx + 540, y: cy, angleDeg: 180 },
      { id: 'r2', name: '帝國左翼包圍群', faction: 'red', templateId: infId, divisionId: 'r_wings', divisionName: '帝國鶴翼群', x: cx + 440, y: cy - 320, angleDeg: 170 },
      { id: 'r3', name: '帝國右翼包圍群', faction: 'red', templateId: infId, divisionId: 'r_wings', divisionName: '帝國鶴翼群', x: cx + 440, y: cy + 320, angleDeg: 190 },
      { id: 'r4', name: '帝國重砲火力艦隊', faction: 'red', templateId: artId, divisionId: 'r_art', divisionName: '帝國砲群', x: cx + 760, y: cy, angleDeg: 180 },
    ],
  };

  const ch3Scenario: ScenarioConfig = {
    id: 'demo_ch3_fortress',
    name: '第三章：要塞門戶決戰',
    era: '宇宙曆 796 年',
    description: '最終決戰！敵軍增援將在開戰後 60 秒躍遷進場，於增援合流前突破中央防線。',
    domain: 'land',
    terrain: [],
    timeLimitSec: 540,
    objectives: [
      { id: 'obj_ch3_elim', kind: 'eliminate', label: '殲滅要塞守備艦隊' },
    ],
    reinforcements: [
      {
        timeSec: 60,
        faction: 'red',
        label: '帝國要塞預備艦隊躍遷抵達！',
        units: [
          { id: 'r_reinf_1', name: '帝國預備高速分隊', faction: 'red', templateId: cavId, divisionId: 'r_reinf', divisionName: '要塞預備隊', x: cx + 780, y: cy - 340, angleDeg: 165 },
        ],
      },
    ],
    units: [
      { id: 'b1', name: '同盟總旗艦本隊', faction: 'blue', templateId: infId, divisionId: 'b_core', divisionName: '遠征主力', x: cx - 560, y: cy - 150, angleDeg: 0 },
      { id: 'b2', name: '同盟第 2 戰列分隊', faction: 'blue', templateId: infId, divisionId: 'b_core', divisionName: '遠征主力', x: cx - 560, y: cy + 150, angleDeg: 0 },
      { id: 'b3', name: '同盟精銳突擊艦隊', faction: 'blue', templateId: cavId, divisionId: 'b_shock', divisionName: '精銳突擊隊', x: cx - 440, y: cy - 360, angleDeg: 10 },
      { id: 'b4', name: '同盟遠程主砲支援隊', faction: 'blue', templateId: artId, divisionId: 'b_support', divisionName: '遠程支援隊', x: cx - 800, y: cy, angleDeg: 0 },
      { id: 'r1', name: '要塞守備・中央艦隊', faction: 'red', templateId: infId, divisionId: 'r_core', divisionName: '要塞守軍', x: cx + 560, y: cy - 150, angleDeg: 180 },
      { id: 'r2', name: '要塞守備・南側艦隊', faction: 'red', templateId: infId, divisionId: 'r_core', divisionName: '要塞守軍', x: cx + 560, y: cy + 150, angleDeg: 180 },
      { id: 'r3', name: '要塞重型粒子砲陣', faction: 'red', templateId: artId, divisionId: 'r_guns', divisionName: '要塞砲群', x: cx + 800, y: cy, angleDeg: 180 },
    ],
  };

  pack.scenarios = [ch1Scenario, ch2Scenario, ch3Scenario, ...pack.scenarios];
  pack.campaigns = [
    {
      id: 'alliance_expedition_demo',
      title: '星海同盟遠征軍',
      subtitle: '3 章連續戰役示範（密集陣列換皮）',
      description: '以地面會戰的陣型轉換、側翼衝鋒與士氣系統為核心，透過 TermPack 名詞包轉化為銀河艦隊連續戰役。',
      chapters: [
        {
          id: 'ch1',
          title: '第一章：前哨星域遭遇戰',
          scenarioId: 'demo_ch1_outpost',
          briefing: '先遣分隊已進入迴廊，奪取中央躍遷航標或全殲敵前衛。',
          debriefWin: '走廊入口已確保，主力艦隊開始推進至次一星域！',
          debriefLose: '先遣艦隊受挫撤退，請重整陣型再次進攻。',
          seed: 7961,
        },
        {
          id: 'ch2',
          title: '第二章：雙翼包抄會戰',
          scenarioId: 'demo_ch2_pincer',
          unlockAfter: ['ch1'],
          briefing: '敵主力展開雙翼包抄，切斷其側翼並直取旗艦！',
          debriefWin: '帝國主力旗艦擊破，要塞外圍門戶大開！',
          debriefLose: '我軍遭到鶴翼包圍，請改以高速分隊先擊破側翼。',
          seed: 7962,
        },
        {
          id: 'ch3',
          title: '第三章：要塞門戶決戰',
          scenarioId: 'demo_ch3_fortress',
          unlockAfter: ['ch2'],
          briefing: '於 60 秒敵軍增援抵達前壓制要塞守備艦隊，贏得遠征全勝！',
          debriefWin: '遠征戰役全面勝利！星海迴廊已納入同盟控制。',
          debriefLose: '要塞防線過於堅固，請善用砲群集中火力。',
          seed: 7963,
        },
      ],
    },
  ];

  return pack;
}
