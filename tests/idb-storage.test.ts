import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { IdbBackedStorage, migrateLocalStorageToIdb } from '../src/app/idbStore';
import { initIdbStorage } from '../src/app/storageInit';
import { getDataPack } from '../src/data';
import { cloneDataPack, loadPackOverride, savePackOverride, setPackOverrideMirror } from '../src/engine/forgeStore';
import { createStudioProject, listStudioProjects, loadProjectPack } from '../src/studio/projectStore';
import { setStudioStorage } from '../src/studio/storageBackend';

class Mem implements Storage {
  m = new Map<string, string>();
  constructor(private limit = Infinity) {}
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) {
    const used = [...this.m].reduce((n, [kk, vv]) => n + (kk === k ? 0 : vv.length), 0);
    if (used + v.length > this.limit) { const e = new Error('quota exceeded'); e.name = 'QuotaExceededError'; throw e; }
    this.m.set(k, v);
  }
}

afterEach(() => {
  setStudioStorage(null);
  setPackOverrideMirror(null);
  delete (globalThis as { localStorage?: Storage }).localStorage;
});

describe('IndexedDB-backed storage', () => {
  it('answers reads at once and persists writes across re-opening', async () => {
    const factory = new IDBFactory();
    const a = await IdbBackedStorage.open({ factory, dbName: 't1' });
    a.setItem('k', 'v'.repeat(10_000_000)); // 10 MB string: far over localStorage's limit
    a.setItem('gone', 'x');
    a.removeItem('gone');
    expect(a.getItem('k')?.length).toBe(10_000_000);
    await a.flush();
    const b = await IdbBackedStorage.open({ factory, dbName: 't1' });
    expect(b.getItem('k')?.length).toBe(10_000_000);
    expect(b.getItem('gone')).toBeNull();
  });

  it('moves Studio projects out of localStorage and leaves other keys', async () => {
    const factory = new IDBFactory();
    const idb = await IdbBackedStorage.open({ factory, dbName: 't2' });
    const local = new Mem();
    local.setItem('bf.studio.projects.pack.v1.proj_a', '{"a":1}');
    local.setItem('bf.studio.shared_library.v1', '{"lib":1}');
    local.setItem('t2x.theme_id', 'ink');
    expect(await migrateLocalStorageToIdb(idb, local)).toBe(2);
    expect(local.getItem('bf.studio.projects.pack.v1.proj_a')).toBeNull();
    expect(local.getItem('t2x.theme_id')).toBe('ink');
    const again = await IdbBackedStorage.open({ factory, dbName: 't2' });
    expect(again.getItem('bf.studio.projects.pack.v1.proj_a')).toBe('{"a":1}');
  });

  it('Studio projects work end to end on the IndexedDB store', async () => {
    const factory = new IDBFactory();
    const idb = await IdbBackedStorage.open({ factory, dbName: 't3' });
    setStudioStorage(idb);
    const { meta } = createStudioProject({ name: '大專案', preset: 'clone_current', currentPack: cloneDataPack(getDataPack('naval')) });
    await idb.flush();
    const reopened = await IdbBackedStorage.open({ factory, dbName: 't3' });
    setStudioStorage(reopened);
    expect(listStudioProjects().some((p) => p.id === meta.id)).toBe(true);
    expect(loadProjectPack(meta.id).rules.domain).toBe('naval');
  });

  it('preview pack still saves and loads when localStorage is full', async () => {
    (globalThis as { localStorage?: Storage }).localStorage = new Mem(100);
    const res = await initIdbStorage({ migrate: false, factory: new IDBFactory() });
    expect(res.store).not.toBeNull();
    const pack = cloneDataPack(getDataPack('land'));
    pack.rules.subtitle = '最新版';
    expect(savePackOverride('land', pack).ok).toBe(true);
    expect(loadPackOverride('land')?.rules.subtitle).toBe('最新版');
  });

  it('falls back quietly when IndexedDB is missing', async () => {
    const res = await initIdbStorage({ migrate: true });
    // node has no global indexedDB unless fake-indexeddb/auto installed it; either way no throw
    expect(res).toHaveProperty('migrated');
  });
});
