import { COMMANDER_SKILL_CATALOG } from '../engine/commanders';
import type { CommanderSpec, DataPack, ScenarioConfig, Vec2 } from '../types';
import { applyBuiltInArtBackground } from './artCatalog';
import { importEraIntoPack } from './eraCatalog';

const NAVAL_HISTORICAL_COMMANDERS: Record<string, CommanderSpec> = {
  // 1866 Battle of Lissa (1850-1870)
  cmd_tegetthoff: {
    id: 'cmd_tegetthoff', name: '威廉·馮·特格特霍夫', title: '奧地利海軍提督', tier: 'fleet', faction: 'blue',
    leadership: 94, command: 93, attack: 92, defense: 86, mobility: 94, melee: 98,
    bio: '於利薩海戰以鐵甲艦三層楔形陣高速衝角突穿義大利單縱艦隊，締造近代海戰撞角傳奇。',
    skills: [COMMANDER_SKILL_CATALOG.gale_charge, COMMANDER_SKILL_CATALOG.rally_cry],
  },
  cmd_persano: {
    id: 'cmd_persano', name: '卡洛·迪·培爾薩諾', title: '義大利艦隊司令', tier: 'fleet', faction: 'red',
    leadership: 74, command: 72, attack: 80, defense: 82, mobility: 74, melee: 70,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },

  // 1894 Yalu River (1870-1890)
  cmd_ding_ruchang: {
    id: 'cmd_ding_ruchang', name: '丁汝昌', title: '北洋水師提督', tier: 'fleet', faction: 'blue',
    leadership: 86, command: 78, attack: 80, defense: 90, mobility: 72, melee: 82,
    bio: '率北洋水師鐵甲主力以人字橫陣迎戰聯合艦隊，負傷猶坐鎮定遠督戰。',
    skills: [COMMANDER_SKILL_CATALOG.iron_wall, COMMANDER_SKILL_CATALOG.rally_cry],
  },
  cmd_deng_shichang: {
    id: 'cmd_deng_shichang', name: '鄧世昌', title: '致遠艦管帶', tier: 'division', faction: 'blue',
    leadership: 92, command: 86, attack: 88, defense: 82, mobility: 90, melee: 95,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },
  cmd_liu_buchan: {
    id: 'cmd_liu_buchan', name: '劉步蟾', title: '定遠艦管帶', tier: 'division', faction: 'blue',
    leadership: 82, command: 84, attack: 86, defense: 88, mobility: 74, melee: 76,
    skills: [COMMANDER_SKILL_CATALOG.precision_barrage],
  },
  cmd_lin_yongsheng: {
    id: 'cmd_lin_yongsheng', name: '林永昇', title: '經遠艦管帶', tier: 'division', faction: 'blue',
    leadership: 86, command: 84, attack: 84, defense: 86, mobility: 82, melee: 86,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_ito_sukeyuki: {
    id: 'cmd_ito_sukeyuki', name: '伊東祐亨', title: '聯合艦隊司令長官', tier: 'fleet', faction: 'red',
    leadership: 88, command: 92, attack: 88, defense: 84, mobility: 90, melee: 78,
    skills: [COMMANDER_SKILL_CATALOG.pincer_ambush],
  },
  cmd_tsuboi_kozo: {
    id: 'cmd_tsuboi_kozo', name: '坪井航三', title: '第一遊擊隊司令', tier: 'division', faction: 'red',
    leadership: 86, command: 90, attack: 88, defense: 78, mobility: 95, melee: 80,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },

  // 1905 Tsushima Strait (1890-1910)
  cmd_togo_heihachiro: {
    id: 'cmd_togo_heihachiro', name: '東鄉平八郎', title: '聯合艦隊司令長官', tier: 'fleet', faction: 'blue',
    leadership: 96, command: 96, attack: 95, defense: 90, mobility: 88, melee: 82,
    bio: '於對馬海峽大膽實施敵前大迴轉「丁字戰法」，集中全艦隊砲火重創俄國波羅的海艦隊。',
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo, COMMANDER_SKILL_CATALOG.precision_barrage],
  },
  cmd_kamimura: {
    id: 'cmd_kamimura', name: '上村彥之丞', title: '第二艦隊司令長官', tier: 'division', faction: 'blue',
    leadership: 88, command: 88, attack: 88, defense: 84, mobility: 90, melee: 80,
    skills: [COMMANDER_SKILL_CATALOG.pincer_ambush],
  },
  cmd_rozhestvensky: {
    id: 'cmd_rozhestvensky', name: '羅傑斯特文斯基', title: '第二太平洋艦隊司令', tier: 'fleet', faction: 'red',
    leadership: 82, command: 78, attack: 82, defense: 86, mobility: 72, melee: 75,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_nebogatov: {
    id: 'cmd_nebogatov', name: '涅鮑加托夫', title: '第三太平洋艦隊司令', tier: 'division', faction: 'red',
    leadership: 76, command: 76, attack: 78, defense: 82, mobility: 70, melee: 72,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },

  // 1916 Jutland (1910-1930)
  cmd_jellicoe: {
    id: 'cmd_jellicoe', name: '約翰·傑利科', title: '英國大艦隊總司令', tier: 'fleet', faction: 'blue',
    leadership: 90, command: 92, attack: 88, defense: 92, mobility: 82, melee: 76,
    skills: [COMMANDER_SKILL_CATALOG.precision_barrage, COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_beatty: {
    id: 'cmd_beatty', name: '大衛·貝蒂', title: '戰列巡洋艦艦隊司令', tier: 'division', faction: 'blue',
    leadership: 88, command: 84, attack: 91, defense: 76, mobility: 92, melee: 84,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },
  cmd_scheer: {
    id: 'cmd_scheer', name: '萊因哈特·舍爾', title: '德國公海艦隊總司令', tier: 'fleet', faction: 'red',
    leadership: 90, command: 91, attack: 88, defense: 90, mobility: 84, melee: 80,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_hipper: {
    id: 'cmd_hipper', name: '弗朗茨·馮·希佩爾', title: '第一偵察群司令', tier: 'division', faction: 'red',
    leadership: 92, command: 93, attack: 93, defense: 86, mobility: 92, melee: 84,
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo],
  },

  // 1941 Denmark Strait & 1942 Midway (1930-1940)
  cmd_holland: {
    id: 'cmd_holland', name: '蘭斯洛特·霍蘭德', title: '英國戰巡分艦隊司令', tier: 'fleet', faction: 'blue',
    leadership: 86, command: 84, attack: 88, defense: 80, mobility: 88, melee: 82,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge, COMMANDER_SKILL_CATALOG.precision_barrage],
  },
  cmd_lutjens: {
    id: 'cmd_lutjens', name: '君特·呂特晏斯', title: '萊茵演習艦隊司令', tier: 'fleet', faction: 'red',
    leadership: 88, command: 88, attack: 92, defense: 88, mobility: 86, melee: 80,
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo],
  },
  cmd_spruance: {
    id: 'cmd_spruance', name: '雷蒙德·斯普魯恩斯', title: '美軍第 16 特遣艦隊司令', tier: 'fleet', faction: 'blue',
    leadership: 95, command: 97, attack: 94, defense: 92, mobility: 90, melee: 78,
    bio: '冷靜精準掌握航空母艦波次打擊時機，於中途島一舉扭轉太平洋戰局。',
    skills: [COMMANDER_SKILL_CATALOG.precision_barrage, COMMANDER_SKILL_CATALOG.pincer_ambush],
  },
  cmd_nagumo: {
    id: 'cmd_nagumo', name: '南雲忠一', title: '第一航空艦隊司令長官', tier: 'fleet', faction: 'red',
    leadership: 84, command: 82, attack: 92, defense: 80, mobility: 88, melee: 78,
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo],
  },
};

const NAVAL_HISTORICAL_SCENARIOS: ScenarioConfig[] = [
  // 1. 1850-1870: Battle of Lissa (1866)
  {
    id: 'naval_lissa_1866',
    name: '利薩海戰（1866 · 鐵甲衝角楔形陣 vs 義大利單縱艦隊）',
    era: '1866 普奧戰爭（1850–1870）',
    description:
      '史上首次蒸汽鐵甲艦大規模會戰！特格特霍夫率奧地利 7 艘鐵甲與衝角艦組成楔形陣高速衝入義大利培爾薩諾的 7 艘鐵甲單縱艦隊，展現鐵甲衝角近身決戰！',
    domain: 'naval',
    fleetCommanders: { blue: 'cmd_tegetthoff', red: 'cmd_persano' },
    terrain: [{ id: 'lissa_island', kind: 'reef', x: 20000, y: 18200, rx: 1400, ry: 900 }],
    timeLimitSec: 540,
    objectives: [
      { id: 'lissa_flag', kind: 'destroy_flagship', label: '衝角擊沉義大利旗艦「義大利國王號」' },
      { id: 'lissa_elim', kind: 'eliminate', label: '擊潰義大利鐵甲艦隊主力' },
    ],
    units: [
      // Blue: Austrian Wedge (7 ships)
      { id: 'au_ferdinand', name: '斐迪南·馬克西米利安號（旗艦）', faction: 'blue', templateId: 'nv_1860_ram_ship', divisionId: 'au_1st', divisionName: '奧國第一鐵甲楔隊', x: 16200, y: 14000, angleDeg: 0, stanceId: 'torpedo_dash' },
      { id: 'au_habsburg', name: '哈布斯堡號鐵甲艦', faction: 'blue', templateId: 'nv_1860_broadside_ironclad', divisionId: 'au_1st', divisionName: '奧國第一鐵甲楔隊', x: 15100, y: 12900, angleDeg: 5, stanceId: 'echelon' },
      { id: 'au_drache', name: '飛龍號鐵甲艦', faction: 'blue', templateId: 'nv_1860_broadside_ironclad', divisionId: 'au_1st', divisionName: '奧國第一鐵甲楔隊', x: 15100, y: 15100, angleDeg: -5, stanceId: 'echelon' },
      { id: 'au_prinz_eugen', name: '歐根親王號衝角艦', faction: 'blue', templateId: 'nv_1860_ram_ship', divisionId: 'au_2nd', divisionName: '奧國第二支援楔隊', x: 14000, y: 11800, angleDeg: 8, stanceId: 'torpedo_dash' },
      { id: 'au_juan', name: '唐·胡安號鐵甲艦', faction: 'blue', templateId: 'nv_1860_broadside_ironclad', divisionId: 'au_2nd', divisionName: '奧國第二支援楔隊', x: 14000, y: 16200, angleDeg: -8, stanceId: 'echelon' },
      { id: 'au_kaiser', name: '皇帝號木質主力艦', faction: 'blue', templateId: 'nv_1860_steam_frigate', divisionId: 'au_2nd', divisionName: '奧國第二支援楔隊', x: 12800, y: 13400, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'au_novara', name: '諾瓦拉號蒸汽巡防艦', faction: 'blue', templateId: 'nv_1860_steam_frigate', divisionId: 'au_2nd', divisionName: '奧國第二支援楔隊', x: 12800, y: 14800, angleDeg: 0, stanceId: 'line_ahead' },
      // Red: Italian Line Ahead (7 ships)
      { id: 'it_re_ditalia', name: '義大利國王號（旗艦）', faction: 'red', templateId: 'nv_1860_broadside_ironclad', divisionId: 'it_main', divisionName: '義大利第一鐵甲隊', x: 23800, y: 13200, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'it_affondatore', name: '擊沉者號砲塔衝角艦', faction: 'red', templateId: 'nv_1860_turret_ironclad', divisionId: 'it_main', divisionName: '義大利第一鐵甲隊', x: 24900, y: 12000, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'it_palestro', name: '帕萊斯特羅號鐵甲艦', faction: 'red', templateId: 'nv_1860_broadside_ironclad', divisionId: 'it_main', divisionName: '義大利第一鐵甲隊', x: 24900, y: 14200, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'it_san_martino', name: '聖馬丁諾號鐵甲艦', faction: 'red', templateId: 'nv_1860_broadside_ironclad', divisionId: 'it_main', divisionName: '義大利第一鐵甲隊', x: 26000, y: 15200, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'it_ancona', name: '安科納號鐵甲艦', faction: 'red', templateId: 'nv_1860_broadside_ironclad', divisionId: 'it_2nd', divisionName: '義大利第二鐵甲隊', x: 24200, y: 16200, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'it_maria_pia', name: '瑪利亞·皮亞號', faction: 'red', templateId: 'nv_1860_broadside_ironclad', divisionId: 'it_2nd', divisionName: '義大利第二鐵甲隊', x: 25400, y: 17000, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'it_formidabile', name: '可畏號巡防艦', faction: 'red', templateId: 'nv_1860_steam_frigate', divisionId: 'it_2nd', divisionName: '義大利第二鐵甲隊', x: 26600, y: 12800, angleDeg: 180, stanceId: 'line_ahead' },
    ],
  },

  // 2. 1870-1890: Battle of the Yalu River (1894) — Full 10 vs 10 Historical OOB
  {
    id: 'naval_yalu_1894',
    name: '甲午黃海海戰（1894 · 北洋水師十艦人字陣 vs 聯合艦隊十艦）',
    era: '1894 甲午海戰（1870–1890）',
    description:
      '1894 年 9 月 17 日大東溝海域！依史實完整編制：北洋水師定遠、鎮遠居於人字陣中堅，致遠、靖遠、經遠、來遠、濟遠、廣甲、超勇、揚威分佈兩翼；迎戰伊東祐亨本隊六艦與坪井航三高速第一遊擊隊四艦！',
    domain: 'naval',
    fleetCommanders: { blue: 'cmd_ding_ruchang', red: 'cmd_ito_sukeyuki' },
    terrain: [{ id: 'yalu_shoal', kind: 'shoal', x: 16500, y: 10200, rx: 1400, ry: 900 }],
    timeLimitSec: 600,
    objectives: [
      { id: 'yalu_flag', kind: 'destroy_flagship', label: '重創聯合艦隊旗艦「松島號」' },
      { id: 'yalu_elim', kind: 'eliminate', label: '擊潰聯合艦隊主力' },
    ],
    units: [
      // Blue: Beiyang Fleet (10 ships in historical 鱗次人字橫陣)
      { id: 'by_dingyuan', name: '定遠號（北洋總旗艦）', faction: 'blue', templateId: 'nv_1880_citadel_ironclad', divisionId: 'by_core', divisionName: '北洋中軍鐵甲隊', x: 16200, y: 13600, angleDeg: 0, stanceId: 'line_ahead', commanderId: 'cmd_liu_buchan' },
      { id: 'by_zhenyuan', name: '鎮遠號（定遠級鐵甲艦）', faction: 'blue', templateId: 'nv_1880_citadel_ironclad', divisionId: 'by_core', divisionName: '北洋中軍鐵甲隊', x: 16200, y: 14700, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'by_zhiyuan', name: '致遠號（鄧世昌）', faction: 'blue', templateId: 'nv_1880_protected_cruiser', divisionId: 'by_wing_n', divisionName: '北洋左翼隊', x: 15200, y: 12500, angleDeg: 5, stanceId: 'echelon', commanderId: 'cmd_deng_shichang' },
      { id: 'by_laiyuan', name: '來遠號（裝甲巡洋艦）', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'by_wing_n', divisionName: '北洋左翼隊', x: 14200, y: 11400, angleDeg: 8, stanceId: 'echelon' },
      { id: 'by_jiyuan', name: '濟遠號（穹甲巡洋艦）', faction: 'blue', templateId: 'nv_1880_protected_cruiser', divisionId: 'by_wing_n', divisionName: '北洋左翼隊', x: 13200, y: 10300, angleDeg: 10, stanceId: 'echelon' },
      { id: 'by_guangjia', name: '廣甲號（木殼巡洋艦）', faction: 'blue', templateId: 'nv_1860_steam_frigate', divisionId: 'by_wing_n', divisionName: '北洋左翼隊', x: 12200, y: 9200, angleDeg: 12, stanceId: 'echelon' },
      { id: 'by_jingyuan', name: '靖遠號（致遠級穹甲艦）', faction: 'blue', templateId: 'nv_1880_protected_cruiser', divisionId: 'by_wing_s', divisionName: '北洋右翼隊', x: 15200, y: 15800, angleDeg: -5, stanceId: 'echelon' },
      { id: 'by_jingyuan2', name: '經遠號（林永昇）', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'by_wing_s', divisionName: '北洋右翼隊', x: 14200, y: 16900, angleDeg: -8, stanceId: 'echelon', commanderId: 'cmd_lin_yongsheng' },
      { id: 'by_chaoyong', name: '超勇號（撞擊巡洋艦）', faction: 'blue', templateId: 'nv_1880_protected_cruiser', divisionId: 'by_wing_s', divisionName: '北洋右翼隊', x: 13200, y: 18000, angleDeg: -10, stanceId: 'echelon' },
      { id: 'by_yangwei', name: '揚威號（撞擊巡洋艦）', faction: 'blue', templateId: 'nv_1880_protected_cruiser', divisionId: 'by_wing_s', divisionName: '北洋右翼隊', x: 12200, y: 19100, angleDeg: -12, stanceId: 'echelon' },
      // Red: IJN Combined Fleet (10 ships: 4 First Flying Squadron + 6 Main Fleet)
      { id: 'ijn_matsushima', name: '松島號（聯合艦隊旗艦）', faction: 'red', templateId: 'nv_1880_citadel_ironclad', divisionId: 'ijn_main', divisionName: '聯合艦隊本隊', x: 24200, y: 14000, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ijn_chiyoda', name: '千代田號裝甲巡洋艦', faction: 'red', templateId: 'nv_1898_armored_cruiser', divisionId: 'ijn_main', divisionName: '聯合艦隊本隊', x: 25200, y: 14300, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ijn_itsukushima', name: '嚴島號（三景艦）', faction: 'red', templateId: 'nv_1880_protected_cruiser', divisionId: 'ijn_main', divisionName: '聯合艦隊本隊', x: 26200, y: 14600, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ijn_hashidate', name: '橋立號（三景艦）', faction: 'red', templateId: 'nv_1880_protected_cruiser', divisionId: 'ijn_main', divisionName: '聯合艦隊本隊', x: 27200, y: 14900, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ijn_hiei', name: '比叡號鐵甲護衛艦', faction: 'red', templateId: 'nv_1860_broadside_ironclad', divisionId: 'ijn_main', divisionName: '聯合艦隊本隊', x: 28200, y: 15200, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ijn_fuso', name: '扶桑號鐵甲艦', faction: 'red', templateId: 'nv_1880_citadel_ironclad', divisionId: 'ijn_main', divisionName: '聯合艦隊本隊', x: 29200, y: 15500, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ijn_yoshino', name: '吉野號（第一遊擊隊旗艦）', faction: 'red', templateId: 'nv_1880_protected_cruiser', divisionId: 'ijn_van', divisionName: '第一遊擊隊', x: 23000, y: 11200, angleDeg: 170, stanceId: 'torpedo_dash', commanderId: 'cmd_tsuboi_kozo' },
      { id: 'ijn_takachiho', name: '高千穗號', faction: 'red', templateId: 'nv_1880_protected_cruiser', divisionId: 'ijn_van', divisionName: '第一遊擊隊', x: 24000, y: 11450, angleDeg: 170, stanceId: 'torpedo_dash' },
      { id: 'ijn_akitsushima', name: '秋津洲號', faction: 'red', templateId: 'nv_1880_protected_cruiser', divisionId: 'ijn_van', divisionName: '第一遊擊隊', x: 25000, y: 11700, angleDeg: 170, stanceId: 'torpedo_dash' },
      { id: 'ijn_naniwa', name: '浪速號', faction: 'red', templateId: 'nv_1880_protected_cruiser', divisionId: 'ijn_van', divisionName: '第一遊擊隊', x: 26000, y: 11950, angleDeg: 170, stanceId: 'torpedo_dash' },
    ],
  },

  // 3. 1890-1910: Battle of Tsushima (1905) — Full 10 vs 10 Historical OOB
  {
    id: 'naval_tsushima_1905',
    name: '日俄對馬海戰（1905 · 聯合艦隊十艦丁字戰法 vs 波羅的海十艦）',
    era: '1905 日俄戰爭（1890–1910）',
    description:
      '1905 年 5 月 27 日對馬海峽！東鄉平八郎第一戰隊（三笠、敷島、富士、朝日、春日、日進）與上村第二戰隊（出雲、吾妻、常磐、八雲）實施敵前大迴轉「丁字戰法」，攔截羅傑斯特文斯基與涅鮑加托夫十艘主力艦！',
    domain: 'naval',
    fleetCommanders: { blue: 'cmd_togo_heihachiro', red: 'cmd_rozhestvensky' },
    terrain: [],
    timeLimitSec: 600,
    objectives: [
      { id: 'tsu_flag', kind: 'destroy_flagship', label: '擊沉俄國總旗艦「蘇沃洛夫公爵號」' },
      { id: 'tsu_elim', kind: 'eliminate', label: '殲滅俄國第二太平洋艦隊主力' },
    ],
    units: [
      // Blue: IJN 1st Division (6) + 2nd Division (4) = 10 ships
      { id: 'jp_mikasa', name: '三笠號（東鄉總旗艦）', faction: 'blue', templateId: 'nv_1898_predreadnought', divisionId: 'jp_1st', divisionName: '第一戰隊', x: 16200, y: 11600, angleDeg: 15, stanceId: 'line_ahead' },
      { id: 'jp_shikishima', name: '敷島號前無畏艦', faction: 'blue', templateId: 'nv_1898_predreadnought', divisionId: 'jp_1st', divisionName: '第一戰隊', x: 15100, y: 12050, angleDeg: 15, stanceId: 'line_ahead' },
      { id: 'jp_fuji', name: '富士號前無畏艦', faction: 'blue', templateId: 'nv_1898_predreadnought', divisionId: 'jp_1st', divisionName: '第一戰隊', x: 14000, y: 12500, angleDeg: 15, stanceId: 'line_ahead' },
      { id: 'jp_asahi', name: '朝日號前無畏艦', faction: 'blue', templateId: 'nv_1898_predreadnought', divisionId: 'jp_1st', divisionName: '第一戰隊', x: 12900, y: 12950, angleDeg: 15, stanceId: 'line_ahead' },
      { id: 'jp_kasuga', name: '春日號裝甲巡洋艦', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'jp_1st', divisionName: '第一戰隊', x: 11800, y: 13400, angleDeg: 15, stanceId: 'line_ahead' },
      { id: 'jp_nisshin', name: '日進號裝甲巡洋艦', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'jp_1st', divisionName: '第一戰隊', x: 10700, y: 13850, angleDeg: 15, stanceId: 'line_ahead' },
      { id: 'jp_izumo', name: '出雲號（上村旗艦）', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'jp_2nd', divisionName: '第二戰隊', x: 15800, y: 15200, angleDeg: 0, stanceId: 'echelon', commanderId: 'cmd_kamimura' },
      { id: 'jp_azuma', name: '吾妻號裝甲巡洋艦', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'jp_2nd', divisionName: '第二戰隊', x: 14700, y: 15650, angleDeg: 0, stanceId: 'echelon' },
      { id: 'jp_tokiwa', name: '常磐號裝甲巡洋艦', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'jp_2nd', divisionName: '第二戰隊', x: 13600, y: 16100, angleDeg: 0, stanceId: 'echelon' },
      { id: 'jp_yakumo', name: '八雲號裝甲巡洋艦', faction: 'blue', templateId: 'nv_1898_armored_cruiser', divisionId: 'jp_2nd', divisionName: '第二戰隊', x: 12500, y: 16550, angleDeg: 0, stanceId: 'echelon' },
      // Red: Russian 1st + 2nd + 3rd Armored Divisions = 10 ships
      { id: 'ru_suvorov', name: '蘇沃洛夫公爵號（總旗艦）', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_1st', divisionName: '俄國第一戰列隊', x: 24200, y: 12800, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_alex3', name: '亞歷山大三世號', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_1st', divisionName: '俄國第一戰列隊', x: 25300, y: 13050, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_borodino', name: '博羅季諾號', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_1st', divisionName: '俄國第一戰列隊', x: 26400, y: 13300, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_oryol', name: '奧廖爾號', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_1st', divisionName: '俄國第一戰列隊', x: 27500, y: 13550, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_oslyabya', name: '奧斯利雅維亞號', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_2nd', divisionName: '俄國第二戰列隊', x: 24400, y: 15000, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_sissoi', name: '西索伊·大帝號', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_2nd', divisionName: '俄國第二戰列隊', x: 25500, y: 15250, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_navarin', name: '納瓦林號', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_2nd', divisionName: '俄國第二戰列隊', x: 26600, y: 15500, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_nakhimov', name: '納希莫夫上將號裝甲巡洋艦', faction: 'red', templateId: 'nv_1898_armored_cruiser', divisionId: 'ru_2nd', divisionName: '俄國第二戰列隊', x: 27700, y: 15750, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'ru_nikolai', name: '尼古拉一世號（第三戰列隊）', faction: 'red', templateId: 'nv_1898_predreadnought', divisionId: 'ru_3rd', divisionName: '俄國第三戰列隊', x: 25200, y: 17100, angleDeg: 180, stanceId: 'line_ahead', commanderId: 'cmd_nebogatov' },
      { id: 'ru_apraksin', name: '阿普拉克辛上將號海防鐵甲', faction: 'red', templateId: 'nv_1880_citadel_ironclad', divisionId: 'ru_3rd', divisionName: '俄國第三戰列隊', x: 26400, y: 17350, angleDeg: 180, stanceId: 'line_ahead' },
    ],
  },

  // 4. 1910-1930: Battle of Jutland (1916) — Full 10 vs 10 Historical OOB
  {
    id: 'naval_jutland_1916',
    name: '日德蘭大海戰（1916 · 英國大艦隊十艦 vs 德國公海艦隊十艦）',
    era: '1916 第一次世界大戰（1910–1930）',
    description:
      '史上規模最大的超無畏主力艦決戰！傑利科率鐵公爵、厭戰、巴勒姆、勇敢、馬來亞與貝蒂戰巡艦隊（獅、長公主、瑪麗皇后、虎、南安普敦）對決舍爾公海艦隊與希佩爾第一偵察群！',
    domain: 'naval',
    fleetCommanders: { blue: 'cmd_jellicoe', red: 'cmd_scheer' },
    terrain: [],
    timeLimitSec: 660,
    objectives: [{ id: 'jut_elim', kind: 'eliminate', label: '擊潰德國公海艦隊主力' }],
    units: [
      // Blue: Royal Navy Grand Fleet + Battlecruiser Fleet (10 ships)
      { id: 'rn_iron_duke', name: '鐵公爵號（傑利科總旗艦）', faction: 'blue', templateId: 'nv_1916_super_dreadnought', divisionId: 'rn_gf', divisionName: '大艦隊戰列主力', x: 14800, y: 11800, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'rn_warspite', name: '厭戰號（第 5 戰列艦隊）', faction: 'blue', templateId: 'nv_1916_super_dreadnought', divisionId: 'rn_gf', divisionName: '大艦隊戰列主力', x: 13600, y: 12250, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'rn_barham', name: '巴勒姆號', faction: 'blue', templateId: 'nv_1916_super_dreadnought', divisionId: 'rn_gf', divisionName: '大艦隊戰列主力', x: 12400, y: 12700, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'rn_valiant', name: '勇敢號', faction: 'blue', templateId: 'nv_1916_super_dreadnought', divisionId: 'rn_gf', divisionName: '大艦隊戰列主力', x: 11200, y: 13150, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'rn_malaya', name: '馬來亞號', faction: 'blue', templateId: 'nv_1916_super_dreadnought', divisionId: 'rn_gf', divisionName: '大艦隊戰列主力', x: 10000, y: 13600, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'rn_lion', name: '獅號（貝蒂戰巡旗艦）', faction: 'blue', templateId: 'nv_1916_battlecruiser', divisionId: 'rn_bcf', divisionName: '戰列巡洋艦隊', x: 16400, y: 15200, angleDeg: -8, stanceId: 'echelon', commanderId: 'cmd_beatty' },
      { id: 'rn_princess_royal', name: '長公主號戰列巡洋艦', faction: 'blue', templateId: 'nv_1916_battlecruiser', divisionId: 'rn_bcf', divisionName: '戰列巡洋艦隊', x: 15200, y: 15800, angleDeg: -8, stanceId: 'echelon' },
      { id: 'rn_queen_mary', name: '瑪麗皇后號戰列巡洋艦', faction: 'blue', templateId: 'nv_1916_battlecruiser', divisionId: 'rn_bcf', divisionName: '戰列巡洋艦隊', x: 14000, y: 16400, angleDeg: -8, stanceId: 'echelon' },
      { id: 'rn_tiger', name: '虎號戰列巡洋艦', faction: 'blue', templateId: 'nv_1916_battlecruiser', divisionId: 'rn_bcf', divisionName: '戰列巡洋艦隊', x: 12800, y: 17000, angleDeg: -8, stanceId: 'echelon' },
      { id: 'rn_southampton', name: '南安普敦號輕巡（偵察）', faction: 'blue', templateId: 'nv_1916_light_cruiser', divisionId: 'rn_bcf', divisionName: '戰列巡洋艦隊', x: 17400, y: 13400, angleDeg: 5, stanceId: 'torpedo_dash' },
      // Red: Kaiserliche Marine High Seas Fleet + 1st Scouting Group (10 ships)
      { id: 'km_friedrich', name: '腓特烈大帝號（舍爾總旗艦）', faction: 'red', templateId: 'nv_1916_super_dreadnought', divisionId: 'km_hsf', divisionName: '公海艦隊主力', x: 25200, y: 11800, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'km_konig', name: '國王號（第 3 戰列隊）', faction: 'red', templateId: 'nv_1916_super_dreadnought', divisionId: 'km_hsf', divisionName: '公海艦隊主力', x: 26400, y: 12250, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'km_grosser', name: '大選帝侯號', faction: 'red', templateId: 'nv_1916_super_dreadnought', divisionId: 'km_hsf', divisionName: '公海艦隊主力', x: 27600, y: 12700, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'km_markgraf', name: '邊境伯爵號', faction: 'red', templateId: 'nv_1916_super_dreadnought', divisionId: 'km_hsf', divisionName: '公海艦隊主力', x: 28800, y: 13150, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'km_kronprinz', name: '王儲號', faction: 'red', templateId: 'nv_1916_super_dreadnought', divisionId: 'km_hsf', divisionName: '公海艦隊主力', x: 30000, y: 13600, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'km_lutzow', name: '呂佐夫號（希佩爾戰巡旗艦）', faction: 'red', templateId: 'nv_1916_battlecruiser', divisionId: 'km_sg1', divisionName: '第一偵察群', x: 23600, y: 15200, angleDeg: 188, stanceId: 'echelon', commanderId: 'cmd_hipper' },
      { id: 'km_derfflinger', name: '德弗林格號戰列巡洋艦', faction: 'red', templateId: 'nv_1916_battlecruiser', divisionId: 'km_sg1', divisionName: '第一偵察群', x: 24800, y: 15800, angleDeg: 188, stanceId: 'echelon' },
      { id: 'km_seydlitz', name: '塞德利茨號戰列巡洋艦', faction: 'red', templateId: 'nv_1916_battlecruiser', divisionId: 'km_sg1', divisionName: '第一偵察群', x: 26000, y: 16400, angleDeg: 188, stanceId: 'echelon' },
      { id: 'km_moltke', name: '毛奇號戰列巡洋艦', faction: 'red', templateId: 'nv_1916_battlecruiser', divisionId: 'km_sg1', divisionName: '第一偵察群', x: 27200, y: 17000, angleDeg: 188, stanceId: 'echelon' },
      { id: 'km_elbing', name: '埃爾賓號輕巡（前衛）', faction: 'red', templateId: 'nv_1916_light_cruiser', divisionId: 'km_sg1', divisionName: '第一偵察群', x: 22600, y: 13400, angleDeg: 175, stanceId: 'torpedo_dash' },
    ],
  },

  // 5. 1930-1940: Battle of the Denmark Strait (1941) — Expanded Historical OOB
  {
    id: 'naval_denmark_strait_1941',
    name: '丹麥海峽海戰（1941 · 俾斯麥號突圍 vs 皇家海軍攔截特遣隊）',
    era: '1941 二戰大西洋（1930–1940）',
    description:
      '1941 年 5 月 24 日冰島外海！霍蘭德中將率胡德號、威爾斯親王號及追蹤重巡諾福克、薩福克號與護衛驅逐隊，攔截呂特晏斯的俾斯麥號、歐根親王號與大西洋支援潛艇！',
    domain: 'naval',
    fleetCommanders: { blue: 'cmd_holland', red: 'cmd_lutjens' },
    terrain: [{ id: 'ds_ice', kind: 'shoal', x: 18500, y: 9200, rx: 3200, ry: 1200 }],
    timeLimitSec: 540,
    objectives: [
      { id: 'ds_flag', kind: 'destroy_flagship', label: '攔截擊沉「俾斯麥號」高速戰列艦' },
    ],
    units: [
      { id: 'rn_hood', name: '胡德號（霍蘭德旗艦）', faction: 'blue', templateId: 'nv_1916_battlecruiser', divisionId: 'rn_ds', divisionName: '攔截主力隊', x: 15000, y: 13200, angleDeg: 5, stanceId: 'line_ahead' },
      { id: 'rn_pow', name: '威爾斯親王號高速戰列艦', faction: 'blue', templateId: 'nv_1939_fast_bb', divisionId: 'rn_ds', divisionName: '攔截主力隊', x: 13700, y: 14100, angleDeg: 5, stanceId: 'line_ahead' },
      { id: 'rn_norfolk', name: '諾福克號重巡洋艦', faction: 'blue', templateId: 'nv_1939_heavy_ca', divisionId: 'rn_track', divisionName: '雷達追蹤巡洋隊', x: 15400, y: 16200, angleDeg: -5, stanceId: 'echelon' },
      { id: 'rn_suffolk', name: '薩福克號重巡洋艦', faction: 'blue', templateId: 'nv_1939_heavy_ca', divisionId: 'rn_track', divisionName: '雷達追蹤巡洋隊', x: 14100, y: 16800, angleDeg: -5, stanceId: 'echelon' },
      { id: 'rn_electra', name: '伊萊克特拉號驅逐隊', faction: 'blue', templateId: 'nv_1906_torp_dd', divisionId: 'rn_ds', divisionName: '攔截主力隊', x: 16400, y: 12200, angleDeg: 10, stanceId: 'torpedo_dash' },
      { id: 'km_bismarck', name: '俾斯麥號高速戰列艦（總旗艦）', faction: 'red', templateId: 'nv_1939_fast_bb', divisionId: 'km_ds', divisionName: '萊茵演習編隊', x: 24800, y: 13600, angleDeg: 175, stanceId: 'line_ahead' },
      { id: 'km_prinz_eugen', name: '歐根親王號重巡洋艦', faction: 'red', templateId: 'nv_1939_heavy_ca', divisionId: 'km_ds', divisionName: '萊茵演習編隊', x: 26100, y: 14600, angleDeg: 175, stanceId: 'line_ahead' },
      { id: 'km_u556', name: 'U-556 大西洋狼群潛艇', faction: 'red', templateId: 'nv_1939_sub', divisionId: 'km_sub', divisionName: '大西洋伏擊潛艇', x: 22200, y: 16400, angleDeg: 165, stanceId: 'torpedo_dash' },
      { id: 'km_u74', name: 'U-74 大西洋狼群潛艇', faction: 'red', templateId: 'nv_1939_sub', divisionId: 'km_sub', divisionName: '大西洋伏擊潛艇', x: 22600, y: 11800, angleDeg: 195, stanceId: 'torpedo_dash' },
    ],
  },

  // 6. 1930-1940: Battle of Midway Carrier Task Force Clash (1942)
  {
    id: 'naval_midway_1942',
    name: '中途島航母決戰（1942 · 美軍三航母特遣艦隊 vs 南雲機動部隊）',
    era: '1942 太平洋戰爭（1930–1940）',
    description:
      '太平洋戰爭轉捩點！斯普魯恩斯率企業號、大黃蜂號、約克鎮號三艘正規航母與護衛重巡潛艇，與南雲忠一第一航空艦隊（赤城、加賀、蒼龍、飛龍與榛名、霧島）展開超視距航空魚雷轟炸決戰！',
    domain: 'naval',
    fleetCommanders: { blue: 'cmd_spruance', red: 'cmd_nagumo' },
    terrain: [{ id: 'midway_atoll', kind: 'reef', x: 14500, y: 20500, rx: 1300, ry: 1100 }],
    timeLimitSec: 600,
    objectives: [
      { id: 'mw_flag', kind: 'destroy_flagship', label: '擊沉第一航空艦隊旗艦「赤城號」' },
      { id: 'mw_elim', kind: 'eliminate', label: '殲滅南雲機動部隊航母群' },
    ],
    units: [
      // Blue: TF 16 + TF 17 (8 ships)
      { id: 'us_enterprise', name: '企業號航空母艦（TF-16 旗艦）', faction: 'blue', templateId: 'nv_1939_fleet_cv', divisionId: 'us_tf16', divisionName: '第 16 特遣艦隊', x: 13800, y: 12200, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'us_hornet', name: '大黃蜂號航空母艦', faction: 'blue', templateId: 'nv_1939_fleet_cv', divisionId: 'us_tf16', divisionName: '第 16 特遣艦隊', x: 12400, y: 13400, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'us_yorktown', name: '約克鎮號航空母艦（TF-17）', faction: 'blue', templateId: 'nv_1939_fleet_cv', divisionId: 'us_tf17', divisionName: '第 17 特遣艦隊', x: 13600, y: 15800, angleDeg: 0, stanceId: 'line_ahead' },
      { id: 'us_new_orleans', name: '紐奧良號重巡洋艦', faction: 'blue', templateId: 'nv_1939_heavy_ca', divisionId: 'us_tf16', divisionName: '第 16 特遣艦隊', x: 15600, y: 11800, angleDeg: 5, stanceId: 'echelon' },
      { id: 'us_northampton', name: '北安普敦號重巡洋艦', faction: 'blue', templateId: 'nv_1939_heavy_ca', divisionId: 'us_tf16', divisionName: '第 16 特遣艦隊', x: 15400, y: 13800, angleDeg: 0, stanceId: 'echelon' },
      { id: 'us_astoria', name: '阿斯托利亞號重巡洋艦', faction: 'blue', templateId: 'nv_1939_heavy_ca', divisionId: 'us_tf17', divisionName: '第 17 特遣艦隊', x: 15400, y: 16000, angleDeg: -5, stanceId: 'echelon' },
      { id: 'us_phelps', name: '驅逐艦防空護衛隊', faction: 'blue', templateId: 'nv_1906_torp_dd', divisionId: 'us_tf17', divisionName: '第 17 特遣艦隊', x: 16800, y: 14600, angleDeg: 0, stanceId: 'torpedo_dash' },
      { id: 'us_nautilus', name: '鸚鵡螺號遠洋潛艇', faction: 'blue', templateId: 'nv_1939_sub', divisionId: 'us_sub', divisionName: '前哨伏擊潛艇', x: 19200, y: 14000, angleDeg: 0, stanceId: 'torpedo_dash' },
      // Red: Kido Butai (8 ships)
      { id: 'jp_akagi', name: '赤城號航空母艦（南雲總旗艦）', faction: 'red', templateId: 'nv_1939_fleet_cv', divisionId: 'jp_1cv', divisionName: '第一航空戰隊', x: 26200, y: 12200, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'jp_kaga', name: '加賀號航空母艦', faction: 'red', templateId: 'nv_1939_fleet_cv', divisionId: 'jp_1cv', divisionName: '第一航空戰隊', x: 27600, y: 13200, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'jp_soryu', name: '蒼龍號航空母艦', faction: 'red', templateId: 'nv_1939_fleet_cv', divisionId: 'jp_2cv', divisionName: '第二航空戰隊', x: 26200, y: 15400, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'jp_hiryu', name: '飛龍號航空母艦', faction: 'red', templateId: 'nv_1939_fleet_cv', divisionId: 'jp_2cv', divisionName: '第二航空戰隊', x: 27600, y: 16400, angleDeg: 180, stanceId: 'line_ahead' },
      { id: 'jp_haruna', name: '榛名號高速戰列艦', faction: 'red', templateId: 'nv_1916_battlecruiser', divisionId: 'jp_esc', divisionName: '護衛主力艦隊', x: 24200, y: 12600, angleDeg: 180, stanceId: 'echelon' },
      { id: 'jp_kirishima', name: '霧島號高速戰列艦', faction: 'red', templateId: 'nv_1916_battlecruiser', divisionId: 'jp_esc', divisionName: '護衛主力艦隊', x: 24200, y: 15400, angleDeg: 180, stanceId: 'echelon' },
      { id: 'jp_tone', name: '利根號重巡洋艦（偵察）', faction: 'red', templateId: 'nv_1939_heavy_ca', divisionId: 'jp_esc', divisionName: '護衛主力艦隊', x: 23400, y: 14000, angleDeg: 180, stanceId: 'echelon' },
      { id: 'jp_chikuma', name: '筑摩號重巡洋艦', faction: 'red', templateId: 'nv_1939_heavy_ca', divisionId: 'jp_esc', divisionName: '護衛主力艦隊', x: 25000, y: 14000, angleDeg: 180, stanceId: 'echelon' },
    ],
  },
];

const LAND_HISTORICAL_COMMANDERS: Record<string, CommanderSpec> = {
  // Spring & Autumn / Warring States: Changping
  cmd_bai_qi: {
    id: 'cmd_bai_qi', name: '白起（武安君）', title: '秦軍大將軍', tier: 'fleet', faction: 'blue',
    leadership: 98, command: 99, attack: 97, defense: 92, mobility: 92, melee: 94,
    bio: '戰國四大名將之首，於長平佯敗誘敵、斷糧合圍殲滅趙軍主力。',
    skills: [COMMANDER_SKILL_CATALOG.pincer_ambush, COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_zhao_kuo: {
    id: 'cmd_zhao_kuo', name: '趙括', title: '趙軍統帥', tier: 'fleet', faction: 'red',
    leadership: 78, command: 72, attack: 86, defense: 74, mobility: 84, melee: 82,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },

  // Tang Dynasty: Hulao Pass
  cmd_li_shimin: {
    id: 'cmd_li_shimin', name: '李世民（秦王）', title: '玄甲軍統帥', tier: 'fleet', faction: 'blue',
    leadership: 98, command: 97, attack: 96, defense: 92, mobility: 98, melee: 95,
    bio: '率玄甲重騎與陌刀重步兵大破竇建德十萬夏軍，奠定大唐一統天下之基。',
    skills: [COMMANDER_SKILL_CATALOG.gale_charge, COMMANDER_SKILL_CATALOG.pincer_ambush],
  },
  cmd_qin_shubao: {
    id: 'cmd_qin_shubao', name: '秦叔寶', title: '玄甲先鋒', tier: 'division', faction: 'blue',
    leadership: 90, command: 88, attack: 94, defense: 90, mobility: 92, melee: 96,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },
  cmd_yuchi_gong: {
    id: 'cmd_yuchi_gong', name: '尉遲恭', title: '玄甲左翼猛將', tier: 'division', faction: 'blue',
    leadership: 88, command: 84, attack: 95, defense: 88, mobility: 92, melee: 97,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },
  cmd_dou_jiande: {
    id: 'cmd_dou_jiande', name: '竇建德', title: '夏王', tier: 'fleet', faction: 'red',
    leadership: 86, command: 82, attack: 84, defense: 84, mobility: 80, melee: 82,
    skills: [COMMANDER_SKILL_CATALOG.rally_cry],
  },

  // Hundred Years' War: Agincourt
  cmd_henry_v: {
    id: 'cmd_henry_v', name: '亨利五世', title: '英格蘭國王', tier: 'fleet', faction: 'blue',
    leadership: 96, command: 94, attack: 92, defense: 92, mobility: 84, melee: 90,
    bio: '於阿金庫爾泥濘隘口以長弓陣與拒馬木樁以少勝多，重創法蘭西騎士團。',
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo, COMMANDER_SKILL_CATALOG.rally_cry],
  },
  cmd_albret: {
    id: 'cmd_albret', name: '查理·德阿爾布雷', title: '法蘭西王室統帥', tier: 'fleet', faction: 'red',
    leadership: 82, command: 76, attack: 90, defense: 86, mobility: 82, melee: 92,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },

  // Sengoku: Nagashino
  cmd_oda_nobunaga: {
    id: 'cmd_oda_nobunaga', name: '織田信長', title: '第六天魔王', tier: 'fleet', faction: 'blue',
    leadership: 94, command: 95, attack: 96, defense: 88, mobility: 88, melee: 84,
    bio: '於設樂原築馬防柵、佈三千火繩鐵砲輪番齊射，擊破戰國最強武田赤備騎馬軍團。',
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo, COMMANDER_SKILL_CATALOG.precision_barrage],
  },
  cmd_tokugawa_ieyasu: {
    id: 'cmd_tokugawa_ieyasu', name: '德川家康', title: '三河守・南翼統帥', tier: 'division', faction: 'blue',
    leadership: 92, command: 94, attack: 86, defense: 95, mobility: 82, melee: 84,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_takeda_katsuyori: {
    id: 'cmd_takeda_katsuyori', name: '武田勝賴', title: '甲斐之虎繼承者', tier: 'fleet', faction: 'red',
    leadership: 86, command: 82, attack: 94, defense: 78, mobility: 95, melee: 95,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },

  // Late Ming: Ningyuan
  cmd_yuan_chonghuan: {
    id: 'cmd_yuan_chonghuan', name: '袁崇煥', title: '寧前兵備道', tier: 'fleet', faction: 'blue',
    leadership: 94, command: 92, attack: 90, defense: 97, mobility: 82, melee: 82,
    bio: '憑堅城、用紅夷大砲與關寧鐵騎於寧遠重創後金八旗精銳。',
    skills: [COMMANDER_SKILL_CATALOG.iron_wall, COMMANDER_SKILL_CATALOG.triple_salvo],
  },
  cmd_nurhaci: {
    id: 'cmd_nurhaci', name: '努爾哈赤', title: '後金大汗', tier: 'fleet', faction: 'red',
    leadership: 95, command: 94, attack: 95, defense: 86, mobility: 94, melee: 94,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },

  // Napoleonic: Austerlitz
  cmd_napoleon: {
    id: 'cmd_napoleon', name: '拿破崙・波拿巴', title: '法蘭西皇帝', tier: 'fleet', faction: 'blue',
    leadership: 98, command: 99, attack: 97, defense: 90, mobility: 95, melee: 88,
    bio: '誘敵壓迫右翼後一舉奪取普拉欽高地、將俄奧聯軍腰斬包圍的經典傑作。',
    skills: [COMMANDER_SKILL_CATALOG.pincer_ambush, COMMANDER_SKILL_CATALOG.precision_barrage],
  },
  cmd_davout: {
    id: 'cmd_davout', name: '路易·達武元帥', title: '鋼鐵元帥', tier: 'division', faction: 'blue',
    leadership: 94, command: 95, attack: 92, defense: 96, mobility: 88, melee: 90,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_kutuzov: {
    id: 'cmd_kutuzov', name: '米哈伊爾·庫圖佐夫', title: '俄奧聯軍總司令', tier: 'fleet', faction: 'red',
    leadership: 90, command: 88, attack: 84, defense: 92, mobility: 78, melee: 82,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },

  // Bakumatsu: Toba-Fushimi
  cmd_saigo: {
    id: 'cmd_saigo', name: '西鄉隆盛', title: '薩長新政府軍總指揮', tier: 'fleet', faction: 'blue',
    leadership: 94, command: 90, attack: 92, defense: 86, mobility: 88, melee: 90,
    bio: '以薩摩、長州新式洋槍隊與阿姆斯壯後裝線膛砲於鳥羽伏見以少勝多擊潰幕府大軍。',
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo, COMMANDER_SKILL_CATALOG.rally_cry],
  },
  cmd_hijikata: {
    id: 'cmd_hijikata', name: '土方歲三', title: '新選組副長・幕府先鋒', tier: 'fleet', faction: 'red',
    leadership: 92, command: 86, attack: 94, defense: 82, mobility: 92, melee: 96,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge],
  },

  // Franco-Prussian: Sedan
  cmd_moltke: {
    id: 'cmd_moltke', name: '赫爾穆特·馮·毛奇', title: '普魯士總參謀長', tier: 'fleet', faction: 'blue',
    leadership: 94, command: 98, attack: 94, defense: 92, mobility: 90, melee: 82,
    bio: '「分進合擊」之父，於色當以克虜伯後裝鋼砲構築死亡火力環圍殲法軍主力。',
    skills: [COMMANDER_SKILL_CATALOG.precision_barrage, COMMANDER_SKILL_CATALOG.pincer_ambush],
  },
  cmd_macmahon: {
    id: 'cmd_macmahon', name: '帕特里斯·麥克馬洪', title: '法軍沙隆軍團司令', tier: 'fleet', faction: 'red',
    leadership: 84, command: 80, attack: 86, defense: 84, mobility: 82, melee: 88,
    skills: [COMMANDER_SKILL_CATALOG.rally_cry],
  },

  // Anglo-Zulu: Rorke's Drift
  cmd_chard: {
    id: 'cmd_chard', name: '約翰·查德中尉', title: '羅克渡口守備指揮官', tier: 'fleet', faction: 'blue',
    leadership: 90, command: 86, attack: 88, defense: 94, mobility: 74, melee: 84,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall, COMMANDER_SKILL_CATALOG.triple_salvo],
  },
  cmd_dabulamanzi: {
    id: 'cmd_dabulamanzi', name: '達布拉曼齊', title: '祖魯牛角大軍統帥', tier: 'fleet', faction: 'red',
    leadership: 92, command: 88, attack: 90, defense: 80, mobility: 96, melee: 95,
    skills: [COMMANDER_SKILL_CATALOG.gale_charge, COMMANDER_SKILL_CATALOG.pincer_ambush],
  },

  // WW1: Battle of Cambrai (1917)
  cmd_byng: {
    id: 'cmd_byng', name: '朱利安·拜恩上將', title: '英國第三軍團司令', tier: 'fleet', faction: 'blue',
    leadership: 90, command: 92, attack: 93, defense: 88, mobility: 84, melee: 86,
    bio: '史上首度大規模集中數百輛 Mark IV 坦克配合作戰砲兵，一舉撕開德軍興登堡防線。',
    skills: [COMMANDER_SKILL_CATALOG.gale_charge, COMMANDER_SKILL_CATALOG.precision_barrage],
  },
  cmd_marwitz: {
    id: 'cmd_marwitz', name: '格奧爾格·馮·德·馬爾維茨', title: '德國第二軍團司令', tier: 'fleet', faction: 'red',
    leadership: 88, command: 90, attack: 86, defense: 93, mobility: 82, melee: 84,
    skills: [COMMANDER_SKILL_CATALOG.iron_wall],
  },
};

const LAND_HISTORICAL_SCENARIOS: ScenarioConfig[] = [
  // 1. 中國春秋戰國：長平之戰（前 260 年）
  {
    id: 'land_changping_bc260',
    name: '中國春秋戰國：長平之戰（前 260 · 白起合圍 vs 趙括）',
    era: '中國春秋戰國（前 260 年）',
    description:
      '戰國決定性大戰！武安君白起率秦銳士長戈方陣、連發勁弩、重裝戰車與側翼輕騎，以「佯退誘敵、兩翼切斷」之策合圍趙括親率的趙軍主力與胡服弓騎！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_bai_qi', red: 'cmd_zhao_kuo' },
    terrain: [
      { id: 'cp_hill_n', kind: 'hill', x: 1580, y: 760, rx: 240, ry: 170 },
      { id: 'cp_hill_s', kind: 'hill', x: 1580, y: 1640, rx: 240, ry: 170 },
    ],
    timeLimitSec: 450,
    objectives: [
      { id: 'cp_flag', kind: 'destroy_flagship', label: '合圍擊破趙括中軍旗本' },
      { id: 'cp_elim', kind: 'eliminate', label: '殲滅趙軍出擊主力' },
    ],
    units: [
      { id: 'qin_core1', name: '白起中軍秦銳士方陣', faction: 'blue', templateId: 'ld_zh_qin_halberd', divisionId: 'qin_core', divisionName: '秦軍中軍主力', x: 1180, y: 1200, angleDeg: 0, stanceId: 'square' },
      { id: 'qin_core2', name: '王齕左翼銳士方陣', faction: 'blue', templateId: 'ld_zh_qin_halberd', divisionId: 'qin_core', divisionName: '秦軍中軍主力', x: 1240, y: 920, angleDeg: 6, stanceId: 'line' },
      { id: 'qin_core3', name: '司馬梗右翼銳士方陣', faction: 'blue', templateId: 'ld_zh_qin_halberd', divisionId: 'qin_core', divisionName: '秦軍中軍主力', x: 1240, y: 1480, angleDeg: -6, stanceId: 'line' },
      { id: 'qin_xbow1', name: '秦軍連發勁弩北陣', faction: 'blue', templateId: 'ld_zh_crossbowmen', divisionId: 'qin_ranged', divisionName: '秦弩兵營', x: 960, y: 1020, angleDeg: 0, stanceId: 'crane_wing' },
      { id: 'qin_xbow2', name: '秦軍連發勁弩南陣', faction: 'blue', templateId: 'ld_zh_crossbowmen', divisionId: 'qin_ranged', divisionName: '秦弩兵營', x: 960, y: 1380, angleDeg: 0, stanceId: 'crane_wing' },
      { id: 'qin_chariot', name: '秦軍重裝戰車突擊隊', faction: 'blue', templateId: 'ld_zh_chariot', divisionId: 'qin_wing', divisionName: '斷後奇襲翼', x: 1140, y: 660, angleDeg: 14, stanceId: 'wedge' },
      { id: 'qin_cav', name: '秦軍五千奇襲輕騎', faction: 'blue', templateId: 'ld_zh_zhao_horse_archer', divisionId: 'qin_wing', divisionName: '斷後奇襲翼', x: 1140, y: 1740, angleDeg: -14, stanceId: 'wedge' },
      { id: 'zhao_main', name: '趙括中軍主力方陣', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'zhao_core', divisionName: '趙軍主力軍團', x: 2220, y: 1200, angleDeg: 180, stanceId: 'wedge' },
      { id: 'zhao_inf1', name: '趙軍北翼長戈軍', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'zhao_core', divisionName: '趙軍主力軍團', x: 2140, y: 900, angleDeg: 176, stanceId: 'line' },
      { id: 'zhao_inf2', name: '趙軍南翼長戈軍', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'zhao_core', divisionName: '趙軍主力軍團', x: 2140, y: 1500, angleDeg: 184, stanceId: 'line' },
      { id: 'zhao_xbow', name: '趙軍弩兵援護陣', faction: 'red', templateId: 'ld_zh_crossbowmen', divisionId: 'zhao_core', divisionName: '趙軍主力軍團', x: 2440, y: 1200, angleDeg: 180, stanceId: 'line' },
      { id: 'zhao_chariot', name: '趙軍重裝戰車隊', faction: 'red', templateId: 'ld_zh_chariot', divisionId: 'zhao_wing', divisionName: '胡服騎射兩翼', x: 2280, y: 740, angleDeg: 170, stanceId: 'wedge' },
      { id: 'zhao_cav1', name: '胡服騎射北翼輕騎', faction: 'red', templateId: 'ld_zh_zhao_horse_archer', divisionId: 'zhao_wing', divisionName: '胡服騎射兩翼', x: 2180, y: 620, angleDeg: 168, stanceId: 'crane_wing' },
      { id: 'zhao_cav2', name: '胡服騎射南翼輕騎', faction: 'red', templateId: 'ld_zh_zhao_horse_archer', divisionId: 'zhao_wing', divisionName: '胡服騎射兩翼', x: 2180, y: 1780, angleDeg: 192, stanceId: 'crane_wing' },
    ],
  },

  // 2. 中國唐初：虎牢關之戰（621 年）— Expanded 6 vs 8
  {
    id: 'land_hulao_621',
    name: '中國唐初：虎牢關之戰（621 · 玄甲軍六營 vs 竇建德夏軍八營）',
    era: '中國唐初（621 年）',
    description:
      '秦王李世民以寡敵眾！李勣陌刀重步如牆居中死守，秦叔寶、尉遲恭、程咬金分率玄甲具裝重騎自兩翼楔形突穿竇建德八營夏軍大陣！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_li_shimin', red: 'cmd_dou_jiande' },
    terrain: [{ id: 'hulao_ridge', kind: 'hill', x: 1550, y: 1200, rx: 220, ry: 260 }],
    timeLimitSec: 450,
    objectives: [
      { id: 'hl_flag', kind: 'destroy_flagship', label: '衝破夏軍本陣生擒竇建德' },
      { id: 'hl_elim', kind: 'eliminate', label: '擊潰夏軍主力' },
    ],
    units: [
      { id: 'tg_modao1', name: '李勣陌刀重步中軍', faction: 'blue', templateId: 'ld_tang_modao_guard', divisionId: 'tg_core', divisionName: '唐軍陌刀中軍', x: 1260, y: 1080, angleDeg: 0, stanceId: 'square' },
      { id: 'tg_modao2', name: '屈突通陌刀重步副陣', faction: 'blue', templateId: 'ld_tang_modao_guard', divisionId: 'tg_core', divisionName: '唐軍陌刀中軍', x: 1260, y: 1340, angleDeg: 0, stanceId: 'square' },
      { id: 'tg_xuanjia1', name: '秦叔寶玄甲重騎先鋒', faction: 'blue', templateId: 'ld_tang_xuanjia', divisionId: 'tg_cav', divisionName: '玄甲重騎兵', x: 1140, y: 780, angleDeg: 10, stanceId: 'wedge', commanderId: 'cmd_qin_shubao' },
      { id: 'tg_xuanjia2', name: '尉遲恭玄甲左翼騎隊', faction: 'blue', templateId: 'ld_tang_xuanjia', divisionId: 'tg_cav', divisionName: '玄甲重騎兵', x: 1140, y: 1620, angleDeg: -10, stanceId: 'wedge', commanderId: 'cmd_yuchi_gong' },
      { id: 'tg_xuanjia3', name: '程咬金玄甲中路突擊騎', faction: 'blue', templateId: 'ld_tang_xuanjia', divisionId: 'tg_cav', divisionName: '玄甲重騎兵', x: 960, y: 1200, angleDeg: 0, stanceId: 'wedge' },
      { id: 'tg_arch', name: '唐軍角弓輕騎游擊隊', faction: 'blue', templateId: 'ld_tang_horse_archers', divisionId: 'tg_core', divisionName: '唐軍陌刀中軍', x: 920, y: 920, angleDeg: 5, stanceId: 'crane_wing' },
      { id: 'xia_main', name: '竇建德夏軍中軍旗本', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'xia_core', divisionName: '夏軍主力', x: 2280, y: 1200, angleDeg: 180, stanceId: 'line' },
      { id: 'xia_inf1', name: '夏軍北翼長槍陣', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'xia_core', divisionName: '夏軍主力', x: 2120, y: 840, angleDeg: 180, stanceId: 'line' },
      { id: 'xia_inf2', name: '夏軍中北步兵營', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'xia_core', divisionName: '夏軍主力', x: 2080, y: 1080, angleDeg: 180, stanceId: 'line' },
      { id: 'xia_inf3', name: '夏軍中南步兵營', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'xia_core', divisionName: '夏軍主力', x: 2080, y: 1340, angleDeg: 180, stanceId: 'line' },
      { id: 'xia_inf4', name: '夏軍南翼長槍陣', faction: 'red', templateId: 'ld_zh_qin_halberd', divisionId: 'xia_core', divisionName: '夏軍主力', x: 2120, y: 1580, angleDeg: 180, stanceId: 'line' },
      { id: 'xia_xbow', name: '夏軍弓弩支援營', faction: 'red', templateId: 'ld_zh_crossbowmen', divisionId: 'xia_core', divisionName: '夏軍主力', x: 2480, y: 1200, angleDeg: 180, stanceId: 'line' },
      { id: 'xia_cav1', name: '夏軍北翼精銳騎隊', faction: 'red', templateId: 'ld_tang_horse_archers', divisionId: 'xia_wing', divisionName: '夏軍騎兵', x: 2340, y: 740, angleDeg: 175, stanceId: 'wedge' },
      { id: 'xia_cav2', name: '夏軍南翼精銳騎隊', faction: 'red', templateId: 'ld_tang_horse_archers', divisionId: 'xia_wing', divisionName: '夏軍騎兵', x: 2340, y: 1660, angleDeg: 185, stanceId: 'wedge' },
    ],
  },

  // 3. 英法百年戰爭：阿金庫爾戰役（1415 年）
  {
    id: 'land_agincourt_1415',
    name: '英法百年戰爭：阿金庫爾戰役（1415 · 長弓拒馬陣 vs 法蘭西騎士團）',
    era: '英法百年戰爭（1415 年）',
    description:
      '1415 年 10 月 25 日泥濘隘口！亨利五世以三支英格蘭紫杉木長弓連隊、下馬板甲重騎士與射石砲固守防線，迎擊法蘭西王室重裝騎士團的波狀衝鋒！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_henry_v', red: 'cmd_albret' },
    terrain: [
      { id: 'ag_woods_n', kind: 'forest', x: 1650, y: 580, rx: 320, ry: 220 },
      { id: 'ag_woods_s', kind: 'forest', x: 1650, y: 1820, rx: 320, ry: 220 },
    ],
    timeLimitSec: 450,
    objectives: [
      { id: 'ag_hold', kind: 'hold_point', label: '守住阿金庫爾拒馬防線（45 秒）', faction: 'blue', x: 1240, y: 1200, radius: 280, holdSec: 45 },
      { id: 'ag_elim', kind: 'eliminate', label: '擊潰法蘭西騎士軍團' },
    ],
    units: [
      { id: 'en_king', name: '亨利五世下馬板甲中軍', faction: 'blue', templateId: 'ld_hyw_dismounted_knights', divisionId: 'en_core', divisionName: '英格蘭中軍', x: 1240, y: 1200, angleDeg: 0, stanceId: 'square' },
      { id: 'en_york', name: '約克公爵下馬騎士團', faction: 'blue', templateId: 'ld_hyw_dismounted_knights', divisionId: 'en_core', divisionName: '英格蘭中軍', x: 1240, y: 1460, angleDeg: 0, stanceId: 'square' },
      { id: 'en_bow1', name: '英格蘭長弓北翼連隊', faction: 'blue', templateId: 'ld_hyw_english_longbow', divisionId: 'en_bow', divisionName: '長弓拒馬陣', x: 1280, y: 920, angleDeg: 8, stanceId: 'crane_wing' },
      { id: 'en_bow2', name: '英格蘭長弓中央連隊', faction: 'blue', templateId: 'ld_hyw_english_longbow', divisionId: 'en_bow', divisionName: '長弓拒馬陣', x: 1020, y: 1200, angleDeg: 0, stanceId: 'line' },
      { id: 'en_bow3', name: '英格蘭長弓南翼連隊', faction: 'blue', templateId: 'ld_hyw_english_longbow', divisionId: 'en_bow', divisionName: '長弓拒馬陣', x: 1280, y: 1700, angleDeg: -8, stanceId: 'crane_wing' },
      { id: 'en_bombard', name: '王家攻城射石砲隊', faction: 'blue', templateId: 'ld_hyw_bombard_team', divisionId: 'en_core', divisionName: '英格蘭中軍', x: 960, y: 1440, angleDeg: 0, stanceId: 'line' },
      { id: 'fr_albret', name: '王室統帥第一線重騎兵', faction: 'red', templateId: 'ld_hyw_french_knights', divisionId: 'fr_1st', divisionName: '法蘭西騎士先鋒', x: 2140, y: 1200, angleDeg: 180, stanceId: 'wedge' },
      { id: 'fr_cav_n', name: '法蘭西北翼騎士衝鋒隊', faction: 'red', templateId: 'ld_hyw_french_knights', divisionId: 'fr_1st', divisionName: '法蘭西騎士先鋒', x: 2100, y: 920, angleDeg: 176, stanceId: 'wedge' },
      { id: 'fr_cav_s', name: '法蘭西南翼騎士衝鋒隊', faction: 'red', templateId: 'ld_hyw_french_knights', divisionId: 'fr_1st', divisionName: '法蘭西騎士先鋒', x: 2100, y: 1480, angleDeg: 184, stanceId: 'wedge' },
      { id: 'fr_dism1', name: '奧爾良公爵下馬重甲兵', faction: 'red', templateId: 'ld_hyw_dismounted_knights', divisionId: 'fr_2nd', divisionName: '法軍第二梯隊', x: 2400, y: 1040, angleDeg: 180, stanceId: 'column' },
      { id: 'fr_dism2', name: '波旁公爵下馬重甲兵', faction: 'red', templateId: 'ld_hyw_dismounted_knights', divisionId: 'fr_2nd', divisionName: '法軍第二梯隊', x: 2400, y: 1360, angleDeg: 180, stanceId: 'column' },
      { id: 'fr_xbow', name: '熱那亞弩手支援隊', faction: 'red', templateId: 'ld_hyw_english_longbow', divisionId: 'fr_2nd', divisionName: '法軍第二梯隊', x: 2560, y: 1200, angleDeg: 180, stanceId: 'line' },
      { id: 'fr_bombard', name: '法軍攻城射石砲', faction: 'red', templateId: 'ld_hyw_bombard_team', divisionId: 'fr_2nd', divisionName: '法軍第二梯隊', x: 2620, y: 920, angleDeg: 180, stanceId: 'line' },
    ],
  },

  // 4. 日本戰國：長篠設樂原之戰（1575 年）— Expanded 7 vs 7
  {
    id: 'land_nagashino_1575',
    name: '日本戰國：長篠設樂原之戰（1575 · 織田德川七陣 vs 武田赤備七陣）',
    era: '日本戰國時期（1575 年）',
    description:
      '織田信長與德川家康於設樂原連吾川西岸構築三重馬防柵，佈署三千火繩鐵砲與柴田、羽柴、佐久間長槍陣，迎擊武田勝賴與武田四名臣（山縣昌景、馬場信春、內藤昌豐）赤備騎馬軍團！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_oda_nobunaga', red: 'cmd_takeda_katsuyori' },
    terrain: [{ id: 'ng_river', kind: 'river', x: 1680, y: 1200, rx: 140, ry: 720 }],
    timeLimitSec: 450,
    objectives: [{ id: 'ng_elim', kind: 'eliminate', label: '擊潰武田赤備騎馬軍團' }],
    units: [
      { id: 'od_teppo1', name: '織田本陣火繩鐵砲中隊', faction: 'blue', templateId: 'ld_sg_teppo_squad', divisionId: 'od_gun', divisionName: '鐵砲三段隊', x: 1220, y: 1200, angleDeg: 0, stanceId: 'crane_wing' },
      { id: 'od_teppo2', name: '羽柴秀吉北翼鐵砲隊', faction: 'blue', templateId: 'ld_sg_teppo_squad', divisionId: 'od_gun', divisionName: '鐵砲三段隊', x: 1220, y: 880, angleDeg: 5, stanceId: 'line' },
      { id: 'od_teppo3', name: '德川家康南翼鐵砲隊', faction: 'blue', templateId: 'ld_sg_teppo_squad', divisionId: 'od_gun', divisionName: '鐵砲三段隊', x: 1220, y: 1520, angleDeg: -5, stanceId: 'line', commanderId: 'cmd_tokugawa_ieyasu' },
      { id: 'od_teppo4', name: '瀧川一益機動鐵砲隊', faction: 'blue', templateId: 'ld_sg_teppo_squad', divisionId: 'od_gun', divisionName: '鐵砲三段隊', x: 1000, y: 1200, angleDeg: 0, stanceId: 'line' },
      { id: 'od_yari1', name: '柴田勝家北翼馬防柵槍隊', faction: 'blue', templateId: 'ld_sg_ashigaru_yari', divisionId: 'od_def', divisionName: '馬防柵槍隊', x: 1440, y: 920, angleDeg: 0, stanceId: 'square' },
      { id: 'od_yari2', name: '佐久間信盛中軍槍衾隊', faction: 'blue', templateId: 'ld_sg_ashigaru_yari', divisionId: 'od_def', divisionName: '馬防柵槍隊', x: 1440, y: 1200, angleDeg: 0, stanceId: 'square' },
      { id: 'od_yari3', name: '本多忠勝德川南翼槍隊', faction: 'blue', templateId: 'ld_sg_ashigaru_yari', divisionId: 'od_def', divisionName: '馬防柵槍隊', x: 1440, y: 1480, angleDeg: 0, stanceId: 'square' },
      { id: 'tk_main', name: '武田勝賴本陣赤備', faction: 'red', templateId: 'ld_sg_akazonae_cav', divisionId: 'tk_cav', divisionName: '武田騎馬軍團', x: 2360, y: 1200, angleDeg: 180, stanceId: 'wedge' },
      { id: 'tk_yamagata', name: '山縣昌景赤備先鋒', faction: 'red', templateId: 'ld_sg_akazonae_cav', divisionId: 'tk_cav', divisionName: '武田騎馬軍團', x: 2100, y: 1480, angleDeg: 185, stanceId: 'wedge' },
      { id: 'tk_baba', name: '馬場信春不死身隊', faction: 'red', templateId: 'ld_sg_akazonae_cav', divisionId: 'tk_cav', divisionName: '武田騎馬軍團', x: 2100, y: 880, angleDeg: 175, stanceId: 'wedge' },
      { id: 'tk_naito', name: '內藤昌豐中央突擊騎', faction: 'red', templateId: 'ld_sg_akazonae_cav', divisionId: 'tk_cav', divisionName: '武田騎馬軍團', x: 2100, y: 1180, angleDeg: 180, stanceId: 'wedge' },
      { id: 'tk_sanada', name: '真田信綱赤備別動隊', faction: 'red', templateId: 'ld_sg_akazonae_cav', divisionId: 'tk_cav', divisionName: '武田騎馬軍團', x: 2320, y: 920, angleDeg: 178, stanceId: 'wedge' },
      { id: 'tk_yari1', name: '武田足輕長槍支援隊', faction: 'red', templateId: 'ld_sg_ashigaru_yari', divisionId: 'tk_inf', divisionName: '武田步兵支援', x: 2440, y: 1480, angleDeg: 180, stanceId: 'column' },
      { id: 'tk_teppo', name: '武田信廉鐵砲援護隊', faction: 'red', templateId: 'ld_sg_teppo_squad', divisionId: 'tk_inf', divisionName: '武田步兵支援', x: 2560, y: 1200, angleDeg: 180, stanceId: 'line' },
    ],
  },

  // 5. 中國明末：寧遠大捷（1626 年）— Expanded 6 vs 7
  {
    id: 'land_ningyuan_1626',
    name: '中國明末：寧遠大捷（1626 · 紅夷大砲與關寧鐵騎 vs 後金八旗）',
    era: '中國明末（1626 年）',
    description:
      '袁崇煥、滿桂、祖大壽憑城頭雙重紅夷大砲陣、神機營鳥銃、戚家軍鴛鴦陣與關寧鐵騎死守寧遠孤城，迎擊努爾哈赤、代善、皇太極親率的後金八旗精銳！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_yuan_chonghuan', red: 'cmd_nurhaci' },
    terrain: [{ id: 'ny_wall', kind: 'hill', x: 1180, y: 1200, rx: 220, ry: 380 }],
    timeLimitSec: 450,
    objectives: [
      { id: 'ny_hold', kind: 'hold_point', label: '死守寧遠城防（45 秒）', faction: 'blue', x: 1280, y: 1200, radius: 280, holdSec: 45 },
      { id: 'ny_flag', kind: 'destroy_flagship', label: '砲擊重創後金大汗旗本' },
    ],
    units: [
      { id: 'mg_yuanyang', name: '寧遠城防鴛鴦陣中軍', faction: 'blue', templateId: 'ld_ming_yuanyang', divisionId: 'mg_def', divisionName: '寧遠城防軍', x: 1280, y: 1200, angleDeg: 0, stanceId: 'square' },
      { id: 'mg_shenji1', name: '神機營鳥銃北門隊', faction: 'blue', templateId: 'ld_ming_shenji_musket', divisionId: 'mg_def', divisionName: '寧遠城防軍', x: 1240, y: 900, angleDeg: 5, stanceId: 'line' },
      { id: 'mg_shenji2', name: '神機營鳥銃南門隊', faction: 'blue', templateId: 'ld_ming_shenji_musket', divisionId: 'mg_def', divisionName: '寧遠城防軍', x: 1240, y: 1500, angleDeg: -5, stanceId: 'line' },
      { id: 'mg_guanning1', name: '祖大壽關寧鐵騎突擊營', faction: 'blue', templateId: 'ld_ming_guanning_cav', divisionId: 'mg_cav', divisionName: '關寧鐵騎', x: 1220, y: 1740, angleDeg: -10, stanceId: 'wedge' },
      { id: 'mg_hongyi1', name: '城頭紅夷大砲北砲台', faction: 'blue', templateId: 'ld_ming_hongyi_art', divisionId: 'mg_def', divisionName: '寧遠城防軍', x: 960, y: 1020, angleDeg: 0, stanceId: 'line' },
      { id: 'mg_hongyi2', name: '城頭紅夷大砲南砲台', faction: 'blue', templateId: 'ld_ming_hongyi_art', divisionId: 'mg_def', divisionName: '寧遠城防軍', x: 960, y: 1380, angleDeg: 0, stanceId: 'line' },
      { id: 'jq_khan', name: '努爾哈赤正黃旗本隊', faction: 'red', templateId: 'ld_ming_guanning_cav', divisionId: 'jq_core', divisionName: '後金八旗攻城軍', x: 2320, y: 1200, angleDeg: 180, stanceId: 'wedge' },
      { id: 'jq_w1', name: '皇太極鑲黃旗重騎', faction: 'red', templateId: 'ld_ming_guanning_cav', divisionId: 'jq_core', divisionName: '後金八旗攻城軍', x: 2120, y: 860, angleDeg: 175, stanceId: 'wedge' },
      { id: 'jq_w2', name: '代善正紅旗重騎', faction: 'red', templateId: 'ld_ming_guanning_cav', divisionId: 'jq_core', divisionName: '後金八旗攻城軍', x: 2120, y: 1540, angleDeg: 185, stanceId: 'wedge' },
      { id: 'jq_w3', name: '阿敏鑲藍旗突擊騎', faction: 'red', templateId: 'ld_ming_guanning_cav', divisionId: 'jq_core', divisionName: '後金八旗攻城軍', x: 2100, y: 1180, angleDeg: 180, stanceId: 'wedge' },
      { id: 'jq_w4', name: '莽古爾泰正藍旗攻城步', faction: 'red', templateId: 'ld_ming_yuanyang', divisionId: 'jq_core', divisionName: '後金八旗攻城軍', x: 2300, y: 1460, angleDeg: 180, stanceId: 'column' },
      { id: 'jq_arch1', name: '八旗蒙古弓騎北翼', faction: 'red', templateId: 'ld_tang_horse_archers', divisionId: 'jq_wing', divisionName: '八旗弓騎翼', x: 2440, y: 920, angleDeg: 178, stanceId: 'crane_wing' },
      { id: 'jq_arch2', name: '八旗漢軍楯車弓騎南翼', faction: 'red', templateId: 'ld_tang_horse_archers', divisionId: 'jq_wing', divisionName: '八旗弓騎翼', x: 2440, y: 1620, angleDeg: 182, stanceId: 'crane_wing' },
    ],
  },

  // 6. 拿破崙戰爭：奧斯特利茨三皇會戰（1805 年）— Expanded 7 vs 7
  {
    id: 'land_austerlitz_1805',
    name: '拿破崙戰爭：奧斯特利茨三皇會戰（1805 · 法軍大軍團七營 vs 俄奧聯軍七營）',
    era: '拿破崙戰爭（1805 年）',
    description:
      '拿破崙軍事生涯巔峰！達武第三軍死守南翼，蘇爾特第四軍、拉納第五軍、帝國老近衛軍、繆拉胸甲重騎與 12 磅大砲兵連猛攻中央普拉欽高地，將庫圖佐夫俄奧聯軍攔腰截斷！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_napoleon', red: 'cmd_kutuzov' },
    terrain: [{ id: 'aus_pratzen', kind: 'hill', x: 1700, y: 1200, rx: 280, ry: 240 }],
    timeLimitSec: 480,
    objectives: [
      { id: 'aus_hill', kind: 'hold_point', label: '奪取並控制普拉欽高地（45 秒）', faction: 'blue', x: 1700, y: 1200, radius: 280, holdSec: 45 },
      { id: 'aus_elim', kind: 'eliminate', label: '擊潰俄奧聯軍主力' },
    ],
    units: [
      { id: 'fr_guard', name: '帝國老近衛擲彈兵（中軍）', faction: 'blue', templateId: 'ld_nap_old_guard', divisionId: 'fr_core', divisionName: '大軍團中軍', x: 1140, y: 1200, angleDeg: 0, stanceId: 'line' },
      { id: 'fr_soult', name: '蘇爾特第四軍（高地突擊）', faction: 'blue', templateId: 'ld_nap_old_guard', divisionId: 'fr_core', divisionName: '大軍團中軍', x: 1360, y: 1120, angleDeg: 2, stanceId: 'column' },
      { id: 'fr_lannes', name: '拉納第五軍北翼散兵', faction: 'blue', templateId: 'ld_nap_voltigeurs', divisionId: 'fr_core', divisionName: '大軍團中軍', x: 1320, y: 820, angleDeg: 8, stanceId: 'crane_wing' },
      { id: 'fr_davout', name: '達武第三軍南翼鐵壁', faction: 'blue', templateId: 'ld_nap_old_guard', divisionId: 'fr_south', divisionName: '達武右翼軍', x: 1280, y: 1580, angleDeg: -6, stanceId: 'square', commanderId: 'cmd_davout' },
      { id: 'fr_cuir1', name: '繆拉胸甲重騎兵第一聯隊', faction: 'blue', templateId: 'ld_nap_cuirassiers', divisionId: 'fr_cav', divisionName: '預備重騎兵團', x: 1180, y: 920, angleDeg: 5, stanceId: 'wedge' },
      { id: 'fr_cuir2', name: '繆拉胸甲重騎兵第二聯隊', faction: 'blue', templateId: 'ld_nap_cuirassiers', divisionId: 'fr_cav', divisionName: '預備重騎兵團', x: 1180, y: 1420, angleDeg: -5, stanceId: 'wedge' },
      { id: 'fr_art', name: '12 磅帝國大砲兵連', faction: 'blue', templateId: 'ld_nap_grand_battery', divisionId: 'fr_core', divisionName: '大軍團中軍', x: 920, y: 1200, angleDeg: 0, stanceId: 'line' },
      { id: 'al_guard', name: '俄國帝國近衛線列步兵', faction: 'red', templateId: 'ld_nap_old_guard', divisionId: 'al_core', divisionName: '俄奧聯軍中軍', x: 2240, y: 1200, angleDeg: 180, stanceId: 'line' },
      { id: 'al_bagration', name: '巴格拉季昂北翼精銳步兵', faction: 'red', templateId: 'ld_nap_old_guard', divisionId: 'al_core', divisionName: '俄奧聯軍中軍', x: 2140, y: 840, angleDeg: 175, stanceId: 'line' },
      { id: 'al_kollowrat', name: '科洛拉特高地奧軍步兵', faction: 'red', templateId: 'ld_nap_voltigeurs', divisionId: 'al_core', divisionName: '俄奧聯軍中軍', x: 2040, y: 1160, angleDeg: 180, stanceId: 'line' },
      { id: 'al_buxhoeveden', name: '布克斯赫夫登南翼縱隊', faction: 'red', templateId: 'ld_nap_old_guard', divisionId: 'al_south', divisionName: '聯軍南翼縱隊', x: 2140, y: 1580, angleDeg: 185, stanceId: 'column' },
      { id: 'al_cav1', name: '俄國近衛騎兵（康斯坦丁）', faction: 'red', templateId: 'ld_nap_cuirassiers', divisionId: 'al_cav', divisionName: '聯軍重騎兵', x: 2260, y: 980, angleDeg: 178, stanceId: 'wedge' },
      { id: 'al_cav2', name: '列支敦士登奧國胸甲騎兵', faction: 'red', templateId: 'ld_nap_cuirassiers', divisionId: 'al_cav', divisionName: '聯軍重騎兵', x: 2260, y: 1440, angleDeg: 182, stanceId: 'wedge' },
      { id: 'al_art', name: '聯軍 12 磅野戰砲兵連', faction: 'red', templateId: 'ld_nap_grand_battery', divisionId: 'al_core', divisionName: '俄奧聯軍中軍', x: 2480, y: 1200, angleDeg: 180, stanceId: 'line' },
    ],
  },

  // 7. 日本幕末戰爭：鳥羽伏見之戰（1868 年）
  {
    id: 'land_toba_fushimi_1868',
    name: '日本幕末戰爭：鳥羽伏見之戰（1868 · 薩長洋槍新軍 vs 幕府新選組與傳習隊）',
    era: '日本幕末戰爭（1868 年）',
    description:
      '戊辰戰爭序幕！西鄉隆盛指揮薩摩、長州新政府軍以史奈德後裝洋槍與阿姆斯壯後裝線膛砲據守街道要衝，迎擊土方歲三新選組拔刀突擊隊與幕府法式傳習隊的猛攻！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_saigo', red: 'cmd_hijikata' },
    terrain: [
      { id: 'tf_marsh_n', kind: 'river', x: 1680, y: 740, rx: 240, ry: 170 },
      { id: 'tf_marsh_s', kind: 'river', x: 1680, y: 1660, rx: 240, ry: 170 },
    ],
    timeLimitSec: 420,
    objectives: [
      { id: 'tf_hold', kind: 'hold_point', label: '死守鳥羽・伏見街道關卡（45 秒）', faction: 'blue', x: 1320, y: 1200, radius: 260, holdSec: 45 },
      { id: 'tf_elim', kind: 'eliminate', label: '擊退幕府上洛大軍' },
    ],
    units: [
      { id: 'nv_satsuma1', name: '薩摩藩一番洋槍大隊', faction: 'blue', templateId: 'ld_bm_modern_inf', divisionId: 'nv_core', divisionName: '薩長新政府軍', x: 1280, y: 1060, angleDeg: 0, stanceId: 'line' },
      { id: 'nv_choshu1', name: '長州藩奇兵隊洋槍營', faction: 'blue', templateId: 'ld_bm_modern_inf', divisionId: 'nv_core', divisionName: '薩長新政府軍', x: 1280, y: 1340, angleDeg: 0, stanceId: 'line' },
      { id: 'nv_tosa', name: '土佐藩迅衝隊（板垣）', faction: 'blue', templateId: 'ld_bm_modern_inf', divisionId: 'nv_core', divisionName: '薩長新政府軍', x: 1180, y: 1580, angleDeg: -8, stanceId: 'crane_wing' },
      { id: 'nv_arm1', name: '薩摩阿姆斯壯線膛砲一隊', faction: 'blue', templateId: 'ld_bm_armstrong_art', divisionId: 'nv_art', divisionName: '新政府砲兵陣', x: 980, y: 1060, angleDeg: 0, stanceId: 'line' },
      { id: 'nv_arm2', name: '長州阿姆斯壯線膛砲二隊', faction: 'blue', templateId: 'ld_bm_armstrong_art', divisionId: 'nv_art', divisionName: '新政府砲兵陣', x: 980, y: 1340, angleDeg: 0, stanceId: 'line' },
      { id: 'nv_blade', name: '薩摩示現流白刃預備隊', faction: 'blue', templateId: 'ld_bm_samurai_assault', divisionId: 'nv_core', divisionName: '薩長新政府軍', x: 1180, y: 840, angleDeg: 8, stanceId: 'wedge' },
      { id: 'bk_shinsen', name: '新選組白刃決死先鋒', faction: 'red', templateId: 'ld_bm_samurai_assault', divisionId: 'bk_van', divisionName: '幕府白刃先鋒', x: 2080, y: 1200, angleDeg: 180, stanceId: 'wedge' },
      { id: 'bk_aizu1', name: '會津藩槍刀突擊隊', faction: 'red', templateId: 'ld_bm_samurai_assault', divisionId: 'bk_van', divisionName: '幕府白刃先鋒', x: 2120, y: 940, angleDeg: 175, stanceId: 'wedge' },
      { id: 'bk_mimawari', name: '見迴組伏見突擊隊', faction: 'red', templateId: 'ld_bm_samurai_assault', divisionId: 'bk_van', divisionName: '幕府白刃先鋒', x: 2120, y: 1460, angleDeg: 185, stanceId: 'wedge' },
      { id: 'bk_denshu1', name: '幕府步兵奉行傳習第一隊', faction: 'red', templateId: 'ld_bm_modern_inf', divisionId: 'bk_main', divisionName: '幕府傳習隊', x: 2340, y: 1060, angleDeg: 180, stanceId: 'column' },
      { id: 'bk_denshu2', name: '幕府步兵奉行傳習第二隊', faction: 'red', templateId: 'ld_bm_modern_inf', divisionId: 'bk_main', divisionName: '幕府傳習隊', x: 2340, y: 1340, angleDeg: 180, stanceId: 'column' },
      { id: 'bk_kuwana', name: '桑名藩雷鳴洋槍隊', faction: 'red', templateId: 'ld_bm_modern_inf', divisionId: 'bk_main', divisionName: '幕府傳習隊', x: 2440, y: 1580, angleDeg: 185, stanceId: 'line' },
      { id: 'bk_art', name: '幕府野戰砲支援隊', faction: 'red', templateId: 'ld_bm_armstrong_art', divisionId: 'bk_main', divisionName: '幕府傳習隊', x: 2560, y: 1200, angleDeg: 180, stanceId: 'line' },
    ],
  },

  // 8. 普法戰爭：色當會戰（1870 年）
  {
    id: 'land_sedan_1870',
    name: '普法戰爭：色當會戰（1870 · 毛奇克虜伯鋼砲合圍 vs 法蘭西帝國軍）',
    era: '普法戰爭（1870 年）',
    description:
      '1870 年 9 月 1 日色當盆地！毛奇以普魯士針發槍步兵、克虜伯 C/64 後裝鋼砲連與烏蘭槍騎兵自兩翼高地構成包圍火網，圍殲麥克馬洪法軍主力！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_moltke', red: 'cmd_macmahon' },
    terrain: [
      { id: 'sd_hill_n', kind: 'hill', x: 1320, y: 820, rx: 260, ry: 180 },
      { id: 'sd_hill_s', kind: 'hill', x: 1320, y: 1580, rx: 260, ry: 180 },
    ],
    timeLimitSec: 450,
    objectives: [
      { id: 'sd_flag', kind: 'destroy_flagship', label: '擊潰法軍沙隆軍團總部' },
      { id: 'sd_elim', kind: 'eliminate', label: '全殲色當包圍圈內法軍' },
    ],
    units: [
      { id: 'pr_inf1', name: '普魯士近衛步兵營', faction: 'blue', templateId: 'ld_fp_prussian_inf', divisionId: 'pr_core', divisionName: '普軍第三軍團', x: 1320, y: 1200, angleDeg: 0, stanceId: 'line' },
      { id: 'pr_inf2', name: '巴伐利亞第一軍步兵營', faction: 'blue', templateId: 'ld_fp_prussian_inf', divisionId: 'pr_core', divisionName: '普軍第三軍團', x: 1340, y: 920, angleDeg: 8, stanceId: 'crane_wing' },
      { id: 'pr_inf3', name: '薩克森第十二軍步兵營', faction: 'blue', templateId: 'ld_fp_prussian_inf', divisionId: 'pr_core', divisionName: '普軍第三軍團', x: 1340, y: 1480, angleDeg: -8, stanceId: 'crane_wing' },
      { id: 'pr_krupp1', name: '克虜伯後裝鋼砲北高地連', faction: 'blue', templateId: 'ld_fp_krupp_battery', divisionId: 'pr_art', divisionName: '克虜伯鋼砲群', x: 1020, y: 840, angleDeg: 6, stanceId: 'line' },
      { id: 'pr_krupp2', name: '克虜伯後裝鋼砲中路連', faction: 'blue', templateId: 'ld_fp_krupp_battery', divisionId: 'pr_art', divisionName: '克虜伯鋼砲群', x: 960, y: 1200, angleDeg: 0, stanceId: 'line' },
      { id: 'pr_krupp3', name: '克虜伯後裝鋼砲南高地連', faction: 'blue', templateId: 'ld_fp_krupp_battery', divisionId: 'pr_art', divisionName: '克虜伯鋼砲群', x: 1020, y: 1560, angleDeg: -6, stanceId: 'line' },
      { id: 'pr_uhlan', name: '普魯士烏蘭槍騎兵師', faction: 'blue', templateId: 'ld_fp_uhlan_cav', divisionId: 'pr_cav', divisionName: '烏蘭槍騎兵', x: 1260, y: 660, angleDeg: 14, stanceId: 'wedge' },
      { id: 'fr70_main', name: '法軍第 1 軍夏塞波步兵', faction: 'red', templateId: 'ld_fp_prussian_inf', divisionId: 'fr70_core', divisionName: '沙隆軍團', x: 2200, y: 1200, angleDeg: 180, stanceId: 'square' },
      { id: 'fr70_inf2', name: '法軍第 7 軍步兵師', faction: 'red', templateId: 'ld_fp_prussian_inf', divisionId: 'fr70_core', divisionName: '沙隆軍團', x: 2140, y: 920, angleDeg: 176, stanceId: 'line' },
      { id: 'fr70_inf3', name: '法軍第 12 軍海軍陸戰步兵', faction: 'red', templateId: 'ld_fp_prussian_inf', divisionId: 'fr70_core', divisionName: '沙隆軍團', x: 2140, y: 1480, angleDeg: 184, stanceId: 'line' },
      { id: 'fr70_cav1', name: '瑪格麗特非洲輕騎兵衝鋒隊', faction: 'red', templateId: 'ld_nap_cuirassiers', divisionId: 'fr70_cav', divisionName: '法軍決死騎兵', x: 2280, y: 780, angleDeg: 170, stanceId: 'wedge' },
      { id: 'fr70_cav2', name: '法軍胸甲重騎兵突圍隊', faction: 'red', templateId: 'ld_nap_cuirassiers', divisionId: 'fr70_cav', divisionName: '法軍決死騎兵', x: 2280, y: 1620, angleDeg: 190, stanceId: 'wedge' },
      { id: 'fr70_art', name: '法軍拉希特野砲連', faction: 'red', templateId: 'ld_fp_krupp_battery', divisionId: 'fr70_core', divisionName: '沙隆軍團', x: 2480, y: 1200, angleDeg: 180, stanceId: 'line' },
    ],
  },

  // 9. 英國祖魯戰爭：羅克渡口防禦戰（1879 年）— Expanded 5 vs 7
  {
    id: 'land_rorkes_drift_1879',
    name: '英國祖魯戰爭：羅克渡口防禦戰（1879 · 第 24 團五連 vs 祖魯牛角大軍七部）',
    era: '英國祖魯戰爭（1879 年）',
    description:
      '英軍第 24 團以馬提尼-亨利後裝步槍構築糧袋環形防線，面對達布拉曼齊率領的祖魯「牛胸正面猛壓、南北雙牛角高速合圍、牛腰預備隊接力衝擊」的驚濤駭浪！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_chard', red: 'cmd_dabulamanzi' },
    terrain: [{ id: 'rd_camp', kind: 'hill', x: 1220, y: 1200, rx: 240, ry: 260 }],
    timeLimitSec: 420,
    objectives: [
      { id: 'rd_hold', kind: 'hold_point', label: '死守羅克渡口糧袋防線（45 秒）', faction: 'blue', x: 1240, y: 1200, radius: 260, holdSec: 45 },
      { id: 'rd_elim', kind: 'eliminate', label: '擊退祖魯牛角大軍進攻' },
    ],
    units: [
      { id: 'uk_24_hq', name: '查德中尉中央糧袋指揮連', faction: 'blue', templateId: 'ld_zulu_redcoats', divisionId: 'uk_def', divisionName: '羅克渡口守軍', x: 1200, y: 1200, angleDeg: 0, stanceId: 'square' },
      { id: 'uk_24_a', name: '第 24 團 B 連（布羅姆黑德）', faction: 'blue', templateId: 'ld_zulu_redcoats', divisionId: 'uk_def', divisionName: '羅克渡口守軍', x: 1320, y: 980, angleDeg: 8, stanceId: 'line' },
      { id: 'uk_24_b', name: '第 24 團醫院防線分隊', faction: 'blue', templateId: 'ld_zulu_redcoats', divisionId: 'uk_def', divisionName: '羅克渡口守軍', x: 1320, y: 1420, angleDeg: -8, stanceId: 'line' },
      { id: 'uk_24_c', name: '第 24 團北牆射擊分隊', faction: 'blue', templateId: 'ld_zulu_redcoats', divisionId: 'uk_def', divisionName: '羅克渡口守軍', x: 1020, y: 960, angleDeg: 14, stanceId: 'line' },
      { id: 'uk_24_d', name: '第 24 團南牆預備射擊隊', faction: 'blue', templateId: 'ld_zulu_redcoats', divisionId: 'uk_def', divisionName: '羅克渡口守軍', x: 1020, y: 1440, angleDeg: -14, stanceId: 'line' },
      { id: 'zu_chest1', name: '祖魯「牛胸」因德洛伊主力團', faction: 'red', templateId: 'ld_zulu_impi_chest', divisionId: 'zu_core', divisionName: '祖魯牛胸主力', x: 2140, y: 1120, angleDeg: 180, stanceId: 'wedge' },
      { id: 'zu_chest2', name: '祖魯「牛胸」烏圖洛瓦主力團', faction: 'red', templateId: 'ld_zulu_impi_chest', divisionId: 'zu_core', divisionName: '祖魯牛胸主力', x: 2140, y: 1320, angleDeg: 180, stanceId: 'wedge' },
      { id: 'zu_horn_n1', name: '祖魯北翼「牛角」先鋒隊', faction: 'red', templateId: 'ld_zulu_impi_horns', divisionId: 'zu_wing_n', divisionName: '北牛角包抄翼', x: 2040, y: 740, angleDeg: 160, stanceId: 'crane_wing' },
      { id: 'zu_horn_n2', name: '祖魯北翼「牛角」側擊隊', faction: 'red', templateId: 'ld_zulu_impi_horns', divisionId: 'zu_wing_n', divisionName: '北牛角包抄翼', x: 2240, y: 660, angleDeg: 158, stanceId: 'crane_wing' },
      { id: 'zu_horn_s1', name: '祖魯南翼「牛角」先鋒隊', faction: 'red', templateId: 'ld_zulu_impi_horns', divisionId: 'zu_wing_s', divisionName: '南牛角包抄翼', x: 2040, y: 1660, angleDeg: 200, stanceId: 'crane_wing' },
      { id: 'zu_horn_s2', name: '祖魯南翼「牛角」側擊隊', faction: 'red', templateId: 'ld_zulu_impi_horns', divisionId: 'zu_wing_s', divisionName: '南牛角包抄翼', x: 2240, y: 1740, angleDeg: 202, stanceId: 'crane_wing' },
      { id: 'zu_loins', name: '祖魯「牛腰」精銳預備團', faction: 'red', templateId: 'ld_zulu_impi_chest', divisionId: 'zu_core', divisionName: '祖魯牛胸主力', x: 2480, y: 1200, angleDeg: 180, stanceId: 'column' },
    ],
  },

  // 10. 第一次世界大戰：康布雷坦克突破戰（1917 年）
  {
    id: 'land_cambrai_1917',
    name: '第一次世界大戰：康布雷戰役（1917 · Mark IV 坦克群突破興登堡防線）',
    era: '一戰西線（1917 年）',
    description:
      '1917 年 11 月 20 日西線！拜恩上將首度投入大規模 Mark IV 菱形重型坦克群配合戰壕突擊步兵與 155mm 重榴彈砲彈幕，正面突破德軍興登堡防線的機槍堡壘與重砲群！',
    domain: 'land',
    fleetCommanders: { blue: 'cmd_byng', red: 'cmd_marwitz' },
    terrain: [
      { id: 'cb_ridge', kind: 'hill', x: 2050, y: 1200, rx: 240, ry: 380 },
    ],
    timeLimitSec: 480,
    objectives: [
      { id: 'cb_break', kind: 'hold_point', label: '突破並佔領興登堡主防線（45 秒）', faction: 'blue', x: 2060, y: 1200, radius: 280, holdSec: 45 },
      { id: 'cb_elim', kind: 'eliminate', label: '肅清德軍興登堡守備群' },
    ],
    units: [
      { id: 'uk17_tk1', name: '第 1 坦克旅 Mark IV 重型連', faction: 'blue', templateId: 'ld_ww1_mk4_tank', divisionId: 'uk_tank', divisionName: '皇家坦克突擊群', x: 1320, y: 1200, angleDeg: 0, stanceId: 'wedge' },
      { id: 'uk17_tk2', name: '第 2 坦克旅 Mark IV 北翼連', faction: 'blue', templateId: 'ld_ww1_mk4_tank', divisionId: 'uk_tank', divisionName: '皇家坦克突擊群', x: 1300, y: 880, angleDeg: 5, stanceId: 'wedge' },
      { id: 'uk17_tk3', name: '第 3 坦克旅 Mark IV 南翼連', faction: 'blue', templateId: 'ld_ww1_mk4_tank', divisionId: 'uk_tank', divisionName: '皇家坦克突擊群', x: 1300, y: 1520, angleDeg: -5, stanceId: 'wedge' },
      { id: 'uk17_inf1', name: '第 51 高地師戰壕突擊連', faction: 'blue', templateId: 'ld_ww1_trench_inf', divisionId: 'uk_inf', divisionName: '步坦協同突擊師', x: 1100, y: 1020, angleDeg: 0, stanceId: 'line' },
      { id: 'uk17_inf2', name: '第 62 師戰壕突擊連', faction: 'blue', templateId: 'ld_ww1_trench_inf', divisionId: 'uk_inf', divisionName: '步坦協同突擊師', x: 1100, y: 1380, angleDeg: 0, stanceId: 'line' },
      { id: 'uk17_art1', name: '皇家砲兵 155mm 重榴彈砲北群', faction: 'blue', templateId: 'ld_ww1_heavy_art', divisionId: 'uk_art', divisionName: '軍團重砲彈幕群', x: 860, y: 980, angleDeg: 0, stanceId: 'line' },
      { id: 'uk17_art2', name: '皇家砲兵 155mm 重榴彈砲南群', faction: 'blue', templateId: 'ld_ww1_heavy_art', divisionId: 'uk_art', divisionName: '軍團重砲彈幕群', x: 860, y: 1420, angleDeg: 0, stanceId: 'line' },
      { id: 'de17_mg1', name: '興登堡中央重機槍堡壘群', faction: 'red', templateId: 'ld_ww1_mg_nest', divisionId: 'de_line', divisionName: '興登堡主防線', x: 2060, y: 1200, angleDeg: 180, stanceId: 'square' },
      { id: 'de17_mg2', name: '弗萊基耶爾北翼機槍堡壘', faction: 'red', templateId: 'ld_ww1_mg_nest', divisionId: 'de_line', divisionName: '興登堡主防線', x: 2060, y: 880, angleDeg: 180, stanceId: 'square' },
      { id: 'de17_mg3', name: '馬爾寬南翼機槍堡壘', faction: 'red', templateId: 'ld_ww1_mg_nest', divisionId: 'de_line', divisionName: '興登堡主防線', x: 2060, y: 1520, angleDeg: 180, stanceId: 'square' },
      { id: 'de17_inf1', name: '德軍第 54 師突擊反擊連', faction: 'red', templateId: 'ld_ww1_trench_inf', divisionId: 'de_res', divisionName: '德軍反擊預備隊', x: 2320, y: 1020, angleDeg: 180, stanceId: 'line' },
      { id: 'de17_inf2', name: '德軍第 107 師突擊反擊連', faction: 'red', templateId: 'ld_ww1_trench_inf', divisionId: 'de_res', divisionName: '德軍反擊預備隊', x: 2320, y: 1380, angleDeg: 180, stanceId: 'line' },
      { id: 'de17_art1', name: '德軍野戰直瞄反坦克砲群', faction: 'red', templateId: 'ld_ww1_heavy_art', divisionId: 'de_line', divisionName: '興登堡主防線', x: 2520, y: 1060, angleDeg: 180, stanceId: 'line' },
      { id: 'de17_art2', name: '德軍 150mm 重榴彈砲陣', faction: 'red', templateId: 'ld_ww1_heavy_art', divisionId: 'de_line', divisionName: '興登堡主防線', x: 2520, y: 1340, angleDeg: 180, stanceId: 'line' },
    ],
  },
];

const SPACE_HISTORICAL_COMMANDERS: Record<string, CommanderSpec> = {
  cmd_space_blue: {
    id: 'cmd_space_blue', name: '阿斯特拉提督', title: '軌道聯合艦隊總司令', tier: 'fleet', faction: 'blue',
    leadership: 90, command: 92, attack: 90, defense: 88, mobility: 90, melee: 82,
    skills: [COMMANDER_SKILL_CATALOG.precision_barrage, COMMANDER_SKILL_CATALOG.iron_wall],
  },
  cmd_space_red: {
    id: 'cmd_space_red', name: '瓦爾基里指揮官', title: '外環遠征艦隊司令', tier: 'fleet', faction: 'red',
    leadership: 88, command: 88, attack: 92, defense: 84, mobility: 92, melee: 84,
    skills: [COMMANDER_SKILL_CATALOG.triple_salvo],
  },
};

const SPACE_EXTRA_SCENARIOS: ScenarioConfig[] = [
  {
    id: 'space_ganymede_siege',
    name: '木衛三軌道要塞總決戰（7 vs 7 全艦種聯合艦隊）',
    era: '星海紀元 2248',
    description:
      '擴編版全艦種牛頓慣性會戰！無畏艦、雙戰列巡洋艦、無人機宇宙航母、長程磁軌砲艦與護衛突擊艦隊在木衛三軌道小行星帶展開三維機動砲戰！',
    domain: 'space',
    fleetCommanders: { blue: 'cmd_space_blue', red: 'cmd_space_red' },
    terrain: [
      { id: 'gan_ast1', kind: 'asteroid', x: 28000, y: 16500, rx: 2200, ry: 1800 },
      { id: 'gan_neb1', kind: 'nebula', x: 32000, y: 23500, rx: 2600, ry: 2000 },
    ],
    timeLimitSec: 600,
    objectives: [
      { id: 'gan_flag', kind: 'destroy_flagship', label: '擊破外環艦隊旗艦無畏艦' },
      { id: 'gan_elim', kind: 'eliminate', label: '肅清軌道敵軍艦隊' },
    ],
    units: [
      { id: 'sp_b1', name: '木衛三總旗艦（無畏艦）', faction: 'blue', templateId: 'dreadnought', divisionId: 'sp_b_main', divisionName: '聯合主力艦隊', x: 21000, y: 20000, angleDeg: 0 },
      { id: 'sp_b2', name: '獵戶座高速戰列巡洋艦', faction: 'blue', templateId: 'sp_battlecruiser', divisionId: 'sp_b_main', divisionName: '聯合主力艦隊', x: 22800, y: 17400, angleDeg: 5 },
      { id: 'sp_b3', name: '天鵝座高速戰列巡洋艦', faction: 'blue', templateId: 'sp_battlecruiser', divisionId: 'sp_b_main', divisionName: '聯合主力艦隊', x: 22800, y: 22600, angleDeg: -5 },
      { id: 'sp_b4', name: '蜂巢級無人機航母', faction: 'blue', templateId: 'sp_carrier', divisionId: 'sp_b_sup', divisionName: '航母支援群', x: 18600, y: 22400, angleDeg: 0 },
      { id: 'sp_b5', name: '長矛級軌道砲狙擊艦', faction: 'blue', templateId: 'sp_rail_support', divisionId: 'sp_b_sup', divisionName: '航母支援群', x: 18800, y: 17600, angleDeg: 0 },
      { id: 'sp_b6', name: '白羊座護衛戰列巡洋艦', faction: 'blue', templateId: 'sp_battlecruiser', divisionId: 'sp_b_esc', divisionName: '前衛攔截群', x: 24400, y: 18800, angleDeg: 0 },
      { id: 'sp_b7', name: '流星級突擊巡防艦', faction: 'blue', templateId: 'frigate', divisionId: 'sp_b_esc', divisionName: '前衛攔截群', x: 24400, y: 21200, angleDeg: 0 },
      { id: 'sp_r1', name: '外環總旗艦（無畏艦）', faction: 'red', templateId: 'dreadnought', divisionId: 'sp_r_main', divisionName: '外環遠征艦隊', x: 39000, y: 20000, angleDeg: 180 },
      { id: 'sp_r2', name: '紅星級高速戰列巡洋艦', faction: 'red', templateId: 'sp_battlecruiser', divisionId: 'sp_r_main', divisionName: '外環遠征艦隊', x: 37200, y: 17400, angleDeg: 175 },
      { id: 'sp_r3', name: '赤焰級高速戰列巡洋艦', faction: 'red', templateId: 'sp_battlecruiser', divisionId: 'sp_r_main', divisionName: '外環遠征艦隊', x: 37200, y: 22600, angleDeg: 185 },
      { id: 'sp_r4', name: '外環無人機航母', faction: 'red', templateId: 'sp_carrier', divisionId: 'sp_r_sup', divisionName: '外環支援群', x: 41400, y: 22400, angleDeg: 180 },
      { id: 'sp_r5', name: '外環軌道砲支援艦', faction: 'red', templateId: 'sp_rail_support', divisionId: 'sp_r_sup', divisionName: '外環支援群', x: 41200, y: 17600, angleDeg: 180 },
      { id: 'sp_r6', name: '外環突擊戰列巡洋艦', faction: 'red', templateId: 'sp_battlecruiser', divisionId: 'sp_r_esc', divisionName: '外環突擊群', x: 35600, y: 18800, angleDeg: 180 },
      { id: 'sp_r7', name: '外環高速突擊巡防艦', faction: 'red', templateId: 'frigate', divisionId: 'sp_r_esc', divisionName: '外環突擊群', x: 35600, y: 21200, angleDeg: 180 },
    ],
  },
  {
    id: 'space_kuiper_convoy',
    name: '柯伊伯帶補給艦隊突圍戰（6 vs 6 深空伏擊）',
    era: '星海紀元 2251',
    description:
      '聯合補給縱隊在柯伊伯帶星雲區遭外環高速艦隊伏擊！利用星雲遮蔽與軌道砲支援艦建立防禦弧，殲滅敵軍攔截主力或守住躍遷信標！',
    domain: 'space',
    fleetCommanders: { blue: 'cmd_space_blue', red: 'cmd_space_red' },
    terrain: [
      { id: 'kp_neb1', kind: 'nebula', x: 29000, y: 19500, rx: 3200, ry: 2400 },
      { id: 'kp_ast1', kind: 'asteroid', x: 34500, y: 15500, rx: 2200, ry: 1600 },
    ],
    timeLimitSec: 540,
    objectives: [
      { id: 'kp_hold', kind: 'hold_point', label: '守住躍遷信標完成充能（50 秒）', faction: 'blue', x: 25500, y: 20000, radius: 3400, holdSec: 50 },
      { id: 'kp_elim', kind: 'eliminate', label: '擊退外環攔截艦隊' },
    ],
    units: [
      { id: 'kp_b1', name: '北極星指揮巡洋艦', faction: 'blue', templateId: 'sp_battlecruiser', divisionId: 'kp_b_main', divisionName: '護航主力', x: 23500, y: 20000, angleDeg: 0 },
      { id: 'kp_b2', name: '護航航母「信天翁號」', faction: 'blue', templateId: 'sp_carrier', divisionId: 'kp_b_main', divisionName: '護航主力', x: 21200, y: 18200, angleDeg: 0 },
      { id: 'kp_b3', name: '軌道狙擊艦「弓手號」', faction: 'blue', templateId: 'sp_rail_support', divisionId: 'kp_b_main', divisionName: '護航主力', x: 21200, y: 21800, angleDeg: 0 },
      { id: 'kp_b4', name: '護衛巡防艦「盾牌號」', faction: 'blue', templateId: 'frigate', divisionId: 'kp_b_esc', divisionName: '近衛護航群', x: 25400, y: 18400, angleDeg: 0 },
      { id: 'kp_b5', name: '護衛巡防艦「壁壘號」', faction: 'blue', templateId: 'frigate', divisionId: 'kp_b_esc', divisionName: '近衛護航群', x: 25400, y: 21600, angleDeg: 0 },
      { id: 'kp_b6', name: '偵察巡防艦「雨燕號」', faction: 'blue', templateId: 'frigate', divisionId: 'kp_b_esc', divisionName: '近衛護航群', x: 27000, y: 20000, angleDeg: 0 },
      { id: 'kp_r1', name: '外環伏擊旗艦（戰巡）', faction: 'red', templateId: 'sp_battlecruiser', divisionId: 'kp_r_main', divisionName: '外環伏擊艦隊', x: 37500, y: 20000, angleDeg: 180 },
      { id: 'kp_r2', name: '外環北翼戰列巡洋艦', faction: 'red', templateId: 'sp_battlecruiser', divisionId: 'kp_r_main', divisionName: '外環伏擊艦隊', x: 36200, y: 17000, angleDeg: 172 },
      { id: 'kp_r3', name: '外環南翼無人機母艦', faction: 'red', templateId: 'sp_carrier', divisionId: 'kp_r_main', divisionName: '外環伏擊艦隊', x: 38800, y: 22800, angleDeg: 188 },
      { id: 'kp_r4', name: '外環長程磁軌砲艦', faction: 'red', templateId: 'sp_rail_support', divisionId: 'kp_r_sup', divisionName: '遠程狙擊群', x: 39800, y: 18400, angleDeg: 180 },
      { id: 'kp_r5', name: '外環突擊巡防艦', faction: 'red', templateId: 'frigate', divisionId: 'kp_r_sup', divisionName: '遠程狙擊群', x: 35200, y: 21600, angleDeg: 180 },
      { id: 'kp_r6', name: '外環高速攔截艦', faction: 'red', templateId: 'frigate', divisionId: 'kp_r_sup', divisionName: '遠程狙擊群', x: 34400, y: 19200, angleDeg: 180 },
    ],
  },
];

/**
 * Historical default tactical routes (scenarioId -> unitId -> waypoints[]).
 * Units follow these preset routes at battle start (with division mates staying in formation),
 * then seamlessly hand off to AI combat; players can override or clear any route during deployment.
 */
const HISTORICAL_PRESET_ROUTES: Record<string, Record<string, Vec2[]>> = {
  // ── Naval Historical Battles (40,000 × 28,000 m) ──
  naval_lissa_1866: {
    // Tegetthoff's triple-wedge ramming thrust straight through the Italian line
    au_ferdinand: [{ x: 21500, y: 13800 }, { x: 24500, y: 13500 }],
    au_prinz_eugen: [{ x: 19800, y: 12200 }, { x: 23600, y: 12400 }],
    // Italian broadside line turning north to cross Austrian bow
    it_re_ditalia: [{ x: 21800, y: 12600 }, { x: 19600, y: 11800 }],
    it_ancona: [{ x: 22200, y: 15200 }, { x: 19800, y: 14800 }],
  },
  naval_yalu_1894: {
    // Beiyang Fleet advances steadily in wedge/abreast line
    by_dingyuan: [{ x: 19800, y: 14000 }, { x: 22400, y: 14100 }],
    by_zhiyuan: [{ x: 19200, y: 12300 }, { x: 21600, y: 11800 }],
    by_jingyuan: [{ x: 19200, y: 15800 }, { x: 21800, y: 15400 }],
    // IJN 1st Flying Squadron (Yoshino) high-speed flank sweep around Beiyang left wing
    ijn_yoshino: [{ x: 19600, y: 9800 }, { x: 16200, y: 10200 }, { x: 15400, y: 12600 }],
    // IJN Main Fleet (Matsushima) sweeps south & circles Beiyang right wing
    ijn_matsushima: [{ x: 21600, y: 15400 }, { x: 19200, y: 16800 }],
  },
  naval_tsushima_1905: {
    // Togo's famous "Togo Turn" crossing the Russian T
    jp_mikasa: [{ x: 19600, y: 11200 }, { x: 22800, y: 11600 }, { x: 24800, y: 12600 }],
    jp_izumo: [{ x: 19800, y: 15400 }, { x: 22600, y: 15800 }],
    // Russian 2nd Pacific Squadron pushing northeast through the strait
    ru_suvorov: [{ x: 21200, y: 13200 }, { x: 18600, y: 12800 }],
    ru_oslyabya: [{ x: 21400, y: 14800 }, { x: 18800, y: 14400 }],
  },
  naval_jutland_1916: {
    // Beatty's "Run to the North" drawing Hipper/Scheer into Jellicoe's Grand Fleet
    rn_lion: [{ x: 19800, y: 14600 }, { x: 19400, y: 12200 }],
    rn_iron_duke: [{ x: 18800, y: 11800 }, { x: 22200, y: 12000 }],
    // Hipper pushes west then meets Grand Fleet; Scheer follows in line
    km_lutzow: [{ x: 20400, y: 14800 }, { x: 19600, y: 13200 }],
    km_friedrich: [{ x: 22200, y: 12200 }, { x: 20400, y: 13400 }],
  },
  naval_denmark_strait_1941: {
    // Hood & Prince of Wales closing obliquely to reduce plunging fire
    rn_hood: [{ x: 19200, y: 13400 }, { x: 22200, y: 13600 }],
    rn_norfolk: [{ x: 19600, y: 15800 }, { x: 22400, y: 15000 }],
    // Bismarck breaking southwest into the Atlantic while U-boats close flanks
    km_bismarck: [{ x: 21600, y: 14200 }, { x: 18800, y: 15200 }],
    km_u556: [{ x: 18200, y: 15400 }],
  },
  naval_midway_1942: {
    // US TF-16/17 flanking carriers launch strikes from northern/southern arcs
    us_enterprise: [{ x: 17400, y: 11200 }, { x: 20600, y: 11600 }],
    us_yorktown: [{ x: 17400, y: 16200 }, { x: 20600, y: 15800 }],
    // Nagumo's Kido Butai advancing toward Midway
    jp_akagi: [{ x: 22800, y: 12800 }, { x: 20400, y: 13600 }],
    jp_soryu: [{ x: 22800, y: 15200 }, { x: 20400, y: 14600 }],
  },

  // ── Land Historical Battles (3,200 × 2,400 m) ──
  land_changping_bc260: {
    // Bai Qi's classic double-envelopment: chariot & light cavalry sever Zhao rear
    qin_chariot: [{ x: 1760, y: 540 }, { x: 2380, y: 760 }, { x: 2420, y: 1120 }],
    qin_cav: [{ x: 1760, y: 1860 }, { x: 2380, y: 1640 }, { x: 2420, y: 1280 }],
    qin_core1: [{ x: 1440, y: 1200 }],
    // Zhao Kuo's aggressive frontal breakout
    zhao_main: [{ x: 1680, y: 1200 }, { x: 1420, y: 1200 }],
  },
  land_hulao_621: {
    // Li Shimin's Xuanjia heavy cavalry double flank sweep while Modao holds center
    tg_modao1: [{ x: 1520, y: 1140 }],
    tg_xuanjia1: [{ x: 1680, y: 660 }, { x: 2180, y: 840 }, { x: 2280, y: 1160 }],
    tg_xuanjia2: [{ x: 1680, y: 1740 }, { x: 2180, y: 1560 }, { x: 2280, y: 1240 }],
    xia_main: [{ x: 1860, y: 1200 }],
  },
  land_agincourt_1415: {
    // English longbow wings advance slightly to narrow the kill-zone funnel
    en_bow1: [{ x: 1440, y: 940 }],
    en_bow3: [{ x: 1440, y: 1500 }],
    // French chivalry charges straight down the muddy corridor
    fr_albret: [{ x: 1680, y: 1200 }, { x: 1320, y: 1200 }],
    fr_dism1: [{ x: 1880, y: 1120 }, { x: 1420, y: 1160 }],
  },
  land_nagashino_1575: {
    // Takeda Red Cavalry three-pronged charge across the Rengo River
    tk_main: [{ x: 1780, y: 1200 }, { x: 1480, y: 1200 }],
    tk_yamagata: [{ x: 1720, y: 1480 }, { x: 1460, y: 1440 }],
    tk_baba: [{ x: 1720, y: 900 }, { x: 1460, y: 940 }],
  },
  land_ningyuan_1626: {
    // Zu Dashou's Guanning Iron Cavalry sorties from the south gate to strike Manchu flank
    mg_guanning1: [{ x: 1680, y: 1780 }, { x: 2160, y: 1640 }, { x: 2280, y: 1320 }],
    // Nurhaci's Eight Banners assault Ningyuan walls from three directions
    jq_khan: [{ x: 1720, y: 1200 }, { x: 1380, y: 1200 }],
    jq_w1: [{ x: 1720, y: 900 }, { x: 1360, y: 960 }],
    jq_w2: [{ x: 1720, y: 1520 }, { x: 1360, y: 1440 }],
  },
  land_austerlitz_1805: {
    // Soult & Murat storm the Pratzen Heights in the center; Davout anchors the south
    fr_soult: [{ x: 1680, y: 1180 }, { x: 1820, y: 1200 }],
    fr_cuir1: [{ x: 1640, y: 960 }, { x: 1960, y: 1080 }],
    fr_davout: [{ x: 1480, y: 1580 }],
    // Allied south column presses Davout while center descends
    al_buxhoeveden: [{ x: 1720, y: 1600 }, { x: 1520, y: 1600 }],
    al_kollowrat: [{ x: 1760, y: 1180 }],
  },
  land_toba_fushimi_1868: {
    // Shinsengumi & Aizu vanguard charge down the Toba-Fushimi road
    bk_shinsen: [{ x: 1680, y: 1200 }, { x: 1360, y: 1200 }],
    bk_denshu1: [{ x: 1920, y: 1120 }, { x: 1540, y: 1160 }],
    // Tosa Jinshotai flanks south to enfilade the Shogunate column
    nv_tosa: [{ x: 1520, y: 1580 }, { x: 1780, y: 1440 }],
  },
  land_sedan_1870: {
    // Moltke's Prussian concentric encirclement of the Sedan basin
    pr_uhlan: [{ x: 1780, y: 580 }, { x: 2360, y: 760 }, { x: 2440, y: 1080 }],
    pr_inf2: [{ x: 1680, y: 880 }, { x: 1960, y: 960 }],
    pr_inf3: [{ x: 1680, y: 1520 }, { x: 1960, y: 1440 }],
    fr70_cav1: [{ x: 1820, y: 840 }, { x: 1580, y: 920 }],
  },
  land_rorkes_drift_1879: {
    // Classic Zulu "Horns of the Buffalo": Chest pins front, North & South Horns wrap behind camp
    zu_chest1: [{ x: 1640, y: 1160 }, { x: 1340, y: 1180 }],
    zu_horn_n1: [{ x: 1560, y: 660 }, { x: 1080, y: 740 }, { x: 1060, y: 1020 }],
    zu_horn_s1: [{ x: 1560, y: 1740 }, { x: 1080, y: 1660 }, { x: 1060, y: 1380 }],
  },
  land_cambrai_1917: {
    // British Mark IV tanks spearhead three breach lanes across the Hindenburg Line
    uk17_tk1: [{ x: 1720, y: 1200 }, { x: 2060, y: 1200 }],
    uk17_tk2: [{ x: 1700, y: 880 }, { x: 2060, y: 900 }],
    uk17_tk3: [{ x: 1700, y: 1520 }, { x: 2060, y: 1500 }],
    uk17_inf1: [{ x: 1560, y: 1040 }, { x: 1920, y: 1060 }],
  },

  // ── Space Battles (45,000 × 45,000 m) ──
  space_ganymede_siege: {
    sp_b1: [{ x: 25600, y: 20000 }],
    sp_b2: [{ x: 27400, y: 15200 }, { x: 32600, y: 16400 }],
    sp_b3: [{ x: 27400, y: 24800 }, { x: 32600, y: 23600 }],
    sp_r1: [{ x: 34400, y: 20000 }],
  },
  space_kuiper_convoy: {
    kp_b1: [{ x: 25500, y: 20000 }],
    kp_r1: [{ x: 32800, y: 20000 }],
    kp_r2: [{ x: 31800, y: 16200 }, { x: 27800, y: 17800 }],
  },
};

function applyHistoricalPresetRoutes(scenarios: ScenarioConfig[]): void {
  for (const sc of scenarios) {
    const map = HISTORICAL_PRESET_ROUTES[sc.id];
    if (!map) continue;
    for (const u of sc.units) {
      if (map[u.id] && (!u.initialWaypoints || u.initialWaypoints.length === 0)) {
        u.initialWaypoints = map[u.id].map((pt) => ({ x: pt.x, y: pt.y }));
      }
    }
  }
}

/**
 * Enriches the 3 built-in domain packs (naval / land / space) with historical era templates,
 * canon historical commanders (with active tactical skills), and full historical OOB battles.
 * Existing scenarios at index 0..N-1 remain untouched for 100% test compatibility.
 */
export function enrichBuiltInPack(domain: 'naval' | 'land' | 'space', rawPack: DataPack): DataPack {
  const pack: DataPack = JSON.parse(JSON.stringify(rawPack)) as DataPack;

  if (domain === 'naval') {
    for (const eraId of [
      'naval_1850_1870',
      'naval_1870_1890',
      'naval_1890_1910',
      'naval_1900_1910',
      'naval_1910_1930',
      'naval_1930_1940',
    ]) {
      importEraIntoPack(pack, eraId);
    }
    pack.commanders = { ...(pack.commanders ?? {}), ...NAVAL_HISTORICAL_COMMANDERS };
    pack.scenarios = [...pack.scenarios, ...NAVAL_HISTORICAL_SCENARIOS];
    pack.rules.timePaceScale = pack.rules.timePaceScale ?? 0.75;
    pack.rules.speedPresets = pack.rules.speedPresets ?? [1, 3, 6, 12];
    applyBuiltInArtBackground(pack, 'bg_ocean_tsushima', 'default');
    applyBuiltInArtBackground(pack, 'bg_ocean_sunset', 'naval_lissa_1866');
    applyBuiltInArtBackground(pack, 'bg_ocean_sunset', 'naval_yalu_1894');
    applyBuiltInArtBackground(pack, 'bg_ocean_sunset', 'naval_denmark_strait_1941');
    pack.presentation = { ...(pack.presentation ?? {}), bgmProfile: 'naval_march' };
  } else if (domain === 'land') {
    for (const eraId of [
      'land_hundred_years',
      'land_franco_prussian',
      'land_anglo_zulu',
      'land_ww1',
      'land_spring_autumn',
      'land_early_tang',
      'land_late_ming',
      'land_napoleonic',
      'land_sengoku',
      'land_bakumatsu',
    ]) {
      importEraIntoPack(pack, eraId);
    }
    pack.commanders = { ...(pack.commanders ?? {}), ...LAND_HISTORICAL_COMMANDERS };
    pack.scenarios = [...pack.scenarios, ...LAND_HISTORICAL_SCENARIOS];
    pack.rules.timePaceScale = pack.rules.timePaceScale ?? 0.36;
    pack.rules.speedPresets = pack.rules.speedPresets ?? [0.5, 1, 2, 5];
    applyBuiltInArtBackground(pack, 'bg_parchment_europe', 'default');
    applyBuiltInArtBackground(pack, 'bg_parchment_east', 'land_changping_bc260');
    applyBuiltInArtBackground(pack, 'bg_parchment_east', 'land_hulao_621');
    applyBuiltInArtBackground(pack, 'bg_parchment_east', 'land_ningyuan_1626');
    applyBuiltInArtBackground(pack, 'bg_parchment_east', 'land_nagashino_1575');
    applyBuiltInArtBackground(pack, 'bg_parchment_east', 'land_toba_fushimi_1868');
    applyBuiltInArtBackground(pack, 'bg_savanna_zulu', 'land_rorkes_drift_1879');
    pack.presentation = {
      ...(pack.presentation ?? {}),
      bgmProfile: 'napoleonic_fife',
      scenarioBgmProfiles: {
        ...(pack.presentation?.scenarioBgmProfiles ?? {}),
        land_changping_bc260: 'eastern_war',
        land_hulao_621: 'eastern_war',
        land_ningyuan_1626: 'eastern_war',
        land_nagashino_1575: 'eastern_war',
        land_toba_fushimi_1868: 'eastern_war',
        land_agincourt_1415: 'napoleonic_fife',
        land_austerlitz_1805: 'napoleonic_fife',
        land_sedan_1870: 'napoleonic_fife',
        land_rorkes_drift_1879: 'napoleonic_fife',
        land_cambrai_1917: 'naval_march',
      },
    };
  } else if (domain === 'space') {
    importEraIntoPack(pack, 'space_expanded');
    pack.commanders = { ...(pack.commanders ?? {}), ...SPACE_HISTORICAL_COMMANDERS };
    pack.scenarios = [...pack.scenarios, ...SPACE_EXTRA_SCENARIOS];
    pack.rules.timePaceScale = pack.rules.timePaceScale ?? 0.65;
    pack.rules.speedPresets = pack.rules.speedPresets ?? [1, 2, 5, 10];
    applyBuiltInArtBackground(pack, 'bg_deep_orbit');
    pack.presentation = { ...(pack.presentation ?? {}), bgmProfile: 'scifi_ambient' };
  }

  applyHistoricalPresetRoutes(pack.scenarios);
  return pack;
}
