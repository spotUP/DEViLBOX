/**
 * Owner report 2026-12-16: "sometimes when i import a behringer 303 sequence the default db-303 is dead".
 * A replacing TD-3 import made its TB-303 with the next free id of the OUTGOING song (17 after a
 * 16-instrument song) while its cells named instrument 1: no instrument 1, no sound. Every TD-3
 * import must leave its cells naming the TB-303 it made, by id.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { loadSongFile } from '@/lib/song/songBranches';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { createDefaultTB303Instrument } from '@/lib/instrumentFactory';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const seq = (): File => new File([readFileSync(resolve(root, 'public/data/songs/behringer-td-3/Acid Pattern 8.seq'))], 'Acid Pattern 8.seq');

function cellInstruments(): Set<number> {
  const ids = new Set<number>();
  for (const p of useTrackerStore.getState().patterns) for (const ch of p.channels) for (const c of ch.rows) if (c.note) ids.add(c.instrument);
  return ids;
}

/** An outgoing song holding instruments 1..n, as the store has it when an import starts. */
function outgoingSong(n: number): void {
  useInstrumentStore.setState({ instruments: Array.from({ length: n }, (_, i) => ({ ...createDefaultTB303Instrument(), id: i + 1 })) });
}

describe('TD-3 import: cells name the TB-303 it made', () => {
  it('replace over a 16-instrument song: the TB-303 is instrument 1 and every cell names it', async () => {
    outgoingSong(16);
    const r = await loadSongFile(seq(), { replacePatterns: true });
    await new Promise((res) => setTimeout(res, 0)); // loadInstruments writes in a microtask
    expect(r.success).toBe(true);
    const ids = useInstrumentStore.getState().instruments.map((i) => i.id);
    expect(ids).toEqual([1]);
    expect([...cellInstruments()]).toEqual([1]);
  });

  it('append into a song with an id gap: cells name the new id, not its list position', async () => {
    useInstrumentStore.setState({ instruments: [{ ...createDefaultTB303Instrument(), id: 1, synthType: 'Synth' }, { ...createDefaultTB303Instrument(), id: 3, synthType: 'Synth' }] });
    const r = await loadSongFile(seq(), { replacePatterns: true, preserveInstruments: true });
    expect(r.success).toBe(true);
    const tb = useInstrumentStore.getState().instruments.find((i) => i.synthType === 'TB303');
    expect(tb?.id).toBe(2);
    expect([...cellInstruments()]).toEqual([2]);
  });
});
