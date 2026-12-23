import { describe, expect, it } from 'vitest';
import type { InstrumentModulators, LfoSource, StepsSource } from '@typedefs/instrument/modulators';
import { lfoValue, modulatedValue, modulationOffset, modulationTravel, modulatorOutput, sourceCyclesPerSecond } from '../modulationSum';

const lfo: LfoSource = { id: 'lfo1', kind: 'lfo', name: 'LFO 1', shape: 'sine', sync: '1/8', rateHz: 3 };
const steps: StepsSource = { id: 'steps1', kind: 'steps', name: 'Steps 1', steps: [1, 0, 0.5], sync: 'free', rateHz: 4 };

describe('modulation sum', () => {
  it('runs at the length of the note, or at its own rate when free', () => {
    expect(sourceCyclesPerSecond(lfo, 120)).toBe(4); // eight notes of 1/8 in the two seconds of a bar
    expect(sourceCyclesPerSecond({ ...lfo, sync: 'free' }, 120)).toBe(3);
  });

  it('gives every shape its own swing', () => {
    const at = (shape: LfoSource['shape']) => [0, 0.25, 0.5, 0.75].map((x) => Math.round(lfoValue(shape, x + 7) * 100) / 100 + 0);
    expect(at('sine')).toEqual([0, 1, 0, -1]);
    expect(at('triangle')).toEqual([0, 1, 0, -1]);
    expect(at('saw')).toEqual([1, 0.5, 0, -0.5]);
    expect(at('square')).toEqual([1, 1, -1, -1]);
    expect(lfoValue('sampleHold', 2.1)).toBe(lfoValue('sampleHold', 2.9));
    expect(lfoValue('sampleHold', 2)).not.toBe(lfoValue('sampleHold', 3));
  });

  it('steps hold their level and come round again; an envelope rises and falls once', () => {
    expect([0, 0.9, 1, 2, 3].map((c) => modulatorOutput(steps, c, null))).toEqual([1, 1, 0, 0.5, 1]);
    const env = { id: 'e', kind: 'envelope', name: 'Envelope', attackMs: 10, decayMs: 100 } as const;
    expect([null, 0, 5, 10, 60, 110, 500].map((ms) => modulatorOutput(env, 0, ms))).toEqual([0, 0, 0.5, 1, 0.5, 0, 0]);
  });

  it('adds what every source gives, both ways, inside the knob', () => {
    const m: InstrumentModulators = {
      sources: [{ id: 'macro1', kind: 'macro', name: 'Macro 1', value: 0.5 }, steps, lfo],
      routes: [
        { sourceId: 'macro1', parameter: 'a', amount: -0.6 }, { sourceId: 'steps1', parameter: 'a', amount: 0.2 },
        { sourceId: 'gone', parameter: 'a', amount: 1 }, { sourceId: 'lfo1', parameter: 'b', amount: 0.5 },
        { sourceId: 'macro1', parameter: 'macro.macro2', amount: 1 }, { sourceId: 'lfo1', parameter: 'macro.macro1', amount: 0.25 },
      ],
    };
    const out = (s: { id: string }) => (s.id === 'macro1' ? 0.5 : 1);
    expect(modulationOffset(m, 'a', out)).toBeCloseTo(-0.1);
    expect(modulationOffset(m, 'macro.macro2', out)).toBe(0);
    expect(modulatedValue(0.9, 0.5)).toBe(1);
    expect(modulatedValue(0.1, -0.5)).toBe(0);
    expect(modulationTravel(m, 'b', 0.8, () => 0.5)).toEqual({ low: expect.closeTo(0.3), high: 1 });
    // macro 1 itself swings 0.25 to 0.75, turned round by its amount; the steps add 0 to 0.2
    expect(modulationTravel(m, 'a', 0.6, () => 0.5)).toEqual({ low: expect.closeTo(0.15), high: expect.closeTo(0.65) });
  });
});
