import { it } from 'vitest';
import { DEFAULT_TACTICS, DEFAULT_TERRAINS, DEFAULT_UNIT_TYPES, simulateDuels, simulateMatchup } from '@battle-forge/rtk-rules';

/** `npm run sim:matchup`: every unit type against every other (1000 fights each), then duel odds by 武力 gap. */
it('unit matchups and duel odds', () => {
  const data = { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: {} };
  const stats = { lead: 70, war: 70, int: 60, pol: 50, cha: 50 };
  const types = Object.keys(DEFAULT_UNIT_TYPES);
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
  const runs = Number(env.RUNS ?? 1000);
  const t0 = Date.now();
  console.log(`兵種對打（統率 70、武力 70、兵 3000 對 3000，各 ${runs} 次；勝/敗/未分 %，列方先動）`);
  console.log(['', ...types.map((t) => DEFAULT_UNIT_TYPES[t].name)].join('\t'));
  for (const a of types) {
    const row = [DEFAULT_UNIT_TYPES[a].name];
    for (const b of types) {
      const m = simulateMatchup(data, { unitType: a, stats, troops: 3000 }, { unitType: b, stats, troops: 3000 }, runs, 1);
      row.push(`${Math.round((m.winsA / runs) * 100)}/${Math.round((m.winsB / runs) * 100)}/${Math.round((m.draws / runs) * 100)}`);
    }
    console.log(row.join('\t'));
  }
  console.log(`\n一騎討勝率（${runs} 次挑戰，不含拒絕與平手）`);
  for (const [wa, wb] of [[70, 70], [80, 70], [90, 70], [100, 80], [70, 90]]) {
    const d = simulateDuels(wa, wb, runs, 1);
    console.log(`武力 ${wa} 挑戰 ${wb}：勝 ${Math.round(d.winRateA * 100)}%　拒絕 ${d.refused}　平手 ${d.draws}`);
  }
  console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}, 600_000);
