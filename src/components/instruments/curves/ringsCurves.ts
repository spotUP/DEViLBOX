/**
 * ringsCurves.ts - what the Rings attenuverters, modulation oscillator and chord table do, as plot lines.
 * Laws (Mutable Instruments Rings by Emilie Gillet, MIT; rings-wasm/upstream/rings):
 * - cv_scaler.cc (firmware, eurorack f4cfa76): attenuverter LAW_QUADRATIC_BIPOLAR v = pot - 0.5, gain =
 *   sign(v) * v^2 * 4 * 3.3; the frequency attenuverter is LAW_QUARTIC_BIPOLAR (v^2 * 4 squared, * 3.3).
 *   ATTENUVERT: parameter = pot + jack * gain, limited to 0..1 (structure 0..0.9995).
 *   fm = jack * 48 semitones * gain, limited to +-48.
 * - rings-wasm/src/rings_synth.cc source(): the low frequency oscillator is a triangle, 0.05 * 2^(10 * rate) Hz,
 *   scaled by Modulation Depth.
 * - dsp/part.cc "Original chord table" (BRYAN_CHORDS is not defined): chords[polyphony - 1][chord][string], read by
 *   RESONATOR_MODEL_SYMPATHETIC_STRING_QUANTIZED with num_strings = 2 * kMaxPolyphony / polyphony.
 *   cv_scaler.cc: chord = structure * (kNumChords - 1), rounded.
 * No plot for the modal resonator partials (they come from the stiffness lookup table, not a closed form) nor for
 * Brightness and Damping (each feeds several coupled filter and decay terms per model).
 */
import type { CurveSeries } from '@/types/synthPanel';
import {
  RINGS_POLYPHONY_VOICES, ringsAttenuverterGain, ringsLfoRateHz, ringsLfoRateLabel, type RingsConfig,
} from '@/engine/rings/RingsSynth';
import type { ResolvedCurve } from './CurveCanvas';

/** part.cc chords[][][]: row 0 = 1 voice (8 strings), row 1 = 2 voices (4 strings), row 2 = 3 or 4 voices (2 strings). */
export const RINGS_CHORDS: readonly (readonly (readonly number[])[])[] = [
  [
    [-12, 0, 0.01, 0.02, 0.03, 11.98, 11.99, 12], [-12, 0, 3, 3.01, 7, 9.99, 10, 19], [-12, 0, 3, 3.01, 7, 11.99, 12, 19],
    [-12, 0, 3, 3.01, 7, 13.99, 14, 19], [-12, 0, 3, 3.01, 7, 16.99, 17, 19], [-12, 0, 6.98, 6.99, 7, 12, 18.99, 19],
    [-12, 0, 3.99, 4, 7, 16.99, 17, 19], [-12, 0, 3.99, 4, 7, 13.99, 14, 19], [-12, 0, 3.99, 4, 7, 11.99, 12, 19],
    [-12, 0, 3.99, 4, 7, 10.99, 11, 19], [-12, 0, 4.99, 5, 7, 11.99, 12, 17],
  ],
  [
    [-12, 0, 0.01, 12], [-12, 3, 7, 10], [-12, 3, 7, 12], [-12, 3, 7, 14], [-12, 3, 7, 17], [-12, 7, 12, 19],
    [-12, 4, 7, 17], [-12, 4, 7, 14], [-12, 4, 7, 12], [-12, 4, 7, 11], [-12, 5, 7, 12],
  ],
  [
    [0, -12], [0, 0.01], [0, 2], [0, 3], [0, 4], [0, 5], [0, 7], [0, 10], [0, 11], [0, 12], [-12, 12],
  ],
];

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Chord number 0..10 the Structure knob picks (cv_scaler.cc, without the converter hysteresis). */
export const ringsChordIndex = (structure: number): number => clamp(Math.round(clamp(structure, 0, 0.9995) * 10), 0, 10);

/** String offsets in semitones for Sympathetic Strings Quantized at this Structure and Polyphony setting. */
export function ringsChord(structure: number, polyphony: number): readonly number[] {
  const voices = RINGS_POLYPHONY_VOICES[clamp(Math.round(polyphony), 0, RINGS_POLYPHONY_VOICES.length - 1)];
  return RINGS_CHORDS[Math.min(2, voices - 1)][ringsChordIndex(structure)];
}

/** Parameter after the jack: pot + jack * attenuverter gain, limited as ATTENUVERT does. */
export const ringsModulated = (pot: number, amount: number, jack: number, max = 1): number =>
  clamp(pot + jack * ringsAttenuverterGain(amount), 0, max);

/** Frequency modulation in semitones for a jack level (-1..1). */
export const ringsFm = (amount: number, jack: number): number => clamp(jack * 48 * ringsAttenuverterGain(amount, true), -48, 48);

export interface RingsPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const curve = (label: string, xDomain: [number, number], yDomain: [number, number]): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale: 'linear', series: () => [] });

const JACK_POINTS = 41;
const jackLevels = Array.from({ length: JACK_POINTS }, (_, i) => -1 + (2 * i) / (JACK_POINTS - 1));

/** Modulation section plots: attenuverter transfer, the modulation oscillator, and the quantized chord. */
export function ringsPlots(config: RingsConfig, colors: readonly string[]): RingsPlot[] {
  const c = (i: number) => colors[i % colors.length];
  const depth = clamp(config.modulationDepth, 0, 1);
  const hz = ringsLfoRateHz(clamp(config.lfoRate, 0, 1));
  const chord = ringsChord(config.structure, config.polyphony);
  return [
    {
      // x = jack level -1..1; y = parameter 0..1 (frequency: -48..+48 semitones mapped onto 0..1)
      curve: curve('Attenuverter Transfer', [-1, 1], [0, 1]),
      series: [
        { points: jackLevels.map((x): [number, number] => [x, 0.5 + ringsFm(config.frequencyAmount, x) / 96]), color: c(0) },
        { points: jackLevels.map((x): [number, number] => [x, ringsModulated(config.structure, config.structureAmount, x, 0.9995)]), color: c(1) },
        { points: jackLevels.map((x): [number, number] => [x, ringsModulated(config.brightness, config.brightnessAmount, x)]), color: c(2) },
        { points: jackLevels.map((x): [number, number] => [x, ringsModulated(config.damping, config.dampingAmount, x)]), color: c(3) },
        { points: jackLevels.map((x): [number, number] => [x, ringsModulated(config.position, config.positionAmount, x)]), color: c(4) },
      ],
      readout: 'Frequency / Structure / Brightness / Damping / Position',
    },
    {
      // two cycles of the triangle; the time span follows the rate
      curve: curve('Modulation Oscillator', [0, 2 / hz], [-1.05, 1.05]),
      series: [{
        points: [0, 0.25, 0.75, 1.25, 1.75, 2].map((cycles): [number, number] => {
          const phase = cycles - Math.floor(cycles);
          return [cycles / hz, (phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase) * depth];
        }),
        color: c(0),
      }],
      readout: `${ringsLfoRateLabel(config.lfoRate)} / Depth ${Math.round(depth * 100)}%`,
    },
    {
      // one stem per string, x = semitones from the played note
      curve: curve('Quantized Chord (Sympathetic Strings Quantized)', [-13, 20], [0, 1.05]),
      series: chord.map((semitones, i) => ({ points: [[semitones, 0], [semitones, 0.5], [semitones, 1]] as Array<[number, number]>, color: c(i) })),
      readout: `Chord ${ringsChordIndex(config.structure) + 1} of 11 / ${chord.length} strings`,
    },
  ];
}
