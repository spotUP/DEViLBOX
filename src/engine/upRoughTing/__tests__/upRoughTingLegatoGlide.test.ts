/** The glide between Legato keys of a synth pad, through the real worklet and wasm. */
import { describe, expect, it, vi } from 'vitest';
import { midi, plain, start } from './synthPadHarness';

vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({}) }),
}));

describe('Legato keys of a synth pad', () => {
  const line = async (glide: number, playMode = 2) => {
    const k = await start(plain({ oscillator1Wave: 3, glide }, { playMode }));
    await k.on(60);
    k.play(0.3);
    await k.on(72);
    const track = [k.play(0.05), k.play(0.05), k.play(0.05)].map(midi);
    k.play(1);
    return [...track, midi(k.play(0.1))];
  };

  it('glide in the Glide Time of the preset and arrive', async () => {
    const [first, second, third, last] = await line(60);
    expect(first).toBeGreaterThan(60);
    expect(first).toBeLessThan(second);
    expect(second).toBeLessThan(third);
    expect(third).toBeLessThan(71.9);
    expect(last).toBeCloseTo(72, 1);
    // as far as a new note of the same preset glides in the same time
    const anew = await line(60, 0);
    [first, second, third, last].forEach((note, i) => expect(Math.abs(note - anew[i])).toBeLessThan(0.3));
  }, 60000);

  it('step at once with Glide Time 0', async () => {
    const [, second, , last] = await line(0);
    expect(second).toBeCloseTo(72, 1);
    expect(last).toBeCloseTo(72, 1);
  }, 60000);

  it('a third key goes on from where the glide is', async () => {
    const k = await start(plain({ oscillator1Wave: 3, glide: 90 }, { playMode: 2 }));
    await k.on(60); k.play(0.3);
    await k.on(72); k.play(0.1);
    const before = midi(k.play(0.03));
    await k.on(48);
    const after = midi(k.play(0.03));
    expect(Math.abs(before - after)).toBeLessThan(1.5);
    k.play(3);
    expect(midi(k.play(0.2))).toBeCloseTo(48, 1);
  }, 60000);
});
