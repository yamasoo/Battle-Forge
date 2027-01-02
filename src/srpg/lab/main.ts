/**
 * 戰棋線試玩頁：章節選單 → 出擊準備（編成／裝備／商店）→ 開戰對話 → 戰鬥 → 戰果與結束對話。
 */
import { type Hex, fromTuple, hexCorners, hexKey, hexToPixel, parseHexKey, pixelToHex, threatRange } from '@battle-forge/hexgrid';
import {
  DUEL_COMMANDS,
  gateTargets,
  DUEL_COMMAND_NAMES,
  type DuelCommand,
  DuelSession,
  type FieldUnit,
  attackTargets,
  canDuel,
  duelSeed,
  forecast,
  isActive,
  moveOptions,
  occupantFor,
  runAiPhase,
  tacticOptions,
  unitTypeOf,
} from '@battle-forge/rtk-rules';
import {
  type ChapterReport,
  DIFFICULTIES,
  MODULE_INFO,
  SPIRITS,
  bondedWith,
  modulesOf,
  spiritsOf,
  type Difficulty,
  type Line,
  SLOTS,
  type SrpgBattle,
  type SrpgSave,
  type TreasureSlot,
  buy,
  canVisit,
  className,
  SAVE_FORMAT_VERSION,
  SAVE_SLOTS,
  type SuspendRecord,
  checkSave,
  createSrpgBattle,
  currentChapter,
  resumeBattle,
  suspendBattle,
  effectiveStats,
  equip,
  finishChapter,
  maxSp,
  maxTroops,
  moveOf,
  newSave,
  sell,
  buyItem,
  itemStock,
  itemTargets,
  itemsOf,
  sellItem,
  shopStock,
  srpgOf,
  suggestDeployment,
  validateDeployment,
} from '@battle-forge/srpg-rules';
import type { Command } from '@battle-forge/turnkit';
import { SPEEDS, autoToggles, bindAutoToggles, nextReady, readAuto, readSpeed, writeSpeed } from '../../rtk/fieldview/view.ts';
import { BgmPlayer, FIRE_OVERLAY_URL, type AnimatedSpriteAsset, type SpriteDirection, type TerrainPbrAsset, animatedSpriteFor, bgUrl, bgmFor, iconFor, loadedImage, playTacticalSfx, portraitUrl, setActiveAssetOverrides, sfxForAction, terrainHexUrl, unitSpriteUrl } from '../../shared/assets.ts';
import { type GridShape } from '../render3d/gridAdapter.ts';
import { Hd2dViewport } from '../render3d/hd2dRenderer.ts';
import { DEMO_PACK } from '../demo.ts';
import { readPlaytest } from '../playtestHandoff.ts';
import { loadPlaytestPack } from '../studio/model.ts';

/**
 * A single-file export carries its work in window.__BF_EMBEDDED_GAME__; ?custom=1 plays
 * the pack handed over by 戰棋工坊; otherwise the built-in demo.
 */
const embeddedGame = (window as unknown as { __BF_EMBEDDED_GAME__?: { kind: string; bundle: unknown } }).__BF_EMBEDDED_GAME__;
const embedded = embeddedGame?.kind === 'srpg' ? loadPlaytestPack(JSON.stringify(embeddedGame.bundle)) : null;
const custom =
  embedded ?? (new URLSearchParams(location.search).has('custom') ? loadPlaytestPack(await readPlaytest()) : null);
const pack = custom ?? DEMO_PACK;
/** Saves live per pack: three campaign slots plus one 中斷存檔 for a battle left part-way. */
const SAVE_KEY = embedded ? `bf.srpg.game.v1.${pack.id}` : custom ? `bf.srpg.save.v1.${pack.id}` : 'bf.srpg.save.v1';
const slotKey = (i: number) => `${SAVE_KEY}.slot${i}`;
const SUSPEND_KEY = `${SAVE_KEY}.suspend`;
const LAST_KEY = `${SAVE_KEY}.last`;
const SIZE = 26;
const PAD = 30;
const FILL: Record<string, string> = {
  plain: '#d9d2a6', grass: '#b8cf8a', forest: '#6f9a5b', mountain: '#9a8a74', river: '#6fa3c9',
  village: '#d6a77a', wall: '#55565c', gate: '#8a5a32', town: '#cfc6b0', castle: '#e3c66b',
};
const WEATHER = { sunny: '晴', cloudy: '陰', rain: '雨' } as const;
const WIND = ['東', '東北', '西北', '西', '西南', '東南'];
const REASON: Record<string, string> = { rout: '敵軍潰散', defeat: '擊破敵將', reach: '抵達目標', timeout: '時間到', lord_down: '劉備撤退' };
const SLOT_NAME: Record<TreasureSlot, string> = { weapon: '武器', horse: '坐騎', book: '書' };

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const offName = (id: string) => pack.officers[id]?.name ?? id;
const trName = (id: string) => pack.treasures[id]?.name ?? id;

migrateOldSave();
let slot = Number(readKey(LAST_KEY) ?? 1) || 1;
let notice = '';
let save: SrpgSave | null = loadSlot(slot);
let deploy: string[] = [];
let prepTab: 'deploy' | 'equip' | 'shop' = 'deploy';
let equipFor = '';
let battle: SrpgBattle | null = null;
let selected: string | null = null;
type Mode = { kind: 'attack' } | { kind: 'tactic'; tactic: string } | { kind: 'duel' } | { kind: 'gate' } | { kind: 'special' } | { kind: 'item'; item: string };
let mode: Mode = { kind: 'attack' };
let hover: Hex | null = null;
let showDanger = false;
let busy = false;
let scriptShown = 0;
let lastReport: { report: ChapterReport; lines: Line[] } | null = null;
let pickedDifficulty: Difficulty = 'normal';
let newSlot = 0;

/** Rule modules for the chapter being prepared or played (chapters can switch modules on or off). */
function curMods() {
  return modulesOf(pack, battle?.chapter ?? (save ? currentChapter(pack, save) : null));
}

function readKey(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function writeKey(k: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* storage full or blocked: the run still works in memory */
  }
}
/** Saves from before slots (one key) move into slot 1. */
function migrateOldSave() {
  const old = readKey(SAVE_KEY);
  if (old && !readKey(slotKey(1))) writeKey(slotKey(1), old);
  if (old) writeKey(SAVE_KEY, null);
}
function peekSlot(i: number): SrpgSave | null {
  try {
    const s = JSON.parse(readKey(slotKey(i)) ?? 'null') as SrpgSave | null;
    return s && s.packId === pack.id ? s : null;
  } catch {
    return null;
  }
}
/** Read a slot and fit it to the current pack; anything the pack lost is skipped with a notice. */
function loadSlot(i: number): SrpgSave | null {
  const raw = peekSlot(i);
  if (!raw) return null;
  try {
    const r = checkSave(pack, raw);
    if (r.warnings.length) notice = `存檔 ${i}：${r.warnings.join('；')}`;
    return r.save;
  } catch (err) {
    notice = `存檔 ${i} 無法讀取：${(err as Error).message}`;
    return null;
  }
}
function storeSave() {
  if (!save) return;
  save = { ...save, formatVersion: SAVE_FORMAT_VERSION, savedAt: Date.now() };
  writeKey(slotKey(slot), JSON.stringify(save));
  writeKey(LAST_KEY, String(slot));
}
function readSuspend(): SuspendRecord | null {
  try {
    const r = JSON.parse(readKey(SUSPEND_KEY) ?? 'null') as SuspendRecord | null;
    return r && r.packId === pack.id ? r : null;
  } catch {
    return null;
  }
}
const clearSuspend = () => writeKey(SUSPEND_KEY, null);
const when = (t?: number) => (t ? new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
function slotSummary(s: SrpgSave) {
  const ch = currentChapter(pack, s);
  return `${ch ? esc(ch.title) : '<span class="good">已全部通關</span>'}　金 ${s.gold}　${DIFFICULTIES[s.difficulty ?? 'normal'].name}${s.ironman ? '　<span class="warn">鐵人</span>' : ''}　<span class="muted">${when(s.savedAt)}</span>`;
}

const bgm = new BgmPlayer();
function show(id: 'title' | 'prep' | 'battle' | 'result') {
  setActiveAssetOverrides({
    backgrounds: pack.customBackgrounds,
    terrains: pack.customTerrains,
    icons: pack.customIcons,
    animatedSprites: pack.animatedSprites as Record<string, AnimatedSpriteAsset> | undefined,
    portraits: pack.expressionPortraits,
    terrainPbr: pack.terrainPbr as Record<string, TerrainPbrAsset> | undefined,
  });
  if (id === 'title') bgm.play(bgmFor(pack.bgm, 'menu'));
  else if (id === 'prep') bgm.play(bgmFor(pack.bgm, 'prep'));
  else if (id === 'battle' && battle) {
    const own = battle.chapter.bgm;
    // The last chapter (or a survive-the-onslaught chapter) gets the 決戰 track.
    const boss = battle.chapter === pack.chapters[pack.chapters.length - 1] || battle.chapter.objective.kind === 'survive';
    bgm.play(own === 'none' ? null : own || bgmFor(pack.bgm, boss ? 'boss' : 'battle'));
  }
  for (const s of ['title', 'prep', 'battle', 'result']) $(`#${s}-screen`).hidden = s !== id;
  if (id === 'title') {
    const el = $('#title-screen');
    el.style.backgroundImage = `linear-gradient(rgba(18,20,26,0.72), rgba(18,20,26,0.88)), url('${bgUrl('srpg_title_bg')}')`;
    el.style.backgroundSize = 'cover';
    el.style.backgroundPosition = 'center';
    el.style.borderRadius = '10px';
    el.style.padding = '12px';
  } else if (id === 'prep') {
    const el = $('#prep-screen');
    el.style.backgroundImage = `linear-gradient(rgba(18,20,26,0.78), rgba(18,20,26,0.92)), url('${bgUrl('srpg_prep_bg')}')`;
    el.style.backgroundSize = 'cover';
    el.style.backgroundPosition = 'center';
    el.style.borderRadius = '10px';
    el.style.padding = '12px';
  }
  if (id !== 'battle') {
    $('#status').textContent = '';
    $('#hud').textContent = save ? `金 ${save.gold}　${DIFFICULTIES[save.difficulty ?? 'normal'].name}${save.ironman ? '　鐵人模式' : ''}` : '';
  }
}

// ---------------- dialogue ----------------

let talkQueue: Line[] = [];
let talkDone: (() => void) | null = null;
function talk(lines: Line[], done?: () => void) {
  talkQueue = [...lines];
  talkDone = done ?? null;
  nextLine();
}
function nextLine() {
  const box = $('#talk');
  const line = talkQueue.shift();
  if (!line) {
    box.hidden = true;
    const d = talkDone;
    talkDone = null;
    d?.();
    return;
  }
  box.hidden = false;
  const face = line.speaker ? portraitUrl(pack.officers[line.speaker], line.mood) : null;
  box.innerHTML = `<div class="talk-box" style="background-image:linear-gradient(rgba(18,20,26,0.76),rgba(18,20,26,0.9)),url('${bgUrl('srpg_dialogue_bg')}');background-size:cover;background-position:center">${face ? `<img class="face" src="${face}" alt="" onerror="this.remove()">` : ''}<div class="who">${line.speaker ? esc(offName(line.speaker)) : '&nbsp;'}</div><div class="text">${esc(line.text)}</div><div class="next">點一下或按 Enter 繼續 ▸（Esc 全部略過）</div></div>`;
}
$('#talk').addEventListener('click', nextLine);

// ---------------- title ----------------

function renderTitle() {
  show('title');
  const suspend = readSuspend();
  if (newSlot < 1) newSlot = Array.from({ length: SAVE_SLOTS }, (_, k) => k + 1).find((i) => !peekSlot(i)) ?? slot;
  $('#title-screen').innerHTML = `
    <div class="card"><p class="big">${esc(pack.name)}</p>${custom && !embedded ? '<p class="warn">戰棋工坊試玩中（進度與示範分開保存）</p>' : ''}
      <p class="muted">英傑傳式戰棋：武將帶兵、兵力即血量、等級與兵種三階升級、計策耗策略點、寶物三格。三國線的六角格、兵種相剋、火計與一騎討直接沿用。</p></div>
    ${notice ? `<div class="card warn">${esc(notice)}</div>` : ''}
    ${suspend ? `<div class="card"><h2>中斷的戰鬥</h2><p>存檔 ${suspend.slot}：${esc(pack.chapters.find((c) => c.id === suspend.chapterId)?.title ?? suspend.chapterId)}　第 ${suspend.turn} 回合　<span class="muted">${when(suspend.savedAt)}</span></p>
      <div class="buttons"><button class="primary" data-go="resume">繼續戰鬥</button><button data-go="drop-suspend">放棄這一戰</button></div>
      <p class="muted" style="font-size:13px">${suspend.save.ironman ? '鐵人模式：讀取後這份中斷存檔就會刪除。' : '戰鬥結束或放棄後，這份中斷存檔才會刪除。'}</p></div>` : ''}
    <div class="card"><h2>存檔</h2><table class="slots"><tbody>${Array.from({ length: SAVE_SLOTS }, (_, k) => {
      const i = k + 1;
      const s = peekSlot(i);
      return `<tr class="${i === slot ? 'on' : ''}"><td>存檔 ${i}</td><td>${s ? slotSummary(s) : '<span class="muted">空</span>'}</td>
        <td class="buttons">${s ? `<button data-go="continue" data-slot="${i}" ${currentChapter(pack, s) ? '' : 'disabled'}>繼續</button><button data-go="delete" data-slot="${i}">刪除</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>
    <div class="card"><h2>新遊戲</h2>
      <div class="row-choice">存到：${Array.from({ length: SAVE_SLOTS }, (_, k) => `<label><input type="radio" name="newslot" value="${k + 1}" ${k + 1 === newSlot ? 'checked' : ''}> 存檔 ${k + 1}${peekSlot(k + 1) ? '（覆蓋）' : ''}</label>`).join('　')}</div>
      <div class="row-choice">難易度：${(Object.keys(DIFFICULTIES) as Difficulty[])
        .map((d) => `<label><input type="radio" name="difficulty" value="${d}" ${d === pickedDifficulty ? 'checked' : ''}> ${DIFFICULTIES[d].name}</label>`)
        .join('　')}</div>
      <p class="muted" style="font-size:13px">每一章在任何難易度都打得過；難易度只改敵軍的等級（±2）、統率／武力／智力（±4）與兵力（簡單 85%、困難 115%）。</p>
      <div class="buttons">
        <button data-go="new-casual" ${peekSlot(newSlot) ? '' : 'class="primary"'}>新遊戲・休閒</button>
        <button data-go="new-ironman">新遊戲・鐵人</button>
      </div>
      <p class="muted" style="font-size:13px">休閒：兵力歸零的武將撤退，下一章回來。鐵人：兵力歸零就永久陣亡（劉備撤退一律敗北）。章節之間自動存檔。</p></div>
    <div class="card"><h2>章節</h2><ul class="chapters">${pack.chapters
      .map((c, i) => {
        const won = save?.history.some((h) => h.chapter === c.id && h.result === 'win');
        return `<li><span class="t">${esc(c.title)}</span><span class="muted">${esc(c.summary)}</span><span>${won ? '<span class="good">✓</span>' : save && i === save.chapter ? '<span class="warn">▶</span>' : ''}</span></li>`;
      })
      .join('')}</ul></div>`;
}

$('#title-screen').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.name === 'difficulty') pickedDifficulty = el.value as Difficulty;
  if (el.name === 'newslot') {
    newSlot = Number(el.value);
    renderTitle();
  }
});
$('#title-screen').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
  const go = btn?.dataset.go;
  if (!go) return;
  notice = '';
  const at = Number(btn!.dataset.slot ?? 0);
  if (go === 'delete') {
    if (!confirm(`刪除存檔 ${at}？`)) return;
    writeKey(slotKey(at), null);
    if (readSuspend()?.slot === at) clearSuspend();
    if (at === slot) save = null;
    return renderTitle();
  }
  if (go === 'drop-suspend') {
    if (!confirm('放棄這一戰？進度回到這一戰開始前。')) return;
    clearSuspend();
    return renderTitle();
  }
  if (go === 'resume') return resumeSuspended();
  if (go === 'continue') {
    slot = at;
    save = loadSlot(at);
    if (!save) return renderTitle();
    writeKey(LAST_KEY, String(slot));
    if (notice) alert(notice);
  }
  if (go.startsWith('new')) {
    if (peekSlot(newSlot) && !confirm(`存檔 ${newSlot} 已有進度，開新遊戲會覆蓋，確定？`)) return;
    slot = newSlot;
    if (readSuspend()?.slot === slot) clearSuspend();
    save = newSave(pack, { ironman: go === 'new-ironman', difficulty: pickedDifficulty });
    storeSave();
  }
  openPrep();
});

// ---------------- prep: deploy / equip / shop ----------------

function openPrep() {
  if (!save) return renderTitle();
  const ch = currentChapter(pack, save);
  if (!ch) return renderTitle();
  deploy = suggestDeployment(save, ch);
  // Default 軍師: the cleverest deployed officer.
  if (curMods().strategist.on && (!save.strategist || !deploy.includes(save.strategist))) {
    const best = [...deploy].sort((a, b) => effectiveStats(pack, save!.roster.find((r) => r.officerId === b)!).int - effectiveStats(pack, save!.roster.find((r) => r.officerId === a)!).int)[0];
    if (best) save = { ...save, strategist: best };
  }
  equipFor = save.roster.find((r) => r.status === 'ok')?.officerId ?? '';
  prepTab = 'deploy';
  renderPrep();
}

function statLine(r: SrpgSave['roster'][number]) {
  const st = effectiveStats(pack, r);
  return { st, troops: maxTroops(pack, r), sp: maxSp(pack, r), move: moveOf(pack, r) };
}

function renderPrep() {
  show('prep');
  const s = save!;
  const ch = currentChapter(pack, s)!;
  const errs = validateDeployment(pack, s, ch, deploy);
  const cap = Math.min(ch.deployCap, ch.starts.length);
  const left = `<div class="card"><h2>${esc(ch.title)}</h2><p class="muted">${esc(ch.summary)}</p>
      <p class="warn">${esc(ch.objectiveText)}</p>
      <p>出擊上限 ${cap} 人・時限 ${ch.maxDays} 回合${ch.ironman || s.ironman ? '・<span class="bad">鐵人</span>' : ''}</p>
      <p>金 ${s.gold}　輸送隊 ${s.inventory.length} 件</p>
      ${errs.length ? `<p class="bad">${errs.map(esc).join('<br>')}</p>` : ''}
      <div class="buttons"><button class="primary" data-prep="start" ${errs.length ? 'disabled' : ''}>出陣 ▶</button><button data-prep="title">章節選單</button></div></div>`;
  let body = '';
  if (prepTab === 'deploy') {
    const mods = curMods();
    const advisorRow = mods.strategist.on
      ? `<p>軍師：<select data-strategist>${['', ...deploy].map((id) => `<option value="${id}" ${id === (s.strategist ?? '') ? 'selected' : ''}>${id ? esc(offName(id)) : '（不指定）'}</option>`).join('')}</select>
         <span class="muted">軍師在場時，全軍都能用軍師會的計策。</span></p>`
      : '';
    const onMods = (Object.keys(MODULE_INFO) as Array<keyof typeof MODULE_INFO>).filter((k) => mods[k].on);
    body = `<p class="muted">勾選出擊武將（${deploy.length}／${cap}）。${ch.forced.map(offName).join('、')}必須出擊。</p>
      ${onMods.length ? `<p class="muted" style="font-size:12px">啟用的規則：${onMods.map((k) => `<b>${MODULE_INFO[k].name}</b>（${MODULE_INFO[k].text}）`).join('　')}</p>` : ''}${advisorRow}
      <table><thead><tr><th></th><th>武將</th><th>兵種</th><th class="num">Lv</th><th>EXP</th><th class="num">兵力</th><th class="num">統</th><th class="num">武</th><th class="num">智</th><th class="num">策略</th><th class="num">移動</th></tr></thead><tbody>${s.roster
        .map((r) => {
          const x = statLine(r);
          const dead = r.status === 'dead';
          const forced = ch.forced.includes(r.officerId);
          return `<tr class="${dead ? 'dead' : ''}"><td><input type="checkbox" data-deploy="${r.officerId}" ${deploy.includes(r.officerId) ? 'checked' : ''} ${dead || forced ? 'disabled' : ''}></td>
            <td>${esc(offName(r.officerId))}${forced ? ' <span class="warn">必</span>' : ''}${dead ? '（陣亡）' : ''}${
              curMods().bonds.on && bondedWith(pack, r.officerId).length ? ` <span class="muted" title="羈絆">♥${bondedWith(pack, r.officerId).map(offName).join('・')}</span>` : ''
            }${curMods().favoredTerrain.on && pack.favored?.[r.officerId]?.length ? ` <span class="muted" title="得意地形">⛰${pack.favored[r.officerId].map((t) => pack.terrains[t]?.name ?? t).join('・')}</span>` : ''}</td><td>${esc(className(pack, r.classId))}</td>
            <td class="num">${r.level}</td><td><span class="bar"><span style="width:${r.exp}%"></span></span></td>
            <td class="num">${x.troops}</td><td class="num">${x.st.lead}</td><td class="num">${x.st.war}</td><td class="num">${x.st.int}</td><td class="num">${x.sp}</td><td class="num">${x.move}</td></tr>`;
        })
        .join('')}</tbody></table>`;
  } else if (prepTab === 'equip') {
    const r = s.roster.find((x) => x.officerId === equipFor);
    body = `<div class="buttons" style="margin-bottom:8px">${s.roster
      .filter((x) => x.status === 'ok')
      .map((x) => `<button data-equipfor="${x.officerId}" class="${x.officerId === equipFor ? 'on' : ''}">${esc(offName(x.officerId))}</button>`)
      .join('')}</div>${
      r
        ? `<table><thead><tr><th>格</th><th>裝備中</th><th>換成（輸送隊）</th></tr></thead><tbody>${SLOTS.map((slot) => {
            const cur = r.treasures[slot];
            const curIc = cur ? iconFor(cur, trName(cur)) : null;
            const opts = [...new Set(s.inventory.filter((id) => pack.treasures[id]?.slot === slot))];
            return `<tr><td>${SLOT_NAME[slot]}</td><td>${cur ? `${curIc ? `<img src="${curIc}" alt="" style="width:20px;height:20px;vertical-align:middle;margin-right:4px;border-radius:3px" onerror="this.remove()">` : ''}${esc(trName(cur))} <span class="muted">${esc(pack.treasures[cur]?.description ?? '')}</span>` : '<span class="muted">—</span>'}</td>
              <td><select data-equip="${slot}"><option value="">（不換）</option>${cur ? '<option value="-">卸下</option>' : ''}${opts.map((id) => `<option value="${id}">${esc(trName(id))}：${esc(pack.treasures[id].description ?? '')}</option>`).join('')}</select></td></tr>`;
          }).join('')}</tbody></table>
          <p class="muted">換裝備後能力會立即反映在出擊表。</p>`
        : ''
    }`;
  } else {
    const stock = shopStock(pack, s);
    const inv = [...new Set(s.inventory)];
    const icTag = (id: string, name: string) => {
      const u = iconFor(id, name);
      return u ? `<img src="${u}" alt="" style="width:18px;height:18px;vertical-align:middle;margin-right:4px;border-radius:3px" onerror="this.remove()">` : '';
    };
    body = `<h3>軍需商店</h3>${
      stock.length
        ? `<table><tbody>${stock.map((id) => `<tr><td>${icTag(id, trName(id))}${esc(trName(id))}</td><td class="muted">${esc(pack.treasures[id].description ?? '')}</td><td class="num">${pack.treasures[id].price} 金</td><td><button data-buy="${id}" ${s.gold < (pack.treasures[id].price ?? 0) ? 'disabled' : ''}>買</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">這一章之前沒有商人。</p>'
    }<h3 style="margin-top:12px">道具</h3><table><tbody>${itemStock(pack)
      .map((id) => {
        const it = itemsOf(pack)[id];
        const have = s.items?.[id] ?? 0;
        return `<tr><td>${icTag(id, it.name)}${esc(it.name)}${have ? ` <span class="muted">持有 ${have}</span>` : ''}</td><td class="muted">${esc(it.text)}</td><td class="num">${it.price} 金</td><td><button data-buyitem="${id}" ${s.gold < (it.price ?? 0) ? 'disabled' : ''}>買</button> <button data-sellitem="${id}" ${have ? '' : 'disabled'}>賣</button></td></tr>`;
      })
      .join('')}</tbody></table><p class="muted" style="font-size:13px">戰場上選部隊 →「道具」→ 點自己或相鄰友軍使用，會用掉這支部隊的行動。打贏時用掉的才算數，敗北重打不會扣。</p><h3 style="margin-top:12px">輸送隊</h3>${
      inv.length
        ? `<table><tbody>${inv.map((id) => `<tr><td>${icTag(id, trName(id))}${esc(trName(id))} ×${s.inventory.filter((x) => x === id).length}</td><td class="muted">${esc(pack.treasures[id]?.description ?? '')}</td><td class="num">${Math.floor((pack.treasures[id]?.price ?? 0) * pack.rules.sellRate)} 金</td><td><button data-sell="${id}">賣</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">空的。</p>'
    }`;
  }
  $('#prep-screen').innerHTML = `${left}<div class="card"><div class="tabs">${(
    [
      ['deploy', '出擊編成'],
      ['equip', '寶物裝備'],
      ['shop', '商店・輸送隊'],
    ] as const
  )
    .map(([id, l]) => `<button data-tab="${id}" class="${prepTab === id ? 'on' : ''}">${l}</button>`)
    .join('')}</div>${body}</div>`;
}

$('#prep-screen').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const el = t.closest<HTMLElement>('[data-tab],[data-prep],[data-equipfor],[data-buy],[data-sell],[data-buyitem],[data-sellitem]');
  if (!el) return;
  try {
    if (el.dataset.tab) prepTab = el.dataset.tab as typeof prepTab;
    else if (el.dataset.equipfor) equipFor = el.dataset.equipfor;
    else if (el.dataset.buy) (save = buy(pack, save!, el.dataset.buy)), storeSave();
    else if (el.dataset.sell) (save = sell(pack, save!, el.dataset.sell)), storeSave();
    else if (el.dataset.buyitem) (save = buyItem(pack, save!, el.dataset.buyitem)), storeSave();
    else if (el.dataset.sellitem) (save = sellItem(pack, save!, el.dataset.sellitem)), storeSave();
    else if (el.dataset.prep === 'title') return renderTitle();
    else if (el.dataset.prep === 'start') return startBattle();
  } catch (err) {
    alert(err instanceof Error ? err.message : String(err));
  }
  renderPrep();
});
$('#prep-screen').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  if (el.dataset.deploy) {
    const id = el.dataset.deploy;
    deploy = (el as HTMLInputElement).checked ? [...deploy, id] : deploy.filter((x) => x !== id);
  } else if (el.dataset.strategist !== undefined) {
    save = { ...save!, strategist: el.value || undefined };
    storeSave();
  } else if (el.dataset.equip && el.value) {
    try {
      save = equip(pack, save!, equipFor, el.dataset.equip as TreasureSlot, el.value === '-' ? null : el.value);
      storeSave();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }
  renderPrep();
});

// ---------------- battle ----------------

const canvas = $<HTMLCanvasElement>('#map');
const g = canvas.getContext('2d')!;
let origin = { x: 0, y: 0 };
const unitFacing = new Map<string, SpriteDirection>();
let walkAnim: { unitId: string; fromKey: string; toKey: string; from: { x: number; y: number }; to: { x: number; y: number }; start: number; dur: number } | null = null;
let animRaf = 0;
let lastAnimTick = 0;
let use3d = false;
let hd2d: Hd2dViewport | null = null;
function dirFromDelta(dx: number, dy: number): SpriteDirection {
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'back' : 'front';
}
function hasAnimatedSprites(): boolean {
  if (!battle) return false;
  const s = S();
  const x = srpgOf(s);
  return s.units.some((u) => isActive(u) && !!animatedSpriteFor(x.officerOf[u.id] ?? u.officerId, u.unitType));
}
function ensureAnimLoop() {
  if (animRaf) return;
  const tick = (now: number) => {
    animRaf = 0;
    if (!battle) return;
    if (walkAnim && now - walkAnim.start >= walkAnim.dur) walkAnim = null;
    if (walkAnim || (hasAnimatedSprites() && now - lastAnimTick >= 140)) {
      lastAnimTick = now;
      draw();
    }
    if (walkAnim || hasAnimatedSprites()) animRaf = requestAnimationFrame(tick);
  };
  animRaf = requestAnimationFrame(tick);
}
const B = () => battle!;
const S = () => B().engine.state;
const C = () => B().ctx;

function startBattle() {
  const ch = currentChapter(pack, save!)!;
  battle = createSrpgBattle(pack, save!, ch, deploy, ch.seed);
  selected = null;
  mode = { kind: 'attack' };
  busy = false;
  scriptShown = 0;
  layout();
  show('battle');
  draw();
  talk(ch.before, () => flushScript(() => (B().engine.ctMode ? afterCtStep() : undefined)));
}

/** Rebuild the suspended battle from its log and carry on from where it was left. */
function resumeSuspended() {
  const rec = readSuspend();
  if (!rec) return renderTitle();
  const b = resumeBattle(pack, rec);
  if (!b) {
    clearSuspend();
    notice = '這份中斷存檔和目前的作品內容對不上（作品改過了），已刪除。';
    return renderTitle();
  }
  slot = rec.slot;
  save = rec.save;
  writeKey(LAST_KEY, String(slot));
  if (rec.save.ironman) clearSuspend();
  battle = b;
  deploy = [...rec.deploy];
  selected = null;
  mode = { kind: 'attack' };
  busy = false;
  scriptShown = srpgOf(S()).script.length;
  layout();
  show('battle');
  draw();
  if (S().outcome) return finishBattle();
  if (B().engine.ctMode) afterCtStep();
  else if (B().engine.activeSide !== 'player') enemyTurn();
}

function layout() {
  const all = C().grid.allHexes().map((h) => hexToPixel(h, SIZE));
  const minX = Math.min(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  canvas.width = Math.ceil(Math.max(...all.map((p) => p.x)) - minX + SIZE * 2 + PAD * 2);
  canvas.height = Math.ceil(Math.max(...all.map((p) => p.y)) - minY + SIZE * 2 + PAD * 2);
  origin = { x: PAD + SIZE - minX, y: PAD + SIZE - minY };
}
const toScreen = (h: Hex) => {
  const p = hexToPixel(h, SIZE);
  return { x: p.x + origin.x, y: p.y + origin.y };
};
function hexPath(h: Hex, inset = 0) {
  const c = hexToPixel(h, SIZE);
  const inner = hexToPixel(h, SIZE - inset);
  g.beginPath();
  hexCorners(h, SIZE - inset).forEach((p, i) => {
    const x = p.x - inner.x + c.x + origin.x;
    const y = p.y - inner.y + c.y + origin.y;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  });
  g.closePath();
}
function fillHex(h: Hex, color: string) {
  hexPath(h);
  g.fillStyle = color;
  g.fill();
}
function text(t: string, x: number, y: number, color: string, font: string) {
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(t, x, y);
}

const sel = () => (selected ? B().engine.unit(selected) : undefined);
function canControl(u: FieldUnit | undefined): u is FieldUnit {
  return !!u && isActive(u) && u.side === 'player' && !u.acted && B().engine.activeSide === 'player' && !S().outcome && !busy;
}
function targets(u: FieldUnit): Set<string> {
  const s = S();
  if (mode.kind === 'attack' || mode.kind === 'special') return u.morale < C().cfg.moraleFloor ? new Set() : new Set(attackTargets(C(), s, u).map((t) => t.pos));
  if (mode.kind === 'duel') return new Set(s.units.filter((t) => canDuel(s, u, t)).map((t) => t.pos));
  if (mode.kind === 'gate') return new Set(gateTargets(C(), s, u));
  if (mode.kind === 'item') {
    const item = mode.item;
    return new Set(
      itemTargets(s, u)
        .filter((id) => B().rules.canAct!(s, u, 'item', id, { item }))
        .map((id) => s.units.find((o) => o.id === id)!.pos),
    );
  }
  const id = mode.tactic;
  return new Set(tacticOptions(C(), s, u).find((o) => o.tactic.id === id)?.targets ?? []);
}

function villagesLeft(): string[] {
  const ch = B().chapter;
  const x = srpgOf(S());
  return (ch.villages ?? []).map((v) => hexKey(fromTuple(v.hex))).filter((k) => !x.visited.includes(k) && !save!.visited.includes(`${ch.id}:${k}`));
}

function draw() {
  if (!battle) return;
  const s = S();
  const grid = C().grid;
  g.clearRect(0, 0, canvas.width, canvas.height);
  for (const h of grid.allHexes()) {
    const id = grid.terrainIdAt(h) ?? 'plain';
    const k = hexKey(h);
    const broken = id === 'gate' && (s.extra.gates[k] ?? 0) <= 0;
    hexPath(h);
    g.fillStyle = broken ? '#b9a27f' : (FILL[id] ?? '#d9d2a6');
    g.fill();
    const tile = loadedImage(terrainHexUrl(id, broken), draw);
    if (tile) {
      const p = toScreen(h);
      g.save();
      hexPath(h);
      g.clip();
      g.drawImage(tile, p.x - SIZE, p.y - SIZE, SIZE * 2, SIZE * 2);
      g.restore();
    }
    hexPath(h);
    g.strokeStyle = 'rgba(0,0,0,0.22)';
    g.lineWidth = 1;
    g.stroke();
  }
  for (const k of villagesLeft()) {
    hexPath(parseHexKey(k), 3);
    g.strokeStyle = '#e3b22b';
    g.lineWidth = 3;
    g.stroke();
  }
  const o = B().chapter.objective;
  if (o.kind === 'reach') {
    hexPath(fromTuple(o.hex), 4);
    g.setLineDash([4, 3]);
    g.strokeStyle = '#ffd24a';
    g.lineWidth = 2;
    g.stroke();
    g.setLineDash([]);
  }
  const fireImg = loadedImage(FIRE_OVERLAY_URL, draw);
  for (const k of Object.keys(s.extra.fires)) {
    const h = parseHexKey(k);
    fillHex(h, fireImg ? 'rgba(255,110,20,0.25)' : 'rgba(255,110,20,0.55)');
    if (fireImg) {
      const p = toScreen(h);
      g.save();
      hexPath(h);
      g.clip();
      g.drawImage(fireImg, p.x - SIZE, p.y - SIZE, SIZE * 2, SIZE * 2);
      g.restore();
    }
  }
  if (showDanger) {
    const foes = s.units.filter((u) => isActive(u) && u.side !== 'player');
    const zone = threatRange(
      grid,
      foes.map((u) => {
        const t = unitTypeOf(C(), u);
        return { pos: parseHexKey(u.pos), move: t.move, moveType: t.moveType, minRange: t.minRange, maxRange: t.maxRange, unit: u };
      }),
      (t) => occupantFor(s, t.unit.side, t.unit.id),
    );
    for (const k of zone) {
      hexPath(parseHexKey(k), 3);
      g.strokeStyle = 'rgba(200,30,60,0.75)';
      g.lineWidth = 2;
      g.stroke();
    }
  }
  const u = sel();
  if (canControl(u)) {
    if (s.pendingMove?.unitId !== u.id) for (const h of moveOptions(C(), s, u).destinations) fillHex(h, 'rgba(40,90,220,0.30)');
    const color = mode.kind === 'item' ? 'rgba(60,180,90,0.5)' : mode.kind === 'special' ? 'rgba(255,120,0,0.55)' : mode.kind === 'tactic' ? 'rgba(150,60,200,0.45)' : mode.kind === 'duel' ? 'rgba(255,200,40,0.55)' : mode.kind === 'gate' ? 'rgba(160,100,40,0.6)' : 'rgba(220,40,40,0.45)';
    for (const k of targets(u)) fillHex(parseHexKey(k), color);
  }
  if (hover && grid.inBounds(hover)) {
    hexPath(hover);
    g.strokeStyle = '#fff';
    g.lineWidth = 2.5;
    g.stroke();
  }
  for (const [k, hp] of Object.entries(s.extra.gates)) {
    const p = toScreen(parseHexKey(k));
    text(hp > 0 ? `門${hp}` : '門破', p.x, p.y, '#fff', 'bold 11px sans-serif');
  }
  for (const k of Object.keys(s.extra.fires)) {
    const p = toScreen(parseHexKey(k));
    text('火', p.x, p.y - SIZE * 0.5, '#fff3c4', 'bold 12px sans-serif');
  }
  const x = srpgOf(s);
  for (const c of x.chants ?? []) {
    const h = parseHexKey(c.target);
    hexPath(h, 2);
    g.setLineDash([3, 3]);
    g.strokeStyle = B().engine.unit(c.caster)?.side === 'player' ? '#7fb0ff' : '#ff5a3c';
    g.lineWidth = 3;
    g.stroke();
    g.setLineDash([]);
    const p = toScreen(h);
    text('詠', p.x + SIZE * 0.55, p.y + SIZE * 0.45, '#fff', 'bold 11px sans-serif');
  }
  for (const unit of s.units) {
    if (!isActive(unit)) continue;
    let p = toScreen(parseHexKey(unit.pos));
    if (walkAnim && walkAnim.unitId === unit.id) {
      const t = Math.min(1, (performance.now() - walkAnim.start) / walkAnim.dur);
      p = { x: walkAnim.from.x + (walkAnim.to.x - walkAnim.from.x) * t, y: walkAnim.from.y + (walkAnim.to.y - walkAnim.from.y) * t };
    }
    const ctActive = B().engine.ctMode && s.ct?.active === unit.id;
    const done = unit.acted && unit.side === B().engine.activeSide && !B().engine.ctMode;
    const base = unit.side === 'player' ? '#2f5fb3' : unit.side === 'ally' ? '#2f9a5f' : '#b33a2f';
    const ringFill = done ? 'rgba(100,100,100,0.22)' : unit.side === 'player' ? 'rgba(47,95,179,0.22)' : unit.side === 'ally' ? 'rgba(47,154,95,0.22)' : 'rgba(179,58,47,0.22)';
    const officerId = x.officerOf[unit.id] ?? unit.officerId;
    const animSpec = animatedSpriteFor(officerId, unit.unitType);
    const animSheet = animSpec ? loadedImage(animSpec.albedoUrl, () => { draw(); ensureAnimLoop(); }) : null;
    // Map sprite: 4-dir animated comfy-deck sprite first, else static class sprite, else glyph disc.
    const sprite = !animSheet ? loadedImage(unitSpriteUrl(C().data.unitTypes[unit.unitType]), draw) : null;
    if (animSpec && animSheet) {
      ensureAnimLoop();
      g.beginPath();
      g.ellipse(p.x, p.y + SIZE * 0.42, SIZE * 0.48, SIZE * 0.2, 0, 0, Math.PI * 2);
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.fill();
      g.beginPath();
      g.arc(p.x, p.y, SIZE * 0.56, 0, Math.PI * 2);
      g.fillStyle = ringFill;
      g.fill();
      g.lineWidth = unit.id === selected || ctActive ? 3.5 : unit.commander ? 2.5 : 2;
      g.strokeStyle = unit.id === selected ? '#ffd24a' : ctActive ? '#ffffff' : unit.commander ? '#f3e2a0' : done ? '#8a8a8a' : base;
      g.stroke();
      const dir = unitFacing.get(unit.id) ?? 'front';
      const rowIdx = Math.max(0, animSpec.rows.indexOf(dir));
      const walking = walkAnim?.unitId === unit.id || (unit.id === selected && !done);
      const play = animSpec.playOrder.length ? animSpec.playOrder : [0, 1, 2, 1];
      const colIdx = walking ? play[Math.floor(performance.now() / (animSpec.frameMs || 160)) % play.length] : 1;
      const [cw, ch] = animSpec.cell;
      const scale = (SIZE * 1.85) / ch;
      const dw = cw * scale;
      const dh = ch * scale;
      const footY = (animSpec.foot || ch * 0.9375) * scale;
      g.save();
      g.imageSmoothingEnabled = false;
      if (done) g.filter = 'grayscale(1) brightness(0.8)';
      g.drawImage(animSheet, colIdx * cw, rowIdx * ch, cw, ch, p.x - dw / 2, p.y + SIZE * 0.42 - footY, dw, dh);
      g.restore();
      g.save();
      g.font = 'bold 11px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(unit.glyph, p.x + SIZE * 0.52, p.y + SIZE * 0.3);
      g.fillStyle = '#fff';
      g.fillText(unit.glyph, p.x + SIZE * 0.52, p.y + SIZE * 0.3);
      g.restore();
    } else if (sprite) {
      // Subtle foot shadow + translucent faction base ring so transparent sprites stand directly on terrain.
      g.beginPath();
      g.ellipse(p.x, p.y + SIZE * 0.42, SIZE * 0.48, SIZE * 0.2, 0, 0, Math.PI * 2);
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.fill();
      g.beginPath();
      g.arc(p.x, p.y, SIZE * 0.56, 0, Math.PI * 2);
      g.fillStyle = ringFill;
      g.fill();
      g.lineWidth = unit.id === selected || ctActive ? 3.5 : unit.commander ? 2.5 : 2;
      g.strokeStyle = unit.id === selected ? '#ffd24a' : ctActive ? '#ffffff' : unit.commander ? '#f3e2a0' : done ? '#8a8a8a' : base;
      g.stroke();
      g.save();
      if (done) g.filter = 'grayscale(1) brightness(0.8)';
      const k = (SIZE * 1.48) / Math.max(sprite.naturalWidth, sprite.naturalHeight);
      g.drawImage(sprite, p.x - (sprite.naturalWidth * k) / 2, p.y - (sprite.naturalHeight * k) / 2 - 2, sprite.naturalWidth * k, sprite.naturalHeight * k);
      g.restore();
      g.save();
      g.font = 'bold 11px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(unit.glyph, p.x + SIZE * 0.52, p.y + SIZE * 0.3);
      g.fillStyle = '#fff';
      g.fillText(unit.glyph, p.x + SIZE * 0.52, p.y + SIZE * 0.3);
      g.restore();
    } else {
      g.beginPath();
      g.arc(p.x, p.y, SIZE * 0.62, 0, Math.PI * 2);
      g.fillStyle = done ? '#7a7a7a' : base;
      g.fill();
      g.lineWidth = unit.id === selected || ctActive ? 3.5 : unit.commander ? 2.5 : 1.5;
      g.strokeStyle = unit.id === selected ? '#ffd24a' : ctActive ? '#ffffff' : unit.commander ? '#f3e2a0' : '#1b1b1b';
      g.stroke();
      text(unit.glyph, p.x, p.y - 1, '#fff', 'bold 15px "Noto Sans TC", "Microsoft JhengHei", sans-serif');
    }
    text(String(x.levels[unit.id] ?? ''), p.x - SIZE * 0.58, p.y - SIZE * 0.55, '#fff', 'bold 10px sans-serif');
    if (unit.confused > 0) text('亂', p.x + SIZE * 0.55, p.y - SIZE * 0.55, '#ffd24a', 'bold 11px sans-serif');
    const w = SIZE * 1.2;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(p.x - w / 2, p.y + SIZE * 0.55, w, 4);
    g.fillStyle = '#7fe07f';
    g.fillRect(p.x - w / 2, p.y + SIZE * 0.55, (w * unit.troops) / unit.maxTroops, 4);
  }
  g.textBaseline = 'alphabetic';
  if (use3d && hd2d) sync3d();
  panels();
}

function sync3d() {
  if (!battle || !hd2d) return;
  const s = S();
  const grid = C().grid;
  const x = srpgOf(s);
  const u = sel();
  const moveHexes = new Set<string>();
  const targetHexes = new Set<string>();
  if (canControl(u)) {
    if (s.pendingMove?.unitId !== u.id) for (const h of moveOptions(C(), s, u).destinations) moveHexes.add(hexKey(h));
    for (const k of targets(u)) targetHexes.add(k);
  }
  const dangerHexes = new Set<string>();
  if (showDanger) {
    const foes = s.units.filter((o) => isActive(o) && o.side !== 'player');
    for (const k of threatRange(
      grid,
      foes.map((o) => {
        const t = unitTypeOf(C(), o);
        return { pos: parseHexKey(o.pos), move: t.move, moveType: t.moveType, minRange: t.minRange, maxRange: t.maxRange, unit: o };
      }),
      (t) => occupantFor(s, t.unit.side, t.unit.id),
    )) dangerHexes.add(k);
  }
  const targetColor = mode.kind === 'item' ? 0x3cb45a : mode.kind === 'special' ? 0xff7800 : mode.kind === 'tactic' ? 0x963cc8 : mode.kind === 'duel' ? 0xffc828 : mode.kind === 'gate' ? 0xa06428 : 0xdc2828;
  hd2d.sync({
    hexes: grid.allHexes().map((h) => {
      const id = grid.terrainIdAt(h) ?? 'plain';
      const k = hexKey(h);
      return { hex: h, key: k, terrainId: id, broken: id === 'gate' && (s.extra.gates[k] ?? 0) <= 0 };
    }),
    units: s.units.filter(isActive).map((unit) => ({
      unit,
      officerId: x.officerOf[unit.id] ?? unit.officerId,
      unitTypeSpec: C().data.unitTypes[unit.unitType],
      level: x.levels[unit.id] ?? 1,
      done: unit.acted && unit.side === B().engine.activeSide && !B().engine.ctMode,
      ctActive: B().engine.ctMode && s.ct?.active === unit.id,
      selected: unit.id === selected,
      facing: unitFacing.get(unit.id) ?? 'front',
    })),
    moveHexes,
    targetHexes,
    targetColor,
    dangerHexes,
    villageHexes: new Set(villagesLeft()),
    fireHexes: new Set(Object.keys(s.extra.fires)),
    hoverKey: hover && grid.inBounds(hover) ? hexKey(hover) : null,
    weather: s.extra.weather,
    walkAnim: walkAnim ? { unitId: walkAnim.unitId, fromKey: walkAnim.fromKey, toKey: walkAnim.toKey, start: walkAnim.start, dur: walkAnim.dur } : null,
  });
}

function toggle3d() {
  use3d = !use3d;
  const host = $('#map-3d');
  if (use3d && !hd2d) {
    const w = Math.max(760, Math.min(980, window.innerWidth - 380));
    const h = Math.round(w * 0.66);
    hd2d = new Hd2dViewport(w, h, ($<HTMLSelectElement>('#sel-grid').value as GridShape) || 'hex');
    hd2d.onHover = (hx) => {
      if (hover && hx && hover.q === hx.q && hover.r === hx.r) return;
      if (!hover && !hx) return;
      hover = hx;
      draw();
    };
    hd2d.onClick = (hx) => handleHexClick(hx);
    host.replaceChildren(hd2d.domElement);
  }
  canvas.hidden = use3d;
  host.hidden = !use3d;
  $('#sel-grid').hidden = !use3d;
  $('#lbl-dof').hidden = !use3d;
  $('#lbl-fx').hidden = !use3d;
  $('#hint-3d').hidden = !use3d;
  $('#btn-3d').classList.toggle('on', use3d);
  $('#btn-3d').textContent = use3d ? '🗺 切回 2D 沙盤' : '✨ HD-2D 3D 模式';
  draw();
}

/** What the rule modules add to this unit right now (bonds, favoured terrain, shared tactics). */
function bonusLine(u: FieldUnit) {
  const m = C().hooks?.modify?.(S(), u, u.pos);
  const parts: string[] = [];
  if (m?.war || m?.lead) parts.push(`羈絆 統+${m.lead ?? 0} 武+${m.war ?? 0}`);
  if (m?.damageMul && m.damageMul !== 1) parts.push(`傷害×${m.damageMul}`);
  const x = srpgOf(S());
  const fx = x.effects?.[u.id] ?? {};
  const fxNames = [fx.sureHit && '必中', fx.dodge && '必閃', fx.valor && '熱血', fx.guard && '鐵壁'].filter(Boolean);
  if (fxNames.length) parts.push(`精神：${fxNames.join('、')}`);
  const shared = C().hooks?.extraTactics?.(S(), u) ?? [];
  if (shared.length) parts.push(`軍師計策：${shared.map((id) => pack.tactics[id]?.name ?? id).join('、')}`);
  return parts.length ? `<div class="good" style="font-size:13px">${parts.join('　')}</div>` : '';
}

function unitCard(u: FieldUnit) {
  const x = srpgOf(S());
  const t = unitTypeOf(C(), u);
  const exp = x.exp[u.id];
  const face = portraitUrl(pack.officers[x.officerOf[u.id] ?? u.officerId]);
  return `${face ? `<img class="face" src="${face}" alt="" onerror="this.remove()">` : ''}<div><b>${esc(u.name)}</b>　Lv ${x.levels[u.id]}　${esc(t.name)}${u.commander ? '・<span class="warn">目標</span>' : ''}</div>
    ${exp !== undefined ? `<div>EXP <span class="bar"><span style="width:${exp}%"></span></span> ${exp}/100</div>` : ''}
    <div>兵力 ${u.troops} / ${u.maxTroops}　士氣 ${u.morale}　策略 ${u.sp}${x.will?.[u.id] !== undefined ? `　<span class="${x.will[u.id] >= curMods().will.specialAt ? 'warn' : ''}">氣力 ${x.will[u.id]}</span>` : ''}</div>
    <div>統 ${u.stats.lead}　武 ${u.stats.war}　智 ${u.stats.int}　移動 ${t.move}　射程 ${t.minRange === t.maxRange ? t.maxRange : `${t.minRange}～${t.maxRange}`}</div>
    ${(t.tactics ?? []).length ? `<div class="muted">計策：${(t.tactics ?? []).map((id) => pack.tactics[id]?.name ?? id).join('、')}</div>` : ''}
    ${bonusLine(u)}
    ${u.confused ? '<div class="warn">混亂中</div>' : ''}`;
}

function panels() {
  const s = S();
  const x = s.extra;
  const ch = B().chapter;
  $('#btn-end').innerHTML = B().engine.ctMode ? '結束這隊行動 <kbd>E</kbd>' : '結束回合 <kbd>E</kbd>';
  $('#status').textContent = s.outcome ? `${s.outcome.winner === 'player' ? '勝利' : '敗北'}：${REASON[s.outcome.reason] ?? s.outcome.reason}` : `${B().engine.activeSide === 'player' ? '我軍' : '敵軍'}行動中`;
  $('#hud').textContent = `第 ${s.turn} / ${ch.maxDays} 回合　${WEATHER[x.weather]}　風向 ${WIND[x.wind]}${B().engine.ctMode ? '　CT 制' : ''}`;
  const foes = s.units.filter((u) => u.side === 'enemy' && isActive(u)).length;
  const order = B().engine.ctMode
    ? `<div style="margin-top:4px;font-size:13px">行動順序：${B()
        .engine.ctForecast(8)
        .map((id, i) => {
          const u = B().engine.unit(id);
          return u ? `<span style="color:${u.side === 'player' ? '#7fb0ff' : '#ff9c8a'}${i === 0 ? ';font-weight:700;text-decoration:underline' : ''}">${esc(u.name)}</span>` : '';
        })
        .join(' → ')}</div>`
    : '';
  const chants = (srpgOf(s).chants ?? []).map((c) => `${esc(B().engine.unit(c.caster)?.name ?? c.caster)}・${esc(pack.tactics[c.tactic]?.name ?? c.tactic)}`);
  const active = (Object.keys(MODULE_INFO) as Array<keyof typeof MODULE_INFO>).filter((k) => curMods()[k].on).map((k) => MODULE_INFO[k].name);
  $('#objective').innerHTML = `<b>${esc(ch.title)}</b><div class="warn">${esc(ch.objectiveText)}</div><div class="muted">敵軍剩 ${foes}・村莊 ${villagesLeft().length}</div>
    ${active.length ? `<div class="muted" style="font-size:12px">規則：${active.join('、')}</div>` : ''}${order}${chants.length ? `<div class="bad" style="font-size:13px">詠唱中：${chants.join('、')}</div>` : ''}`;
  const u = sel();
  const grid = C().grid;
  const terr = hover && grid.inBounds(hover) ? grid.terrainAt(hover) : undefined;
  const hk = hover ? hexKey(hover) : '';
  const hoverUnit = hover ? s.units.find((o) => isActive(o) && o.pos === hk) : undefined;
  let fc = '';
  if (canControl(u) && hoverUnit && hoverUnit.side !== u.side && (mode.kind === 'attack' || mode.kind === 'special') && targets(u).has(hoverUnit.pos)) {
    const f = forecast(C(), s, u, hoverUnit);
    if (mode.kind === 'special') f.damage = Math.round(f.damage * curMods().will.specialMul);
    fc = `<div class="forecast">${mode.kind === 'special' ? '必殺' : '攻擊'}：命中 ${f.hit}%・損兵約 ${f.damage}・會心 ${f.crit}%<br>${f.counter ? `反擊：命中 ${f.counter.hit}%・損兵約 ${f.counter.damage}` : '對方無法反擊'}</div>`;
  }
  const showU = hoverUnit ?? u;
  $('#info').innerHTML = `<div class="muted">${terr ? `${terr.name}　防禦 +${Math.round((terr.defenseBonus ?? 0) * 100)}%` : '&nbsp;'}</div>${showU ? unitCard(showU) : '<div class="muted">點選我軍部隊</div>'}${fc}`;
  const actions = $('#actions');
  if (canControl(u)) {
    const opts = tacticOptions(C(), s, u);
    const low = u.morale < C().cfg.moraleFloor;
    const btn = (id: string, label: string, on: boolean, active = false) => `<button data-act="${id}" ${on ? '' : 'disabled'} class="${active ? 'on' : ''}">${label}</button>`;
    const btnIc = (icId: string, name: string) => {
      const url = iconFor(icId, name);
      return url ? `<img src="${url}" alt="" style="width:14px;height:14px;vertical-align:text-bottom;margin-right:3px;border-radius:2px" onerror="this.remove()">` : '';
    };
    actions.innerHTML = [
      btn('attack', '攻擊', !low, mode.kind === 'attack'),
      ...opts.map((o) => btn(`tactic:${o.tactic.id}`, `${btnIc(o.tactic.id, o.tactic.name)}${o.tactic.name}（${o.tactic.cost}）`, !low, mode.kind === 'tactic' && mode.tactic === o.tactic.id)),
      btn('duel', '一騎討', !low && s.units.some((o) => canDuel(s, u, o)), mode.kind === 'duel'),
      ...(curMods().will.on && (srpgOf(s).will[u.id] ?? 0) >= curMods().will.specialAt
        ? [btn('special', `必殺（氣力 −${curMods().will.specialCost}）`, !low && attackTargets(C(), s, u).length > 0, mode.kind === 'special')]
        : []),
      btn('gate', '攻城門', gateTargets(C(), s, u).length > 0, mode.kind === 'gate'),
      btn('visit', '拜訪村莊', canVisit(B(), u.id)),
      ...Object.entries(srpgOf(s).items ?? {})
        .filter(([id, n]) => n > 0 && itemsOf(pack)[id])
        .map(([id, n]) => {
          const on = itemTargets(s, u).some((t) => B().rules.canAct!(s, u, 'item', t, { item: id }));
          return btn(`item:${id}`, `${btnIc(id, itemsOf(pack)[id].name)}${esc(itemsOf(pack)[id].name)} ×${n}`, on, mode.kind === 'item' && mode.item === id);
        }),
      ...(curMods().spirit.on
        ? spiritsOf(pack, srpgOf(s).officerOf[u.id] ?? u.id, srpgOf(s).classes[u.id]).map((id) =>
            btn(`spirit:${id}`, `${btnIc(id, SPIRITS[id].name)}精神・${SPIRITS[id].name}（剩 ${srpgOf(s).spiritLeft[u.id] ?? 0}）`, B().rules.canAct!(s, u, 'spirit', undefined, { spirit: id })),
          )
        : []),
      btn('wait', '待機 W', true),
      btn('undo', '撤回 Esc', s.pendingMove?.unitId === u.id),
    ].join('');
  } else if (s.outcome) {
    actions.innerHTML = `<button class="primary" data-act="finish">${s.outcome.winner === 'player' ? '查看戰果 ▶' : '查看結果 ▶'}</button>`;
  } else actions.innerHTML = '<span class="muted">選取部隊後在這裡選行動</span>';
  const log = $('#log');
  log.innerHTML = x.messages.slice(-50).map((m) => `<li class="${/升到|升階|得到|援護|精神|必殺/.test(m) ? 'lv' : ''}">${esc(m)}</li>`).join('');
  log.scrollTop = log.scrollHeight;
}

/** Show story lines the battle queued (turn talk, reinforcements). */
function flushScript(then?: () => void) {
  const x = srpgOf(S());
  if (x.script.length > scriptShown) {
    const lines = x.script.slice(scriptShown);
    scriptShown = x.script.length;
    talk(lines, then);
  } else then?.();
}

let auto = readAuto();
/** Anything left for this unit after moving: attack, tactic, duel, special, gate, village, item. */
function hasAction(u: FieldUnit): boolean {
  const s = S();
  const low = u.morale < C().cfg.moraleFloor;
  if (!low && attackTargets(C(), s, u).length) return true;
  if (!low && tacticOptions(C(), s, u).some((o) => o.targets.some((t) => B().rules.canAct!(s, u, 'tactic', t, { tactic: o.tactic.id })))) return true;
  if (!low && s.units.some((o) => canDuel(s, u, o))) return true;
  if (gateTargets(C(), s, u).length || canVisit(B(), u.id)) return true;
  return Object.entries(srpgOf(s).items ?? {}).some(([id, n]) => n > 0 && itemsOf(pack)[id] && itemTargets(s, u).some((t) => B().rules.canAct!(s, u, 'item', t, { item: id })));
}
/** Every player unit has acted (side turns): end the turn by itself after a short pause. */
function maybeAutoEnd() {
  if (!auto.end || !battle || busy || S().outcome || B().engine.ctMode || B().engine.activeSide !== 'player') return;
  if (nextReady(S().units, 'player', null, isActive)) return;
  setTimeout(() => {
    if (battle && !busy && $('#talk').hidden && !S().outcome && B().engine.activeSide === 'player' && !nextReady(S().units, 'player', null, isActive)) endTurn();
  }, 350);
}

function act(cmd: Command) {
  if (cmd.kind === 'act' && 'unitId' in cmd && 'target' in cmd && cmd.target) {
    const actor = B().engine.unit(cmd.unitId);
    const tgtUnit = B().engine.unit(String(cmd.target));
    const tgtPos = tgtUnit ? parseHexKey(tgtUnit.pos) : /^-?\d+,-?\d+$/.test(String(cmd.target)) ? parseHexKey(String(cmd.target)) : null;
    if (actor && tgtPos) {
      const a = toScreen(parseHexKey(actor.pos));
      const b = toScreen(tgtPos);
      if (a.x !== b.x || a.y !== b.y) unitFacing.set(actor.id, dirFromDelta(b.x - a.x, b.y - a.y));
    }
  }
  const r = B().engine.dispatch(cmd);
  if (r.ok) {
    const sfx = sfxForAction(cmd as { kind?: string; action?: string; data?: Record<string, unknown> });
    if (sfx) playTacticalSfx(sfx);
  }
  const done = r.ok && cmd.kind !== 'move' && cmd.kind !== 'undoMove' && !(cmd.kind === 'act' && cmd.action === 'spirit');
  if (done) {
    selected = null;
    mode = { kind: 'attack' };
  }
  // CT: a unit's turn ends as soon as it has acted or waited.
  if (done && B().engine.ctMode && !S().outcome && B().engine.activeSide === 'player') B().engine.dispatch({ kind: 'endPhase' });
  draw();
  if (S().outcome) setTimeout(finishBattle, 600);
  else if (done && B().engine.ctMode) afterCtStep();
  else if (r.ok) flushScript(done ? maybeAutoEnd : undefined); // lines from events this action set off (an enemy falls, a unit arrives)
  return r.ok;
}

/** CT: hand over to the AI when an enemy is next, otherwise select the player's unit whose turn it is. */
function afterCtStep() {
  if (!battle || S().outcome) return;
  if (B().engine.activeSide !== 'player') return enemyTurn();
  selected = S().ct?.active ?? null;
  flushScript();
  draw();
}

function pointer(e: MouseEvent) {
  const r = canvas.getBoundingClientRect();
  const px = ((e.clientX - r.left) * canvas.width) / r.width;
  const py = ((e.clientY - r.top) * canvas.height) / r.height;
  return pixelToHex(px - origin.x, py - origin.y, SIZE);
}

canvas.addEventListener('mousemove', (e) => {
  const next = pointer(e);
  if (hover && next.q === hover.q && next.r === hover.r) return;
  hover = next;
  draw();
});
canvas.addEventListener('mouseleave', () => {
  hover = null;
  draw();
});
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  undoOrCancel();
});
// Touch: a long press shows a hex's info (like hovering) instead of clicking it.
let pressTimer: ReturnType<typeof setTimeout> | null = null;
let longPressed = false;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  longPressed = false;
  const h = pointer(e);
  pressTimer = setTimeout(() => {
    longPressed = true;
    hover = h;
    draw();
  }, 450);
});
for (const ev of ['pointerup', 'pointercancel'] as const)
  canvas.addEventListener(ev, () => {
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = null;
  });
function handleHexClick(h: Hex) {
  if (!battle || busy || !$('#talk').hidden) return;
  const s = S();
  const k = hexKey(h);
  const clicked = s.units.find((o) => isActive(o) && o.pos === k);
  const u = sel();
  if (canControl(u)) {
    if (targets(u).has(k)) {
      if (mode.kind === 'attack' && clicked) return void act({ kind: 'act', unitId: u.id, action: 'attack', target: clicked.id });
      if (mode.kind === 'special' && clicked) return void act({ kind: 'act', unitId: u.id, action: 'special', target: clicked.id });
      if (mode.kind === 'tactic') return void act({ kind: 'act', unitId: u.id, action: 'tactic', target: k, data: { tactic: mode.tactic } });
      if (mode.kind === 'duel' && clicked) return openDuel(u, clicked);
      if (mode.kind === 'gate') return void act({ kind: 'act', unitId: u.id, action: 'gate', target: k });
      if (mode.kind === 'item' && clicked) return void act({ kind: 'act', unitId: u.id, action: 'item', target: clicked.id, data: { item: mode.item } });
    }
    if (s.pendingMove?.unitId !== u.id && !clicked) {
      const fromKey = u.pos;
      const fromPx = toScreen(parseHexKey(fromKey));
      if (B().engine.dispatch({ kind: 'move', unitId: u.id, to: k }).ok) {
        const toPx = toScreen(h);
        if (toPx.x !== fromPx.x || toPx.y !== fromPx.y) {
          unitFacing.set(u.id, dirFromDelta(toPx.x - fromPx.x, toPx.y - fromPx.y));
          walkAnim = { unitId: u.id, fromKey, toKey: k, from: fromPx, to: toPx, start: performance.now(), dur: 260 };
          ensureAnimLoop();
        }
        playTacticalSfx('move');
        mode = { kind: 'attack' };
        const mu = B().engine.unit(u.id);
        if (auto.wait && mu && canControl(mu) && !hasAction(mu)) return void act({ kind: 'wait', unitId: u.id });
        return draw();
      }
    }
  }
  if (clicked && canControl(clicked) && (!s.pendingMove || s.pendingMove.unitId === clicked.id)) {
    selected = clicked.id;
    mode = { kind: 'attack' };
  }
  draw();
}

canvas.addEventListener('click', (e) => {
  if (longPressed) {
    longPressed = false;
    return;
  }
  handleHexClick(pointer(e));
});

function undoOrCancel() {
  const u = sel();
  if (mode.kind !== 'attack') mode = { kind: 'attack' };
  else if (u && S().pendingMove?.unitId === u.id) B().engine.dispatch({ kind: 'undoMove', unitId: u.id });
  else if (!S().pendingMove) selected = B().engine.ctMode && B().engine.activeSide === 'player' ? (S().ct?.active ?? null) : null;
  draw();
}

$('#actions').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
  if (!el || el.disabled) return;
  const a = el.dataset.act!;
  if (a === 'finish') return finishBattle();
  const u = sel();
  if (!canControl(u)) return;
  if (a === 'wait') return void act({ kind: 'wait', unitId: u.id });
  if (a === 'undo') return undoOrCancel();
  if (a === 'visit') return void act({ kind: 'act', unitId: u.id, action: 'visit' });
  if (a.startsWith('spirit:')) {
    B().engine.dispatch({ kind: 'act', unitId: u.id, action: 'spirit', data: { spirit: a.slice(7) } });
    return draw();
  }
  if (a.startsWith('tactic:')) mode = { kind: 'tactic', tactic: a.slice(7) };
  else if (a.startsWith('item:')) mode = { kind: 'item', item: a.slice(5) };
  else mode = { kind: a as 'attack' | 'duel' | 'gate' | 'special' };
  draw();
});

let speed = readSpeed();
let rushing = false;
function enemyTurn() {
  if (!battle || S().outcome || B().engine.activeSide === 'player') return;
  busy = true;
  if (speed.ms === 0) {
    let guard = 0;
    while (!S().outcome && B().engine.activeSide !== 'player' && guard++ < 400) runAiPhase(C(), B().engine);
    busy = false;
    draw();
    if (S().outcome) return void setTimeout(finishBattle, 300);
    if (B().engine.ctMode) selected = S().ct?.active ?? null;
    flushScript();
    return draw();
  }
  setTimeout(() => {
    runAiPhase(C(), B().engine);
    busy = false;
    draw();
    if (S().outcome) return void setTimeout(finishBattle, 600);
    if (B().engine.activeSide !== 'player') return enemyTurn();
    if (B().engine.ctMode) selected = S().ct?.active ?? null;
    flushScript();
    draw();
  }, rushing ? 40 : B().engine.ctMode ? Math.round(speed.ms * 0.7) : speed.ms);
}

/** Tab: select the next player unit that has not acted (side turns only; CT picks the unit itself). */
function selectNext() {
  if (!battle || busy || S().outcome || B().engine.activeSide !== 'player' || B().engine.ctMode || S().pendingMove) return;
  const n = nextReady(S().units, 'player', selected, isActive);
  if (!n) return;
  selected = n.id;
  mode = { kind: 'attack' };
  draw();
}
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') rushing = false;
});
{
  $('#speed').closest('label')!.insertAdjacentHTML('afterend', autoToggles(auto));
  bindAutoToggles(document, (a) => (auto = a));
  const sel = $<HTMLSelectElement>('#speed');
  sel.innerHTML = SPEEDS.map((o) => `<option value="${o.id}">${o.name}</option>`).join('');
  sel.value = speed.id;
  sel.addEventListener('change', () => {
    writeSpeed(sel.value);
    speed = readSpeed();
  });
}

function endTurn() {
  if (!battle || busy || S().outcome || B().engine.activeSide !== 'player' || !$('#talk').hidden) return;
  selected = null;
  mode = { kind: 'attack' };
  B().engine.dispatch({ kind: 'endPhase' });
  draw();
  if (B().engine.ctMode) afterCtStep();
  else enemyTurn();
}

let finishing = false;
function finishBattle() {
  if (!battle || !S().outcome || finishing) return;
  finishing = true;
  clearSuspend();
  const ch = B().chapter;
  const r = finishChapter(pack, save!, B());
  const won = r.report.result === 'win';
  if (won) save = r.save;
  else save = { ...save!, history: r.save.history };
  storeSave();
  const lines = won ? ch.after : [{ speaker: '', text: r.report.reason === 'lord_down' ? '劉備撤退，我軍敗北……' : '我軍敗北……' }];
  lastReport = { report: r.report, lines };
  battle = null;
  finishing = false;
  renderResult();
  talk(lines);
}

function renderResult() {
  show('result');
  const { report } = lastReport!;
  const won = report.result === 'win';
  bgm.play(bgmFor(pack.bgm, won ? 'victory' : 'defeat'));
  $('#result-screen').innerHTML = `
    <div class="card"><h2 class="${won ? 'good' : 'bad'}">${won ? '勝利' : '敗北'}：${esc(REASON[report.reason] ?? report.reason)}（${report.turns} 回合）</h2>
      ${won ? '' : '<p class="muted">敗北不會扣經驗或寶物，可以調整編成再挑戰。</p>'}</div>
    <div class="card"><h2>武將</h2><table><thead><tr><th>武將</th><th class="num">獲得 EXP</th><th>等級</th><th>兵種</th><th>狀態</th></tr></thead><tbody>${report.officers
      .map(
        (o) => `<tr><td>${esc(o.name)}</td><td class="num">${won ? o.expGained : '—'}</td>
          <td>${o.levelBefore}${o.levelAfter > o.levelBefore ? ` → <span class="warn">${o.levelAfter}</span>` : ''}</td>
          <td>${esc(className(pack, o.classBefore))}${o.classAfter !== o.classBefore ? ` → <span class="warn">${esc(className(pack, o.classAfter))}</span>` : ''}</td>
          <td>${o.fate === 'dead' ? `<span class="bad">陣亡</span>${o.deathQuote ? `<div class="muted">「${esc(o.deathQuote)}」</div>` : ''}` : o.fate === 'retreated' ? '撤退' : '健在'}</td></tr>`,
      )
      .join('')}</tbody></table></div>
    ${won ? `<div class="card"><h2>戰利品</h2><p>金 +${report.gold}${report.treasures.length ? `　寶物：${report.treasures.map((t) => esc(trName(t))).join('、')}` : ''}${report.joined.length ? `<br><span class="good">加入：${report.joined.map((id) => esc(offName(id))).join('、')}</span>` : ''}</p></div>` : ''}
    <div class="card buttons"><button class="primary" data-res="next">${won ? (currentChapter(pack, save!) ? '前往下一章 ▶' : '回到章節選單') : '重新挑戰'}</button><button data-res="title">章節選單</button></div>`;
}
$('#result-screen').addEventListener('click', (e) => {
  const r = (e.target as HTMLElement).closest<HTMLElement>('[data-res]')?.dataset.res;
  if (!r) return;
  if (r === 'title' || !currentChapter(pack, save!)) renderTitle();
  else openPrep();
});

// ---------------- duel window (same seed as the engine) ----------------
function openDuel(a: FieldUnit, b: FieldUnit) {
  const duelBox = $('#duel');
  const session = new DuelSession(duelSeed(S()), { id: a.id, name: a.name, war: a.stats.war }, { id: b.id, name: b.name, war: b.stats.war });
  const commands: DuelCommand[] = [];
  const finish = () => {
    duelBox.hidden = true;
    act({ kind: 'act', unitId: a.id, action: 'duel', target: b.id, data: { commands } });
  };
  const render = () => {
    const bar = (hp: number, max: number) => `<div class="bar"><span style="width:${(100 * hp) / max}%"></span></div>`;
    const r = session.result;
    const faceA = portraitUrl(pack.officers[srpgOf(S()).officerOf[a.id] ?? a.officerId]);
    const faceB = portraitUrl(pack.officers[srpgOf(S()).officerOf[b.id] ?? b.officerId]);
    duelBox.innerHTML = `<div class="duel-card" style="background-image:linear-gradient(rgba(20,22,28,0.68),rgba(20,22,28,0.88)),url('${bgUrl('duel_bg')}');background-size:cover;background-position:center"><h2>一騎討</h2>
      <div class="duelists" style="display:grid;grid-template-columns:1fr 1fr;gap:16px"><div style="display:flex;gap:8px;align-items:center">${faceA ? `<img src="${faceA}" alt="" style="width:52px;height:52px;object-fit:cover;border-radius:6px;border:1px solid #6a5a38" onerror="this.remove()">` : ''}<div style="flex:1"><b>${esc(a.name)}</b>（武 ${a.stats.war}）${bar(session.hpA, session.maxA)}${session.hpA} / ${session.maxA}</div></div>
      <div style="display:flex;gap:8px;align-items:center">${faceB ? `<img src="${faceB}" alt="" style="width:52px;height:52px;object-fit:cover;border-radius:6px;border:1px solid #6a5a38" onerror="this.remove()">` : ''}<div style="flex:1"><b>${esc(b.name)}</b>（武 ${b.stats.war}）${bar(session.hpB, session.maxB)}${session.hpB} / ${session.maxB}</div></div></div>
      <ol class="rounds">${session.rounds.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ol>
      ${
        !session.accepted
          ? `<p>${esc(b.name)}拒絕應戰，士氣下降。</p><button id="duel-close">返回戰場</button>`
          : r
            ? `<p>${r.winner ? `${esc(r.winner === 'a' ? a.name : b.name)}獲勝` : '不分勝負'}</p><button id="duel-close">返回戰場</button>`
            : `<div class="cmds">${DUEL_COMMANDS.map((c) => `<button data-cmd="${c}">${DUEL_COMMAND_NAMES[c]}</button>`).join('')}</div><p class="muted">防守擋全力一擊，虛招破防守，攻擊與全力一擊克虛招。</p>`
      }</div>`;
    duelBox.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((el) =>
      el.addEventListener('click', () => {
        const c = el.dataset.cmd as DuelCommand;
        commands.push(c);
        session.step(c);
        render();
      }),
    );
    duelBox.querySelector('#duel-close')?.addEventListener('click', finish);
  };
  duelBox.hidden = false;
  render();
}

// ---------------- wiring ----------------
window.addEventListener('keydown', (e) => {
  if (!$('#talk').hidden) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      nextLine();
    } else if (e.key === 'Escape') {
      talkQueue = [];
      nextLine();
    }
    return;
  }
  if (!battle || !$('#duel').hidden) return;
  if ((e.target as HTMLElement | null)?.closest?.('select, input')) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    return selectNext();
  }
  if (e.key === ' ') {
    e.preventDefault();
    rushing = true;
    return;
  }
  if (e.key === 'Escape') undoOrCancel();
  else if (e.key === 'w' || e.key === 'W') {
    const u = sel();
    if (canControl(u)) act({ kind: 'wait', unitId: u.id });
  } else if (e.key === 'e' || e.key === 'E') endTurn();
  else if (e.key === 'd' || e.key === 'D') {
    showDanger = !showDanger;
    draw();
  }
});
$('#btn-3d').addEventListener('click', toggle3d);
$('#sel-grid').addEventListener('change', (e) => {
  hd2d?.setGridShape((e.target as HTMLSelectElement).value as GridShape);
});
$('#chk-dof').addEventListener('change', (e) => {
  hd2d?.setDofEnabled((e.target as HTMLInputElement).checked);
});
$('#chk-fx').addEventListener('change', (e) => {
  hd2d?.setEffectsEnabled((e.target as HTMLInputElement).checked);
});
$('#btn-end').addEventListener('click', endTurn);
$('#btn-danger').addEventListener('click', () => {
  showDanger = !showDanger;
  draw();
});
$('#btn-suspend').addEventListener('click', () => {
  if (!battle || busy || S().outcome || !$('#talk').hidden) return;
  writeKey(SUSPEND_KEY, JSON.stringify(suspendBattle(B(), save!, slot)));
  battle = null;
  notice = '已中斷存檔，可以隨時從這裡繼續戰鬥。';
  renderTitle();
});
$('#btn-retry').addEventListener('click', () => {
  if (battle && confirm('放棄這一戰，回到出擊準備？')) {
    clearSuspend();
    battle = null;
    openPrep();
  }
});
$('#btn-title').addEventListener('click', () => {
  if (battle && !confirm('放棄這一戰並回到章節選單？（想保留進度請用「中斷存檔」）')) return;
  if (battle) clearSuspend();
  battle = null;
  $('#talk').hidden = true;
  renderTitle();
});

{
  const b = $<HTMLButtonElement>('#btn-bgm');
  const label = () => (b.textContent = bgm.muted ? '♪ 關' : '♪ 開');
  label();
  b.addEventListener('click', () => {
    bgm.setMuted(!bgm.muted);
    label();
  });
}
$('#pack-title').textContent = `⚔ ${pack.name}`;
if (custom && !embedded) $('#pack-sub').textContent = '戰棋工坊試玩';
document.title = embedded ? pack.name : `戰棋試玩 · ${pack.name}`;
// An exported game stands alone: no links back into the workshops.
if (embedded) for (const a of document.querySelectorAll<HTMLElement>('[data-dev-link]')) a.hidden = true;
if (embeddedGame && !embedded) $('#pack-sub').textContent = '內嵌的作品讀取失敗，改玩示範';
renderTitle();

if (import.meta.env.DEV) {
  (window as unknown as { __srpg: unknown }).__srpg = {
    get battle() {
      return battle;
    },
    get save() {
      return save;
    },
    autoPlayerPhase: () => {
      if (battle && B().engine.activeSide === 'player') {
        runAiPhase(C(), B().engine);
        draw();
        if (S().outcome) finishBattle();
        else enemyTurn();
      }
    },
  };
}
