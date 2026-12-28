/**
 * 194年・群雄割據. People, places and events come from 《三國演義》 (public domain).
 * Every number (abilities, city sizes, lifespans used for natural death) is this
 * project's own and deliberately not copied from any commercial game.
 */
import type { CampaignScenarioSpec, OfficerSpec } from '@battle-forge/rtk-rules';

type Row = [id: string, name: string, lead: number, war: number, int: number, pol: number, cha: number, born: number, death: number, faction: string | null, city: string, extra?: { loyalty?: number; hidden?: boolean; kin?: string[]; debut?: number }];

/** Affinity clusters keep officers loyal to lords of a similar outlook. */
const AFFINITY: Record<string, number> = {
  cao: 25, lu: 140, liu: 75, yuan_shu: 100, yuan_shao: 110, gongsun: 60, kong: 85, li_jue: 130,
  ma: 50, zhang_lu: 90, liu_biao: 95, liu_zhang: 92, liu_yao: 88, wang_lang: 80, sun: 60,
};

const ROWS: Row[] = [
  // 曹操軍
  ['cao_cao', '曹操', 96, 72, 92, 94, 96, 155, 220, 'cao', 'chenliu', { kin: ['cao_pi', 'cao_ren', 'cao_hong'] }],
  ['xiahou_dun', '夏侯惇', 88, 90, 58, 66, 80, 157, 220, 'cao', 'chenliu', { loyalty: 100 }],
  ['xiahou_yuan', '夏侯淵', 86, 90, 54, 50, 72, 160, 219, 'cao', 'qiao', { loyalty: 100 }],
  ['cao_ren', '曹仁', 88, 84, 62, 52, 72, 168, 223, 'cao', 'qiao', { loyalty: 100 }],
  ['cao_hong', '曹洪', 74, 78, 44, 40, 62, 168, 232, 'cao', 'chenliu', { loyalty: 100 }],
  ['xun_yu', '荀彧', 52, 14, 95, 98, 88, 163, 212, 'cao', 'chenliu', { loyalty: 92 }],
  ['cheng_yu', '程昱', 66, 50, 90, 80, 52, 141, 220, 'cao', 'qiao', { loyalty: 90 }],
  ['dian_wei', '典韋', 56, 95, 34, 20, 40, 160, 215, 'cao', 'chenliu', { loyalty: 96 }],
  ['yu_jin', '于禁', 80, 74, 66, 56, 52, 160, 221, 'cao', 'qiao', { loyalty: 85 }],
  ['li_dian', '李典', 74, 74, 74, 66, 70, 174, 209, 'cao', 'chenliu', { loyalty: 88 }],
  ['yue_jin', '樂進', 78, 84, 50, 40, 56, 165, 218, 'cao', 'qiao', { loyalty: 88 }],
  ['cao_pi', '曹丕', 72, 70, 80, 82, 78, 187, 226, null, 'chenliu', { kin: ['cao_cao'], debut: 203 }],
  ['guo_jia', '郭嘉', 40, 14, 98, 82, 82, 170, 207, null, 'xuchang', { hidden: true }],
  ['xu_chu', '許褚', 64, 96, 34, 22, 50, 170, 230, null, 'qiao', { hidden: true }],
  ['sima_yi', '司馬懿', 96, 64, 97, 92, 84, 179, 251, null, 'luoyang', { hidden: true, debut: 200 }],
  ['xu_huang', '徐晃', 86, 88, 62, 50, 60, 165, 227, null, 'luoyang', { hidden: true }],
  // 呂布軍
  ['lu_bu', '呂布', 90, 100, 26, 12, 40, 161, 215, 'lu', 'puyang'],
  ['chen_gong', '陳宮', 74, 52, 88, 76, 60, 160, 215, 'lu', 'puyang', { loyalty: 82 }],
  ['zhang_liao', '張遼', 92, 92, 76, 58, 78, 169, 222, 'lu', 'puyang', { loyalty: 70 }],
  ['gao_shun', '高順', 82, 84, 50, 40, 60, 165, 215, 'lu', 'puyang', { loyalty: 96 }],
  ['zang_ba', '臧霸', 76, 76, 50, 46, 60, 160, 230, 'lu', 'puyang', { loyalty: 70 }],
  // 劉備軍
  ['liu_bei', '劉備', 76, 72, 76, 78, 99, 161, 223, 'liu', 'xiaopei'],
  ['guan_yu', '關羽', 95, 97, 76, 63, 93, 160, 220, 'liu', 'xiaopei', { loyalty: 100 }],
  ['zhang_fei', '張飛', 86, 98, 32, 22, 45, 165, 221, 'liu', 'xiaopei', { loyalty: 100 }],
  ['jian_yong', '簡雍', 42, 35, 72, 70, 80, 165, 222, 'liu', 'xiapi', { loyalty: 96 }],
  ['mi_zhu', '糜竺', 40, 30, 70, 82, 85, 165, 221, 'liu', 'xiapi', { loyalty: 92 }],
  ['sun_qian', '孫乾', 38, 30, 72, 75, 82, 165, 222, 'liu', 'xiapi', { loyalty: 92 }],
  ['chen_deng', '陳登', 70, 60, 86, 84, 72, 163, 215, null, 'xiapi', { hidden: true }],
  ['zhuge_liang', '諸葛亮', 94, 38, 100, 96, 94, 181, 234, null, 'xiangyang', { hidden: true, debut: 197 }],
  ['pang_tong', '龐統', 70, 34, 98, 84, 64, 179, 220, null, 'xiangyang', { hidden: true, debut: 199 }],
  ['xu_shu', '徐庶', 74, 64, 92, 80, 82, 170, 234, null, 'wan', { hidden: true }],
  ['wei_yan', '魏延', 82, 90, 66, 44, 50, 175, 234, null, 'xiangyang', { hidden: true }],
  // 袁術軍（孫策舊部在廬江）
  ['yuan_shu', '袁術', 64, 60, 62, 58, 70, 155, 205, 'yuan_shu', 'shouchun'],
  ['ji_ling', '紀靈', 74, 80, 40, 36, 50, 160, 210, 'yuan_shu', 'shouchun', { loyalty: 85 }],
  ['zhang_xun', '張勳', 68, 66, 48, 44, 46, 160, 210, 'yuan_shu', 'runan', { loyalty: 75 }],
  ['yan_xiang', '閻象', 30, 20, 76, 72, 60, 160, 210, 'yuan_shu', 'shouchun', { loyalty: 70 }],
  ['sun_ce', '孫策', 92, 92, 70, 70, 92, 175, 205, 'yuan_shu', 'lujiang', { loyalty: 55, kin: ['sun_quan'] }],
  ['cheng_pu', '程普', 80, 76, 72, 66, 76, 150, 215, 'yuan_shu', 'lujiang', { loyalty: 55 }],
  ['huang_gai', '黃蓋', 78, 80, 66, 60, 70, 150, 215, 'yuan_shu', 'lujiang', { loyalty: 55 }],
  ['han_dang', '韓當', 76, 82, 50, 46, 60, 155, 227, 'yuan_shu', 'lujiang', { loyalty: 55 }],
  ['zhou_yu', '周瑜', 96, 72, 96, 86, 94, 175, 215, null, 'lujiang', { hidden: true }],
  ['lu_su', '魯肅', 80, 56, 92, 90, 88, 172, 217, null, 'lujiang', { hidden: true }],
  ['lu_meng', '呂蒙', 88, 82, 90, 72, 80, 178, 220, null, 'lujiang', { hidden: true, debut: 196 }],
  ['sun_quan', '孫權', 80, 66, 82, 86, 94, 182, 252, null, 'lujiang', { kin: ['sun_ce'], debut: 196 }],
  ['lu_xun', '陸遜', 94, 66, 96, 88, 86, 183, 245, null, 'kuaiji', { hidden: true, debut: 200 }],
  // 袁紹軍
  ['yuan_shao', '袁紹', 82, 70, 76, 74, 92, 154, 205, 'yuan_shao', 'ye', { kin: ['yuan_tan', 'yuan_shang'] }],
  ['yuan_tan', '袁譚', 66, 66, 50, 50, 56, 173, 215, 'yuan_shao', 'pingyuan', { loyalty: 100 }],
  ['yuan_shang', '袁尚', 70, 70, 54, 56, 70, 178, 215, 'yuan_shao', 'ye', { loyalty: 100 }],
  ['yan_liang', '顏良', 82, 94, 40, 30, 50, 160, 215, 'yuan_shao', 'nanpi', { loyalty: 90 }],
  ['wen_chou', '文醜', 80, 94, 30, 24, 48, 160, 215, 'yuan_shao', 'ye', { loyalty: 90 }],
  ['tian_feng', '田豐', 72, 30, 94, 84, 60, 150, 210, 'yuan_shao', 'ye', { loyalty: 85 }],
  ['ju_shou', '沮授', 80, 36, 94, 88, 70, 150, 210, 'yuan_shao', 'ye', { loyalty: 88 }],
  ['shen_pei', '審配', 78, 54, 80, 78, 60, 150, 215, 'yuan_shao', 'nanpi', { loyalty: 92 }],
  ['zhang_he', '張郃', 88, 88, 68, 56, 66, 165, 231, 'yuan_shao', 'nanpi', { loyalty: 70 }],
  ['gao_lan', '高覽', 76, 80, 40, 36, 50, 165, 215, 'yuan_shao', 'pingyuan', { loyalty: 70 }],
  ['xu_you', '許攸', 30, 20, 86, 70, 40, 155, 215, 'yuan_shao', 'ye', { loyalty: 55 }],
  // 公孫瓚軍
  ['gongsun_zan', '公孫瓚', 84, 82, 64, 58, 76, 155, 210, 'gongsun', 'beiping', { kin: ['gongsun_xu'] }],
  ['gongsun_xu', '公孫續', 60, 62, 40, 40, 50, 176, 215, 'gongsun', 'ji', { loyalty: 100 }],
  ['zhao_yun', '趙雲', 92, 96, 76, 64, 82, 168, 229, 'gongsun', 'beiping', { loyalty: 45 }],
  ['tian_kai', '田楷', 66, 60, 52, 50, 50, 160, 210, 'gongsun', 'ji', { loyalty: 80 }],
  // 孔融軍
  ['kong_rong', '孔融', 44, 22, 76, 66, 88, 153, 212, 'kong', 'beihai'],
  ['wu_an', '武安國', 66, 78, 30, 20, 40, 160, 215, 'kong', 'beihai', { loyalty: 85 }],
  // 李傕軍
  ['li_jue', '李傕', 76, 76, 34, 22, 30, 150, 205, 'li_jue', 'changan'],
  ['guo_si', '郭汜', 72, 74, 30, 20, 30, 150, 205, 'li_jue', 'changan', { loyalty: 60 }],
  ['jia_xu', '賈詡', 80, 50, 98, 84, 60, 147, 223, 'li_jue', 'changan', { loyalty: 45 }],
  ['fan_chou', '樊稠', 70, 74, 28, 20, 30, 150, 205, 'li_jue', 'changan', { loyalty: 60 }],
  // 馬騰軍
  ['ma_teng', '馬騰', 82, 82, 50, 54, 82, 156, 212, 'ma', 'tianshui', { kin: ['ma_chao'] }],
  ['ma_chao', '馬超', 88, 97, 40, 30, 82, 176, 222, 'ma', 'tianshui', { loyalty: 100 }],
  ['han_sui', '韓遂', 78, 74, 70, 60, 70, 150, 215, 'ma', 'tianshui', { loyalty: 60 }],
  ['pang_de', '龐德', 80, 92, 64, 40, 66, 170, 219, 'ma', 'tianshui', { loyalty: 85 }],
  ['jiang_wei', '姜維', 92, 88, 90, 72, 80, 202, 264, null, 'tianshui', { hidden: true }],
  // 張魯軍
  ['zhang_lu', '張魯', 60, 40, 74, 80, 80, 160, 216, 'zhang_lu', 'hanzhong'],
  ['yan_pu', '閻圃', 40, 20, 80, 78, 66, 160, 230, 'zhang_lu', 'hanzhong', { loyalty: 90 }],
  ['yang_ren', '楊任', 68, 70, 50, 40, 50, 165, 215, 'zhang_lu', 'hanzhong', { loyalty: 85 }],
  // 劉表軍
  ['liu_biao', '劉表', 68, 40, 74, 84, 86, 142, 208, 'liu_biao', 'xiangyang', { kin: ['liu_qi'] }],
  ['liu_qi', '劉琦', 40, 30, 60, 66, 70, 175, 209, 'liu_biao', 'jiangling', { loyalty: 100 }],
  ['cai_mao', '蔡瑁', 74, 66, 70, 60, 50, 160, 215, 'liu_biao', 'xiangyang', { loyalty: 80 }],
  ['kuai_yue', '蒯越', 50, 30, 88, 82, 66, 160, 214, 'liu_biao', 'xiangyang', { loyalty: 85 }],
  ['wen_pin', '文聘', 80, 80, 60, 56, 70, 170, 226, 'liu_biao', 'jiangling', { loyalty: 85 }],
  ['huang_zu', '黃祖', 70, 64, 50, 40, 40, 150, 208, 'liu_biao', 'jiangxia', { loyalty: 85 }],
  ['huang_zhong', '黃忠', 86, 94, 60, 50, 70, 148, 220, 'liu_biao', 'jiangling', { loyalty: 70 }],
  ['gan_ning', '甘寧', 84, 92, 70, 30, 60, 175, 222, null, 'jiangxia', { hidden: true }],
  // 劉璋軍
  ['liu_zhang', '劉璋', 40, 30, 50, 62, 66, 162, 220, 'liu_zhang', 'chengdu'],
  ['zhang_ren', '張任', 82, 84, 70, 50, 60, 165, 214, 'liu_zhang', 'zitong', { loyalty: 95 }],
  ['yan_yan', '嚴顏', 80, 82, 66, 60, 70, 150, 220, 'liu_zhang', 'chengdu', { loyalty: 85 }],
  ['huang_quan', '黃權', 76, 50, 84, 80, 70, 165, 240, 'liu_zhang', 'chengdu', { loyalty: 85 }],
  ['fa_zheng', '法正', 60, 40, 94, 80, 56, 176, 220, 'liu_zhang', 'chengdu', { loyalty: 50 }],
  ['zhang_song', '張松', 30, 20, 86, 82, 30, 165, 213, 'liu_zhang', 'chengdu', { loyalty: 50 }],
  // 劉繇軍
  ['liu_yao', '劉繇', 50, 40, 62, 66, 70, 157, 198, 'liu_yao', 'qua'],
  ['taishi_ci', '太史慈', 82, 92, 66, 50, 74, 166, 206, 'liu_yao', 'qua', { loyalty: 70 }],
  ['zhang_ying', '張英', 64, 62, 40, 36, 40, 160, 200, 'liu_yao', 'qua', { loyalty: 80 }],
  // 王朗軍
  ['wang_lang', '王朗', 56, 30, 74, 78, 70, 154, 228, 'wang_lang', 'kuaiji'],
  ['yu_fan', '虞翻', 40, 30, 82, 74, 50, 164, 233, 'wang_lang', 'kuaiji', { loyalty: 70 }],
];

export const RTK194_OFFICERS: Record<string, OfficerSpec> = Object.fromEntries(
  ROWS.map(([id, name, lead, war, int, pol, cha]) => [id, { id, name, stats: { lead, war, int, pol, cha } }]),
);

type CityRow = [id: string, name: string, owner: string | null, x: number, y: number, size: 1 | 2 | 3, troops: number, defense: number];

const CITIES: CityRow[] = [
  ['ji', '薊', 'gongsun', 70, 5, 2, 6000, 700],
  ['beiping', '北平', 'gongsun', 86, 9, 1, 7000, 900],
  ['nanpi', '南皮', 'yuan_shao', 72, 18, 2, 17000, 1100],
  ['pingyuan', '平原', 'yuan_shao', 66, 28, 2, 9000, 800],
  ['ye', '鄴', 'yuan_shao', 52, 23, 3, 18000, 1800],
  ['beihai', '北海', 'kong', 86, 30, 2, 6000, 700],
  ['puyang', '濮陽', 'lu', 60, 35, 2, 13000, 1100],
  ['chenliu', '陳留', 'cao', 52, 43, 3, 13000, 1300],
  ['xiaopei', '小沛', 'liu', 70, 42, 1, 6000, 600],
  ['xiapi', '下邳', 'liu', 82, 47, 3, 9000, 1200],
  ['qiao', '譙', 'cao', 64, 51, 2, 9000, 900],
  ['xuchang', '許昌', null, 48, 51, 2, 0, 500],
  ['luoyang', '洛陽', null, 40, 40, 2, 0, 400],
  ['changan', '長安', 'li_jue', 24, 40, 3, 15000, 1600],
  ['tianshui', '天水', 'ma', 8, 36, 1, 11000, 800],
  ['hanzhong', '漢中', 'zhang_lu', 20, 55, 2, 9000, 1400],
  ['wan', '宛', null, 40, 59, 2, 0, 500],
  ['runan', '汝南', 'yuan_shu', 56, 60, 2, 7000, 800],
  ['shouchun', '壽春', 'yuan_shu', 70, 60, 3, 13000, 1400],
  ['guangling', '廣陵', null, 88, 57, 1, 0, 400],
  ['lujiang', '廬江', 'yuan_shu', 70, 70, 1, 6000, 600],
  ['qua', '曲阿', 'liu_yao', 86, 67, 2, 8000, 800],
  ['kuaiji', '會稽', 'wang_lang', 90, 82, 2, 6000, 700],
  ['xiangyang', '襄陽', 'liu_biao', 42, 67, 3, 14000, 1500],
  ['jiangxia', '江夏', 'liu_biao', 58, 73, 2, 8000, 900],
  ['jiangling', '江陵', 'liu_biao', 40, 80, 2, 9000, 1000],
  ['zitong', '梓潼', 'liu_zhang', 16, 66, 1, 8000, 1200],
  ['chengdu', '成都', 'liu_zhang', 10, 80, 3, 16000, 1700],
];

const LINKS: Array<[string, string]> = [
  ['ji', 'beiping'], ['ji', 'nanpi'], ['nanpi', 'pingyuan'], ['nanpi', 'ye'], ['pingyuan', 'ye'], ['pingyuan', 'beihai'], ['pingyuan', 'puyang'],
  ['ye', 'puyang'], ['ye', 'luoyang'], ['beihai', 'xiaopei'], ['puyang', 'chenliu'], ['puyang', 'xiaopei'], ['chenliu', 'xuchang'], ['chenliu', 'qiao'],
  ['chenliu', 'luoyang'], ['xiaopei', 'xiapi'], ['xiaopei', 'qiao'], ['xiapi', 'guangling'], ['xiapi', 'shouchun'], ['qiao', 'shouchun'], ['qiao', 'runan'],
  ['qiao', 'xuchang'], ['xuchang', 'runan'], ['xuchang', 'wan'], ['xuchang', 'luoyang'], ['luoyang', 'changan'], ['luoyang', 'wan'], ['changan', 'tianshui'],
  ['changan', 'hanzhong'], ['hanzhong', 'zitong'], ['wan', 'runan'], ['wan', 'xiangyang'], ['runan', 'shouchun'], ['runan', 'jiangxia'],
  ['shouchun', 'guangling'], ['shouchun', 'lujiang'], ['guangling', 'qua'], ['lujiang', 'jiangxia'], ['lujiang', 'qua'], ['qua', 'kuaiji'],
  ['xiangyang', 'jiangxia'], ['xiangyang', 'jiangling'], ['jiangxia', 'jiangling'], ['jiangling', 'chengdu'], ['zitong', 'chengdu'],
];

const SIZE = {
  1: { population: 150000, agriculture: 240, commerce: 200, gold: 600, food: 8000 },
  2: { population: 260000, agriculture: 330, commerce: 290, gold: 1000, food: 12000 },
  3: { population: 400000, agriculture: 420, commerce: 400, gold: 1600, food: 18000 },
} as const;

export const RTK194_CITY_POS: Record<string, { x: number; y: number }> = Object.fromEntries(CITIES.map(([id, , , x, y]) => [id, { x, y }]));

export const RTK194: CampaignScenarioSpec = {
  id: 'rtk194',
  name: '194年・群雄割據',
  startYear: 194,
  startMonth: 1,
  playerFaction: 'liu',
  factions: [
    { id: 'cao', name: '曹操軍', color: '#2f5fb3', ruler: 'cao_cao' },
    { id: 'lu', name: '呂布軍', color: '#8a3fb3', ruler: 'lu_bu' },
    { id: 'liu', name: '劉備軍', color: '#2f7a3f', ruler: 'liu_bei' },
    { id: 'yuan_shu', name: '袁術軍', color: '#b38a2f', ruler: 'yuan_shu' },
    { id: 'yuan_shao', name: '袁紹軍', color: '#c9b23a', ruler: 'yuan_shao' },
    { id: 'gongsun', name: '公孫瓚軍', color: '#d9d9d9', ruler: 'gongsun_zan' },
    { id: 'kong', name: '孔融軍', color: '#7fb3d5', ruler: 'kong_rong' },
    { id: 'li_jue', name: '李傕軍', color: '#5d6d7e', ruler: 'li_jue' },
    { id: 'ma', name: '馬騰軍', color: '#a04000', ruler: 'ma_teng' },
    { id: 'zhang_lu', name: '張魯軍', color: '#d68910', ruler: 'zhang_lu' },
    { id: 'liu_biao', name: '劉表軍', color: '#16a085', ruler: 'liu_biao' },
    { id: 'liu_zhang', name: '劉璋軍', color: '#af7ac5', ruler: 'liu_zhang' },
    { id: 'liu_yao', name: '劉繇軍', color: '#85929e', ruler: 'liu_yao' },
    { id: 'wang_lang', name: '王朗軍', color: '#a9cce3', ruler: 'wang_lang' },
  ],
  cities: CITIES.map(([id, name, owner, , , size, troops, defense]) => {
    const t = SIZE[size];
    return {
      id,
      name,
      owner,
      adjacent: LINKS.filter(([a, b]) => a === id || b === id).map(([a, b]) => (a === id ? b : a)),
      population: t.population,
      agriculture: t.agriculture,
      agricultureMax: Math.round(t.agriculture * 2.2),
      commerce: t.commerce,
      commerceMax: Math.round(t.commerce * 2.2),
      floodControl: 50,
      defense,
      defenseMax: 2000 + 500 * size,
      gold: owner ? t.gold : 200,
      food: owner ? t.food : 2000,
      troops,
      training: owner ? 50 : 0,
      loyalty: 60,
    };
  }),
  officers: ROWS.map(([id, , , , , , , born, death, faction, city, extra]) => ({
    id,
    faction,
    city,
    born,
    deathYear: death,
    loyalty: extra?.loyalty,
    hidden: extra?.hidden ?? (faction === null ? true : undefined),
    kin: extra?.kin,
    debutYear: extra?.debut,
    affinity: (faction ? AFFINITY[faction] : 75) + ((born * 7) % 9) - 4,
  })),
  events: [
    {
      id: 'sun_ce_independence',
      trigger: { kind: 'monthStart', year: 195, month: 2, requires: { officerFaction: { sun_ce: 'yuan_shu' } } },
      actions: [
        { kind: 'independence', officer: 'sun_ce', city: 'lujiang', faction: { id: 'sun', name: '孫策軍', color: '#c0392b' }, followers: ['cheng_pu', 'huang_gai', 'han_dang', 'zhou_yu', 'lu_su'] },
        { kind: 'log', text: '孫策以玉璽向袁術借兵，脫離袁術，周瑜、魯肅來投。' },
      ],
    },
    {
      id: 'sun_quan_joins',
      trigger: { kind: 'monthStart', year: 196, month: 2, requires: { factionAlive: ['sun'], officerStatus: { sun_quan: ['free'] } } },
      actions: [{ kind: 'joinFaction', officer: 'sun_quan', faction: 'sun' }, { kind: 'joinFaction', officer: 'lu_meng', faction: 'sun' }],
    },
    {
      id: 'guo_jia_joins',
      trigger: { kind: 'monthStart', year: 196, month: 3, requires: { factionAlive: ['cao'], officerStatus: { guo_jia: ['free'] } } },
      actions: [{ kind: 'joinFaction', officer: 'guo_jia', faction: 'cao' }, { kind: 'log', text: '荀彧舉薦郭嘉，郭嘉投效曹操。' }],
    },
    {
      id: 'yuan_shu_emperor',
      trigger: { kind: 'monthStart', year: 197, month: 1, requires: { factionAlive: ['yuan_shu'] } },
      actions: [
        { kind: 'log', text: '袁術在壽春稱帝，天下群雄與之斷交。' },
        { kind: 'breakAlliances', faction: 'yuan_shu' },
        { kind: 'loyaltyShift', faction: 'yuan_shu', delta: -10 },
      ],
    },
    {
      id: 'zhao_yun_to_liu',
      trigger: { kind: 'monthStart', month: 6, requires: { factionDead: ['gongsun'], factionAlive: ['liu'], officerStatus: { zhao_yun: ['free'] } } },
      actions: [{ kind: 'joinFaction', officer: 'zhao_yun', faction: 'liu' }, { kind: 'log', text: '公孫瓚敗亡，趙雲前來投奔劉備。' }],
    },
    {
      id: 'three_visits',
      trigger: { kind: 'monthStart', year: 207, month: 1, requires: { factionAlive: ['liu'], officerStatus: { zhuge_liang: ['free'] } } },
      actions: [{ kind: 'joinFaction', officer: 'zhuge_liang', faction: 'liu' }, { kind: 'log', text: '劉備三顧茅廬，諸葛亮出山。' }],
    },
  ],
  seed: 194,
};
