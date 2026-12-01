/**
 * An instrument edit (volume only) on a playing Sonix / IFF SMUS song, then a grid cell edit: the grid edit's swap
 * (sendCellEditsToEngine -> applyEditedModuleToEngine) hands SonixEngine.swapModule the sidecars and
 * instruments from getLoadArgs(song), which it applies (withStoreEdits), and that song is the replayer's copy (useTrackerStore sendCellEdits). The edited volume lives in
 * the instrument store; it reaches the replayer's copy through TrackerReplayer.updateInstruments, which the
 * usePatternPlayback effect (mounted in App.tsx) runs on every store instruments change. This drives the real store,
 * the real replayer and that same call, and checks the swap carries the new volume, not the loaded one.
 *
 * editedModuleForPlay is replaced by the exporter alone (as in sonixGridLiveSwap.test.ts).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const swapModule = vi.fn();
vi.mock('@/engine/sonix/SonixEngine', () => ({
  SonixEngine: { hasInstance: () => true, getInstance: () => ({ swapModule }) },
}));
vi.mock('@engine/replayer/editedModuleForPlay', () => ({
  editedModuleForPlay: async (song: TrackerSong) => {
    const { exportIffSmus } = await import('@/lib/export/IffSmusExporter');
    return new Uint8Array(await (await exportIffSmus(song)).data.arrayBuffer());
  },
}));
vi.mock('tone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('tone')>();
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } gain = { value: 1, setValueAtTime() {}, rampTo() {} }; }
  return {
    ...actual,
    Gain: Node, Panner: Node, Player: Node, ToneAudioNode: Node,
    getTransport: () => ({ bpm: { value: 125 }, loop: false, cancel() {}, stop() {}, position: 0 }),
    getContext: () => ({ rawContext: {}, lookAhead: 0 }),
    setContext: () => {},
    now: () => 0,
  };
});
vi.mock('@engine/StereoSeparationNode', () => ({
  StereoSeparationNode: class { inputTone = { connect() {} }; outputTone = { connect() {}, disconnect() {} }; dispose() {} },
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ masterInput: { connect() {} } } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : () => undefined),
  }),
}));

const DIR = join(process.cwd(), 'public/data/songs/iff-smus/Petri Alanko/Alanko1');

describe('Sonix: an instrument edit survives a later grid edit swap', () => {
  it('the sidecars sent to swapModule after a grid edit carry the edited volume', async () => {
    const { parseSonixFile } = await import('@lib/import/formats/SonixMusicDriverParser');
    const { sendCellEditsToEngine } = await import('@engine/replayer/liveCellEdits');
    const { applyStoreEditsToSonixSidecars } = await import('@engine/sonix/sonixSampleFile');
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    const { getTrackerReplayer } = await import('@engine/TrackerReplayer');

    const src = new Uint8Array(readFileSync(join(DIR, 'Alanko1.smus')));
    const companions = new Map(readdirSync(join(DIR, 'Instruments')).map((f) =>
      [`Instruments/${f}`, new Uint8Array(readFileSync(join(DIR, 'Instruments', f))).buffer as ArrayBuffer]));
    const song = await parseSonixFile(src.slice().buffer as ArrayBuffer, 'Alanko1.smus', companions);
    const original = song.instruments;
    useInstrumentStore.setState({ instruments: song.instruments });
    const replayer = getTrackerReplayer();
    replayer.loadSong(song);

    // A sampled instrument whose `.instr` holds the volume the engine reads.
    const sidecars = song.sonixSidecarFiles!;
    const loaded = (insts: TrackerSong['instruments']) => applyStoreEditsToSonixSidecars(sidecars, insts);
    const same = (a: ArrayBuffer, b: ArrayBuffer) => a.byteLength === b.byteLength && new Uint8Array(a).every((v, i) => v === new Uint8Array(b)[i]);
    const inst = song.instruments.find((i) => i.synthType === 'Sampler'
      && loaded([{ ...i, volume: -12 }]).some((s, k) => !same(s.data, loaded([i])[k].data)))!;
    expect(inst).toBeDefined();

    useInstrumentStore.getState().updateInstrument(inst.id, { volume: -12 });
    // What the usePatternPlayback effect does on the store change.
    replayer.updateInstruments(useInstrumentStore.getState().instruments);

    const playing = replayer.getSong()!;
    let at: { p: number; c: number; r: number } | null = null;
    for (let p = 0; p < playing.patterns.length && !at; p++) for (let c = 0; c < playing.numChannels && !at; c++) {
      const rows = playing.patterns[p].channels[c].rows;
      for (let r = 0; r < rows.length; r++) if (rows[r].note > 0 && rows[r].note < 90 && rows[r].instrument > 0) { at = { p, c, r }; break; }
    }
    const { p, c, r } = at!;
    const cell = playing.patterns[p].channels[c].rows[r];
    cell.note += 2;
    await sendCellEditsToEngine(playing, [{ pattern: p, row: r, channel: c, cell }]);

    expect(swapModule).toHaveBeenCalledTimes(1);
    const { withStoreEdits } = await vi.importActual<typeof import('@/engine/sonix/SonixEngine')>('@/engine/sonix/SonixEngine');
    const call = swapModule.mock.calls[0] as [ArrayBuffer, Array<{ path: string; data: ArrayBuffer }>, string, TrackerSong['instruments']];
    const sent = withStoreEdits(call[1], call[3]); // what swapModule posts to the WASM
    const want = loaded(useInstrumentStore.getState().instruments);
    const old = loaded(original);
    const k = want.findIndex((s, i) => !same(s.data, old[i].data));
    expect(k).toBeGreaterThanOrEqual(0);
    expect(Array.from(new Uint8Array(sent[k].data))).toEqual(Array.from(new Uint8Array(want[k].data)));
    expect(Array.from(new Uint8Array(sent[k].data))).not.toEqual(Array.from(new Uint8Array(old[k].data)));
  });
});
