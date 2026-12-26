/**
 * CZ-101 factory bank: the neutral Init patch (the synth's default sound and the source patch of
 * the SysEx round trip), then a small set written for this synth. Presets are addressed by their
 * index (`_program`), so Init stays first and new entries go at the end. Further sounds come from
 * the user: Casio CZ single-patch .syx dumps imported into the User list (cz101Sysex.ts).
 *
 * Every bank patch stays inside what a CZ-101 stores (gated in cz101Sysex.test.ts): the five plain
 * waveforms without a window, the resonant waveform only with its saw, triangle or trapezoid
 * window (Resonance I, II, III), octave -1 to +1, eight envelope steps, line 2 detune in 1/60
 * semitone steps, ring or noise modulation.
 *
 * Envelopes are authored in seconds and converted to chip rates here, so a patch
 * reads as a shape ("swell for 0.4 s, settle over 1 s") instead of rate numbers.
 * Levels are the panel's 0-99 scale (amplitude and waveform) or the chip's 6-bit
 * field (pitch).
 */
import { CZWaveform as W, CZWindow as Win } from './cz101Types';
import type { CZEnvelopeStage, CZLine, CZPatch } from './cz101Types';

export interface CZPreset {
  patch: CZPatch;
}

const HOLD = 'hold' as const;
type Step = [seconds: number, level: number] | typeof HOLD;

/** Chip rate field whose step size moves a full-range envelope in `seconds`. */
export function rateForFullMove(seconds: number): number {
  const wanted = 833 / seconds; // amplitude steps per chip sample for a 127-unit move in `seconds`
  let best = 1;
  let bestError = Infinity;
  for (let rate = 1; rate < 128; rate++) {
    const step = (8 | (rate & 7)) << (rate >> 3);
    const error = Math.abs(Math.log(step / wanted));
    if (error < bestError) { bestError = error; best = rate; }
  }
  return best;
}

/** Amplitude or waveform envelope: each step reaches `level` in `seconds`; HOLD is the sustain point. */
function envelope(kind: 'amplitude' | 'waveform', steps: Step[]): CZEnvelopeStage[] {
  const span = kind === 'waveform' ? 0.5 : 1; // the waveform envelope's range is twice as long per unit
  let previous = 0;
  return steps.map((step) => {
    if (step === HOLD) return { rate: 0, level: previous };
    const [seconds, level] = step;
    const delta = Math.max(1, Math.abs(level - previous)) * 127 / 99;
    const full = (seconds * 127) / delta * span;
    previous = level;
    // The panel's fastest amplitude rate (99) is chip rate 119
    return { rate: Math.min(kind === 'amplitude' ? 119 : 127, rateForFullMove(Math.max(0.002, full))), level };
  });
}
const amp = (...steps: Step[]) => envelope('amplitude', steps);
const wave = (...steps: Step[]) => envelope('waveform', steps);

/**
 * Pitch envelope: offsets above the note, from 0. `field` is 0-63 in 6.25-cent
 * steps, or 2-semitone steps when `coarse`.
 */
function pitch(steps: [seconds: number, field: number, coarse?: boolean][]): CZEnvelopeStage[] {
  let previous = 0; // in 6.25-cent steps, the unit the chip's envelope runs in
  return steps.map(([seconds, field, coarse]) => {
    const distance = coarse ? field * 32 : field; // a coarse step is 32 fine steps
    const delta = Math.max(1, Math.abs(distance - previous));
    const wanted = (delta * 65536) / (Math.max(0.002, seconds) * 40000);
    let best = 1;
    let bestError = Infinity;
    for (let rate = 1; rate < 128; rate++) {
      const step = (8 | (rate & 7)) << (rate >> 3);
      const error = Math.abs(Math.log(step / wanted));
      if (error < bestError) { bestError = error; best = rate; }
    }
    previous = distance;
    return { rate: best, level: field, coarse };
  });
}

/**
 * Amplitude envelope whose loudest point is `top` instead of 99: every level drops by the same
 * amount, which keeps the shape. This is how the bank is levelled (cz101WorkletSounds.test.ts
 * measures every preset at C-4).
 */
const ampAt = (top: number, ...steps: Step[]) =>
  amp(...steps.map((step) => (step === HOLD || step[1] === 0 ? step : [step[0], Math.max(1, step[1] - (99 - top))] as Step)));

/** Line 2 of a two-line patch: line 1 with changes, `cents` away from it. */
const second = (line: CZLine, cents: number, changes: Partial<CZLine> = {}): CZLine => ({ ...line, ...changes, detune: cents });

function resonantBass(): CZPatch {
  return {
    name: 'Resonant Bass',
    octave: -1,
    // Resonance I: the waveform envelope is the resonant peak, falling like a closing filter
    line1: {
      waveform1: W.RESONANCE, window: Win.SAW,
      dcaEnvelope: ampAt(99, [0.004, 99], [0.2, 88], HOLD, [0.1, 0]),
      dcwEnvelope: wave([0.004, 75], [0.07, 45], [0.25, 12], HOLD, [0.1, 0]),
    },
  };
}

function squareBass(): CZPatch {
  return {
    name: 'Square Bass',
    octave: -1,
    line1: {
      waveform1: W.SQUARE,
      dcaEnvelope: ampAt(97, [0.004, 99], [0.3, 85], HOLD, [0.08, 0]),
      dcwEnvelope: wave([0.004, 90], [0.12, 50], [0.4, 30], HOLD, [0.08, 10]),
    },
  };
}

function wahLead(): CZPatch {
  return {
    name: 'Wah Lead',
    // Resonance II: the peak opens, closes and opens again before it settles
    line1: {
      waveform1: W.RESONANCE, window: Win.TRIANGLE,
      dcaEnvelope: ampAt(99, [0.01, 99], HOLD, [0.15, 0]),
      dcwEnvelope: wave([0.01, 25], [0.2, 65], [0.15, 35], [0.25, 55], HOLD, [0.15, 10]),
    },
  };
}

function subOctaveSawLead(): CZPatch {
  const line: CZLine = {
    waveform1: W.SAW,
    dcaEnvelope: ampAt(89, [0.005, 99], HOLD, [0.35, 0]),
    dcwEnvelope: wave([0.005, 99], HOLD, [0.35, 40]),
  };
  // line 2 an octave below, a tenth of a semitone sharp of it: the pair beats slowly
  return { name: 'Sub Octave Sawtooth Lead', line1: line, line2: second(line, -1190) };
}

function doubleSineLead(): CZPatch {
  return {
    name: 'Double Sine Lead',
    line1: {
      waveform1: W.DOUBLE_SINE,
      dcaEnvelope: ampAt(99, [0.01, 99], HOLD, [0.12, 0]),
      dcwEnvelope: wave([0.01, 90], [0.3, 60], HOLD, [0.12, 20]),
      dcoEnvelope: pitch([[0.002, 8], [0.06, 0]]), // each note starts half a semitone sharp and falls in
    },
  };
}

function brass(): CZPatch {
  const line: CZLine = {
    waveform1: W.SAW,
    dcaEnvelope: ampAt(93, [0.06, 99], [0.3, 90], HOLD, [0.2, 0]),
    // the tone opens after the note starts, then settles: the blown attack
    dcwEnvelope: wave([0.07, 85], [0.35, 45], HOLD, [0.2, 10]),
  };
  return { name: 'Brass', line1: line, line2: second(line, 5, { waveform1: W.PULSE }) };
}

function octaveStrings(): CZPatch {
  const line: CZLine = {
    waveform1: W.SAW_PULSE,
    dcaEnvelope: ampAt(91, [0.3, 99], HOLD, [0.5, 0]),
    dcwEnvelope: wave([0.4, 45], HOLD, [0.5, 10]),
  };
  // line 2 an octave and a tenth of a semitone above
  return { name: 'Octave Strings', line1: line, line2: second(line, 1210, { waveform1: W.SAW }) };
}

function resonantSweepPad(): CZPatch {
  const line: CZLine = {
    waveform1: W.RESONANCE, window: Win.TRAPEZOID,
    dcaEnvelope: ampAt(91, [0.7, 99], HOLD, [1.0, 0]),
    // Resonance III: five slow turns of the peak before the sustain point
    dcwEnvelope: wave([0.8, 40], [0.8, 15], [0.8, 50], [0.8, 20], [0.8, 45], HOLD, [1.0, 5]),
  };
  return { name: 'Resonant Sweep Pad', line1: line, line2: second(line, -10) };
}

function fifthPad(): CZPatch {
  const line: CZLine = {
    waveform1: W.DOUBLE_SINE,
    dcaEnvelope: ampAt(93, [0.5, 99], HOLD, [0.9, 0]),
    dcwEnvelope: wave([0.9, 35], [1.5, 15], HOLD, [0.9, 5]),
  };
  return { name: 'Fifth Pad', line1: line, line2: second(line, 700) };
}

function electricPiano(): CZPatch {
  return {
    name: 'Electric Piano',
    // the tine: a double sine that starts bright and is a plain tone within a fifth of a second
    line1: {
      waveform1: W.DOUBLE_SINE,
      dcaEnvelope: ampAt(94, [0.003, 99], [0.6, 55], [2.2, 0]),
      dcwEnvelope: wave([0.003, 70], [0.2, 12], [1.5, 3]),
    },
    // the body: a nearly pure tone that rings longer
    line2: {
      waveform1: W.SAW,
      dcaEnvelope: ampAt(94, [0.004, 99], [2.8, 0]),
      dcwEnvelope: wave([0.004, 14], [1.2, 4]),
      detune: 5,
    },
  };
}

function ringBell(): CZPatch {
  return {
    name: 'Ring Modulation Bell',
    octave: 1,
    ringMod: true,
    line1: {
      waveform1: W.SAW,
      dcaEnvelope: ampAt(99, [0.003, 99], [2.4, 0]),
      dcwEnvelope: wave([0.003, 20], [0.5, 4]),
    },
    // 17.55 semitones above: the ring product has partials that are no harmonics of the note
    line2: {
      waveform1: W.SAW,
      dcaEnvelope: ampAt(99, [0.003, 99], [2.4, 0]),
      dcwEnvelope: wave([0.003, 45], [0.4, 6]),
      detune: 1755,
    },
  };
}

function resonantPluck(): CZPatch {
  const line: CZLine = {
    waveform1: W.RESONANCE, window: Win.SAW,
    dcaEnvelope: ampAt(96, [0.003, 99], [0.6, 0]),
    dcwEnvelope: wave([0.003, 80], [0.12, 25], [0.4, 5]),
  };
  return {
    name: 'Resonant Pluck',
    line1: line,
    line2: second(line, 5),
  };
}

function alternatingPluck(): CZPatch {
  // two waveforms take turns, one cycle each
  const line: CZLine = {
    waveform1: W.SAW_PULSE, waveform2: W.DOUBLE_SINE,
    dcaEnvelope: ampAt(92, [0.003, 99], [0.9, 0]),
    dcwEnvelope: wave([0.003, 95], [0.2, 30], [0.6, 5]),
  };
  return {
    name: 'Alternating Wave Pluck',
    line1: line,
    line2: second(line, 5),
  };
}

function percussiveOrgan(): CZPatch {
  return {
    name: 'Percussive Organ',
    line1: {
      waveform1: W.SQUARE,
      dcaEnvelope: ampAt(86, [0.003, 99], HOLD, [0.05, 0]),
      dcwEnvelope: wave([0.003, 50], HOLD, [0.05, 50]),
    },
    // an octave above at full level, with a short bright click on every key
    line2: {
      waveform1: W.DOUBLE_SINE,
      dcaEnvelope: ampAt(96, [0.003, 99], HOLD, [0.05, 0]),
      dcwEnvelope: wave([0.003, 80], [0.05, 8], HOLD, [0.05, 8]),
      detune: 1200,
    },
  };
}

function noiseSnare(): CZPatch {
  return {
    name: 'Noise Snare',
    noiseMode: true,
    // the drum head: a short falling tone
    line1: {
      waveform1: W.SAW,
      dcaEnvelope: ampAt(99, [0.003, 99], [0.06, 88], [0.15, 0]),
      dcwEnvelope: wave([0.003, 30], [0.1, 2]),
      dcoEnvelope: pitch([[0.002, 40], [0.05, 0]]),
    },
    // the snares: line 2's pitch is shaken by the noise source
    line2: {
      waveform1: W.SQUARE,
      dcaEnvelope: ampAt(99, [0.003, 99], [0.08, 90], [0.25, 0]),
      dcwEnvelope: wave([0.003, 99], [0.2, 60]),
      detune: 2400,
    },
  };
}

function sineKick(): CZPatch {
  const line: CZLine = {
    waveform1: W.SAW,
    dcaEnvelope: ampAt(93, [0.003, 99], [0.1, 90], [0.3, 0]),
    dcwEnvelope: wave([0.003, 30], [0.05, 2]),
    dcoEnvelope: pitch([[0.002, 10, true], [0.06, 0]]), // falls 20 semitones in 60 ms
  };
  return {
    name: 'Sine Kick',
    octave: -1,
    line1: line,
    line2: second(line, 0), // both lines in step: twice the level of one
  };
}

/**
 * Init: a plain sawtooth, fast attack, held at full level, quick release. The waveform
 * envelope holds a mid-bright level so the saw is not a pure tone.
 */
export const CZ101_PRESET_BANK: CZPreset[] = [
  {
    patch: {
      name: 'Init',
      line1: {
        waveform1: W.SAW,
        dcaEnvelope: amp([0.005, 99], HOLD, [0.15, 0]),
        dcwEnvelope: wave([0.005, 30], HOLD, [0.15, 30]),
      },
    },
  },
  ...[
    resonantBass, squareBass, wahLead, subOctaveSawLead, doubleSineLead, brass, octaveStrings, resonantSweepPad,
    fifthPad, electricPiano, ringBell, resonantPluck, alternatingPluck, percussiveOrgan, noiseSnare, sineKick,
  ].map((make) => ({ patch: make() })),
];

/** Names in bank order (instrument list, editor buttons). */
export const CZ101_PRESET_NAMES: string[] = CZ101_PRESET_BANK.map((entry) => entry.patch.name ?? '');

/** Patch by name; unknown names are a programming error in the caller. */
export function cz101PresetByName(name: string): CZPatch {
  const entry = CZ101_PRESET_BANK.find((candidate) => candidate.patch.name === name);
  if (!entry) throw new Error(`Unknown CZ-101 preset: ${name}`);
  return entry.patch;
}

/**
 * Editor knob values a preset implies. Oscillator knobs mirror the patch; the
 * envelope knobs are offsets from the patch, so they rest at their neutral value
 * (64) whatever preset is loaded.
 */
export function cz101PresetParameters(index: number): Record<string, number> {
  return { _program: index, ...cz101PatchParameters(CZ101_PRESET_BANK[index].patch) };
}

/** Editor knob values any patch implies (bank entry or imported user patch). */
export function cz101PatchParameters(patch: CZPatch): Record<string, number> {
  const first = patch.line1;
  return {
    waveform1: first.waveform1,
    waveform2: first.waveform2 ?? first.waveform1,
    window: first.window ?? 0,
    ring_mod: patch.ringMod ? 1 : 0,
    dcw_depth: CZ101_KNOB_NEUTRAL,
    dca_rate: CZ101_KNOB_NEUTRAL,
    dcw_rate: CZ101_KNOB_NEUTRAL,
    dco_rate: CZ101_KNOB_NEUTRAL,
    dco_depth: 0,
  };
}

/** Resting position of the envelope offset knobs. */
export const CZ101_KNOB_NEUTRAL = 64;

/** Editor knob values that modify the loaded preset (all optional: untouched = the preset's own). */
export interface CZKnobs {
  waveform1?: number;
  waveform2?: number;
  window?: number;
  ring_mod?: number;
  dcw_depth?: number;
  dca_rate?: number;
  dcw_rate?: number;
  dco_rate?: number;
  dco_depth?: number;
}

const clampRate = (rate: number) => Math.max(1, Math.min(127, Math.round(rate)));

function offsetRates(stages: CZEnvelopeStage[], knob: number | undefined): CZEnvelopeStage[] {
  const offset = (knob ?? CZ101_KNOB_NEUTRAL) - CZ101_KNOB_NEUTRAL;
  if (offset === 0) return stages;
  // rate 0 marks the sustain point and stays 0
  return stages.map((stage) => (stage.rate === 0 ? stage : { ...stage, rate: clampRate(stage.rate + offset) }));
}

function scaleLevels(stages: CZEnvelopeStage[], knob: number | undefined): CZEnvelopeStage[] {
  const octaves = ((knob ?? CZ101_KNOB_NEUTRAL) - CZ101_KNOB_NEUTRAL) / 32;
  if (octaves === 0) return stages;
  const scale = Math.pow(2, octaves);
  return stages.map((stage) => ({ ...stage, level: Math.min(99, Math.round(stage.level * scale)) }));
}

/**
 * The patch the editor knobs describe: the preset with its oscillator fields
 * overridden and its envelopes scaled. Pure; the bank entry is never modified.
 *  - dcw_depth: waveform envelope levels, one octave of scale per 32 steps
 *  - dca_rate / dcw_rate: added to every stage rate (+8 doubles the speed)
 *  - dco_depth > 0 replaces the pitch envelope with a drop of that many 6.25-cent
 *    steps falling at dco_rate; 0 keeps the preset's own
 */
export function applyCzKnobs(base: CZPatch, knobs: CZKnobs): CZPatch {
  const ring = knobs.ring_mod === undefined ? !!base.ringMod : knobs.ring_mod > 0.5;
  const twoLines = !!base.line2 || ring || !!base.noiseMode;
  const shape = (source: CZLine): CZLine => ({
    ...source,
    dcaEnvelope: offsetRates(source.dcaEnvelope, knobs.dca_rate),
    dcwEnvelope: offsetRates(scaleLevels(source.dcwEnvelope, knobs.dcw_depth), knobs.dcw_rate),
    dcoEnvelope: knobs.dco_depth && knobs.dco_depth > 0
      ? pitch([[0.002, Math.min(63, Math.round(knobs.dco_depth))], [0, 0]]).map((stage, i) =>
        (i === 1 ? { ...stage, rate: clampRate(knobs.dco_rate ?? CZ101_KNOB_NEUTRAL) } : stage))
      : source.dcoEnvelope,
  });
  const line1 = shape({
    ...base.line1,
    waveform1: (knobs.waveform1 ?? base.line1.waveform1) as CZLine['waveform1'],
    waveform2: (knobs.waveform2 ?? base.line1.waveform2) as CZLine['waveform2'],
    window: (knobs.window ?? base.line1.window) as CZLine['window'],
  });
  const line2 = twoLines ? shape(base.line2 ?? { ...base.line1 }) : undefined;
  return { ...base, line1, line2, ringMod: ring, ringOnly: ring && base.ringOnly };
}
