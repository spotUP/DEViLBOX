/**
 * Quartet PSG grid time is UADE's audio time (ledger UADE-TICK-FOLLOWUP). A row is the song header's step in
 * sub-ticks and the play routine runs four sub-ticks per 50 Hz call, so a row lasts step / 4 calls: 3.25 for
 * horror zombies (step 13). The grid had speed round(13 / 4) = 3 at BPM 125 and ran 8 % fast (note at grid 4.8 s,
 * UADE 5.2 s; 23 of 49 UADE note-ons on a grid one). It is now speed = step at BPM 500 (sub-tick rate 200 Hz x 2.5).
 * The YM voices sound on other Paula voices than their grid column, so note-ons are compared voice-blind.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets } from './gridOracle';
import { parseQuartetFile } from '@/lib/import/formats/QuartetParser';
import { beforeAll as beforeAllQuartet, afterAll as afterAllQuartet } from 'vitest';
import { installWasmNodeFetch } from '@/lib/import/__tests__/helpers/dwNodeFetch';

// Quartet PSG instrument macros decode in WASM; serve public/quartet in node.
let restoreQuartetFetch: () => void = () => {};
beforeAllQuartet(() => { restoreQuartetFetch = installWasmNodeFetch('quartet', 'Quartet'); });
afterAllQuartet(() => restoreQuartetFetch());

const NAME = 'horror zombies from crypt.sqt';
const SONG = `public/data/songs/quartet-psg/${NAME}`;
const merge = (ons: number[][]): number[][] => [[...new Set(ons.flat())].sort((a, b) => a - b), [], [], []];

describe('Quartet PSG grid against UADE (independent oracle)', () => {
  it('note-ons land on UADE\'s without drift', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = await parseQuartetFile(bytes.slice().buffer, NAME);
    const grid = gridNoteOnsMs(song, 30000);
    // The YM envelope restarts its attack on a note: the volume rise is the note-on.
    const uade = await uadeNoteOnsMs(bytes, NAME, 32, 40, 'volRise');
    // Every UADE note-on sits on a grid note-on with one fixed offset. Not the other way round: a legato note
    // (no volume rise) is a grid note UADE's rule cannot see.
    const m = matchOnsets(merge(uade.ons), merge(grid.ons), 40);
    expect(m.total).toBeGreaterThan(40);
    expect(m.matched / m.total, `${m.matched}/${m.total} offset ${m.offset}`).toBeGreaterThan(0.9);
  });
});
