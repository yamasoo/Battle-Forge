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
  o('hua_xiong', '華雄', 70, 88, 38, 30, 40),
  o('hu_zhen', '胡軫', 60, 70, 30, 30, 30),
  o('zhao_cen', '趙岑', 50, 60, 40, 30, 30),
  o('xl_rider', '西涼騎兵', 50, 62, 24, 10, 10),
  o('xl_soldier', '西涼兵', 52, 56, 22, 10, 10),
  o('xl_archer', '西涼弓手', 44, 54, 30, 10, 10),
  o('lu_bu', '呂布', 90, 100, 26, 13, 40),
  o('zhang_liao', '張遼', 84, 84, 70, 56, 72),
  o('gao_shun', '高順', 80, 80, 50, 40, 50),
  o('li_ru', '李儒', 40, 30, 86, 70, 40),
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
  // 張寶的妖術：這一章用 CT 行動順序與詠唱計策。
  modules: { ct: true, chant: true },
  maxDays: 30,
  before: [
    say('zhang_bao', '天公將軍之弟在此！風來、火起，官軍皆化為灰燼！'),
    say('jian_yong', '妖術不過是火計與幻術。他們要先唸咒，看準了就躲開那一格，莫讓火勢連成一片。'),
    say('liu_bei', '雲長從右，翼德從左，直取張寶本陣！'),
  ],
  talks: [{ turn: 3, lines: [say('', '谷中起風了。火計會順著風勢延燒到草地。')] }],
  villages: [{ hex: at(7, 7), treasure: 'sunzi', text: '隱居的老者交給劉備一卷孫子兵法。' }],
  after: [
    say('', '張寶的妖術被破，黃巾餘黨四散奔逃。'),
    say('liu_bei', '賊首雖退，天下未平。我等兄弟仍須努力。'),
    say('', '數年後，董卓入京專權。曹操發檄文，十八路諸侯會盟討董，劉備兄弟隨公孫瓚前往。'),
  ],
  rewards: { gold: 1000 },
  shop: ['bronze_sword', 'iron_spear', 'leather_armor', 'war_manual', 'good_horse'],
  seed: 186,
};

const CH4: ChapterSpec = {
  id: 'sishuiguan',
  title: '第四章　汜水關',
  summary: '董卓部將華雄在汜水關前連敗聯軍數將，關羽請命出戰。',
  map: map('sishuiguan', '汜水關', [
    'mmmm#tttttt#mmmm',
    'mmmm#ttCttt#mmmm',
    'mmmm###G####mmmm',
    'mmm..........mmm',
    'mm....gg......mm',
    'm.....ggg..f...m',
    '..f.........ff..',
    '.fff....v....f..',
    '..f.............',
    '.......~~.......',
    '................',
  ]),
  deployCap: 4,
  starts: [at(5, 10), at(7, 10), at(9, 10), at(11, 10)],
  forced: ['liu_bei'],
  enemies: [
    foe('hua_xiong', 'heavy_cav', 7, 7, 4, { id: 'hua_xiong', drop: 'war_horse' }),
    foe('hu_zhen', 'militia', 6, 5, 4, { id: 'hu_zhen' }),
    foe('zhao_cen', 'bowman', 5, 10, 4, { id: 'zhao_cen', behaviour: 'guard', guardPos: at(10, 4) }),
    foe('xl_rider', 'light_cav', 5, 4, 5),
    foe('xl_soldier', 'militia', 5, 8, 3, { behaviour: 'hold' }),
    foe('xl_archer', 'bowman', 5, 6, 1, { behaviour: 'hold' }),
    foe('xl_archer', 'bowman', 5, 9, 1, { behaviour: 'hold' }),
  ],
  gates: [{ pos: at(7, 2), hp: 1800 }],
  objective: { kind: 'defeat', units: ['hua_xiong'] },
  objectiveText: '勝利：擊破華雄　敗北：劉備撤退',
  maxDays: 20,
  before: [
    say('', '十八路諸侯會盟討董。董卓派華雄把守汜水關，聯軍接連有將領戰死。'),
    say('hua_xiong', '關東鼠輩，誰敢再來送死？'),
    say('guan_yu', '小將願往，斬華雄之頭獻於帳下。'),
    say('liu_bei', '關上有弓手，莫在城牆下久留。先破華雄，城門不必強攻。'),
  ],
  talks: [{ turn: 2, lines: [say('zhang_fei', '二哥，這華雄就讓給你了！俺去收拾那些騎兵。')] }],
  villages: [{ hex: at(8, 7), treasure: 'iron_spear', text: '附近的鐵匠送來一柄鐵槍。' }],
  after: [
    say('', '關羽出戰，片刻之間便提華雄首級而回，帳中的熱酒還是溫的。'),
    say('', '董卓大驚，親率大軍屯於虎牢關，以呂布為先鋒。'),
  ],
  rewards: { gold: 1200 },
  shop: ['bronze_sword', 'iron_spear', 'leather_armor', 'war_manual', 'good_horse'],
  seed: 190,
};

const CH5: ChapterSpec = {
  id: 'hulaoguan',
  title: '第五章　虎牢關',
  summary: '呂布騎赤兔、持方天畫戟出關迎戰，劉關張三人合力相抗。',
  map: map('hulaoguan', '虎牢關', [
    'mmmmm#tttt#mmmmm',
    'mmmmm#tCtt#mmmmm',
    'mmmm###G###mmmmm',
    'mmm...........mm',
    'mm.....gg.......',
    'm....ggggg.....m',
    '.....ggg....f...',
    '..ff.......fff..',
    '.fff..v.........',
    '..f.............',
    '................',
  ]),
  deployCap: 4,
  starts: [at(5, 10), at(7, 10), at(9, 10), at(11, 10)],
  forced: ['liu_bei'],
  enemies: [
    foe('lu_bu', 'heavy_cav', 9, 7, 5, { id: 'lu_bu', treasures: { weapon: 'halberd', horse: 'red_hare' }, drop: 'red_hare' }),
    foe('zhang_liao', 'heavy_cav', 7, 4, 4, { id: 'zhang_liao', behaviour: 'guard', guardPos: at(4, 4) }),
    foe('gao_shun', 'heavy_foot', 7, 10, 4, { id: 'gao_shun', behaviour: 'guard', guardPos: at(10, 4) }),
    foe('li_ru', 'advisor', 7, 7, 3, { id: 'li_ru', behaviour: 'guard', guardPos: at(7, 3) }),
    foe('xl_rider', 'light_cav', 6, 3, 6),
    foe('xl_archer', 'bowman', 6, 6, 1, { behaviour: 'hold' }),
    foe('xl_archer', 'bowman', 6, 9, 1, { behaviour: 'hold' }),
  ],
  gates: [{ pos: at(7, 2), hp: 2400 }],
  objective: { kind: 'survive', orDefeat: ['lu_bu'] },
  objectiveText: '勝利：撐過 12 回合或擊破呂布　敗北：劉備撤退',
  // 呂布坐鎮：這一章用指揮範圍，呂布身邊的部隊更強，劉備身邊的也是。
  modules: { command: true },
  maxDays: 12,
  before: [
    say('', '虎牢關前，呂布頭戴紫金冠、手持方天畫戟、坐下赤兔馬，連敗聯軍諸將。'),
    say('lu_bu', '天下英雄，有誰能接我十合？'),
    say('zhang_fei', '三姓家奴休走！燕人張飛在此！'),
    say('liu_bei', '呂布勇冠三軍，不可單打獨鬥。三人圍住他輪番進攻，簡雍在後方回復兵力。'),
  ],
  talks: [
    { turn: 1, lines: [say('', '提示：呂布武力極高。撐過 12 回合他就會退兵；想擊破他，就用包圍與回復輪番消耗。')] },
    { turn: 5, lines: [say('lu_bu', '哼，三個打一個，算什麼英雄！')] },
  ],
  villages: [{ hex: at(6, 8), treasure: 'leather_armor', text: '關外的農家獻上皮甲。' }],
  after: [
    say('', '三英戰呂布，呂布抵擋不住，撥馬退回關內。聯軍士氣大振。'),
    say('liu_bei', '此戰雖勝，董卓未除。我兄弟三人，終有一日要匡扶漢室。'),
    say('', '示範到此結束，感謝遊玩。可以在戰棋工坊做自己的章節。'),
  ],
  rewards: { gold: 1500, treasures: ['sunzi'] },
  shop: ['bronze_sword', 'iron_spear', 'leather_armor', 'war_manual', 'good_horse'],
  seed: 191,
};

export const DEMO_PACK: SrpgPack = {
  id: 'taoyuan-demo',
  name: '桃園英傑傳（示範）',
  rules: {
    ...DEFAULT_SRPG_RULES,
    lords: ['liu_bei'],
    modules: {
      bonds: { on: true, lead: 5, war: 5, maxAllies: 2 },
      assist: { on: true, ratio: 0.3, exp: 6 },
      strategist: { on: true },
      favoredTerrain: { on: true, damageMul: 1.25 },
      spirit: { on: true, uses: 2 },
      will: { on: true, start: 100, max: 150, specialAt: 130, specialMul: 1.5, specialCost: 30 },
    },
  },
  spirits: { liu_bei: ['guard', 'focus'], guan_yu: ['valor', 'sure_hit'], zhang_fei: ['valor', 'focus'], jian_yong: ['dodge', 'focus'] },
  bonds: [
    { a: 'liu_bei', b: 'guan_yu', name: '桃園結義' },
    { a: 'liu_bei', b: 'zhang_fei', name: '桃園結義' },
    { a: 'guan_yu', b: 'zhang_fei', name: '桃園結義' },
    { a: 'liu_bei', b: 'jian_yong', name: '同鄉舊識' },
  ],
  favored: { guan_yu: ['plain', 'grass'], zhang_fei: ['forest', 'mountain'], liu_bei: ['village', 'town'], jian_yong: ['forest'], lu_bu: ['plain', 'grass'], hua_xiong: ['plain'] },
  terrains: SRPG_TERRAINS,
  lines: DEFAULT_LINES,
  classes: DEFAULT_CLASSES,
  tactics: SRPG_TACTICS,
  treasures: DEFAULT_TREASURES,
  officers: DEMO_OFFICERS,
  chapters: [CH1, CH2, CH3, CH4, CH5],
  startRoster: [
    { officerId: 'liu_bei', classId: 'hero', level: 3, treasures: { weapon: 'twin_swords' } },
    { officerId: 'guan_yu', classId: 'light_cav', level: 3, treasures: { weapon: 'green_dragon' }, deathQuote: '兄長……雲長不能再隨侍左右了。' },
    { officerId: 'zhang_fei', classId: 'militia', level: 3, treasures: { weapon: 'serpent_spear' }, deathQuote: '大哥、二哥……俺先走一步……' },
  ],
  startGold: 300,
};
