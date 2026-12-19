/**
 * TFMX: a column scrolls at one speed for the whole song.
 *
 * Owner report (2026-12-19, on a52d1fb110): "the change speed during playback to compensate i doubt that is
 * correct?" The row unit of a column (the time between its empty fill rows) was picked again in every trackstep:
 * mdat.hbtitle column 3 ran 96, 8, 32 and 16 ticks a row in steps 0-3, a factor 4 at a step change, with no
 * tempo change in the song. The unit is now one per column for the song.
 *
 * Real songs through the real parser. An empty row is a fill row; it is laid one unit after the row before it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');

/** Per column: every distance, in pattern ticks, from a row to the empty row after it, over all steps. */
function fillUnits(name: string): number[][] {
  const b = readFileSync(`${SONGS}/mdat.${name}`);
  const song = parseTFMXFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, `mdat.${name}`);
  const native = song.tfmxNative!, layout = song.uadePatternLayout!;
  const units: Set<number>[] = Array.from({ length: layout.numChannels }, () => new Set());
  native.gridChannelRowTicks!.forEach((columns, p) => columns.forEach((ticks, ch) => {
    for (let row = 1; row < ticks.length; row++) {
      if ((layout.getCellFileOffset!(p, row, ch) ?? -1) < 0) units[ch].add(ticks[row] - ticks[row - 1]);
    }
  }));
  return units.map((set) => [...set]);
}

describe.each(['hbtitle', 'turrican_bonus'])('TFMX column scrolls at one speed: mdat.%s', (name) => {
  it('the empty rows of a column are the same time apart in every step of the song', () => {
    const units = fillUnits(name);
    expect(units.some((u) => u.length > 0), 'the song has fill rows').toBe(true);
    units.forEach((u, ch) => expect(u.length, `column ${ch + 1} fill units ${u.join(', ')}`).toBeLessThanOrEqual(1));
  });
});
