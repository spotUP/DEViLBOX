/**
 * Ashley Hogg (old family) grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 8). Batch 5 read
 * "2 / 29" note-ons as a defect: the 29 came from the `armed` rule, which fires on the repeat pointer the driver writes
 * every tick (nuade ah_old.c run_sample). A note in this driver writes AUDxLEN = the sample length once, then the
 * repeat length; that change is the note-on used here. The song ends for UADE when voice 3's track reaches its restart
 * entry, which the driver loads right after it reads the last wait (run_sound -> load_track). That is 2 ticks after the
 * event, not after the wait: the driver itself plays the last wait (9 steps) before it starts again, and so does the grid.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, matchOnsets, openUade, PaulaSession, PAULA_REG } from './gridOracle';
import { parseAshleyHoggFile } from '@/lib/import/formats/AshleyHoggParser';

const NAME = 'ash.nobby_the_aardvark';
const SONG = `public/data/songs/ashley-hogg/${NAME}`;

async function uadeSampleStarts(bytes: Uint8Array): Promise<{ ons: number[][]; endMs: number }> {
  const s = new PaulaSession(await openUade(), bytes, NAME, { logBeforeLoad: false });
  const ons: number[][] = [[], [], [], []];
  const len = [-1, -1, -1, -1];
  let endMs = 0;
  for (let c = 1; c <= 60 * 100; c++) {
    const w = s.step();
    if (!w) break;
    endMs = c * 10;
    for (const x of w) {
      if (x.voice > 3 || x.reg !== PAULA_REG.LEN) continue;
      if (x.value > 1 && x.value !== len[x.voice]) ons[x.voice].push(endMs);
      len[x.voice] = x.value;
    }
  }
  s.close();
  return { ons, endMs };
}

describe('Ashley Hogg grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseAshleyHoggFile(bytes.slice().buffer, NAME);
    expect(song.name).toBe('nobby_the_aardvark [Ashley Hogg]');
    const grid = gridNoteOnsMs(song, 30000);
    const uade = await uadeSampleStarts(bytes);
    const m = matchOnsets(grid.ons, uade.ons);
    console.log('Ashley Hogg grid', grid.totalMs, 'uade', uade.endMs, grid.ons, uade.ons, m);
    const lastWaitMs = 9 * song.initialSpeed! * 20;
    expect(Math.abs(grid.totalMs - lastWaitMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(150);
    expect(uade.ons.flat().length).toBe(m.total); // measured: 2 notes on voice 3, 0 and 1800 ms (UADE 30, 1840)
    expect(m.matched).toBe(m.total);
  });
});
