/**
 * Small 194 demo for the domestic lab: nine cities around 徐州, four factions.
 * Names and places come from 《三國演義》 (public domain); all numbers are this project's own.
 * Death years are natural lifespans for the game, not the historical dates.
 */
import { DEFAULT_TACTICS, DEFAULT_TERRAINS, DEFAULT_UNIT_TYPES, type CampaignScenarioSpec, type OfficerSpec, type RtkData } from '@battle-forge/rtk-rules';

const o = (id: string, name: string, lead: number, war: number, int: number, pol: number, cha: number): OfficerSpec => ({ id, name, stats: { lead, war, int, pol, cha } });

export const CAMPAIGN_OFFICERS: Record<string, OfficerSpec> = Object.fromEntries(
  [
    o('liu_bei', '劉備', 76, 72, 76, 78, 99),
    o('guan_yu', '關羽', 95, 97, 76, 63, 93),
    o('zhang_fei', '張飛', 86, 98, 32, 22, 45),
    o('jian_yong', '簡雍', 42, 35, 72, 70, 80),
    o('mi_zhu', '糜竺', 40, 30, 70, 82, 85),
    o('sun_qian', '孫乾', 38, 30, 72, 75, 82),
    o('chen_deng', '陳登', 70, 60, 86, 84, 72),
    o('cao_cao', '曹操', 96, 72, 92, 94, 96),
    o('xiahou_dun', '夏侯惇', 88, 90, 58, 66, 80),
    o('xun_yu', '荀彧', 52, 14, 95, 98, 88),
    o('dian_wei', '典韋', 56, 95, 34, 20, 40),
    o('cao_ren', '曹仁', 88, 84, 62, 52, 72),
    o('cao_pi', '曹丕', 72, 70, 80, 82, 78),
    o('lu_bu', '呂布', 90, 100, 26, 12, 40),
    o('chen_gong', '陳宮', 74, 52, 88, 76, 60),
    o('zhang_liao', '張遼', 92, 92, 76, 58, 78),
    o('gao_shun', '高順', 82, 84, 50, 40, 60),
    o('yuan_shu', '袁術', 64, 60, 62, 58, 70),
    o('ji_ling', '紀靈', 74, 80, 40, 36, 50),
    o('zhang_xun', '張勳', 68, 66, 48, 44, 46),
    o('zhao_yun', '趙雲', 92, 96, 76, 64, 82),
    o('xu_shu', '徐庶', 74, 64, 92, 80, 82),
  ].map((x) => [x.id, x]),
);

export const CAMPAIGN_DATA: RtkData = {
  terrains: DEFAULT_TERRAINS,
  unitTypes: DEFAULT_UNIT_TYPES,
  tactics: DEFAULT_TACTICS,
  officers: CAMPAIGN_OFFICERS,
};

/** Screen positions for the map (0..100 x 0..100). */
export const CITY_POS: Record<string, { x: number; y: number }> = {
  puyang: { x: 22, y: 12 },
  chenliu: { x: 18, y: 36 },
  xuchang: { x: 10, y: 62 },
  qiao: { x: 42, y: 50 },
  xiaopei: { x: 56, y: 28 },
  xiapi: { x: 78, y: 34 },
  guangling: { x: 90, y: 62 },
  shouchun: { x: 64, y: 74 },
  runan: { x: 30, y: 86 },
};

const city = (
  id: string,
  name: string,
  owner: string | null,
  adjacent: string[],
  population: number,
  agriculture: number,
  commerce: number,
  defense: number,
  troops: number,
  gold: number,
  food: number,
) => ({
  id,
  name,
  owner,
  adjacent,
  population,
  agriculture,
  agricultureMax: Math.round(agriculture * 2.2),
  commerce,
  commerceMax: Math.round(commerce * 2.2),
  floodControl: 50,
  defense,
  defenseMax: 2000,
  gold,
  food,
  troops,
  training: 50,
  loyalty: 65,
});

export const CAMPAIGN_194: CampaignScenarioSpec = {
  id: 'xuzhou_194',
  name: '194年・徐州爭奪',
  startYear: 194,
  startMonth: 1,
  playerFaction: 'liu',
  factions: [
    { id: 'liu', name: '劉備軍', color: '#2f7a3f', ruler: 'liu_bei' },
    { id: 'cao', name: '曹操軍', color: '#2f5fb3', ruler: 'cao_cao' },
    { id: 'lu', name: '呂布軍', color: '#8a3fb3', ruler: 'lu_bu' },
    { id: 'yuan', name: '袁術軍', color: '#b38a2f', ruler: 'yuan_shu' },
  ],
  cities: [
    city('xiaopei', '小沛', 'liu', ['xiapi', 'qiao', 'puyang'], 180000, 260, 220, 600, 6000, 800, 9000),
    city('xiapi', '下邳', 'liu', ['guangling', 'shouchun'], 320000, 380, 360, 1200, 9000, 1500, 15000),
    city('guangling', '廣陵', null, ['shouchun'], 200000, 300, 280, 400, 0, 300, 3000),
    city('shouchun', '壽春', 'yuan', ['runan', 'qiao'], 380000, 420, 400, 1400, 12000, 2000, 20000),
    city('runan', '汝南', 'yuan', ['xuchang', 'qiao'], 260000, 340, 260, 800, 7000, 900, 10000),
    city('qiao', '譙', 'cao', ['chenliu'], 220000, 300, 260, 900, 8000, 1000, 12000),
    city('chenliu', '陳留', 'cao', ['puyang', 'xuchang'], 300000, 360, 320, 1300, 12000, 1600, 16000),
    city('xuchang', '許昌', null, [], 240000, 340, 300, 500, 0, 400, 4000),
    city('puyang', '濮陽', 'lu', [], 280000, 320, 300, 1100, 13000, 1200, 14000),
  ],
  officers: [
    { id: 'liu_bei', faction: 'liu', city: 'xiaopei', born: 161, deathYear: 223, affinity: 75 },
    { id: 'guan_yu', faction: 'liu', city: 'xiaopei', born: 160, deathYear: 220, loyalty: 100, affinity: 75 },
    { id: 'zhang_fei', faction: 'liu', city: 'xiaopei', born: 165, deathYear: 221, loyalty: 100, affinity: 75 },
    { id: 'jian_yong', faction: 'liu', city: 'xiapi', born: 165, deathYear: 222, loyalty: 95, affinity: 76 },
    { id: 'mi_zhu', faction: 'liu', city: 'xiapi', born: 165, deathYear: 221, loyalty: 92, affinity: 74 },
    { id: 'sun_qian', faction: 'liu', city: 'xiapi', born: 165, deathYear: 222, loyalty: 92, affinity: 76 },
    { id: 'chen_deng', city: 'xiapi', born: 163, deathYear: 215, hidden: true, affinity: 80 },
    { id: 'cao_cao', faction: 'cao', city: 'chenliu', born: 155, deathYear: 220, kin: ['cao_pi', 'cao_ren'], affinity: 25 },
    { id: 'xiahou_dun', faction: 'cao', city: 'chenliu', born: 157, deathYear: 220, loyalty: 100, affinity: 25 },
    { id: 'xun_yu', faction: 'cao', city: 'chenliu', born: 163, deathYear: 215, loyalty: 90, affinity: 30 },
    { id: 'dian_wei', faction: 'cao', city: 'qiao', born: 160, deathYear: 215, loyalty: 95, affinity: 24 },
    { id: 'cao_ren', faction: 'cao', city: 'qiao', born: 168, deathYear: 223, loyalty: 100, affinity: 25 },
    { id: 'cao_pi', city: 'chenliu', born: 187, debutYear: 203, deathYear: 226, kin: ['cao_cao'], affinity: 26 },
    { id: 'lu_bu', faction: 'lu', city: 'puyang', born: 161, deathYear: 215, affinity: 140 },
    { id: 'chen_gong', faction: 'lu', city: 'puyang', born: 160, deathYear: 215, loyalty: 80, affinity: 135 },
    { id: 'zhang_liao', faction: 'lu', city: 'puyang', born: 169, deathYear: 222, loyalty: 70, affinity: 40 },
    { id: 'gao_shun', faction: 'lu', city: 'puyang', born: 165, deathYear: 215, loyalty: 95, affinity: 138 },
    { id: 'yuan_shu', faction: 'yuan', city: 'shouchun', born: 155, deathYear: 205, affinity: 100 },
    { id: 'ji_ling', faction: 'yuan', city: 'shouchun', born: 160, deathYear: 210, loyalty: 85, affinity: 100 },
    { id: 'zhang_xun', faction: 'yuan', city: 'runan', born: 160, deathYear: 210, loyalty: 75, affinity: 98 },
    { id: 'zhao_yun', city: 'xuchang', born: 168, deathYear: 229, hidden: true, affinity: 72 },
    { id: 'xu_shu', city: 'runan', born: 170, deathYear: 234, hidden: true, affinity: 78 },
  ],
  seed: 194,
};
