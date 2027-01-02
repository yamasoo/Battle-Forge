/**
 * Hands a work from 戰棋工坊 to the play page (srpg.html?custom=1).
 *
 * localStorage holds only about 5 MB per site, which two sets of expression portraits already
 * exceed, so the bundle goes through IndexedDB. It has its own database because the Studio one
 * is loaded into memory whole at start-up. localStorage stays as the fallback for browsers
 * that refuse IndexedDB, and for a hand-off written by an older version.
 */
import { readIdbKey, writeIdbKey } from '../app/idbStore.ts';
import { SRPG_PLAYTEST_KEY } from './studio/model.ts';

const DB = 'battle-forge-playtest';
type LocalStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Rejects when neither store can take the work; the caller must tell the user. */
export async function savePlaytest(json: string, local: LocalStore = localStorage, factory?: IDBFactory): Promise<void> {
  try {
    await writeIdbKey(SRPG_PLAYTEST_KEY, json, { dbName: DB, factory });
  } catch {
    local.setItem(SRPG_PLAYTEST_KEY, json);
    return;
  }
  local.removeItem(SRPG_PLAYTEST_KEY); // an older copy would otherwise win over this one
}

export async function readPlaytest(local: LocalStore = localStorage, factory?: IDBFactory): Promise<string | null> {
  return local.getItem(SRPG_PLAYTEST_KEY) ?? (await readIdbKey(SRPG_PLAYTEST_KEY, { dbName: DB, factory }));
}
