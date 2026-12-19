/**
 * TFMX: a song that reaches its end starts again, because the engine asks the decoder to loop.
 *
 * Owner report (2026-12-19, mdat.hbtitle): "now the song stopped". The engine sets loop mode on every load
 * (tfmx_synth.cpp, tfmxdec_set_loop_mode(dec, 1)), but TFMXDecoder declared its own `loopMode` member that hid
 * the one the setter writes (Decoder::loopMode), so TFMXDecoder::run() never saw the request: at the last
 * step it reported song end for good and the worklet stopped the module (hbtitle: silent from 249 s on).
 * The sibling HippelDecoder in the same library reads the base member and loops.
 *
 * The real decoder (public/tfmx/TFMX.wasm) renders hbtitle past its end (249.94 s) the way the worklet does,
 * in 128-sample blocks. After the end it must not report song end, must be back in the first steps, must
 * start new notes and must make sound.
 *
 * The wrap is the real player's (docs/formats/Replayers/TFMX/TFMX.s): the first step follows the last one on
 * the same tick. A song whose data stops the player (track command EFFE 0000) has no loop and must still end.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Wasm {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _tfmx_init(rate: number): number;
  _tfmx_load_module(ctx: number, mdat: number, mdatLen: number, smpl: number, smplLen: number, subsong: number): number;
  _tfmx_module_render(ctx: number, l: number, r: number, n: number): number;
  _tfmx_module_song_end(ctx: number): number;
  _tfmx_module_track_positions(ctx: number, out: number): number;
  _tfmx_module_scope_channels(ctx: number): number;
  _tfmx_module_channel_note_starts(ctx: number): number;
}

const root = process.cwd();
const SONGS = join(root, 'public/data/songs/tfmx');

async function play(name: string) {
  const js = readFileSync(join(root, 'public/tfmx/TFMX.js'), 'utf8');
  const factory = new Function(`${js}\nreturn createTFMX;`)() as (o: { wasmBinary: Buffer }) => Promise<Wasm>;
  // The module is built for web and worker only; its environment probe reads process.versions.
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  let w: Wasm;
  try { w = await factory({ wasmBinary: readFileSync(join(root, 'public/tfmx/TFMX.wasm')) }); }
  finally { Object.defineProperty(process, 'versions', versions); }

  const ctx = w._tfmx_init(44100);
  const mdat = readFileSync(join(SONGS, `mdat.${name}`));
  const smpl = readFileSync(join(SONGS, `smpl.${name}`));
  const p = w._malloc(mdat.length); w.HEAPU8.set(mdat, p);
  const sp = w._malloc(smpl.length); w.HEAPU8.set(smpl, sp);
  expect(w._tfmx_load_module(ctx, p, mdat.length, sp, smpl.length, 0)).toBe(0);

  const l = w._malloc(128 * 4), r = w._malloc(128 * 4), pos = w._malloc(17 * 4);
  return {
    noteStarts: (): number => {
      const at = w._tfmx_module_channel_note_starts(ctx);
      return Array.from(new Uint32Array(w.HEAPU8.buffer, at, w._tfmx_module_scope_channels(ctx))).reduce((a, b) => a + b, 0);
    },
    step: (): number => {
      expect(w._tfmx_module_track_positions(ctx, pos)).toBeGreaterThan(0);
      return new Int32Array(w.HEAPU8.buffer, pos, 1)[0];
    },
    /** Renders in the worklet's blocks; `ended` counts the blocks after which the decoder reports song end. */
    render: (seconds: number): { peak: number; ended: number; blocks: number } => {
      let peak = 0, ended = 0, blocks = 0;
      for (let s = 0; s < seconds * 44100; s += 128) {
        w._tfmx_module_render(ctx, l, r, 128);
        blocks++;
        if (w._tfmx_module_song_end(ctx)) ended++;
        const a = new Float32Array(w.HEAPU8.buffer, l, 128);
        for (let i = 0; i < 128; i++) peak = Math.max(peak, Math.abs(a[i]));
      }
      return { peak, ended, blocks };
    },
  };
}

describe('TFMX song end', () => {
  it('hbtitle starts again after its last step instead of stopping', async () => {
    const song = await play('hbtitle');
    song.render(249); // the song is 249.94 s long; the last step is 91
    expect(song.step(), 'step just before the end').toBe(91);
    const startsAtEnd = song.noteStarts();
    // The first step follows on the tick the last one ends: 0.94 s to the end, then step 0 (4.16 s long).
    const wrap = song.render(2);
    expect(song.step(), 'step 1.06 s after the wrap').toBe(0);
    const after = song.render(10);

    expect(wrap.ended + after.ended, 'blocks that report song end after the song wrapped').toBe(0);
    expect(song.step(), 'step 11 s after the wrap').toBeLessThan(20);
    expect(song.noteStarts(), 'notes started after the wrap').toBeGreaterThan(startsAtEnd);
    expect(after.peak, 'sound after the wrap').toBeGreaterThan(0.01);
  }, 120_000);

  // Songs whose last step is the track command Stop (EFFE 0000); not in a bare checkout.
  const stopping = ['rocknroll-intro', 'gemz-credits'].filter((n) => existsSync(join(SONGS, `mdat.${n}`)) && existsSync(join(SONGS, `smpl.${n}`)));
  it.skipIf(stopping.length === 0).each(stopping)('%s is stopped by its own data and stays ended', async (name) => {
    const song = await play(name);
    const first = song.render(600);
    expect(first.ended, 'the song reaches its stop within 10 minutes').toBeGreaterThan(0);
    const starts = song.noteStarts();
    const after = song.render(20);
    expect(after.ended, 'every block after the stop reports song end').toBe(after.blocks);
    expect(song.noteStarts(), 'no note starts after the stop').toBe(starts);
  }, 240_000);
});
