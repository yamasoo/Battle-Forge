import type { Command } from '@battle-forge/turnkit';
import { type SrpgBattle, createSrpgBattle, itemsOf } from './battle.ts';
import type { SrpgPack, SrpgSave, TreasureSlot } from './types.ts';

/** Bump when the save layout changes in a way old readers cannot handle. */
export const SAVE_FORMAT_VERSION = 1;
export const SAVE_SLOTS = 3;

/**
 * A battle saved part-way (中斷存檔). It holds only what is needed to rebuild the
 * battle: the campaign save at the start of the battle, the deployment, the seed
 * and the command log. Replaying the log gives back the exact same battle.
 */
export interface SuspendRecord {
  formatVersion: number;
  packId: string;
  slot: number;
  chapterId: string;
  deploy: string[];
  seed: number;
  log: Command[];
  /** The campaign save as it was when the battle started. */
  save: SrpgSave;
  savedAt: number;
  /** Turn reached, for the title screen. */
  turn: number;
}

export interface SaveCheck {
  save: SrpgSave;
  /** What was skipped because the pack no longer has it. */
  warnings: string[];
}

/**
 * Fit a save to the current pack. Only state is saved (no maps or classes), so a
 * pack edited after the save still loads: officers, classes or treasures it no
 * longer has are dropped with a warning instead of breaking the game.
 */
export function checkSave(pack: SrpgPack, raw: SrpgSave): SaveCheck {
  const warnings: string[] = [];
  const save: SrpgSave = structuredClone(raw);
  if (save.packId !== pack.id) throw new Error(`save belongs to ${save.packId}, not ${pack.id}`);
  if ((save.formatVersion ?? 1) > SAVE_FORMAT_VERSION) throw new Error('save was made by a newer version');
  save.roster = save.roster.filter((r) => {
    if (!pack.officers[r.officerId]) {
      warnings.push(`找不到武將 ${r.officerId}，已略過`);
      return false;
    }
    if (!pack.classes[r.classId]) {
      warnings.push(`找不到兵種 ${r.classId}（${pack.officers[r.officerId].name}），已略過`);
      return false;
    }
    for (const slot of Object.keys(r.treasures) as TreasureSlot[]) {
      const t = r.treasures[slot];
      if (t && !pack.treasures[t]) {
        warnings.push(`找不到寶物 ${t}，已卸下`);
        delete r.treasures[slot];
      }
    }
    return true;
  });
  save.inventory = save.inventory.filter((t) => {
    if (pack.treasures[t]) return true;
    warnings.push(`找不到寶物 ${t}，已略過`);
    return false;
  });
  for (const [id, n] of Object.entries(save.items ?? {})) {
    if (itemsOf(pack)[id] && n > 0) continue;
    if (n > 0) warnings.push(`找不到道具 ${id}，已略過`);
    delete save.items![id];
  }
  if (save.strategist && !save.roster.some((r) => r.officerId === save.strategist)) delete save.strategist;
  save.chapter = Math.max(0, Math.min(save.chapter, pack.chapters.length));
  save.formatVersion = SAVE_FORMAT_VERSION;
  return { save, warnings };
}

/** Rebuild a suspended battle. Returns null if the pack changed so the log no longer fits. */
export function resumeBattle(pack: SrpgPack, rec: SuspendRecord): SrpgBattle | null {
  if (rec.packId !== pack.id || rec.formatVersion > SAVE_FORMAT_VERSION) return null;
  const chapter = pack.chapters.find((c) => c.id === rec.chapterId);
  if (!chapter) return null;
  let b: SrpgBattle;
  try {
    b = createSrpgBattle(pack, rec.save, chapter, rec.deploy, rec.seed);
  } catch {
    return null;
  }
  for (const c of rec.log) if (!b.engine.dispatch(c).ok) return null;
  return b;
}

/** Make a suspend record for the battle in progress. */
export function suspendBattle(b: SrpgBattle, save: SrpgSave, slot: number, now = Date.now()): SuspendRecord {
  return {
    formatVersion: SAVE_FORMAT_VERSION,
    packId: b.pack.id,
    slot,
    chapterId: b.chapter.id,
    deploy: [...b.deployed],
    seed: b.seed,
    log: structuredClone(b.engine.log) as Command[],
    save: structuredClone(save),
    savedAt: now,
    turn: b.engine.state.turn,
  };
}
