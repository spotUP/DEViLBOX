/** A filter envelope or LFO at full amount moved the cutoff by 100 Hz, too little to hear. */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { build, cable, level, only } from './modularRig';

beforeAll(() => { installRealWebAudio(); });

/** Level of a 2093 Hz sine behind a low pass filter; MIDI In velocity is a steady control signal of 1. */
async function through(cutoff: number, amount = 0): Promise<number> {
  const { synth, render } = await build(only(
    [['osc', 'VCO', { waveform: 0 }], ['f', 'VCF', { cutoff, resonance: 0 }], ['midi', 'MIDIIn'], ['out', 'Output', { level: 0.5 }]],
    [cable('osc.output', 'f.input'), cable('midi.velocity', 'f.cutoff', amount), cable('f.output', 'out.input')],
  ));
  synth.triggerAttack(96, 0);
  return level(await render(), 2093);
}

describe('a cable into the filter cutoff', () => {
  it.each([[100, 1, 3200], [400, 0.4, 1600], [3200, -1, 100], [1000, 0.2, 2000]])(
    'moves %i Hz at amount %f to %i Hz: five octaves for a full signal', async (cutoff, amount, heardAs) => {
      expect(await through(cutoff, amount) / await through(heardAs)).toBeCloseTo(1, 2);
    });

  it('keeps an open filter open and steady when it is pushed past its range', async () => {
    const open = await through(20000);
    expect(await through(20000, 1) / open).toBeCloseTo(1, 1);
    expect(await through(5000, 1) / open).toBeCloseTo(1, 1);
    expect(await through(20, -1)).toBeLessThan(0.001);
  });
});
