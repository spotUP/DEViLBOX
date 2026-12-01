/**
 * Regression (row 2051): on "viz-the game - building site" every onset after the first loop sat one row early on the
 * grid. The player's song restart spends one init frame, so a pass is rows*speed+1 player ticks (768*3+1 = 2305),
 * measured from UADE onsets spaced exactly 2305 ticks apart. The playhead wrapped on 2304, drifting a tick per loop.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';

const NAME = 'viz-the game - building site.tw';
const PATH = `public/data/songs/sound-images/Tony Williams/${NAME}`;

describe('Tony Williams pass length', () => {
  it('maps the same row on every loop pass: one pass is rows*speed+1 player ticks', async () => {
    const song = await parseModuleToSong(new File([new Uint8Array(readFileSync(PATH))], NAME));
    const rows = song.songPositions.reduce((n, p) => n + song.patterns[p].length, 0);
    expect(rows).toBe(768);
    expect(song.uadePassTicks).toBe(rows * song.initialSpeed + 1);

    const grid: TickGrid = {
      speed: song.initialSpeed, songPositions: song.songPositions, patternLengths: song.patterns.map(p => p.length),
      loopFrom: song.restartPosition ?? 0, passTicks: song.uadePassTicks,
    };
    const flat = (ticks: number): number => {
      const at = playerTickGridPosition(ticks, grid);
      return song.songPositions.slice(0, at.songPos).reduce((n, p) => n + song.patterns[p].length, 0) + at.row;
    };
    // Row 2's last frame (sub 2), where this song's onsets sit: pass 1 tick 9, then a whole pass later each loop.
    for (let pass = 0; pass < 3; pass++) expect(flat(9 + pass * 2305)).toBe(2);
  });
});
