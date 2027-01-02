import { describe, expect, it } from 'vitest';
import { CampaignEngine, DEFAULT_TACTICS, DEFAULT_TERRAINS, DEFAULT_UNIT_TYPES, createCampaignState, runAiMonth } from '@battle-forge/rtk-rules';
import { RTK194, RTK194_CITY_POS, RTK194_OFFICERS } from '../src/rtk/scenarios/rtk194.ts';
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
  }, 60_000);
});

describe('194 群雄割據 scenario', () => {
  const DATA = { terrains: DEFAULT_TERRAINS, unitTypes: DEFAULT_UNIT_TYPES, tactics: DEFAULT_TACTICS, officers: RTK194_OFFICERS };

  it('loads: every city placed and linked both ways, every ruler serving, events valid', () => {
    const s = createCampaignState(RTK194, DATA);
    expect(Object.keys(s.cities)).toHaveLength(28);
    expect(Object.keys(s.factions)).toHaveLength(14);
    for (const c of Object.values(s.cities)) {
      expect(RTK194_CITY_POS[c.id]).toBeDefined();
      expect(c.adjacent.length).toBeGreaterThan(0);
      for (const a of c.adjacent) expect(s.cities[a].adjacent).toContain(c.id);
    }
    for (const f of Object.values(s.factions)) expect(s.officers[f.ruler]).toMatchObject({ status: 'serving', faction: f.id });
    expect(s.officers.zhuge_liang.status).toBe('unborn');
  });

  it('history happens: 孫策 breaks away in 195 and 袁術 declares himself emperor in 197', () => {
    const e = new CampaignEngine(createCampaignState({ ...RTK194, playerFaction: '' }, DATA), DATA);
    for (let m = 0; m < 37; m++) runAiMonth(e, undefined, true);
    expect(e.state.events.fired).toContain('sun_ce_independence');
    expect(e.state.events.fired).toContain('yuan_shu_emperor');
    expect(e.state.log.some((l) => l.includes('孫策在廬江自立'))).toBe(true);
  }, 60_000);

  it('five years with a passive player and AI rivals replay exactly', () => {
    const init = createCampaignState(RTK194, DATA);
    const e = new CampaignEngine(init, DATA);
    for (let m = 0; m < 60 && !e.state.outcome; m++) runAiMonth(e);
    expect(e.state.battles.length).toBeGreaterThan(10);
    const again = CampaignEngine.replay(init, DATA, e.log);
    expect(JSON.stringify(again.snapshot())).toBe(JSON.stringify(e.snapshot()));
  }, 60_000);
});
