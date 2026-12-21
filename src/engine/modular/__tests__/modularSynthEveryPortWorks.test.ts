/** Symptom: many inputs and knobs of the modular synth did nothing, so no FM, no pulse width sweep, no Sample and Hold. */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { audioLoadsSettled, installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import type { ModularPatchConfig } from '@/types/modular';
import { build as buildRig, cable, level, only, peak, pitch, RATE } from './modularRig';

beforeAll(installRealWebAudio);
beforeEach(() => resolveWorkletsFromPublic());

/** The rig, with the engine's worklet up: an offline render is over before a late one would arrive. */
async function build(config: ModularPatchConfig, seconds = 1, listenTo?: string) {
  const rig = await buildRig(config, seconds, listenTo);
  await audioLoadsSettled();
  return rig;
}

const at = (samples: Float32Array, time: number): number => samples[Math.round(time * RATE)];
/** Number of times the signal steps up through `threshold`. */
const rises = (samples: Float32Array, threshold: number): number =>
  samples.reduce((n, v, i) => n + Number(i > 0 && v >= threshold && samples[i - 1] < threshold), 0);

/** The Output module sits at centre pan: one channel of it carries this much of the signal. */
const CENTRE = Math.SQRT1_2;

const SINE = { waveform: 0 };
const A4 = 440;
const NOTE_A4 = 69;

describe('oscillator', () => {
  it('one oscillator into the fm port of another adds side tones and keeps the pitch', async () => {
    const { synth, render } = await build(only(
      [['car', 'VCO', SINE], ['mod', 'VCO', SINE], ['out', 'Output']],
      [cable('mod.output', 'car.fm', 0.25), cable('car.output', 'out.input')],
    ));
    synth.triggerAttack(NOTE_A4, 0);
    const sound = await render();
    // sin(wt + 1 - cos(wt)), index 1 at equal pitch: a Fourier sum gives 0.725 at the note and 0.449 an octave up.
    expect(level(sound, A4)).toBeCloseTo(0.725 * CENTRE, 1);
    expect(level(sound, 2 * A4)).toBeCloseTo(0.449 * CENTRE, 1);
  });

  it('an oscillator into its own fm port still sounds, with overtones', async () => {
    const { synth, render } = await build(only(
      [['vco', 'VCO', SINE], ['out', 'Output']],
      [cable('vco.output', 'vco.fm', 0.1), cable('vco.output', 'out.input')],
    ));
    synth.triggerAttack(45, 0);
    const sound = await render();
    expect(peak(sound, 0.5)).toBeGreaterThan(0.9 * CENTRE);
    expect(level(sound, 2 * pitch(sound))).toBeGreaterThan(0.05);
  });

  const square = (amount?: number, parameters = {}) => only(
    [['midi', 'MIDIIn'], ['vco', 'VCO', { waveform: 2, ...parameters }], ['out', 'Output']],
    [cable('vco.output', 'out.input'), ...(amount === undefined ? [] : [cable('midi.velocity', 'vco.pwm', amount)])],
  );
  it.each([[0.25, 0.75], [-0.3, 0.2]])('a cable of %f into pwm moves the pulse width to %f', async (amount, width) => {
    const { synth, render } = await build(square(amount));
    synth.triggerAttack(45, 0);
    const sound = (await render()).subarray(RATE / 2);
    expect(sound.filter((v) => v > 0).length / sound.length).toBeCloseTo(width, 2);
    expect(Math.abs(sound.reduce((sum, v) => sum + v, 0) / sound.length)).toBeLessThan(0.02);
  });
  it('plugging a cable into pwm keeps the loudness and pitch of the square', async () => {
    const heard = [];
    for (const amount of [undefined, 0]) {
      const { synth, render } = await build(square(amount));
      synth.triggerAttack(NOTE_A4, 0);
      heard.push(level(await render(), A4));
    }
    expect(heard[1] / heard[0]).toBeGreaterThan(0.85);
    expect(heard[1] / heard[0]).toBeLessThan(1.15);
  });
});

describe('filter and amplifier', () => {
  it('key tracking opens the filter with the key', async () => {
    const heard = async (keyTracking: number, note: number) => {
      const { synth, render } = await build(only(
        [['vco', 'VCO', SINE], ['vcf', 'VCF', { cutoff: 262, resonance: 0, keyTracking }], ['out', 'Output']],
        [cable('vco.output', 'vcf.input'), cable('vcf.output', 'out.input')],
      ));
      synth.triggerAttack(note, 0);
      return peak(await render(), 0.5);
    };
    const middle = await heard(0, 60);
    expect(await heard(1, 60)).toBeCloseTo(middle, 2);
    expect(await heard(1, 84)).toBeCloseTo(middle, 1); // same place on the slope two octaves up
    expect(await heard(0, 84)).toBeLessThan(middle / 5);
  });

  it('turning the amplifier bias down while a note sounds makes it quiet', async () => {
    const { synth, ctx, render } = await build(only(
      [['vco', 'VCO', SINE], ['vca', 'VCA', { bias: 1 }], ['out', 'Output']],
      [cable('vco.output', 'vca.input'), cable('vca.output', 'out.input')],
    ));
    synth.triggerAttack(NOTE_A4, 0);
    void ctx.suspend(0.5).then(() => { synth.set('vca.bias', 0.25); return ctx.resume(); });
    const sound = await render();
    expect(peak(sound, 0.2, 0.4)).toBeCloseTo(CENTRE, 2);
    expect(peak(sound, 0.6)).toBeCloseTo(0.25 * CENTRE, 2);
  });
});

describe('MIDI In', () => {
  it('velocity follows the key, gate is high while any key is held', async () => {
    const play = async (port: string) => {
      const { synth, render } = await build(only([['midi', 'MIDIIn']], [], 2), 1, port);
      synth.triggerAttack(60, 0.1, 0.4);
      synth.triggerAttack(64, 0.3, 0.8);
      synth.triggerRelease(60, 0.5);
      synth.triggerRelease(64, 0.7);
      return render();
    };
    const velocity = await play('midi.velocity');
    expect([0.05, 0.2, 0.4].map((t) => at(velocity, t))).toEqual([1, 0.4, 0.8].map((v) => expect.closeTo(v, 5)));
    const gate = await play('midi.gate');
    expect([0.05, 0.2, 0.4, 0.6, 0.8].map((t) => at(gate, t))).toEqual([0, 1, 1, 1, 0]);
  });
});

describe('envelope', () => {
  const env = { attack: 0.01, decay: 0.05, sustain: 0.5, release: 0.02 };
  const clocked = (port: string, parameters: Record<string, number>) => build(only(
    [['clock', 'LFO', { waveform: 2, rate: 4, depth: 1 }], ['env', 'ADSR', parameters]],
    [cable('clock.output', `env.${port}`)],
  ), 2, 'env.output');

  it('a clock in the gate input opens and closes it while the key is held', async () => {
    const { synth, render } = await clocked('gate', env);
    synth.triggerAttack(60, 1);
    synth.triggerRelease(60, 1.8);
    const out = await render();
    expect(peak(out, 0, 0.99)).toBe(0);
    expect(rises(out, 0.9)).toBe(4);
    expect(at(out, 1.1)).toBeCloseTo(0.5, 2);
    expect(at(out, 1.2)).toBeCloseTo(0, 2);
    expect(peak(out, 1.85)).toBe(0);
  });

  it('a clock in the retrigger input starts it again on every tick', async () => {
    const { synth, render } = await clocked('retrigger', { ...env, sustain: 0 });
    synth.triggerAttack(60, 1.05);
    const out = await render();
    expect(rises(out, 0.9)).toBe(4); // the key, then 1.25, 1.5 and 1.75
  });

  it('the gate of the key gives the same envelope as no cable', async () => {
    const play = async (connections: ModularPatchConfig['connections']) => {
      const { synth, ctx, render } = await build(only([['midi', 'MIDIIn'], ['env', 'ADSR', env]], connections), 1, 'env.output');
      synth.triggerAttack(60, 0.1, 0.6);
      void ctx.suspend(0.5).then(() => { synth.triggerRelease(60, ctx.currentTime); return ctx.resume(); });
      return render();
    };
    const [plain, gated] = [await play([]), await play([cable('midi.gate', 'env.gate')])];
    for (const t of [0.05, 0.105, 0.13, 0.3, 0.45, 0.51, 0.6]) expect(at(gated, t)).toBeCloseTo(at(plain, t), 2);
  });
});

describe('LFO', () => {
  it.each([[0, 'sine'], [1, 'saw'], [2, 'square'], [3, 'triangle']])('sync starts the wave again on every tick (%i, %s)', async (waveform) => {
    const { render } = await build(only(
      [['clock', 'LFO', { waveform: 2, rate: 4, depth: 1 }], ['lfo', 'LFO', { waveform, rate: 1, depth: 1 }]],
      [cable('clock.output', 'lfo.sync')],
    ), 2, 'lfo.output');
    const out = await render();
    // A 1 Hz wave restarted every quarter second never leaves its first quarter.
    const quarterEnd = [1, 0.5, 1, 1][waveform];
    for (const tick of [0.5, 0.75, 1]) {
      expect(at(out, tick + 0.24)).toBeCloseTo(quarterEnd, 1);
      if (waveform !== 2) expect(at(out, tick + 0.005)).toBeCloseTo(0, 1);
    }
  });

  it('a rate cable still works when sync is plugged in', async () => {
    const { render } = await build(only(
      [['midi', 'MIDIIn'], ['lfo', 'LFO', { rate: 20 }]],
      [cable('midi.velocity', 'lfo.rate'), cable('midi.gate', 'lfo.sync')],
    ), 1, 'lfo.output');
    expect(pitch(await render(), 0, 1)).toBeCloseTo(21, -1);
  });
});

describe('Sample and Hold', () => {
  const hold = (input: string, clock: string[], slew = 0) => build(only(
    [['midi', 'MIDIIn'], ['noise', 'Noise'], ['ramp', 'LFO', { waveform: 1, rate: 0.25, depth: 1 }],
      ['clock', 'LFO', { waveform: 2, rate: 8, depth: 1 }], ['hold', 'SampleHold', { slew }]],
    [cable(input, 'hold.input'), ...clock.map((from) => cable(from, 'hold.clock'))],
  ), 1, 'hold.output');

  it('noise and a clock give a new random step on every tick', async () => {
    const out = await (await hold('noise.output', ['clock.output'])).render();
    const changes = out.reduce((n, v, i) => n + Number(i > 0 && v !== out[i - 1]), 0);
    expect(changes).toBeGreaterThanOrEqual(7);
    expect(changes).toBeLessThanOrEqual(8);
  });

  it('without a clock cable every key press takes a sample', async () => {
    const { synth, render } = await hold('ramp.output', []);
    synth.triggerAttack(60, 0.2);
    synth.triggerAttack(60, 0.6);
    const out = await render();
    expect([0.1, 0.4, 0.9].map((t) => at(out, t))).toEqual([0, 0.1, 0.3].map((v) => expect.closeTo(v, 2)));
  });

  it('slew glides to the new value', async () => {
    const { synth, render } = await hold('midi.velocity', [], 0.4);
    synth.triggerAttack(60, 0.2);
    const out = await render();
    expect([0.4, 0.7].map((t) => at(out, t))).toEqual([0.5, 1].map((v) => expect.closeTo(v, 1)));
  });
});

describe('cables between kinds of ports', () => {
  it.each([['another sound', 'key.output'], ['a control signal', 'midi.velocity']])('the compressor ducks under %s in the sidechain, which is not heard itself', async (_name, key) => {
    const heard = async (connections: ModularPatchConfig['connections']) => {
      const { synth, render } = await build(only(
        [['midi', 'MIDIIn'], ['vco', 'VCO', SINE], ['key', 'VCO', { waveform: 0, octave: 1 }],
          ['comp', 'Compressor', { threshold: 0.6, ratio: 1 }], ['out', 'Output']],
        [cable('vco.output', 'comp.input', 0.05), cable('comp.output', 'out.input'), ...connections],
      ));
      synth.triggerAttack(NOTE_A4, 0);
      return render();
    };
    const [open, ducked] = [await heard([]), await heard([cable(key, 'comp.sidechain')])];
    expect(level(ducked, A4)).toBeLessThan(level(open, A4) / 4);
    expect(level(ducked, A4)).toBeGreaterThan(0);
    expect(level(ducked, 2 * A4)).toBeLessThan(0.002);
  });

  it('a control signal passes through an audio input', async () => {
    const { synth, render } = await build(only(
      [['midi', 'MIDIIn'], ['vco', 'VCO', SINE], ['ring', 'RingModulator', { internalOsc: 0, mix: 1 }], ['out', 'Output']],
      [cable('vco.output', 'ring.carrier'), cable('midi.velocity', 'ring.modulator', 0.5), cable('ring.output', 'out.input')],
    ));
    synth.triggerAttack(NOTE_A4, 0);
    expect(peak(await render(), 0.5)).toBeCloseTo(0.5 * CENTRE, 2);
  });
});
