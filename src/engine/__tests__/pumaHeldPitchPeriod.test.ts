/**
 * A key on a PumaTracker instrument takes the period the replayer reads: Periods[(D0 + note) / 2], the table entry at
 * grid note + held script offset (NostalgicPlayer PumaTrackerWorker DoInstrumentConstantFrequency). Two gaps fixed:
 * - the held offset is the last pitch command of the script, not the first: st-castle 2 opens D0 0 for 2 ticks, then
 *   holds D0 -24 (an octave down); reading the first D0 left the key an octave high.
 * Every instrument here loops a 32-byte wave: its grid note is the heard one, two octaves up, so the offset holds 24 less.
 * - the key period was the note's period scaled by 2^(-offset/12), up to 8 cents off the table (st-castle 1 at G#3:
 *   270 vs the table's 269, -6.4 cents; liquid kids 9 at B3: 169.3 vs 170).
 */
import { describe, it, expect } from 'vitest';
import { songBuffer } from './workletHarness';
import { parsePumaTrackerFile } from '@/lib/import/formats/PumaTrackerParser';
import { keyboardPeriod } from '@/engine/keyboardPeriod';

const offsets = async (file: string) => {
  const path = `public/data/songs/pumatracker/${file}`;
  const song = await parsePumaTrackerFile(songBuffer(path), path);
  return new Map(song.instruments.map((i) => [i.id, i.metadata?.modPlayback?.relativeNote ?? 0]));
};

describe('PumaTracker key period = table entry at note + held pitch script offset', () => {
  it('reads the held offset (last pitch command), not the opening one', async () => {
    const castle = await offsets('st-castle.puma');
    expect(castle.get(1)).toBe(-36);
    expect(castle.get(2)).toBe(-36); // D0 0 for 2 ticks, then D0 -24 held
    expect(castle.get(3)).toBe(-36);
    expect(castle.get(6)).toBe(-24); // D0 0, then an A0 slide loop around the note's own period
    const lv1a = await offsets('liquid kids - lv1a.puma');
    expect(lv1a.get(9)).toBe(-31);
    expect(lv1a.get(12)).toBe(-33);
  });

  it('takes the period table entry, not a scaled period', () => {
    const mp = (relativeNote: number) => ({ usePeriodPlayback: true, relativeNote });
    expect(keyboardPeriod(mp(-12), 'G#3', true)).toBe(269); // Puma Periods[57]; scaled gave 270
    expect(keyboardPeriod(mp(-7), 'B3', true)).toBe(170); // Puma Periods[65]; scaled gave 169.3
    expect(keyboardPeriod(mp(-9), 'B3', true)).toBe(190); // Puma Periods[63]
    expect(keyboardPeriod(mp(0), 'C2', true)).toBe(428);
  });
});
