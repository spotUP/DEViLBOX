// Builds public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng with the GoatTracker WASM (same headless
// path as sid808KitSong.test.ts, saved by the engine's own gt_save_sng) from compileSid303(DEFAULT_SID303) and
// compileSidDrumKit(). Regenerate: SID303_SONG_WRITE=1 npx vitest run sid303AcidSong.
//
// The 303 line follows what LMan's GoatTracker source does
// (public/data/songs/goat-tracker-ultra/LMan/$3LMan-SID-Chip-Club-Menu.sng, patterns 00, 05 and 08, channel 1;
// tables in thoughts/shared/research/2026-12-14-sid303-lman-deep.md):
// - every row is a new note with its instrument, so the filter envelope and the test-bit start fire each 16th;
//   no key-off rows and no ties
// - octave jumps between three octaves of the root (his G-1 / G-2 / G-3 / G-4)
// - 2 to 4 accents per 16 rows, often on the last 16th before the kick (his instrument 08 "Acid Accent")
// - slides are tone portamento on the target note (his `F-3 08 000 | G-2 02 302`)
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, compileSidDrumKit, DEFAULT_SID303, SID303_GATETIMER, SID_DRUM_GATETIMER, sid303Names, sid303Step, type Sid303Config, type Sid303Rows } from '../sid303';
import { flatCfg, flatSongPath, pushLiveEnvelope, sid303SetNames, tracePositions, type M } from './sid303DemoSongBuilder';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

// 303 set in instruments 1-4, drum kit from 5 (compileSidDrumKit order).
const FIRST_303 = 1, KIT = 5, KICK = KIT, HAT = KIT + 1, TICK = KIT + 2, SOFT = KIT + 3, CLAP = KIT + 6;
const A1 = 21, G2 = 31, A2 = 33, C3 = 36, E3 = 40, G3 = 43, A3 = 45;
type Step = [note: number, accent: 0 | 1, slide: 0 | 1]; // slide = glide in from the previous note
// Kick rows (r % 4 === 0) carry no sub note and no slide target: LMan's acid line "fills the rest" around the kick.
// An A-1 (55 Hz) from silence on the beat, or a slid note sitting on the closed filter tail, sounds like a second kick.
const HALF: Step[] = [[A2, 0, 0], [A1, 0, 0], [A1, 0, 0], [A2, 1, 0], [A3, 0, 0], [A2, 0, 1], [G2, 0, 0], [A2, 1, 0], [A3, 0, 0], [A1, 0, 0], [A2, 0, 0], [G3, 1, 0], [A2, 0, 0], [A3, 0, 1]];
const LINE: Step[] = [...HALF, [C3, 0, 0], [A3, 1, 0], ...HALF, [E3, 0, 0], [G3, 1, 0]];
const LINES: Step[][] = [LINE, LINE.map(([n, a, s]) => [n - 4, a, s])]; // second pattern: the same line on F
const ROWS = LINE.length;
const drums = (ch: number, r: number) => (ch === 1 ? (r % 4 === 0 ? KICK : 0) : r % 8 === 4 ? CLAP : r % 4 === 2 ? HAT : r === ROWS - 1 ? SOFT : r % 2 ? TICK : 0);

async function build(cfg: Sid303Config = DEFAULT_SID303, title = 'SID 303 Acid Test'): Promise<{ m: M; c: M['cwrap']; bytes: Uint8Array }> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(48000, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  c('gt_set_song_name', null, ['string'])(title);
  c('gt_set_author_name', null, ['string'])('DEViLBOX');
  c('gt_set_copyright', null, ['string'])('8580'); // chip tag: the loader plays this song on the 8580
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  const next = [1, 1, 1, 1];
  const put = (t: number, r: Sid303Rows | null) => {
    if (!r) return 0;
    const start = next[t];
    r.left.forEach((l, i) => setT(t, start - 1 + i, l, r.right[i]));
    next[t] += r.left.length;
    return start;
  };
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  const setIns = (ins: number, v: { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows | null }, pulse: Sid303Rows | null, name: string, gatetimer: number) => {
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, gatetimer);
    tp(ins, 0, put(0, v.wave)); tp(ins, 1, put(1, pulse)); tp(ins, 2, put(2, v.filter));
    c('gt_set_instrument_name', null, ['number', 'string'])(ins, name);
  };
  const patch = compileSid303(cfg, 1, 1); // 8580, filter on voice 1
  const speedPtr = put(3, { left: [patch.slideSpeed >> 8], right: [patch.slideSpeed & 0xff] });
  const names = sid303Names(cfg, 0);
  patch.voices.forEach((v, i) => { setIns(FIRST_303 + i, v, patch.pulse, names[i], SID303_GATETIMER); tp(FIRST_303 + i, 3, speedPtr); });
  // The SID has one filter and GoatTracker runs one filter program: a kit voice with its own filter rows (kick,
  // clap) would take the sweep away from the 303 on every hit. The kit plays unfiltered in this song.
  compileSidDrumKit().forEach((v, i) => setIns(KIT + i, { ...v, filter: null }, v.pulse, v.name, SID_DRUM_GATETIMER));
  const cell = c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number']);
  // Patterns 0-5 stay empty: the engine saves 6 orderlists when channels 4-6 point at used patterns.
  LINES.forEach((line, b) => {
    for (let ch = 0; ch < 3; ch++) {
      const pat = 6 + (ch === 0 ? b : 1 + ch);
      c('gt_set_pattern_length', null, ['number', 'number'])(pat, ROWS);
      for (let r = 0; r < ROWS; r++) {
        if (ch === 0) {
          const [note, accent, slide] = line[r];
          const s = sid303Step(FIRST_303, speedPtr, { accent: !!accent, slide: !!slide, nextSlides: !!line[r + 1]?.[2] });
          cell(pat, r, 0x60 + note, s.instrument, s.command, s.data);
        } else {
          const inst = drums(ch, r);
          cell(pat, r, inst ? 0x60 + 36 : 0xbd, inst, 0, 0);
        }
      }
      cell(pat, ROWS, 0xff, 0, 0, 0);
      c('gt_insert_order', null, ['number', 'number', 'number', 'number'])(0, ch, b, pat);
    }
  });
  for (let ch = 0; ch < 3; ch++) c('gt_delete_order', null, ['number', 'number', 'number'])(0, ch, LINES.length); // the new song's own pattern 0 entry
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0); // fills the unset editor settings that the save writes
  const out = m._malloc(65536);
  const n = c('gt_save_sng', 'number', ['number', 'number'])(out, 65536);
  expect(n).toBeGreaterThan(100);
  const bytes = m.HEAPU8.slice(out, out + n);
  pushLiveEnvelope(c, FIRST_303, cfg); // after the save, as the app does on load; no-op for a baked set
  return { m, c, bytes };
}

describe('SID 303 acid test song', () => {
  it('committed file is the generated song: LMan-style line on the default SID 303 plus the drum kit', async () => {
    const { bytes } = await build();
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(SONG, bytes);
    expect(existsSync(SONG)).toBe(true);
    expect(Buffer.from(readFileSync(SONG)).equals(Buffer.from(bytes))).toBe(true);
    for (const line of LINES) {
      const accents = line.filter(([, a]) => a).length, slides = line.filter(([, , s]) => s).length;
      expect(accents / (ROWS / 16)).toBeGreaterThanOrEqual(2); // LMan: 2 to 4 accents per 16 rows
      expect(accents / (ROWS / 16)).toBeLessThanOrEqual(4);
      expect(slides).toBeGreaterThan(0);
      expect(line.some(([, a], r) => a && r % 4 === 3)).toBe(true); // accent on the 16th before a kick
      // nothing kick-like under the kick: no note below 70 Hz (A-1 55 Hz, F-1 44 Hz) and no slide on a kick row
      line.forEach(([n, , s], r) => { if (r % 4 === 0) expect([n >= A2 - 4, s]).toEqual([true, 0]); });
    }
  }, 30000);

  // Owner: "Add flat copies": the same line on a flat set (303F), so Env Mod, Decay and Accent act while it plays.
  it('flat copy: committed file is the generated song on a flat set, and the player runs the envelope live', async () => {
    const FLAT = flatSongPath(SONG);
    const cfg = flatCfg(DEFAULT_SID303);
    expect(cfg.flat).toBe(true);
    const { m, c, bytes } = await build(cfg, 'SID 303 Acid Test flat');
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(FLAT, bytes);
    expect(Buffer.from(readFileSync(FLAT)).equals(Buffer.from(bytes))).toBe(true);
    expect(sid303SetNames(m, c).map(n => n.slice(0, 5))).toEqual(['303F ']);
    tracePositions(m, c, LINES.length).forEach((x, pos) => expect([pos, x.gate303 > 0, new Set(x.cutoffs).size > 4]).toEqual([pos, true, true]));
  }, 30000);
});
