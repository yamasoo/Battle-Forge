import { offsetToAxial, toTuple } from '@battle-forge/hexgrid';
import { runAiPhase } from '../ai.ts';
import { type FieldBattle, createFieldBattle, isActive } from '../field.ts';
import type { Command } from '@battle-forge/turnkit';
import type { FieldScenarioSpec, FieldUnitSpec, RtkData } from '../types.ts';
import type { CampaignOfficer } from './types.ts';

export interface BattleSideInput {
  faction: string;
  /** First officer commands. */
  officers: CampaignOfficer[];
  troops: number;
  food: number;
  training: number;
}

export interface CampaignBattleInput {
  cityName: string;
  attacker: BattleSideInput;
  defender: BattleSideInput | null;
  /** City wall strength; above 0 the battle is a siege with a gate of this durability. */
  defense: number;
  seed: number;
}

export interface CampaignBattleResult {
  winner: 'attacker' | 'defender';
  /** Troops left per officer id. */
  troopsLeft: Record<string, number>;
  /** Officer ids and what happened to them. */
  fates: Record<string, 'active' | 'captured' | 'fled' | 'retreated'>;
  days: number;
  gateBroken: boolean;
}

/**
 * Resolves a battle between two officer lists in the background (AI vs AI).
 * The game can later swap this for a battle the player fights by hand;
 * the inputs and outputs stay the same.
 */
export type BattleResolver = (input: CampaignBattleInput, data: RtkData) => CampaignBattleResult;

/** Field side names used by campaign battles. */
export type CampaignSide = 'attacker' | 'defender';

const at = (c: number, r: number) => toTuple(offsetToAxial(c, r));

const FIELD_ROWS = [
  '..............',
  '....ff....g...',
  '...fff...ggg..',
  '..............',
  '.....m........',
  '....mm....ff..',
  '..........f...',
  '..............',
  '...gg.........',
  '..............',
];

const SIEGE_ROWS = [
  '..............',
  '........######',
  '..ff....#tttt#',
  '..f.....#tttt#',
  '........GttCt#',
  '........#tttt#',
  '..gg....#tttt#',
  '........######',
  '....m.........',
  '..............',
];

const CODE: Record<string, string> = { '.': 'plain', g: 'grass', f: 'forest', m: 'mountain', '#': 'wall', G: 'gate', t: 'town', C: 'castle' };

const ATTACK_SLOTS = [at(1, 4), at(1, 2), at(1, 6), at(0, 3), at(0, 5)];
const FIELD_DEFENCE_SLOTS = [at(12, 4), at(12, 2), at(12, 6), at(13, 3), at(13, 5)];
const SIEGE_DEFENCE_SLOTS = [at(11, 4), at(10, 3), at(10, 5), at(11, 2), at(11, 6)];

/** Pick a unit type from abilities: strong fighters ride, clever officers shoot, the rest march on foot. */
export function unitTypeFor(o: CampaignOfficer): 'cavalry' | 'archer' | 'foot' {
  if (o.stats.war >= 80 && o.stats.war >= o.stats.int) return 'cavalry';
  if (o.stats.int >= 80) return 'archer';
  return 'foot';
}

/** Split troops among officers in proportion to leadership. */
export function splitTroops(officers: CampaignOfficer[], troops: number): number[] {
  const total = officers.reduce((s, o) => s + o.stats.lead, 0) || 1;
  const parts = officers.map((o) => Math.floor((troops * o.stats.lead) / total));
  let rest = troops - parts.reduce((a, b) => a + b, 0);
  for (let i = 0; rest > 0; i = (i + 1) % parts.length, rest--) parts[i]++;
  return parts;
}

/**
 * Build the hex battle a campaign march turns into. The same input always gives
 * the same battle, so a battle played by hand can be replayed from its command log.
 */
export function buildCampaignBattle(input: CampaignBattleInput, data: RtkData): FieldBattle {
  const siege = input.defense > 0 && !!input.defender;
  const rows = siege ? SIEGE_ROWS : FIELD_ROWS;
  const map = { id: `battle_${input.seed}`, name: input.cityName, cols: rows[0].length, rows: rows.length, tiles: rows.flatMap((r) => [...r].map((c) => CODE[c])) };
  const units: FieldUnitSpec[] = [];
  const side = (s: BattleSideInput, label: string, slots: ReturnType<typeof at>[], holdBack: boolean) => {
    const officers = s.officers.slice(0, 5);
    const troops = splitTroops(officers, Math.max(officers.length, s.troops));
    officers.forEach((o, i) =>
      units.push({
        officerId: o.id,
        unitType: unitTypeFor(o),
        troops: Math.max(1, troops[i]),
        side: label,
        pos: slots[i],
        commander: i === 0,
        behaviour: holdBack && unitTypeFor(o) === 'archer' ? 'hold' : 'aggressive',
        morale: Math.round(50 + s.training / 2),
      }),
    );
  };
  side(input.attacker, 'attacker', ATTACK_SLOTS, false);
  if (input.defender && input.defender.officers.length) side(input.defender, 'defender', siege ? SIEGE_DEFENCE_SLOTS : FIELD_DEFENCE_SLOTS, siege);

  const officers = { ...data.officers };
  for (const o of [...input.attacker.officers, ...(input.defender?.officers ?? [])])
    officers[o.id] = { id: o.id, name: o.name, stats: o.stats, portraitAssetId: data.officers[o.id]?.portraitAssetId };

  const scenario: FieldScenarioSpec = {
    id: map.id,
    name: input.cityName,
    map,
    attacker: 'attacker',
    defender: 'defender',
    sides: ['attacker', 'defender'],
    units,
    supplies: { attacker: input.attacker.food, defender: input.defender?.food ?? 0 },
    gates: siege ? [{ pos: at(8, 4), hp: input.defense }] : [],
    castle: siege ? at(11, 4) : undefined,
    seed: input.seed,
  };
  return createFieldBattle(scenario, { ...data, officers }, {}, input.seed);
}

/** Let the computer play every remaining phase until the battle is decided. */
export function finishBattleByAi(b: FieldBattle, maxPhases = 120): void {
  let guard = 0;
  while (!b.engine.state.outcome && guard++ < maxPhases) runAiPhase(b.ctx, b.engine);
}

/** Read a finished (or abandoned) field battle back into campaign terms. */
export function summarizeCampaignBattle(b: FieldBattle): CampaignBattleResult {
  const s = b.engine.state;
  const siege = Object.keys(s.extra.gates).length > 0;
  const troopsLeft: Record<string, number> = {};
  const fates: CampaignBattleResult['fates'] = {};
  for (const u of s.units) {
    troopsLeft[u.officerId] = isActive(u) || u.fate === 'retreated' ? u.troops : 0;
    fates[u.officerId] = u.fate;
  }
  const gate = Object.values(s.extra.gates)[0];
  return {
    winner: s.outcome?.winner === 'attacker' ? 'attacker' : 'defender',
    troopsLeft,
    fates,
    days: s.turn,
    gateBroken: siege ? gate === 0 : false,
  };
}

/**
 * Replay a hand-played battle: the player's recorded field commands first,
 * then the computer finishes whatever is left. Returns null if the log does not fit.
 */
export function replayCampaignBattle(input: CampaignBattleInput, data: RtkData, log: readonly Command[]): CampaignBattleResult | null {
  const b = buildCampaignBattle(input, data);
  for (const c of log) {
    if (b.engine.state.outcome) break;
    if (!b.engine.dispatch(c).ok) return null;
  }
  finishBattleByAi(b);
  return summarizeCampaignBattle(b);
}

export const autoResolveBattle: BattleResolver = (input, data) => {
  const b = buildCampaignBattle(input, data);
  finishBattleByAi(b, 80);
  return summarizeCampaignBattle(b);
};
