import { describe, expect, it } from 'vitest';
import { hexKey, hexNeighbors, parseHexKey } from '@battle-forge/hexgrid';
import { forecast, tacticOptions } from '@battle-forge/rtk-rules';
import { type SrpgPack, createSrpgBattle, newSave, srpgOf, validatePack } from '@battle-forge/srpg-rules';
import { DEMO_PACK } from '../src/srpg/demo.ts';
import { answer, buildSkeleton, newProject, toPack } from '../src/srpg/studio/model.ts';

const withModules = (on: Partial<Record<'bonds' | 'assist' | 'strategist' | 'favoredTerrain', boolean>>): SrpgPack => ({
  ...DEMO_PACK,
  rules: {
    ...DEMO_PACK.rules,
    modules: {
      bonds: { on: !!on.bonds, lead: 5, war: 5, maxAllies: 2 },
      assist: { on: !!on.assist, ratio: 0.3, exp: 6 },
      strategist: { on: !!on.strategist },
      favoredTerrain: { on: !!on.favoredTerrain, damageMul: 1.25 },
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
});
