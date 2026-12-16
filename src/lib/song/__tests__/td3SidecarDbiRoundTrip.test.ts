/**
 * Owner decision 2026-12-16 ("Sidecar .dbi"): a TD-3 .seq holds only steps, so the 303 sound travels as X.dbi
 * beside X.seq. Export writes both (the .seq bytes unchanged); X.seq + X.dbi opened together give the pattern
 * that instrument, cells naming it; a lone .seq still gets the default DB-303.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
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
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { createDefaultTB303Instrument } from '@/lib/instrumentFactory';
import type { EffectConfig } from '@/types/instrument/effects';
import { gatherCompanions, resetCompanionIndexCache } from '@/lib/import/companionFetch';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const raw = new Uint8Array(readFileSync(resolve(root, 'public/data/songs/behringer-td-3/Acid Pattern 8.seq')));
const seq = (): File => new File([raw], 'Acid Pattern 8.seq');
const tick = () => new Promise((res) => setTimeout(res, 0)); // loadInstruments writes in a microtask

function cellInstruments(): number[] {
  const ids = new Set<number>();
  for (const p of useTrackerStore.getState().patterns) for (const ch of p.channels) for (const c of ch.rows) if (c.note) ids.add(c.instrument);
  return [...ids];
}

describe('TD-3 .dbi sidecar', () => {
  it('export writes X.seq unchanged + X.dbi; X.seq + X.dbi import restores the knobs, cells name it', async () => {
    await loadSongFile(seq(), { replacePatterns: true });
    await tick();
    const tb = useInstrumentStore.getState().instruments[0];
    const tweaked = { ...tb, name: 'Squelch', tb303: { ...tb.tb303!, tuning: 432, filter: { ...tb.tb303!.filter, cutoff: 1234, resonance: 87 }, oscillator: { ...tb.tb303!.oscillator, type: 'square' as const } },
      effects: [
        { id: 'fx-dist', category: 'tonejs', type: 'Distortion', enabled: true, wet: 63, parameters: { drive: 71, oversample: '4x' } },
        { id: 'fx-delay', category: 'tonejs', type: 'FeedbackDelay', enabled: false, wet: 27, parameters: { time: 37, feedback: 58 } },
      ] as EffectConfig[] };
    useInstrumentStore.setState({ instruments: [tweaked] });

    const out = await exportNativeSong(null);
    expect(out?.filename).toMatch(/\.seq$/);
    expect(Buffer.from(out!.data).equals(Buffer.from(raw))).toBe(true);
    const dbi = out!.companions?.find((c) => c.name.endsWith('.dbi'));
    expect(dbi?.name).toBe(out!.filename.replace(/\.seq$/, '.dbi'));

    // A different song is loaded when the pair comes back; the sidecar's name follows the .seq it is opened with.
    useInstrumentStore.setState({ instruments: Array.from({ length: 5 }, (_, i) => ({ ...createDefaultTB303Instrument(), id: i + 1 })) });
    const companionFiles = new Map([['Acid Pattern 8.dbi', dbi!.data.slice().buffer as ArrayBuffer]]);
    expect((await loadSongFile(seq(), { replacePatterns: true, companionFiles })).success).toBe(true);
    await tick();
    const back = useInstrumentStore.getState().instruments;
    expect(back.map((i) => i.id)).toEqual([1]);
    expect(back[0].name).toBe('Squelch');
    expect(back[0].tb303).toEqual(tweaked.tb303);
    expect(back[0].effects).toEqual(tweaked.effects);
    expect(cellInstruments()).toEqual([1]);

    // Append: the sidecar instrument takes a free slot and the appended cells name it.
    useInstrumentStore.setState({ instruments: [{ ...createDefaultTB303Instrument(), id: 1, synthType: 'Synth' }] });
    expect((await loadSongFile(seq(), { replacePatterns: true, preserveInstruments: true, companionFiles })).success).toBe(true);
    const added = useInstrumentStore.getState().instruments.find((i) => i.name === 'Squelch');
    expect(added?.id).toBe(2);
    expect(added?.tb303).toEqual(tweaked.tb303);
    expect(added?.effects).toEqual(tweaked.effects);
    expect(cellInstruments()).toEqual([2]);
  }, 30000);

  it('a lone .seq still gets the default DB-303', async () => {
    useInstrumentStore.setState({ instruments: [] });
    expect((await loadSongFile(seq(), { replacePatterns: true })).success).toBe(true);
    await tick();
    const [inst] = useInstrumentStore.getState().instruments;
    expect(inst.tb303).toEqual(createDefaultTB303Instrument().tb303);
    expect(cellInstruments()).toEqual([1]);
  });
  it('the file browser path brings the bundled X.dbi along with X.seq (Turkish Bazar)', async () => {
    const pub = resolve(root, 'public');
    // Serve public/ from disk at its web path; the server API is down.
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = decodeURIComponent(String(input));
      const local = resolve(pub, url.replace(/^\/+/, ''));
      return url.startsWith('/data/') && existsSync(local) ? new Response(readFileSync(local)) : new Response('not found', { status: 404 });
    });
    resetCompanionIndexCache();
    try {
      const name = 'Emmanuel Top - Turkish Bazar.seq';
      const bytes = readFileSync(resolve(pub, 'data/songs/behringer-td-3', name));
      const companionFiles = await gatherCompanions(name, 'songs/behringer-td-3/', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      expect([...companionFiles.keys()]).toEqual(['Emmanuel Top - Turkish Bazar.dbi']);
      expect((await gatherCompanions('Acid Pattern 8.seq', 'songs/behringer-td-3/', raw.slice().buffer as ArrayBuffer)).size).toBe(0);

      useInstrumentStore.setState({ instruments: [] });
      expect((await loadSongFile(new File([bytes], name), { replacePatterns: true, companionFiles })).success).toBe(true);
      await tick();
      const want = JSON.parse(readFileSync(resolve(pub, 'data/songs/behringer-td-3/Emmanuel Top - Turkish Bazar.dbi'), 'utf8')).instrument;
      const [inst] = useInstrumentStore.getState().instruments;
      expect(inst.tb303).toEqual(want.tb303);
      expect(inst.effects).toEqual(want.effects);
      expect(cellInstruments()).toEqual([1]);
    } finally {
      vi.unstubAllGlobals();
      resetCompanionIndexCache();
    }
  });
});
