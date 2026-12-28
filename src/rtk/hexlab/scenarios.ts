/**
 * Demo content for the field-battle lab. Names come from 《三國演義》 (public domain);
 * all ability numbers are this project's own.
 */
import { type HexTuple, offsetToAxial, toTuple } from '@battle-forge/hexgrid';
import {
  DEFAULT_TACTICS,
  DEFAULT_TERRAINS,
  DEFAULT_UNIT_TYPES,
  type FieldScenarioSpec,
  type FieldUnitSpec,
  type OfficerSpec,
  type RtkData,
} from '@battle-forge/rtk-rules';

const o = (id: string, name: string, lead: number, war: number, int: number, pol: number, cha: number): OfficerSpec => ({
  id,
  name,
  stats: { lead, war, int, pol, cha },
});

export const LAB_OFFICERS: Record<string, OfficerSpec> = Object.fromEntries(
  [
    o('liu_bei', '劉備', 76, 72, 76, 78, 99),
    o('guan_yu', '關羽', 95, 97, 76, 63, 93),
    o('zhang_fei', '張飛', 86, 98, 32, 22, 45),
    o('jian_yong', '簡雍', 42, 35, 72, 70, 80),
    o('zou_jing', '鄒靖', 66, 60, 55, 60, 55),
    o('cheng_yuanzhi', '程遠志', 62, 72, 30, 22, 30),
    o('deng_mao', '鄧茂', 52, 68, 26, 20, 25),
    o('zhang_bao', '張寶', 70, 62, 86, 50, 72),
    o('zhang_liang', '張梁', 72, 76, 52, 40, 55),
    o('hj_archer', '黃巾弓頭目', 50, 52, 40, 20, 20),
    o('hj_foot', '黃巾頭目', 48, 55, 30, 15, 20),
    o('hj_foot2', '黃巾小帥', 50, 58, 35, 15, 25),
    o('hj_archer2', '黃巾射手', 46, 50, 38, 15, 20),
  ].map((x) => [x.id, x]),
);

export const LAB_DATA: RtkData = {
  terrains: DEFAULT_TERRAINS,
  unitTypes: DEFAULT_UNIT_TYPES,
  tactics: DEFAULT_TACTICS,
  officers: LAB_OFFICERS,
};

const CODE: Record<string, string> = {
  '.': 'plain',
  g: 'grass',
  f: 'forest',
  m: 'mountain',
  '~': 'river',
  v: 'village',
  '#': 'wall',
  G: 'gate',
  t: 'town',
  C: 'castle',
};

const at = (col: number, row: number): HexTuple => toTuple(offsetToAxial(col, row));

function map(id: string, name: string, rows: string[]) {
  return { id, name, cols: rows[0].length, rows: rows.length, tiles: rows.flatMap((r) => [...r].map((c) => CODE[c])) };
}

function u(officerId: string, unitType: string, troops: number, side: string, col: number, row: number, extra: Partial<FieldUnitSpec> = {}): FieldUnitSpec {
  return { officerId, unitType, troops, side, pos: at(col, row), ...extra };
}

/** 演義第一回：劉關張初陣，在大興山下迎擊程遠志。 */
export const FIELD_SCENARIO: FieldScenarioSpec = {
  id: 'daxingshan',
  name: '野戰・大興山',
  map: map('daxingshan', '大興山', [
    '..ggg...ff......',
    '.gggg..fff..m...',
    '..gg...ff..mmm..',
    '........f...m...',
    '~~~..~~~~~~..~~~',
    '.....v.....f....',
    '..ff.......ff...',
    '.fff...m....f...',
    '..f...mmm.......',
    '.......m...v....',
    '................',
  ]),
  attacker: 'player',
  defender: 'enemy',
  sides: ['player', 'enemy'],
  units: [
    u('liu_bei', 'foot', 1500, 'player', 3, 9, { commander: true }),
    u('guan_yu', 'cavalry', 2000, 'player', 5, 10),
    u('zhang_fei', 'cavalry', 2000, 'player', 1, 10),
    u('jian_yong', 'archer', 1000, 'player', 4, 10),
    u('zou_jing', 'foot', 1500, 'player', 6, 9),
    u('cheng_yuanzhi', 'foot', 3000, 'enemy', 8, 1, { commander: true }),
    u('deng_mao', 'cavalry', 2000, 'enemy', 10, 2),
    u('hj_archer', 'archer', 1500, 'enemy', 6, 0),
    u('hj_foot', 'foot', 2000, 'enemy', 12, 0),
    u('hj_foot2', 'foot', 2000, 'enemy', 3, 1, { behaviour: 'guard', guardPos: at(3, 1) }),
  ],
  supplies: { player: 3000, enemy: 4000 },
  retreat: { player: [at(0, 10), at(15, 10)], enemy: [at(0, 0), at(15, 0)] },
  maxDays: 30,
  seed: 184,
};

/** 攻城示範：劉備軍攻打張寶據守的小城。破西門、佔本城即勝。 */
export const SIEGE_SCENARIO: FieldScenarioSpec = {
  id: 'siege',
  name: '攻城・黃巾城',
  map: map('siege', '黃巾城', [
    '.......ff.......',
    '..g....f..######',
    '.ggg......#tttt#',
    '..g.......#tttt#',
    '..........GttCt#',
    '...ff.....#tttt#',
    '..fff.....#tttt#',
    '...f......######',
    '.....m..........',
    '....mm....v.....',
    '................',
  ]),
  attacker: 'player',
  defender: 'enemy',
  sides: ['player', 'enemy'],
  units: [
    u('liu_bei', 'foot', 2000, 'player', 2, 8, { commander: true }),
    u('guan_yu', 'cavalry', 2500, 'player', 4, 6),
    u('zhang_fei', 'foot', 2500, 'player', 4, 4),
    u('jian_yong', 'archer', 1200, 'player', 2, 5),
    u('zou_jing', 'foot', 2000, 'player', 3, 2),
    u('zhang_bao', 'archer', 2000, 'enemy', 13, 4, { commander: true, behaviour: 'hold' }),
    u('zhang_liang', 'foot', 2500, 'enemy', 12, 4, { behaviour: 'guard', guardPos: at(12, 4) }),
    u('hj_archer', 'archer', 1500, 'enemy', 12, 2, { behaviour: 'hold' }),
    u('hj_archer2', 'archer', 1500, 'enemy', 12, 6, { behaviour: 'hold' }),
    u('hj_foot', 'foot', 1500, 'enemy', 8, 3),
    u('hj_foot2', 'cavalry', 1500, 'enemy', 8, 6),
  ],
  supplies: { player: 4500, enemy: 6000 },
  gates: [{ pos: at(10, 4), hp: 2500 }],
  castle: at(13, 4),
  retreat: { player: [at(0, 10), at(0, 0)] },
  maxDays: 30,
  seed: 194,
};

export const LAB_SCENARIOS = [FIELD_SCENARIO, SIEGE_SCENARIO];
