/**
 * Slice boundaries sit just before the next hit's attack, never inside it: the last 3 ms
 * of every slice hold no energy rise of the next hit (owner: slice 10 ended with the next
 * kick audible), and every slice starts after the previous hit's tail (slice 18 flam). Pinned on
 * the repo Amen. No slice starts late either: no attack sits in the 25 ms before a boundary
 * (owner 2026-12-03, third report: start of the hit audible at the previous slice's tail).
 *
 * SLICE_BOUNDARY_DUMP=<file> writes the boundaries (frames) as JSON, for a before / after table.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BeatSliceAnalyzer } from '../BeatSliceAnalyzer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../../types/beatSlicer';
import { readWav } from './readWav';

const AMEN = join(process.cwd(), 'public/data/samples/packs/juggle-records/amen_break_175.wav');

function mono(buffer: AudioBuffer): Float32Array {
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += d[i] / buffer.numberOfChannels;
  }
  return out;
}

const meanSquare = (d: Float32Array, from: number, to: number): number => {
  let sum = 0;
  for (let i = Math.max(0, from); i < to; i++) sum += d[i] * d[i];
  return sum / Math.max(1, to - Math.max(0, from));
};

/**
 * Slices that start late: an attack sits in the 25 ms before the boundary, so the hit's start
 * plays at the previous slice's tail. Attack = the 2 ms after a sample hold over `bar` times the
 * energy of the 6 ms before it, in the signal or in its first difference (a hat over a kick tail
 * shows only in the difference). The last 3 ms before the boundary belong to the boundary's own hit.
 */
function lateStarts(data: Float32Array, starts: number[], sampleRate: number, bar: number): string[] {
  const ms = Math.round(sampleRate / 1000);
  const diff = data.map((v, i) => (i ? v - data[i - 1] : 0));
  const bad: string[] = [];
  for (let i = 1; i < starts.length; i++) {
    let worst = 0, at = 0;
    for (let n = Math.max(starts[i - 1] + 10 * ms, starts[i] - 25 * ms); n <= starts[i] - 3 * ms; n++) {
      for (const d of [data, diff]) {
        const rise = (meanSquare(d, n, n + 2 * ms) + 1e-7) / (meanSquare(d, n - 6 * ms, n) + 1e-7);
        if (rise > worst) { worst = rise; at = n; }
      }
    }
    if (worst > bar) bad.push(`slice ${i + 1} starts at ${starts[i]}: ${(10 * Math.log10(worst)).toFixed(1)} dB attack at ${at}, ${((starts[i] - at) / ms).toFixed(1)} ms before it`);
  }
  return bad;
}

// The owner's break of the 2026-12-03 report. Not in the repo and never copied: this case reads it
// in place on the owner's machine and is SKIPPED everywhere else (CI included).
const OWNER_BREAK = '/Users/spot/Downloads/amen_rom_UNI_4k_ks13-1.wav';

describe.skipIf(!existsSync(OWNER_BREAK))('slice boundaries on the owner\'s break (skipped where the file is absent)', () => {
  it('starts no slice late: no 12 dB attack in the 25 ms before a boundary', () => {
    // Before the fix: slices 12, 24, 36 started 19.9 ms after a 20.5 dB kick attack. The bar is
    // 12 dB here because this break rings 6.6 to 7.8 dB inside its hits.
    const buffer = readWav(OWNER_BREAK)!;
    const slices = new BeatSliceAnalyzer(buffer).analyze(DEFAULT_BEAT_SLICE_CONFIG);
    expect(slices.length).toBeGreaterThan(8);
    expect(lateStarts(mono(buffer), slices.map((s) => s.startFrame), buffer.sampleRate, 16)).toEqual([]);
  });
});

describe('slice boundaries on the repo Amen', () => {
  const buffer = readWav(AMEN)!;
  const data = mono(buffer);
  const slices = new BeatSliceAnalyzer(buffer).analyze(DEFAULT_BEAT_SLICE_CONFIG);
  const ms = Math.round(buffer.sampleRate / 1000);

  it('ends every slice before the next attack: no energy rise in its last 3 ms', () => {
    if (process.env.SLICE_BOUNDARY_DUMP) writeFileSync(process.env.SLICE_BOUNDARY_DUMP, JSON.stringify(slices.map((s) => s.startFrame)));
    expect(slices.length).toBeGreaterThan(8);
    const bad: string[] = [];
    for (let i = 0; i < slices.length - 1; i++) {
      const end = slices[i].endFrame;
      // Floor: the 10 ms before the tail. Tail: each 1 ms block of the last 3 ms.
      const floor = meanSquare(data, end - 13 * ms, end - 3 * ms);
      let tail = 0;
      for (let b = 3; b >= 1; b--) tail = Math.max(tail, meanSquare(data, end - b * ms, end - (b - 1) * ms));
      if (tail > floor * 2 + 1e-6) bad.push(`slice ${i + 1} ends at ${end}: tail ${tail.toExponential(2)} over floor ${floor.toExponential(2)}`);
    }
    expect(bad).toEqual([]);
  });

  it('starts every slice after the previous hit\'s tail: a 1 ms block in the first 6 ms beats the 3 ms before', () => {
    // A start inside the previous hit's tail only decays over its first ms (slice 18 flam, 2026-12-03).
    for (let i = 1; i < slices.length; i++) {
      const start = slices[i].startFrame;
      const before = meanSquare(data, start - 3 * ms, start);
      let peak = 0;
      for (let b = 0; b < 6; b++) peak = Math.max(peak, meanSquare(data, start + b * ms, start + (b + 1) * ms));
      expect(peak, `slice ${i + 1} at ${start}`).toBeGreaterThan(before);
    }
  });

  it('starts no slice in the previous hit\'s tail: its first 1 ms is not 5x over the quietest 1 ms of the next 5', () => {
    // Slice 18 (flam) started 112 frames early at 24x; every clean start sits at 3.5x or under.
    const bad: string[] = [];
    for (let i = 1; i < slices.length; i++) {
      const start = slices[i].startFrame;
      const first = meanSquare(data, start, start + ms);
      let quiet = Infinity;
      for (let b = 1; b < 6; b++) quiet = Math.min(quiet, meanSquare(data, start + b * ms, start + (b + 1) * ms));
      if (first > quiet * 5 + 1e-6) bad.push(`slice ${i + 1} at ${start}: first ms ${first.toExponential(2)}, quietest ${quiet.toExponential(2)}`);
    }
    expect(bad).toEqual([]);
  });

  it('starts no slice late: no 6 dB attack in the 25 ms before a boundary', () => {
    // Before the fix: slice 10 started 9 ms after its attack, slice 18 started 19 ms after a 16 dB one.
    expect(lateStarts(data, slices.map((s) => s.startFrame), buffer.sampleRate, 4)).toEqual([]);
  });
});
