/**
 * curves.ts - what the DX7 controls do, as plot lines. The operator envelope is stepped as the envelope chip steps it
 * (dx7CurveModels, the same chip model as the engine's EGS.h). The LFO speed and the pitch envelope are the laws of the
 * controller: retrodx7-wasm/upstream/dx7Lib/clean/Lfo.h (scale99, speedInc), PitchEg.h (levelOffset, stepOf) and the pass
 * period in Core.h (Timing).
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from '@components/instruments/curves/CurveCanvas';
import { fmtMs } from '@components/instruments/curves/commonCurveModels';
import { EG_SILENT, dx7EnvelopeRun, egParams, lfoWaveform, readOp } from '@components/instruments/curves/dx7CurveModels';
import { LFO_WAVES, OPERATORS, PARAMS } from './machine';

const CYCLES_PER_SECOND = 1178304; // Regs.h kCyclesPerSecond
const PASS_CYCLES = 3152.76; // Core.h: passPeriod and passPeriodHundredths

/** Lfo.h scale99 and speedInc: the 16 bit phase step per control pass */
const scale99 = (v: number): number => (v <= 0 ? 0 : (165 * v - 64) >> 6);
export function lfoHz(speed: number): number {
  const x = scale99(Math.round(speed));
  return ((x + 1) * Math.max(11, (x - 115) >> 2) * CYCLES_PER_SECOND) / (65536 * PASS_CYCLES);
}

/** PitchEg.h levelOffset: level 0..99 as an offset of the key word in steps of 128; 4096 are an octave */
const PEG_LOW = [-128, -116, -104, -95, -85, -76, -68, -61, -56, -52, -49, -46, -43, -41, -39, -37, -35];
const PEG_HIGH = [38, 40, 43, 46, 49, 53, 58, 65, 73, 82, 92, 103, 115, 127];
const pegOffset = (level: number): number => (level < PEG_LOW.length ? PEG_LOW[level] : level > 85 ? PEG_HIGH[level - 86] : level - 50);
export const pegSemitones = (level: number): number => (pegOffset(Math.round(level)) * 128 * 12) / 4096;
/** PitchEg.h stepOf: key word units per update */
const PEG_STEP_HIGH = [
  16, 16, 17, 18, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31, 33, 34, 36, 37, 38, 39, 41, 42,
  44, 46, 47, 49, 51, 53, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 79, 82, 85, 88, 91, 94, 98,
  102, 106, 110, 115, 120, 125, 130, 135, 141, 147, 153, 159, 165, 171, 178, 185, 193, 202, 211, 232, 243, 254, 255];
const pegStep = (rate: number): number => (rate < 27 ? (rate ? (rate + 4) >> 1 : 1) : PEG_STEP_HIGH[rate - 27]);
/** A voice is updated every second half tick of 3152.8 cycles (PitchEg.h kHalfTickCycles) */
const PEG_UPDATE_SECONDS = (2 * 3152.8) / CYCLES_PER_SECOND;

/** Semitones over seconds: from level 4 through levels 1 to 3, a held part, and back to level 4 */
export function pitchEgPoints(rates: readonly number[], levels: readonly number[]): Array<[number, number]> {
  const points: Array<[number, number]> = [[0, pegSemitones(levels[3])]];
  let t = 0, from = pegOffset(Math.round(levels[3])) * 128;
  const go = (stage: number) => {
    const to = pegOffset(Math.round(levels[stage])) * 128;
    t += (Math.abs(to - from) / pegStep(Math.round(rates[stage]))) * PEG_UPDATE_SECONDS;
    from = to;
    points.push([t, pegSemitones(levels[stage])]);
  };
  [0, 1, 2].forEach(go);
  t += Math.max(0.1, t * 0.2);
  points.push([t, pegSemitones(levels[2])]);
  go(3);
  return points;
}

export interface Dx7Plot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }
export const PLOT_SECTIONS = [...OPERATORS.map((o) => `Operator ${o}`), 'Pitch EG', 'LFO'] as const;

const plot = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number]): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale: 'linear', series: () => [] });
const NOTE = 60;

/** One plot per section that has a shape to show. `get` reads a table key in panel units. */
export function dx7Plots(get: (key: string) => number, colors: readonly string[]): Record<string, Dx7Plot> {
  const [line] = colors;
  // The voice bytes as the chip model reads them
  const byte = new Map(PARAMS.flatMap((p) => (p.at === undefined ? [] : [[p.at, p] as const])));
  const vced = (n: number): number => { const p = byte.get(n); return p ? get(p.key) + (p.bias ?? 0) : 0; };
  const plots: Record<string, Dx7Plot> = {};
  for (const o of OPERATORS) {
    const run = dx7EnvelopeRun(egParams(readOp(vced, o), NOTE));
    plots[`Operator ${o}`] = {
      curve: plot(`Operator ${o} envelope at middle C`, [0, Math.max(0.05, run.totalSeconds)], [0, 1.05]),
      series: [{ points: run.points.map((p): [number, number] => [p.x, Math.max(0, 1 - p.level / EG_SILENT)]), color: line, fill: true }],
      readout: `Key up at ${fmtMs(run.releaseAtSeconds * 1000)}  silent at ${fmtMs(run.totalSeconds * 1000)}`,
    };
  }
  const pitch = pitchEgPoints([1, 2, 3, 4].map((s) => get(`peg_rate${s}`)), [1, 2, 3, 4].map((s) => get(`peg_level${s}`)));
  const span = Math.max(1, ...pitch.map(([, y]) => Math.abs(y)));
  plots['Pitch EG'] = {
    curve: plot('Pitch envelope in semitones', [0, Math.max(0.05, pitch[pitch.length - 1][0])], [-span * 1.1, span * 1.1]),
    series: [{ points: pitch, color: line }],
    readout: `${pitch.slice(1, 4).map(([, y]) => y.toFixed(1)).join('  ')} semitones`,
  };
  const wave = get('lfo_wave'), hz = lfoHz(get('lfo_speed'));
  plots.LFO = {
    curve: plot('LFO waveform', [0, 2], [-0.05, 1.05]),
    series: [{ points: Array.from({ length: 401 }, (_, i): [number, number] => [i / 200, lfoWaveform(wave, i / 200)]), color: line }],
    readout: `${LFO_WAVES[wave]}, ${hz.toFixed(hz < 10 ? 2 : 1)} Hz`,
  };
  return plots;
}
