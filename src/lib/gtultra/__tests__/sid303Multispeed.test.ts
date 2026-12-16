// SID 303 at 2x player speed (GoatTracker multiplier 2): the compiled programs step at 100 Hz, so the filter
// envelope and slide take twice the frames for the same time, and the exported .sid runs the player twice a
// frame through a CIA timer. Research item 3: thoughts/shared/research/2026-12-16-sid303-c64-improve.md.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, DEFAULT_SID303, scaleGTTempo, sid303Fps, sid303Gatetimer, sid303LiveEnvelope } from '../sid303';
import { sid303SlideFrames } from '../sid303Slides';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

describe('SID 303 multispeed', () => {
  it('compiles finer steps at 2x: twice the envelope frames and filter rows for the same time', () => {
    expect([sid303Fps(1), sid303Fps(2), sid303Fps(4), sid303Fps(0)]).toEqual([50, 100, 200, 25]);
    const flat = { ...DEFAULT_SID303, flat: true };
    const one = sid303LiveEnvelope(flat, 50)!, two = sid303LiveEnvelope(flat, 100)!;
    expect(Math.abs(two.decayFrames - 2 * one.decayFrames)).toBeLessThanOrEqual(1);
    expect(Math.abs(two.accentDecayFrames - 2 * one.accentDecayFrames)).toBeLessThanOrEqual(1);
    expect(sid303SlideFrames(DEFAULT_SID303.slideTime, 100)).toBeGreaterThan(sid303SlideFrames(DEFAULT_SID303.slideTime, 50));
    const rows = (fps: number) => compileSid303({ ...DEFAULT_SID303, flat: false }, 1, 1, fps).voices[0].filter.left.length;
    console.log('SID303-MULTISPEED filter rows 1x/2x', rows(50), rows(100), 'decay frames', one.decayFrames, two.decayFrames);
    expect(rows(100)).toBeGreaterThan(rows(50));
    // The gate-off before the next note keeps its time: frame count in the gatetimer's low 6 bits doubles.
    for (const cfg of [DEFAULT_SID303, { ...DEFAULT_SID303, original: true }]) {
      const g1 = sid303Gatetimer(cfg, 1), g2 = sid303Gatetimer(cfg, 2);
      expect(g2 & 0xc0).toBe(g1 & 0xc0);
      expect(g2 & 0x3f).toBe(2 * (g1 & 0x3f));
    }
  });

  it('rescales tempo commands so rows keep their time', () => {
    expect(scaleGTTempo(6, 1, 2)).toBe(12);
    expect(scaleGTTempo(0x86, 1, 4)).toBe(0x80 | 24); // channel-only bit stays
    expect(scaleGTTempo(12, 2, 1)).toBe(6);
    expect(scaleGTTempo(1, 1, 2)).toBe(1); // funktempo switch has no tick count
    expect(scaleGTTempo(0x7f, 1, 4)).toBe(0x7f);
  });

  it('the engine plays at 100 Hz and the exported .sid sets the CIA timer to half a PAL frame', async () => {
    const m = await load();
    const c = m.cwrap.bind(m);
    c('gt_init', null, ['number', 'number'])(48000, 1);
    const song = new Uint8Array(readFileSync(SONG));
    const p = m._malloc(song.length); m.HEAPU8.set(song, p);
    expect(c('gt_load_sng', 'number', ['number', 'number'])(p, song.length)).toBe(1);
    c('gt_set_multiplier', null, ['number'])(2);
    expect(c('gt_debug_multiplier', 'number', [])()).toBe(2);
    expect(c('gt_debug_framerate', 'number', [])()).toBe(100);
    const out = m._malloc(65536);
    const n = c('gt_export_sid', 'number', ['number', 'number'])(out, 65536);
    expect(n).toBeGreaterThan(0x7c);
    const sid = m.HEAPU8.slice(out, out + n);
    expect(sid[0x15] & 1).toBe(1); // PSID speed bit of subtune 1: CIA timer, not the vertical blank
    const t = Math.floor(0x4cc7 / 2); // greloc's PAL CIA value / multiplier
    const code = [0xa2, t & 0xff, 0x8e, 0x04, 0xdc, 0xa2, t >> 8, 0x8e, 0x05, 0xdc];
    const at = sid.findIndex((_, i) => code.every((b, k) => sid[i + k] === b));
    expect(at).toBeGreaterThan(0x7c);
    // The init address in the header is the CIA setup code in front of the player.
    const loadAddr = sid[0x7c] | (sid[0x7d] << 8), init = (sid[0x0a] << 8) | sid[0x0b];
    expect(init).toBe(loadAddr + at - 0x7e);
  }, 60_000);
});
