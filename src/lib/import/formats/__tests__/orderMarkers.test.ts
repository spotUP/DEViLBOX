import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseITFile } from '../ITParser';
import { readOrderList } from '../orderMarkers';

describe('IT/S3M order markers', () => {
  it('maps separator slots to the next kept order and stops at the end marker', () => {
    const raw = [0, 254, 1, 255, 2];
    const list = readOrderList((i) => raw[i], raw.length);
    expect(list.orders).toEqual([0, 1]);
    expect(list.slotToPosition).toEqual([0, 1, 1, 2, 2]);
  });

  it('bookworm: Bxx after "+++" separators lands on the pattern the file names', () => {
    const file = resolve(__dirname, '../../../../__tests__/fixtures/classifier-corpus/bookworm-skaven.it');
    const buf = readFileSync(file);
    const song = parseITFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), 'bookworm-skaven.it');
    // Pattern 30 row 0 channel 12 holds B1C: file order slot 28 = pattern 24 (slot 26 is "+++").
    const cell = song.patterns[30].channels[11].rows[0];
    expect(cell.effTyp).toBe(0x0B);
    expect(song.patterns[song.songPositions[cell.eff]].name).toBe('Pattern 24');
    // Pattern 51 row 63 channel 8 jumps to slot 65 = pattern 50, after seven separators.
    const last = song.patterns[51].channels[7].rows[63];
    expect(song.patterns[song.songPositions[last.eff]].name).toBe('Pattern 50');
  });
});
