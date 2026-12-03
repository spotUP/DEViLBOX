/**
 * Where a key on a slice instrument plays in its Sampler buffer.
 *
 * A slice instrument keeps sliceStart / sliceEnd (frames of the source break, at sample.sampleRate).
 * Older ones hold the whole break and play that range; ones built by sliceWav hold only the slice,
 * as their own audio (already reversed when sample.reverse is set), and keep the range as
 * provenance. The decoded buffer's length in frames cannot tell them apart: the zero-crossing snap
 * can lengthen the cut, and decodeAudioData resamples to the context rate, so an own-audio slice
 * decoded at 48 kHz from a 44.1 kHz break is longer than its frame range and was read as a whole
 * break: it started sliceStart into a buffer of slice length, past its end, and every slice but the
 * first played silent. Compare in seconds instead: only a buffer that reaches sliceEnd can be the
 * whole break, and a buffer exactly one slice long is the slice itself (the first slice, sliceStart
 * 0, reaches its own sliceEnd: read as the whole break it was reversed a second time).
 */

/** Source frames of slack for resampling: a 44.1 kHz buffer decoded at 48 kHz rounds its length. */
const RESAMPLE_SLACK_FRAMES = 2;

/** A slice of the whole break, in seconds of the buffer. */
export interface SliceSeconds { start: number; end: number }

/**
 * The slice range to play inside the buffer, in seconds, or null when the buffer is the slice
 * itself (or a plain sample): play it whole, and never reverse it again.
 */
export function sliceSeconds(
  sample: { sliceStart?: number; sliceEnd?: number; sampleRate?: number } | undefined,
  bufferDuration: number,
  bufferRate: number,
): SliceSeconds | null {
  if (sample?.sliceStart === undefined || sample.sliceEnd === undefined || !(bufferDuration > 0)) return null;
  const rate = sample.sampleRate || bufferRate;
  const frames = bufferDuration * rate;
  if (frames < sample.sliceEnd - RESAMPLE_SLACK_FRAMES) return null;
  if (Math.abs(frames - (sample.sliceEnd - sample.sliceStart)) <= RESAMPLE_SLACK_FRAMES) return null;
  return { start: sample.sliceStart / rate, end: sample.sliceEnd / rate };
}

/** Start offset in seconds of a whole-break slice, or null when the buffer is the slice itself. */
export function sliceStartOffset(
  sample: { sliceStart?: number; sliceEnd?: number; sampleRate?: number } | undefined,
  bufferDuration: number,
  bufferRate: number,
): number | null {
  return sliceSeconds(sample, bufferDuration, bufferRate)?.start ?? null;
}

/** The frames of `range` in one channel of a buffer at `rate`, backwards, as a new array. */
export function reversedSliceFrames(data: Float32Array, rate: number, range: SliceSeconds): Float32Array {
  const from = Math.max(0, Math.min(Math.round(range.start * rate), data.length));
  const to = Math.max(from + 1, Math.min(Math.round(range.end * rate), data.length));
  const frames = data.slice(from, to).reverse();
  return frames.length ? frames : new Float32Array(1); // an AudioBuffer cannot be empty
}
