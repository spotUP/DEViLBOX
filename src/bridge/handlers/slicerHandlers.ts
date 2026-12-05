/**
 * Beat Slicer and Chord Progression tools: glue only. Each tool calls the store / lib function the
 * slicer panel or the Chord Progression dialog calls (detectSlices + commitSliceEdit, writeChopPattern,
 * exportSliceInstruments, planChordProgression + applyChordProgressionPlan) and returns what an agent
 * needs to read the result back. Refusals come back as `error` with the text the UI toast shows.
 */
import { useInstrumentStore, decodeSliceSource } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useUIStore } from '@/stores/useUIStore';
import { useNotificationStore, type Notification } from '@/stores/useNotificationStore';
import { sampleSlotRoom } from '@engine/libopenmpt/sampleSlots';
import { analyzeBreak, detectSlices } from '@/lib/audio/BeatSliceAnalyzer';
import {
  commitSliceEdit, writeChopPattern, chopResultMessage, exportSliceInstruments,
} from '@/lib/audio/breakPatternToTracker';
import {
  DEFAULT_CHOP_OPTIONS, CHOP_CHARACTERS, withChopCharacter, type ChopCharacter, type ChopOptions, type ChopStyle,
} from '@/lib/audio/BreakPatternGenerator';
import { CHOP_STYLE_STEPS } from '@/engine/uprough/chopRules';
import { DEFAULT_BEAT_SLICE_CONFIG, type BeatSlice, type BeatSliceConfig, type SliceMode } from '@/types/beatSlicer';
import type { InstrumentConfig, SampleConfig } from '@/types/instrument';
import { SCALES } from '@/bridge/analysis/MusicAnalysis';
import { CHORD_TYPES, NOTE_NAMES_SHARP } from '@/lib/chordDefinitions';
import {
  PROGRESSION_PRESETS, WRITE_MODES, applyChordProgressionPlan, chordFormatFacts, loadUserProgressions,
  patternSnapshot, planChordProgression, presetToProgression, rowsPerChordFor, slotLabel,
  type ChordPlan, type Progression, type ProgressionSlot, type Rhythm, type WriteMode,
} from '@/lib/chordProgression';

type Result = Record<string, unknown>;

/** Toasts raised while `run` runs, by type: the texts the user would have seen. */
export async function collectToasts<T>(run: () => Promise<T>): Promise<{ value: T; toasts: Record<'error' | 'warning' | 'success' | 'info', string[]> }> {
  const toasts: Record<'error' | 'warning' | 'success' | 'info', string[]> = { error: [], warning: [], success: [], info: [] };
  const seen = new Set(useNotificationStore.getState().notifications.map((n) => n.id));
  const take = (list: Notification[]) => {
    for (const n of list) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      toasts[n.type as keyof typeof toasts]?.push(n.message);
    }
  };
  const unsubscribe = useNotificationStore.subscribe((state) => take(state.notifications));
  try {
    const value = await run();
    return { value, toasts };
  } finally {
    unsubscribe();
  }
}

function intParam(params: Result, key: string): number | undefined {
  const v = params[key];
  return typeof v === 'number' && Number.isInteger(v) ? v : undefined;
}

function findInstrument(id: number | undefined): InstrumentConfig | string {
  if (id === undefined) return 'instrumentId is required (an integer)';
  const inst = useInstrumentStore.getState().instruments.find((i) => i.id === id);
  return inst ?? `Instrument ${id} not found`;
}

function sliceRows(slices: readonly BeatSlice[]) {
  return slices.map((s, index) => ({
    index, startFrame: s.startFrame, endFrame: s.endFrame,
    startTime: s.startTime, endTime: s.endTime, hitClass: s.hitClass ?? null,
  }));
}

const SLICE_MODES: readonly SliceMode[] = ['transient', 'grid', 'manual'];

/** Slice config fields from params over `base`; a string when a value is out of range. */
function sliceConfigFrom(params: Result, base: BeatSliceConfig): BeatSliceConfig | string {
  const next: BeatSliceConfig = { ...base };
  if (params.mode !== undefined) {
    if (!SLICE_MODES.includes(params.mode as SliceMode)) return `mode must be one of ${SLICE_MODES.join(', ')}`;
    next.mode = params.mode as SliceMode;
  }
  if (params.sensitivity !== undefined) {
    const v = params.sensitivity;
    if (typeof v !== 'number' || v < 0 || v > 1) return 'sensitivity must be 0-1';
    next.sensitivity = v;
  }
  if (params.minSliceMs !== undefined) {
    const v = params.minSliceMs;
    if (typeof v !== 'number' || v < 1) return 'minSliceMs must be at least 1';
    next.minSliceMs = v;
  }
  if (params.gridDivision !== undefined) {
    if (![4, 8, 16, 32].includes(params.gridDivision as number)) return 'gridDivision must be 4, 8, 16 or 32';
    next.gridDivision = params.gridDivision as number;
  }
  if (params.snapToZeroCrossing !== undefined) {
    if (typeof params.snapToZeroCrossing !== 'boolean') return 'snapToZeroCrossing must be true or false';
    next.snapToZeroCrossing = params.snapToZeroCrossing;
  }
  if (params.loopBars !== undefined) {
    const v = params.loopBars;
    if (v === null) delete next.loopBars;
    else if (typeof v !== 'number' || v <= 0) return 'loopBars must be a positive number, or null for detected';
    else next.loopBars = v;
  }
  if (params.maxSlices !== undefined) {
    const v = params.maxSlices;
    if (v === null) delete next.maxSlices;
    else if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return 'maxSlices must be a positive integer, or null for automatic';
    else next.maxSlices = v;
  }
  return next;
}

/**
 * slice_instrument: the panel's Detect on a sample instrument. Writes the slice config given and the
 * detected slices as one undo step ("Edit slice markers"), like the panel. Mode 'manual' only stores
 * the config (the panel's Detect is off in manual mode).
 */
export async function sliceInstrument(params: Result): Promise<Result> {
  const inst = findInstrument(intParam(params, 'instrumentId'));
  if (typeof inst === 'string') return { error: inst };
  const config = sliceConfigFrom(params, inst.sample?.sliceConfig ?? DEFAULT_BEAT_SLICE_CONFIG);
  if (typeof config === 'string') return { error: config };

  let buffer: AudioBuffer | null;
  try {
    buffer = await decodeSliceSource(inst);
  } catch (e) {
    return { error: `No audio loaded: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!buffer || !inst.sample) return { error: 'The source instrument has no sample to slice' };

  let slices = inst.sample.slices ?? [];
  if (config.mode !== 'manual') {
    try {
      const room = sampleSlotRoom(useInstrumentStore.getState().instruments);
      slices = detectSlices(buffer, config, useTransportStore.getState().bpm, slices, room);
    } catch (e) {
      console.error('[MCP slice_instrument] Detection failed:', e);
      return { error: 'Slice detection failed' };
    }
  }
  const sample: SampleConfig = { ...inst.sample, sliceConfig: config, slices };
  if (!commitSliceEdit(inst.id, { sample })) useInstrumentStore.getState().updateInstrument(inst.id, { sample });
  return {
    ok: true,
    message: config.mode === 'manual' ? 'Slice settings stored (manual mode: no detection)' : `Detected ${slices.length} slices`,
    instrumentId: inst.id, sliceConfig: config, sampleFrames: buffer.length, sampleRate: buffer.sampleRate,
    sliceCount: slices.length, slices: sliceRows(slices),
  };
}

/** get_slices: the stored slices and slice config; `analyze` adds the break analysis (drum class, bar, step). */
export async function getSlices(params: Result): Promise<Result> {
  const inst = findInstrument(intParam(params, 'instrumentId'));
  if (typeof inst === 'string') return { error: inst };
  const slices = inst.sample?.slices ?? [];
  const out: Result = {
    instrumentId: inst.id, sliceConfig: inst.sample?.sliceConfig ?? DEFAULT_BEAT_SLICE_CONFIG,
    sliceCount: slices.length, slices: sliceRows(slices),
  };
  if (params.analyze === true && slices.length > 0) {
    const buffer = await decodeSliceSource(inst);
    if (!buffer) return { error: 'No audio loaded' };
    const analysis = analyzeBreak(buffer, slices, inst.sample?.sliceConfig?.loopBars);
    out.analysis = {
      bars: analysis.bars, bpm: analysis.bpm,
      slices: analysis.slices.map((s, index) => ({ index, hitClass: s.hitClass, bar: s.bar, step: s.step, amp: s.amp })),
    };
  }
  return out;
}

const CHOP_NUMBER_KEYS = [
  'density', 'variation', 'rolls', 'reverses', 'stutter', 'pitchDown', 'pitchDrop', 'stretch',
  'gate', 'fade', 'sweep', 'pan', 'drift', 'fillFrequency',
] as const;

/** Chop options from params over DEFAULT_CHOP_OPTIONS (character first, then single values). */
export function chopOptionsFrom(params: Result): ChopOptions | string {
  let options: ChopOptions = { ...DEFAULT_CHOP_OPTIONS };
  if (params.character !== undefined) {
    if (typeof params.character !== 'string' || !(params.character in CHOP_CHARACTERS)) return `character must be one of ${Object.keys(CHOP_CHARACTERS).join(', ')}`;
    options = withChopCharacter(options, params.character as ChopCharacter);
  }
  if (params.style !== undefined) {
    if (typeof params.style !== 'string' || !(params.style in CHOP_STYLE_STEPS)) return `style must be one of ${Object.keys(CHOP_STYLE_STEPS).join(', ')}`;
    options.style = params.style as ChopStyle;
  }
  if (params.bars !== undefined) {
    if (params.bars !== 8 && params.bars !== 16) return 'bars must be 8 or 16';
    options.bars = params.bars;
  }
  if (params.seed !== undefined) {
    if (typeof params.seed !== 'number' || !Number.isInteger(params.seed)) return 'seed must be an integer';
    options.seed = params.seed;
  }
  if (params.sliceMethod !== undefined) {
    if (params.sliceMethod !== 'instruments' && params.sliceMethod !== 'offset') return 'sliceMethod must be instruments or offset';
    options.sliceMethod = params.sliceMethod;
  }
  for (const key of CHOP_NUMBER_KEYS) {
    const v = params[key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || v < 0 || v > 1) return `${key} must be 0-1`;
    options[key] = v;
  }
  for (const key of ['halfTimeSwitch', 'splitChannels'] as const) {
    const v = params[key];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') return `${key} must be true or false`;
    options[key] = v;
  }
  return options;
}

function channelCount(): number {
  const t = useTrackerStore.getState();
  return t.patterns[t.currentPatternIndex]?.channels.length ?? 0;
}

/**
 * generate_break_pattern: the panel's Generate. New patterns at the end of the song (or the last
 * generated ones replaced when untouched), on `channel` (default: cursor channel).
 */
export async function generateBreakPattern(params: Result): Promise<Result> {
  const inst = findInstrument(intParam(params, 'instrumentId'));
  if (typeof inst === 'string') return { error: inst };
  const slices = inst.sample?.slices ?? [];
  if (slices.length === 0) return { error: 'Slice the break first' };
  const options = chopOptionsFrom(params);
  if (typeof options === 'string') return { error: options };
  const channel = intParam(params, 'channel');
  if (params.channel !== undefined) {
    const count = channelCount();
    if (channel === undefined || channel < 0 || channel >= count) return { error: `channel must be 0-${count - 1}` };
    useCursorStore.getState().moveCursorToChannel(channel);
  }
  const buffer = await decodeSliceSource(inst);
  if (!buffer) return { error: 'No audio loaded' };

  const t = useTrackerStore.getState();
  const patternsBefore = t.patterns.length;
  const orderBefore = t.patternOrder.length;
  const { value, toasts } = await collectToasts(async () => {
    try {
      return { result: await writeChopPattern(inst, buffer, slices, options) };
    } catch (e) {
      console.error('[MCP generate_break_pattern] Generate pattern failed:', e);
      return { thrown: e instanceof Error ? e.message : 'Generate pattern failed' };
    }
  });
  if ('thrown' in value) return { error: value.thrown, warnings: toasts.warning };
  if (!value.result) return { error: toasts.error.join('; ') || 'Generate refused', warnings: toasts.warning };

  const message = chopResultMessage(value.result, options.bars);
  const after = useTrackerStore.getState();
  return {
    ok: true, message: message.text, warnings: toasts.warning,
    ...value.result,
    options,
    channel: useCursorStore.getState().cursor.channelIndex,
    // Verify: read these patterns back (get_pattern) and the order list (get_pattern_order).
    patternCountBefore: patternsBefore, patternCountAfter: after.patterns.length,
    orderLengthBefore: orderBefore, orderLengthAfter: after.patternOrder.length,
    lastOrderEntries: after.patternOrder.slice(Math.max(0, after.patternOrder.length - value.result.patterns)),
  };
}

/** export_slices: the panel's Export Slices, one new instrument per slice (empty slots reused, else refused). */
export async function exportSlices(params: Result): Promise<Result> {
  const inst = findInstrument(intParam(params, 'instrumentId'));
  if (typeof inst === 'string') return { error: inst };
  const slices = inst.sample?.slices ?? [];
  if (slices.length === 0) return { error: 'No slices to export' };
  const { value: ids, toasts } = await collectToasts(() => exportSliceInstruments(inst.id, slices));
  if (ids.length === 0) return { error: toasts.error.join('; ') || 'Export failed', warnings: toasts.warning };
  return { ok: true, message: `Exported ${ids.length} slices to instruments`, instrumentIds: ids, warnings: toasts.warning };
}

/** list_chord_progressions: presets, saved progressions and the names the builder accepts. */
export function listChordProgressions(params: Result): Result {
  const style = typeof params.style === 'string' ? params.style : undefined;
  return {
    presets: PROGRESSION_PRESETS.filter((p) => !style || p.style === style)
      .map((p) => ({ id: p.id, name: p.name, style: p.style, mode: p.mode, numerals: p.numerals })),
    saved: loadUserProgressions().map((u) => ({ id: u.id, name: u.name, progression: u.progression, rhythm: u.rhythm })),
    keys: NOTE_NAMES_SHARP,
    scales: Object.keys(SCALES),
    chordTypes: CHORD_TYPES.map((c) => c.name),
    writeModes: WRITE_MODES,
  };
}

function keyRootFrom(v: unknown): number | string {
  if (v === undefined) return 0;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 11) return v;
  if (typeof v === 'string') {
    const i = NOTE_NAMES_SHARP.indexOf(v.toUpperCase());
    if (i >= 0) return i;
  }
  return `key must be 0-11 or one of ${NOTE_NAMES_SHARP.join(' ')}`;
}

function rhythmFrom(v: unknown): Rhythm | string {
  if (v === undefined) return { kind: 'sustained' };
  const r = v as Partial<Record<string, unknown>>;
  if (r.kind === 'sustained') return { kind: 'sustained' };
  if (r.kind === 'retrigger') {
    return typeof r.everyRows === 'number' && r.everyRows >= 1 ? { kind: 'retrigger', everyRows: Math.round(r.everyRows) } : 'Re-hit needs a step of at least 1 row';
  }
  if (r.kind === 'arpeggio') {
    if (r.direction !== 'up' && r.direction !== 'down') return 'arpeggio direction must be up or down';
    if (typeof r.stepRows !== 'number' || r.stepRows < 1) return 'Arpeggio needs a step of at least 1 row';
    return { kind: 'arpeggio', direction: r.direction, stepRows: Math.round(r.stepRows), presetId: typeof r.presetId === 'string' ? r.presetId : undefined };
  }
  return 'rhythm.kind must be sustained, retrigger or arpeggio';
}

/**
 * build_chord_progression: the Chord Progression dialog's Write. The progression comes from a preset
 * id, a roman-numeral string, a saved progression id, or explicit slots; it is planned for the chosen
 * write mode with the same format facts the dialog uses and written as one undo step.
 * `dryRun` returns the plan without writing.
 */
export async function buildChordProgression(params: Result): Promise<Result> {
  const tracker = useTrackerStore.getState();
  const patternIndex = intParam(params, 'patternIndex') ?? tracker.currentPatternIndex;
  if (patternIndex < 0 || patternIndex >= tracker.patterns.length) return { error: `patternIndex must be 0-${tracker.patterns.length - 1}` };
  const pattern = tracker.patterns[patternIndex];
  const cursor = useCursorStore.getState().cursor;
  const channel = intParam(params, 'channel') ?? cursor.channelIndex;
  if (channel < 0 || channel >= pattern.channels.length) return { error: `channel must be 0-${pattern.channels.length - 1}` };
  const row = intParam(params, 'row') ?? cursor.rowIndex;
  if (row < 0 || row >= pattern.length) return { error: `row must be 0-${pattern.length - 1}` };

  const instrumentId = intParam(params, 'instrumentId') ?? useInstrumentStore.getState().currentInstrumentId ?? 0;
  const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  if (!instrument) return { error: `Instrument ${instrumentId} not found` };

  const mode = (params.mode ?? 'channels') as WriteMode;
  if (!WRITE_MODES.includes(mode)) return { error: `mode must be one of ${WRITE_MODES.join(', ')}` };
  const rhythm = rhythmFrom(params.rhythm);
  if (typeof rhythm === 'string') return { error: rhythm };
  const keyRoot = keyRootFrom(params.key);
  if (typeof keyRoot === 'string') return { error: keyRoot };
  if (params.scale !== undefined && !(typeof params.scale === 'string' && params.scale in SCALES)) {
    return { error: `scale must be one of ${Object.keys(SCALES).join(', ')}` };
  }

  let progression: Progression;
  try {
    const sources = ['preset', 'numerals', 'savedId', 'slots'].filter((k) => params[k] !== undefined);
    if (sources.length !== 1) return { error: 'Give exactly one of preset, numerals, savedId or slots' };
    if (params.savedId !== undefined) {
      const saved = loadUserProgressions().find((u) => u.id === params.savedId);
      if (!saved) return { error: `Saved progression ${String(params.savedId)} not found` };
      progression = saved.progression;
    } else if (params.slots !== undefined) {
      if (!Array.isArray(params.slots) || params.slots.length === 0) return { error: 'slots must be a non-empty array' };
      const each = rowsPerChordFor(pattern.length, row, params.slots.length);
      const slots = (params.slots as Array<Partial<ProgressionSlot>>).map((s) => {
        if (typeof s.chordType !== 'string') throw new Error('Every slot needs a chordType');
        return { ...s, chordType: s.chordType, rows: typeof s.rows === 'number' && s.rows >= 1 ? Math.round(s.rows) : each };
      });
      progression = { keyRoot, scale: (params.scale as string | undefined) ?? 'major', slots };
    } else {
      const preset = params.preset !== undefined
        ? PROGRESSION_PRESETS.find((p) => p.id === params.preset)
        : { id: 'mcp', name: 'MCP', style: '', mode: 'major' as const, numerals: String(params.numerals).trim() };
      if (!preset) return { error: `Preset ${String(params.preset)} not found (list_chord_progressions)` };
      const count = preset.numerals.split(/\s+/).length;
      const rows = intParam(params, 'rowsPerChord') ?? rowsPerChordFor(pattern.length, row, count);
      if (rows < 1) return { error: 'rowsPerChord must be at least 1' };
      progression = presetToProgression(preset, keyRoot, rows);
      if (params.scale !== undefined) progression = { ...progression, scale: params.scale as string };
      else if (params.preset === undefined) progression = { ...progression, scale: 'major' };
    }
    if (typeof params.octave === 'number') progression = { ...progression, octave: params.octave };
    if (params.savedId !== undefined && params.key !== undefined) progression = { ...progression, keyRoot };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }

  let plan: ChordPlan;
  try {
    plan = planChordProgression(mode, {
      progression, rhythm, startRow: row, startChannel: channel, instrument: instrumentId,
      snapshot: patternSnapshot(pattern, chordFormatFacts(useFormatStore.getState().editorMode, instrument)),
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  if (!plan.available) return { error: plan.reason, mode };

  let chords: string[] = [];
  try { chords = progression.slots.map((s) => slotLabel(progression, s)); } catch { /* labels are informational */ }
  const summary = {
    mode, label: plan.label, chords, patternIndex, channels: plan.channels, startRow: plan.startRow,
    endRow: plan.endRow, cellsWritten: plan.writes.length, replacedCount: plan.replacedCount,
    instrument: plan.instrument, bakes: plan.bakes.length, noteColumnsNeeded: plan.noteColumnsNeeded ?? null,
    progression, rhythm,
  };
  if (params.dryRun === true) return { ok: true, dryRun: true, ...summary };

  // applyChordProgressionPlan writes into the current pattern, as the dialog does.
  if (patternIndex !== tracker.currentPatternIndex) tracker.setCurrentPattern(patternIndex);
  if (!(await applyChordProgressionPlan(plan))) {
    const status = useUIStore.getState().statusMessage;
    return { error: `Write failed; nothing changed.${status ? ` ${status}` : ''}` };
  }
  return { ok: true, ...summary };
}
