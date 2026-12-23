/**
 * "tr-909 hats the instrument is silent": the note velocity was run through the LEVEL knob's dB curve, so a hat at
 * volume 21 of 64 was 21 dB down (14 of 64: 30 dB) instead of 10 dB, and vanished from the 303 songs.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, servePublicToFetch } from '@/test/audio/realWebAudio';

const SR = 48000;
const peakDb = (x: Float32Array): number => 20 * Math.log10(x.reduce((p, v) => Math.max(p, Math.abs(v)), 0) + 1e-12);
let peakOf: (note: string, velocity: number, tr909?: unknown) => Promise<number>;

beforeAll(async () => {
  installRealWebAudio();
  servePublicToFetch();
  const Tone = await import('tone');
  const { createTR909Instrument } = await import('../createTR909Instrument');
  const { preloadTR909Resources } = await import('../TR909Synth');
  peakOf = async (note, velocity, tr909) => {
    const ctx = new OfflineAudioContext(1, SR / 2, SR);
    Tone.setContext(ctx as never);
    await preloadTR909Resources(ctx as never);
    const inst = createTR909Instrument({ id: 1, name: '909', type: 'synth', synthType: 'TR909', volume: 0, tr909 } as never);
    inst.connect(ctx.destination as never);
    (inst as unknown as { triggerAttack(n: string, t: number, v: number): void }).triggerAttack(note, 0.05, velocity);
    return peakDb((await ctx.startRendering()).getChannelData(0));
  };
});

describe('TR-909 note velocity', () => {
  it.each(['C4', 'C#4', 'D4', 'D#4', 'E4', 'G4', 'A4'])('%s at volume 21 of 64 is about 10 dB down, not 21', async (note) => {
    const drop = (await peakOf(note, 21 / 64)) - (await peakOf(note, 1));
    expect(drop).toBeGreaterThan(-12);
    expect(drop).toBeLessThan(-8);
  });

  it('velocity 0 is silent and the LEVEL knob keeps its own curve', async () => {
    expect(await peakOf('D4', 0)).toBeLessThan(-100);
    const drop = (await peakOf('D4', 1, { closedHat: { level: 50 } })) - (await peakOf('D4', 1));
    expect(drop).toBeGreaterThan(-13.5);
    expect(drop).toBeLessThan(-10.5);
  });
});
