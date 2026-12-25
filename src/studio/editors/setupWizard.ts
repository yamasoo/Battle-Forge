import type {
  CampaignChapterSpec,
  CommanderSpec,
  DataPack,
  ObjectiveConfig,
  ScenarioConfig,
  ScenarioUnitSpawn,
} from '../../types';
import { cloneDataPack, CURRENT_PACK_FORMAT_VERSION, parseDataPack } from '../../engine/forgeStore';
import { clearChildren, h } from '../../ui/dom';
import { computePackDiff, runAiDraftWithRepair, type AiDraftResult } from '../aiWriter';
import { runCampaignQualityAudit } from '../campaignSkill';
import { fetchNsBookContext, fetchNsBooks, type NsBookBrief } from '../integrations';
import { fetchLlmConfig } from './llmSettingsEditor';
import type { StudioServiceEndpoints } from '../services';

export interface SetupWizardContext {
  pack: DataPack;
  endpoints: StudioServiceEndpoints;
  onApplyPack: (nextPack: DataPack, jobTitle: string, detail: string) => void;
  onToast: (msg: string) => void;
}

export interface WizardAnswers {
  projectTitle: string;
  era: string;
  blueFaction: string;
  redFaction: string;
  blueFleetCmd: string;
  redFleetCmd: string;
  blueDivCmds: string;
  redDivCmds: string;
  shellMode: 'space_opera_land' | 'native';
  chapterCount: number;
  tone: 'mixed' | 'blitz' | 'underdog' | 'defense';
  chapterTitlesText: string;
  extraNotes: string;
  knowledgeBase: string;
  kbSourceLabel: string;
}

const LOGH_EMPIRE_KB_SAMPLE = [
  '【參考資料庫：銀河英雄傳說・銀河帝國軍（羅嚴克拉姆元帥府）戰役史】',
  '主視角陣營：銀河帝國軍（羅嚴克拉姆元帥府）',
  '主要敵方：自由行星同盟軍（第2、4、6、13 艦隊）／門閥貴族聯合軍',
  '帝國總司令：萊因哈特·馮·羅嚴克拉姆、齊格飛·吉爾菲艾斯',
  '帝國名將：沃夫岡·米達麥亞（疾風之狼）、奧斯卡·馮·羅嚴塔爾（金銀妖瞳）、弗里茲·約瑟夫·畢典菲爾特（黑色槍騎兵）、奈特哈爾·繆拉（鐵壁）、阿達爾貝特·馮·法倫海特、恩斯特·梅克林格',
  '經典 5 場戰役脈絡：',
  '1. 亞斯提星域會戰：以兩萬艘劣勢兵力採各個擊破戰術，迅速擊破同盟第4、第6艦隊並壓迫第2艦隊。',
  '2. 亞姆立札星域會戰：誘敵深入焦土補給線後展開總反攻，吉爾菲艾斯繞背奇襲包圍同盟遠征軍。',
  '3. 利普修達特戰役（亞姆立札後帝國內戰）：討伐門閥貴族聯合軍，米達麥亞疾風突襲奪取關鍵要點。',
  '4. 蘭提馬里歐星域會戰：帝國雙璧正面迎戰比克古同盟正規軍，完成兩翼包夾。',
  '5. 巴米利恩星域會戰：萊因哈特親率本隊與楊威利正面對決，堅守至鐵壁繆拉與雙璧援軍合圍。',
].join('\n');

function splitNames(raw: string): string[] {
  return raw
    .split(/[、,，\n/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Generates a complete, Skill-compliant multi-chapter campaign draft directly from the Wizard's
 * mounted knowledge base and interview answers (works 100% offline without an LLM, and also serves
 * as a structured baseline that users can refine in Commanders / Deployment / Campaigns tabs).
 */
export function buildWizardStructuredDraft(basePack: DataPack, ans: WizardAnswers): DataPack {
  const next = cloneDataPack(basePack);
  next.formatVersion = CURRENT_PACK_FORMAT_VERSION;
  next.rules.title = ans.projectTitle.trim() || next.rules.title;
  next.rules.subtitle = `${ans.blueFaction} vs ${ans.redFaction} · ${ans.chapterCount} 場連續戰役`;

  // 1. Shell & TermPack
  const termId = `wizard_${Date.now().toString(36).slice(-4)}`;
  next.termPacks = {
    ...(next.termPacks ?? {}),
    [termId]: {
      id: termId,
      name: `${next.rules.title}・用語包`,
      factions: {
        blue: ans.blueFaction.trim() || '我方主力',
        red: ans.redFaction.trim() || '敵方主力',
      },
      ui: {
        battleTitle: next.rules.title,
      },
    },
  };
  if (ans.shellMode === 'space_opera_land') {
    next.presentation = { ...(next.presentation ?? {}), skin: 'space-opera', termPackId: termId };
    next.rules.distanceUnit = 'ls';
    next.rules.distanceScale = 0.002;
    next.rules.divisionSpacing = Math.max(320, next.rules.divisionSpacing || 340);
    next.rules.exponentialHitFalloff = next.rules.exponentialHitFalloff ?? 1.75;
    next.rules.overlapBrawlEnabled = true;
  } else {
    next.presentation = { ...(next.presentation ?? {}), termPackId: termId };
  }

  // 2. Dual-tier Commanders (Fleet + Division + Average fallbacks)
  const commanders: Record<string, CommanderSpec> = {};
  const blueFleetId = 'cmd_wiz_blue_fleet';
  const redFleetId = 'cmd_wiz_red_fleet';
  commanders[blueFleetId] = {
    id: blueFleetId,
    name: ans.blueFleetCmd.trim() || `${ans.blueFaction}總司令`,
    title: '艦隊總司令',
    tier: 'fleet',
    faction: 'blue',
    leadership: 94,
    command: 94,
    attack: 92,
    defense: 90,
    mobility: 92,
    melee: 86,
  };
  commanders[redFleetId] = {
    id: redFleetId,
    name: ans.redFleetCmd.trim() || `${ans.redFaction}總司令`,
    title: '敵軍總司令',
    tier: 'fleet',
    faction: 'red',
    leadership: 92,
    command: 92,
    attack: 90,
    defense: 90,
    mobility: 90,
    melee: 85,
  };

  const blueDivNames = splitNames(ans.blueDivCmds);
  const redDivNames = splitNames(ans.redDivCmds);
  const blueDivIds: string[] = [];
  const redDivIds: string[] = [];

  blueDivNames.forEach((name, i) => {
    const id = `cmd_wiz_bdiv_${i + 1}`;
    blueDivIds.push(id);
    commanders[id] = {
      id,
      name,
      title: '主力分艦隊司令',
      tier: 'division',
      faction: 'blue',
      leadership: 85 + (i % 3) * 3,
      command: 86 + ((i + 1) % 3) * 3,
      attack: 88 - (i % 2) * 3,
      defense: 82 + (i % 3) * 3,
      mobility: 86 + (i % 2) * 5,
      melee: 84 + (i % 3) * 2,
    };
  });
  redDivNames.forEach((name, i) => {
    const id = `cmd_wiz_rdiv_${i + 1}`;
    redDivIds.push(id);
    commanders[id] = {
      id,
      name,
      title: '敵方分艦隊司令',
      tier: 'division',
      faction: 'red',
      leadership: 82 + (i % 3) * 3,
      command: 83 + ((i + 1) % 3) * 3,
      attack: 84 - (i % 2) * 2,
      defense: 82 + (i % 3) * 3,
      mobility: 82 + (i % 2) * 4,
      melee: 80 + (i % 3) * 3,
    };
  });

  // Always include baseline 70 average commanders per Skill rules
  commanders.cmd_wiz_avg_blue = {
    id: 'cmd_wiz_avg_blue',
    name: `${ans.blueFaction}標準分隊司令`,
    title: '平均型將領',
    tier: 'division',
    faction: 'blue',
    leadership: 70,
    command: 70,
    attack: 70,
    defense: 70,
    mobility: 70,
    melee: 70,
  };
  commanders.cmd_wiz_avg_red = {
    id: 'cmd_wiz_avg_red',
    name: `${ans.redFaction}標準分隊司令`,
    title: '平均型將領',
    tier: 'division',
    faction: 'red',
    leadership: 70,
    command: 70,
    attack: 70,
    defense: 70,
    mobility: 70,
    melee: 70,
  };
  next.commanders = commanders;

  // 3. Scenarios & Chapters (world-centered positive coords, safe >= 2.8x unitLen spacing)
  const count = Math.max(1, Math.min(7, Math.round(ans.chapterCount || 5)));
  const rawTitles = ans.chapterTitlesText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const tplList = Object.values(next.templates);
  const mainTpl = tplList[0]?.templateId ?? Object.keys(next.templates)[0];
  const heavyTpl = tplList[1]?.templateId ?? mainTpl;
  const fastTpl = tplList[2]?.templateId ?? mainTpl;
  const avgLen =
    tplList.length > 0
      ? tplList.reduce((acc, t) => acc + Math.max(t.geometry.baseLength, t.geometry.baseWidth), 0) / tplList.length
      : 120;

  const worldW = next.rules.worldWidth;
  const worldH = next.rules.worldHeight;
  const cx = Math.round(worldW / 2);
  const cy = Math.round(worldH / 2);
  const sepY = Math.round(Math.max(avgLen * 3.1, 340));
  const sepX = Math.round(Math.max(avgLen * 2.9, 320));
  const halfGap = Math.round(Math.min(worldW * 0.22, Math.max(avgLen * 10, 1100)));

  const scenarios: ScenarioConfig[] = [];
  const chapters: CampaignChapterSpec[] = [];

  for (let i = 0; i < count; i++) {
    const chNum = i + 1;
    const chTitle = rawTitles[i] || `第 ${chNum} 章：${ans.projectTitle} 會戰 #${chNum}`;
    const scenId = `wiz_ch${chNum}_${Date.now().toString(36).slice(-3)}`;

    // Pick varied objectives per Skill rules
    const objMode =
      ans.tone === 'blitz'
        ? i % 2 === 0
          ? 'destroy_flagship'
          : 'eliminate'
        : ans.tone === 'defense'
          ? i % 2 === 0
            ? 'hold_point'
            : 'escort'
          : (['escort', 'hold_point', 'eliminate', 'destroy_flagship', 'hold_point'] as const)[i % 5];

    const objectives: ObjectiveConfig[] = [];
    if (objMode === 'escort') {
      objectives.push({
        id: `${scenId}_escort`,
        kind: 'escort',
        label: `突破敵軍側翼，護送核心分隊抵達右下方戰略點`,
        faction: 'blue',
        unitTag: 'retreat_core',
        x: Math.round(cx + halfGap * 0.82),
        y: Math.round(cy + sepY * 2.1),
        radius: Math.round(avgLen * 3),
      });
      objectives.push({ id: `${scenId}_elim`, kind: 'eliminate', label: `擊潰${ans.redFaction}主力` });
    } else if (objMode === 'hold_point') {
      objectives.push({
        id: `${scenId}_hold`,
        kind: 'hold_point',
        label: `死守中央戰略航道 45 秒`,
        faction: 'blue',
        x: cx,
        y: cy,
        radius: Math.round(avgLen * 3.2),
        holdSec: 45,
      });
      objectives.push({ id: `${scenId}_elim`, kind: 'eliminate', label: `擊潰${ans.redFaction}進攻群` });
    } else if (objMode === 'destroy_flagship') {
      objectives.push({
        id: `${scenId}_flagship`,
        kind: 'destroy_flagship',
        label: `集火擊破${ans.redFaction}總旗艦分隊`,
        faction: 'blue',
      });
    } else {
      objectives.push({
        id: `${scenId}_elim`,
        kind: 'eliminate',
        label: `各個擊破並殲滅${ans.redFaction}主力艦隊`,
      });
    }

    const blueCount = ans.tone === 'underdog' ? 5 : 6;
    const redCount = ans.tone === 'blitz' ? 5 : 6;
    const units: ScenarioUnitSpawn[] = [];

    for (let b = 0; b < blueCount; b++) {
      const row = b - (blueCount - 1) / 2;
      const colShift = b % 2 === 0 ? 0 : -sepX;
      const cmdId = blueDivIds[b % Math.max(1, blueDivIds.length)] ?? 'cmd_wiz_avg_blue';
      const cmdName = commanders[cmdId]?.name;
      units.push({
        id: `b${b + 1}`,
        name: b === 0 ? `${ans.blueFaction}旗艦本隊` : cmdName && b < blueDivIds.length ? `${cmdName}分艦隊` : `${ans.blueFaction}第 ${b + 1} 分隊`,
        faction: 'blue',
        templateId: b === 0 ? heavyTpl : b >= blueCount - 2 ? fastTpl : mainTpl,
        divisionId: b < 3 ? 'b_core' : 'b_wing',
        divisionName: b < 3 ? `${ans.blueFaction}主力本隊` : `${ans.blueFaction}側翼機動群`,
        x: Math.round(Math.max(avgLen * 2, cx - halfGap + colShift)),
        y: Math.round(Math.max(avgLen * 2, Math.min(worldH - avgLen * 2, cy + row * sepY))),
        angleDeg: 0,
        commanderId: cmdId,
        tag: b === 0 ? 'retreat_core' : undefined,
      });
    }

    for (let r = 0; r < redCount; r++) {
      const row = r - (redCount - 1) / 2;
      const colShift = r % 2 === 0 ? 0 : sepX;
      const cmdId = redDivIds[r % Math.max(1, redDivIds.length)] ?? 'cmd_wiz_avg_red';
      const cmdName = commanders[cmdId]?.name;
      units.push({
        id: `r${r + 1}`,
        name: r === 0 ? `${ans.redFaction}旗艦本隊` : cmdName && r < redDivIds.length ? `${cmdName}分艦隊` : `${ans.redFaction}第 ${r + 1} 分隊`,
        faction: 'red',
        templateId: r === 0 ? heavyTpl : r >= redCount - 2 ? fastTpl : mainTpl,
        divisionId: r < 3 ? 'r_core' : 'r_wing',
        divisionName: r < 3 ? `${ans.redFaction}主力本隊` : `${ans.redFaction}翼衛群`,
        x: Math.round(Math.min(worldW - avgLen * 2, cx + halfGap + colShift)),
        y: Math.round(Math.max(avgLen * 2, Math.min(worldH - avgLen * 2, cy + row * sepY))),
        angleDeg: 180,
        commanderId: cmdId,
      });
    }

    const briefing = `${chTitle}：${ans.blueFaction}（總司令：${commanders[blueFleetId].name}）對陣${ans.redFaction}（總司令：${commanders[redFleetId].name}）。主要目標：${objectives[0].label}。`;
    scenarios.push({
      id: scenId,
      name: chTitle,
      era: ans.era.trim() || '自訂戰役紀元',
      description: briefing,
      domain: next.rules.domain,
      fleetCommanders: { blue: blueFleetId, red: redFleetId },
      terrain: [],
      timeLimitSec: 420,
      objectives,
      units,
    });

    chapters.push({
      id: `ch_${chNum}`,
      title: chTitle,
      scenarioId: scenId,
      unlockAfter: i > 0 ? [`ch_${chNum - 1}`] : undefined,
      briefing,
      debriefWin: `${ans.blueFaction}於「${chTitle}」達成戰略目標，士氣大振！`,
      debriefLose: `「${chTitle}」戰況失利，請重新檢討陣型與將領配置。`,
      seed: 79700 + chNum,
    });
  }

  next.scenarios = scenarios;
  next.campaigns = [
    {
      id: `camp_${Date.now().toString(36)}`,
      title: next.rules.title,
      subtitle: chapters.map((c) => c.title.replace(/^第\s*\d+\s*章[：:]?\s*/, '')).join(' → '),
      description:
        ans.extraNotes.trim() ||
        `${ans.blueFaction}主視角 ${count} 場連續戰役（資料來源：${ans.kbSourceLabel || '開戰訪談設定'}）。`,
      chapters,
    },
  ];
  return next;
}

export function renderSetupWizard(container: HTMLElement, ctx: SetupWizardContext): void {
  const { pack, endpoints } = ctx;
  const term = pack.presentation?.termPackId ? pack.termPacks?.[pack.presentation.termPackId] : undefined;

  const answers: WizardAnswers = {
    projectTitle: pack.rules.title || '銀河英雄傳說：帝國軍戰役',
    era: pack.scenarios[0]?.era || '宇宙曆 796–799 年',
    blueFaction: term?.factions?.blue || '銀河帝國軍',
    redFaction: term?.factions?.red || '自由行星同盟軍',
    blueFleetCmd: '萊因哈特·馮·羅嚴克拉姆',
    redFleetCmd: '楊威利',
    blueDivCmds: '米達麥亞、羅嚴塔爾、吉爾菲艾斯、畢典菲爾特、繆拉、法倫海特',
    redDivCmds: '比克古、阿典納瓦、費雪、伍蘭夫、波羅汀',
    shellMode: pack.presentation?.skin === 'space-opera' || pack.rules.domain === 'land' ? 'space_opera_land' : 'native',
    chapterCount: 5,
    tone: 'mixed',
    chapterTitlesText: [
      '第一章：亞斯提星域會戰（各個擊破）',
      '第二章：亞姆立札星域會戰（大包圍殲滅）',
      '第三章：利普修達特會戰（疾風突襲）',
      '第四章：蘭提馬里歐星域會戰（帝國雙璧進擊）',
      '第五章：巴米利恩星域會戰（死守待援）',
    ].join('\n'),
    extraNotes: '',
    knowledgeBase: '',
    kbSourceLabel: '',
  };

  let nsBooks: NsBookBrief[] = [];
  let selectedNsBookId = '';
  let selectedProviderId = '';
  let draftPack: DataPack | null = null;
  let lastDraftMode: 'structured' | 'llm' = 'structured';
  let lastErrors: string[] = [];
  let appliedOnce = false;

  const nsBox = h('div', { style: { marginTop: '8px' } });
  const kbTextarea = h('textarea', {
    className: 'textarea',
    style: { minHeight: '110px', marginTop: '8px', fontSize: '12px' },
    placeholder: '可從上方掛載 NS 書庫、匯入 .md/.txt 檔，或直接貼上世界觀、勢力、將領與戰役列表…',
    value: answers.knowledgeBase,
    onInput: (e: Event) => {
      answers.knowledgeBase = (e.target as HTMLTextAreaElement).value;
    },
  }) as HTMLTextAreaElement;

  const kbStatusBadge = h('span', { className: 'studio-muted', style: { fontSize: '12px' } }, '尚未掛載外部資料庫（可直接填寫訪談或點下方按鈕掛載）');
  const previewBox = h('div', { style: { marginTop: '12px' } });
  const nextStepsBox = h('div', { style: { marginTop: '12px' } });

  const fileInput = h('input', {
    type: 'file',
    accept: '.md,.txt,.json,.yaml,.yml',
    style: { display: 'none' },
    onChange: async () => {
      const f = fileInput.files?.[0];
      fileInput.value = '';
      if (!f) return;
      try {
        const text = await f.text();
        answers.knowledgeBase = text.slice(0, 8000);
        answers.kbSourceLabel = `本機檔案：${f.name}`;
        kbTextarea.value = answers.knowledgeBase;
        kbStatusBadge.textContent = `✅ 已掛載本機參考檔「${f.name}」（${answers.knowledgeBase.length} 字）`;
        kbStatusBadge.style.color = 'var(--ok)';
        ctx.onToast(`已載入參考資料：${f.name}`);
      } catch (err) {
        ctx.onToast(`讀取檔案失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    },
  }) as HTMLInputElement;

  const paintNsBox = () => {
    clearChildren(nsBox);
    if (nsBooks.length === 0) return;
    const sel = h(
      'select',
      {
        className: 'select',
        style: { maxWidth: '280px' },
        onChange: (e: Event) => (selectedNsBookId = (e.target as HTMLSelectElement).value),
      },
      ...nsBooks.map((b) =>
        h('option', { value: b.id, selected: b.id === selectedNsBookId ? true : undefined }, `${b.name}（${b.chaptersWritten} 章）`),
      ),
    );
    nsBox.append(
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        sel,
        h(
          'button',
          {
            className: 'btn btn-primary btn-sm',
            onClick: async () => {
              const targetId = selectedNsBookId || nsBooks[0]?.id;
              if (!targetId) return;
              ctx.onToast('正在從 Novel Studio 讀取該書設定集與大綱…');
              const res = await fetchNsBookContext(endpoints.nsUrl, targetId);
              if (!res.ok) {
                ctx.onToast(res.error || '無法讀取該書內容');
                return;
              }
              const bookName = nsBooks.find((b) => b.id === targetId)?.name || targetId;
              answers.knowledgeBase = res.context;
              answers.kbSourceLabel = `NS 書庫：${bookName}（${res.sources.join('＋')}）`;
              kbTextarea.value = answers.knowledgeBase;
              kbStatusBadge.textContent = `✅ 已掛載 NS 書庫「${bookName}」（${res.sources.join('、')}，共 ${res.context.length} 字）`;
              kbStatusBadge.style.color = 'var(--ok)';
              ctx.onToast(`已掛載 NS 書庫：${bookName}`);
            },
          },
          '📥 載入此書設定集與大綱',
        ),
      ),
    );
  };

  const paintNextSteps = () => {
    clearChildren(nextStepsBox);
    if (!appliedOnce) return;
    nextStepsBox.append(
      h(
        'div',
        { className: 'studio-card', style: { borderColor: 'var(--ok)' } },
        h('h3', null, '🚀 預設戰役已建立！接下來像 NS 寫書一樣一步步往下細修：'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h('a', { className: 'btn btn-sm', href: '#/commanders' }, '② 微調雙層將領六圍'),
          h('a', { className: 'btn btn-sm', href: '#/deploy' }, '③ 視覺化畫布拖拉佈陣與目標區'),
          h('a', { className: 'btn btn-sm', href: '#/campaigns' }, '④ 編輯章節簡報與解鎖鏈'),
          h('a', { className: 'btn btn-sm', href: '#/rules' }, '⑤ 調整外殼與物理參數'),
          h('a', { className: 'btn btn-primary btn-sm', href: '#/preview' }, '▶ 立即內嵌試玩'),
          h('a', { className: 'btn btn-sm', href: '#/export' }, '⬇ 匯出獨立雙擊遊戲'),
        ),
      ),
    );
  };

  const paintPreview = () => {
    clearChildren(previewBox);
    if (lastErrors.length > 0 && !draftPack) {
      previewBox.append(
        h(
          'div',
          { className: 'studio-card', style: { borderColor: 'var(--err)' } },
          h('h3', null, '草稿驗證未通過'),
          ...lastErrors.slice(0, 5).map((e) => h('div', { style: { fontSize: '12px', color: 'var(--err)' } }, `• ${e}`)),
        ),
      );
      return;
    }
    if (!draftPack) return;
    const diff = computePackDiff(pack, draftPack);
    const audit = runCampaignQualityAudit(draftPack);
    const cmdCount = Object.keys(draftPack.commanders ?? {}).length;

    previewBox.append(
      h(
        'div',
        { className: 'studio-card', style: { borderColor: 'var(--accent)' } },
        h(
          'h3',
          null,
          `✨ 預設戰役草案已生成（${lastDraftMode === 'llm' ? '本機 LLM ＋ Skill 驗證' : '離線結構化引擎'} · 品質稽核 ${audit.score} 分）`,
        ),
        h(
          'div',
          { style: { fontSize: '12.5px', lineHeight: '1.6', marginBottom: '8px' } },
          `將建立 ${draftPack.scenarios.length} 場戰役、${cmdCount} 位雙層將領、${draftPack.campaigns?.[0]?.chapters.length ?? 0} 章破關串聯，陣營為「${answers.blueFaction} vs ${answers.redFaction}」。`,
        ),
        h(
          'div',
          { style: { fontSize: '12px', color: 'var(--fg-muted)', marginBottom: '10px' } },
          `新增／更新劇本：${[...diff.addedScenarios, ...diff.updatedScenarios].slice(0, 6).join('、')}`,
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              className: 'btn btn-primary btn-sm',
              onClick: () => {
                if (!draftPack) return;
                ctx.onApplyPack(
                  draftPack,
                  '套用開戰精靈預設戰役',
                  `${draftPack.rules.title}（${draftPack.scenarios.length} 戰 / ${cmdCount} 將領）`,
                );
                appliedOnce = true;
                ctx.onToast(`已套用「${draftPack.rules.title}」預設戰役！可前往各分頁細修或直接試玩`);
                paintNextSteps();
              },
            },
            '✅ 確認套用為本專案預設戰役',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                draftPack = null;
                paintPreview();
              },
            },
            '放棄草稿',
          ),
        ),
      ),
    );
  };

  // Step 1: Mount Knowledge Base
  const step1Card = h(
    'div',
    { className: 'studio-card' },
    h('h3', null, '步驟 1：掛載背景資料庫（仿 NS 開書設定集）'),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: async () => {
            ctx.onToast(`正在連線 Novel Studio (${endpoints.nsUrl}) 讀取書庫清單…`);
            const res = await fetchNsBooks(endpoints.nsUrl);
            if (!res.online || res.books.length === 0) {
              ctx.onToast(res.error || 'Novel Studio 未啟動或書庫為空（可改用本機檔案匯入）');
              return;
            }
            nsBooks = res.books;
            selectedNsBookId = nsBooks[0].id;
            paintNsBox();
            ctx.onToast(`已讀取 NS 書庫共 ${nsBooks.length} 本書，請選擇並載入設定集`);
          },
        },
        '📚 讀取 Novel Studio 書庫（NS）',
      ),
      h('button', { className: 'btn btn-sm', onClick: () => fileInput.click() }, '📄 匯入本機參考檔（.md / .txt / .json）'),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: () => {
            answers.knowledgeBase = LOGH_EMPIRE_KB_SAMPLE;
            answers.kbSourceLabel = '內建銀英帝國軍戰役史參考';
            kbTextarea.value = answers.knowledgeBase;
            kbStatusBadge.textContent = '✅ 已掛載「銀英傳：銀河帝國軍戰役史」參考資料庫（5 場戰役＋雙璧名將）';
            kbStatusBadge.style.color = 'var(--ok)';
            ctx.onToast('已載入銀英傳：帝國軍戰役參考資料庫');
          },
        },
        '⚡ 載入「銀英・帝國軍」範本資料庫',
      ),
      fileInput,
    ),
    nsBox,
    h('div', { style: { marginTop: '6px' } }, kbStatusBadge),
    kbTextarea,
  );

  // Step 2: Guided Interview Questions
  const step2Card = h(
    'div',
    { className: 'studio-card', style: { marginTop: '12px' } },
    h('h3', null, '步驟 2：開戰訪談（決定主視角、將領、外殼與章節脈絡）'),
    h(
      'div',
      { className: 'studio-grid-2' },
      h(
        'div',
        { className: 'field' },
        h('label', null, '1. 戰役專案標題'),
        h('input', { className: 'input', value: answers.projectTitle, onInput: (e: Event) => (answers.projectTitle = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '2. 時代／紀元背景'),
        h('input', { className: 'input', value: answers.era, onInput: (e: Event) => (answers.era = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '3. 玩家扮演陣營（Blue）'),
        h('input', { className: 'input', value: answers.blueFaction, onInput: (e: Event) => (answers.blueFaction = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '4. 主要敵對陣營（Red）'),
        h('input', { className: 'input', value: answers.redFaction, onInput: (e: Event) => (answers.redFaction = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '5. 我方艦隊總司令'),
        h('input', { className: 'input', value: answers.blueFleetCmd, onInput: (e: Event) => (answers.blueFleetCmd = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '6. 敵方艦隊總司令'),
        h('input', { className: 'input', value: answers.redFleetCmd, onInput: (e: Event) => (answers.redFleetCmd = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '7. 我方分艦隊將領名單（頓號分隔）'),
        h('input', { className: 'input', value: answers.blueDivCmds, onInput: (e: Event) => (answers.blueDivCmds = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '8. 敵方分艦隊將領名單（頓號分隔）'),
        h('input', { className: 'input', value: answers.redDivCmds, onInput: (e: Event) => (answers.redDivCmds = (e.target as HTMLInputElement).value) }),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '9. 物理底座與視覺外殼'),
        h(
          'select',
          {
            className: 'select',
            onChange: (e: Event) => (answers.shellMode = (e.target as HTMLSelectElement).value as WizardAnswers['shellMode']),
          },
          h('option', { value: 'space_opera_land', selected: answers.shellMode === 'space_opera_land' ? true : undefined }, '宇宙戰殼 × 陸戰陣列（星海圖＋光秒＋指數衰減＋貼身亂戰）'),
          h('option', { value: 'native', selected: answers.shellMode === 'native' ? true : undefined }, '維持目前專案原生領域設定'),
        ),
      ),
      h(
        'div',
        { className: 'field' },
        h('label', null, '10. 戰役章節數與整體調性'),
        h(
          'div',
          { style: { display: 'flex', gap: '8px' } },
          h(
            'select',
            {
              className: 'select',
              style: { width: '96px' },
              onChange: (e: Event) => (answers.chapterCount = Number((e.target as HTMLSelectElement).value) || 5),
            },
            h('option', { value: '3' }, '3 場'),
            h('option', { value: '5', selected: true }, '5 場'),
            h('option', { value: '7' }, '7 場'),
          ),
          h(
            'select',
            {
              className: 'select',
              style: { flex: '1' },
              onChange: (e: Event) => (answers.tone = (e.target as HTMLSelectElement).value as WizardAnswers['tone']),
            },
            h('option', { value: 'mixed', selected: true }, '混合多目標（撤退／堅守／殲滅／斬首，推薦）'),
            h('option', { value: 'blitz' }, '強勢奇襲・各個擊破（偏帝國軍攻勢）'),
            h('option', { value: 'underdog' }, '以弱勝強・艱難突圍（偏同盟軍逆境）'),
            h('option', { value: 'defense' }, '陣地防禦・殿後堅守'),
          ),
        ),
      ),
    ),
    h(
      'div',
      { className: 'field', style: { marginTop: '8px' } },
      h('label', null, '11. 各章戰役標題（每行一戰，可自由增刪）'),
      h('textarea', {
        className: 'textarea',
        style: { minHeight: '96px', fontSize: '12.5px' },
        value: answers.chapterTitlesText,
        onInput: (e: Event) => (answers.chapterTitlesText = (e.target as HTMLTextAreaElement).value),
      }),
    ),
    h(
      'div',
      { className: 'field', style: { marginTop: '8px' } },
      h('label', null, '12. 補充戰術需求（給 AI 的額外指示，選填）'),
      h('input', {
        className: 'input',
        placeholder: '例如：強調帝國雙璧米達麥亞與羅嚴塔爾側翼包夾、最後一戰巴米利恩拖延等援軍…',
        value: answers.extraNotes,
        onInput: (e: Event) => (answers.extraNotes = (e.target as HTMLInputElement).value),
      }),
    ),
  );

  // Step 3: Generate Draft (Offline Structured OR Configured Cloud/Local LLM + 3-Round Repair)
  const providerSelect = h('select', {
    className: 'select',
    style: { flex: '1', maxWidth: '340px' },
    onChange: (e: Event) => (selectedProviderId = (e.target as HTMLSelectElement).value),
  }) as HTMLSelectElement;
  providerSelect.append(h('option', { value: '' }, '（使用設定頁預設 LLM）'));
  void fetchLlmConfig().then((cfg) => {
    if (!cfg) return;
    clearChildren(providerSelect);
    for (const p of cfg.providers) {
      const chosen = (selectedProviderId || cfg.activeId) === p.id;
      providerSelect.append(
        h('option', { value: p.id, selected: chosen ? true : undefined }, `${p.name} · ${p.model || '預設'}`),
      );
    }
    if (!selectedProviderId) selectedProviderId = cfg.activeId;
  });

  const step3Card = h(
    'div',
    { className: 'studio-card', style: { marginTop: '12px' } },
    h('h3', null, '步驟 3：產生預設戰役底稿（依 Skill 紅線自動排版與驗證）'),
    h(
      'div',
      { className: 'field', style: { marginBottom: '10px' } },
      h('label', null, '使用 LLM 供應商（支援雲端 Gemini / OpenAI / Claude / DeepSeek / OpenRouter 與本機 LLM）'),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        providerSelect,
        h('a', { className: 'btn btn-sm', href: '#/settings' }, '⚙ 前往設定與測試 LLM'),
      ),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h(
        'button',
        {
          className: 'btn btn-primary btn-sm',
          onClick: () => {
            const candidate = buildWizardStructuredDraft(pack, answers);
            const validated = parseDataPack(candidate);
            lastDraftMode = 'structured';
            draftPack = validated.pack;
            lastErrors = validated.errors;
            ctx.onToast(draftPack ? '已依訪談與資料庫生成完整預設戰役底稿！請檢視後套用' : `生成驗證失敗：${lastErrors[0] ?? ''}`);
            paintPreview();
          },
        },
        '⚡ 立即生成預設戰役底稿（免 LLM・100% 符合 Skill）',
      ),
      h(
        'button',
        {
          className: 'btn btn-sm',
          onClick: async () => {
            ctx.onToast('正在將掛載資料庫＋訪談＋Skill 送交本機 LLM 生成（最多 3 輪自動修復）…');
            // Start from the structured shell/commanders baseline so the LLM inherits the new factions & commanders
            const seededBase = buildWizardStructuredDraft(pack, answers);
            const res: AiDraftResult = await runAiDraftWithRepair(
              seededBase,
              {
                title: answers.projectTitle,
                brief: `主視角：${answers.blueFaction} vs ${answers.redFaction}。調性：${answers.tone}。各章標題：\n${answers.chapterTitlesText}\n補充：${answers.extraNotes}`,
                chapterCount: answers.chapterCount,
                contextNote: answers.knowledgeBase.slice(0, 3500),
              },
              async (prompt, previousErrors) => {
                const resp = await fetch('./api/ai/llm-complete', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    providerId: selectedProviderId || undefined,
                    prompt,
                    previousErrors,
                  }),
                });
                const data = (await resp.json()) as { ok?: boolean; content?: string; error?: string };
                if (!resp.ok || !data.ok) {
                  throw new Error(data.error || `LLM 呼叫失敗（HTTP ${resp.status}）`);
                }
                return data.content ?? '';
              },
            );
            lastDraftMode = 'llm';
            draftPack = res.candidatePack;
            lastErrors = res.errors;
            ctx.onToast(res.ok ? `LLM 第 ${res.rounds} 輪驗證通過！請檢視後套用` : `LLM 失敗：${res.errors[0] ?? '請至設定頁檢查金鑰並測試連線'}`);
            paintPreview();
          },
        },
        '🤖 呼叫已選 LLM 依資料庫生成（3 輪 Skill 修復）',
      ),
    ),
  );

  container.append(
    h(
      'div',
      { className: 'studio-hero' },
      h('h1', null, '🧭 開戰引導精靈（掛載資料庫 ＋ AI 建置預設戰役）'),
      h('p', null, '仿照 Novel Studio 開書流程：先掛載 NS 書庫或參考資料 → 回答關鍵設計訪談 → 產出整套合規預設戰役底稿，再逐一前往將領、視覺化佈陣與章節頁細修。'),
    ),
    step1Card,
    step2Card,
    step3Card,
    previewBox,
    nextStepsBox,
  );
}
