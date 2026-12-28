/**
 * 戰棋線示範：桃園結義之後的前三戰。人物取自《三國演義》（公有領域）；
 * 能力數字、地圖與對話都是本專案自己寫的。
 */
import { type HexTuple, offsetToAxial, toTuple } from '@battle-forge/hexgrid';
import type { OfficerSpec } from '@battle-forge/rtk-rules';
import {
  type ChapterSpec,
  DEFAULT_CLASSES,
  DEFAULT_LINES,
  DEFAULT_SRPG_RULES,
  DEFAULT_TREASURES,
  type EnemySpec,
  type Line,
  SRPG_TACTICS,
  SRPG_TERRAINS,
  type SrpgPack,
} from '@battle-forge/srpg-rules';

const o = (id: string, name: string, lead: number, war: number, int: number, pol: number, cha: number): [string, OfficerSpec] => [
  id,
  { id, name, stats: { lead, war, int, pol, cha } },
];

export const DEMO_OFFICERS: Record<string, OfficerSpec> = Object.fromEntries([
  o('liu_bei', '劉備', 70, 66, 70, 74, 95),
  o('guan_yu', '關羽', 86, 90, 70, 58, 86),
  o('zhang_fei', '張飛', 80, 92, 30, 20, 42),
  o('jian_yong', '簡雍', 40, 30, 70, 68, 78),
  o('zou_jing', '鄒靖', 62, 56, 52, 56, 52),
  o('cheng_yuanzhi', '程遠志', 58, 66, 28, 20, 30),
  o('deng_mao', '鄧茂', 50, 62, 24, 18, 24),
  o('gong_jing', '龔景', 55, 45, 50, 55, 50),
  o('hj_soldier', '黃巾兵', 38, 44, 20, 10, 10),
  o('hj_archer', '黃巾弓手', 36, 42, 26, 10, 10),
  o('hj_captain', '黃巾小帥', 46, 54, 30, 14, 20),
  o('hj_sorcerer', '黃巾妖人', 34, 24, 58, 20, 30),
  o('pei_yuanshao', '裴元紹', 50, 60, 26, 18, 26),
  o('zhang_bao', '張寶', 62, 50, 82, 46, 70),
  o('gao_sheng', '高昇', 54, 64, 30, 20, 30),
]);

const CODE: Record<string, string> = { '.': 'plain', g: 'grass', f: 'forest', m: 'mountain', '~': 'river', v: 'village', '#': 'wall', G: 'gate', t: 'town', C: 'castle' };

const at = (col: number, row: number): HexTuple => toTuple(offsetToAxial(col, row));

function map(id: string, name: string, rows: string[]) {
  return { id, name, cols: rows[0].length, rows: rows.length, tiles: rows.flatMap((r) => [...r].map((c) => CODE[c])) };
}

let n = 0;
function foe(officerId: string, classId: string, level: number, col: number, row: number, extra: Partial<EnemySpec> = {}): EnemySpec {
  n += 1;
  return { id: extra.id ?? `${officerId}_${n}`, officerId, classId, level, pos: at(col, row), ...extra };
}

const say = (speaker: string, text: string): Line => ({ speaker, text });

const CH1: ChapterSpec = {
  id: 'daxingshan',
  title: '第一章　大興山初陣',
  summary: '黃巾賊將程遠志率眾進犯涿郡，劉備三兄弟隨校尉鄒靖迎擊。',
  map: map('daxingshan', '大興山', [
    '..ggg...ff......',
    '.gggg..fff..m...',
    '..gg...ff..mmm..',
    '........f...m...',
    '~~~..~~~~~~..~~~',
    '.....v.....f....',
    '..ff.......ff...',
    '.fff...m....f...',
    '..f...mmm.......',
    '.......m...v....',
    '................',
  ]),
  deployCap: 3,
  starts: [at(3, 9), at(5, 10), at(1, 10)],
  forced: ['liu_bei'],
  enemies: [
    foe('cheng_yuanzhi', 'bandit_leader', 4, 8, 1, { id: 'cheng_yuanzhi' }),
    foe('deng_mao', 'bandit_leader', 3, 10, 2, { id: 'deng_mao', drop: 'bronze_sword' }),
    foe('hj_soldier', 'bandit', 1, 6, 3),
    foe('hj_soldier', 'bandit', 1, 9, 3),
    foe('hj_soldier', 'bandit', 2, 4, 2, { behaviour: 'guard', guardPos: at(4, 2) }),
    foe('hj_archer', 'bowman', 1, 7, 0, { behaviour: 'hold' }),
  ],
  objective: { kind: 'defeat', units: ['cheng_yuanzhi'] },
  objectiveText: '勝利：擊破程遠志　敗北：劉備撤退',
  maxDays: 20,
  before: [
    say('', '中平元年，黃巾賊起。涿郡太守劉焉出榜招募義兵。'),
    say('liu_bei', '我等桃園結義，誓同心協力、救困扶危。今日正是報國之時。'),
    say('zhang_fei', '大哥放心，那些賊兵交給俺老張！'),
    say('guan_yu', '賊勢雖眾，不過烏合。先斬其將，餘眾自散。'),
  ],
  talks: [{ turn: 1, lines: [say('', '程遠志的部隊佈陣在河北岸。河道中間有幾處淺灘可以渡過。')] }],
  villages: [
    { hex: at(5, 5), treasure: 'leather_armor', text: '村民感激義軍，獻上皮甲。' },
    { hex: at(11, 9), gold: 200, text: '鄉老湊了二百金作為軍資。' },
  ],
  after: [
    say('', '程遠志、鄧茂相繼被斬，賊眾潰散。'),
    say('jian_yong', '在下簡雍，與玄德是同鄉舊識。願隨軍效力，出謀劃策。'),
    say('liu_bei', '有憲和相助，如虎添翼。'),
  ],
  rewards: { gold: 500, joins: [{ officerId: 'jian_yong', classId: 'advisor', level: 2, deathQuote: '玄德……後事就託付了……' }] },
  seed: 184,
};

const CH2: ChapterSpec = {
  id: 'qingzhou',
  title: '第二章　青州解圍',
  summary: '青州太守龔景被黃巾圍困，劉備領軍馳援，兵分三路設伏。',
  map: map('qingzhou', '青州城外', [
    '......ff.....###',
    '..mm..fff....#t#',
    '.mmm...f.....GtC',
    '..m..........#t#',
    '.....gg......###',
    '....ggg..v......',
    '.ff..g..........',
    'fff......mm.....',
    '.f......mmm..ff.',
    '.........m..fff.',
    '..............f.',
  ]),
  deployCap: 4,
  starts: [at(1, 9), at(3, 10), at(2, 8), at(4, 9)],
  forced: ['liu_bei'],
  enemies: [
    foe('hj_captain', 'bandit_leader', 7, 11, 2, { id: 'qz_captain', drop: 'war_manual' }),
    foe('hj_archer', 'bowman', 4, 12, 1, { behaviour: 'hold' }),
    foe('hj_soldier', 'bandit', 4, 10, 1),
    foe('hj_soldier', 'bandit', 4, 10, 4),
    foe('hj_soldier', 'bandit', 3, 8, 3),
    foe('hj_archer', 'bowman', 4, 12, 3, { behaviour: 'hold' }),
    foe('hj_archer', 'bowman', 3, 7, 5),
    foe('hj_sorcerer', 'advisor', 4, 9, 2),
  ],
  reinforcements: [
    {
      turn: 4,
      lines: [say('hj_captain', '城裡的官軍撐不了多久，援兵從東邊包抄過去！'), say('guan_yu', '東面有賊軍，小心側翼。')],
      units: [foe('hj_soldier', 'bandit', 4, 14, 8), foe('hj_soldier', 'bandit', 4, 15, 9), foe('hj_captain', 'bandit', 5, 13, 7, { id: 'qz_flank' })],
    },
  ],
  objective: { kind: 'defeat', units: ['qz_captain'] },
  objectiveText: '勝利：擊破黃巾小帥　敗北：劉備撤退',
  maxDays: 20,
  before: [
    say('', '青州太守龔景被黃巾圍城，向幽州求援。'),
    say('liu_bei', '賊眾我寡，正面硬拼不利。雲長、翼德各引一軍伏於山後，聽鳴金為號。'),
    say('jian_yong', '主公以身為餌，切莫冒進。待賊軍追來，再一齊殺出。'),
  ],
  talks: [{ turn: 2, lines: [say('zhang_fei', '大哥，賊兵上鉤了，殺吧！')] }],
  villages: [{ hex: at(9, 5), treasure: 'good_horse', text: '牧馬人獻上一匹良馬。' }],
  after: [
    say('', '三路伏兵齊出，黃巾大敗，青州之圍遂解。'),
    say('', '龔景犒賞三軍。劉備聽說恩師盧植正與張角在廣宗對陣，決定前往助戰。'),
  ],
  rewards: { gold: 800, treasures: ['iron_spear'] },
  shop: ['bronze_sword', 'leather_armor', 'war_manual'],
  seed: 185,
};

const CH3: ChapterSpec = {
  id: 'guangzong',
  title: '第三章　破張寶妖術',
  summary: '張寶在山谷間以妖術興風作火，劉備軍必須突破隘口擒賊首。',
  map: map('guangzong', '廣宗谷地', [
    'mmmm....ff..mmmm',
    'mmm....fff...mmm',
    'mm...........mmm',
    'm.....g.g......m',
    '.....ggggg......',
    '..f...ggg...f...',
    '.fff.......fff..',
    '..f....v....f...',
    'm.............mm',
    'mm............mm',
    'mmm..........mmm',
  ]),
  deployCap: 4,
  starts: [at(6, 10), at(8, 10), at(5, 9), at(9, 9)],
  forced: ['liu_bei'],
  enemies: [
    foe('zhang_bao', 'advisor', 8, 8, 1, { id: 'zhang_bao', treasures: { book: 'taiping' }, drop: 'taiping', behaviour: 'guard', guardPos: at(8, 1) }),
    foe('gao_sheng', 'bandit_leader', 7, 7, 2, { id: 'gao_sheng', drop: 'war_horse' }),
    foe('hj_sorcerer', 'advisor', 5, 5, 3),
    foe('hj_sorcerer', 'advisor', 5, 11, 3),
    foe('hj_soldier', 'bandit', 6, 6, 4),
    foe('hj_soldier', 'bandit', 6, 10, 4),
    foe('hj_captain', 'bandit_leader', 6, 8, 3),
    foe('hj_archer', 'bowman', 5, 4, 1, { behaviour: 'hold' }),
    foe('hj_archer', 'bowman', 5, 12, 1, { behaviour: 'hold' }),
  ],
  objective: { kind: 'defeat', units: ['zhang_bao'] },
  objectiveText: '勝利：擊破張寶　敗北：劉備撤退',
  maxDays: 25,
  before: [
    say('zhang_bao', '天公將軍之弟在此！風來、火起，官軍皆化為灰燼！'),
    say('jian_yong', '妖術不過是火計與幻術。分散佈陣，莫讓火勢連成一片。'),
    say('liu_bei', '雲長從右，翼德從左，直取張寶本陣！'),
  ],
  talks: [{ turn: 3, lines: [say('', '谷中起風了。火計會順著風勢延燒到草地。')] }],
  villages: [{ hex: at(7, 7), treasure: 'sunzi', text: '隱居的老者交給劉備一卷孫子兵法。' }],
  after: [
    say('', '張寶的妖術被破，黃巾餘黨四散奔逃。'),
    say('liu_bei', '賊首雖退，天下未平。我等兄弟仍須努力。'),
    say('', '（示範到此結束。後續章節：董卓入京、虎牢關之戰。）'),
  ],
  rewards: { gold: 1000 },
  shop: ['bronze_sword', 'iron_spear', 'leather_armor', 'war_manual', 'good_horse'],
  seed: 186,
};

export const DEMO_PACK: SrpgPack = {
  id: 'taoyuan-demo',
  name: '桃園英傑傳（示範）',
  rules: { ...DEFAULT_SRPG_RULES, lords: ['liu_bei'] },
  terrains: SRPG_TERRAINS,
  lines: DEFAULT_LINES,
  classes: DEFAULT_CLASSES,
  tactics: SRPG_TACTICS,
  treasures: DEFAULT_TREASURES,
  officers: DEMO_OFFICERS,
  chapters: [CH1, CH2, CH3],
  startRoster: [
    { officerId: 'liu_bei', classId: 'hero', level: 3, treasures: { weapon: 'twin_swords' } },
    { officerId: 'guan_yu', classId: 'light_cav', level: 3, treasures: { weapon: 'green_dragon' }, deathQuote: '兄長……雲長不能再隨侍左右了。' },
    { officerId: 'zhang_fei', classId: 'militia', level: 3, treasures: { weapon: 'serpent_spear' }, deathQuote: '大哥、二哥……俺先走一步……' },
  ],
  startGold: 300,
};
