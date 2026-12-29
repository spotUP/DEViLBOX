/** The wavetables of the synth presets, through the real worklet and wasm. */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tingWaveHeader } from '../../../../tools/up-rough-ting-waves';
import { tingSynthControl } from '../upRoughTingSynths';
import { C4, harmonics, plain, start } from './synthPadHarness';

vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({}) }),
}));

describe('Up Rough Ting wavetables', () => {
  it('ur_waves.h holds the starter wavetables of the Hybrid', () => {
    expect(readFileSync(resolve(__dirname, '../../../../up-rough-ting/core/ur_waves.h'), 'utf8')).toBe(tingWaveHeader());
    expect(tingSynthControl('oscillator1Wave')?.options).toEqual(['Saw', 'Pulse', 'Triangle', 'Sine', 'Noise', 'Saw To Square', 'Growing Harmonics', 'Formant Sweep', 'Organ Drawbars']);
  });

  it('Saw To Square is a saw at Position 0 and a square at 255, and turning Position moves it while it sounds', async () => {
    const k = await start(plain({ oscillator1Wave: 5 }));
    await k.on(60);
    k.play(0.1);
    const saw = harmonics(k.play(0.3), C4, 5);
    [0, -6, -9.5, -12, -14].forEach((db, i) => expect(Math.abs(saw[i] - db), `saw, harmonic ${i + 1}`).toBeLessThan(1.5));
    await k.set(plain({ oscillator1Wave: 5, wavePosition: 255 }));
    k.play(0.1);
    const square = harmonics(k.play(0.3), C4, 5);
    expect([square[1], square[3]].every((db) => db < -40)).toBe(true);
    [[2, -9.5], [4, -14]].forEach(([i, db]) => expect(Math.abs(square[i] - db), `square, harmonic ${i + 1}`).toBeLessThan(1.5));
  }, 60000);

  it('the organ has only the harmonics of its pipes, and a kit whose sounds are taken away keeps the wavetables', async () => {
    const k = await start(plain({ oscillator1Wave: 8, wavePosition: 255 }));
    await k.clear();
    await k.on(60);
    k.play(0.1);
    const levels = harmonics(k.play(0.3), C4, 9);
    expect([5, 7, 9].every((n) => levels[n - 1] < -40)).toBe(true);
    expect([1, 2, 3, 4, 6, 8].every((n) => levels[n - 1] > -12)).toBe(true);
  }, 60000);
});
