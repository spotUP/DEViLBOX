/**
 * A DJ deck parse runs through the real openSong -> parseModuleToSong. Only its
 * soundlib section (here attachOpenMPTSamples) runs isolated on the edit-bridge
 * queue. Before the fix the whole deck parse held that queue, so a tracker
 * bridge operation waited through a slow UADE scan; after it, the tracker
 * operation finishes while the scan is still running, and the deck's soundlib
 * load still gives the tracker module back.
 *
 * Soundlib mock follows deckLoadKeepsTrackerEditBridge.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';

const osl = vi.hoisted(() => ({ saved: new ArrayBuffer(4), loaded: [] as ArrayBuffer[] }));
const route = vi.hoisted(() => {
  let open!: () => void;
  const gate = new Promise<void>(r => { open = r; });
  return { gate, open: () => open(), started: false };
});

vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({
  loadModule: vi.fn(async (b: ArrayBuffer) => { osl.loaded.push(b); return true; }),
  saveModule: vi.fn(async () => osl.saved),
  getSampleInfo: async () => ({ length: 0 }),
  // attachOpenMPTSamples reads each instrument's own sample slot (6434e7a7b1).
  getInstrumentSample: async (instrIdx: number) => instrIdx,
}));
// The slow, non-soundlib part of a deck parse (a UADE scan): it ends when the test opens the gate.
vi.mock('@/lib/import/parsers/AmigaFormatParsers', () => ({
  tryRouteFormat: async () => {
    route.started = true;
    await route.gate;
    return {
      name: 'deck', format: 'MOD', patterns: [{ id: 'deck-p0', length: 64, channels: [] }],
      instruments: [{ id: 1, synthType: 'Sampler', sample: {} }],
      songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
      libopenmptFileData: new ArrayBuffer(16),
    };
  },
}));
vi.mock('@/lib/import/parsers/withNuade', () => ({ applyNuadeChoice: async (s: unknown) => s }));
vi.mock('@engine/uade/UADEEngine', () => ({ UADEEngine: { getDeckInstance: () => ({}), hasInstance: () => false } }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@/engine/TrackerReplayer', () => ({ getTrackerReplayer: () => ({ stop: () => {} }) }));

import * as bridge from '@engine/libopenmpt/OpenMPTEditBridge';
import { adoptOpenMPTModule } from '@lib/import/wasm/OpenMPTConverter';
import { openSong } from '@/lib/song/openSong';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const tick = () => new Promise(r => setTimeout(r, 0));

describe('a DJ deck parse isolates only its soundlib load', () => {
  it('a tracker bridge operation finishes during the slow parse; the deck load gives the tracker module back', async () => {
    const tracker = {
      name: 'XM', format: 'XM', patterns: [{ id: 'xm-p0', length: 64, channels: [] }], instruments: [],
      songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
      libopenmptFileData: new ArrayBuffer(8),
    } as unknown as TrackerSong;
    await adoptOpenMPTModule(tracker);
    bridge.markDirty();
    expect(bridge.isActive()).toBe(true);

    const opened = openSong({ kind: 'file', file: new File([new Uint8Array(32)], 'deck.mod') }, { origin: 'dj', target: { deck: 'A' } });
    while (!route.started) await tick();

    // A tracker operation on the bridge queue, made while the deck scan runs.
    let serialized = false;
    const op = bridge.serialize().then(() => { serialized = true; });
    for (let i = 0; i < 20 && !serialized; i++) await tick();
    expect(serialized).toBe(true);
    await op;

    bridge.markDirty();
    const before = { active: bridge.isActive(), format: bridge.getFormat(), dirty: bridge.isDirty() };
    route.open();
    const r = await opened;
    expect(r.ok).toBe(true);
    // The deck's soundlib load ran (16 bytes), then the tracker module came back.
    expect(osl.loaded.map(b => b.byteLength)).toContain(16);
    expect(osl.loaded.at(-1)).toBe(osl.saved);
    expect({ active: bridge.isActive(), format: bridge.getFormat(), dirty: bridge.isDirty() }).toEqual(before);
    expect(bridge.ownsSongData(tracker.libopenmptFileData)).toBe(true);
  });
});
