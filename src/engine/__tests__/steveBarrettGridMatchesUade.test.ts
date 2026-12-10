/**
 * Steve Barrett grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 5). The driver advances every
 * voice on one row step of tempo + 1 ticks (stevebarrett.c run_tick; tempo 1 at start, $F0.. prefixes set it) at the
 * build's CIA rate (sbr_module.c find_instruments: 50 or 100 Hz). The grid had a fixed speed 6: street_fighter.sb ran
 * 92 s on the grid against 46 s in UADE.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseSteveBarrettFile } from '@/lib/import/formats/SteveBarrettParser';

const SONG = 'public/data/songs/steve-barrett/street_fighter.sb';

describe('Steve Barrett grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseSteveBarrettFile(bytes.slice().buffer, 'street_fighter.sb');
    const grid = gridNoteOnsMs(song, 30000);
    const uade = await uadeNoteOnsMs(bytes, 'street_fighter.sb', 30, 120);
    expect(Math.abs(grid.totalMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(200);
    // Voices 1..3: one UADE note-on per grid note (voice 0 retriggers its chord every row in UADE).
    for (const v of [1, 2, 3]) expect(Math.abs(grid.ons[v].length - uade.ons[v].length), `voice ${v}`).toBeLessThanOrEqual(2);
    const m = matchOnsets(grid.ons, uade.ons);
    expect(m.total).toBeGreaterThan(200);
    expect(m.matched / m.total).toBeGreaterThan(0.97);
  });
});
