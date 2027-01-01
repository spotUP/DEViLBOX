/**
 * Instrument Store - Instrument Bank & Preset Management
 */

import { followEditedInstrument } from '@engine/wholeSongKeyboard/heldKeyEdits';
import { isTd3LegatoSynth } from '@/engine/td3Step';
import { isSelfSavedSunVoxPatch } from '@/engine/sunvox-modular/selfSavedPatches';
import { setbfreeConfigFromNativeValues } from '@engine/setbfree/SetBfreeSynth';
import { SETBFREE_NATIVE_FACTORY_PRESETS } from '@engine/setbfree/setbfreeNativePresets';
import { calfMonoConfigFromNativeValues } from '@engine/calf-mono/CalfMonoSynth';
import { CALFMONO_NATIVE_FACTORY_PRESETS } from '@engine/calf-mono/calfMonoNativePresets';
import { talConfigFromNativeValues } from '@engine/tal-noizemaker/TalNoizeMakerSynth';
import { TAL_NATIVE_FACTORY_PRESETS } from '@engine/tal-noizemaker/talNativePresets';
import { fromPresetConfig, slotFieldsOf } from '@/lib/presets/presetConfig';
import { adoptCz101TonesFrom } from './cz101UserPatches';
import { findNextId, releaseAllNumbers, releaseNumbers, revokeUrl } from './instrumentNumbers';
import { classifySampleEdit, propagateSampleEditToSong } from '@/lib/song/sampleEdit';
import { keepAcrossHmr } from '@/lib/dev/keepAcrossHmr';
import { markInstrumentEdited } from '@/lib/song/gridBaseline';
import { create } from 'zustand';
import { ownInstrument } from '@/lib/persistence/migrations/ownPlugins';
import { immer } from 'zustand/middleware/immer';
import type {
  InstrumentConfig,
  InstrumentPreset,
  EffectConfig,
  FurnaceConfig,
  DeepPartial,
} from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';
import { isDevilboxSynth } from '@typedefs/synth';
import { createBatchedSet } from '@/utils/batchedSet';
import {
  DEFAULT_ENVELOPE,
  DEFAULT_OSCILLATOR,
  DEFAULT_FILTER,
  DEFAULT_TB303,
  DEFAULT_DUB_SIREN,
  DEFAULT_SPACE_LASER,
  DEFAULT_V2,
  DEFAULT_SYNARE,
  DEFAULT_REBIRTH303,
  DEFAULT_REBIRTH808,
  DEFAULT_REBIRTH909,
  DEFAULT_BUZZMACHINE,
} from '@typedefs/instrument';
import type { SynthType, GranularConfig, GTUltraConfig } from '@typedefs/instrument';
import type { FurnaceModuleSample, Pattern } from '@/types/tracker';
import { furnaceVoicePcm } from '@engine/furnace-dispatch/userSampleWav';
import { furnaceSliceMemoryRefusal } from './instrument/furnaceSliceMemory';

import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { getToneEngine } from '@engine/ToneEngine';
import { pushGTUltraInstrument } from './useGTUltraStore';
import { getDevilboxAudioContext } from '@utils/audio-context';
import { touchesToneVoice } from '@engine/tone/toneSynthKnobs';
import { polySynthPatch } from '@/constants/polySynthPatch';
import { waveSabrePatchOf } from '@engine/wavesabre/waveSabreVariant';
import { dx7SysexFromBase64 } from '@engine/dx7/dx7sysex';
import { peekTrackerReplayer } from '@engine/TrackerReplayer';
import { shareSidSpeed } from '@engine/sidSongSpeed';
import { getAutomationPlayer } from '@engine/AutomationPlayer';
import { overHeldLanes } from '@engine/automation/instrumentFxLanePlayback';
import { startModulation } from '@engine/modulation/modulationRuntime';
import { knobValue } from '@/midi/performance/parameterRouter';
import * as OpenMPTEditBridge from '@engine/libopenmpt/OpenMPTEditBridge';
import { recognizeCinter4Instruments } from '@engine/cinter4/cinter4Recognize';
import { getFormatStoreRefOrNull, getTrackerStoreRef, registerInstrumentStore } from './storeAccess';
import { applyWavesampleIdMap } from '@engine/musicline/wavesampleCleanup';
import { isSynthAllowed, formatDisplayName } from '@/lib/formats/EditableFormatRegistry';
import { instrumentLockFormatId, instrumentNameLimit, capInstrumentName, type SongCapabilityInput } from '@/lib/formats/songCapabilities';
import { notify } from './useNotificationStore';
import { checkFormatViolation, getActiveFormatLimits, isViolationConfirmed } from '@/lib/formatCompatibility';
import { FurnaceParser } from '@/lib/import/formats/FurnaceParser';
import { deepMerge, ensureCompleteInstrumentConfig } from '@/lib/migration';
import { getDefaultSonixParams } from '@engine/sonix/sonixInstrument';
import { bufferToWav } from '@/utils/audio/SampleProcessing';
import { arrayBufferToBase64 } from '@/lib/import/InstrumentConverter';
import { withoutBlobPrints } from '@/lib/song/bakedPrint';
import { xmNoteToToneJS } from '@/lib/xmConversions';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import { lemusTableOf } from '@engine/lemus/lemusMachines';

/** A packaged synth, or a lemus machine that is no package yet */
const packageTableOf = (synthType: string | undefined) => SynthRegistry.packageOf(synthType) ?? lemusTableOf(synthType);

/** `updates` with what a preset of a packaged synth or lemus machine leaves open taken from the instrument: a recorded sequence, say. */
export function withOpenSettingsKept<U extends { synthType?: SynthType }>(instrument: InstrumentConfig | undefined, updates: U): U {
  const synthType = updates.synthType ?? instrument?.synthType;
  const table = packageTableOf(synthType);
  const settings = table && (updates as Record<string, unknown>)[table.configKey];
  if (!settings || !table.mergeConfig) return updates;
  const current = instrument?.synthType === synthType ? (instrument as unknown as Record<string, unknown>)[table.configKey] : undefined;
  return { ...updates, [table.configKey]: table.mergeConfig(current, settings) };
}

/** The DX7 live-edit surface used by the store: every method is optional because older builds lack some. */
interface DX7LiveSynth {
  loadSysex?: unknown;
  loadVcedPreset?: (name: string) => void;
  loadVoiceSysex?: (bytes: Uint8Array) => void;
  setVcedParam?: (param: number, value: number) => void;
  loadLibraryBank?: (bank: string, program: number) => void;
  loadPatchBank?: (file: string, program: number) => void;
  selectVoice?: (program: number) => void;
  constructor: { getPatchManifest?: () => { banks?: Array<{ file: string }> } | undefined };
}

// Extracted helper modules
import {
  processSampleReverse,
  processSampleNormalize,
  processSampleInvertLoop,
  computeSliceRemoval,
  buildSlicedInstruments,
  buildFurnaceSlicedInstruments,
  buildDrumKitFromSlices,
} from './instrument/sampleOperations';
import { buildFurnaceDrumKit } from './instrument/furnaceDrumKit';
import { freeSampleSlots, sampleSlotLimit, sampleSlotLimitNow, sampleSlotRefusal, takeSampleSlot } from '@engine/libopenmpt/sampleSlots';
import {
  createEffectFromConfig,
  removeEffectFromList,
  reorderEffectsList,
  applyEffectUpdates,
  withUniqueEffectIds,
} from './instrument/effectsChainOps';
import {
  getInitialConfig,
  buildPreset,
  createDefaultInstrument,
} from './instrument/presetOps';
import { applySynthTypeDefaults, dropWaveSabreStartVolume } from './instrument/synthTypeDefaults';
import { getChipSynthDef } from '@constants/chipParameters';
import { PATCH_KNOB_SYNTHS, withPatchReplaced, type PatchEdits } from '@engine/vstbridge/patchKnobs';
import { SURGE_KEPT_VALUES, surgeResetValues, surgeStartsOnOldValues, withoutStaleSurgeKnobs } from '@engine/vstbridge/surgePreset';

/** Panels that write config.parameters and take one key at a time through setParam, without a chip definition. */
const SET_PARAM_PANEL_SYNTHS: ReadonlySet<string> = new Set(['D50', 'VFX', 'MAMEVFX', 'MAMEDOC']);
/** Bridge synths that keep their knobs in config.parameters (configKey in engine/vstbridge/synth-registry.ts). */
const BRIDGE_PARAMETER_SYNTHS = new Set(['Helm', 'Sorcer', 'OBXf', 'TonewheelOrgan', 'Melodica']);

/**
 * Revoke blob URLs from an instrument's sample to prevent memory leaks.
 * Must be called before deleting, unbaking, or re-baking an instrument.
 */
function revokeInstrumentSampleUrls(sample: InstrumentConfig['sample']) {
  if (!sample) return;
  if (sample.url) {
    revokeUrl(sample.url);
  }
  if (sample.multiMap) {
    Object.values(sample.multiMap).forEach(url => revokeUrl(url));
  }
}

/**
 * Track instruments currently being baked to prevent concurrent bakes.
 */
const bakingInstruments = new Set<number>();
/** The octave a selected instrument's defaultOctave put in place, and the one it replaced. */
let instrumentOctave: { forced: number; before: number } | null = null;

/**
 * Nudge the WASM-engine re-export (debounced) after an instrument add/delete/edit. For
 * Cinter4 songs this recompiles → .cinter4, refreshing the Shrinkler-size readout and
 * WASM playback so instrument changes reflect like pattern edits do. No-op for formats
 * without a live re-export (the debounce checks sourceFormat internally). Lazy-imported
 * to avoid a static cycle with useTrackerStore.
 */

/**
 * Stop the engine synths of instruments that left the store. Without this the
 * synth instances (one per channel for per-channel synths) keep running: five
 * orphaned DX7 worklets starved the audio thread and the song played silent.
 */
function disposeEngineInstruments(ids: number[]): void {
  releaseNumbers(ids);
  if (ids.length === 0) return;
  try {
    const engine = getToneEngine();
    for (const id of ids) engine.disposeInstrument(id);
  } catch (error) {
    console.warn('[InstrumentStore] Could not dispose engine instruments:', error);
  }
}

function triggerWasmReexport(): void {
  void import('./useTrackerStore').then((m) => m.debouncedWasmEngineReexport(true)).catch(() => { /* store not ready */ });
}

/**
 * Identity of the loaded format, the same fields useSongCapabilities resolves, so the store refuses
 * what the UI greys out. Read late-bound: useFormatStore imports this store, a static import would cycle.
 */
function loadedFormat(): SongCapabilityInput {
  const f = getFormatStoreRefOrNull()?.getState() as
    { activeFormatId?: string | null; editorMode?: string | null; songFormat?: string | null; songSourceFormat?: string | null; c64SidFileData?: unknown; projectDocument?: boolean } | undefined;
  return {
    activeFormatId: f?.activeFormatId, editorMode: f?.editorMode, songFormat: f?.songFormat, sourceFormat: f?.songSourceFormat,
    hasRawSid: f?.c64SidFileData != null, projectDocument: f?.projectDocument,
  };
}

/** The .v2m exporter writes the V2 patches of its song, so the next play and the save carry the edit. */
function markV2mPatchEdit(updates: { v2?: unknown }): void {
  const loaded = getFormatStoreRefOrNull()?.getState() as { v2mFileData?: ArrayBuffer | null } | undefined;
  if (updates.v2 && loaded?.v2mFileData) markInstrumentEdited();
}

/** So does the OctaMED exporter, for the synth instruments of the opened module. */
function markMedSynthEdit(updates: { octamed?: unknown }): void {
  const loaded = getFormatStoreRefOrNull()?.getState() as { uadePatternLayout?: { formatId?: string } | null } | undefined;
  if (updates.octamed && /^(med_|mmdc)/.test(loaded?.uadePatternLayout?.formatId ?? '')) markInstrumentEdited();
}

/** A new or changed instrument name as the loaded format can store it. Loaded names never pass here. */
function capName(name: string): string {
  return capInstrumentName(name, instrumentNameLimit(loadedFormat()));
}

/** Format instrument lock (N14). Null = the synth type may be created now; else the full-English reason. */
export function synthRefusal(synthType: SynthType): string | null {
  const formatId = instrumentLockFormatId(loadedFormat());
  if (isSynthAllowed(formatId, synthType)) return null;
  return `${formatDisplayName(formatId as string)} cannot hold ${synthType} instruments. Only the instrument types of this format can be added.`;
}

/** Refuse (with a visible warning) a synth type the loaded format cannot hold. Called from every store entry that creates or retypes an instrument. */
function refuseSynth(synthType: SynthType | undefined): boolean {
  if (!synthType) return false;
  const reason = synthRefusal(synthType);
  if (reason) notify.warning(reason);
  return reason !== null;
}

/** Re-export for backward compat (called from TrackerReplayer.loadSong) */
export { resetFormatViolations as resetFormatCompatFlag } from '@/lib/formatCompatibility';


interface InstrumentStore {
  // State
  instruments: InstrumentConfig[];
  currentInstrumentId: number | null;
  currentInstrument: InstrumentConfig | null;
  previewInstrument: InstrumentConfig | null; // For modal previews (EditInstrumentModal)
  presets: InstrumentPreset[];
  /** Monotonically increasing counter — bumps on every loadInstruments() call.
   *  Used by usePatternPlayback to re-fire when a full instrument reload arrives
   *  (deferred via queueMicrotask) without re-firing on individual edits. */
  instrumentLoadVersion: number;

  // Actions
  setCurrentInstrument: (id: number) => void;
  setPreviewInstrument: (instrument: InstrumentConfig | null) => void;
  getInstrument: (id: number) => InstrumentConfig | undefined;
  /** `replace`: the updates are the whole instrument, so its blocks replace and do not merge (applyPreset). */
  updateInstrument: (id: number, updates: DeepPartial<InstrumentConfig>, replace?: boolean) => void;
  /** Puts a stored preset (usePresetStore) on the instrument in place of its sound: nothing of the sound before it stays. */
  applyPreset: (id: number, preset: DeepPartial<InstrumentConfig>) => void;
  /** Realtime update for continuous controls (knobs/faders). Sends param changes
   *  to the audio engine immediately and batches the Zustand store write to avoid
   *  React re-render cascades that starve the audio worklet. */
  updateInstrumentRealtime: (id: number, updates: DeepPartial<InstrumentConfig>) => void;
  /** Writes the updateInstrumentRealtime edits that still wait for their frame, for a reader that needs them now. */
  flushRealtimeEdits: () => void;
  createInstrument: (config?: DeepPartial<InstrumentConfig>) => number;
  /** Adds the instrument; returns the id it took, or undefined when it was refused (synth not allowed, no free sample slot). */
  addInstrument: (config: InstrumentConfig) => number | undefined;
  deleteInstrument: (id: number) => void;
  /**
   * Remove instruments and renumber the rest 1..N in list order. The MusicLine
   * exporter numbers cells by the instrument's position, so a removed
   * wavesample must close its gap (ledger F35). Keeps at least one instrument;
   * the caller remaps the pattern cells first.
   */
  removeInstrumentsRenumbered: (ids: number[]) => void;
  /**
   * Move an instrument one place up or down the list: it swaps numbers with its
   * neighbour and every pattern cell follows, so the song sounds the same
   * (Furnace INS_LIST_MOVE_UP / MOVE_DOWN).
   */
  moveInstrument: (id: number, direction: 'up' | 'down') => void;
  cloneInstrument: (id: number) => number;
    resetInstrument: (id: number) => void;
    bakeInstrument: (id: number, bakeType?: 'lite' | 'pro') => Promise<void>;
    unbakeInstrument: (id: number) => void;
    autoBakeInstruments: () => Promise<void>;
    // Effects
  
  addEffectConfig: (instrumentId: number, effect: Omit<EffectConfig, 'id'>) => void;  // For unified effects system
  removeEffect: (instrumentId: number, effectId: string) => void;
  updateEffect: (instrumentId: number, effectId: string, updates: Partial<EffectConfig>) => void;
  reorderEffects: (instrumentId: number, fromIndex: number, toIndex: number) => void;

  // Presets
  loadPreset: (preset: InstrumentPreset, targetInstrumentId: number) => void;
  saveAsPreset: (instrumentId: number, name: string, category: InstrumentPreset['category']) => void;

  // Import
  loadInstruments: (instruments: InstrumentConfig[], options?: { skipPreload?: boolean; sourceSong?: string }) => void;
  /** Parse a .fui. With targetId the patch replaces that instrument's Furnace config in place; without it a new instrument is added. */
  loadFurnaceInstrument: (buffer: ArrayBuffer, targetId?: number) => void;
  /** Parse a .dmp. Same targetId semantics as loadFurnaceInstrument. */

  // Transformation (MOD/XM import)
  transformInstrument: (
    instrumentId: number,
    targetSynthType: InstrumentConfig['synthType'],
    mappingStrategy: 'analyze' | 'default'
  ) => void;
  revertToSample: (instrumentId: number) => void;

  // Destructive Editing
  reverseSample: (instrumentId: number) => Promise<void>;
  normalizeSample: (instrumentId: number) => Promise<void>;
  invertLoopSample: (instrumentId: number) => Promise<void>;
  updateSampleBuffer: (instrumentId: number, audioBuffer: AudioBuffer) => Promise<void>;

  // Beat Slicer
  removeSlice: (instrumentId: number, sliceId: string) => void;
  /** Slice instruments holding each slice's own audio; `reverse` stores the slice reversed. */
  createSlicedInstruments: (sourceId: number, slices: BeatSlice[], namePrefix?: string, reverse?: boolean) => Promise<number[]>;
  createDrumKitFromSlices: (sourceId: number, slices: BeatSlice[], namePrefix?: string) => Promise<number | null>;

  // Reset to initial state
  reset: () => void;
}


/**
 * Scan patterns for unique notes used by a specific instrument
 */
function getUniqueNotesForInstrument(patterns: Array<{ channels: Array<{ rows: Array<{ instrument: number; note: number }> }> }>, instrumentId: number): string[] {
  const used = new Set<number>();
  patterns.forEach(pattern => {
    pattern.channels.forEach(channel => {
      channel.rows.forEach(cell => {
        if (cell.instrument === instrumentId) used.add(cell.note);
      });
    });
  });
  // Tone's own spelling ("C4"): it reads the tracker's "C-4" as octave -4
  return [...used].sort((a, b) => a - b).map(xmNoteToToneJS).filter((note) => note !== null);
}

/**
 * Print a synth for a baked sampler: one C4 (Lite), or every note the song plays with it (Pro; a C4 when it plays none).
 * Undefined when the synth runs in its own live engine and `live` is false: only a real-time recording can print it.
 */
async function printInstrument(config: InstrumentConfig, bakeType: 'lite' | 'pro', live: boolean): Promise<{ url: string; multiMap?: Record<string, string> } | undefined> {
  const engine = getToneEngine();
  const loaded = engine.getInstrument(config.id, config);
  const isLiveSynth = !!loaded && isDevilboxSynth(loaded);
  if (isLiveSynth && !live) return undefined;

  const print = async (note: string): Promise<string> => {
    const buffer = isLiveSynth
      ? await engine.liveBakeInstrument(config.id, config, 4, note)
      : await engine.bakeInstrument(config, 2, note);
    // The sampler applies the instrument volume and its own offset when it plays, so take both out of the print.
    const gain = Math.pow(10, -getNormalizedVolume('Sampler', config.volume) / 20);
    const level = Number.isFinite(gain) ? gain : 1;
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).map((v) => v * level));
    const wav = bufferToWav({
      numberOfChannels: channels.length, sampleRate: buffer.sampleRate, length: buffer.length, getChannelData: (c) => channels[c],
    }, channels.some((channel) => channel.some((v) => Math.abs(v) > 1))); // a loud print (hi-hats) would clip in 16 bits
    // A recording cannot be made again on load, so its audio goes into the song; the others are printed anew.
    return isLiveSynth
      ? `data:audio/wav;base64,${arrayBufferToBase64(wav)}`
      : URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  };

  if (bakeType === 'lite') return { url: await print('C4') };
  const { useTrackerStore } = await import('./useTrackerStore');
  const used = getUniqueNotesForInstrument(useTrackerStore.getState().patterns, config.id);
  const multiMap: Record<string, string> = {};
  for (const note of used.length > 0 ? used : ['C4']) multiMap[note] = await print(note);
  if (used.length === 0 && live) {
    notify.warning(`No pattern plays "${config.name}", so Bake Pro printed only the note C-4. Bake again after you add notes.`);
  }
  return { url: '', multiMap };
}

/** A slice source's audio: its stored bytes (a file dropped on the app keeps only these, url ''), else its url. */
/**
 * Where a slice source's audio lives, in the order the engine plays it (ToneEngine, sampler.ts): the
 * sample's bytes, sample.url, else the legacy parameters.sampleUrl the Sample Editor and Beat Slicer
 * also read. Undefined when the instrument has none.
 */
function sliceSourceAudio(inst: InstrumentConfig | undefined): ArrayBuffer | string | undefined {
  if (inst?.sample?.audioBuffer && inst.sample.audioBuffer.byteLength > 0) return inst.sample.audioBuffer;
  const url = inst?.sample?.url || (inst?.parameters as { sampleUrl?: unknown } | undefined)?.sampleUrl;
  return typeof url === 'string' && url ? url : undefined;
}

async function sliceSourceBytes(audio: ArrayBuffer | string): Promise<ArrayBuffer> {
  return typeof audio === 'string' ? (await fetch(audio)).arrayBuffer() : audio;
}

/**
 * The source audio Slice-to-instruments decodes, for callers with no Sample Editor open (MCP
 * slice_instrument). Null when the instrument has no sample. The stored bytes are copied because
 * decodeAudioData detaches the buffer it is given.
 */
export async function decodeSliceSource(inst: InstrumentConfig | undefined): Promise<AudioBuffer | null> {
  const audio = sliceSourceAudio(inst);
  if (!audio) return null;
  const bytes = await sliceSourceBytes(audio);
  return getToneEngine().decodeAudioData(typeof audio === 'string' ? bytes : bytes.slice(0));
}

/** Way out shown when slice instruments do not fit the 128 instrument ids (every slice path). */
const SLICE_ID_WAY_OUT = 'Use fewer slices or delete unused instruments.';

/**
 * `count` new instrument ids, all or none: shows one error and returns undefined when they do not
 * fit the 128 ids. `wayOut`: the sentence telling the user what to do instead, appended when given.
 */
function takeNewIds(existingIds: readonly number[], count: number, wayOut?: string): number[] | undefined {
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    const id = findNextId([...existingIds, ...ids]);
    if (id === undefined) {
      const text = instrumentIdRefusal(existingIds, count);
      notify.error(wayOut ? `${text} ${wayOut}` : text);
      return undefined;
    }
    ids.push(id);
  }
  return ids;
}

/**
 * `count` ids for new slice sample instruments, all or none. A song with a sample slot limit (a
 * loaded MOD/S3M...) gives only its empty slots: a slot past the limit is silent in the song and
 * lost on save. Otherwise new ids. On refusal shows one error with the numbers and the way out.
 */
async function takeSliceIds(instruments: readonly InstrumentConfig[], count: number): Promise<number[] | undefined> {
  const slotLimit = await sampleSlotLimit();
  if (slotLimit === null) return takeNewIds(instruments.map((i) => i.id), count, SLICE_ID_WAY_OUT);
  const free = freeSampleSlots(instruments, slotLimit);
  if (free.length >= count) return free.slice(0, count);
  notify.error(sampleSlotRefusal(slotLimit, free.length, count, 'Use fewer slices or a song format with more slots.'));
  return undefined;
}

/**
 * Puts each made instrument at its id: a reused empty slot is replaced (keeping its name text: MOD
 * sample names are often messages), any other id is appended. Returns the reused ids.
 */
function placeInSlots(instruments: InstrumentConfig[], made: readonly InstrumentConfig[]): number[] {
  const reused: number[] = [];
  for (const inst of made) {
    const at = instruments.findIndex((i) => i.id === inst.id);
    if (at < 0) { instruments.push(inst); continue; }
    const name = instruments[at].name;
    instruments[at] = name?.trim() ? { ...inst, name } : inst;
    reused.push(inst.id);
  }
  return reused;
}

/** The refusal notice when `needed` new instruments do not fit the 128 instrument ids. */
function instrumentIdRefusal(existingIds: readonly number[], needed: number): string {
  const free = 128 - new Set(existingIds.filter((id) => id >= 1 && id <= 128)).size;
  return `Not enough empty instrument slots: ${free} free of 128, ${needed} needed. Nothing was created.`;
}

/** Every instrument that is monophonic by nature (auto-sets `monophonic`). */
const MONO_SYNTH_TYPES = new Set([
  // Tone.js monophonic synths
  'MonoSynth', 'DuoSynth',
  // Acid/bass synths
  'TB303', 'Buzz3o3', 'DB303',
  // Simple monophonic synths
  'DubSiren', 'SpaceLaser', 'Synare', 'ReRebirth303',
  // Speech synthesis chips (single voice)
  'MAMEMEA8000', 'MAMETMS5220', 'MAMESP0250', 'MAMEVotrax',
  'Sam', 'Narrator', 'V2Speech',
  // Single-voice generator chips
  'MAMECM3394', 'MAMETMS36XX', 'MAMESN76477',
  'MAMEUPD931', 'MAMEUPD933',
]);

/** Ids of the effects on every instrument but `id`: a chain that lands on `id` must not share one. */
const effectIdsBeside = (instruments: readonly InstrumentConfig[], id: number): Set<string> =>
  new Set(instruments.filter((i) => i.id !== id).flatMap((i) => (i.effects ?? []).map((e) => e.id)));

/**
 * A complete instrument config from a partial one: defaults merged in,
 * irrelevant sub-configs stripped, from-scratch Sonix params seeded, the
 * monophonic flag set. Pure - createInstrument stores it; a loader building
 * a whole song (applySong) collects them.
 */
export function buildInstrumentConfig(id: number, config?: DeepPartial<InstrumentConfig>): InstrumentConfig {
  const defaultInst = createDefaultInstrument(id);
  // Use deepMerge to properly merge partial config into default
  const newInstrument: InstrumentConfig = config
    ? deepMerge(defaultInst, config as Partial<InstrumentConfig>)
    : defaultInst;

  // Ensure ID is correct (deepMerge might have overwritten it if config had id)
  newInstrument.id = id;

  // Strip irrelevant synth sub-configs to prevent stale data from
  // interfering with persistence (e.g., tb303 config on a Sampler instrument
  // would cause loadInstruments migration confusion)
  if (newInstrument.synthType && newInstrument.synthType !== 'TB303' && newInstrument.synthType !== 'Buzz3o3' && newInstrument.synthType !== 'Buzz3o3DF') {
    delete newInstrument.tb303;
  }
  // Strip sample config from non-sample instruments
  if (newInstrument.synthType && newInstrument.synthType !== 'Sampler' && newInstrument.synthType !== 'Player') {
    delete newInstrument.sample;
  }

  // Seed Sonix synth params for a from-scratch SonixSynth so the editor opens
  // populated and the voice is audible (the WASM->store bridge only fills these
  // from a loaded song). Covers every creation path, not just the type switcher.
  if (newInstrument.synthType === 'SonixSynth'
    && !(newInstrument.parameters as Record<string, unknown> | undefined)?.sonix) {
    newInstrument.type = 'synth';
    newInstrument.parameters = {
      ...(newInstrument.parameters as Record<string, unknown> | undefined),
      sonixIndex: 0,
      sonix: getDefaultSonixParams(),
    };
  }

  // Every Furnace chip instrument carries a chip patch: the engine uploads an
  // instrument to the chip only when `furnace` is present, and the editor reads
  // it. The caller's fields win; the chip default fills what the caller left
  // out, operator by operator. Covers every creation path (the type switcher
  // seeds its own), so an instrument created with only a name and a type plays
  // the chip's default voice instead of nothing.
  if (newInstrument.synthType?.startsWith('Furnace')) {
    const chipDefault = getDefaultFurnaceConfig(newInstrument.synthType);
    const given = newInstrument.furnace as Partial<FurnaceConfig> | undefined;
    // A saved SID3 patch without a record stays as it is: the default's voice must not start to play in it.
    const keepAsSaved = chipDefault?.sid3 && given && !given.sid3;
    if (chipDefault && !keepAsSaved) {
      const operators = given?.operators
        ? given.operators.map((op, i) => ({ ...(chipDefault.operators[i] ?? chipDefault.operators[0]), ...op }))
        : chipDefault.operators;
      newInstrument.furnace = { ...chipDefault, ...given, operators };
      // A saved ESFM patch without the block plays on the chip's own routing: the default's must not retune it.
      if (given?.operators && !given.esfm) delete newInstrument.furnace.esfm;
    }
  }

  // Auto-set monophonic flag for synths that are inherently monophonic
  // Only set if not explicitly specified in config
  if (config?.monophonic === undefined) {
    if (newInstrument.synthType && MONO_SYNTH_TYPES.has(newInstrument.synthType)) {
      newInstrument.monophonic = true;
    }
  }
  return newInstrument;
}

/** Format config blocks of the WASM format synths: an edit to one is pushed to the running voice. */
const WASM_FORMAT_CONFIG_KEYS = new Set([
  'jamCracker', 'fc', 'soundMon', 'sidMon', 'digMug', 'deltaMusic1', 'deltaMusic2', 'fred', 'tfmx',
  'sonicArranger', 'hippelCoso', 'hippelSt', 'robHubbard', 'davidWhittaker', 'octamed', 'sidmon1', 'futurePlayer', 'steveTurner',
]);

/** Result of routeEngineUpdate: 'done' = live engine handled it, no rebuild; 'continue' = engine updated live
 *  but updateInstrument still runs its invalidation/replayer-sync step; null = no live route (rebuild or no-op). */
type EngineRoute = 'done' | 'continue' | null;

/** The dub bus voices that are also instruments, and the config key each reads. */
const DUB_DERIVED_CONFIG_KEYS: Partial<Record<InstrumentConfig['synthType'], 'oscBass' | 'crushBass' | 'sonarPing' | 'radioRiser' | 'subSwell'>> = {
  OscBass: 'oscBass', CrushBass: 'crushBass', SonarPing: 'sonarPing', RadioRiser: 'radioRiser', SubSwell: 'subSwell',
};

/** The drums whose running voice takes every panel knob; the others start again. */
const LIVE_DRUMS: ReadonlySet<string> = new Set(['kick', 'snare', 'hihat', 'clap']);
/** What a running grain player follows; any other granular change starts it again. */
const LIVE_GRANULAR: ReadonlySet<string> = new Set(['grainSize', 'grainOverlap', 'detune']);

const onlyGrainsChanged = (now: GranularConfig, before: GranularConfig | undefined): boolean =>
  (Object.keys(now) as Array<keyof GranularConfig>).every(
    (key) => LIVE_GRANULAR.has(key) || JSON.stringify(now[key]) === JSON.stringify(before?.[key]),
  );

const isSampleInstrument = (inst: Pick<InstrumentConfig, 'synthType'>): boolean => inst.synthType === 'Sampler' || inst.synthType === 'Player';

/**
 * Before an edit of a sample instrument is stored: remember the volume it loaded with, which its
 * notes and the song's engine are trimmed against, and that its fades are the user's.
 */
function noteSampleEdit(inst: InstrumentConfig, updates: DeepPartial<InstrumentConfig>): void {
  if (!isSampleInstrument(inst) || updates.sample || updates.name || updates.synthType) return;
  if (updates.volume !== undefined && updates.volume !== inst.volume && inst.metadata?.loadedVolume === undefined) {
    inst.metadata = { ...inst.metadata, loadedVolume: inst.volume };
  }
  if (updates.envelope && !inst.metadata?.keyEnvelope) inst.metadata = { ...inst.metadata, keyEnvelope: true };
}

/** A moved sample volume also reaches the notes the song's own engine sounds. */
function moveSongVolume(inst: InstrumentConfig): void {
  if (!isSampleInstrument(inst) || inst.metadata?.loadedVolume === undefined) return;
  void import('@/engine/instrumentSongVolume')
    .then((m) => m.moveInstrumentSongVolume(inst))
    .catch((error) => console.warn('[InstrumentStore] Song volume not moved:', error));
}

/**
 * The per-synth live engine update, shared by updateInstrument, updateInstrumentRealtime and knob lanes so the
 * chains cannot drift apart (TR-909 and DrumMachine knobs were dead because only one chain had a branch).
 * `inst` is the instrument with `updates` applied; `prev` is the instrument before them.
 */
export function routeEngineUpdate(
  engine: ReturnType<typeof getToneEngine>,
  id: number,
  inst: InstrumentConfig,
  updates: DeepPartial<InstrumentConfig>,
  prev: InstrumentConfig | undefined,
): EngineRoute {
  // Level and fades of a sample are read from the config at each note: no rebuild, the buffer stays.
  if (isSampleInstrument(inst) && Object.keys(updates).every((k) => k === 'envelope' || k === 'volume' || k === 'pan')) {
    if (updates.volume !== undefined) {
      engine.setInstrumentVolume(id, inst.synthType, inst.volume);
      moveSongVolume(inst);
    }
    return 'done';
  }

  // C64 SID: the song plays on C64SIDEngine; its Speed knob reaches the playing tune.
  if (inst.synthType === 'C64SID' && typeof updates.parameters?.playbackRate === 'number') {
    peekTrackerReplayer()?.getC64SIDEngine()?.setSongSpeed(updates.parameters.playbackRate);
    return 'done';
  }

  if ((inst.synthType === 'TB303' || inst.synthType === 'Buzz3o3' || inst.synthType === 'Buzz3o3DF') && inst.tb303 && updates.tb303) {
    engine.updateTB303Parameters(id, inst.tb303);
    return 'done'; // Handled
  }
  
  if (inst.synthType === 'DrumMachine' && inst.drumMachine && updates.drumMachine && LIVE_DRUMS.has(inst.drumMachine.drumType)
    && inst.drumMachine.drumType === prev?.drumMachine?.drumType && inst.drumMachine.machineType === prev.drumMachine.machineType) {
    engine.updateComplexSynthParameters(id, inst.drumMachine);
    return 'done';
  }

  if (inst.synthType === 'Wavetable' && inst.wavetable && updates.wavetable) {
    engine.updateComplexSynthParameters(id, inst.wavetable);
    return 'done';
  }

  if (inst.synthType === 'GranularSynth' && inst.granular && updates.granular && onlyGrainsChanged(inst.granular, prev?.granular)) {
    engine.updateComplexSynthParameters(id, inst.granular);
    return 'done';
  }

  if (inst.synthType === 'DubSiren' && inst.dubSiren && updates.dubSiren) {
    engine.updateDubSirenParameters(id, inst.dubSiren);
    return 'done'; // Handled
  }

  if (inst.synthType === 'SpaceLaser' && inst.spaceLaser && updates.spaceLaser) {
    engine.updateSpaceLaserParameters(id, inst.spaceLaser);
    return 'done'; // Handled
  }

  if (inst.synthType === 'V2' && inst.v2 && updates.v2) {
    // V2 uses binary patches — applyConfig converts config→bytes→loadPatch.
    // updateV2Parameters calls setParameter() which is a no-op for V2.
    engine.updateComplexSynthParameters(id, inst.v2);
    return 'done'; // Handled
  }

  // V2 Speech mode - uses applyConfig pattern
  if ((inst.synthType === 'V2' || inst.synthType === 'V2Speech') && inst.v2Speech && updates.v2Speech) {
    // Speech switched on, or another voice (SAM or the V2's own): that is another synth, not a new setting.
    // A V2Speech instrument without settings already plays SAM, so its first setting is only a setting.
    if (prev && ((inst.synthType === 'V2' && !prev.v2Speech) || prev.v2Speech?.engine !== inst.v2Speech.engine)) engine.invalidateInstrument(id);
    else engine.updateComplexSynthParameters(id, inst.v2Speech);
    return 'done'; // Handled
  }

  // SAM Speech synth - uses applyConfig pattern
  if (inst.synthType === 'Sam' && inst.sam && updates.sam) {
    engine.updateComplexSynthParameters(id, inst.sam);
    return 'done'; // Handled
  }

  if (inst.synthType === 'Narrator' && inst.narrator && updates.narrator) {
    engine.updateComplexSynthParameters(id, inst.narrator);
    return 'done'; // Handled
  }

  if (inst.synthType === 'Synare' && inst.synare && updates.synare) {
    engine.updateSynareParameters(id, inst.synare);
    return 'done'; // Handled
  }

  if (inst.synthType === 'UpRoughSoftsynth' && inst.upRoughSoftsynth && updates.upRoughSoftsynth) {
    engine.updateUpRoughSoftsynthParameters(id, inst.upRoughSoftsynth);
    return 'done'; // Handled
  }

  if (inst.synthType === 'HarmonicSynth' && inst.harmonicSynth && updates.harmonicSynth) {
    engine.updateHarmonicSynthParameters(id, inst.harmonicSynth);
    return 'done'; // Handled
  }

  // Cinter4 — re-render the voice's PCM live when its 12 params change
  // (applyConfig swaps the buffer into any held note). Sample fallback
  // stays in sync via the store update above.
  if (inst.synthType === 'Cinter4Synth' && updates.parameters) {
    engine.updateComplexSynthParameters(id, inst);
    return 'done'; // Handled
  }

  // Sonix — re-render the audition voice live when params change. Mirrors
  // Cinter4 (also a mono Paula voice): updateComplexSynthParameters applyConfigs
  // EVERY instance for this id (shared + all per-channel voices), so cached voices
  // don't get stuck on old params. applyConfig also pushes to the live WASM song.
  if (inst.synthType === 'SonixSynth' && updates.parameters) {
    engine.updateComplexSynthParameters(id, inst);
    return 'done'; // Handled
  }

  // Furnace instruments - re-encode and re-upload when parameters change
  // (a C64SID instrument with a decoded sound plays it on the Furnace SID)
  if ((inst.synthType?.startsWith('Furnace') || inst.synthType === 'C64SID') && inst.furnace && updates.furnace) {
    engine.updateFurnaceInstrument(id, inst);
    return 'done'; // Handled
  }

  if (inst.synthType.startsWith('Buzz') && inst.buzzmachine && updates.buzzmachine) {
    engine.updateBuzzmachineParameters(id, inst.buzzmachine);
    return 'done'; // Handled
  }

  if (inst.synthType.startsWith('WAM') && inst.wam && updates.wam) {
    engine.updateWAMParameters(id, inst.wam);
    return 'done'; // Handled
  }

  // Demoscene WASM synths — use applyConfig pattern
  if (inst.synthType === 'TunefishSynth' && inst.tunefish && updates.tunefish) {
    engine.updateComplexSynthParameters(id, inst.tunefish);
    return 'done'; // Handled
  }

  // The modular patch is applied as a difference: a rebuild per knob tick would cut the sound.
  if (inst.synthType === 'ModularSynth' && inst.modularSynth && updates.modularSynth) {
    engine.updateComplexSynthParameters(id, inst.modularSynth);
    return 'done'; // Handled
  }

  if (inst.synthType === 'OidosSynth' && inst.oidos?.synth && updates.oidos) {
    engine.updateComplexSynthParameters(id, inst.oidos.synth);
    return 'done'; // Handled
  }

  if (inst.wavesabre && updates.wavesabre) {
    // WaveSabre variants — extract the sub-config for the active variant
    const variant = waveSabrePatchOf(inst);
    if (variant) {
      engine.updateComplexSynthParameters(id, variant);
      return 'done'; // Handled
    }
  }

  // Retromulator WASM synths
  if (inst.synthType === 'ReRebirth303' && inst.rebirth303 && updates.rebirth303) {
    engine.updateComplexSynthParameters(id, inst.rebirth303);
    return 'continue'; // Live, but updateInstrument still syncs the replayer
  }
  if (inst.synthType === 'ReRebirth808' && inst.rebirth808 && updates.rebirth808) {
    engine.updateComplexSynthParameters(id, inst.rebirth808);
    return 'continue'; // Live, but updateInstrument still syncs the replayer
  }
  if (inst.synthType === 'ReRebirth909' && inst.rebirth909 && updates.rebirth909) {
    engine.updateComplexSynthParameters(id, inst.rebirth909);
    return 'continue'; // Live, but updateInstrument still syncs the replayer
  }
  const dubKey = DUB_DERIVED_CONFIG_KEYS[inst.synthType];
  if (dubKey && inst[dubKey] && updates[dubKey]) {
    engine.updateComplexSynthParameters(id, inst[dubKey]);
    return 'done'; // Handled
  }
  if (inst.synthType === 'OpenWurli' && inst.openWurli && updates.openWurli) {
    engine.updateComplexSynthParameters(id, inst.openWurli);
    return 'done'; // Handled
  }

  if (inst.synthType === 'OPL3' && inst.opl3 && updates.opl3) {
    engine.updateComplexSynthParameters(id, inst.opl3);
    return 'done'; // Handled
  }

  if (inst.synthType === 'DX7' && updates.dx7) {
    const dx7Updates = updates.dx7 as Record<string, unknown>;
    // Every DX7 instance of this instrument: the shared one plus one per tracker channel.
    const dx7Synths = engine.instancesOf(id).filter((s) => !!(s as { loadSysex?: unknown })?.loadSysex) as unknown as DX7LiveSynth[];
    for (const synth of dx7Synths) {
      if (dx7Updates.vcedPreset && synth?.loadVcedPreset) {
        synth.loadVcedPreset(dx7Updates.vcedPreset as string);
      }
      if (typeof dx7Updates.sysex === 'string' && synth?.loadVoiceSysex) {
        synth.loadVoiceSysex(dx7SysexFromBase64(dx7Updates.sysex));
      }
      if (dx7Updates.vced && typeof dx7Updates.vced === 'object' && synth?.setVcedParam) {
        // Only the keys that differ from the edits already sent: the editor hands back every edit made on this
        // voice, and sending them all again per knob tick would be one parameter change per edited key.
        const sent = (prev?.dx7 as { vced?: Record<string, number> } | undefined)?.vced ?? {};
        for (const [paramStr, value] of Object.entries(dx7Updates.vced as Record<string, number>)) {
          const paramNum = parseInt(paramStr, 10);
          if (!isNaN(paramNum) && sent[paramStr] !== value) synth.setVcedParam(paramNum, Math.round(value));
        }
      }
      if (dx7Updates.libraryBank && synth?.loadLibraryBank) {
        synth.loadLibraryBank(dx7Updates.libraryBank as string, (dx7Updates.program as number) ?? 0);
      } else if (dx7Updates.bank !== undefined && synth?.loadPatchBank) {
        const manifest = synth.constructor.getPatchManifest?.();
        const bankIdx = dx7Updates.bank as number;
        const program = (dx7Updates.program as number) ?? 0;
        if (manifest?.banks?.[bankIdx]) {
          synth.loadPatchBank(manifest.banks[bankIdx].file, program);
        }
      } else if (dx7Updates.program !== undefined && synth?.selectVoice) {
        synth.selectVoice(dx7Updates.program as number);
      }
    }
    // NEVER invalidate DX7 — all changes go through SysEx, not synth recreation
    return 'done'; // Handled
  }

  // Zynthian WASM synths — all use DevilboxSynth.applyConfig() pattern
  const zynthianConfigMap: Record<string, string> = {
    MdaEPiano: 'mdaEPiano', MdaJX10: 'mdaJX10', MdaDX10: 'mdaDX10', Braids: 'braids', Plaits: 'plaits', Elements: 'elements', Rings: 'rings', Lace: 'lace', VibeHost: 'vibeHost', Tulle: 'tulle', Bass303: 'bass303', DfdAcid: 'dfdAcid', MiniTone303: 'miniTone303', Atek303: 'atek303', UpRoughTing: 'upRoughTing', Chordism: 'chordism', Monk: 'monk', Fm1Amb: 'fm1amb', Fm1Dub: 'fm1dub', Dubplate: 'dubplate', KWasub: 'kwasub', LoafBreaker: 'loafbreaker',
    Amsynth: 'amsynth', RaffoSynth: 'raffo', CalfMono: 'calfMono',
    SetBfree: 'setbfree', SynthV1: 'synthv1', Monique: 'monique', VL1: 'vl1',
    TalNoizeMaker: 'talNoizeMaker', Aeolus: 'aeolus', FluidSynth: 'fluidsynth',
    Sfizz: 'sfizz', ZynAddSubFX: 'zynaddsubfx',
  };
  const zynthConfigKey = zynthianConfigMap[inst.synthType] ?? packageTableOf(inst.synthType)?.configKey;
  if (zynthConfigKey) {
    // ZynAddSubFX XML presets require synth recreation (native XML loading)
    if (zynthConfigKey === 'zynaddsubfx' && (updates as Record<string, unknown>).zynaddsubfxXmlPreset) {
      engine.invalidateInstrument(id);
      return 'done';
    }
    // Native patch presets — load on running synth if possible, else recreate
    const nativePatchKeyMap: Record<string, string> = {
      synthv1NativePatch: 'loadNativePreset',
      calfMonoNativePatch: 'loadNativePreset',
      talNativePatch: 'loadNativePreset',
      raffoNativePatch: 'loadNativePreset',
      setbfreeNativePatch: 'loadNativePreset',
    };
    for (const [patchKey, method] of Object.entries(nativePatchKeyMap)) {
      const patchName = (updates as Record<string, unknown>)[patchKey] as string | undefined;
      if (patchName) {
        // Load on EVERY running instance: a per-channel native synth has one per tracker channel plus the
        // shared keyboard one, and the one that sounds is not necessarily the first in the map.
        let loaded = false;
        for (const synth of engine.instancesOf(id) as unknown as Array<Record<string, unknown>>) {
          const load = synth?.[method];
          if (typeof load === 'function') {
            console.log(`[InstrumentStore] Native patch: calling ${method}('${patchName}') on ${inst.synthType} id=${id}, isInitialized=${synth.isInitialized}`);
            load.call(synth, patchName);
            loaded = true;
          }
        }
        if (!loaded) {
          console.log(`[InstrumentStore] Native patch: synth not found for id=${id}, invalidating`);
          engine.invalidateInstrument(id);
        }
        return 'done';
      }
    }
    const synthConfig = (inst as unknown as Record<string, unknown>)[zynthConfigKey];
    if (synthConfig && (updates as Record<string, unknown>)[zynthConfigKey]) {
      engine.updateComplexSynthParameters(id, synthConfig);
      return 'done'; // Handled
    }
  }

  // TR-909 panel knobs: per-trigger params, handed to the running instrument (no recreation).
  if (inst.synthType === 'TR909' && updates.tr909) {
    engine.updateComplexSynthParameters(id, inst.tr909);
    return 'done'; // Handled
  }

  // TR-808 panel knobs: same as the 909. A drumMachine change (note mode) still recreates.
  if (inst.synthType === 'TR808' && updates.parameters && !updates.drumMachine) {
    engine.updateComplexSynthParameters(id, inst.parameters);
    return 'done'; // Handled
  }

  // Chip panels: each changed knob goes to the running chip (no recreation).
  // A preset or a text parameter still takes the recreate path below.
  if (updates.parameters && !updates.synthType && (SET_PARAM_PANEL_SYNTHS.has(inst.synthType) || getChipSynthDef(inst.synthType))) {
    const before = prev?.parameters ?? {};
    const changed = Object.entries(inst.parameters ?? {}).filter(([key, value]) => before[key] !== value);
    if (changed.every(([key, value]) => key !== '_program' && typeof value === 'number')) {
      for (const [key, value] of changed) engine.updateMAMEChipParam(id, key, value as number);
      return 'done'; // Handled
    }
  }

  // Bridge synths: the changed knobs go to the running synth. A patch that drops a stored key is recreated below.
  // A knob turn goes to the running plug-in; another patch, or an undo to a knob never turned, needs the rebuild.
  if (updates.parameters && !updates.synthType && PATCH_KNOB_SYNTHS.has(inst.synthType)) {
    const { knobs: oldKnobs, selectors: oldSelectors, ...before } = (prev?.parameters ?? {}) as Record<string, unknown> & PatchEdits;
    const { knobs, selectors, ...after } = (inst.parameters ?? {}) as Record<string, unknown> & PatchEdits;
    const was: Record<string, number> = { ...oldSelectors, ...oldKnobs };
    const is: Record<string, number> = { ...selectors, ...knobs };
    const turned = Object.keys(is).filter((key) => was[key] !== is[key]);
    const reset = inst.synthType === 'Surge' ? turned.flatMap((key) => surgeResetValues(Number(key), (other) => is[other])).map(String) : [];
    if ((knobs || selectors) && Object.keys({ ...before, ...after }).every((key) => before[key] === after[key]) && Object.keys(was).every((key) => key in is || reset.includes(key))
      && !surgeNeedsNewEngine(prev, inst)) {
      // Surge moves other values with a switch or a type: it gets back what the song holds
      const moved = inst.synthType === 'Surge' ? [...turned.flatMap((key) => SURGE_KEPT_VALUES[Number(key)] ?? []).map(String), ...reset].filter((key) => key in is) : [];
      if (turned.length) engine.updateComplexSynthParameters(id, Object.fromEntries([...turned, ...moved].map((key) => [key, is[key]])));
      return 'done'; // Handled
    }
  }

  if (updates.parameters && !updates.synthType && BRIDGE_PARAMETER_SYNTHS.has(inst.synthType)) {
    const before = prev?.parameters ?? {};
    const after = inst.parameters ?? {};
    const changed = Object.entries(after).filter(([key, value]) => before[key] !== value);
    if (Object.keys(before).every((key) => key in after) && changed.every(([, value]) => typeof value === 'number')) {
      if (changed.length) engine.updateComplexSynthParameters(id, Object.fromEntries(changed));
      return 'done'; // Handled
    }
  }

  // PinkTrombone speech synth — uses applyConfig pattern
  if (inst.synthType === 'PinkTrombone' && inst.pinkTrombone && updates.pinkTrombone) {
    engine.updateComplexSynthParameters(id, inst.pinkTrombone);
    return 'done'; // Handled
  }

  // DECtalk speech synth — uses applyConfig pattern
  if (inst.synthType === 'DECtalk' && inst.dectalk && updates.dectalk) {
    engine.updateComplexSynthParameters(id, inst.dectalk);
    return 'done'; // Handled
  }

  if (inst.synthType === 'HivelySynth' && inst.hively) {
    const instrument = engine.getInstrument(id, inst);
    const hively = instrument as unknown as { setInstrument?: (config: unknown) => Promise<unknown> } | null;
    if (hively && typeof hively.setInstrument === 'function') {
      hively.setInstrument(inst.hively).catch(() => {});
    }
    return 'done';
  }

  // WASM singleton engines (Hively, JamCracker, FC, etc.) run autonomously
  // in their worklet — config changes are UI-only state (volume, phase, etc.)
  // and must NOT trigger invalidateInstrument which would kill the audio.
  const wasmSynthTypes = [
    'JamCrackerSynth', 'MaxTraxSynth', 'FCSynth', 'SoundMonSynth', 'SidMonSynth',
    'DigMugSynth', 'DeltaMusic1Synth', 'DeltaMusic2Synth', 'FredSynth', 'TFMXSynth',
    'SonicArrangerSynth', 'HippelCoSoSynth', 'RobHubbardSynth', 'HippelStSynth', 'DavidWhittakerSynth',
    'OctaMEDSynth', 'SidMon1Synth', 'MusicLineSynth', 'KlysSynth', 'JxsSynth', 'ProTrekkrSynth', 'FuturePlayerSynth', 'SteveTurnerSynth', 'JxsWasmSynth', 'DavidWhittakerWasmSynth', 'FutureComposerWasmSynth',
    'InStereo1Synth', 'InStereo2Synth', 'DeltaMusic1WasmSynth', 'DeltaMusic2WasmSynth', 'DigMugWasmSynth', 'InStereo1WasmSynth',
    'InStereo2WasmSynth', 'SonicArrangerWasmSynth', 'SoundMonWasmSynth', 'ActionamicsWasmSynth',
  ];
  if (wasmSynthTypes.includes(inst.synthType)) {
    // A format-block edit (editor, MCP, undo) re-uploads that block to every running voice of this
    // instrument; synths without updateConfig ignore it. shortcut: the editor's updateAmigaSynth also
    // pushes, so an editor edit is uploaded twice; drop that push once every handleChange goes through here.
    const upd = updates as Record<string, unknown>;
    for (const key of Object.keys(upd)) {
      const block = (inst as unknown as Record<string, unknown>)[key];
      if (WASM_FORMAT_CONFIG_KEYS.has(key) && block) engine.updateNativeSynthConfig(id, block);
    }
    followEditedInstrument(inst);
    if (prev && id > 0) {
      void import('@engine/wholeSongKeyboard/songInstrumentParams').then((m) => m.sendEditToSong(prev, inst))
        .catch((error) => console.warn('[InstrumentStore] Edit not sent to the song:', error));
    }
    // ProTrekkr synth parameters: into the playing replayer (heard from the next note); a later
    // Play and the export rebuild the module with them (ProTrekkrExporter writes instrument.parameters).
    if (inst.synthType === 'ProTrekkrSynth' && upd.parameters && inst.parameters) {
      const params = inst.parameters as Record<string, unknown>;
      markInstrumentEdited();
      void import('@engine/protrekkr/ProTrekkrEngine').then(({ ProTrekkrEngine }) => {
        if (ProTrekkrEngine.hasInstance()) ProTrekkrEngine.getInstance().setInstrumentParams(id - 1, params);
      });
    }
    return 'done'; // Handled — WASM engine runs independently, no invalidation needed
  }

  // Complex factory synths with applyConfig methods — update in-place
  // to avoid killing active voices. applyConfig covers the most common
  // real-time parameters (filter, envelope, osc levels, LFO rate).
  const complexFactorySynths = [
    'SuperSaw', 'Organ', 'ChipSynth', 'PWMSynth',
    'StringMachine', 'FormantSynth', 'WobbleBass',
  ];
  // The channel of a ChipSynth picks its oscillator, and that is only read when the voice is made.
  const otherChipChannel = inst.synthType === 'ChipSynth' && prev?.chipSynth?.channel !== inst.chipSynth?.channel;
  if ((complexFactorySynths.includes(inst.synthType) && !otherChipChannel) || (inst.synthType === 'Wavetable' && updates.wavetable)) {
    const configKey = inst.synthType === 'WobbleBass' ? 'wobbleBass'
      : inst.synthType === 'Wavetable' ? 'wavetable'
      : inst.synthType === 'SuperSaw' ? 'superSaw'
      : inst.synthType === 'FormantSynth' ? 'formantSynth'
      : inst.synthType === 'StringMachine' ? 'stringMachine'
      : inst.synthType === 'PWMSynth' ? 'pwmSynth'
      : inst.synthType === 'ChipSynth' ? 'chipSynth'
      : inst.synthType === 'Organ' ? 'organ'
      : null;
    const synthConfig = configKey ? (inst as unknown as Record<string, unknown>)[configKey] : null;
    if (synthConfig) {
      engine.updateComplexSynthParameters(id, synthConfig);
      return 'done'; // Handled — no invalidation needed
    }
  }

  // Standard Tone.js synths: update in-place instead of recreating
  const toneJsSynthTypes = ['Synth', 'FMSynth', 'ToneAM', 'MonoSynth', 'DuoSynth', 'PluckSynth',
    'MembraneSynth', 'MetalSynth', 'NoiseSynth'];
  // A PolySynth plays the same options; only another voice type, voice count or steal mode needs a rebuild.
  const samePolyVoices = !updates.polySynth || (!!prev && (['voiceType', 'voiceCount', 'stealMode'] as const)
    .every((key) => prev.polySynth?.[key] === inst.polySynth?.[key]));
  if ((toneJsSynthTypes.includes(inst.synthType) || (inst.synthType === 'PolySynth' && samePolyVoices)) &&
      touchesToneVoice(updates)) {
    engine.updateToneJsSynthInPlace(id, inst);
    return 'done'; // Handled — no invalidation needed
  }
  // SuperCollider: a param-value change goes to every running node (set() also updates the voice's config);
  // a new SynthDef, source or param list still rebuilds through invalidation.
  if (inst.synthType === 'SuperCollider' && inst.superCollider && prev?.superCollider && updates.superCollider) {
    const next = inst.superCollider;
    const old = prev.superCollider;
    const sameDef = next.synthDefName === old.synthDefName && next.source === old.source && next.binary === old.binary
      && next.params.length === old.params.length && next.params.every((p, i) => p.name === old.params[i]?.name);
    if (sameDef) {
      for (const synth of engine.instancesOf(id) as unknown as Array<{ set?: (param: string, value: number) => void }>) {
        next.params.forEach((p, i) => { if (p.value !== old.params[i].value) synth?.set?.(p.name, p.value); });
      }
      return 'done';
    }
  }

  return null;
}

/** Edits that updateInstrumentRealtime hands to updateInstrument because only it does their work:
 *  sample-edit propagation, a SynTracker or AProSys record's hand-over to the playing module, native preset preprocessing, and the rebuild for an XML preset or a SunVox patch
 *  (knob moves in the SunVox graph go to the module, so `sunvox` here is always a picked patch). */
const REALTIME_FORWARD_KEYS = [
  'sample', 'zynaddsubfxXmlPreset', 'sunvox', 'synTracker', 'aProSys', 'amigaHybrid',
  'synthv1NativePatch', 'calfMonoNativePatch', 'talNativePatch', 'raffoNativePatch', 'setbfreeNativePatch',
];
/** Edits whose synth is rebuilt from the config (invalidateInstrument) when routeEngineUpdate has no live route:
 *  realtime edits with them go through updateInstrument. The generic voice blocks cover Sampler, Player,
 *  PolySynth and the other non-Tone.js synths. Not mame, gtUltra or parameters: those panels push to the
 *  running synth themselves, and a rebuild per knob tick would cut the sound. */
const REALTIME_REBUILD_KEYS = [
  'drumMachine', 'chipSynth', 'polySynth', 'wavetable', 'granular', 'superCollider',
  'oscillator', 'envelope', 'filter', 'filterEnvelope', 'pitchEnvelope',
];


/** A GT Ultra instrument added to the list goes into the shared SID engine once, here (GTUltraSynth never pushes). */
function pushNewGTUltraInstrument(inst: InstrumentConfig | undefined): void {
  if (inst?.synthType !== 'GTUltraSynth' || !inst.gtUltra || inst.id < 1 || inst.id > 63) return;
  pushGTUltraInstrument(inst.id, inst.gtUltra, inst.gtUltra);
}

/** True when a new effect type sounds like the saved song only on a new Surge engine. */
function surgeNeedsNewEngine(prev: InstrumentConfig | undefined, next: InstrumentConfig): boolean {
  const was = (prev?.parameters as PatchEdits | undefined)?.knobs ?? {};
  const is = (next.parameters as PatchEdits | undefined)?.knobs ?? {};
  return next.synthType === 'Surge' && Object.keys(is).some((key) => was[key] !== is[key] && surgeStartsOnOldValues(Number(key), is));
}

/** The parameters an edit of a patch synth stores: without the edits of a replaced patch, and of a replaced Surge type. */
function patchEditsToStore(current: InstrumentConfig | undefined, parameters: Record<string, unknown>): Record<string, unknown> {
  const edits = withPatchReplaced(parameters) as Record<string, unknown> & PatchEdits;
  if (current?.synthType !== 'Surge' || !edits.knobs || edits !== parameters) return edits;
  return { ...edits, knobs: withoutStaleSurgeKnobs((current.parameters as PatchEdits | undefined)?.knobs, edits.knobs) };
}

export const useInstrumentStore = create<InstrumentStore>()(
  immer((set, get) => {
    // Batched set for continuous controls — audio engine updates happen
    // immediately; only the Zustand/Immer state write is deferred so 54+
    // subscribers don't re-render on every knob frame.
    const batch = createBatchedSet<InstrumentStore>(set as any);
    // Effect updates queued for the next batched write, accumulated per effect:
    // the batch keeps only the last mutation per key, so several writes in one
    // frame (a preset applying every key) must merge here or all but one are lost.
    const pendingEffectUpdates = new Map<string, Partial<EffectConfig>>();

    return {
    // Initial state - Start empty, user creates instruments as needed
    instruments: [],
    currentInstrumentId: 0,  // 0 = no instrument selected
    instrumentLoadVersion: 0,
    get currentInstrument() {
      const state = get();
      return state.instruments.find((inst) => inst.id === state.currentInstrumentId) || null;
    },
    previewInstrument: null, // For modal previews (MIDI will use this when set)
    presets: [],

    // Actions
    setCurrentInstrument: (id) => {
      const inst = get().instruments.find((i) => i.id === id);
      if (!inst) return;
      set((state) => {
        state.currentInstrumentId = id;
      });
      // Eagerly create + initialize the synth so it's ready for instant playback
      import('../engine/ToneEngine').then(({ getToneEngine }) => {
        const engine = getToneEngine();
        engine.ensureInstrumentReady(inst);
      }).catch(() => { /* audio context unavailable (SSR / happy-dom) — safe to skip */ });
      // Apply per-instrument default octave (e.g. bass synths start at octave 2); leaving that instrument gives the
      // song's octave back unless the user changed it meanwhile.
      const wanted = inst.defaultOctave;
      if (wanted !== undefined || instrumentOctave) {
        import('./useEditorStore').then(({ useEditorStore }) => {
          const { currentOctave, setCurrentOctave } = useEditorStore.getState();
          const before = instrumentOctave?.forced === currentOctave ? instrumentOctave.before : currentOctave;
          instrumentOctave = wanted === undefined ? null : { forced: wanted, before };
          setCurrentOctave(wanted ?? before);
        }).catch(() => { /* ignore if store not ready */ });
      }
      // GoatTracker's keyboard jam and note entry read the GT store's instrument: follow the list selection, or every
      // key keeps playing slot 1 (the drum kit's kick) whatever SID instrument is picked here.
      if (inst.synthType === 'GTUltraSynth' && id >= 1 && id <= 63) {
        import('./useGTUltraStore').then(({ useGTUltraStore }) => {
          useGTUltraStore.getState().setCurrentInstrument(id);
        }).catch(() => { /* ignore if store not ready */ });
      }
      // Auto-enable the TD-3 flag columns when selecting any 303 that takes the step commands
      if (isTd3LegatoSynth(inst.synthType) || inst.gtUltra?.sid303) {
        import('./useEditorStore').then(({ useEditorStore }) => {
          const vis = useEditorStore.getState().columnVisibility;
          if (!vis.flag1 || !vis.flag2 || !vis.flag3 || !vis.flag4) {
            useEditorStore.getState().setColumnVisibility({ flag1: true, flag2: true, flag3: true, flag4: true });
          }
        }).catch(() => { /* ignore if store not ready */ });
      }
      // Sync NKS knob mappings + hardware display when switching instruments
      void Promise.all([import('../midi/NKSAutoMapper'), import('../midi/performance/synthParameterMaps')]).then(([{ syncNKSToSynth }, { knobPageOf }]) => {
        syncNKSToSynth(knobPageOf(inst));
      }).catch(() => { /* NKS unavailable — safe to skip */ });
    },

    setPreviewInstrument: (instrument) => {
      const ended = instrument ? null : get().previewInstrument;
      set((state) => {
        state.previewInstrument = instrument;
      });
      // Every way out of a preview dialog ends here: its synth must not run on.
      if (ended) {
        try { getToneEngine().invalidateInstrument(ended.id); } catch { /* engine not ready: nothing was built */ }
      }
    },

    getInstrument: (id) => {
      return get().instruments.find((inst) => inst.id === id);
    },

    applyPreset: (id, preset) => {
      const current = get().instruments.find((inst) => inst.id === id);
      if (!current) return;
      const given = fromPresetConfig(preset);
      const synthType = given.synthType ?? current.synthType;
      const sound = buildInstrumentConfig(id, { ...given, synthType });
      applySynthTypeDefaults(sound, synthType, true);
      const next = { ...sound, ...slotFieldsOf(current, sound, given) };
      // An absent field has to be named, or the merge below leaves the one of the sound before it.
      const cleared = Object.fromEntries(Object.keys(current).filter((key) => !(key in next)).map((key) => [key, undefined]));
      get().updateInstrument(id, { ...cleared, ...next }, true);
    },

    updateInstrument: (id, updates, replace = false) => {
      const retyped = get().instruments.find((inst) => inst.id === id);
      if (updates.synthType && retyped && updates.synthType !== retyped.synthType && refuseSynth(updates.synthType)) return;
      if (updates.name && updates.name !== retyped?.name) updates = { ...updates, name: capName(updates.name) };
      if (updates.parameters && PATCH_KNOB_SYNTHS.has(updates.synthType ?? retyped?.synthType ?? '')) updates = { ...updates, parameters: replace ? withPatchReplaced(updates.parameters) : patchEditsToStore(retyped, updates.parameters) };
      if (updates.effects) updates = { ...updates, effects: withUniqueEffectIds(updates.effects as EffectConfig[], effectIdsBeside(get().instruments, id)) };
      updates = withOpenSettingsKept(retyped, updates);
      // A native setBfree preset is the instrument's setbfree config: the editor and later knob moves read it from there.
      const bfreePreset = (updates as { setbfreeNativePatch?: string }).setbfreeNativePatch;
      if (bfreePreset && !(replace && updates.setbfree)) {
        const patch = SETBFREE_NATIVE_FACTORY_PRESETS.find((p) => p.name === bfreePreset);
        if (patch) updates = { ...updates, setbfree: { ...retyped?.setbfree, ...setbfreeConfigFromNativeValues(patch.values) } };
      }
      // Same for Calf Monosynth and TAL-NoiseMaker: the preset's values become instrument.calfMono / instrument.talNoizeMaker.
      const calfPreset = (updates as { calfMonoNativePatch?: string }).calfMonoNativePatch;
      if (calfPreset && !(replace && updates.calfMono)) {
        const patch = CALFMONO_NATIVE_FACTORY_PRESETS.find((p) => p.name === calfPreset);
        if (patch) updates = { ...updates, calfMono: calfMonoConfigFromNativeValues(patch.values) };
      }
      const talPreset = (updates as { talNativePatch?: string }).talNativePatch;
      if (talPreset && !(replace && updates.talNoizeMaker)) {
        const patch = TAL_NATIVE_FACTORY_PRESETS.find((p) => p.name === talPreset);
        if (patch) updates = { ...updates, talNoizeMaker: talConfigFromNativeValues(patch.values) };
      }
      // Refresh the live WASM re-export (Cinter4 Shrinkler size + playback). Debounced and
      // format-gated, so no-op edits / non-Cinter songs coalesce or skip cheaply.
      triggerWasmReexport();
      const currentInstrument = get().instruments.find((inst) => inst.id === id);

      // Format compat: synth type change — deferred to export-time validation
      // (synth instruments still work in DEViLBOX; only matters when exporting to native format)

      // Check what's changing
      const synthTypeChanging = currentInstrument && updates.synthType && updates.synthType !== currentInstrument.synthType;
      const isPresetLoad = replace || (updates.name && updates.synthType); // Loading a preset has both name and synthType

      // Check if any sound-affecting parameters are changing (not just name/volume/pan)
      const packageSettingsChange = SynthRegistry.packages().some((p) => updates[p.configKey]);
      const soundParamsChanging = !!(
        updates.oscillator ||
        updates.envelope ||
        updates.filter ||
        updates.filterEnvelope ||
        updates.pitchEnvelope ||
        updates.superSaw ||
        updates.polySynth ||
        updates.organ ||
        updates.drumMachine ||
        updates.chipSynth ||
        updates.pwmSynth ||
        updates.stringMachine ||
        updates.formantSynth ||
        updates.wavetable ||
        updates.harmonicSynth ||
        updates.upRoughSoftsynth ||
        updates.granular ||
        updates.furnace ||
        updates.dubSiren ||
        updates.synare ||
        updates.sam ||
        updates.narrator ||
        updates.v2Speech ||
        updates.tb303 ||
        updates.buzzmachine ||
        updates.spaceLaser ||
        updates.wobbleBass ||
        updates.v2 ||
        updates.wam ||
        updates.mame ||
        updates.rdpiano ||
        updates.drumKit ||
        updates.chiptuneModule ||
        updates.hively ||
        updates.jamCracker ||
        updates.uade ||
        updates.soundMon ||
        updates.sidMon ||
        updates.digMug ||
        updates.fc ||
        updates.deltaMusic1 ||
        updates.deltaMusic2 ||
        updates.sonicArranger ||
        updates.fred ||
        updates.tfmx ||
        updates.hippelCoso ||
        updates.robHubbard ||
        updates.sidmon1 ||
        updates.octamed ||
        updates.davidWhittaker ||
        updates.symphonie ||
        // The live SunVox graph saving its own handle is not a new patch: no rebuild.
        (updates.sunvox && !isSelfSavedSunVoxPatch(updates.sunvox.patchData)) ||
        updates.modularSynth ||
        updates.parameters ||
        updates.sample ||
        updates.superCollider ||
        updates.gtUltra ||
        updates.mdaEPiano ||
        updates.mdaJX10 ||
        updates.mdaDX10 ||
        updates.braids ||
        updates.plaits ||
        updates.elements ||
        updates.rings ||
        updates.lace ||
        updates.vibeHost ||
        updates.tulle ||
        updates.bass303 || updates.dfdAcid || updates.miniTone303 || updates.atek303 ||
        updates.upRoughTing ||
        updates.chordism ||
        packageSettingsChange ||
        updates.monk ||
        updates.fm1dub ||
        updates.dubplate ||
        updates.kwasub ||
        updates.loafbreaker ||
        updates.fm1amb ||
        updates.amsynth ||
        updates.raffo ||
        updates.calfMono ||
        updates.setbfree ||
        updates.synthv1 ||
        updates.monique ||
        updates.vl1 ||
        updates.talNoizeMaker ||
        updates.aeolus ||
        updates.fluidsynth ||
        updates.sfizz ||
        updates.zynaddsubfx ||
        updates.tunefish ||
        updates.wavesabre ||
        updates.oidos ||
        updates.openWurli ||
        updates.rebirth303 ||
        updates.rebirth808 ||
        updates.rebirth909 ||
        updates.opl3 ||
        updates.dx7 ||
        updates.pinkTrombone ||
        updates.dectalk ||
        updates.lfo ||
        updates.volume !== undefined ||
        updates.pan !== undefined
      );

      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === id);
        if (instrument) {
          noteSampleEdit(instrument, updates);
          // Before the merge, so a volume in the updates wins
          if (synthTypeChanging) dropWaveSabreStartVolume(instrument);
          // Two machines can store under one key: the memory of the old one is not the new one's
          const left = synthTypeChanging && packageTableOf(instrument.synthType)?.configKey;
          if (left && left === packageTableOf(updates.synthType)?.configKey) delete (instrument as unknown as Record<string, unknown>)[left];
          // Explicitly exclude 'id' from updates to prevent ID from being changed
          const safeUpdates = Object.fromEntries(
            Object.entries(updates as Record<string, unknown>).filter(([k]) => k !== 'id')
          );

          // Deep merge nested objects to preserve existing fields
          // IMPORTANT: Create new objects instead of mutating for React/Zustand change detection
          Object.keys(safeUpdates).forEach(key => {
            const value = safeUpdates[key];
            const typedKey = key as keyof InstrumentConfig;
            if (replace && value === undefined) {
              delete instrument[typedKey];
            } else if (!replace && value && typeof value === 'object' && !Array.isArray(value) && instrument[typedKey]) {
              // Merge nested objects - create new object to trigger re-render
              (instrument[typedKey] as Record<string, unknown>) = { ...(instrument[typedKey] as Record<string, unknown>), ...(value as Record<string, unknown>) };
            } else {
              // Direct assignment for primitives and new objects
              (instrument[typedKey] as unknown) = value;
            }
          });

          // When a new sample.url is provided (e.g. from preset), clear stale
          // parameters.sampleUrl so the engine doesn't use the old URL instead
          if (!replace && updates.sample && (updates.sample as Record<string, unknown>).url) {
            const params = instrument.parameters as Record<string, unknown> | undefined;
            if (params?.sampleUrl) {
              delete params.sampleUrl;
            }
          }

          if (synthTypeChanging && updates.synthType) {
            applySynthTypeDefaults(instrument, updates.synthType, !!isPresetLoad);
          }
          if (updates.parameters) shareSidSpeed(state.instruments, instrument);
          // AProSys: the envelope points and sample records are one table of the song, so the others follow the edit.
          const shared = updates.aProSys?.envelopes && instrument.aProSys;
          if (shared) {
            for (const other of state.instruments) {
              if (other.aProSys?.envelopes.length !== shared.envelopes.length || other.aProSys.samples.length !== shared.samples.length) continue;
              other.aProSys = { ...other.aProSys, envelopes: shared.envelopes, samples: shared.samples };
            }
          }
          // Amiga Hybrid: instruments can share one patch of the file, so they follow the edit; frozen or live is each one's own.
          const patch = updates.amigaHybrid && instrument.amigaHybrid;
          if (patch) {
            for (const other of state.instruments) {
              if (other.id !== instrument.id && other.amigaHybrid?.patch === patch.patch) other.amigaHybrid = { ...patch, kind: other.amigaHybrid.kind, frozen: other.amigaHybrid.frozen };
            }
          }
          // SynTracker: slots can point at one block of the file. All but the volume is that block, so they follow the edit.
          const block = updates.synTracker && instrument.synTracker;
          if (block && block.block !== undefined) {
            for (const other of state.instruments) {
              if (other.id !== instrument.id && other.synTracker?.block === block.block) other.synTracker = { ...block, volume: other.synTracker.volume };
            }
          }
        }
      });

      // A sample edit (loop moved, data replaced) is told to every song player that holds its own
      // copy of the sample (libopenmpt's module, the native engines' bytes); sampleEdit.ts.
      const sampleEdit = updates.sample
        ? classifySampleEdit(currentInstrument?.sample, get().instruments.find((inst) => inst.id === id)?.sample)
        : { loop: false, data: false };
      const editedInstrument = get().instruments.find((inst) => inst.id === id);
      // GT Ultra: the shared SID engine holds the instrument and GTUltraSynth is a stateless proxy, so an edit
      // goes to the engine here (changed fields only) and never rebuilds the synth: a rebuild cancels held jam
      // notes and drops their note-off (stuck gate). InstrumentFactory no longer pushes.
      if (editedInstrument?.synthType === 'GTUltraSynth' && editedInstrument.gtUltra) {
        const before = synthTypeChanging || isPresetLoad ? undefined : currentInstrument?.gtUltra;
        const after = editedInstrument.gtUltra;
        const changed = Object.fromEntries(Object.entries(after).filter(([k, v]) => before?.[k as keyof GTUltraConfig] !== v));
        if (editedInstrument.id >= 1 && editedInstrument.id <= 63) pushGTUltraInstrument(id, after, changed);
        if (!synthTypeChanging && !isPresetLoad && Object.keys(updates).every((k) => k === 'gtUltra' || k === 'name')) return;
      }
      // Its exporter writes the record, so the next play and the save carry the edit.
      if (updates.synTracker || updates.aProSys || updates.amigaHybrid) markInstrumentEdited();
      markV2mPatchEdit(updates);
      markMedSynthEdit(updates);
      propagateSampleEditToSong(id, editedInstrument?.sample, sampleEdit, !!editedInstrument?.uadeChipRam && editedInstrument.synthType === 'Sampler');
      // A loop-only edit reaches the keyboard voice's Players where they stand, so a held note follows
      // it; only a Player that cannot take it (a Sampler that never looped) is rebuilt below.
      let sampleLoopLive = false;
      if (sampleEdit.loop && !sampleEdit.data && !synthTypeChanging && !isPresetLoad
          && Object.keys(updates).every((k) => k === 'sample')) {
        try {
          const live = get().instruments.find((inst) => inst.id === id);
          sampleLoopLive = !!live && getToneEngine().applySampleLoop(id, live);
        } catch { /* no engine yet: nothing is sounding */ }
      }

      // Handle real-time updates for specialized synths (without recreating)
      if (!synthTypeChanging && !isPresetLoad) {
        try {
          const engine = getToneEngine();
          const updatedInstrument = get().instruments.find((inst) => inst.id === id);
          
          if (updatedInstrument) {
            // Universal volume/pan handler — adjust output gain directly, never invalidate
            if ((updates.volume !== undefined || updates.pan !== undefined) && !updates.oscillator && !updates.envelope && !updates.filter) {
              if (updates.volume !== undefined) {
                engine.setInstrumentVolume(id, updatedInstrument.synthType, updatedInstrument.volume);
                moveSongVolume(updatedInstrument);
              }
              // If ONLY volume/pan changed, we're done — don't invalidate
              const otherKeys = Object.keys(updates).filter(k => k !== 'volume' && k !== 'pan');
              if (otherKeys.length === 0) return; // Handled
            }

            const route = routeEngineUpdate(engine, id, updatedInstrument, updates, currentInstrument);
            if (route === 'done') return; // Handled
          }
        } catch (error) {
          // Fall through to full invalidation if update failed or was skipped
          console.warn('[InstrumentStore] Real-time update failed, falling through to invalidation:', error);
        }
      }

      // Invalidate the cached Tone.js instrument for any sound-affecting changes
      // (only if not handled by real-time update path above)
      if (synthTypeChanging || isPresetLoad || soundParamsChanging) {
        // SAFETY: Zynthian/WASM synths that use applyConfig() must NEVER be invalidated
        // for config-only changes — invalidation kills the audio worklet and forces a
        // full WASM rebuild. Only invalidate when synthType actually changes or preset loads.
        const updatedInst = get().instruments.find((inst) => inst.id === id);
        const applyConfigSynthTypes = [
          'MdaEPiano', 'MdaJX10', 'MdaDX10', 'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'VibeHost', 'Tulle', 'Bass303', 'UpRoughTing', 'LemusMs20', 'Chordism', 'Monk', 'Fm1Amb', 'Fm1Dub', 'Dubplate', 'KWasub', 'LoafBreaker', 'Amsynth', 'RaffoSynth', 'CalfMono',
          'SetBfree', 'SynthV1', 'Monique', 'VL1', 'TalNoizeMaker', 'Aeolus',
          'FluidSynth', 'Sfizz',
          'LemusSH101', 'LemusTB303',
          'TunefishSynth', 'OidosSynth', 'WaveSabreSynth', 'OpenWurli', 'ReRebirth303', 'ReRebirth808', 'ReRebirth909', 'OPL3', 'DX7',
          'PinkTrombone', 'DECtalk', 'Sam', 'Narrator', 'V2', 'V2Speech', 'Synare',
          'TB303', 'Buzz3o3', 'DubSiren', 'SpaceLaser',
        ];
        if (updatedInst && (applyConfigSynthTypes.includes(updatedInst.synthType) || SynthRegistry.packageOf(updatedInst.synthType)) && !synthTypeChanging && !isPresetLoad) {
          // Config-only change for an applyConfig synth — the real-time update path above
          // should have handled this. If it didn't (error/race), log and skip invalidation.
          console.warn(`[InstrumentStore] Skipping invalidation for ${updatedInst.synthType} id=${id} — applyConfig synth, config-only change`);
        } else {
          try {
            if (!sampleLoopLive) getToneEngine().invalidateInstrument(id);
          } catch (error) {
            console.warn('[InstrumentStore] Could not invalidate instrument:', error);
          }
        }
        // Sync updated instrument to the replayer's cached map so playback uses new config
        const updatedConfig = get().instruments.find(i => i.id === id);
        if (updatedConfig) {
          try {
            // An edit does not build the audio replayer (S1); with none there is no cached map to sync.
            const replayer = peekTrackerReplayer();
            if (!replayer) return;
            replayer.updateInstrument(updatedConfig);

            // Mark/unmark replaced instruments for hybrid playback
            if (updatedConfig.synthType !== currentInstrument?.synthType) {
              const isNowSynth = updatedConfig.synthType !== 'Sampler' && updatedConfig.synthType !== 'Player';
              if (isNowSynth) {
                replayer.markInstrumentReplaced(id);
              } else {
                replayer.unmarkInstrumentReplaced(id);
              }
            }
          } catch (error) {
            console.error('[InstrumentStore] The edited instrument did not reach the playing song:', error);
          }
        }
      }
    },

    flushRealtimeEdits: () => batch.flush(),

    updateInstrumentRealtime: (id, updates) => {
      // Fast path for continuous controls (knob/fader drags).
      // 1. Merge updates onto current instrument in JS (no Immer)
      // 2. Route merged config to audio engine immediately
      // 3. Batch the Zustand store write for next animation frame
      const current = get().instruments.find((inst) => inst.id === id);
      if (!current) return;
      if (updates.name && updates.name !== current.name) updates = { ...updates, name: capName(updates.name) };
      if (updates.parameters && PATCH_KNOB_SYNTHS.has(current.synthType)) updates = { ...updates, parameters: patchEditsToStore(current, updates.parameters) };
      updates = withOpenSettingsKept(current, updates);
      // A sample edit, a native preset or an XML preset is no knob drag: only updateInstrument does
      // its work (sample-edit propagation, preset preprocessing, rebuild).
      // Nor is a parameter that goes away (a patch in place of another): the running synth has to be rebuilt without it.
      const cleared = Object.values(updates.parameters ?? {}).some((value) => value === undefined);
      if (cleared || REALTIME_FORWARD_KEYS.some((k) => k in updates)) {
        batch.flush();
        get().updateInstrument(id, updates);
        return;
      }
      markV2mPatchEdit(updates);
      markMedSynthEdit(updates);

      // Shallow-merge nested objects (same logic as updateInstrument's set())
      const merged = { ...current } as Record<string, any>;
      noteSampleEdit(merged as InstrumentConfig, updates);
      for (const [key, value] of Object.entries(updates as Record<string, unknown>)) {
        if (key === 'id') continue;
        if (value && typeof value === 'object' && !Array.isArray(value) && merged[key]) {
          merged[key] = { ...merged[key] as Record<string, unknown>, ...value as Record<string, unknown> };
        } else {
          merged[key] = value;
        }
      }
      const mergedInst = merged as InstrumentConfig;

      // Route to audio engine immediately (same dispatch as updateInstrument)
      try {
        const engine = getToneEngine();

        // Volume/pan fast path
        if ((updates.volume !== undefined || updates.pan !== undefined) && !updates.oscillator && !updates.envelope && !updates.filter) {
          if (updates.volume !== undefined) {
            engine.setInstrumentVolume(id, mergedInst.synthType, mergedInst.volume);
            moveSongVolume(mergedInst);
          }
          const otherKeys = Object.keys(updates).filter(k => k !== 'volume' && k !== 'pan');
          if (otherKeys.length === 0) {
            batch(`inst-${id}`, (state) => {
              const inst = state.instruments.find((i: InstrumentConfig) => i.id === id);
              if (!inst) return;
              noteSampleEdit(inst, updates);
              if (updates.volume !== undefined) inst.volume = updates.volume as number;
              if (updates.pan !== undefined) inst.pan = updates.pan as number;
            });
            return;
          }
        }

        const route = routeEngineUpdate(engine, id, mergedInst, updates, current);
        if (route === null) {
          // No live route and the synth is rebuilt from this config: only updateInstrument invalidates it.
          if (REALTIME_REBUILD_KEYS.some((k) => k in updates) || surgeNeedsNewEngine(current, mergedInst)) {
            batch.flush();
            get().updateInstrument(id, updates);
            return;
          }
          // Other Tone.js voice knobs (lfo, modulation, ...): in place (volume-only for types without Tone options).
          if (touchesToneVoice(updates)) engine.updateToneJsSynthInPlace(id, mergedInst);
        }
      } catch {
        // Engine not ready — store write still happens below
      }

      // Batched store write — one Immer produce per animation frame.
      // The key must distinguish DIFFERENT parameters: batching dedupes by key
      // (latest wins), so a single `inst-<id>` key made two controls moved in
      // the same frame clobber each other. Same control during a drag keeps a
      // stable key and still dedupes to one write per frame.
      const paramKeys = updates.parameters
        ? `-p:${Object.keys(updates.parameters as Record<string, unknown>).sort().join(',')}`
        : '';
      batch(`inst-${id}${paramKeys}`, (state) => {
        const inst = state.instruments.find((i: InstrumentConfig) => i.id === id);
        if (!inst) return;
        noteSampleEdit(inst, updates);
        for (const [key, value] of Object.entries(updates as Record<string, unknown>)) {
          if (key === 'id') continue;
          const typedKey = key as keyof InstrumentConfig;
          if (value && typeof value === 'object' && !Array.isArray(value) && inst[typedKey]) {
            (inst[typedKey] as Record<string, unknown>) = { ...(inst[typedKey] as Record<string, unknown>), ...(value as Record<string, unknown>) };
          } else {
            (inst[typedKey] as unknown) = value;
          }
        }
        if (updates.parameters) shareSidSpeed(state.instruments, inst);
      });
    },

    createInstrument: (config) => {
      if (config) config = ownInstrument(config);
      if (config?.name) config = { ...config, name: capName(config.name) };
      const built = buildInstrumentConfig(0, config);
      if (refuseSynth(built.synthType)) return -1;
      // A sample instrument in a song with a slot limit (a loaded MOD/S3M) takes the lowest empty
      // slot or is refused, the addInstrument allocator: a new id past the limit is silent and lost on save.
      if ((built.synthType === 'Sampler' || built.synthType === 'Player') && sampleSlotLimitNow() !== null) {
        return get().addInstrument(built) ?? -1;
      }
      const currentCount = get().instruments.length;
      const limits = getActiveFormatLimits();
      if (limits && currentCount >= limits.maxInstruments && !isViolationConfirmed('instrumentCount')) {
        void checkFormatViolation('instrumentCount',
          `Adding instrument ${currentCount + 1} exceeds ${limits.name} limit of ${limits.maxInstruments} instruments.`,
        ).then((ok) => { if (ok) get().createInstrument(config); });
        return -1;
      }

      const existingIds = get().instruments.map((i) => i.id);
      const newId = findNextId(existingIds);
      if (newId === undefined) { notify.warning(instrumentIdRefusal(existingIds, 1)); return -1; }

      set((state) => {
        const newInstrument = buildInstrumentConfig(newId, config);
        newInstrument.effects = withUniqueEffectIds(newInstrument.effects ?? [], effectIdsBeside(state.instruments, newId));
        state.instruments.push(newInstrument);
        state.currentInstrumentId = newId;
      });
      pushNewGTUltraInstrument(get().instruments.find((i) => i.id === newId));

      // Format compat warning is handled by updateInstrument (handleSaveNew calls it next)

      return newId;
    },

    addInstrument: (config) => {
      config = ownInstrument(config);
      if (refuseSynth(config.synthType)) return undefined;
      if (config.name) config = { ...config, name: capName(config.name) };
      // An out-of-range id (0, a Date.now() timestamp) asks for a new one. A sample instrument in a
      // song with a slot limit (a loaded MOD/S3M) takes the lowest empty slot, else nothing is added.
      const needsId = config.id < 1 || config.id > 128;
      const slot = needsId && (config.synthType === 'Sampler' || config.synthType === 'Player')
        ? takeSampleSlot(get().instruments) : undefined;
      if (typeof slot === 'object') { notify.warning(slot.refusal); return undefined; }
      const existingIds = get().instruments.map((i) => i.id);
      const newId = needsId && slot === undefined ? findNextId(existingIds) : undefined;
      if (needsId && slot === undefined && newId === undefined) { notify.warning(instrumentIdRefusal(existingIds, 1)); return undefined; }
      let reusedSlot = false;
      // Format compat: synth instrument — deferred to export-time validation
      // (synth instruments still work in DEViLBOX; only matters when exporting to native format)
      set((state) => {
        // Auto-set monophonic flag for inherently monophonic synths (same as createInstrument)
        const finalConfig = { ...config };

        // Sanitize out-of-range IDs (e.g. Date.now() timestamps) to valid 1-128 range
        if (slot !== undefined) {
          finalConfig.id = slot;
          const at = state.instruments.findIndex((i) => i.id === slot);
          if (at >= 0) {
            // A reused empty slot is replaced whole (below); it keeps its name text only when the new one has none.
            if (!config.name?.trim()) finalConfig.name = state.instruments[at].name;
            reusedSlot = true;
          }
        } else if (newId !== undefined) {
          finalConfig.id = newId;
        }
        if (finalConfig.monophonic === undefined) {

          if (finalConfig.synthType && MONO_SYNTH_TYPES.has(finalConfig.synthType)) {
            finalConfig.monophonic = true;
          }
        }

        if (finalConfig.effects) finalConfig.effects = withUniqueEffectIds(finalConfig.effects, effectIdsBeside(state.instruments, finalConfig.id));

        // Check if instrument with this ID already exists
        const existing = state.instruments.find((i) => i.id === finalConfig.id);
        if (existing && reusedSlot) {
          state.instruments[state.instruments.findIndex((i) => i.id === finalConfig.id)] = finalConfig;
        } else if (existing) {
          // Update existing instrument
          Object.assign(existing, finalConfig);
        } else {
          // Add new instrument
          state.instruments.push(finalConfig);
        }
        state.currentInstrumentId = finalConfig.id;
      });

      // Eagerly create + initialize the synth so it's ready for instant playback
      const savedConfig = get().instruments.find(i => i.id === get().currentInstrumentId);
      pushNewGTUltraInstrument(savedConfig);
      if (savedConfig) {
        import('../engine/ToneEngine').then(({ getToneEngine }) => {
          const engine = getToneEngine();
          if (reusedSlot) engine.invalidateInstrument(savedConfig.id);
          engine.ensureInstrumentReady(savedConfig);
        }).catch(() => { /* audio context unavailable (SSR / happy-dom) — safe to skip */ });
      }
      triggerWasmReexport();
      return get().currentInstrumentId ?? undefined;
    },

    deleteInstrument: (id) => {
      const { instruments } = get();
      if (instruments.length <= 1 || !instruments.some((inst) => inst.id === id)) return;
      set((state) => {
        const index = state.instruments.findIndex((inst) => inst.id === id);
        if (index !== -1 && state.instruments.length > 1) {
          // Revoke any blob URLs before deleting to prevent memory leaks
          revokeInstrumentSampleUrls(state.instruments[index].sample);
          state.instruments.splice(index, 1);
          if (state.currentInstrumentId === id) {
            state.currentInstrumentId = state.instruments[0].id;
          }
        }
      });
      disposeEngineInstruments([id]);
      // A slot-limited song (MOD/S3M) hands the freed sample slot to the next sample.
      OpenMPTEditBridge.clearSampleSlot(id);
      triggerWasmReexport();
    },

    removeInstrumentsRenumbered: (ids) => {
      const drop = new Set(ids);
      const before = get().instruments;
      if (drop.size === 0 || drop.size >= before.length) return;
      // Engine synths are keyed by the old id: a dropped instrument's synths must
      // stop, and a renumbered one's would answer to the wrong instrument.
      const stale = before.filter((inst) => drop.has(inst.id)).map((inst) => inst.id);
      before.filter((inst) => !drop.has(inst.id)).forEach((inst, i) => {
        if (inst.id !== i + 1) stale.push(inst.id);
      });
      set((state) => {
        if (drop.size === 0 || drop.size >= state.instruments.length) return;
        for (const inst of state.instruments) if (drop.has(inst.id)) revokeInstrumentSampleUrls(inst.sample);
        const kept = state.instruments.filter((inst) => !drop.has(inst.id));
        const oldCurrent = state.currentInstrumentId;
        let current: number | null = null;
        kept.forEach((inst, i) => {
          if (inst.id === oldCurrent) current = i + 1;
          inst.id = i + 1;
          // The live MusicLine module is rebuilt from this list on re-export,
          // so the chip-RAM instrument slot follows the new position.
          if (inst.metadata?.mlInstIdx !== undefined) inst.metadata.mlInstIdx = i;
        });
        state.instruments = kept;
        state.currentInstrumentId = current ?? kept[0].id;
      });
      disposeEngineInstruments(stale);
      triggerWasmReexport();
    },

    moveInstrument: (id, direction) => {
      const list = get().instruments;
      const i = list.findIndex((inst) => inst.id === id);
      const j = direction === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= list.length) return;
      const other = list[j].id;
      // Engine synths are keyed by id: both would answer to the wrong instrument.
      disposeEngineInstruments([id, other]);
      getTrackerStoreRef().setState((draft: { patterns: Pattern[] }) => {
        applyWavesampleIdMap(draft.patterns, new Map([[id, other], [other, id]]));
      });
      set((state) => {
        const a = state.instruments[i];
        const b = state.instruments[j];
        [a.id, b.id] = [b.id, a.id];
        [state.instruments[i], state.instruments[j]] = [b, a];
      });
      triggerWasmReexport();
    },

    cloneInstrument: (id) => {
      const original = get().instruments.find((inst) => inst.id === id);
      if (!original) return id;
      if (refuseSynth(original.synthType)) return -1;

      // A sample clone in a song with a slot limit (a loaded MOD/S3M) takes the lowest empty slot,
      // under its own "(Copy)" name, else nothing is made.
      const slot = original.synthType === 'Sampler' || original.synthType === 'Player'
        ? takeSampleSlot(get().instruments) : undefined;
      if (typeof slot === 'object') { notify.warning(slot.refusal); return -1; }
      const existingIds = get().instruments.map((i) => i.id);
      const newId = slot ?? findNextId(existingIds);
      if (newId === undefined) { notify.warning(instrumentIdRefusal(existingIds, 1)); return -1; }
      const reused = get().instruments.some((i) => i.id === newId);

      set((state) => {
        const cloned: InstrumentConfig = structuredClone(original);
        cloned.id = newId;
        cloned.name = capName(`${original.name} (Copy)`);
        cloned.effects = withUniqueEffectIds(cloned.effects ?? [], effectIdsBeside(state.instruments, newId));
        const at = state.instruments.findIndex((i) => i.id === newId);
        if (at >= 0) state.instruments[at] = cloned; else state.instruments.push(cloned);
        state.currentInstrumentId = newId;
      });
      if (reused) getToneEngine().invalidateInstrument(newId);

      return newId;
    },

    resetInstrument: (_id) => {
      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === _id);
        if (instrument) {
          const currentSynthType = instrument.synthType;
          const defaultInst = getInitialConfig(currentSynthType);
          
          Object.assign(instrument, {
            ...defaultInst,
            synthType: currentSynthType,
            name: instrument.name, // Keep the name
            tb303: undefined,
            drumMachine: undefined,
            chipSynth: undefined,
            pwmSynth: undefined,
            wavetable: undefined,
            granular: undefined,
            superSaw: undefined,
            polySynth: undefined,
            organ: undefined,
            stringMachine: undefined,
            formantSynth: undefined,
            furnace: undefined,
            chiptuneModule: undefined,
            wobbleBass: undefined,
            drumKit: undefined,
            dubSiren: undefined,
            spaceLaser: undefined,
            synare: undefined,
            v2: undefined,
          });

          // Initialize the appropriate config for the synth type
          if (currentSynthType === 'TB303' || currentSynthType === 'Buzz3o3') {
            instrument.tb303 = { ...DEFAULT_TB303 };
            if (currentSynthType === 'Buzz3o3') {
              instrument.buzzmachine = { 
                ...DEFAULT_BUZZMACHINE, 
                machineType: 'OomekAggressor',
                parameters: {
                  0: 0,    // SAW
                  1: 0x78, // Cutoff
                  2: 0x40, // Reso
                  3: 0x40, // EnvMod
                  4: 0x40, // Decay
                  5: 0x40, // Accent
                  6: 100,  // Tuning
                  7: 100,  // Vol
                }
              };
            }
          } else if (currentSynthType === 'DubSiren') {
            instrument.dubSiren = { ...DEFAULT_DUB_SIREN };
          } else if (currentSynthType === 'SpaceLaser') {
            instrument.spaceLaser = { ...DEFAULT_SPACE_LASER };
          } else if (currentSynthType === 'V2') {
            instrument.v2 = { ...DEFAULT_V2 };
          } else if (currentSynthType === 'Synare') {
            instrument.synare = { ...DEFAULT_SYNARE };
          } else if (currentSynthType === 'ReRebirth303') {
            instrument.rebirth303 = { ...DEFAULT_REBIRTH303 };
          } else if (currentSynthType === 'ReRebirth808') {
            instrument.rebirth808 = { ...DEFAULT_REBIRTH808 };
          } else if (currentSynthType === 'ReRebirth909') {
            instrument.rebirth909 = { ...DEFAULT_REBIRTH909 };
          } else if (currentSynthType.startsWith('Furnace')) {
            const furnaceConfig = getDefaultFurnaceConfig(currentSynthType);
            if (furnaceConfig) {
              instrument.furnace = furnaceConfig;
            }
          }
          // Other synth types use the generic oscillator/envelope/filter which are already set
        }
      });

      // Invalidate the cached Tone.js instrument so it gets recreated
      try {
        const engine = getToneEngine();
        engine.invalidateInstrument(_id);
      } catch (error) {
        console.warn('[InstrumentStore] Could not invalidate instrument:', error);
      }
    },

    bakeInstrument: async (id, bakeType = 'lite') => {
      const state = get();
      const instrument = state.instruments.find((inst) => inst.id === id);
      if (!instrument || instrument.synthType === 'Sampler') return;

      // Prevent concurrent bakes on the same instrument
      if (bakingInstruments.has(id)) {
        console.warn(`[InstrumentStore] Instrument ${id} is already being baked, skipping.`);
        return;
      }
      bakingInstruments.add(id);

      try {
        const engine = getToneEngine();

        // Revoke any existing sample URLs before creating new ones (re-baking case)
        if (instrument.sample) {
          revokeInstrumentSampleUrls(instrument.sample);
        }

        // Preservation: Deep clone current config BEFORE switching to Sampler
        // Must use deep clone to avoid nested objects being mutated
        const preservedConfig = structuredClone(instrument);
        delete preservedConfig.metadata; // Avoid recursion

        const print = await printInstrument(preservedConfig, bakeType, true);

        set((state) => {
          const inst = state.instruments.find((i) => i.id === id);
          if (inst) {
            inst.metadata = {
              ...inst.metadata,
              preservedSynth: {
                synthType: inst.synthType,
                config: preservedConfig,
                bakeType
              }
            };
            inst.synthType = 'Sampler';
            inst.sample = {
              url: '', // Pro has a multiMap instead
              ...print,
              baseNote: 'C4',
              detune: 0,
              loop: false,
              loopStart: 0,
              loopEnd: 0,
              reverse: false,
              playbackRate: 1,
            };
            // Clear configs
            inst.tb303 = undefined; inst.dubSiren = undefined; inst.spaceLaser = undefined;
            inst.synare = undefined; inst.furnace = undefined; inst.chipSynth = undefined;
            inst.pwmSynth = undefined; inst.wobbleBass = undefined;
          }
        });

        engine.invalidateInstrument(id);
      } catch (error) {
        console.error('[InstrumentStore] Failed to bake instrument:', error);
        notify.error(`Could not bake "${instrument.name}". It is still the synth it was.`);
      } finally {
        // Release the baking lock
        bakingInstruments.delete(id);
      }
    },

    unbakeInstrument: (id) => {
      set((state) => {
        const inst = state.instruments.find((i) => i.id === id);
        if (inst && inst.metadata?.preservedSynth) {
          const { synthType, config } = inst.metadata.preservedSynth;

          // Revoke blob URLs before clearing sample to prevent memory leaks
          revokeInstrumentSampleUrls(inst.sample);

          // Preserve other metadata but remove the synth restoration flag
          const otherMetadata = { ...inst.metadata };
          delete otherMetadata.preservedSynth;

          // Restore original synth configuration and effects
          Object.assign(inst, config);
          inst.synthType = synthType;
          inst.metadata = otherMetadata;

          // Clear sample config
          inst.sample = undefined;
        }
      });

      // Invalidate engine instance and rebuild effects
      try {
        const engine = getToneEngine();
        engine.invalidateInstrument(id);
        const inst = get().instruments.find(i => i.id === id);
        if (inst) {
          engine.rebuildInstrumentEffects(id, inst.effects);
        }
      } catch {
        // Ignored
      }
    },

    autoBakeInstruments: async () => {
      const instrumentsToBake = get().instruments.filter(
        (inst) => inst.metadata?.preservedSynth && !inst.sample?.url && !inst.sample?.multiMap && !bakingInstruments.has(inst.id)
      );

      for (const inst of instrumentsToBake) {
        const preserved = inst.metadata!.preservedSynth!;
        const tempConfig = { ...inst, ...preserved.config, id: inst.id, synthType: preserved.synthType } as InstrumentConfig;
        bakingInstruments.add(inst.id);
        try {
          const engine = getToneEngine();
          engine.invalidateInstrument(inst.id); // the silent sampler, so printInstrument sees the synth
          const print = await printInstrument(tempConfig, preserved.bakeType || 'lite', false);
          if (!print) {
            // An older song that lost the recording of a live synth: play the synth itself
            get().unbakeInstrument(inst.id);
            continue;
          }
          set((state) => {
            const currentInst = state.instruments.find((i) => i.id === inst.id);
            if (currentInst?.metadata?.preservedSynth && currentInst.sample) Object.assign(currentInst.sample, print);
          });
          engine.invalidateInstrument(inst.id);
        } catch (error) {
          console.error(`[InstrumentStore] Failed to auto-bake instrument ${inst.id}:`, error);
        } finally {
          bakingInstruments.delete(inst.id);
        }
      }
    },

    // Effects
    // Add effect with full configuration (for unified effects system)
    addEffectConfig: (instrumentId, effect) => {
      console.log('[InstrumentStore] addEffectConfig called for instrumentId:', instrumentId, 'effect type:', effect.type);
      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === instrumentId);
        if (instrument) {
          instrument.effects.push(createEffectFromConfig(effect));
          console.log('[InstrumentStore] addEffectConfig: effect added, total effects:', instrument.effects.length);
        } else {
          console.warn('[InstrumentStore] addEffectConfig: instrument not found');
        }
      });

      // Rebuild instrument effect chain in audio engine (async for neural effects)
      const instrument = get().instruments.find((inst) => inst.id === instrumentId);
      if (instrument) {
        console.log('[InstrumentStore] addEffectConfig: calling rebuildInstrumentEffects with', instrument.effects.length, 'effects');
        (async () => {
          try {
            const engine = getToneEngine();
            await engine.rebuildInstrumentEffects(instrumentId, instrument.effects);
            console.log('[InstrumentStore] addEffectConfig: rebuildInstrumentEffects completed');
          } catch (error) {
            console.warn('[InstrumentStore] Could not rebuild instrument effects:', error);
          }
        })();
      } else {
        console.warn('[InstrumentStore] addEffectConfig: instrument not found for rebuild');
      }
    },

    removeEffect: (instrumentId, effectId) => {
      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === instrumentId);
        if (instrument) {
          const updated = removeEffectFromList(instrument.effects, effectId);
          if (updated) instrument.effects = updated;
        }
      });

      // Rebuild instrument effect chain in audio engine (async for neural effects)
      const instrument = get().instruments.find((inst) => inst.id === instrumentId);
      if (instrument) {
        (async () => {
          try {
            const engine = getToneEngine();
            await engine.rebuildInstrumentEffects(instrumentId, instrument.effects);
          } catch (error) {
            console.warn('[InstrumentStore] Could not rebuild instrument effects:', error);
          }
        })();
      }
    },

    updateEffect: (instrumentId, effectId, updates) => {
      // Structural change (enable/disable) → synchronous store write + rebuild
      if (updates.enabled !== undefined) {
        set((state) => {
          const instrument = state.instruments.find((inst) => inst.id === instrumentId);
          if (instrument) {
            const idx = instrument.effects.findIndex((eff) => eff.id === effectId);
            if (idx !== -1) {
              instrument.effects[idx] = applyEffectUpdates(instrument.effects[idx], updates);
            }
          }
        });
        const instrument = get().instruments.find((inst) => inst.id === instrumentId);
        if (instrument) {
          (async () => {
            try {
              const engine = getToneEngine();
              await engine.rebuildInstrumentEffects(instrumentId, instrument.effects);
            } catch (error) {
              console.warn('[InstrumentStore] Could not rebuild instrument effects:', error);
            }
          })();
        }
        return;
      }

      // Parameter/wet change → immediate engine update + batched store write
      const instrument = get().instruments.find((inst) => inst.id === instrumentId);
      const effect = instrument?.effects.find((eff) => eff.id === effectId);
      if (!effect) return;

      // Merge with updates queued this frame; parameters merge per key
      const batchKey = `instfx-${instrumentId}-${effectId}`;
      const prev = pendingEffectUpdates.get(batchKey);
      const queued: Partial<EffectConfig> = { ...prev, ...updates };
      if (prev?.parameters || updates.parameters) {
        queued.parameters = { ...prev?.parameters, ...updates.parameters };
      }
      pendingEffectUpdates.set(batchKey, queued);
      const withParams = (eff: EffectConfig): Partial<EffectConfig> =>
        queued.parameters ? { ...queued, parameters: { ...eff.parameters, ...queued.parameters } } : queued;

      // Compute merged effect for engine call
      const mergedEffect = applyEffectUpdates({ ...effect }, withParams(effect));

      // Immediate engine update (outside Immer)
      try {
        const engine = getToneEngine();
        engine.updateInstrumentEffectParams(effectId, overHeldLanes(effect, mergedEffect));
        if (mergedEffect.parameters.bpmSync === 1) {
          engine.updateBpmSyncedEffects(engine.getBPM());
        }
      } catch {
        // Engine not initialized yet
      }

      // Batched store write
      batch(batchKey, (state) => {
        pendingEffectUpdates.delete(batchKey);
        const inst = state.instruments.find((i) => i.id === instrumentId);
        if (inst) {
          const idx = inst.effects.findIndex((eff) => eff.id === effectId);
          if (idx !== -1) {
            inst.effects[idx] = applyEffectUpdates(inst.effects[idx], withParams(inst.effects[idx]));
          }
        }
      });
    },

    reorderEffects: (instrumentId, fromIndex, toIndex) => {
      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === instrumentId);
        if (instrument) {
          instrument.effects = reorderEffectsList(instrument.effects, fromIndex, toIndex);
        }
      });

      // Rebuild instrument effect chain in audio engine (async for neural effects)
      const instrument = get().instruments.find((inst) => inst.id === instrumentId);
      if (instrument) {
        (async () => {
          try {
            const engine = getToneEngine();
            await engine.rebuildInstrumentEffects(instrumentId, instrument.effects);
          } catch (error) {
            console.warn('[InstrumentStore] Could not rebuild instrument effects:', error);
          }
        })();
      }
    },

    // Presets
    loadPreset: (preset, targetInstrumentId) => {
      preset = { ...preset, config: ownInstrument(preset.config) };
      if (refuseSynth(preset.config.synthType)) return;
      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === targetInstrumentId);
        if (instrument) {
          Object.assign(instrument, preset.config);
          instrument.id = targetInstrumentId; // Preserve the ID
          if (preset.config.name) instrument.name = capName(preset.config.name);
          if (preset.config.effects) instrument.effects = withUniqueEffectIds(preset.config.effects as EffectConfig[], effectIdsBeside(state.instruments, targetInstrumentId));
        }
      });

      // Invalidate the cached Tone.js instrument so it gets recreated with new config
      try {
        const engine = getToneEngine();
        engine.invalidateInstrument(targetInstrumentId);
      } catch (error) {
        console.warn('[InstrumentStore] Could not invalidate instrument:', error);
      }
    },

    saveAsPreset: (instrumentId, name, category) =>
      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === instrumentId);
        if (instrument) {
          state.presets.push(buildPreset(instrument, name, category));
        }
      }),

    // Import instruments from song file
    loadInstruments: (newInstruments, options) => {
      newInstruments = newInstruments.map(ownInstrument);

      // Recognize Cinter instruments by their sample names (any import path funnels
      // through here). Tags param-encoded sample voices as live Cinter synths;
      // already-recognized and non-Cinter instruments are left untouched.
      try { recognizeCinter4Instruments(newInstruments); } catch { /* non-fatal */ }

      // Auto-harvest this song's synth voices into the preset library so they
      // become selectable in the synth editor's preset dropdown. Sample voices
      // are skipped; dedup means tab-switches/undo re-runs are no-ops. Lazy +
      // fire-and-forget to keep it off the load hot path and avoid import cycles.
      {
        const sourceSong = options?.sourceSong ?? '';
        const toHarvest = newInstruments;
        void import('./usePresetStore').then(({ usePresetStore }) => {
          try { usePresetStore.getState().harvestFromSong(toHarvest, sourceSong); } catch { /* non-fatal */ }
        }).catch(() => { /* non-fatal */ });
      }

      // A CZ-101 instrument carries its own patch; list it in this browser's User library (by content, once)
      try { adoptCz101TonesFrom(newInstruments); } catch { /* non-fatal */ }

      // Revoke blob URLs from old instruments to prevent memory leaks
      get().instruments.forEach((inst) => {
        revokeInstrumentSampleUrls(inst.sample);
      });

      // Dispose ALL instruments in the engine (not just matching IDs)
      // This prevents orphaned synths from old songs with different ID ranges
      const engine = getToneEngine();
      engine.disposeAllInstruments();

      // Migrate old instruments (backward compatibility)
      // Also fix any out-of-range IDs (e.g. Date.now() timestamps from older versions)
      const usedIds = new Set<number>();
      const effectIds = new Set<string>();
      const migratedInstruments = newInstruments.map(inst => {
        // Ensure complete config for the synthType
        const completeInst = ensureCompleteInstrumentConfig(withoutBlobPrints(inst));

        // Sanitize out-of-range or duplicate IDs to valid 1-128 range
        if (completeInst.id < 1 || completeInst.id > 128 || usedIds.has(completeInst.id)) {
          let newId = -1; // sentinel: no available slot
          for (let id = 1; id <= 128; id++) {
            if (!usedIds.has(id)) { newId = id; break; }
          }
          if (newId === -1) {
            // All 128 slots exhausted — skip this instrument to prevent duplicate key collisions
            return null;
          }
          completeInst.id = newId;
        }
        usedIds.add(completeInst.id);

        return {
          ...completeInst,
          // Preserve the saved synthType — never force-override it
          // (Previous migration forced TB303 if inst.tb303 existed, but
          // createInstrument deep-merges with defaults that always include tb303,
          // causing every Sampler/Player/etc. to revert to TB303 on reload)
          synthType: inst.synthType,
          // Preserve XRNS data for demoscene synths (WaveSabre, Oidos, Tunefish)
          xrns: inst.xrns,
          // Add type field if missing (backward compatibility)
          // Sampler = sample, everything else = synth
          type: inst.type || (inst.synthType === 'Sampler' ? 'sample' as const : 'synth' as const),
          // Migrate old effects without category field
          effects: withUniqueEffectIds(inst.effects ?? [], effectIds).map(effect => ({
            ...effect,
            // Add category if missing - default to 'tonejs' for old saved songs
            category: effect.category || ('tonejs' as const),
          })),
        };
      }).filter((inst): inst is NonNullable<typeof inst> => inst !== null);

      // Defer the state update so the caller's own render pass finishes first
      // during zustand setState — prevents BindingError: "Expected null or instance of Node"
      queueMicrotask(() => {
        set((state) => {
          releaseAllNumbers();
          state.instruments = migratedInstruments;
          state.currentInstrumentId = migratedInstruments.length > 0 ? migratedInstruments[0].id : null;
          state.instrumentLoadVersion = (state.instrumentLoadVersion ?? 0) + 1;
        });

        // Preload instruments so WASM synths (TB303, Furnace, OPL3, etc.) are initialized
        // before playback starts. Without this, on-demand creation in getInstrument()
        // returns synths whose AudioWorklet hasn't loaded yet → silent notes.
        if (!options?.skipPreload) {
          getToneEngine().preloadInstruments(migratedInstruments).catch(err => {
            console.warn('[InstrumentStore] Instrument preload failed:', err);
          });
        }

        // Kick off CED instrument classification — reset dedup state so a fresh
        // song load reclassifies even if the same sample URLs appeared in a prior song.
        void import('@stores/useInstrumentTypeStore').then(({ useInstrumentTypeStore }) => {
          useInstrumentTypeStore.getState().resetClassified();
          useInstrumentTypeStore.getState().classifyInstruments(migratedInstruments);
        });
      });
    },

    loadFurnaceInstrument: (buffer, targetId) => {
      if (refuseSynth('Furnace')) return;
      try {
        const { name, config } = FurnaceParser.parse(buffer);
        if (targetId !== undefined) {
          set((state) => {
            const inst = state.instruments.find((x) => x.id === targetId);
            if (!inst) return;
            inst.furnace = config;
            // A stale raw Furnace blob would override the freshly parsed config in the hardware editor.
            delete inst.rawBinaryData;
            if (name) inst.name = capName(name);
          });
          return;
        }
        const newId = takeNewIds(get().instruments.map((i) => i.id), 1)?.[0];
        if (newId === undefined) return;

        set((state) => {
          const newInstrument: InstrumentConfig = {
            id: newId,
            name: capName(name || 'Furnace Patch'),
            type: 'synth',
            synthType: 'Furnace',
            furnace: config,
            effects: [],
            volume: -6,
            pan: 0,
          };
          state.instruments.push(newInstrument);
          state.currentInstrumentId = newId;
        });
      } catch (error) {
        console.error('[InstrumentStore] Failed to load Furnace instrument:', error);
      }
    },

    // Transform sample instrument to synth (MOD/XM import feature)
    transformInstrument: (instrumentId, targetSynthType, mappingStrategy) => {
      if (refuseSynth(targetSynthType)) return;
      const instrument = get().instruments.find((inst) => inst.id === instrumentId);

      if (!instrument) {
        console.error('[InstrumentStore] Instrument not found:', instrumentId);
        return;
      }

      if (instrument.synthType !== 'Sampler') {
        console.error('[InstrumentStore] Can only transform Sampler instruments');
        return;
      }

      // Preserve original sample configuration
      const preservedSample = instrument.sample
        ? {
            ...instrument.sample,
            envelope: instrument.envelope || { ...DEFAULT_ENVELOPE },
          }
        : undefined;

      if (!preservedSample) {
        console.error('[InstrumentStore] No sample data to preserve');
        return;
      }

      // Get suggested config based on strategy
      let synthConfig: Record<string, unknown>;

      if (mappingStrategy === 'analyze') {
        // Import analysis functions (dynamic import to avoid circular dependencies)
        import('@/lib/import/InstrumentConverter').then(({ analyzeSample, suggestSynthConfig }) => {
          // Analyze sample if we have the data
          const analysis = analyzeSample(
            {
              id: instrumentId,
              name: instrument.name,
              pcmData: preservedSample.audioBuffer || new ArrayBuffer(0),
              loopStart: preservedSample.loopStart,
              loopLength: preservedSample.loopEnd - preservedSample.loopStart,
              loopType: preservedSample.loop ? 'forward' : 'none',
              volume: 64,
              finetune: 0,
              relativeNote: 0,
              panning: 128,
              bitDepth: 16,
              sampleRate: 44100,
              length: 1000,
            },
            instrument.metadata?.originalEnvelope
          );

          synthConfig = suggestSynthConfig(targetSynthType, analysis);

          // Update the instrument with analyzed config
          performTransformation(instrumentId, targetSynthType, synthConfig, preservedSample);
        });
      } else {
        // Use default config
        synthConfig = getDefaultConfigForSynthType(targetSynthType);
        performTransformation(instrumentId, targetSynthType, synthConfig, preservedSample);
      }

      function performTransformation(
        id: number,
        synthType: InstrumentConfig['synthType'],
        config: Record<string, unknown>,
        preserved: Record<string, unknown>,
      ) {
        set((state) => {
          const inst = state.instruments.find((i) => i.id === id);
          if (!inst) return;

          // Clear synth-specific configs
          delete inst.tb303;
          delete inst.polySynth;
          delete inst.wavetable;
          delete inst.granular;
          delete inst.superSaw;
          delete inst.organ;
          delete inst.drumMachine;
          delete inst.chipSynth;
          delete inst.pwmSynth;
          delete inst.stringMachine;
          delete inst.formantSynth;
          delete inst.sample;

          // Set new synth type and config
          inst.type = 'synth'; // Transformed to synth
          inst.synthType = synthType;

          // Assign synth-specific config: the four nested-config types use camelCase keys;
          // every other type's default is top-level oscillator/envelope (simple Tone.js voices)
          const nestedKey = ({ TB303: 'tb303', PolySynth: 'polySynth', Wavetable: 'wavetable', ChipSynth: 'chipSynth' } as const)[
            synthType as 'TB303' | 'PolySynth' | 'Wavetable' | 'ChipSynth'
          ];
          if (synthType === 'PolySynth') Object.assign(inst, polySynthPatch(config));
          else if (nestedKey) (inst[nestedKey] as unknown) = config;
          else Object.assign(inst, config);

          // Update metadata
          if (!inst.metadata) {
            inst.metadata = {};
          }

          inst.metadata.preservedSample = preserved as typeof inst.metadata.preservedSample;

          if (!inst.metadata.transformHistory) {
            inst.metadata.transformHistory = [];
          }

          inst.metadata.transformHistory.push({
            timestamp: new Date().toISOString(),
            fromType: 'Sampler',
            toType: synthType,
          });
          // Cap transform history to prevent unbounded growth
          if (inst.metadata.transformHistory.length > 20) {
            inst.metadata.transformHistory = inst.metadata.transformHistory.slice(-20);
          }
        });

        // Invalidate instrument in audio engine
        try {
          const engine = getToneEngine();
          engine.invalidateInstrument(id);
        } catch (error) {
          console.warn('[InstrumentStore] Could not invalidate instrument:', error);
        }
      }

      function getDefaultConfigForSynthType(synthType: InstrumentConfig['synthType']): Record<string, unknown> {
        switch (synthType) {
          case 'TB303':
            return { ...DEFAULT_TB303 };
          case 'PolySynth':
            return {
              voiceCount: 8,
              voiceType: 'Synth' as const,
              stealMode: 'oldest' as const,
              oscillator: { ...DEFAULT_OSCILLATOR },
              envelope: { ...DEFAULT_ENVELOPE },
              portamento: 0,
            };
          case 'Wavetable':
            return {
              wavetableId: 'basic-saw',
              morphPosition: 0,
              morphModSource: 'none' as const,
              morphModAmount: 50,
              morphLFORate: 2,
              unison: { voices: 1, detune: 10, stereoSpread: 50 },
              envelope: { ...DEFAULT_ENVELOPE },
              filter: { ...DEFAULT_FILTER, cutoff: 8000, resonance: 20, envelopeAmount: 0 },
              filterEnvelope: { ...DEFAULT_ENVELOPE },
            };
          case 'ChipSynth':
            return {
              channel: 'pulse1' as const,
              pulse: { duty: 50 as const },
              bitDepth: 8,
              sampleRate: 22050,
              envelope: { ...DEFAULT_ENVELOPE, attack: 5, decay: 300 },
              vibrato: { speed: 6, depth: 0, delay: 200 },
              arpeggio: { enabled: false, speed: 15, pattern: [0, 4, 7] },
            };
          default:
            return { oscillator: { ...DEFAULT_OSCILLATOR }, envelope: { ...DEFAULT_ENVELOPE } };
        }
      }
    },

    // Revert synth instrument back to original sample
    revertToSample: (instrumentId) => {
      const instrument = get().instruments.find((inst) => inst.id === instrumentId);

      if (!instrument) {
        console.error('[InstrumentStore] Instrument not found:', instrumentId);
        return;
      }

      const preservedSample = instrument.metadata?.preservedSample;

      if (!preservedSample) {
        console.error('[InstrumentStore] No preserved sample data to revert to');
        return;
      }

      set((state) => {
        const inst = state.instruments.find((i) => i.id === instrumentId);
        if (!inst) return;

        // Clear all synth-specific configs
        delete inst.tb303;
        delete inst.polySynth;
        delete inst.wavetable;
        delete inst.granular;
        delete inst.superSaw;
        delete inst.organ;
        delete inst.drumMachine;
        delete inst.chipSynth;
        delete inst.pwmSynth;
        delete inst.stringMachine;
        delete inst.formantSynth;

        // Restore Sampler config
        inst.type = 'sample'; // Reverted to sample
        inst.synthType = 'Sampler';
        inst.sample = {
          audioBuffer: preservedSample.audioBuffer,
          url: preservedSample.url,
          baseNote: preservedSample.baseNote,
          detune: preservedSample.detune,
          loop: preservedSample.loop,
          loopStart: preservedSample.loopStart,
          loopEnd: preservedSample.loopEnd,
          reverse: false,
          playbackRate: 1.0,
        };
        inst.envelope = preservedSample.envelope;
      });

      // Invalidate instrument in audio engine
      try {
        const engine = getToneEngine();
        engine.invalidateInstrument(instrumentId);
      } catch (error) {
        console.warn('[InstrumentStore] Could not invalidate instrument:', error);
      }
    },

    // Destructive Editing Actions
    reverseSample: async (id) => {
      const inst = get().instruments.find((i) => i.id === id);
      if (!inst?.sample?.audioBuffer) return;

      const arrayBuffer = await processSampleReverse(inst.sample.audioBuffer, getToneEngine());

      set((state) => {
        const instrument = state.instruments.find((i) => i.id === id);
        if (instrument?.sample) {
          instrument.sample.audioBuffer = arrayBuffer;
        }
      });

      getToneEngine().invalidateInstrument(id);
    },

    normalizeSample: async (id) => {
      const inst = get().instruments.find((i) => i.id === id);
      if (!inst?.sample?.audioBuffer) return;

      const arrayBuffer = await processSampleNormalize(inst.sample.audioBuffer, getToneEngine());

      set((state) => {
        const instrument = state.instruments.find((i) => i.id === id);
        if (instrument?.sample) {
          instrument.sample.audioBuffer = arrayBuffer;
        }
      });

      getToneEngine().invalidateInstrument(id);
    },

    invertLoopSample: async (id) => {
      const inst = get().instruments.find((i) => i.id === id);
      if (!inst?.sample?.audioBuffer || !inst.sample.loop) return;

      const arrayBuffer = await processSampleInvertLoop(
        inst.sample.audioBuffer,
        inst.sample.loopStart,
        inst.sample.loopEnd,
        getToneEngine(),
      );

      set((state) => {
        const instrument = state.instruments.find((i) => i.id === id);
        if (instrument?.sample) {
          instrument.sample.audioBuffer = arrayBuffer;
        }
      });

      getToneEngine().invalidateInstrument(id);
    },

    updateSampleBuffer: async (id, audioBuffer) => {
      const inst = get().instruments.find((i) => i.id === id);
      if (!inst?.sample) return;

      // Encode the AudioBuffer to ArrayBuffer for storage
      const arrayBuffer = await getToneEngine().encodeAudioData(audioBuffer);

      set((state) => {
        const instrument = state.instruments.find((i) => i.id === id);
        if (instrument?.sample) {
          instrument.sample.audioBuffer = arrayBuffer;
        }
      });

      // Force ToneEngine to reload the instrument with the new buffer
      getToneEngine().invalidateInstrument(id);
    },

    // Beat Slicer Actions
    removeSlice: (instrumentId, sliceId) => {
      set((state) => {
        const instrument = state.instruments.find((inst) => inst.id === instrumentId);
        if (instrument?.sample?.slices) {
          const updated = computeSliceRemoval(instrument.sample.slices, sliceId);
          if (updated) instrument.sample.slices = updated;
        }
      });
    },

    createSlicedInstruments: async (sourceId, slices, namePrefix = 'Slice', reverse = false) => {
      const sourceInstrument = get().instruments.find((inst) => inst.id === sourceId);
      const existingIds = get().instruments.map((i) => i.id);

      // A Furnace PCM voice (its own userSample or the loaded module's sample): each slice is a copy of the
      // voice with the slice PCM as its userSample (the chip plays it).
      const userSample = sourceInstrument?.synthType.startsWith('Furnace')
        ? furnaceVoicePcm(sourceInstrument.furnace,
          (getFormatStoreRefOrNull()?.getState() as { furnaceSamples?: FurnaceModuleSample[] | null } | undefined)?.furnaceSamples) : undefined;
      if (sourceInstrument && userSample) {
        const newInstrumentIds = takeNewIds(existingIds, slices.length, SLICE_ID_WAY_OUT);
        if (!newInstrumentIds) return [];
        // Slice frames are the slicer's decode of the voice: the context rate, not the chip rate.
        const made = buildFurnaceSlicedInstruments(
          sourceInstrument, slices, newInstrumentIds, userSample, namePrefix, reverse, getDevilboxAudioContext().sampleRate,
        );
        // All or none: slices past the chip's sample memory would be dropped or clipped by Furnace.
        const memoryRefusal = await furnaceSliceMemoryRefusal(sourceInstrument.synthType, sourceInstrument.furnace!,
          made.map((m) => (m.furnace?.userSample ?? m.furnace?.userSamples?.[0])?.data.length ?? 0));
        if (memoryRefusal) { notify.error(memoryRefusal); return []; }
        set((state) => {
          state.instruments.push(...made);
          if (newInstrumentIds.length > 0) state.currentInstrumentId = newInstrumentIds[0];
        });
        if (sourceInstrument.synthType === 'FurnaceOPNB' || sourceInstrument.synthType === 'FurnaceOPNBB') {
          // Neo Geo V ROM: 4-bit ADPCM in 256-byte blocks, per slice.
          const bytes = made.map((m) => Math.ceil(Math.ceil((m.furnace?.userSample?.data.length ?? 0) / 2) / 256) * 256);
          notify.info(`Slice sample ROM: ${bytes.reduce((a, b) => a + b, 0)} bytes (${bytes.join(', ')} per slice)`);
        }
        return newInstrumentIds;
      }

      const sourceAudio = sliceSourceAudio(sourceInstrument);
      if (!sourceInstrument || !sourceAudio) {
        console.error('[InstrumentStore] Source instrument has no sample');
        notify.error('The source instrument has no sample to slice');
        return [];
      }

      const newInstrumentIds = await takeSliceIds(get().instruments, slices.length);
      if (!newInstrumentIds) return [];

      try {
        const engine = getToneEngine();
        const audioBuffer = await engine.decodeAudioData(await sliceSourceBytes(sourceAudio));

        const newInstruments = buildSlicedInstruments(
          sourceInstrument, slices, newInstrumentIds, audioBuffer, namePrefix, reverse,
        );

        let reused: number[] = [];
        set((state) => {
          reused = placeInSlots(state.instruments, newInstruments);
          if (newInstrumentIds.length > 0) {
            state.currentInstrumentId = newInstrumentIds[0];
          }
        });
        for (const id of reused) engine.invalidateInstrument(id);

        return newInstrumentIds;
      } catch (error) {
        console.error('[InstrumentStore] Failed to create sliced instruments:', error);
        notify.error('Could not create the slice instruments');
        return [];
      }
    },

    createDrumKitFromSlices: async (sourceId, slices, namePrefix = 'Kit') => {
      const sourceInstrument = get().instruments.find((inst) => inst.id === sourceId);
      // A Furnace PCM voice: one Furnace instrument, each slice a sample on its own key (Furnace note map).
      const voicePcm = sourceInstrument?.synthType.startsWith('Furnace')
        ? furnaceVoicePcm(sourceInstrument.furnace,
          (getFormatStoreRefOrNull()?.getState() as { furnaceSamples?: FurnaceModuleSample[] | null } | undefined)?.furnaceSamples) : undefined;
      if (sourceInstrument && voicePcm) {
        const kitId = takeNewIds(get().instruments.map((i) => i.id), 1, SLICE_ID_WAY_OUT)?.[0];
        if (kitId === undefined) return null;
        // Slice frames are the slicer's decode of the voice: the context rate, not the chip rate.
        const kit = buildFurnaceDrumKit(sourceInstrument, slices, kitId, voicePcm, namePrefix, getDevilboxAudioContext().sampleRate);
        set((state) => {
          state.instruments.push(kit);
          state.currentInstrumentId = kitId;
        });
        return kitId;
      }
      const sourceAudio = sliceSourceAudio(sourceInstrument);
      if (!sourceInstrument || !sourceAudio) {
        console.error('[InstrumentStore] Source instrument has no sample');
        notify.error('The source instrument has no sample to slice');
        return null;
      }

      // The slices are sample instruments: the song's empty sample slots, as createSlicedInstruments.
      const sliceIds = await takeSliceIds(get().instruments, slices.length);
      if (!sliceIds) return null;
      const drumKitId = takeNewIds([...get().instruments.map((i) => i.id), ...sliceIds], 1, SLICE_ID_WAY_OUT)?.[0];
      if (drumKitId === undefined) return null;

      const engine = getToneEngine();

      try {
        const audioBuffer = await engine.decodeAudioData(await sliceSourceBytes(sourceAudio));

        const { kit, sliceInstruments } = buildDrumKitFromSlices(
          sourceInstrument, slices, audioBuffer, sliceIds, drumKitId, namePrefix,
        );

        let reused: number[] = [];
        set((state) => {
          reused = placeInSlots(state.instruments, sliceInstruments);
          state.instruments.push(kit);
          state.currentInstrumentId = drumKitId;
        });
        for (const id of reused) engine.invalidateInstrument(id);

        return drumKitId;
      } catch (error) {
        console.error('[InstrumentStore] Failed to create drum kit from slices:', error);
        notify.error('Could not create the drum kit');
        return null;
      }
    },

    // Reset to initial state (for new project/tab)
    reset: () => {
      releaseAllNumbers();
      instrumentOctave = null;
      // First invalidate all existing instruments in the engine
      const engine = getToneEngine();
      get().instruments.forEach((inst) => {
        try {
          engine.invalidateInstrument(inst.id);
        } catch {
          // Ignore errors during invalidation
        }
      });

      set((state) => {
        state.instruments = [];
        state.currentInstrumentId = 0;
        state.presets = [];
      });

    },
  };
  })
);

// libopenmpt plays every Sampler note of a song (ToneEngine leaves them to
// it), so a Sampler added or reloaded after the song's module was built must
// reach that module, or its notes are silent in the pattern while the keyboard
// plays them. The bridge skips instruments whose sample buffer is unchanged.
useInstrumentStore.subscribe((state, prev) => {
  if (state.instruments === prev.instruments || !OpenMPTEditBridge.isActive()) return;
  void OpenMPTEditBridge.syncSamplerInstruments(state.instruments, prev.instruments);
});

// Macros and modulators sound from the first edit, also before the song was ever played.
startModulation({
  store: useInstrumentStore,
  engine: () => getToneEngine(),
  send: (instance, instrument, values) => getAutomationPlayer().sendModulation(instance, instrument, values),
  knobOf: (parameter, config) => knobValue(parameter, config),
});

/**
 * Dev only: carry this store's data over a hot reload.
 *
 * Without it, editing anything the store imports transitively rebuilds the
 * store at its defaults and the loaded song disappears mid-session. See
 * `lib/dev/keepAcrossHmr.ts`.
 */
registerInstrumentStore(useInstrumentStore);
keepAcrossHmr(import.meta.hot, useInstrumentStore, 'instruments');
