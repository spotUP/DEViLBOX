/**
 * Hand fixes for a slice boundary in the Beat Slicer: nudge a marker, zoom onto it, and the
 * short windows that make a late or early cut audible. Pure; the panel only wires them up.
 */
import type { BeatSlice } from '../../types/beatSlicer';
import { moveSliceMarker, zeroCrossingAtOrBefore } from './BeatSliceAnalyzer';

export type SliceEdge = 'start' | 'end';

/**
 * Move the start or end marker of slice `index` by `deltaFrames`; the neighbour stays joined
 * (moveSliceMarker). The sample start and sample end do not move. With `snapData`, the target
 * snaps back to the zero crossing at or before it; a forward step whose crossing would not move
 * the marker forward keeps the raw target, so a step always goes the way it was asked.
 */
export function nudgeSliceEdge(
  slices: BeatSlice[], index: number, edge: SliceEdge, deltaFrames: number,
  sampleRate: number, minFrames: number, snapData?: Float32Array,
): BeatSlice[] {
  const marker = edge === 'start' ? index : index + 1;
  if (marker < 1 || marker >= slices.length || deltaFrames === 0) return slices;
  const current = slices[marker].startFrame;
  let target = current + deltaFrames;
  if (snapData) {
    const snapped = zeroCrossingAtOrBefore(snapData, target);
    if (deltaFrames < 0 ? snapped < current : snapped > current) target = snapped;
  }
  return moveSliceMarker(slices, marker, target, sampleRate, minFrames);
}

/** Frame of the start or end marker of a slice. */
export function sliceEdgeFrame(slice: BeatSlice, edge: SliceEdge): number {
  return edge === 'start' ? slice.startFrame : slice.endFrame;
}

/** The first or last `ms` of a slice (whole slice when shorter): what Play Start / Play Tail play. */
export function sliceAuditionRange(
  slice: BeatSlice, part: 'start' | 'tail', sampleRate: number, ms = 150,
): { startFrame: number; endFrame: number } {
  const len = Math.round((ms / 1000) * sampleRate);
  return part === 'start'
    ? { startFrame: slice.startFrame, endFrame: Math.min(slice.endFrame, slice.startFrame + len) }
    : { startFrame: Math.max(slice.startFrame, slice.endFrame - len), endFrame: slice.endFrame };
}

/** Normalised view window (0..1) of `spanFrames` centred on `frame`, kept inside the sample. */
export function markerViewWindow(frame: number, totalFrames: number, spanFrames = 400): [number, number] {
  if (totalFrames <= 0) return [0, 1];
  const span = Math.min(1, Math.max(spanFrames / totalFrames, 0.0001));
  let start = frame / totalFrames - span / 2;
  start = Math.max(0, Math.min(1 - span, start));
  return [start, start + span];
}
