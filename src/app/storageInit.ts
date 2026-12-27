import { setPackOverrideMirror } from '../engine/forgeStore';
import { IdbBackedStorage, migrateLocalStorageToIdb, requestPersistentStorage } from './idbStore';

export interface StorageInitResult {
  store: IdbBackedStorage | null;
  /** Keys moved from localStorage on this start-up. */
  migrated: number;
  /** Why IndexedDB is not used, if it is not. */
  fallbackReason?: string;
}

let errorHandler: ((err: unknown) => void) | null = null;
/** Studio sets this once its UI exists, to show failed background writes. */
export function setStorageErrorHandler(fn: ((err: unknown) => void) | null): void {
  errorHandler = fn;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`IndexedDB did not open within ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * Opens the IndexedDB store and registers it as the active-pack mirror. With `migrate`, also
 * moves Studio projects out of localStorage. Never throws: on any failure the app keeps using
 * localStorage exactly as before.
 */
export async function initIdbStorage(opts: { migrate: boolean; factory?: IDBFactory }): Promise<StorageInitResult> {
  if (!opts.factory && typeof indexedDB === 'undefined') return { store: null, migrated: 0, fallbackReason: '此瀏覽器不支援 IndexedDB' };
  try {
    const store = await withTimeout(IdbBackedStorage.open({ factory: opts.factory, onError: (e) => errorHandler?.(e) }), 3000);
    let migrated = 0;
    if (opts.migrate) migrated = await migrateLocalStorageToIdb(store, typeof localStorage !== 'undefined' ? localStorage : null);
    setPackOverrideMirror(store);
    void requestPersistentStorage();
    return { store, migrated };
  } catch (err) {
    return { store: null, migrated: 0, fallbackReason: err instanceof Error ? err.message : String(err) };
  }
}
