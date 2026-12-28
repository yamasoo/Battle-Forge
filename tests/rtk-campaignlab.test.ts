import { describe, expect, it } from 'vitest';
import { CampaignEngine, createCampaignState } from '@battle-forge/rtk-rules';
import { CAMPAIGN_194, CAMPAIGN_DATA, CITY_POS } from '../src/rtk/campaignlab/scenario.ts';

describe('194 campaign demo', () => {
  it('loads with every city placed on the map and every ruler serving', () => {
    const s = createCampaignState(CAMPAIGN_194, CAMPAIGN_DATA);
    for (const id of Object.keys(s.cities)) expect(CITY_POS[id]).toBeDefined();
    for (const f of Object.values(s.factions)) expect(s.officers[f.ruler]).toMatchObject({ status: 'serving', faction: f.id });
    expect(s.officers.zhao_yun).toMatchObject({ status: 'free', hidden: true });
    expect(s.officers.cao_pi.status).toBe('unborn');
  });

  it('three years of player commands, a war and month-ends run cleanly and replay exactly', () => {
    const init = createCampaignState(CAMPAIGN_194, CAMPAIGN_DATA);
    const e = new CampaignEngine(init, CAMPAIGN_DATA);
    for (let m = 0; m < 36 && !e.state.outcome; m++) {
      if (m === 14) expect(e.dispatch({ kind: 'march', city: 'xiapi', officers: ['jian_yong'], target: 'guangling', troops: 2000, food: 1000 }).ok).toBe(true);
      if (m === 20) expect(e.dispatch({ kind: 'march', city: 'xiaopei', officers: ['guan_yu', 'zhang_fei'], target: 'qiao', troops: 5000, food: 3000 }).ok).toBe(true);
      for (const c of e.citiesOf('liu')) {
        const ready = e.officersIn(c.id, 'liu').filter((o) => !o.acted);
        const [a, b] = ready;
        if (a) e.dispatch({ kind: 'develop', city: c.id, officer: a.id });
        if (b) e.dispatch({ kind: 'commerce', city: c.id, officer: b.id });
      }
      expect(e.dispatch({ kind: 'endMonth' }).ok).toBe(true);
    }
    expect(e.state.year).toBe(197);
    expect(e.city('guangling').owner).toBe('liu');
    expect(e.state.battles.length).toBeGreaterThanOrEqual(2);
    const again = CampaignEngine.replay(init, CAMPAIGN_DATA, e.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(e.snapshot()));
  });
});
