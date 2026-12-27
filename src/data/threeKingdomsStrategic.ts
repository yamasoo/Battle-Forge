import { DEFAULT_THRESHOLD_GROWTH_TABLE } from '../strategy/economy';
import type { StrategicCampaignPack } from '../strategy/pack';
import { generateRegionTacticalMapFromTags } from '../studio/strategicAiWriter';

/**
 * Phase E Cross-Genre Validation Pack:
 * Romance of the Three Kingdoms — 10 Cities, 3 Factions (Wei / Shu / Wu) + Neutral.
 *
 * 100% pure JSON-compatible data using the exact same `StrategicCampaignPack`
 * schema as LOGH3, paired with Battle-Forge's native `realtime` land tactical engine.
 */
const TK_NODES = [
  { id: 0, name: '許昌', owner: 0, x: 380, y: 95 },
  { id: 1, name: '洛陽', owner: 0, x: 250, y: 105 },
  { id: 2, name: '宛城', owner: 0, x: 315, y: 185 },
  { id: 3, name: '襄陽', owner: 0, x: 280, y: 265 },
  { id: 4, name: '江陵', owner: 3, x: 270, y: 355 },
  { id: 5, name: '江夏', owner: 1, x: 405, y: 330 },
  { id: 6, name: '柴桑', owner: 2, x: 525, y: 355 },
  { id: 7, name: '建業', owner: 2, x: 635, y: 265 },
  { id: 8, name: '漢中', owner: 3, x: 135, y: 215 },
  { id: 9, name: '成都', owner: 1, x: 95, y: 345 },
];

const TK_ADJACENCY: number[][] = [
  [1, 2, 7],       // 0 許昌
  [0, 2, 8],       // 1 洛陽
  [0, 1, 3],       // 2 宛城
  [2, 4, 5, 8],    // 3 襄陽
  [3, 5, 9],       // 4 江陵
  [3, 4, 6],       // 5 江夏
  [5, 7],          // 6 柴桑
  [0, 6],          // 7 建業
  [1, 3, 9],       // 8 漢中
  [4, 8],          // 9 成都
];

const TK_TAGS: Record<number, string[]> = {
  0: ['hill'],
  1: ['hill', 'corridor'],
  2: ['hill', 'forest'],
  3: ['river', 'hill'],
  4: ['river', 'forest'],
  5: ['river'],
  6: ['river', 'hill'],
  7: ['river', 'forest'],
  8: ['corridor', 'hill'],
  9: ['corridor', 'forest'],
};

export const THREE_KINGDOMS_STRATEGIC_PACK: StrategicCampaignPack = {
  schemaVersion: 1,
  id: 'three_kingdoms_chibi_10',
  title: '三國志・赤壁三分（10 城池 3 勢力即時陸戰驗證包）',
  domain: 'land',
  tacticalMode: 'realtime',
  factions: [
    { id: 0, name: '曹魏', shortName: '魏', color: '#4f8df7', capitalRegionId: 0, paletteId: 'empire', playable: true },
    { id: 1, name: '蜀漢', shortName: '蜀', color: '#42b883', capitalRegionId: 9, playable: true },
    { id: 2, name: '孫吳', shortName: '吳', color: '#ef5350', capitalRegionId: 7, paletteId: 'alliance', playable: true },
  ],
  neutralOwnerId: 3,
  graph: {
    nodes: TK_NODES,
    adjacency: TK_ADJACENCY,
  },
  regions: TK_NODES.map((n, i) => ({
    index: i,
    name: n.name,
    owner: n.owner,
    economy: i === 0 || i === 7 || i === 9 ? 54000 : i === 3 || i === 4 ? 36000 : 26000,
    growthPerMille: i === 0 || i === 7 ? 42 : 47,
    taxPerMille: 32,
    unrest: i === 4 || i === 8 ? 25 : 12,
    defence: i === 3 || i === 6 || i === 8 ? 16000 : 11000,
    morale: 88,
  })),
  sites: [
    { id: 0, regionId: 0, name: '許都皇城', owner: 0, isFortress: false, defence: 9600, maxDefence: 9600, economy: 54000, growthRate: 3, recoveryRate: 4, x: 1000, y: 900 },
    { id: 1, regionId: 3, name: '樊城關隘', owner: 0, isFortress: true, defence: 12500, maxDefence: 12500, economy: 18000, growthRate: 2, recoveryRate: 5, x: 960, y: 1020 },
    { id: 2, regionId: 6, name: '赤壁水寨', owner: 2, isFortress: true, defence: 11800, maxDefence: 11800, economy: 20000, growthRate: 3, recoveryRate: 5, x: 1040, y: 1020 },
    { id: 3, regionId: 8, name: '陽平關', owner: 3, isFortress: true, defence: 13000, maxDefence: 13000, economy: 14000, growthRate: 2, recoveryRate: 4, x: 940, y: 980 },
    { id: 4, regionId: 9, name: '成都府城', owner: 1, isFortress: false, defence: 9500, maxDefence: 9500, economy: 54000, growthRate: 3, recoveryRate: 4, x: 1000, y: 960 },
  ],
  commanders: [
    { id: 1, faction: 0, name: '曹操', flagshipOrTitle: '丞相', alive: true, regionId: 0, portraitAssetId: 'portrait_tk_01', stats: { leadership: 96, war: 72, int: 91, pol: 94, chr: 96 } },
    { id: 2, faction: 0, name: '張遼', flagshipOrTitle: '蕩寇將軍', alive: true, regionId: 3, portraitAssetId: 'portrait_tk_02', stats: { leadership: 93, war: 92, int: 78, pol: 58, chr: 78 } },
    { id: 3, faction: 0, name: '夏侯惇', flagshipOrTitle: '伏波將軍', alive: true, regionId: 2, portraitAssetId: 'portrait_tk_03', stats: { leadership: 89, war: 90, int: 62, pol: 70, chr: 82 } },
    { id: 4, faction: 0, name: '司馬懿', flagshipOrTitle: '軍司馬', alive: true, regionId: 0, portraitAssetId: 'portrait_tk_04', stats: { leadership: 98, war: 63, int: 96, pol: 93, chr: 87 } },
    { id: 11, faction: 1, name: '劉備', flagshipOrTitle: '左將軍', alive: true, regionId: 5, portraitAssetId: 'portrait_tk_05', stats: { leadership: 78, war: 73, int: 74, pol: 78, chr: 99 } },
    { id: 12, faction: 1, name: '關羽', flagshipOrTitle: '襄陽太守', alive: true, regionId: 5, portraitAssetId: 'portrait_tk_06', stats: { leadership: 95, war: 97, int: 75, pol: 62, chr: 93 } },
    { id: 13, faction: 1, name: '張飛', flagshipOrTitle: '宜都太守', alive: true, regionId: 9, portraitAssetId: 'portrait_tk_07', stats: { leadership: 85, war: 98, int: 30, pol: 22, chr: 45 } },
    { id: 14, faction: 1, name: '諸葛亮', flagshipOrTitle: '軍師中郎將', alive: true, regionId: 5, portraitAssetId: 'portrait_tk_08', stats: { leadership: 92, war: 38, int: 100, pol: 95, chr: 92 } },
    { id: 21, faction: 2, name: '孫權', flagshipOrTitle: '討虜將軍', alive: true, regionId: 7, portraitAssetId: 'portrait_tk_09', stats: { leadership: 76, war: 67, int: 80, pol: 89, chr: 95 } },
    { id: 22, faction: 2, name: '周瑜', flagshipOrTitle: '大都督', alive: true, regionId: 6, portraitAssetId: 'portrait_tk_10', stats: { leadership: 97, war: 71, int: 96, pol: 86, chr: 93 } },
    { id: 23, faction: 2, name: '甘寧', flagshipOrTitle: '折衝將軍', alive: true, regionId: 6, portraitAssetId: 'portrait_tk_11', stats: { leadership: 86, war: 94, int: 76, pol: 32, chr: 68 } },
    { id: 24, faction: 2, name: '陸遜', flagshipOrTitle: '偏將軍', alive: true, regionId: 7, portraitAssetId: 'portrait_tk_12', stats: { leadership: 96, war: 69, int: 95, pol: 87, chr: 90 } },
  ],
  scenarios: [
    {
      id: 'chibi_208',
      name: '建安十三年・赤壁風雲',
      summary: '曹操南下襄陽直逼江陵，劉備駐江夏、周瑜守柴桑，三強爭奪荊州樞紐。',
      year: 208,
      month: 10,
      turn: 1,
      treasury: [90000, 38000, 68000],
      fleets: [
        { id: 'wei_south', name: '曹操南征中軍', faction: 0, admiralId: 1, adjutantId: 2, regionId: 3, destinationRegionId: 4, formationIndex: 0, morale: 94, shipsByKind: [4500, 2200, 1500] },
        { id: 'wei_west', name: '夏侯惇洛陽軍', faction: 0, admiralId: 3, adjutantId: 4, regionId: 1, destinationRegionId: 8, formationIndex: 1, morale: 90, shipsByKind: [3000, 1500, 1000] },
        { id: 'shu_jiangxia', name: '劉備江夏軍', faction: 1, admiralId: 11, adjutantId: 14, regionId: 5, destinationRegionId: 4, formationIndex: 1, morale: 93, shipsByKind: [2800, 1400, 900] },
        { id: 'shu_chengdu', name: '張飛西川軍', faction: 1, admiralId: 13, adjutantId: null, regionId: 9, destinationRegionId: 8, formationIndex: 0, morale: 95, shipsByKind: [3200, 1600, 800] },
        { id: 'wu_chaisang', name: '周瑜赤壁主力', faction: 2, admiralId: 22, adjutantId: 23, regionId: 6, destinationRegionId: 5, formationIndex: 2, morale: 96, shipsByKind: [3800, 2000, 1400] },
      ],
    },
    {
      id: 'jingzhou_214',
      name: '建安十九年・三足鼎立',
      summary: '劉備入川定益州，魏蜀吳三國圍繞漢中、襄陽與江陵全面拉鋸。',
      year: 214,
      month: 5,
      turn: 1,
      treasury: [105000, 62000, 76000],
      regionOwners: [0, 0, 0, 0, 1, 1, 2, 2, 0, 1],
      fleets: [
        { id: 'wei_xiangyang', name: '張遼襄陽軍', faction: 0, admiralId: 2, adjutantId: 4, regionId: 3, destinationRegionId: 4, formationIndex: 0, morale: 95, shipsByKind: [4200, 2000, 1400] },
        { id: 'shu_jingzhou', name: '關羽荊州軍', faction: 1, admiralId: 12, adjutantId: 14, regionId: 4, destinationRegionId: 3, formationIndex: 0, morale: 98, shipsByKind: [3600, 1800, 1200] },
        { id: 'wu_jianye', name: '陸遜建業軍', faction: 2, admiralId: 24, adjutantId: 22, regionId: 6, destinationRegionId: 5, formationIndex: 2, morale: 94, shipsByKind: [3600, 1800, 1400] },
      ],
    },
  ],
  growthTable: [...DEFAULT_THRESHOLD_GROWTH_TABLE],
  doctrines: [
    { id: 'wei_south', faction: 0, stateCode: 0, description: '曹魏南下：江陵→江夏→柴桑→建業', routes: [[4, 5, 6, 7], [8, 9]] },
    { id: 'shu_north', faction: 1, stateCode: 0, description: '蜀漢北伐：江陵→漢中→襄陽→洛陽', routes: [[4, 8, 3, 1, 0]] },
    { id: 'wu_west', faction: 2, stateCode: 0, description: '孫吳西進：江夏→江陵→襄陽→許昌', routes: [[5, 4, 3, 0]] },
  ],
  tacticalMaps: TK_NODES.map((n) =>
    generateRegionTacticalMapFromTags(n.id, TK_TAGS[n.id] ?? ['hill'], 'land'),
  ),
  assets: [
    { id: 'builtin_map_tk', kind: 'strategy_map', path: './assets/builtin/backgrounds/tk_strategic_map.png', localOnly: false },
    { id: 'builtin_cutin_tk', kind: 'material', path: './assets/builtin/backgrounds/tk_cutin.png', localOnly: false },
    ...Array.from({ length: 12 }, (_, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      return {
        id: `portrait_tk_${num}`,
        kind: 'portrait' as const,
        path: `./assets/builtin/portraits/tk_${num}.png`,
        localOnly: false,
      };
    }),
  ],
};
