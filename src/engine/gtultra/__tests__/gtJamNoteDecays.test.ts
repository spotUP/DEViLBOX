// New Song GoatTracker template: a held jam key fades (instrument decays to sustain 0), and key-up
// is GoatTracker's key-off (gate 0xfe, release tail) rather than a cut (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, BLOCK = 128, TENTH = 37; // ~0.1 s of worklet blocks
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function freshTemplate() {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  const m = await f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  const sng = readFileSync(join(__dirname, '../../../../public/templates/goattracker.sng'));
  const p = m._malloc(sng.length);
  m.HEAPU8.set(sng, p);
  c('gt_load_sng', 'number', ['number', 'number'])(p, sng.length);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(BLOCK * 4), R = m._malloc(BLOCK * 4);
  const rms = (blocks: number) => {
    let sum = 0;
    for (let i = 0; i < blocks; i++) { render(L, R, BLOCK); for (const v of new Float32Array(m.HEAPU8.buffer, L, BLOCK)) sum += v * v; }
    return Math.sqrt(sum / (blocks * BLOCK));
  };
  // The worklet's state when a key arrives after any play/stop
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0); rms(10);
  c('gt_stop', null, [])(); rms(10);
  return { c, rms };
}

const NOTE = 0x60 + 36;

describe('GoatTracker New Song jam note', () => {
  it('fades while the key is held', async () => {
    const { c, rms } = await freshTemplate();
    c('gt_jam_note_on', null, ['number', 'number', 'number'])(0, NOTE, 1);
    const tenths = Array.from({ length: 16 }, () => rms(TENTH));
    const early = Math.max(...tenths.slice(0, 5));
    expect(early, tenths.map((v) => v.toFixed(4)).join(' ')).toBeGreaterThan(0.01);
    expect(tenths[15]).toBeLessThan(early * 0.25); // ~1.5 s in
  });

  it('key-up releases like GoatTracker key-off, not a cut', async () => {
    const tail = async (off: string) => {
      const { c, rms } = await freshTemplate();
      c('gt_jam_note_on', null, ['number', 'number', 'number'])(0, NOTE, 1);
      rms(TENTH);
      c(off, null, ['number'])(0);
      rms(TENTH);
      return rms(TENTH); // 0.1..0.2 s after key-up
    };
    const keyOff = await tail('gt_release_note');
    expect(keyOff).toBeGreaterThan(0.001);
    expect(await tail('gt_jam_note_off')).toBeGreaterThan(keyOff * 0.8);
  });
});
