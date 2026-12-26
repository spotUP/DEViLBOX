/**
 * Surge XT: the laws behind the pictures of the knob panel (SurgeControls).
 * Every parameter reaches the panel as 0..1 (the engine speaks setParameter01); the maps to seconds, Hz and dB and the
 * curve shapes are read from the Surge source under third-party/surge-xt, cited per function. No imports: pure math.
 * The pictures show the base setting: no key tracking, no modulation.
 */

export type SurgePoint = [number, number];

const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));

// ── Value maps (src/common/Parameter.cpp: get_value_f01 / set_value_f01) ────────────────────────────────────────────

/** A whole-number parameter (a type, a shape) from its 0..1 value: (int)((1 / 0.99) * (v - 0.005) * (max - min) + 0.5) + min. */
export const surgeInt = (v: number, max: number, min = 0): number =>
  clamp(Math.floor(((v - 0.005) / 0.99) * (max - min) + 0.5) + min, min, max);
/** A switch: on above 0.5. */
export const surgeBool = (v: number): boolean => v > 0.5;

/** ct_envtime -8..5, a stage lasts 2^x seconds (envelope_rate_linear). */
export const envelopeSeconds = (v: number): number => Math.pow(2, -8 + 13 * v);
/** ct_lforate -7..9, 2^x Hz. */
export const lfoHertz = (v: number): number => Math.pow(2, -7 + 16 * v);
/** ct_freq_audible -60..70 semitones around 440 Hz. */
export const cutoffNote = (v: number): number => -60 + 130 * v;
/** ct_freq_mod -96..96 semitones: Filter 2 cutoff in offset mode, added to the Filter 1 cutoff (SurgeVoice.cpp). */
export const cutoffOffsetNote = (v: number): number => -96 + 192 * v;
export const noteHertz = (note: number): number => 440 * Math.pow(2, note / 12);
/** The 0..1 value of a cutoff in Hz (the inverse of cutoffNote + noteHertz), for a drag in the picture. */
export const hertzToCutoff = (hz: number): number => clamp((12 * Math.log2(hz / 440) + 60) / 130);
/** ct_amplitude: dB = 18 * log2(x) (amp_to_db, DSPUtils.h). */
export const levelDecibel = (v: number): number => (v <= 0 ? -Infinity : 18 * Math.log2(v));

export const fmtSeconds = (s: number): string => (s < 1 ? `${(s * 1000).toFixed(s < 0.01 ? 1 : 0)} ms` : `${s.toFixed(2)} s`);
export const fmtHertz = (hz: number): string =>
  hz < 10 ? `${hz.toFixed(2)} Hz` : hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(2)} kHz`;
export const fmtDecibel = (db: number): string => (Number.isFinite(db) ? `${db.toFixed(1)} dB` : '-inf dB');
export const fmtPercent = (v: number): string => `${Math.round(v * 100)} %`;

// ── Names (SurgeStorage.h: osc_type_names, fut_names, fbc_names, lt_names, fx_type_names) ───────────────────────────

export const SURGE_OSCILLATOR_TYPES = ['Classic', 'Sine', 'Wavetable', 'S&H Noise', 'Audio Input', 'FM3', 'FM2', 'Window', 'Modern',
  'String', 'Twist', 'Alias'];
export const SURGE_LFO_TYPES = ['Sine', 'Triangle', 'Square', 'Sawtooth', 'Noise', 'Sample & Hold', 'Envelope', 'Step Sequencer', 'MSEG', 'Formula'];
export const SURGE_FILTER_CONFIGURATIONS = ['Serial 1', 'Serial 2', 'Serial 3', 'Dual 1', 'Dual 2', 'Stereo', 'Ring', 'Wide'];
export const SURGE_EFFECT_TYPES = ['Off', 'Delay', 'Reverb 1', 'Phaser', 'Rotary Speaker', 'Distortion', 'EQ', 'Frequency Shifter',
  'Conditioner', 'Chorus', 'Vocoder', 'Reverb 2', 'Flanger', 'Ring Modulator', 'Airwindows', 'Neuron', 'Graphic EQ', 'Resonator',
  'CHOW', 'Exciter', 'Ensemble', 'Combulator', 'Nimbus', 'Tape', 'Treemonster', 'Waveshaper', 'Mid-Side Tool', 'Spring Reverb',
  'Bonsai', 'Audio Input', 'Floaty Delay', 'Convolution'];
export const SURGE_FILTER_TYPES = ['Off', 'LP 12 dB', 'LP 24 dB', 'LP Legacy Ladder', 'HP 12 dB', 'HP 24 dB', 'BP 12 dB', 'N 12 dB',
  'FX Comb +', 'FX Sample & Hold', 'LP Vintage Ladder', 'LP OB-Xd 12 dB', 'LP OB-Xd 24 dB', 'LP K35', 'HP K35', 'LP Diode Ladder',
  'LP Cutoff Warp', 'HP Cutoff Warp', 'N Cutoff Warp', 'BP Cutoff Warp', 'HP OB-Xd 12 dB', 'N OB-Xd 12 dB', 'BP OB-Xd 12 dB',
  'BP 24 dB', 'N 24 dB', 'FX Comb -', 'FX Allpass', 'FX Cutoff Warp AP', 'LP Res Warp', 'HP Res Warp', 'N Res Warp', 'BP Res Warp',
  'FX Res Warp AP', 'MULTI Tri-pole', 'MULTI Fast SVF', 'MULTI Xpander'];

// ── Envelopes (src/common/dsp/modulators/ADSRModulationSource.h, digital mode) ──────────────────────────────────────

export interface SurgeEnvelope {
  /** Stage times as 0..1 parameter values. */
  attack: number; decay: number; release: number;
  sustain: number;
  /** 0, 1 or 2. */
  attackShape: number; decayShape: number; releaseShape: number;
}

/** The time axis is normalised: a stage is as wide as its knob position (0..1), the held sustain is ENVELOPE_HOLD wide. */
export const ENVELOPE_HOLD = 0.5;
export const ENVELOPE_SPAN = 3 + ENVELOPE_HOLD;
const STEPS = 24;

/** Where the three stages end on the normalised axis: the points a drag moves. */
export function envelopeCorners(e: SurgeEnvelope): { attack: SurgePoint; decay: SurgePoint; release: SurgePoint } {
  const decayEnd = e.attack + e.decay;
  return { attack: [e.attack, 1], decay: [decayEnd, e.sustain], release: [decayEnd + ENVELOPE_HOLD + e.release, 0] };
}

/** Digital ADSR. Attack sqrt(p) | p | p^2; decay falls from 1 as (1-p) | (1-p)^2 | (1-p)^3 and stops at sustain; release sustain * (1-p)^(1+shape). */
export function envelopePoints(e: SurgeEnvelope): SurgePoint[] {
  const corners = envelopeCorners(e);
  const points: SurgePoint[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const p = i / STEPS;
    points.push([e.attack * p, e.attackShape === 0 ? Math.sqrt(p) : e.attackShape === 1 ? p : p * p]);
  }
  for (let i = 1; i <= STEPS; i++) {
    const p = i / STEPS;
    points.push([e.attack + e.decay * p, Math.max(e.sustain, Math.pow(1 - p, 1 + e.decayShape))]);
  }
  points.push([corners.decay[0], e.sustain], [corners.decay[0] + ENVELOPE_HOLD, e.sustain]);
  for (let i = 1; i <= STEPS; i++) {
    const p = i / STEPS;
    points.push([corners.decay[0] + ENVELOPE_HOLD + e.release * p, e.sustain * Math.pow(1 - p, 1 + e.releaseShape)]);
  }
  return points;
}

// ── LFOs (src/common/dsp/modulators/LFOModulationSource.cpp) ────────────────────────────────────────────────────────

/** bend1: x - a*x*x + a with a = 0.5 * deform, applied twice. */
function bend1(x: number, deform: number): number {
  const a = 0.5 * deform;
  const once = x - a * x * x + a;
  return once - a * once * once + a;
}

/**
 * One cycle of an LFO shape, x = 0..1 of the cycle from the start phase, y = -1..1.
 * Only Sine, Triangle, Square and Sawtooth (types 0..3) follow from the parameters; the others return null:
 * Noise and Sample & Hold are random, Envelope has no wave, Step Sequencer, MSEG and Formula data are not parameters.
 * Deform is drawn as deform type 1; types 2 and 3 are a parameter attribute the panel cannot read.
 */
export function lfoWavePoints(type: number, startPhase: number, deform: number, amplitude: number, unipolar: boolean): SurgePoint[] | null {
  if (type < 0 || type > 3) return null;
  const points: SurgePoint[] = [];
  const count = 128;
  for (let i = 0; i <= count; i++) {
    const x = i / count;
    const phase = (x + startPhase) % 1;
    let out: number;
    if (type === 0) out = bend1(Math.sin(2 * Math.PI * phase), deform); // table lookup of sin(pi * (2 - 4 * phase) / 2)
    else if (type === 1) out = bend1(-1 + 4 * (phase > 0.5 ? 1 - phase : phase), deform);
    else if (type === 2) out = phase > 0.5 + 0.5 * deform ? -1 : 1;
    else out = bend1(1 - 2 * phase, deform);
    if (unipolar) out = 0.5 + 0.5 * out;
    points.push([x, out * amplitude]);
  }
  return points;
}

export interface SurgeLfoEnvelope { delay: number; attack: number; hold: number; decay: number; sustain: number; release: number }
export const LFO_ENVELOPE_SPAN = 5 + ENVELOPE_HOLD;

/** The LFO envelope: delay at 0, straight attack to 1, hold, straight decay to sustain, straight release. Normalised axis as above. */
export function lfoEnvelopePoints(e: SurgeLfoEnvelope): SurgePoint[] {
  let x = e.delay;
  const points: SurgePoint[] = [[0, 0], [x, 0]];
  points.push([(x += e.attack), 1]);
  points.push([(x += e.hold), 1]);
  points.push([(x += e.decay), e.sustain]);
  points.push([(x += ENVELOPE_HOLD), e.sustain]);
  points.push([x + e.release, 0]);
  return points;
}

// ── Filters (libs/sst/sst-filters: FilterCoefficientMaker_Impl.h, QuadFilterUnit_Impl.h) ────────────────────────────

export interface SurgeFilter {
  /** Index in SURGE_FILTER_TYPES. */
  type: number;
  subtype: number;
  /** Cutoff in semitones around 440 Hz. */
  note: number;
  resonance: number;
}

export const FILTER_HZ: readonly [number, number] = [20, 20000];
export const FILTER_DB: readonly [number, number] = [-48, 30];

type Complex = [number, number];
const mul = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a: Complex, b: Complex): Complex => {
  const d = b[0] * b[0] + b[1] * b[1] || 1e-30;
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};

type Band = 'low' | 'high' | 'band' | 'notch';
const FILTER_KINDS: Record<number, { band: Band; fourPole: boolean }> = {
  1: { band: 'low', fourPole: false }, 2: { band: 'low', fourPole: true },
  4: { band: 'high', fourPole: false }, 5: { band: 'high', fourPole: true },
  6: { band: 'band', fourPole: false }, 23: { band: 'band', fourPole: true },
  7: { band: 'notch', fourPole: false }, 24: { band: 'notch', fourPole: true },
};

/** True when the response of this type and subtype follows from the parameters (see filterResponse). */
export function filterIsDrawn(type: number, subtype: number): boolean {
  const kind = FILTER_KINDS[type];
  return !!kind && subtype >= 0 && subtype <= (kind.band === 'notch' ? 1 : 2);
}

/**
 * Small-signal response in dB at `hz`, or null for a type the panel does not derive (ladders, OB-Xd, K35, diode, warp,
 * comb, sample & hold, allpass, tri-pole, multi-mode, the legacy band-pass subtypes). `sampleRate` is the audio rate;
 * the filters run at twice that. Subtype 0 of low, high and band pass is the two-pass state-variable filter
 * (Coeff_SVF + SVF*Aquad); subtypes 1 (driven) and 2 (clean) and the notches are biquads (Coeff_LP12, Coeff_HP12,
 * Coeff_BP12, Coeff_Notch and their 24 dB forms, which run the same biquad twice). The soft clipper in the loop is not
 * part of a small-signal response; a driven filter past self-oscillation shows as a peak that leaves the plot.
 */
export function filterResponse(f: SurgeFilter, sampleRate: number, hz: number): number | null {
  const kind = FILTER_KINDS[f.type];
  if (!kind || !filterIsDrawn(f.type, f.subtype)) return null;
  const rate = 2 * sampleRate;
  const note = clamp(f.note, -55, 75); // boundFreq
  const freq = noteHertz(note);
  const reso = clamp(f.resonance);
  const w = (2 * Math.PI * hz) / rate;
  const E: Complex = [Math.cos(w), Math.sin(w)];
  let H: Complex;

  if (kind.band !== 'notch' && f.subtype === 0) {
    // Coeff_SVF, then per sample two Chamberlin passes on the same input (SVFLP12Aquad and siblings).
    const F = 2 * Math.sin(Math.PI * Math.min(0.11, (freq * 0.5) / rate));
    const R = Math.sqrt(reso);
    const overshoot = kind.fourPole && kind.band !== 'band' ? 0.1 : 0.15;
    const Q = Math.min(2 - R * (2 + overshoot) + F * F * overshoot * 0.9, Math.min(2, 2 - 1.52 * F));
    const gain = 1 - 0.65 * R;
    // One pass: [band, low]' = A1 [band, low] + b1 * in, with A1 = [[a, -F], [F, 1]], b1 = [F, 0]. Two passes: A = A1^2, B = A1 b1 + b1.
    const a = 1 - F * F - F * Q;
    const A00 = a * a - F * F, A01 = -a * F - F, A10 = a * F + F, A11 = 1 - F * F;
    const B0 = a * F + F, B1 = F * F;
    const d0: Complex = [E[0] - A00, E[1]], d1: Complex = [E[0] - A11, E[1]];
    const det = mul(d0, d1); det[0] -= A01 * A10;
    const X0 = div([B0 * d1[0] + A01 * B1, B0 * d1[1]], det); // band state before the sample
    const X1 = div([B1 * d0[0] + A10 * B0, B1 * d0[1]], det); // low state before the sample
    const low = mul(E, X1), band = mul(E, X0);
    if (kind.band === 'low') H = low;
    else if (kind.band === 'band') H = band;
    else H = [1 - low[0] - Q * (a * X0[0] - F * X1[0] + F), -low[1] - Q * (a * X0[1] - F * X1[1])]; // H2 = in - L2 - Q * B
    if (kind.fourPole) H = mul(H, H);
    H = [H[0] * gain, H[1] * gain];
  } else {
    const driven = f.subtype === 1;
    const shaped = clamp(1 - (1 - reso) * (1 - reso));
    let qInverse: number;
    if (kind.band === 'notch') qInverse = f.subtype === 1 ? 1 - 0.99 * shaped : 2.5 - 2.49 * shaped; // Coeff_Notch
    else if (driven) {
      const scaled = reso * Math.max(0, 1 - Math.max(0, (note - 58) * 0.05));
      qInverse = kind.fourPole ? 1 - 1.05 * clamp(scaled, 0.001, 1) : 1 - 1.05 * clamp(1 - (1 - scaled) * (1 - scaled), 0.001, 1);
    } else qInverse = kind.fourPole ? 2.5 - 2.3 * reso : 2.5 - 2.45 * shaped; // Map4PoleResonance / Map2PoleResonance
    const wc = (2 * Math.PI * freq) / rate;
    const cos = Math.cos(wc), sin = Math.sin(wc);
    let alpha = sin * qInverse;
    if (kind.band !== 'notch' && (kind.band !== 'low' || driven)) alpha = Math.min(alpha, Math.sqrt(1 - cos * cos) - 0.0001);
    let gain = kind.band === 'notch' ? 1 : driven ? 1 - 0.5 * reso * reso : 1 - 0.25 * reso * reso; // resoscale
    let b: [number, number, number];
    if (kind.band === 'low') b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
    else if (kind.band === 'high') b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
    else if (kind.band === 'band') { const q = 0.5 / qInverse; if (driven) gain *= 2; b = [q * alpha, 0, -q * alpha]; }
    else b = [1, -2 * cos, 1];
    const E1: Complex = [E[0], -E[1]], E2 = mul(E1, E1);
    const poly = (c: readonly [number, number, number]): Complex => [c[0] + c[1] * E1[0] + c[2] * E2[0], c[1] * E1[1] + c[2] * E2[1]];
    H = div(poly([b[0] * gain, b[1] * gain, b[2] * gain]), poly([1 + alpha, -2 * cos, 1 - alpha]));
    if (kind.fourPole) H = mul(H, H);
  }
  const magnitude = Math.hypot(H[0], H[1]);
  return magnitude <= 1e-12 ? FILTER_DB[0] : Math.max(FILTER_DB[0], 20 * Math.log10(magnitude));
}

/** The response over 20 Hz .. 20 kHz as [Hz, dB] points, or null when the type is not derived. */
export function filterResponsePoints(f: SurgeFilter, sampleRate: number): SurgePoint[] | null {
  if (!filterIsDrawn(f.type, f.subtype)) return null;
  const count = 120;
  const points: SurgePoint[] = [];
  for (let i = 0; i < count; i++) {
    const hz = FILTER_HZ[0] * Math.pow(FILTER_HZ[1] / FILTER_HZ[0], i / (count - 1));
    if (hz >= sampleRate / 2) break;
    points.push([hz, filterResponse(f, sampleRate, hz) ?? FILTER_DB[0]]);
  }
  return points;
}

// ============================================================================
// Pictures the engine renders itself (juce-wasm/surge/SurgeWASM.cpp, 'picture')
// ============================================================================

export const SURGE_LFO_STEP_SEQUENCER = SURGE_LFO_TYPES.indexOf('Step Sequencer');
export const SURGE_LFO_FORMULA = SURGE_LFO_TYPES.indexOf('Formula');
export const SURGE_STEPS = 16;

/** Engine levels spread evenly from 0 to `span`. */
export const picturePoints = (levels: ArrayLike<number>, span = 1): SurgePoint[] =>
  Array.from(levels, (level, i): SurgePoint => [levels.length > 1 ? (i / (levels.length - 1)) * span : 0, level]);

/** Step values (-1..1) as a staircase over 0..steps.length. */
export const stepPoints = (steps: ArrayLike<number>): SurgePoint[] =>
  Array.from(steps).flatMap((level, i): SurgePoint[] => [[i, level], [i + 1, level]]);

/** The step under a pointer at fraction `x` of the plot. */
export const stepAt = (x: number): number => Math.min(SURGE_STEPS - 1, Math.max(0, Math.floor(x * SURGE_STEPS)));

// ── Parameters that are a list of names, not a range (SurgePatch.cpp control types, Parameter.cpp get_display) ───────
/** sst-waveshapers WaveshaperConfiguration.h, wst_names. */
export const SURGE_WAVESHAPER_TYPES = ['Off', 'Soft', 'Hard', 'Asymmetric', 'Sine', 'Digital', 'Soft Harmonic 2', 'Soft Harmonic 3',
  'Soft Harmonic 4', 'Soft Harmonic 5', 'Full Wave', 'Half Wave Positive', 'Half Wave Negative', 'Soft Rectifier', 'Single Fold',
  'Double Fold', 'West Coast Fold', 'Additive 1+2', 'Additive 1+3', 'Additive 1+4', 'Additive 1+5', 'Additive 12345',
  'Additive Saw 3', 'Additive Square 3', 'Fuzz', 'Fuzz Soft Clip', 'Heavy Fuzz', 'Fuzz Center', 'Fuzz Soft Edge', 'Sin+x',
  'Sin 2x + x', 'Sin 3x + x', 'Sin 7x + x', 'Sin 10x + x', '2 Cycle', '7 Cycle', '10 Cycle', '2 Cycle Bound', '7 Cycle Bound',
  '10 Cycle Bound', 'Medium', 'OJD', 'Soft Single Fold'];
/** sst-filters FilterConfiguration.h, fut_subcount: how many subtypes each filter type has. */
export const SURGE_FILTER_SUBTYPE_COUNTS = [0, 3, 3, 4, 3, 3, 5, 2, 2, 0, 6, 2, 5, 5, 5, 4, 12, 12, 12, 12, 2, 2, 2, 3, 2, 2, 0, 12,
  8, 8, 8, 8, 8, 12, 9, 15];
/** The subtype parameter runs 0..15 for every type; only the first fut_subcount values mean something. */
const SURGE_FILTER_SUBTYPES = Array.from({ length: 16 }, (_, i) => `Subtype ${i + 1}`);

const SURGE_LISTS: [name: RegExp, options: string[]][] = [
  [/ Osc \d Type$/, SURGE_OSCILLATOR_TYPES],
  [/ Filter \d Type$/, SURGE_FILTER_TYPES],
  [/ Filter \d Subtype$/, SURGE_FILTER_SUBTYPES],
  [/ Filter Configuration$/, SURGE_FILTER_CONFIGURATIONS],
  [/ LFO \d Type$/, SURGE_LFO_TYPES],
  [/ FX Type$/, SURGE_EFFECT_TYPES],
  [/ Waveshaper Type$/, SURGE_WAVESHAPER_TYPES],
  [/ Envelope Mode$/, ['Digital', 'Analog']],
  [/ Attack Shape$/, ['Convex', 'Linear', 'Concave']],
  [/ (Decay|Release) Shape$/, ['Linear', 'Quadratic', 'Cubic']],
  [/ LFO \d Trigger Mode$/, ['Freerun', 'Keytrigger', 'Random']],
  [/ (Osc \d|Ring Modulation \dx\d|Noise) Route$/, ['Filter 1', 'Both', 'Filter 2']],
  [/ FM Routing$/, ['Off', '2 > 1', '3 > 2 > 1', '2 > 1 < 3']],
  [/ Play Mode$/, ['Poly', 'Mono', 'Mono (Single Trigger)', 'Mono (Fingered Portamento)', 'Mono (Single Trigger & Fingered Portamento)', 'Latch (Monophonic)']],
  [/^Active Scene$/, ['A', 'B']],
  [/^Scene Mode$/, ['Single', 'Key Split', 'Dual', 'Channel Split']],
  [/^Character$/, ['Warm', 'Neutral', 'Bright']],
  [/^FX Chain Bypass$/, ['All FX', 'No Send FX', 'No Send and Global FX', 'All FX Off']],
];
const SURGE_SWITCH = / (Mute|Solo|Unipolar|Filter 2 Offset Mode|Link Resonance|Osc \d Keytrack|Osc \d Retrigger)$/;

/** The names of the values of a list parameter, in engine order; null for a range or a switch. */
export const surgeOptions = (name: string): string[] | null => SURGE_LISTS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
/** An on/off parameter (the ct_bool types). */
export const surgeIsSwitch = (name: string): boolean => SURGE_SWITCH.test(name);
/** The 0..1 value of whole step `i` of `min..max`: the inverse of surgeInt. */
export const surgeIntValue = (i: number, max: number, min = 0): number => (max > min ? 0.005 + (0.99 * (i - min)) / (max - min) : 0.005);
