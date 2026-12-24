/**
 * Owner report 2026-12-16: "jam doesnt work for sids audio gets cut when i play".
 * In mono jam mode the key plays on the cursor channel. While the song played, the song's next row on that channel
 * replaced the jam note (jam cut after one row), and the key-up then gated off the song's note (song cut).
 * Fix (gplay.c, CHN.jamHeld): a held jam key owns its channel; the song's rows pass without playing on it, and the
 * song takes the channel back at its first row after key-up, with its own instrument.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONGS = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra');
const SR = 48000;
const BLOCK = 128;

interface GTModule {
  cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number;
  _malloc: (n: number) => number;
  HEAPU8: Uint8Array;
}

async function loadModule(): Promise<GTModule> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const factory = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(
    createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js'),
  ) as (o: object) => Promise<GTModule>;
  return factory({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

interface Window { rms: number; freq: number; cutoffs: number[]; regs: string }

/** Plays (or not) the song with only channel 0 audible; optional jam on channel 0 from window 10 to 20 (100 ms windows). */
async function run(song: string, jam: boolean, play = true): Promise<Window[]> {
  const m = await loadModule();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  const sng = readFileSync(join(SONGS, song));
  const p = m._malloc(sng.length);
  m.HEAPU8.set(sng, p);
  c('gt_load_sng', 'number', ['number', 'number'])(p, sng.length);
  c('gt_set_mute_mask', null, ['number'])(0b110);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const L = m._malloc(BLOCK * 4);
  const R = m._malloc(BLOCK * 4);
  if (play) c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const out: Window[] = [];
  for (let t = 0; t < 40; t++) {
    if (jam && t === 10) c('gt_play_test_note', null, ['number', 'number', 'number'])(0, 0x60 + 36, 1);
    if (jam && t === 20) c('gt_release_note', null, ['number'])(0);
    const blocks = Math.round((0.1 * SR) / BLOCK);
    let sum = 0;
    const cutoffs: number[] = [];
    for (let i = 0; i < blocks; i++) {
      render(L, R, BLOCK);
      for (const v of new Float32Array(m.HEAPU8.buffer, L, BLOCK)) sum += v * v;
      const f = regs(0);
      cutoffs.push((m.HEAPU8[f + 0x15] & 7) | (m.HEAPU8[f + 0x16] << 3));
    }
    const r = regs(0);
    out.push({ rms: Math.sqrt(sum / (blocks * BLOCK)), freq: m.HEAPU8[r] | (m.HEAPU8[r + 1] << 8), cutoffs, regs: m.HEAPU8.slice(r, r + 25).join(' ') });
  }
  return out;
}

/** The filter cutoff steps while the key is held, repeats dropped. */
const sweep = (windows: Window[]): number[] =>
  windows.slice(10, 20).flatMap((w) => w.cutoffs).filter((c, i, all) => i === 0 || c !== all[i - 1]);

describe('GT Ultra jam during playback', () => {
  it('a held jam key keeps its note on a channel the song plays, and the song comes back after key-up', async () => {
    const song = 'test/sid303-acid-test.sng';
    const ref = await run(song, false);
    const jam = await run(song, true);
    const jamAlone = await run(song, true, false);

    // The held jam sounds exactly as with the song stopped: same pitch and level on voice 1 for the whole hold
    // (before the fix the song's next row replaced it). Instrument 1 is a SID 303 note
    // that its own filter envelope closes in about 200 ms, so no fixed level: the song file sets that length.
    for (let t = 10; t < 20; t++) {
      expect(jam[t].freq, `window ${t}`).toBe(jamAlone[t].freq);
      // the jam attack starts from the song note's envelope level and may be louder, never quieter
      if (t < 13) expect(jam[t].rms, `window ${t}`).toBeGreaterThan(jamAlone[t].rms * 0.8);
      else expect(Math.abs(jam[t].rms - jamAlone[t].rms), `window ${t}`).toBeLessThan(0.005);
    }

    expect(jamAlone[10].rms).toBeGreaterThan(0.01);
    // The filter runs the whole envelope of the jam note, step for step, and no song row restarts it.
    const alone = sweep(jamAlone).slice(1); // first step: the filter at rest before the note starts
    expect(alone.length).toBeGreaterThan(3);
    expect(sweep(jam).slice(-alone.length)).toEqual(alone);

    // After key-up the song plays its own notes again: all 25 SID registers and the level match the reference.
    // The oscillator phase differs, so a rest (window 26, level 0.005) is compared with the same 0.005 allowance as above.
    for (let t = 24; t < 40; t++) {
      expect(jam[t].regs, `window ${t}`).toBe(ref[t].regs);
      expect(jam[t].rms, `window ${t}`).toBeGreaterThan(ref[t].rms * 0.8 - 0.005);
    }
  }, 120000);
});
