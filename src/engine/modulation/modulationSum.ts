/**
 * The sum on a modulated knob, on the knob's own 0..1 travel:
 * (knob, or the lane over it) + every macro and modulator times its amount, kept inside 0..1.
 * Pure: the clock and the lane values come from modulationState.
 */
import { WOBBLE_SYNC_CYCLES } from '@/lib/automation/laneSteps';
import {
  MACRO_PREFIX, macroParameter, type InstrumentModulators, type ModulationSource, type ModulatorShape, type ModulatorSource,
} from '@typedefs/instrument/modulators';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Values sent to a synth move in 1/256 of the knob, so a slow modulator does not flood it. */
export const quantise = (v: number): number => Math.round(v * 256) / 256;

export function sourceCyclesPerSecond(source: ModulatorSource, bpm: number): number {
  if (source.kind === 'envelope') return 0;
  return source.sync === 'free' ? source.rateHz : (bpm / 60) * ((WOBBLE_SYNC_CYCLES[source.sync] ?? 4) / 4);
}

/** -1..1 at `cycles`. Sample and hold gives one level per cycle, the same series every time, as the Wobble Bass LFO does. */
export function lfoValue(shape: ModulatorShape, cycles: number): number {
  const x = cycles - Math.floor(cycles);
  switch (shape) {
    case 'sine': return Math.sin(2 * Math.PI * x);
    case 'triangle': return 1 - 4 * Math.abs(((x + 0.25) % 1) - 0.5);
    case 'saw': return 1 - 2 * x;
    case 'square': return x < 0.5 ? 1 : -1;
    case 'sampleHold': {
      const step = ((Math.floor(cycles) % 32) + 32) % 32;
      const noise = Math.sin((step + 1) * 12.9898) * 43758.5453;
      return (noise - Math.floor(noise)) * 2 - 1;
    }
  }
}

/** The output of a modulator: `cycles` is where its clock stands, `msSinceNote` the time since the last note (null: none yet). */
export function modulatorOutput(source: ModulatorSource, cycles: number, msSinceNote: number | null): number {
  switch (source.kind) {
    case 'lfo': return lfoValue(source.shape, cycles);
    case 'steps': {
      const n = source.steps.length;
      return n ? clamp01(source.steps[((Math.floor(cycles) % n) + n) % n]) : 0;
    }
    case 'envelope': {
      if (msSinceNote === null || msSinceNote < 0) return 0;
      if (msSinceNote < source.attackMs) return msSinceNote / source.attackMs;
      const left = 1 - (msSinceNote - source.attackMs) / Math.max(1, source.decayMs);
      return Math.max(0, left);
    }
  }
}

/** What the routes on `parameter` add. A macro cannot move a macro, so there is no loop. */
export function modulationOffset(
  modulators: InstrumentModulators, parameter: string, outputOf: (source: ModulationSource) => number,
): number {
  let sum = 0;
  for (const route of modulators.routes) {
    if (route.parameter !== parameter) continue;
    const source = modulators.sources.find((s) => s.id === route.sourceId);
    if (!source || (source.kind === 'macro' && parameter.startsWith(MACRO_PREFIX))) continue;
    sum += route.amount * outputOf(source);
  }
  return Number.isFinite(sum) ? sum : 0;
}

export const modulatedValue = (under: number, offset: number): number => clamp01(under + offset);

/** The lowest and highest value the routes can bring a knob to: the bar under the knob. `macroNow` gives a macro's value. */
export function modulationTravel(
  modulators: InstrumentModulators, parameter: string, under: number, macroNow: (id: string) => number,
): { low: number; high: number } {
  const span = (target: string, base: number): { low: number; high: number } => {
    let low = base;
    let high = base;
    for (const route of modulators.routes) {
      if (route.parameter !== target) continue;
      const source = modulators.sources.find((s) => s.id === route.sourceId);
      if (!source || (source.kind === 'macro' && target.startsWith(MACRO_PREFIX))) continue;
      let ends = [0, 1];
      if (source.kind === 'lfo') ends = [-1, 1];
      else if (source.kind === 'steps') ends = source.steps.length ? [Math.min(...source.steps), Math.max(...source.steps)] : [0, 0];
      else if (source.kind === 'macro') {
        const macro = span(macroParameter(source.id), macroNow(source.id));
        ends = [macro.low, macro.high];
      }
      const moved = ends.map((end) => end * route.amount);
      low += Math.min(...moved);
      high += Math.max(...moved);
    }
    return { low: clamp01(low), high: clamp01(high) };
  };
  return span(parameter, under);
}
