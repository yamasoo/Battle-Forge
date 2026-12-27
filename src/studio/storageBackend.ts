/**
 * Where Studio keeps projects and the shared library. Defaults to localStorage; at start-up
 * the Studio switches it to an IndexedDB-backed store (see app/idbStore.ts) when available.
 */
let backend: Storage | null = null;

export function setStudioStorage(store: Storage | null): void {
  backend = store;
}

export function getStudioStorage(): Storage | null {
  if (backend) return backend;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

/** True when projects are stored in IndexedDB rather than localStorage. */
export function isUsingIndexedDb(): boolean {
  return backend !== null && (typeof localStorage === 'undefined' || backend !== localStorage);
}
