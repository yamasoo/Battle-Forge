import { h } from '../../ui/dom';
import {
  deserializeLogh3Campaign,
  serializeLogh3Campaign,
  type Logh3CampaignState,
} from '../campaign/state';
import type { Logh3FactionId } from '../types';

export type Logh3CutinMode = 'all' | 'important' | 'off';

export interface Logh3UserSettings {
  cutinMode: Logh3CutinMode;
  bgmEnabled: boolean;
}

export interface Logh3SaveEntry {
  id: string;
  label: string;
  scenarioId: string;
  scenarioName: string;
  faction: Logh3FactionId;
  year: number;
  month: number;
  turn: number;
  empireRegions: number;
  allianceRegions: number;
  ironman: boolean;
  autosave?: boolean;
  savedAt: string;
  payload: string;
}

const SETTINGS_KEY = 'bf_logh3_settings_v1';
const SAVES_KEY = 'bf_logh3_saves_v2';
const LEGACY_SAVE_KEY = 'bf_logh3_campaign_save_v1';
export const MANUAL_SAVE_SLOT_COUNT = 6;

const DEFAULT_SETTINGS: Logh3UserSettings = {
  cutinMode: 'important',
  bgmEnabled: true,
};

export function loadLogh3Settings(): Logh3UserSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Logh3UserSettings>;
    const cutinMode: Logh3CutinMode =
      parsed.cutinMode === 'all' || parsed.cutinMode === 'important' || parsed.cutinMode === 'off'
        ? parsed.cutinMode
        : 'important';
    const bgmEnabled = typeof parsed.bgmEnabled === 'boolean' ? parsed.bgmEnabled : true;
    return { cutinMode, bgmEnabled };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveLogh3Settings(settings: Logh3UserSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

function readSaveMap(): Record<string, Logh3SaveEntry> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  let map: Record<string, Logh3SaveEntry> = {};
  try {
    const raw = window.localStorage.getItem(SAVES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        map = parsed as Record<string, Logh3SaveEntry>;
      }
    }
  } catch {
    map = {};
  }

  // One-time transparent migration from legacy single-slot save
  try {
    const legacy = window.localStorage.getItem(LEGACY_SAVE_KEY);
    if (legacy && !map['slot_1']) {
      const st = deserializeLogh3Campaign(legacy);
      map['slot_1'] = buildSaveEntry('slot_1', '舊版遷移存檔 #1', st, 0, false, false);
      writeSaveMap(map);
    }
  } catch {
    // ignore corrupt legacy save
  }

  return map;
}

function writeSaveMap(map: Record<string, Logh3SaveEntry>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SAVES_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function buildSaveEntry(
  id: string,
  label: string,
  state: Logh3CampaignState,
  faction: Logh3FactionId,
  ironman: boolean,
  autosave: boolean,
): Logh3SaveEntry {
  const emp = state.regions.filter((r) => r.owner === 0).length;
  const all = state.regions.filter((r) => r.owner === 1).length;
  return {
    id,
    label,
    scenarioId: state.scenarioId,
    scenarioName: state.scenarioName,
    faction,
    year: state.year,
    month: state.month,
    turn: state.turn,
    empireRegions: emp,
    allianceRegions: all,
    ironman,
    autosave,
    savedAt: new Date().toLocaleString('zh-TW', { hour12: false }),
    payload: serializeLogh3Campaign(state),
  };
}

export function listLogh3Saves(): Logh3SaveEntry[] {
  const map = readSaveMap();
  return Object.values(map).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
}

export function getLogh3SaveById(slotId: string): Logh3SaveEntry | null {
  const map = readSaveMap();
  return map[slotId] ?? null;
}

export function hasAnyLogh3Save(): boolean {
  return listLogh3Saves().length > 0;
}

export function saveToLogh3Slot(
  slotId: string,
  label: string,
  state: Logh3CampaignState,
  faction: Logh3FactionId,
  opts: { autosave?: boolean } = {},
): Logh3SaveEntry {
  const map = readSaveMap();
  const entry = buildSaveEntry(
    slotId,
    label,
    state,
    faction,
    Boolean(state.ironman),
    Boolean(opts.autosave),
  );
  map[slotId] = entry;
  writeSaveMap(map);
  return entry;
}

export function saveIronmanOrAutoSlot(
  state: Logh3CampaignState,
  faction: Logh3FactionId,
): Logh3SaveEntry {
  if (state.ironman) {
    const slotId =
      state.ironmanSlotId ||
      `ironman_${state.scenarioId}_f${faction}_${Date.now().toString(36)}`;
    state.ironmanSlotId = slotId;
    const fLabel = faction === 0 ? '帝國' : '同盟';
    return saveToLogh3Slot(
      slotId,
      `🛡 鐵人｜${state.scenarioName}（${fLabel}）`,
      state,
      faction,
      { autosave: true },
    );
  }
  return saveToLogh3Slot(
    'autosave',
    `自動存檔｜${state.scenarioName}`,
    state,
    faction,
    { autosave: true },
  );
}

export function deleteLogh3SaveSlot(slotId: string): void {
  const map = readSaveMap();
  delete map[slotId];
  writeSaveMap(map);
}

const CUTIN_MODE_CHOICES: Array<{ id: Logh3CutinMode; title: string; desc: string }> = [
  {
    id: 'all',
    title: '全部演出',
    desc: '每回合所有艦隊齊射與要塞主砲依序播放過場動畫（按 Esc 可略過）',
  },
  {
    id: 'important',
    title: '僅最重要（預設）',
    desc: '每回合精選 1 場關鍵交火（要塞主砲優先，其次最高戰損）',
  },
  {
    id: 'off',
    title: '全部關閉',
    desc: '關閉過場橫幅，僅保留戰場光束、飛彈與爆炸特效以加速回合',
  },
];

/**
 * Open the unified Options Modal (Cut-In 3-mode selector + BGM toggle + Ironman status).
 */
export function openLogh3OptionsModal(opts: {
  settings: Logh3UserSettings;
  activeTrackLabel?: string;
  ironman?: boolean;
  onChange: (next: Logh3UserSettings) => void;
}): HTMLElement {
  let current: Logh3UserSettings = { ...opts.settings };

  const backdrop = h('div', {
    style:
      'position:fixed;inset:0;z-index:9990;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(4,8,18,0.78);backdrop-filter:blur(4px);padding:16px;',
  });

  const dialog = h('div', {
    style:
      'width:100%;max-width:460px;background:linear-gradient(180deg,#12203b,#0a1326);' +
      'border:2px solid #c9a14a;border-radius:10px;padding:18px 20px;color:#eef4ff;' +
      'box-shadow:0 18px 50px rgba(0,0,0,0.65);font-family:system-ui,sans-serif;' +
      'display:flex;flex-direction:column;gap:14px;',
  });

  const paint = () => {
    const cutinCards = CUTIN_MODE_CHOICES.map((choice) => {
      const active = current.cutinMode === choice.id;
      const btn = h(
        'button',
        { type: 'button' },
        h('div', { style: 'font-weight:700;font-size:13px;' }, `${active ? '● ' : '○ '}${choice.title}`),
        h('div', { style: 'font-size:11.5px;opacity:0.82;margin-top:2px;' }, choice.desc),
      ) as HTMLButtonElement;
      btn.style.cssText =
        `width:100%;text-align:left;padding:8px 10px;border-radius:6px;cursor:pointer;color:#eef4ff;` +
        `border:1px solid ${active ? '#f5d78e' : 'rgba(130,170,220,0.3)'};` +
        `background:${active ? 'rgba(54,88,144,0.88)' : 'rgba(12,22,42,0.72)'};`;
      btn.addEventListener('click', () => {
        current = { ...current, cutinMode: choice.id };
        saveLogh3Settings(current);
        opts.onChange(current);
        paint();
      });
      return btn;
    });

    const bgmToggleBtn = h(
      'button',
      { type: 'button' },
      current.bgmEnabled
        ? `🎵 背景音樂：開${opts.activeTrackLabel ? ` ${opts.activeTrackLabel}` : ''}`
        : '🔇 背景音樂：關',
    ) as HTMLButtonElement;
    bgmToggleBtn.style.cssText =
      `width:100%;padding:9px 12px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:700;` +
      `border:1px solid ${current.bgmEnabled ? '#f5d78e' : 'rgba(130,170,220,0.35)'};` +
      `background:${current.bgmEnabled ? 'rgba(54,88,144,0.88)' : 'rgba(18,28,48,0.85)'};color:#eef4ff;`;
    bgmToggleBtn.addEventListener('click', () => {
      current = { ...current, bgmEnabled: !current.bgmEnabled };
      saveLogh3Settings(current);
      opts.onChange(current);
      paint();
    });

    const closeBtn = h('button', { type: 'button' }, '完成並關閉') as HTMLButtonElement;
    closeBtn.style.cssText =
      'padding:7px 18px;border-radius:5px;border:1px solid #f5d78e;cursor:pointer;' +
      'background:linear-gradient(180deg,#d9a441,#a6721a);color:#111;font-weight:800;font-size:12.5px;';
    closeBtn.addEventListener('click', () => backdrop.remove());

    dialog.replaceChildren(
      h(
        'div',
        { style: 'display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(201,161,74,0.35);padding-bottom:8px;' },
        h('strong', { style: 'font-size:16px;color:#f5d78e;' }, '⚙ 遊戲選項'),
        opts.ironman
          ? h(
              'span',
              {
                style:
                  'font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;' +
                  'border:1px solid #f87171;background:rgba(127,29,29,0.5);color:#fecaca;',
              },
              '🛡 鐵人模式',
            )
          : h('span', {}),
      ),
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:6px;' },
        h('div', { style: 'font-size:12px;font-weight:700;color:#cfe2ff;' }, '戰鬥過場動畫（Cut-In）'),
        ...cutinCards,
      ),
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:6px;' },
        h('div', { style: 'font-size:12px;font-weight:700;color:#cfe2ff;' }, '音訊設定'),
        bgmToggleBtn,
      ),
      opts.ironman
        ? h(
            'div',
            {
              style:
                'font-size:11.5px;line-height:1.5;padding:8px 10px;border-radius:6px;' +
                'background:rgba(127,29,29,0.28);border:1px solid rgba(248,113,113,0.45);color:#fecaca;',
            },
            '🛡 本戰役已啟用鐵人模式：每月推進與會戰結算會自動覆蓋單一專屬存檔，無法手動存檔或於戰役中讀檔回溯。',
          )
        : h('div', {}),
      h('div', { style: 'display:flex;justify-content:flex-end;' }, closeBtn),
    );
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) backdrop.remove();
  });
  paint();
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);
  return backdrop;
}

/**
 * Open the multi-slot Save / Load modal with HOI-style Ironman protection.
 */
export function openLogh3SaveLoadModal(opts: {
  mode: 'save' | 'load' | 'both';
  currentState?: Logh3CampaignState;
  currentFaction?: Logh3FactionId;
  fromTitleScreen?: boolean;
  onSaved?: (entry: Logh3SaveEntry) => void;
  onLoaded: (state: Logh3CampaignState, faction: Logh3FactionId, entry: Logh3SaveEntry) => void;
}): HTMLElement {
  const isIronmanActive = Boolean(opts.currentState?.ironman) && !opts.fromTitleScreen;
  let activeTab: 'save' | 'load' =
    opts.mode === 'load' ? 'load' : isIronmanActive ? 'save' : 'save';

  const backdrop = h('div', {
    style:
      'position:fixed;inset:0;z-index:9990;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(4,8,18,0.8);backdrop-filter:blur(4px);padding:16px;',
  });

  const dialog = h('div', {
    style:
      'width:100%;max-width:560px;max-height:84vh;overflow-y:auto;' +
      'background:linear-gradient(180deg,#12203b,#0a1326);border:2px solid #c9a14a;border-radius:10px;' +
      'padding:18px 20px;color:#eef4ff;box-shadow:0 18px 50px rgba(0,0,0,0.65);' +
      'font-family:system-ui,sans-serif;display:flex;flex-direction:column;gap:12px;',
  });

  const paint = () => {
    const saveMap = readSaveMap();
    const headerRow = h(
      'div',
      { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid rgba(201,161,74,0.35);padding-bottom:8px;' },
      h(
        'strong',
        { style: 'font-size:16px;color:#f5d78e;' },
        opts.fromTitleScreen ? '📂 讀取戰役存檔' : '💾 存檔與讀檔管理',
      ),
    );

    if (opts.mode === 'both') {
      const tabWrap = h('div', { style: 'display:flex;gap:6px;' });
      for (const tab of [
        { id: 'save' as const, label: '存入進度' },
        { id: 'load' as const, label: '讀取進度' },
      ]) {
        const b = h('button', { type: 'button' }, tab.label) as HTMLButtonElement;
        const active = activeTab === tab.id;
        b.style.cssText =
          `padding:4px 11px;border-radius:4px;cursor:pointer;font-size:12px;font-weight:700;` +
          `border:1px solid ${active ? '#f5d78e' : 'rgba(130,170,220,0.35)'};` +
          `background:${active ? 'linear-gradient(180deg,#d9a441,#a6721a)' : 'rgba(20,36,64,0.88)'};` +
          `color:${active ? '#111' : '#eef4ff'};`;
        b.addEventListener('click', () => {
          activeTab = tab.id;
          paint();
        });
        tabWrap.appendChild(b);
      }
      headerRow.appendChild(tabWrap);
    }

    const content = h('div', { style: 'display:flex;flex-direction:column;gap:8px;' });

    if (isIronmanActive) {
      content.appendChild(
        h(
          'div',
          {
            style:
              'padding:12px;border-radius:6px;background:rgba(127,29,29,0.32);' +
              'border:1px solid rgba(248,113,113,0.55);color:#fecaca;font-size:12.5px;line-height:1.55;',
          },
          '🛡 鐵人模式（Ironman）進行中：本戰役已鎖定單一自動存檔槽，每月推進與會戰結束皆會自動覆蓋存檔。為防止 S/L 回溯，戰役中禁止手動存檔或讀取其他進度；如需切換戰役請先返回標題頁。',
        ),
      );
      if (opts.currentState?.ironmanSlotId) {
        const curSlot = saveMap[opts.currentState.ironmanSlotId];
        if (curSlot) {
          content.appendChild(
            h(
              'div',
              {
                style:
                  'padding:10px 12px;border-radius:6px;border:1px solid rgba(245,215,142,0.45);' +
                  'background:rgba(16,28,52,0.85);font-size:12px;',
              },
              h('div', { style: 'font-weight:700;color:#f5d78e;' }, curSlot.label),
              h(
                'div',
                { style: 'opacity:0.85;margin-top:3px;' },
                `宇宙曆 ${curSlot.year}/${String(curSlot.month).padStart(2, '0')}（第 ${curSlot.turn} 回合）｜帝 ${curSlot.empireRegions} : 同 ${curSlot.allianceRegions}｜上次自動存檔：${curSlot.savedAt}`,
              ),
            ),
          );
        }
      }
    } else if (activeTab === 'save' && opts.currentState) {
      // 6 manual save slots
      for (let i = 1; i <= MANUAL_SAVE_SLOT_COUNT; i += 1) {
        const slotId = `slot_${i}`;
        const existing = saveMap[slotId];
        const row = h('div', {
          style:
            'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;' +
            'border-radius:6px;border:1px solid rgba(130,170,220,0.32);background:rgba(12,22,42,0.78);',
        });
        const info = h(
          'div',
          { style: 'flex:1;min-width:0;' },
          h(
            'div',
            { style: 'font-weight:700;font-size:13px;color:#f5d78e;' },
            existing ? `槽位 #${i}｜${existing.scenarioName}` : `槽位 #${i}｜（空）`,
          ),
          h(
            'div',
            { style: 'font-size:11.5px;opacity:0.82;margin-top:2px;' },
            existing
              ? `${existing.faction === 0 ? '帝國軍' : '同盟軍'} · ${existing.year}/${String(existing.month).padStart(2, '0')} · 帝${existing.empireRegions}:同${existing.allianceRegions} · ${existing.savedAt}`
              : '點擊右側按鈕將目前進度存入此槽位',
          ),
        );
        const saveBtn = h(
          'button',
          { type: 'button' },
          existing ? '覆蓋存入' : '存入此槽',
        ) as HTMLButtonElement;
        saveBtn.style.cssText =
          'padding:5px 11px;border-radius:4px;border:1px solid #f5d78e;cursor:pointer;' +
          'background:linear-gradient(180deg,#d9a441,#a6721a);color:#111;font-weight:700;font-size:12px;flex-shrink:0;';
        saveBtn.addEventListener('click', () => {
          const st = opts.currentState!;
          const fac = opts.currentFaction ?? 0;
          const entry = saveToLogh3Slot(
            slotId,
            `槽位 #${i}｜${st.scenarioName}`,
            st,
            fac,
          );
          opts.onSaved?.(entry);
          paint();
        });
        row.append(info, saveBtn);
        content.appendChild(row);
      }
    } else {
      // Load tab: show all saves (Ironman slots, autosave, and manual slots)
      const allSaves = listLogh3Saves();
      if (allSaves.length === 0) {
        content.appendChild(
          h(
            'div',
            { style: 'padding:20px;text-align:center;opacity:0.75;font-size:13px;' },
            '目前尚無任何存檔。',
          ),
        );
      } else {
        for (const entry of allSaves) {
          const row = h('div', {
            style:
              `display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;border-radius:6px;` +
              `border:1px solid ${entry.ironman ? 'rgba(248,113,113,0.55)' : 'rgba(130,170,220,0.32)'};` +
              `background:${entry.ironman ? 'rgba(54,18,28,0.68)' : 'rgba(12,22,42,0.78)'};`,
          });
          const badge = entry.ironman ? '🛡 鐵人 ' : entry.autosave ? '⏱ 自動 ' : '';
          const info = h(
            'div',
            { style: 'flex:1;min-width:0;' },
            h(
              'div',
              { style: `font-weight:700;font-size:13px;color:${entry.ironman ? '#fecaca' : '#f5d78e'};` },
              `${badge}${entry.label}`,
            ),
            h(
              'div',
              { style: 'font-size:11.5px;opacity:0.84;margin-top:2px;' },
              `${entry.faction === 0 ? '帝國軍' : '同盟軍'} · 宇宙曆 ${entry.year}/${String(entry.month).padStart(2, '0')}（第 ${entry.turn} 回合）· 帝${entry.empireRegions}:同${entry.allianceRegions}`,
            ),
            h('div', { style: 'font-size:10.5px;opacity:0.65;margin-top:1px;' }, `儲存時間：${entry.savedAt}`),
          );
          const btnWrap = h('div', { style: 'display:flex;gap:6px;flex-shrink:0;' });
          const loadBtn = h('button', { type: 'button' }, '讀取') as HTMLButtonElement;
          loadBtn.style.cssText =
            'padding:5px 12px;border-radius:4px;border:1px solid #f5d78e;cursor:pointer;' +
            'background:linear-gradient(180deg,#d9a441,#a6721a);color:#111;font-weight:700;font-size:12px;';
          loadBtn.addEventListener('click', () => {
            try {
              const st = deserializeLogh3Campaign(entry.payload);
              backdrop.remove();
              opts.onLoaded(st, entry.faction, entry);
            } catch {
              // ignore corrupt slot
            }
          });
          const delBtn = h('button', { type: 'button' }, '刪') as HTMLButtonElement;
          delBtn.style.cssText =
            'padding:5px 8px;border-radius:4px;border:1px solid rgba(248,113,113,0.45);cursor:pointer;' +
            'background:rgba(127,29,29,0.4);color:#fecaca;font-size:11.5px;';
          delBtn.addEventListener('click', () => {
            deleteLogh3SaveSlot(entry.id);
            paint();
          });
          btnWrap.append(loadBtn, delBtn);
          row.append(info, btnWrap);
          content.appendChild(row);
        }
      }
    }

    const closeBtn = h('button', { type: 'button' }, '關閉') as HTMLButtonElement;
    closeBtn.style.cssText =
      'padding:6px 16px;border-radius:5px;border:1px solid rgba(130,170,220,0.4);cursor:pointer;' +
      'background:rgba(20,36,64,0.88);color:#eef4ff;font-size:12px;';
    closeBtn.addEventListener('click', () => backdrop.remove());

    dialog.replaceChildren(
      headerRow,
      content,
      h('div', { style: 'display:flex;justify-content:flex-end;margin-top:4px;' }, closeBtn),
    );
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) backdrop.remove();
  });
  paint();
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);
  return backdrop;
}
