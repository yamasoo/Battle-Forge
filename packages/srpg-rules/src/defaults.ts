import { DEFAULT_TACTICS, DEFAULT_TERRAINS, type TacticSpec } from '@battle-forge/rtk-rules';
import type { Difficulty, DifficultySpec, ItemSpec, SpiritSpec, SrpgClassSpec, SrpgLineSpec, SrpgRules, TreasureSpec } from './types.ts';

export const DIFFICULTIES: Record<Difficulty, DifficultySpec> = {
  easy: { name: '簡單', enemyLevel: -2, enemyStats: -4, enemyTroops: 0.85 },
  normal: { name: '普通', enemyLevel: 0, enemyStats: 0, enemyTroops: 1 },
  hard: { name: '困難', enemyLevel: 2, enemyStats: 4, enemyTroops: 1.15 },
};

export const DEFAULT_SRPG_RULES: SrpgRules = {
  levelCap: 50,
  expPerLevel: 100,
  lords: ['liu_bei'],
  // Troop count does not scale damage in 戰棋線; k is tuned so a fresh unit falls in about 5–7 hits.
  field: { k: 2, counterRatio: 0.6, critMultiplier: 1.5, zoc: true, moraleFloor: 15, startMorale: 70 },
  exp: { attack: 14, tactic: 16, support: 14, kill: 40, commanderKill: 40, counter: 6 },
  sellRate: 0.5,
};

/** Parameters used when a module is switched on without its own numbers. */
export const DEFAULT_MODULES: Required<import('./types.ts').SrpgModules> = {
  bonds: { on: false, lead: 5, war: 5, maxAllies: 2 },
  assist: { on: false, ratio: 0.3, exp: 6 },
  strategist: { on: false },
  favoredTerrain: { on: false, damageMul: 1.25 },
  spirit: { on: false, uses: 2 },
  will: { on: false, start: 100, max: 150, specialAt: 130, specialMul: 1.5, specialCost: 30 },
  ct: { on: false, ticksPerTurn: 10 },
  chant: { on: false, powerMul: 1.5 },
  command: { on: false, range: 2, lead: 5, war: 5 },
};

export const SPIRITS: Record<string, SpiritSpec> = {
  sure_hit: { id: 'sure_hit', name: '必中', kind: 'sureHit', text: '下一次攻擊必定命中' },
  dodge: { id: 'dodge', name: '必閃', kind: 'dodge', text: '到下回合前，敵人的攻擊必定落空' },
  valor: { id: 'valor', name: '熱血', kind: 'valor', text: '下一次攻擊傷害 ×2' },
  guard: { id: 'guard', name: '鐵壁', kind: 'guard', text: '到下回合前，受到的傷害 ×1/4' },
  focus: { id: 'focus', name: '氣合', kind: 'focus', text: '氣力 +15（沒有氣力時士氣 +15）' },
};

/** 精神指令 by class line, for officers the pack does not list. */
export const DEFAULT_LINE_SPIRITS: Record<string, string[]> = {
  cavalry: ['valor', 'sure_hit'],
  foot: ['guard', 'focus'],
  archer: ['sure_hit', 'focus'],
  strategist: ['dodge', 'focus'],
  lord: ['guard', 'focus'],
  bandit: ['valor'],
};

export const MODULE_INFO: Record<keyof typeof DEFAULT_MODULES, { name: string; from: string; text: string }> = {
  bonds: { name: '羈絆', from: '聖火降魔錄的支援', text: '有羈絆的武將相鄰時，統率與武力上升（最多算兩名）。' },
  assist: { name: '援護攻擊', from: '超級機器人大戰／聖火降魔錄', text: '攻擊後，與目標相鄰、打得到的一名友軍追加一擊（不會被反擊）。' },
  strategist: { name: '軍師制度', from: '吞食天地', text: '出擊前指定一名軍師；軍師在場時，全軍都能用軍師會的計策（施放者用自己的智力與策略點）。' },
  favoredTerrain: { name: '得意地形', from: '吞食天地改版', text: '武將站在得意地形上攻擊時傷害提高。' },
  spirit: { name: '精神指令', from: '超級機器人大戰', text: '每名武將有自己的精神指令（必中、必閃、熱血、鐵壁、氣合），每章可用幾次，使用時不算行動。' },
  will: { name: '氣力', from: '超級機器人大戰', text: '氣力從 100 起，攻擊、被攻擊、擊倒敵人都會上升，越高傷害越高；達到門檻可以放必殺（消耗氣力）。' },
  ct: { name: 'CT 行動順序', from: '最終幻想戰略版', text: '不分敵我回合，依速度一隊一隊行動；只移動或只行動、什麼都不做，下次會更早輪到。' },
  chant: { name: '詠唱計策', from: '最終幻想戰略版', text: '攻擊類計策要詠唱，下一回合開始才在那一格發動，威力提高；目標走開就打空，也可能打到自己人。' },
  command: { name: '指揮範圍', from: '夢幻模擬戰', text: '主角（敵方是目標敵將）周圍幾格內的友軍統率、武力上升。' },
};

export const SRPG_TERRAINS = DEFAULT_TERRAINS;

export const SRPG_TACTICS: Record<string, TacticSpec> = {
  ...DEFAULT_TACTICS,
  heal: { id: 'heal', name: '回復', kind: 'heal', cost: 8, range: 2, successBase: 90, power: 160, friendly: true },
};

export const DEFAULT_LINES: Record<string, SrpgLineSpec> = {
  cavalry: { id: 'cavalry', name: '騎兵系', growth: { lead: 0.6, war: 0.8, int: 0.2 }, counters: { foot: 1.25, bandit: 1.25, archer: 0.8 } },
  foot: { id: 'foot', name: '步兵系', growth: { lead: 0.8, war: 0.6, int: 0.3 }, counters: { archer: 1.25, cavalry: 0.8 } },
  archer: { id: 'archer', name: '弓兵系', growth: { lead: 0.5, war: 0.6, int: 0.4 }, counters: { cavalry: 1.25, foot: 0.8 } },
  strategist: { id: 'strategist', name: '策士系', growth: { lead: 0.3, war: 0.2, int: 0.9 } },
  lord: { id: 'lord', name: '群雄系', growth: { lead: 0.7, war: 0.6, int: 0.5, cha: 0.5 } },
  bandit: { id: 'bandit', name: '賊兵系', growth: { lead: 0.5, war: 0.7 }, counters: { strategist: 1.25 } },
};

const cls = (c: SrpgClassSpec) => [c.id, c] as const;

export const DEFAULT_CLASSES: Record<string, SrpgClassSpec> = Object.fromEntries([
  cls({ id: 'light_cav', name: '輕騎兵', line: 'cavalry', tier: 1, upgradesTo: 'heavy_cav', upgradeLevel: 15, move: 5, moveType: 'cavalry', minRange: 1, maxRange: 1, attack: 12, defense: 6, siege: 0.5, troopsBase: 560, troopsPerLevel: 18 }),
  cls({ id: 'heavy_cav', name: '重騎兵', line: 'cavalry', tier: 2, upgradesTo: 'tiger_cav', upgradeLevel: 30, move: 5, moveType: 'cavalry', minRange: 1, maxRange: 1, attack: 16, defense: 9, siege: 0.5, troopsBase: 700, troopsPerLevel: 20, learn: [{ tactic: 'rally', level: 15 }] }),
  cls({ id: 'tiger_cav', name: '虎豹騎', line: 'cavalry', tier: 3, move: 6, moveType: 'cavalry', minRange: 1, maxRange: 1, attack: 20, defense: 12, siege: 0.6, troopsBase: 850, troopsPerLevel: 22 }),

  cls({ id: 'militia', name: '輕步兵', line: 'foot', tier: 1, upgradesTo: 'heavy_foot', upgradeLevel: 15, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 8, defense: 10, siege: 1, troopsBase: 600, troopsPerLevel: 20, learn: [{ tactic: 'rockfall', level: 6 }] }),
  cls({ id: 'heavy_foot', name: '重步兵', line: 'foot', tier: 2, upgradesTo: 'guard_foot', upgradeLevel: 30, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 11, defense: 14, siege: 1.2, troopsBase: 760, troopsPerLevel: 22 }),
  cls({ id: 'guard_foot', name: '近衛兵', line: 'foot', tier: 3, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 14, defense: 18, siege: 1.4, troopsBase: 920, troopsPerLevel: 24 }),

  cls({ id: 'bowman', name: '弓兵', line: 'archer', tier: 1, upgradesTo: 'crossbow', upgradeLevel: 15, move: 4, moveType: 'archer', minRange: 2, maxRange: 2, attack: 9, defense: 5, siege: 0.3, troopsBase: 500, troopsPerLevel: 16, learn: [{ tactic: 'fire', level: 8 }] }),
  cls({ id: 'crossbow', name: '弩兵', line: 'archer', tier: 2, upgradesTo: 'repeater', upgradeLevel: 30, move: 4, moveType: 'archer', minRange: 2, maxRange: 2, attack: 12, defense: 7, siege: 0.3, troopsBase: 640, troopsPerLevel: 18 }),
  cls({ id: 'repeater', name: '連弩兵', line: 'archer', tier: 3, move: 4, moveType: 'archer', minRange: 2, maxRange: 3, attack: 15, defense: 9, siege: 0.4, troopsBase: 780, troopsPerLevel: 20 }),

  cls({ id: 'advisor', name: '策士', line: 'strategist', tier: 1, upgradesTo: 'tactician', upgradeLevel: 15, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 4, defense: 4, siege: 0.2, troopsBase: 450, troopsPerLevel: 14, learn: [{ tactic: 'fire', level: 1 }, { tactic: 'heal', level: 3 }, { tactic: 'confuse', level: 6 }] }),
  cls({ id: 'tactician', name: '軍師', line: 'strategist', tier: 2, upgradesTo: 'grand_tactician', upgradeLevel: 30, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 6, defense: 6, siege: 0.2, troopsBase: 560, troopsPerLevel: 16, learn: [{ tactic: 'rally', level: 15 }] }),
  cls({ id: 'grand_tactician', name: '大軍師', line: 'strategist', tier: 3, move: 5, moveType: 'foot', minRange: 1, maxRange: 1, attack: 8, defense: 8, siege: 0.2, troopsBase: 680, troopsPerLevel: 18 }),

  cls({ id: 'hero', name: '群雄', line: 'lord', tier: 1, upgradesTo: 'champion', upgradeLevel: 15, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 10, defense: 9, siege: 1, troopsBase: 640, troopsPerLevel: 20, learn: [{ tactic: 'heal', level: 4 }, { tactic: 'rally', level: 8 }] }),
  cls({ id: 'champion', name: '英雄', line: 'lord', tier: 2, upgradesTo: 'warlord', upgradeLevel: 30, move: 5, moveType: 'cavalry', minRange: 1, maxRange: 1, attack: 13, defense: 12, siege: 1, troopsBase: 780, troopsPerLevel: 22 }),
  cls({ id: 'warlord', name: '梟雄', line: 'lord', tier: 3, move: 5, moveType: 'cavalry', minRange: 1, maxRange: 1, attack: 16, defense: 15, siege: 1.2, troopsBase: 920, troopsPerLevel: 24 }),

  cls({ id: 'bandit', name: '賊兵', line: 'bandit', tier: 1, upgradesTo: 'bandit_leader', upgradeLevel: 15, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 9, defense: 6, siege: 1, troopsBase: 420, troopsPerLevel: 15 }),
  cls({ id: 'bandit_leader', name: '賊將', line: 'bandit', tier: 2, move: 4, moveType: 'foot', minRange: 1, maxRange: 1, attack: 12, defense: 9, siege: 1, troopsBase: 560, troopsPerLevel: 18 }),
]);

export const DEFAULT_TREASURES: Record<string, TreasureSpec> = Object.fromEntries(
  (
    [
      { id: 'bronze_sword', name: '青銅劍', slot: 'weapon', stats: { war: 3 }, price: 300, description: '武力 +3' },
      { id: 'iron_spear', name: '鐵槍', slot: 'weapon', stats: { war: 5 }, price: 600, description: '武力 +5' },
      { id: 'twin_swords', name: '雙股劍', slot: 'weapon', stats: { war: 6, cha: 4 }, description: '武力 +6、魅力 +4' },
      { id: 'green_dragon', name: '青龍偃月刀', slot: 'weapon', stats: { war: 8 }, description: '武力 +8' },
      { id: 'serpent_spear', name: '丈八蛇矛', slot: 'weapon', stats: { war: 8 }, description: '武力 +8' },
      { id: 'good_horse', name: '良馬', slot: 'horse', move: 1, price: 800, description: '移動 +1' },
      { id: 'war_horse', name: '戰馬', slot: 'horse', move: 1, stats: { lead: 3 }, troops: 40, description: '移動 +1、統率 +3、兵力 +40' },
      { id: 'leather_armor', name: '皮甲', slot: 'horse', troops: 60, price: 400, description: '兵力上限 +60（裝在坐騎格）' },
      { id: 'war_manual', name: '兵法書', slot: 'book', stats: { int: 4 }, tactics: ['rally'], price: 500, description: '智力 +4、可用激勵' },
      { id: 'sunzi', name: '孫子兵法', slot: 'book', stats: { int: 8, lead: 4 }, tactics: ['confuse'], description: '智力 +8、統率 +4、可用混亂' },
      { id: 'red_hare', name: '赤兔馬', slot: 'horse', move: 2, stats: { war: 3 }, description: '移動 +2、武力 +3' },
      { id: 'halberd', name: '方天畫戟', slot: 'weapon', stats: { war: 10 }, description: '武力 +10' },
      { id: 'taiping', name: '太平要術', slot: 'book', stats: { int: 10 }, tactics: ['fire', 'heal'], description: '智力 +10、可用火計與回復' },
    ] satisfies TreasureSpec[]
  ).map((t) => [t.id, t]),
);

/** 道具: shared by default by every pack that does not list its own. */
export const DEFAULT_ITEMS: Record<string, ItemSpec> = {
  salve: { id: 'salve', name: '傷藥', price: 60, effect: 'heal', amount: 0.3, text: '兵力回復最大值的 30%' },
  great_salve: { id: 'great_salve', name: '大傷藥', price: 150, effect: 'heal', amount: 0.6, text: '兵力回復最大值的 60%' },
  beans: { id: 'beans', name: '豆', price: 80, effect: 'sp', amount: 8, text: '策略點 +8' },
  wine: { id: 'wine', name: '酒', price: 70, effect: 'morale', amount: 20, text: '士氣 +20' },
  calm: { id: 'calm', name: '清心丸', price: 50, effect: 'cure', amount: 0, text: '解除混亂' },
};
export const DEFAULT_START_ITEMS: Record<string, number> = { salve: 3 };
