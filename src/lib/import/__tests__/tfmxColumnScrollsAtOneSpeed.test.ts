/**
 * TFMX: a column scrolls at one speed for the whole song.
 *
 * Owner report (2026-12-19, on a52d1fb110): "the change speed during playback to compensate i doubt that is
 * correct?" The row unit of a column (the time between its empty fill rows) was picked again in every trackstep:
 * mdat.hbtitle column 3 ran 96, 8, 32 and 16 ticks a row in steps 0-3, a factor 4 at a step change, with no
 * tempo change in the song. Since 2026-12-20 (one time axis) the song has one ruler unit for every column, and
 * a column has a row on every ruler line: every multiple of the unit from the step's start. An empty ruler row
 * is left out only where its text would lie on other text: within one row of a command of the column, or less
 * than one row before the step's end (text is never squeezed, tfmxTextNeverSqueezed.test.ts).
 *
 * Real songs through the real parser.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');

describe.each(['hbtitle', 'turrican_bonus'])('TFMX column scrolls at one speed: mdat.%s', (name) => {
  it('every column of every step has a row on each ruler line with room for its text, and its rows are drawn one height per unit', () => {
    const b = readFileSync(`${SONGS}/mdat.${name}`);
    const song = parseTFMXFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, `mdat.${name}`);
    const native = song.tfmxNative!, unit = native.gridTicksPerRow!;
    let lines = 0;
    native.gridChannelRowTicks!.forEach((columns, p) => columns.forEach((ticks, ch) => {
      const len = native.gridStepTicks![p];
      for (let tick = 0; tick < len; tick += unit) {
        if (tick > 0 && (tick + unit > len || ticks.some((at) => at !== tick && Math.abs(at - tick) < unit))) continue;
        expect(ticks, `pattern ${p} column ${ch + 1} ruler line at tick ${tick}`).toContain(tick);
        lines++;
      }
      // Drawn height: a tick is 1 / unit of a row in every column (rowTops), or every row is one unit (no rowTops).
      const tops = song.patterns[p].channels[ch].rowTops;
      if (tops) ticks.forEach((tick, row) => expect(tops[row]).toBe(tick / unit));
      else ticks.forEach((tick, row) => expect(tick).toBe(row * unit));
    }));
    expect(lines, 'the song has ruler lines').toBeGreaterThan(0);
  });
});
