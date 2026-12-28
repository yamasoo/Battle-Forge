/**
 * 30-year AI-vs-AI balance run for the 194 scenario. Not part of the normal test run:
 *   npm run sim:rtk194            (default 8 seeds)
 *   SIM_SEEDS=20 npm run sim:rtk194
 */
import { expect, it } from 'vitest';
import { CampaignEngine, DEFAULT_TACTICS, DEFAULT_TERRAINS, DEFAULT_UNIT_TYPES, createCampaignState, runAiMonth } from '@battle-forge/rtk-rules';
import { RTK194, RTK194_OFFICERS } from '../../src/rtk/scenarios/rtk194.ts';

const DATA = { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: RTK194_OFFICERS };
declare const process: { env: Record<string, string | undefined> };

it('194 scenario, 30 years, AI vs AI', () => {
  const seeds = Number(process.env.SIM_SEEDS ?? 8);
  const survive: Record<string, number> = {};
  const lead: Record<string, number> = {};
  const rows: string[] = [];
  let battles = 0;
  let ms = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const e = new CampaignEngine(createCampaignState({ ...RTK194, seed, playerFaction: '' }, DATA), DATA);
    const t0 = performance.now();
    for (let m = 0; m < 360 && !e.state.outcome; m++) runAiMonth(e, undefined, true);
    ms += performance.now() - t0;
    battles += e.state.battles.length;
    const alive = Object.values(e.state.factions).filter((f) => f.alive);
    for (const f of alive) survive[f.name] = (survive[f.name] ?? 0) + 1;
    const top = [...alive].sort((a, b) => e.citiesOf(b.id).length - e.citiesOf(a.id).length)[0];
    lead[top.name] = (lead[top.name] ?? 0) + 1;
    rows.push(`| ${seed} | ${e.state.year} | ${e.state.outcome ? `${e.state.factions[e.state.outcome.winner!].name}統一` : '—'} | ${e.state.battles.length} | ${alive.map((f) => `${f.name} ${e.citiesOf(f.id).length}`).join('、')} |`);
    expect(alive.length).toBeGreaterThan(0);
  }
  const names = Object.keys({ ...survive, ...lead }).sort((a, b) => (survive[b] ?? 0) - (survive[a] ?? 0));
  console.log(
    [
      `## 194 群雄割據 · ${seeds} 個種子 × 30 年`,
      '',
      `平均每局 ${Math.round(battles / seeds)} 場戰爭，模擬時間平均 ${(ms / seeds / 1000).toFixed(1)} 秒`,
      '',
      '| 種子 | 結束年 | 結果 | 戰爭 | 存活勢力（城數） |',
      '| --- | --- | --- | --- | --- |',
      ...rows,
      '',
      '| 勢力 | 30 年後存活 | 城最多 |',
      '| --- | --- | --- |',
      ...names.map((n) => `| ${n} | ${survive[n] ?? 0}/${seeds} | ${lead[n] ?? 0} |`),
    ].join('\n'),
  );
}, 900_000);
