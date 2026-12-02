/**
 * Glue: a generated chop pattern into the song. Slice instruments are reused or made
 * through the instrument store; the cells go into NEW patterns appended to the order
 * list. An existing pattern is never written.
 */

import type { InstrumentConfig } from '../../types/instrument';
import type { BeatSlice } from '../../types/beatSlicer';
import { useInstrumentStore, useTrackerStore, useCursorStore, useTransportStore } from '../../stores';
import { stringNoteToXM } from '../xmConversions';
import { analyzeBreak } from './BeatSliceAnalyzer';
import { generateChopPattern, chopEventsToCells, type ChopOptions } from './BreakPatternGenerator';

/** Four bars of 16 rows: the tracker's standard pattern, inside every format's row limit. */
const ROWS_PER_PATTERN = 64;

export interface ChopWriteResult { patterns: number; hits: number; bpm: number; breakBars: number }

/** The slice instrument of `source` for these frames and direction, when the song already has it. */
function findSliceInstrument(source: InstrumentConfig, slice: BeatSlice, reverse: boolean): number | undefined {
  return useInstrumentStore.getState().instruments.find((inst) =>
    inst.sample?.sourceInstrumentId === source.id && inst.sample.sliceStart === slice.startFrame
    && inst.sample.sliceEnd === slice.endFrame && Boolean(inst.sample.reverse) === reverse)?.id;
}

async function sliceInstrumentIds(
  source: InstrumentConfig, slices: BeatSlice[], indices: readonly number[], reverse: boolean,
): Promise<Map<number, number>> {
  const ids = new Map<number, number>();
  const missing: number[] = [];
  for (const i of indices) {
    const found = findSliceInstrument(source, slices[i], reverse);
    if (found === undefined) missing.push(i); else ids.set(i, found);
  }
  if (missing.length > 0) {
    const store = useInstrumentStore.getState();
    const made = await store.createSlicedInstruments(source.id, missing.map((i) => slices[i]), reverse ? 'Reverse' : 'Slice');
    made.forEach((id, n) => {
      if (reverse) store.updateInstrument(id, { sample: { reverse: true } });
      ids.set(missing[n], id);
    });
    store.setCurrentInstrument(source.id);
  }
  return ids;
}

/**
 * Generate a chop arrangement from the sliced break and append it to the song as new
 * patterns on the cursor channel. Throws with a message for the user when it cannot.
 */
export async function writeChopPattern(
  source: InstrumentConfig, audioBuffer: AudioBuffer, slices: BeatSlice[], options: ChopOptions,
): Promise<ChopWriteResult> {
  const analysis = analyzeBreak(audioBuffer, slices);
  const events = generateChopPattern(analysis.slices, analysis.bars, options);
  if (events.length === 0) throw new Error('No slices to generate from');

  const forward = await sliceInstrumentIds(source, slices, slices.map((_, i) => i), false);
  if (forward.size < slices.length) throw new Error('Could not create the slice instruments');
  const reversedSlices = [...new Set(events.filter((e) => e.reverse).map((e) => e.slice))];
  const reverse = await sliceInstrumentIds(source, slices, reversedSlices, true);

  const cells = chopEventsToCells(events, {
    bars: options.bars,
    instrumentIds: slices.map((_, i) => forward.get(i)!),
    reverseInstrumentIds: reverse,
    baseNote: stringNoteToXM(source.sample?.baseNote || 'C-4') || 49,
    speed: useTransportStore.getState().speed || 6,
  });

  // addPattern / addToOrder hold the format-limit confirmation; a deferred one adds nothing yet.
  const tracker = useTrackerStore.getState();
  const first = tracker.patterns.length;
  const count = Math.ceil(cells.length / ROWS_PER_PATTERN);
  const orderBefore = tracker.patternOrder.length;
  for (let n = 0; n < count; n++) {
    tracker.addPattern(ROWS_PER_PATTERN);
    if (useTrackerStore.getState().patterns.length === first + n + 1) tracker.addToOrder(first + n);
  }
  const added = useTrackerStore.getState().patterns.length - first;
  if (added < count || useTrackerStore.getState().patternOrder.length < orderBefore + count) {
    throw new Error('The song format limit stopped the new patterns. Confirm the limit dialog, then generate again.');
  }

  const channel = Math.min(useCursorStore.getState().cursor.channelIndex, tracker.patterns[0].channels.length - 1);
  tracker.multiPatternEdit('Generate chopped break', (song) => {
    cells.forEach((cell, row) => {
      if (cell.note === 0) return;
      const pattern = song.patterns[first + Math.floor(row / ROWS_PER_PATTERN)];
      Object.assign(pattern.channels[channel].rows[row % ROWS_PER_PATTERN], cell);
    });
  });

  return { patterns: count, hits: events.length, bpm: analysis.bpm, breakBars: analysis.bars };
}
