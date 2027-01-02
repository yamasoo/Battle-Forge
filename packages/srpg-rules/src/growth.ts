import type { OfficerStats } from '@battle-forge/rtk-rules';
import type { RosterOfficer, SrpgClassSpec, SrpgPack, TreasureSlot } from './types.ts';

const STAT_KEYS: Array<keyof OfficerStats> = ['lead', 'war', 'int', 'pol', 'cha'];
export const SLOTS: TreasureSlot[] = ['weapon', 'horse', 'book'];

export interface Growable {
  officerId: string;
  classId: string;
  level: number;
  treasures?: Partial<Record<TreasureSlot, string>>;
}

export function classOf(pack: SrpgPack, id: string): SrpgClassSpec {
  const c = pack.classes[id];
  if (!c) throw new Error(`unknown class ${id}`);
  return c;
}

/** Fixed growth, no dice: base + floor(growth × (level − 1)) + treasures. */
export function effectiveStats(pack: SrpgPack, g: Growable): OfficerStats {
  const off = pack.officers[g.officerId];
  if (!off) throw new Error(`unknown officer ${g.officerId}`);
  const line = pack.lines[classOf(pack, g.classId).line];
  const out = { ...off.stats };
  for (const k of STAT_KEYS) out[k] += Math.floor((line?.growth[k] ?? 0) * (g.level - 1));
  for (const t of treasuresOf(pack, g)) for (const k of STAT_KEYS) out[k] += t.stats?.[k] ?? 0;
  return out;
}

export function treasuresOf(pack: SrpgPack, g: Growable) {
  return SLOTS.map((s) => g.treasures?.[s])
    .filter((id): id is string => !!id && !!pack.treasures[id])
    .map((id) => pack.treasures[id]);
}

export function maxTroops(pack: SrpgPack, g: Growable): number {
  const c = classOf(pack, g.classId);
  return c.troopsBase + c.troopsPerLevel * (g.level - 1) + treasuresOf(pack, g).reduce((a, t) => a + (t.troops ?? 0), 0);
}

/** Strategy points: half of intelligence plus 2 per level. */
export function maxSp(pack: SrpgPack, g: Growable): number {
  return Math.floor(effectiveStats(pack, g).int / 2) + 2 * (g.level - 1);
}

export function moveOf(pack: SrpgPack, g: Growable): number {
  return classOf(pack, g.classId).move + treasuresOf(pack, g).reduce((a, t) => a + (t.move ?? 0), 0);
}

/** The chain of classes leading to `classId`, first tier first. */
export function classChain(pack: SrpgPack, classId: string): SrpgClassSpec[] {
  const target = classOf(pack, classId);
  const chain = [target];
  for (let guard = 0; guard < 10; guard++) {
    const prev = Object.values(pack.classes).find((c) => c.upgradesTo === chain[0].id);
    if (!prev) break;
    chain.unshift(prev);
  }
  return chain;
}

/** Tactics known at this level and class, plus those granted by books. */
export function knownTactics(pack: SrpgPack, g: Growable): string[] {
  const out = new Set<string>();
  for (const c of classChain(pack, g.classId)) for (const l of c.learn ?? []) if (l.level <= g.level && pack.tactics[l.tactic]) out.add(l.tactic);
  for (const t of treasuresOf(pack, g)) for (const id of t.tactics ?? []) if (pack.tactics[id]) out.add(id);
  return [...out];
}

/** The class this level reaches automatically, following upgradesTo as far as it goes. */
export function classForLevel(pack: SrpgPack, classId: string, level: number): string {
  let c = classOf(pack, classId);
  for (let guard = 0; guard < 10 && c.upgradesTo && c.upgradeLevel !== undefined && level >= c.upgradeLevel; guard++) c = classOf(pack, c.upgradesTo);
  return c.id;
}

export interface LevelUpResult {
  level: number;
  exp: number;
  classId: string;
  levelsGained: number;
  upgradedTo: string[];
}

/** Add experience; every `expPerLevel` is a level, capped at `levelCap`. */
export function gainExp(pack: SrpgPack, r: Pick<RosterOfficer, 'level' | 'exp' | 'classId'>, amount: number): LevelUpResult {
  let { level, exp, classId } = r;
  const upgradedTo: string[] = [];
  let levelsGained = 0;
  exp += Math.max(0, Math.round(amount));
  while (exp >= pack.rules.expPerLevel && level < pack.rules.levelCap) {
    exp -= pack.rules.expPerLevel;
    level += 1;
    levelsGained += 1;
    const next = classForLevel(pack, classId, level);
    if (next !== classId) {
      upgradedTo.push(next);
      classId = next;
    }
  }
  if (level >= pack.rules.levelCap) exp = 0;
  return { level, exp, classId, levelsGained, upgradedTo };
}
