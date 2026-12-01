/**
 * Beathoven row speed equals audio time. Non-legacy engines multiply every length word by the module tempo byte
 * (third-party/nuade/players/beathoven/beathoven_voice.c `operand * tempo`), so one grid row (the GCD step of the
 * onsets, counted in tempo steps) lasts step * tempo 50 Hz ticks. The nuade tick follow reads initialSpeed as ticks
 * per row, so initialSpeed must be step * tempo.
 *  - tristar cracktro.bss: tempo byte 3, onset step 2 -> 6 ticks per row (was 2: grid ran 3x faster than the audio).
 *  - beathoven_smallest.bss: legacy N100, tempo 1, step 5 -> 5.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseBeathovenFile } from '@/lib/import/formats/BeathovenParser';
import { buildBthGrid, readBthParams } from '@/lib/import/formats/beathovenGrid';

const DIR = resolve(__dirname, '../../../../public/data/songs/beathoven-synthesizer');

function load(name: string): ArrayBuffer {
  const b = readFileSync(resolve(DIR, name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

describe('Beathoven speed is ticks per row', () => {
  it('non-legacy tempo 3 module: initialSpeed = step * tempo', () => {
    const buf = load('tristar cracktro.bss');
    const prm = readBthParams(new Uint8Array(buf));
    const grid = buildBthGrid(new Uint8Array(buf));
    if (typeof prm === 'string' || typeof grid === 'string') throw new Error('unmatched');
    expect(prm.legacy).toBe(false);
    expect(prm.tempo).toBe(3);
    expect(grid.step).toBe(2);
    expect(parseBeathovenFile(buf, 'tristar cracktro.bss').initialSpeed).toBe(6);
  });

  it('legacy module keeps step (tempo 1)', () => {
    expect(parseBeathovenFile(load('beathoven_smallest.bss'), 'beathoven_smallest.bss').initialSpeed).toBe(5);
  });
});
