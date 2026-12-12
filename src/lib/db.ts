import { storageKey } from './profile.ts';
import type { DraftState, FeedPayload } from '../../shared/types.ts';

const DB_NAME = storageKey('vgc-drafter-db');
const DB_VERSION = 1;
const CATALOG_STORE = 'catalog';
const PLANS_STORE = 'plans';
const CATALOG_LATEST_KEY = 'latest';

interface CatalogRecord {
  key: string;
  feed: FeedPayload;
  savedAt: string;
}

interface OfflinePlanRecord {
  id: string;
  state: DraftState;
  updatedAt: string;
}

function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CATALOG_STORE)) {
        db.createObjectStore(CATALOG_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(PLANS_STORE)) {
        db.createObjectStore(PLANS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openDb().then((db) => {
    if (!db) return null;
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = run(store);
      let result: T;
      req.onsuccess = () => {
        result = req.result;
      };
      req.onerror = () => reject(req.error ?? new Error(`IndexedDB request failed on ${storeName}`));
      tx.oncomplete = () => {
        db.close();
        resolve(result);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error(`IndexedDB transaction failed on ${storeName}`));
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error ?? new Error(`IndexedDB transaction aborted on ${storeName}`));
      };
    });
  });
}

/** Save the latest catalog feed snapshot into IndexedDB. */
export async function saveCatalogFeed(feed: FeedPayload): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const record: CatalogRecord = {
    key: CATALOG_LATEST_KEY,
    feed: toPlain(feed),
    savedAt: new Date().toISOString(),
  };
  await withStore(CATALOG_STORE, 'readwrite', (store) => store.put(record));
}

/** Load the cached catalog feed snapshot from IndexedDB, or null if absent/unavailable. */
export async function loadCatalogFeed(): Promise<FeedPayload | null> {
  if (typeof indexedDB === 'undefined') return null;
  const record = (await withStore<CatalogRecord | undefined>(CATALOG_STORE, 'readonly', (store) =>
    store.get(CATALOG_LATEST_KEY)
  )) as CatalogRecord | undefined | null;
  return record?.feed ?? null;
}

/** Remove the cached catalog feed snapshot from IndexedDB. */
export async function clearCatalogFeed(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await withStore(CATALOG_STORE, 'readwrite', (store) => store.delete(CATALOG_LATEST_KEY));
}

/** List saved offline plan IDs sorted alphabetically. */
export async function listOfflinePlans(): Promise<string[]> {
  if (typeof indexedDB === 'undefined') return [];
  const records = (await withStore<OfflinePlanRecord[]>(PLANS_STORE, 'readonly', (store) => store.getAll())) as
    OfflinePlanRecord[] | null;
  if (!Array.isArray(records)) return [];
  return records
    .map((r) => r?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .sort((a, b) => a.localeCompare(b));
}

/** Read an offline draft plan by name from IndexedDB. */
export async function readOfflinePlan(name: string): Promise<DraftState | null> {
  if (typeof indexedDB === 'undefined' || !name) return null;
  const record = (await withStore<OfflinePlanRecord | undefined>(PLANS_STORE, 'readonly', (store) =>
    store.get(name)
  )) as OfflinePlanRecord | undefined | null;
  return record?.state ?? null;
}

/** Write an offline draft plan by name into IndexedDB. */
export async function writeOfflinePlan(name: string, state: DraftState): Promise<{ ok: boolean; name: string }> {
  const clean = String(name || 'default').trim() || 'default';
  if (typeof indexedDB === 'undefined') {
    return { ok: false, name: clean };
  }
  const record: OfflinePlanRecord = {
    id: clean,
    state: toPlain(state),
    updatedAt: new Date().toISOString(),
  };
  await withStore(PLANS_STORE, 'readwrite', (store) => store.put(record));
  return { ok: true, name: clean };
}

/** Write a new league's plans in a single transaction, or remove them after a failed restore. */
export async function applyOfflinePlanBatch(
  plans: readonly { id: string; state: DraftState }[],
  remove: readonly string[] = [],
): Promise<void> {
  if (!plans.length && !remove.length) return;
  const saved = await withStore(PLANS_STORE, 'readwrite', (store) => {
    const requests = plans.map(({id, state}): IDBRequest =>
      store.add({ id, state: toPlain(state), updatedAt: new Date().toISOString() }));
    for (const id of remove) requests.push(store.delete(id));
    return requests[requests.length - 1]!;
  });
  if (saved === null) throw new Error('Browser storage for saved plans is unavailable.');
}

/** Delete an offline draft plan by name from IndexedDB. */
export async function deleteOfflinePlan(name: string): Promise<void> {
  if (typeof indexedDB === 'undefined' || !name) return;
  await withStore(PLANS_STORE, 'readwrite', (store) => store.delete(name));
}
