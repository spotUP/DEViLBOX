/**
 * Pitch and Formant replaces the Csound pitch shifter plugin. The real stretcher in an offline render: Pitch moves the
 * notes and their formants, Formant moves the formants alone by what the knob says, Keep Formants holds them, and the
 * shifted sound is 75 ms late.
 *
 * Regression: with the stretcher's automatic search for the voice pitch, Formant did nothing on a 100 Hz tone.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';

const SR = 48000;
const SECONDS = 1.6;
beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch(); });

/** A pulse tone through one resonance. */
function voice(f0: number, formant: number): Float32Array<ArrayBuffer> {
  const x = new Float32Array(SR * SECONDS);
  for (let h = 1; h * f0 < 12000; h++) {
    const a = 0.1 / Math.hypot(1, (h * f0 - formant) / 150), w = (2 * Math.PI * h * f0) / SR;
    for (let i = 0; i < x.length; i++) x[i] += a * Math.sin(w * i + 0.7 * h * h);
  }
  return x;
}

async function render(input: Float32Array<ArrayBuffer>, settings: Record<string, number>, change?: Record<string, number>): Promise<Float32Array> {
  const Tone = await import('tone');
  const ctx = new OfflineAudioContext(2, input.length, SR);
  letEnginesStart(ctx);
  Tone.setContext(ctx as never);
  const { PitchFormantEffect } = await import('../PitchFormantEffect');
  const effect = new PitchFormantEffect(settings);
  await vi.waitFor(() => expect((effect as unknown as { node: unknown }).node).not.toBeNull(), 60_000);
  for (const [key, value] of Object.entries(change ?? {})) effect.setParam(key, value);
  const buffer = ctx.createBuffer(1, input.length, SR);
  buffer.copyToChannel(input, 0);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  Tone.connect(source as never, effect.input);
  effect.output.connect(Tone.getDestination().input as never);
  source.start();
  await realDelay(100); // the stretcher's port messages arrive
  const out = (await ctx.startRendering()).getChannelData(0);
  effect.dispose();
  return out;
}

const strength = (x: Float32Array, hz: number): number => {
  const from = Math.round(0.5 * SR), n = SR;
  let best = 0;
  for (const f of [hz - 2, hz, hz + 2]) {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) {
      const v = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)), a = (2 * Math.PI * f * i) / SR;
      re += v * Math.cos(a); im += v * Math.sin(a);
    }
    best = Math.max(best, Math.hypot(re, im));
  }
  return best;
};
/** Centre of the resonance, from the harmonics of `f0`. */
function resonance(x: Float32Array, f0: number): number {
  const levels = Array.from({ length: Math.floor(9000 / f0) }, (_, i) => strength(x, (i + 1) * f0));
  const top = Math.max(...levels);
  let sum = 0, weight = 0;
  levels.forEach((v, i) => { if (v > 0.35 * top) { sum += v * v * Math.log2((i + 1) * f0); weight += v * v; } });
  return 2 ** (sum / weight);
}
const semitones = (a: number, b: number): number => 12 * Math.log2(a / b);

describe('Pitch and Formant', () => {
  it.each([
    ['formant up', 0, 12, 0, 12], ['formant down', 0, -12, 0, -12], ['a small formant move', 0, 5, 0, 5],
    ['pitch takes the formants along', 7, 0, 0, 7], ['formant comes on top of pitch', -7, 7, 0, 0],
    ['Keep Formants holds them', 7, 0, 1, 0],
  ])('%s', async (_name, pitch, formant, keepFormants, moved) => {
    const input = voice(100, 1700);
    const out = await render(input, {}, { pitch, formant, keepFormants });
    const f0 = 100 * 2 ** (pitch / 12);
    expect(Math.abs(semitones(resonance(out, f0), resonance(input, 100)) - moved)).toBeLessThan(1.3);
  }, 120_000);

  it('changes nothing but the time at its defaults, and is 75 ms late', async () => {
    const click = new Float32Array(SR);
    click[20000] = 0.5;
    const out = await render(click, {});
    const at = out.reduce((best, v, i) => (Math.abs(v) > Math.abs(out[best]) ? i : best), 0);
    expect((at - 20000) / SR).toBeGreaterThan(0.073);
    expect((at - 20000) / SR).toBeLessThan(0.077);
    const tone = voice(220, 1200);
    const level = (x: Float32Array): number => 10 * Math.log10(x.subarray(24000, 72000).reduce((s, v) => s + v * v, 0));
    expect(Math.abs(level(await render(tone, {})) - level(tone))).toBeLessThan(0.3);
  }, 120_000);

  it('plays the tail that is still inside it when the source ends', async () => {
    const x = new Float32Array(SR);
    x.set(voice(220, 1200).subarray(0, SR / 2)); // the source goes silent at 0.5 s
    const out = await render(x, { pitch: 3 });
    expect(Math.hypot(...out.subarray(SR / 2 + 480, SR / 2 + 2400))).toBeGreaterThan(1);
  }, 120_000);
});
