/** Test fixture: a synthetic 4-bar break, slices at their steps (shared by the chop generator tests). */
import type { AnnotatedBeatSlice } from '../../../types/beatSlicer';
import type { ChopCell, ChopCellOptions, ChopEvent, ChopOptions } from '../BreakPatternGenerator';

type HitClass = AnnotatedBeatSlice['hitClass'];

/** Two bars of an Amen-shaped break plus a plain bar and an edit bar: 4 bars, slices at their steps. */
const BAR_HITS: [number, HitClass, number][][] = [
  [[0, 'kick', 0.9], [2, 'kick', 0.8], [4, 'snare', 1], [6, 'hat', 0.4], [7, 'ghost', 0.2], [9, 'ghost', 0.25], [10, 'kick', 0.85], [12, 'snare', 0.95], [14, 'hat', 0.35], [15, 'ghost', 0.2]],
  [[0, 'kick', 0.88], [2, 'hat', 0.4], [4, 'snare', 0.97], [6, 'hat', 0.38], [8, 'hat', 0.36], [10, 'kick', 0.8], [12, 'snare', 0.9], [14, 'hat', 0.37]],
  [[0, 'kick', 0.9], [2, 'kick', 0.82], [4, 'snare', 0.99], [7, 'ghost', 0.22], [9, 'ghost', 0.24], [10, 'snare', 0.7], [12, 'hat', 0.4], [14, 'snare', 0.6]],
  [[0, 'kick', 0.86], [3, 'hat', 0.3], [4, 'snare', 0.93], [8, 'kick', 0.7], [11, 'ghost', 0.2], [12, 'snare', 0.92], [15, 'hat', 0.33]],
];

export const STEP = 1000;
export const SLICES: AnnotatedBeatSlice[] = BAR_HITS.flatMap((hits, bar) => hits.map(([step, hitClass, amp]) => ({
  id: `s${bar}-${step}`, startFrame: (bar * 16 + step) * STEP, endFrame: (bar * 16 + step + 1) * STEP,
  startTime: 0, endTime: 0, confidence: 1, hitClass, bar, step, amp,
} as AnnotatedBeatSlice)));


const compact = (events: ChopEvent[]) => events.map((e) =>
  `${e.bar}.${e.step}:${e.slice}${e.reverse ? 'r' : ''}${e.pitch ? `p${e.pitch}` : ''}${e.retrig ? 't' : ''}${e.delay ? `d${e.delay}` : ''}v${e.velocity.toFixed(4)}`).join(' ');

export const CASES: ChopOptions[] = [];
for (const style of ['jungle', 'drum_and_bass', 'half_time', 'boom_bap'] as const) {
  for (const seed of [1, 2, 77]) {
    for (const [density, variation] of [[0.5, 0.6], [0.8, 0.2], [0.2, 0.9], [0.5, 0]]) {
      CASES.push({ style, bars: 16, seed, density, variation });
    }
  }
}

/** Every pinned output, from the generator functions given (the current module, or the pre-change copy). */
export function pinnedOutputs(
  generate: (slices: readonly AnnotatedBeatSlice[], sourceBars: number, options: ChopOptions) => ChopEvent[],
  toCells: (events: readonly ChopEvent[], options: ChopCellOptions) => ChopCell[],
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = Object.fromEntries(
    CASES.map((o) => [`${o.style} seed ${o.seed} d${o.density} v${o.variation}`, compact(generate(SLICES, 4, o))]));
  const events = generate(SLICES, 4, { style: 'jungle', bars: 8, seed: 1, density: 0.5, variation: 0.6 });
  const base = {
    bars: 8, instrumentIds: SLICES.map((_, i) => 100 + i),
    reverseInstrumentIds: new Map(SLICES.map((_, i) => [i, 200 + i] as [number, number])), baseNote: 49, speed: 6,
  };
  out.instruments = toCells(events, base).map((c) => JSON.stringify(c));
  out.offset = toCells(events, {
    ...base,
    sampleOffset: { instrument: 1, offsets: new Map(SLICES.map((s, i) => [i, Math.round(s.startFrame / 256)] as [number, number])), sliceRows: SLICES.map(() => 1.5) },
  }).map((c) => JSON.stringify(c));
  return out;
}
