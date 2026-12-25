import type { CampaignChapterSpec, DataPack, ScenarioConfig } from '../types';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION, parseDataPack } from '../engine/forgeStore';
import { CAMPAIGN_SKILL_PROMPT_DIGEST } from './campaignSkill';

export interface AiWriterRequest {
  title: string;
  brief: string;
  chapterCount: number;
  contextNote?: string;
}

export interface PackDiffSummary {
  addedScenarios: string[];
  updatedScenarios: string[];
  addedCampaigns: string[];
  totalScenariosAfter: number;
  totalCampaignsAfter: number;
}

export interface AiDraftResult {
  ok: boolean;
  candidatePack: DataPack | null;
  rounds: number;
  errors: string[];
  diff: PackDiffSummary | null;
  mode: 'llm' | 'offline';
}

export const AI_WRITER_MAX_REPAIR_ROUNDS = 3;

export function computePackDiff(before: DataPack, after: DataPack): PackDiffSummary {
  const beforeMap = new Map(before.scenarios.map((s) => [s.id, JSON.stringify(s)]));
  const addedScenarios: string[] = [];
  const updatedScenarios: string[] = [];
  for (const sc of after.scenarios) {
    const prev = beforeMap.get(sc.id);
    if (!prev) addedScenarios.push(`${sc.name} (${sc.id})`);
    else if (prev !== JSON.stringify(sc)) updatedScenarios.push(`${sc.name} (${sc.id})`);
  }
  const beforeCampIds = new Set((before.campaigns ?? []).map((c) => c.id));
  const addedCampaigns = (after.campaigns ?? [])
    .filter((c) => !beforeCampIds.has(c.id))
    .map((c) => `${c.title}（${c.chapters.length} 章）`);

  return {
    addedScenarios,
    updatedScenarios,
    addedCampaigns,
    totalScenariosAfter: after.scenarios.length,
    totalCampaignsAfter: (after.campaigns ?? []).length,
  };
}

export function generateOfflineScenarioDraft(basePack: DataPack, req: AiWriterRequest): DataPack {
  const next = cloneDataPack(basePack);
  next.formatVersion = next.formatVersion ?? CURRENT_PACK_FORMAT_VERSION;
  const count = Math.max(1, Math.min(5, Math.round(req.chapterCount || 2)));
  const tplIds = Object.keys(next.templates);
  const mainTpl = tplIds[0];
  const flankTpl = tplIds[1] ?? tplIds[0];
  const slug =
    req.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || `ai_${Date.now() % 100000}`;

  const cx = Math.round(next.rules.worldWidth / 2);
  const cy = Math.round(next.rules.worldHeight / 2);
  const scale = next.rules.domain === 'land' ? 620 : next.rules.domain === 'naval' ? 7500 : 12000;
  const sep = next.rules.domain === 'land' ? 320 : Math.round(scale * 0.25);
  const newScenarios: ScenarioConfig[] = [];
  const chapters: CampaignChapterSpec[] = [];

  for (let i = 0; i < count; i++) {
    const num = i + 1;
    const scenId = `${slug}_ch${num}`;
    const scenName = `${req.title} — 第 ${num} 章`;
    const scen: ScenarioConfig = {
      id: scenId,
      name: scenName,
      era: next.scenarios[0]?.era ?? '自訂戰役',
      description: `${req.brief}${req.contextNote ? `（參考設定：${req.contextNote.slice(0, 60)}）` : ''}`,
      domain: next.rules.domain,
      terrain: [],
      timeLimitSec: 420 + i * 60,
      objectives:
        i === 0
          ? [{ id: `${scenId}_obj`, kind: 'eliminate', label: '擊潰敵方先遣主力' }]
          : [{ id: `${scenId}_obj`, kind: 'destroy_flagship', label: '擊破敵軍指揮旗艦' }],
      units: [
        {
          id: `${scenId}_b1`,
          name: `我方本隊 #${num}`,
          faction: 'blue',
          templateId: mainTpl,
          divisionId: `${scenId}_b_main`,
          divisionName: '我方主力分隊',
          x: cx - scale,
          y: cy - sep * 0.5,
          angleDeg: 0,
        },
        {
          id: `${scenId}_b2`,
          name: `我方翼衛 #${num}`,
          faction: 'blue',
          templateId: flankTpl,
          divisionId: `${scenId}_b_main`,
          divisionName: '我方主力分隊',
          x: cx - scale * 0.9,
          y: cy + sep * 0.65,
          angleDeg: 0,
        },
        {
          id: `${scenId}_r1`,
          name: `敵方旗艦群 #${num}`,
          faction: 'red',
          templateId: mainTpl,
          divisionId: `${scenId}_r_main`,
          divisionName: '敵方主力分隊',
          x: cx + scale,
          y: cy - sep * 0.5,
          angleDeg: 180,
        },
        {
          id: `${scenId}_r2`,
          name: `敵方突擊群 #${num}`,
          faction: 'red',
          templateId: flankTpl,
          divisionId: `${scenId}_r_main`,
          divisionName: '敵方主力分隊',
          x: cx + scale * 0.9,
          y: cy + sep * 0.65,
          angleDeg: 180,
        },
      ],
    };
    newScenarios.push(scen);
    chapters.push({
      id: `ch${num}`,
      title: scenName,
      scenarioId: scenId,
      unlockAfter: i > 0 ? [`ch${num - 1}`] : undefined,
      briefing: scen.description,
      seed: 2026 + num,
    });
  }

  next.scenarios = [...newScenarios, ...next.scenarios];
  next.campaigns = [
    {
      id: `camp_${slug}`,
      title: req.title,
      description: req.brief,
      chapters,
    },
    ...(next.campaigns ?? []),
  ];
  return next;
}

export function buildAiScenarioPrompt(basePack: DataPack, req: AiWriterRequest): string {
  const templates = Object.keys(basePack.templates).join(', ');
  const cx = Math.round(basePack.rules.worldWidth / 2);
  const cy = Math.round(basePack.rules.worldHeight / 2);
  return [
    '你是 Battle-Forge 戰術劇本編劇。請只輸出合法 JSON（不要 markdown 圍欄），結構為 {"scenarios": [...], "campaign": {...}}。',
    CAMPAIGN_SKILL_PROMPT_DIGEST,
    `領域 domain: "${basePack.rules.domain}"，世界尺寸: ${basePack.rules.worldWidth}x${basePack.rules.worldHeight}（中心 (${cx}, ${cy})），可用單位模板 templateId: [${templates}]。`,
    `戰役標題：${req.title}，章節數：${req.chapterCount}。`,
    `需求說明：${req.brief}`,
    req.contextNote ? `世界觀／設定參考：${req.contextNote}` : '',
    '每個劇本必須包含 id, name, description, domain, terrain([]), units(至少藍紅各2個單位，使用上述合法 templateId，且相鄰距離 >= 300)。',
  ]
    .filter(Boolean)
    .join('\n');
}

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('模型輸出未包含 JSON 物件');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

/**
 * Runs up to 3 repair rounds: callLlm(prompt, previousErrors) -> merge into pack -> parseDataPack validation.
 */
export async function runAiDraftWithRepair(
  basePack: DataPack,
  req: AiWriterRequest,
  callLlm: (prompt: string, previousErrors: string[], round: number) => Promise<string>,
): Promise<AiDraftResult> {
  const basePrompt = buildAiScenarioPrompt(basePack, req);
  let lastErrors: string[] = [];

  for (let round = 1; round <= AI_WRITER_MAX_REPAIR_ROUNDS; round++) {
    try {
      const rawText = await callLlm(basePrompt, lastErrors, round);
      const parsedObj = extractJsonObject(rawText) as {
        scenarios?: ScenarioConfig[];
        campaign?: DataPack['campaigns'] extends Array<infer T> ? T : never;
      };
      if (!Array.isArray(parsedObj.scenarios) || parsedObj.scenarios.length === 0) {
        lastErrors = ['輸出 JSON 缺少非空 scenarios 陣列'];
        continue;
      }
      const candidate = cloneDataPack(basePack);
      candidate.formatVersion = candidate.formatVersion ?? CURRENT_PACK_FORMAT_VERSION;
      candidate.scenarios = [...parsedObj.scenarios, ...candidate.scenarios];
      if (parsedObj.campaign) {
        candidate.campaigns = [parsedObj.campaign, ...(candidate.campaigns ?? [])];
      }
      const validated = parseDataPack(candidate);
      if (validated.pack && validated.errors.length === 0) {
        return {
          ok: true,
          candidatePack: validated.pack,
          rounds: round,
          errors: [],
          diff: computePackDiff(basePack, validated.pack),
          mode: 'llm',
        };
      }
      lastErrors = validated.errors;
    } catch (err) {
      lastErrors = [err instanceof Error ? err.message : String(err)];
    }
  }

  return {
    ok: false,
    candidatePack: null,
    rounds: AI_WRITER_MAX_REPAIR_ROUNDS,
    errors: lastErrors,
    diff: null,
    mode: 'llm',
  };
}
