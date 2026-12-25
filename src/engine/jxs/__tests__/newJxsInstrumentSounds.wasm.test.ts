/**
 * A new JayTrax instrument sounds under any number. Number 1 was silent (record 1 of the standalone module is blank) and
 * every number above the module's count was dropped by the replayer. Path: JxsSynth -> module bytes in the format store ->
 * the real Jxs.wasm.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { differs, loadJxsWasm, renderNote } from './jxsWasmHarness';
import { jxsLayout, writeJxsInstrument } from '@/lib/import/formats/jxsInstrument';

const tracker = vi.hoisted(() => ({ song: null as { jxsFileData: ArrayBuffer } | null }));
const engine = vi.hoisted(() => ({
  module: null as ArrayBuffer | null, key: null as [number, number] | null, output: { connect() {}, disconnect() {}, gain: { value: 1 } },
  ready: async () => {}, noteOff() {}, replaceModule() {},
  previewLoad(b: ArrayBuffer) { engine.module = b; }, noteOn(i: number, n: number) { engine.key = [i, n]; },
}));
vi.mock('../../TrackerReplayer', () => ({ getTrackerReplayer: () => ({ getSong: () => tracker.song }) }));
vi.mock('../JxsEngine', () => ({ JxsEngine: { hasInstance: () => true, getInstance: () => engine } }));
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()), getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));

import { useFormatStore } from '@/stores/useFormatStore';
import { JxsSynth } from '../JxsSynth';

const SONGS = path.resolve(__dirname, '../../../../public/data/songs/jaytrax');
const file = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(path.join(SONGS, name)));
const peak = (a: Float32Array): number => a.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
const stored = (): Uint8Array => new Uint8Array(useFormatStore.getState().jxsFileData!);
let m: Awaited<ReturnType<typeof loadJxsWasm>>;

/** Middle C on a new instrument with this number, as the engine renders it. */
async function press(number: number): Promise<Float32Array> {
  const synth = new JxsSynth(number);
  await synth.ensureInitialized();
  synth.triggerAttack(48);
  const [instrument, note] = engine.key!;
  return renderNote(m, new Uint8Array(engine.module!), instrument, note);
}

beforeAll(async () => { m = await loadJxsWasm(); });
beforeEach(() => { tracker.song = null; vi.stubGlobal('fetch', async () => new Response(file('jbells.jxs') as BodyInit)); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('a new JayTrax instrument', () => {
  it('sounds under any number without a song', async () => {
    const silent: number[] = [];
    for (const number of [1, 2, 3, 4, 5, 6, 7, 12, 40]) if (peak(await press(number)) < 0.01) silent.push(number);
    expect(silent).toEqual([]);
  });

  it('has a record of its own: an edit changes it and no neighbour', async () => {
    const before = await Promise.all([1, 2, 6, 7].map(async (n) => [n, await press(n)] as const));
    useFormatStore.setState({ jxsFileData: writeJxsInstrument(stored(), 5, { volume: 20 }).buffer as ArrayBuffer });
    for (const [n, was] of before) expect(differs(was, await press(n)), `instrument ${n}`).toBe(n === 6);
  });

  it('leaves the records of a loaded song as they are and adds only the new number', async () => {
    const song = file('popcorn.jxs');
    const lay = jxsLayout(song)!;
    tracker.song = { jxsFileData: song.slice().buffer as ArrayBuffer };
    useFormatStore.setState({ jxsFileData: tracker.song.jxsFileData });
    for (let n = 1; n <= lay.instruments; n++) await press(n);
    expect(Buffer.from(stored()).equals(Buffer.from(song))).toBe(true); // its blank record 1 included

    expect(peak(await press(lay.instruments + 1))).toBeGreaterThan(0.01);
    const out = stored();
    expect(jxsLayout(out)!.instruments).toBe(lay.instruments + 1);
    expect(tracker.song.jxsFileData).toBe(useFormatStore.getState().jxsFileData);
    const same = (a: number, b: number, shift = 0) => Buffer.from(out.subarray(a + shift, b + shift)).equals(Buffer.from(song.subarray(a, b)));
    expect(same(16, lay.arpeggioOffset)).toBe(true);
    expect(same(lay.arpeggioOffset, song.length, out.length - song.length)).toBe(true);
  });
});
