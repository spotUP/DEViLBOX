// A key pressed right after a song loads (New Song template) must sound: the
// first jam note may not depend on the player having run once (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, BLOCK = 128;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

async function freshTemplate() {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  const sng = readFileSync(join(__dirname, '../../../../public/templates/goattracker.sng'));
  const p = m._malloc(sng.length);
  m.HEAPU8.set(sng, p);
  expect(c('gt_load_sng', 'number', ['number', 'number'])(p, sng.length)).toBeTruthy();
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(BLOCK * 4), R = m._malloc(BLOCK * 4);
  /** rms of the left output over `blocks` worklet blocks */
  const rms = (blocks: number) => {
    let sum = 0;
    for (let i = 0; i < blocks; i++) { render(L, R, BLOCK); for (const v of new Float32Array(m.HEAPU8.buffer, L, BLOCK)) sum += v * v; }
    return Math.sqrt(sum / (blocks * BLOCK));
  };
  return { c, rms };
}

describe('GoatTracker jam note right after load', () => {
  it('sounds without play()/stop() first', async () => {
    const { c, rms } = await freshTemplate();
    c('gt_play_test_note', null, ['number', 'number', 'number'])(0, 0x60 + 36, 1);
    expect(rms(375)).toBeGreaterThan(0.01); // ~1 s
  });

  it('sounds after play()/stop() (reference)', async () => {
    const { c, rms } = await freshTemplate();
    c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    rms(10);
    c('gt_stop', null, [])();
    rms(10);
    c('gt_play_test_note', null, ['number', 'number', 'number'])(0, 0x60 + 36, 1);
    expect(rms(375)).toBeGreaterThan(0.01);
  });
});
