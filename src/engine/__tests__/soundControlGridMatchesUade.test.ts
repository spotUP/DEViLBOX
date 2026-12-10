/**
 * Sound Control grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 6). Every track event is 4 bytes
 * and holds its voice for its duration byte in track steps; the first of voices 0..3 to end its track ends the position;
 * a 3.x step is 2 of 3 ticks at 50 Hz (nuade soundcontrol.c sc3x_play / sc3x_process_track). The grid had one row per
 * event at speed 6: north_sea_inferno.sc ran 960 s on the grid against 238 s in UADE.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseSoundControlFile } from '@/lib/import/formats/SoundControlParser';

const SONG = 'public/data/songs/soundcontrol/north_sea_inferno.sc';

describe('Sound Control grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseSoundControlFile(bytes, 'north_sea_inferno.sc')!;
    const grid = gridNoteOnsMs(song, 30000);
    const uade = await uadeNoteOnsMs(bytes, 'north_sea_inferno.sc', 30, 400);
    console.log('SC grid', grid.totalMs, 'uade', uade.endMs, grid.ons.map((o) => o.length), uade.ons.map((o) => o.length), matchOnsets(grid.ons, uade.ons));
    expect(Math.abs(grid.totalMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(500);
    const m = matchOnsets(grid.ons, uade.ons);
    expect(m.matched / m.total).toBeGreaterThan(0.95);
  });
});
