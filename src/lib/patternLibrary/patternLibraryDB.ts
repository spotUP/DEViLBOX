/**
 * IndexedDB storage of the pattern library (GF-5). Instruments carry sample audio, which does
 * not fit localStorage; structured clone keeps their ArrayBuffers as they are.
 * Same connection handling as projectLibrary.ts / scoreLibrary.ts.
 */
import { watchConnection, isConnectionLive } from '@/lib/idbConnection';
import { fromStoredPattern, patternProblem, toStoredPattern, type LibraryPattern } from './patternLibrary';

const DB_NAME = 'devilbox-pattern-library';
/** IndexedDB layout version. The shape of one pattern is versioned by its own `schema` field. */
const DB_VERSION = 1;
const STORE_NAME = 'patterns';

let db: IDBDatabase | null = null;

function open(): Promise<IDBDatabase> {
  if (db && isConnectionLive(db)) return Promise.resolve(db);
  db = null;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const conn = request.result;
      db = conn;
      watchConnection(conn, () => { if (db === conn) db = null; });
      resolve(conn);
    };
  });
}

/** One transaction: every write lands or none does. */
async function write(run: (store: IDBObjectStore) => void): Promise<void> {
  const conn = await open();
  return new Promise((resolve, reject) => {
    const tx = conn.transaction(STORE_NAME, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
    run(tx.objectStore(STORE_NAME));
  });
}

/** Every usable stored pattern, newest first. A record this app cannot read is left in place and skipped. */
export async function readStoredPatterns(): Promise<LibraryPattern[]> {
  const conn = await open();
  const all = await new Promise<unknown[]>((resolve, reject) => {
    const request = conn.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return (all.filter((p) => patternProblem(p) === null) as LibraryPattern[]).map(fromStoredPattern).sort((a, b) => b.createdAt - a.createdAt);
}

export const storePatterns = (patterns: readonly LibraryPattern[]): Promise<void> => write((s) => patterns.forEach((p) => s.put(toStoredPattern(p))));
export const removeStoredPattern = (id: string): Promise<void> => write((s) => s.delete(id));
