import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { cloneDataPack, freeBackupCopies, isQuotaError, setItemWithQuotaRetry } from '../src/engine/forgeStore';
import { createStudioProject, loadProjectPack, saveProjectPack } from '../src/studio/projectStore';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  constructor(private limit = Infinity) {}
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    const used = [...this.map.entries()].reduce((n, [kk, vv]) => n + (kk === k ? 0 : vv.length), 0);
    if (used + v.length > this.limit) {
      const err = new Error('The quota has been exceeded.');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(k, v);
  }
}

describe('Studio storage under quota pressure', () => {
  it('recognises quota errors', () => {
    const e = new Error('x');
    e.name = 'QuotaExceededError';
    expect(isQuotaError(e)).toBe(true);
    expect(isQuotaError(new Error('network'))).toBe(false);
  });

  it('frees _backup copies and retries once when full', () => {
    const store = new MemoryStorage(30);
    store.setItem('battle_forge_pack_v1_naval_backup', 'x'.repeat(20));
    setItemWithQuotaRetry(store, 'k', 'y'.repeat(20));
    expect(store.getItem('k')).toBe('y'.repeat(20));
    expect(store.getItem('battle_forge_pack_v1_naval_backup')).toBeNull();
    expect(freeBackupCopies(store)).toBe(0);
  });

  it('creating a project in full storage throws instead of pretending it worked', () => {
    const store = new MemoryStorage(10);
    expect(() =>
      createStudioProject({ name: 'x', preset: 'clone_current', currentPack: cloneDataPack(getDataPack('naval')) }, store),
    ).toThrow(/無法儲存新專案/);
  });

  it('saves and reloads a custom project', () => {
    const store = new MemoryStorage();
    const { meta, pack } = createStudioProject(
      { name: 'Roundtrip', preset: 'clone_current', currentPack: cloneDataPack(getDataPack('naval')) },
      store,
    );
    pack.rules.subtitle = 'edited';
    expect(saveProjectPack(meta.id, pack, store).ok).toBe(true);
    expect(loadProjectPack(meta.id, store).rules.subtitle).toBe('edited');
  });
});
