// Builds public/data/songs/goat-tracker-ultra/test/sid808-kit-test.sng with the GoatTracker WASM (same headless
// path as sid303Lman.test.ts, saved by the engine's own gt_save_sng) from compileSidDrumKit(), and checks that every
// drum's instrument slot is played in the patterns. Regenerate: SID808_WRITE=1 npx vitest run sid808KitSong.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSidDrumKit, SID_DRUM_GATETIMER, type Sid303Rows } from '../sid303';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid808-kit-test.sng');
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: unknown[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

// Kit instrument numbers (kit starts at slot 1, compileSidDrumKit order).
const KICK = 1, HAT = 2, TICK = 3, SOFT = 4, SNARE_TONE = 5, SNARE_NOISE = 6, CLAP = 7, BELL_LOW = 8, BELL_HIGH = 9, TOM_LOW = 10, TOM_MID = 11, TOM_HIGH = 12;
type Bar = [Record<number, number>, Record<number, number>, Record<number, number>]; // channel 1..3: row -> instrument
const ev = (rows: number[], inst: number) => Object.fromEntries(rows.map((r) => [r, inst]));
const BARS: Bar[] = [
  [ev([0, 4, 8, 12], KICK), { ...ev([2, 6, 10, 14], HAT), ...ev([15], SOFT) }, ev([1, 3, 5, 7, 9, 11, 13], TICK)], // kick + hats
  [ev([0, 8], KICK), ev([4, 12], SNARE_TONE), ev([4, 12], SNARE_NOISE)], // snare on 2 and 4 (two channels, same row)
  [ev([4, 12], CLAP), {}, {}], // clap on 2 and 4, channel 1
  [{}, ev([0, 3, 6, 8, 11, 14], BELL_LOW), ev([0, 3, 6, 8, 11, 14], BELL_HIGH)], // cowbell (channels 2+3, same row)
  [ev([0, 4], KICK), {}, {}].map((c, i) => (i === 0 ? { ...c, ...{ 8: TOM_LOW, 10: TOM_MID, 12: TOM_HIGH } } : c)) as Bar, // tom fill
  [{ ...ev([0, 8], KICK), ...ev([4, 12], CLAP), 14: TOM_MID, 15: TOM_HIGH }, { ...ev([2, 10, 14], HAT), ...ev([4, 12], SNARE_TONE), 15: BELL_LOW }, { ...ev([4, 12], SNARE_NOISE), 15: BELL_HIGH }], // all together
];
const ROWS = 16, NOTE = 0x60 + 36;

async function build(): Promise<Uint8Array> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(48000, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  c('gt_set_song_name', null, ['string'])('SID 808 Kit Test');
  c('gt_set_author_name', null, ['string'])('DEViLBOX');
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  const next = [1, 1, 1, 1];
  const put = (t: number, r: Sid303Rows | null) => {
    if (!r) return 0;
    const start = next[t];
    r.left.forEach((l, i) => setT(t, start - 1 + i, l, r.right[i]));
    next[t] += r.left.length;
    return start;
  };
  compileSidDrumKit().forEach((v, i) => {
    const ins = 1 + i;
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, SID_DRUM_GATETIMER);
    const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
    tp(ins, 0, put(0, v.wave)); tp(ins, 1, put(1, v.pulse)); tp(ins, 2, put(2, v.filter));
    c('gt_set_instrument_name', null, ['number', 'string'])(ins, v.name);
  });
  BARS.forEach((bar, b) => bar.forEach((cells, ch) => {
    const pat = 6 + b * 3 + ch; // 0-5 stay empty: the engine saves 6 orderlists when channels 4-6 point at used patterns
    c('gt_set_pattern_length', null, ['number', 'number'])(pat, ROWS);
    for (let r = 0; r <= ROWS; r++) {
      const inst = cells[r];
      c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number'])(pat, r, r === ROWS ? 0xff : inst ? NOTE : 0xbd, inst ?? 0, 0, 0);
    }
    c('gt_insert_order', null, ['number', 'number', 'number', 'number'])(0, ch, b, pat);
  }));
  for (let ch = 0; ch < 3; ch++) c('gt_delete_order', null, ['number', 'number', 'number'])(0, ch, BARS.length); // the new song's own pattern 0 entry
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0); // fills the unset editor settings (3 SID channels, hard restart $0F00) that the save writes
  const out = m._malloc(65536);
  const n = c('gt_save_sng', 'number', ['number', 'number'])(out, 65536);
  expect(n).toBeGreaterThan(100);
  return m.HEAPU8.slice(out, out + n);
}

/** Instruments played by the patterns of a GTS5 file (3 channels): set of instrument numbers per bar. */
function playedPerBar(d: Uint8Array): Array<Set<number>> {
  let p = 100;
  expect(d[p++]).toBe(1); // one subsong
  const orders: number[][] = [];
  for (let ch = 0; ch < 3; ch++) { const len = d[p++]; orders.push(Array.from(d.slice(p, p + len - 1))); p += len + 1; }
  p += 1 + d[p] * 25; // instruments
  for (let t = 0; t < 4; t++) p += 1 + 2 * d[p];
  const nPat = d[p++], pats: number[][] = [];
  for (let i = 0; i < nPat; i++) { const len = d[p++]; pats.push(Array.from({ length: len }, (_, r) => d[p + r * 4 + 1])); p += len * 4; }
  return orders[0].map((_, b) => new Set(orders.flatMap((o) => pats[o[b]])));
}

describe('SID 808 kit test song', () => {
  it('plays every drum of the kit, bar by bar, from the committed file', async () => {
    const bytes = await build();
    if (process.env.SID808_WRITE === '1') writeFileSync(SONG, bytes);
    expect(existsSync(SONG)).toBe(true);
    expect(Buffer.from(readFileSync(SONG)).equals(Buffer.from(bytes))).toBe(true);
    const bars = playedPerBar(bytes).map((s) => { s.delete(0); return [...s].sort((a, b) => a - b); });
    expect(bars).toEqual([
      [KICK, HAT, TICK, SOFT], [KICK, SNARE_TONE, SNARE_NOISE], [CLAP], [BELL_LOW, BELL_HIGH],
      [KICK, TOM_LOW, TOM_MID, TOM_HIGH], [KICK, HAT, SNARE_TONE, SNARE_NOISE, CLAP, BELL_LOW, BELL_HIGH, TOM_MID, TOM_HIGH],
    ]);
    expect(new Set(bars.flat()).size).toBe(compileSidDrumKit().length);
  });
});
