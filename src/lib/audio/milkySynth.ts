/**
 * MilkySynth: the small synths of MilkyTracker that render straight into a sample slot.
 *
 * Ported line by line from MilkyTracker (GPL-3-or-later), src/tracker/Synth.h, Synth.cpp, Synths.cpp by
 * Leon van Kammen (coderofsalvation), with the code they call:
 *  - synth/SynthFM.cpp: JamToySynth by Riku Salminen (the FM synth)
 *  - synth/SynthPL.h: pl_synth by Dominic Szablewski (MIT), after Sonant by Jake Taylor (Ferris / Youth Uprising)
 *  - UNZ: after FSM Kick by Krzysztof Foltman (GPL-2-or-later)
 *  - fx/Convolver.cpp (reverb), fx/Filter.cpp, VRand.h, and the waveform, fold and scale tools of
 *    SampleEditor.cpp by Peter Barth and the MilkyTracker team
 * Upstream commit e3ceb05105e8c5bdc907d6451245bf5a1926b1f9.
 *
 * The source is followed as written, its integer casts included: in Sonant `(uint8_t)256` makes the row
 * length 0 (arpeggio patterns sound as chords) and `(uint8_t)512` makes the master level 0 for trigger
 * algorithm 1 (silence). Differences from the C++, all listed in
 * thoughts/shared/research/milkysynth-parameter-audit-2026-12-26.md: stack variables the source leaves
 * unset start at 0, C rand() is a seeded generator here, and a float index that overflows int reads
 * table entry 0 (what x86 does).
 */
import { fft, ifft } from './SpectralFilter';

export const MILKY_SAMPLE_RATE = 44100;
/** SYN_PARAM_MAX_VALUE: one printable character (ASCII 40..126) per parameter. */
export const MILKY_PARAM_MAX = 86;
const PARAM_CHARS = 30;
const PREFIX = 'M1';
const OFFSET_CHAR = 40;

export type MilkyLoop = 'off' | 'forward' | 'pingpong';
export interface MilkyRender { pcm: Float32Array; loop: MilkyLoop }

export interface MilkyParam {
  /** Name on the MilkyTracker slider. */
  source: string;
  label: string;
  group: string;
  min: number;
  max: number;
  def: number;
  /** Names of the values min..max when the slider picks one of a list. */
  options?: string[];
  title: string;
}
export interface MilkySynthDef { id: number; name: string; params: MilkyParam[] }

const M = MILKY_PARAM_MAX;
const p = (source: string, label: string, group: string, min: number, max: number, def: number, title: string, options?: string[]): MilkyParam =>
  ({ source, label, group, min, max, def, title, options });

const WAVES_FM = ['Sine', 'Square', 'Sawtooth', 'Triangle', 'Noise'];
const WAVES_PL = ['Sine', 'Square', 'Sawtooth', 'Triangle'];
const LOOP_FOLDS = ['Off', 'Forward', 'Ping-Pong', ...Array.from({ length: 8 }, (_, i) => `Forward, Folded ${i + 1} x`)];
const pairs = (names: string[]) => names.flatMap((a) => names.map((b) => `${a} + ${b}`));

/** Parameter 0 of every synth is the synth choice itself; these tables start at parameter 1. */
export const MILKY_SYNTHS: MilkySynthDef[] = [
  { id: 0, name: 'FM', params: [
    p('volume', 'Volume', 'Output', 0, M, 27, 'Output level; rises steeply in the upper half'),
    p('size', 'Size', 'Output', 1, 12, 4, 'Length in steps of a sixth of a second'),
    p('attack', 'Attack', 'Envelope', 0, M, 0, 'Rise time of the envelope'),
    p('decay', 'Decay', 'Envelope', 1, M, 7, 'Decay time and sustain level of the envelope'),
    p('release', 'Release', 'Envelope', 0, M, 9, 'Release time of the envelope'),
    p('algorithm', 'Algorithm', 'Oscillators', 0, 4, 0, 'How Carrier Frequency and Modulator Frequency are read',
      ['Modulator Fast', 'Both as Notes', 'Both as Notes, Phase Offset', 'Carrier Low Note, Modulator Free', 'Modulator Very Slow']),
    p('carrier freq', 'Carrier Frequency', 'Oscillators', 0, M, 24, 'Carrier pitch in semitones'),
    p('SIN SQ SAW TRI NOIZ (carrier)', 'Carrier Waveform', 'Oscillators', 1, 5, 1, 'Waveform of the carrier', WAVES_FM),
    p('AMP (carrier)', 'Carrier Amplitude', 'Oscillators', 0, M, 92, 'Level of the carrier'),
    p('mod freq', 'Modulator Frequency', 'Oscillators', 0, M, 49, 'Modulator rate or pitch, by Algorithm'),
    p('SIN SQ SAW TRI NOIZ (modulator)', 'Modulator Waveform', 'Oscillators', 1, 5, 1, 'Waveform of the modulator', WAVES_FM),
    p('AMP (modulator)', 'Modulator Amplitude', 'Oscillators', 0, M, 79, 'Level of the modulator'),
    p('NO AM FM RI TRE VIB KS', 'Modulation', 'Oscillators', 0, 6, 3, 'How the modulator acts on the carrier',
      ['None', 'Amplitude', 'Frequency', 'Ring', 'Tremolo', 'Vibrato', 'Karplus-Strong']),
    p('transient', 'Transient', 'Transient', 0, M, 92, 'Pitch jump at the start of the note'),
    p('SIZE (transient)', 'Transient Size', 'Transient', 1, M, 15, 'Length of the pitch jump'),
    p('feedback', 'Feedback', 'Transient', 0, M, 11, 'Drive into the sine fold: more overtones'),
    p('delay', 'Delay', 'Delay', 0, M, 0, 'Level of the echo'),
    p('SIZE (delay)', 'Delay Size', 'Delay', 0, M, 10, 'Echo time'),
    p('FEEDBACK (delay)', 'Delay Feedback', 'Delay', 0, M, 0, 'How much of the echo repeats'),
    p('spacetime', 'Spacetime', 'Space', 0, M, 61, 'Reverb amount and size'),
    p('filter', 'Filter', 'Space', 0, M, 0, 'Band pass frequency; off near 0'),
    p('loop type', 'Loop Type', 'Space', 0, 10, 1, 'Forward renders past the end and adds the excess to the start; each fold halves the sample', LOOP_FOLDS),
  ] },
  { id: 1, name: 'Cycle', params: [
    p('volume', 'Volume', 'Output', 0, M, 43, 'Output level'),
    p('wave amp', 'Wave Amplitude', 'Wave', 0, M, 70, 'Level of the waveform before the fold'),
    p('wave type', 'Wave Type', 'Wave', 1, 9, 1, 'Waveform of the cycle',
      ['Sine', 'Square', 'Triangle', 'Sawtooth', 'Half Sine', 'Absolute Sine', 'White Noise', 'Pink Noise', 'Brown Noise']),
    p('multiply', 'Multiply', 'Wave', 0, M, 1, 'Number of periods in the 100 frames, less one'),
    p('feedback', 'Feedback', 'Wave', 0, M, 0, 'Drive into the sine fold: more overtones'),
    p('AM', 'Amplitude Modulation', 'Wave', 0, M, 0, 'Multiplies the cycle with a second sine'),
    p('loop type', 'Loop Type', 'Wave', 1, 2, 1, 'Loop over the whole cycle', ['Forward', 'Ping-Pong']),
  ] },
  { id: 2, name: 'Sonant', params: [
    p('osc mix', 'Oscillator Mix', 'Oscillators', 0, M, 43, 'Balance between oscillator 1 and oscillator 2'),
    p('attack', 'Attack', 'Envelope', 0, M, 0, 'Rise time'),
    p('decay', 'Decay', 'Envelope', 1, M, 67, 'Sustain and release time'),
    p('noise', 'Noise', 'Oscillators', 0, M, 0, 'Level of the noise oscillator'),
    p('osc waveforms', 'Oscillator Waveforms', 'Oscillators', 0, 15, 10, 'Waveform of oscillator 1 and oscillator 2', pairs(WAVES_PL)),
    p('OCTAVES', 'Octaves', 'Oscillators', 0, 15, 5, 'Octave of oscillator 1 and oscillator 2', pairs(['-2', '-1', '0', '+1'])),
    p('ENVELOPE MODE', 'Envelope to Pitch', 'Oscillators', 0, 3, 0, 'Which oscillator pitch follows the envelope',
      ['Off', 'Oscillator 1', 'Oscillator 2', 'Both']),
    p('osc0', 'Oscillator 1 Semitone', 'Oscillators', 0, 43, 0, 'Pitch offset of oscillator 1'),
    p('DETUNE (osc0)', 'Oscillator 1 Detune', 'Oscillators', 0, M, 0, 'Fine detune of oscillator 1'),
    p('osc1', 'Oscillator 2 Semitone', 'Oscillators', 0, 43, 0, 'Pitch offset of oscillator 2'),
    p('DETUNE (osc1)', 'Oscillator 2 Detune', 'Oscillators', 0, M, 0, 'Fine detune of oscillator 2'),
    p('filter type', 'Filter Type', 'Filter', 1, 4, 2, 'State variable filter output', ['High Pass', 'Low Pass', 'Band Pass', 'Notch']),
    p('FREQ (filter)', 'Filter Frequency', 'Filter', 1, M, 43, 'Filter frequency'),
    p('RESONANCE', 'Filter Resonance', 'Filter', 5, M, 43, 'Filter resonance'),
    p('LFO amp/filter', 'LFO Target', 'LFO', 0, 3, 1, 'What the LFO value scales, as the source code does it',
      ['Oscillator 1 Pitch', 'Filter Frequency', 'Filter Frequency (same)', 'Oscillator 1 Pitch and Filter Frequency']),
    p('FREQ (LFO)', 'LFO Frequency', 'LFO', 0, M, 28, 'LFO rate; with the row length at 0 the LFO holds one value'),
    p('AMOUNT', 'LFO Amount', 'LFO', 0, M, 39, 'LFO depth'),
    p('WAVEFORM', 'LFO Waveform', 'LFO', 0, 3, 0, 'LFO waveform', WAVES_PL),
    p('delay', 'Delay', 'Space', 0, M, 0, 'Switches the cross-channel echo on'),
    p('trigger algo', 'Trigger Algorithm', 'Space', 1, 11, 8, 'Notes that are triggered together',
      ['Single Note (silent in MilkyTracker)', 'Octave Dyad', 'Minor Dyad', 'Major Dyad', 'Fifth Dyad', 'Major Triad', 'Minor Triad',
        'Major Seventh', 'Minor Seventh', 'Arpeggio Minor Seventh', 'Arpeggio Major Seventh']),
    p('spacetime', 'Spacetime', 'Space', 0, M, 32, 'Reverb amount and size'),
    p('loop type', 'Loop Type', 'Space', 0, 10, 2, 'Each fold halves the sample and loops it', LOOP_FOLDS),
  ] },
  { id: 3, name: 'UNZ', params: [
    p('volume', 'Volume', 'Output', 0, M, 57, 'Output level'),
    p('size', 'Size', 'Output', 0, M, 51, 'Length of the drum'),
    p('amp decay', 'Amplitude Decay', 'Output', 0, M, 84, 'Higher is a longer body'),
    p('frequency base', 'Frequency Base', 'Pitch', 0, M, 79, 'Higher is a slower pitch sweep'),
    p('BEGIN', 'Frequency Begin', 'Pitch', 1, M, 52, 'Pitch at the start'),
    p('MIDDLE', 'Frequency Middle', 'Pitch', 0, M, 68, 'Pitch in the middle of the sweep'),
    p('END', 'Frequency End', 'Pitch', 1, M, 12, 'Pitch at the end'),
    p('SHAPE', 'Frequency Shape', 'Pitch', 0, M, 66, 'Curve of the pitch sweep'),
    p('noise', 'Noise', 'Noise', 0, M, 0, 'Level of the noise body'),
    p('TRANSIENT VOL', 'Noise Transient Volume', 'Noise', 0, M, 61, 'Level of the noise click'),
    p('TRANSIENT SIZE', 'Noise Transient Size', 'Noise', 0, M, 25, 'Length of the noise click'),
    p('ATTACK', 'Noise Attack', 'Noise', 0, M, 30, 'Rise time of the noise body'),
    p('SUSTAIN', 'Noise Sustain', 'Noise', 0, M, 0, 'Hold time of the noise body'),
    p('RELEASE', 'Noise Release', 'Noise', 0, M, 10, 'Fall time of the noise body'),
    p('reverb', 'Reverb', 'Reverb', 1, M, 1, 'Level of the reverb on the high-passed drum'),
    p('HP FREQ', 'Reverb High Pass Frequency', 'Reverb', 0, M, 50, 'High pass before the reverb'),
    p('HP Q', 'Reverb High Pass Resonance', 'Reverb', 0, M, 10, 'Resonance of that high pass'),
    p('SIZE (reverb)', 'Reverb Size', 'Reverb', 1, M, 5, 'Length of the reverb'),
    p('feedback', 'Feedback', 'Output', 1, M, 1, 'Drive into the sine fold: more overtones'),
    p('attack', 'Attack', 'Output', 0, M, 0, 'Fade in'),
  ] },
];

/** Factory presets of Synth.h, in its order; the name is the source comment. */
export const MILKY_PRESETS: { name: string; text: string }[] = ([
  ['FM piano', 'M1(C*(51)D)vA)/)M),(Xt@()((((((('], ['CYCLE organ', 'M1)8n)(/()(((((((((((((((((((((('],
  ['SONANT organ', 'M1*l(?(0+(((((*~S)IM((.d)((((((('], ['SONANT bell', 'M1*o(?(03(S[9(*~S)IM((0d)((((((('],
  ['FM bell', 'M1(J+@?9G])~+*~)()<,*{VM)((((((('], ['CYCLE brass', 'M1)9n,(0()(((((((((((((((((((((('],
  ['SONANT airchamber', 'M1*l(/646((M*(*~S(=~((-x+((((((('], ['FM bell', 'M1(5+85,GF)~i+U*Ds+<2}~c)((((((('],
  ['sonant piano', 'M1*S2c(2-(((((*SS)5F((*H+((((((('], ['UNZ kick', 'M1+a[|w\\l4j(eAF(2)Z2-)(((((((((('],
  ['UNZ acoust kick', 'M1+a[vw~~7R(~o7(26R24)(((((((((('], ['FM 909 kick', 'M1(Y)(+),()b9+()U.)),;(((((((((('],
  ['FM 909 kick2', 'M1(Y)(*),3)p9+()U,)),;(((((((((('], ['UNZ snare', 'M1+l[[w|[Zl9bj7[8_V2/0(((((((((('],
  ['UNZ snare 2', 'M1+d[Qw|y2p9bj7(<__2/D(((((((((('], ['FM snare', 'M1(~*()+*4)~U-~)s,)0,;8m(((((((('],
  ['UNZ hihat', 'M1+/y~(~~)(X))-26~q-9)F((((((((('], ['FM hihat', 'M1(q*(06*u-8~*~+()9(*~9}(((((((('],
  ['UNZ tom', 'M1+Jy|W~]cU,h>(@[)(*))(((((((((('], ['FM flute', 'M1(~)(+9+()~5)~,BB(o=xFo)((((((('],
  ['PL junglepad', 'M1*S(k(2-(((((*SS)DO((0H*((((((('], ['FM', 'M1(V)(+)(()1,-})n/0(@b7((((((((('],
  ['FM', 'M1(++85,GJ-~J*b.(<A~3}v_)((((((('], ['FM', 'M1(L)(>((F+p@+W-()/n/Z(*((((((('],
  ['FM', 'M1(7)(>((F-p@+W-()/~/xFa*((((((('], ['FM', 'M1(J)(IG,F,pj*~*o))X/x((*((((((('],
  ['FM', 'M1(A)(BG*/+~t*{*()(;/x~()((((((('], ['FM', 'M1(Q*(E1)u+vP)/)@),(,M@(*((((((('],
  ['FM', 'M1(H+ioL)M)~X)[)()889{6(*((((((('], ['FM', 'M1(A+ioL,0)~X)[)()A89{6(*((((((('],
  ['FM', 'M1(I)(B.)~-~f-U.b[(~2}:Z*((((((('], ['FM', 'M1(9*(51,X)O/*X+B~7l~{Za)((((((('],
  ['FM', 'M1(?*A:@,(+vn,1*,Q1/A{I()((((((('], ['FM', 'M1(M+(*-*;+fZ)`,1Q9(A{X(*((((((('],
  ['FM', 'M1(T+()0+d)d~)(,--W(+{(*((((((('], ['FM', 'M1(X*().+O,[~)(,~)[(+{((*((((((('],
  ['FM', 'M1(B,(*.+i+b~-1*g)<~.{_(*((((((('], ['FM', 'M1(@*M;F+i+U~-(.()2(.t(()((((((('],
  ['FM', 'M1(3*:0:+~,AZ)r.`44~;~ea)((((((('], ['FM bg', 'M1(E-?5F,R)vK)A*()5(XtwJ)((((((('],
  ['FM tone', 'M1(?*85,,G)~()6*~4,(2}~()((((((('], ['CYCLE', 'M1)\\~)((()(((((((((((((((((((((('],
  ['CYCLE', 'M1)\\~+)*J*(((((((((((((((((((((('], ['CYCLE', 'M1)R~,h/()(((((((((((((((((((((('],
  ['CYCLE', 'M1)G~,(/()(((((((((((((((((((((('], ['CYCLE', 'M1)T~,((.)(((((((((((((((((((((('],
  ['CYCLE', 'M1)M~-(9()(((((((((((((((((((((('],
] as const).map(([name, text]) => ({ name, text }));

export interface MilkyPatch { synth: number; values: number[] }

export const defaultMilkyPatch = (synth: number): MilkyPatch =>
  ({ synth, values: MILKY_SYNTHS[synth].params.map((q) => q.def) });

/** ASCIISynthExport: "M1", the synth id, then one character per parameter, padded with "(". */
export function exportMilkyPatch(patch: MilkyPatch): string {
  let s = PREFIX + String.fromCharCode(patch.synth + OFFSET_CHAR);
  for (let i = 0; i < PARAM_CHARS - 1; i++) s += String.fromCharCode((i < patch.values.length ? Math.trunc(patch.values[i]) : 0) + OFFSET_CHAR);
  return s;
}

/**
 * ASCIISynthImport; null when the text is not a MilkySynth preset. Values are taken as written, as setParam does:
 * factory presets hold values past a slider's range (FM bell: Algorithm 31, which renders as the default case).
 */
export function importMilkyPatch(text: string): MilkyPatch | null {
  if (!text.startsWith(PREFIX) || text.length < 3) return null;
  const def = MILKY_SYNTHS[text.charCodeAt(2) - OFFSET_CHAR];
  if (!def) return null;
  const values = def.params.map((q, i) => {
    const c = text.charCodeAt(3 + i);
    return Number.isNaN(c) ? q.def : c - OFFSET_CHAR;
  });
  return { synth: def.id, values };
}

// ── Shared parts ─────────────────────────────────────────────────────────────────────────────────────

const N = (x: number) => (1 / M) * x;
const TAU = 2 * Math.PI;

/** C rand() / RAND_MAX stand-in (mulberry32). */
function makeRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** VRand.h */
class VRand {
  private seed: number;
  private count = 1;
  private brownSum = 0;
  private pinkSum = 0;
  private store = new Float32Array(16);
  private bits = new Uint32Array(1);
  private asFloat = new Float32Array(this.bits.buffer);
  constructor(seed: number) { this.seed = seed >>> 0; }
  white(scale = 0.5): number {
    this.seed = (Math.imul(this.seed, 196314165) + 907633515) >>> 0;
    this.bits[0] = (this.seed >>> 9) | 0x40000000;
    return (this.asFloat[0] - 3) * scale;
  }
  pink(): number {
    let k = 0;
    while (((this.count >> k) & 1) === 0 && k < 4) k++;
    const prev = this.store[k];
    for (;;) {
      let r = this.white();
      this.store[k] = r;
      r -= prev;
      this.pinkSum += r;
      if (this.pinkSum < -4 || this.pinkSum > 4) this.pinkSum -= r; else break;
    }
    this.count++;
    return (this.white() + this.pinkSum) * 0.125;
  }
  brown(): number {
    for (;;) {
      const r = this.white();
      this.brownSum += r;
      if (this.brownSum < -8 || this.brownSum > 8) this.brownSum -= r; else break;
    }
    return this.brownSum * 0.0625;
  }
}

/** The 16-bit sample the synths write through, with SampleEditor's get/setFloatSampleInWaveform. */
class Slot {
  data: Int16Array;
  constructor(length: number) { this.data = new Int16Array(length); }
  get length(): number { return this.data.length; }
  get(i: number): number {
    const s = i >= 0 && i < this.data.length ? this.data[i] : 0;
    return s > 0 ? s / 32767 : s / 32768;
  }
  set(i: number, v: number): void {
    if (i < 0 || i >= this.data.length) return;
    if (!(v <= 1)) v = v > 1 ? 1 : 0; // NaN is written as silence
    if (v < -1) v = -1;
    this.data[i] = v > 0 ? Math.trunc(v * 32767 + 0.5) : Math.trunc(v * 32768 - 0.5);
  }
  /** tool_foldSample without cross-fade: the second half summed onto the first, cut to half. */
  fold(): void {
    const mid = this.data.length >> 1;
    const out = new Int16Array(mid);
    for (let i = 0; i < mid; i++) out[i] = Math.trunc(this.data[i] * 0.5 + this.data[i + mid] * 0.5);
    this.data = out;
  }
  /** tool_scaleSample with one factor. */
  scale(factor: number): void {
    for (let i = 0; i < this.data.length; i++) this.set(i, this.get(i) * factor);
  }
  toFloat(): Float32Array {
    return Float32Array.from(this.data, (_, i) => this.get(i));
  }
}

/** Convolver::convolve with the default FX (full convolution, window 100). */
function convolve(x: Float32Array, h: Float32Array): Float32Array {
  const lenY = x.length + h.length - 1;
  let lenY2 = 1;
  while (lenY2 < lenY) lenY2 *= 2;
  let m = 0;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > m) m = x[i]; // signed, as in the source
  const xr = new Float32Array(lenY2), xi = new Float32Array(lenY2);
  const hr = new Float32Array(lenY2), hi = new Float32Array(lenY2);
  xr.set(x);
  hr.set(h);
  let window = Math.trunc(lenY2 / 100) * 100;
  let pow2 = 1;
  while (pow2 < window) pow2 *= 2;
  if (pow2 > window * 2) pow2 = Math.trunc(pow2 / 2);
  window = pow2;
  fft(xr, xi);
  if (window > 0) fft(hr.subarray(0, window), hi.subarray(0, window));
  const yr = new Float32Array(lenY2), yi = new Float32Array(lenY2);
  for (let i = 0; i < window; i++) {
    yr[i] = xr[i] * hr[i] - xi[i] * hi[i];
    yi[i] = xr[i] * hi[i] + xi[i] * hr[i];
  }
  ifft(yr, yi);
  let maxY = 0;
  for (let i = 0; i < lenY; i++) if (Math.abs(yr[i]) > maxY) maxY = Math.abs(yr[i]);
  const out = new Float32Array(lenY);
  if (maxY === 0) return out; // the source divides by zero here
  m /= maxY;
  for (let i = 0; i < lenY; i++) out[i] = yr[i] * m;
  return out;
}

/** Convolver::reverb: convolution with decaying white noise of `size` frames, seed 1. */
function reverb(input: Float32Array, size: number): Float32Array {
  const rand = new VRand(1);
  const ir = new Float32Array(Math.max(0, size));
  for (let i = 0; i < size; i++) ir[i] = rand.white() * (1 - (1 / size) * i);
  return convolve(input, ir);
}

/** The loop ending shared by FM and Sonant. */
function finishLoop(slot: Slot, loopType: number): MilkyLoop {
  for (let i = 0; i < loopType - 2; i++) {
    slot.fold();
    slot.scale(1.9);
  }
  return loopType === 0 ? 'off' : loopType === 2 ? 'pingpong' : 'forward';
}

// ── Cycle ────────────────────────────────────────────────────────────────────────────────────────────

function renderCycle(v: number[], seed: number): MilkyRender {
  const slot = new Slot(100);
  const len = slot.length;
  const amp = N(v[2]);
  const periods = 1 + v[4];
  const type = Math.trunc(v[3]);
  const noise = new VRand(seed);
  for (let i = 0; i < len; i++) {
    const per = (i / len) * periods;
    const frac = per - Math.floor(per);
    let add = 0;
    switch (type) {
      case 1: add = Math.sin(per * TAU) * amp; break;
      case 2: add = frac < 0.5 ? amp : -amp; break;
      case 3: add = (frac < 0.25 ? frac * 4 : frac < 0.75 ? 1 - (frac - 0.25) * 4 : -1 + (frac - 0.75) * 4) * amp; break;
      case 4: add = (frac < 0.5 ? frac * 2 : -1 + (frac - 0.5) * 2) * amp; break;
      case 5: add = i < len >> 1 ? Math.sin(per * TAU) * amp : 0; break;
      case 6: add = Math.abs(Math.sin(per * TAU) * amp); break;
      case 7: add = noise.white() * 2 * amp; break;
      case 8: add = noise.pink() * 2 * amp; break;
      case 9: add = noise.brown() * 2 * amp; break;
    }
    slot.set(i, add);
  }
  const scale = 2 * N(v[1]);
  const foldback = 1 + v[5] * 2;
  const am = Math.trunc(v[6]);
  for (let i = 0; i < len; i++) {
    let s = Math.sin(slot.get(i) * foldback);
    if (am > 0) s *= Math.sin((i >> 1) * N(v[6]));
    slot.set(i, s * scale);
  }
  return { pcm: slot.toFloat(), loop: v[7] === 2 ? 'pingpong' : 'forward' };
}

// ── FM (JamToySynth) ─────────────────────────────────────────────────────────────────────────────────

const ECHO_BUFFER_SIZE = 96000;
const noteHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const NOTE_START = 60;

function renderFM(v: number[], seed: number): MilkyRender {
  const srate = MILKY_SAMPLE_RATE;
  const rand = makeRand(seed);
  const waves: ((phase: number) => number)[] = [
    () => 0,
    (ph) => Math.sin(ph),
    (ph) => (ph <= Math.PI ? 1 : -1),
    (ph) => -1 + 2 * ((ph / Math.PI) % 1),
    (ph) => (ph < Math.PI / 2 ? ph / (Math.PI / 2) : ph <= (3 * Math.PI) / 2 ? 1 - (2 * (ph - Math.PI / 2)) / Math.PI : -1 + (ph - (3 * Math.PI) / 2) / (Math.PI / 2)),
    () => rand() - 0.5,
  ];
  // modulation 6 (Karplus-Strong) is amplitude modulation with the echo filtered
  const modulation = [0, 1, 2, 3, 4, 5, 1][Math.trunc(v[13])] ?? 0;
  const carrier = { wave: waves[Math.trunc(v[8])] ?? waves[0], freq: 0, phase: 0, amp: N(v[9]) };
  const modulator = { wave: waves[Math.trunc(v[11])] ?? waves[0], freq: 0, phase: 0, amp: N(v[12]) };
  const mf = 0.01 + N(v[10]);
  const attack = N(v[3]), decay = N(v[4]), sustain = N(v[4]), release = N(v[5]) * 0.5;

  const delay = N(v[18]);
  const echoDelay = Math.trunc(delay * delay * delay * (srate / 2));
  const karplus = v[13] === 6;
  const echoFeedback = N(v[19]);
  let echoLevel = N(v[17]);

  const filter = N(v[21]);
  let filterType = filter > 0.05 ? 3 : 0; // band pass or none
  let filterFreq = (srate / 2) * (filter * filter * filter);
  if (karplus) {
    filterType = 1; // low pass
    filterFreq = filterFreq < 150 ? 150 : filterFreq;
    echoLevel = 1;
  }
  const spacetime = N(v[20]);
  const feedback = 1 + 100 * N(v[16]);

  const carrierNote = Math.trunc(v[7]), modNote = Math.trunc(v[10]);
  carrier.freq = noteHz(NOTE_START + carrierNote);
  switch (Math.trunc(v[6])) {
    case 1: modulator.freq = noteHz(NOTE_START + modNote); break;
    case 2: modulator.freq = noteHz(NOTE_START + modNote); modulator.phase = 0.3; break;
    case 3: carrier.freq = noteHz(carrierNote); modulator.freq = (N(v[10]) * srate) / 2; break;
    case 4: modulator.freq = mf * 0.01; break;
    default: modulator.freq = mf * (4 / srate); break;
  }

  // Filter::multifilter_set (the common factor 64 of the source cancels)
  const cosw0 = Math.cos((TAU * filterFreq) / srate);
  const alpha = Math.sqrt(1 - cosw0 * cosw0) / (2 * 0.5);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (filterType === 1) { b0 = (1 - cosw0) / 2; b1 = 1 - cosw0; b2 = b0; a0 = 1 + alpha; a1 = -2 * cosw0; a2 = 1 - alpha; }
  if (filterType === 3) { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cosw0; a2 = 1 - alpha; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const multifilter = (s: number): number => {
    const out = (b0 * s + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = s; y2 = y1; y1 = out;
    return out;
  };

  // adsr_set, adsr_trigger
  const attackG = Math.exp(-1 / (attack * srate)), decayG = Math.exp(-1 / (decay * srate)), releaseG = Math.exp(-1 / (release * srate));
  let adsrG = attackG, adsrX = 1.5, decayTimer = 0, envelope = 0;

  const echo = new Float32Array(ECHO_BUFFER_SIZE);
  let cursor = 0;

  const osc = (o: typeof carrier, freqMod: number): number => {
    const s = o.amp * o.wave(o.phase);
    o.phase = (o.phase + (freqMod * o.freq * TAU) / srate) % TAU;
    return s;
  };

  const samples = Math.trunc(srate / 6) * Math.trunc(v[2]);
  const loopType = Math.trunc(v[22]);
  let overflow = 3;
  if (loopType === 1) overflow = spacetime > 0.1 ? Math.trunc(1 + spacetime * 10) : overflow;
  let scale = N(v[1]);
  scale = Math.max(0, scale * 3 * scale * scale) + scale;
  const frames = overflow * samples;
  const smpin = new Float32Array(frames);
  const transFreq = carrier.freq;
  const transSamples = Math.trunc((srate / 2) * N(v[15]));
  const transAmp = N(v[14]);
  let silence = 0, last = 0;

  for (let i = 0; i < frames; i++) {
    const offset = (1 / transSamples) * i;
    carrier.freq = transFreq + transAmp * (transFreq * (Math.tanh(-offset * offset * offset * 1000) + 1) * (10 * transAmp));

    // adsr_envelope
    envelope = adsrG * (envelope - adsrX) + adsrX;
    if (envelope >= 1) { adsrG = decayG; adsrX = sustain; decayTimer = Math.trunc(decay * srate); envelope = 1; }
    decayTimer -= 1;
    if (decayTimer === 0) { adsrG = releaseG; adsrX = 0; }

    let mod: number;
    switch (modulation) {
      case 0: osc(modulator, 1); mod = osc(carrier, 1); break;
      case 3: mod = osc(carrier, 1) * osc(modulator, 1); break;
      case 1: mod = osc(carrier, 1) * (1 + osc(modulator, carrier.freq)); break;
      case 2: mod = osc(carrier, 1 + osc(modulator, carrier.freq)); break;
      case 4: mod = osc(carrier, 1) * (1 + osc(modulator, 1)); break;
      default: mod = osc(carrier, 1 + osc(modulator, 1)); break;
    }
    let x = Math.sin(envelope * mod * feedback);
    if (Number.isFinite(x)) {
      // echo
      const read = cursor >= echoDelay ? cursor - echoDelay : ECHO_BUFFER_SIZE - ((echoDelay - cursor) % ECHO_BUFFER_SIZE);
      const delayed = echo[read];
      echo[cursor] = (karplus ? multifilter(x) : x) + echoFeedback * delayed;
      cursor = (cursor + 1) % ECHO_BUFFER_SIZE;
      x = x + echoLevel * delayed;
      if (!karplus) x = multifilter(x);
    }
    smpin[i] = x;
    if (last === 0 && x === 0) silence++;
    if (i > samples && silence > 5) break;
    last = x;
  }

  const slot = new Slot(samples);
  if (spacetime > 0.04) {
    const smpout = reverb(smpin, Math.trunc(spacetime * 50000));
    const wetGain = spacetime * spacetime * 2, dryGain = -spacetime * spacetime * spacetime + 1;
    for (let i = 0; i < frames; i++) {
      // past the end of the sample the excess is added onto the start: the seamless loop
      const old = i < samples ? 0 : slot.get(i % samples);
      slot.set(i % samples, old + (smpin[i] * dryGain + smpout[i] * wetGain) * scale);
    }
  } else {
    // the source writes at i % frames here, so without reverb nothing is added back
    for (let i = 0; i < samples; i++) slot.set(i, smpin[i] * scale);
  }
  const loop = finishLoop(slot, loopType);
  return { pcm: slot.toFloat(), loop };
}

// ── Sonant (pl_synth) ────────────────────────────────────────────────────────────────────────────────

const TAB_LEN = 4096;
let plTab: Float32Array[] | null = null;
function plTables(): Float32Array[] {
  if (plTab) return plTab;
  const sin = new Float32Array(TAB_LEN), square = new Float32Array(TAB_LEN), saw = new Float32Array(TAB_LEN), tri = new Float32Array(TAB_LEN);
  for (let i = 0; i < TAB_LEN; i++) {
    sin[i] = Math.sin(i * (6.283184 / TAB_LEN));
    square[i] = sin[i] < 0 ? -1 : 1;
    saw[i] = i / TAB_LEN - 0.5;
    tri[i] = i < TAB_LEN / 2 ? i / (TAB_LEN / 4) - 1 : 3 - i / (TAB_LEN / 4);
  }
  return (plTab = [sin, square, saw, tri]);
}
/** PL_SYNTH_TAB: (int)(k * 4096) & 4095; `| 0` gives 0 for a value outside int, as x86 does. */
const tabIndex = (k: number) => ((k * TAB_LEN) | 0) & (TAB_LEN - 1);
const u8 = (x: number) => Math.trunc(x) & 255;

const PL_PATTERNS: number[][] = [
  [135], [135, 147], [135, 150], [135, 149], [135, 142], [135, 139, 142], [135, 138, 142], [135, 139, 142, 146], [135, 138, 142, 146],
  [135, 0, 0, 0, 138, 0, 0, 0, 142, 0, 0, 0, 146, 0, 0, 0, 142, 0, 0, 0, 138, 0, 0, 0],
  [135, 0, 0, 0, 139, 0, 0, 0, 142, 0, 0, 0, 146, 0, 0, 0, 142, 0, 0, 0, 139, 0, 0, 0],
];

function renderSonant(v: number[]): MilkyRender | null {
  const tab = plTables();
  const loopType = Math.trunc(v[22]);
  const space = N(v[21]);
  const waveforms = Math.trunc(v[5]), octaves = Math.min(15, Math.trunc(v[6])), xenv = Math.trunc(v[7]);
  const s = {
    osc0Oct: 8 + (octaves >> 2), osc0Det: u8(255 * N(v[8])), osc0Detune: u8(255 * N(v[9])), osc0Xenv: xenv === 1 || xenv === 3,
    osc0Vol: u8(255 * (1 - N(v[1]))), osc0Wave: (waveforms >> 2) & 3,
    osc1Oct: 8 + (octaves & 3), osc1Det: u8(255 * N(v[10])), osc1Detune: u8(255 * N(v[11])), osc1Xenv: xenv === 2 || xenv === 3,
    osc1Vol: u8(255 * N(v[1])), osc1Wave: waveforms & 3,
    noiseFader: u8(255 * N(v[4])),
    envAttack: Math.trunc(20000 * N(v[2])), envSustain: Math.trunc(20000 * N(v[3])), envRelease: Math.trunc(20000 * N(v[3])),
    envMaster: u8(v[20] === 1 ? 512 : 400),
    fxFilter: u8(v[12]), fxFreq: Math.trunc((48000 / 4) * N(v[13])), fxResonance: u8(255 * N(v[14])),
    fxDelayTime: u8(255 * N(v[19])), fxDelayAmt: v[19] > 0.05 ? 128 : 0,
    lfoOscFreq: v[15] === 0 || v[15] === 3, lfoFxFreq: v[15] !== 0,
    lfoFreq: u8(14 * N(v[16])), lfoAmt: u8(255 * N(v[17])), lfoWave: u8(v[18]) & 3,
  };
  const rowLen = u8(v[20] < 9 ? 256 : 768); // 0, as the source's cast makes it
  const len = s.envAttack + s.envSustain + s.envRelease; // the delay adds delay_iter * 0 frames
  if (len <= 0) return null;
  const temp = new Int16Array(len * 2);
  let rnd = 0xd8f554a5;

  const noteFreq = (n: number, oct: number, semi: number, detune: number) =>
    0.00390625 * Math.pow(1.059463094, n - 128 + (oct - 8) * 12 + semi) * (1 + 0.0008 * detune);

  const gen = (writePos: number, note: number): void => {
    const panFreq = Math.pow(2, -8) / rowLen; // fx_pan_freq is 0
    const lfoFreq = Math.pow(2, s.lfoFreq - 8) / rowLen;
    let osc0Pos = 0, osc1Pos = 0;
    const resonance = s.fxResonance / 255;
    const noiseVol = s.noiseFader * 4.6566129e-10;
    let low = 0, band = 0, high = 0;
    const invAttack = 1 / s.envAttack, invRelease = 1 / s.envRelease;
    const lfoAmt = s.lfoAmt / 512;
    const osc0Freq = noteFreq(note, s.osc0Oct, s.osc0Det, s.osc0Detune);
    const osc1Freq = noteFreq(note, s.osc1Oct, s.osc1Det, s.osc1Detune);
    for (let j = len - 1; j >= 0; j--) {
      const k = j + writePos;
      const lfor = tab[s.lfoWave][tabIndex(k * lfoFreq)] * lfoAmt + 0.5;
      let sample = 0;
      let envelope = 1;
      if (j < s.envAttack) envelope = j * invAttack;
      else if (j >= s.envAttack + s.envSustain) envelope -= (j - s.envAttack - s.envSustain) * invRelease;
      let f = osc0Freq;
      if (s.lfoOscFreq) f *= lfor;
      if (s.osc0Xenv) f *= envelope * envelope;
      osc0Pos += f;
      sample += tab[s.osc0Wave][tabIndex(osc0Pos)] * s.osc0Vol;
      f = osc1Freq;
      if (s.osc1Xenv) f *= envelope * envelope;
      osc1Pos += f;
      sample += tab[s.osc1Wave][tabIndex(osc1Pos)] * s.osc1Vol;
      if (noiseVol) {
        sample += (rnd | 0) * noiseVol * envelope;
        rnd = (rnd ^ (rnd << 13)) >>> 0;
        rnd = (rnd ^ (rnd >>> 17)) >>> 0;
        rnd = (rnd ^ (rnd << 5)) >>> 0;
      }
      sample *= envelope * (1 / 255);
      if (s.fxFilter) {
        let ff = s.fxFreq;
        if (s.lfoFxFreq) ff *= lfor;
        ff = tab[0][tabIndex(ff * (0.5 / MILKY_SAMPLE_RATE))] * 1.5;
        low += ff * band;
        high = resonance * (sample - band) - low;
        band += ff * high;
        sample = [sample, high, low, band, low + high][s.fxFilter] ?? sample;
      }
      const pan = tab[0][tabIndex(k * panFreq)] * 0 + 0.5;
      sample *= 78 * s.envMaster;
      temp[k * 2] += sample * (1 - pan);
      temp[k * 2 + 1] += sample * pan;
    }
  };

  const pattern = PL_PATTERNS[Math.trunc(v[20]) - 1] ?? [];
  let writePos = 0;
  for (let row = 0; row < 32; row++) {
    const note = pattern[row] ?? 0;
    if (note > 0 && writePos + len <= len) gen(writePos, note);
    writePos += rowLen;
  }
  if (s.fxDelayAmt) {
    const shift2 = Math.trunc((s.fxDelayTime * rowLen) / 2) * 2;
    const amount = s.fxDelayAmt / 255;
    for (let i = 0, j = shift2; j < len * 2; i += 2, j += 2) {
      temp[j] += temp[i + 1] * amount;
      temp[j + 1] += temp[i] * amount;
    }
  }
  const smpin = Float32Array.from({ length: len }, (_, i) => temp[i * 2] / 32767);
  const slot = new Slot(len);
  if (space > 0.04) {
    const smpout = reverb(smpin, Math.trunc(space * 50000));
    const wetGain = space * space * 2, dryGain = -space * space * space + 1;
    for (let i = 0; i < len; i++) slot.set(i, smpin[i] * dryGain + smpout[i] * wetGain);
  } else {
    for (let i = 0; i < len; i++) slot.set(i, smpin[i]);
  }
  const loop = finishLoop(slot, loopType);
  return { pcm: slot.toFloat(), loop };
}

// ── UNZ (after FSM Kick) ─────────────────────────────────────────────────────────────────────────────

function renderUNZ(v: number[], seed: number): MilkyRender | null {
  const srate = MILKY_SAMPLE_RATE;
  const rand = makeRand(seed);
  const attack = 0.05 * N(v[20]);
  const startFrq = N(v[5]) * 280 * 100;
  const midFrq = N(v[6]) * 140 * 2;
  const endFrq = N(v[7]) * 140 * 2;
  const tDecay = 0.1 * (1 - N(v[4]));
  const tShape = 0.1 * N(v[8]);
  const aDecay = 10 - N(v[3]) * 10;
  let xSin = 0, xCos = 1;
  const transientAmp = N(v[10]);
  const transientSize = 0.005 * N(v[11]);
  const noiseAttack = 0.05 * N(v[12]);
  const noiseSustain = 0.05 * N(v[13]);
  const noiseRelease = 0.1 * N(v[14]);
  const noiseVolume = 1.5 * N(v[9]);
  const noiseTail = noiseAttack + noiseSustain + noiseRelease > 0;
  // Filter::init doubles the rate
  const hpCutoff = (N(v[16]) * srate) / 1.8, hpQ = N(v[17]), hpRate = srate * 2;
  const reverbAmp = N(v[15]) * 5;
  const reverbSize = Math.trunc(50000 * N(v[18]));
  const samples = Math.trunc(10000 * N(v[2]));
  if (samples <= 0) return null;
  const slot = new Slot(samples);
  const feedback = 10 * N(v[19]);
  const volume = 2 * N(v[1]);

  for (let i = 0; i < samples; i++) {
    const envPoint = (i * tDecay) / 400;
    const shaped = Math.pow(envPoint, tShape * 2);
    const freq = shaped < 0.5
      ? startFrq * Math.pow(midFrq / startFrq, Math.max(0, shaped * 2))
      : midFrq * Math.pow(endFrq / midFrq, Math.max(0, (shaped - 0.5) * 2));
    const amp = Math.pow(1 / 256, (aDecay * i) / 5000);
    const dxSin = Math.sin((TAU * freq) / 44100), dxCos = Math.cos((TAU * freq) / 44100);
    const kick = amp * xSin;
    const nextSin = xSin * dxCos + xCos * dxSin;
    xCos = xCos * dxCos - xSin * dxSin;
    xSin = nextSin;
    const time = i / srate;
    let noiseEnv = 0;
    if (time < transientSize) noiseEnv = (1 - time / transientSize) * transientAmp;
    else if (noiseTail && time < transientSize + noiseAttack) noiseEnv = noiseVolume * (time / noiseAttack);
    else if (noiseTail && time < noiseAttack + noiseSustain + transientSize) noiseEnv = noiseVolume;
    else if (noiseTail && time < noiseAttack + noiseSustain + noiseRelease + transientSize) noiseEnv = (noiseVolume * (noiseAttack + noiseSustain + noiseRelease - time)) / noiseRelease;
    slot.set(i, (kick + noiseEnv * (rand() * 2 - 1)) * volume);
  }

  const smpin = new Float32Array(samples);
  let s0 = 0, s1 = 0;
  const tcutoff = 2 * Math.sin((Math.PI * hpCutoff) / hpRate);
  const fb = hpQ + hpQ / (1 - tcutoff);
  for (let i = 0; i < samples; i++) {
    const input = slot.get(i);
    s0 = s0 + tcutoff * (input - s0 + fb * (s0 - s1));
    s1 = s1 + tcutoff * (s0 - s1);
    smpin[i] = s1 - input;
  }
  const smpout = reverb(smpin, reverbSize);
  for (let i = 0; i < samples; i++) {
    let out = Math.sin(slot.get(i) * (1 + feedback)) + smpout[i] * reverbAmp;
    const time = i / srate;
    if (time < attack) out *= time / attack;
    slot.set(i, out);
  }
  return { pcm: slot.toFloat(), loop: 'off' };
}

/**
 * Render a patch: mono PCM at MILKY_SAMPLE_RATE plus the loop the synth sets over the whole sample.
 * null when the patch has no length. `seed` fixes the noise (MilkyTracker seeds it from the clock).
 */
export function renderMilkySynth(patch: MilkyPatch, seed: number = Date.now()): MilkyRender | null {
  const v = [patch.synth, ...patch.values]; // index as in the source: parameter 0 is the synth id
  switch (patch.synth) {
    case 0: return renderFM(v, seed);
    case 1: return renderCycle(v, seed);
    case 2: return renderSonant(v);
    case 3: return renderUNZ(v, seed);
    default: return null;
  }
}
