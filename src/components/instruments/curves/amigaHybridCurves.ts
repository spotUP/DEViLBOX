/**
 * amigaHybridCurves.ts - what the Amiga Hybrid knobs do, as plot lines. Every law is the player's own
 * (amiga-hybrid/core/hy_core.s, tables from tools/amiga-hybrid-tables.py):
 * - envelope: linear, a stage takes the table time for the full range, so a shorter distance takes less;
 * - control: cutoff position = position of the knob + envelope * amount * 2 + LFO * depth, held in 0 to 298;
 * - FILTERS: state variable filter solved per sample, g = tan(pi f / rate) (damping: DAMPING, a little more above 255);
 * - acid_control, ACID: the four stages of a diode ladder, each with its own cutoff (acid_ladder() in the tables tool);
 *   cutoff in octaves above 200 Hz, held in 0 to 6; the envelope opens and closes it; an accented note has the shortest
 *   decay, charges a capacitor worth up to an octave and is louder by up to 4 times the envelope;
 * - wavetables (hy_waves.s): a frame is the sum of its harmonics as sines, brought to the same peak; the position mixes two
 *   neighbours; position = byte + envelope * amount * 255 / 128 + LFO * amount * 255 / 512, held in 0 to 255;
 *   phase modulation: oscillator 1 at phase + amount / 128 cycles * oscillator 2;
 * - DRIVE: tanh(drive * input); acid voice: 24000 tanh(8192 * level * input / 6000);
 * - Grit, after the ladder (.acidgrit, tab_grit): 4 tanh(gain * input / 4) * sqrt(1 + (gain / 28)^1.5) / gain, gain 1 to 64; 0 leaves the input as it is;
 * - vowel filter (hy_vowel.s, hy_vowel_tab.i): three resonators beside each other, the second against the others; numbers between
 *   two vowels are mixed; vowel = byte + filter envelope * amount * 255 / 128 + LFO * amount * 255 / 512, held in 0 to 255;
 * - ducking (hy_mix.s): down in 8 slices, back in a straight line; compressor: hard knee, gain follows with attack and release as
 *   time constants; stereo width: side * (1 + width / 128); reverb motion: from 0 to the full way and back, nearly a sine of 0.7 Hz;
 * - fade: glide and pitch envelope fall to 0 in a straight line in the table time;
 * - fall: the slide of the acid voice is exponential, exp(-5) is left after the table time.
 */
import type { CurveSeries } from '@/types/synthPanel';
import {
  HYBRID_FILTER_TOP, hybridAcidDecay, hybridAcidOctaves, hybridCutoffHz, hybridDelaySeconds, hybridDrive, hybridFilterPosition, hybridKnee, hybridLfoHz, hybridMixRate, hybridParam, hybridReverbDamping,
  hybridReverbFeedback, hybridSeconds, hybridSongPeriod, hybridUnison, hybridValue, hybridVowelText,
  HYBRID_COMPRESSOR_START_RATIO, hybridCompression, hybridCompressorAttack, hybridCompressorRelease, hybridDuckGain, hybridMakeupDb, hybridPreDelay, hybridReverbMotion, hybridSongParam, hybridSongValue, hybridStereoWidth, hybridThresholdDb, HYBRID_FIRST_WAVETABLE, hybridHarmonicLevel, hybridLevelText,
  type AmigaHybridConfig, type HybridGroup, type HybridSongBlocks, type HybridSongGroup, type HybridWavetable,
} from '@/engine/amigahybrid/amigaHybridParams';
import type { HybridSample } from '@/lib/import/formats/amigaHybridWasm';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace, zResponsePoints } from './wasmSubtractiveModels';

type Points = Array<[number, number]>;
export interface HybridPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const HOLD = 0.3; // seconds the drawn key stays down after the decay
const clampPosition = (p: number, top = 255): number => Math.min(top, Math.max(0, p));

/** A key held until the sustain level, then let go: [seconds, level 0 to 1]. */
export function hybridEnvelope(attack: number, decay: number, sustain: number, release: number, period: number): Points {
  const s = sustain / 255;
  const top = hybridSeconds(attack, period);
  const held = top + (1 - s) * hybridSeconds(decay, period);
  return [[0, 0], [top, 1], [held, s], [held + HOLD, s], [held + HOLD + s * hybridSeconds(release, period), 0]];
}

/** Level of the envelope points at a time. */
function levelAt(points: Points, t: number): number {
  const i = points.findIndex(([x]) => x >= t);
  if (i <= 0) return i < 0 ? 0 : points[0][1];
  const [x0, y0] = points[i - 1], [x1, y1] = points[i];
  return x1 === x0 ? y1 : y0 + ((y1 - y0) * (t - x0)) / (x1 - x0);
}

const DAMPING = [[256, 92], [256, 104], [240, 160]] as const;

/** What Grit makes of the level the ladder leaves, both 1 = full scale of the mono result. */
export function hybridGrit(grit: number, x: number): number {
  const gain = hybridGritGain(grit);
  return grit ? (4 * Math.tanh((gain * x) / 4) * Math.sqrt(1 + (gain / 28) ** 1.5)) / gain : x;
}

/** GRIT_GAIN of tools/amiga-hybrid-tables.py; 28 and 1.5 above are its GRIT_KNEE and GRIT_BEND. */
export const hybridGritGain = (grit: number): number => 64 ** (grit / 255);

/** The state variable filter as z coefficients, position 0 to 298. type: 0 low, 1 band, 2 high pass. */
export function hybridFilterCoefficients(type: number, position: number, resonance: number): { b: number[]; a: number[] } {
  const g = Math.tan((Math.PI * hybridCutoffHz(position, 1)) / hybridMixRate(1)); // the period cancels out
  const [from, to] = DAMPING[type] ?? DAMPING[0];
  const k = (from + ((to - from) * resonance) / 255 + Math.max(0, Math.floor(position) - 255) / 2) / 256;
  const d = 1 + g * (g + k), low = (g * g) / d, band = g / d;
  return {
    b: [[low, 2 * low, low], [band, 0, -band], [1 / d, -2 / d, 1 / d]][type] ?? [low, 2 * low, low],
    a: [1, (2 * (g * g - 1)) / d, (1 - g * k + g * g) / d],
  };
}

/** One ladder stage at w radians per sample: magnitude and phase of g / (1 - (1 - g) e^-jw). */
function stage(g: number, w: number): { gain: number; phase: number } {
  const re = 1 - (1 - g) * Math.cos(w), im = (1 - g) * Math.sin(w);
  return { gain: g / Math.hypot(re, im), phase: -Math.atan2(im, re) };
}

const DIODES = [1, 3, 5, 7].map((k) => 1 + Math.cos((k * Math.PI) / 8));
const ACID_TOP = 6; // octaves above 200 Hz
/** Feedback of a resonance byte, 0 to 1; tab_acidskew. */
const acidSkew = (resonance: number): number => (1 - Math.exp((-3 * resonance) / 255)) / (1 - Math.exp(-3));

/** The acid voice's filter for small signals: [Hz, dB]. `octaves` above 200 Hz; acid_ladder() in tools/amiga-hybrid-tables.py. */
export function hybridLadder(octaves: number, resonance: number, period: number, freqs: readonly number[], twice = false): Points {
  const rate = hybridMixRate(period) * (twice ? 2 : 1);
  const loop = (steps: readonly number[], w: number): { gain: number; phase: number } => steps.map((g) => stage(g, w))
    .reduce((sum, one) => ({ gain: sum.gain * one.gain, phase: sum.phase + one.phase }), { gain: 1, phase: -w }); // one step of delay
  const steps = (s: number): number[] => DIODES.map((p) => 1 - Math.exp(-s * p));
  let turn = Math.min((2 * Math.PI * 200 * 2 ** octaves * 1.39 * Math.SQRT1_2) / rate, 0.8 * Math.PI);
  let low = 1e-4, high = 8;
  for (let i = 0; i < 60; i++) {
    const s = (low + high) / 2;
    if (loop(steps(s), turn).phase < -Math.PI) low = s; else high = s;
  }
  if (low > 7.9) { // out of reach: the edge of what these stages do
    let from = 0.01, to = Math.PI;
    for (let i = 0; i < 60; i++) {
      turn = (from + to) / 2;
      if (loop(steps(low), turn).phase > -Math.PI) from = turn; else to = turn;
    }
  }
  const skew = acidSkew(resonance), own = steps(low);
  const feedback = (skew * (0.712 + 0.0433 * octaves) * 0.967) / loop(own, turn).gain;
  const makeUp = 1 + (skew * (465 + (226 * octaves) / 8)) / 256;
  return freqs.map((hz) => {
    const w = (2 * Math.PI * hz) / rate, { gain, phase } = loop(own, w);
    const input = stage(1 / 64, w * (twice ? 2 : 1)).gain * 64 * 2 * Math.sin((w * (twice ? 2 : 1)) / 2); // the high pass in front
    const closed = (gain * input) / Math.hypot(1 + feedback * gain * Math.cos(phase), feedback * gain * Math.sin(phase));
    return [hz, 20 * Math.log10(Math.max(closed * makeUp, 1e-6))];
  });
}

/** LFO shapes, phase in cycles; tab_lfo. */
function lfo(shape: number, phase: number): number {
  const p = phase - Math.floor(phase);
  if (shape === 1) return 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5);
  if (shape === 2) return 2 * p - 1;
  return shape === 3 ? (p < 0.5 ? 1 : -1) : Math.sin(2 * Math.PI * p);
}

/** One oscillator, phase in cycles, without the band limit of the tables. wave: 0 saw, 1 pulse, 2 triangle, 3 sine, 4 noise. */
export function hybridWave(wave: number, phase: number, width = 128): number {
  const p = phase - Math.floor(phase);
  if (wave === 1) return p < Math.min(255, Math.max(1, width)) / 256 ? 1 : -1;
  if (wave === 2) return lfo(1, p);
  if (wave === 3) return lfo(0, p);
  if (wave === 4) { const n = Math.sin((Math.floor(phase * 64) + 1) * 12.9898) * 43758.5453; return 2 * (n - Math.floor(n)) - 1; } // a picture of noise
  return 2 * p - 1;
}

const curve = (label: string, xDomain: [number, number], yDomain: [number, number], xScale: 'linear' | 'log' = 'linear'): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale, series: () => [] });

/** The core's table (hy_vowel_tab.i) for A, E, I, O, U: a number for each formant and the level. By Paula period. */
const VOWELS: Readonly<Record<number, ReadonlyArray<readonly [number, number, number, number]>>> = {
  124: [[3028, 949, 5139, 4096], [1892, 2489, 4790, 3796], [563, 4026, 6811, 2291], [1243, 508, 5136, 2570], [758, 636, 4398, 2196]],
  161: [[5128, 1585, 8488, 4096], [3189, 4158, 7903, 3885], [951, 6690, 11155, 2361], [2111, 847, 8485, 2569], [1285, 1065, 7283, 2225]],
};
/** Hz of the formants, tools behind the table: thoughts/spot/softsynth-vowel. */
const FORMANTS = [[700, 1100, 2600], [550, 1800, 2500], [300, 2300, 3000], [450, 800, 2600], [350, 900, 2400]] as const;
/** Input share with its sign, damping, and how the table's number is scaled. */
const RESONATORS = [[1 / 64, 1 / 64, 131072], [-1 / 32, 1 / 32, 16384], [1 / 64, 1 / 32, 16384]] as const;

function betweenVowels(table: ReadonlyArray<readonly number[]>, vowel: number): number[] {
  const at = (vowel / 255) * 4, i = Math.min(3, Math.floor(at));
  return table[i].map((n, k) => n + (table[i + 1][k] - n) * (at - i));
}

/** Gain of the vowel filter at a frequency, 1 = as it came in. share: 0 dry to 1 filter only. */
export function hybridVowelGain(vowel: number, share: number, hz: number, period: number): number {
  const numbers = betweenVowels(VOWELS[period] ?? VOWELS[124], vowel), w = (2 * Math.PI * hz) / hybridMixRate(period);
  const cos = Math.cos(w), sin = Math.sin(w);
  let re = 0, im = 0;
  RESONATORS.forEach(([input, damping, scale], i) => {
    // input * (1 - z) / (1 - (2 - damping - q) z + (1 - damping) z^2), z = e^-jw
    const b = 2 - damping - numbers[i] / scale, c = 1 - damping;
    const dr = 1 - b * cos + c * Math.cos(2 * w), di = b * sin - c * Math.sin(2 * w), size = dr * dr + di * di;
    re += (input * ((1 - cos) * dr + sin * di)) / size;
    im += (input * (sin * dr - (1 - cos) * di)) / size;
  });
  const level = (numbers[3] / 1024) * share;
  return Math.hypot(1 - share + level * re, level * im);
}

const CYCLE = 256;
const SINE = Array.from({ length: CYCLE }, (_, i) => Math.sin((2 * Math.PI * i) / CYCLE));
const frameWaves = new WeakMap<HybridWavetable, number[][]>();

/** One cycle of every frame of a wavetable, 256 points, peak 1 (a silent frame stays flat). */
export function hybridFrameWaves(table: HybridWavetable): number[][] {
  let waves = frameWaves.get(table);
  if (!waves) {
    const width = 1 << table.power;
    waves = Array.from({ length: table.frames }, (_, f) => {
      const levels = table.levels.slice(f * width, (f + 1) * width).map(hybridHarmonicLevel);
      const wave = SINE.map((_, i) => levels.reduce((sum, level, h) => sum + level * SINE[(i * (h + 1)) % CYCLE], 0));
      const peak = Math.max(...wave.map(Math.abs));
      return peak ? wave.map((y) => y / peak) : wave;
    });
    frameWaves.set(table, waves);
  }
  return waves;
}

/** The cycle that sounds at a position 0 to 255: the two frames around it, mixed. */
export function hybridWaveAt(table: HybridWavetable, position: number): number[] {
  const waves = hybridFrameWaves(table), place = (clampPosition(position) / 255) * (table.frames - 1);
  const low = Math.floor(place), high = Math.min(table.frames - 1, low + 1), mix = place - low;
  return waves[low].map((y, i) => y + (waves[high][i] - y) * mix);
}

/** Bars as one line: up from the floor and back at each x. */
const bars = (values: ReadonlyArray<readonly [number, number]>): Points => values.flatMap(([x, y]) => [[x, 0], [x, y], [x, 0]] as Points);

/** All frames behind each other, the first in front; `place` (in frames) is the lit one. */
function framesPlot(table: HybridWavetable, place: number, lit: number[], [first, second]: readonly string[], readout: string): HybridPlot {
  const line = (wave: number[], at: number): Points => Array.from({ length: 65 }, (_, i) => [i / 64, at + 0.45 * wave[(i * 4) % CYCLE]]);
  return {
    curve: { ...curve('Frames Behind Each Other, The Sounding One Lit', [0, 1], [-0.6, table.frames - 0.4]), height: 120 },
    series: [...hybridFrameWaves(table).map((wave, f) => ({ points: line(wave, f), color: second })), { points: line(lit, place), color: first }],
    readout,
  };
}

/** The wavetable editor: the frames with the chosen one lit, its harmonic levels with the chosen one lit, and its cycle. */
export function hybridWavetablePlots(table: HybridWavetable, frame: number, harmonic: number, colors: readonly string[]): HybridPlot[] {
  const [first, second] = colors, width = 1 << table.power;
  const f = Math.min(table.frames - 1, Math.max(0, frame)), h = Math.min(width - 1, Math.max(0, harmonic));
  const levels = table.levels.slice(f * width, (f + 1) * width);
  const wave = hybridFrameWaves(table)[f];
  return [
    framesPlot(table, f, wave, colors, `Frame ${f + 1} of ${table.frames}`),
    {
      curve: curve('Level Of Each Harmonic', [0, width + 1], [0, 260]),
      series: [{ points: bars(levels.map((level, i) => [i + 1, level])), color: second }, { points: [[h + 1, 0], [h + 1, Math.max(4, levels[h])]], color: first }],
      readout: `Harmonic ${h + 1}: ${hybridLevelText(levels[h])}`,
    },
    { curve: curve('One Cycle Of The Frame', [0, 1], [-1.1, 1.1]), series: [{ points: wave.map((y, i) => [i / CYCLE, y]), color: first }] },
  ];
}

/** The plots of each section. `colors`: theme colours of the first and second line. `waves`: the wavetables of the song. */
export function hybridPlots(config: AmigaHybridConfig, colors: readonly string[], waves: readonly HybridWavetable[] = []): Partial<Record<HybridGroup, HybridPlot[]>> {
  const { kind, period, params } = config;
  const v = (key: string): number => {
    const def = hybridParam(kind, key);
    return def ? hybridValue(params, def) : 0;
  };
  const [first, second] = colors;
  const seconds = (key: string): number => hybridSeconds(v(key), period);
  const freqs = logFrequencies(200, 20, hybridMixRate(period) / 2.02);
  const spectrum = [20, hybridMixRate(period) / 2] as [number, number];

  const amp = hybridEnvelope(v('attack'), v('decay'), v('sustain'), v('release'), period);
  const plots: Partial<Record<HybridGroup, HybridPlot[]>> = {
    amplitude: [{
      curve: curve('Amplitude Envelope', [0, amp[4][0]], [0, 1.05]),
      series: [{ points: amp, color: first, fill: true }],
      readout: `${fmtMs(seconds('attack') * 1000)} / ${Math.round((v('sustain') / 255) * 100)}%`,
    }],
  };

  // Glide: a jump of one octave. The whole distance takes the time, whatever the distance is. The acid voice slides like a capacitor.
  const slide = seconds('glide');
  const glide: HybridPlot = {
    curve: curve('Glide Over One Octave', [0, slide * 1.25], [0, 13]),
    series: [{ points: kind === 2 ? linspace(0, slide * 1.25, 80).map((t) => [t, 12 * (1 - Math.exp((-5 * t) / slide))]) : [[0, 0], [slide, 12], [slide * 1.25, 12]], color: second }],
    readout: fmtMs(slide * 1000),
  };

  if (kind === 2) {
    const twice = v('oversampling') === 1;
    const span = 5 * hybridAcidDecay(v('filterDecay'));
    /** Octaves above 200 Hz over time, as acid_control goes per slice. */
    const reach = (accented: boolean): Points => {
      const time = hybridAcidDecay(accented ? 1 : v('filterDecay')), slice = hybridSeconds(0, period);
      const share = 1 - Math.exp(-slice / (0.005 + 0.01 * acidSkew(v('resonance'))));
      const cutoff = v('cutoff') / 256, amount = (6037 + 1048 * cutoff + (31038 * v('envelopeModulation')) / 256 + (cutoff * v('envelopeModulation') * 3472) / 256) / 8192;
      let charge = 0, done = 0;
      return linspace(0, span, 160).map((t) => {
        for (; accented && done * slice < t; done++) charge += (Math.exp((-done * slice) / time) - charge) * share;
        const octaves = hybridAcidOctaves(v('cutoff')) + (v('accent') / 256) * charge + amount * (Math.exp(-t / time) - (9647 + 1587 * cutoff) / 32768);
        return [t, clampPosition(octaves, ACID_TOP)];
      });
    };
    const level = 8 ** (v('drive') / 255 - 1);
    plots.oscillator1 = [{
      curve: curve('Waveform', [0, 2], [-1.1, 1.1]),
      series: [{ points: linspace(0, 2, 400).map((p) => [p, hybridWave(v('acidWave'), p)]), color: first }],
    }];
    plots.pitch = [glide];
    plots.acid = [
      {
        curve: curve('Filter Response', spectrum, [-48, 24], 'log'),
        series: [{ points: hybridLadder(hybridAcidOctaves(v('cutoff')), v('resonance'), period, freqs, twice), color: first, fill: true }],
        readout: fmtHz(200 * 2 ** hybridAcidOctaves(v('cutoff'))),
      },
      {
        curve: curve('Cutoff Over Time, With Accent', [0, span], [0, ACID_TOP * 1.03]),
        series: [{ points: reach(false), color: first, fill: true }, { points: reach(true), color: second }],
        readout: fmtMs(hybridAcidDecay(v('filterDecay')) * 1000),
      },
    ];
    const saturation = (amount: number): Points => linspace(-1, 1, 120).map((x) => [x, Math.tanh((8192 * amount * x) / 6000)]);
    plots.drive = [
      {
        curve: curve('Saturation', [-1, 1], [-1.05, 1.05]),
        series: [{ points: saturation(level), color: first }],
      },
      {
        curve: curve('Grit, After The Filter', [-1, 1], [-1.05, 1.05]),
        series: [{ points: linspace(-1, 1, 160).map((x) => [x, hybridGrit(v('grit'), x)]), color: first }],
        readout: v('grit') ? `x${hybridGritGain(v('grit')).toFixed(1)}` : 'Off',
      },
      {
        curve: curve('Accent Level Over Time', [0, 0.25], [0, 5.6]),
        series: [{ points: linspace(0, 0.25, 120).map((t) => [t, Math.exp(-t / 1.23) + ((115 + (v('accent') * 1028) / 256) / 256) * Math.exp(-t / hybridAcidDecay(1))]), color: second }],
        readout: `+${(20 * Math.log10((371 + (v('accent') * 1028) / 256) / 371)).toFixed(1)} dB`,
      },
    ];
    return plots;
  }

  const cutoff = hybridFilterPosition(v('cutoff'));
  const { b, a } = hybridFilterCoefficients(v('filterType'), cutoff, v('resonance'));
  const flat: Points = [[spectrum[0], 0], [spectrum[1], 0]];
  plots.filter = [{
    curve: curve('Filter Response', spectrum, [-48, 18], 'log'),
    series: [{ points: v('filterOn') ? zResponsePoints(b, a, hybridMixRate(period)) : flat, color: first, fill: true }],
    readout: v('filterOn') ? fmtHz(hybridCutoffHz(cutoff, period)) : 'Off',
  }];

  const env = hybridEnvelope(v('filterAttack'), v('filterDecay'), v('filterSustain'), v('filterRelease'), period);
  const end = env[4][0], amount = v('filterEnvelopeAmount');
  plots.filterEnvelope = [{
    curve: curve('Cutoff Over Time', [0, end], [0, 306]),
    series: [{ points: linspace(0, end, 240).map((t) => [t, clampPosition(cutoff + levelAt(env, t) * amount * 2, HYBRID_FILTER_TOP)]), color: first, fill: true }],
    readout: `${fmtHz(hybridCutoffHz(cutoff, period))} to ${fmtHz(hybridCutoffHz(cutoff + amount * 2, period))}`,
  }];

  const gain = hybridDrive(v('drive'));
  plots.drive = [{
    curve: curve('Drive', [-1, 1], [-1.05, 1.05]),
    series: [{ points: linspace(-1, 1, 160).map((x) => [x, v('driveOn') ? Math.tanh(gain * x) : x]), color: first }],
    readout: v('driveOn') ? `x${gain.toFixed(1)}` : 'Off',
  }];

  const hz = hybridLfoHz(v('lfoRate'));
  const wave = (key: string, color: string): CurveSeries =>
    ({ points: linspace(0, 2, 800).map((t) => [t, (lfo(v('lfoShape'), t * hz) * v(key)) / 255]), color });
  plots.lfo = [{
    curve: curve('Pitch And Cutoff Movement, 2 s', [0, 2], [-1.05, 1.05]),
    series: [wave('lfoToPitch', first), wave('lfoToCutoff', second)],
    readout: `${hz.toFixed(2)} Hz`,
  }];

  if (kind === 1 || kind === 3) {
    plots.lfo.push({
      curve: curve('Pulse Width Movement, 2 s', [0, 2], [0, 1]),
      series: [{
        points: linspace(0, 2, 800).map((t) => [t, Math.min(255, Math.max(1, v('pulseWidth') + lfo(v('lfoShape'), t * hz) * v('lfoToPulseWidth'))) / 256]),
        color: first,
      }],
    });
    // A wavetable the song does not have sounds as a saw.
    const table = waves[v('oscillator1Wave') - HYBRID_FIRST_WAVETABLE];
    const position = v('wavePosition'), sounding = table && hybridWaveAt(table, position);
    const oscillator1 = (p: number): number =>
      (sounding ? sounding[Math.floor((p - Math.floor(p)) * CYCLE) % CYCLE] : hybridWave(v('oscillator1Wave'), p, v('pulseWidth')));
    plots.oscillator1 = [{
      curve: curve('Waveform', [0, 2], [-1.1, 1.1]),
      series: [{ points: linspace(0, 2, 400).map((p) => [p, oscillator1(p)]), color: first }],
    }];
    const ratio = 2 ** ((v('oscillator2Pitch') + v('oscillator2Detune') / 64) / 12);
    const level = v('oscillator2On') ? v('oscillator2Level') / 255 : 0;

    // Phase modulation: the level of oscillator 2 does not count, its switch does.
    const bend = v('oscillator2On') ? v('phaseModulation') / 128 : 0;
    const bent = (p: number): number => oscillator1(p + bend * hybridWave(v('oscillator2Wave'), p * ratio));
    const cycles = linspace(0, 4, 513).slice(0, 512).map(bent);
    const partials = Array.from({ length: 64 }, (_, i): [number, number] => {
      const k = i + 1; // a quarter of a harmonic per bar, up to harmonic 16
      const re = cycles.reduce((sum, y, n) => sum + y * Math.cos((2 * Math.PI * k * n) / 512), 0), im = cycles.reduce((sum, y, n) => sum + y * Math.sin((2 * Math.PI * k * n) / 512), 0);
      return [k / 4, Math.hypot(re, im) / 256];
    });
    plots.phaseModulation = [
      { curve: curve('Oscillator 1 Bent By Oscillator 2, One Cycle', [0, 1], [-1.1, 1.1]), series: [{ points: linspace(0, 1, 300).map((p) => [p, bent(p)]), color: first }] },
      {
        curve: curve('Partials, Harmonic 1 To 16', [0, 16.5], [0, 1.3]),
        series: [{ points: bars(partials), color: second }],
        readout: v('oscillator2On') ? `${(bend * 2 * Math.PI).toFixed(1)} rad` : 'Oscillator 2 is off',
      },
    ];

    const place = (move: number): number => clampPosition(position + move * 255) / 255;
    plots.wavetable = [
      ...(table && sounding ? [framesPlot(table, (position / 255) * (table.frames - 1), sounding, colors, `${Math.round((position / 255) * 100)}%`)] : []),
      {
        curve: curve('Position Over Time, By The Filter Envelope', [0, end], [0, 1.05]),
        series: [{ points: linspace(0, end, 240).map((t) => [t, place((levelAt(env, t) * v('wavePositionEnvelope')) / 128)]), color: first, fill: true }],
        readout: table ? undefined : 'No wavetable chosen',
      },
      {
        curve: curve('Position Movement By The LFO, 2 s', [0, 2], [0, 1.05]),
        series: [{ points: linspace(0, 2, 800).map((t) => [t, place((lfo(v('lfoShape'), t * hz) * v('wavePositionLfo')) / 512)]), color: second }],
      },
    ];

    const vowel = v('vowel'), vowelShare = (v('vowelAmount') + (v('vowelAmount') >> 7)) / 256;
    const vowelAt = (move: number): number => clampPosition(vowel + move * 255);
    const names = `${hybridVowelText(vowel)}: ${betweenVowels(FORMANTS, vowel).map((f) => Math.round(f)).join(', ')} Hz`;
    plots.vowel = [
      {
        curve: curve('Vowel Filter Response', [100, 8000], [-36, 24], 'log'),
        series: [{ points: logFrequencies(240, 100, 8000).map((f) => [f, 20 * Math.log10(Math.max(1e-3, hybridVowelGain(vowel, vowelShare, f, period)))]), color: first, fill: true }],
        readout: vowelShare ? names : `${names}, off`,
      },
      {
        curve: curve('Vowel Over Time, A Below To U Above', [0, end], [0, 268]),
        series: [{ points: linspace(0, end, 240).map((t) => [t, vowelAt((levelAt(env, t) * v('vowelEnvelope')) / 128)]), color: first, fill: true }],
        readout: `${hybridVowelText(vowel)}, top ${hybridVowelText(vowelAt(v('vowelEnvelope') / 128))}`,
      },
      {
        curve: curve('Vowel Movement By The LFO, 2 s', [0, 2], [0, 268]),
        series: [{ points: linspace(0, 2, 800).map((t) => [t, vowelAt((lfo(v('lfoShape'), t * hz) * v('vowelLfo')) / 512)]), color: second }],
        readout: `${hybridVowelText(vowelAt(-v('vowelLfo') / 512))} to ${hybridVowelText(vowelAt(v('vowelLfo') / 512))}`,
      },
    ];
    plots.oscillator2 = [{
      curve: curve('Waveform, Two Cycles Of Oscillator 1', [0, 2], [-1.1, 1.1]),
      series: [{ points: linspace(0, 2, 600).map((p) => [p, level * hybridWave(v('oscillator2Wave'), p * ratio)]), color: second }],
      readout: level ? `x${ratio.toFixed(2)}` : 'Off',
    }];
    const oscillators = hybridUnison(v('unisonVoices'), v('unisonDetune'), v('unisonSpread'));
    plots.unison = [{
      curve: curve('Each Oscillator: Cents Across, Left Below, Right Above', [-105, 105], [-1.15, 1.15]),
      series: [
        { points: [[-105, 0], [105, 0]], color: second },
        ...oscillators.map(({ cents, place }) => ({ points: [[cents, place - 0.12], [cents, place + 0.12]] as Points, color: first })),
      ],
      readout: `${oscillators.length} x`,
    }];
    const fall = seconds('pitchEnvelopeDecay'), from = v('pitchEnvelopeAmount'), span = Math.max(12, Math.abs(from)) * 1.05;
    plots.pitch = [
      glide,
      {
        curve: curve('Pitch Envelope', [0, fall * 1.25], [-span, span]),
        series: [{ points: [[0, from], [fall, 0], [fall * 1.25, 0]], color: first }],
        readout: fmtMs(fall * 1000),
      },
    ];
  }
  return plots;
}

/** The plots of the song's effects. A switched off effect draws what it would do. */
export function hybridSongPlots(blocks: HybridSongBlocks, colors: readonly string[]): Partial<Record<HybridSongGroup, HybridPlot[]>> {
  const { effects: e, song } = blocks;
  const [first, second] = colors;
  const period = hybridSongPeriod(blocks);
  const value = (key: string): number => { const def = hybridSongParam(key); return def ? hybridSongValue(blocks, def) : 0; };
  const echoes = (at: number): HybridPlot[] => {
    const times = [e[at], e[at + 1]].map((byte) => hybridDelaySeconds(byte, period));
    const feedback = e[at + 2] / 256, end = Math.max(...times) * 6;
    const line = (time: number): Points => {
      const points: Points = [[0, 0]];
      for (let n = 1; n <= 200 && n * time <= end; n++) points.push([n * time, 0], [n * time, feedback ** (n - 1)], [n * time, 0]);
      return [...points, [end, 0]];
    };
    return [{
      curve: curve('Echoes, Left and Right', [0, end], [0, 1.05]),
      series: [{ points: line(times[0]), color: first }, { points: line(times[1]), color: second }],
      readout: times.map((t) => fmtMs(t * 1000)).join(' / '),
    }];
  };
  const feedback = hybridReverbFeedback(e[9]), damping = hybridReverbDamping(e[10]);
  const passes = (gain: number): Points => linspace(0, 40, 41).map((n) => [n, gain ** n]);
  const cycle = 1 / hybridLfoHz(e[12]), sample = 1000 / hybridMixRate(period), base = 2 + 4 * e[14];
  const rate = hybridMixRate(period);
  // The four combs in samples of the half rate reverb (hy_core.s), the first in seconds: one pass.
  const pass = (2 * 1447 * ((e[8] * 225) / 256 + 32)) / 256 / rate, before = hybridPreDelay(value('reverbPreDelay')) / rate;
  const tail = (t: number, gain: number): number => (t < before ? 0 : gain ** ((t - before) / pass));
  const after = Math.min(8, Math.max(0.5, (5 * pass) / -Math.log(Math.min(0.99, Math.max(0.1, feedback))))) + 0.15;
  const reach = (1000 * hybridReverbMotion(value('reverbMotion'))) / rate;

  // One beat: four rows, the source plays at its start.
  const beat = (4 * song[7] * (song[9] * 256 + song[10])) / rate, down = 8 * hybridSeconds(0, period), back = hybridSeconds(value('duckRelease'), period);
  const depth = 1 - hybridDuckGain(value('duckAmount'));
  const duck: Points = [[0, 1], [down, 1 - depth], [down + back, 1], [Math.max(beat, down + back), 1]];

  const compressorOn = value('compressorRatio') > 0, share = hybridCompression(value('compressorRatio') || HYBRID_COMPRESSOR_START_RATIO), threshold = hybridThresholdDb(value('compressorThreshold'));
  const makeUp = hybridMakeupDb(value('compressorMakeup'));
  const attack = hybridCompressorAttack(value('compressorAttack'), period), release = hybridCompressorRelease(value('compressorRelease'), period);
  const loud = 5 * attack, span = loud + 5 * release;
  const width = hybridStereoWidth(value('stereoWidth'));
  const knee = hybridKnee(e[17]), room = 1 - knee;
  return {
    delay1: echoes(0),
    delay2: echoes(4),
    reverb: [{
      curve: curve('Level After Each Pass, Low and High', [0, 40], [0, 1.05]),
      series: [{ points: passes(feedback), color: first, fill: true }, { points: passes((feedback * (1 - damping)) / (1 + damping)), color: second }],
      readout: `${Math.round(feedback * 100)}%`,
    }, {
      curve: curve('Reverb Over Time, After Pre-Delay', [0, after], [0, 1.05]),
      series: [{ points: [[0, 0], [before, 0], ...linspace(before, after, 160).map((t): [number, number] => [t, tail(t, feedback)])], color: first, fill: true }],
      readout: `starts after ${fmtMs(before * 1000)}`,
    }, {
      curve: curve('Movement Of The Reverb, 3 s', [0, 3], [0, 1.2]),
      series: [{ points: linspace(0, 3, 240).map((t) => [t, (reach * (1 + Math.sin(2 * Math.PI * 0.7 * t))) / 2]), color: second }],
      readout: reach ? `up to ${reach.toFixed(2)} ms` : 'Off',
    }],
    ducking: [{
      curve: curve('Level Of The Other Tracks Over One Beat', [0, beat], [0, 1.05]),
      series: [{ points: duck, color: first, fill: true }],
      readout: value('duckSource') ? `Track ${value('duckSource')}` : 'Off',
    }],
    compressor: [{
      curve: curve('Output Level, Input -60 To 0 dB', [-60, 0], [-60, 24]),
      series: [{ points: [[-60, -60], [0, 0]], color: second }, { points: linspace(-60, 0, 121).map((x) => [x, x - Math.max(0, x - threshold) * share + makeUp]), color: first }],
      readout: compressorOn ? `above ${threshold.toFixed(1)} dB` : 'Off',
    }, {
      curve: curve('Gain Reduction, Loud Then Quiet', [0, span], [0, 1.05]),
      series: [{ points: [...linspace(0, loud, 60).map((t): [number, number] => [t, 1 - Math.exp(-t / attack)]), ...linspace(loud, span, 120).map((t): [number, number] => [t, Math.exp((loud - t) / release)])], color: second }],
      readout: `${fmtMs(attack * 1000)} / ${fmtMs(release * 1000)}`,
    }],
    chorus: [{
      curve: curve('Delay Over Time', [0, cycle * 2], [0, (2 + 4 * 255 + 2 * 255) * sample]),
      series: [{ points: [0, 1, 2, 3, 4].map((half) => [(half * cycle) / 2, (base + (half % 2) * 2 * e[13]) * sample]), color: first }],
      readout: fmtHz(1 / cycle),
    }],
    output: [{
      curve: curve('Soft Limit', [0, 2], [0, 1.05]),
      series: [{ points: linspace(0, 2, 160).map((x) => [x, x <= knee ? x : knee + room * Math.tanh((x - knee) / room)]), color: first }],
    }, {
      curve: curve('Middle Left, Side Right', [0, 3], [0, 2.1]),
      series: [{ points: [[0.6, 0], [0.6, 1], [1.4, 1], [1.4, 0]], color: first, fill: true }, { points: [[1.6, 0], [1.6, width], [2.4, width], [2.4, 0]], color: second, fill: true }],
      readout: value('fourChannels') ? 'Not used with four channels' : `${Math.round(width * 100)}%`,
    }],
  };
}

const COLUMNS = 300;

/** The sample at its base note: the lowest and highest value of each column. */
export function hybridSamplePlot({ data, rate, loopStart, loopLength }: HybridSample, color: string): HybridPlot {
  const seconds = data.length / (rate || 1), at = (i: number): string => `${(i / (rate || 1)).toFixed(3)} s`;
  const step = Math.max(1, data.length / COLUMNS);
  const points: Points = [];
  for (let from = 0; from < data.length; from += step) {
    let low = 127, high = -128;
    for (let i = Math.floor(from); i < Math.min(data.length, from + step); i++) { low = Math.min(low, data[i]); high = Math.max(high, data[i]); }
    points.push([from / rate, low / 128], [from / rate, high / 128]);
  }
  return {
    curve: curve('Waveform', [0, seconds || 1], [-1, 1]),
    series: [{ points, color }],
    readout: data.length ? `${at(data.length)}, ${rate} Hz${loopLength ? `, loop from ${at(loopStart)} to ${at(loopStart + loopLength)}` : ''}` : 'No sample',
  };
}
