/**
 * Leggless Music Editor grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 7). Each voice walks
 * its own position list, an event holds its voice for its duration in 50 Hz ticks, and the song ends once all four
 * lists have reached their end (nuade legglessmusiceditor.c lme_tick / next_event / list_ended). The grid had one row
 * per event of each distinct pattern, one voice per pattern: the punisher gameover.lme ran about 10x short.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseLMEFile } from '@/lib/import/formats/LMEParser';

const NAME = 'the punisher gameover.lme';
const SONG = `public/data/songs/leggless-music-editor/${NAME}`;

describe('LME grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseLMEFile(bytes.slice().buffer, NAME);
    const grid = gridNoteOnsMs(song, 30000);
    const uade = await uadeNoteOnsMs(bytes, NAME, 30, 400);
    const m = matchOnsets(grid.ons, uade.ons);
    console.log('LME grid', grid.totalMs, 'uade', uade.endMs, grid.ons.map((o) => o.length), uade.ons.map((o) => o.length), m);
    expect(Math.abs(grid.totalMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(500);
    expect(m.matched / m.total).toBeGreaterThan(0.85); // misses: slide and legato events (period glides, no retrigger), measured 138/157
  });
});
