/**
 * Owner 2026-12-09 (mdat.hbtitle, per-voice smooth scroll): "some channels loop before the ghost channel is
 * visible though, they loop in the middle of the channel note data".
 *
 * Cause: a grid column is a Paula voice, and in step 4 two tracks play voice 3: pattern 5 (a hi-hat looping
 * every 8 ticks) and pattern 16 (notes down to row 68). Every track that read a command moved the column, so
 * each hi-hat pass pulled column 3 back to row 0-3 while pattern 16 was still in the middle of its notes.
 * Now only the track whose commands reach furthest down a column drives it (tfmxColumnRuns).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTFMXFile, tfmxTrackTiming } from '@/lib/import/formats/TFMXParser';
import { tfmxChannelRowsAt, tfmxColumnRuns } from '@/engine/tfmx/tfmxPlayPosition';

const bytes = readFileSync('public/data/songs/tfmx/mdat.hbtitle');
const buf = new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const song = parseTFMXFile(buf.slice().buffer, 'mdat.hbtitle');
const native = song.tfmxNative!;
const layout = song.uadePatternLayout!;

/** The column runs of grid pattern `p`, built from the parsed song's own step, timings and cell offsets. */
function columnRunsOf(p: number): number[][] {
  const step = native.tracksteps.find((s) => s.stepIndex === native.gridSteps[p])!;
  const timings = step.voices.map((v) => (v.patternNum >= 0 ? tfmxTrackTiming(buf, native.patternPointers, native.patternPointers[v.patternNum]) : null));
  const ends = timings.map((t) => t?.endTick ?? -1).filter((t) => t >= 0);
  const rows = song.patterns[p].length;
  const offsetMap = Array.from({ length: layout.numChannels }, (_, ch) => Array.from({ length: rows }, (_, row) => layout.getCellFileOffset!(p, row, ch)));
  return tfmxColumnRuns(timings.map((t) => t?.runs ?? null), offsetMap, Math.min(...ends), native.gridStackOffsets?.[p], native.gridDelays?.[p], native.gridTicksPerRow);
}

describe('TFMX: a voice column shared by two tracks scrolls through its notes (mdat.hbtitle)', () => {
  it('column 3 of step 4 never jumps back between tick 16 and the snare track loop at tick 48', () => {
    const runs = columnRunsOf(4);
    const rowTicks = native.gridRowTicks[4];
    let prev = -1;
    for (let tick = 16; tick < 48; tick += 0.25) {
      const row = tfmxChannelRowsAt(runs, tick, rowTicks)[3];
      expect(row, `tick ${tick}`).toBeGreaterThanOrEqual(prev);
      prev = row;
    }
    // A row is the song's step (owner 2026-12-17; 8 ticks on this song), no longer one tick: at tick 47.75 the
    // column is on row 47.75 / step, at the snare notes.
    expect(prev).toBeGreaterThan(47 / native.gridTicksPerRow!);
  });

  it('a column only one track plays keeps its own loop (hi-hat column 3 of step 1 jumps back every 8 ticks)', () => {
    const runs = columnRunsOf(1);
    const at = (t: number) => tfmxChannelRowsAt(runs, t, native.gridRowTicks[1])[3];
    expect(at(15.9)).toBeGreaterThan(at(16));
    expect(runs[0]).toEqual(native.gridChannelRuns![1][0]);
  });
});
