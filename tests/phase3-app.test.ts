import { describe, expect, it } from 'vitest';
import {
  computeStars,
  countEnemyLosses,
  emptyRecords,
  formatStars,
  normalizeRecords,
  recordBattleOutcome,
} from '../src/app/records';
import type { BattleOutcome, CombatEvent, FactionId } from '../src/types';

const outcome = (over: Partial<BattleOutcome> = {}): BattleOutcome => ({
  winner: 'blue',
  time: 120,
  blue: { total: 6, alive: 4, strength: 0.6 },
  red: { total: 6, alive: 0, strength: 0 },
  reason: 'elimination',
  objectives: [],
  ...over,
});

describe('Phase 3 P11: stars and records', () => {
  it('awards 1-3 stars for victories and none for loss/draw', () => {
    expect(computeStars(outcome(), 600)).toBe(3);
    expect(computeStars(outcome({ blue: { total: 6, alive: 2, strength: 0.3 } }), 600)).toBe(2);
    expect(computeStars(outcome({ time: 590, blue: { total: 6, alive: 2, strength: 0.3 } }), 600)).toBe(1);
    expect(computeStars(outcome({ winner: 'red' }), 600)).toBe(0);
    expect(computeStars(outcome({ winner: 'draw' }), 600)).toBe(0);
  });

  it('formats star strings safely', () => {
    expect(formatStars(0)).toBe('☆☆☆');
    expect(formatStars(2)).toBe('★★☆');
    expect(formatStars(9)).toBe('★★★');
    expect(formatStars(-3)).toBe('☆☆☆');
  });

  it('records plays, wins, best stars and enemy losses', () => {
    const first = recordBattleOutcome(emptyRecords(), {
      scenarioId: 'naval_strait_clash',
      scenarioName: '海戰',
      outcome: outcome({ time: 200, blue: { total: 8, alive: 3, strength: 0.3 } }),
      timeLimitSec: 600,
      enemyLosses: 5,
      now: 1000,
    });
    expect(first.stars).toBe(2);
    expect(first.newBestStars).toBe(true);
    const rec = first.state.scenarios.naval_strait_clash;
    expect(rec.plays).toBe(1);
    expect(rec.wins).toBe(1);
    expect(rec.bestStars).toBe(2);
    expect(rec.bestTimeSec).toBe(200);
    expect(rec.enemyLosses).toBe(5);
    expect(first.state.totalEnemyLosses).toBe(5);

    const second = recordBattleOutcome(first.state, {
      scenarioId: 'naval_strait_clash',
      scenarioName: '海戰',
      outcome: outcome({ winner: 'red', time: 90 }),
      timeLimitSec: 600,
      enemyLosses: 2,
      now: 2000,
    });
    expect(second.stars).toBe(0);
    expect(second.newBestStars).toBe(false);
    expect(second.state.scenarios.naval_strait_clash.plays).toBe(2);
    expect(second.state.scenarios.naval_strait_clash.wins).toBe(1);
    expect(second.state.scenarios.naval_strait_clash.bestStars).toBe(2);
    expect(second.state.scenarios.naval_strait_clash.bestTimeSec).toBe(200);
    expect(second.state.totalEnemyLosses).toBe(7);
  });

  it('normalizes corrupt records safely', () => {
    expect(normalizeRecords(null)).toEqual(emptyRecords());
    const parsed = normalizeRecords({ scenarios: { s1: { plays: 3.9, wins: -2, bestStars: 99 } }, totalEnemyLosses: 4 });
    expect(parsed.scenarios.s1.plays).toBe(3);
    expect(parsed.scenarios.s1.wins).toBe(0);
    expect(parsed.scenarios.s1.bestStars).toBe(3);
    expect(parsed.totalEnemyLosses).toBe(4);
  });

  it('counts destroyed and routed red units as enemy losses', () => {
    const ev = (id: number, type: CombatEvent['type'], entityId: string): CombatEvent => ({
      id, time: id, type, entityId, severity: 0.5, focusWeight: 50, text: 'x', x: 0, y: 0,
    });
    const events = [
      ev(1, 'unit_destroyed', 'r1'),
      ev(2, 'unit_routing', 'r2'),
      ev(3, 'unit_destroyed', 'b1'),
      ev(4, 'hit_penetrate', 'r3'),
      ev(5, 'unit_routing', 'r1'),
    ];
    const factions = new Map<string, FactionId>([['r1', 'red'], ['r2', 'red'], ['r3', 'red'], ['b1', 'blue']]);
    expect(countEnemyLosses(events, (id) => factions.get(id))).toBe(3);
  });
});
