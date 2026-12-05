/**
 * Glue: a generated chop pattern into the song. Slice instruments are reused or made
 * through the instrument store. The cells replace the patterns of the last Generate from
 * the same break when those are untouched (Pattern.chopRegion fingerprint); otherwise they
 * go into NEW patterns appended to the order list.
 */

import type { InstrumentConfig, SampleConfig } from '../../types/instrument';
import type { InstrumentChange } from '../../stores/useHistoryStore';
import type { BeatSlice } from '../../types/beatSlicer';
import { useInstrumentStore, useTrackerStore, useCursorStore, useTransportStore, useFormatStore } from '../../stores';
import { applyInstrumentChanges, createEmptyPattern } from '../../stores/useTrackerStore';
import { getActiveFormatLimits, checkFormatViolation } from '../formatCompatibility';
import { stringNoteToXM } from '../xmConversions';
import { analyzeBreak } from './BeatSliceAnalyzer';
import {
  generateChopPattern, chopEventLanes, sliceOffsetSegments, maxSampleOffset, SAMPLE_OFFSET_UNIT, CHOP_ROWS_PER_PATTERN,
  TRACKER_SAMPLE_OFFSET, FURNACE_SAMPLE_POS, FURNACE_SAMPLE_POS_OLD,
  chopPatternFingerprint, findChopRegeneration, chopTargetIndices, DEFAULT_CHOP_OPTIONS, type ChopOptions, type ChopTrackerFormat,
} from './BreakPatternGenerator';
import { adoptChopRegion, chopLaneCells, type ChopRegionCore } from './chopRegion';
import { getToneEngine } from '../../engine/ToneEngine';
import { furnaceVoicePcm } from '../../engine/furnace-dispatch/userSampleWav';
import { platformHonoursSamplePosition, platformName, sampleModeRefusal, samplePositionRule } from '../../engine/furnace-dispatch/samplePosition';
import { furnaceChannelChip, furnaceChannelVolMax } from '../import/furnaceEditorCells';
import { furnacePcmFrameRatio } from '../../stores/instrument/sampleOperations';
import { notify } from '@/stores/useNotificationStore';
import { DIV_INS_ADPCMA, resolveInsType } from '../export/FurnaceInstrumentEncoder';

/** Four bars of 16 rows: the tracker's standard pattern, inside every format's row limit. */
const ROWS_PER_PATTERN = CHOP_ROWS_PER_PATTERN;

/** `replaced`: the last Generate's patterns were rewritten in place; `appendedReason`: why they were not. */
export interface ChopWriteResult { patterns: number; hits: number; bpm: number; breakBars: number; replaced: boolean; appendedReason?: string }

/** The toast a finished Generate shows: one text for the slicer panel and the MCP generate_break_pattern tool. */
export function chopResultMessage(result: ChopWriteResult, bars: number): { level: 'success' | 'warning'; text: string } {
  const summary = `${result.patterns} patterns (${bars} bars, ${result.hits} hits). `
    + `Break: ${result.breakBars} bars; song tempo set to ${Math.round(result.bpm)} BPM`;
  if (result.replaced) return { level: 'success', text: `Replaced the last generated ${summary}` };
  if (result.appendedReason) {
    return { level: 'warning', text: `Added new patterns at the end of the song because ${result.appendedReason}: ${summary}` };
  }
  return { level: 'success', text: `Added at the end of the song: ${summary}` };
}

/** The slice instrument of `source` for these frames and direction, when the song already has it. */
function findSliceInstrument(source: InstrumentConfig, slice: BeatSlice, reverse: boolean): number | undefined {
  return useInstrumentStore.getState().instruments.find((inst) =>
    inst.sample?.sourceInstrumentId === source.id && inst.sample.sliceStart === slice.startFrame
    && inst.sample.sliceEnd === slice.endFrame && Boolean(inst.sample.reverse) === reverse)?.id;
}

/**
 * Slice instrument ids of `indices` (map slice -> id): reused when the song has them, else made.
 * Each made one goes to `created` as its undo change: `before` is what its slot held (an empty
 * MOD/S3M slot it reused, name and all) or null, so undo puts the slot back instead of deleting it.
 */
export async function sliceInstrumentIds(
  source: InstrumentConfig, slices: BeatSlice[], indices: readonly number[], reverse: boolean, created: InstrumentChange[],
): Promise<Map<number, number>> {
  const ids = new Map<number, number>();
  const missing: number[] = [];
  for (const i of indices) {
    const found = findSliceInstrument(source, slices[i], reverse);
    if (found === undefined) missing.push(i); else ids.set(i, found);
  }
  if (missing.length > 0) {
    const made = await createRecordedSliceInstruments(source.id, missing.map((i) => slices[i]), reverse ? 'Reverse' : 'Slice', reverse, created);
    made.forEach((id, n) => ids.set(missing[n], id));
    useInstrumentStore.getState().setCurrentInstrument(source.id);
  }
  return ids;
}

/**
 * The store's createSlicedInstruments, with each made instrument pushed to `created` as its undo
 * change: `before` is what its slot held (an empty MOD/S3M slot it reused) or null.
 */
async function createRecordedSliceInstruments(
  sourceId: number, slices: BeatSlice[], namePrefix: string, reverse: boolean, created: InstrumentChange[],
): Promise<number[]> {
  const prior = new Map(useInstrumentStore.getState().instruments.map((inst) => [inst.id, inst]));
  const made = await useInstrumentStore.getState().createSlicedInstruments(sourceId, slices, namePrefix, reverse);
  const now = useInstrumentStore.getState().instruments;
  for (const id of made) {
    const after = now.find((inst) => inst.id === id);
    const before = prior.get(id);
    if (after) created.push({ id, before: before ? structuredClone(before) : null, after: structuredClone(after) });
  }
  return made;
}

/** Beat Slicer "Export Slices": every slice as a new instrument, in one undo step. Returns the made ids. */
export async function exportSliceInstruments(sourceId: number, slices: BeatSlice[]): Promise<number[]> {
  const created: InstrumentChange[] = [];
  const made = await createRecordedSliceInstruments(sourceId, slices, 'Slice', false, created);
  // A refusal makes nothing, so it records no undo step.
  if (created.length > 0) useTrackerStore.getState().multiPatternEdit('Export slices', () => {}, created);
  return made;
}

/**
 * A slice list edit (marker add, delete, drag, nudge, detect, clear) as one undo step: writes
 * `sample` (default: what the store holds) and records the instrument before and after.
 * `beforeSlices`: the list undo returns to when the store already holds the new one (a marker
 * drag writes live and records once on release). False when the instrument is not in the store.
 */
export function commitSliceEdit(
  instrumentId: number, { sample, beforeSlices }: { sample?: SampleConfig; beforeSlices?: BeatSlice[] } = {},
): boolean {
  const inst = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  if (!inst) return false;
  const before = beforeSlices && inst.sample ? { ...inst, sample: { ...inst.sample, slices: beforeSlices } } : inst;
  const after = sample ? { ...inst, sample } : inst;
  useTrackerStore.getState().multiPatternEdit('Edit slice markers', () => {}, [{ id: instrumentId, before, after }]);
  return true;
}

type OffsetSegments =ReturnType<typeof sliceOffsetSegments>['segments'];

/** Segment k > 0 as a cut of the break: from its first slice's start to the end of the break. */
function segmentCuts(segments: OffsetSegments, audioBuffer: AudioBuffer): BeatSlice[] {
  return segments.slice(1).map((seg, k) => ({
    id: `segment-${k + 2}`, label: `Segment ${k + 2}`, confidence: 1,
    startFrame: seg.startFrame, endFrame: audioBuffer.length,
    startTime: seg.startFrame / audioBuffer.sampleRate, endTime: audioBuffer.duration,
  }));
}

/**
 * The record's [first slice, instrument] pairs for a break longer than one 9xx range (segment 1 is
 * the source), or undefined when one segment covers it. Segment instruments are reused when the song
 * has them, else made; made ids go to `created`. Null when the store refused them (it told the user).
 */
async function segmentInstrumentIds(
  source: InstrumentConfig, audioBuffer: AudioBuffer, segments: OffsetSegments, created: InstrumentChange[],
): Promise<[number, number][] | undefined | null> {
  if (segments.length < 2) return undefined;
  const cuts = segmentCuts(segments, audioBuffer);
  const ids = await sliceInstrumentIds(source, cuts, cuts.map((_, k) => k), false, created);
  if (ids.size < cuts.length) return null;
  return [[0, source.id], ...cuts.map((_, k): [number, number] => [segments[k + 1]!.firstSlice, ids.get(k)!])];
}

/**
 * Frames of the source sample per frame of the analysed buffer. The play-time module keeps the
 * sample's own WAV rate, while the decoded buffer runs at the context rate; 9xx counts sample frames.
 */
function sampleFrameRatio(source: InstrumentConfig, audioBuffer: AudioBuffer): number {
  // A Furnace voice: the chip plays its stored PCM, and 90xx-92xx count that PCM's frames.
  const pcm = furnaceVoicePcm(storedVoice(source.id)?.furnace, useFormatStore.getState().furnaceSamples);
  if (pcm) return furnacePcmFrameRatio(pcm, audioBuffer.sampleRate);
  const bytes = source.sample?.audioBuffer;
  if (!bytes || bytes.byteLength < 28) return 1;
  const view = new DataView(bytes);
  if (view.getUint32(0, false) !== 0x52494646) return 1; // 'RIFF'
  const rate = view.getUint32(24, true);
  return rate > 0 ? rate / audioBuffer.sampleRate : 1;
}

/** The voice as the store holds it: the slicer's `source` may be the sample editor's Sampler view of a Furnace voice. */
function storedVoice(sourceId: number): InstrumentConfig | undefined {
  return useInstrumentStore.getState().instruments.find((inst) => inst.id === sourceId);
}

/** Sample frames per buffer frame inside a segment instrument: a Furnace segment keeps the voice's PCM rate, a WAV one is cut from the buffer. */
function segmentRatio(source: InstrumentConfig, ratio: number): number {
  return storedVoice(source.id)?.furnace ? ratio : 1;
}

/** The record fields taken from the break sample: 9xx offsets and segments (null = slice instruments), time-stretch frames, base note. */
function chopSampleFields(
  source: InstrumentConfig, audioBuffer: AudioBuffer, hitSlices: readonly BeatSlice[], offsets: Map<number, number> | null,
  segments: [number, number][] | undefined, ratio: number, bpm: number, speed: number,
): Pick<ChopRegionCore, 'sampleOffset' | 'stretchSource' | 'baseNote'> {
  const rowSeconds = speed * 2.5 / Math.round(bpm);
  return {
    sampleOffset: offsets ? {
      offsets: [...offsets],
      sliceRows: hitSlices.map((s) => (s.endFrame - s.startFrame) / audioBuffer.sampleRate / rowSeconds),
      ...(segments && { segments }),
      ...(sampleOffsetCode() !== TRACKER_SAMPLE_OFFSET && { effTyp: sampleOffsetCode() }),
    } : undefined,
    stretchSource: {
      starts: hitSlices.map((s) => s.startFrame * ratio),
      lengths: hitSlices.map((s) => (s.endFrame - s.startFrame) * ratio),
    },
    baseNote: stringNoteToXM(source.sample?.baseNote || 'C-4') || 49,
  };
}

/** Slice starts moved to the nearest frame 9xx can reach (a multiple of 256 sample frames). */
function snapSlicesToOffsetGrid(slices: BeatSlice[], ratio: number, gridSteps = 1): BeatSlice[] {
  const unit = SAMPLE_OFFSET_UNIT * gridSteps;
  return slices.map((slice) => {
    const startFrame = Math.round(Math.round(slice.startFrame * ratio / unit) * unit / ratio);
    return { ...slice, startFrame: Math.min(startFrame, slice.endFrame - 1) };
  });
}

/**
 * Neo Geo ADPCM-A plays every voice at one fixed rate: tell the user once per Generate that pitched
 * slices of such a source play at the original pitch. The cells stay as generated. `sourceId` is read
 * from the store, because the slicer's `source` may be the sample editor's Sampler view of the voice.
 */
export function warnIfPitchIgnored(sourceId: number): void {
  const voice = useInstrumentStore.getState().instruments.find((inst) => inst.id === sourceId);
  if (voice?.furnace?.divInsType === DIV_INS_ADPCMA) {
    notify.warning('ADPCM-A ignores pitch: pitched slices play at the original pitch');
  }
}

/**
 * The loaded song is a Furnace song: its cells hold raw Furnace effect codes (09xx = speed, 0Cxx retrigger,
 * EDxx delay), so the chop writes and reads them through chopEffects(true). The song format decides the
 * codes, not the voice: a Furnace voice in a MOD / XM song still plays tracker E9x / EDx.
 */
export function isFurnaceSong(): boolean {
  return useFormatStore.getState().furnaceNative !== null;
}

/**
 * The effect code a Sample offset hit carries in the loaded song: tracker 09xx, or in a Furnace song
 * (where 09xx is "groove / speed 1") Furnace's sample position, whose code depends on the song's old
 * sample offset compat flag (FURNACE_SAMPLE_POS_OLD / FURNACE_SAMPLE_POS). All count 256 frames per step.
 */
export function sampleOffsetCode(): number {
  const native = useFormatStore.getState().furnaceNative;
  if (!native) return TRACKER_SAMPLE_OFFSET;
  return native.compatFlags?.oldSampleOffset ? FURNACE_SAMPLE_POS_OLD : FURNACE_SAMPLE_POS;
}

/**
 * The Furnace fields of a chop record: Furnace effect codes, and the chip scale of the fade and sweep
 * amounts per lane channel (volume maximum, song compat flags; defaults as packCompatFlags in
 * FurnaceSequencerSerializer.ts). Empty for a tracker song.
 */
export function chopFurnaceFields(channels: readonly number[]): Pick<ChopRegionCore, 'furnaceEffects' | 'furnaceScale'> {
  const native = useFormatStore.getState().furnaceNative;
  if (!native) return {};
  const cf = native.compatFlags ?? {};
  return {
    furnaceEffects: true,
    furnaceScale: {
      volMax: channels.map((ch) => furnaceChannelVolMax(native, ch)),
      slidesOnFirstTick: !cf.noSlidesOnFirstTick,
      pitchSlideSpeed: (cf.pitchSlideSpeed as number) || 4,
      linearPitch: ((cf.linearPitch as number | undefined) ?? 2) !== 0,
    },
  };
}

/** The tracker format whose gate, fade, sweep and pan codes the chop writes: MOD has no panning, IT and S3M share the IT set. */
export function chopEffectFormat(): ChopTrackerFormat {
  const name = getActiveFormatLimits()?.name;
  return name === 'MOD' ? 'mod' : name === 'IT' || name === 'S3M' ? 'it' : 'xm';
}

/**
 * Why the Sample offset slice method cannot run for `sourceId` on the cursor channel and the `lanes - 1`
 * channels after it, or null when it can. In a Furnace song the break must be a Furnace sample voice and
 * every target channel's chip must honour the sample position effect (platformHonoursSamplePosition).
 * A Furnace voice in a tracker song stays refused: that song writes 09xx, which no Furnace chip reads.
 */
export function sampleOffsetChopRefusal(sourceId: number, lanes = 1): string | null {
  const voice = storedVoice(sourceId);
  const { furnaceNative: native, furnaceSamples } = useFormatStore.getState();
  if (!native) {
    return voice?.synthType.startsWith('Furnace')
      ? 'Sample offset does not work on a Furnace voice outside a Furnace song: the chip does not read tracker 9xx. Use Separate instruments.'
      : null;
  }
  const furnace = voice?.furnace;
  if (!furnace || !furnaceVoicePcm(furnace, furnaceSamples)) {
    return 'Sample offset in a Furnace song needs a Furnace sample voice as the break. Use Separate instruments.';
  }
  // The chip's sample / tone / wavetable mode as the voice uploads it (FurnaceDispatchSynth encodes these fields).
  const mode = { type: resolveInsType(furnace), useSample: !!furnace.amiga?.useSample, useWave: !!furnace.amiga?.useWave };
  const first = useCursorStore.getState().cursor.channelIndex;
  let firstRule: { unitsPerFrame: number; gridSteps: number } | undefined;
  for (let ch = first; ch < first + lanes; ch++) {
    const chip = furnaceChannelChip(native, ch);
    if (!chip) continue;
    const name = platformName(chip.platform);
    if (!platformHonoursSamplePosition(chip.platform)) {
      return `Sample offset does not work on channel ${ch + 1}: its chip (${name}) has no sample position effect. Use Separate instruments.`;
    }
    const rule = samplePositionRule(chip.platform, chip.chan);
    if (!rule) {
      return `Sample offset does not work on channel ${ch + 1}: its chip (${name}) plays a sample position only on its sample channels, not this one. Use Separate instruments.`;
    }
    const modeReason = sampleModeRefusal(chip.platform, chip.chan, mode);
    if (modeReason) return `Sample offset does not work on channel ${ch + 1}: its chip (${name}) ${modeReason}. Use Separate instruments.`;
    firstRule ??= rule;
    if (rule.unitsPerFrame !== firstRule.unitsPerFrame || rule.gridSteps !== firstRule.gridSteps) {
      return `Sample offset does not work across channels ${first + 1}-${ch + 1}: their chips count the sample position in different units. Use Separate instruments.`;
    }
  }
  return null;
}

/** How `channel`'s chip reads the sample position (samplePositionRule); 1 unit per frame on a 256-frame grid outside a Furnace song. */
function positionRule(channel = useCursorStore.getState().cursor.channelIndex): { unitsPerFrame: number; gridSteps: number } {
  const native = useFormatStore.getState().furnaceNative;
  const chip = native && furnaceChannelChip(native, channel);
  return (chip && samplePositionRule(chip.platform, chip.chan)) || { unitsPerFrame: 1, gridSteps: 1 };
}

/**
 * Generate a chop arrangement from the sliced break and append it to the song as new
 * patterns on the cursor channel. Null when refused: the slice method does not fit the song (see
 * sampleOffsetChopRefusal) or the store refused the slice instruments (it already showed why; nothing is written). Throws with a message for the user on other failures.
 */
export async function writeChopPattern(
  source: InstrumentConfig, audioBuffer: AudioBuffer, slices: BeatSlice[], options: ChopOptions,
): Promise<ChopWriteResult | null> {
  const useOffset = options.sliceMethod === 'offset';
  const offsetRefusal = useOffset ? sampleOffsetChopRefusal(source.id, options.splitChannels ? 3 : 1) : null;
  if (offsetRefusal) { notify.error(offsetRefusal); return null; }
  // The chip's position unit scales the stored-frame ratio (C140 counts half frames, Supervision bytes of two).
  const rule = positionRule();
  const ratio = sampleFrameRatio(source, audioBuffer) * (isFurnaceSong() ? rule.unitsPerFrame : 1);
  const hitSlices = useOffset ? snapSlicesToOffsetGrid(slices, ratio, rule.gridSteps) : slices;
  const analysis = analyzeBreak(audioBuffer, hitSlices, source.sample?.sliceConfig?.loopBars);
  // No per-format effect table exists: a native chip format may lack 2xx / 9xx, so those tricks are skipped there.
  const limits = getActiveFormatLimits();
  const genOptions = { ...options };
  if (limits?.chipType) {
    if (genOptions.pitchDrop) { genOptions.pitchDrop = 0; notify.warning(`Pitch Drop skipped: ${limits.name} may not play 2xx portamento`); }
    if (genOptions.stretch) { genOptions.stretch = 0; notify.warning(`Stretch skipped: ${limits.name} may not play 9xx sample offset`); }
  }
  if (genOptions.stretch && isFurnaceSong()) { genOptions.stretch = 0; notify.warning('Stretch skipped: not built for Furnace songs yet'); }
  warnIfPitchIgnored(source.id);
  const events = generateChopPattern(analysis.slices, analysis.bars, genOptions);
  if (events.length === 0) throw new Error('No slices to generate from');
  const speed = useTransportStore.getState().speed || 6;

  // 9xx reaches 0xFF * 256 frames and XM (the play-time module) has no extended offset, so a longer
  // break is split into segment instruments; every slice plays with 9xx on its segment. Furnace 91xx
  // adds 92xx and reaches 0xFFFF steps (maxSampleOffset), so its break stays one instrument.
  const offsetSplit = useOffset ? sliceOffsetSegments(hitSlices, ratio, segmentRatio(source, ratio), maxSampleOffset(sampleOffsetCode())) : null;
  // A pitch-drop hit plays 2xx in the one effect column, so it needs its slice instrument even in 9xx mode.
  const slideSlices = events.filter((e) => e.slide !== undefined).map((e) => e.slice);
  const needInstrument = useOffset ? [...new Set(slideSlices)] : slices.map((_, i) => i);

  // Instruments made here go into the Generate undo step, so one undo removes them with the patterns.
  const created: InstrumentChange[] = [];
  const dropCreated = () => applyInstrumentChanges(created, 'undo');
  const forward = await sliceInstrumentIds(source, slices, needInstrument, false, created);
  if (forward.size < needInstrument.length) { dropCreated(); return null; }
  // 9xx cannot play backwards: reverse hits always use a reversed slice instrument.
  const reversedSlices = [...new Set(events.filter((e) => e.reverse).map((e) => e.slice))];
  const reverse = await sliceInstrumentIds(source, slices, reversedSlices, true, created);
  if (reverse.size < reversedSlices.length) { dropCreated(); return null; }
  let segments: [number, number][] | undefined | null;
  try {
    segments = offsetSplit ? await segmentInstrumentIds(source, audioBuffer, offsetSplit.segments, created) : undefined;
  } catch (error) { dropCreated(); throw error; }
  if (segments === null) { dropCreated(); return null; }

  const tracker = useTrackerStore.getState();
  const channels = tracker.patterns[0].channels.length;
  const channel = Math.min(useCursorStore.getState().cursor.channelIndex, channels - 1);
  // Kick / snare / hats lanes from the cursor channel, or the cursor channel alone.
  const split = options.splitChannels ? chopEventLanes(events, analysis.slices, channels - channel) : null;
  if (split && split.folded.length > 0) {
    notify.warning(`Only ${channels - channel} channel(s) from the cursor: ${split.folded.join(' and ')} stay on channel ${channel + 1}`);
  }
  const last = findChopRegeneration(tracker.patterns, source.id);
  // The record holds everything the cells are built from; live chop rebuilds the same cells from it.
  const laneChannels = Array.from({ length: split?.laneCount ?? 1 }, (_, lane) => channel + lane);
  const region: ChopRegionCore = {
    generation: Math.max(Date.now(), (last?.generation ?? 0) + 1),
    channels: laneChannels,
    options: structuredClone(genOptions),
    sliceSnapshot: {
      sourceBars: analysis.bars,
      slices: analysis.slices.map(({ bar, step, hitClass, amp }) => ({ bar, step, hitClass, amp })),
    },
    sourceInstrumentId: source.id,
    instrumentIds: slices.map((_, i) => forward.get(i) ?? source.id),
    reverseInstrumentIds: [...reverse],
    ...chopSampleFields(source, audioBuffer, hitSlices, offsetSplit?.offsets ?? null, segments, ratio, analysis.bpm, speed),
    speed,
    ...chopFurnaceFields(laneChannels),
    effectFormat: chopEffectFormat(),
    lockedRows: [...(options.locked ?? [])],
  };
  const lanes = chopLaneCells(region, events).map((cells, lane) => ({ channel: region.channels[lane], cells }));

  // Ask the format-limit questions first, so patterns, order and cells are one undo step.
  const count = Math.ceil(options.bars * 16 / ROWS_PER_PATTERN);
  const replace = last?.replaceable && last.indices.length === count ? last.indices : null;
  const appendedReason = !last || replace ? undefined
    : last.replaceable ? 'the bar count changed' : 'the last generated patterns were edited by hand';
  // A song that is only the untouched default pattern takes the chop from position 0 on.
  const targets = chopTargetIndices(tracker.patterns, tracker.patternOrder, count, replace);
  const added = targets.filter((index) => index >= tracker.patterns.length).length;
  if (!replace && limits && tracker.patterns.length + added > limits.maxPatterns && !await checkFormatViolation('patternCount',
    `Adding ${count} patterns exceeds ${limits.name} limit of ${limits.maxPatterns} patterns.`)) {
    dropCreated();
    throw new Error('Generation cancelled at the song format limit');
  }
  if (!replace && limits && tracker.patternOrder.length + added > limits.maxPositions && !await checkFormatViolation('positionCount',
    `Adding ${count} positions exceeds ${limits.name} limit of ${limits.maxPositions} positions.`)) {
    dropCreated();
    throw new Error('Generation cancelled at the song format limit');
  }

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
  }, created);
  // The rows are 16ths at the song speed, so the break plays at its own tempo.
  useTransportStore.getState().setBPM(Math.round(analysis.bpm));

  return { patterns: count, hits: events.length, bpm: analysis.bpm, breakBars: analysis.bars, replaced: replace !== null, appendedReason };
}

/**
 * Adopt as Chop: the hand-typed break on `channels` of pattern `patternIndex` becomes its chop region
 * (adoptChopRegion), so the Chop strip, slice lane, locks and hit commands work on it. Cells stay as
 * typed; slice instruments the record needs and the song lacks are made, in the same undo step.
 * Returns the hit count, or null when the store refused the slice instruments (it already showed
 * why; nothing is changed). Throws with a message for the user on other failures.
 */
export async function adoptChopPattern(source: InstrumentConfig, patternIndex: number, channels: number[]): Promise<number | null> {
  const slices = source.sample?.slices ?? [];
  const bytes = source.sample?.audioBuffer;
  if (!bytes || slices.length === 0) throw new Error('The break instrument has no sliced sample');
  const audioBuffer = await getToneEngine().decodeAudioData(bytes);
  const analysis = analyzeBreak(audioBuffer, slices, source.sample?.sliceConfig?.loopBars);
  const ratio = sampleFrameRatio(source, audioBuffer) * (isFurnaceSong() ? positionRule(channels[0]).unitsPerFrame : 1);
  const before = useTrackerStore.getState().patterns[patternIndex];
  // Hits on the break itself, or on one of its 9xx segment instruments, play their slice with 9xx.
  const offsetSplit = sliceOffsetSegments(slices, ratio, segmentRatio(source, ratio), maxSampleOffset(sampleOffsetCode()));
  const offsetInstruments = new Set([source.id, ...segmentCuts(offsetSplit.segments, audioBuffer)
    .flatMap((cut) => findSliceInstrument(source, cut, false) ?? [])]);
  const offsetCode = sampleOffsetCode();
  const useOffset = channels.some((ch) => before?.channels[ch]?.rows.some((r) => offsetInstruments.has(r.instrument) && r.effTyp === offsetCode));
  const created: InstrumentChange[] = [];
  const forward = await sliceInstrumentIds(source, slices, useOffset ? [] : slices.map((_, i) => i), false, created);
  if (!useOffset && forward.size < slices.length) { applyInstrumentChanges(created, 'undo'); return null; }
  let segments: [number, number][] | undefined | null;
  try {
    segments = useOffset ? await segmentInstrumentIds(source, audioBuffer, offsetSplit.segments, created) : undefined;
  } catch (error) {
    applyInstrumentChanges(created, 'undo');
    throw error;
  }
  if (segments === null) { applyInstrumentChanges(created, 'undo'); return null; }
  const reverseInstrumentIds = slices.flatMap((slice, i): [number, number][] => {
    const id = findSliceInstrument(source, slice, true);
    return id === undefined ? [] : [[i, id]];
  });

  const speed = useTransportStore.getState().speed || 6;
  const tracker = useTrackerStore.getState();
  const pattern = tracker.patterns[patternIndex];
  const bars = Math.max(1, Math.floor(Math.min(CHOP_ROWS_PER_PATTERN, pattern?.length ?? 0) / 16));
  const region = pattern && !pattern.chopRegion && adoptChopRegion(pattern, {
    generation: Date.now(),
    channels,
    options: { ...DEFAULT_CHOP_OPTIONS, bars, sliceMethod: useOffset ? 'offset' : 'instruments', splitChannels: channels.length > 1 },
    sliceSnapshot: {
      sourceBars: analysis.bars,
      slices: analysis.slices.map(({ bar, step, hitClass, amp }) => ({ bar, step, hitClass, amp })),
    },
    sourceInstrumentId: source.id,
    instrumentIds: slices.map((_, i) => forward.get(i) ?? source.id),
    reverseInstrumentIds,
    ...chopSampleFields(source, audioBuffer, slices, useOffset ? offsetSplit.offsets : null, segments, ratio, analysis.bpm, speed),
    speed,
    ...chopFurnaceFields(channels),
    effectFormat: chopEffectFormat(),
    lockedRows: [],
  });
  if (!region) {
    applyInstrumentChanges(created, 'undo');
    throw new Error('No slice hits to adopt');
  }
  tracker.multiPatternEdit('Adopt as Chop', (song) => { song.patterns[patternIndex].chopRegion = region; }, created);
  return region.lockedRows.length;
}
