/**
 * Start-at-position on the direct-routed worklets (PLAY-FROM-POS-ALL phase B): a `seekFrames` message followed by `play`
 * makes the worklet render and discard frames up to the target (public/worklets/channel-outputs.js discardSeek), so the
 * first audible block after the seek is the block the song reaches there when played from the top.
 *
 * The real worklet source and the real WASM of two engines run under stubbed AudioWorklet globals (the same
 * handleMessage / process the browser calls). Sentinel: the seeked processor's first block equals the unseeked
 * processor's block at the target, and differs from the song's first block.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { songFile } from '@/test/songPath';
import { startWorklet, loadSharedWorkletScripts, inlineWorkletImports } from './workletHarness';

const ROOT = resolve(__dirname, '../../..');
const BLOCK = 128;
const SCAN_BLOCKS = 1500;

interface Proc { handleMessage(d: unknown): Promise<void>; process(i: unknown, o: unknown): boolean; }

function loadWorklet(dir: string, file: string): new () => Proc {
  let captured: (new () => Proc) | null = null;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: (m: { type?: string; message?: string }) => { if (m?.type === 'error') throw new Error(String(m.message)); }, onmessage: null as unknown }; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  g.registerProcessor = (_n: string, c: new () => Proc) => { captured = c; };
  (0, eval)(readFileSync(resolve(ROOT, 'public/worklets/channel-outputs.js'), 'utf8'));
  // A function scope, not eval: the inlined classes would be declared twice when a second worklet loads.
  new Function(inlineWorkletImports(readFileSync(resolve(ROOT, `public/${dir}/${file}.worklet.js`), 'utf8'), dir))();
  return captured!;
}

async function makeProcRaw(dir: string, file: string, js: string): Promise<Proc> {
  const P = loadWorklet(dir, file);
  const p = new P();
  const wasm = readFileSync(resolve(ROOT, `public/${dir}/${js}.wasm`));
  // Hide Node from Emscripten glue that would otherwise take its Node path (require), as workletHarness does.
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  try {
    await p.handleMessage({
      type: 'init', sampleRate: 48000, wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength),
      jsCode: readFileSync(resolve(ROOT, `public/${dir}/${js}.js`), 'utf8'),
    });
  } finally { Object.defineProperty(process, 'versions', versions); }
  return p;
}

async function makeProc(dir: string, file: string, js: string, song: Uint8Array, load: (ab: ArrayBuffer) => object = (moduleData) => ({ type: 'loadModule', moduleData })): Promise<Proc> {
  const p = await makeProcRaw(dir, file, js);
  await p.handleMessage(load(song.buffer.slice(song.byteOffset, song.byteOffset + song.byteLength) as ArrayBuffer));
  return p;
}

function block(p: Proc): Float32Array {
  const L = new Float32Array(BLOCK), R = new Float32Array(BLOCK);
  p.process([[]], [[L, R]]);
  const out = new Float32Array(BLOCK * 2);
  out.set(L); out.set(R, BLOCK);
  return out;
}

const equal = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);

const SONGS = resolve(ROOT, 'public/data/songs');
/**
 * load: the engine's load message; play: the message its play() posts; startsAtLoad: the song renders from load
 * (the worklet subtracts frames already played), so a few blocks run before the seek; noReplay: 'stop' unloads (or, for JamCracker, keeps the position of) the
 * song, so a second play has nothing to start from the top; leadIn: frames the player waits before row 0, which the
 * worklet adds to a seek (the target counts from row 0).
 */
type SeekCase = {
  name: string; dir: string; file: string; js: string; song: string;
  load?: (ab: ArrayBuffer) => object; play?: string; startsAtLoad?: boolean; noReplay?: boolean; leadIn?: number;
};
const CASES: SeekCase[] = [
  { name: 'DeltaMusic2', dir: 'deltamusic2', file: 'DeltaMusic2', js: 'DeltaMusic2', song: 'anthrox_intro.dm2' },
  { name: 'SoundFx', dir: 'soundfx', file: 'SoundFx', js: 'SoundFx', song: 'operation_stealth.sfx' },
  { name: 'Voices8', dir: 'voices8', file: 'Voices8', js: 'Voices8', song: 'Demo-SongI' },
  { name: 'Monotone', dir: 'monotone', file: 'Monotone', js: 'Monotone', song: resolve(ROOT, 'src/lib/import/__tests__/fixtures/monotone/SWINGIN1.MON') },
  { name: 'ProTracker4', dir: 'protracker4', file: 'ProTracker4', js: 'ProTracker4', song: `${ROOT}/public/data/songs/mod/libpt4-pt4x_40.mod`, startsAtLoad: true, leadIn: 4799 }, // 5 ticks at 125 BPM on the Amiga clock (709379 Hz / 14187): 4799.8 frames, so row 0 starts on frame 4799
  { name: 'JamCracker', dir: 'jamcracker', file: 'JamCracker', js: 'JamCracker', song: `${SONGS}/jamcracker/analogue_vibes.jam`, load: (buffer) => ({ type: 'loadTune', buffer }), noReplay: true },
  { name: 'SidMon2', dir: 'sidmon2', file: 'Sd2', js: 'Sd2', song: `${SONGS}/sidmon-2/bruno_time.sid2`, startsAtLoad: true, noReplay: true },
  { name: 'SidMon1Replayer', dir: 'sidmon1', file: 'SidMon1Replayer', js: 'SidMon1Replayer', song: `${SONGS}/sidmon-1/anarchy.sid1`, play: 'resume', startsAtLoad: true, noReplay: true },
  { name: 'MusicLine', dir: 'musicline', file: 'MusicLine', js: 'MusicLine', song: `${SONGS}/musicline-editor/drax.ml`, load: (buffer) => ({ type: 'load', buffer }), noReplay: true },
];

describe('seekFrames then play on a real worklet', () => {
  for (const c of CASES) {
    it(`${c.name}: the first block after the seek is the song's block at the target`, async () => {
      const data = new Uint8Array(readFileSync(c.song.startsWith('/') ? c.song : songFile(c.song)));
      const play = { type: c.play ?? 'play' };
      const ref = await makeProc(c.dir, c.file, c.js, data, c.load);
      await ref.handleMessage(play);
      const blocks: Float32Array[] = [];
      for (let i = 0; i < SCAN_BLOCKS; i++) blocks.push(block(ref));
      // The target: an audible block a good way in (a block 0 equal to it would prove nothing).
      const target = blocks.findIndex((b, i) => i >= 200 && b.some((v) => v !== 0) && !equal(b, blocks[0]));
      expect(target).toBeGreaterThan(0);

      const seeked = await makeProc(c.dir, c.file, c.js, data, c.load);
      // A song that plays from load has rendered a few quanta before the start seam's seekFrames arrives.
      if (c.startsAtLoad) for (let i = 0; i < 3; i++) block(seeked);
      await seeked.handleMessage({ type: 'seekFrames', frame: target * BLOCK - (c.leadIn ?? 0) });
      await seeked.handleMessage(play);
      const first = block(seeked);

      expect(equal(first, blocks[target])).toBe(true);
      expect(equal(first, blocks[0])).toBe(false);
      if (c.noReplay) return;

      // The target is consumed: a second play starts from the top again.
      await seeked.handleMessage({ type: 'stop' });
      await seeked.handleMessage(play);
      expect(equal(block(seeked), blocks[0])).toBe(true);
    }, 60000);
  }
});

/**
 * Real TFMX (TFMXModule descriptor, TFMX.worklet modulePlay): the start frame is the parser's timing-table frame of
 * the grid row (tfmxStartFrame), and the decoder must have just entered that position once the seek has run. Sentinels: the
 * seeked first block equals the unseeked render's block at the frame, and the decoder's reported step / pattern
 * offset map (tfmxGridPositionAt, the play-follow path) to the requested grid pattern and row.
 */
describe('TFMX module seek lands on the grid row', () => {
  it('turrican_bonus: Play from song position 3 starts at position 3 on the decoder', async () => {
    const { parseTFMXFile } = await import('@lib/import/formats/TFMXParser');
    const { tfmxStartFrame } = await import('@/engine/replayer/wasmEngineRegistry');
    const { tfmxGridPositionAt } = await import('@/engine/tfmx/tfmxPlayPosition');
    const mdat = new Uint8Array(readFileSync(songFile('mdat.turrican_bonus')));
    const smpl = new Uint8Array(readFileSync(songFile('smpl.turrican_bonus')));
    const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
    const song = parseTFMXFile(ab(mdat) as ArrayBuffer, 'mdat.turrican_bonus');
    const POS = 3, ROW = 0;
    const frame = tfmxStartFrame(song, POS, ROW, 48000)!;
    expect(frame).toBeGreaterThan(0);

    const make = async () => {
      const p = await makeProcRaw('tfmx', 'TFMX', 'TFMX');
      await p.handleMessage({ type: 'loadModule', mdatBuffer: ab(mdat), smplBuffer: ab(smpl), subsong: 0 });
      return p;
    };
    const render = (p: Proc, n: number) => {
      const L = new Float32Array(n), R = new Float32Array(n);
      p.process([[]], [[L, R]]);
      return Float32Array.from([...L, ...R]);
    };

    const native = song.tfmxNative!;
    // Unseeked reference: render up to the frame, keep the block there and the song's first block.
    const ref = await make();
    await ref.handleMessage({ type: 'modulePlay' });
    let first: Float32Array | null = null;
    for (let left = frame; left > 0; left -= BLOCK) {
      const b = render(ref, Math.min(BLOCK, left));
      first ??= b;
    }
    const atFrame = render(ref, BLOCK);

    // Where the decoder is after the discard: the grid position the play-follow path shows.
    const positionAfterSeek = async (to: number) => {
      const p = await make();
      await p.handleMessage({ type: 'seekFrames', frame: to });
      await p.handleMessage({ type: 'modulePlay' });
      const { wasm, ctx } = p as unknown as { wasm: { _malloc(n: number): number; _tfmx_module_position(c: number, p: number): number; HEAPU8: Uint8Array }; ctx: number };
      const ptr = wasm._malloc(12);
      expect(wasm._tfmx_module_position(ctx, ptr)).toBeTruthy();
      const [step, patternOffset, wait] = new Int32Array(wasm.HEAPU8.buffer, ptr, 3);
      return { p, at: tfmxGridPositionAt(song.uadePatternLayout!, native,
        (q: number) => song.patterns[q]?.length ?? 0, step, patternOffset, wait) };
    };
    // The frame is the step's start: one jiffy earlier the decoder is still on the previous position, at the
    // frame it is on the position's first tick (a row is a tick, so play-follow shows row 0).
    const before = await positionAfterSeek(frame - 48000 / 50);
    expect(before.at?.pattern).toBe(song.songPositions[POS - 1]);
    const { p: seeked, at } = await positionAfterSeek(frame);
    expect(at).toEqual({ pattern: song.songPositions[POS], row: ROW });

    const b = render(seeked, BLOCK);
    expect(equal(b, atFrame)).toBe(true);
    expect(equal(b, first!)).toBe(false);
  }, 60000);
});

/**
 * Sonix starts its song at loadModule (SonixEngine.play only sends 'play'), so the worklet has already rendered a few
 * quanta by the time the start seam's seekFrames arrives. Sentinel: after 3 blocks played, seekFrames(target) + play
 * makes the next block the song's block at the target, not 3 blocks past it.
 */
describe('Sonix seek counts the frames played since load', () => {
  it('Carmen Sandiego ingame 17: the first block after the seek is the block at the target', async () => {
    const dir = resolve(ROOT, 'public/data/songs/sonix/tiny/Where in Europe is Carmen Sandiego');
    const ab = (p: string) => { const u = readFileSync(p); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); };
    const { readdirSync } = await import('fs');
    loadSharedWorkletScripts();
    const make = async () => {
      // The shared harness hides process.versions: Sonix's Emscripten glue would otherwise take the Node path (require)
      const { proc, send, posted } = await startWorklet('sonix', 'Sonix');
      const sidecarFiles = readdirSync(`${dir}/Instruments`).map((f) => ({ path: `sonix/Instruments/${f}`, data: ab(`${dir}/Instruments/${f}`) }));
      await send({ type: 'loadModule', moduleData: ab(`${dir}/tiny.ingame 17`), sidecarFiles, songPath: 'sonix/song' });
      expect(posted.filter((m) => m.type === 'error')).toEqual([]);
      return proc as unknown as Proc;
    };
    const ref = await make();
    const blocks: Float32Array[] = [];
    for (let i = 0; i < SCAN_BLOCKS; i++) blocks.push(block(ref));
    const target = blocks.findIndex((b, i) => i >= 200 && b.some((v) => v !== 0) && !equal(b, blocks[0]));
    expect(target).toBeGreaterThan(0);

    const seeked = await make();
    for (let i = 0; i < 3; i++) block(seeked);
    await seeked.handleMessage({ type: 'seekFrames', frame: target * BLOCK });
    await seeked.handleMessage({ type: 'play' });
    expect(equal(block(seeked), blocks[target])).toBe(true);
  }, 60000);
});
