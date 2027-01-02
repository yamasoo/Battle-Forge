import { describe, expect, it } from 'vitest';
import {
  HEX_DIRECTIONS,
  HexGrid,
  type HexTerrainSpec,
  IMPASSABLE,
  attackRange,
  axialToOffset,
  facingBetween,
  hex,
  hexCorners,
  hexDistance,
  hexKey,
  hexLine,
  hexNeighbors,
  hexRing,
  hexToPixel,
  hexesInRange,
  movementRange,
  offsetToAxial,
  parseHexKey,
  pixelToHex,
  threatRange,
  type Hex,
  type Occupant,
} from '../src/index.ts';

const T: Record<string, HexTerrainSpec> = {
  plain: { id: 'plain', name: '平原', moveCost: { foot: 1, cavalry: 1, archer: 1 } },
  forest: { id: 'forest', name: '森林', moveCost: { foot: 2, cavalry: 3, archer: 2 }, defenseBonus: 0.2, blocksSight: true, burnable: true },
  mountain: { id: 'mountain', name: '山地', moveCost: { foot: 3, archer: 3 }, defenseBonus: 0.3 },
  river: { id: 'river', name: '河川', moveCost: { navy: 1 }, water: true },
};

function grid(rows: string[]): HexGrid {
  const code: Record<string, string> = { '.': 'plain', f: 'forest', m: 'mountain', '~': 'river' };
  const tiles = rows.flatMap((r) => [...r].map((c) => code[c]));
  return new HexGrid({ id: 't', cols: rows[0].length, rows: rows.length, tiles }, T);
}

const noOne = (): Occupant => null;
const keys = (hs: Hex[]) => hs.map(hexKey).sort();

describe('coordinates', () => {
  it('distance is symmetric and counts steps', () => {
    expect(hexDistance(hex(0, 0), hex(0, 0))).toBe(0);
    expect(hexDistance(hex(0, 0), hex(3, 0))).toBe(3);
    expect(hexDistance(hex(0, 0), hex(2, -3))).toBe(3);
    expect(hexDistance(hex(-1, 4), hex(2, 0))).toBe(hexDistance(hex(2, 0), hex(-1, 4)));
  });

  it('every neighbour is one step away and there are six', () => {
    const n = hexNeighbors(hex(2, 3));
    expect(n).toHaveLength(6);
    for (const h of n) expect(hexDistance(h, hex(2, 3))).toBe(1);
    expect(new Set(n.map(hexKey)).size).toBe(6);
  });

  it('rings and ranges have the right sizes', () => {
    expect(hexRing(hex(0, 0), 0)).toHaveLength(1);
    expect(hexRing(hex(0, 0), 1)).toHaveLength(6);
    expect(hexRing(hex(0, 0), 3)).toHaveLength(18);
    for (const h of hexRing(hex(1, 1), 3)) expect(hexDistance(h, hex(1, 1))).toBe(3);
    expect(hexesInRange(hex(0, 0), 2)).toHaveLength(19);
  });

  it('keys round-trip and offset conversion is reversible', () => {
    expect(parseHexKey(hexKey(hex(-3, 5)))).toEqual(hex(-3, 5));
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 6; col++) expect(axialToOffset(offsetToAxial(col, row))).toEqual({ col, row });
    }
  });

  it('lines are contiguous and include both ends', () => {
    const line = hexLine(hex(0, 0), hex(4, -2));
    expect(line[0]).toEqual(hex(0, 0));
    expect(line.at(-1)).toEqual(hex(4, -2));
    expect(line).toHaveLength(5);
    for (let i = 1; i < line.length; i++) expect(hexDistance(line[i - 1], line[i])).toBe(1);
  });
});

describe('pixels and facing', () => {
  it('pixelToHex inverts hexToPixel', () => {
    for (const h of hexesInRange(hex(3, 2), 3)) {
      const p = hexToPixel(h, 20);
      expect(pixelToHex(p.x + 3, p.y - 2, 20)).toEqual(h);
    }
  });

  it('corners sit one size away from the centre', () => {
    const c = hexToPixel(hex(1, 1), 16);
    for (const p of hexCorners(hex(1, 1), 16)) expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(16);
  });

  it('facing follows HEX_DIRECTIONS and mirrors the left-hand three', () => {
    HEX_DIRECTIONS.forEach((d, i) => {
      const f = facingBetween(hex(0, 0), d);
      expect(f.dir).toBe(i);
      expect(f.mirrored).toBe(i >= 2 && i <= 4);
    });
  });
});

describe('map', () => {
  it('rejects bad specs', () => {
    expect(() => new HexGrid({ id: 'x', cols: 2, rows: 2, tiles: ['plain'] }, T)).toThrow(/tiles.length/);
    expect(() => new HexGrid({ id: 'x', cols: 1, rows: 1, tiles: ['lava'] }, T)).toThrow(/unknown terrain/);
  });

  it('reads terrain and move costs, impassable when missing', () => {
    const g = grid(['.m~']);
    expect(g.terrainIdAt(offsetToAxial(1, 0))).toBe('mountain');
    expect(g.moveCost(offsetToAxial(1, 0), 'foot')).toBe(3);
    expect(g.moveCost(offsetToAxial(1, 0), 'cavalry')).toBe(IMPASSABLE);
    expect(g.moveCost(offsetToAxial(2, 0), 'foot')).toBe(IMPASSABLE);
    expect(g.moveCost(hex(-5, 0), 'foot')).toBe(IMPASSABLE);
  });

  it('setTerrain changes a tile (gate broken open)', () => {
    const g = grid(['.m.']);
    g.setTerrain(offsetToAxial(1, 0), 'plain');
    expect(g.moveCost(offsetToAxial(1, 0), 'cavalry')).toBe(1);
  });

  it('forest between two hexes blocks line of sight', () => {
    const g = grid(['.f.', '...']);
    expect(g.hasLineOfSight(offsetToAxial(0, 0), offsetToAxial(2, 0))).toBe(false);
    expect(g.hasLineOfSight(offsetToAxial(0, 1), offsetToAxial(2, 1))).toBe(true);
    expect(g.hasLineOfSight(offsetToAxial(0, 0), offsetToAxial(1, 0))).toBe(true); // adjacent, nothing between
  });
});

describe('movement range', () => {
  it('open plain: move 2 reaches every hex within two steps', () => {
    const g = grid(Array(7).fill('.......'));
    const o = offsetToAxial(3, 3);
    const r = movementRange({ grid: g, origin: o, move: 2, moveType: 'foot', occupantAt: noOne });
    expect(r.destinations).toHaveLength(19);
  });

  it('terrain costs and impassable tiles limit the range', () => {
    const g = grid(['.f.', '...']);
    const o = offsetToAxial(0, 0);
    const foot = movementRange({ grid: g, origin: o, move: 2, moveType: 'foot', occupantAt: noOne });
    expect(foot.costs.get(hexKey(offsetToAxial(1, 0)))).toBe(2);
    const cav = movementRange({ grid: g, origin: o, move: 2, moveType: 'cavalry', occupantAt: noOne });
    expect(cav.costs.has(hexKey(offsetToAxial(1, 0)))).toBe(false); // forest costs 3 for cavalry
    const river = grid(['.~.']);
    const r = movementRange({ grid: river, origin: offsetToAxial(0, 0), move: 5, moveType: 'foot', occupantAt: noOne });
    expect(keys(r.destinations)).toEqual([hexKey(offsetToAxial(0, 0))]);
  });

  it('passes through friends but cannot stop on them; enemies block', () => {
    const g = grid(['.....']);
    const o = offsetToAxial(0, 0);
    const friendAt = hexKey(offsetToAxial(1, 0));
    const occ = (h: Hex): Occupant => (hexKey(h) === friendAt ? 'friend' : null);
    const r = movementRange({ grid: g, origin: o, move: 3, moveType: 'foot', occupantAt: occ, zoc: false });
    expect(r.costs.has(friendAt)).toBe(true);
    expect(keys(r.destinations)).not.toContain(friendAt);
    expect(keys(r.destinations)).toContain(hexKey(offsetToAxial(2, 0)));

    const enemyAt = friendAt;
    const occE = (h: Hex): Occupant => (hexKey(h) === enemyAt ? 'enemy' : null);
    const re = movementRange({ grid: g, origin: o, move: 3, moveType: 'foot', occupantAt: occE, zoc: false });
    expect(keys(re.destinations)).not.toContain(enemyAt);
    expect(keys(re.destinations)).not.toContain(hexKey(offsetToAxial(2, 0))); // a 1-row corridor is blocked
  });

  it('ZOC: entering a hex next to an enemy stops further movement', () => {
    const g = grid(['......']);
    const o = offsetToAxial(0, 0);
    const enemy = hexKey(offsetToAxial(3, 0));
    const occ = (h: Hex): Occupant => (hexKey(h) === enemy ? 'enemy' : null);
    const on = movementRange({ grid: g, origin: o, move: 5, moveType: 'foot', occupantAt: occ, zoc: true });
    expect(keys(on.destinations)).toContain(hexKey(offsetToAxial(2, 0)));
    // A one-row strip: the enemy blocks anyway; check a wider map instead.
    const wide = grid(['......', '......', '......']);
    const e2 = hexKey(offsetToAxial(3, 1));
    const occ2 = (h: Hex): Occupant => (hexKey(h) === e2 ? 'enemy' : null);
    const z = movementRange({ grid: wide, origin: offsetToAxial(0, 1), move: 6, moveType: 'foot', occupantAt: occ2, zoc: true });
    const noz = movementRange({ grid: wide, origin: offsetToAxial(0, 1), move: 6, moveType: 'foot', occupantAt: occ2, zoc: false });
    expect(z.destinations.length).toBeLessThan(noz.destinations.length);
    // The hex right next to the enemy is reachable, but nothing is reached *through* it.
    expect(keys(z.destinations)).toContain(hexKey(offsetToAxial(2, 1)));
  });

  it('a unit starting next to an enemy can still move away', () => {
    const g = grid(['....']);
    const enemy = hexKey(offsetToAxial(1, 0));
    const occ = (h: Hex): Occupant => (hexKey(h) === enemy ? 'enemy' : null);
    const wide = grid(['....', '....']);
    const r = movementRange({ grid: wide, origin: offsetToAxial(0, 0), move: 2, moveType: 'foot', occupantAt: occ, zoc: true });
    expect(r.destinations.length).toBeGreaterThan(1);
    void g;
  });

  it('pathTo returns a contiguous cheapest path, null for unreachable', () => {
    const g = grid(['.f..', '....']);
    const o = offsetToAxial(0, 0);
    const r = movementRange({ grid: g, origin: o, move: 4, moveType: 'foot', occupantAt: noOne });
    const target = offsetToAxial(3, 0);
    const path = r.pathTo(target)!;
    expect(path[0]).toEqual(o);
    expect(path.at(-1)).toEqual(target);
    for (let i = 1; i < path.length; i++) expect(hexDistance(path[i - 1], path[i])).toBe(1);
    const cost = path.slice(1).reduce((s, h) => s + g.moveCost(h, 'foot'), 0);
    expect(cost).toBe(r.costs.get(hexKey(target)));
    expect(r.pathTo(hex(40, 40))).toBeNull();
  });

  it('is deterministic', () => {
    const g = grid(['.f.m.', '..f..', 'm....']);
    const run = () => movementRange({ grid: g, origin: offsetToAxial(2, 1), move: 4, moveType: 'foot', occupantAt: noOne });
    expect(keys(run().destinations)).toEqual(keys(run().destinations));
    expect(run().pathTo(offsetToAxial(4, 2))).toEqual(run().pathTo(offsetToAxial(4, 2)));
  });
});

describe('attack and threat range', () => {
  it('archers hit at 2 but not 1 when minRange is 2', () => {
    const g = grid(Array(5).fill('.....'));
    const c = offsetToAxial(2, 2);
    const r = attackRange(g, [c], 2, 2);
    expect(r).toHaveLength(12);
    for (const h of r) expect(hexDistance(h, c)).toBe(2);
    expect(attackRange(g, [c], 1, 2)).toHaveLength(18);
  });

  it('threat range = movement + reach of every enemy', () => {
    const g = grid(Array(5).fill('.....'));
    const u = { pos: offsetToAxial(0, 0), move: 1, moveType: 'foot', minRange: 1, maxRange: 1 };
    const t = threatRange(g, [u], () => noOne);
    // Can reach distance 1, then attack one further: everything within 2 of the corner, in bounds.
    for (const k of t) expect(hexDistance(parseHexKey(k), u.pos)).toBeLessThanOrEqual(2);
    expect(t.has(hexKey(offsetToAxial(0, 2)))).toBe(true);
  });
});
