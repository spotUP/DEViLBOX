/** The V2's oscillators sound an octave below the MIDI note, so a V2 instrument played C4 as C3. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => context,
}));
import { cents, context, installRig, now, pitchOf, RATE, render, rms } from './ronanRig';
import { V2Synth } from '../V2Synth';
import { V2RonanSynth } from '../V2RonanSynth';
import { DEFAULT_V2, NEW_V2_SPEECH } from '@/types/instrument/defaults';

let synth: V2Synth;
const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);
const start = async (made: V2Synth): Promise<void> => {
  synth = made;
  await synth.ready();
};
/** An octave too low is outside the search range of pitchOf, so look around both. */
const heard = (x: Float32Array, note: number): number => {
  const at = x.subarray(Math.round(0.3 * RATE));
  const power = (f: number): number => {
    let re = 0, im = 0;
    for (let i = 0; i < 24000; i++) { re += at[i] * Math.cos((2 * Math.PI * f * i) / RATE); im += at[i] * Math.sin((2 * Math.PI * f * i) / RATE); }
    return re * re + im * im;
  };
  const low = hz(note) / 2;
  return pitchOf(at, power(low) > power(low * 2) * 0.1 ? low : low * 2);
};

beforeAll(installRig);
afterEach(() => synth?.dispose());

describe('a V2 instrument sounds at the note in the pattern', () => {
  it.each([[60, 261.63], [69, 440], ['C4', 261.63]] as const)('note %s gives %s Hz', async (note, want) => {
    await start(new V2Synth());
    synth.applyConfig(DEFAULT_V2); // one saw oscillator, no transpose
    synth.triggerAttack(note, now());
    const x = await render(1);
    expect(rms(x)).toBeGreaterThan(0.001);
    const got = heard(x, typeof note === 'string' ? 60 : note);
    expect(Math.abs(cents(got, want))).toBeLessThan(5);
  });

  it('a held note keeps its pitch when a knob is turned, and still ends with its own key', async () => {
    await start(new V2Synth());
    synth.applyConfig(DEFAULT_V2);
    synth.triggerAttack('C4', now());
    await render(0.2);
    synth.applyConfig({ ...DEFAULT_V2, osc1: { ...DEFAULT_V2.osc1, level: 100 } });
    expect(Math.abs(cents(heard(await render(1), 60), hz(60)))).toBeLessThan(5);
    synth.triggerRelease('C4', now());
    await render(2);
    expect(rms(await render(0.2))).toBeLessThan(0.0001);
  });

  it('the speech voice, on the same engine, sings at the note too', async () => {
    await start(new V2RonanSynth({ ...NEW_V2_SPEECH, text: 'la' }));
    synth.triggerAttack(60, now());
    const x = await render(1.4);
    expect(Math.abs(cents(pitchOf(x.subarray(Math.round(0.8 * RATE)), hz(60)), hz(60)))).toBeLessThan(40);
  });
});
