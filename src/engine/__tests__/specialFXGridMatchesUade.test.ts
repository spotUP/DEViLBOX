/**
 * Special FX grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 7). striker ingame.jd showed an
 * empty grid: pattern 148307 is the tail of pattern 148301 (same bytes, same $80), and the overlap check threw the whole
 * walk away. A stream entering another on a token boundary and ending at its $80 now rides in that block.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseSpecialFXFile } from '@/lib/import/formats/SpecialFXParser';

const NAME = 'striker ingame.jd';
const SONG = `public/data/songs/special-fx/${NAME}`;

describe('SFX grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseSpecialFXFile(bytes.slice().buffer, NAME);
    const grid = gridNoteOnsMs(song, 30000);
    const uade = await uadeNoteOnsMs(bytes, NAME, 30, 400);
    const m = matchOnsets(grid.ons, uade.ons);
    console.log('SFX grid', grid.totalMs, 'uade', uade.endMs, grid.ons.map((o) => o.length), uade.ons.map((o) => o.length), m);
    expect(Math.abs(grid.totalMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(500);
    expect(m.matched / m.total).toBeGreaterThan(0.9);
  });
});
