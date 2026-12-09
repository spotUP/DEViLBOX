/**
 * Regression: tfmxTimingTable.cumulativeJiffies must be 50 Hz vertical-blank jiffies.
 *
 * The consumers (usePatternPlayback, uadeLoadArgs, UADEEngine) read the value as jiffies, but the
 * parser stored pattern ticks. The decoder advances a pattern tick once every (speed + 1) player
 * calls (TFMXDecoder.cpp), so a tick lasts (speed + 1) * 50 / rateHz jiffies; the cursor drifted
 * by that factor (turrican_bonus: speed 4, five times too fast).
 *
 * Fixture: public/data/songs/tfmx/mdat.turrican_bonus (tempo word 4, no CIA, no EFFE0002).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseTFMXFile } from '../TFMXParser';

describe('TFMX timing table units', () => {
  it('starts each step at the decoder step time in 50 Hz jiffies', () => {
    const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/tfmx/mdat.turrican_bonus')));
    const song = parseTFMXFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'mdat.turrican_bonus');
    const native = song.tfmxNative!;
    const table = song.tfmxTimingTable!;

    // Independent expectation from the module header, per the decoder rules.
    const tempo = native.songTempos[native.activeSubsong];
    expect(tempo).toBeGreaterThan(0);
    expect(tempo).toBeLessThan(0x10); // vblank mode: speed = tempo word, rate 50 Hz
    expect(native.tracksteps.some((s) => s.isEFFE && s.effeCommand === 0x0002)).toBe(false);

    // Step starts measured on the decoder (libtfmxaudiodecoder): a step ends on the
    // tick of the first F0 End any track reaches, not after the longest track's last row.
    const stepStarts = table.filter((e) => e.row === 0).map((e) => e.cumulativeJiffies);
    expect(stepStarts.slice(0, 8)).toEqual([0, 160, 480, 800, 1120, 1440, 1600, 1760]);
    for (let i = 1; i < table.length; i++) {
      expect(table[i].cumulativeJiffies).toBeGreaterThanOrEqual(table[i - 1].cumulativeJiffies);
    }
  });
});
