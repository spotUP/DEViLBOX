// @vitest-environment node
/**
 * Knobs that moved on the panel and left the sound alone: of the CZ-101 chip (UPD933) only the volume reached a
 * preset, and Pad and Bell were silent; the SN76477 lost its VCO knob, amplitude and inhibit switch at every key,
 * and its Siren was silent. The organ chip (TMS36XX) never decayed, and fine tuning, detune
 * and the master oscillator of the TIA and the Astrocade did nothing. Every knob is heard low and high, stored in a preset and turned on a held key, through
 * the real synth class, worklet and shipped WASM.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { AstrocadeSynth } from '@engine/astrocade/AstrocadeSynth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { SN76477Synth } from '@engine/sn76477/SN76477Synth';
import { TIASynth } from '@engine/tia/TIASynth';
import { TMS36XXSynth } from '@engine/tms36xx/TMS36XXSynth';
import { UPD933Synth } from '@engine/upd933/UPD933Synth';
import { type Chip, loudest, mockChipStart, peak, renderNotes, rms, RATE } from './chipPresetRender';

type Knobs = Record<string, number>;
interface Case { chip: Chip; programs: number; /** what a knob needs to be heard: chip mode, or a depth for a rate */ needs: Record<string, Knobs> }

const NOISE = { mixer_mode: 2, envelope_mode: 2 };
const CASES: Case[] = [
  { chip: { synthType: 'MAMEUPD933', stem: 'UPD933', make: () => new UPD933Synth() }, programs: 8,
    // An envelope that has arrived has no rate to turn: these start slowly enough to be on their way. The chip's
    // rates are exponential: 0.3 is half a minute to full level, silence in this one second; 0.6 is about one second
    needs: { dca_rate: { dca_rate: 0.6 }, dcw_rate: { dcw_rate: 0.3 }, dco_rate: { dco_depth: 1, dco_rate: 0.3 } } },
  { chip: { synthType: 'MAMESN76477', stem: 'SN76477', make: () => new SN76477Synth() }, programs: CHIP_SYNTH_DEFS.MAMESN76477.presetCount,
    needs: {
      vco_tune: { envelope_mode: 2 }, slf_freq: { mixer_mode: 1, envelope_mode: 2 },
      noise_freq: NOISE, noise_filter_freq: NOISE,
      decay_time: { envelope_mode: 1, one_shot_time: 0.2 }, one_shot_time: { envelope_mode: 1 },
      attack_time: { attack_time: 0.5 }, // VCO against every other VCO cycle: only a decay shorter than one cycle (3.8 ms at C-4) empties the skipped one
      envelope_mode: { attack_time: 0.001, decay_time: 0.002 },
    } },
  { chip: { synthType: 'MAMETMS36XX', stem: 'TMS36XX', make: () => new TMS36XXSynth() }, programs: 8, needs: {} },
  { chip: { synthType: 'MAMEAstrocade', stem: 'Astrocade', make: () => new AstrocadeSynth() }, programs: 8,
    needs: {
      vibrato_speed: { vibrato_depth: 40 }, noise_am: { noise_vol: 255 }, noise_vol: { noise_am: 1 }, noise_mod: { noise_vol: 255 },
    } },
  // Program 0 is the constant level, which has no pitch to tune. Mode 1 is the 4-bit noise counter: the reset has nothing to start in a pure tone
  { chip: { synthType: 'MAMETIA', stem: 'TIA', make: () => new TIASynth() }, programs: 16, needs: { audf_fine: { audc_mode: 4 }, detune: { audc_mode: 4 }, poly_reset: { audc_mode: 1 } } },
];

const both = (s: { left: Float32Array; right: Float32Array }) => Float32Array.from([...s.left, ...s.right]);
const change = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i])) / Math.max(rms(a), rms(b), 1e-9);
const KEY = [{ key: 'C-4', on: 0, off: 1 }];

/** Pitch by autocorrelation: the first lag about as good as the best one */
function pitch(sound: Float32Array): number {
  const raw = sound.subarray(24000, 31000);
  const middle = raw.reduce((sum, v) => sum + v, 0) / raw.length;
  const s = raw.map((v) => v - middle);
  const match: number[] = [];
  for (let lag = 40; lag < 1000; lag++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < 5000; i++) { ab += s[i] * s[i + lag]; aa += s[i] ** 2; bb += s[i + lag] ** 2; }
    match[lag] = ab / Math.sqrt(aa * bb || 1);
  }
  const best = Math.max(...match.slice(41));
  let lag = 41;
  while (!(match[lag] > 0.95 * best && match[lag] >= match[lag - 1] && match[lag] >= match[lag + 1])) lag++;
  return RATE / lag;
}

beforeAll(mockChipStart);

describe.each(CASES)('$chip.stem', ({ chip, programs, needs }) => {
  const { parameters } = CHIP_SYNTH_DEFS[chip.synthType];

  it.each(parameters.map((p) => [p.key, p] as const))('%s changes a preset and a held key', async (key, def) => {
    const base = { _program: 0, ...needs[key] };
    const [low, high] = [def.min!, def.max!];
    const stored = [low, high].map((v) => renderNotes(chip, { ...base, [key]: v }, KEY, 1));
    const from = await renderNotes(chip, base, KEY, 1);
    const turned = [low, high].map((value) => renderNotes(chip, base, KEY, 1, [{ knob: key, value, at: 0.05 }]));
    const [a, b, c, d] = (await Promise.all([...stored, ...turned])).map(both);
    expect(rms(both(from))).toBeGreaterThan(0.001);
    expect.soft(change(a, b), 'stored in the preset').toBeGreaterThan(0.05);
    expect.soft(change(c, d), 'turned on the held key').toBeGreaterThan(0.05);
  });

  it('no preset is silent or above full scale', async () => {
    const levels = [];
    for (let _program = 0; _program < programs; _program++) {
      const { left } = await renderNotes(chip, { _program }, KEY, 1);
      levels.push({ program: _program, level: loudest(left), peak: peak(left) });
    }
    console.log(chip.stem, JSON.stringify(levels));
    for (const { program, level, peak: top } of levels) {
      expect.soft(level, `program ${program}`).toBeGreaterThan(0.01);
      expect.soft(top, `program ${program}`).toBeLessThanOrEqual(1);
    }
  });
});

it('UPD933 plays C-4 in tune', async () => {
  const { left } = await renderNotes(CASES[0].chip, { _program: 3 }, KEY, 1);
  expect(Math.abs(1200 * Math.log2(pitch(left) / 261.63))).toBeLessThan(25);
});

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const held = async (chip: Chip, parameters: Knobs, key = 'C-4', turns: Parameters<typeof renderNotes>[4] = []) =>
  (await renderNotes(chip, parameters, [{ key, on: 0, off: 1 }], 1, turns)).left;
const chipOf = (stem: string) => CASES.find((c) => c.chip.stem === stem)!.chip;

/** Pitch from the first to the last upward crossing: finer than one sample per period, which is 37 cents at C-6 */
function tonePitch(s: Float32Array): number {
  const ups: number[] = [];
  for (let i = 4800; i < s.length; i++) if (s[i - 1] < 0 && s[i] >= 0) ups.push(i);
  return (ups.length - 1) * RATE / (ups[ups.length - 1] - ups[0]);
}

// C-2 to C-6, and B-5 and A-6, where half a cycle is far from a whole number of samples. The chip's formulas set no
// limit here (its resistor follows the key); far above, the half cycles are only a few samples long.
it.each([['C-2', 36], ['C-3', 48], ['C-4', 60], ['G-4', 67], ['C-5', 72], ['B-5', 83], ['C-6', 84], ['A-6', 93]])('SN76477 plays %s in tune', async (key, midi) => {
  const s = await held(chipOf('SN76477'), { _program: 0, mixer_mode: 0, envelope_mode: 2, vco_mode: 0 }, key);
  expect(Math.abs(cents(tonePitch(s), 440 * 2 ** ((midi - 69) / 12)))).toBeLessThan(25);
});

it('SN76477 stays in tune when its VCO mode is turned to the SLF and back on a held key', async () => {
  const s = await held(chipOf('SN76477'), { _program: 0, mixer_mode: 0, envelope_mode: 2, vco_mode: 0 }, 'C-4', [
    { knob: 'vco_mode', value: 1, at: 0.05 }, { knob: 'vco_mode', value: 0, at: 0.08 },
  ]);
  expect(Math.abs(cents(tonePitch(s), 261.63))).toBeLessThan(25);
});

/** Level around the middle of a stretch of the sound, in seconds */
const levelBetween = (s: Float32Array, from: number, to: number): number => {
  const part = s.subarray(Math.round(from * RATE), Math.round(to * RATE));
  const middle = part.reduce((sum, v) => sum + v, 0) / part.length;
  return Math.sqrt(part.reduce((sum, v) => sum + (v - middle) ** 2, 0) / part.length);
};
/** Upward crossings per second in a stretch of the sound */
const crossingsBetween = (s: Float32Array, from: number, to: number): number =>
  s.subarray(Math.round(from * RATE), Math.round(to * RATE)).reduce((n, v, i, a) => n + (i > 0 && a[i - 1] < 0 && v >= 0 ? 1 : 0), 0) / (to - from);

// Owner, 2026-12-26: "vco just clicks". The chip was right: with the envelope on the VCO it charges only half the
// time, and the panel's 0.1 s attack against 0.5 s decay took a quarter of a second to open, cut off at the key-up.
it('SN76477 sounds at once on a new instrument, in every envelope, mixer and VCO mode', async () => {
  const slow: string[] = [];
  for (let envelope_mode = 0; envelope_mode < 4; envelope_mode++) for (let mixer_mode = 0; mixer_mode < 7; mixer_mode++) for (let vco_mode = 0; vco_mode < 2; vco_mode++) for (const key of ['C-3', 'C-6']) {
    const { left } = await renderNotes(chipOf('SN76477'), { envelope_mode, mixer_mode, vco_mode }, [{ key, on: 0, off: 0.15 }], 0.2);
    const level = levelBetween(left, 0.03, 0.12);
    if (level < 0.25) slow.push(`envelope ${envelope_mode} mixer ${mixer_mode} vco ${vco_mode} ${key}: ${level.toFixed(3)}`);
  }
  expect(slow).toEqual([]);
}, 120000);

// Owner, 2026-12-26: "laser is flat". It was one decaying tone on the key.
it('SN76477 Laser falls to its key', async () => {
  const s = await held(chipOf('SN76477'), { _program: 1 });
  const [first, last] = [crossingsBetween(s, 0.005, 0.035), crossingsBetween(s, 0.15, 0.19)];
  expect(first).toBeGreaterThan(2 * last);
  expect(last).toBeGreaterThan(261.63);
  expect(last).toBeLessThan(1.5 * 261.63);
});

// The mixers with the SLF in them are silent for half its period: a 2 Hz UFO began every key with 0.26 s of nothing
it.each([0, 21, 22, 29])('SN76477 program %i sounds from the key-on', async (program) => {
  const s = await held(chipOf('SN76477'), { _program: program });
  expect(levelBetween(s, 0.005, 0.03)).toBeGreaterThan(0.1);
});

it('SN76477 plays a second hit when a key is played into a held one', async () => {
  const { left } = await renderNotes(chipOf('SN76477'), { _program: 1 }, [{ key: 'C-4', on: 0, off: 0.4 }, { key: 'E-4', on: 0.5, off: 0.9 }, { key: 'G-4', on: 0.9, off: 1.2 }], 1.3);
  expect(levelBetween(left, 0.52, 0.6)).toBeGreaterThan(0.25);
  const two = await renderNotes(chipOf('SN76477'), { _program: 1 }, [{ key: 'C-4', on: 0, off: 1 }, { key: 'E-4', on: 0.5, off: 1 }], 1.1);
  expect(levelBetween(two.left, 0.52, 0.6)).toBeGreaterThan(0.25);
});

// Owner, 2026-12-26: "presets mixed up?". A program set only some knobs, so duty, amplitude and the inhibit switch of
// the sound before stayed, and a preset picked after an edit was another sound, or none.
it.each([1, 2, 5, 12, 22])('SN76477 program %i picked on an edited instrument is that preset, nothing left over', async (program) => {
  const key = [{ key: 'C-4', on: 0.1, off: 0.5 }];
  const alone = (await renderNotes(chipOf('SN76477'), { _program: program }, key, 0.6)).left;
  const edited = { _program: 0, vco_duty_cycle: 0.3, amplitude: 0.3, enable: 1, vco_tune: 7, one_shot_time: 2, noise_freq: 700, envelope_mode: 3 };
  const picked = (await renderNotes(chipOf('SN76477'), edited, key, 0.6, [{ knob: '_program', value: program, at: 0 }])).left;
  // The noise runs on between the keys, so the two are compared by level and pitch over the sound, not sample by sample
  for (const [from, to] of [[0.1, 0.13], [0.13, 0.2], [0.2, 0.5]]) {
    expect(levelBetween(picked, from, to)).toBeCloseTo(levelBetween(alone, from, to), 1.3);
    expect(Math.abs(crossingsBetween(picked, from, to) - crossingsBetween(alone, from, to))).toBeLessThan(0.1 * crossingsBetween(alone, from, to) + 15);
  }
  expect(levelBetween(alone, 0.1, 0.13)).toBeGreaterThan(0.05);
});

it('TMS36XX decays as its program and its decay knob say', async () => {
  const late = (s: Float32Array) => rms(s.subarray(40000, 46000)) / rms(s.subarray(1000, 7000));
  const [organ, percussive, slow, fast] = await Promise.all(([{ _program: 0 }, { _program: 7 }, { _program: 0, decay_rate: 0 }, { _program: 0, decay_rate: 1 }] as Knobs[]).map((p) => held(chipOf('TMS36XX'), p)));
  expect(late(organ)).toBeGreaterThan(0.2);
  expect(late(organ)).toBeLessThan(0.8);
  expect(late(percussive)).toBeLessThan(0.01);
  expect(late(slow)).toBeGreaterThan(0.85);
  expect(late(fast)).toBeLessThan(0.01);
});

it('Astrocade master oscillator raises and lowers a held key, and its middle is in tune', async () => {
  const [middle, low, high] = await Promise.all([[], [0], [255]].map((v) => held(chipOf('Astrocade'), { _program: 0 }, 'C-4', v.map((value) => ({ knob: 'master_freq', value, at: 0.05 })))));
  expect(Math.abs(cents(pitch(middle), 261.63))).toBeLessThan(25);
  expect(cents(pitch(low), pitch(middle))).toBeLessThan(-900);
  expect(cents(pitch(high), pitch(middle))).toBeGreaterThan(900);
});

it('Astrocade master oscillator glides on a held key: no step of a semitone between knob values', async () => {
  const values = [104, 112, 120, 128, 136, 144, 152, 160];
  const heard = await Promise.all(values.map((value) => held(chipOf('Astrocade'), { _program: 0 }, 'C-4', [{ knob: 'master_freq', value, at: 0.05 }])));
  values.forEach((value, i) => expect(Math.abs(cents(pitch(heard[i]), 261.63) - ((value - 128) / 128) * 1200), `knob ${value}`).toBeLessThan(20));
});

it('TIA fine tuning is a semitone either way', async () => {
  const [middle, low, high] = await Promise.all([[], [0], [1]].map((v) => held(chipOf('TIA'), { _program: 4 }, 'C-5', v.map((value) => ({ knob: 'audf_fine', value, at: 0.05 })))));
  expect(Math.abs(cents(pitch(low), pitch(middle)) + 100)).toBeLessThan(25);
  expect(Math.abs(cents(pitch(high), pitch(middle)) - 100)).toBeLessThan(25);
});

it.each([['C-4', 261.63], ['G-4', 392], ['C-5', 523.25], ['C-6', 1046.5]])('ES5503 plays %s in tune at a middle and at the finest resolution', async (key, hz) => {
  const chip = { synthType: 'MAMEES5503', stem: 'ES5503', make: () => new ES5503Synth() };
  for (const resolution of [4, 7]) {
    expect(Math.abs(cents(pitch(await held(chip, { waveform: 1, resolution }, key)), hz)), `resolution ${resolution}`).toBeLessThan(40);
  }
});
