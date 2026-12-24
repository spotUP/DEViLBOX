/**
 * Regression 2026-12-24: the filter envelope release of the Wavetable synth had no reader, so the filter stayed open
 * for the whole tail of a note. Rendered offline with real Web Audio, no device opened.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

type Synth = import('../WavetableSynth').WavetableSynth;
const RATE = 44100;
let play: (release: number, keys: (synth: Synth) => void, at?: [number, (synth: Synth) => void]) => Promise<Float32Array>;

beforeAll(async () => {
  installRealWebAudio();
  const { setDevilboxAudioContext } = await import('@/utils/audio-context');
  const { WavetableSynth } = await import('../WavetableSynth');
  const { DEFAULT_WAVETABLE } = await import('@/types/instrument/defaults');
  play = async (release, keys, at) => {
    const context = new OfflineAudioContext(1, Math.floor(1.4 * RATE), RATE);
    setDevilboxAudioContext(context as unknown as AudioContext);
    const synth = new WavetableSynth({
      ...DEFAULT_WAVETABLE,
      envelope: { attack: 5, decay: 10, sustain: 100, release: 3000 },
      filter: { type: 'lowpass', cutoff: 200, resonance: 10, envelopeAmount: 60 },
      filterEnvelope: { attack: 5, decay: 10, sustain: 100, release },
    });
    synth.output.connect(context.destination);
    keys(synth);
    if (at) void context.suspend(at[0]).then(() => { at[1](synth); return context.resume(); });
    return (await context.startRendering()).getChannelData(0).slice();
  };
}, 300000);

/** Share of fast change in the sound from `from` to `to` seconds: high while the filter is open. */
function brightness(a: Float32Array, from: number, to: number): number {
  let fast = 0;
  let all = 0;
  for (let i = Math.floor(from * RATE); i < to * RATE; i++) { fast += (a[i] - a[i - 1]) ** 2; all += a[i] ** 2; }
  expect(all).toBeGreaterThan(1e-3);
  return fast / all;
}

describe('Wavetable filter envelope release', () => {
  const ahead = (synth: Synth): void => synth.triggerAttackRelease('A3', 0.4, 0.05, 1);

  it('closes the filter over its time, for a note scheduled ahead and for a key let go', async () => {
    const live: [number, (synth: Synth) => void] = [0.45, (synth) => synth.triggerRelease('A3')];
    for (const [keys, at] of [[ahead, undefined], [(s: Synth) => s.triggerAttack('A3', 0.05, 1), live]] as const) {
      const short = await play(50, keys, at as typeof live | undefined);
      const long = await play(3000, keys, at as typeof live | undefined);
      const held = brightness(short, 0.2, 0.4);
      expect(brightness(short, 0.6, 0.9)).toBeLessThan(held / 5);
      expect(brightness(long, 0.6, 0.9)).toBeGreaterThan(brightness(short, 0.6, 0.9) * 3);
    }
  }, 60000);

  it('stays open while another key is held', async () => {
    const out = await play(50, (synth) => {
      synth.triggerAttack('A3', 0.05, 1);
      synth.triggerAttack('E4', 0.05, 1);
      synth.triggerRelease('A3', 0.45);
    });
    expect(brightness(out, 0.6, 0.9)).toBeGreaterThan(brightness(out, 0.2, 0.4) / 2);
  }, 60000);

  it('still closes when a filter knob is turned before a release that was scheduled ahead', async () => {
    const out = await play(50, ahead, [0.3, (synth) => synth.applyConfig({ filter: { type: 'lowpass', cutoff: 250, resonance: 10, envelopeAmount: 60 } })]);
    expect(brightness(out, 0.35, 0.44)).toBeGreaterThan(brightness(out, 0.6, 0.9) * 5);
  }, 60000);
});
