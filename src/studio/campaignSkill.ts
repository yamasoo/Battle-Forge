import CAMPAIGN_BUILDER_SKILL_MD from '../../skills/battle-forge-campaign-builder/SKILL.md?raw';
import type { DataPack } from '../types';

export interface QualityAuditItem {
  level: 'ok' | 'warn' | 'fail';
  category: string;
  message: string;
}

export interface CampaignQualityReport {
  score: number;
  passed: number;
  warnings: number;
  failures: number;
  items: QualityAuditItem[];
}

/** Raw SKILL.md content (single source of truth shared with external AI LLM Harnesses). */
export const CAMPAIGN_SKILL_MARKDOWN = CAMPAIGN_BUILDER_SKILL_MD;

/** Compact rule digest automatically injected into Studio's built-in LLM Scenario Writer prompt. */
export const CAMPAIGN_SKILL_PROMPT_DIGEST = [
  '【Battle-Forge 戰役建置 Skill 核心紅線】',
  '1. 世界座標為 [0, worldWidth] x [0, worldHeight]，必須以世界中心 (worldWidth/2, worldHeight/2) 佈陣，嚴禁使用負座標或擠在左上角。',
  '2. 同陣營相鄰分隊起始距離必須 >= 2.5 倍單位長度（確保展開不黏在一起）。',
  '3. 遠程主砲射程嚴格控制在 10x–15x 單位長度，近戰武器 2.5x–5.5x；多發齊射武器單發 cohesionDamage 保持低值（1.8–3.2）避免開戰 15 秒內過早潰散。',
  '4. 多章戰役必須混合勝負條件（撤退護送 escort、堅守據點 hold_point、突擊旗艦 destroy_flagship、殲滅 eliminate），撤退區應置於敵軍側翼外緣約 3/4 距離處，不可放於我方背後。',
  '5. 完整提供 campaign.chapters（含 unlockAfter 解鎖鏈、briefing、debriefWin、debriefLose、seed），介面文字一律繁體中文。',
].join('\n');

/**
 * Runs the automated Skill checklist against any DataPack in Studio
 * so creators catch coordinate, spacing, weapon range, and campaign packaging issues before export.
 */
export function runCampaignQualityAudit(pack: DataPack): CampaignQualityReport {
  const items: QualityAuditItem[] = [];
  const w = pack.rules.worldWidth;
  const h = pack.rules.worldHeight;
  const templates = Object.values(pack.templates);
  const avgLen =
    templates.length > 0
      ? templates.reduce((acc, t) => acc + Math.max(t.geometry.baseLength, t.geometry.baseWidth), 0) /
        templates.length
      : 100;

  // 1. World-centered positive coordinates & edge margin check
  let outOfBoundsCount = 0;
  let crampedPairCount = 0;
  let crampedExample = '';
  const minSafeSpacing = Math.round(avgLen * 1.8);

  for (const sc of pack.scenarios) {
    for (const u of sc.units) {
      if (u.x < avgLen || u.y < avgLen || u.x > w - avgLen || u.y > h - avgLen) {
        outOfBoundsCount++;
      }
    }
    for (let i = 0; i < sc.units.length; i++) {
      for (let j = i + 1; j < sc.units.length; j++) {
        const a = sc.units[i];
        const b = sc.units[j];
        if (a.faction !== b.faction) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < minSafeSpacing) {
          crampedPairCount++;
          if (!crampedExample) {
            crampedExample = `${sc.name}（${a.name} 與 ${b.name} 僅距 ${Math.round(d)}）`;
          }
        }
      }
    }
  }

  if (outOfBoundsCount === 0) {
    items.push({
      level: 'ok',
      category: '座標中心化',
      message: `全部 ${pack.scenarios.length} 場戰役單位座標皆位於世界安全範圍 [0..${w}]×[0..${h}] 內。`,
    });
  } else {
    items.push({
      level: 'fail',
      category: '座標中心化',
      message: `偵測到 ${outOfBoundsCount} 個單位過於貼近邊界或負座標，可能被裁切至左上角。`,
    });
  }

  if (crampedPairCount === 0) {
    items.push({
      level: 'ok',
      category: '初始展開間距',
      message: `同陣營相鄰單位間距皆達安全門檻（≥ ${minSafeSpacing}），開局不會黏在一起。`,
    });
  } else {
    items.push({
      level: 'warn',
      category: '初始展開間距',
      message: `有 ${crampedPairCount} 組同陣營單位過近（建議 ≥ ${Math.round(avgLen * 2.5)}），例如：${crampedExample}。`,
    });
  }

  // 2. Engagement range vs unit length check (especially for land-physics space-opera shells)
  const rangedWeapons = Object.values(pack.weapons).filter((wp) => wp.range > avgLen * 5);
  const overlyLong = rangedWeapons.filter((wp) => wp.range > avgLen * 18);
  if (pack.rules.domain === 'land' && overlyLong.length > 0) {
    items.push({
      level: 'warn',
      category: '接戰距離比例',
      message: `有 ${overlyLong.length} 款武器射程超過 18 倍單位長度（${overlyLong.map((wp) => wp.name).join('、')}），陣列戰建議壓在 10–15 倍單位長以內。`,
    });
  } else {
    items.push({
      level: 'ok',
      category: '接戰距離比例',
      message: `武器射程與單位尺寸比例（基準長 ${Math.round(avgLen)}）符合當前領域交戰尺度。`,
    });
  }

  // 3. Campaign & multi-battle packaging check
  const camp = pack.campaigns?.[0];
  if (camp && camp.chapters.length >= 2) {
    const missingScenarios = camp.chapters.filter(
      (ch) => !pack.scenarios.some((s) => s.id === ch.scenarioId),
    );
    if (missingScenarios.length === 0) {
      items.push({
        level: 'ok',
        category: '連續戰役封裝',
        message: `已設定「${camp.title}」（共 ${camp.chapters.length} 章），匯出獨立遊戲時將自動啟用開始畫面（破關／單一戰役雙模式）。`,
      });
    } else {
      items.push({
        level: 'fail',
        category: '連續戰役封裝',
        message: `戰役章節引用了不存在的劇本 ID：${missingScenarios.map((c) => c.scenarioId).join(', ')}。`,
      });
    }
  } else {
    items.push({
      level: 'warn',
      category: '連續戰役封裝',
      message: '尚未建立多章節 campaigns 定義；匯出時僅能以單一戰役模式遊玩，無法進行破關連戰。',
    });
  }

  // 4. Shell / TermPack / Commanders check
  const hasCommanders = Boolean(pack.commanders && Object.keys(pack.commanders).length > 0);
  const hasTermPack = Boolean(pack.presentation?.termPackId && pack.termPacks?.[pack.presentation.termPackId]);
  items.push({
    level: hasCommanders ? 'ok' : 'warn',
    category: '雙層將領系統',
    message: hasCommanders
      ? `已登錄 ${Object.keys(pack.commanders!).length} 位將領，可影響士氣、火力、機動與變陣韌性。`
      : '尚未設定將領（commanders）；大型戰役建議至少配置艦隊司令與平均型分隊司令。',
  });
  items.push({
    level: hasTermPack ? 'ok' : 'warn',
    category: '外殼用語包',
    message: hasTermPack
      ? `已啟用用語包「${pack.termPacks![pack.presentation!.termPackId!].name}」（距離單位：${pack.rules.distanceUnit}）。`
      : `目前使用預設領域用語（距離單位：${pack.rules.distanceUnit}）；若為套殼主題戰役建議綁定 termPacks。`,
  });

  const passed = items.filter((i) => i.level === 'ok').length;
  const warnings = items.filter((i) => i.level === 'warn').length;
  const failures = items.filter((i) => i.level === 'fail').length;
  const score = Math.max(0, Math.round(((passed + warnings * 0.5) / Math.max(1, items.length)) * 100));

  return { score, passed, warnings, failures, items };
}
