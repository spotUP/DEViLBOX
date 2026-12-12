/**
 * The loop an exporter writes, in sample frames: the user's loop as SampleConfig holds it.
 *
 * - `loop` is the switch: off gives 0/0 (loopEnd stays at the sample length when unlooped, so the points alone say nothing).
 * - An end at or before the start (0/0 = whole sample) loops to the end of the sample, as SampleConfig reads it.
 *
 * `length` is the sample's length in frames. Exporters keep their own `loopEnd > loopStart` test and units.
 */
export function exportLoopPoints(
  sample: { loop?: boolean; loopStart?: number; loopEnd?: number } | undefined,
  length: number,
): { loopStart: number; loopEnd: number } {
  if (!sample?.loop) return { loopStart: 0, loopEnd: 0 };
  const loopStart = Math.max(0, sample.loopStart ?? 0);
  const end = sample.loopEnd ?? 0;
  const loopEnd = end <= loopStart ? length : end;
  return loopEnd > loopStart ? { loopStart, loopEnd } : { loopStart: 0, loopEnd: 0 };
}
