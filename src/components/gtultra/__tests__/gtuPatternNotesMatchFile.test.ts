/**
 * The GT Ultra pattern editor draws the raw GoatTracker pattern bytes the
 * worklet copies out of wasm memory. GoatTracker keeps notes there as
 * FIRSTNOTE (0x60) = C-0 .. LASTNOTE (0xBC), REST 0xBD, KEYOFF 0xBE, KEYON 0xBF
 * (gtultra-wasm/src/gcommon.h). The editor once read them as 1 = C-0, so every
 * note drew 95 semitones off (0x60 showed as B-7) - owner report 2026-12-13.
 *
 * The expected names come straight from the .sng bytes, decoded the way
 * GoatTracker's loadsong (gsong.c, GTS5 branch) reads them, not from the editor.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { GTU_COLUMNS, gtUltraToFormatChannels } from '../gtuAdapter';

const SONG = join(process.cwd(), 'public/data/songs/goat-tracker-ultra/$3jammar-akhbar.sng');
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

/** Pattern 0 rows as stored in a GTS5 file (4 bytes a row), per gsong.c loadsong. */
function filePattern0(b: Uint8Array): Uint8Array {
  let p = 4 + 32 * 3; // ident + song/author/copyright names
  const songs = b[p];
  // determinechannels: 6 channels when every 6-channel order list ends in 0xFF + restart
  let chans = 6;
  for (let q = p + 1, d = 0; d < songs && chans === 6; d++) {
    for (let c = 0; c < 6; c++) {
      const size = b[q] + 1;
      if (b[q + size - 1] !== 0xff || b[q + size] >= size) { chans = 3; break; }
      q += 1 + size;
    }
  }
  p++;
  for (let d = 0; d < songs; d++) for (let c = 0; c < chans; c++) p += 1 + b[p] + 1;
  p += 1 + b[p] * (9 + 16); // instruments
  for (let t = 0; t < 4; t++) p += 1 + b[p] * 2; // wave/pulse/filter/speed tables
  const patterns = b[p++];
  expect(patterns).toBeGreaterThan(0);
  const rows = b[p++];
  return b.subarray(p, p + rows * 4);
}

function gtName(note: number): string {
  if (note === 0xbd) return '...';
  if (note === 0xbe) return '===';
  if (note === 0xbf) return '+++';
  const n = note - 0x60;
  return `${NAMES[n % 12]}${Math.floor(n / 12)}`;
}

interface GTModule {
  cwrap: (name: string, ret: string | null, args: string[]) => (...a: number[]) => number;
  _malloc: (n: number) => number;
  HEAPU8: Uint8Array;
}

describe('GT Ultra pattern editor notes', () => {
  it('draws pattern 0 of a real .sng with the note names GoatTracker stores', async () => {
    const sng = new Uint8Array(readFileSync(SONG));
    const fileRows = filePattern0(sng);

    // Same path the worklet takes: gt_load_sng, then copy pattern bytes out of the heap.
    const dir = join(process.cwd(), 'public/gtultra');
    const js = readFileSync(join(dir, 'GTUltra.js'), 'utf8');
    const factory = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(
      createRequire(import.meta.url), dir, join(dir, 'GTUltra.js'),
    ) as (m: object) => Promise<GTModule>;
    const m = await factory({
      wasmBinary: readFileSync(join(dir, 'GTUltra.wasm')),
      locateFile: () => '/nonexistent/GTUltra.wasm', print: () => {}, printErr: () => {},
    });
    const c = (n: string, r: string | null, a: string[]) => m.cwrap(n, r, a);
    c('gt_init', null, ['number', 'number'])(44100, 0);
    const ptr = m._malloc(sng.length);
    m.HEAPU8.set(sng, ptr);
    expect(c('gt_load_sng', 'number', ['number', 'number'])(ptr, sng.length)).toBeTruthy();
    const len = c('gt_get_pattern_length', 'number', ['number'])(0);
    const patPtr = c('gt_get_pattern_ptr', 'number', ['number'])(0);
    const data = m.HEAPU8.slice(patPtr, patPtr + len * 4);

    const [ch] = gtUltraToFormatChannels(1, { 0: new Uint8Array([0, 0xff, 0]) }, new Map([[0, { length: len, data }]]), 0);
    const noteCol = GTU_COLUMNS[0];
    const drawn = ch.rows.slice(0, 16).map((r) => noteCol.formatter(r.note as number));
    const expected = Array.from({ length: 16 }, (_, i) => gtName(fileRows[i * 4]));
    expect(expected.some((n) => /\d$/.test(n))).toBe(true); // the window holds real notes
    expect(drawn).toEqual(expected);

    // Typing C-3 in the editor writes the byte GoatTracker reads as C-3.
    expect(noteCol.noteBase! + 36).toBe(0x60 + 36);
  });
});
