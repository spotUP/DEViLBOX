/**
 * Ben Daglish SID grid time = replayer time (bds_driver.c play_tick): a note lasts its length byte in ticks (the tick
 * starts by ending a note whose count is 1), and the song starts over on the tick the first voice reads its order
 * list end. terramex.bds: voices 0 and 1 both end at 9696 ticks (with length + 1 they read 10303 and 10025); voice 2's
 * list is 540 ticks longer and its tail is never heard. Every note and rest length divides by 3, so a row is 3 ticks
 * (ledger BDS-ROW-UNIT: at 1 tick a row the playhead scrolled 50 rows a second).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { bdsLayout } from '@/engine/nuade/nuadeBdsLayout';
import { buildBdsGrid } from '@/lib/import/formats/benDaglishSIDGrid';

describe('Ben Daglish SID tick timeline', () => {
  it('terramex.bds: the voices end together at the replayer song length', async () => {
    const buf = new Uint8Array(readFileSync('public/data/songs/ben-daglish-sid/terramex.bds'));
    const layout = (await bdsLayout(buf))!;
    const grid = buildBdsGrid(buf, layout, 0);
    expect(grid.passTicks).toEqual([9696, 9696, 10236]);
    expect(grid.ticks).toBe(9696);
    expect(grid.rowTicks).toBe(3);
    expect(grid.timeline.every((cells) => cells.length === 9696 / 3)).toBe(true);
  });
});
