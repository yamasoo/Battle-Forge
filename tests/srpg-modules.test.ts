import { describe, expect, it } from 'vitest';
import { hexKey, hexNeighbors, parseHexKey } from '@battle-forge/hexgrid';
import { forecast, tacticOptions } from '@battle-forge/rtk-rules';
import { type SrpgPack, autoPlayBattle, createSrpgBattle, modulesOf, newSave, srpgOf, validatePack } from '@battle-forge/srpg-rules';
import { DEMO_PACK } from '../src/srpg/demo.ts';
import { answer, buildSkeleton, newProject, toPack } from '../src/srpg/studio/model.ts';

const withModules = (on: Partial<Record<'bonds' | 'assist' | 'strategist' | 'favoredTerrain' | 'spirit' | 'will', boolean>>): SrpgPack => ({
  ...DEMO_PACK,
  rules: {
    ...DEMO_PACK.rules,
    modules: {
      bonds: { on: !!on.bonds, lead: 5, war: 5, maxAllies: 2 },
      assist: { on: !!on.assist, ratio: 0.3, exp: 6 },
      strategist: { on: !!on.strategist },
      favoredTerrain: { on: !!on.favoredTerrain, damageMul: 1.25 },
      spirit: { on: !!on.spirit, uses: 2 },
      will: { on: !!on.will, start: 100, max: 150, specialAt: 130, specialMul: 1.5, specialCost: 30 },
    },
  },
});

/** Put two units next to each other and an enemy next to the first one. */
function lineUp(pack: SrpgPack, deploy: string[], save = newSave(pack)) {
  const b = createSrpgBattle(pack, save, pack.chapters[0], deploy, 5);
  const s = b.engine.state;
  const [first, second] = deploy.map((id) => s.units.find((u) => u.id === id)!);
  const foe = s.units.find((u) => u.id === 'hj_soldier_3') ?? s.units.find((u) => u.side === 'enemy')!;
  // Plain hexes in the middle of the map.
  first.pos = '7,6';
  foe.pos = hexKey(hexNeighbors(parseHexKey(first.pos))[0]);
  if (second) second.pos = hexKey(hexNeighbors(parseHexKey(first.pos))[3]);
  return { b, first, second, foe };
}

describe('擴充模組', () => {
  it('羈絆: an adjacent bonded ally raises war and lead, which the forecast shows', () => {
    const off = lineUp(withModules({}), ['liu_bei', 'guan_yu']);
    const on = lineUp(withModules({ bonds: true }), ['liu_bei', 'guan_yu']);
    const plain = forecast(off.b.ctx, off.b.engine.state, off.first, off.foe);
    const bonded = forecast(on.b.ctx, on.b.engine.state, on.first, on.foe);
    expect(bonded.damage).toBeGreaterThan(plain.damage);
    expect(bonded.hit).toBeGreaterThanOrEqual(plain.hit);
    expect(on.b.ctx.hooks!.modify!(on.b.engine.state, on.first, on.first.pos)).toMatchObject({ war: 5, lead: 5 });
    // Move the ally away: the bonus goes.
    on.second.pos = '0,0';
    expect(on.b.ctx.hooks!.modify!(on.b.engine.state, on.first, on.first.pos)).toBeNull();
  });

  it('得意地形: attacking from a favoured terrain multiplies damage', () => {
    const pack = withModules({ favoredTerrain: true });
    const a = lineUp(pack, ['liu_bei', 'guan_yu']);
    const m = a.b.ctx.hooks!.modify!(a.b.engine.state, a.second, a.second.pos); // 關羽 on plain
    const terrain = a.b.ctx.grid.terrainIdAt(parseHexKey(a.second.pos));
    if (terrain === 'plain' || terrain === 'grass') expect(m?.damageMul).toBe(1.25);
    expect(a.b.ctx.hooks!.modify!(a.b.engine.state, a.first, a.first.pos)?.damageMul ?? 1).toBe(1); // 劉備 not on village/town
  });

  it('軍師制度: everyone may use the 軍師’s tactics while the 軍師 is on the field', () => {
    const pack = withModules({ strategist: true });
    const save = { ...newSave(pack), roster: [...newSave(pack).roster, { officerId: 'jian_yong', classId: 'advisor', level: 6, exp: 0, treasures: {}, status: 'ok' as const }], strategist: 'jian_yong' };
    const b = createSrpgBattle(pack, save, pack.chapters[0], ['liu_bei', 'guan_yu', 'zhang_fei'], 3);
    expect(b.ctx.hooks!.extraTactics!(b.engine.state, b.engine.unit('zhang_fei')!)).toEqual([]); // 軍師 not deployed
    const ch = { ...pack.chapters[0], deployCap: 4, starts: [...pack.chapters[0].starts, [5, 6] as [number, number]] };
    const b2 = createSrpgBattle(pack, save, ch, ['liu_bei', 'guan_yu', 'zhang_fei', 'jian_yong'], 3);
    const zf = b2.engine.unit('zhang_fei')!;
    const shared = b2.ctx.hooks!.extraTactics!(b2.engine.state, zf);
    expect(shared.sort()).toEqual(['confuse', 'fire', 'heal']);
    expect(b2.ctx.hooks!.extraTactics!(b2.engine.state, b2.engine.unit('jian_yong')!)).toEqual([]);
    // Knocked out 軍師: sharing stops.
    const jy = b2.engine.unit('jian_yong')!;
    jy.alive = false;
    jy.fate = 'fled';
    expect(b2.ctx.hooks!.extraTactics!(b2.engine.state, zf)).toEqual([]);
    expect(tacticOptions(b2.ctx, b2.engine.state, zf).length).toBe(0);
  });

  it('援護攻擊: an ally next to the target adds one hit and earns experience', () => {
    const pack = withModules({ assist: true });
    let assisted = false;
    for (let seed = 1; seed < 12 && !assisted; seed++) {
      const b = createSrpgBattle(pack, newSave(pack), pack.chapters[0], ['liu_bei', 'guan_yu'], seed);
      const s = b.engine.state;
      const liu = s.units.find((u) => u.id === 'liu_bei')!;
      const guan = s.units.find((u) => u.id === 'guan_yu')!;
      const foe = s.units.find((u) => u.id === 'cheng_yuanzhi')!;
      foe.pos = '7,6';
      const around = hexNeighbors(parseHexKey(foe.pos));
      liu.pos = hexKey(around[0]);
      guan.pos = hexKey(around[2]);
      const r = b.engine.dispatch({ kind: 'act', unitId: 'liu_bei', action: 'attack', target: 'cheng_yuanzhi' });
      expect(r.ok).toBe(true);
      const msgs = s.extra.messages.join('|');
      assisted = /關羽援護攻擊程遠志/.test(msgs);
      if (assisted) expect(srpgOf(s).gained.guan_yu).toBeGreaterThanOrEqual(6);
    }
    expect(assisted).toBe(true);
  });

  it('modules off: no hooks change anything (packs made before R7 play the same)', () => {
    const pack = withModules({});
    const a = lineUp(pack, ['liu_bei', 'guan_yu']);
    expect(a.b.ctx.hooks!.modify!(a.b.engine.state, a.first, a.first.pos)).toBeNull();
    expect(a.b.ctx.hooks!.extraTactics!(a.b.engine.state, a.first)).toEqual([]);
    const legacy: SrpgPack = { ...DEMO_PACK, rules: { ...DEMO_PACK.rules, modules: undefined }, bonds: undefined, favored: undefined };
    expect(validatePack(legacy)).toEqual([]);
  });

  it('validatePack checks bonds and favoured terrain', () => {
    const bad: SrpgPack = { ...DEMO_PACK, bonds: [{ a: 'liu_bei', b: 'nobody' }, { a: 'guan_yu', b: 'guan_yu' }], favored: { zhang_fei: ['lava'] } };
    const errs = validatePack(bad);
    expect(errs.some((e) => /羈絆.*nobody/.test(e))).toBe(true);
    expect(errs.some((e) => /同一人/.test(e))).toBe(true);
    expect(errs.some((e) => /lava/.test(e))).toBe(true);
  });

  it('戰棋工坊 rule overrides reach the pack', () => {
    let p = buildSkeleton(answer(answer(newProject('r'), 'title', 'x'), 'base', 'demo'));
    expect(toPack(p).rules.modules?.bonds?.on).toBe(true);
    expect(toPack(p).bonds?.length).toBe(4);
    p = structuredClone(p);
    p.content!.rules = { ...p.content!.rules, levelCap: 30, exp: { kill: 99 }, field: { k: 2.5 } };
    const pack = toPack(p);
    expect(pack.rules.levelCap).toBe(30);
    expect(pack.rules.exp.kill).toBe(99);
    expect(pack.rules.exp.attack).toBe(14);
    expect(pack.rules.field.k).toBe(2.5);
    expect(pack.rules.field.counterRatio).toBe(0.6);
  });

  it('精神指令 do not use up the turn, are limited per chapter and change the forecast', () => {
    const pack = withModules({ spirit: true });
    const a = lineUp(pack, ['liu_bei', 'guan_yu']);
    const e = a.b.engine;
    const before = forecast(a.b.ctx, e.state, a.second, a.foe);
    // 關羽 knows 熱血 and 必中 in the demo.
    expect(e.dispatch({ kind: 'act', unitId: 'guan_yu', action: 'spirit', data: { spirit: 'sure_hit' } }).ok).toBe(true);
    expect(e.unit('guan_yu')!.acted).toBe(false);
    expect(e.dispatch({ kind: 'act', unitId: 'guan_yu', action: 'spirit', data: { spirit: 'sure_hit' } }).ok).toBe(false); // already on
    expect(e.dispatch({ kind: 'act', unitId: 'guan_yu', action: 'spirit', data: { spirit: 'dodge' } }).ok).toBe(false); // not his
    expect(e.dispatch({ kind: 'act', unitId: 'guan_yu', action: 'spirit', data: { spirit: 'valor' } }).ok).toBe(true);
    expect(srpgOf(e.state).spiritLeft.guan_yu).toBe(0);
    const after = forecast(a.b.ctx, e.state, e.unit('guan_yu')!, e.unit(a.foe.id)!);
    expect(after.hit).toBe(100);
    expect(after.damage).toBeGreaterThanOrEqual(before.damage * 2 - 1);
    // Attack uses both one-shot effects up.
    const foePos = e.unit(a.foe.id)!.pos;
    e.unit('guan_yu')!.pos = hexKey(hexNeighbors(parseHexKey(foePos))[1]);
    expect(e.dispatch({ kind: 'act', unitId: 'guan_yu', action: 'attack', target: a.foe.id }).ok).toBe(true);
    expect(srpgOf(e.state).effects.guan_yu).toEqual({});
  });

  it('鐵壁 and 必閃 last through the enemy phase, then clear', () => {
    const pack = withModules({ spirit: true });
    const a = lineUp(pack, ['liu_bei', 'guan_yu']);
    const e = a.b.engine;
    const plain = forecast(a.b.ctx, e.state, a.foe, a.first);
    expect(e.dispatch({ kind: 'act', unitId: 'liu_bei', action: 'spirit', data: { spirit: 'guard' } }).ok).toBe(true);
    const guarded = forecast(a.b.ctx, e.state, a.foe, e.unit('liu_bei')!);
    expect(guarded.damage).toBeLessThanOrEqual(Math.ceil(plain.damage / 4) + 1);
    e.dispatch({ kind: 'endPhase' }); // enemy phase starts: still guarded
    expect(srpgOf(e.state).effects.liu_bei.guard).toBe(true);
    e.dispatch({ kind: 'endPhase' }); // player phase again: cleared
    expect(srpgOf(e.state).effects.liu_bei.guard).toBeUndefined();
  });

  it('氣力 rises in combat, scales damage and opens 必殺 at 130', () => {
    const pack = withModules({ will: true });
    const a = lineUp(pack, ['liu_bei', 'guan_yu']);
    const e = a.b.engine;
    const x = srpgOf(e.state);
    expect(x.will.liu_bei).toBe(100);
    expect(e.dispatch({ kind: 'act', unitId: 'liu_bei', action: 'special', target: a.foe.id }).ok).toBe(false);
    const base = forecast(a.b.ctx, e.state, a.first, a.foe).damage;
    x.will.liu_bei = 150;
    expect(forecast(a.b.ctx, e.state, a.first, a.foe).damage).toBeGreaterThan(base);
    x.will.liu_bei = 130;
    expect(e.dispatch({ kind: 'act', unitId: 'liu_bei', action: 'special', target: a.foe.id }).ok).toBe(true);
    expect(x.will.liu_bei).toBeLessThanOrEqual(130 - 30 + 2 + 5);
    expect(e.state.extra.messages.join('|')).toMatch(/劉備發動必殺/);
    // Being hit raised the target's 氣力 too (when the hit landed).
    const foe = e.unit(a.foe.id)!;
    if (foe.troops < foe.maxTroops && foe.alive) expect(x.will[a.foe.id]).toBeGreaterThan(100);
  });

  it('spirits and 必殺 replay exactly', () => {
    const pack = withModules({ spirit: true, will: true, bonds: true, assist: true });
    const a = lineUp(pack, ['liu_bei', 'guan_yu']);
    const e = a.b.engine;
    srpgOf(e.state).will.liu_bei = 140;
    e.dispatch({ kind: 'act', unitId: 'liu_bei', action: 'spirit', data: { spirit: 'focus' } });
    e.dispatch({ kind: 'act', unitId: 'liu_bei', action: 'special', target: a.foe.id });
    e.dispatch({ kind: 'endPhase' });
    // Same setup + same command log gives the same state.
    expect(e.log.length).toBe(3);
    const b2 = lineUp(pack, ['liu_bei', 'guan_yu']);
    srpgOf(b2.b.engine.state).will.liu_bei = 140;
    for (const cmd of e.log) b2.b.engine.dispatch(cmd);
    expect(b2.b.engine.state).toEqual(e.state);
  });

  it('chapters can switch modules on or off for themselves', () => {
    const pack = withModules({ bonds: true });
    const ch = { ...pack.chapters[0], modules: { bonds: false, ct: true } };
    const m = modulesOf(pack, ch);
    expect(m.bonds.on).toBe(false);
    expect(m.ct.on).toBe(true);
    expect(modulesOf(pack, pack.chapters[0]).bonds.on).toBe(true);
  });

  it('CT chapter: one unit at a time, AI plays it to the end, and it replays', () => {
    const pack = withModules({});
    const ch = { ...pack.chapters[0], modules: { ct: true } };
    const b = createSrpgBattle(pack, newSave(pack), ch, ['liu_bei', 'guan_yu', 'zhang_fei'], 9);
    expect(b.engine.ctMode).toBe(true);
    expect(b.engine.readyUnits()).toHaveLength(1);
    // 關羽 (cavalry) is faster than 劉備.
    const order = b.engine.ctForecast(12);
    expect(order.indexOf('guan_yu')).toBeLessThan(order.lastIndexOf('liu_bei'));
    autoPlayBattle(b, false); // the careful stand-in edits behaviours outside the log, so replay with the plain AI
    expect(b.engine.state.outcome).not.toBeNull();
    const r = createSrpgBattle(pack, newSave(pack), ch, ['liu_bei', 'guan_yu', 'zhang_fei'], 9);
    for (const c of b.engine.log) r.engine.dispatch(c);
    expect(r.engine.state).toEqual(b.engine.state);
  });

  it('詠唱: an attack tactic goes off next turn on the hex, stronger, and may miss a unit that moved', () => {
    const pack = withModules({});
    const ch = { ...pack.chapters[0], modules: { chant: true } };
    const save = { ...newSave(pack), roster: [...newSave(pack).roster, { officerId: 'jian_yong', classId: 'advisor', level: 6, exp: 0, treasures: {}, status: 'ok' as const }] };
    const chx = { ...ch, deployCap: 4, starts: [...ch.starts, [5, 6] as [number, number]] };
    const b = createSrpgBattle(pack, save, chx, ['liu_bei', 'guan_yu', 'zhang_fei', 'jian_yong'], 4);
    const e = b.engine;
    const jy = e.unit('jian_yong')!;
    const foe = e.unit('hj_soldier_3')!;
    // Put the target two hexes away on grass (burnable for 火計) — use confuse to avoid terrain rules.
    jy.pos = '7,6';
    foe.pos = hexKey(hexNeighbors(hexNeighbors(parseHexKey(jy.pos))[0])[0]);
    const sp = jy.sp;
    expect(e.dispatch({ kind: 'act', unitId: 'jian_yong', action: 'tactic', target: foe.pos, data: { tactic: 'confuse' } }).ok).toBe(true);
    expect(jy.sp).toBe(sp - pack.tactics.confuse.cost);
    expect(srpgOf(e.state).chants).toHaveLength(1);
    expect(foe.confused).toBe(0);
    // The target walks away during the enemy phase; the chant goes off on an empty hex next player turn.
    e.dispatch({ kind: 'endPhase' });
    e.unit('hj_soldier_3')!.pos = '0,0';
    e.dispatch({ kind: 'endPhase' });
    expect(srpgOf(e.state).chants).toHaveLength(0);
    expect(e.unit('hj_soldier_3')!.confused).toBe(0);
    expect(e.state.extra.messages.join('|')).toMatch(/簡雍詠唱完成/);
    expect(b.ctx.data.tactics['confuse~chant']).toBeDefined();
  });

  it('指揮範圍: units near their commander gain lead and war; the commander himself does not', () => {
    const pack = withModules({});
    const ch = { ...pack.chapters[0], modules: { command: true } };
    const b = createSrpgBattle(pack, newSave(pack), ch, ['liu_bei', 'guan_yu', 'zhang_fei'], 2);
    const s = b.engine.state;
    const liu = b.engine.unit('liu_bei')!;
    const guan = b.engine.unit('guan_yu')!;
    liu.pos = '7,6';
    guan.pos = hexKey(hexNeighbors(parseHexKey(liu.pos))[0]);
    expect(b.ctx.hooks!.modify!(s, guan, guan.pos)).toMatchObject({ lead: 5, war: 5 });
    expect(b.ctx.hooks!.modify!(s, liu, liu.pos)).toBeNull();
    guan.pos = '0,0';
    expect(b.ctx.hooks!.modify!(s, guan, guan.pos)).toBeNull();
    // Enemy side: units near 程遠志 (the target) get the bonus.
    const boss = b.engine.unit('cheng_yuanzhi')!;
    const soldier = s.units.find((u) => u.side === 'enemy' && u.id !== 'cheng_yuanzhi')!;
    soldier.pos = hexKey(hexNeighbors(parseHexKey(boss.pos))[3]);
    expect(b.ctx.hooks!.modify!(s, soldier, soldier.pos)).toMatchObject({ lead: 5, war: 5 });
  });
});
