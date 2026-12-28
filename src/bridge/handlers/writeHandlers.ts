/**
 * MCP Bridge — Write Handlers
 *
 * Handles write operations: pattern editing, transport control, mixing, commands.
 */

import { useTrackerStore } from '../../stores/useTrackerStore';
import { clearConsoleEntries } from '../consoleCapture';
import { useTransportStore } from '../../stores/useTransportStore';
import { useCursorStore, songStartRow } from '../../stores/useCursorStore';
import { useEditorStore } from '../../stores/useEditorStore';
import { useUIStore } from '../../stores/useUIStore';
import { resolveViewTarget, VIEW_TARGETS } from '../../stores/uiViews';
import { useAudioStore } from '../../stores/useAudioStore';
import { useMixerStore } from '../../stores/useMixerStore';
import type { SynthType } from '@typedefs/instrument';
import { useInstrumentStore, synthRefusal, buildInstrumentConfig } from '../../stores/useInstrumentStore';
import { applySynthTypeDefaults } from '../../stores/instrument/synthTypeDefaults';
import type { InstrumentConfig } from '../../types/instrument';
import { deepMerge } from '../../lib/migration';
import { noteVoiceKindError } from '../../engine/furnace-dispatch/noteVoiceKindGuard';
import { userSampleFromWavFile } from '../../engine/furnace-dispatch/userSampleWav';
import { opnbFirstChannel, isOpnbChipType } from '../../engine/furnace-dispatch/opnbVoices';
import { DIV_INS_ADPCMA, DIV_INS_ADPCMB } from '../../lib/export/FurnaceInstrumentEncoder';
import { useProjectStore } from '../../stores/useProjectStore';
import { useSynthErrorStore } from '../../stores/useSynthErrorStore';
import { closeStartDialog, skipStartupJingle } from '../../lib/startup/startupSequence';
import { getGlobalRegistry } from '../../hooks/useGlobalKeyboardHandler';
import { getToneEngine } from '../../engine/ToneEngine';
import { suppressFormatChecks, restoreFormatChecks, getActiveFormatLimits, channelCountIsFixed } from '../../lib/formatCompatibility';
import { MAX_CHANNELS, MIN_CHANNELS } from '../../constants/trackerConstants';
import * as Tone from 'tone';
import { AudioDataBus } from '../../engine/vj/AudioDataBus';
import { getDevilboxAudioContext } from '../../utils/audio-context';
import { applyEphemeralDubSettings } from '../../lib/dub/measurementSettings';
import type { EphemeralDubSettings, EphemeralDubSettingsTarget } from '../../lib/dub/measurementSettings';
import { getAudioMonitor, disposeAudioMonitor } from '../monitoring/AudioMonitor';
import { mergePartialUpdate } from '../../lib/mergePartialUpdate';
import { isChannelShapeKind } from '../../lib/dub/channelShape';
import { testAllSynths, testToneSynths, testCustomSynths, testFurnaceSynths, testMAMESynths } from '../../utils/synthTester';
import { parseNoteName } from '../../lib/tracker/noteValue';
import { measureDjLayoutNow } from '@/lib/dj/djLayoutFit';
import { activeSongCapabilities } from '@/hooks/useSongCapabilities';
import { limitCellPatch } from '@/lib/formats/songCapabilities';
import { SONG_INFO_TEXT_FIELDS } from '@/lib/song/songInfo';

// ─── Note Parsing ──────────────────────────────────────────────────────────────

/** Cell `note` value for a note-off (`OFF`); 0 is a rest, 1..96 real notes. */
const NOTE_OFF_VALUE = 97;

function parseNoteString(noteStr: string): number | undefined {
  const t = noteStr.trim();
  const upper = t.toUpperCase();
  if (upper === 'OFF') return NOTE_OFF_VALUE;
  if (upper === '---' || upper === '') return 0;
  // One parser for every note name (C-4, C#4, and the octave below C-0, c_1 .. b_1)
  return parseNoteName(t) ?? undefined;
}

function resolveNote(note: unknown): number | undefined {
  if (typeof note === 'number') return note;
  if (typeof note === 'string') {
    // Strip surrounding quotes from double-serialized JSON strings
    let s = note;
    if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1);
    // Try parsing as integer first (e.g. "49" → 49)
    const asNum = parseInt(s, 10);
    if (!isNaN(asNum) && String(asNum) === s) return asNum;
    return parseNoteString(s);
  }
  return undefined;
}

// ─── Pattern Editing ───────────────────────────────────────────────────────────

/**
 * The one range check for every MCP pattern write. The store drops a write to
 * a channel or row that does not exist, and `setCurrentPattern` ignores an
 * index that does not exist (the write then lands in the pattern that was
 * current). A caller that got `{ ok: true }` for such a write composed into
 * nothing, so each writer asks here first and reports the song's real size.
 *
 * `patternIndex` undefined means the current pattern. `channel` undefined
 * skips the channel check (clear_pattern). Returns the error text, or null.
 */
function cellTargetError(patternIndex: unknown, channel: unknown, rows: readonly unknown[] = []): string | null {
  const st = useTrackerStore.getState();
  const index = patternIndex ?? st.currentPatternIndex;
  const patternCount = st.patterns.length;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= patternCount) {
    return `patternIndex ${String(index)} is out of range: the song has ${patternCount} patterns (0..${patternCount - 1}). Add one with add_pattern.`;
  }
  const pattern = st.patterns[index];
  const channelCount = pattern.channels.length;
  if (channel !== undefined
    && (typeof channel !== 'number' || !Number.isInteger(channel) || channel < 0 || channel >= channelCount)) {
    return `channel ${String(channel)} is out of range: the song has ${channelCount} channels (0..${channelCount - 1}). Add channels with set_channel_count.`;
  }
  for (const row of rows) {
    if (typeof row !== 'number' || !Number.isInteger(row) || row < 0 || row >= pattern.length) {
      return `row ${String(row)} is out of range: pattern ${index} has ${pattern.length} rows (0..${pattern.length - 1}). Change the length with resize_pattern.`;
    }
  }
  return null;
}

/** A row step for the bulk writers: a whole number from 1 up (0 would never advance). */
function stepError(step: unknown): string | null {
  return typeof step === 'number' && Number.isInteger(step) && step >= 1
    ? null
    : `step ${String(step)} is not valid: use a whole number from 1 up.`;
}

/**
 * A note of one voice kind on a channel of another (an FM voice on an ADPCM
 * channel of a Neo Geo song) would be silent or wrong, so it is refused with
 * text naming the channels that take the instrument. Null when the cell fits.
 */
function voiceKindError(patternIndex: number | undefined, channel: number, row: number, params: Record<string, unknown>): string | null {
  const st = useTrackerStore.getState();
  const existing = st.patterns[patternIndex ?? st.currentPatternIndex]?.channels[channel]?.rows[row];
  const note = params.note === undefined ? undefined : resolveNote(params.note);
  return noteVoiceKindError(
    channel,
    { note, instrument: params.instrument as number | undefined },
    existing,
  );
}

/**
 * What the song's format limits do to a cell write: the store's setCell runs the same
 * limitCellPatch, so the reply names the refused fields and clamped values instead of a
 * bare ok for a value that was never stored. Empty object = stored as sent.
 */
function cellLimitReport(channel: number, row: number, update: Record<string, unknown>): Record<string, unknown> {
  const st = useTrackerStore.getState();
  const existing = st.patterns[st.currentPatternIndex]?.channels[channel]?.rows[row];
  const lim = limitCellPatch(activeSongCapabilities().limits, update as Record<string, number>, existing);
  const clamped: Record<string, number> = {};
  for (const [field, value] of Object.entries(lim.patch)) {
    if (typeof update[field] === 'number' && update[field] !== value) clamped[field] = value;
  }
  const report: Record<string, unknown> = {};
  if (lim.refused.length) report.refused = lim.refused;
  if (Object.keys(clamped).length) report.clamped = clamped;
  if (lim.reason) report.warning = lim.reason;
  if (lim.refused.length && !Object.keys(lim.patch).length) report.written = false;
  return report;
}

/** Bulk writers: one entry per cell the format limits changed, plus the first warning. */
function limitedCellsReply(limited: Array<Record<string, unknown>>): Record<string, unknown> {
  if (!limited.length) return {};
  const warning = limited.find((l) => l.warning)?.warning;
  return { limited, ...(warning ? { warning } : {}) };
}

export function setCell(params: Record<string, unknown>): Record<string, unknown> {
  const channel = params.channel as number;
  const row = params.row as number;
  const patternIndex = (params.patternIndex ?? undefined) as number | undefined;

  const rangeError = cellTargetError(patternIndex, channel, [row]);
  if (rangeError) return { error: rangeError };

  const kindError = voiceKindError(patternIndex, channel, row, params);
  if (kindError) return { error: kindError };

  if (patternIndex !== undefined) {
    useTrackerStore.getState().setCurrentPattern(patternIndex);
  }

  const cellUpdate: Record<string, unknown> = {};
  if (params.note !== undefined) {
    const noteVal = resolveNote(params.note);
    if (noteVal === undefined) return { error: `Invalid note: ${params.note}` };
    cellUpdate.note = noteVal;
  }
  if (params.instrument !== undefined) cellUpdate.instrument = params.instrument;
  if (params.volume !== undefined) cellUpdate.volume = params.volume;
  if (params.effTyp !== undefined) cellUpdate.effTyp = params.effTyp;
  if (params.eff !== undefined) cellUpdate.eff = params.eff;
  if (params.effTyp2 !== undefined) cellUpdate.effTyp2 = params.effTyp2;
  if (params.eff2 !== undefined) cellUpdate.eff2 = params.eff2;
  if (params.flag1 !== undefined) cellUpdate.flag1 = params.flag1;
  if (params.flag2 !== undefined) cellUpdate.flag2 = params.flag2;
  if (params.flag3 !== undefined) cellUpdate.flag3 = params.flag3;
  if (params.flag4 !== undefined) cellUpdate.flag4 = params.flag4;
  if (params.probability !== undefined) cellUpdate.probability = params.probability;

  const report = cellLimitReport(channel, row, cellUpdate);
  useTrackerStore.getState().setCell(channel, row, cellUpdate);
  return { ok: true, ...report };
}

export function setCells(params: Record<string, unknown>): Record<string, unknown> {
  const patternIndex = (params.patternIndex ?? undefined) as number | undefined;
  const cells = params.cells as Array<Record<string, unknown>>;

  // Every cell is checked before the first is written: no half-written batch.
  for (const cell of cells) {
    const rangeError = cellTargetError(patternIndex, cell.channel, [cell.row]);
    if (rangeError) return { error: rangeError };
    const kindError = voiceKindError(patternIndex, cell.channel as number, cell.row as number, cell);
    if (kindError) return { error: kindError };
  }

  if (patternIndex !== undefined) {
    useTrackerStore.getState().setCurrentPattern(patternIndex);
  }

  let count = 0;
  const limited: Array<Record<string, unknown>> = [];
  for (const cell of cells) {
    const { ok: _ok, ...result } = setCell({ ...cell, patternIndex: undefined });
    if ('error' in result) return result;
    if (Object.keys(result).length) limited.push({ channel: cell.channel, row: cell.row, ...result });
    count++;
  }

  return { ok: true, count, ...limitedCellsReply(limited) };
}

export function clearCell(params: Record<string, unknown>): Record<string, unknown> {
  const channel = params.channel as number;
  const row = params.row as number;
  const patternIndex = (params.patternIndex ?? undefined) as number | undefined;

  const rangeError = cellTargetError(patternIndex, channel, [row]);
  if (rangeError) return { error: rangeError };

  if (patternIndex !== undefined) {
    useTrackerStore.getState().setCurrentPattern(patternIndex);
  }

  useTrackerStore.getState().clearCell(channel, row);
  return { ok: true };
}

export function clearPattern(params: Record<string, unknown>): Record<string, unknown> {
  const patternIndex = (params.patternIndex ?? undefined) as number | undefined;
  const rangeError = cellTargetError(patternIndex, undefined);
  if (rangeError) return { error: rangeError };
  if (patternIndex !== undefined) {
    useTrackerStore.getState().setCurrentPattern(patternIndex);
  }
  useTrackerStore.getState().clearPattern();
  return { ok: true };
}

export function clearChannel(params: Record<string, unknown>): Record<string, unknown> {
  const channel = params.channel as number;
  const rangeError = cellTargetError(undefined, channel);
  if (rangeError) return { error: rangeError };
  useTrackerStore.getState().clearChannel(channel);
  return { ok: true };
}

/**
 * Auto-name channels — runs the ChannelNaming classifier (instruments +
 * note statistics) and renames generically-named channels (Channel 1/2/3
 * / CHN / blank) to inferred labels (Drums / Bass / Lead / Hi-Hat / etc.).
 * Skips channels the user has renamed. Returns the number of renames
 * applied; zero means nothing needed re-labeling.
 *
 * Use when exploring an imported MOD/S3M/IT — after `play_file` or
 * `load_modland`, call `auto_name_channels` to see what each channel is
 * likely playing without hunting through the pattern editor.
 */
export function autoNameChannels(_params: Record<string, unknown>): Record<string, unknown> {
  const count = useTrackerStore.getState().autoNameChannels();
  return { ok: true, renamed: count };
}

// ─── Pattern Management ────────────────────────────────────────────────────────

export function addPattern(params: Record<string, unknown>): Record<string, unknown> {
  const length = params.length as number | undefined;
  useTrackerStore.getState().addPattern(length);
  const tracker = useTrackerStore.getState();
  return { ok: true, patternIndex: tracker.patterns.length - 1 };
}

export function duplicatePattern(params: Record<string, unknown>): Record<string, unknown> {
  const index = (params.patternIndex as number | undefined) ?? useTrackerStore.getState().currentPatternIndex;
  const patternCount = useTrackerStore.getState().patterns.length;
  if (!Number.isInteger(index) || index < 0 || index >= patternCount) {
    return { error: `Pattern ${index} does not exist: the song has ${patternCount} patterns (0-${patternCount - 1}). Nothing was duplicated.` };
  }
  useTrackerStore.getState().duplicatePattern(index);
  const tracker = useTrackerStore.getState();
  return { ok: true, newPatternIndex: tracker.patterns.length - 1 };
}

export function resizePattern(params: Record<string, unknown>): Record<string, unknown> {
  const index = (params.patternIndex as number | undefined) ?? useTrackerStore.getState().currentPatternIndex;
  const newLength = params.length as number;
  useTrackerStore.getState().resizePattern(index, newLength);
  return { ok: true };
}

/**
 * Grow the song to `count` channels. Grow only: dropping a channel deletes its
 * notes, which stays a hand action. A loaded native format caps the count; the
 * UI asks through a confirm dialog, a tool caller cannot answer one, so the cap
 * is an error here.
 */
export function setChannelCount(params: Record<string, unknown>): Record<string, unknown> {
  const count = params.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < MIN_CHANNELS || count > MAX_CHANNELS) {
    return { error: `count ${String(count)} is not valid: use a whole number from ${MIN_CHANNELS} to ${MAX_CHANNELS}.` };
  }
  const st = useTrackerStore.getState();
  const current = st.patterns[0]?.channels.length ?? 0;
  if (count < current) {
    return { error: `set_channel_count only adds channels: the song has ${current} channels and ${count} was asked. Leave unused channels empty.` };
  }
  if (count > current && channelCountIsFixed()) {
    return { error: `This song's ${current} channels are the voices of its sound chip or replayer: none can be added or removed.` };
  }
  const limits = getActiveFormatLimits();
  if (limits && count > limits.maxChannels) {
    return { error: `${limits.name} songs hold at most ${limits.maxChannels} channels; ${count} was asked.` };
  }
  return { ok: true, channelCount: st.addOverlayChannels(count) };
}

// ─── Pattern Order (Song Arrangement) ──────────────────────────────────────────

export function setPatternOrder(params: Record<string, unknown>): Record<string, unknown> {
  const order = params.order as number[];
  if (!Array.isArray(order) || order.length === 0) {
    return { error: 'set_pattern_order needs at least one pattern index: a song cannot have an empty order. The order was not changed.' };
  }
  useTrackerStore.getState().setPatternOrder(order);
  return { ok: true };
}

export function addToOrder(params: Record<string, unknown>): Record<string, unknown> {
  const patternIndex = params.patternIndex as number;
  const position = params.position as number | undefined;
  useTrackerStore.getState().addToOrder(patternIndex, position);
  return { ok: true };
}

export function removeFromOrder(params: Record<string, unknown>): Record<string, unknown> {
  const positionIndex = params.positionIndex as number;
  useTrackerStore.getState().removeFromOrder(positionIndex);
  return { ok: true };
}

// ─── Transport ─────────────────────────────────────────────────────────────────

export function setBpm(params: Record<string, unknown>): Record<string, unknown> {
  suppressFormatChecks();
  try {
    useTransportStore.getState().setBPM(params.bpm as number);
  } finally {
    restoreFormatChecks();
  }
  return { ok: true };
}

export function setSpeed(params: Record<string, unknown>): Record<string, unknown> {
  useTransportStore.getState().setSpeed(params.speed as number);
  return { ok: true };
}

export async function play(params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const mode = (params.mode as string) || 'song';
  const store = useTransportStore.getState();
  // A live song <-> pattern switch forces a warm reload so the playback effect sets or clears the loop
  // range, as the toolbar's Play Pattern does.
  if (store.isPlaying && (mode === 'pattern') !== store.isLooping) {
    const { getTrackerReplayer } = await import('../../engine/TrackerReplayer');
    getTrackerReplayer().forceReloadOnce = true;
  }

  if (mode === 'song') {
    // Song mode: disable looping so playback advances through all patterns
    store.setIsLooping(false);
  } else {
    // Pattern mode: enable looping to repeat current pattern
    store.setIsLooping(true);
  }
  // Start where the product's Play Song / Play Pattern do (keyboard/commands/transport.ts): song mode at the cursor
  // row, pattern mode at row 0. Stop keeps currentRow at the stop row, and song-mode start seeks to it.
  // Both modes keep the current order position, as Play Song does.
  if (!store.isPlaying) store.setCurrentRow(mode === 'song' ? songStartRow() : 0);

  await store.play();
  return { ok: true, mode };
}

export function stop(): Record<string, unknown> {
  useTransportStore.getState().stop();
  return { ok: true };
}

export function pause(): Record<string, unknown> {
  useTransportStore.getState().pause();
  return { ok: true };
}

export function setSwing(params: Record<string, unknown>): Record<string, unknown> {
  useTransportStore.getState().setSwing(params.swing as number);
  return { ok: true };
}

export function setGlobalPitch(params: Record<string, unknown>): Record<string, unknown> {
  useTransportStore.getState().setGlobalPitch(params.pitch as number);
  return { ok: true };
}

/** Tracker Key Lock: on, the pitch slider changes tempo only; off, pitch and tempo move together. */
export function setTrackerKeyLock(params: Record<string, unknown>): Record<string, unknown> {
  const enabled = params.enabled === true;
  useTransportStore.getState().setTrackerKeyLock(enabled);
  return { ok: true, trackerKeyLock: useTransportStore.getState().trackerKeyLock };
}

export function toggleMetronome(): Record<string, unknown> {
  useTransportStore.getState().toggleMetronome();
  const state = useTransportStore.getState();
  return { ok: true, metronomeEnabled: state.metronomeEnabled };
}

export function setLooping(params: Record<string, unknown>): Record<string, unknown> {
  const transport = useTransportStore.getState();
  if (params.loopStartRow !== undefined) {
    transport.setLoopStartRow(params.loopStartRow as number);
  }
  return { ok: true };
}

/**
 * new_song - start a blank song in a new tab, as the New Song wizard does.
 * `format` (an editable format id) opens a blank song in that format;
 * `preset` (a system preset id) applies that preset; neither gives an empty
 * song. The open song stays in its own tab, so a test never builds inside it.
 */
export async function newSong(params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const [{ startNewSong }, { listNewSongFormats }, { SYSTEM_PRESETS }] = await Promise.all([
    import('../../lib/song/startNewSong'),
    import('../../lib/formats/EditableFormatRegistry'),
    import('../../constants/systemPresets'),
  ]);
  const format = typeof params.format === 'string' ? params.format : undefined;
  const preset = typeof params.preset === 'string' ? params.preset : undefined;
  if (format && preset) return { ok: false, error: 'Pass format or preset, not both' };
  skipStartupJingle();
  if (format) {
    const formats = listNewSongFormats();
    if (!formats.some((f) => f.formatId === format)) {
      return { ok: false, error: `Unknown format "${format}"`, validFormats: formats.map((f) => f.formatId) };
    }
    await startNewSong({ kind: 'format', formatId: format });
    return { ok: true, format };
  }
  if (preset) {
    if (!SYSTEM_PRESETS.some((p) => p.id === preset)) {
      return { ok: false, error: `Unknown preset "${preset}"`, validPresets: SYSTEM_PRESETS.map((p) => p.id) };
    }
    await startNewSong({ kind: 'preset', presetId: preset, loadInstruments: params.loadInstruments === true });
    return { ok: true, preset };
  }
  await startNewSong({ kind: 'empty' });
  return { ok: true };
}

export function seekTo(params: Record<string, unknown>): Record<string, unknown> {
  if (params.position !== undefined) {
    useTrackerStore.getState().setCurrentPosition(params.position as number);
  }
  if (params.row !== undefined) {
    useTransportStore.getState().setCurrentRow(params.row as number);
  }
  return { ok: true };
}

// ─── Cursor & Selection ────────────────────────────────────────────────────────

export function moveCursor(params: Record<string, unknown>): Record<string, unknown> {
  const cursorStore = useCursorStore.getState();

  if (params.pattern !== undefined) {
    useTrackerStore.getState().setCurrentPattern(params.pattern as number);
  }
  if (params.row !== undefined) {
    cursorStore.moveCursorToRow(params.row as number);
  }
  if (params.channel !== undefined) {
    cursorStore.moveCursorToChannel(params.channel as number);
  }
  if (params.columnType !== undefined) {
    cursorStore.moveCursorToColumn(params.columnType as 'note' | 'instrument' | 'volume' | 'effTyp');
  }

  return { ok: true };
}

export function selectRange(params: Record<string, unknown>): Record<string, unknown> {
  const startChannel = params.startChannel as number;
  const startRow = params.startRow as number;
  const endChannel = params.endChannel as number;
  const endRow = params.endRow as number;
  const error = cellTargetError(undefined, startChannel, [startRow, endRow]) ?? cellTargetError(undefined, endChannel);
  if (error) return { error };

  const cursor = useCursorStore.getState();
  cursor.moveCursorToChannel(startChannel);
  cursor.moveCursorToRow(startRow);
  // Whole cells, as select_all; endSelection would pull the end back to the cursor (it is the keyboard's Shift+select).
  cursor.selectPattern();
  useCursorStore.setState((s) => ({ selection: s.selection && { ...s.selection, startChannel, startRow, endChannel, endRow } }));

  return { ok: true, startChannel, startRow, endChannel, endRow };
}

export function selectAll(): Record<string, unknown> {
  useCursorStore.getState().selectPattern();
  return { ok: true };
}

export function clearSelection(): Record<string, unknown> {
  useCursorStore.getState().clearSelection();
  return { ok: true };
}

// ─── Pattern Transforms ────────────────────────────────────────────────────────

export function transposeSelection(params: Record<string, unknown>): Record<string, unknown> {
  const semitones = params.semitones as number;
  useTrackerStore.getState().transposeSelection(semitones);
  return { ok: true };
}

export function interpolateSelection(params: Record<string, unknown>): Record<string, unknown> {
  const column = (params.column as string) ?? 'volume';
  const startValue = params.startValue as number;
  const endValue = params.endValue as number;
  const curve = (params.curve as string) ?? 'linear';
  useTrackerStore.getState().interpolateSelection(
    column as 'volume' | 'cutoff' | 'resonance' | 'envMod' | 'pan' | 'effParam' | 'effParam2',
    startValue, endValue,
    curve as 'linear' | 'log' | 'exp' | 'scurve'
  );
  return { ok: true };
}

export function humanizeSelection(params: Record<string, unknown>): Record<string, unknown> {
  const variation = (params.volumeVariation as number) ?? 10;
  useTrackerStore.getState().humanizeSelection(variation);
  return { ok: true };
}

export function scaleVolume(params: Record<string, unknown>): Record<string, unknown> {
  const scope = (params.scope as string) ?? 'block';
  const factor = params.factor as number;
  useTrackerStore.getState().scaleVolume(scope as 'block' | 'track' | 'pattern', factor);
  return { ok: true };
}

export function fadeVolume(params: Record<string, unknown>): Record<string, unknown> {
  const scope = (params.scope as string) ?? 'block';
  const startVol = params.startVolume as number;
  const endVol = params.endVolume as number;
  useTrackerStore.getState().fadeVolume(scope as 'block' | 'track' | 'pattern', startVol, endVol);
  return { ok: true };
}

// ─── Mixer ─────────────────────────────────────────────────────────────────────

export function setMasterVolume(params: Record<string, unknown>): Record<string, unknown> {
  useAudioStore.getState().setMasterVolume(params.volume as number);
  return { ok: true };
}

export function setMasterMute(params: Record<string, unknown>): Record<string, unknown> {
  useAudioStore.getState().setMasterMuted(params.muted as boolean);
  return { ok: true };
}

export function setChannelVolume(params: Record<string, unknown>): Record<string, unknown> {
  useMixerStore.getState().setChannelVolume(params.channel as number, params.volume as number);
  return { ok: true };
}

export function setChannelPan(params: Record<string, unknown>): Record<string, unknown> {
  useMixerStore.getState().setChannelPan(params.channel as number, params.pan as number);
  return { ok: true };
}

export function setChannelMute(params: Record<string, unknown>): Record<string, unknown> {
  useMixerStore.getState().setChannelMute(params.channel as number, params.muted as boolean);
  return { ok: true };
}

export function setChannelSolo(params: Record<string, unknown>): Record<string, unknown> {
  useMixerStore.getState().setChannelSolo(params.channel as number, params.soloed as boolean);
  return { ok: true };
}

// ─── Dub Bus (tracker-view) ────────────────────────────────────────────────
// Dub-bus tools for live-debugging the Tracker Dub Studio from MCP.
// The DubBus lives inside DrumPadEngine (extracted in Phase 0) and is shared
// between drumpad pads, DJ decks, and tracker channels.

export function setChannelDubSend(params: Record<string, unknown>): Record<string, unknown> {
  const ch = params.channel as number;
  const store = useMixerStore.getState();
  if (typeof params.amount === 'number') store.setChannelDubSend(ch, params.amount);
  if (params.shape !== undefined) {
    if (!isChannelShapeKind(params.shape)) return { ok: false, error: `unknown shape '${String(params.shape)}'` };
    store.setChannelDubShape(ch, params.shape, typeof params.shapeValue === 'number' ? params.shapeValue : undefined);
  } else if (typeof params.shapeValue === 'number') {
    const cur = store.channels[ch];
    if (cur) store.setChannelDubShape(ch, cur.dubShape, params.shapeValue);
  }
  const after = useMixerStore.getState().channels[ch];
  return { ok: true, dubSend: after?.dubSend, shape: after?.dubShape, shapeValue: after?.dubShapeValue };
}

/**
 * BLEED ("Ghost Bus") on or off: closed channels feed the dub bus at the
 * floor so muted channels whisper through the return. The same store flag
 * the deck's BLEED button toggles; the engine applies it.
 */
export async function setDubBleed(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { useDubStore } = await import('../../stores/useDubStore');
  useDubStore.getState().setGhostBus(params.enabled === true);
  return { ok: true, bleed: useDubStore.getState().ghostBus };
}

export async function setDubBusEnabled(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { useDrumPadStore } = await import('../../stores/useDrumPadStore');
  useDrumPadStore.getState().setDubBus({ enabled: params.enabled as boolean });
  return { ok: true };
}

/**
 * Two seconds of seeded pink noise (Paul Kellet's filter, ~-35 dBFS) in
 * channel 0. The same seed every call, so readings from every measuring tool
 * are comparable with each other and across runs.
 */
function seededPinkNoise(ctx: BaseAudioContext, channels: number): AudioBuffer {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(channels, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, seed = 12345;
  for (let i = 0; i < len; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const w = (seed / 2 ** 32) * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.011; b6 = w * 0.115926;
  }
  return buf;
}

/**
 * Measure the dub bus stage by stage: pink noise into the bus input, the
 * level at each named stage relative to the input (both channels' energy - a
 * mono analyser reads a decorrelated stereo reverb up to 3 dB low), with
 * optional temporary settings that are restored afterwards.
 *
 * Built for the 2026-09-30 calibration ("the echo/reverb is still on
 * overdrive drowning everything"): probing from evaluate_script imported
 * stale module copies once the page's resource list filled, so settings went
 * to a store the live bus no longer read and every row measured the same
 * thing. This handler lives in the app's own module graph.
 *
 * Refuses while the transport plays (the song would be in the measurement).
 */
export async function measureDubBusStages(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (useTransportStore.getState().isPlaying) return { error: 'Transport is playing - stop playback first (the song would be in the measurement).' };
  const { getDrumPadEngine } = await import('../../hooks/drumpad/useMIDIPadRouting');
  const { useDrumPadStore } = await import('../../stores/useDrumPadStore');
  const bus = getDrumPadEngine()?.getDubBus() as unknown as Record<string, unknown> | undefined;
  if (!bus) return { error: 'No dub bus (open the tracker, drum pad or DJ view once).' };
  const store = useDrumPadStore.getState();
  const saved = JSON.parse(JSON.stringify(store.dubBus));
  const override = (params.settings ?? {}) as Record<string, unknown>;
  const seconds = Math.min(10, Math.max(1, Number(params.seconds ?? 3)));
  const settleMs = Math.min(15000, Math.max(0, Number(params.settleMs ?? 2500)));
  const names = (Array.isArray(params.stages) && params.stages.length
    ? params.stages
    : ['inputClip', 'tapeSat', 'tapeSatBypass', 'postEchoSatBypass', '_forwardScrubber', 'sidechainTrim', 'glueTrim', 'lpf', 'stereoMerge', 'plateSend', 'return_']) as string[];
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const input = bus.input as GainNode;
  const ctx = input.context as AudioContext;
  const taps: Array<{ name: string; node: AudioNode; split: ChannelSplitterNode; a: AnalyserNode[] }> = [];
  let src: AudioBufferSourceNode | null = null;
  let probe: EphemeralDubSettings | null = null;
  try {
    // Engine-only, behind a claim: a probe is not a setting the performer
    // chose and must not reach localStorage. See measurementSettings.ts — the
    // store used to be written here, so a reload mid-probe stranded the
    // probe as the user's own voicing.
    probe = applyEphemeralDubSettings(
      bus as unknown as EphemeralDubSettingsTarget,
      saved,
      override,
    );
    await wait(settleMs);
    // An echo-engine swap holds the bus muted and replays settings after it.
    for (let i = 0; i < 50 && (bus._muteHoldActive || bus._pendingPostHoldSettings); i++) await wait(100);
    const buf = seededPinkNoise(ctx, 1);
    src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    for (const name of ['input', ...names]) {
      const node = bus[name] as AudioNode | undefined;
      if (!node || typeof (node as AudioNode).connect !== 'function') continue;
      const split = ctx.createChannelSplitter(2);
      node.connect(split);
      const a = [0, 1].map((ch) => { const an = ctx.createAnalyser(); an.fftSize = 4096; split.connect(an, ch); return an; });
      taps.push({ name, node, split, a });
    }
    src.connect(input);
    src.start();
    await wait(seconds * 1000);
    const f = new Float32Array(4096);
    const energy: Record<string, number> = {};
    for (let i = 0; i < 20; i++) {
      await wait(80);
      for (const t of taps) for (const an of t.a) { an.getFloatTimeDomainData(f); let e = 0; for (const x of f) e += x * x; energy[t.name] = (energy[t.name] ?? 0) + e; }
    }
    const ref = energy.input || 1e-12;
    const db: Record<string, number> = {};
    for (const t of taps) db[t.name] = Math.round(10 * Math.log10((energy[t.name] || 1e-12) / ref) * 10) / 10;
    const live = bus.settings as Record<string, unknown> | undefined;
    const inputRmsDb = Math.round(10 * Math.log10((energy.input || 1e-12) / (20 * 2 * 4096)) * 10) / 10;
    return {
      ok: true, relativeToInputDb: db, inputRmsDb, inputGain: (bus.input as GainNode).gain.value,
      applied: override, liveEchoEngine: bus._currentEchoEngine ?? live?.echoEngine, liveEchoIntensity: live?.echoIntensity,
    };
  } finally {
    try { src?.stop(); src?.disconnect(); } catch { /* ok */ }
    for (const t of taps) { try { t.node.disconnect(t.split); } catch { /* ok */ } }
    probe?.restore();
    // Let a restoring echo-engine swap finish before the next call can start
    // another: two swaps overlapping read the input gain mid-mute.
    await wait(50);
    for (let i = 0; i < 50 && (bus._muteHoldActive || bus._pendingPostHoldSettings); i++) await wait(100);
  }
}

/**
 * A/B one dub bus parameter against FIXED pink noise, with the song stopped.
 *
 * Every "this knob is dead" call on 2026-10-02 was really an instrument
 * problem. Return-RMS was sampled from a playing song whose level drifts, and
 * the two values were read seconds apart, so the drift landed entirely on the
 * difference — every parameter tested read LOWER when raised, which is what
 * made springWet look dead (1.1% "no change") and then nearly got "fixed"
 * when it was not broken. Two knobs were measured that way and both were fine.
 *
 * A fixed signal removes the drift: the same seeded pink noise feeds the bus
 * for both readings, so the only thing that differs is the parameter. Sampling
 * is interleaved ABAB rather than all-A-then-all-B, so any residual drift
 * (LFO rate, ramp settling) is shared by both arms instead of loading onto
 * one.
 *
 * Reports the return energy in dB at each value plus the delta, and the live
 * value the graph actually reached for that parameter — so a knob that moves
 * the store but not the node is distinguishable from one that does nothing at
 * all. Both channels are summed: a mono analyser reads a decorrelated stereo
 * reverb up to 3 dB low.
 *
 * Refuses while the transport plays, exactly like `measure_dub_bus_stages` —
 * a song in the measurement is the bug this exists to remove.
 */
export async function measureDubKnob(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (useTransportStore.getState().isPlaying) return { error: 'Transport is playing - stop playback first (the song would be in the measurement).' };
  const { getDrumPadEngine } = await import('../../hooks/drumpad/useMIDIPadRouting');
  const { useDrumPadStore } = await import('../../stores/useDrumPadStore');
  const bus = getDrumPadEngine()?.getDubBus() as unknown as Record<string, unknown> | undefined;
  if (!bus) return { error: 'No dub bus (open the tracker, drum pad or DJ view once).' };

  const knob = params.knob as string | undefined;
  if (!knob) return { error: 'knob required (the DubBusSettings key to A/B, e.g. echoWet)' };
  const valueA = Number(params.a);
  const valueB = Number(params.b);
  if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) return { error: 'a and b required (finite numbers)' };
  if (valueA === valueB) return { error: 'a and b are the same - nothing to compare' };
  const probeKind = params.probe === 'input' || params.probe === 'tail' ? params.probe : 'return';

  const saved = JSON.parse(JSON.stringify(useDrumPadStore.getState().dubBus)) as Record<string, unknown>;
  const settleMs = 600;
  const rounds = Math.min(8, Math.max(2, Number(params.rounds ?? 3)));
  // Tail mode: how long the noise excites the bus, and how long the decay is
  // read for once it stops. Long enough for a spring or a few echo repeats.
  const exciteMs = 400;
  const tailMs = Math.min(4000, Math.max(300, Number(params.tailMs ?? 1500)));
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  const input = bus.input as GainNode;
  const ctx = input.context as AudioContext;
  const probeNode = probeKind === 'input' ? input : bus.return_ as GainNode;
  let src: AudioBufferSourceNode | null = null;
  let gate: GainNode | null = null;
  let split: ChannelSplitterNode | null = null;
  let probe: EphemeralDubSettings | null = null;
  try {
    // Engine-only, behind a claim, exactly like measure_dub_bus_stages: the
    // probe's values never reach the store, so a reload mid-run cannot strand
    // them as the performer's voicing, and enabling the bus for the probe
    // seeds no channel send.
    probe = applyEphemeralDubSettings(bus as unknown as EphemeralDubSettingsTarget, saved, { [knob]: valueA });
    await wait(settleMs);
    for (let i = 0; i < 50 && (bus._muteHoldActive || bus._pendingPostHoldSettings); i++) await wait(100);

    // The same seeded pink noise as measure_dub_bus_stages, so a reading here
    // is comparable with one from there. The gate lets tail mode stop the
    // excitation sample-accurately.
    src = ctx.createBufferSource(); src.buffer = seededPinkNoise(ctx, 1); src.loop = true;
    gate = ctx.createGain();
    gate.gain.value = probeKind === 'tail' ? 0 : 1;
    src.connect(gate);
    gate.connect(input);
    src.start();

    split = ctx.createChannelSplitter(2);
    probeNode.connect(split);
    const analysers = [0, 1].map((ch) => {
      const an = ctx.createAnalyser(); an.fftSize = 4096; split!.connect(an, ch); return an;
    });
    const energy = (): number => {
      const f = new Float32Array(4096);
      let e = 0;
      for (const an of analysers) { an.getFloatTimeDomainData(f); for (const x of f) e += x * x; }
      return e;
    };

    // Steady state: the return's energy while the noise runs.
    const steadyArm = async (): Promise<number> => {
      let e = 0;
      for (let i = 0; i < 12; i++) { e += energy(); await wait(40); }
      return e;
    };
    // Tail: excite, gate the input off at a known instant, then read only
    // what the bus keeps sounding afterwards. Return-RMS under steady noise
    // is dominated by the direct path and cannot see a reverb or delay tail
    // (springWet/echoWet read +0.3/+0.1 dB while audibly working, 2026-10-02).
    const tailArm = async (): Promise<number> => {
      const g = gate!.gain;
      const t0 = ctx.currentTime;
      g.cancelScheduledValues(t0);
      g.setValueAtTime(1, t0);
      g.setValueAtTime(0, t0 + exciteMs / 1000);
      await wait(exciteMs + 100);
      let e = 0;
      const reads = Math.floor(tailMs / 40);
      for (let i = 0; i < reads; i++) { e += energy(); await wait(40); }
      return e;
    };

    const arm = async (value: number): Promise<number> => {
      probe!.write({ [knob]: value });
      await wait(settleMs);
      return probeKind === 'tail' ? tailArm() : steadyArm();
    };
    // Interleaved a, b, b, a: the doubled arms cancel any ramp still settling
    // from the previous setting and share drift between both.
    const aSamples: number[] = [];
    const bSamples: number[] = [];
    for (let r = 0; r < rounds; r++) {
      aSamples.push(await arm(valueA));
      bSamples.push(await arm(valueB));
      bSamples.push(await arm(valueB));
      aSamples.push(await arm(valueA));
    }
    const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / Math.max(1, xs.length);
    const meanA = mean(aSamples);
    const meanB = mean(bSamples);
    const db = (e: number) => (e > 0 ? 10 * Math.log10(e) : -Infinity);
    const deltaDb = Math.round((db(meanB) - db(meanA)) * 10) / 10;

    // What the graph actually reached, paired against what was asked for -
    // this is the line that separates "moves the store only" from "dead".
    const live = (bus as unknown as { getLiveState?: () => Record<string, unknown> }).getLiveState?.() ?? null;

    return {
      ok: true,
      knob, a: valueA, b: valueB,
      probe: probeKind,
      ...(probeKind === 'tail' ? { exciteMs, tailMs } : {}),
      energyA: +meanA.toFixed(3), energyB: +meanB.toFixed(3),
      dbA: Math.round(db(meanA) * 10) / 10, dbB: Math.round(db(meanB) * 10) / 10,
      deltaDb,
      // Under ~0.5 dB is inside the noise floor of the rig itself; treat it as
      // "no measurable effect", NOT as proof the control is dead.
      measurable: Math.abs(deltaDb) >= 0.5,
      liveState: live,
      note: probeKind === 'tail'
        ? 'Return energy AFTER the noise stops: the tail a reverb or delay leaves. Use this for springWet, echoWet and other tail controls.'
        : 'A fixed pink-noise signal, song stopped. |deltaDb| < 0.5 means the rig cannot see a difference; for reverb and delay controls use probe: tail before concluding the control is dead.',
    };
  } finally {
    try { src?.stop(); src?.disconnect(); gate?.disconnect(); } catch { /* ok */ }
    try { if (split) probeNode.disconnect(split); } catch { /* ok */ }
    probe?.restore();
    await wait(50);
    for (let i = 0; i < 50 && (bus._muteHoldActive || bus._pendingPostHoldSettings); i++) await wait(100);
  }
}

/**
 * Measure one master effect's level: stereo pink noise (the same on both
 * channels, as a mix's centre) straight into the master effects input, with
 * the chain temporarily set to just this effect. Reports the effect's own
 * output (before its post-effect compensation gain) and the chain's output
 * (after it), in dB relative to the input, energy of both channels.
 *
 * get_audio_level reads a mono downmix after the master volume; a reverb's
 * decorrelated stereo read up to 3 dB low there, and its level included the
 * compensation gain being calibrated. Refuses while playing. The user's
 * master chain is put back afterwards.
 */
export async function measureMasterEffect(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  // song: measure on the playing song (the mix at the master effects input)
  // instead of pink noise - what the ear hears, dynamics and stereo included.
  const song = params.source === 'song';
  const playing = useTransportStore.getState().isPlaying;
  if (song && !playing) return { error: 'source "song" needs a song playing.' };
  if (!song && playing) return { error: 'Transport is playing - stop playback first (the song would be in the measurement).' };
  const chain = Array.isArray(params.effects) ? (params.effects as Record<string, unknown>[]) : null;
  const type = (params.type as string) ?? (chain ? 'chain' : '');
  if (!type) return { error: 'type or effects is required' };
  const seconds = Math.min(10, Math.max(1, Number(params.seconds ?? 3)));
  const settleMs = Math.min(15000, Math.max(0, Number(params.settleMs ?? 3000)));
  const engine = getToneEngine() as unknown as Record<string, unknown>;
  const input = (engine.masterEffectsInput as { input?: AudioNode } & Tone.Gain);
  const output = engine.blepInput as Tone.Gain;
  const store = useAudioStore.getState();
  const saved = JSON.parse(JSON.stringify(store.masterEffects));
  const savedPresetDb = store.presetGainCompensationDb;
  // With the Master FX switch off the engine builds an empty chain and every
  // effect reads as "not built". Set without the setter, which would save it.
  const savedBypass = store.masterEffectsBypassed;
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const ctx = Tone.getContext().rawContext as AudioContext;
  const taps: Array<{ name: string; node: AudioNode; split: ChannelSplitterNode; a: AnalyserNode[] }> = [];
  let src: AudioBufferSourceNode | null = null;
  const id = `measure-fx-${Date.now()}`;
  try {
    const { getDefaultEffectParameters } = await import('../../engine/InstrumentFactory');
    const parameters = (params.parameters as Record<string, unknown>) ?? getDefaultEffectParameters(type) ?? {};
    const before = engine.masterEffectsRebuildVersion as number;
    // A whole chain (a preset) with its make-up gain, or one effect with none.
    // Noise enters the master input, past the per-channel slots: an effect aimed
    // at channels (channelRole / selectedChannels) is measured on the whole
    // noise, as if every channel were one it targets. With the song it runs in
    // its slot, outside the master chain.
    const { targetsChannels } = await import('../../engine/tone/sidechainKey');
    const wholeMix = ({ channelRole: _r, selectedChannels: _s, ...fx }: Record<string, unknown>) => fx;
    const configs = chain
      ? chain.map((fx, i) => ({ ...(song ? fx : wholeMix(fx)), id: `${id}-${i}`, type: String(fx.type), enabled: fx.enabled !== false, category: (fx.category as string) ?? 'tonejs', parameters: (fx.parameters as Record<string, unknown>) ?? {} }))
      : [{
        id, category: (params.category as string) ?? 'tonejs', type, enabled: true,
        wet: Number(params.wet ?? 100), parameters,
        ...(params.neuralModelIndex !== undefined ? { neuralModelIndex: params.neuralModelIndex } : {}),
      }];
    if (savedBypass) useAudioStore.setState({ masterEffectsBypassed: false });
    store.setMasterEffects(configs as never, chain ? Number(params.gainCompensationDb ?? 0) : 0);
    for (let i = 0; i < 100 && (engine.masterEffectsRebuildVersion as number) === before; i++) await wait(50);
    await wait(settleMs);
    const built = engine.masterEffectConfigs as Map<string, { node: Tone.ToneAudioNode }>;
    const missing = configs.filter((c) => !built.get(c.id) && !targetsChannels(c as { channelRole?: string; selectedChannels?: number[] })).map((c) => c.type);
    if (missing.length) return { error: `not built: ${missing.join(', ')} (unknown type, or it failed to load)` };
    const entry = built.get(configs[configs.length - 1].id)!;
    const buf = seededPinkNoise(ctx, 2);
    const d = buf.getChannelData(0);
    const len = d.length;
    // At a mix's level (default -18 dBFS RMS): drive, saturation and feedback
    // limiting are level-dependent, and at the -35 dBFS this noise came out at
    // the Neural amps read 10-18 dB quiet and a runaway delay +32 dB.
    const targetRms = 10 ** (Number(params.levelDb ?? -18) / 20);
    let sq = 0; for (const v of d) sq += v * v;
    const k = targetRms / Math.sqrt(sq / len);
    for (let i = 0; i < len; i++) d[i] *= k;
    buf.copyToChannel(d, 1);
    src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const nativeOut = (n: Tone.ToneAudioNode | Tone.Gain): AudioNode => {
      const o = (n as unknown as { output?: unknown }).output;
      const inner = o && typeof (o as { input?: unknown }).input === 'object' ? (o as { input: AudioNode }).input : o;
      return (inner ?? n) as AudioNode;
    };
    const nativeIn = (g: Tone.Gain): AudioNode => (g as unknown as { input: AudioNode }).input;
    for (const [name, node] of [['input', nativeIn(input)], ['effect', nativeOut(entry.node)], ['chain', nativeIn(output)]] as const) {
      const split = ctx.createChannelSplitter(2);
      node.connect(split);
      const a = [0, 1].map((ch) => { const an = ctx.createAnalyser(); an.fftSize = 4096; split.connect(an, ch); return an; });
      taps.push({ name, node, split, a });
    }
    const startTime = ctx.currentTime;
    if (!song) {
      src.connect(nativeIn(input));
      src.start();
      await wait(seconds * 1000);
    }
    const f = new Float32Array(4096);
    // Octave-band power (left channel), input vs effect: a level can be right
    // while the tone is wrong ("sounds like it's stuck in a jar").
    const BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    const specIn = new Float32Array(2048), specFx = new Float32Array(2048);
    const specCh = new Float32Array(2048);
    const bandIn = new Array(BANDS.length).fill(0), bandFx = new Array(BANDS.length).fill(0), bandCh = new Array(BANDS.length).fill(0);
    const addBands = (spec: Float32Array, acc: number[]) => {
      const binHz = ctx.sampleRate / 4096;
      BANDS.forEach((c, b) => {
        const lo = Math.floor(c / Math.SQRT2 / binHz), hi = Math.min(spec.length - 1, Math.ceil(c * Math.SQRT2 / binHz));
        for (let k = lo; k <= hi; k++) acc[b] += 10 ** (spec[k] / 10);
      });
    };
    const fIn = new Float32Array(4096), fFx = new Float32Array(4096);
    let xy = 0, xx = 0, yy = 0;
    const energy: Record<string, number> = {};
    const peak: Record<string, number> = {};
    // Noise is steady: 20 reads. A song is not: read back-to-back windows
    // (4096 samples = 85 ms) for `seconds`, input and output together.
    const reads = song ? Math.round((seconds * 1000) / 85) : 20;
    for (let i = 0; i < reads; i++) {
      await wait(song ? 85 : 80);
      for (const t of taps) for (const an of t.a) { an.getFloatTimeDomainData(f); let e = 0; let pk = peak[t.name] ?? 0; for (const x of f) { e += x * x; const ax = Math.abs(x); if (ax > pk) pk = ax; } energy[t.name] = (energy[t.name] ?? 0) + e; peak[t.name] = pk; }
      // Polarity: lag-0 correlation of the input and the effect output, left
      // channel, read in the same render quantum. Near -1 = inverted: blending
      // it with the dry signal cancels.
      const inTap = taps.find((t) => t.name === 'input'), fxTap = taps.find((t) => t.name === 'effect');
      if (inTap && fxTap) {
        inTap.a[0].getFloatFrequencyData(specIn); fxTap.a[0].getFloatFrequencyData(specFx);
        addBands(specIn, bandIn); addBands(specFx, bandFx);
        const chTap = taps.find((t) => t.name === 'chain');
        if (chTap) { chTap.a[0].getFloatFrequencyData(specCh); addBands(specCh, bandCh); }
        inTap.a[0].getFloatTimeDomainData(fIn); fxTap.a[0].getFloatTimeDomainData(fFx);
        for (let k = 0; k < fIn.length; k++) { xy += fIn[k] * fFx[k]; xx += fIn[k] * fIn[k]; yy += fFx[k] * fFx[k]; }
      }
    }
    const correlation = Math.round((xy / Math.sqrt(xx * yy || 1e-24)) * 100) / 100;
    const ref = energy.input || 1e-12;
    const db = (k: string) => Math.round(10 * Math.log10((energy[k] || 1e-12) / ref) * 10) / 10;
    if (ctx.currentTime === startTime) return { error: 'The audio clock is not running - click the DEViLBOX tab once to start audio.' };
    return { ok: true, type, wet: Number(params.wet ?? 100), correlation,
      bandsDb: Object.fromEntries(BANDS.map((c, b) => [c, Math.round(10 * Math.log10((bandFx[b] || 1e-20) / (bandIn[b] || 1e-20)) * 10) / 10])),
      // The same octave bands for the whole chain output (after the make-up gain), vs the input.
      chainBandsDb: Object.fromEntries(BANDS.map((c, b) => [c, Math.round(10 * Math.log10((bandCh[b] || 1e-20) / (bandIn[b] || 1e-20)) * 10) / 10])),
      // Crest = peak over the run / RMS over the run, per tap (both channels): the punch of a song.
      crestDb: Object.fromEntries(Object.keys(energy).map((k) => [k, Math.round(20 * Math.log10((peak[k] || 1e-9) / Math.sqrt((energy[k] || 1e-12) / (reads * 2 * 4096))) * 10) / 10])),
      rmsDb: Object.fromEntries(Object.keys(energy).map((k) => [k, Math.round(10 * Math.log10((energy[k] || 1e-12) / (reads * 2 * 4096)) * 10) / 10])),
      effectDb: db('effect'), chainDb: db('chain'), compensationDb: Math.round((db('chain') - db('effect')) * 10) / 10 };
  } finally {
    try { src?.stop(); src?.disconnect(); } catch { /* ok */ }
    for (const t of taps) { try { t.node.disconnect(t.split); } catch { /* ok */ } }
    useAudioStore.getState().setMasterEffects(saved, savedPresetDb);
    if (savedBypass) useAudioStore.setState({ masterEffectsBypassed: true });
  }
}

/**
 * The per-channel effect slots: effects aimed at channels (a master effect's
 * selectedChannels / channelRole, or a mixer insert) leave the master chain
 * and run in an isolation slot of the playing engine. Reports the engine, the
 * slots and which master effects target channels; `rebuild: true` rebuilds
 * the slots first and waits for it. Read from the app's own modules - an
 * evaluate_script import can load a second copy with its own empty state.
 */
export async function getChannelEffectSlots(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const routed = await import('../../engine/tone/ChannelRoutedEffects');
  const { scheduleWasmEffectRebuild } = await import('../../stores/useMixerStore');
  const { targetsChannels, channelRoleTargets } = await import('../../engine/tone/sidechainKey');
  const { getTrackerReplayer } = await import('../../engine/TrackerReplayer');
  if (params.rebuild === true) {
    scheduleWasmEffectRebuild();
    await new Promise((r) => setTimeout(r, Number(params.waitMs ?? 3000)));
  }
  const engine = await routed.getActiveIsolationEngine();
  const mgr = routed.getChannelRoutedEffectsManager(getToneEngine().masterEffectsInput) as unknown as {
    slots: Array<{ channels: number[]; effectConfigs: { type: string }[]; effectNodes: unknown[] } | null>;
  };
  const targeted = [];
  for (const fx of useAudioStore.getState().masterEffects) {
    if (fx.enabled && targetsChannels(fx)) targeted.push({ type: fx.type, channels: await channelRoleTargets(fx) });
  }
  return {
    ok: true,
    engine: engine ? engine.constructor.name : null,
    engineAvailable: engine?.isAvailable() ?? false,
    slotsSupported: engine?.supportsIsolationSlots?.() ?? null,
    hasReplacedInstruments: getTrackerReplayer().hasReplacedInstruments,
    targetedMasterEffects: targeted,
    slots: mgr.slots.map((sl) => sl && { channels: sl.channels, effects: sl.effectConfigs.map((c) => c.type), built: sl.effectNodes.length }),
  };
}

/**
 * The dub echo's impulse response: a 5 ms noise burst into the bus input,
 * each named stage recorded for `seconds`, and its envelope (10 ms frames)
 * read for repeats - the peaks, their times and levels - and `clarity`, the
 * share of the energy within 20 ms of a peak: near 1 is distinct echoes
 * ("SKANK skank skank"), low is a wash. Uses the bus as it is set now,
 * unless `settings` overrides (restored afterwards). Refuses while playing.
 */
export async function measureDubEchoResponse(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  // A move may be measured while the song plays (the performer fires them on
  // a playing song, and moves are sized to its level); the test burst may not.
  if (useTransportStore.getState().isPlaying && !params.move) return { error: 'Transport is playing - stop playback first.' };
  const { getDrumPadEngine } = await import('../../hooks/drumpad/useMIDIPadRouting');
  const { useDrumPadStore } = await import('../../stores/useDrumPadStore');
  const { captureLiveAudio } = await import('../../lib/audio/LiveCapture');
  const bus = getDrumPadEngine()?.getDubBus() as unknown as Record<string, unknown> | undefined;
  if (!bus) return { error: 'No dub bus (open the tracker, drum pad or DJ view once).' };
  const store = useDrumPadStore.getState();
  const saved = JSON.parse(JSON.stringify(store.dubBus));
  const override = params.settings as Record<string, unknown> | undefined;
  const seconds = Math.min(8, Math.max(1, Number(params.seconds ?? 4)));
  const names = (Array.isArray(params.stages) && params.stages.length ? params.stages : ['postEchoSatBypass', 'return_']) as string[];
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const input = bus.input as GainNode;
  const ctx = input.context as AudioContext;
  const out: Record<string, unknown> = {};
  try {
    if (override) {
      store.setDubBus({ ...override, enabled: true });
      await wait(2500);
      for (let i = 0; i < 50 && (bus._muteHoldActive || bus._pendingPostHoldSettings); i++) await wait(100);
    } else if (!saved.enabled) {
      store.setDubBus({ enabled: true });
      await wait(1500);
    }
    for (const name of names) {
      // 'engineOut': the tracker engine's output (blepInput) - moves that act on
      // the dry mix (mutes, drops, filters) show there, not on the return.
      const node = (name === 'engineOut'
        ? (getToneEngine() as unknown as { blepInput: { input: AudioNode } }).blepInput.input
        : bus[name]) as AudioNode | undefined;
      if (!node || typeof node.connect !== 'function') { out[name] = { error: 'no such stage' }; continue; }
      await wait(Number(params.gapMs ?? 3000)); // let the previous tail die
      const burst = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.005), ctx.sampleRate);
      const d = burst.getChannelData(0);
      let seed = 1; for (let i = 0; i < d.length; i++) { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; d[i] = ((seed / 2 ** 32) * 2 - 1) * 0.5; }
      // `move`: fire that dub move (as the performer does) instead of the burst.
      const moveId = params.move as string | undefined;
      const { fire } = await import('../../engine/dub/DubRouter');
      // A held move (siren, ...) is released at the end of the recording - it
      // was left running once, and the owner heard "siren never stops".
      let held: { dispose(): void } | null = null;
      const recorded = await captureLiveAudio(node, () => {
        if (moveId === 'none') return; // a baseline recording: nothing fired
        if (moveId) { held = fire(moveId, params.channel as number | undefined, (params.moveParams as Record<string, number> | undefined) ?? {}, 'live'); return; }
        const src = ctx.createBufferSource(); src.buffer = burst; src.connect(input); src.start();
      }, () => { /* released below, after the whole recording */ }, seconds);
      try { (held as { dispose(): void } | null)?.dispose(); } catch { /* already gone */ }
      const x = recorded.getChannelData(0);
      const frame = Math.round(ctx.sampleRate * 0.01);
      const env: number[] = [];
      for (let i = 0; i + frame <= x.length; i += frame) { let e = 0; for (let k = i; k < i + frame; k++) e += x[k] * x[k]; env.push(e); }
      const max = Math.max(...env, 1e-20);
      const peaks: { ms: number; db: number }[] = [];
      for (let i = 1; i < env.length - 1; i++) {
        if (env[i] > env[i - 1] && env[i] >= env[i + 1] && env[i] > max * 1e-4 && !peaks.some((p) => Math.abs(p.ms - i * 10) < 40)) {
          peaks.push({ ms: i * 10, db: Math.round(10 * Math.log10(env[i] / max) * 10) / 10 });
        }
      }
      const total = env.reduce((a, v) => a + v, 0) || 1e-20;
      let near = 0;
      env.forEach((v, i) => { if (peaks.some((p) => Math.abs(p.ms - i * 10) <= 20)) near += v; });
      // onRepeats: of the energy after the burst, the share that lands within
      // 25 ms of a multiple of the echo time - the repeats themselves - rather
      // than smeared between them by reverbs. Near 1 = SKANK skank skank.
      const echoMs = Number(params.echoMs ?? (bus.settings as Record<string, unknown> | undefined)?.echoRateMs ?? 300);
      let after = 0, onRep = 0;
      env.forEach((v, i) => {
        const ms = i * 10;
        if (ms < 30) return;
        after += v;
        const k = Math.round(ms / echoMs);
        if (k >= 1 && Math.abs(ms - k * echoMs) <= 25) onRep += v;
      });
      let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
      let sumSq = 0; for (const v of x) sumSq += v * v;
      out[name] = {
        recordedMs: Math.round((x.length / ctx.sampleRate) * 1000), echoMs,
        rmsDb: Math.round(10 * Math.log10(sumSq / Math.max(1, x.length) || 1e-20) * 10) / 10,
        peakDbfs: Math.round(20 * Math.log10(pk || 1e-9) * 10) / 10,
        onRepeats: Math.round((onRep / (after || 1e-20)) * 100) / 100,
        clarity: Math.round((near / total) * 100) / 100, peaks: peaks.filter((p) => p.db > -40).slice(0, 16),
      };
    }
    const { getProgrammeLevel, generatedPeak } = await import('../../engine/dub/programmeReference');
    const programme = getProgrammeLevel();
    return {
      ok: true, echoEngine: (bus.settings as Record<string, unknown> | undefined)?.echoEngine, stages: out,
      programme, generatedPeak: params.move ? generatedPeak(params.move as string) : undefined,
    };
  } finally {
    useDrumPadStore.getState().setDubBus(saved);
  }
}

/** The recent dub move fires and what each did to the bus input, return and master (moveAudibilityLog). */
export async function getDubMoveAudit(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { getMoveAudit } = await import('../../engine/dub/moveAudibilityLog');
  const all = getMoveAudit();
  const n = Math.max(1, Math.min(100, Number(params.last ?? 30)));
  const recent = all.slice(-n);
  const silent = recent.filter((r) => r.verdict === 'SILENT').map((r) => r.moveId);
  return { ok: true, count: recent.length, silent, results: recent };
}

/**
 * Bus audition (X6) — hold the colour stages down to hear the send itself.
 *
 * `{ on: true }` ducks plate, ring modulator, lo-fi, the sweep and the
 * external feedback; `{ on: false }` hands them back at the values they had,
 * including any changed while it was held. Never touches `characterPreset`,
 * so a voicing survives being auditioned.
 */
/**
 * Remove every recorded DUB automation lane from the project, leaving the music
 * alone.
 *
 * Recorded dub moves live in the same automation store as musical automation,
 * distinguished only by a `dub.` parameter prefix. A song carrying them replays
 * the whole performance on every pass — reported 2026-09-21 as the song
 * starting muted with effects firing and slams throwing, which read as the
 * performer misbehaving. It was not: the stack showed every one of those fires
 * arriving via `AutomationPlayer`, not AutoDub.
 *
 * Returns what it removed, by parameter, so the caller can see whether the
 * lanes it expected were actually there.
 */
export async function clearDubAutomation(): Promise<Record<string, unknown>> {
  const { useAutomationStore } = await import('../../stores/useAutomationStore');
  const store = useAutomationStore.getState();
  const curves = store.curves ?? [];
  const dubCurves = curves.filter((c) => typeof c.parameter === 'string' && c.parameter.startsWith('dub.'));

  const byParameter: Record<string, number> = {};
  for (const c of dubCurves) {
    byParameter[c.parameter] = (byParameter[c.parameter] ?? 0) + 1;
  }
  for (const c of dubCurves) {
    try { store.removeCurve(c.id); } catch { /* already gone */ }
  }

  const remaining = useAutomationStore.getState().curves ?? [];
  return {
    ok: true,
    removed: dubCurves.length,
    byParameter,
    // Musical automation is untouched — reported so the caller can confirm it.
    musicalCurvesKept: remaining.length,
    stillDub: remaining.filter((c) => typeof c.parameter === 'string' && c.parameter.startsWith('dub.')).length,
  };
}

export async function setDubBusAudition(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { getActiveDubBus } = await import('../../engine/dub/DubBus');
  const bus = getActiveDubBus();
  if (!bus) return { error: 'No dub bus — enable it first with set_dub_bus_enabled' };
  const on = params.on !== false;
  if (on) bus.beginAudition();
  else bus.endAudition();

  // Say when nothing happened, and why. `beginAudition` returns early on a
  // disabled bus, and reporting a bare ok for that is the same class of lie
  // X8 was about — a tool describing something it did not do.
  if (on && !bus.auditioning) {
    return {
      ok: false,
      auditioning: false,
      error: 'The dub bus is disabled, so there is no colour to duck. Enable it with set_dub_bus_enabled first.',
    };
  }
  return { ok: true, auditioning: bus.auditioning };
}

export async function setDubBusSettings(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { useDrumPadStore } = await import('../../stores/useDrumPadStore');
  const { checkDubBusPatch } = await import('../../types/dub');
  // Checked before the store sees it: the store persists every write, and a
  // missing or misnamed `settings` used to crash here ("Cannot read
  // properties of undefined") while a misspelt key was saved as-is.
  const checked = checkDubBusPatch(params.settings);
  if (!checked.ok) return { error: checked.errors.join('; ') };
  useDrumPadStore.getState().setDubBus(checked.patch);
  return { ok: true, applied: Object.keys(checked.patch) };
}

/**
 * Drive Auto Dub — enable/disable the autonomous performer and pick a persona
 * + intensity. Used by ui-smoke flow 11 to regression-lock the feature shipped
 * in commit 209640420 (2026-04-21). See AutoDubPanel.tsx for the UI path.
 *
 * Does NOT auto-apply the persona's bus character preset — that's the explicit
 * ♫ button's job. Callers who want the full persona voicing should also call
 * `set_dub_bus_settings` with `characterPreset: '<persona>'`.
 */
export async function setAutoDubConfig(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { useDubStore } = await import('../../stores/useDubStore');
  const s = useDubStore.getState();
  if (typeof params.enabled === 'boolean') (await import('../../lib/dub/dubPower')).setAutoDubPower(params.enabled);
  if (typeof params.persona === 'string') s.setAutoDubPersona(params.persona as Parameters<typeof s.setAutoDubPersona>[0]);
  if (typeof params.intensity === 'number') s.setAutoDubIntensity(params.intensity);

  // Start or stop the performer, not just the flag it reads.
  //
  // `startAutoDub()` is otherwise called from exactly one place — the Auto Dub
  // settings popover — so setting the store flag from anywhere else left
  // `enabled: true, isRunning: false`: enabled, and not performing. This tool
  // reported `ok` for that, which is a tool describing something it did not do.
  // Measured 2026-09-19 while trying to reproduce "mostly idle" without the UI.
  const { startAutoDub, stopAutoDub, isAutoDubRunning } = await import('../../engine/dub/AutoDub');
  if (typeof params.enabled === 'boolean') {
    if (params.enabled) startAutoDub();
    else stopAutoDub();
  } else if (isAutoDubRunning?.()) {
    // A persona or intensity change while running: restart so the new
    // behaviour is the one being performed, rather than taking effect at some
    // undefined later point.
    stopAutoDub();
    startAutoDub();
  }

  return {
    ok: true,
    enabled: useDubStore.getState().autoDubEnabled,
    running: isAutoDubRunning?.() ?? null,
  };
}

/**
 * Drive a parameter through the same routing pipeline that the automation
 * system + MIDI CC handlers use. Intended for ui-smoke / integration tests
 * that need to verify a param (e.g. `dub.echoWet`, `tb303.filter.cutoff`)
 * actually reaches its destination without needing to construct a full
 * automation curve or synthesize MIDI messages.
 *
 * @param param - Parameter name (see PARAMETER_ROUTES + DUB_BUS_PARAMS).
 * @param value - Normalized 0..1 value.
 */
export async function routeParameter(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const param = String(params.param ?? '');
  const value = Number(params.value ?? 0);
  if (!param) return { error: 'param is required' };
  if (!Number.isFinite(value)) return { error: 'value must be a finite number' };
  const { routeParameterToEngine } = await import('../../midi/performance/parameterRouter');
  routeParameterToEngine(param, Math.max(0, Math.min(1, value)));
  return { ok: true, param, value };
}

// Held dub-move disposers, keyed by monotonic handle string. Returned to MCP
// callers so hold-kind moves can be released via releaseDubMove without
// DOM pointerup events. Trigger-kind moves return heldHandle: null.
const _dubHeld = new Map<string, { dispose(): void }>();
let _dubHeldCounter = 0;

export async function fireDubMove(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { fire } = await import('../../engine/dub/DubRouter');
  const moveId = params.moveId as string;
  const channelId = params.channelId as number | undefined;
  const source = (params.source as 'live' | 'lane' | undefined) ?? 'live';
  const moveParams = (params.params as Record<string, number> | undefined) ?? {};
  // Throw Quantize can hold the move back to the next grid line; the answer waits for it.
  let disposer = null as ReturnType<typeof fire>;
  const refused = await new Promise<string | null>((resolve) => {
    disposer = fire(moveId, channelId, moveParams, source, { onOutcome: resolve });
  });
  if (refused !== null) return { ok: false, fired: false, reason: refused, heldHandle: null };
  if (!disposer) return { ok: true, fired: true, heldHandle: null };
  _dubHeldCounter += 1;
  const handle = `dh${_dubHeldCounter}`;
  _dubHeld.set(handle, disposer);
  return { ok: true, fired: true, heldHandle: handle };
}

export function releaseDubMove(params: Record<string, unknown>): Record<string, unknown> {
  const handle = params.heldHandle as string | undefined;
  if (!handle) return { ok: false, error: 'heldHandle required' };
  const entry = _dubHeld.get(handle);
  if (!entry) return { ok: false, error: 'unknown handle' };
  _dubHeld.delete(handle);
  try { entry.dispose(); } catch { /* ok */ }
  return { ok: true, released: true };
}

export function muteAllChannels(): Record<string, unknown> {
  const mixer = useMixerStore.getState();
  for (let i = 0; i < mixer.channels.length; i++) {
    mixer.setChannelMute(i, true);
  }
  return { ok: true };
}

export function unmuteAllChannels(): Record<string, unknown> {
  const mixer = useMixerStore.getState();
  for (let i = 0; i < mixer.channels.length; i++) {
    mixer.setChannelMute(i, false);
    mixer.setChannelSolo(i, false);
  }
  return { ok: true };
}

export function soloChannel(params: Record<string, unknown>): Record<string, unknown> {
  const ch = params.channel as number;
  const mixer = useMixerStore.getState();
  // Unsolo all, then solo target
  for (let i = 0; i < mixer.channels.length; i++) {
    mixer.setChannelSolo(i, i === ch);
  }
  return { ok: true };
}

// ─── Editor Settings ───────────────────────────────────────────────────────────

export function setOctave(params: Record<string, unknown>): Record<string, unknown> {
  useEditorStore.getState().setCurrentOctave(params.octave as number);
  return { ok: true };
}

export function setEditStep(params: Record<string, unknown>): Record<string, unknown> {
  useEditorStore.getState().setEditStep(params.step as number);
  return { ok: true };
}

export function toggleRecordMode(): Record<string, unknown> {
  useEditorStore.getState().toggleRecordMode();
  const state = useEditorStore.getState();
  return { ok: true, recordMode: state.recordMode };
}

export function setFollowPlayback(params: Record<string, unknown>): Record<string, unknown> {
  useEditorStore.getState().setFollowPlayback(params.follow as boolean);
  return { ok: true };
}

// ─── UI Control ────────────────────────────────────────────────────────────────

export function setActiveView(params: Record<string, unknown>): Record<string, unknown> {
  const target = resolveViewTarget(params.view);
  if (!target) return { error: `Unknown view "${String(params.view)}". Views: ${VIEW_TARGETS.join(', ')}` };
  const ui = useUIStore.getState();
  ui.setActiveView(target.activeView);
  if (target.trackerViewMode) ui.setTrackerViewMode(target.trackerViewMode);
  return { ok: true, activeView: target.activeView, trackerViewMode: target.trackerViewMode ?? null };
}

/** Render the DJ view root at an exact CSS size (width x height, optional zoom); null clears it. */
export async function setDJLayoutFrame(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const ui = useUIStore.getState();
  const w = params.width;
  const h = params.height;
  if (w === undefined || h === undefined || w === null || h === null) {
    ui.setDjLayoutFrame(null);
    await measureDjLayoutNow();
    return { ok: true, frame: null };
  }
  if (typeof w !== 'number' || typeof h !== 'number' || w < 320 || h < 240) {
    return { error: 'width and height must be numbers (at least 320 x 240), or omit both to clear' };
  }
  const zoom = typeof params.zoom === 'number' && params.zoom > 0 ? params.zoom : undefined;
  ui.setDjLayoutFrame({ width: w, height: h, zoom });
  await measureDjLayoutNow();
  return { ok: true, frame: { width: w, height: h, zoom: zoom ?? 1 } };
}

export function setStatusMessage(params: Record<string, unknown>): Record<string, unknown> {
  useUIStore.getState().setStatusMessage(params.message as string);
  return { ok: true };
}

export function setTrackerZoom(params: Record<string, unknown>): Record<string, unknown> {
  useUIStore.getState().setTrackerZoom(params.zoom as number);
  return { ok: true };
}

// ─── Instruments ───────────────────────────────────────────────────────────────

export function selectInstrument(params: Record<string, unknown>): Record<string, unknown> {
  useInstrumentStore.getState().setCurrentInstrument(params.id as number);
  return { ok: true };
}

export function createInstrument(params: Record<string, unknown>): Record<string, unknown> {
  // Support both { config: { name, synthType } } and top-level { name, synthType }
  const config = (params.config as Record<string, unknown>) ?? {};
  if (params.name && !config.name) config.name = params.name;
  if (params.synthType && !config.synthType) config.synthType = params.synthType;
  let built = buildInstrumentConfig(0, config);
  const refusal = synthRefusal(built.synthType);
  if (refusal) return { ok: false, error: refusal };
  if (config.synthType) {
    // Same construction as the UI picker (createTempInstrument): format blocks and first factory preset.
    // The caller's values go on top; synthType stays, the defaults turn a catalog variant key into its engine type.
    const defaults = buildInstrumentConfig(0, { synthType: built.synthType });
    applySynthTypeDefaults(defaults, built.synthType, false);
    built = deepMerge(defaults, { ...config, synthType: defaults.synthType } as Partial<InstrumentConfig>);
  }
  const id = useInstrumentStore.getState().createInstrument(built);
  return { ok: true, instrumentId: id };
}

/**
 * Give a Neo Geo Furnace instrument a real sample as an ADPCM-A (default) or ADPCM-B voice: fetch a WAV
 * from the app's own files (e.g. /data/samples/tr707/tr707-kick.wav), take channel 0 as 16-bit PCM and
 * store it as the voice's userSample. The chip codec runs in the WASM when the voice is uploaded.
 */
export async function setInstrumentSample(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = params.id as number;
  const url = params.url as string;
  const kind = (params.kind as string | undefined) ?? 'adpcmA';
  const current = useInstrumentStore.getState().instruments.find((inst) => inst.id === id);
  if (!current) return { error: unknownInstrumentError(id) };
  if (typeof url !== 'string' || !url.startsWith('/')) return { error: `url must be an app path such as /data/samples/tr707/tr707-kick.wav, got ${String(url)}. Nothing was changed.` };
  if (kind !== 'adpcmA' && kind !== 'adpcmB') return { error: `kind must be adpcmA or adpcmB, got ${kind}. Nothing was changed.` };
  const furnace = current.furnace;
  if (!furnace || !isOpnbChipType(furnace.chipType)) return { error: `Instrument ${id} is not a Neo Geo (YM2610) Furnace instrument. Nothing was changed.` };
  const res = await fetch(url);
  if (!res.ok) return { error: `Could not fetch ${url}: HTTP ${res.status}. Nothing was changed.` };
  const name = url.slice(url.lastIndexOf('/') + 1);
  const divInsType = kind === 'adpcmA' ? DIV_INS_ADPCMA : DIV_INS_ADPCMB;
  const userSample = userSampleFromWavFile(await res.arrayBuffer(), name, divInsType);
  useInstrumentStore.getState().updateInstrument(id, {
    furnace: { ...furnace, divInsType, previewChannel: opnbFirstChannel(furnace.chipType, divInsType), userSample },
  });
  return { ok: true, instrumentId: id, kind, sample: { name, frames: userSample.data.length, rate: userSample.rate } };
}

function unknownInstrumentError(id: unknown): string {
  const ids = useInstrumentStore.getState().instruments.map((inst) => inst.id).join(', ');
  return `Instrument ${String(id)} does not exist. Existing instrument ids: ${ids}. Nothing was changed.`;
}

export function updateInstrument(params: Record<string, unknown>): Record<string, unknown> {
  const id = params.id as number;
  const updates = params.updates as Record<string, unknown>;
  const current = useInstrumentStore.getState().instruments.find((inst) => inst.id === id);
  if (!current) return { error: unknownInstrumentError(id) };
  const newType = updates?.synthType as SynthType | undefined;
  const refusal = newType && current && newType !== current.synthType ? synthRefusal(newType) : null;
  if (refusal) return { ok: false, error: refusal };
  // The store merges one level only: settings nested deeper (wobbleBass.osc2) are merged here.
  const currentFields = current as unknown as Record<string, unknown>;
  const merged = Object.fromEntries(
    Object.entries(updates ?? {}).map(([key, value]) => [key, mergePartialUpdate(currentFields[key], value, true)]),
  );
  useInstrumentStore.getState().updateInstrument(id, merged);
  return { ok: true };
}

export function deleteInstrument(params: Record<string, unknown>): Record<string, unknown> {
  const id = params.id as number;
  const { instruments } = useInstrumentStore.getState();
  if (!instruments.some((inst) => inst.id === id)) return { error: unknownInstrumentError(id) };
  if (instruments.length <= 1) return { error: `Instrument ${id} is the only instrument: a song keeps at least one. Nothing was deleted.` };
  useInstrumentStore.getState().deleteInstrument(id);
  return { ok: true };
}

export function cloneInstrument(params: Record<string, unknown>): Record<string, unknown> {
  const source = useInstrumentStore.getState().instruments.find((inst) => inst.id === (params.id as number));
  if (!source) return { error: unknownInstrumentError(params.id) };
  const refusal = synthRefusal(source.synthType);
  if (refusal) return { ok: false, error: refusal };
  const newId = useInstrumentStore.getState().cloneInstrument(params.id as number);
  // -1: the song has no empty sample slot left (the store warned why).
  if (newId < 0) return { ok: false, error: 'No empty sample slot left in this song; nothing was cloned.' };
  return { ok: true, newInstrumentId: newId };
}

// ─── Project ───────────────────────────────────────────────────────────────────

export function setProjectMetadata(params: Record<string, unknown>): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  if (params.name !== undefined) updates.name = params.name;
  if (params.author !== undefined) updates.author = params.author;
  if (params.description !== undefined) updates.description = params.description;
  // Song details (SongInfo): strings set a field, '' clears it; the cover is set through the editor dialog only.
  const info: Record<string, unknown> = { ...useProjectStore.getState().metadata.info };
  let infoChanged = false;
  for (const key of SONG_INFO_TEXT_FIELDS) {
    const v = params[key];
    if (typeof v !== 'string') continue;
    infoChanged = true;
    if (v.trim() === '') delete info[key]; else info[key] = v;
  }
  if (params.removeCover === true) { delete info.cover; infoChanged = true; }
  if (infoChanged) updates.info = info;
  useProjectStore.getState().setMetadata(updates);
  return { ok: true };
}

// ─── History ───────────────────────────────────────────────────────────────────

export function undo(): Record<string, unknown> {
  // Through the store action: the step's own patterns come back and reach the playing engine.
  if (useTrackerStore.getState().undoEdit()) return { ok: true };
  return { ok: false, error: 'Nothing to undo' };
}

export function redo(): Record<string, unknown> {
  if (useTrackerStore.getState().redoEdit()) return { ok: true };
  return { ok: false, error: 'Nothing to redo' };
}

// ─── Command Registry ──────────────────────────────────────────────────────────

export function executeCommand(params: Record<string, unknown>): Record<string, unknown> {
  const commandName = params.command as string;
  try {
    const registry = getGlobalRegistry();
    if (!registry) return { error: 'Command registry not initialized' };

    const success = registry.execute(commandName, 'global');
    return success ? { ok: true, command: commandName } : { error: `Command '${commandName}' failed or not found` };
  } catch (e) {
    return { error: `Command execution failed: ${(e as Error).message}` };
  }
}

// ─── Row Insert/Delete ─────────────────────────────────────────────────────────

export function insertRow(params: Record<string, unknown>): Record<string, unknown> {
  const channel = params.channel as number;
  const row = params.row as number;
  useTrackerStore.getState().insertRow(channel, row);
  return { ok: true };
}

export function deleteRow(params: Record<string, unknown>): Record<string, unknown> {
  const channel = params.channel as number;
  const row = params.row as number;
  useTrackerStore.getState().deleteRow(channel, row);
  return { ok: true };
}

// ─── Swap Channels ─────────────────────────────────────────────────────────────

export function swapChannels(params: Record<string, unknown>): Record<string, unknown> {
  const ch1 = params.channel1 as number;
  const ch2 = params.channel2 as number;
  useTrackerStore.getState().swapChannels(ch1, ch2);
  return { ok: true };
}

// ─── Bulk Operations ───────────────────────────────────────────────────────────

/** The cell fields a write tool may carry, as `setCell` reads them. */
const CELL_FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2', 'flag1', 'flag2', 'flag3', 'flag4', 'probability'] as const;

/**
 * The cell a fill_range call asks for. The MCP tool schema sends the cell
 * fields flat (`note`, `instrument`, ...), next to `channel` and the rows; an
 * older caller form nests them under `cell`. Both are read, flat fields win.
 * An empty result means the call named nothing to write.
 */
function fillRangeCell(params: Record<string, unknown>): Record<string, unknown> {
  const nested = (params.cell && typeof params.cell === 'object' ? params.cell : {}) as Record<string, unknown>;
  const cell: Record<string, unknown> = {};
  for (const field of CELL_FIELDS) {
    const value = params[field] ?? nested[field];
    if (value !== undefined && value !== null) cell[field] = value;
  }
  return cell;
}

/** Fill a range with a repeating pattern of cells */
export function fillRange(params: Record<string, unknown>): Record<string, unknown> {
  const channel = params.channel as number;
  const startRow = params.startRow as number;
  const endRow = params.endRow as number;
  const step = (params.step as number) ?? 1;
  const cellData = fillRangeCell(params);
  if (Object.keys(cellData).length === 0) {
    return { error: 'fill_range needs at least one cell field: note, instrument, volume, effTyp, eff, effTyp2, eff2, flag1..flag4 or probability. Nothing was written.' };
  }

  const patternIndex = (params.patternIndex ?? undefined) as number | undefined;
  const rangeError = stepError(step) ?? cellTargetError(patternIndex, channel, [startRow, endRow]);
  if (rangeError) return { error: rangeError };
  if (patternIndex !== undefined) {
    useTrackerStore.getState().setCurrentPattern(patternIndex);
  }

  let count = 0;
  const limited: Array<Record<string, unknown>> = [];
  for (let r = startRow; r <= endRow; r += step) {
    const { ok: _ok, ...result } = setCell({ ...cellData, channel, row: r });
    if ('error' in result) return result;
    if (Object.keys(result).length) limited.push({ channel, row: r, ...result });
    count++;
  }

  return { ok: true, count, ...limitedCellsReply(limited) };
}

/** Write a sequence of notes (e.g., arpeggio, scale) to consecutive rows */
export function writeNoteSequence(params: Record<string, unknown>): Record<string, unknown> {
  const channel = params.channel as number;
  const startRow = params.startRow as number;
  const notes = params.notes as Array<string | number>;
  const instrument = params.instrument as number | undefined;
  const step = (params.step as number) ?? 1;

  const patternIndex = (params.patternIndex ?? undefined) as number | undefined;
  // First and last row cover the whole run: every row between them is in range too.
  const lastRow = startRow + Math.max(0, notes.length - 1) * step;
  const rangeError = stepError(step) ?? cellTargetError(patternIndex, channel, [startRow, lastRow]);
  if (rangeError) return { error: rangeError };
  if (patternIndex !== undefined) {
    useTrackerStore.getState().setCurrentPattern(patternIndex);
  }

  let row = startRow;
  for (const note of notes) {
    const noteVal = resolveNote(note);
    if (noteVal === undefined) {
      return { error: `Invalid note at row ${row}: ${String(note)}` };
    }
    const cellParams: Record<string, unknown> = { channel, row, note: noteVal };
    // FT2 / ProTracker rule: the instrument number belongs beside a real note.
    // A rest (0) or note-off (97) carries none; the user may still add one by hand.
    const isRealNote = noteVal !== 0 && noteVal !== NOTE_OFF_VALUE;
    if (instrument !== undefined && isRealNote) cellParams.instrument = instrument;
    const result = setCell(cellParams);
    if ('error' in result) return result;
    row += step;
  }

  return { ok: true, count: notes.length };
}

// ─── Clipboard ─────────────────────────────────────────────────────────────────

export function copySelection(): Record<string, unknown> {
  useTrackerStore.getState().copySelection();
  const clipboard = useTrackerStore.getState().clipboard;
  return { ok: true, channels: clipboard?.channels ?? 0, rows: clipboard?.rows ?? 0 };
}

export function cutSelection(): Record<string, unknown> {
  useTrackerStore.getState().cutSelection();
  const clipboard = useTrackerStore.getState().clipboard;
  return { ok: true, channels: clipboard?.channels ?? 0, rows: clipboard?.rows ?? 0 };
}

export function pasteClipboard(params: Record<string, unknown>): Record<string, unknown> {
  const mode = (params.mode as string) ?? 'paste';
  const tracker = useTrackerStore.getState();
  switch (mode) {
    case 'mix': tracker.pasteMix(); break;
    case 'flood': tracker.pasteFlood(); break;
    default: tracker.paste(); break;
  }
  return { ok: true };
}

// ─── Dismiss Errors ────────────────────────────────────────────────────────────

export function dismissErrors(): Record<string, unknown> {
  useSynthErrorStore.getState().dismissAll();
  return { ok: true };
}

// ─── Column Visibility ─────────────────────────────────────────────────────────

export function setColumnVisibility(params: Record<string, unknown>): Record<string, unknown> {
  useEditorStore.getState().setColumnVisibility(params);
  return { ok: true };
}

// ─── Bookmarks ─────────────────────────────────────────────────────────────────

export function toggleBookmark(params: Record<string, unknown>): Record<string, unknown> {
  useEditorStore.getState().toggleBookmark(params.row as number);
  return { ok: true };
}

// ─── Synth Control ──────────────────────────────────────────────────────────────

/** Set a parameter on a running synth (DevilboxSynth or Tone.js) */
export function setSynthParam(params: Record<string, unknown>): Record<string, unknown> {
  const id = params.id as number;
  const param = params.param as string;
  const value = params.value as number;

  try {
    const engine = getToneEngine();
    const config = useInstrumentStore.getState().getInstrument(id);
    if (!config) return { error: `Instrument ${id} not found` };

    const synth = engine.getInstrument(id, config);
    if (!synth) return { error: `No active synth for instrument ${id}` };

    // DevilboxSynth with .set()
    if (typeof synth === 'object' && 'set' in synth && typeof (synth as { set?: unknown }).set === 'function') {
      (synth as { set: (p: string, v: number) => void }).set(param, value);
      return { ok: true, instrumentId: id, param, value };
    }

    // Tone.js synth with .set({})
    if (typeof synth === 'object' && 'set' in synth) {
      (synth as { set: (obj: Record<string, unknown>) => void }).set({ [param]: value });
      return { ok: true, instrumentId: id, param, value };
    }

    return { error: `Synth for instrument ${id} does not support parameter setting` };
  } catch (e) {
    return { error: `setSynthParam failed: ${(e as Error).message}` };
  }
}

/** Trigger a note on an instrument (for testing/preview) */
export async function triggerNote(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = params.id as number;
  const note = params.note as string;
  const velocity = (params.velocity as number) ?? 100;
  const duration = params.duration as number | undefined;

  try {
    const engine = getToneEngine();

    const config = useInstrumentStore.getState().instruments.find(i => i.id === id);
    if (!config) return { error: `Instrument ${id} not found` };
    await engine.ensureInstrumentReady(config);
    const now = Tone.now();
    if (duration) {
      engine.triggerNoteAttack(id, note, now, velocity / 127, config);
      engine.triggerNoteRelease(id, note, now + duration, config);
    } else {
      engine.triggerNoteAttack(id, note, now, velocity / 127, config);
    }
    return { ok: true, instrumentId: id, note, velocity };
  } catch (e) {
    return { error: `triggerNote failed: ${(e as Error).message}` };
  }
}

/** Release a note on an instrument */
export function releaseNote(params: Record<string, unknown>): Record<string, unknown> {
  const id = params.id as number;
  const note = params.note as string;

  try {
    const engine = getToneEngine();
    const config = useInstrumentStore.getState().instruments.find(i => i.id === id);
    if (!config) return { ok: true }; // instrument not found, nothing to release
    engine.triggerNoteRelease(id, note, Tone.now(), config);
    return { ok: true, instrumentId: id, note };
  } catch (e) {
    return { error: `releaseNote failed: ${(e as Error).message}` };
  }
}

/** Release all active notes */
export function releaseAllNotes(): Record<string, unknown> {
  try {
    const engine = getToneEngine();
    engine.releaseAll();
    return { ok: true };
  } catch (e) {
    return { error: `releaseAllNotes failed: ${(e as Error).message}` };
  }
}

/** Update synth-specific sub-config on an instrument (e.g., tb303, furnace, envelope) */
export function updateSynthConfig(params: Record<string, unknown>): Record<string, unknown> {
  const id = params.id as number;
  const configKey = params.configKey as string;
  const updates = params.updates as Record<string, unknown>;

  const inst = useInstrumentStore.getState().getInstrument(id);
  if (!inst) return { error: `Instrument ${id} not found` };

  // Build the update with the sub-config key
  const instrumentUpdate: Record<string, unknown> = {};
  const currentSubConfig = (inst as unknown as Record<string, unknown>)[configKey] ?? {};
  // Partial update: unnamed fields stay, and a list of objects (FM operators) is
  // patched entry by entry instead of being replaced.
  instrumentUpdate[configKey] = mergePartialUpdate(currentSubConfig, updates);

  useInstrumentStore.getState().updateInstrument(id, instrumentUpdate);
  return { ok: true, instrumentId: id, configKey, updatedFields: Object.keys(updates) };
}

/** Add a master audio effect */
export function addMasterEffect(params: Record<string, unknown>): Record<string, unknown> {
  const effectType = params.effectType as string;
  const force = params.force as boolean | undefined;
  if (force) {
    // Bypass format compatibility check (for testing/audit)
    useAudioStore.getState().addMasterEffectConfig({
      category: 'tonejs',
      type: effectType as never,
      enabled: true,
      wet: 50,
      parameters: {},
    });
  } else {
    useAudioStore.getState().addMasterEffect(effectType as never);
  }
  return { ok: true, effectType };
}

/** Update a master effect parameter */
export function updateMasterEffect(params: Record<string, unknown>): Record<string, unknown> {
  const effectId = params.effectId as string;
  const updates = { ...(params.updates as Record<string, unknown>) };
  // JSON has no undefined: a null role means "whole mix", and every consumer tests `channelRole !== undefined`.
  if (updates.channelRole === null) updates.channelRole = undefined;
  useAudioStore.getState().updateMasterEffect(effectId, updates as never);
  return { ok: true, effectId };
}

/** Remove a master effect */
export function removeMasterEffect(params: Record<string, unknown>): Record<string, unknown> {
  const effectId = params.effectId as string;
  useAudioStore.getState().removeMasterEffect(effectId);
  return { ok: true, effectId };
}

/** Toggle a master effect on/off */
export function toggleMasterEffect(params: Record<string, unknown>): Record<string, unknown> {
  const effectId = params.effectId as string;
  const audio = useAudioStore.getState();
  const effect = audio.masterEffects.find((fx) => fx.id === effectId);
  if (!effect) return { error: `Effect ${effectId} not found` };
  audio.updateMasterEffect(effectId, { enabled: !effect.enabled } as never);
  return { ok: true, effectId, enabled: !effect.enabled };
}

/** Set sample bus gain (dB) */
export function setSampleBusGain(params: Record<string, unknown>): Record<string, unknown> {
  useAudioStore.getState().setSampleBusGain(params.gain as number);
  return { ok: true };
}

/** Set synth bus gain (dB) */
export function setSynthBusGain(params: Record<string, unknown>): Record<string, unknown> {
  useAudioStore.getState().setSynthBusGain(params.gain as number);
  return { ok: true };
}

// ─── File Loading ──────────────────────────────────────────────────────────────

/** Load a file into the tracker from base64-encoded data */
export async function loadFile(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const filename = params.filename as string;
  const base64Data = params.data as string;

  if (!filename || !base64Data) {
    return { error: 'Missing required params: filename, data (base64)' };
  }

  /** Names of the companions the server sent — reported on failure. */
  let receivedCompanions: string[] = [];
  try {
    // Decode base64 to ArrayBuffer
    const binaryStr = atob(base64Data);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const arrayBuffer = bytes.buffer;

    // Decode companion files (e.g. .nt for StarTrekker AM)
    const companionFilesRaw = params.companionFiles as Record<string, string> | undefined;
    const companionFiles = new Map<string, ArrayBuffer>();
    if (companionFilesRaw) {
      for (const [name, b64] of Object.entries(companionFilesRaw)) {
        const cStr = atob(b64);
        const cBytes = new Uint8Array(cStr.length);
        for (let i = 0; i < cStr.length; i++) cBytes[i] = cStr.charCodeAt(i);
        companionFiles.set(name, cBytes.buffer);
      }
    }
    receivedCompanions = Array.from(companionFiles.keys());

    // One open path for every opener: classification, unload, routing, the
    // module import and the engine/editor read-back all live in openSong.
    const { openSong } = await import('../../lib/song/openSong');
    // By content where the name is shared: a GoatTracker .sng is not a Zound Monitor song (U4.3).
    const { detectFormatFromContent } = await import('../../lib/import/FormatRegistry');
    const format = detectFormatFromContent(filename, bytes);
    const subsong = (params.subsong as number) ?? 0;

    skipStartupJingle();
    const opened = await openSong(
      { kind: 'bytes', name: filename, bytes: arrayBuffer, companions: companionFiles.size > 0 ? companionFiles : undefined },
      {
        origin: 'mcp', subsong,
        ...(params.useLibopenmpt === false ? { useLibopenmpt: false } : {}),
        // Set by runForAgent, never by a caller: Disconnect cancels the load.
        ...(params.signal instanceof AbortSignal ? { signal: params.signal } : {}),
      },
    );
    if (!opened.ok) {
      throw new Error(opened.error || `Failed to load ${filename}`);
    }

    // Streaming WASM players (AdPlug, V2M) bypass the tracker store entirely —
    // return metadata from the player instance, not stale tracker state.
    // But if extraction succeeded (editable mode), return tracker store data instead.
    const { isAdPlugWasmFormat } = await import('../../lib/import/adplugFormats');
    // Same rule as classifySong: a shared extension (.sng, .m, .mus) is AdPlug only by its header.
    if (isAdPlugWasmFormat(filename) && (format?.key ?? 'adplug') === 'adplug') {
      const instrumentState = useInstrumentStore.getState();
      const hasExtractedInstruments = instrumentState.instruments.some(i => i.synthType === 'OPL3');
      if (!hasExtractedInstruments) {
        // Streaming fallback — use player metadata
        const { getAdPlugPlayer } = await import('../../lib/import/AdPlugPlayer');
        const meta = getAdPlugPlayer().meta;
        return {
          ok: true,
          format: meta?.formatType || 'AdPlug',
          streaming: true,
          title: meta?.title || filename,
          subsongs: meta?.subsongs || 1,
          instruments: meta?.instruments?.length || 0,
          filename,
        };
      }
      // Extracted editable — fall through to tracker store response below
    }
    if (filename.endsWith('.v2m')) {
      return {
        ok: true,
        format: 'V2M',
        streaming: true,
        filename,
      };
    }

    const trackerState = useTrackerStore.getState();
    return {
      ok: true,
      format: format?.label || 'Unknown',
      engine: opened.engine,
      editorMode: opened.editorMode,
      channels: trackerState.patterns[0]?.channels?.length || 0,
      patterns: trackerState.patterns.length,
      instruments: useInstrumentStore.getState().instruments.length,
      filename,
    };
  } catch (e) {
    // Which companions the server sent, so a refused two-file format says
    // whether the samples were there — the failure looks the same either way.
    return {
      error: `loadFile failed: ${(e as Error).message}`,
      companionFilesReceived: receivedCompanions,
    };
  }
}

// ─── Test Tone ────────────────────────────────────────────────────────────────

let _testToneOsc: Tone.Oscillator | null = null;
let _testToneGain: Tone.Gain | null = null;
let _richToneNodes: Tone.ToneAudioNode[] = [];
/** Linear gain that brings test_tone pink's RMS up to its `level` (+14.3 dB). */
const PINK_TONE_RMS_MAKEUP = Math.pow(10, 14.3 / 20);

/** Auto-stop timer for the current tone. Cleared on any start or stop. */
let _testToneTimer: ReturnType<typeof setTimeout> | null = null;
/** How long a tone plays when the caller does not say. */
const TEST_TONE_DEFAULT_MS = 3000;

function stopAllTestTones() {
  if (_testToneTimer) { clearTimeout(_testToneTimer); _testToneTimer = null; }
  if (_testToneOsc) {
    _testToneOsc.stop(); _testToneOsc.dispose(); _testToneOsc = null;
  }
  if (_testToneGain) {
    _testToneGain.dispose(); _testToneGain = null;
  }
  for (const n of _richToneNodes) {
    try { n.dispose(); } catch { /* */ }
  }
  _richToneNodes = [];
}

/**
 * Start/stop a test tone routed through the master effects chain.
 * mode='sine' (default): single sine wave
 * mode='pink': pink noise (equal energy per octave) - for frequency responses
 * mode='rich': full-spectrum signal — sub bass (saw 55Hz), bass (saw 110Hz),
 *   mid (square 440Hz), upper-mid (triangle 1760Hz), presence (saw 3520Hz),
 *   plus white noise for transient/air content. Exercises EQ, compressors,
 *   distortion, filters, and time-based effects properly.
 */
export function testTone(params: Record<string, unknown>): Record<string, unknown> {
  const action = (params.action as string) ?? 'start';
  const freq = (params.frequency as number) ?? 440;
  // `gain` (linear) is what the MCP schema advertised for months while this
  // read only `level`; both are honoured now, level winning if both are sent.
  const gainLinear = typeof params.gain === 'number' && params.gain > 0 ? (params.gain as number) : null;
  const level = (params.level as number) ?? (gainLinear != null ? 20 * Math.log10(gainLinear) : -12); // dBFS
  const mode = (params.mode as string) ?? 'sine';
  // A tone that never stops is a tone the user hears for the rest of the
  // session: the schema advertised durationMs and the handler ignored it, and
  // an MCP caller had no way to say stop (2026-09-22 — an 800 Hz probe tone
  // rang for minutes over the music). Every start is bounded.
  const durationMs = Math.max(50, Math.min(60_000, (params.durationMs as number) ?? TEST_TONE_DEFAULT_MS));

  if (action === 'stop') {
    stopAllTestTones();
    return { status: 'stopped' };
  }

  stopAllTestTones();

  const engine = getToneEngine();
  if (!engine) return { error: 'ToneEngine not initialized' };

  const masterGain = Math.pow(10, level / 20);
  _testToneTimer = setTimeout(() => { _testToneTimer = null; stopAllTestTones(); }, durationMs);

  if (mode === 'rich') {
    // Full-spectrum test signal covering 30 Hz to 16 kHz + white noise.
    // Designed to exercise every FX frequency band audibly.
    const mix = new Tone.Gain(masterGain);
    mix.connect(engine.masterEffectsInput);
    _richToneNodes.push(mix);

    const layers: { type: OscillatorType; frequency: number; gain: number }[] = [
      // Sub bass
      { type: 'sawtooth',  frequency: 40,    gain: 0.20 },
      // Bass
      { type: 'sawtooth',  frequency: 100,   gain: 0.18 },
      // Low-mid
      { type: 'square',    frequency: 250,   gain: 0.15 },
      // Mid
      { type: 'sawtooth',  frequency: 600,   gain: 0.14 },
      // Upper mid (presence)
      { type: 'square',    frequency: 1500,  gain: 0.12 },
      // Presence / brilliance
      { type: 'sawtooth',  frequency: 3500,  gain: 0.10 },
      // High (sizzle/air)
      { type: 'sawtooth',  frequency: 7000,  gain: 0.08 },
      // Very high
      { type: 'square',    frequency: 12000, gain: 0.06 },
    ];

    for (const l of layers) {
      const g = new Tone.Gain(l.gain);
      const o = new Tone.Oscillator({ frequency: l.frequency, type: l.type });
      o.connect(g);
      g.connect(mix);
      o.start();
      _richToneNodes.push(o, g);
    }

    // White noise — clearly audible for transients, filters, gates
    const noiseGain = new Tone.Gain(0.12);
    const noise = new Tone.Noise('white');
    noise.connect(noiseGain);
    noiseGain.connect(mix);
    noise.start();
    _richToneNodes.push(noise, noiseGain);

    return { status: 'playing', mode: 'rich', levelDb: level, durationMs, layers: layers.length + 1 };
  }

  if (mode === 'pink') {
    // Pink noise: equal energy per octave and no steady tone for a delay or
    // modulation effect to comb, so a band level is the effect's response
    // (the rich tone's oscillators read as notches through every delay).
    // High-passed at 20 Hz: the pink filter keeps rising below it, and that
    // sub-audio part landed on reverbs' in-phase DC gain and decided their
    // reading (+4..+8 dB over their audible bands, 2026-09-29). Mono - the
    // same noise on both sides, like a mix's centre - so a stereo effect is
    // read as music drives it.
    // Scaled so its RMS IS `level` dBFS: Tone's pink buffer, high-passed and
    // downmixed as below, reads 14.3 dB under unity (measured at the master
    // effects input). Unscaled, "-18" played at -32 dBFS and every
    // level-dependent effect (drive, saturation, dynamics) read as if fed a
    // near-silent mix - Satma +18.5 dB (2026-09-29).
    const mix = new Tone.Gain(masterGain * PINK_TONE_RMS_MAKEUP);
    mix.connect(engine.masterEffectsInput);
    const noise = new Tone.Noise('pink');
    const highPass = new Tone.Filter({ type: 'highpass', frequency: 20, rolloff: -24 });
    // One channel, explicit: the stereo noise is downmixed here and the mono
    // result is upmixed to both sides by the stereo input after it.
    // (x sqrt 2 keeps the level: the downmix of two uncorrelated sides halves it.)
    const mono = new Tone.Gain(Math.SQRT2);
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
    noise.chain(highPass, mono, mix);
    noise.start();
    _richToneNodes.push(mix, noise, highPass, mono);
    return { status: 'playing', mode: 'pink', levelDb: level, durationMs };
  }

  // Simple sine mode
  _testToneGain = new Tone.Gain(masterGain);
  _testToneOsc = new Tone.Oscillator({ frequency: freq, type: 'sine' });
  _testToneOsc.connect(_testToneGain);
  _testToneGain.connect(engine.masterEffectsInput);
  _testToneOsc.start();

  return { status: 'playing', mode: 'sine', frequency: freq, levelDb: level, durationMs };
}

/** Replace all master effects at once (for preset auditing) */
export function setMasterEffects(params: Record<string, unknown>): Record<string, unknown> {
  const effects = params.effects as Array<Record<string, unknown>> | undefined;
  // The Master FX quick switch: bypass the whole chain, effects untouched.
  if (typeof params.bypassed === 'boolean') useAudioStore.getState().setMasterEffectsBypassed(params.bypassed);
  if (effects === undefined && typeof params.bypassed === 'boolean') return { ok: true, bypassed: params.bypassed };
  if (!Array.isArray(effects)) return { error: 'effects must be an array' };

  // Every field of the config passes through - the neural model, channel
  // routing, sidechain key - only the id is fresh. Rebuilding each effect from
  // five fields dropped neuralModelIndex, so every GuitarML amp an audit set
  // here ran with no model and read as a pass-through (2026-09-29).
  const configs = effects.map((fx, i) => ({
    ...fx,
    id: `audit-fx-${Date.now()}-${i}`,
    category: (fx.category as string) ?? 'tonejs',
    type: fx.type as string,
    enabled: fx.enabled !== false,
    wet: (fx.wet as number) ?? 50,
    parameters: (fx.parameters as Record<string, unknown>) ?? {},
  }));

  useAudioStore.getState().setMasterEffects(configs as never, (params.gainCompensationDb as number) ?? undefined);
  return { ok: true, count: configs.length };
}

// ─── Audio Measurement ─────────────────────────────────────────────────────────

/** Measure audio output level over a time window */
export function getAudioLevel(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const durationMs = (params.durationMs as number) ?? 2000;

  return new Promise((resolve) => {
    try {
      const bus = AudioDataBus.getShared();

      let framesAnalyzed = 0;
      let rmsSum = 0;
      let rmsMax = 0;
      let peakMax = 0;
      let clipSamples = 0;
      let clickSamples = 0;
      let waveformSamples = 0;

      const startTime = performance.now();
      // bands: mean linear power per FFT bin over the window, reported as dB
      // per octave band - a real spectrum measurement (the VJ band energies
      // are display values: peak-weighted, boosted, clamped at 1).
      const wantBands = params.bands === true;
      let binPower: Float64Array | null = null;
      let bandFrames = 0;
      // Paced ~100 updates/s: a back-to-back MessageChannel loop kept the
      // page's main thread busy for the whole measurement. setTimeout is
      // throttled in hidden tabs, so those still use the (unthrottled) channel.
      const channel = new MessageChannel();
      const schedule = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') setTimeout(tick, 10);
        else channel.port2.postMessage(null);
      };
      const tick = () => {
        const frame = bus.update();
        framesAnalyzed++;
        if (wantBands && frame.fft && frame.fft.length > 0) {
          if (!binPower) binPower = new Float64Array(frame.fft.length);
          for (let i = 0; i < frame.fft.length; i++) {
            const db = frame.fft[i];
            if (Number.isFinite(db)) binPower[i] += Math.pow(10, db / 10);
          }
          bandFrames++;
        }
        // Crackle evidence from the raw waveform snapshot: samples at full
        // scale (clipping) and clicks - a second difference far above the
        // snapshot's own (a step the music's spectrum does not explain).
        const wf = frame.waveform;
        if (wf && wf.length > 2) {
          let d2Sum = 0;
          for (let i = 2; i < wf.length; i++) { const d = wf[i] - 2 * wf[i - 1] + wf[i - 2]; d2Sum += d * d; }
          const d2Rms = Math.sqrt(d2Sum / (wf.length - 2));
          for (let i = 0; i < wf.length; i++) {
            if (Math.abs(wf[i]) >= 0.999) clipSamples++;
            if (i >= 2) {
              const d = Math.abs(wf[i] - 2 * wf[i - 1] + wf[i - 2]);
              if (d > 0.05 && d > 8 * d2Rms) clickSamples++;
            }
          }
          waveformSamples += wf.length;
        }
        // Guard against NaN from smoothing — NaN poisons rmsSum permanently
        const rms = Number.isFinite(frame.rms) ? frame.rms : 0;
        const peak = Number.isFinite(frame.peak) ? frame.peak : 0;
        rmsSum += rms;
        if (rms > rmsMax) rmsMax = rms;
        if (peak > peakMax) peakMax = peak;

        if (performance.now() - startTime >= durationMs) {
          channel.port1.onmessage = null;
          const rmsAvg = framesAnalyzed > 0 ? rmsSum / framesAnalyzed : 0;
          const result: Record<string, unknown> = {
            rmsAvg: +rmsAvg.toFixed(6),
            rmsMax: +rmsMax.toFixed(6),
            peakMax: +peakMax.toFixed(6),
            framesAnalyzed,
            durationMs: Math.round(performance.now() - startTime),
            silent: rmsMax < 0.001,
            // Per million analysed samples (snapshots overlap, so a rate, not a count).
            clipPerMillion: waveformSamples > 0 ? +(clipSamples * 1e6 / waveformSamples).toFixed(1) : 0,
            clickPerMillion: waveformSamples > 0 ? +(clickSamples * 1e6 / waveformSamples).toFixed(1) : 0,
          };
          if (wantBands && binPower && bandFrames > 0) {
            const sr = getDevilboxAudioContext().sampleRate;
            const binHz = sr / (2 * binPower.length);
            const bands: Record<string, number> = {};
            for (const fc of [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]) {
              let p = 0;
              for (let i = 0; i < binPower.length; i++) {
                const f = i * binHz;
                if (f >= fc / Math.SQRT2 && f < fc * Math.SQRT2) p += binPower[i] / bandFrames;
              }
              bands[String(fc)] = p > 0 ? +(10 * Math.log10(p)).toFixed(1) : -200;
            }
            result.bandsDb = bands;
          }
          resolve(result);
          return;
        }
        schedule();
      };
      channel.port1.onmessage = tick;
      // Kick off the first tick
      channel.port2.postMessage(null);
    } catch (e) {
      resolve({ error: `getAudioLevel failed: ${(e as Error).message}` });
    }
  });
}

/** Wait until audio is playing (non-silent) or timeout */
export function waitForAudio(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const timeoutMs = (params.timeoutMs as number) ?? 5000;
  const thresholdRms = (params.thresholdRms as number) ?? 0.001;

  return new Promise((resolve) => {
    try {
      const bus = AudioDataBus.getShared();

      const startTime = performance.now();
      const interval = setInterval(() => {
        const frame = bus.update();
        const elapsed = performance.now() - startTime;

        if (frame.rms > thresholdRms) {
          clearInterval(interval);
          resolve({
            detected: true,
            rms: +frame.rms.toFixed(6),
            peak: +frame.peak.toFixed(6),
            waitedMs: Math.round(elapsed),
          });
        } else if (elapsed >= timeoutMs) {
          clearInterval(interval);
          resolve({
            detected: false,
            rms: +frame.rms.toFixed(6),
            peak: +frame.peak.toFixed(6),
            waitedMs: Math.round(elapsed),
          });
        }
      }, 16);
    } catch (e) {
      resolve({ error: `waitForAudio failed: ${(e as Error).message}` });
    }
  });
}

// ─── Synth Programming: Spectral Analysis ────────────────────────────────────

/** Trigger a note on an instrument, capture FFT frames, compute spectral metrics */
export async function analyzeInstrumentSpectrum(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const instrumentId = (params.instrumentId as number) ?? 0;
  const note = (params.note as string) || 'C-3';
  const durationMs = (params.durationMs as number) ?? 1000;
  const captureDelayMs = (params.captureDelayMs as number) ?? 100; // wait for attack phase

  try {
    const engine = getToneEngine();
    const instrumentConfig = useInstrumentStore.getState().getInstrument(instrumentId);
    if (!instrumentConfig) return { error: `Instrument ${instrumentId} not found` };

    const bus = AudioDataBus.getShared();
    const now = Tone.now();
    const durationSec = durationMs / 1000;

    // Trigger the note
    engine.triggerNoteAttack(instrumentId, note, now, 0.8, instrumentConfig);
    engine.triggerNoteRelease(instrumentId, note, now + durationSec, instrumentConfig);

    // Wait for attack + collect FFT frames
    return new Promise((resolve) => {
      const startTime = performance.now();
      const fftFrames: Float32Array[] = [];
      const rmsValues: number[] = [];
      let collecting = false;

      function capture() {
        const elapsed = performance.now() - startTime;

        if (elapsed >= captureDelayMs) collecting = true;

        if (collecting) {
          bus.update();
          const frame = bus.getFrame();
          if (frame.fft && frame.fft.length > 0) {
            fftFrames.push(new Float32Array(frame.fft));
          }
          rmsValues.push(frame.rms ?? 0);
        }

        if (elapsed < durationMs + 50) {
          setTimeout(capture, 16); // not rAF: rAF stops in a hidden tab and the promise never resolves
        } else {
          // Compute spectral metrics from collected frames
          resolve(computeSpectralMetrics(fftFrames, rmsValues, note, instrumentId));
        }
      }

      setTimeout(capture, 16); // not rAF: rAF stops in a hidden tab and the promise never resolves
    });
  } catch (e) {
    return { error: `analyzeInstrumentSpectrum failed: ${(e as Error).message}` };
  }
}

function computeSpectralMetrics(
  fftFrames: Float32Array[],
  rmsValues: number[],
  note: string,
  instrumentId: number,
): Record<string, unknown> {
  if (fftFrames.length === 0) {
    return { error: 'No FFT data captured — is the instrument producing audio?', instrumentId, note };
  }

  // Average FFT across all frames
  const binCount = fftFrames[0].length;
  const avgFft = new Float32Array(binCount);
  for (const frame of fftFrames) {
    for (let i = 0; i < binCount; i++) {
      avgFft[i] += frame[i] / fftFrames.length;
    }
  }

  // Assume 44100Hz sample rate, FFT size = binCount * 2
  const sampleRate = 44100;
  const fftSize = binCount * 2;
  const binHz = sampleRate / fftSize;

  // Find fundamental (peak bin)
  let peakBin = 0;
  let peakValue = -Infinity;
  for (let i = 1; i < binCount; i++) {
    if (avgFft[i] > peakValue) {
      peakValue = avgFft[i];
      peakBin = i;
    }
  }
  const fundamentalHz = peakBin * binHz;

  // Harmonics: find peaks at 2x, 3x, 4x, 5x, 6x, 7x, 8x fundamental
  const harmonics: number[] = [];
  for (let h = 2; h <= 8; h++) {
    const targetBin = Math.round(peakBin * h);
    if (targetBin >= binCount) break;
    // Search +/- 2 bins around target
    let maxVal = -Infinity;
    for (let j = Math.max(0, targetBin - 2); j <= Math.min(binCount - 1, targetBin + 2); j++) {
      if (avgFft[j] > maxVal) maxVal = avgFft[j];
    }
    // Normalize relative to fundamental
    harmonics.push(peakValue > -100 ? +((maxVal - peakValue)).toFixed(1) : 0);
  }

  // Spectral centroid (brightness indicator)
  let weightedSum = 0;
  let totalEnergy = 0;
  for (let i = 0; i < binCount; i++) {
    const linearMag = Math.pow(10, avgFft[i] / 20);
    weightedSum += i * binHz * linearMag;
    totalEnergy += linearMag;
  }
  const spectralCentroid = totalEnergy > 0 ? weightedSum / totalEnergy : 0;

  // Brightness: ratio of energy above 2kHz vs total
  const cutoffBin = Math.floor(2000 / binHz);
  let highEnergy = 0;
  let totalE = 0;
  for (let i = 1; i < binCount; i++) {
    const lin = Math.pow(10, avgFft[i] / 20);
    totalE += lin;
    if (i >= cutoffBin) highEnergy += lin;
  }
  const brightness = totalE > 0 ? highEnergy / totalE : 0;

  // RMS stats
  const rmsAvg = rmsValues.length > 0
    ? rmsValues.reduce((s, v) => s + v, 0) / rmsValues.length
    : 0;
  const rmsMax = rmsValues.length > 0 ? Math.max(...rmsValues) : 0;

  // Envelope estimation: find attack (time to peak RMS) and decay shape
  let peakRmsIdx = 0;
  let peakRms = 0;
  for (let i = 0; i < rmsValues.length; i++) {
    if (rmsValues[i] > peakRms) { peakRms = rmsValues[i]; peakRmsIdx = i; }
  }
  const msPerFrame = rmsValues.length > 1 ? 1000 / 60 : 16.67; // ~60fps
  const attackMs = peakRmsIdx * msPerFrame;

  // Sustain level: average of last 30% of frames
  const sustainStart = Math.floor(rmsValues.length * 0.7);
  const sustainFrames = rmsValues.slice(sustainStart);
  const sustainLevel = sustainFrames.length > 0
    ? sustainFrames.reduce((s, v) => s + v, 0) / sustainFrames.length
    : 0;

  // Downsample FFT to 32 bins for response
  const fftSummary: number[] = [];
  const step = Math.max(1, Math.floor(binCount / 32));
  for (let i = 0; i < binCount; i += step) {
    let max = -Infinity;
    for (let j = i; j < Math.min(i + step, binCount); j++) {
      if (avgFft[j] > max) max = avgFft[j];
    }
    fftSummary.push(+max.toFixed(1));
  }

  return {
    instrumentId,
    note,
    framesAnalyzed: fftFrames.length,
    fundamental: +fundamentalHz.toFixed(1),
    fundamentalDb: +peakValue.toFixed(1),
    harmonicsDb: harmonics,
    spectralCentroid: +spectralCentroid.toFixed(1),
    brightness: +brightness.toFixed(3),
    rmsAvg: +rmsAvg.toFixed(4),
    rmsMax: +rmsMax.toFixed(4),
    envelope: {
      attackMs: +attackMs.toFixed(0),
      sustainLevel: +sustainLevel.toFixed(4),
    },
    fftSummary,
  };
}

/** Sweep a synth parameter across a range, measuring spectral response at each step */
export async function sweepParameter(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const instrumentId = (params.instrumentId as number) ?? 0;
  const parameter = params.parameter as string;
  const from = (params.from as number) ?? 0;
  const to = (params.to as number) ?? 1;
  const steps = (params.steps as number) ?? 10;
  const note = (params.note as string) || 'C-3';
  const noteDurationMs = (params.noteDurationMs as number) ?? 500;
  const settleMs = (params.settleMs as number) ?? 100;

  if (!parameter) return { error: 'parameter is required' };

  try {
    const engine = getToneEngine();
    const instrumentConfig = useInstrumentStore.getState().getInstrument(instrumentId);
    if (!instrumentConfig) return { error: `Instrument ${instrumentId} not found` };

    const synth = engine.getInstrument(instrumentId, instrumentConfig);
    if (!synth) return { error: `No active synth for instrument ${instrumentId}` };

    const hasSetter = typeof synth === 'object' && 'set' in synth && typeof (synth as any).set === 'function';
    if (!hasSetter) return { error: `Synth for instrument ${instrumentId} does not support parameter setting` };

    const bus = AudioDataBus.getShared();
    const sweepConfig = useInstrumentStore.getState().instruments.find(i => i.id === instrumentId);
    if (!sweepConfig) return { error: `Instrument ${instrumentId} not found` };
    const results: Array<Record<string, unknown>> = [];

    for (let i = 0; i <= steps; i++) {
      const value = from + (to - from) * (i / steps);

      // Set parameter
      (synth as any).set(parameter, value);

      // Brief settle time
      await new Promise(r => setTimeout(r, settleMs));

      // Trigger note
      const now = Tone.now();
      engine.triggerNoteAttack(instrumentId, note, now, 0.8, sweepConfig);

      // Collect FFT frames during note
      const fftFrames: Float32Array[] = [];
      const rmsValues: number[] = [];

      await new Promise<void>((resolve) => {
        const startTime = performance.now();
        function capture() {
          bus.update();
          const frame = bus.getFrame();
          if (frame.fft && frame.fft.length > 0) {
            fftFrames.push(new Float32Array(frame.fft));
          }
          rmsValues.push(frame.rms ?? 0);

          if (performance.now() - startTime < noteDurationMs) {
            requestAnimationFrame(capture);
          } else {
            resolve();
          }
        }
        // Wait 50ms for attack before capturing
        setTimeout(() => requestAnimationFrame(capture), 50);
      });

      // Release note
      engine.triggerNoteRelease(instrumentId, note, Tone.now(), sweepConfig);

      // Wait for release tail
      await new Promise(r => setTimeout(r, 100));

      // Compute metrics for this step
      if (fftFrames.length > 0) {
        const binCount = fftFrames[0].length;
        const avgFft = new Float32Array(binCount);
        for (const frame of fftFrames) {
          for (let j = 0; j < binCount; j++) avgFft[j] += frame[j] / fftFrames.length;
        }

        const sampleRate = 44100;
        const binHz = sampleRate / (binCount * 2);

        // Spectral centroid
        let weightedSum = 0;
        let totalEnergy = 0;
        for (let j = 0; j < binCount; j++) {
          const lin = Math.pow(10, avgFft[j] / 20);
          weightedSum += j * binHz * lin;
          totalEnergy += lin;
        }
        const centroid = totalEnergy > 0 ? weightedSum / totalEnergy : 0;

        // Brightness
        const cutBin = Math.floor(2000 / binHz);
        let highE = 0, totE = 0;
        for (let j = 1; j < binCount; j++) {
          const lin = Math.pow(10, avgFft[j] / 20);
          totE += lin;
          if (j >= cutBin) highE += lin;
        }

        const rmsAvg = rmsValues.reduce((s, v) => s + v, 0) / rmsValues.length;

        results.push({
          value: +value.toFixed(3),
          spectralCentroid: +centroid.toFixed(1),
          brightness: +(totE > 0 ? highE / totE : 0).toFixed(3),
          rmsAvg: +rmsAvg.toFixed(4),
          rmsMax: +Math.max(...rmsValues).toFixed(4),
          frames: fftFrames.length,
        });
      } else {
        results.push({ value: +value.toFixed(3), error: 'no FFT data', rmsAvg: 0 });
      }
    }

    return {
      ok: true,
      instrumentId,
      parameter,
      from,
      to,
      steps,
      note,
      results,
    };
  } catch (e) {
    return { error: `sweepParameter failed: ${(e as Error).message}` };
  }
}

// ─── Live Performance: Audio Monitoring ──────────────────────────────────────

/** Start the audio monitor ring buffer */
export function startMonitoring(params: Record<string, unknown>): Record<string, unknown> {
  const bufferSize = (params.bufferSize as number) ?? 120;
  const intervalMs = (params.intervalMs as number) ?? 250;

  // Dispose existing and create fresh
  disposeAudioMonitor();
  // getAudioMonitor uses default params; for custom params we'd need a factory override.
  // For now, use the defaults — the ring buffer size/interval are sensible.
  const monitor = getAudioMonitor();
  monitor.start();
  return { ok: true, bufferSize, intervalMs, status: 'started' };
}

/** Get current monitoring data */
export function getMonitoringData(): Record<string, unknown> {
  const monitor = getAudioMonitor();
  if (!monitor.isRunning()) {
    return { error: 'Monitor is not running. Call start_monitoring first.' };
  }
  return monitor.getData();
}

/** Stop the audio monitor */
export function stopMonitoring(): Record<string, unknown> {
  const monitor = getAudioMonitor();
  monitor.stop();
  return { ok: true, status: 'stopped' };
}

/** Auto-mix: Apply reactive mixing rules based on current audio analysis */
export function autoMix(params: Record<string, unknown>): Record<string, unknown> {
  try {
    const mode = (params.mode as string) || 'balance';
    const intensity = (params.intensity as number) ?? 0.5;
    const targetChannels = params.channels as number[] | undefined;

    const { patterns, currentPatternIndex } = useTrackerStore.getState();
    const pattern = patterns[currentPatternIndex];
    if (!pattern) return { error: 'No current pattern' };

    const mixer = useMixerStore.getState();
    const bus = AudioDataBus.getShared();
    bus.update();
    const frame = bus.getFrame();

    const channels = targetChannels ?? Array.from({ length: pattern.channels.length }, (_, i) => i);
    const adjustments: Array<{ channel: number; action: string; value: number }> = [];

    switch (mode) {
      case 'balance': {
        // Balance all channels to similar perceived loudness
        const mixerChannels = mixer.channels;
        const targetRms = frame.rms > 0 ? frame.rms / channels.length : 0.1;
        for (const ch of channels) {
          const currentVol = mixerChannels[ch]?.volume ?? 1;
          // Nudge toward target — scaled by intensity (volume is 0-1)
          const adjustment = (targetRms > 0.001 ? 0 : 0.05) * intensity;
          if (Math.abs(adjustment) > 0.01) {
            const newVol = Math.max(0, Math.min(1, currentVol + adjustment));
            mixer.setChannelVolume(ch, newVol);
            adjustments.push({ channel: ch, action: 'volume', value: +newVol.toFixed(3) });
          }
        }
        break;
      }

      case 'duck_bass': {
        // Duck non-bass channels when bass energy is high
        const mixerChannels2 = mixer.channels;
        const bassThreshold = 0.3 * intensity;
        if (frame.bassEnergy > bassThreshold) {
          const duckAmount = Math.min(0.3, frame.bassEnergy * 0.5 * intensity);
          for (const ch of channels.slice(1)) { // Skip first channel (assumed bass)
            const currentVol = mixerChannels2[ch]?.volume ?? 1;
            const newVol = Math.max(0, currentVol - duckAmount);
            mixer.setChannelVolume(ch, newVol);
            adjustments.push({ channel: ch, action: 'duck', value: +newVol.toFixed(3) });
          }
        }
        break;
      }

      case 'emphasize_melody': {
        // Boost channels with high mid/high energy (likely melody)
        const mixerChannels3 = mixer.channels;
        const boost = 0.1 * intensity;
        for (const ch of channels) {
          const currentVol = mixerChannels3[ch]?.volume ?? 1;
          // If overall mid energy is dominant, boost this channel slightly
          if (frame.midEnergy > frame.bassEnergy && frame.midEnergy > 0.2) {
            const newVol = Math.min(1, currentVol + boost);
            mixer.setChannelVolume(ch, newVol);
            adjustments.push({ channel: ch, action: 'boost_melody', value: +newVol.toFixed(3) });
          }
        }
        break;
      }

      case 'reset': {
        // Reset all channels to default volume (1 = unity), center pan (0), unmuted
        for (const ch of channels) {
          mixer.setChannelVolume(ch, 1);
          mixer.setChannelPan(ch, 0);
          mixer.setChannelMute(ch, false);
          adjustments.push({ channel: ch, action: 'reset', value: 1 });
        }
        break;
      }

      default:
        return { error: `Unknown auto_mix mode: ${mode}` };
    }

    return {
      ok: true,
      mode,
      intensity,
      adjustments,
      audioState: {
        rms: +frame.rms.toFixed(4),
        bass: +frame.bassEnergy.toFixed(3),
        mid: +frame.midEnergy.toFixed(3),
        high: +frame.highEnergy.toFixed(3),
      },
    };
  } catch (e) {
    return { error: `autoMix failed: ${(e as Error).message}` };
  }
}

/** Set an auto-effect that modulates based on audio reactivity */
export function setAutoEffect(params: Record<string, unknown>): Record<string, unknown> {
  try {
    const effectId = params.effectId as string;
    const parameter = params.parameter as string;
    const source = (params.source as string) || 'rms';
    const min = (params.min as number) ?? 0;
    const max = (params.max as number) ?? 100;
    const smoothing = (params.smoothing as number) ?? 0.5;

    if (!effectId) return { error: 'effectId is required' };
    if (!parameter) return { error: 'parameter is required' };

    // Validate source
    const validSources = ['rms', 'peak', 'bass', 'mid', 'high', 'sub', 'beat'];
    if (!validSources.includes(source)) {
      return { error: `Invalid source: ${source}. Valid: ${validSources.join(', ')}` };
    }

    // Set up a modulation loop using requestAnimationFrame
    const bus = AudioDataBus.getShared();
    let active = true;
    let smoothedValue = 0;
    const alpha = 1 - smoothing;

    // Store cleanup in a global map so we can cancel later
    const key = `${effectId}:${parameter}`;
    if ((globalThis as any).__autoEffects?.[key]) {
      (globalThis as any).__autoEffects[key]();
    }
    if (!(globalThis as any).__autoEffects) (globalThis as any).__autoEffects = {};

    function modulate() {
      if (!active) return;
      bus.update();
      const frame = bus.getFrame();

      let rawValue: number;
      switch (source) {
        case 'rms': rawValue = frame.rms; break;
        case 'peak': rawValue = frame.peak; break;
        case 'bass': rawValue = frame.bassEnergy; break;
        case 'mid': rawValue = frame.midEnergy; break;
        case 'high': rawValue = frame.highEnergy; break;
        case 'sub': rawValue = frame.subEnergy; break;
        case 'beat': rawValue = frame.beat ? 1 : 0; break;
        default: rawValue = 0;
      }

      smoothedValue = smoothedValue * (1 - alpha) + rawValue * alpha;
      const mapped = min + smoothedValue * (max - min);

      // Apply to master effect via the audio store
      const audioStore = useAudioStore.getState();
      const effects = audioStore.masterEffects || [];
      const effect = effects.find((e) => e.id === effectId);
      if (effect) {
        try {
          if (parameter === 'wet') {
            audioStore.updateMasterEffect(effectId, { wet: mapped });
          } else {
            audioStore.updateMasterEffect(effectId, {
              parameters: { ...effect.parameters, [parameter]: mapped },
            });
          }
        } catch { /* parameter may not exist */ }
      }

      requestAnimationFrame(modulate);
    }

    (globalThis as any).__autoEffects[key] = () => { active = false; };
    requestAnimationFrame(modulate);

    return {
      ok: true,
      effectId,
      parameter,
      source,
      range: [min, max],
      smoothing,
      status: 'active',
      cancelKey: key,
    };
  } catch (e) {
    return { error: `setAutoEffect failed: ${(e as Error).message}` };
  }
}

/** Cancel an auto-effect modulation */
export function cancelAutoEffect(params: Record<string, unknown>): Record<string, unknown> {
  const key = params.key as string;
  if (!key) return { error: 'key is required (from set_auto_effect response cancelKey)' };

  const effects = (globalThis as any).__autoEffects;
  if (effects?.[key]) {
    effects[key]();
    delete effects[key];
    return { ok: true, cancelled: key };
  }
  return { error: `No active auto-effect with key: ${key}` };
}

// ─── Modal Control ───────────────────────────────────────────────────────────

/** Dismiss any open modal */
export function dismissModal(): Record<string, unknown> {
  const modalOpen = useUIStore.getState().modalOpen;
  if (modalOpen) {
    // closeStartDialog is the close that also starts the startup jingle: the
    // start dialog's close IS the gesture, and a plain closeModal would leave
    // every song load waiting on it.
    closeStartDialog();
    return { ok: true, dismissed: modalOpen };
  }
  return { ok: true, dismissed: null, message: 'No modal was open' };
}

/** Get current modal state */
export function getModalState(): Record<string, unknown> {
  const { modalOpen, modalData } = useUIStore.getState();
  // The synth-error dialog is a third kind of blocking surface, with its own
  // store and its own renderer in App.tsx. It was invisible here, so an agent
  // driving the app saw a stalled engine and no reason for it — the owner,
  // 2026-09-23: "there was a dialog in devilbox", "you always miss those".
  const activeError = useSynthErrorStore.getState().activeError;
  return {
    modalOpen: modalOpen ?? null,
    modalData: modalData ?? null,
    synthErrorDialogOpen: !!activeError,
    synthError: activeError
      ? {
          id: activeError.id,
          synthType: activeError.synthType,
          errorType: activeError.errorType,
          message: activeError.message,
        }
      : null,
  };
}

// ─── Format Regression Testing ──────────────────────────────────────────────

/** Run a single format test: load file → play → measure audio → stop → return results */
export async function runFormatTest(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const filename = params.filename as string;
  const base64Data = params.data as string;
  const playDurationMs = (params.playDurationMs as number) ?? 3000;
  const measureDurationMs = (params.measureDurationMs as number) ?? 2000;
  const audioTimeoutMs = (params.audioTimeoutMs as number) ?? 5000;
  const subsong = (params.subsong as number) ?? 0;

  if (!filename || !base64Data) {
    return { error: 'Missing required params: filename, data (base64)' };
  }

  const startTime = performance.now();
  const result: Record<string, unknown> = { filename, subsong };

  try {
    // 1. Load the file
    const loadResult = await loadFile({ filename, data: base64Data, subsong });
    if (loadResult.error) {
      return { ...result, pass: false, stage: 'load', error: loadResult.error };
    }
    result.format = loadResult.format;
    result.editorMode = loadResult.editorMode;
    result.channels = loadResult.channels;
    result.patterns = loadResult.patterns;
    result.instruments = loadResult.instruments;
    result.loadTimeMs = Math.round(performance.now() - startTime);

    // 2. Start playback
    const transport = useTransportStore.getState();
    transport.play();

    // 3. Wait for audio
    const waitResult = await waitForAudio({ timeoutMs: audioTimeoutMs, thresholdRms: 0.001 });
    if (!waitResult.detected) {
      transport.stop();
      return { ...result, pass: false, stage: 'audio_wait', error: 'No audio detected within timeout', waitResult };
    }
    result.audioDetectedMs = waitResult.waitedMs;

    // 4. Let it play for the specified duration
    await new Promise(r => setTimeout(r, playDurationMs));

    // 5. Measure audio levels
    const levelResult = await getAudioLevel({ durationMs: measureDurationMs });
    result.audioLevel = levelResult;

    // 6. Stop playback
    transport.stop();

    // 7. Determine pass/fail
    const rmsAvg = (levelResult.rmsAvg as number) ?? 0;
    const silent = (levelResult.silent as boolean) ?? true;
    result.pass = !silent && rmsAvg > 0.001;
    result.totalTimeMs = Math.round(performance.now() - startTime);

    return result;
  } catch (e) {
    // Ensure playback stops on error
    try { useTransportStore.getState().stop(); } catch { /* ignore */ }
    return { ...result, pass: false, stage: 'exception', error: (e as Error).message, totalTimeMs: Math.round(performance.now() - startTime) };
  }
}

/** Run a regression suite across multiple files */
export async function runRegressionSuite(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const files = params.files as Array<{ filename: string; data: string; subsong?: number }>;
  const playDurationMs = (params.playDurationMs as number) ?? 2000;
  const measureDurationMs = (params.measureDurationMs as number) ?? 1000;

  if (!files || !Array.isArray(files) || files.length === 0) {
    return { error: 'Missing required param: files (array of {filename, data, subsong?})' };
  }

  const results: Array<Record<string, unknown>> = [];
  let passed = 0;
  let failed = 0;
  const suiteStartTime = performance.now();

  for (const file of files) {
    const testResult = await runFormatTest({
      filename: file.filename,
      data: file.data,
      subsong: file.subsong ?? 0,
      playDurationMs,
      measureDurationMs,
    });
    results.push(testResult);
    if (testResult.pass) passed++;
    else failed++;

    // Brief pause between tests to let audio settle
    await new Promise(r => setTimeout(r, 500));
  }

  return {
    total: files.length,
    passed,
    failed,
    passRate: files.length > 0 ? `${Math.round((passed / files.length) * 100)}%` : '0%',
    totalTimeMs: Math.round(performance.now() - suiteStartTime),
    results,
  };
}

// ─── Export Tools ────────────────────────────────────────────────────────────

/**
 * Async export registry.
 * An export runs in the background (a capture is real time); callers poll with
 * the captureId. Stored on `window` so Vite HMR module reloads do not lose
 * in-flight exports.
 */
interface CaptureEntry {
  status: 'capturing' | 'done' | 'error';
  result?: import('../../lib/export/audioExportService').ExportAudioResult;
  error?: string;
  startedAt: number;
}
const _liveCaptures: Map<string, CaptureEntry> =
  (window as any).__devilboxLiveCaptures ??
  ((window as any).__devilboxLiveCaptures = new Map<string, CaptureEntry>());

// Chunk size MUST be a multiple of 3 so btoa() never emits mid-string padding.
// 8190 = 3 x 2730 - produces clean base64 with padding only at the very end.
async function blobToBase64(blob: Blob): Promise<{ b64: string; size: number }> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let b64 = '';
  for (let i = 0; i < bytes.length; i += 8190) {
    b64 += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190)));
  }
  return { b64, size: buf.byteLength };
}

const AUDIO_FORMATS = ['wav', 'mp3', 'flac', 'ogg'] as const;
function audioFormatParam(params: Record<string, unknown>): (typeof AUDIO_FORMATS)[number] {
  const f = (params.format as string | undefined)?.toLowerCase();
  return (AUDIO_FORMATS as readonly string[]).includes(f ?? '') ? (f as (typeof AUDIO_FORMATS)[number]) : 'wav';
}

/**
 * Export the song or one pattern as audio. Starts `exportAudio` (the one audio
 * export: the same call the Export panel makes) and returns a captureId; poll
 * with `export_wav(captureId)` or `patternIndex: -1` until status is "done".
 */
export async function exportWav(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const format = audioFormatParam(params);

    // Poll an in-progress export (patternIndex=-1 works with the existing MCP schema).
    const isPoll = params.captureId || (params.patternIndex as number) === -1;
    if (isPoll) {
      const captureId = (params.captureId as string | undefined);
      let entry: CaptureEntry | undefined;
      let foundId: string | undefined;
      if (captureId) {
        entry = _liveCaptures.get(captureId);
        foundId = captureId;
      } else {
        for (const [id, e] of _liveCaptures) {
          if (!entry || e.startedAt > entry.startedAt) { entry = e; foundId = id; }
        }
      }
      if (!entry || !foundId) {
        return { error: 'No pending capture found. Start one with export_wav/export_mp3 first.' };
      }
      if (entry.status === 'capturing') {
        const elapsed = ((Date.now() - entry.startedAt) / 1000).toFixed(1);
        return { ok: true, captureId: foundId, status: 'capturing', elapsedSec: +elapsed };
      }
      if (entry.status === 'error') {
        _liveCaptures.delete(foundId);
        return { error: entry.error ?? 'Capture failed' };
      }
      const done = entry.result!;
      _liveCaptures.delete(foundId);
      const { b64, size } = await blobToBase64(done.blob!);
      return {
        ok: true,
        captureId: foundId,
        status: 'done',
        method: done.method,
        scope: done.scope,
        format: done.format,
        mimeType: done.mimeType,
        durationSec: done.durationSec,
        sizeBytes: size,
        [`${done.format}Base64`]: b64,
      };
    }

    const scope = params.scope === 'pattern' ? 'pattern' : 'song';
    const { exportAudio, rawRenderMethod, NO_RAW_RENDER } = await import('../../lib/export/audioExportService');
    const method = params.raw === true ? await rawRenderMethod() : 'offline-or-live-capture'; // the finished result names the one used
    if (!method) return { error: NO_RAW_RENDER };
    const captureId = crypto.randomUUID();
    const entry: CaptureEntry = { status: 'capturing', startedAt: Date.now() };
    _liveCaptures.set(captureId, entry);

    // Fire-and-forget: the export runs in the background; the poll reads the result.
    exportAudio({
      scope,
      format,
      patternIndex: typeof params.patternIndex === 'number' ? params.patternIndex : undefined,
      kbps: typeof params.kbps === 'number' ? params.kbps : undefined,
      maxDurationSec: typeof params.maxDurationSec === 'number' ? params.maxDurationSec : undefined,
      unmuteAll: typeof params.unmuteAll === 'boolean' ? params.unmuteAll : undefined,
      raw: params.raw === true,
    })
      .then((result) => { entry.status = 'done'; entry.result = result; })
      .catch((err) => { entry.status = 'error'; entry.error = (err as Error).message; });

    const pollTool = format === 'mp3' ? 'export_mp3' : 'export_wav';
    return {
      ok: true,
      captureId,
      status: 'capturing',
      method,
      scope,
      format,
      instructions: `Poll with ${pollTool}(captureId: "${captureId}") until status is "done"`,
    };
  } catch (e) {
    return { error: `exportWav failed: ${(e as Error).message}` };
  }
}

/**
 * MP3 sibling of `exportWav`. Thin wrapper that sets `format: 'mp3'` and
 * forwards to the shared exportWav handler. Accepts an optional `kbps` param
 * (default 192; common values 128/192/320).
 */
export async function exportMp3(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  return exportWav({ ...params, format: 'mp3' });
}

/**
 * Export every channel as its own file via live-solo capture (`exportAudio`,
 * scope 'stems'). Real-time wall-clock is N x song duration. Returns when
 * every channel is done, with base64-encoded blobs per stem.
 */
export async function exportStems(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const format = audioFormatParam(params);
    const { exportAudio } = await import('../../lib/export/audioExportService');
    const { stems = [], method } = await exportAudio({
      scope: 'stems',
      format,
      kbps: typeof params.kbps === 'number' ? params.kbps : undefined,
    });

    const out: Array<Record<string, unknown>> = [];
    for (const s of stems) {
      const { b64, size } = await blobToBase64(s.blob);
      out.push({
        channelIndex: s.channelIndex,
        channelName: s.channelName,
        format: s.format,
        mimeType: s.blob.type,
        sizeBytes: size,
        [`${s.format}Base64`]: b64,
      });
    }
    return {
      ok: true,
      method,
      format,
      count: out.length,
      stems: out,
    };
  } catch (e) {
    return { error: `exportStems failed: ${(e as Error).message}` };
  }
}

/** Export pattern as formatted text */
export async function exportPatternText(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const patternIndex = params.patternIndex as number | undefined;
    const format = (params.format as string) || 'tracker'; // 'tracker' or 'csv'

    const tracker = useTrackerStore.getState();
    const idx = patternIndex ?? tracker.currentPatternIndex;
    const pattern = tracker.patterns[idx];
    if (!pattern) return { error: `Pattern ${idx} not found` };

    if (format === 'csv') {
      // CSV format: row, channel, note, instrument, volume, effectType, effectValue
      const lines: string[] = ['row,channel,note,instrument,volume,effectType,effectValue'];
      for (let row = 0; row < pattern.length; row++) {
        for (let ch = 0; ch < pattern.channels.length; ch++) {
          const cell = pattern.channels[ch].rows[row];
          if (cell.note || cell.instrument !== null || cell.volume !== 0 || cell.effTyp || cell.eff) {
            lines.push(`${row},${ch},${cell.note ?? 0},${cell.instrument ?? ''},${cell.volume ?? 0},${cell.effTyp ?? ''},${cell.eff ?? 0}`);
          }
        }
      }
      return { ok: true, patternIndex: idx, format: 'csv', lineCount: lines.length, text: lines.join('\n') };
    }

    // Use the existing render_pattern_text handler for tracker format
    const { renderPatternText } = await import('./readHandlers');
    const result = renderPatternText({ patternIndex: idx });
    return { ok: true, patternIndex: idx, format: 'tracker', ...result };
  } catch (e) {
    return { error: `exportPatternText failed: ${(e as Error).message}` };
  }
}

/** Export song/pattern to MIDI, returning base64-encoded MIDI data */
export async function exportMidi(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const scope = params.scope === 'song' ? 'song' : 'pattern';
    const { exportMidiFile } = await import('../../lib/export/moduleExportService');
    const result = await exportMidiFile({
      scope,
      patternIndex: typeof params.patternIndex === 'number' ? params.patternIndex : undefined,
    });
    const base64 = btoa(String.fromCharCode(...result.data));
    return {
      ok: true, scope, sizeBytes: result.data.byteLength, midiBase64: base64,
      ...(result.patternIndex !== undefined ? { patternIndex: result.patternIndex } : {}),
    };
  } catch (e) {
    return { error: `exportMidi failed: ${(e as Error).message}` };
  }
}

/** Export the loaded song to ProTracker MOD format, returning base64-encoded data */
export async function exportMod(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const format = ((params.format as string) ?? 'mod') as 'mod' | 'xm' | 'it' | 's3m';

    // The live song (edits included): the same input the Export panel uses.
    const { exportModuleFile } = await import('../../lib/export/moduleExportService');
    const result = await exportModuleFile({ format });

    const arrayBuf = await result.data.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    let binary = '';
    const CHUNK = 8192;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode(...Array.from(bytes.subarray(i, Math.min(i + CHUNK, bytes.length))));
    }
    const base64 = btoa(binary);

    return {
      ok: true,
      filename: result.filename,
      sizeBytes: arrayBuf.byteLength,
      warnings: result.warnings,
      modBase64: base64,
    };
  } catch (e) {
    return { error: `exportMod failed: ${(e as Error).message}` };
  }
}

/** Export the loaded song to its native format, returning base64-encoded data.
 *  Uses the same format-specific routing as the Export Dialog's "Native" tab. */
export async function exportNative(_params: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    // All dispatch (dedicated serializers + the layoutFormatId map + the chip-RAM
    // readback that captures live pattern edits + the raw fallback) lives in the
    // shared router, which takes the song live from the stores.
    const { useFormatStore } = await import('../../stores/useFormatStore');
    const fmt = useFormatStore.getState();
    const trackerState = useTrackerStore.getState();

    if (trackerState.patterns.length === 0) return { error: 'No song loaded' };

    // The song from the stores (null): the replayer's copy is only rebuilt when
    // playback starts, so an edit made since the last play was missing.
    const { exportNativeFile } = await import('../../lib/export/moduleExportService');
    const result = await exportNativeFile();

    if (!result) {
      return { error: `No native exporter available. editorMode="${fmt.editorMode}" hasUadeFileData=${!!fmt.uadeEditableFileData} uadeFileName="${fmt.uadeEditableFileName || ''}"` };
    }

    const toBase64 = (bytes: Uint8Array): string => {
      let binary = '';
      const CHUNK = 8192;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...Array.from(bytes.subarray(i, Math.min(i + CHUNK, bytes.length))));
      }
      return btoa(binary);
    };

    const base64 = toBase64(result.data);
    const companions = result.companions?.map((c) => ({
      name: c.name,
      sizeBytes: c.data.byteLength,
      base64: toBase64(c.data),
    }));

    return {
      ok: true,
      // The written file's own type (MaxTrax keeps sourceFormat 'MOD' for note math but writes MXTX bytes).
      format: result.filename.split('.').pop()?.toUpperCase() ?? fmt.editorMode,
      filename: result.filename,
      sizeBytes: result.data.byteLength,
      warnings: result.warnings,
      nativeBase64: base64,
      ...(companions && companions.length > 0 ? { companions } : {}),
    };
  } catch (e) {
    return { error: `exportNative failed: ${(e as Error).message}` };
  }
}

/** The live song as a bootable Amiga disk (base64), through the same code as the Export dialog. */
export async function exportAdf(_params: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    if (useTrackerStore.getState().patterns.length === 0) return { error: 'No song loaded' };
    const { exportLiveSongAdf } = await import('../../lib/export/amiga/adfExport');
    const r = await exportLiveSongAdf();
    if (!r) return { error: 'No native exporter available for this format' };
    let binary = '';
    for (let i = 0; i < r.data.length; i += 8192) binary += String.fromCharCode(...Array.from(r.data.subarray(i, i + 8192)));
    return { ok: true, filename: r.filename, sizeBytes: r.data.byteLength, template: r.template, machine: r.machine, warnings: r.warnings, adfBase64: btoa(binary) };
  } catch (e) {
    return { error: `exportAdf failed: ${(e as Error).message}` };
  }
}

/** Run synth tests and return results — used by the format-status test report page */
export async function runSynthTests(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const suite = (params.suite as string) ?? 'all';
  const timeout = (params.timeout as number) ?? 5000;

  try {
    let summary;
    if (suite === 'tone') {
      summary = await testToneSynths();
    } else if (suite === 'custom') {
      summary = await testCustomSynths();
    } else if (suite === 'furnace') {
      summary = await testFurnaceSynths();
    } else if (suite === 'mame') {
      const startIndex = (params.startIndex as number) ?? 0;
      const batchSize = (params.batchSize as number) ?? 0;
      summary = await testMAMESynths(startIndex, batchSize);
    } else {
      summary = await testAllSynths({ timeout, verbose: false });
    }
    return { ok: true, suite, ...summary };
  } catch (e) {
    return { error: `runSynthTests failed: ${(e as Error).message}` };
  }
}

export function clearConsoleErrors(): Record<string, unknown> {
  clearConsoleEntries();
  return { ok: true };
}

/**
 * Evaluate arbitrary JavaScript in the browser context.
 * Returns the JSON-serializable result.
 * Used for debugging — e.g., reading localStorage after a page crash.
 */
export async function evaluateScript(params: Record<string, unknown>): Promise<unknown> {
  const code = params.code as string;
  if (!code) return { error: 'Missing code param' };
  try {
    // eslint-disable-next-line no-eval
    const value: unknown = (0, eval)(code);
    // Await a promise, so an async probe returns its value instead of the
    // `{}` a Promise serialises to.
    const result = value instanceof Promise ? await value : value;
    return { result };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Label an instrument of the loaded song (drums / bass / lead / harmony / fx); role null clears it. */
export async function setInstrumentLabel(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = params.id as number;
  const role = params.role as string | null;
  const drumPart = params.drumPart as string | undefined;
  const ROLES = ['drums', 'bass', 'lead', 'harmony', 'fx'];
  if (typeof id !== 'number') return { error: 'id required' };
  if (role !== null && !ROLES.includes(role)) return { error: `role must be one of ${ROLES.join(', ')} or null` };
  const { useProjectStore } = await import('../../stores/useProjectStore');
  const { useInstrumentLabelStore, songLabelKey } = await import('../../stores/useInstrumentLabelStore');
  const songKey = songLabelKey(useProjectStore.getState().metadata?.name, useInstrumentStore.getState().instruments.length);
  useInstrumentLabelStore.getState().setLabel(songKey, id, role ? { role: role as never, ...(drumPart ? { drumPart: drumPart as never } : {}) } : null);
  return { ok: true, songKey, id, label: role ? { role, drumPart } : null };
}
