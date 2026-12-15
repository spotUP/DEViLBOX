// SID3 gives every voice its own filter (plan 2026-12-15-sid3-engine-for-sid303 Phase 4): the SID 303 cutoff knob of
// one voice moves that voice's filter only. Measured per voice with the mute mask, as sid3EngineSave.test.ts does
// (GoatTracker WASM, headless). Under SID the voice argument is ignored and the knob moves the chip's one filter.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

/** first-difference rms dBFS of the voices left unmuted (`mask` mutes), after the knobs `turns` = [voice, centi-octaves, resonance knob].
 *  A fresh module per measurement: a song reload keeps chip state, so back-to-back runs differ by ~0.2 dB. */
async function level(engineId: number, mask: number, turns: [number, number, number?][]): Promise<number> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  const m = await f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  const buf = m._malloc(65536);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const offset = c('gt_set_live_filter_offset', 'number', ['number', 'number', 'number', 'number', 'number']);
  const mute = c('gt_set_mute_mask', null, ['number']);
  const song = new Uint8Array(readFileSync(SONG));
  m.HEAPU8.set(song, buf); c('gt_load_sng', 'number', ['number', 'number'])(buf, song.length);
  c('gt_set_engine', null, ['number'])(engineId); mute(mask);
  for (const [voice, cut, res = 0] of turns) offset(0, cut, res, 0, voice);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  let sum = 0, prev = 0;
  for (let i = 0; i < 150; i++) { render(L, R, TICK); for (const v of new Float32Array(m.HEAPU8.buffer, L, TICK)) { sum += (v - prev) ** 2; prev = v; } }
  return 10 * Math.log10(sum / (150 * TICK) + 1e-18);
}

describe('SID3 per-voice filter', () => {
  it('the cutoff knob of one voice moves that voice only', { timeout: 30000 }, async () => {
    // The acid song routes voice 1 (index 0) through the filter; voices 2 and 3 muted measure voice 1 alone.
    const V1 = 0b110;
    const center = await level(1, V1, []);
    const own = await level(1, V1, [[0, 300]]);
    const other = await level(1, V1, [[1, 300], [2, -300]]);
    const both = await level(1, V1, [[0, 300], [1, -300]]);
    const sid = await level(0, V1, []), sidOther = await level(0, V1, [[1, 300]]);
    console.log(`SID3 voice 1 slope dBFS: center ${center.toFixed(2)}, own +3 oct ${own.toFixed(2)}, voices 2/3 turned ${other.toFixed(2)}, own +3 and voice 2 -3 ${both.toFixed(2)}; SID center ${sid.toFixed(2)}, SID voice 2 knob ${sidOther.toFixed(2)}`);
    expect(own - center).toBeGreaterThan(6);
    expect(other).toBeCloseTo(center, 6); // another voice's knob leaves voice 1 bit-identical
    expect(both).toBeCloseTo(own, 6);
    expect(sidOther - sid).toBeGreaterThan(6); // SID has one filter per chip: the voice argument is ignored
  });

  it('DevilSID (engine 2) maps the resonance knob top zone to extended resonance, then input drive', { timeout: 30000 }, async () => {
    // Knob 16 + 255 = full SID3 resonance; the zone above it drives the type 1 filter (RES_EXT, then DRIVE_IN).
    const V1 = 0b110;
    const top = await level(2, V1, [[0, 0, 16 + 255]]);
    const resExt = await level(2, V1, [[0, 0, 16 + 383]]);
    const drive = await level(2, V1, [[0, 0, 16 + 510]]);
    console.log(`DevilSID voice 1 slope dBFS: res 255 ${top.toFixed(2)}, RES_EXT zone ${resExt.toFixed(2)}, DRIVE_IN zone ${drive.toFixed(2)}`);
    for (const v of [top, resExt, drive]) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThan(-90); }
    expect(Math.abs(resExt - top)).toBeGreaterThan(0.1);
    expect(Math.abs(drive - resExt)).toBeGreaterThan(0.1);
  });
});
