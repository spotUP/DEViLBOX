// @vitest-environment node
/**
 * A key held on one instrument of a song keeps sounding while a key of another instrument is struck and let go (see
 * songEngineKeyVoicePerInstrument.test.ts, Quadra Composer). Digital Mugician, InStereo! 1 and 2 and Delta Music 1 and 2 played
 * every key on one copy of the module; JayTrax loaded its copy again at each instrument's first key.
 * The path is the app's: import, instrument factory, synth, engine class, the engine's real worklet and WASM.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type JsTransform } from './workletHarness';

vi.mock('@/utils/audio-context', async (orig) => {
  const node = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  const context = { createGain: node, destination: {}, sampleRate: 48000 };
  return { ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context };
});

import { actionamicsTransform } from '@/engine/actionamics/ActionamicsEngine';
import { DeltaMusic1Engine } from '@/engine/deltamusic1/DeltaMusic1Engine';
import { DeltaMusic2Engine } from '@/engine/deltamusic2/DeltaMusic2Engine';
import { DigMugEngine } from '@/engine/digmug/DigMugEngine';
import { InStereo1Engine } from '@/engine/instereo1/InStereo1Engine';
import { InStereo2Engine } from '@/engine/instereo2/InStereo2Engine';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { JxsEngine } from '@/engine/jxs/JxsEngine';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import type { InstrumentConfig } from '@/types/instrument';

/** `from`: blocks from the key to the measured window, after a second key's tail; `tail`: blocks a let-go key may still sound. */
interface Row { name: string; from: number; tail: number; dir: string; stem: string; engine: object; synthType: string; song: string; transform?: JsTransform; config?: boolean }
// These two die away by themselves within a second or so, so they are heard early; a let-go key stops at once.
const DIGMUG = { from: 60, tail: 5, dir: 'digmug', stem: 'DigMug', engine: DigMugEngine, synthType: 'DigMugSynth', song: 'digital-mugician-2/cockwise.mug' };
const INSTEREO2 = { from: 60, tail: 5, dir: 'instereo2', stem: 'InStereo2', engine: InStereo2Engine, synthType: 'InStereo2Synth', song: 'instereo!-2.0/stereo_feeling.is20' };
const INSTEREO1 = { from: 60, tail: 5, dir: 'instereo1', stem: 'InStereo1', engine: InStereo1Engine, synthType: 'InStereo1Synth', song: 'instereo!/fantasi8.is' };
const DELTA1 = { from: 2000, tail: 5000, dir: 'deltamusic1', stem: 'DeltaMusic1', engine: DeltaMusic1Engine, synthType: 'DeltaMusic1Synth', song: 'delta-music/crusaders1.dm' };
const DELTA2 = { from: 5000, tail: 5000, dir: 'deltamusic2', stem: 'DeltaMusic2', engine: DeltaMusic2Engine, synthType: 'DeltaMusic2Synth', song: 'delta-music-2/asperity megademo 3.dm2' };
const ROWS: Row[] = [
  { name: 'Digital Mugician', ...DIGMUG },
  { name: 'InStereo! 2', ...INSTEREO2 },
  { name: 'Delta Music 2', ...DELTA2 },
  { name: 'InStereo! 1', ...INSTEREO1 },
  { name: 'Delta Music 1', ...DELTA1 },
  { name: 'JayTrax', from: 900, tail: 1000, dir: 'jxs', stem: 'Jxs', engine: JxsEngine, synthType: 'JxsSynth', song: 'jaytrax/waterballet.jxs', transform: actionamicsTransform },
  // No song loaded: each instrument is a module of its own (configKeyboardCopy.ts).
  { name: 'Digital Mugician, empty song', ...DIGMUG, song: 'digital-mugician/believe.dmu', config: true },
  { name: 'InStereo! 2, empty song', ...INSTEREO2, config: true },
  { name: 'Delta Music 2, empty song', ...DELTA2, config: true },
  { name: 'InStereo! 1, empty song', ...INSTEREO1, config: true },
  { name: 'Delta Music 1, empty song', ...DELTA1, config: true },
];
const SONG_FIELDS = ['digMugFileData', 'inStereo1FileData', 'deltaMusic1FileData', 'inStereo2FileData', 'deltaMusic2FileData', 'jxsFileData'] as const;

interface Voice { triggerAttack(note: string): void; triggerRelease(note: string): void; releaseAll(): void }

/** A fresh player with the imported song, and one synth per instrument as ToneEngine builds them. */
async function player(row: Row, instruments: InstrumentConfig[], fileData: Partial<Record<(typeof SONG_FIELDS)[number], ArrayBuffer | null>>) {
  vi.restoreAllMocks();
  loadSharedWorkletScripts();
  delete (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope;
  const w = await startWorklet(row.dir, row.stem, row.transform ?? ((code) => code.replace('self.location.href', "''")));
  useFormatStore.setState(fileData);
  useInstrumentStore.setState({ instruments });
  const sent: Promise<void>[] = [];
  const cls = row.engine as { prototype: { initialize(): Promise<void> } };
  vi.spyOn(cls.prototype, 'initialize').mockResolvedValue(undefined);
  const engine = Object.assign(new (row.engine as unknown as new () => object)(), {
    ready: async () => {}, _resolveInit: null,
    // Cloned, as a port does.
    workletNode: { port: { postMessage: (m: unknown) => { sent.push(w.send(structuredClone(m))); } }, connect() {}, disconnect() {} },
  });
  vi.spyOn(row.engine as unknown as { getInstance(): unknown }, 'getInstance').mockReturnValue(engine);
  const synths = new Map<number, Voice>();
  const of = (inst: InstrumentConfig): Voice =>
    synths.get(inst.id) ?? synths.set(inst.id, InstrumentFactory.createInstrument(inst) as unknown as Voice).get(inst.id)!;
  const settled = async (act: () => void) => {
    const before = sent.length;
    act();
    // A config copy is written by the format's exporter first.
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(before), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 5));
    await Promise.all(sent);
  };
  const level = (blocks: number): number => {
    let sum = 0;
    for (let b = 0; b < blocks; b++) {
      const out = stereoOutputs(1);
      w.proc.process([], out);
      for (const side of out[0]) for (const v of side) sum += v * v;
    }
    return Math.sqrt(sum / (blocks * 256));
  };
  return {
    down: (i: InstrumentConfig, note = 'C4') => settled(() => of(i).triggerAttack(note)),
    up: (i: InstrumentConfig, note = 'C4') => settled(() => of(i).triggerRelease(note)),
    allUp: () => settled(() => [...synths.values()][0].releaseAll()),
    level,
    /** The level once a let-go key has ended. */
    rest: () => { level(row.tail); return level(100); },
  };
}

describe.each(ROWS)('$name: every keyed instrument has its own voice', { timeout: 180000 }, (row) => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('a held key sounds on after a key of another instrument, and release ends what it names', async () => {
    // The row before left the worklet's `self`; the import's replayer probe reads its location.
    (globalThis as { self?: unknown }).self = { location: { href: '' } };
    const file = songBuffer(`public/data/songs/${row.song}`);
    const song = await parseModuleToSong(new File([file], row.song.split('/')[1]));
    const fileData = Object.fromEntries(SONG_FIELDS.map((f) => [f, row.config ? null : song[f] ?? null]));
    const reach = song.instruments.filter((i) => i.synthType === row.synthType);
    const fresh = () => player(row, song.instruments, fileData);

    // Instruments that sound in the window and after it, and that end when let go.
    const found: InstrumentConfig[] = [];
    for (const inst of reach) {
      if (found.length === 6) break;
      const levels: number[] = [];
      for (const letGo of [false, true]) {
        const p = await fresh();
        await p.down(inst);
        p.level(row.from);
        levels[0] = p.level(100);
        if (letGo) await p.up(inst);
        levels.push(p.rest());
      }
      const [held, on, off] = levels;
      if (held > 0.01 && on > held * 0.1 && off < held * 0.02) found.push(inst);
    }
    expect(found.length, 'instruments that hold their sound').toBeGreaterThan(1);
    const [a, b] = found;

    let p = await fresh();
    await p.down(a);
    p.level(row.from);
    const alone = p.level(100);

    p = await fresh();
    await p.down(b, 'E4');
    p.level(row.from);
    const aloneB = p.level(100);

    p = await fresh();
    await p.down(a);
    p.level(10);
    await p.down(b, 'E4');
    p.level(10);
    await p.up(b, 'E4');
    p.level(row.from - 20);
    const after = p.level(100);
    console.log(`[MEASURED] ${row.name}: ${reach.length} of ${song.instruments.length} instruments; ${a.id} alone ${alone.toFixed(5)}, after ${b.id} ${after.toFixed(5)}`);
    expect(after / alone).toBeGreaterThan(0.9);
    expect(after / alone).toBeLessThan(1.1);
    await p.up(a);
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // Letting go of the first key ends that key only.
    p = await fresh();
    await p.down(a);
    await p.down(b, 'E4');
    await p.up(a);
    p.level(row.from);
    const left = p.level(100);
    expect(left / aloneB).toBeGreaterThan(0.9);
    expect(left / aloneB).toBeLessThan(1.1);
    await p.up(b, 'E4');
    expect(p.rest()).toBeLessThan(aloneB * 0.02);

    // A new key of the same instrument takes over its voice: one release ends it.
    p = await fresh();
    await p.down(a);
    await p.down(a, 'E4');
    p.level(10);
    await p.up(a, 'E4');
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // As many keys as were found, up to six for four voices; then release all.
    p = await fresh();
    for (const i of found) await p.down(i);
    expect(p.level(50)).toBeGreaterThan(0.002);
    await p.allUp();
    expect(p.rest()).toBeLessThan(alone * 0.02);
  });
});
