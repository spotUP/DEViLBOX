/**
 * Ben Daglish SID grid time is UADE's audio time (ledger BDS-ROW-UNIT). The player ticks at 50 Hz; a row is the gcd of
 * the song's note and rest lengths (terramex.bds: 3 ticks), so the grid plays at speed 3, BPM 125. At one tick a row
 * (speed 1) the playhead scrolled 50 rows a second with the notes far apart; grid ms were right then too, so the
 * speed and row count assertions are the regression guard, the onset match keeps the row unit honest.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseBenDaglishSIDFile } from '@/lib/import/formats/BenDaglishSIDParser';

const SONG = 'public/data/songs/ben-daglish-sid/terramex.bds';

describe('Ben Daglish SID grid against UADE (independent oracle)', () => {
  it('terramex.bds: rows are 3 ticks and grid note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = await parseBenDaglishSIDFile(bytes.slice().buffer, 'terramex.bds');
    expect(song.initialSpeed).toBe(3);
    expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(3232);
    const grid = gridNoteOnsMs(song, 30000);
    expect(grid.totalMs).toBeCloseTo(9696 * 20, 0);
    const uade = await uadeNoteOnsMs(bytes, 'terramex.bds', 30, 40, 'volRise');
    const m = matchOnsets(grid.ons, uade.ons);
    for (const v of [0, 1, 2]) expect(grid.ons[v].length, `voice ${v}`).toBe(uade.ons[v].length);
    expect(m.total).toBeGreaterThan(100);
    expect(m.matched / m.total, `matched ${m.matched}/${m.total} at offset ${m.offset} ms`).toBeGreaterThan(0.97);
  });
});
