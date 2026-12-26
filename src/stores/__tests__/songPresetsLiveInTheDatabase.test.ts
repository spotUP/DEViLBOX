/**
 * PRESET-STORAGE-FULL (owner 2026-12-26: "Move them"): presets taken from songs live in the browser database, so they no
 * longer fill the small page storage and refuse a preset saved by hand. Nothing may get lost on the way.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { CURRENT_SCHEMA } from '@/lib/persistence/migrations';

const KEY = 'devilbox-user-presets';
const ripped = (n: number) => ({
  id: `ripped-${n}`, name: `Voice ${n}`, category: 'User', synthType: 'TB303', tags: ['ripped'], createdAt: n, updatedAt: n,
  origin: 'ripped', attribution: {}, schemaVersion: CURRENT_SCHEMA, config: { name: `Voice ${n}`, type: 'synth', synthType: 'TB303', tb303: { filter: { cutoff: n } } },
});
const voice = (cutoff: number) => ({ id: 1, name: 'New', type: 'synth', synthType: 'TB303', tb303: { filter: { cutoff } } }) as unknown as InstrumentConfig;
const pageStorage = () => JSON.parse(localStorage.getItem(KEY)!).state as { userPresets: unknown[]; rippedPresets?: unknown[] };
const seed = (list: unknown[]) => localStorage.setItem(KEY, JSON.stringify({ version: 11, state: { userPresets: [], rippedPresets: list, recentPresetIds: [] } }));

/** The store as it is after a page load. */
async function openPage() {
  vi.resetModules();
  const module = await import('../usePresetStore');
  await module.loadRippedPresets();
  return module.usePresetStore;
}

const names = (store: Awaited<ReturnType<typeof openPage>>) => store.getState().rippedPresets.map((p) => p.name);

describe('presets taken from songs', () => {
  beforeEach(async () => {
    localStorage.clear();
    await new Promise((resolve) => { indexedDB.deleteDatabase('devilbox-ripped-presets').onsuccess = resolve; });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('move out of the page storage, and are all there after a reload', async () => {
    seed([ripped(1), ripped(2), ripped(3)]);
    expect(names(await openPage())).toEqual(['Voice 1', 'Voice 2', 'Voice 3']);
    expect(pageStorage().rippedPresets).toBeUndefined();
    expect(names(await openPage())).toEqual(['Voice 1', 'Voice 2', 'Voice 3']);
  });

  it('are kept when a song adds one, which the next page load finds', async () => {
    seed([ripped(1)]);
    const store = await openPage();
    expect(store.getState().harvestFromSong([voice(500)], 'Song.mod')).toBe(1);
    expect(pageStorage().rippedPresets).toBeUndefined();
    await vi.waitFor(async () => expect(names(await openPage())).toEqual(['Voice 1', 'New (Song)']));
  });

  it('do not double when a page closed after the copy and before the page storage was cleared', async () => {
    seed([ripped(1), ripped(2)]);
    await openPage();
    seed([ripped(1), ripped(2)]);
    expect(names(await openPage())).toEqual(['Voice 1', 'Voice 2']);
  });

  it('stay in the page storage when the database cannot be opened', async () => {
    seed([ripped(1), ripped(2)]);
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('no database'); });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = await openPage();
    store.getState().addToRecent('x');
    expect(names(store)).toEqual(['Voice 1', 'Voice 2']);
    expect(pageStorage().rippedPresets).toHaveLength(2);
  });
});
