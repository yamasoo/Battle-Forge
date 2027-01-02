/**
 * A synchronous `Storage` (getItem / setItem / removeItem) whose contents live in IndexedDB.
 *
 * localStorage caps each site at about 5 MB, which a few projects with embedded art fill up.
 * IndexedDB can use a large share of the disk. Its API is asynchronous, but the Studio code
 * (and its tests) expect a synchronous Storage, so this class keeps an in-memory copy loaded
 * once at start-up, answers reads from it immediately, and writes changes to IndexedDB in the
 * background (batched into one transaction per tick). `flush()` waits for pending writes.
 */

export interface IdbStorageOptions {
  dbName?: string;
  storeName?: string;
  /** Called when a background write fails (e.g. the disk is full). */
  onError?: (err: unknown) => void;
  /** Injected in tests; defaults to the browser's `indexedDB`. */
  factory?: IDBFactory;
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class IdbBackedStorage implements Storage {
  private readonly cache = new Map<string, string>();
  private readonly pending = new Map<string, string | null>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private lastError: unknown = null;

  private constructor(
    private readonly db: IDBDatabase,
    private readonly storeName: string,
    private readonly onError?: (err: unknown) => void,
  ) {}

  /** Opens (or creates) the database and loads every entry into memory. */
  static async open(opts: IdbStorageOptions = {}): Promise<IdbBackedStorage> {
    const factory = opts.factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : undefined);
    if (!factory) throw new Error('IndexedDB is not available');
    const dbName = opts.dbName ?? 'battle-forge-studio';
    const storeName = opts.storeName ?? 'kv';
    const req = factory.open(dbName, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
    };
    const db = await promisify(req);
    const store = new IdbBackedStorage(db, storeName, opts.onError);
    const tx = db.transaction(storeName, 'readonly');
    const os = tx.objectStore(storeName);
    const [keys, values] = await Promise.all([promisify(os.getAllKeys()), promisify(os.getAll())]);
    keys.forEach((k, i) => store.cache.set(String(k), String(values[i])));
    return store;
  }

  get length(): number {
    return this.cache.size;
  }

  key(index: number): string | null {
    return [...this.cache.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.cache.has(key) ? this.cache.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    const v = String(value);
    this.cache.set(key, v);
    this.queue(key, v);
  }

  removeItem(key: string): void {
    this.cache.delete(key);
    this.queue(key, null);
  }

  clear(): void {
    for (const k of [...this.cache.keys()]) this.removeItem(k);
  }

  /** Error of the most recent failed background write, or null. */
  get error(): unknown {
    return this.lastError;
  }

  /** Resolves once every change made so far is stored in IndexedDB (rejects if it failed). */
  flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
      this.writeBatch();
    }
    return this.writing;
  }

  /** Bytes used by the cached values (UTF-16, as the browser counts strings). */
  approxBytes(): number {
    let n = 0;
    for (const [k, v] of this.cache) n += (k.length + v.length) * 2;
    return n;
  }

  private queue(key: string, value: string | null): void {
    this.pending.set(key, value);
    if (!this.flushTimer) this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.writeBatch();
    }, 0);
  }

  private writeBatch(): void {
    if (this.pending.size === 0) return;
    const batch = new Map(this.pending);
    this.pending.clear();
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        const tx = this.db.transaction(this.storeName, 'readwrite');
        const os = tx.objectStore(this.storeName);
        for (const [k, v] of batch) {
          if (v === null) os.delete(k);
          else os.put(v, k);
        }
        await txDone(tx);
        this.lastError = null;
      })
      .catch((err) => {
        this.lastError = err;
        this.onError?.(err);
        throw err;
      });
    this.writing.catch(() => undefined);
  }
}

/** Keys that hold Studio projects and the shared library, moved out of localStorage. */
export const STUDIO_IDB_KEY_PREFIXES = ['bf.studio.projects.', 'bf.studio.shared_library.'];

/**
 * Copies every Studio project key from localStorage into `idb` (unless IndexedDB already has
 * it), waits until it is safely written, then deletes it from localStorage to free the quota.
 * Returns how many keys moved.
 */
export async function migrateLocalStorageToIdb(idb: IdbBackedStorage, local: Storage | null): Promise<number> {
  if (!local) return 0;
  const keys: string[] = [];
  for (let i = 0; i < local.length; i++) {
    const k = local.key(i);
    if (k && STUDIO_IDB_KEY_PREFIXES.some((p) => k.startsWith(p))) keys.push(k);
  }
  for (const k of keys) {
    if (idb.getItem(k) === null) {
      const v = local.getItem(k);
      if (v !== null) idb.setItem(k, v);
    }
  }
  await idb.flush();
  for (const k of keys) local.removeItem(k);
  return keys.length;
}

/** Ask the browser not to evict our data under storage pressure (best effort). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { storage?: StorageManager }) : undefined;
    if (!nav?.storage?.persist) return false;
    if (await nav.storage.persisted?.()) return true;
    return await nav.storage.persist();
  } catch {
    return false;
  }
}

/** One-shot write of a single key; rejects when the browser refuses it (e.g. the disk is full). */
export async function writeIdbKey(key: string, value: string, opts: IdbStorageOptions = {}): Promise<void> {
  const factory = opts.factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : undefined);
  if (!factory) throw new Error('IndexedDB is not available');
  const storeName = opts.storeName ?? 'kv';
  const req = factory.open(opts.dbName ?? 'battle-forge-studio', 1);
  req.onupgradeneeded = () => {
    if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
  };
  const db = await promisify(req);
  try {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value, key);
    await txDone(tx);
  } finally {
    db.close();
  }
}

/** One-shot read of a single key, for the Runtime preview (no cache kept). */
export async function readIdbKey(key: string, opts: IdbStorageOptions = {}): Promise<string | null> {
  const factory = opts.factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : undefined);
  if (!factory) return null;
  try {
    const req = factory.open(opts.dbName ?? 'battle-forge-studio', 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(opts.storeName ?? 'kv')) req.result.createObjectStore(opts.storeName ?? 'kv');
    };
    const db = await promisify(req);
    const tx = db.transaction(opts.storeName ?? 'kv', 'readonly');
    const v = await promisify(tx.objectStore(opts.storeName ?? 'kv').get(key));
    db.close();
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}
