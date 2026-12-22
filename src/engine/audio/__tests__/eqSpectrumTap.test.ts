/**
 * GF-1: the spectrum behind an equaliser curve. Real Web Audio, rendered
 * offline: the taps read the equaliser's own input and output.
 */
import { describe, it, expect } from 'vitest';
import { installRealWebAudio } from '../../../test/audio/realWebAudio';

installRealWebAudio();
const { tapEq, spectrumLevels, SPECTRUM_POINTS } = await import('../eqSpectrumTap');

const RATE = 48000;
const levels = () => new Float32Array(SPECTRUM_POINTS);
const pointOf = (hz: number) => Math.round((Math.log10(hz / 20) / 3) * (SPECTRUM_POINTS - 1));

/** An equaliser (+12 dB at 1 kHz) fed with a quiet 200 Hz and 1 kHz sine, or with nothing. */
async function render(sound: boolean, wrap: (eq: object) => object = (eq) => eq) {
  const ctx = new OfflineAudioContext(1, RATE, RATE);
  const input = ctx.createGain();
  const output = ctx.createGain();
  const band = ctx.createBiquadFilter();
  band.type = 'peaking';
  band.frequency.value = 1000;
  band.gain.value = 12;
  input.connect(band).connect(output).connect(ctx.destination);
  if (sound) {
    for (const hz of [200, 1000]) {
      const osc = ctx.createOscillator();
      const quiet = ctx.createGain();
      quiet.gain.value = 0.01;
      osc.frequency.value = hz;
      osc.connect(quiet).connect(input);
      osc.start();
    }
  }
  const tap = tapEq([wrap({ input, output })])!;
  await ctx.startRendering();
  const pre = levels();
  const post = levels();
  return { audible: tap.read(pre, post), pre, post };
}

describe('equaliser spectrum taps', () => {
  it('after is higher than before at the boosted band, and equal away from it', async () => {
    const { audible, pre, post } = await render(true);
    expect(audible).toBe(true);
    expect(pre[pointOf(1000)]).toBeGreaterThan(0.2);
    // 12 dB of a 72 dB plot.
    expect(post[pointOf(1000)] - pre[pointOf(1000)]).toBeCloseTo(12 / 72, 1);
    expect(Math.abs(post[pointOf(200)] - pre[pointOf(200)])).toBeLessThan(0.02);
  });

  it('reaches the equaliser inside the gain compensation wrapper', async () => {
    const { pre, post } = await render(true, (eq) => ({ _innerEffect: eq }));
    expect(post[pointOf(1000)]).toBeGreaterThan(pre[pointOf(1000)] + 0.1);
  });

  it('silence reads as silent, also from -Infinity bins', async () => {
    expect((await render(false)).audible).toBe(false);
    const out = levels();
    expect(spectrumLevels(new Float32Array(2048).fill(-Infinity), RATE, out)).toBe(false);
    expect([...out].every((v) => v === 0)).toBe(true);
  });

  it('a node without both ends gives no tap', () => {
    expect(tapEq([{}])).toBeNull();
    expect(tapEq([])).toBeNull();
  });
});
