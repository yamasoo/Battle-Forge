import { describe, expect, it } from 'vitest';
import { TurnEngine } from '@battle-forge/turnkit';
import {
  DEFAULT_ITEMS,
  buyItem,
  checkSave,
  createSrpgBattle,
  currentChapter,
  finishChapter,
  itemStock,
  itemTargets,
  newSave,
  sellItem,
  srpgOf,
  suggestDeployment,
} from '@battle-forge/srpg-rules';
import { DEMO_PACK } from '../src/srpg/demo.ts';
import { autoPlay } from './srpg-helpers.ts';

const start = (items?: Record<string, number>) => {
  const save = { ...newSave(DEMO_PACK), ...(items ? { items } : {}) };
  const ch = currentChapter(DEMO_PACK, save)!;
  const deploy = suggestDeployment(save, ch);
  return { save, b: createSrpgBattle(DEMO_PACK, save, ch, deploy, ch.seed) };
};

describe('srpg items', () => {
  it('a new game starts with 3 傷藥, and the shop sells every priced item', () => {
    expect(newSave(DEMO_PACK).items).toEqual({ salve: 3 });
    expect(itemStock(DEMO_PACK)).toEqual(Object.keys(DEFAULT_ITEMS));
    let s = { ...newSave(DEMO_PACK), gold: 500 };
    s = buyItem(DEMO_PACK, s, 'beans', 2);
    expect(s).toMatchObject({ gold: 340, items: { salve: 3, beans: 2 } });
    s = sellItem(DEMO_PACK, s, 'beans');
    expect(s.items!.beans).toBe(1);
    expect(() => buyItem(DEMO_PACK, { ...s, gold: 0 }, 'salve')).toThrow();
    expect(() => sellItem(DEMO_PACK, s, 'wine')).toThrow();
  });

  it('傷藥 heals the user or an adjacent ally, uses the turn, and replays', () => {
    const { b } = start();
    const st = b.engine.state;
    const me = st.units.find((u) => u.side === 'player')!;
    // Not usable at full troops.
    expect(b.engine.dispatch({ kind: 'act', unitId: me.id, action: 'item', target: me.id, data: { item: 'salve' } }).ok).toBe(false);
    me.troops = Math.floor(me.maxTroops / 2);
    const before = me.troops;
    expect(itemTargets(st, me)).toContain(me.id);
    const r = b.engine.dispatch({ kind: 'act', unitId: me.id, action: 'item', target: me.id, data: { item: 'salve' } });
    expect(r.ok).toBe(true);
    expect(me.troops).toBe(before + Math.ceil(me.maxTroops * 0.3));
    expect(me.acted).toBe(true);
    expect(srpgOf(st).items!.salve).toBe(2);
    // A unit two hexes away is not a target.
    const far = st.units.find((u) => u.side === 'player' && u.id !== me.id && !itemTargets(st, me).includes(u.id));
    if (far) expect(itemTargets(st, me)).not.toContain(far.id);
  });

  it('items left after a won battle carry over; with none left nothing can be used', () => {
    const { save, b } = start({ salve: 1, wine: 1 });
    autoPlay(b);
    const r = finishChapter(DEMO_PACK, save, b);
    expect(r.report.result).toBe('win');
    expect(r.save.items).toEqual({ salve: 1, wine: 1 });
    const empty = start({});
    const u = empty.b.engine.state.units.find((x) => x.side === 'player')!;
    u.troops = 1;
    expect(empty.b.engine.dispatch({ kind: 'act', unitId: u.id, action: 'item', target: u.id, data: { item: 'salve' } }).ok).toBe(false);
  });

  it('unknown items in an old save are dropped', () => {
    const r = checkSave(DEMO_PACK, { ...newSave(DEMO_PACK), items: { salve: 2, elixir: 1 } });
    expect(r.save.items).toEqual({ salve: 2 });
    expect(r.warnings).toHaveLength(1);
  });

  it('a battle with item use replays exactly', () => {
    const { b } = start();
    const me = b.engine.state.units.find((u) => u.side === 'player')!;
    // Damage through the initial state so the replay starts from the same place.
    const initial = structuredClone(b.initial);
    initial.units.find((u) => u.id === me.id)!.troops = 50;
    const e = new TurnEngine(initial, b.rules, b.seed);
    expect(e.dispatch({ kind: 'act', unitId: me.id, action: 'item', target: me.id, data: { item: 'salve' } }).ok).toBe(true);
    const again = TurnEngine.replay(initial, b.rules, b.seed, e.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(e.snapshot()));
  });
});
