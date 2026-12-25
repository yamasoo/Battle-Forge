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
  const firstTpl = Object.keys(basePack.templates)[0] ?? 'alliance_line_div';
  const cx = Math.round(basePack.rules.worldWidth / 2);
  const cy = Math.round(basePack.rules.worldHeight / 2);
  const bx = Math.max(400, Math.round(cx - basePack.rules.worldWidth * 0.18));
  const rx = Math.min(basePack.rules.worldWidth - 400, Math.round(cx + basePack.rules.worldWidth * 0.18));
  return [
    '你是 Battle-Forge 戰術劇本編劇。請只輸出合法 JSON（不要 markdown 圍欄、不要解釋文字），頂層結構為 {"scenarios": [...], "campaign": {...}}。',
    CAMPAIGN_SKILL_PROMPT_DIGEST,
    `領域 domain: "${basePack.rules.domain}"，世界尺寸: ${basePack.rules.worldWidth}x${basePack.rules.worldHeight}（中心 (${cx}, ${cy})），可用 templateId: [${templates}]。`,
    `戰役標題：${req.title}，章節數：${req.chapterCount}。`,
    `需求說明：${req.brief}`,
    req.contextNote ? `世界觀／設定參考：${req.contextNote}` : '',
    '嚴格遵守以下 JSON 欄位名稱（x、y、angleDeg 必須為數字，不可巢狀包在 position 裡）：',
    `{"scenarios":[{"id":"ch1_id","name":"第一章標題","era":"紀元","description":"簡報","domain":"${basePack.rules.domain}","terrain":[],"timeLimitSec":420,"objectives":[{"id":"o1","kind":"eliminate","label":"擊潰敵軍"}],"units":[{"id":"b1","name":"我方旗艦分隊","faction":"blue","templateId":"${firstTpl}","divisionId":"b_main","divisionName":"我方本隊","x":${bx},"y":${cy - 180},"angleDeg":0},{"id":"r1","name":"敵方旗艦分隊","faction":"red","templateId":"${firstTpl}","divisionId":"r_main","divisionName":"敵方本隊","x":${rx},"y":${cy - 180},"angleDeg":180}]}],"campaign":{"id":"camp_id","title":"${req.title}","subtitle":"副標","description":"簡介","chapters":[{"id":"ch1","title":"第一章標題","scenarioId":"ch1_id","briefing":"戰前簡報","debriefWin":"勝利講評","debriefLose":"敗北講評","seed":79601}]}}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Normalizes minor LLM schema quirks (e.g. `position: {x,y}`, `heading`/`angle` instead of `angleDeg`,
 * numeric strings, missing `divisionId`/`terrain`) before strict `parseDataPack` validation.
 */
function normalizeLlmDraft(rawObj: unknown, basePack: DataPack): {
  scenarios: ScenarioConfig[];
  campaign?: NonNullable<DataPack['campaigns']>[number];
} {
  const obj = (rawObj && typeof rawObj === 'object' ? rawObj : {}) as Record<string, unknown>;
  const rawScenarios = Array.isArray(obj.scenarios) ? obj.scenarios : [];
  const validTpls = Object.keys(basePack.templates);
  const fallbackTpl = validTpls[0] ?? '';
  const cx = Math.round(basePack.rules.worldWidth / 2);
  const cy = Math.round(basePack.rules.worldHeight / 2);

  const scenarios: ScenarioConfig[] = rawScenarios.map((item, sIdx) => {
    const sc = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawUnits = Array.isArray(sc.units) ? sc.units : [];
    const units = rawUnits.map((uRaw, uIdx) => {
      const u = (uRaw && typeof uRaw === 'object' ? uRaw : {}) as Record<string, unknown>;
      const faction: 'blue' | 'red' = u.faction === 'red' ? 'red' : 'blue';
      const pos = (u.position && typeof u.position === 'object' ? u.position : null) as Record<string, unknown> | null;
      const posArr = Array.isArray(u.pos) ? u.pos : Array.isArray(u.position) ? u.position : null;

      const xNum =
        toFiniteNumber(u.x) ??
        toFiniteNumber(pos?.x) ??
        toFiniteNumber(posArr?.[0]) ??
        (faction === 'blue' ? cx - 900 : cx + 900);
      const yNum =
        toFiniteNumber(u.y) ??
        toFiniteNumber(pos?.y) ??
        toFiniteNumber(posArr?.[1]) ??
        cy + (uIdx - 2) * 320;
      const angleNum =
        toFiniteNumber(u.angleDeg) ??
        toFiniteNumber(u.angle) ??
        toFiniteNumber(u.heading) ??
        toFiniteNumber(u.headingDeg) ??
        (faction === 'blue' ? 0 : 180);

      const tplCandidate =
        typeof u.templateId === 'string' && u.templateId.trim() ? u.templateId.trim() : fallbackTpl;

      return {
        ...u,
        id: typeof u.id === 'string' && u.id.trim() ? u.id.trim() : `${faction[0]}${uIdx + 1}`,
        name: typeof u.name === 'string' && u.name.trim() ? u.name.trim() : `${faction === 'blue' ? '我方' : '敵方'}分隊 #${uIdx + 1}`,
        faction,
        templateId: tplCandidate,
        divisionId: typeof u.divisionId === 'string' && u.divisionId.trim() ? u.divisionId.trim() : `${faction}_main`,
        divisionName: typeof u.divisionName === 'string' && u.divisionName.trim() ? u.divisionName.trim() : `${faction === 'blue' ? '我方主力' : '敵方主力'}`,
        x: Math.round(xNum),
        y: Math.round(yNum),
        angleDeg: angleNum,
      };
    });

    return {
      ...sc,
      id: typeof sc.id === 'string' && sc.id.trim() ? sc.id.trim() : `ai_sc_${sIdx + 1}`,
      name: typeof sc.name === 'string' && sc.name.trim() ? sc.name.trim() : `戰役 #${sIdx + 1}`,
      description: typeof sc.description === 'string' ? sc.description : '',
      domain: basePack.rules.domain,
      terrain: Array.isArray(sc.terrain) ? sc.terrain : [],
      timeLimitSec: toFiniteNumber(sc.timeLimitSec) ?? 420,
      units,
    } as ScenarioConfig;
  });

  const campaign = obj.campaign && typeof obj.campaign === 'object'
    ? (obj.campaign as NonNullable<DataPack['campaigns']>[number])
    : undefined;

  return { scenarios, campaign };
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
      const parsedObj = normalizeLlmDraft(extractJsonObject(rawText), basePack);
      if (!Array.isArray(parsedObj.scenarios) || parsedObj.scenarios.length === 0) {
        lastErrors = ['輸出 JSON 缺少非空 scenarios 陣列'];
        continue;
      }
      const candidate = cloneDataPack(basePack);
      candidate.formatVersion = candidate.formatVersion ?? CURRENT_PACK_FORMAT_VERSION;
      candidate.scenarios = parsedObj.scenarios;
      if (parsedObj.campaign) {
        candidate.campaigns = [parsedObj.campaign];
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
