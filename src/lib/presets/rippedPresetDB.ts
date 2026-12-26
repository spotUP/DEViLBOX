/**
 * The presets taken automatically from loaded songs, in the browser database (IndexedDB). They used to sit in localStorage,
 * which holds about 5 MB for the whole app: 170 TFMX presets, each with its whole module inside, took 3.7 MB of it and a
 * preset saved by hand no longer fitted.
 */
import type { UserPreset } from '@stores/usePresetStore';

const DB_NAME = 'devilbox-ripped-presets';
const STORE_NAME = 'presets';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    // The id is a short hash of the voice at harvest time, so it alone does not tell two presets apart for certain.
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: ['id', 'createdAt'] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('The preset database is blocked by another tab'));
  });
}

/** Runs one transaction; resolves when it is on disk, not when the request is accepted. */
async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = run(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Every stored preset, oldest first. */
export async function readRippedPresets(): Promise<UserPreset[]> {
  const all = await transact<UserPreset[]>('readonly', (store) => store.getAll());
  return (all ?? []).sort((a, b) => a.createdAt - b.createdAt);
}

export async function writeRippedPresets(added: readonly UserPreset[], removed: readonly UserPreset[] = []): Promise<void> {
  await transact('readwrite', (store) => {
    for (const preset of removed) store.delete([preset.id, preset.createdAt]);
    for (const preset of added) store.put(preset);
  });
}
