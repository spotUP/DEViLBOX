/**
 * A key played while the engine is still being fetched. The two tests of the app for this (firstKeyOnALoadingSynthSounds,
 * keyOffInSameBlockEnds) listen to worklets, and TinySynth has none: here its real sound is measured.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

const audio = vi.hoisted(() => ({ context: null as unknown }));
vi.mock('@/utils/audio-context', async (original) => ({ ...(await original<object>()), getDevilboxAudioContext: () => audio.context }));
import { TinySynth } from '../TinySynth';

const RATE = 44100;
beforeAll(() => { installRealWebAudio(); });

const rms = (x: Float32Array, from: number, to: number): number => {
  const part = x.subarray(from * RATE, to * RATE);
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
};
async function played(keys: (synth: TinySynth) => void): Promise<Float32Array> {
  const context = new OfflineAudioContext(2, 2 * RATE, RATE);
  audio.context = context;
  const synth = new TinySynth();
  synth.output.connect(context.destination);
  keys(synth);
  await synth.ensureInitialized();
  return (await context.startRendering()).getChannelData(0);
}

it('a held key sounds once the engine is there', async () => {
  const x = await played((s) => s.triggerAttack('C4'));
  expect(rms(x, 0.1, 0.5)).toBeGreaterThan(0.05);
});

it('a tapped key sounds, then ends', async () => {
  const x = await played((s) => s.triggerAttack('C4').triggerRelease('C4'));
  expect(rms(x, 0, 0.1)).toBeGreaterThan(0.02);
  expect(rms(x, 1.7, 2)).toBeLessThan(1e-4);
});

it('Stop takes a waiting key back', async () => {
  const x = await played((s) => s.triggerAttack('C4').triggerRelease());
  expect(rms(x, 0, 2)).toBe(0);
});

it('a synth thrown away while it loads makes nothing', async () => {
  const x = await played((s) => { s.triggerAttack('C4'); s.dispose(); });
  expect(rms(x, 0, 2)).toBe(0);
});
