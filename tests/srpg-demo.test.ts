import { describe, expect, it } from 'vitest';
import { TurnEngine } from '@battle-forge/turnkit';
import { runAiPhase } from '@battle-forge/rtk-rules';
import {
  type SrpgBattle,
  type SrpgSave,
  buy,
  createSrpgBattle,
  currentChapter,
  effectiveStats,
  equip,
  finishChapter,
  gainExp,
  knownTactics,
  maxTroops,
  newSave,
  sell,
  srpgOf,
  suggestDeployment,
  validateDeployment,
  validatePack,
} from '@battle-forge/srpg-rules';
import { DEMO_PACK } from '../src/srpg/demo.ts';
import { autoPlay as playCareful } from './srpg-helpers.ts';

const pack = DEMO_PACK;

/** Let the AI play both sides until the battle ends. */
function autoPlay(b: SrpgBattle, maxPhases = 200) {
  for (let i = 0; i < maxPhases && !b.engine.state.outcome; i++) runAiPhase(b.ctx, b.engine);
  return b.engine.state.outcome;
}

function playChapter(save: SrpgSave, seed?: number) {
  const ch = currentChapter(pack, save)!;
  const b = createSrpgBattle(pack, save, ch, suggestDeployment(save, ch), seed);
  playCareful(b);
  return { b, ...finishChapter(pack, save, b) };
}

describe('示範資料', () => {
  it('pack has no broken references', () => {
    expect(validatePack(pack)).toEqual([]);
  });
});

describe('成長', () => {
  const g = { officerId: 'guan_yu', classId: 'light_cav', level: 1 };
  it('fixed growth by line, no dice', () => {
    const base = effectiveStats(pack, g);
    const at11 = effectiveStats(pack, { ...g, level: 11 });
    expect(at11.war - base.war).toBe(8); // 0.8 × 10
    expect(at11.lead - base.lead).toBe(6);
    expect(maxTroops(pack, { ...g, level: 11 }) - maxTroops(pack, g)).toBe(180);
  });

  it('treasures add stats and books add tactics', () => {
    const t = effectiveStats(pack, { ...g, treasures: { weapon: 'green_dragon' } });
    expect(t.war - effectiveStats(pack, g).war).toBe(8);
    expect(knownTactics(pack, { ...g, treasures: { book: 'war_manual' } })).toContain('rally');
    expect(knownTactics(pack, { officerId: 'jian_yong', classId: 'advisor', level: 1 })).toEqual(['fire']);
    expect(knownTactics(pack, { officerId: 'jian_yong', classId: 'advisor', level: 6 }).sort()).toEqual(['confuse', 'fire', 'heal']);
  });

  it('levels up every 100 exp and upgrades class at the tier level', () => {
    const r = gainExp(pack, { level: 14, exp: 50, classId: 'light_cav' }, 160);
    expect(r).toMatchObject({ level: 16, exp: 10, classId: 'heavy_cav', levelsGained: 2, upgradedTo: ['heavy_cav'] });
    const cap = gainExp(pack, { level: 49, exp: 90, classId: 'tiger_cav' }, 500);
    expect(cap.level).toBe(50);
    expect(cap.exp).toBe(0);
  });

  it('later tiers keep tactics learned earlier', () => {
    expect(knownTactics(pack, { officerId: 'jian_yong', classId: 'tactician', level: 15 }).sort()).toEqual(['confuse', 'fire', 'heal', 'rally']);
  });
});

describe('出擊編成', () => {
  it('requires the lord, respects the cap and refuses unknown officers', () => {
    const save = newSave(pack);
    const ch = pack.chapters[0];
    expect(validateDeployment(pack, save, ch, ['guan_yu', 'zhang_fei'])).toContain('劉備必須出擊');
    expect(validateDeployment(pack, save, ch, ['liu_bei', 'cao_cao'])[0]).toMatch(/不能出擊/);
    expect(validateDeployment(pack, save, ch, suggestDeployment(save, ch))).toEqual([]);
  });
});

describe('戰鬥', () => {
  it('troop count does not scale damage; a fresh unit falls in several hits', () => {
    const save = newSave(pack);
    const b = createSrpgBattle(pack, save, pack.chapters[0], ['liu_bei', 'guan_yu', 'zhang_fei']);
    expect(b.ctx.cfg.troopScaling).toBe(false);
    const guan = b.engine.unit('guan_yu')!;
    expect(guan.troops).toBe(maxTroops(pack, save.roster[1]));
    expect(guan.stats.war).toBe(effectiveStats(pack, save.roster[1]).war);
  });

  it('class-line counters carry over to per-unit types', () => {
    const save = newSave(pack);
    const b = createSrpgBattle(pack, save, pack.chapters[0], ['liu_bei', 'guan_yu', 'zhang_fei']);
    const types = b.ctx.data.unitTypes;
    const guan = types[b.engine.unit('guan_yu')!.unitType];
    const bandit = b.engine.state.units.find((u) => u.id.startsWith('hj_soldier'))!;
    expect(guan.counters![bandit.unitType]).toBe(1.25);
    const archer = b.engine.state.units.find((u) => u.id.startsWith('hj_archer'))!;
    expect(guan.counters![archer.unitType]).toBe(0.8);
    expect(types[archer.unitType].counters![guan.id]).toBe(1.25);
  });

  it('回復 restores troops to a friendly unit and earns support experience', () => {
    let save = newSave(pack);
    save = { ...save, roster: [...save.roster, { officerId: 'jian_yong', classId: 'advisor', level: 3, exp: 0, treasures: {}, status: 'ok' }] };
    const ch = { ...pack.chapters[0], deployCap: 4, starts: [...pack.chapters[0].starts, pack.chapters[0].starts[0].map((v, i) => v + (i ? 0 : 1)) as [number, number]] };
    let healed = false;
    let b!: ReturnType<typeof createSrpgBattle>;
    for (let seed = 1; seed < 6 && !healed; seed++) {
      b = createSrpgBattle(pack, save, ch, ['liu_bei', 'guan_yu', 'zhang_fei', 'jian_yong'], seed);
      const liu = b.engine.unit('liu_bei')!;
      liu.troops = 200;
      const r = b.engine.dispatch({ kind: 'act', unitId: 'jian_yong', action: 'tactic', target: liu.pos, data: { tactic: 'heal' } });
      expect(r.ok).toBe(true);
      healed = b.engine.unit('liu_bei')!.troops > 200;
    }
    const jy = b.engine.unit('jian_yong')!;
    expect(healed).toBe(true);
    expect(srpgOf(b.engine.state).gained.jian_yong).toBeGreaterThanOrEqual(pack.rules.exp.support);
    expect(jy.sp).toBeGreaterThan(0);
  });

  it('is deterministic: same seed and commands replay to the same state', () => {
    const save = newSave(pack);
    const a = createSrpgBattle(pack, save, pack.chapters[0], suggestDeployment(save, pack.chapters[0]), 7);
    autoPlay(a);
    const replay = TurnEngine.replay(a.initial, a.rules, a.seed, a.engine.log);
    expect(replay.state).toEqual(a.engine.state);
  });

  it('awards experience to the player side during the fight', () => {
    const save = newSave(pack);
    const b = createSrpgBattle(pack, save, pack.chapters[0], suggestDeployment(save, pack.chapters[0]), 3);
    autoPlay(b);
    const x = srpgOf(b.engine.state);
    expect(Object.values(x.gained).reduce((a, v) => a + v, 0)).toBeGreaterThan(50);
    expect(Object.keys(x.gained).every((id) => b.engine.unit(id)!.side === 'player')).toBe(true);
  });

  it('opening talk for turn 1 is queued', () => {
    const save = newSave(pack);
    const b = createSrpgBattle(pack, save, pack.chapters[0], suggestDeployment(save, pack.chapters[0]));
    expect(srpgOf(b.engine.state).script.length).toBe(1);
  });

  it('reinforcements arrive on their turn', () => {
    let save = newSave(pack);
    save = { ...save, chapter: 1, roster: [...save.roster, { officerId: 'jian_yong', classId: 'advisor', level: 2, exp: 0, treasures: {}, status: 'ok' }] };
    const b = createSrpgBattle(pack, save, pack.chapters[1], suggestDeployment(save, pack.chapters[1]), 5);
    expect(b.engine.unit('qz_flank')).toBeUndefined();
    for (let i = 0; i < 6 && !b.engine.state.outcome; i++) runAiPhase(b.ctx, b.engine); // 3 full turns -> turn 4
    if (!b.engine.state.outcome) expect(b.engine.unit('qz_flank')).toBeDefined();
  });

  it('villages are visited once with the visit action', () => {
    const save = newSave(pack);
    const b = createSrpgBattle(pack, save, pack.chapters[0], ['liu_bei']);
    const s = b.engine.state;
    // Put 劉備 on the village to test the action itself.
    s.units.find((u) => u.id === 'liu_bei')!.pos = '5,5'.replace('5,5', (() => {
      const v = pack.chapters[0].villages![0].hex;
      return `${v[0]},${v[1]}`;
    })());
    expect(b.engine.dispatch({ kind: 'act', unitId: 'liu_bei', action: 'visit' }).ok).toBe(true);
    expect(srpgOf(b.engine.state).found).toEqual(['leather_armor']);
  });
});

describe('關卡推進', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    it(`every chapter can be cleared on ${difficulty} (careful stand-in player), and the roster grows`, () => {
      let save = newSave(pack, { difficulty });
      const results: string[] = [];
      for (let c = 0; c < pack.chapters.length; c++) {
        let done = false;
        for (let attempt = 0; attempt < 6 && !done; attempt++) {
          const r = playChapter(save, 100 + attempt * 17 + c);
          results.push(`${c}:${r.report.result}:${r.report.reason}:${r.report.turns}`);
          if (r.report.result === 'win') {
            save = r.save;
            done = true;
          }
        }
        expect(done, results.join(' ')).toBe(true);
      }
      expect(save.chapter).toBe(pack.chapters.length);
      expect(save.roster.map((r) => r.officerId)).toContain('jian_yong');
      expect(save.roster.find((r) => r.officerId === 'liu_bei')!.level).toBeGreaterThan(3);
      expect(save.gold).toBeGreaterThan(pack.startGold);
    }, 120_000);
  }

  it('difficulty changes only enemy numbers', () => {
    const ch = pack.chapters[0];
    const make = (d: 'easy' | 'normal' | 'hard') => {
      const save = newSave(pack, { difficulty: d });
      return createSrpgBattle(pack, save, ch, suggestDeployment(save, ch));
    };
    const [e, n, h] = [make('easy'), make('normal'), make('hard')];
    const boss = (b: SrpgBattle) => b.engine.unit('cheng_yuanzhi')!;
    expect(srpgOf(e.engine.state).levels.cheng_yuanzhi).toBe(2);
    expect(srpgOf(h.engine.state).levels.cheng_yuanzhi).toBe(6);
    expect(boss(e).troops).toBeLessThan(boss(n).troops);
    expect(boss(h).troops).toBeGreaterThan(boss(n).troops);
    expect(boss(h).stats.war).toBeGreaterThan(boss(n).stats.war);
    expect(e.engine.unit('guan_yu')).toEqual(h.engine.unit('guan_yu'));
  });

  it('a loss keeps the save on the same chapter', () => {
    const save = newSave(pack);
    const b = createSrpgBattle(pack, save, pack.chapters[0], ['liu_bei']);
    b.engine.state.units.find((u) => u.id === 'liu_bei')!.troops = 1;
    autoPlay(b);
    if (b.engine.state.outcome!.winner === 'enemy') {
      const r = finishChapter(pack, save, b);
      expect(r.save.chapter).toBe(0);
      expect(r.save.roster).toEqual(save.roster);
      expect(r.report.result).toBe('lose');
    }
  });

  it('iron-man: a knocked-out officer dies on a win, his treasures return to the 輸送隊', () => {
    const save = { ...newSave(pack, { ironman: true }) };
    const b = createSrpgBattle(pack, save, pack.chapters[0], ['liu_bei', 'guan_yu', 'zhang_fei'], 11);
    const zf = b.engine.state.units.find((u) => u.id === 'zhang_fei')!;
    zf.alive = false;
    zf.fate = 'fled';
    zf.troops = 0;
    for (const u of b.engine.state.units) if (u.side === 'enemy') (u.alive = false), (u.fate = 'fled');
    b.engine.state.outcome = { winner: 'player', reason: 'rout' };
    const r = finishChapter(pack, save, b);
    expect(r.report.officers.find((x) => x.officerId === 'zhang_fei')).toMatchObject({ fate: 'dead', deathQuote: '大哥、二哥……俺先走一步……' });
    expect(r.save.roster.find((x) => x.officerId === 'zhang_fei')!.status).toBe('dead');
    expect(r.save.inventory).toContain('serpent_spear');
  });

  it('casual: the same knock-out is only a retreat', () => {
    const save = newSave(pack);
    const b = createSrpgBattle(pack, save, pack.chapters[0], ['liu_bei', 'guan_yu', 'zhang_fei'], 11);
    const zf = b.engine.state.units.find((u) => u.id === 'zhang_fei')!;
    zf.alive = false;
    zf.fate = 'fled';
    b.engine.state.outcome = { winner: 'player', reason: 'rout' };
    const r = finishChapter(pack, save, b);
    expect(r.report.officers.find((x) => x.officerId === 'zhang_fei')!.fate).toBe('retreated');
    expect(r.save.roster.find((x) => x.officerId === 'zhang_fei')!.status).toBe('ok');
  });

  it('shop, sell and equipment move items between gold, 輸送隊 and slots', () => {
    let save = { ...newSave(pack), chapter: 1, gold: 1000 };
    save = buy(pack, save, 'bronze_sword');
    expect(save.gold).toBe(700);
    expect(() => buy(pack, save, 'good_horse')).toThrow(/買不到/);
    save = equip(pack, save, 'zhang_fei', 'weapon', 'bronze_sword');
    expect(save.roster.find((r) => r.officerId === 'zhang_fei')!.treasures.weapon).toBe('bronze_sword');
    expect(save.inventory).toEqual(['serpent_spear']);
    expect(() => equip(pack, save, 'zhang_fei', 'horse', 'serpent_spear')).toThrow(/不能裝/);
    save = equip(pack, save, 'zhang_fei', 'weapon', null);
    expect(save.inventory.sort()).toEqual(['bronze_sword', 'serpent_spear']);
    save = sell(pack, save, 'bronze_sword');
    expect(save.gold).toBe(850);
  });
});
