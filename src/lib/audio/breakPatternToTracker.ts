/**
 * Glue: a generated chop pattern into the song. Slice instruments are reused or made
 * through the instrument store; the cells go into NEW patterns appended to the order
 * list. An existing pattern is never written.
 */

import type { InstrumentConfig } from '../../types/instrument';
import type { InstrumentChange } from '../../stores/useHistoryStore';
import type { BeatSlice } from '../../types/beatSlicer';
import { useInstrumentStore, useTrackerStore, useCursorStore, useTransportStore } from '../../stores';
import { createEmptyPattern } from '../../stores/useTrackerStore';
import { getActiveFormatLimits, checkFormatViolation } from '../formatCompatibility';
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
  source: InstrumentConfig, slices: BeatSlice[], indices: readonly number[], reverse: boolean, created: number[],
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
      created.push(id);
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

  // Instruments made here go into the Generate undo step, so one undo removes them with the patterns.
  const created: number[] = [];
  const dropCreated = () => { for (const id of created) useInstrumentStore.getState().deleteInstrument(id); };
  const forward = await sliceInstrumentIds(source, slices, slices.map((_, i) => i), false, created);
  if (forward.size < slices.length) { dropCreated(); throw new Error('Could not create the slice instruments'); }
  const reversedSlices = [...new Set(events.filter((e) => e.reverse).map((e) => e.slice))];
  const reverse = await sliceInstrumentIds(source, slices, reversedSlices, true, created);

  const cells = chopEventsToCells(events, {
    bars: options.bars,
    instrumentIds: slices.map((_, i) => forward.get(i)!),
    reverseInstrumentIds: reverse,
    baseNote: stringNoteToXM(source.sample?.baseNote || 'C-4') || 49,
    speed: useTransportStore.getState().speed || 6,
  });

  // Ask the format-limit questions first, so patterns, order and cells are one undo step.
  const tracker = useTrackerStore.getState();
  const first = tracker.patterns.length;
  const count = Math.ceil(cells.length / ROWS_PER_PATTERN);
  const limits = getActiveFormatLimits();
  if (limits && first + count > limits.maxPatterns && !await checkFormatViolation('patternCount',
    `Adding ${count} patterns exceeds ${limits.name} limit of ${limits.maxPatterns} patterns.`)) {
    dropCreated();
    throw new Error('Generation cancelled at the song format limit');
  }
  if (limits && tracker.patternOrder.length + count > limits.maxPositions && !await checkFormatViolation('positionCount',
    `Adding ${count} positions exceeds ${limits.name} limit of ${limits.maxPositions} positions.`)) {
    dropCreated();
    throw new Error('Generation cancelled at the song format limit');
  }

  const channels = tracker.patterns[0].channels.length;
  const channel = Math.min(useCursorStore.getState().cursor.channelIndex, channels - 1);
  const instruments: InstrumentChange[] = created.flatMap((id) => {
    const config = useInstrumentStore.getState().instruments.find((inst) => inst.id === id);
    return config ? [{ id, before: null, after: structuredClone(config) }] : [];
  });
  tracker.multiPatternEdit('Generate chopped break', (song) => {
    for (let n = 0; n < count; n++) {
      song.patterns.push(createEmptyPattern(ROWS_PER_PATTERN, channels));
      song.patternOrder.push(first + n);
    }
    cells.forEach((cell, row) => {
      if (cell.note === 0) return;
      const pattern = song.patterns[first + Math.floor(row / ROWS_PER_PATTERN)];
      Object.assign(pattern.channels[channel].rows[row % ROWS_PER_PATTERN], cell);
    });
  }, instruments);
  // The rows are 16ths at the song speed, so the break plays at its own tempo.
  useTransportStore.getState().setBPM(Math.round(analysis.bpm));

  return { patterns: count, hits: events.length, bpm: analysis.bpm, breakBars: analysis.bars };
}
