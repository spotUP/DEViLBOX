/**
 * Regression: a slide that ran when the song stopped, or when its channel changed instrument, stayed on the synth, and
 * the synth's next note started bent. SynthEffectProcessor forgot the pitch it had sent, though the synth kept it.
 */
import { describe, expect, it } from 'vitest';
import { SynthEffectProcessor, type EffectPatternCell, type SynthEffectDeps } from '../SynthEffectProcessor';

const C4 = 261.6256;
const TICK = 2.5 / 125;
const cell = (instrument: number, effTyp = 0, eff = 0): EffectPatternCell =>
  ({ note: instrument ? 49 : 0, instrument, effTyp, eff, volume: 0 });

function player(rows: EffectPatternCell[]) {
  const pitch = new Map<number, number>();
  let playing = 0;
  const deps: SynthEffectDeps = {
    getReplacedInstruments: () => new Set([1, 2]),
    getPatternCell: (_ch, r) => rows[r] ?? null,
    getChannelCount: () => 1,
    getEditorMode: () => 'classic',
    getInstrumentDefaultVolume: () => 64,
    noteVolumeIsVelocity: () => false,
    applySynthFrequency: (id, freq) => { pitch.set(id, freq); },
    setChannelGain: () => {},
    setChannelPan: () => {},
    getChannelBaseFrequency: () => C4,
    getChannelInstrumentId: () => playing,
    retriggerNote: () => {},
    triggerDelayedNote: () => {},
  };
  const fx = new SynthEffectProcessor(deps);
  let t = 0;
  const play = (from: number, to: number) => {
    for (let row = from; row <= to; row++, t += 6 * TICK) {
      playing = rows[row].instrument || playing;
      for (let tick = 0; tick < 6; tick++) fx.process(t + tick * TICK + TICK / 2, row, 0, 6, 125);
    }
  };
  return { fx, pitch, play };
}

describe('SynthEffectProcessor returns the pitch a synth still holds', () => {
  it('on the first note after stop and play', () => {
    const { fx, pitch, play } = player([cell(1), cell(0, 1, 0x20), cell(1)]);
    play(0, 1);
    expect(pitch.get(1)).toBeGreaterThan(C4 * 1.01);
    fx.reset();
    play(2, 2);
    expect(pitch.get(1)).toBe(C4);
  });

  it('on the next note of an instrument the channel left mid-slide', () => {
    const { pitch, play } = player([cell(1), cell(0, 1, 0x20), cell(2), cell(1)]);
    play(0, 2);
    expect(pitch.get(1)).toBeGreaterThan(C4 * 1.01);
    play(3, 3);
    expect(pitch.get(1)).toBe(C4);
  });
});
