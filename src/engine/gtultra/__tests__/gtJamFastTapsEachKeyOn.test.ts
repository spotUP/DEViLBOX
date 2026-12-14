// Keyboard jam spam: every tap of a key must give one SID gate 0->1 edge, even when the key is released before
// GoatTracker's jam latency (hard restart + gatetimer frames) has keyed the note (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function engine() {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  const m = await f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(1, 0, 9);
  c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(1, 0xa, 9);
  c('gt_set_instrument_firstwave', null, ['number', 'number'])(1, 0x41);
  c('gt_set_instrument_gatetimer', null, ['number', 'number'])(1, 2);
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  let gate = 0, edges = 0;
  const frame = () => { render(L, R, TICK); const g = m.HEAPU8[regs(0) + 4] & 1; if (g && !gate) edges++; gate = g; };
  return {
    frame,
    press: c('gt_play_test_note', null, ['number', 'number', 'number']),
    release: c('gt_release_note', null, ['number']),
    edges: () => edges,
  };
}

describe('GoatTracker keyboard jam', () => {
  // hold = frames the key is down, gap = frames up before the next tap (one frame = 20 ms). Taps closer than the jam
  // latency (gatetimer + 1 frames, here 3 = 60 ms) restart the pending note, as in GoatTracker, so the fastest is 3 frames.
  it.each([[1, 2], [2, 1], [2, 2], [1, 3], [3, 1], [4, 4], [10, 10]])('taps held %i frames, %i frames apart, each key on once', async (hold, gap) => {
    const e = await engine();
    for (let i = 0; i < 5; i++) e.frame();
    const TAPS = 8;
    for (let t = 0; t < TAPS; t++) {
      e.press(0, 0x60 + 36, 1);
      for (let i = 0; i < hold; i++) e.frame();
      e.release(0);
      for (let i = 0; i < gap; i++) e.frame();
    }
    for (let i = 0; i < 20; i++) e.frame();
    expect(e.edges()).toBe(TAPS);
  });
});
