/**
 * Glue: a generated chop pattern into the song. Slice instruments are reused or made
 * through the instrument store. The cells replace the patterns of the last Generate from
 * the same break when those are untouched (Pattern.chopRegion fingerprint); otherwise they
 * go into NEW patterns appended to the order list.
 */

import type { InstrumentConfig } from '../../types/instrument';
import type { InstrumentChange } from '../../stores/useHistoryStore';
import type { ChopRegion } from '../../types/tracker';
import type { BeatSlice } from '../../types/beatSlicer';
import { useInstrumentStore, useTrackerStore, useCursorStore, useTransportStore } from '../../stores';
import { createEmptyPattern } from '../../stores/useTrackerStore';
import { getActiveFormatLimits, checkFormatViolation } from '../formatCompatibility';
import { stringNoteToXM } from '../xmConversions';
import { analyzeBreak } from './BeatSliceAnalyzer';
import {
  generateChopPattern, chopEventsToCells, chopEventLanes, sliceOffsets, SAMPLE_OFFSET_UNIT, CHOP_ROWS_PER_PATTERN,
  chopPatternFingerprint, findChopRegeneration, type ChopCell, type ChopOptions,
} from './BreakPatternGenerator';
import { notify } from '@/stores/useNotificationStore';

/** Four bars of 16 rows: the tracker's standard pattern, inside every format's row limit. */
const ROWS_PER_PATTERN = CHOP_ROWS_PER_PATTERN;

/** `replaced`: the last Generate's patterns were rewritten in place; `appendedReason`: why they were not. */
export interface ChopWriteResult { patterns: number; hits: number; bpm: number; breakBars: number; replaced: boolean; appendedReason?: string }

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
    const made = await store.createSlicedInstruments(source.id, missing.map((i) => slices[i]), reverse ? 'Reverse' : 'Slice', reverse);
    made.forEach((id, n) => {
      ids.set(missing[n], id);
      created.push(id);
    });
    store.setCurrentInstrument(source.id);
  }
  return ids;
}

/**
 * Frames of the source sample per frame of the analysed buffer. The play-time module keeps the
 * sample's own WAV rate, while the decoded buffer runs at the context rate; 9xx counts sample frames.
 */
function sampleFrameRatio(source: InstrumentConfig, audioBuffer: AudioBuffer): number {
  const bytes = source.sample?.audioBuffer;
  if (!bytes || bytes.byteLength < 28) return 1;
  const view = new DataView(bytes);
  if (view.getUint32(0, false) !== 0x52494646) return 1; // 'RIFF'
  const rate = view.getUint32(24, true);
  return rate > 0 ? rate / audioBuffer.sampleRate : 1;
}

/** Slice starts moved to the nearest frame 9xx can reach (a multiple of 256 sample frames). */
function snapSlicesToOffsetGrid(slices: BeatSlice[], ratio: number): BeatSlice[] {
  return slices.map((slice) => {
    const startFrame = Math.round(Math.round(slice.startFrame * ratio / SAMPLE_OFFSET_UNIT) * SAMPLE_OFFSET_UNIT / ratio);
    return { ...slice, startFrame: Math.min(startFrame, slice.endFrame - 1) };
  });
}

/**
 * Generate a chop arrangement from the sliced break and append it to the song as new
 * patterns on the cursor channel. Throws with a message for the user when it cannot.
 */
export async function writeChopPattern(
  source: InstrumentConfig, audioBuffer: AudioBuffer, slices: BeatSlice[], options: ChopOptions,
): Promise<ChopWriteResult> {
  const useOffset = options.sliceMethod === 'offset';
  const ratio = sampleFrameRatio(source, audioBuffer);
  const hitSlices = useOffset ? snapSlicesToOffsetGrid(slices, ratio) : slices;
  const analysis = analyzeBreak(audioBuffer, hitSlices, source.sample?.sliceConfig?.loopBars);
  // No per-format effect table exists: a native chip format may lack 2xx / 9xx, so those tricks are skipped there.
  const limits = getActiveFormatLimits();
  const genOptions = { ...options };
  if (limits?.chipType) {
    if (genOptions.pitchDrop) { genOptions.pitchDrop = 0; notify.warning(`Pitch Drop skipped: ${limits.name} may not play 2xx portamento`); }
    if (genOptions.stretch) { genOptions.stretch = 0; notify.warning(`Stretch skipped: ${limits.name} may not play 9xx sample offset`); }
  }
  const events = generateChopPattern(analysis.slices, analysis.bars, genOptions);
  if (events.length === 0) throw new Error('No slices to generate from');
  const speed = useTransportStore.getState().speed || 6;

  // 9xx reaches 0xFF * 256 frames; XM (the play-time module) has no extended offset, so later
  // slices keep their own slice instruments.
  const offsets = useOffset ? sliceOffsets(hitSlices, ratio) : new Map<number, number>();
  const pastRange = slices.map((_, i) => i).filter((i) => !offsets.has(i));
  // A pitch-drop hit plays 2xx in the one effect column, so it needs its slice instrument even in 9xx mode.
  const slideSlices = events.filter((e) => e.slide !== undefined).map((e) => e.slice);
  const needInstrument = [...new Set([...pastRange, ...slideSlices])];
  if (useOffset && pastRange.length > 0) {
    notify.warning(`${pastRange.length} slice(s) start past the 9xx range (0xFF x 256 frames); they use separate slice instruments`);
  }

  // Instruments made here go into the Generate undo step, so one undo removes them with the patterns.
  const created: number[] = [];
  const dropCreated = () => { for (const id of created) useInstrumentStore.getState().deleteInstrument(id); };
  const forward = await sliceInstrumentIds(source, slices, needInstrument, false, created);
  if (forward.size < needInstrument.length) { dropCreated(); throw new Error('Could not create the slice instruments'); }
  // 9xx cannot play backwards: reverse hits always use a reversed slice instrument.
  const reversedSlices = [...new Set(events.filter((e) => e.reverse).map((e) => e.slice))];
  const reverse = await sliceInstrumentIds(source, slices, reversedSlices, true, created);

  const rowSeconds = speed * 2.5 / Math.round(analysis.bpm);
  const cellOptions = {
    bars: options.bars,
    instrumentIds: slices.map((_, i) => forward.get(i) ?? source.id),
    reverseInstrumentIds: reverse,
    baseNote: stringNoteToXM(source.sample?.baseNote || 'C-4') || 49,
    speed,
    sampleOffset: useOffset ? {
      instrument: source.id,
      offsets,
      sliceRows: hitSlices.map((s) => (s.endFrame - s.startFrame) / audioBuffer.sampleRate / rowSeconds),
    } : undefined,
    stretchSource: {
      instrument: source.id,
      starts: hitSlices.map((s) => s.startFrame * ratio),
      lengths: hitSlices.map((s) => (s.endFrame - s.startFrame) * ratio),
    },
  };

  const tracker = useTrackerStore.getState();
  const channels = tracker.patterns[0].channels.length;
  const channel = Math.min(useCursorStore.getState().cursor.channelIndex, channels - 1);
  // One cell list per channel: the cursor channel, or kick / snare / hats lanes from it.
  const lanes: { channel: number; cells: ChopCell[] }[] = [];
  if (options.splitChannels) {
    const split = chopEventLanes(events, analysis.slices, channels - channel);
    if (split.folded.length > 0) {
      notify.warning(`Only ${channels - channel} channel(s) from the cursor: ${split.folded.join(' and ')} stay on channel ${channel + 1}`);
    }
    for (let lane = 0; lane < split.laneCount; lane++) {
      lanes.push({ channel: channel + lane, cells: chopEventsToCells(events.filter((_, i) => split.lanes[i] === lane), cellOptions) });
    }
  } else {
    lanes.push({ channel, cells: chopEventsToCells(events, cellOptions) });
  }

  // Ask the format-limit questions first, so patterns, order and cells are one undo step.
  const first = tracker.patterns.length;
  const count = Math.ceil(options.bars * 16 / ROWS_PER_PATTERN);
  const last = findChopRegeneration(tracker.patterns, source.id);
  const replace = last?.replaceable && last.indices.length === count ? last.indices : null;
  const appendedReason = !last || replace ? undefined
    : last.replaceable ? 'the bar count changed' : 'the last generated patterns were edited by hand';
  if (!replace && limits && first + count > limits.maxPatterns && !await checkFormatViolation('patternCount',
    `Adding ${count} patterns exceeds ${limits.name} limit of ${limits.maxPatterns} patterns.`)) {
    dropCreated();
    throw new Error('Generation cancelled at the song format limit');
  }
  if (!replace && limits && tracker.patternOrder.length + count > limits.maxPositions && !await checkFormatViolation('positionCount',
    `Adding ${count} positions exceeds ${limits.name} limit of ${limits.maxPositions} positions.`)) {
    dropCreated();
    throw new Error('Generation cancelled at the song format limit');
  }

  const instruments: InstrumentChange[] = created.flatMap((id) => {
    const config = useInstrumentStore.getState().instruments.find((inst) => inst.id === id);
    return config ? [{ id, before: null, after: structuredClone(config) }] : [];
  });
  const targets = replace ?? Array.from({ length: count }, (_, n) => first + n);
  const generation = Math.max(Date.now(), (last?.generation ?? 0) + 1);
  const region: Omit<ChopRegion, 'index' | 'firstBar' | 'fingerprint'> = {
    generation,
    channels: lanes.map((lane) => lane.channel),
    options: structuredClone(options),
    sliceSnapshot: {
      sourceBars: analysis.bars,
      slices: analysis.slices.map(({ bar, step, hitClass, amp }) => ({ bar, step, hitClass, amp })),
    },
    sourceInstrumentId: source.id,
    instrumentIds: cellOptions.instrumentIds,
    reverseInstrumentIds: [...reverse],
    sampleOffset: cellOptions.sampleOffset && {
      offsets: [...cellOptions.sampleOffset.offsets], sliceRows: [...cellOptions.sampleOffset.sliceRows],
    },
    baseNote: cellOptions.baseNote,
    speed,
    lockedRows: [...(options.locked ?? [])],
  };
  tracker.multiPatternEdit(replace ? 'Regenerate chopped break' : 'Generate chopped break', (song) => {
    targets.forEach((index) => {
      const old = song.patterns[index];
      const fresh = createEmptyPattern(ROWS_PER_PATTERN, channels);
      if (old) song.patterns[index] = { ...fresh, id: old.id, name: old.name };
      else { song.patterns.push(fresh); song.patternOrder.push(index); }
    });
    for (const lane of lanes) {
      lane.cells.forEach((cell, row) => {
        if (cell.note === 0 && cell.effTyp === 0) return;
        const pattern = song.patterns[targets[Math.floor(row / ROWS_PER_PATTERN)]];
        Object.assign(pattern.channels[lane.channel].rows[row % ROWS_PER_PATTERN], cell);
      });
    }
    targets.forEach((index, n) => {
      const pattern = song.patterns[index];
      pattern.chopRegion = { ...structuredClone(region), index: n, firstBar: n * 4, fingerprint: chopPatternFingerprint(pattern) };
    });
  }, instruments);
  // The rows are 16ths at the song speed, so the break plays at its own tempo.
  useTransportStore.getState().setBPM(Math.round(analysis.bpm));

  return { patterns: count, hits: events.length, bpm: analysis.bpm, breakBars: analysis.bars, replaced: replace !== null, appendedReason };
}
