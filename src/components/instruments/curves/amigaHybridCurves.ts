/**
 * amigaHybridCurves.ts - what the Amiga Hybrid knobs do, as plot lines. Every law is the player's own
 * (amiga-hybrid/core/hy_core.s, tables from tools/amiga-hybrid-tables.py):
 * - envelope: linear, a stage takes the table time for the full range, so a shorter distance takes less;
 * - control: cutoff position = position of the knob + envelope * amount * 2 + LFO * depth, held in 0 to 298;
 * - FILTERS: state variable filter solved per sample, g = tan(pi f / rate) (damping: DAMPING, a little more above 255);
 * - acid_control, LADDER: four one-pole stages behind a saturation, resonance times the edge of oscillation (edge());
 *   the level makes up for the bass that resonance takes; an accent holds the decay at byte 36 and charges a
 *   capacitor from the envelope (a 16th per slice, back a 128th) that opens the cutoff by up to two octaves;
 *   with Oversampling the ladder runs twice per sample and the feedback goes through a high pass (LADDERTWICE);
 *   an accent is louder by a constant share, or with Accent Drive by one that falls with the envelope from twice as much;
 * - wavetables (hy_waves.s): a frame is the sum of its harmonics as sines, brought to the same peak; the position mixes two
 *   neighbours; position = byte + envelope * amount * 255 / 128 + LFO * amount * 255 / 512, held in 0 to 255;
 *   phase modulation: oscillator 1 at phase + amount / 128 cycles * oscillator 2;
 * - DRIVE: tanh(drive * input); acid voice: 24000 tanh(8192 * level * input / 6000);
 * - fade: glide and pitch envelope fall to 0 in a straight line in the table time;
 * - fall: decay and slide of the acid voice are exponential, exp(-5) is left after the table time.
 */
import type { CurveSeries } from '@/types/synthPanel';
import {
  HYBRID_FILTER_TOP, hybridAcidCutoffHz, hybridCutoffHz, hybridCutoffStep, hybridDelaySeconds, hybridDrive, hybridFilterPosition, hybridKnee, hybridLfoHz, hybridMixRate, hybridParam, hybridReverbDamping,
  hybridReverbFeedback, hybridSeconds, hybridSongPeriod, hybridUnison, hybridValue, HYBRID_FIRST_WAVETABLE, hybridHarmonicLevel, hybridLevelText,
  type AmigaHybridConfig, type HybridGroup, type HybridSongBlocks, type HybridSongGroup, type HybridWavetable,
} from '@/engine/amigahybrid/amigaHybridParams';
import type { HybridSample } from '@/lib/import/formats/amigaHybridWasm';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace, zResponsePoints } from './wasmSubtractiveModels';

type Points = Array<[number, number]>;
export interface HybridPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const ACCENT_DECAY = 36;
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

/** Share per step of the high pass in the feedback of the oversampled ladder (tools/amiga-hybrid-tables.py FEEDBACK_PASS). */
const FEEDBACK_PASS = 1 / 128;

/** That high pass at w radians per step: (1 - e^-jw) / (1 - (1 - pass) e^-jw). Without oversampling nothing is in the way. */
function feedbackPath(twice: boolean, w: number): { gain: number; phase: number } {
  if (!twice) return { gain: 1, phase: 0 };
  const pole = stage(FEEDBACK_PASS, w);
  return { gain: (pole.gain / FEEDBACK_PASS) * 2 * Math.sin(w / 2), phase: pole.phase + (Math.PI - w) / 2 };
}

/** The feedback where the four stages start to oscillate (tools/amiga-hybrid-tables.py edge). */
function ladderEdge(g: number, twice: boolean): number {
  let low = 1e-9, high = Math.PI;
  for (let i = 0; i < 60; i++) {
    const w = (low + high) / 2;
    if (4 * stage(g, w).phase - w + feedbackPath(twice, w).phase > -Math.PI) low = w; else high = w;
  }
  return Math.min(twice ? 5 : 4, 1 / stage(g, low).gain ** 4 / feedbackPath(twice, low).gain);
}

/** The acid voice's filter for small signals: [Hz, dB]. */
export function hybridLadder(position: number, resonance: number, period: number, freqs: readonly number[], twice = false): Points {
  const steps = twice ? 2 : 1; // per sample
  const g = 1 - Math.exp(-hybridCutoffStep(position) / steps);
  // byte 255 is 1.2 times the edge; there the saturation holds the ringing, which this plot of small signals cannot show
  const feedback = Math.min(0.99, (resonance / 255) * 1.2) * ladderEdge(g, twice);
  const makeUp = 1 + resonance / 256;
  return freqs.map((hz) => {
    const w = (2 * Math.PI * hz) / (hybridMixRate(period) * steps);
    const one = stage(g, w), path = feedbackPath(twice, w);
    const gain = one.gain ** 4, turn = 4 * one.phase - w + path.phase; // the feedback comes back one step late
    const back = feedback * gain * path.gain;
    const closed = gain / Math.hypot(1 + back * Math.cos(turn), back * Math.sin(turn));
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
  if (kind === 3) return {};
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
    const reach = (accented: boolean): Points => {
      const time = hybridSeconds(accented ? Math.min(ACCENT_DECAY, v('filterDecay')) : v('filterDecay'), period);
      const slice = hybridSeconds(0, period), sweep = (v('accent') * (256 + v('resonance'))) / 2048;
      let charge = 0, done = 0;
      return linspace(0, seconds('filterDecay') * 1.1, 160).map((t) => {
        const level = Math.exp((-5 * t) / time);
        for (; accented && done * slice < t; done++) {
          const missing = Math.exp((-5 * done * slice) / time) - charge;
          charge += missing / (missing > 0 ? 16 : 128);
        }
        return [t, clampPosition(v('cutoff') + v('envelopeModulation') * level + sweep * charge)];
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
        series: [{ points: hybridLadder(v('cutoff'), v('resonance'), period, freqs, v('oversampling') === 1), color: first, fill: true }],
        readout: fmtHz(hybridAcidCutoffHz(v('cutoff'), period)),
      },
      {
        curve: curve('Cutoff Over Time, With Accent', [0, seconds('filterDecay') * 1.1], [0, 262]),
        series: [{ points: reach(false), color: first, fill: true }, { points: reach(true), color: second }],
        readout: fmtMs(seconds('filterDecay') * 1000),
      },
    ];
    const burst = v('accentDrive') / 255, accent = v('accent') / 256, accentTime = hybridSeconds(Math.min(ACCENT_DECAY, v('filterDecay')), period);
    const saturation = (amount: number): Points => linspace(-1, 1, 120).map((x) => [x, Math.tanh((8192 * amount * x) / 6000)]);
    plots.drive = [
      {
        curve: curve('Saturation, With Accent', [-1, 1], [-1.05, 1.05]),
        series: [{ points: saturation(level), color: first }, { points: saturation(level * (1 + 0.8 * burst)), color: second }],
      },
      {
        curve: curve('Accent Level Over Time', [0, 0.25], [0, 3.1]),
        series: [{ points: linspace(0, 0.25, 120).map((t) => [t, 1 + accent * (1 - burst + 2 * burst * Math.exp((-5 * t) / accentTime))]), color: second }],
        readout: `+${(20 * Math.log10(1 + accent * (1 + burst))).toFixed(1)} dB`,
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

  if (kind === 1) {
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
export function hybridSongPlots({ effects: e, song }: HybridSongBlocks, colors: readonly string[]): Partial<Record<HybridSongGroup, HybridPlot[]>> {
  const [first, second] = colors;
  const period = hybridSongPeriod({ effects: e, song, orders: 1 });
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
  const knee = hybridKnee(e[17]), room = 1 - knee;
  return {
    delay1: echoes(0),
    delay2: echoes(4),
    reverb: [{
      curve: curve('Level After Each Pass, Low and High', [0, 40], [0, 1.05]),
      series: [{ points: passes(feedback), color: first, fill: true }, { points: passes((feedback * (1 - damping)) / (1 + damping)), color: second }],
      readout: `${Math.round(feedback * 100)}%`,
    }],
    chorus: [{
      curve: curve('Delay Over Time', [0, cycle * 2], [0, (2 + 4 * 255 + 2 * 255) * sample]),
      series: [{ points: [0, 1, 2, 3, 4].map((half) => [(half * cycle) / 2, (base + (half % 2) * 2 * e[13]) * sample]), color: first }],
      readout: fmtHz(1 / cycle),
    }],
    output: [{
      curve: curve('Soft Limit', [0, 2], [0, 1.05]),
      series: [{ points: linspace(0, 2, 160).map((x) => [x, x <= knee ? x : knee + room * Math.tanh((x - knee) / room)]), color: first }],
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
