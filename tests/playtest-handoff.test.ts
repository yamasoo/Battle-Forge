import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { readPlaytest, savePlaytest } from '../src/srpg/playtestHandoff.ts';
import { SRPG_PLAYTEST_KEY } from '../src/srpg/studio/model.ts';

/** localStorage stand-in that refuses more than `quota` characters, like the 5 MB cap in browsers. */
function smallStorage(quota: number) {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => {
      if (v.length > quota) throw new DOMException('exceeded the quota', 'QuotaExceededError');
      m.set(k, v);
    },
  };
}
const broken = { open: () => { throw new Error('blocked'); } } as unknown as IDBFactory;

describe('playtest hand-off', () => {
  it('passes a work far larger than localStorage can hold', async () => {
    const local = smallStorage(1000);
    const idb = new IDBFactory();
    const big = 'x'.repeat(6_000_000);
    await savePlaytest(big, local, idb);
    expect(await readPlaytest(local, idb)).toBe(big);
  });

  it('always plays the newest work, not an older localStorage copy', async () => {
    const local = smallStorage(1000);
    const idb = new IDBFactory();
    local.setItem(SRPG_PLAYTEST_KEY, 'old');
    await savePlaytest('new', local, idb);
    expect(await readPlaytest(local, idb)).toBe('new');
  });

  it('falls back to localStorage without IndexedDB, and rejects when that is full too', async () => {
    const local = smallStorage(10);
    await savePlaytest('small', local, broken);
    expect(local.getItem(SRPG_PLAYTEST_KEY)).toBe('small');
    await expect(savePlaytest('y'.repeat(11), local, broken)).rejects.toThrow('quota');
  });
});
