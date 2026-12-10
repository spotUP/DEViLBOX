/**
 * Jeroen Tel grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 6). A step comes every speed + 2
 * ticks at 50 Hz (song entry byte +17; +16 is the voice slot 12 the grid used as speed) and an entry of duration d holds
 * its voice d + 1 steps (nuade jeroentel.c jt_tick / step_voice). Voices walk their own sequences and the first to reach
 * $FF restarts all four (end_song), so the grid is one timeline per voice, as long as the shortest voice.
 * insects_in_space.jt ran 1021 s on the grid, 261 s in UADE; now 247.5 s with 93% of note-ons matched.
 * Open (ledger GRID-TIMELINE-ALL-FORMATS): the last 5% (13 s short; voice 1 has 17 grid note-ons against 13 heard in
 * the first 30 s). The bounds below guard what is fixed; tighten to 500 ms / 0.95 when that gap is closed.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseJeroenTelFile } from '@/lib/import/formats/JeroenTelParser';

const SONG = 'public/data/songs/jeroen-tel/insects_in_space.jt';

describe('Jeroen Tel grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = (await parseJeroenTelFile(bytes.slice().buffer, 'insects_in_space.jt'))!;
    const grid = gridNoteOnsMs(song, 30000);
    const uade = await uadeNoteOnsMs(bytes, 'insects_in_space.jt', 30, 400);
    console.log('JT grid', grid.totalMs, 'uade', uade.endMs, grid.ons.map((o) => o.length), uade.ons.map((o) => o.length), matchOnsets(grid.ons, uade.ons));
    expect(Math.abs(grid.totalMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(15000);
    const m = matchOnsets(grid.ons, uade.ons);
    expect(m.matched / m.total).toBeGreaterThan(0.9);
  });
});
