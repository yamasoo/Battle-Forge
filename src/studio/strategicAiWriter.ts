import type { DataPack, DomainId, TerrainKind, TerrainPatch } from '../types';
import { DEFAULT_THRESHOLD_GROWTH_TABLE } from '../strategy/economy';
import {
  validateStrategicCampaignPack,
  type RegionTacticalMapSpec,
  type StrategicCampaignPack,
  type TacticalMode,
} from '../strategy/pack';

export type StrategicPresetGenre = 'logh_dual' | 'three_kingdoms';

export type StrategicGenModule = 'full' | 'commanders' | 'scenarios' | 'doctrines';

export interface StrategicAiRequest {
  title: string;
  brief: string;
  genre: StrategicPresetGenre;
  domain: DomainId;
  tacticalMode: TacticalMode;
  module: StrategicGenModule;
  regionCount: number;
  commanderCount: number;
  knowledgeContext?: string;
}

export interface StrategicPackDiff {
  factionsAfter: number;
  regionsAfter: number;
  sitesAfter: number;
  commandersDelta: number;
  commandersAfter: number;
  scenariosDelta: number;
  scenariosAfter: number;
  doctrinesAfter: number;
}

export interface StrategicAiDraftResult {
  ok: boolean;
  candidate: StrategicCampaignPack | null;
  rounds: number;
  errors: string[];
  diff: StrategicPackDiff | null;
  mode: 'llm' | 'offline';
}

export const STRATEGIC_AI_MAX_REPAIR_ROUNDS = 3;

export const COMMANDER_STAT_TEMPLATES: Record<
  'logh10' | 'three_kingdoms5' | 'minimal3',
  { label: string; keys: readonly string[]; defaults: Record<string, number> }
> = {
  logh10: {
    label: '銀英 10 圍（統率/移動/回轉/營運/光線/飛彈/戰機/防禦/占領/運用）',
    keys: [
      'leadership',
      'movement',
      'turning',
      'administration',
      'beam',
      'missile',
      'fighter',
      'defense',
      'occupation',
      'operation',
    ],
    defaults: {
      leadership: 110,
      movement: 105,
      turning: 105,
      administration: 100,
      beam: 108,
      missile: 104,
      fighter: 100,
      defense: 106,
      occupation: 102,
      operation: 108,
    },
  },
  three_kingdoms5: {
    label: '三國 5 圍（統率/武力/智力/政治/魅力）',
    keys: ['leadership', 'war', 'int', 'pol', 'chr'],
    defaults: { leadership: 82, war: 78, int: 80, pol: 76, chr: 80 },
  },
  minimal3: {
    label: '精簡 3 圍（統率/攻擊/防禦）',
    keys: ['leadership', 'attack', 'defense'],
    defaults: { leadership: 85, attack: 80, defense: 80 },
  },
};

export function computeStrategicPackDiff(
  before: StrategicCampaignPack | undefined,
  after: StrategicCampaignPack,
): StrategicPackDiff {
  const prevCmd = before?.commanders.length ?? 0;
  const prevScen = before?.scenarios.length ?? 0;
  return {
    factionsAfter: after.factions.length,
    regionsAfter: after.regions.length,
    sitesAfter: after.sites.length,
    commandersDelta: after.commanders.length - prevCmd,
    commandersAfter: after.commanders.length,
    scenariosDelta: after.scenarios.length - prevScen,
    scenariosAfter: after.scenarios.length,
    doctrinesAfter: after.doctrines.length,
  };
}

/**
 * Procedurally convert semantic terrain tags (produced by LLM or user) into
 * both a compact grid RLE (128x102) and Battle-Forge realtime `TerrainPatch[]`,
 * so LLMs never have to emit 13,056 raw tile integers.
 */
export function generateRegionTacticalMapFromTags(
  regionId: number,
  tags: readonly string[],
  domain: DomainId,
): RegionTacticalMapSpec {
  const cols = 128;
  const rows = 102;
  const normalized = tags.map((t) => t.toLowerCase());
  const patches: TerrainPatch[] = [];

  const pickKind = (tag: string): TerrainKind => {
    if (tag.includes('nebula') || tag.includes('星雲')) return 'nebula';
    if (tag.includes('asteroid') || tag.includes('隕石') || tag.includes('corridor') || tag.includes('迴廊')) {
      return domain === 'land' ? 'hill' : domain === 'naval' ? 'reef' : 'asteroid';
    }
    if (tag.includes('river') || tag.includes('江') || tag.includes('河')) return 'river';
    if (tag.includes('forest') || tag.includes('林')) return 'forest';
    if (tag.includes('shoal') || tag.includes('淺灘')) return 'shoal';
    if (tag.includes('hill') || tag.includes('山') || tag.includes('關')) return 'hill';
    return domain === 'land' ? 'hill' : domain === 'naval' ? 'shoal' : 'nebula';
  };

  const effectiveTags = normalized.length > 0 ? normalized : [domain === 'land' ? 'hill' : 'nebula'];
  effectiveTags.slice(0, 4).forEach((tag, idx) => {
    const kind = pickKind(tag);
    const x = 1000 + ((regionId * 370 + idx * 720) % 2000);
    const y = 700 + ((regionId * 290 + idx * 540) % 1200);
    patches.push({
      id: `r${regionId}_tp_${idx}`,
      kind,
      x,
      y,
      rx: tag.includes('corridor') || tag.includes('river') ? 520 : 320,
      ry: tag.includes('corridor') || tag.includes('river') ? 180 : 240,
      angle: (idx * 25) % 90,
    });
  });

  // Compact RLE for 128x102 grid: border bands if corridor, otherwise open space (tile 0)
  const totalCells = cols * rows;
  const isCorridor = normalized.some((t) => t.includes('corridor') || t.includes('迴廊') || t.includes('關'));
  const rle: number[] = isCorridor
    ? [2, cols * 18, 0, cols * (rows - 36), 2, cols * 18]
    : [0, totalCells];

  return {
    regionId,
    cols,
    rows,
    rle,
    rallyPoints: [
      [280, 1020],
      [1760, 1020],
    ],
    terrainTags: [...tags],
    terrainPatches: patches,
  };
}

/** Create a ready-to-edit offline StrategicCampaignPack (LOGH dual-faction or Three Kingdoms 3-faction). */
export function createStarterStrategicPack(opts: {
  title?: string;
  genre: StrategicPresetGenre;
  domain?: DomainId;
  tacticalMode?: TacticalMode;
}): StrategicCampaignPack {
  if (opts.genre === 'three_kingdoms') {
    const domain = opts.domain ?? 'land';
    const tacticalMode = opts.tacticalMode ?? 'realtime';
    const nodes = [
      { id: 0, name: '許昌', owner: 0, x: 340, y: 120 },
      { id: 1, name: '洛陽', owner: 0, x: 200, y: 140 },
      { id: 2, name: '襄陽', owner: 0, x: 250, y: 240 },
      { id: 3, name: '江陵', owner: 3, x: 240, y: 340 },
      { id: 4, name: '江夏', owner: 1, x: 370, y: 310 },
      { id: 5, name: '柴桑', owner: 2, x: 490, y: 330 },
      { id: 6, name: '建業', owner: 2, x: 600, y: 270 },
      { id: 7, name: '成都', owner: 1, x: 90, y: 350 },
    ];
    const adjacency = [
      [1, 2],
      [0, 2],
      [0, 1, 3, 4],
      [2, 4, 7],
      [2, 3, 5],
      [4, 6],
      [5],
      [3],
    ];
    return {
      schemaVersion: 1,
      id: 'tk_chibi_starter',
      title: opts.title?.trim() || '三國志・赤壁風雲（3 勢力範本）',
      domain,
      tacticalMode,
      factions: [
        { id: 0, name: '曹魏', shortName: '魏', color: '#4f8df7', capitalRegionId: 0, paletteId: 'empire', playable: true },
        { id: 1, name: '蜀漢', shortName: '蜀', color: '#42b883', capitalRegionId: 7, playable: true },
        { id: 2, name: '孫吳', shortName: '吳', color: '#ef5350', capitalRegionId: 6, paletteId: 'alliance', playable: true },
      ],
      neutralOwnerId: 3,
      graph: { nodes, adjacency },
      regions: nodes.map((n, i) => ({
        index: i,
        name: n.name,
        owner: n.owner,
        economy: i === 0 || i === 6 ? 52000 : 28000,
        growthPerMille: 47,
        taxPerMille: 32,
        unrest: 15,
        defence: i === 2 || i === 3 ? 16000 : 11000,
        morale: 85,
      })),
      sites: [
        { id: 0, regionId: 0, name: '許昌城', owner: 0, isFortress: false, defence: 9000, maxDefence: 9000, economy: 52000, growthRate: 3, recoveryRate: 4, x: 1000, y: 900 },
        { id: 1, regionId: 2, name: '樊城關', owner: 0, isFortress: true, defence: 12000, maxDefence: 12000, economy: 18000, growthRate: 2, recoveryRate: 5, x: 960, y: 1020 },
        { id: 2, regionId: 5, name: '赤壁水寨', owner: 2, isFortress: true, defence: 11000, maxDefence: 11000, economy: 20000, growthRate: 3, recoveryRate: 5, x: 1060, y: 1020 },
      ],
      commanders: [
        { id: 1, faction: 0, name: '曹操', flagshipOrTitle: '丞相', alive: true, regionId: 0, stats: { leadership: 96, war: 72, int: 91, pol: 94, chr: 96 } },
        { id: 2, faction: 0, name: '張遼', flagshipOrTitle: '前將軍', alive: true, regionId: 2, stats: { leadership: 93, war: 92, int: 78, pol: 58, chr: 78 } },
        { id: 3, faction: 1, name: '劉備', flagshipOrTitle: '左將軍', alive: true, regionId: 4, stats: { leadership: 75, war: 73, int: 74, pol: 78, chr: 99 } },
        { id: 4, faction: 1, name: '諸葛亮', flagshipOrTitle: '軍師中郎將', alive: true, regionId: 4, stats: { leadership: 92, war: 38, int: 100, pol: 95, chr: 92 } },
        { id: 5, faction: 2, name: '周瑜', flagshipOrTitle: '大都督', alive: true, regionId: 5, stats: { leadership: 97, war: 71, int: 96, pol: 86, chr: 93 } },
        { id: 6, faction: 2, name: '甘寧', flagshipOrTitle: '折衝將軍', alive: true, regionId: 5, stats: { leadership: 86, war: 94, int: 76, pol: 32, chr: 68 } },
      ],
      scenarios: [
        {
          id: 'chibi_208',
          name: '建安十三年・赤壁前夕',
          summary: '曹操南下荊州，孫劉聯軍於長江沿線佈防迎擊。',
          year: 208,
          month: 10,
          turn: 1,
          treasury: [85000, 32000, 60000],
          fleets: [
            { id: 'wei_main', name: '曹操南征中軍', faction: 0, admiralId: 1, adjutantId: 2, regionId: 2, destinationRegionId: 3, formationIndex: 0, morale: 94, shipsByKind: [4000, 2000, 1500] },
            { id: 'shu_main', name: '劉備江夏軍', faction: 1, admiralId: 3, adjutantId: 4, regionId: 4, destinationRegionId: 3, formationIndex: 1, morale: 92, shipsByKind: [2500, 1200, 800] },
            { id: 'wu_main', name: '周瑜水軍本隊', faction: 2, admiralId: 5, adjutantId: 6, regionId: 5, destinationRegionId: 4, formationIndex: 2, morale: 96, shipsByKind: [3500, 1800, 1200] },
          ],
        },
      ],
      growthTable: [...DEFAULT_THRESHOLD_GROWTH_TABLE],
      doctrines: [
        { id: 'wei_south', faction: 0, stateCode: 0, description: '曹魏南進路線：江陵→江夏→柴桑', routes: [[3, 4, 5, 6]] },
        { id: 'shu_jing', faction: 1, stateCode: 0, description: '蜀漢爭荊州路線：江陵→襄陽', routes: [[3, 2, 1]] },
        { id: 'wu_river', faction: 2, stateCode: 0, description: '孫吳控長江路線：江夏→江陵→襄陽', routes: [[4, 3, 2]] },
      ],
      tacticalMaps: nodes.map((n) =>
        generateRegionTacticalMapFromTags(n.id, n.id === 5 ? ['river', 'hill'] : ['hill', 'forest'], domain),
      ),
    };
  }

  // Default: LOGH-style dual-faction corridor grand strategy
  const domain = opts.domain ?? 'space';
  const tacticalMode = opts.tacticalMode ?? 'turn_based_fleet';
  const nodes = [
    { id: 0, name: '瓦爾哈拉星域', owner: 0, x: 100, y: 200 },
    { id: 1, name: '奧丁防衛圈', owner: 0, x: 220, y: 150 },
    { id: 2, name: '伊謝爾倫迴廊', owner: 0, x: 360, y: 170 },
    { id: 3, name: '費沙迴廊', owner: 2, x: 360, y: 310 },
    { id: 4, name: '亞姆力札星域', owner: 1, x: 500, y: 180 },
    { id: 5, name: '巴拉特星域', owner: 1, x: 630, y: 220 },
  ];
  const adjacency = [
    [1, 3],
    [0, 2],
    [1, 4],
    [0, 4, 5],
    [2, 3, 5],
    [3, 4],
  ];
  return {
    schemaVersion: 1,
    id: 'logh_corridor_starter',
    title: opts.title?.trim() || '星海雙迴廊戰略範本（雙勢力）',
    domain,
    tacticalMode,
    factions: [
      { id: 0, name: '銀河帝國', shortName: '帝國', color: '#6ec6ff', capitalRegionId: 0, paletteId: 'empire', playable: true },
      { id: 1, name: '自由行星同盟', shortName: '同盟', color: '#ff8a5b', capitalRegionId: 5, paletteId: 'alliance', playable: true },
    ],
    neutralOwnerId: 2,
    graph: { nodes, adjacency },
    regions: nodes.map((n, i) => ({
      index: i,
      name: n.name,
      owner: n.owner,
      economy: i === 0 || i === 5 ? 72000 : i === 3 ? 60000 : 28000,
      growthPerMille: i === 0 || i === 5 ? 42 : 52,
      taxPerMille: 35,
      unrest: 15,
      defence: i === 2 ? 28000 : 14000,
      morale: 90,
    })),
    sites: [
      { id: 0, regionId: 0, name: '帝都主星', owner: 0, isFortress: false, defence: 9200, maxDefence: 9200, economy: 72000, growthRate: 3, recoveryRate: 5, x: 1024, y: 1020 },
      { id: 1, regionId: 2, name: '迴廊大要塞', owner: 0, isFortress: true, defence: 12800, maxDefence: 12800, economy: 12000, growthRate: 2, recoveryRate: 5, x: 960, y: 1020, resources: { missiles: 20000, fighters: 20000 } },
      { id: 2, regionId: 5, name: '同盟首星', owner: 1, isFortress: false, defence: 9200, maxDefence: 9200, economy: 72000, growthRate: 3, recoveryRate: 5, x: 1024, y: 1020 },
    ],
    commanders: [
      { id: 0, faction: 0, name: '金髮元帥', flagshipOrTitle: '伯倫希爾', alive: true, regionId: 0, stats: { ...COMMANDER_STAT_TEMPLATES.logh10.defaults, leadership: 130, beam: 126, operation: 122 } },
      { id: 1, faction: 0, name: '紅髮副官', flagshipOrTitle: '巴爾巴羅薩', alive: true, regionId: 0, stats: { ...COMMANDER_STAT_TEMPLATES.logh10.defaults, leadership: 122, defense: 124, operation: 120 } },
      { id: 10, faction: 1, name: '魔術師提督', flagshipOrTitle: '休伯利安', alive: true, regionId: 5, stats: { ...COMMANDER_STAT_TEMPLATES.logh10.defaults, leadership: 128, defense: 130, operation: 126 } },
      { id: 11, faction: 1, name: '參謀次長', flagshipOrTitle: '尤里西斯', alive: true, regionId: 5, stats: { ...COMMANDER_STAT_TEMPLATES.logh10.defaults, administration: 124, operation: 118 } },
    ],
    scenarios: [
      {
        id: 'corridor_796',
        name: '宇宙曆 796 年・迴廊對峙',
        summary: '帝國與同盟隔著雙迴廊展開大艦隊對峙。',
        year: 796,
        month: 1,
        turn: 1,
        treasury: [60000, 58000],
        fleets: [
          { id: 'emp_1', name: '帝國遠征主力艦隊', faction: 0, admiralId: 0, adjutantId: 1, regionId: 1, destinationRegionId: 2, formationIndex: 1, morale: 100, shipsByKind: [9000, 3000, 8000, 2000, 6000, 3000, 1000] },
          { id: 'all_13', name: '同盟第 13 艦隊', faction: 1, admiralId: 10, adjutantId: 11, regionId: 4, destinationRegionId: 2, formationIndex: 2, morale: 100, shipsByKind: [9000, 3000, 8000, 2000, 6000, 3000, 1000] },
        ],
      },
    ],
    growthTable: [...DEFAULT_THRESHOLD_GROWTH_TABLE],
    doctrines: [
      { id: 'emp_corridor', faction: 0, stateCode: 0, description: '帝國經迴廊南下', routes: [[2, 4, 5], [3, 4, 5]] },
      { id: 'all_corridor', faction: 1, stateCode: 0, description: '同盟奪取要塞後北進', routes: [[2, 1, 0], [3, 0]] },
    ],
    tacticalMaps: nodes.map((n) =>
      generateRegionTacticalMapFromTags(n.id, n.id === 2 ? ['corridor', 'nebula'] : ['nebula'], domain),
    ),
  };
}

export function buildStrategicAiPrompt(
  current: StrategicCampaignPack | undefined,
  req: StrategicAiRequest,
): string {
  const statHint =
    req.genre === 'three_kingdoms'
      ? 'stats 使用 {"leadership":0-100,"war":0-100,"int":0-100,"pol":0-100,"chr":0-100}'
      : 'stats 使用 {"leadership":80-130,"movement":80-130,"turning":80-130,"administration":80-130,"beam":80-130,"missile":80-130,"fighter":80-130,"defense":80-130,"occupation":80-130,"operation":80-130}';

  const existingSummary = current
    ? `目前已有：${current.factions.length} 勢力（${current.factions.map((f) => `${f.id}:${f.name}`).join('、')}）、${current.regions.length} 領地（${current.regions.map((r) => `${r.index}:${r.name}`).join('、')}）、${current.commanders.length} 將領。`
    : '目前尚未建立大戰略資料包，請從頭生成完整結構。';

  const moduleInstruction =
    req.module === 'commanders'
      ? `請只輸出 {"commanders": [...]}，新增約 ${req.commanderCount} 位符合知識庫的將領，id 不可與現有重複，faction 必須是既有勢力 id，regionId 必須是既有領地 index。`
      : req.module === 'scenarios'
        ? '請只輸出 {"scenarios": [...]}，生成 1~2 個時期劇本（含 year/month/turn/treasury 陣列與 fleets 陣位），fleet.regionId 與 admiralId 須對應既有資料。'
        : req.module === 'doctrines'
          ? '請只輸出 {"doctrines": [...]}，為每個勢力生成攻略領地序列 routes（陣列內填既有領地 index）。'
          : `請輸出完整 StrategicCampaignPack JSON（schemaVersion:1, id, title, domain:"${req.domain}", tacticalMode:"${req.tacticalMode}", factions, neutralOwnerId, graph:{nodes,adjacency}, regions, sites, commanders, scenarios, doctrines），約 ${req.regionCount} 個領地、${req.commanderCount} 位將領。領地戰場地形只需在 regionTerrainTags 提供 {"<regionId>": ["corridor","nebula"]}，不要手寫格網陣列。`;

  return [
    '你是 Battle-Forge 大戰略劇本架構師。請只輸出合法 JSON（不要 markdown 圍欄、不要多餘解釋文字）。',
    `劇本標題：${req.title}`,
    `題材風格：${req.genre === 'three_kingdoms' ? '三國志／多勢力州郡爭霸' : '銀河英雄傳說／星域迴廊大戰略'}`,
    `設計需求：${req.brief}`,
    existingSummary,
    statHint,
    moduleInstruction,
    req.knowledgeContext ? `【掛載知識庫參考資料】\n${req.knowledgeContext.slice(0, 5000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('模型輸出未包含合法 JSON 物件');
  }
  return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
}

/**
 * Run up to 3 validation-and-repair rounds with an LLM callback to generate or
 * enrich a `StrategicCampaignPack` (either full pack or a single module).
 */
export async function runStrategicAiDraftWithRepair(
  current: StrategicCampaignPack | undefined,
  req: StrategicAiRequest,
  callLlm: (prompt: string, previousErrors: string[], round: number) => Promise<string>,
): Promise<StrategicAiDraftResult> {
  const basePrompt = buildStrategicAiPrompt(current, req);
  let lastErrors: string[] = [];

  for (let round = 1; round <= STRATEGIC_AI_MAX_REPAIR_ROUNDS; round += 1) {
    try {
      const raw = await callLlm(basePrompt, lastErrors, round);
      const parsed = extractJsonObject(raw);
      const base: StrategicCampaignPack = current
        ? JSON.parse(JSON.stringify(current))
        : createStarterStrategicPack({
            title: req.title,
            genre: req.genre,
            domain: req.domain,
            tacticalMode: req.tacticalMode,
          });

      let candidate: StrategicCampaignPack;
      if (req.module === 'commanders') {
        const list = Array.isArray(parsed.commanders) ? parsed.commanders : [];
        if (list.length === 0) {
          lastErrors = ['輸出 JSON 缺少非空 commanders 陣列'];
          continue;
        }
        const existingIds = new Set(base.commanders.map((c) => c.id));
        const merged = [...base.commanders];
        for (const item of list as StrategicCampaignPack['commanders']) {
          if (!existingIds.has(item.id)) {
            merged.push(item);
            existingIds.add(item.id);
          }
        }
        candidate = { ...base, commanders: merged };
      } else if (req.module === 'scenarios') {
        const list = Array.isArray(parsed.scenarios) ? parsed.scenarios : [];
        if (list.length === 0) {
          lastErrors = ['輸出 JSON 缺少非空 scenarios 陣列'];
          continue;
        }
        candidate = {
          ...base,
          scenarios: [...(list as StrategicCampaignPack['scenarios']), ...base.scenarios],
        };
      } else if (req.module === 'doctrines') {
        const list = Array.isArray(parsed.doctrines) ? parsed.doctrines : [];
        if (list.length === 0) {
          lastErrors = ['輸出 JSON 缺少非空 doctrines 陣列'];
          continue;
        }
        candidate = { ...base, doctrines: list as StrategicCampaignPack['doctrines'] };
      } else {
        const terrainTagsMap =
          parsed.regionTerrainTags && typeof parsed.regionTerrainTags === 'object'
            ? (parsed.regionTerrainTags as Record<string, string[]>)
            : null;
        candidate = {
          ...base,
          ...(parsed as unknown as Partial<StrategicCampaignPack>),
          schemaVersion: 1,
          growthTable:
            Array.isArray(parsed.growthTable) && parsed.growthTable.length > 0
              ? (parsed.growthTable as StrategicCampaignPack['growthTable'])
              : base.growthTable,
        };
        if (terrainTagsMap) {
          candidate.tacticalMaps = candidate.regions.map((r) =>
            generateRegionTacticalMapFromTags(
              r.index,
              Array.isArray(terrainTagsMap[String(r.index)]) ? terrainTagsMap[String(r.index)] : [],
              candidate.domain,
            ),
          );
        }
      }

      const errors = validateStrategicCampaignPack(candidate);
      if (errors.length === 0) {
        return {
          ok: true,
          candidate,
          rounds: round,
          errors: [],
          diff: computeStrategicPackDiff(current, candidate),
          mode: 'llm',
        };
      }
      lastErrors = errors;
    } catch (err) {
      lastErrors = [err instanceof Error ? err.message : String(err)];
    }
  }

  return {
    ok: false,
    candidate: null,
    rounds: STRATEGIC_AI_MAX_REPAIR_ROUNDS,
    errors: lastErrors,
    diff: null,
    mode: 'llm',
  };
}

/** Ensure `pack.strategic` exists (initializing from starter preset if missing) and sync `rules.tacticalMode`. */
export function ensurePackStrategic(
  pack: DataPack,
  genre: StrategicPresetGenre = 'logh_dual',
): StrategicCampaignPack {
  if (!pack.strategic) {
    pack.strategic = createStarterStrategicPack({
      title: `${pack.rules.title}・大戰略`,
      genre,
      domain: pack.rules.domain,
      tacticalMode: pack.rules.tacticalMode ?? (genre === 'logh_dual' ? 'turn_based_fleet' : 'realtime'),
    });
  }
  return pack.strategic;
}
