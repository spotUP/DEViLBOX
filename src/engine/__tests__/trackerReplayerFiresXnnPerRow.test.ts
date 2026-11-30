/**
 * SCR-TRACKER P11.1: TrackerReplayer replays the Xnn scratch effect (effTyp
 * 0x21) of the current row through onScratchEffect, on every effect column;
 * in an XM-period song only X0n (X1x/X2x stay FT2 extra fine portamento).
 * Red check: before P11.1 nothing called onScratchEffect (removed with the
 * TS sequencer in 5ca0804618).
 */
import { describe, it, expect, vi } from 'vitest';
// Draw runs its callback at once (same mock as trackerScratchXnnReachable); ESM Tone exports can't be spied.
vi.mock('tone', async (importOriginal) => ({ ...(await importOriginal<typeof import('tone')>()), Draw: { schedule: (cb: () => void) => { cb(); } }, getDraw: () => ({ schedule: (cb: () => void) => { cb(); } }) }));
import { TrackerReplayer } from '../TrackerReplayer';

type Fake = { onScratchEffect: (p: number) => void; song: unknown; songPos: number; pattPos: number; useXMPeriods: boolean };

function run(useXMPeriods: boolean): number[] {
  const fired: number[] = [];
  const rows = [
    { note: 0, instrument: 0, volume: 0, effTyp: 0x21, eff: 0x07, effTyp2: 0x21, eff2: 0x12 },
    { note: 0, instrument: 0, volume: 0, effTyp: 0x0C, eff: 0x40 },
  ];
  const fake: Fake = {
    onScratchEffect: (p) => fired.push(p),
    song: { songPositions: [0], patterns: [{ channels: [{ rows: [rows[0]] }, { rows: [rows[1]] }] }] },
    songPos: 0, pattPos: 0, useXMPeriods,
  };
  (TrackerReplayer.prototype as unknown as { fireScratchEffectsForRow(this: Fake, t: number): void })
    .fireScratchEffectsForRow.call(fake, 0);
  return fired;
}

describe('TrackerReplayer Xnn replay', () => {
  it('fires every Xnn column of the row in a non-XM song', () => {
    expect(run(false)).toEqual([0x07, 0x12]);
  });
  it('keeps X1x/X2x as extra fine portamento in an XM-period song', () => {
    expect(run(true)).toEqual([0x07]);
  });
});
