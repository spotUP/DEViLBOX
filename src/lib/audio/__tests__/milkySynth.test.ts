/**
 * MilkySynth port: measures the rendered audio of each of the four synths, the loop each sets, the
 * preset text in both directions, and that every parameter reaches the sound.
 */
import { describe, it, expect } from 'vitest';
import {
  MILKY_SYNTHS, MILKY_PRESETS, MILKY_PARAM_MAX, defaultMilkyPatch, exportMilkyPatch, importMilkyPatch, renderMilkySynth,
  type MilkyPatch,
} from '../milkySynth';

const peak = (pcm: Float32Array) => pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const differs = (a: Float32Array, b: Float32Array) => a.length !== b.length || a.some((v, i) => v !== b[i]);
const render = (patch: MilkyPatch) => renderMilkySynth(patch, 1234)!;
const withValue = (patch: MilkyPatch, label: string, value: number): MilkyPatch => {
  const i = MILKY_SYNTHS[patch.synth].params.findIndex((q) => q.label === label);
  if (i < 0) throw new Error(`no parameter ${label}`);
  return { ...patch, values: patch.values.map((v, j) => (j === i ? value : v)) };
};
/** Zero crossings upward: the number of periods in a clean cycle. */
const risingCrossings = (pcm: Float32Array) => pcm.reduce((n, v, i) => n + (i > 0 && pcm[i - 1] < 0 && v >= 0 ? 1 : 0), 0);

describe('MilkySynth tables', () => {
  it('has the four synths with the slider counts of Synths.cpp (less the synth selector)', () => {
    expect(MILKY_SYNTHS.map((s) => [s.name, s.params.length])).toEqual([['FM', 22], ['Cycle', 7], ['Sonant', 22], ['UNZ', 20]]);
    for (const s of MILKY_SYNTHS) for (const q of s.params) {
      expect(q.max).toBeLessThanOrEqual(MILKY_PARAM_MAX);
      if (q.options) expect(q.options.length, `${s.name} ${q.label}`).toBe(q.max - q.min + 1);
    }
  });

  it('has the 47 factory presets, each a loadable text that exports back unchanged', () => {
    expect(MILKY_PRESETS.length).toBe(47);
    for (const { text } of MILKY_PRESETS) {
      const patch = importMilkyPatch(text);
      expect(patch, text).not.toBeNull();
      const count = MILKY_SYNTHS[patch!.synth].params.length;
      // the characters that carry parameters survive the round trip (the rest is padding)
      expect(exportMilkyPatch(patch!).slice(0, 3 + count)).toBe(text.slice(0, 3 + count));
      expect(exportMilkyPatch(patch!).length).toBe(32);
    }
    expect(importMilkyPatch('My Sample')).toBeNull();
    expect(importMilkyPatch('M1)8n)(/()')).toEqual({ synth: 1, values: [16, 70, 1, 0, 7, 0, 1] });
  });

  it('renders every factory preset to sound, except none', () => {
    for (const { name, text } of MILKY_PRESETS) {
      const out = render(importMilkyPatch(text)!);
      expect(out.pcm.length, name).toBeGreaterThan(0);
      expect(peak(out.pcm), `${name} ${text}`).toBeGreaterThan(0.01);
    }
  });
});

describe('Cycle', () => {
  const base = defaultMilkyPatch(1);
  it('renders 100 frames with a loop over them, one more period per Multiply step', () => {
    const one = render(withValue(base, 'Multiply', 0));
    expect(one.pcm.length).toBe(100);
    expect(one.loop).toBe('forward');
    expect(risingCrossings(one.pcm)).toBe(0); // one period starting at 0: no upward crossing inside
    expect(risingCrossings(render(withValue(base, 'Multiply', 3)).pcm)).toBe(3);
    expect(render(withValue(base, 'Loop Type', 2)).loop).toBe('pingpong');
  });
  it('follows Volume, and every wave type gives a different cycle', () => {
    expect(peak(render(withValue(base, 'Volume', 20)).pcm)).toBeLessThan(peak(render(withValue(base, 'Volume', 43)).pcm) * 0.6);
    const cycles = Array.from({ length: 9 }, (_, i) => render(withValue(base, 'Wave Type', i + 1)).pcm.join(','));
    expect(new Set(cycles).size).toBe(9);
  });
});

describe('every parameter reaches the sound', () => {
  for (const synth of MILKY_SYNTHS) {
    it(synth.name, () => {
      // presets with reverb, delay and noise on, so no parameter is masked by a switched-off stage
      const start: Record<string, MilkyPatch> = {
        // Algorithm 1: with Algorithm 0 and Ring the source runs the modulator at mf * 4 / 44100 Hz (Synths.cpp:406),
        // its sine stays under 0.002 for the whole render and the product is near silence, in MilkyTracker too
        FM: { synth: 0, values: [27, 2, 5, 7, 9, 1, 24, 1, 80, 49, 1, 79, 3, 40, 15, 11, 30, 10, 20, 30, 40, 1] },
        Cycle: { synth: 1, values: [43, 70, 1, 1, 3, 5, 1] },
        Sonant: { synth: 2, values: [43, 5, 30, 20, 10, 5, 0, 3, 3, 3, 3, 2, 43, 43, 3, 28, 39, 1, 0, 8, 32, 2] },
        UNZ: { synth: 3, values: [57, 51, 84, 79, 52, 68, 12, 66, 30, 61, 25, 30, 10, 10, 20, 50, 10, 5, 5, 10] },
      };
      // rows the source computes but that cannot change this render: named, with the reason
      const inert = new Set([
        'Sonant LFO Frequency', // row length is 0 in the source, so the LFO phase never advances
      ]);
      const basePatch = start[synth.name];
      const baseOut = render(basePatch);
      expect(peak(baseOut.pcm)).toBeGreaterThan(0.01);
      synth.params.forEach((q, i) => {
        const other = basePatch.values[i] === q.max ? q.min : q.max;
        const out = render({ ...basePatch, values: basePatch.values.map((v, j) => (j === i ? other : v)) });
        const key = `${synth.name} ${q.label}`;
        if (inert.has(key)) expect(differs(out.pcm, baseOut.pcm) || out.loop !== baseOut.loop, key).toBe(false);
        else expect(differs(out.pcm, baseOut.pcm) || out.loop !== baseOut.loop, key).toBe(true);
      });
    });
  }
});

describe('FM', () => {
  const base = { synth: 0, values: [27, 2, 0, 7, 9, 0, 24, 1, 80, 49, 1, 79, 3, 40, 15, 11, 0, 10, 0, 0, 0, 0] };
  it('is Size sixths of a second long and each fold halves it', () => {
    expect(render(base).pcm.length).toBe(7350 * 2);
    expect(render(base).loop).toBe('off');
    const folded = render(withValue(base, 'Loop Type', 4));
    expect(folded.pcm.length).toBe(7350 * 2 / 4);
    expect(folded.loop).toBe('forward');
  });
  it('plays the carrier at the pitch of Carrier Frequency (plain sine, no modulation)', () => {
    // note 60 + 9 = A-4, 440 Hz; Modulation None, no transient, Feedback 0 keeps sin(x) close to x
    let patch = withValue(withValue(withValue(base, 'Carrier Frequency', 9), 'Modulation', 0), 'Transient', 0);
    patch = withValue(withValue(patch, 'Feedback', 0), 'Decay', 86);
    const out = render(patch).pcm;
    const seconds = out.length / 44100;
    expect(risingCrossings(out) / seconds).toBeGreaterThan(430);
    expect(risingCrossings(out) / seconds).toBeLessThan(450);
  });
});

describe('Sonant', () => {
  const base = defaultMilkyPatch(2);
  it('is attack + sustain + release frames long, and the single-note trigger is silent as in MilkyTracker', () => {
    const out = render(withValue(base, 'Spacetime', 0));
    expect(out.pcm.length).toBe(2 * Math.trunc(20000 * 67 / 86));
    expect(out.loop).toBe('pingpong');
    expect(peak(out.pcm)).toBeGreaterThan(0.05);
    expect(peak(render(withValue(base, 'Trigger Algorithm', 1)).pcm)).toBe(0);
  });
});

describe('UNZ', () => {
  it('renders a drum of Size length that starts loud and dies away, with no loop', () => {
    const out = render(defaultMilkyPatch(3));
    expect(out.pcm.length).toBe(Math.trunc(10000 * 51 / 86));
    expect(out.loop).toBe('off');
    const head = peak(out.pcm.subarray(0, 1000)), tail = peak(out.pcm.subarray(out.pcm.length - 500));
    expect(head).toBeGreaterThan(0.3);
    expect(tail).toBeLessThan(head * 0.5);
  });
  it('gives the same drum for the same seed and another for another seed when noise is on', () => {
    const noisy = withValue(defaultMilkyPatch(3), 'Noise', 40);
    expect(differs(renderMilkySynth(noisy, 1)!.pcm, renderMilkySynth(noisy, 1)!.pcm)).toBe(false);
    expect(differs(renderMilkySynth(noisy, 1)!.pcm, renderMilkySynth(noisy, 2)!.pcm)).toBe(true);
  });
});
