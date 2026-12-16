/**
 * chordismCurves.ts - what the Chordism knobs do, as plot lines. Every law is the engine's own
 * (chordism-wasm/upstream/dsp/chd.c): chord_intervals + scale_quantize (the voicing), osc_sample (the waveforms,
 * without the band-limiting step), chd_morph_view + the voice pan law (levels and stereo places), the ladder and
 * state-variable filters (small-signal response: no drive), env_time_exp + aenv_tick (linear attack, exponential
 * release), lfo_sample + lfo_rate_to_hz.
 *
 * Inputs are the engine's own units: knob values 0..1 (parameter value / 10000), choice indexes as they are.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ChordismGroup } from '@/engine/chordism/chordismParams';
import type { ResolvedCurve } from './CurveCanvas';
import { FILTER_DB_MAX, FILTER_DB_MIN, fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

const SAMPLE_RATE = 44100; // CHD_SR
const VOICES = [0, 1, 2, 3] as const;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/* ---------------------------------------------------------------- voicing --- */

/** CHD_CHORD_TABLE */
const CHORD_TABLE: ReadonlyArray<readonly number[]> = [
  [0, 12, 24, 36], [0, 7, 12, 19], [0, 3, 7, 12], [0, 3, 7, 10], [0, 3, 7, 14], [0, 3, 7, 17],
  [0, 4, 7, 12], [0, 4, 7, 11], [0, 4, 7, 14], [0, 5, 7, 12], [0, 4, 9, 14], [0, 3, 7, 9],
  [0, 4, 7, 16], [0, 4, 7, 10], [0, 4, 7, 13], [0, 3, 6, 10],
];

/** SCALE_TABLE, each row cut to its note count. */
const SCALE_TABLE: ReadonlyArray<readonly number[]> = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 8, 11],
  [0, 2, 4, 7, 9], [0, 3, 5, 7, 10], [0, 2, 3, 5, 6, 8, 9, 11], [0, 2, 3, 5, 7, 9, 10], [0, 1, 3, 5, 7, 8, 10],
  [0, 2, 4, 6, 7, 9, 11], [0, 2, 4, 5, 7, 9, 10], [0, 1, 3, 5, 6, 8, 10], [0, 2, 3, 4, 7, 9], [0, 3, 5, 6, 7, 10],
  [0, 2, 4, 5, 6, 8, 10], [0, 1, 4, 5, 7, 8, 10], [0, 1, 4, 5, 7, 8, 11], [0, 1, 5, 6, 10], [0, 1, 3, 7, 8],
  [0, 2, 5, 7, 10], [0, 2, 3, 7, 8, 10], [0, 1, 5, 7, 8], [0, 2, 3, 6, 7, 8, 11], [0, 1, 3, 4, 5, 7, 8, 11],
  [0, 2, 4, 6, 8, 10],
];

/** scale_quantize: the scale note nearest below-or-at distance, the first of equals. */
export function scaleQuantize(note: number, scaleIndex: number, scaleRoot: number): number {
  const scale = SCALE_TABLE[clamp(scaleIndex, 0, SCALE_TABLE.length - 1)];
  const rel = note - scaleRoot;
  const octave = Math.floor(rel / 12);
  const pc = rel - octave * 12;
  let best = scale[0];
  let bestDist = 99;
  for (const s of scale) {
    const d = Math.abs(pc - s);
    if (d < bestDist) { bestDist = d; best = s; }
  }
  return scaleRoot + octave * 12 + best;
}

export interface ChordismVoicing {
  chord: number; spread: number; rotation: number;
  /** 0 Chord, 1 Interval, 2 Map */
  tuningMode: number;
  intervals: readonly number[];
  scaleIndex: number; scaleRoot: number;
  /** Map tuning: the chord type of each pitch class of the played note. */
  mapChords: readonly number[];
  /** The played note (MIDI number). */
  root: number;
}

/** chord_intervals: the four voices' semitones above the played note. */
export function chordIntervals(o: ChordismVoicing): number[] {
  const chord = clamp(o.tuningMode === 2 ? o.mapChords[((o.root % 12) + 12) % 12] : o.chord, 0, CHORD_TABLE.length - 1);
  const buf = VOICES.map((i) => (o.tuningMode === 1 ? (i ? o.intervals[i - 1] : 0) : CHORD_TABLE[chord][i]));
  const rotation = clamp(Math.trunc(o.rotation * 3.999), 0, 3);
  return VOICES.map((i) => {
    const scaled = Math.trunc(buf[(i + rotation) % 4] * o.spread * 2);
    return o.scaleIndex > 0 ? scaleQuantize(o.root + scaled, o.scaleIndex, o.scaleRoot) - o.root : scaled;
  });
}

/* ------------------------------------------------------------ oscillators --- */

function wavefold(x: number): number {
  for (let i = 0; i < 8 && (x > 1 || x < -1); i++) x = x > 1 ? 2 - x : -2 - x;
  return x;
}

/** osc_sample (naive: the engine's band-limiting step only rounds the edges). Waveform 0 Off .. 6 Wavetable. */
export function oscSample(waveform: number, phase: number, shape: number): number {
  switch (waveform) {
    case 1: return wavefold((1 + shape * 5) * Math.sin(2 * Math.PI * phase));
    case 2: {
      const peak = Math.max(1e-4, 0.5 * (1 - shape));
      return phase < peak ? (phase / peak) * 2 - 1 : 1 - ((phase - peak) / (1 - peak)) * 2;
    }
    case 3: {
      const p2 = (phase * 2) % 1;
      return (2 * phase - 1) * (1 - shape) + (2 * p2 - 1) * shape;
    }
    case 4: return phase < 0.05 + shape * 0.9 ? 1 : -1;
    case 5: return phase < 0.02 + shape * 0.28 ? 1 : -1;
    case 6: {
      const harmonics = 1 + Math.trunc(shape * 7);
      let sum = 0;
      for (let h = 1; h <= harmonics; h++) sum += Math.sin(2 * Math.PI * h * phase) / h;
      return sum * 0.5;
    }
    default: return 0;
  }
}

/* ------------------------------------------------------------------ morph --- */

const LEVEL_MORPH: ReadonlyArray<readonly number[]> = [
  [1, 1, 1, 1], [0.2, 0.5, 0.8, 1], [1, 0.8, 0.5, 0.2], [1, 0, 0, 0], [0, 0, 0, 1], [1, 0, 0, 1], [0, 1, 1, 0],
  [1, 0, 1, 0], [0, 1, 0, 1], [0.1, 0.3, 0.7, 1], [0.3, 1, 1, 0.3], [1, 0.3, 0.3, 1], [0, 0, 0.5, 1],
  [1, 0.7, 0.3, 0], [1, 1, 0.5, 0.5], [0.5, 0.5, 1, 1],
];
const PAN_MORPH: ReadonlyArray<readonly number[]> = [
  [0, 0, 0, 0], [-1, -0.3, 0.3, 1], [1, 0.3, -0.3, -1], [-1, 1, -1, 1], [1, -1, 1, -1], [-1, -1, 1, 1],
  [-1, 0, 0, 1], [0, -1, 1, 0], [-0.5, 0.5, -0.5, 0.5], [0.5, -0.5, 0.5, -0.5], [-1, -0.5, 0.5, 1], [0, -1, 0, 1],
  [0, 1, 0, -1], [-1, 1, 0, 0], [0, 0, 1, -1], [0.7, -0.7, -0.7, 0.7],
];

function morphRow(table: ReadonlyArray<readonly number[]>, index: number): number[] {
  const x = clamp(index, 0, 1) * 15;
  const lo = Math.min(14, Math.trunc(x));
  const f = x - lo;
  return VOICES.map((i) => table[lo][i] + (table[lo + 1][i] - table[lo][i]) * f);
}

/** chd_morph_view + the voice pan law: each voice's level 0..1 and stereo place 0 (left) .. 1 (right). */
export function morphView(index: number, intensity: number, panIndex: number, panIntensity: number, width: number):
  { gains: number[]; pans: number[] } {
  const gains = morphRow(LEVEL_MORPH, index).map((g) => 1 + (g - 1) * intensity);
  const pans = morphRow(PAN_MORPH, panIndex).map((p, i) => clamp(0.5 + (i / 3 - 0.5) * width + p * panIntensity * 0.5, 0, 1));
  return { gains, pans };
}

/* ----------------------------------------------------------------- filter --- */

/** cutoff_to_hz: 20 Hz .. 20 kHz over the knob. */
export const cutoffToHz = (cutoff: number): number => 20 * 2 ** (9.96578428 * clamp(cutoff, 0, 1));

type Complex = readonly [number, number];
const cdiv = (a: Complex, b: Complex): Complex => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
const cmul = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];

/**
 * The filter's gain in dB at `freq` for a small signal. Mode 0 Low Pass = the four-pole ladder (feedback
 * resonance * 3.8, output gain 1.6 + resonance * 1.2; the Slope switch does not reach it). Mode 1 High Pass and
 * 2 Band Pass = the state-variable filter, Q 0.5 + 11.5 * resonance, twice in a row at 24 dB, then the engine's
 * level compensation.
 */
export function filterDb(mode: number, slope24: boolean, cutoff: number, resonance: number, freq: number): number {
  const g = Math.tan((Math.PI * clamp(cutoffToHz(cutoff), 1, SAMPLE_RATE * 0.49)) / SAMPLE_RATE);
  const w = Math.tan((Math.PI * Math.min(freq, SAMPLE_RATE * 0.499)) / SAMPLE_RATE) / g; // s = j*w
  let h: Complex;
  let gain: number;
  if (mode === 0) {
    const pole = cdiv([1, 0], [1, w]);
    const four = cmul(cmul(pole, pole), cmul(pole, pole));
    h = cdiv(four, [1 + resonance * 3.8 * four[0], resonance * 3.8 * four[1]]);
    gain = 1.6 + resonance * 1.2;
  } else {
    const k = 1 / (0.5 + 11.5 * resonance);
    const numerator: Complex = mode === 1 ? [-w * w, 0] : [0, w];
    h = cdiv(numerator, [1 - w * w, k * w]);
    if (slope24) h = cmul(h, h);
    gain = 1 / (1 + resonance * (slope24 ? 7 : 4));
  }
  return 20 * Math.log10(Math.max(1e-9, Math.hypot(h[0], h[1]) * gain));
}

/* -------------------------------------------------------------- envelopes --- */

/** env_time_exp(v, 0.001, 16): the attack, release and decay knobs in seconds. */
export const envSeconds = (knob: number): number => 0.001 * 16000 ** clamp(knob, 0, 1);

/** The release reaches the engine's silence floor (1e-4) after this many release times: ln(1e4) / 5. */
const RELEASE_TO_SILENCE = Math.log(1e4) / 5;

/**
 * aenv_tick drawn over time: [seconds, level]. Mode 0 Attack Decay (release starts at the top), 1 Attack Sustain
 * Release (held at 1 for `holdSeconds`), 2 Loop (a held key starts the attack again at silence: two rounds drawn).
 */
export function envelopePoints(mode: number, attackSeconds: number, releaseSeconds: number, holdSeconds: number): Array<[number, number]> {
  const tail = releaseSeconds * RELEASE_TO_SILENCE;
  const points: Array<[number, number]> = [];
  const round = (t0: number, hold: number) => {
    points.push([t0, 0], [t0 + attackSeconds, 1]);
    const start = t0 + attackSeconds + hold;
    for (const t of linspace(0, tail, 48)) points.push([start + t, Math.exp((-5 * t) / releaseSeconds)]);
    points.push([start + tail, 0]);
    return start + tail;
  };
  const end = round(0, mode === 1 ? holdSeconds : 0);
  if (mode === 2) round(end, 0);
  return points;
}

/* -------------------------------------------------------------------- LFO --- */

/** lfo_rate_to_hz: 0.02 Hz .. 50 Hz over the knob. */
export const lfoHz = (rate: number): number => 0.02 * 2 ** (11.2877124 * clamp(rate, 0, 1));

/** lfo_sample: 0 Triangle, 1 Ramp Up, 2 Ramp Down, 3 Square; phase 0..1. */
export function lfoSample(shape: number, phase: number): number {
  switch (shape) {
    case 1: return 2 * phase - 1;
    case 2: return 1 - 2 * phase;
    case 3: return phase < 0.5 ? 1 : -1;
    default: return 4 * Math.abs(phase - 0.5) - 1;
  }
}

/* ------------------------------------------------------ the panel's plots --- */

export interface ChordismPlot {
  curve: ResolvedCurve;
  series: CurveSeries[];
  readout?: string;
}

const curve = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number], height = 72,
  xScale: 'linear' | 'log' = 'linear'): ResolvedCurve => ({ label, xDomain, yDomain, height, xScale, series: () => [] });

/** A bar from the bottom of the plot: voice `i` of four, `y` high. */
const bar = (i: number, y: number, color: string): CurveSeries =>
  ({ points: [[i + 0.15, y], [i + 0.85, y]], color, fill: true });

const noteName = (midi: number): string => `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

/**
 * Every plot of the Chordism panel, by the section it sits in. `get(key)` reads a parameter by its key in
 * CHORDISM_PARAMS (raw value); `colors` are the four voice colours, `colors[0]` also the single-line colour.
 */
export function chordismPlots(get: (key: string) => number, colors: readonly string[]): Partial<Record<ChordismGroup, ChordismPlot[]>> {
  const u = (key: string): number => get(key) / 10000;
  const line = colors[0];

  // The chord as played from middle C (the Map tuning and the scale snap depend on the played note).
  const root = 60;
  const notes = chordIntervals({
    chord: get('chord_type'), spread: u('chord_spread'), rotation: u('chord_rotation'), tuningMode: get('tuning_mode'),
    intervals: [get('interval_1'), get('interval_2'), get('interval_3')],
    scaleIndex: get('scale_index'), scaleRoot: get('scale_root'),
    mapChords: Array.from({ length: 12 }, (_, i) => get(`chord_pc_${i}`)), root,
  });
  const low = Math.min(0, ...notes) - 2;
  const high = Math.max(24, ...notes) + 2;
  const detuneCents = u('detune') * 50;
  const chord: ChordismPlot = {
    curve: curve('Chord from C4: semitones above the played note, voice 1 to 4', [0, 4], [low, high], 84),
    // The bar's top is the note: a voice below the played note still shows as a short bar from the plot floor.
    series: VOICES.map((i) => bar(i, notes[i], colors[i])),
    readout: `${notes.map((n) => noteName(root + n)).join(' ')}${detuneCents >= 0.5 ? `  detune ${VOICES.map((i) => `+${Math.round(i * detuneCents)}`).join(' ')} ct` : ''}`,
  };

  const morph = morphView(u('morph_index'), u('morph_intensity'), u('pan_morph_index'), u('pan_morph_intensity'), u('width'));
  const levels = VOICES.map((i) => morph.gains[i] * u(`mix_${i + 1}`));

  const phases = linspace(0, 1, 193).slice(0, -1);
  const oscillators: ChordismPlot[] = VOICES.map((i) => {
    const wave = get(`wave_${i + 1}`);
    const shape = u(`shape_${i + 1}`);
    return {
      curve: curve(`Voice ${i + 1}`, [0, 2], [-1.05, 1.05], 56),
      series: [{
        color: colors[i],
        points: [0, 1].flatMap((cycle) => phases.map((p): [number, number] => [cycle + p, oscSample(wave, p, shape) * u(`mix_${i + 1}`)])),
      }],
    };
  });

  const stereo: ChordismPlot = {
    curve: curve('Voice level and stereo place: left to right', [-0.03, 1.03], [0, 1.05]),
    series: VOICES.map((i) => ({ color: colors[i], points: [[morph.pans[i], 0], [morph.pans[i], levels[i]]] })),
    readout: levels.map((g) => `${Math.round(g * 100)}%`).join(' '),
  };

  const mode = get('filter_mode');
  const slope24 = get('filter_slope') === 1;
  const filter: ChordismPlot = {
    curve: curve('Filter response: 20 Hz to 20 kHz', [20, 20000], [FILTER_DB_MIN, FILTER_DB_MAX], 84, 'log'),
    series: [{
      color: line, fill: true,
      points: logFrequencies(128).map((f): [number, number] =>
        [f, clamp(filterDb(mode, slope24, u('filter_cutoff'), u('filter_resonance'), f), FILTER_DB_MIN, FILTER_DB_MAX)]),
    }],
    readout: `${fmtHz(cutoffToHz(u('filter_cutoff')))}  ${mode === 0 ? '24 dB ladder' : slope24 ? '24 dB' : '12 dB'}`,
  };

  const envelope = (label: string, modeKey: string, attackKey: string, releaseKey: string, releaseName: string,
    level: (env: number) => number, yDomain: readonly [number, number], extra: string): ChordismPlot => {
    const a = envSeconds(u(attackKey));
    const r = envSeconds(u(releaseKey));
    const points = envelopePoints(get(modeKey), a, r, 0.3 * (a + r));
    return {
      curve: curve(label, [0, points[points.length - 1][0]], yDomain),
      series: [{ color: line, fill: yDomain[0] === 0, points: points.map(([t, v]): [number, number] => [t, level(v)]) }],
      readout: `A ${fmtMs(a * 1000)}  ${releaseName} ${fmtMs(r * 1000)}${extra}`,
    };
  };
  const cutoff = u('filter_cutoff');
  const depth = u('filter_env_depth');
  const filterEnvelope = envelope('Cutoff over time: knob position, bottom 20 Hz, top 20 kHz', 'fenv_mode',
    'filter_env_attack', 'filter_env_decay', 'D', (env) => clamp(cutoff + env * depth, 0, 1), [-0.02, 1.02],
    `  peak ${fmtHz(cutoffToHz(cutoff + depth))}`);
  const amp: ChordismPlot = get('vca_drone')
    ? { curve: curve('Level over time', [0, 1], [0, 1.05]), series: [{ color: line, fill: true, points: [[0, u('volume')], [1, u('volume')]] }], readout: 'Drone: always open' }
    : envelope('Level over time', 'vca_mode', 'attack', 'release', 'R', (env) => env * u('volume'), [0, 1.05], '');

  // Tremolo gain: 1 - depth * 0.5 * (1 - lfo). The other LFOs: lfo * depth around their knob.
  const lfo = (label: string, prefix: string, modeKey: string | null, tremolo = false): ChordismPlot => {
    const hz = lfoHz(u(`${prefix}_rate`));
    const amount = u(`${prefix}_depth`);
    const shape = get(`${prefix}_shape`);
    const oneShot = modeKey !== null && get(modeKey) === 2;
    // shortcut: window 2 s up to 8 Hz, then 16 cycles, so fast rates stay readable; the readout carries the real rate.
    const windowSeconds = Math.min(2, 16 / hz);
    return {
      curve: curve(label, [0, windowSeconds], tremolo ? [0, 1.05] : [-1.05, 1.05], 56),
      series: [{
        color: line,
        points: linspace(0, windowSeconds, 400).map((t): [number, number] => {
          const turns = t * hz;
          const value = lfoSample(shape, oneShot ? Math.min(1, turns) : turns % 1);
          return [t, tremolo ? 1 - amount * 0.5 * (1 - value) : value * amount];
        }),
      }],
      readout: `${hz < 10 ? hz.toFixed(2) : hz.toFixed(1)} Hz  ${windowSeconds.toFixed(2)} s shown`,
    };
  };

  return {
    chord: [chord],
    oscillators,
    morph: [stereo],
    filter: [filter],
    filterEnvelope: [filterEnvelope],
    amp: [amp],
    shapeLfo: [lfo('Shape movement', 'lfo', 'shape_lfo_mode')],
    morphLfo: [lfo('Morph movement', 'lm_lfo', 'lm_lfo_mode')],
    panMorphLfo: [lfo('Pan morph movement', 'pm_lfo', 'pm_lfo_mode')],
    filterLfo: [lfo('Cutoff movement', 'filter_lfo', 'filter_lfo_mode')],
    tremolo: [lfo('Level movement', 'amp_lfo', null, true)],
  };
}
