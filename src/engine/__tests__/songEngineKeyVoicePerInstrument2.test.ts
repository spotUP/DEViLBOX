// @vitest-environment node
/**
 * A key held on one instrument of a song keeps sounding while a key of another instrument is struck and let go (see
 * songEngineKeyVoicePerInstrument.test.ts, Quadra Composer). These players also played every key on one voice.
 * Only engines that a key in the app reaches are here: SoundFX and ActivisionPro songs play keys through a Sampler, SidMon 1 through its own per-note synth.
 * Each engine class, and the keyboard synth that drives it, runs against the engine's real worklet and WASM.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installWasmNodeFetches } from '@/lib/import/__tests__/helpers/dwNodeFetch';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type JsTransform, type WorkletProc } from './workletHarness';

vi.mock('@/utils/audio-context', async (orig) => {
  const node = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  const context = { createGain: node, destination: {}, sampleRate: 48000 };
  return { ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context };
});

import { Sd2Engine } from '@/engine/sidmon2/Sd2Engine';
import { SidMonSynth } from '@/engine/sidmon/SidMonSynth';
import { JxsEngine } from '@/engine/jxs/JxsEngine';
import { JxsSynth } from '@/engine/jxs/JxsSynth';
import { actionamicsTransform } from '@/engine/actionamics/ActionamicsEngine';
import { AmigaHybridKeyEngine } from '@/engine/amigahybrid/AmigaHybridKeyEngine';
import { WholeSongKeyboardSynth } from '@/engine/wholeSongKeyboard/WholeSongKeyboardSynth';
import { useFormatStore } from '@/stores/useFormatStore';

/** Two notes: 0 is the held key's, 1 the other's. */
type Note = 0 | 1;
interface Keys { down(instrument: number, note: Note): void; up(instrument: number, note: Note): void; allUp(): void }
interface Row {
  name: string; dir: string; stem: string; transform?: JsTransform; song: string;
  engine: { prototype: object };
  start: (song: ArrayBuffer) => unknown[];
  keys: (engine: never) => Keys;
}

const wholeSong = (synthType: string, notes: [string, string]) => (): Keys => {
  const synth = new WholeSongKeyboardSynth(synthType);
  return {
    down: (i, n) => { synth.set('instrumentIndex', i); synth.triggerAttack(notes[n], undefined, 1); },
    up: (i, n) => { synth.set('instrumentIndex', i); synth.triggerRelease(notes[n]); },
    allUp: () => synth.releaseAll(),
  };
};
/** One synth per instrument, as ToneEngine builds them. */
const perInstrument = (make: (instrument: number) => { triggerAttack(n: number, t?: number, v?: number): void; triggerRelease(n?: number): void }, notes: [number, number], allUp: () => void): Keys => {
  const synths = new Map<number, ReturnType<typeof make>>();
  const of = (i: number) => synths.get(i) ?? synths.set(i, make(i)).get(i)!;
  return { down: (i, n) => of(i).triggerAttack(notes[n], undefined, 1), up: (i, n) => of(i).triggerRelease(notes[n]), allUp };
};

const ROWS: Row[] = [
  {
    name: 'SidMon2', dir: 'sidmon2', stem: 'Sd2', song: 'sidmon-2/ice7-intro.sid2', engine: Sd2Engine,
    start: (moduleData) => [{ type: 'loadModule', moduleData, keyboardOnly: true }],
    keys: (e: Sd2Engine) => perInstrument((i) => Object.assign(Object.create(SidMonSynth.prototype) as SidMonSynth, { _songSlot: i + 1, _attack: null }), [48, 52], () => e.noteOff()),
  },
  {
    name: 'Jxs', dir: 'jxs', stem: 'Jxs', transform: actionamicsTransform, song: 'jaytrax/waterballet.jxs', engine: JxsEngine,
    start: (buffer) => [{ type: 'previewLoad', buffer }],
    keys: () => { const make = (i: number) => new JxsSynth(i + 1); return perInstrument(make, [60, 64], () => make(0).releaseAll()); },
  },
  { name: 'AmigaHybrid', dir: 'amiga-hybrid', stem: 'AmigaHybrid', song: 'amiga-hybrid/ladder-weather.hyb', engine: AmigaHybridKeyEngine, start: () => [], keys: wholeSong('AmigaHybridSynth', ['C4', 'E4']) },
];

let restoreFetch = (): void => {};
beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
afterAll(() => restoreFetch());

/** RMS of `blocks` render blocks. */
function level(proc: WorkletProc, blocks: number): number {
  let sum = 0;
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    for (const side of out[0]) for (const v of side) sum += v * v;
  }
  return Math.sqrt(sum / (blocks * 256));
}

/** A fresh player with the row's song, and its keys through the product's classes. */
async function player(row: Row) {
  vi.restoreAllMocks();
  loadSharedWorkletScripts();
  // Some worklets make the shared scope look like a worker's; the plain emscripten glue of the SidMon 2 player then asks for its address.
  delete (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope;
  const song = songBuffer(`public/data/songs/${row.song}`);
  const w = await startWorklet(row.dir, row.stem, row.transform);
  for (const m of row.start(song)) await w.send(m);
  useFormatStore.setState({ amigaHybridFileData: row.name === 'AmigaHybrid' ? song : null });
  const sent: Promise<void>[] = [];
  vi.spyOn(row.engine.prototype as { initialize(): Promise<void> }, 'initialize').mockResolvedValue(undefined);
  const engine = Object.assign(new (row.engine as unknown as new () => { ready(): Promise<void> })(), {
    _resolveInit: null, ready: async () => {},
    workletNode: { port: { postMessage: (m: unknown) => { sent.push(w.send(m)); } }, connect() {}, disconnect() {} },
  });
  vi.spyOn(row.engine as unknown as { getInstance(): unknown }, 'getInstance').mockReturnValue(engine);
  const keys = row.keys(engine as never);
  const settled = async (act: () => void) => {
    const before = sent.length;
    act();
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(before), { timeout: 10000, interval: 2 });
    await Promise.all(sent);
  };
  return {
    down: (i: number, n: Note = 0) => settled(() => keys.down(i, n)),
    up: (i: number, n: Note = 0) => settled(() => keys.up(i, n)),
    allUp: () => settled(() => keys.allUp()),
    level: (blocks: number) => level(w.proc, blocks),
    /** The level once a tail has died away. */
    rest: () => { level(w.proc, 1500); return level(w.proc, 200); },
  };
}

describe.each(ROWS)('$name: every keyed instrument has its own voice', { timeout: 120000 }, (row) => {
  afterEach(() => { vi.restoreAllMocks(); });

  /** The first two instruments that still sound after two seconds. */
  async function sustaining(): Promise<[number, number]> {
    const found: number[] = [];
    for (let i = 0; i < 16 && found.length < 2; i++) {
      const p = await player(row);
      try { await p.down(i); } catch (e) { if (i === 0) throw e; break; } // past the last instrument
      p.level(900);
      if (p.level(400) > 0.003) found.push(i);
    }
    expect(found.length, 'instruments that hold their sound').toBe(2);
    return found as [number, number];
  }

  it('a held key sounds on after a key of another instrument, and release ends what it names', async () => {
    const [a, b] = await sustaining();
    let p = await player(row);
    await p.down(a);
    p.level(900);
    const alone = p.level(400);

    p = await player(row);
    await p.down(a);
    p.level(200);
    await p.down(b, 1);
    p.level(100);
    await p.up(b, 1);
    p.level(600);
    const after = p.level(400);
    console.log(`[MEASURED] ${row.name}: instrument ${a} alone ${alone.toFixed(5)}, after instrument ${b} ${after.toFixed(5)}`);
    expect(after / alone).toBeGreaterThan(0.9);
    expect(after / alone).toBeLessThan(1.1);
    await p.up(a);
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // Two keys on one note end one by one, the first struck first.
    p = await player(row);
    await p.down(a);
    await p.down(b);
    await p.up(a);
    p.level(900);
    expect(p.level(400)).toBeGreaterThan(0.002);
    await p.up(b);
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // A new key of the same instrument takes over its voice: one release ends it.
    p = await player(row);
    await p.down(a);
    await p.down(a, 1);
    await p.up(a, 1);
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // More keys than most players have voices, then release all.
    p = await player(row);
    for (const i of [a, b, a + 1, b + 1, a + 2, b + 2]) await p.down(i);
    p.level(50);
    await p.allUp();
    expect(p.rest()).toBeLessThan(alone * 0.02);
  });
});
