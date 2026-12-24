import { describe, expect, it } from 'vitest';
import {
  collectFogContacts,
  collectMinimapEnemyBlips,
  fogContactLabel,
  type FogContactViewEntity,
  type LastKnownPosition,
} from '../src/render/fogView';
import { minimapRect, worldToMinimap } from '../src/render/minimap';

function entity(
  id: string,
  faction: 'blue' | 'red',
  name: string = id,
  alive = true,
  x = 0,
  y = 0,
): FogContactViewEntity {
  return { id, name, faction, alive, transform: { x, y } };
}

function lookup(map: Record<string, LastKnownPosition | null>) {
  return (id: string): LastKnownPosition | null => map[id] ?? null;
}

describe('Phase 3 S8: collectFogContacts', () => {
  it('keeps only alive, unspotted red entities with a last-known position', () => {
    const entities = [
      entity('blue-1', 'blue'),
      entity('red-spotted', 'red'),
      entity('red-never', 'red'),
      entity('red-dead', 'red', 'red-dead', false),
      entity('red-ghost', 'red', '敵艦甲', true, 999, 999),
    ];
    const known = {
      'blue-1': { x: 1, y: 1, time: 40 },
      'red-spotted': { x: 2, y: 2, time: 41 },
      'red-dead': { x: 5, y: 5, time: 30 },
      'red-ghost': { x: 100, y: 200, time: 37.25 },
    };
    const contacts = collectFogContacts(
      entities,
      (id) => id === 'blue-1' || id === 'red-spotted',
      lookup(known),
      42,
    );
    expect(contacts).toEqual([{ id: 'red-ghost', name: '敵艦甲', x: 100, y: 200, ageSec: 4.75 }]);
  });

  it('sorts by age ascending and applies the default 8-contact cap', () => {
    const entities = Array.from({ length: 10 }, (_, i) => entity(`r${i}`, 'red', `艦${i}`));
    const known: Record<string, LastKnownPosition> = {};
    entities.forEach((e, i) => {
      known[e.id] = { x: i, y: i * 2, time: 100 - i * 3 };
    });
    const contacts = collectFogContacts(entities, () => false, lookup(known), 100);
    expect(contacts).toHaveLength(8);
    expect(contacts.map((c) => c.id)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']);
    expect(contacts[0].ageSec).toBe(0);
    expect(contacts[7].ageSec).toBe(21);
  });

  it('respects an explicit limit and keeps entity order for equal ages', () => {
    const entities = Array.from({ length: 5 }, (_, i) => entity(`r${i}`, 'red'));
    const known: Record<string, LastKnownPosition> = {};
    entities.forEach((e, i) => {
      known[e.id] = { x: i, y: i, time: i < 3 ? 50 : 80 };
    });
    const top3 = collectFogContacts(entities, () => false, lookup(known), 100, 3);
    expect(top3.map((c) => c.id)).toEqual(['r3', 'r4', 'r0']);
    expect(collectFogContacts(entities, () => false, lookup(known), 100, 0)).toEqual([]);
  });

  it('computes age as now - lastKnown.time and clamps negative ages to 0', () => {
    const entities = [entity('a', 'red'), entity('b', 'red')];
    const known = {
      a: { x: 1, y: 2, time: 50 },
      b: { x: 3, y: 4, time: 38.5 },
    };
    const contacts = collectFogContacts(entities, () => false, lookup(known), 45);
    expect(contacts).toEqual([
      { id: 'a', name: 'a', x: 1, y: 2, ageSec: 0 },
      { id: 'b', name: 'b', x: 3, y: 4, ageSec: 6.5 },
    ]);
  });
});

describe('Phase 3 S8: fogContactLabel', () => {
  it('formats the ghost label with whole seconds', () => {
    expect(fogContactLabel('敵艦甲', 0)).toBe('敵 敵艦甲｜最後接觸 0s前');
    expect(fogContactLabel('敵艦甲', 2.4)).toBe('敵 敵艦甲｜最後接觸 2s前');
    expect(fogContactLabel('敵艦甲', 4.6)).toBe('敵 敵艦甲｜最後接觸 5s前');
  });

  it('clamps negative age to zero', () => {
    expect(fogContactLabel('哨戒艇', -7)).toBe('敵 哨戒艇｜最後接觸 0s前');
    expect(fogContactLabel('哨戒艇', -0.2)).toBe('敵 哨戒艇｜最後接觸 0s前');
  });
});

describe('Phase 3 S8: collectMinimapEnemyBlips', () => {
  it('returns spotted enemies live and unseen contacts at last-known, skipping blue/never-seen/dead', () => {
    const entities = [
      entity('b1', 'blue', '藍1', true, 10, 20),
      entity('r1', 'red', '紅1', true, 100, 200),
      entity('r2', 'red', '紅2', true, 300, 400),
      entity('r3', 'red', '紅3', true, 500, 600),
      entity('r4', 'red', '紅4', false, 700, 800),
    ];
    const known = {
      b1: { x: 11, y: 22, time: 5 },
      r1: { x: 12, y: 23, time: 5 },
      r2: { x: 33, y: 44, time: 6 },
      r3: null,
      r4: { x: 55, y: 66, time: 7 },
    };
    const blips = collectMinimapEnemyBlips(entities, (id) => id === 'r1', lookup(known));
    expect(blips).toEqual([
      { id: 'r1', x: 100, y: 200, kind: 'spotted' },
      { id: 'r2', x: 33, y: 44, kind: 'lastKnown' },
    ]);
  });

  it('projects a last-known blip onto the minimap via worldToMinimap', () => {
    const rect = minimapRect({ width: 1280, height: 800, insetTop: 52, insetBottom: 160 });
    const entities = [entity('r1', 'red', '紅1', true, 999, 999)];
    const blips = collectMinimapEnemyBlips(
      entities,
      () => false,
      lookup({ r1: { x: 500, y: 250, time: 1 } }),
    );
    expect(blips).toHaveLength(1);
    const p = worldToMinimap(blips[0].x, blips[0].y, rect, 1000, 500);
    expect(p).toEqual({ x: rect.x + rect.width * 0.5, y: rect.y + rect.height * 0.5 });
  });
});
