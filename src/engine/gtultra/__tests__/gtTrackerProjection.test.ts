/**
 * Grid, Piano Roll and Matrix read the tracker store. A GoatTracker song reaches it as a
 * projection of the GT Ultra WASM song (gtTrackerProjection). Real .sng, real wasm:
 *  - the tracker store cell at order position p / channel ch holds the note GoatTracker stores
 *    in the pattern that channel's order list names at p;
 *  - a grid edit becomes a gt_set_pattern_cell write the WASM pattern then holds.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { projectGTSong, gtCellWrites, gtNoteToTracker, trackerNoteToGt } from '../gtTrackerProjection';
import { resolveOrderPattern } from '@/components/gtultra/gtuAdapter';
import { noteValueName } from '@/lib/tracker/noteValue';

const SONG = join(process.cwd(), 'public/data/songs/goat-tracker-ultra/$3jammar-akhbar.sng');

interface GTModule {
  cwrap: (name: string, ret: string | null, args: string[]) => (...a: number[]) => number;
  _malloc: (n: number) => number;
  HEAPU8: Uint8Array;
}

async function loadWasm(): Promise<{ m: GTModule; c: (n: string, r: string | null, a: string[]) => (...a: number[]) => number }> {
  const dir = join(process.cwd(), 'public/gtultra');
  const js = readFileSync(join(dir, 'GTUltra.js'), 'utf8');
  const factory = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(
    createRequire(import.meta.url), dir, join(dir, 'GTUltra.js'),
  ) as (m: object) => Promise<GTModule>;
  const m = await factory({
    wasmBinary: readFileSync(join(dir, 'GTUltra.wasm')),
    locateFile: () => '/nonexistent/GTUltra.wasm', print: () => {}, printErr: () => {},
  });
  return { m, c: (n, r, a) => m.cwrap(n, r, a) };
}

describe('GoatTracker song in the shared tracker store', () => {
  it('maps note bytes both ways (0x60 = C-0, KEYOFF = note off, REST = empty)', () => {
    expect(gtNoteToTracker(0x60)).toBe(1);
    expect(noteValueName(gtNoteToTracker(0x60 + 36))).toMatch(/^C-3$/);
    expect(gtNoteToTracker(0xbd)).toBe(0);
    expect(trackerNoteToGt(gtNoteToTracker(0xbe))).toBe(0xbe);
    for (let b = 0x60; b <= 0xbc; b++) expect(trackerNoteToGt(gtNoteToTracker(b))).toBe(b);
    expect(trackerNoteToGt(96)).toBeNull(); // above GoatTracker's LASTNOTE
  });

  it('draws the real notes of a .sng and writes a grid edit into the WASM pattern', async () => {
    const sng = new Uint8Array(readFileSync(SONG));
    const { m, c } = await loadWasm();
    c('gt_init', null, ['number', 'number'])(44100, 0);
    const ptr = m._malloc(sng.length);
    m.HEAPU8.set(sng, ptr);
    expect(c('gt_load_sng', 'number', ['number', 'number'])(ptr, sng.length)).toBeTruthy();

    // What the worklet sends the GT store: 256-byte order lists, pattern bytes.
    const channels = c('gt_get_channel_count', 'number', [])();
    const orderPtr = c('gt_get_order_ptr', 'number', ['number', 'number']);
    const orderData = Array.from({ length: channels }, (_, ch) => m.HEAPU8.slice(orderPtr(0, ch), orderPtr(0, ch) + 256));
    const patLen = c('gt_get_pattern_length', 'number', ['number']);
    const patPtr = c('gt_get_pattern_ptr', 'number', ['number']);
    const readPats = () => {
      const map = new Map<number, { length: number; data: Uint8Array }>();
      for (let p = 0, n = c('gt_get_num_patterns', 'number', [])(); p < n; p++) {
        map.set(p, { length: patLen(p), data: m.HEAPU8.slice(patPtr(p), patPtr(p) + patLen(p) * 4) });
      }
      return map;
    };
    const patternData = readPats();

    const patterns = projectGTSong(channels, orderData, patternData);
    expect(patterns.length).toBeGreaterThan(1);
    let notes = 0;
    patterns.forEach((pat, pos) => pat.channels.forEach((chan, ch) => {
      const src = patternData.get(resolveOrderPattern(orderData[ch], pos))!;
      for (let row = 0; row < src.length; row++) {
        expect(chan.rows[row].note).toBe(gtNoteToTracker(src.data[row * 4]));
        expect(chan.rows[row].instrument).toBe(src.data[row * 4 + 1]);
        if (chan.rows[row].note > 0 && chan.rows[row].note < 97) notes++;
      }
    }));
    expect(notes).toBeGreaterThan(10);

    // Grid edit at position 1, channel 0, row 2: C-4 with instrument 2.
    const writes = gtCellWrites(1, 0, 2, { note: 49, instrument: 2 }, orderData, patternData);
    const target = resolveOrderPattern(orderData[0], 1);
    expect(writes.map((w) => w.pattern)).toEqual([target, target]);
    // The worklet's setPatternCell: read the row, replace the column, gt_set_pattern_cell.
    const set = c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number']);
    for (const w of writes) {
      const off = patPtr(w.pattern) + 2 * 4;
      const vals = [0, 1, 2, 3].map((i) => m.HEAPU8[off + i]);
      vals[w.col] = w.value;
      set(w.pattern, 2, vals[0], vals[1], vals[2], vals[3]);
    }
    const after = readPats().get(target)!;
    expect(after.data[2 * 4]).toBe(0x60 + 48);
    expect(after.data[2 * 4 + 1]).toBe(2);
    // Re-projected, every position playing that pattern shows the edit.
    const again = projectGTSong(channels, orderData, readPats());
    again.forEach((pat, pos) => {
      if (resolveOrderPattern(orderData[0], pos) === target) expect(noteValueName(pat.channels[0].rows[2].note)).toBe('C-4');
    });
  });
});
