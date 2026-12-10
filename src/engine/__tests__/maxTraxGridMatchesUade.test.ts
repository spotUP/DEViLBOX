/**
 * MaxTrax grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 8). The driver counts 192 ticks per
 * beat (max.asm SetTempo: TickUnit = tempo * 192 / (60 * vblank rate)) and the grid shows 24 ticks per row, so a row
 * lasts 7500 / tempo ms: speed 3 at BPM = tempo. The grid had speed 6 and ran 2x long (antmusic.mxtx 213 s vs 102 s).
 * Grid columns are the score's polyphony columns, not Paula voices, so note-ons are compared voice-blind.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseMaxTraxFile } from '@/lib/import/formats/MaxTraxParser';

const NAME = 'antmusic.mxtx';
const SONG = `public/data/songs/maxtrax/${NAME}`;
const merge = (ons: number[][]): number[][] => [[...new Set(ons.flat())].sort((a, b) => a - b), [], [], []];

describe('MaxTrax grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseMaxTraxFile(bytes.slice().buffer, NAME);
    expect(song.name).toBe('antmusic [MaxTrax]');
    // Whole song: 278 grid note-ons, 268 at UADE onsets with one fixed 20 ms offset, so rows do not drift.
    const grid = gridNoteOnsMs(song, 400000);
    const uade = await uadeNoteOnsMs(bytes, NAME, 130, 4000);
    const m = matchOnsets(merge(grid.ons), merge(uade.ons));
    expect(m.matched / m.total, `${m.matched}/${m.total}`).toBeGreaterThan(0.9);
    // Last note-on: grid 100000 ms, UADE 102080 ms. The grid then runs to the score end (106667 ms) while UADE
    // signals song end at 102270 ms; residual tail is under 4.5 s (was 111 s at speed 6).
    expect(Math.abs(grid.totalMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(4500);
  });
});
