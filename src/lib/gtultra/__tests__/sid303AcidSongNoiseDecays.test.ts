// SID 303 acid test song: the noise drums (Soft hat AD $D1 SR $1F, release F) must start every hit from a silent
// envelope. With the pre-62cdace857 gatetimer $41 (no hard restart) the Soft hat inherited the Snare's ~70 % level
// and its release F held white noise near half scale for tens of seconds ("whitenoise that never goes silent").
// Fix the committed file: SID303_ACID_WRITE=1 npx vitest run sid303AcidSongNoiseDecays (sets the kit instruments
// to SID_DRUM_GATETIMER and saves with the engine's own gt_save_sng; the load/save round trip is byte-identical).
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSidDrumKit, SID_DRUM_GATETIMER } from '../sid303';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

const KIT_NAMES = new Set(compileSidDrumKit().map((v) => v.name));

describe('SID 303 acid test song', () => {
  it('noise drums start every hit from silence and never hold noise between hits', async () => {
    const m = await load();
    const c = m.cwrap.bind(m);
    c('gt_init', null, ['number', 'number'])(SR, 1);
    const song = readFileSync(SONG);
    const p = m._malloc(song.length);
    m.HEAPU8.set(song, p);
    expect(c('gt_load_sng', 'number', ['number', 'number'])(p, song.length)).toBe(1);
    const ip = c('gt_get_instrument_ptr', 'number', ['number']);
    // Instrument record as the engine exposes it: gatetimer at +7, name at +10.
    const kit = Array.from({ length: 63 }, (_, i) => i + 1).filter((i) => KIT_NAMES.has(String.fromCharCode(...m.HEAPU8.subarray(ip(i) + 10, ip(i) + 26)).replace(/\0.*$/, '')));
    expect(kit.length).toBeGreaterThan(0);
    if (process.env.SID303_ACID_WRITE === '1') {
      kit.forEach((i) => c('gt_set_instrument_gatetimer', null, ['number', 'number'])(i, SID_DRUM_GATETIMER));
      const out = m._malloc(65536);
      writeFileSync(SONG, m.HEAPU8.slice(out, out + c('gt_save_sng', 'number', ['number', 'number'])(out, 65536)));
    }
    expect(kit.map((i) => m.HEAPU8[ip(i) + 7])).toEqual(kit.map(() => SID_DRUM_GATETIMER));

    const regs = c('gt_get_sid_registers', 'number', ['number']);
    const render = c('gt_render_audio', null, ['number', 'number', 'number']);
    const tap = c('gt_get_voice_tap', 'number', ['number']);
    const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
    c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    const frames = Array.from({ length: 600 }, () => {
      render(L, R, TICK);
      const rp = regs(0), d = new DataView(m.HEAPU8.buffer);
      return [0, 1, 2].map((v) => {
        const q = tap(v);
        let x = 0;
        for (let i = 0; i < TICK; i++) x = Math.max(x, Math.abs(d.getInt16(q + 2 * i, true)));
        return { ctl: m.HEAPU8[rp + v * 7 + 4], peak: x };
      });
    });
    c('gt_stop', null, [])();
    // Every gate-on of a noise voice follows a silent frame (hard restart), so no hit inherits the previous level.
    const noiseOnsets: Array<[number, number]> = [];
    for (let f = 2; f < frames.length; f++) for (let v = 0; v < 3; v++) {
      const on = frames[f][v].ctl & 1 && !(frames[f - 1][v].ctl & 1) && frames[f][v].ctl & 0x80;
      if (on) noiseOnsets.push([f, Math.min(frames[f - 2][v].peak, frames[f - 1][v].peak)]);
    }
    expect(noiseOnsets.length).toBeGreaterThan(10);
    expect(noiseOnsets.filter(([, quiet]) => quiet > 500)).toEqual([]);
  }, 30000);
});
