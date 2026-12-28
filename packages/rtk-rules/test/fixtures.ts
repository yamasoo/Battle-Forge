import { type HexTuple, offsetToAxial, toTuple } from '@battle-forge/hexgrid';
import { DEFAULT_TACTICS, DEFAULT_TERRAINS, DEFAULT_UNIT_TYPES, type FieldScenarioSpec, type FieldUnitSpec, type RtkData } from '../src/index.ts';

export const DATA: RtkData = {
  terrains: DEFAULT_TERRAINS,
  unitTypes: DEFAULT_UNIT_TYPES,
  tactics: DEFAULT_TACTICS,
  officers: {
    a_lead: { id: 'a_lead', name: '甲帥', stats: { lead: 80, war: 70, int: 70, pol: 60, cha: 80 } },
    a_war: { id: 'a_war', name: '甲將', stats: { lead: 85, war: 95, int: 50, pol: 40, cha: 60 } },
    a_int: { id: 'a_int', name: '甲謀', stats: { lead: 60, war: 30, int: 95, pol: 80, cha: 70 } },
    b_lead: { id: 'b_lead', name: '乙帥', stats: { lead: 70, war: 60, int: 60, pol: 50, cha: 60 } },
    b_war: { id: 'b_war', name: '乙將', stats: { lead: 70, war: 75, int: 40, pol: 30, cha: 40 } },
    b_arch: { id: 'b_arch', name: '乙弓', stats: { lead: 60, war: 55, int: 50, pol: 40, cha: 40 } },
  },
};

export const at = (col: number, row: number): HexTuple => toTuple(offsetToAxial(col, row));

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

export function mapFrom(id: string, rows: string[]) {
  return { id, cols: rows[0].length, rows: rows.length, tiles: rows.flatMap((r) => [...r].map((c) => CODE[c])) };
}

export function openField(units: FieldUnitSpec[], extra: Partial<FieldScenarioSpec> = {}): FieldScenarioSpec {
  return {
    id: 'open',
    name: 'Open field',
    map: mapFrom('open', ['..........', '..ggg.....', '..ggf.....', '..........', '...m......', '..........']),
    attacker: 'a',
    defender: 'b',
    sides: ['a', 'b'],
    units,
    supplies: { a: 10000, b: 10000 },
    ...extra,
  };
}

/** A small walled town: gate on the west wall, castle in the middle. */
export function smallSiege(units: FieldUnitSpec[], extra: Partial<FieldScenarioSpec> = {}): FieldScenarioSpec {
  return {
    id: 'siege',
    name: 'Small siege',
    map: mapFrom('siege', ['..........', '...######.', '...#tttt#.', '...GttCt#.', '...#tttt#.', '...######.', '..........']),
    attacker: 'a',
    defender: 'b',
    sides: ['a', 'b'],
    units,
    supplies: { a: 10000, b: 10000 },
    gates: [{ pos: at(3, 3), hp: 600 }],
    castle: at(6, 3),
    ...extra,
  };
}
