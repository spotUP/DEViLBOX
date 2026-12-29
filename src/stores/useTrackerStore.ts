/**
 * Tracker Store - Pattern Data & Editor State
 *
 * Cursor and selection state live in useCursorStore (extracted for performance).
 */

import { isMixPatch, mixColumnsRefusal, patternMixChannels } from '@/lib/tracker/mixColumns';
import { keepAcrossHmr } from '@/lib/dev/keepAcrossHmr';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { current } from 'immer';
import { shiftPositionIndex, shiftSlotMuteKeys } from '@/lib/tracker/playbackOrder';
import { dropsChangedRows, mergePattern, mergeValue, patternPlace, sameJson } from '@/lib/tracker/patternMerge';
import type {
  ChannelData,
  Pattern,
  TrackerCell,
  ClipboardData,
  BlockSelection,
} from '@typedefs';
import type { CursorPosition } from '@typedefs';
import type { KlysNativeData } from '@/types/tracker';
import { EMPTY_CELL, CHANNEL_COLORS } from '@typedefs';
import { peekTrackerReplayer } from '@engine/TrackerReplayer';

/** A cell edit to a Furnace song: via the replayer when it holds one (a composed Neo Geo song), else to the stored native. */
function syncFurnaceCell(ch: number, pat: number, row: number, cell: Partial<import('@/types/tracker').TrackerCell>): void {
  const replayer = peekTrackerReplayer();
  if (replayer) replayer.syncCellToWasmSequencer(ch, pat, row, cell);
  // Store-to-store: no replayer exists before the first Play (and tests mock the engine module).
  else useFormatStore.getState().applyFurnaceCellEdit(useTrackerStore.getState().patternOrder, pat, ch, row, cell);
}
import { sendCellEditsToEngine, changedCells, type LiveCellEdit } from '@engine/replayer/liveCellEdits';
import { useTransportStore } from './useTransportStore';
import { gtUltraOwnsTransport, gtUltraSeek } from '@engine/gtultra/gtUltraTransport';
import { idGenerator } from '../utils/idGenerator';
import { DEFAULT_PATTERN_LENGTH, DEFAULT_NUM_CHANNELS, MAX_PATTERN_LENGTH, MAX_CHANNELS, MIN_CHANNELS, MIN_PATTERN_LENGTH } from '../constants/trackerConstants';
import { channelCountIsFixed, checkFormatViolation, getActiveFormatLimits, isFormatChecksSuppressed, isViolationConfirmed } from '@/lib/formatCompatibility';
import { instrumentIsEdited, markInstrumentEdited } from '@/lib/song/gridBaseline';
import { SYSTEM_PRESETS, DivChanType } from '../constants/systemPresets';
import { systemPresetThemeKey } from './formatTheme';
import { autoNameChannels as computeAutoNames } from '@/bridge/analysis/ChannelNaming';
import { useInstrumentStore } from './useInstrumentStore';
import { hybridRenderingKey } from '@/engine/amigahybrid/amigaHybridParams';
import { HYBRID_MAX_COLUMNS, hybridCellRefusal, hybridColumnsOfCell } from '@/engine/amigahybrid/amigaHybridCommands';
import { modulatorsOf, writeModulators } from './instrumentModulators';
import { noteVoiceKindError } from '@/engine/furnace-dispatch/noteVoiceKindGuard';
import { useProjectStore } from './useProjectStore';
import { songToSongFile, type SongMeta } from '@lib/uprough/songFile';
import { isSynthCompatibleWithChannel, getChannelBadge, getSynthBadge } from '../constants/channelTypeCompat';
import { hippelLinkedEdits, hippelSpansFor } from '@/engine/hippel/hippelLinkedCells';
import { aonLinkedEdits } from '@/lib/import/formats/artOfNoiseGrid';
import { musicMakerLinkedEdits, withMusicMakerCellLinked } from '@/lib/export/MusicMakerExporter';
import { buzLinkedEdits } from '@/lib/import/formats/buzGrid';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { sunVoxEventWrites, sunVoxLinkedEdits, sunVoxPatternEvent, type SunVoxEventWrite } from '@/lib/song/sunvoxTimeline';
import { isCoSo } from '@/engine/hippel/rebuildHippelModule';
import { moduleHeldIn, heldModuleBytes } from '@/engine/formatFileDataFields';
import { ftmMaxMeasures } from '@/engine/uade/encoders/FaceTheMusicEncoder';
import { cosoIndexForXM } from '@lib/import/formats/HippelCoSoParser';
import { exportedEditRefusal } from '@lib/import/formats/exportedEditRefusal';
import { a2mCellRefusal } from '@/lib/export/A2mExporter';
import { cellStoreRefusal, emptyRowRefusal, fieldStoreRefusal, formatOfHeldModule, noWriterRefusal } from '@/lib/import/emptyRowRefusal';
import { useHistoryStore, type ActionType, type HistoryAction, type KlysOrderFields, type PatternChange, type InstrumentChange } from './useHistoryStore';
// Late-bound access to the sibling stores that used to form an import cycle
// with this file. storeAccess is a leaf — it imports nothing — so the three
// stores no longer participate in the same module-graph cycle that caused
// Rollup to emit TDZ'd bindings in the production bundle. Type-only imports
// are erased at compile time and do not create a runtime cycle.
import type { useCursorStore as _CursorStoreType } from './useCursorStore';
import type { useEditorStore as _EditorStoreType } from './useEditorStore';
import {
  getCursorStoreRef,
  getEditorStoreRef,
  registerTrackerStore,
} from './storeAccess';
const useCursorStore = {
  get getState() { return getCursorStoreRef().getState as typeof _CursorStoreType.getState; },
  get setState() { return getCursorStoreRef().setState as typeof _CursorStoreType.setState; },
};
const useEditorStore = {
  get getState() { return getEditorStoreRef().getState as typeof _EditorStoreType.getState; },
  get setState() { return getEditorStoreRef().setState as typeof _EditorStoreType.setState; },
};
import { useFormatStore } from './useFormatStore';
import { mergeKlysOrder } from '@/engine/klystrack/klysOrder';
import { usesRawVolumeColumn } from '@/lib/tracker/volumeColumn';
import { activeSongCapabilities } from '@/hooks/useSongCapabilities';
import { limitCellPatch, type LimitedCellField } from '@/lib/formats/songCapabilities';
import { orderSubsongsOf } from '@/lib/tracker/orderWalk';
import { ORDER_TABLES, orderTableId } from '@/lib/export/orderTables';
import { storedChipGrid } from '@/lib/tracker/storedChipGrid';
import { useMixerStore } from './useMixerStore';
import { useUIStore } from './useUIStore';
import { notify } from './useNotificationStore';
import * as OpenMPTEditBridge from '@engine/libopenmpt/OpenMPTEditBridge';

/** Set while a grid edit runs through the Hively editor, which writes the tracker grid back through setCell. */
let hivelyEditInFlight = false;

/**
 * Run a write that copies the Hively song into the grid. setCell must not send it back as a new edit: each echo
 * wrote the native step again and pushed its own undo entries, so undo in the Hively view never reached the edit.
 */
export function withoutHivelyWriteBack(write: () => void): void {
  const outer = hivelyEditInFlight;
  hivelyEditInFlight = true;
  try { write(); } finally { hivelyEditInFlight = outer; }
}

// ── WASM engine re-export on an edit ─────────────────────────────────────────
// For non-UADE WASM engines (MusicLine, PumaTracker), edits require
// re-exporting the TrackerSong to native format and reloading the engine.
const REEXPORT_INTERVAL_MS = 300;
/** nuade writes a SynTracker or AProSys instrument edit into the playing module: no catch-up to wait for. */
const REEXPORT_IN_PLACE_INTERVAL_MS = 50;
/** A load the engine never answers must not end live edits for the session. */
const REEXPORT_GIVE_UP_MS = 30_000;
let _wasmReexportTimer: ReturnType<typeof setTimeout> | null = null;
let _wasmReexportInstruments = false;
let _wasmReexportPending = false;
let _wasmReexportRunning = false;
let _wasmReexportSentAt = -Infinity;
let _wasmReexportInterval = REEXPORT_INTERVAL_MS;

/** What the Amiga Hybrid player last rendered for a playing song; without an entry, what the song was loaded with. */
const _hybridRendering = new WeakMap<object, string>();
const hybridRenderingNow = (): string => hybridRenderingKey(useInstrumentStore.getState().instruments, useFormatStore.getState().amigaHybridFileData);

const isMedLayout = (formatId: string | undefined): boolean => formatId === 'med_mmd0' || formatId === 'med_mmd1';

/** The engine takes an edited module at the playing position. The others reload the song, which restarts or stops it. */
function reexportKeepsPosition(): boolean {
  try {
    const replayer = peekTrackerReplayer();
    const song = replayer?.getSong();
    const formatId = song?.uadePatternLayout?.formatId;
    // A frozen instrument is rendered at load, in silence: once, when the edit rests.
    if (song && formatId === 'amigaHybrid') return hybridRenderingNow() === (_hybridRendering.get(song) ?? hybridRenderingKey(replayer!.loadedInstruments, song.amigaHybridFileData));
    return !!(song?.hippelFileData || song?.sonixFileData || song?.voices8FileData || formatId === 'synTracker' || formatId === 'aProSys' || isMedLayout(formatId));
  } catch { return false; /* replayer not initialized */ }
}

/**
 * Send the edited song to its engine. An engine that keeps the position gets the first edit at once, then one export per
 * interval while edits keep coming; one that restarts the song gets it once the edits pause. The last edit is always sent,
 * and one export runs at a time. `instrumentEdit`: called for an instrument edit (useInstrumentStore), not a grid edit.
 */
export function debouncedWasmEngineReexport(instrumentEdit = false): void {
  if (instrumentEdit) _wasmReexportInstruments = true;
  _wasmReexportPending = true;
  scheduleWasmReexport();
}

function scheduleWasmReexport(): void {
  if (_wasmReexportRunning) return; // its end schedules the edits made meanwhile
  let wait = REEXPORT_INTERVAL_MS;
  if (reexportKeepsPosition()) {
    if (_wasmReexportTimer) return;
    // never sent from here: a caller may still be about to write the edit to its store
    wait = Math.max(0, _wasmReexportSentAt + _wasmReexportInterval - Date.now());
  } else if (_wasmReexportTimer) clearTimeout(_wasmReexportTimer);
  _wasmReexportTimer = setTimeout(() => { void sendWasmReexport(); }, wait);
}

async function sendWasmReexport(): Promise<void> {
  const instrumentEdited = _wasmReexportInstruments;
  _wasmReexportTimer = null;
  _wasmReexportInstruments = false;
  _wasmReexportPending = false;
  _wasmReexportRunning = true;
  _wasmReexportSentAt = Date.now();
  _wasmReexportInterval = REEXPORT_INTERVAL_MS;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    reexportToWasmEngine(instrumentEdited),
    new Promise<void>((resolve) => { giveUp = setTimeout(resolve, REEXPORT_GIVE_UP_MS); }),
  ]);
  clearTimeout(giveUp);
  _wasmReexportRunning = false;
  if (_wasmReexportPending) scheduleWasmReexport();
}

async function reexportToWasmEngine(instrumentEdited: boolean): Promise<void> {
  try {
    // peek, never construct: no replayer means no song loaded into an engine
    const song = peekTrackerReplayer()?.getSong();
    if (!song) return;
    const sourceFormat = song.patterns[0]?.importMetadata?.sourceFormat;

    if (sourceFormat === 'MusicLine') {
      await (async () => {
        try {
          const { exportMusicLineFile } = await import('@/lib/export/MusicLineExporter');
          const { MusicLineEngine } = await import('@/engine/musicline/MusicLineEngine');
          if (!MusicLineEngine.hasInstance()) return;
          // the track tables are edited in the format store; the replayer's song holds them as loaded
          const fmt = useFormatStore.getState();
          const data = exportMusicLineFile({
            ...song,
            channelTrackTables: fmt.channelTrackTables ?? song.channelTrackTables,
            channelTrackTransposes: fmt.channelTrackTransposes ?? song.channelTrackTransposes,
          });
          const engine = MusicLineEngine.getInstance();
          await engine.loadSong(data);
        } catch (err) {
          console.warn('[TrackerStore] MusicLine re-export failed:', err);
        }
      })();
    } else if (sourceFormat === 'PumaTracker' && song.pumaTrackerFileData) {
      await (async () => {
        try {
          const { exportPumaTrackerFile } = await import('@/lib/export/PumaTrackerExporter');
          const { PumaTrackerEngine } = await import('@/engine/pumatracker/PumaTrackerEngine');
          if (!PumaTrackerEngine.hasInstance()) return;
          const data = exportPumaTrackerFile(song);
          const engine = PumaTrackerEngine.getInstance();
          await engine.loadTune(data.buffer as ArrayBuffer);
        } catch (err) {
          console.warn('[TrackerStore] PumaTracker re-export failed:', err);
        }
      })();
    } else if (sourceFormat === 'Symphonie' && song.symphonieFileData) {
      await (async () => {
        try {
          const { exportSymphonieProFile } = await import('@/lib/export/SymphonieProExporter');
          const { SymphonieEngine } = await import('@/engine/symphonie/SymphonieEngine');
          if (!SymphonieEngine.hasInstance()) return;
          const data = exportSymphonieProFile(song);
          // Update the stored file data so subsequent edits build on this export
          song.symphonieFileData = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
          // Re-parse and reload into the engine
          const { parseSymphonieForPlayback } = await import('@/lib/import/formats/SymphonieProParser');
          const playbackData = await parseSymphonieForPlayback(song.symphonieFileData, song.name || 'module');
          const engine = SymphonieEngine.getInstance();
          const { getDevilboxAudioContext } = await import('@/utils/audio-context');
          await engine.loadSong(getDevilboxAudioContext(), playbackData);
        } catch (err) {
          console.warn('[TrackerStore] Symphonie re-export failed:', err);
        }
      })();
    } else if (song.hippelFileData) {
      await (async () => {
        try {
          // Hippel songs play from their own bytes in the TFMX decoder: write
          // the grid's edits into the loaded file and reload it. The worklet
          // keeps the play position and muted voices across the reload.
          const { rebuildHippelModule, isCoSo } = await import('@/engine/hippel/rebuildHippelModule');
          const { TFMXEngine } = await import('@/engine/tfmx/TFMXEngine');
          if (!TFMXEngine.hasInstance()) return;
          if (isCoSo(new Uint8Array(song.hippelFileData!))) {
            // CoSo: the module export saves (hippelCoSoModule), so the edit is heard as it will be saved.
            const { hippelCoSoModule } = await import('@/lib/export/HippelCoSoExporter');
            const module = hippelCoSoModule({
              ...song,
              patterns: useTrackerStore.getState().patterns,
              instruments: useInstrumentStore.getState().instruments,
            });
            if (module) TFMXEngine.getInstance().reloadModule(module.bytes.slice().buffer as ArrayBuffer);
            return;
          }
          const rebuilt = rebuildHippelModule(
            song.hippelFileData!,
            useTrackerStore.getState().patterns,
            useInstrumentStore.getState().instruments.length,
            useFormatStore.getState().fileSubsongs?.current ?? 0,
            (n) => useInstrumentStore.getState().instruments.find((x) => x.id === n)?.metadata?.hippelKeySeq ?? 0,
          );
          if (!rebuilt) return;
          if (rebuilt.refused.length > 0) {
            // Shown, not just logged: the grid holds a note the song will not play.
            notify.warning(`${rebuilt.refused.length} Hippel edit(s) have no room in the module and are not heard (pattern:channel:row ${rebuilt.refused.slice(0, 4).join(', ')})`);
          }
          TFMXEngine.getInstance().reloadModule(rebuilt.bytes.buffer as ArrayBuffer);
        } catch (err) {
          console.warn('[TrackerStore] Hippel live re-export failed:', err);
        }
      })();
    } else if (song.sonixFileData) {
      // Sonix / IFF SMUS: instrument edits live in the sidecars (SonixEngine writes them at load/swap), so the playing song
      // takes them through the engine-swap route and plays on from where it is. The store's instruments: the
      // replayer's copy follows them only through the usePatternPlayback effect (TrackerReplayer.updateInstruments),
      // which a later grid edit's swap reads (sonixInstrumentEditSurvivesGridSwap.test.ts). Grid edits take the descriptor's liveSwap route
      // (sendCellEditsToEngine) at once; swapping here too would render the catch-up twice.
      if (!instrumentEdited || !useTransportStore.getState().isPlaying) return;
      const sonixData = song.sonixFileData;
      await (async () => {
        try {
          const [{ WASM_ENGINES }, { applyEditedModuleToEngine }, { useInstrumentStore }] = await Promise.all([
            import('@/engine/replayer/wasmEngineRegistry'),
            import('@/engine/replayer/engineModuleSwap'),
            import('./useInstrumentStore'),
          ]);
          const desc = WASM_ENGINES.find((d) => d.key === 'Sonix');
          if (!desc) return;
          await applyEditedModuleToEngine({ ...song, instruments: useInstrumentStore.getState().instruments }, desc, sonixData);
        } catch (err) {
          console.warn('[TrackerStore] Sonix live swap failed:', err);
        }
      })();
    } else if (song.uadePatternLayout?.formatId === 'synTracker' || song.uadePatternLayout?.formatId === 'aProSys') {
      // SynTracker and AProSys: grid edits are sent by liveCellEdits; an instrument record edit goes as the exported module, to nuade
      // by a module swap or to UADE by a chip-RAM write.
      if (!instrumentEdited || !useTransportStore.getState().isPlaying) return;
      await (async () => {
        try {
          const [{ playingDescriptor }, { applyEditedModuleToEngine }, { applyEditedModuleToChipRam }, { liveTrackerSong }] = await Promise.all([
            import('@/engine/replayer/liveCellEdits'),
            import('@/engine/replayer/engineModuleSwap'),
            import('@/engine/uade/liveModuleEdits'),
            import('@/lib/song/liveSong'),
          ]);
          const live = liveTrackerSong();
          const desc = playingDescriptor(live);
          // An edit set back to the file's value leaves no edited module: the loaded bytes are sent then.
          if (desc?.key === 'Nuade') {
            _wasmReexportInterval = REEXPORT_IN_PLACE_INTERVAL_MS;
            await applyEditedModuleToEngine(live, desc, live.nuadeFileData);
          } else await applyEditedModuleToChipRam(live);
        } catch (err) {
          console.warn('[TrackerStore] Instrument record live edit failed:', err);
        }
      })();
    } else if (isMedLayout(song.uadePatternLayout?.formatId)) {
      // OctaMED: a synth instrument edit goes as the patched module, to UADE by a chip-RAM write, to libopenmpt by a hot reload.
      if (!instrumentEdited || !instrumentIsEdited()) return;
      // UADE takes the edited module at Play (editedModuleForPlay); libopenmpt plays the bytes the song holds.
      if (song.uadeEditableFileData && !useTransportStore.getState().isPlaying) return;
      await (async () => {
        try {
          const [{ applyEditedModuleToChipRam }, { applyMedModuleEdits }, { liveTrackerSong }] = await Promise.all([
            import('@/engine/uade/liveModuleEdits'), import('@/engine/libopenmpt/medModuleEdits'), import('@/lib/song/liveSong'),
          ]);
          const live = liveTrackerSong();
          if (live.uadeEditableFileData) await applyEditedModuleToChipRam(live);
          else song.libopenmptFileData = applyMedModuleEdits(live) ?? song.libopenmptFileData;
        } catch (err) {
          console.warn('[TrackerStore] OctaMED instrument live edit failed:', err);
        }
      })();
    } else if (song.uadePatternLayout?.formatId === 'amigaHybrid') {
      // Amiga Hybrid: grid edits take the descriptor's liveSwap route; a patch edit goes as the exported song, which the
      // player takes in place, held notes included (hy_wasm_replace).
      if (!instrumentEdited || !useTransportStore.getState().isPlaying) return;
      await (async () => {
        try {
          const [{ WASM_ENGINES }, { applyEditedModuleToEngine }, { liveTrackerSong }] = await Promise.all([
            import('@/engine/replayer/wasmEngineRegistry'),
            import('@/engine/replayer/engineModuleSwap'),
            import('@/lib/song/liveSong'),
          ]);
          const desc = WASM_ENGINES.find((d) => d.key === 'AmigaHybrid');
          const live = liveTrackerSong();
          if (!desc) return;
          _wasmReexportInterval = REEXPORT_IN_PLACE_INTERVAL_MS;
          _hybridRendering.set(song, hybridRenderingNow());
          await applyEditedModuleToEngine(live, desc, live.amigaHybridFileData);
        } catch (err) {
          console.warn('[TrackerStore] Amiga Hybrid live swap failed:', err);
        }
      })();
    } else if (song.voices8FileData) {
      // 8 Voices: grid edits are poked live (voices8ModuleEdits); a sample/name edit reaches the playing song through
      // the engine-swap route: the exported song (Voices8Exporter) replaces its bytes (Voices8Engine.swapModule).
      if (!instrumentEdited || !useTransportStore.getState().isPlaying) return;
      await (async () => {
        try {
          const [{ WASM_ENGINES }, { applyEditedModuleToEngine }, { useInstrumentStore }] = await Promise.all([
            import('@/engine/replayer/wasmEngineRegistry'),
            import('@/engine/replayer/engineModuleSwap'),
            import('./useInstrumentStore'),
          ]);
          const desc = WASM_ENGINES.find((d) => d.key === 'Voices8Replayer');
          if (!desc) return;
          await applyEditedModuleToEngine({ ...song, instruments: useInstrumentStore.getState().instruments }, desc);
        } catch (err) {
          console.warn('[TrackerStore] 8 Voices live swap failed:', err);
        }
      })();
    } else if (sourceFormat === 'Cinter4') {
      await (async () => {
        try {
          // Phase D: recompile the (edited) MOD-like patterns → MOD → .cinter4 (the same
          // path Save/Export uses). The OpenMPT MOD serialize runs here (fast); the heavy
          // LZ crunch (encodeCinter4FromMod) runs in a worker so edits stay responsive.
          // Update the store bytes so the Shrinkler-size readout recomputes, and reload the
          // WASM engine so playback reflects the edits.
          const { exportCinterModFile } = await import('@/lib/export/Cinter4ModSave');
          // The export reads the live song (not the replayer's cached one) so pattern
          // edits AND instrument add/delete/edit all reflect in the export.
          const modRes = await exportCinterModFile(
            { stripCinter: false, moduleName: song.name || 'cinter', bpm: song.initialBPM, speed: song.initialSpeed },
          );
          const { crunchModInWorker } = await import('@/lib/export/cinterCrunch');
          const res = await crunchModInWorker(modRes.data);
          const songBuf = res.songdata.buffer as ArrayBuffer;
          const rawBuf = res.rawSamples.length > 0 ? (res.rawSamples.buffer as ArrayBuffer) : undefined;
          song.cinter4FileData = songBuf;
          if (rawBuf) song.cinter4RawData = rawBuf;
          // Drive the Shrinkler readout (subscribes to useFormatStore.cinter4FileData).
          useFormatStore.setState((rawBuf
            ? { cinter4FileData: songBuf, cinter4RawData: rawBuf }
            : { cinter4FileData: songBuf }) as Partial<ReturnType<typeof useFormatStore.getState>>);
          // Reload playback so edits are audible.
          const { Cinter4Engine } = await import('@/engine/cinter4/Cinter4Engine');
          if (Cinter4Engine.hasInstance()) {
            await Cinter4Engine.getInstance().loadTune(songBuf, rawBuf);
          }
        } catch (err) {
          console.warn('[TrackerStore] Cinter4 live re-export failed:', err);
        }
      })();
    }
  } catch { /* replayer not initialized */ }
}

/** Edits that move rows or resize, where a grid position no longer lines up with its module bytes. */
const UNLINKED_EDITS = new Set(['INSERT_ROW', 'DELETE_ROW', 'RESIZE_PATTERN', 'PASTE_PUSH_FORWARD']);

/**
 * After `count` order positions were inserted (count > 0) or removed (count < 0) at `at`: keep the cursor on its
 * entry and inside the order, the shown pattern on what the cursor's position holds, and slot mutes on their position.
 */
function shiftOrderRefs(state: Pick<TrackerStore, 'patternOrder' | 'currentPositionIndex' | 'currentPatternIndex' | 'slotMutes'>, at: number, count: number): void {
  const pos = shiftPositionIndex(state.currentPositionIndex, at, count);
  state.currentPositionIndex = Math.max(0, Math.min(pos, state.patternOrder.length - 1));
  state.currentPatternIndex = state.patternOrder[state.currentPositionIndex];
  if (state.slotMutes.size > 0) state.slotMutes = shiftSlotMuteKeys(state.slotMutes, at, count);
}

/** The new position of the entry that stood at `pos`; `from[i]` is the old position of new entry i (ascending). */
function movedPosition(from: number[], pos: number): number {
  const at = from.indexOf(pos);
  return at >= 0 ? at : Math.max(0, from.filter((p) => p < pos).length - 1);
}

/** Slot mutes after the order was rebuilt: every new position has the mutes of the entry it came from. */
function movedSlotMutes(mutes: Set<string>, from: number[]): Set<string> {
  if (mutes.size === 0) return mutes;
  const keys = [...mutes].map((key) => key.split(':'));
  return new Set(from.flatMap((p, i) => keys.filter(([pos]) => Number(pos) === p).map(([, ch]) => `${i}:${ch}`)));
}

type PatternListState = Pick<TrackerStore, 'patterns' | 'patternOrder' | 'currentPatternIndex'>;

/**
 * Every edit that splits, joins or moves patterns goes through here: `edit` changes the pattern list and rewrites the
 * order so it plays the same music, and returns the old position of every new order entry. The position cursor and the
 * slot mutes follow, and the whole edit is one undo step.
 */
function editPatternList(type: ActionType, label: string, edit: (state: PatternListState) => number[]): void {
  const was = useTrackerStore.getState();
  const klysBefore = useFormatStore.getState().klysNative;
  let from: number[] = [];
  useTrackerStore.setState((state) => {
    from = edit(state);
    state.currentPositionIndex = movedPosition(from, state.currentPositionIndex);
    state.slotMutes = movedSlotMutes(state.slotMutes, from);
  });
  recordPatternListEdit(type, label, was, from, was.patternOrder.map((_, p) => movedPosition(from, p)));
  attachKlysOrder(klysBefore);
}

/** Make the step from `was` to the store's pattern list and order one undo step (`from`, `back`: see PatternListChange). */
function recordPatternListEdit(type: ActionType, label: string, was: PatternListState, from: number[], back: number[]): void {
  const now = useTrackerStore.getState();
  // Immer keeps untouched patterns by reference: those are recorded as their number in the other list.
  const against = (list: Pattern[], other: Pattern[]): Array<number | Pattern> => {
    const at = new Map(other.map((p, i) => [p, i]));
    return list.map((p) => at.get(p) ?? p);
  };
  useHistoryStore.getState().pushPatternListAction(type, label, {
    before: against(was.patterns, now.patterns),
    after: against(now.patterns, was.patterns),
    from,
    back,
    shown: { before: was.currentPatternIndex, after: now.currentPatternIndex },
  }, { before: was.patternOrder, after: now.patternOrder });
}

/**
 * A klystrack grid is drawn from the channels' sequences: a split has no place there, and a join dropped the second
 * pattern's entries from the song. Both are refused, and the user is told.
 */
function klysRefusesSplitOrJoin(): boolean {
  const { editorMode, klysNative } = useFormatStore.getState();
  if (editorMode !== 'klystrack' || !klysNative) return false;
  notify.warning(refusalNotice('a klystrack position plays the patterns its channels start there and cannot be split or joined here'));
  return true;
}

/** Klystrack writes an order edit into the channels' sequences at once (klysTrackerProjection): the step holds them. */
function attachKlysOrder(before: KlysNativeData | null): void {
  const after = useFormatStore.getState().klysNative;
  if (before && after && before.sequences !== after.sequences) {
    useHistoryStore.getState().attachNativeOrder({ klys: { before: klysOrderOf(before), after: klysOrderOf(after) } });
  }
}

/**
 * A CoSo song plays 36 notes, C-1 to B-3. A typed note outside them has no CoSo note, so the edit is refused (never stored
 * as a pitch the module cannot play) and the user is told the top note.
 */
function cosoRefusesNote(cellUpdate: Partial<TrackerCell>): boolean {
  const note = cellUpdate.note ?? 0;
  if (note <= 0 || note > 96) return false;
  const data = moduleHeldIn(useFormatStore.getState(), 'hippelFileData');
  if (!data || !isCoSo(new Uint8Array(data)) || cosoIndexForXM(note) !== null) return false;
  notify.warning('CoSo plays notes from C-1 to B-3: the top note is B-3.');
  return true;
}

const isHybridTrack = (channel: ChannelData | undefined): boolean => channel?.channelMeta?.effectNotation === 'named';

/** An Amiga Hybrid track shows every effect column its cells use, also one that a paste or a script fills. */
function showHybridColumns(patternIndex: number): void {
  useTrackerStore.getState().patterns[patternIndex]?.channels.forEach((channel, ch) => {
    if (!isHybridTrack(channel)) return;
    const used = channel.rows.reduce((most, cell) => Math.max(most, hybridColumnsOfCell(cell)), 1);
    if (used > (channel.channelMeta?.effectCols ?? 1)) useTrackerStore.getState().setChannelEffectCols(ch, used);
  });
}

/** Tells the user that a paste had more commands for a row than the row has room for. */
function noticeLostCommands(lost: number): void {
  if (lost) notify.warning(`${lost} command${lost === 1 ? ' was' : 's were'} not pasted: a row holds four commands (accent and slide marks count as one), and some commands work in the first command place only.`);
}

/**
 * A byte-exact grid (CustomMade, Ron Klaren: the layout's effectPatches; Riff Raff, Howie Davies, SPL, Beathoven: their exporter) can only change bytes the stream already holds.
 * The reason an edit has no byte to write (it would change the stream length), or null when it can be written.
 * `was`: the cell before the edit, when the store already holds the new one (bulk edits).
 */
export function layoutEditRefusal(pattern: number, channel: number, row: number, cell: TrackerCell, was?: TrackerCell): string | null {
  const fmt = useFormatStore.getState();
  const noWriter = noWriterRefusal(fmt);
  if (noWriter) return noWriter;
  const byLayout = fmt.uadePatternLayout?.effectPatches?.(pattern, row, channel, cell).refusal;
  if (byLayout) return byLayout;
  // Riff Raff, Howie Davies, Sound Programming Language, Beathoven: their exporter decides, on the grid as it would be after the edit.
  const patterns = useTrackerStore.getState().patterns;
  const stored = patterns[pattern]?.channels[channel]?.rows[row];
  const noHybridPlace = isHybridTrack(patterns[pattern]?.channels[channel]) ? hybridCellRefusal(cell, was ?? stored) : null;
  if (noHybridPlace) return noHybridPlace;
  const noA2mForm = a2mCellRefusal(fmt.adplugFileData, cell, was ?? stored);
  if (noA2mForm) return noA2mForm;
  const noPlace = emptyRowRefusal(fmt.uadePatternLayout, fmt.uadeVariableLayout, pattern, channel, row, cell.note ?? 0, (was ?? stored)?.note ?? 0);
  if (noPlace) return noPlace;
  const formatId = fmt.uadePatternLayout?.formatId ?? fmt.uadeVariableLayout?.formatId ?? formatOfHeldModule(fmt) ?? fmt.activeFormatId;
  const noField = fieldStoreRefusal(formatId, cell, was ?? stored);
  if (noField) return noField;
  const original = moduleHeldIn(fmt, 'uadeEditableFileData') ?? fmt.nuadeFileData ?? fmt.eaglePlayerFileData ?? fmt.pmdFileData;
  // 669, Farandole and others keep their module in a field of its own.
  const module = original ?? heldModuleBytes(fmt);
  const noStore = cellStoreRefusal(fmt.uadePatternLayout, fmt.uadeVariableLayout, pattern, channel, row, cell, was ?? stored, module ? new Uint8Array(module) : null, patterns[pattern]?.channels[channel]?.rows);
  if (noStore) return noStore;
  const after = !stored || stored === cell ? patterns : patterns.map((p, pi) => pi !== pattern ? p : {
    ...p, channels: p.channels.map((ch, ci) => ci !== channel ? ch : { ...ch, rows: ch.rows.map((c, ri) => ri === row ? cell : c) }),
  });
  // The module the exporter reads (nativeExportRouter): uadeEditableFileData, the nuade / EaglePlayer copy of it, or the PMD song.
  const musicMaker = moduleHeldIn(fmt, 'musicMakerFileData');
  if (musicMaker) {
    const linked = withMusicMakerCellLinked(new Uint8Array(musicMaker), after, pattern, channel, row, cell);
    return exportedEditRefusal('musicMaker', musicMaker, linked, pattern, channel, row);
  }
  if (storedChipGrid(fmt) === 'strc') return exportedEditRefusal('ayStructured', fmt.ayFileData, after, pattern, channel, row);
  return exportedEditRefusal(fmt.uadeVariableLayout?.formatId, original, after, pattern, channel, row, fmt.fileSubsongs?.current ?? 0);
}

/** A song with pan or send values shows those columns, so what is heard can be seen and edited. */
function showMixColumnsFor(patterns: Pattern[]): void {
  const used = [...patternMixChannels(patterns).values()];
  const vis = useEditorStore.getState().columnVisibility;
  const show = Object.fromEntries((['mixPan', 'sendA', 'sendB'] as const).filter((c) => !vis[c] && used.some((u) => u[c])).map((c) => [c, true]));
  if (Object.keys(show).length > 0) useEditorStore.getState().setColumnVisibility(show);
}

/**
 * Cells that carry TD-3 step commands show the four flag columns: the cursor only steps into
 * visible columns, so flags written while hidden (a loaded song, the Acid Generator) were unreachable.
 */
function showTd3FlagColumnsFor(patterns: Pattern[]): void {
  // An Amiga Hybrid track (effectNotation 'named') takes accent and slide on any row: its marks show before the first one is set.
  const hasFlags = patterns.some((p) => p.channels.some((c) => c.channelMeta?.effectNotation === 'named' || c.rows.some((r) => r.flag1 || r.flag2 || r.flag3 || r.flag4)));
  const vis = useEditorStore.getState().columnVisibility;
  if (hasFlags && !(vis.flag1 && vis.flag2 && vis.flag3 && vis.flag4)) {
    useEditorStore.getState().setColumnVisibility({ flag1: true, flag2: true, flag3: true, flag4: true });
  }
}

/** The toast for a refused byte-exact edit, in a sentence. */
export function refusalNotice(reason: string, count = 1): string {
  return `${reason[0].toUpperCase()}${reason.slice(1)}: ${count === 1 ? 'the edit was' : `${count} edits were`} not written.`;
}

/**
 * A paste or transpose may land a note of one voice kind (say an FM voice) on a
 * channel of another (an ADPCM channel). After the operation's write, put back
 * every cell that now holds such a note and tell the user once, however many
 * cells that was. Cells of the operation that fit stay written. Every changed
 * cell also passes the format limits (limitCellPatch, the typed-entry check):
 * values the format cannot store go back, ranged ones clamp.
 */
function refuseUnstorableCells(patternIndex: number, before: Pattern): void {
  const after = useTrackerStore.getState().patterns[patternIndex];
  if (!after) return;
  const refused: Array<{ ch: number; row: number }> = [];
  let firstError: string | null = null;
  // Format limits (songCapabilities.limitCellEntry, same check as typed entry): refused values go back to the old cell, ranged ones clamp.
  const limits = activeSongCapabilities().limits;
  const limited: Array<{ ch: number; row: number; fix: Partial<Record<LimitedCellField, number>> }> = [];
  let limitRefusedCount = 0;
  let limitReason: string | null = null;
  // Byte-exact grids: a cell whose edit has no byte to write goes back whole (layoutEditRefusal).
  const streamRefused: Array<{ ch: number; row: number }> = [];
  let streamReason: string | null = null;
  after.channels.forEach((channel, ch) => {
    channel.rows.forEach((cell, row) => {
      const old = before.channels[ch]?.rows[row];
      if (!old || old === cell) return;
      if (old.note !== cell.note || old.instrument !== cell.instrument) {
        const error = noteVoiceKindError(ch, cell);
        if (error) {
          refused.push({ ch, row });
          firstError ??= error;
        }
      }
      const changed: Partial<Record<LimitedCellField, number>> = {};
      for (const f of ['note', 'instrument', 'volume', 'eff', 'eff2'] as const) if (old[f] !== cell[f]) changed[f] = cell[f];
      const lim = limitCellPatch(limits, { ...changed, effTyp: cell.effTyp, effTyp2: cell.effTyp2 });
      const fix: Partial<Record<LimitedCellField, number>> = {};
      for (const f of lim.refused) fix[f] = old[f];
      for (const f of Object.keys(changed) as LimitedCellField[]) if (lim.patch[f] !== undefined && lim.patch[f] !== cell[f]) fix[f] = lim.patch[f];
      if (Object.keys(fix).length) limited.push({ ch, row, fix });
      if (lim.refused.length) { limitRefusedCount++; limitReason ??= lim.reason; }
      const streamRefusal = layoutEditRefusal(patternIndex, ch, row, cell, old);
      if (streamRefusal) { streamRefused.push({ ch, row }); streamReason ??= streamRefusal; }
    });
  });
  if (!refused.length && !limited.length && !streamRefused.length) { showHybridColumns(patternIndex); return; }
  useTrackerStore.setState((state) => {
    for (const { ch, row } of refused) {
      const old = before.channels[ch].rows[row];
      const cell = state.patterns[patternIndex].channels[ch].rows[row];
      cell.note = old.note;
      cell.instrument = old.instrument;
    }
    for (const { ch, row, fix } of limited) Object.assign(state.patterns[patternIndex].channels[ch].rows[row], fix);
    for (const { ch, row } of streamRefused) state.patterns[patternIndex].channels[ch].rows[row] = { ...before.channels[ch].rows[row] };
  });
  showHybridColumns(patternIndex);
  if (streamReason) notify.warning(refusalNotice(streamReason, streamRefused.length));
  if (refused.length) notify.warning(`${firstError} ${refused.length} note${refused.length === 1 ? ' was' : 's were'} not written.`);
  if (limitReason) notify.warning(`${limitReason}. ${limitRefusedCount} cell${limitRefusedCount === 1 ? ' was' : 's were'} not fully written.`);
}

/**
 * A row shift, reverse or swap is one move: putting back single refused cells would lose or double notes. When any moved
 * cell has no byte to write (layoutEditRefusal), the pattern goes back as it was, with one notice. True: refused.
 */
function refusedWholeMove(patternIndex: number, before: Pattern): boolean {
  const after = useTrackerStore.getState().patterns[patternIndex];
  for (const [ch, channel] of after.channels.entries()) {
    for (const [row, cell] of channel.rows.entries()) {
      const old = before.channels[ch]?.rows[row];
      if (!old || old === cell) continue;
      const reason = layoutEditRefusal(patternIndex, ch, row, cell, old);
      if (!reason) continue;
      useTrackerStore.setState((state) => { state.patterns[patternIndex] = before; });
      notify.warning(refusalNotice(reason));
      return true;
    }
  }
  return false;
}

/**
 * The one place a pattern edit enters the undo history. In a Hippel song a
 * block the module reuses is one pattern used at several steps and voices
 * (hippelLinkedCells), so the edit is carried to every grid copy first and
 * the copies share one undo step.
 */
function pushEditAction(
  type: HistoryAction['type'],
  description: string,
  patternIndex: number,
  before: import('@typedefs').Pattern,
  after: import('@typedefs').Pattern,
  instruments?: InstrumentChange[],
): void {
  const history = useHistoryStore.getState();
  const fmt = useFormatStore.getState();
  // On nuade the module sits in nuadeFileData (playOnNuade): without it the copies never moved and every edit to a reused
  // block was refused by the patcher, so playback swapped in a module laid out again from the grid.
  const hippelModule = UNLINKED_EDITS.has(type) ? null : moduleHeldIn(fmt, 'hippelFileData');
  const spans = hippelModule ? hippelSpansFor(hippelModule, useInstrumentStore.getState().instruments.length, fmt.fileSubsongs?.current ?? 0) : null;
  const aonModule = UNLINKED_EDITS.has(type) ? null : moduleHeldIn(fmt, 'artOfNoiseFileData');
  // Buzzic blocks and instruments share patterns through their sequences: a pattern byte shows in every cell that reads it.
  const buzModule = UNLINKED_EDITS.has(type) ? null : moduleHeldIn(fmt, 'buzFileData');
  // Music Maker melodies play the same macro at many places: an event shows in every one of them. Row moves too, they only rewrite events.
  const musicMakerModule = moduleHeldIn(fmt, 'musicMakerFileData');
  // Art of Noise positions share stored patterns: an edit shows in every position of the same stored pattern.
  const linked: Array<{ pattern: number; row: number; channel: number; values: Partial<import('@/types/tracker').TrackerCell> }> = spans
    ? hippelLinkedEdits(spans, patternIndex, before, after, useTrackerStore.getState().patterns)
    : aonModule ? aonLinkedEdits(new Uint8Array(aonModule), patternIndex, before, after, useTrackerStore.getState().patterns)
    : buzModule ? buzLinkedEdits(new Uint8Array(buzModule), patternIndex, before, after, useTrackerStore.getState().patterns)
    : musicMakerModule ? musicMakerLinkedEdits(new Uint8Array(musicMakerModule), patternIndex, before, after, useTrackerStore.getState().patterns)
    // A layout whose stored pattern plays at several song positions (Composer 669): grid cells with one file offset are one cell.
    : (fmt.uadePatternLayout ?? fmt.uadeVariableLayout) && !UNLINKED_EDITS.has(type) ? sharedCellEdits((fmt.uadePatternLayout ?? fmt.uadeVariableLayout)!, patternIndex, before, after, useTrackerStore.getState().patterns)
    // SunVox: a cloned pattern shares its events with its parent, row shifts included.
    : sunVoxLinkedEdits(patternIndex, before, after, useTrackerStore.getState().patterns);
  if (linked.length === 0) {
    if (instruments?.length) history.pushMultiAction(type, description, [{ patternIndex, before, after }], undefined, instruments);
    else history.pushAction(type, description, patternIndex, before, after);
    return;
  }
  const others = [...new Set(linked.map((e) => e.pattern))];
  const befores = new Map(others.map((p) => [p, structuredClone(useTrackerStore.getState().patterns[p])]));
  useTrackerStore.setState((state) => {
    for (const e of linked) {
      const cell = state.patterns[e.pattern]?.channels[e.channel]?.rows[e.row];
      if (cell) Object.assign(cell, e.values);
    }
  });
  const patterns = useTrackerStore.getState().patterns;
  history.pushMultiAction(type, description, [
    { patternIndex, before, after: patterns[patternIndex] },
    ...others.filter((p) => p !== patternIndex).map((p) => ({ patternIndex: p, before: befores.get(p)!, after: patterns[p] })),
  ], undefined, instruments);
  sendCellEdits(linked.map((e) => ({ pattern: e.pattern, row: e.row, channel: e.channel, cell: patterns[e.pattern].channels[e.channel].rows[e.row] })));
  debouncedWasmEngineReexport();
}

/** Grid cells to the engine playing the loaded song (see liveCellEdits). */
function sendCellEdits(edits: LiveCellEdit[]): void {
  // The replayer holds the song only once it has played; before the first play
  // the loaded song is the stores' (a note typed in a fresh New Song must still
  // reach its module, which play then loads from the format store).
  const playing = peekTrackerReplayer()?.getSong() ?? null;
  const song = playing
    ? Promise.resolve(playing)
    : import('@/lib/song/liveSong').then((m) => m.liveTrackerSong());
  void song.then((s) => sendCellEditsToEngine(s, edits)).catch((err) => {
    console.warn('[TrackerStore] live cell edit failed:', err);
  });
}

// ── Bulk edit sync ───────────────────────────────────────────────────────────
// After bulk operations that modify many cells at once, sync the full pattern
// across all active playback engines (OpenMPT, Furnace, UADE, MusicLine etc.)
function syncBulkEdit(
  patternIndex: number,
  pattern: import('@typedefs').Pattern,
  before?: import('@typedefs').Pattern,
): void {
  // OpenMPT soundlib sync
  if (OpenMPTEditBridge.isActive()) {
    OpenMPTEditBridge.syncFullPattern(patternIndex, pattern.channels);
  }

  // Furnace WASM sequencer sync — iterate all cells
  for (let ch = 0; ch < pattern.channels.length; ch++) {
    const rows = pattern.channels[ch].rows;
    for (let row = 0; row < rows.length; row++) syncFurnaceCell(ch, patternIndex, row, rows[row]);
  }

  // The changed cells to the engine playing the song (native replayer or UADE).
  sendCellEdits(changedCells(patternIndex, pattern, before));
  if (before) sendSunVoxEvents(sunVoxEventWrites(before, pattern));

  // MusicLine / PumaTracker / Symphonie (debounced re-export)
  debouncedWasmEngineReexport();
}

/** Put a recorded name back as it was: the store cuts a new name to the format's length, a loaded one may be longer. */
function restoreInstrumentName({ id, name }: { id: number; name: string }): void {
  const stored = useInstrumentStore.getState().instruments.find((x) => x.id === id);
  if (!stored || stored.name === name) return;
  useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((x) => (x.id === id ? { ...x, name } : x)) }));
}

/** Write instrument changes through useInstrumentStore (undo restores `before`, redo `after`); `merge`: keep what someone changed since. */
export function applyInstrumentChanges(changes: InstrumentChange[], dir: 'undo' | 'redo', merge = false): void {
  const inst = useInstrumentStore.getState();
  for (const c of dir === 'undo' ? [...changes].reverse() : changes) {
    const from = dir === 'undo' ? c.after : c.before;
    const recorded = dir === 'undo' ? c.before : c.after;
    const now = useInstrumentStore.getState().instruments.find((x) => x.id === c.id);
    const exists = now !== undefined;
    if (merge && !exists && from) continue; // the other person deleted it
    const merged = merge && now && from && recorded;
    const target = merged ? mergeValue(now, from, recorded) : recorded;
    if (merged && target === now) continue;
    if (!target) { if (exists) inst.deleteInstrument(c.id); continue; }
    if (!exists) { inst.addInstrument(structuredClone(target)); restoreInstrumentName(target); continue; }
    // updateInstrument merges one level deep (instrument, then e.g. sample), so keys the other side
    // added are cleared explicitly at both levels: undoing a slice in a reused empty slot drops its audio.
    const other = (merged ? now : from) as Record<string, unknown> | null;
    const next = structuredClone(target) as unknown as Record<string, unknown>;
    const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    const update: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(other ?? {})) {
      if (!(k in next)) update[k] = undefined;
      else if (isObject(v) && isObject(next[k])) {
        update[k] = { ...Object.fromEntries(Object.keys(v).filter((n) => !(n in (next[k] as object))).map((n) => [n, undefined])), ...next[k] as object };
      }
    }
    inst.updateInstrument(c.id, { ...next, ...update } as Parameters<typeof inst.updateInstrument>[1]);
    restoreInstrumentName(target);
  }
}

const klysOrderOf = ({ sequences, songLength, loopPoint }: KlysOrderFields): KlysOrderFields => ({ sequences, songLength, loopPoint });

/**
 * After an edit by the other person of a session: the step moves patterns by numbers that no longer fit, or it takes
 * away rows that person has written in since, or an instrument they have changed.
 */
function stepLosesPeerEdit(action: HistoryAction, dir: 'undo' | 'redo'): boolean {
  const { patterns } = useTrackerStore.getState();
  const { instruments } = useInstrumentStore.getState();
  if (action.instruments?.some((c) => {
    const [from, to] = dir === 'undo' ? [c.after, c.before] : [c.before, c.after];
    const now = to === null && instruments.find((i) => i.id === c.id);
    return now && !sameJson(now, from);
  })) return true;
  const row = action.nativeOrder?.furnaceRow;
  if (row && row.inserted === (dir === 'undo')) {
    const native = useFormatStore.getState().furnaceNative;
    const now = native?.subsongs[native.activeSubsong]?.orders.map((o) => o[row.position]);
    if (!sameJson(now, row.values)) return true; // the row to take away is not the one of the step
  }
  if (action.peerEdited === 'list' && (action.order || action.changes.some((c) => c.before === null))) return true;
  if (action.patternList) {
    const { before, after } = action.patternList;
    const [source, target] = dir === 'undo' ? [after, before] : [before, after];
    return source.some((p, i) => typeof p !== 'number'
      && dropsChangedRows(patterns[i], p, target.find((t): t is Pattern => typeof t !== 'number' && t.id === p.id)));
  }
  return action.changes.some((c) => {
    const [from, to] = dir === 'undo' ? [c.after, c.before] : [c.before, c.after];
    return !!from && dropsChangedRows(patterns[patternPlace(patterns, c.patternIndex, from.id)], from, to ?? undefined);
  });
}

/** Leave the song as it is: the step goes out of the history, and older steps cannot count on the list they saw. */
function refuseHistoryStep(action: HistoryAction, dir: 'undo' | 'redo'): void {
  useHistoryStore.setState((s) => { (dir === 'undo' ? s.redoStack : s.undoStack).pop(); });
  useHistoryStore.getState().markPeerEdit(true);
  notify.warning(`"${action.description}" was not ${dir === 'undo' ? 'undone' : 'redone'}: the other person has changed the same patterns, the song order or the same instrument since.`);
}

/**
 * Put one history step's patterns and song order back (undo) or forward (redo).
 * Patterns the step appended (`before: null`) are removed on undo and appended
 * again on redo; the others are replaced and resynced to the playing engines.
 */
function applyHistoryStep(action: HistoryAction, dir: 'undo' | 'redo'): void {
  if (action.nativeOrder?.klys) {
    // The grid is drawn from the sequences: the restored ones bring the patterns and the order with them.
    const { before, after } = action.nativeOrder.klys;
    const [from, to] = dir === 'undo' ? [after, before] : [before, after];
    const now = useFormatStore.getState().klysNative;
    const fields = action.peerEdited && now ? mergeKlysOrder(klysOrderOf(now), from, to) : to;
    if (!fields) return refuseHistoryStep(action, dir);
    useFormatStore.setState((s) => ({ klysNative: s.klysNative && { ...s.klysNative, ...structuredClone(fields) } }));
    void import('@/components/klystrack/klysEdit').then((m) => m.pushKlysSequences());
    if (action.cursor) restoreCursor(action.cursor);
    return;
  }
  if (action.peerEdited && stepLosesPeerEdit(action, dir)) return refuseHistoryStep(action, dir);
  if (action.patternList && action.order) {
    const [source, target] = dir === 'undo' ? (['after', 'before'] as const) : (['before', 'after'] as const);
    const { patterns, currentPositionIndex, currentPatternIndex, slotMutes, patternOrder } = useTrackerStore.getState();
    // A pattern added or deleted since (not an undo step): the recorded numbers no longer fit.
    if (patterns.length !== action.patternList[source].length) return;
    const from = action.patternList[dir === 'undo' ? 'back' : 'from'];
    const order = [...action.order[target]];
    const recorded = action.patternList[source];
    const list = action.patternList[target].map((p) => {
      if (typeof p === 'number') return patterns[p];
      const at = action.peerEdited ? recorded.findIndex((r) => typeof r !== 'number' && r.id === p.id) : -1;
      return at < 0 ? structuredClone(p) : mergePattern(patterns[at], recorded[at] as Pattern, p);
    });
    const position = Math.min(movedPosition(from, currentPositionIndex), order.length - 1);
    // Still on the pattern the edit showed: back to the one shown then. Else the same pattern under its other number.
    let shown = currentPatternIndex === action.patternList.shown[source]
      ? action.patternList.shown[target] : list.indexOf(patterns[currentPatternIndex]);
    if (shown < 0) shown = patternOrder[currentPositionIndex] === currentPatternIndex ? order[position] : Math.min(currentPatternIndex, list.length - 1);
    useTrackerStore.setState({
      patterns: list,
      patternOrder: order,
      currentPositionIndex: position,
      currentPatternIndex: shown,
      slotMutes: movedSlotMutes(slotMutes, from),
    });
    if (action.cursor) restoreCursor(action.cursor);
    return;
  }
  if (action.nativeOrder?.furnaceRow) {
    const { position, values, inserted } = action.nativeOrder.furnaceRow;
    useFormatStore.getState().restoreFurnaceOrderRow(position, inserted === (dir === 'redo') ? values : null);
  }
  const changes = dir === 'undo' ? [...action.changes].reverse() : action.changes;
  const replaced: Array<{ index: number; before: Pattern }> = [];
  useTrackerStore.setState((state) => {
    for (const c of changes) {
      if (c.before === null) {
        if (dir === 'undo') {
          if (c.patternIndex === state.patterns.length - 1) state.patterns.pop();
        } else if (c.patternIndex === state.patterns.length) {
          state.patterns.push(structuredClone(c.after));
        }
        continue;
      }
      const [from, to] = dir === 'undo' ? [c.after, c.before] : [c.before, c.after];
      const { patterns: now } = useTrackerStore.getState();
      const index = action.peerEdited ? patternPlace(now, c.patternIndex, from.id) : c.patternIndex;
      if (index < 0 || index >= state.patterns.length) continue;
      replaced.push({ index, before: now[index] });
      state.patterns[index] = action.peerEdited ? mergePattern(now[index], from, to) : structuredClone(to);
    }
    const order = action.order?.[dir === 'undo' ? 'before' : 'after'];
    const following = state.patternOrder[state.currentPositionIndex] === state.currentPatternIndex;
    // A pattern deleted since the step was recorded: its order would name patterns the song no longer has.
    if (order?.every((p) => p < state.patterns.length)) {
      const was = state.patternOrder;
      const shown = state.currentPatternIndex;
      const at = order.findIndex((p, i) => p !== was[i]);
      state.patternOrder = [...order];
      // Entries put in or taken out: the cursor and the slot mutes stay on their entries, as in the edit itself.
      const from = at < 0 ? order.length : at;
      const count = order.length - was.length;
      if (count !== 0 && order.slice(from + Math.max(count, 0)).join() === was.slice(from + Math.max(-count, 0)).join()) shiftOrderRefs(state, from, count);
      state.currentPositionIndex = Math.min(state.currentPositionIndex, order.length - 1);
      state.currentPatternIndex = following ? order[state.currentPositionIndex] : shown;
    }
    state.currentPatternIndex = Math.min(state.currentPatternIndex, state.patterns.length - 1);
    state.currentPositionIndex = Math.min(state.currentPositionIndex, state.patternOrder.length - 1);
  });
  const patterns = useTrackerStore.getState().patterns;
  for (const r of replaced) syncBulkEdit(r.index, patterns[r.index], r.before);
  if (action.instruments) applyInstrumentChanges(action.instruments, dir, action.peerEdited !== undefined);
  if (action.tempo) {
    const [from, to] = dir === 'undo' ? [action.tempo.after, action.tempo.before] : [action.tempo.before, action.tempo.after];
    const { bpm, setBPM } = useTransportStore.getState();
    if (bpm === from) setBPM(to); // a tempo set since then stays
  }
  if (action.curves) {
    const [from, to] = dir === 'undo' ? [action.curves.after, action.curves.before] : [action.curves.before, action.curves.after];
    // Dynamic import: the automation store imports the tracker store lazily too (no static cycle).
    void import('./useAutomationStore').then(({ useAutomationStore }) => {
      const { curves, restoreCurves } = useAutomationStore.getState();
      restoreCurves(action.peerEdited ? mergeValue(curves, from, to) : to);
    });
  }
  if (action.trackState) {
    const { position, track, before, after } = action.trackState;
    void import('@/engine/protrekkr/protrekkrLiveEdits').then(({ setProTrekkrTrackState }) =>
      setProTrekkrTrackState(position, track, dir === 'undo' ? before : after));
  }
  if (action.hybridSong) {
    const [from, to] = dir === 'undo' ? [action.hybridSong.after, action.hybridSong.before] : [action.hybridSong.before, action.hybridSong.after];
    void import('@/lib/song/amigaHybridSongEdits').then(({ restoreHybridSong }) => restoreHybridSong(to, from));
  }
  if (action.modulators) {
    const { instrumentId, before, after } = action.modulators;
    const [from, to] = dir === 'undo' ? [after, before] : [before, after];
    const now = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    // Without stored macros an instrument has the default ones.
    writeModulators(instrumentId, action.peerEdited ? mergeValue(modulatorsOf(now), modulatorsOf({ modulators: from }), modulatorsOf({ modulators: to })) : to);
  }
  if (action.cursor) restoreCursor(action.cursor);
}

/** Put the cursor back where the undo step was recorded, clamped to the pattern now on screen. */
export function restoreCursor(saved: CursorPosition): void {
  const st = useTrackerStore.getState();
  const pattern = st.patterns[st.currentPatternIndex];
  if (!pattern) return;
  useCursorStore.setState({ cursor: {
    ...saved,
    channelIndex: Math.min(saved.channelIndex, pattern.channels.length - 1),
    rowIndex: Math.min(saved.rowIndex, pattern.length - 1),
  } });
}

/**
 * Resize a single pattern with FULL editor semantics: push one undo action
 * (so a shrink that discards trailing rows is recoverable), resync the live
 * engines, and clamp the edit cursor so it never points past the new end.
 *
 * Historically resizePattern/resizeAllPatterns did a bare `rows.splice(newLength)`
 * — silent, non-undoable data loss with a cursor left dangling past the pattern
 * end (FT2's resize is undoable and clamps). This is the shared core both public
 * resize actions route through.
 */
/**
 * Insert a copy of pattern `index` right after it, inside a store update.
 * `state.patterns[index]` is an immer draft there, and structuredClone refuses
 * a draft ("#<Object> could not be cloned"), so the draft is read out with
 * `current` first. Shared by clonePattern and duplicatePattern.
 */
function insertPatternCopy(state: PatternListState, index: number): number[] {
  const original = state.patterns[index];
  const cloned: Pattern = structuredClone(current(original));
  cloned.id = idGenerator.generate('pattern');
  cloned.name = `${original.name} (Copy)`;
  state.patterns.splice(index + 1, 0, cloned);
  // Shift patternOrder indices that are > index to account for the splice
  state.patternOrder = state.patternOrder.map((p) => (p > index ? p + 1 : p));
  if (state.currentPatternIndex > index) state.currentPatternIndex++;
  return state.patternOrder.map((_, pos) => pos);
}

function resizeOne(index: number, newLength: number): void {
  const state0 = useTrackerStore.getState();
  if (index < 0 || index >= state0.patterns.length || newLength <= 0) return;
  const beforePattern = state0.patterns[index];

  useTrackerStore.setState((state) => {
    const pattern = state.patterns[index];
    const oldLength = pattern.length;
    pattern.length = newLength;
    pattern.channels.forEach((channel) => {
      if (newLength > oldLength) {
        for (let i = oldLength; i < newLength; i++) channel.rows.push({ ...EMPTY_CELL });
      } else {
        channel.rows.splice(newLength);
      }
    });
  });

  const afterPattern = useTrackerStore.getState().patterns[index];
  pushEditAction('RESIZE_PATTERN', 'Resize pattern', index, beforePattern, afterPattern);
  syncBulkEdit(index, afterPattern, beforePattern);

  // Clamp the cursor if it is editing this pattern and now sits past the end.
  if (index === useTrackerStore.getState().currentPatternIndex) {
    const cursor = useCursorStore.getState().cursor;
    if (cursor.rowIndex >= newLength) {
      useCursorStore.setState({ cursor: { ...cursor, rowIndex: newLength - 1 } });
    }
  }
}

// Extracted helper modules
import {
  setCellInPattern, clearCellInPattern, clearChannelInPattern, clearPatternCells,
  insertRowInChannel, deleteRowInChannel,
  applyInstrumentToSelectionHelper, transposeSelectionHelper, remapInstrumentHelper,
  interpolateSelectionHelper, humanizeSelectionHelper, strumSelectionHelper, legatoSelectionHelper,
  scaleVolumeHelper, fadeVolumeHelper, amplifySelectionHelper, swapChannelsHelper,
  resampleRowsHelper,
  invertValuesHelper, scaleValuesHelper, transposeValuesHelper, randomizeValuesHelper,
  type ValueColumn, type NibbleMode,
} from './tracker/patternEditActions';
import { applyPatternToolHelper, patternToolRefusal, PATTERN_TOOL_NAME, type PatternTool } from './tracker/patternTools';
import { parseMPTClipboard, mptToClipboard } from '@/lib/import/MPTClipboardParser';
import {
  copySelectionHelper, cutSelectionHelper, swapSelectionHelper,
  pasteHelper, pasteMixHelper, pasteOverflowHelper, clipboardWithInstrument, pasteFloodHelper, pastePushForwardHelper,
  copyTrackHelper, cutTrackHelper, pasteTrackHelper,
  copyCommandsHelper, cutCommandsHelper, pasteCommandsHelper,
  killToEndHelper, killToStartHelper,
  reverseBlockHelper, doubleBlockHelper, halveBlockHelper,
} from './tracker/clipboardActions';
import { carryInstruments, planPaste } from './tracker/clipboardInstruments';
import { usedInstrumentIds } from '@/lib/patternLibrary/patternLibrary';
import { MASK_NOTE, MASK_INSTRUMENT } from './editorMasks';
import type { InstrumentConfig } from '@/types/instrument/defaults';
import {
  type MacroSlot, createEmptyMacroSlot,
  writeMacroSlotHelper, readMacroSlotHelper, findBestChannelHelper,
} from './tracker/multiRecordActions';

interface TrackerStore {
  // State
  patterns: Pattern[];
  currentPatternIndex: number;
  clipboard: ClipboardData | null;
  trackClipboard: TrackerCell[] | null;
  patternClipboard: (TrackerCell[] | null)[] | null;
  /** The instruments the track and pattern clipboards use, as they were at the copy. */
  trackClipboardInstruments?: InstrumentConfig[];
  patternClipboardInstruments?: InstrumentConfig[];
  cmdsClipboard: TrackerCell[] | null; // PT: Commands-only clipboard
  macroSlots: MacroSlot[]; // FT2: 8 quick-entry slots
  // FT2: Pattern Order List (Song Position List)
  patternOrder: number[]; // Array of pattern indices for song arrangement
  currentPositionIndex: number; // Current position in pattern order (for editing)
  /** Per-slot mutes: Set of "posIndex:channelIndex" keys. Muted slots are silent during playback. */
  slotMutes: Set<string>;

  // Actions
  setCurrentPattern: (index: number, fromReplayer?: boolean) => void;
  /** `patternIndex` writes a pattern other than the current one (an edit that echoes into every position sharing a track). */
  setCell: (channelIndex: number, rowIndex: number, cell: Partial<TrackerCell>, patternIndex?: number) => void;
  clearCell: (channelIndex: number, rowIndex: number) => void;
  clearChannel: (channelIndex: number) => void;
  clearPattern: () => void;
  insertRow: (channelIndex: number, rowIndex: number) => void;
  deleteRow: (channelIndex: number, rowIndex: number) => void;
  // Multi-channel recording (cross-store: reads from useEditorStore)
  findBestChannel: () => number;

  // Advanced editing
  amplifySelection: (factor: number) => void;
  growSelection: () => void;
  shrinkSelection: () => void;
  splitPatternAtCursor: () => void;
  joinPatterns: () => void;

  // Block operations
  copySelection: () => void;
  cutSelection: () => void;
  paste: () => void;
  swapSelection: () => void;
  // Advanced paste modes (OpenMPT-style)
  /** Paste with every pasted note set to instrumentId; mix = only fill empty cells (Furnace foreground / background paste). */
  pasteWithInstrument: (instrumentId: number, mix?: boolean) => void;
  /** Paste whose rows past the pattern end continue in the next patterns of the song order. */
  pasteOverflow: () => void;
  /** Paste OpenMPT clipboard text at the cursor, honouring the paste mask. False when the text is not OpenMPT data. */
  pasteOpenMpt: (text: string) => boolean;
  /** Furnace collapse (keep every amount-th row) or expand (spread rows amount apart) inside the selection. */
  resampleSelectionRows: (mode: 'collapse' | 'expand', amount: number) => void;
  pasteMix: () => void;           // Only fill empty cells
  pasteFlood: () => void;         // Paste until pattern end
  pastePushForward: () => void;   // Insert and shift down

  // FT2: Track operations (single-channel)
  copyTrack: (channelIndex: number) => void;
  cutTrack: (channelIndex: number) => void;
  pasteTrack: (channelIndex: number) => void;

  // PT: Commands-only buffer
  copyCommands: (channelIndex: number) => void;
  cutCommands: (channelIndex: number) => void;
  pasteCommands: (channelIndex: number) => void;

  // PT/IT: Block operations
  killToEnd: (channelIndex: number, fromRow: number) => void;
  killToStart: (channelIndex: number, toRow: number) => void;
  swapChannels: (ch1: number, ch2: number) => void;
  reverseBlock: (channelIndex: number, startRow: number, endRow: number) => void;
  doubleBlock: (channelIndex: number, startRow: number, endRow: number) => void;
  halveBlock: (channelIndex: number, startRow: number, endRow: number) => void;
  /**
   * Apply a whole-block mutation as ONE atomic, single-undo edit. `mutate`
   * receives the live pattern draft and may rewrite any number of cells; the
   * store snapshots before/after, pushes a single history action, and does one
   * bulk live-engine resync. Multi-cell toolbar block ops route through this so
   * a single Reverse/Expand/etc. is one Ctrl+Z, not ~256.
   */
  bulkBlockEdit: (label: string, mutate: (pattern: import('@typedefs').Pattern) => void) => void;

  // FT2: Pattern operations (all channels)
  copyPattern: () => void;
  cutPattern: () => void;
  pastePattern: () => void;

  // FT2: Macro slots (quick-entry)
  writeMacroSlot: (slotIndex: number) => void;  // Store current cell
  readMacroSlot: (slotIndex: number) => void;   // Paste macro

  // Advanced editing
  applyInstrumentToSelection: (instrumentId: number) => void;
  transposeSelection: (semitones: number, currentInstrumentOnly?: boolean) => void;
  transposeTrack: (channelIndex: number, semitones: number) => void;
  transposePattern: (semitones: number) => void;
  remapInstrument: (oldId: number, newId: number, scope: 'block' | 'track' | 'pattern' | 'song') => void;
  /** Filtered transpose, split channel, effect operands, relocate effects (tracker/patternTools.ts). One undo step. */
  applyPatternTool: (tool: PatternTool) => void;
  interpolateSelection: (column: 'volume' | 'cutoff' | 'resonance' | 'envMod' | 'pan' | 'effParam' | 'effParam2', startValue: number, endValue: number, curve?: 'linear' | 'log' | 'exp' | 'scurve') => void;
  humanizeSelection: (volumeVariation: number) => void;
  strumSelection: (tickDelay: number, direction: 'up' | 'down') => void;
  legatoSelection: () => void;
  // FT2: Volume operations
  scaleVolume: (scope: 'block' | 'track' | 'pattern', factor: number) => void;
  fadeVolume: (scope: 'block' | 'track' | 'pattern', startVol: number, endVol: number) => void;

  // Pattern management
  addPattern: (length?: number) => void;
  /** `undoable`: the edit of a person, one undo step; the internal callers (a remote delete, a live take) leave none. */
  deletePattern: (index: number, undoable?: boolean) => void;
  clonePattern: (index: number) => void;
  duplicatePattern: (index: number) => void;
  resizePattern: (index: number, newLength: number) => void;
  resizeAllPatterns: (newLength: number) => void;
  expandPattern: (index: number) => void;
  shrinkPattern: (index: number) => void;
  reorderPatterns: (oldIndex: number, newIndex: number) => void;
  updatePatternName: (index: number, name: string) => void;
  /** Replace the dub lane on pattern `index`. Used by DubRecorder during live
   *  capture and by the lane editor for offline edits. Lane is optional — pass
   *  `null` or `undefined` to clear it. */
  setPatternDubLane: (index: number, lane: import('../types/dub').DubLane | null | undefined) => void;
  // updateTimeSignature: (index: number, signature: Partial<TimeSignature>) => void;
  // updateAllTimeSignatures: (signature: Partial<TimeSignature>) => void;

  // FT2: Pattern Order List management
  addToOrder: (patternIndex: number, position?: number) => void;
  removeFromOrder: (positionIndex: number) => void;
  insertInOrder: (patternIndex: number, positionIndex: number) => void;
  duplicatePosition: (positionIndex: number) => void;
  /** Furnace "deep clone order": new copy of the position's pattern, inserted as the next position. */
  deepClonePosition: (positionIndex: number) => void;
  /** Furnace "place copy at end": append the position's pattern reference to the order list. */
  placeCopyAtEnd: (positionIndex: number) => void;
  /** Furnace effect columns: 1-8 per channel (clamped), applied to every pattern. */
  setChannelEffectCols: (channelIndex: number, cols: number) => void;
  clearOrder: () => void;
  reorderPositions: (oldIndex: number, newIndex: number) => void;
  setCurrentPosition: (positionIndex: number, fromReplayer?: boolean) => void;
  /** Toggle mute for a specific slot (position + channel). */
  toggleSlotMute: (positionIndex: number, channelIndex: number) => void;
  /** Bulk set slot mutes (for rectangular selection mute toggle). */
  setSlotMutes: (keys: string[], muted: boolean) => void;
  /** Check if a slot is muted. */
  isSlotMuted: (positionIndex: number, channelIndex: number) => boolean;
  /** Clear all slot mutes. */
  clearSlotMutes: () => void;

  // Channel management
  addChannel: () => void;
  /**
   * Grow every pattern to `count` channels, without a dialog. Two callers: a
   * transient overlay (the startup jingle lips) that restores the original
   * count itself, and the MCP `set_channel_count` tool, which checks the
   * format limit itself and answers with an error instead of the confirm
   * dialog `addChannel` opens. Only the hard MAX_CHANNELS limit applies here.
   * Never removes a channel. Returns the resulting count.
   */
  addOverlayChannels: (count: number) => number;
  removeChannel: (channelIndex: number) => void;
  toggleChannelMute: (channelIndex: number) => void;
  toggleChannelSolo: (channelIndex: number) => void;
  toggleChannelCollapse: (channelIndex: number) => void;
  /** Minimize (true) or maximize (false) every channel of every pattern at once. */
  setAllChannelsCollapsed: (collapsed: boolean) => void;
  /** Value operations on the selection's column; 'invert' = max minus value. */
  editSelectionValues: (op: { kind: 'invert' } | { kind: 'scale'; percent: number } | { kind: 'transpose'; amount: number } | { kind: 'randomize'; min: number; max: number; setEffect?: number | null }, column: ValueColumn, nibble?: NibbleMode, range?: BlockSelection) => void;
  setChannelVolume: (channelIndex: number, volume: number) => void;
  setChannelPan: (channelIndex: number, pan: number) => void;
  setChannelColor: (channelIndex: number, color: string | null) => void;
  setChannelRows: (channelIndex: number, rows: TrackerCell[]) => void;
  /**
   * Put rows on a channel of the current pattern as a display overlay, not as
   * a user edit: no voice-kind refusal, no warning toast. One caller: the
   * startup jingle lips, which draw decorative cells on every channel each
   * frame and put the song's own rows back at the end. An edit of the song
   * (randomize, paste, MCP write) uses `setChannelRows`.
   */
  setOverlayChannelRows: (channelIndex: number, rows: TrackerCell[]) => void;
  reorderChannel: (fromIndex: number, toIndex: number) => void;
  updateChannelName: (channelIndex: number, name: string) => void;
  /** Run the ChannelNaming classifier across the current song + instrument
   *  lookup, apply every proposed rename via `updateChannelName`, return the
   *  number of channels actually renamed (for UI toast feedback). Names are
   *  the role word (pick, else classifier); user-typed names stay. */
  autoNameChannels: () => number;
  applySystemPreset: (presetId: string) => void;
  applyAmigaSongSettings: (presetId: string) => void;
  setChannelRecordGroup: (channelIndex: number, group: 0 | 1 | 2) => void;
  getChannelsInRecordGroup: (group: 1 | 2) => number[];
  setChannelMeta: (channelIndex: number, meta: Partial<NonNullable<import('@typedefs').ChannelData['channelMeta']>>) => void;

  // Clipboard
  setClipboard: (data: ClipboardData) => void;

  // Import/Export
  /** Replace the song's patterns; a non-empty `order` replaces the order list in the same store update. */
  loadPatterns: (patterns: Pattern[], order?: number[]) => void;
  importPattern: (pattern: Pattern) => number;
  setPatternOrder: (order: number[]) => void;
  /** What an imported Up Rough song file carries that the grid cannot show (null: no song file loaded). */
  upRoughMeta: SongMeta | null;
  /** Current song -> .uprough-song.json text (throws SongFileError by name). */
  exportUpRoughSong: () => string;

  // Undo/Redo support
  replacePattern: (index: number, pattern: Pattern) => void;
  /**
   * The one undo/redo path: pops the history step and restores every pattern
   * and the song order it changed, at the step's own indices. Every entry point
   * (keyboard, toolbar, MIDI, history panel, MCP) calls these.
   */
  undoEdit: () => HistoryAction | null;
  redoEdit: () => HistoryAction | null;
  /**
   * An edit across several patterns and the song order as ONE undo step.
   * `edit` gets the patterns and order drafts; it may change patterns and append
   * new ones at the end, never remove one. Changed patterns resync the engines.
   */
  /** `instruments` are written through useInstrumentStore and join the same undo step. */
  /** coalesceKey: edits with the key of the top undo step amend that step (one undo per knob gesture). */
  multiPatternEdit: (label: string, edit: (song: Pick<TrackerStore, 'patterns' | 'patternOrder' | 'currentPositionIndex' | 'currentPatternIndex' | 'slotMutes'>) => void, instruments?: InstrumentChange[], coalesceKey?: string) => void;

  // UADE live pattern display — updates cells in-place without undo history
  setLiveChannelData: (row: number, channelData: Array<{ note: number; instrument: number; volume: number }>) => void;

  // Reset to initial state
  reset: () => void;
}

export const createEmptyPattern = (length: number = DEFAULT_PATTERN_LENGTH, numChannels: number = DEFAULT_NUM_CHANNELS): Pattern => ({
  id: idGenerator.generate('pattern'),
  name: 'Untitled Pattern',
  length,
  channels: Array.from({ length: numChannels }, (_, i) => ({
    id: `channel-${i}`,
    name: `Channel ${i + 1}`,
    rows: Array.from({ length }, () => ({ ...EMPTY_CELL })),
    muted: false,
    solo: false,
    collapsed: false,
    volume: 80,
    pan: 0,
    instrumentId: null,
    color: null,
    // Native songs store two effect slots per cell; imports get their count from applySong.
    channelMeta: { importedFromMOD: false, effectCols: 2 },
  })),
});

// ── Channel-type validation (fires once per mismatch type) ───────────────────
const _warnedMismatches = new Set<string>();

function validateChannelInstrumentCompat(
  channelIndex: number,
  instrumentId: number,
  get: () => TrackerStore
) {
  try {
    const presetId = useUIStore.getState().activeSystemPreset;
    if (!presetId) return; // no hardware preset active

    const pattern = get().patterns[get().currentPatternIndex];
    const channel = pattern?.channels[channelIndex];
    const furnaceType = channel?.channelMeta?.furnaceType;
    if (furnaceType === undefined) return; // channel has no hardware type

    const instrument = useInstrumentStore.getState().instruments.find(
      (i: any) => i.id === instrumentId
    );
    if (!instrument?.synthType) return;

    if (!isSynthCompatibleWithChannel(instrument.synthType, furnaceType)) {
      const key = `${channelIndex}-${instrument.synthType}-${furnaceType}`;
      if (_warnedMismatches.has(key)) return; // already warned
      _warnedMismatches.add(key);

      const chBadge = getChannelBadge(furnaceType);
      const instBadge = getSynthBadge(instrument.synthType);
      const chName = channel.channelMeta?.hardwareName || channel.name || `CH${channelIndex + 1}`;
      notify.warning(
        `${instBadge.label} instrument "${instrument.name}" in ${chBadge.label} channel "${chName}" — may not play on target hardware`
      );
    }
  } catch { /* stores not available */ }
}

// Reset mismatch warnings when preset changes
function resetChannelMismatchWarnings() {
  _warnedMismatches.clear();
}

/**
 * Write edited events to the SunVox project that plays.
 *
 * Reached by dynamic import rather than a static one: SunVoxModularSynth
 * reads this store, so a static import would close a module-graph cycle.
 */
function sendSunVoxEvents(events: readonly SunVoxEventWrite[]): void {
  if (events.length === 0) return;
  void import('../engine/sunvox-modular/SunVoxModularSynth').then(async ({ getSharedSunVoxHandle }) => {
    const handle = getSharedSunVoxHandle();
    if (handle < 0) return;
    const { SunVoxEngine } = await import('@engine/sunvox/SunVoxEngine');
    if (!SunVoxEngine.hasInstance()) return;
    const engine = SunVoxEngine.getInstance();
    for (const ev of events) engine.setPatternEvent(handle, ev.pat, ev.track, ev.line, ev.nn, ev.vv, ev.mm, ev.ccee, ev.xxyy);
  }).catch(() => { /* SunVox not active */ });
}

/**
 * A fresh, empty channel as `addChannel` creates it. Shared by the user-facing
 * `addChannel` and by `addOverlayChannels`, so both produce the same shape.
 */
function makeEmptyChannel(index: number, patternLength: number, color: string, effectCols: number): ChannelData {
  return {
    id: idGenerator.generate('channel'),
    name: `Channel ${index + 1}`,
    rows: Array.from({ length: patternLength }, () => ({ ...EMPTY_CELL })),
    muted: false,
    solo: false,
    collapsed: false,
    volume: 80,
    pan: 0,
    instrumentId: null,
    color,
    // Shown at once although empty: the pattern views hide unused imported channels (visibleChannels.ts).
    channelMeta: { importedFromMOD: false, addedAfterImport: true, effectCols },
  };
}

const withInstruments = (clip: ClipboardData): ClipboardData => ({ ...clip, instruments: carryInstruments(clip.data) });

/** Adds the instruments a paste brings; the user's current instrument stays chosen. */
function addPastedInstruments(changes: InstrumentChange[]): void {
  if (changes.length === 0) return;
  const chosen = useInstrumentStore.getState().currentInstrumentId;
  applyInstrumentChanges(changes, 'redo');
  if (chosen !== null && useInstrumentStore.getState().getInstrument(chosen)) useInstrumentStore.getState().setCurrentInstrument(chosen);
}

/** The plan of a paste with the paste mask in force: a mask without notes and instruments brings none. */
function planMaskedPaste(columns: TrackerCell[][], carried: InstrumentConfig[] | undefined): ReturnType<typeof planPaste> {
  const plan = planPaste(columns, useEditorStore.getState().pasteMask & (MASK_NOTE | MASK_INSTRUMENT) ? carried : undefined);
  if (plan.refusal) notify.warning(`${plan.refusal} The notes were pasted without it.`);
  return plan;
}

/** One paste into the current pattern as one undo step; the instruments of the copied cells come along. */
function pasteEdit(
  type: ActionType, label: string, columns: TrackerCell[][], carried: InstrumentConfig[] | undefined,
  edit: (pattern: Pattern, columns: TrackerCell[][], pasteMask: number) => number | void,
): void {
  const patternIndex = useTrackerStore.getState().currentPatternIndex;
  const beforePattern = useTrackerStore.getState().patterns[patternIndex];
  const plan = planMaskedPaste(columns, carried);
  let lost = 0;
  useTrackerStore.setState((state) => { lost = edit(state.patterns[patternIndex], plan.columns, useEditorStore.getState().pasteMask) ?? 0; });
  addPastedInstruments(plan.changes); // before the check: it reads the instrument of each note
  plan.done();
  noticeLostCommands(lost);
  refuseUnstorableCells(patternIndex, beforePattern);
  const after = useTrackerStore.getState().patterns[patternIndex];
  // Notes cut off at the pattern end, not written by a mix paste or refused bring no instrument.
  const landed = usedInstrumentIds(after.channels.map((c) => c.rows));
  applyInstrumentChanges(plan.changes.filter((c) => !landed.has(c.id)), 'undo');
  pushEditAction(type, label, patternIndex, beforePattern, after, plan.changes.filter((c) => landed.has(c.id)));
  syncBulkEdit(patternIndex, useTrackerStore.getState().patterns[patternIndex], beforePattern);
}

/** A new channel takes the effect column count of the channel before it (2 = native default). */
const neighbourEffectCols = (pattern: Pattern): number => pattern.channels.at(-1)?.channelMeta?.effectCols ?? 2;

export const useTrackerStore = create<TrackerStore>()(
  immer((set, get) => ({
    // Initial state
    patterns: [createEmptyPattern()],
    currentPatternIndex: 0,
    clipboard: null,
    trackClipboard: null, // FT2: Single-channel clipboard
    patternClipboard: null, // FT2: All-channel clipboard
    cmdsClipboard: null, // PT: Commands-only clipboard
    macroSlots: Array.from({ length: 8 }, () => createEmptyMacroSlot()), // FT2: 8 macro slots
    // FT2: Pattern Order List (Song Position List)
    patternOrder: [0], // Start with first pattern in order
    currentPositionIndex: 0, // Start at position 0
    slotMutes: new Set<string>(),


    // Actions
    setCurrentPattern: (index, fromReplayer) =>
      set((state) => {
        if (index >= 0 && index < state.patterns.length) {
          if (state.currentPatternIndex === index) return;
          state.currentPatternIndex = index;
          // If this came from the replayer's natural advancement, don't jump —
          // the replayer already knows where it is. jumpToPattern calls seekTo
          // which resets the scheduler timeline, causing ~100ms drift per pattern.
          if (fromReplayer) return;
          // If playing, tell the replayer to jump to this pattern
          // peek, never construct: nothing can be playing without a replayer
          const replayer = peekTrackerReplayer();
          if (replayer?.isPlaying()) {
            replayer.jumpToPattern(index);
          }
        }
      }),

    setCell: (channelIndex, rowIndex, update, targetPattern) => {
      // Pan and sends belong to the mixer, not to the song's format: no format limit, layout or player sees them.
      if (isMixPatch(update)) {
        const refusal = mixColumnsRefusal(useFormatStore.getState().editorMode);
        if (refusal) { notify.warning(refusal); return; }
        const target = targetPattern ?? get().currentPatternIndex;
        const before = get().patterns[target];
        if (!before) return;
        set((state) => { setCellInPattern(state.patterns[target], channelIndex, rowIndex, update); });
        pushEditAction('EDIT_CELL', 'Edit cell', target, before, get().patterns[target]);
        return;
      }
      if (cosoRefusesNote(update)) return;
      const patternIndex = targetPattern ?? get().currentPatternIndex;
      // Format limits, same check as typed entry: refused fields are not written, ranged ones clamp.
      const lim = limitCellPatch(activeSongCapabilities().limits, update, get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex]);
      if (lim.reason) notify.warning(lim.reason);
      const cellUpdate = lim.patch;
      if (lim.refused.length && !Object.keys(cellUpdate).length) return;
      const kindError = noteVoiceKindError(channelIndex, cellUpdate, get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex]);
      if (kindError) { notify.warning(kindError); return; }
      const oldCell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
      const streamRefusal = oldCell ? layoutEditRefusal(patternIndex, channelIndex, rowIndex, { ...oldCell, ...cellUpdate }) : null;
      if (streamRefusal) { notify.warning(refusalNotice(streamRefusal)); return; }
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        setCellInPattern(state.patterns[patternIndex], channelIndex, rowIndex, cellUpdate);
      });
      showHybridColumns(patternIndex);
      pushEditAction('EDIT_CELL', 'Edit cell', patternIndex, beforePattern, get().patterns[patternIndex]);
      // Apply the edit to a Furnace song: its native data, and the sequencer while it runs
      syncFurnaceCell(channelIndex, patternIndex, rowIndex, cellUpdate);
      // GoatTracker: the grid is a projection of the GT Ultra song; write the cell into WASM
      if (useFormatStore.getState().editorMode === 'goattracker') {
        void import('@engine/gtultra/gtTrackerProjection').then((m) => m.sendGTGridEdit(patternIndex, channelIndex, rowIndex, cellUpdate));
      }
      // SID Factory II / CheeseCutter: the grid is a projection of the format store; write the sequence cell there
      if (useFormatStore.getState().editorMode === 'sidfactory2') {
        void import('@engine/sf2/sf2TrackerProjection').then((m) => m.sendSF2GridEdit(patternIndex, channelIndex, rowIndex, cellUpdate));
      }
      if (useFormatStore.getState().editorMode === 'cheesecutter') {
        void import('@engine/cheesecut/ccTrackerProjection').then((m) => m.sendCCGridEdit(patternIndex, channelIndex, rowIndex, cellUpdate));
      }
      // Klystrack: the grid is a projection of klysNative; write the step into the store and KlysEngine
      if (useFormatStore.getState().editorMode === 'klystrack') {
        void import('@engine/klystrack/klysTrackerProjection').then((m) => m.sendKlysGridEdit(patternIndex, channelIndex, rowIndex, cellUpdate));
      }
      // Sync edit to OpenMPT soundlib if loaded (MOD/XM/IT/S3M)
      // Bridge is the primary edit path for libopenmpt formats — statically imported
      // to eliminate the async window where the store and soundlib could diverge.
      if (OpenMPTEditBridge.isActive()) {
        const fullCell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
        if (fullCell) {
          OpenMPTEditBridge.syncCellEdit(patternIndex, channelIndex, rowIndex, cellUpdate, fullCell);
        }
      }
      // The engine playing the song: a native replayer's setCell, or UADE chip
      // RAM / Ron Klaren / TFMX through writeCellToChipRam (liveCellEdits).
      {
        const fullCell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
        if (fullCell) sendCellEdits([{ pattern: patternIndex, row: rowIndex, channel: channelIndex, cell: fullCell }]);
      }
      // Sync edit to StarTrekker AM WASM engine (direct MOD pattern cell write)
      try {
        const fmt = useFormatStore.getState();
        if (fmt.startrekkerAMFileData) {
          const fullCell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
          if (fullCell) {
            import('@engine/startrekker-am/StartrekkerAMEngine').then(({ StartrekkerAMEngine }) => {
              if (!StartrekkerAMEngine.hasInstance()) return;
              // Encode TrackerCell → ProTracker 4-byte format
              const note = fullCell.note;
              const instr = fullCell.instrument;
              // Reverse the period lookup from the parser
              const PERIOD_TABLE = [
                856,808,762,720,678,640,604,570,538,508,480,453,
                428,404,381,360,339,320,302,285,269,254,240,226,
                214,202,190,180,170,160,151,143,135,127,120,113,
              ];
              const period = (note >= 1 && note <= 36) ? PERIOD_TABLE[note - 1] : 0;
              const b0 = ((instr & 0xF0) | ((period >> 8) & 0x0F));
              const b1 = (period & 0xFF);
              const b2 = (((instr & 0x0F) << 4) | (fullCell.effTyp & 0x0F));
              const b3 = (fullCell.eff & 0xFF);
              StartrekkerAMEngine.getInstance().setPatternCell(patternIndex, rowIndex, channelIndex, b0, b1, b2, b3);
            });
          }
        }
      } catch { /* StarTrekker AM not active */ }
      // Sync note edit to SunTronic pool block and re-project display grid
      try {
        const fmt = useFormatStore.getState();
        if (fmt.sunTronicNative && cellUpdate.note !== undefined) {
          const fullCell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
          if (fullCell) {
            const bi = fullCell.sunBlockIndex;
            const ri = fullCell.sunRowInBlock;
            const pos = fullCell.sunPosition;
            if (bi !== undefined && bi >= 0 && ri !== undefined && pos !== undefined) {
              fmt.applySunTronicGridNote(bi, ri, channelIndex, fullCell.note, pos);
            }
          }
        }
      } catch { /* SunTronic not active */ }
      // Sync edit to the SunVox sequencer if active.
      {
        const channel = get().patterns[patternIndex]?.channels[channelIndex];
        const cell = channel?.rows[rowIndex];
        const event = cell && sunVoxPatternEvent(channel.channelMeta?.sunvoxSource, rowIndex, cell, cellUpdate);
        if (event) sendSunVoxEvents([event]);
      }
      // HivelyTracker / AHX: route the grid edit through the Hively editor's
      // own path (native track step + HivelyEngine.setTrackStep + projection
      // to every position sharing the track). One tracker pattern per position.
      // Effect columns go back through hvlEffectFromCell, volume/flag1/flag2 through hvlColumnEffectEdit
      // (inverses of the importer's mapHvlEffect); a grid effect HVL has no equivalent or slot for is not written back.
      if (!hivelyEditInFlight && useFormatStore.getState().hivelyNative) {
        const fields = cellUpdate.note !== undefined || cellUpdate.instrument !== undefined;
        const fx1 = cellUpdate.effTyp !== undefined || cellUpdate.eff !== undefined;
        const fx2 = cellUpdate.effTyp2 !== undefined || cellUpdate.eff2 !== undefined;
        // Only columns the edit changes: a full-cell write (note entry) must not clear an untouched C/4/9.
        const prevCell = beforePattern?.channels[channelIndex]?.rows[rowIndex];
        const colFx = (['volume', 'flag1', 'flag2'] as const).filter((k) => k in cellUpdate && cellUpdate[k] !== prevCell?.[k]);
        if (fields || fx1 || fx2 || colFx.length) {
          // Read now: an earlier edit's projection may rewrite this cell before the import resolves.
          const cell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
          void Promise.all([import('@/components/hively/hivelyEdit'), import('@/lib/import/formats/HivelyParser')])
            .then(([{ editHivelyCell, editHivelyGridNote }, { hvlEffectFromCell, hvlColumnEffectEdit }]) => {
              const fxValue = (t: number, e: number) => { const h = hvlEffectFromCell(t, e); return h ? (h.fx << 8) | h.fxParam : null; };
              withoutHivelyWriteBack(() => {
                if (cellUpdate.note !== undefined) editHivelyGridNote(patternIndex, channelIndex, rowIndex, cellUpdate.note);
                if (cellUpdate.instrument !== undefined) editHivelyCell(patternIndex, channelIndex, rowIndex, 'instrument', cellUpdate.instrument);
                const v1 = fx1 && cell ? fxValue(cell.effTyp, cell.eff) : null;
                if (v1 !== null) editHivelyCell(patternIndex, channelIndex, rowIndex, 'fx1', v1);
                const v2 = fx2 && cell ? fxValue(cell.effTyp2, cell.eff2) : null;
                if (v2 !== null) editHivelyCell(patternIndex, channelIndex, rowIndex, 'fx2', v2);
                // volume / flag1 / flag2 are HVL C / 4 / 9 in one of the step's two fx slots.
                for (const k of colFx) {
                  const nat = useFormatStore.getState().hivelyNative;
                  const step = nat?.tracks[nat.positions[patternIndex]?.track[channelIndex] ?? -1]?.steps[rowIndex];
                  const v = cellUpdate[k];
                  const param = typeof v !== 'number' || v < 0 || (k === 'volume' && v === 0) ? null : v;
                  const edit = step ? hvlColumnEffectEdit(step, k, param) : null;
                  if (edit) editHivelyCell(patternIndex, channelIndex, rowIndex, edit.slot, edit.value);
                }
              });
            }).catch(() => { /* Hively editor not loadable */ });
        }
      }
      // Sync edit to MusicLine WASM engine (debounced re-export)
      debouncedWasmEngineReexport();

      // Channel-type validation: warn if instrument is incompatible with channel hardware type
      if (cellUpdate.instrument !== undefined && cellUpdate.instrument >= 0) {
        validateChannelInstrumentCompat(channelIndex, cellUpdate.instrument, get);
      }
    },

    clearCell: (channelIndex, rowIndex) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      // Capture SunTronic provenance BEFORE the clear — clearCellInPattern replaces
      // the cell with EMPTY_CELL which loses sunBlockIndex/sunRowInBlock/sunPosition.
      const preClearCell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
      // The same check as setCell: a stored event the format cannot take out stays, with the reason.
      const refusal = preClearCell ? layoutEditRefusal(patternIndex, channelIndex, rowIndex, { ...preClearCell, ...EMPTY_CELL }) : null;
      if (refusal) { notify.warning(refusalNotice(refusal)); return; }
      const sunClearBi = preClearCell?.sunBlockIndex;
      const sunClearRi = preClearCell?.sunRowInBlock;
      const sunClearPos = preClearCell?.sunPosition;
      set((state) => {
        clearCellInPattern(state.patterns[state.currentPatternIndex], channelIndex, rowIndex);
      });
      pushEditAction('CLEAR_CELL', 'Clear cell', patternIndex, beforePattern, get().patterns[patternIndex]);
      // Sync the cleared cell to a Furnace song (editor units: 0 = empty)
      syncFurnaceCell(channelIndex, patternIndex, rowIndex, {
        note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
      });
      // Sync clear to OpenMPT soundlib if loaded (MOD/XM/IT/S3M)
      if (OpenMPTEditBridge.isActive()) {
        OpenMPTEditBridge.syncCellClear(patternIndex, channelIndex, rowIndex);
      }
      // The cleared (now empty) cell to the engine playing the song.
      {
        const clearedCell = get().patterns[patternIndex]?.channels[channelIndex]?.rows[rowIndex];
        if (clearedCell) sendCellEdits([{ pattern: patternIndex, row: rowIndex, channel: channelIndex, cell: clearedCell }]);
      }
      // Sync clear to the SunVox sequencer if active: every field, a value the grid cannot show included.
      {
        const event = sunVoxPatternEvent(get().patterns[patternIndex]?.channels[channelIndex]?.channelMeta?.sunvoxSource, rowIndex, EMPTY_CELL, EMPTY_CELL);
        if (event) sendSunVoxEvents([event]);
      }
      // Sync note clear to SunTronic pool block and re-project display grid.
      // A cleared note is note 0 (rest); applySunNoteEdit maps editedNote<=0 → pool 0.
      // Provenance captured before the clear (clearCellInPattern discards those fields).
      try {
        const fmt = useFormatStore.getState();
        if (fmt.sunTronicNative) {
          if (sunClearBi !== undefined && sunClearBi >= 0 && sunClearRi !== undefined && sunClearPos !== undefined) {
            fmt.applySunTronicGridNote(sunClearBi, sunClearRi, channelIndex, 0, sunClearPos);
          }
        }
      } catch { /* SunTronic not active */ }
      // Sync clear to MusicLine WASM engine (debounced re-export)
      debouncedWasmEngineReexport();
    },

    clearChannel: (channelIndex) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        clearChannelInPattern(state.patterns[state.currentPatternIndex], channelIndex);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('CLEAR_CHANNEL', 'Clear channel', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    clearPattern: () => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        clearPatternCells(state.patterns[state.currentPatternIndex]);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('CLEAR_PATTERN', 'Clear pattern', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    insertRow: (channelIndex, rowIndex) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        insertRowInChannel(state.patterns[state.currentPatternIndex], channelIndex, rowIndex);
      });
      if (refusedWholeMove(patternIndex, beforePattern)) return;
      pushEditAction('INSERT_ROW', 'Insert row', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    deleteRow: (channelIndex, rowIndex) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        deleteRowInChannel(state.patterns[state.currentPatternIndex], channelIndex, rowIndex);
      });
      if (refusedWholeMove(patternIndex, beforePattern)) return;
      pushEditAction('DELETE_ROW', 'Delete row', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    findBestChannel: () => {
      const state = get();
      const editorState = useEditorStore.getState();
      const pattern = state.patterns[state.currentPatternIndex];
      const numChannels = pattern?.channels.length || 1;
      const cursorChannel = useCursorStore.getState().cursor.channelIndex;
      return findBestChannelHelper(editorState, numChannels, cursorChannel);
    },

    copySelection: () =>
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const { cursor, selection } = useCursorStore.getState();
        state.clipboard = withInstruments(copySelectionHelper(pattern, selection, cursor));
      }),

    cutSelection: () => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const { cursor, selection } = useCursorStore.getState();
        state.clipboard = withInstruments(cutSelectionHelper(pattern, selection, cursor));
      });
      useCursorStore.getState().clearSelection();
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('CUT_SELECTION', 'Cut', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    setClipboard: (data) =>
      set((state) => {
        state.clipboard = data;
      }),

    paste: () => {
      const clip = get().clipboard;
      if (!clip) return;
      const cursor = useCursorStore.getState().cursor;
      pasteEdit('PASTE', 'Paste', clip.data, clip.instruments, (pattern, data, mask) => pasteHelper(pattern, cursor, { ...clip, data }, mask));
    },

    swapSelection: () => {
      const clip = get().clipboard;
      if (!clip) return;
      const { cursor, selection } = useCursorStore.getState();
      const taken = withInstruments(copySelectionHelper(get().patterns[get().currentPatternIndex], selection, cursor));
      pasteEdit('SWAP_SELECTION', 'Swap selection', clip.data, clip.instruments, (pattern, data, mask) => {
        return swapSelectionHelper(pattern, selection, cursor, { ...clip, data }, mask);
      });
      set((state) => { state.clipboard = taken; });
    },

    pasteOverflow: () => {
      const clip = get().clipboard;
      if (!clip) return;
      const cursor = useCursorStore.getState().cursor;
      const plan = planMaskedPaste(clip.data, clip.instruments);
      const chosen = useInstrumentStore.getState().currentInstrumentId;
      let lost = 0;
      get().multiPatternEdit('Paste overflow', (song) => {
        ({ lost } = pasteOverflowHelper(song.patterns, song.patternOrder, get().currentPositionIndex, cursor, { ...clip, data: plan.columns }, useEditorStore.getState().pasteMask));
      }, plan.changes);
      noticeLostCommands(lost);
      if (chosen !== null && useInstrumentStore.getState().getInstrument(chosen)) useInstrumentStore.getState().setCurrentInstrument(chosen);
      plan.done();
    },

    pasteOpenMpt: (text) => {
      const mpt = parseMPTClipboard(text);
      if (!mpt) return false;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      const clip = mptToClipboard(mpt);
      let lost = 0;
      set((state) => {
        lost = pasteHelper(state.patterns[state.currentPatternIndex], useCursorStore.getState().cursor, clip, useEditorStore.getState().pasteMask);
      });
      noticeLostCommands(lost);
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('PASTE', 'Paste OpenMPT clipboard', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
      return true;
    },

    resampleSelectionRows: (mode, amount) => {
      const selection = useCursorStore.getState().selection;
      if (!selection) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => { resampleRowsHelper(state.patterns[state.currentPatternIndex], selection, amount, mode); });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('AMPLIFY', `${mode} rows`, patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    pasteWithInstrument: (instrumentId, mix = false) => {
      if (!get().clipboard) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      let lost = 0;
      set((state) => {
        if (!state.clipboard) return;
        const pattern = state.patterns[state.currentPatternIndex];
        const cursor = useCursorStore.getState().cursor;
        const clip = clipboardWithInstrument(state.clipboard, instrumentId);
        lost = (mix ? pasteMixHelper : pasteHelper)(pattern, cursor, clip, useEditorStore.getState().pasteMask);
      });
      noticeLostCommands(lost);
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('PASTE', mix ? 'Paste with instrument (background)' : 'Paste with instrument', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // OpenMPT-style Mix Paste: Only fill empty cells
    pasteMix: () => {
      const clip = get().clipboard;
      if (!clip) return;
      const cursor = useCursorStore.getState().cursor;
      pasteEdit('PASTE_MIX', 'Mix paste', clip.data, clip.instruments, (pattern, data, mask) => pasteMixHelper(pattern, cursor, { ...clip, data }, mask));
    },

    // OpenMPT-style Flood Paste: Paste repeatedly until pattern end
    pasteFlood: () => {
      const clip = get().clipboard;
      if (!clip) return;
      const cursor = useCursorStore.getState().cursor;
      pasteEdit('PASTE_FLOOD', 'Flood paste', clip.data, clip.instruments, (pattern, data, mask) => pasteFloodHelper(pattern, cursor, { ...clip, data }, mask));
    },

    // OpenMPT-style Push-Forward Paste: Insert clipboard data and shift existing content down
    pastePushForward: () => {
      const clip = get().clipboard;
      if (!clip) return;
      const cursor = useCursorStore.getState().cursor;
      pasteEdit('PASTE_PUSH_FORWARD', 'Push-forward paste', clip.data, clip.instruments, (pattern, data, mask) => pastePushForwardHelper(pattern, cursor, { ...clip, data }, mask));
    },

    // FT2: Track operations (single-channel copy/paste)
    copyTrack: (channelIndex) =>
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const result = copyTrackHelper(pattern, channelIndex);
        if (result) { state.trackClipboard = result; state.trackClipboardInstruments = carryInstruments([result]); }
      }),

    cutTrack: (channelIndex) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const p = state.patterns[state.currentPatternIndex];
        const result = cutTrackHelper(p, channelIndex);
        if (result) { state.trackClipboard = result; state.trackClipboardInstruments = carryInstruments([result]); }
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('CUT_TRACK', 'Cut track', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    pasteTrack: (channelIndex) => {
      const { trackClipboard, trackClipboardInstruments } = get();
      if (!trackClipboard) return;
      pasteEdit('PASTE_TRACK', 'Paste track', [trackClipboard], trackClipboardInstruments, (pattern, [track], mask) => pasteTrackHelper(pattern, channelIndex, track, mask));
    },

    // PT: Commands-only clipboard operations
    copyCommands: (channelIndex) =>
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const result = copyCommandsHelper(pattern, channelIndex);
        if (result) state.cmdsClipboard = result;
      }),
    cutCommands: (channelIndex) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const p = state.patterns[state.currentPatternIndex];
        const result = cutCommandsHelper(p, channelIndex);
        if (result) state.cmdsClipboard = result;
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('CUT_COMMANDS', 'Cut commands', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },
    pasteCommands: (channelIndex) => {
      if (!get().cmdsClipboard) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        if (!state.cmdsClipboard) return;
        const p = state.patterns[state.currentPatternIndex];
        pasteCommandsHelper(p, channelIndex, state.cmdsClipboard);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('PASTE_COMMANDS', 'Paste commands', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // PT/IT: Block operations
    killToEnd: (channelIndex, fromRow) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        killToEndHelper(state.patterns[state.currentPatternIndex], channelIndex, fromRow);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('KILL_TO_END', 'Kill to end', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },
    killToStart: (channelIndex, toRow) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        killToStartHelper(state.patterns[state.currentPatternIndex], channelIndex, toRow);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('KILL_TO_START', 'Kill to start', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },
    swapChannels: (ch1, ch2) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      // A swap is one move, not a cell-by-cell write: put back only the refused cells and the other
      // channel's notes vanish. So the whole swap is refused when either side would land a wrong-kind note.
      const sides: Array<[number, number]> = [[ch1, ch2], [ch2, ch1]];
      for (const [from, to] of sides) {
        for (const cell of beforePattern.channels[from]?.rows ?? []) {
          const error = noteVoiceKindError(to, cell);
          if (error) {
            notify.warning(`${error} Channels were not swapped.`);
            return;
          }
        }
      }
      set((state) => {
        swapChannelsHelper(state.patterns[state.currentPatternIndex], ch1, ch2);
      });
      if (refusedWholeMove(patternIndex, beforePattern)) return;
      pushEditAction('SWAP_CHANNELS', `Swap ch ${ch1+1}↔${ch2+1}`, patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },
    reverseBlock: (channelIndex, startRow, endRow) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        reverseBlockHelper(state.patterns[state.currentPatternIndex], channelIndex, startRow, endRow);
      });
      if (refusedWholeMove(patternIndex, beforePattern)) return;
      pushEditAction('REVERSE_BLOCK', 'Reverse block', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },
    doubleBlock: (channelIndex, startRow, endRow) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        doubleBlockHelper(state.patterns[state.currentPatternIndex], channelIndex, startRow, endRow);
      });
      if (refusedWholeMove(patternIndex, beforePattern)) return;
      pushEditAction('DOUBLE_BLOCK', 'Double block', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },
    halveBlock: (channelIndex, startRow, endRow) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        halveBlockHelper(state.patterns[state.currentPatternIndex], channelIndex, startRow, endRow);
      });
      if (refusedWholeMove(patternIndex, beforePattern)) return;
      pushEditAction('HALVE_BLOCK', 'Halve block', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },
    bulkBlockEdit: (label, mutate) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        mutate(state.patterns[state.currentPatternIndex]);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('BULK_BLOCK_EDIT', label, patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // FT2: Pattern operations (all channels — copies each track)
    copyPattern: () =>
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        // Store all tracks as an array of track clipboards
        const allTracks = pattern.channels.map((_, ch) => copyTrackHelper(pattern, ch)).filter(Boolean);
        if (allTracks.length > 0) { state.patternClipboard = allTracks; state.patternClipboardInstruments = carryInstruments(allTracks); }
      }),

    cutPattern: () => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const p = state.patterns[state.currentPatternIndex];
        const allTracks = p.channels.map((_, ch) => cutTrackHelper(p, ch)).filter(Boolean);
        if (allTracks.length > 0) { state.patternClipboard = allTracks; state.patternClipboardInstruments = carryInstruments(allTracks); }
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('CUT_PATTERN', 'Cut pattern', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    pastePattern: () => {
      const { patternClipboard, patternClipboardInstruments } = get();
      if (!patternClipboard || patternClipboard.length === 0) return;
      // copyPattern never stores an empty track.
      const tracks = patternClipboard.map((track) => track ?? []);
      pasteEdit('PASTE_PATTERN', 'Paste pattern', tracks, patternClipboardInstruments, (pattern, columns, mask) => {
        columns.forEach((track, ch) => pasteTrackHelper(pattern, ch, track, mask));
      });
    },

    // FT2: Macro slots (quick-entry)
    writeMacroSlot: (slotIndex) =>
      set((state) => {
        if (slotIndex < 0 || slotIndex >= 8) return;
        const pattern = state.patterns[state.currentPatternIndex];
        const cursor = useCursorStore.getState().cursor;
        state.macroSlots[slotIndex] = writeMacroSlotHelper(pattern, cursor);
      }),

    readMacroSlot: (slotIndex) => {
      if (slotIndex < 0 || slotIndex >= 8) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        if (slotIndex < 0 || slotIndex >= 8) return;
        const macro = state.macroSlots[slotIndex];
        const pattern = state.patterns[state.currentPatternIndex];
        const cursor = useCursorStore.getState().cursor;
        readMacroSlotHelper(pattern, cursor, macro, useEditorStore.getState().pasteMask, useEditorStore.getState().insertMode);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('READ_MACRO', 'Apply macro', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Advanced editing - Apply instrument number to all notes in selection
    applyInstrumentToSelection: (instrumentId) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const { cursor, selection } = useCursorStore.getState();
        applyInstrumentToSelectionHelper(pattern, selection, cursor, instrumentId);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('EDIT_CELL', 'Apply instrument to selection', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Advanced editing - Transpose selection by semitones
    transposeSelection: (semitones, currentInstrumentOnly = false) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const { cursor, selection } = useCursorStore.getState();
        const targetInstrumentId = currentInstrumentOnly
          ? pattern.channels[cursor.channelIndex].rows[cursor.rowIndex].instrument
          : null;
        transposeSelectionHelper(pattern, selection, cursor, semitones, targetInstrumentId);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('TRANSPOSE', 'Transpose', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Transpose entire track (single channel, all rows) by semitones
    transposeTrack: (channelIndex, semitones) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const fullTrackSelection = {
          startChannel: channelIndex,
          endChannel: channelIndex,
          startRow: 0,
          endRow: pattern.length - 1,
          startColumn: 'note' as const,
          endColumn: 'note' as const,
          columnTypes: ['note' as const],
        };
        const { cursor } = useCursorStore.getState();
        transposeSelectionHelper(pattern, fullTrackSelection, cursor, semitones, null);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('TRANSPOSE', 'Transpose Track', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Transpose entire pattern (all channels, all rows) by semitones
    transposePattern: (semitones) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const fullPatternSelection = {
          startChannel: 0,
          endChannel: pattern.channels.length - 1,
          startRow: 0,
          endRow: pattern.length - 1,
          startColumn: 'note' as const,
          endColumn: 'note' as const,
          columnTypes: ['note' as const],
        };
        const { cursor } = useCursorStore.getState();
        transposeSelectionHelper(pattern, fullPatternSelection, cursor, semitones, null);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('TRANSPOSE', 'Transpose Pattern', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Swap all occurrences of Instrument A with Instrument B
    remapInstrument: (oldId, newId, scope) => {
      const patternIndex = get().currentPatternIndex;
      const beforePatterns = get().patterns;
      const beforePattern = beforePatterns[patternIndex];
      set((state) => {
        const { cursor, selection } = useCursorStore.getState();
        remapInstrumentHelper(state.patterns, state.currentPatternIndex, selection, cursor, oldId, newId, scope);
      });
      // Scope song reaches every pattern. Immer keeps untouched patterns by reference.
      beforePatterns.forEach((before, i) => {
        if (get().patterns[i] !== before) refuseUnstorableCells(i, before);
      });
      const changes: PatternChange[] = [];
      beforePatterns.forEach((before, i) => {
        const after = get().patterns[i];
        if (after !== before) changes.push({ patternIndex: i, before, after });
      });
      if (changes.length === 1 && changes[0].patternIndex === patternIndex) {
        pushEditAction('EDIT_CELL', 'Remap instrument', patternIndex, beforePattern, get().patterns[patternIndex]);
      } else if (changes.length > 0) {
        useHistoryStore.getState().pushMultiAction('BULK_BLOCK_EDIT', 'Remap instrument', changes);
      }
      for (const c of changes) syncBulkEdit(c.patternIndex, get().patterns[c.patternIndex], c.before as Pattern);
    },

    applyPatternTool: (tool) => {
      const name = PATTERN_TOOL_NAME[tool.kind];
      const formatRefusal = patternToolRefusal(tool.kind, activeSongCapabilities().formatId, usesRawVolumeColumn(useFormatStore.getState().editorMode));
      if (formatRefusal) { notify.warning(formatRefusal); return; }
      const patternIndex = get().currentPatternIndex;
      const beforePatterns = get().patterns;
      const result: { refusal: string | null } = { refusal: null };
      set((state) => {
        const { cursor, selection } = useCursorStore.getState();
        result.refusal = applyPatternToolHelper(state.patterns, state.currentPatternIndex, selection, cursor, tool);
      });
      if (result.refusal) { notify.warning(result.refusal); return; }
      // Scope song reaches every pattern. Immer keeps untouched patterns by reference.
      beforePatterns.forEach((before, i) => {
        if (get().patterns[i] !== before) refuseUnstorableCells(i, before);
      });
      const changes: PatternChange[] = [];
      beforePatterns.forEach((before, i) => {
        const after = get().patterns[i];
        if (after !== before) changes.push({ patternIndex: i, before, after });
      });
      if (changes.length === 1 && changes[0].patternIndex === patternIndex) {
        pushEditAction(tool.kind === 'transpose' ? 'TRANSPOSE' : 'EDIT_CELL', name, patternIndex, beforePatterns[patternIndex], get().patterns[patternIndex]);
      } else if (changes.length > 0) {
        useHistoryStore.getState().pushMultiAction('BULK_BLOCK_EDIT', name, changes);
      } else {
        notify.warning(`${name}: nothing to change.`);
      }
      for (const c of changes) syncBulkEdit(c.patternIndex, get().patterns[c.patternIndex], c.before as Pattern);
    },

    // Advanced editing - Interpolate values in selection
    interpolateSelection: (column, startValue, endValue, curve = 'linear') => {
      const sel = useCursorStore.getState().selection;
      if (!sel) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const currentSel = useCursorStore.getState().selection;
        if (!currentSel) return;
        interpolateSelectionHelper(state.patterns[state.currentPatternIndex], currentSel, column, startValue, endValue, curve);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('INTERPOLATE', 'Interpolate', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Advanced editing - Humanize selection (add random variation to volume)
    humanizeSelection: (volumeVariation) => {
      const sel = useCursorStore.getState().selection;
      if (!sel) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const currentSel = useCursorStore.getState().selection;
        if (!currentSel) return;
        humanizeSelectionHelper(state.patterns[state.currentPatternIndex], currentSel, volumeVariation);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('HUMANIZE', 'Humanize', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Strum: add incremental note delays across channels (EDx effect)
    strumSelection: (tickDelay, direction) => {
      const sel = useCursorStore.getState().selection;
      if (!sel) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const currentSel = useCursorStore.getState().selection;
        if (!currentSel) return;
        strumSelectionHelper(state.patterns[state.currentPatternIndex], currentSel, tickDelay, direction);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('STRUM', 'Strum', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Legato: for each channel in selection, extend each note's duration
    legatoSelection: () => {
      const sel = useCursorStore.getState().selection;
      if (!sel) return;
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const currentSel = useCursorStore.getState().selection;
        if (!currentSel) return;
        legatoSelectionHelper(state.patterns[state.currentPatternIndex], currentSel);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('LEGATO', 'Legato', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // FT2: Scale volume (multiply by factor)
    scaleVolume: (scope, factor) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const { cursor, selection } = useCursorStore.getState();
        scaleVolumeHelper(pattern, scope, factor, selection, cursor, useFormatStore.getState().editorMode);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('SCALE_VOLUME', 'Scale volume', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // FT2: Fade volume (linear interpolation)
    fadeVolume: (scope, startVol, endVol) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        const { cursor, selection } = useCursorStore.getState();
        fadeVolumeHelper(pattern, scope, startVol, endVol, selection, cursor, useFormatStore.getState().editorMode);
      });
      refuseUnstorableCells(patternIndex, beforePattern);
      pushEditAction('FADE_VOLUME', 'Fade volume', patternIndex, beforePattern, get().patterns[patternIndex]);
      syncBulkEdit(patternIndex, get().patterns[patternIndex], beforePattern);
    },

    // Advanced editing methods
    amplifySelection: (factor) => {
      const selection = useCursorStore.getState().selection;
      const { currentPatternIndex } = get();
      if (!selection) return;
      const beforePattern = get().patterns[currentPatternIndex];
      set((state) => {
        amplifySelectionHelper(state.patterns[state.currentPatternIndex], selection, factor);
      });
      refuseUnstorableCells(currentPatternIndex, beforePattern);
      pushEditAction('AMPLIFY', 'Amplify selection', currentPatternIndex, beforePattern, get().patterns[currentPatternIndex]);
      syncBulkEdit(currentPatternIndex, get().patterns[currentPatternIndex], beforePattern);
    },

    growSelection: () => {
      const { patterns, currentPatternIndex } = get();
      const pattern = patterns[currentPatternIndex];
      const sel = useCursorStore.getState().selection;
      if (!sel) return;
      useCursorStore.setState({
        selection: {
          ...sel,
          startRow: Math.max(0, sel.startRow - 1),
          endRow: Math.min(pattern.length - 1, sel.endRow + 1),
          startChannel: Math.max(0, sel.startChannel - 1),
          endChannel: Math.min(pattern.channels.length - 1, sel.endChannel + 1),
        },
      });
    },

    shrinkSelection: () => {
      const sel = useCursorStore.getState().selection;
      if (!sel) return;
      const midRow = Math.floor((sel.startRow + sel.endRow) / 2);
      const midCh = Math.floor((sel.startChannel + sel.endChannel) / 2);
      useCursorStore.setState({
        selection: {
          ...sel,
          startRow: Math.min(sel.startRow + 1, midRow),
          endRow: Math.max(sel.endRow - 1, midRow),
          startChannel: Math.min(sel.startChannel + 1, midCh),
          endChannel: Math.max(sel.endChannel - 1, midCh),
        },
      });
    },

    splitPatternAtCursor: () => {
      const { patterns, currentPatternIndex } = get();
      const pattern = patterns[currentPatternIndex];
      const splitRow = useCursorStore.getState().cursor.rowIndex;
      if (splitRow <= 0 || splitRow >= pattern.length || klysRefusesSplitOrJoin()) return;
      const newPatternRows = pattern.length - splitRow;
      const { patternOrder } = get();
      const positions = patternOrder.length + patternOrder.filter((p) => p === currentPatternIndex).length;
      const limits = getActiveFormatLimits();
      if (limits && positions > patternOrder.length && positions > limits.maxPositions && !isViolationConfirmed('positionCount')) {
        void checkFormatViolation('positionCount',
          `Splitting this pattern makes ${positions} positions and exceeds ${limits.name} limit of ${limits.maxPositions} positions.`,
        ).then((ok) => { if (ok) get().splitPatternAtCursor(); });
        return;
      }
      editPatternList('BULK_BLOCK_EDIT', 'Split pattern', (state) => {
        const pat = state.patterns[state.currentPatternIndex];
        const newChannels = pat.channels.map(ch => ({
          ...ch,
          id: `${ch.id}-split`,
          rows: ch.rows.slice(splitRow),
        }));
        pat.channels.forEach(ch => { ch.rows = ch.rows.slice(0, splitRow); });
        pat.length = splitRow;
        const newPattern: Pattern = {
          id: idGenerator.generate('pattern'),
          name: `${pat.name} (split)`,
          length: newPatternRows,
          channels: newChannels,
        };
        const at = state.currentPatternIndex;
        state.patterns.splice(at + 1, 0, newPattern);
        // The second half follows the first wherever the whole pattern stood.
        const from = state.patternOrder.flatMap((p, i) => (p === at ? [i, i] : [i]));
        state.patternOrder = state.patternOrder.flatMap((p) => (p === at ? [at, at + 1] : [p > at ? p + 1 : p]));
        return from;
      });
    },

    joinPatterns: () => {
      const { patterns, currentPatternIndex } = get();
      if (currentPatternIndex >= patterns.length - 1 || klysRefusesSplitOrJoin()) return;
      const first = currentPatternIndex;
      const second = first + 1;
      const { patternOrder, slotMutes } = get();
      const mutesAt = (pos: number) => [...slotMutes].filter((k) => k.startsWith(`${pos}:`)).map((k) => k.split(':')[1]).sort().join();
      // Only a place where the two play straight after each other, with the same tracks muted, can play the joined pattern.
      const joinedAt = (pos: number) => patternOrder[pos] === first && patternOrder[pos + 1] === second && mutesAt(pos) === mutesAt(pos + 1);
      const from = patternOrder.flatMap((_, pos) => (joinedAt(pos - 1) ? [] : [pos]));
      // Where one of them stands alone the order still needs it: it stays as a pattern of its own after the joined one.
      const kept = [first, second].filter((p) => from.some((pos) => patternOrder[pos] === p && !joinedAt(pos)));
      editPatternList('JOIN_PATTERNS', 'Join patterns', (state) => {
        const cur = state.patterns[first];
        const next = state.patterns[second];
        const minChannels = Math.min(cur.channels.length, next.channels.length);
        for (let ch = 0; ch < minChannels; ch++) {
          cur.channels[ch].rows = [...cur.channels[ch].rows, ...next.channels[ch].rows];
        }
        cur.length = cur.channels[0].rows.length;
        if (kept.includes(first)) {
          cur.id = idGenerator.generate('pattern');
          cur.name = `${cur.name} (joined)`;
        }
        state.patterns.splice(second, 1, ...kept.map((p) => patterns[p]));
        state.patternOrder = from.map((pos) => {
          const p = patternOrder[pos];
          if (joinedAt(pos)) return first;
          return kept.includes(p) ? second + kept.indexOf(p) : p > second ? p - 1 + kept.length : p;
        });
        return from;
      });
    },

    addPattern: (length = DEFAULT_PATTERN_LENGTH) => {
      const patCount = get().patterns.length;
      const limits = getActiveFormatLimits();
      if (limits && patCount >= limits.maxPatterns && !isViolationConfirmed('patternCount')) {
        void checkFormatViolation('patternCount',
          `Adding pattern ${patCount + 1} exceeds ${limits.name} limit of ${limits.maxPatterns} patterns.`,
        ).then((ok) => { if (ok) get().addPattern(length); });
        return;
      }
      set((state) => {
        const numChannels = state.patterns[0]?.channels.length || DEFAULT_NUM_CHANNELS;
        const added = createEmptyPattern(length, numChannels);
        // The columns a channel shows are the song's: without them the added pattern had other channel widths.
        added.channels.forEach((ch, i) => {
          const meta = state.patterns[0]?.channels[i]?.channelMeta;
          if (meta) ch.channelMeta = { ...meta };
        });
        state.patterns.push(added);
        // Add status message
        if (typeof window !== 'undefined') {
          import('@stores/useUIStore').then(({ useUIStore }) => {
            useUIStore.getState().setStatusMessage('PATTERN ADDED');
          });
        }
      });
    },

    deletePattern: (index, undoable = false) => {
      const was = get();
      const klysBefore = useFormatStore.getState().klysNative;
      set((state) => {
        if (state.patterns.length > 1 && index >= 0 && index < state.patterns.length) {
          state.patterns.splice(index, 1);
          const shown = state.currentPatternIndex > index ? state.currentPatternIndex - 1 : state.currentPatternIndex;
          // Its order entries go, with the position cursor and the slot mutes kept on theirs; higher numbers move down.
          for (let pos = state.patternOrder.length - 1; pos >= 0; pos--) {
            if (state.patternOrder[pos] !== index) continue;
            state.patternOrder.splice(pos, 1);
            shiftOrderRefs(state, pos, -1);
          }
          state.patternOrder = state.patternOrder.map((p) => (p > index ? p - 1 : p));
          if (state.patternOrder.length === 0) state.patternOrder = [0];
          state.currentPatternIndex = Math.min(shown, state.patterns.length - 1);
          // Add status message
          if (typeof window !== 'undefined') {
            import('@stores/useUIStore').then(({ useUIStore }) => {
              useUIStore.getState().setStatusMessage('PATTERN DELETED');
            });
          }
        }
      });
      if (!undoable || get().patterns.length === was.patterns.length) return;
      const kept = was.patternOrder.flatMap((p, pos) => (p === index ? [] : [pos]));
      // -1: an entry with no counterpart. shortcut: undo brings a deleted entry back without its slot mutes; record them if users miss them.
      recordPatternListEdit('BULK_BLOCK_EDIT', 'Delete pattern', was, kept.length > 0 ? kept : [-1], was.patternOrder.map((_, pos) => kept.indexOf(pos)));
      attachKlysOrder(klysBefore);
    },

    clonePattern: (index) => {
      if (index < 0 || index >= get().patterns.length) return;
      editPatternList('BULK_BLOCK_EDIT', 'Clone pattern', (state) => insertPatternCopy(state, index));
      if (typeof window !== 'undefined') {
        import('@stores/useUIStore').then(({ useUIStore }) => {
          useUIStore.getState().setStatusMessage('PATTERN CLONED');
        });
      }
    },

    resizePattern: (index, newLength) => {
      const limits = getActiveFormatLimits();
      if (limits && newLength > limits.maxPatternLength && !isViolationConfirmed('patternLength')) {
        void checkFormatViolation('patternLength',
          `Resizing to ${newLength} rows exceeds ${limits.name} limit of ${limits.maxPatternLength} rows.`,
        ).then((ok) => { if (ok) get().resizePattern(index, newLength); });
        return;
      }
      resizeOne(index, newLength);
    },

    resizeAllPatterns: (newLength) => {
      if (newLength <= 0) return;
      const limits = getActiveFormatLimits();
      if (limits && newLength > limits.maxPatternLength && !isViolationConfirmed('patternLength')) {
        void checkFormatViolation('patternLength',
          `Resizing all patterns to ${newLength} rows exceeds ${limits.name} limit of ${limits.maxPatternLength} rows.`,
        ).then((ok) => { if (ok) get().resizeAllPatterns(newLength); });
        return;
      }
      // One undo action per pattern — the history model is single-pattern, so a
      // resize-all is reverted with one Ctrl+Z per pattern, but no rows are ever
      // silently lost and the cursor is clamped.
      const count = get().patterns.length;
      for (let i = 0; i < count; i++) resizeOne(i, newLength);
    },

    duplicatePattern: (index) => {
      if (index < 0 || index >= get().patterns.length) return;
      editPatternList('BULK_BLOCK_EDIT', 'Duplicate pattern', (state) => {
        const from = insertPatternCopy(state, index);
        state.currentPatternIndex = index + 1;
        return from;
      });
    },

    expandPattern: (index) =>
      set((state) => {
        if (index >= 0 && index < state.patterns.length) {
          const pattern = state.patterns[index];
          const oldLength = pattern.length;
          const newLength = Math.min(oldLength * 2, MAX_PATTERN_LENGTH); // Max 256 rows

          if (newLength === oldLength) return;

          pattern.length = newLength;
          pattern.channels.forEach((channel) => {
            const newRows: typeof channel.rows = [];
            // Double each row
            for (let i = 0; i < oldLength; i++) {
              newRows.push(channel.rows[i]);
              newRows.push({ ...EMPTY_CELL });
            }
            channel.rows = newRows;
          });
        }
      }),

    shrinkPattern: (index) =>
      set((state) => {
        if (index >= 0 && index < state.patterns.length) {
          const pattern = state.patterns[index];
          const oldLength = pattern.length;
          const newLength = Math.max(Math.floor(oldLength / 2), MIN_PATTERN_LENGTH); // Min 1 row

          if (newLength === oldLength) return;

          pattern.length = newLength;
          pattern.channels.forEach((channel) => {
            const newRows: typeof channel.rows = [];
            // Take every other row
            for (let i = 0; i < newLength; i++) {
              newRows.push(channel.rows[i * 2]);
            }
            channel.rows = newRows;
          });
        }
      }),

    reorderPatterns: (oldIndex, newIndex) => {
      const count = get().patterns.length;
      if (oldIndex < 0 || oldIndex >= count || newIndex < 0 || newIndex >= count || oldIndex === newIndex) return;
      editPatternList('BULK_BLOCK_EDIT', 'Move pattern', (state) => {
        const [pattern] = state.patterns.splice(oldIndex, 1);
        state.patterns.splice(newIndex, 0, pattern);
        const moved = (p: number): number => {
          if (p === oldIndex) return newIndex;
          if (oldIndex < p && p <= newIndex) return p - 1;
          return newIndex <= p && p < oldIndex ? p + 1 : p;
        };
        state.currentPatternIndex = moved(state.currentPatternIndex);
        state.patternOrder = state.patternOrder.map(moved);
        return state.patternOrder.map((_, pos) => pos);
      });
    },

    updatePatternName: (index, name) =>
      set((state) => {
        if (index >= 0 && index < state.patterns.length && name.trim()) {
          state.patterns[index].name = name.trim();
        }
      }),

    setPatternDubLane: (index, lane) =>
      set((state) => {
        if (index < 0 || index >= state.patterns.length) return;
        // Undefined/null = clear. Otherwise replace (Immer handles immutable update).
        if (lane == null) delete state.patterns[index].dubLane;
        else state.patterns[index].dubLane = lane;
      }),

    // Channel management
    addChannel: () => {
      // Format compat: check channel count
      const currentChannels = get().patterns[0]?.channels.length ?? 0;
      if (channelCountIsFixed()) {
        if (typeof window !== 'undefined') {
          import('@stores/useUIStore').then(({ useUIStore }) => {
            useUIStore.getState().setStatusMessage('FIXED CHANNEL COUNT');
          });
        }
        return;
      }
      const limits = getActiveFormatLimits();
      if (limits && currentChannels >= limits.maxChannels && !isViolationConfirmed('channelCount')) {
        void checkFormatViolation('channelCount',
          `Adding channel ${currentChannels + 1} exceeds ${limits.name} limit of ${limits.maxChannels} channels.`,
        ).then((ok) => { if (ok) get().addChannel(); });
        return;
      }
      set((state) => {
        // The keyboard scheme never caps channels: the song format does (the
        // getActiveFormatLimits check above); only the global MAX_CHANNELS applies here.
        const maxChannels = MAX_CHANNELS;
        // Get available colors (excluding null)
        const availableColors = CHANNEL_COLORS.filter((c) => c !== null) as string[];
        // Pick a random color for the new channel
        const randomColor = availableColors[Math.floor(Math.random() * availableColors.length)];

        const firstPattern = state.patterns[0];
        if (firstPattern && firstPattern.channels.length >= maxChannels) {
          // At limit — show message but don't add
          if (typeof window !== 'undefined') {
            import('@stores/useUIStore').then(({ useUIStore }) => {
              useUIStore.getState().setStatusMessage(`MAX ${maxChannels} CHANNELS`);
            });
          }
          return;
        }

        state.patterns.forEach((pattern) => {
          if (pattern.channels.length < maxChannels) {
            pattern.channels.push(makeEmptyChannel(pattern.channels.length, pattern.length, randomColor, neighbourEffectCols(pattern)));
          }
        });
        // Add status message
        if (typeof window !== 'undefined') {
          import('@stores/useUIStore').then(({ useUIStore }) => {
            useUIStore.getState().setStatusMessage('CHANNEL ADDED');
          });
        }
      });
    },

    addOverlayChannels: (count) => {
      const target = Math.min(count, MAX_CHANNELS);
      set((state) => {
        const availableColors = CHANNEL_COLORS.filter((c) => c !== null) as string[];
        state.patterns.forEach((pattern) => {
          while (pattern.channels.length < target) {
            const color = availableColors[pattern.channels.length % availableColors.length]!;
            pattern.channels.push(makeEmptyChannel(pattern.channels.length, pattern.length, color, neighbourEffectCols(pattern)));
          }
        });
      });
      return get().patterns[0]?.channels.length ?? 0;
    },

    removeChannel: (channelIndex) => {
      if (channelCountIsFixed()) {
        if (typeof window !== 'undefined') {
          import('@stores/useUIStore').then(({ useUIStore }) => {
            useUIStore.getState().setStatusMessage('FIXED CHANNEL COUNT');
          });
        }
        return;
      }
      set((state) => {
        const minChannels = MIN_CHANNELS;
        state.patterns.forEach((pattern) => {
          if (
            pattern.channels.length > minChannels &&
            channelIndex >= 0 &&
            channelIndex < pattern.channels.length
          ) {
            pattern.channels.splice(channelIndex, 1);
          }
        });
        // Adjust cursor if needed (cursor lives in useCursorStore)
        const curCh = useCursorStore.getState().cursor.channelIndex;
        if (curCh >= state.patterns[0]?.channels.length) {
          useCursorStore.getState().moveCursorToChannel(Math.max(0, state.patterns[0].channels.length - 1));
        }
        // Add status message
        if (typeof window !== 'undefined') {
          import('@stores/useUIStore').then(({ useUIStore }) => {
            useUIStore.getState().setStatusMessage('CHANNEL REMOVED');
          });
        }
      });
    },

    toggleChannelMute: (channelIndex) => {
      // Delegate to useMixerStore — single source of truth for mute/solo.
      // MixerStore handles: engine forwarding + syncing back to pattern channels.
      const mixerState = useMixerStore.getState();
      const currentlyMuted = mixerState.channels[channelIndex]?.muted ?? false;
      mixerState.setChannelMute(channelIndex, !currentlyMuted);

      if (typeof window !== 'undefined') {
        import('@stores/useUIStore').then(({ useUIStore }) => {
          useUIStore.getState().setStatusMessage(!currentlyMuted ? 'MUTED' : 'UNMUTED');
        });
      }
    },

    toggleChannelSolo: (channelIndex) => {
      // Delegate to useMixerStore — single source of truth for mute/solo.
      const mixerState = useMixerStore.getState();
      const currentlySoloed = mixerState.channels[channelIndex]?.soloed ?? false;
      mixerState.setChannelSolo(channelIndex, !currentlySoloed);

      if (typeof window !== 'undefined') {
        import('@stores/useUIStore').then(({ useUIStore }) => {
          useUIStore.getState().setStatusMessage(!currentlySoloed ? 'SOLO ON' : 'SOLO OFF');
        });
      }
    },

    setAllChannelsCollapsed: (collapsed) =>
      set((state) => {
        state.patterns.forEach((pattern) => pattern.channels.forEach((ch) => { ch.collapsed = collapsed; }));
      }),

    editSelectionValues: (op, column, nibble = 'both', range) => {
      const selection = range ?? useCursorStore.getState().selection;
      const { currentPatternIndex } = get();
      if (!selection) return;
      const beforePattern = get().patterns[currentPatternIndex];
      set((state) => {
        const pat = state.patterns[state.currentPatternIndex];
        if (op.kind === 'invert') invertValuesHelper(pat, selection, column, nibble);
        else if (op.kind === 'scale') scaleValuesHelper(pat, selection, column, op.percent, nibble);
        else if (op.kind === 'transpose') transposeValuesHelper(pat, selection, column, op.amount, nibble);
        else randomizeValuesHelper(pat, selection, column, op.min, op.max, nibble, Math.random, op.setEffect ?? null);
      });
      refuseUnstorableCells(currentPatternIndex, beforePattern);
      pushEditAction('AMPLIFY', `${op.kind} ${column}`, currentPatternIndex, beforePattern, get().patterns[currentPatternIndex]);
      syncBulkEdit(currentPatternIndex, get().patterns[currentPatternIndex], beforePattern);
    },

    toggleChannelCollapse: (channelIndex) =>
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (channelIndex >= 0 && channelIndex < pattern.channels.length) {
            pattern.channels[channelIndex].collapsed = !pattern.channels[channelIndex].collapsed;
          }
        });
      }),

    setChannelVolume: (channelIndex, volume) =>
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (channelIndex >= 0 && channelIndex < pattern.channels.length) {
            pattern.channels[channelIndex].volume = Math.max(0, Math.min(100, volume));
          }
        });
      }),

    setChannelPan: (channelIndex, pan) =>
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (channelIndex >= 0 && channelIndex < pattern.channels.length) {
            pattern.channels[channelIndex].pan = Math.max(-100, Math.min(100, pan));
          }
        });
      }),

    setChannelColor: (channelIndex, color) =>
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (channelIndex >= 0 && channelIndex < pattern.channels.length) {
            pattern.channels[channelIndex].color = color;
          }
        });
      }),

    setChannelMeta: (channelIndex, meta) =>
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (channelIndex >= 0 && channelIndex < pattern.channels.length) {
            const ch = pattern.channels[channelIndex];
            ch.channelMeta = {
              importedFromMOD: false,
              ...ch.channelMeta,
              ...meta,
            };
          }
        });
      }),

    setChannelRows: (channelIndex, rows) => {
      const patternIndex = get().currentPatternIndex;
      const beforePattern = get().patterns[patternIndex];
      get().setOverlayChannelRows(channelIndex, rows);
      if (beforePattern) refuseUnstorableCells(patternIndex, beforePattern);
      const after = get().patterns[patternIndex];
      if (after) showTd3FlagColumnsFor([after]);
      if (after) showMixColumnsFor([after]);
    },

    setOverlayChannelRows: (channelIndex, rows) =>
      set((state) => {
        const pattern = state.patterns[state.currentPatternIndex];
        if (pattern && channelIndex >= 0 && channelIndex < pattern.channels.length) {
          // Ensure rows array matches pattern length
          const paddedRows = [...rows];
          while (paddedRows.length < pattern.length) {
            paddedRows.push({ ...EMPTY_CELL });
          }
          pattern.channels[channelIndex].rows = paddedRows.slice(0, pattern.length);
        }
      }),

    reorderChannel: (fromIndex, toIndex) => {
      // A move shifts every channel between the two positions, in every pattern. Same rule as
      // swapChannels: check first, and refuse the whole move when any shifted channel would land a
      // wrong-kind note on its new chip channel. Nothing is written on a refusal.
      const patterns = get().patterns;
      if (fromIndex !== toIndex && fromIndex >= 0 && toIndex >= 0) {
        for (const pattern of patterns) {
          if (fromIndex >= pattern.channels.length || toIndex >= pattern.channels.length) continue;
          const order = pattern.channels.map((_, i) => i);
          order.splice(toIndex, 0, order.splice(fromIndex, 1)[0]);
          for (let newIndex = 0; newIndex < order.length; newIndex++) {
            if (order[newIndex] === newIndex) continue;
            for (const cell of pattern.channels[order[newIndex]].rows) {
              const error = noteVoiceKindError(newIndex, cell);
              if (error) {
                notify.warning(`${error} Channel was not moved.`);
                return;
              }
            }
          }
        }
      }
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (
            fromIndex >= 0 &&
            fromIndex < pattern.channels.length &&
            toIndex >= 0 &&
            toIndex < pattern.channels.length &&
            fromIndex !== toIndex
          ) {
            // Remove channel from original position
            const [channel] = pattern.channels.splice(fromIndex, 1);
            // Insert at new position
            pattern.channels.splice(toIndex, 0, channel);
          }
        });
        // Adjust cursor if it was on the moved channel (cursor lives in useCursorStore)
        const curCh = useCursorStore.getState().cursor.channelIndex;
        if (curCh === fromIndex) {
          useCursorStore.getState().moveCursorToChannel(toIndex);
        } else if (fromIndex < curCh && toIndex >= curCh) {
          useCursorStore.getState().moveCursorToChannel(curCh - 1);
        } else if (fromIndex > curCh && toIndex <= curCh) {
          useCursorStore.getState().moveCursorToChannel(curCh + 1);
        }
      });
    },

    updateChannelName: (channelIndex, name) =>
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (channelIndex >= 0 && channelIndex < pattern.channels.length) {
            pattern.channels[channelIndex].name = name;
          }
        });
      }),

    autoNameChannels: () => {
      const patterns = get().patterns;
      const instruments = useInstrumentStore.getState().instruments;
      const lookup = new Map<number, import('@/types/instrument/defaults').InstrumentConfig>();
      for (const inst of instruments) {
        if (inst && typeof inst.id === 'number') lookup.set(inst.id, inst);
      }
      const renames = computeAutoNames(patterns, lookup, get().patternOrder, {
        userRoles: useMixerStore.getState().channels.map(c => c?.dubRole),
      });
      if (renames.length === 0) return 0;
      // Apply renames via set(). Applying names directly across every
      // pattern matches updateChannelName's global-rename semantics.
      set((state) => {
        for (const rn of renames) {
          for (const pattern of state.patterns) {
            if (rn.index >= 0 && rn.index < pattern.channels.length) {
              pattern.channels[rn.index].name = rn.newName;
            }
          }
        }
      });
      return renames.length;
    },

    applySystemPreset: (presetId) => {
      // The song's editor theme follows its hardware; the generic preset clears it (back to the user theme).
      if (SYSTEM_PRESETS.some((p) => p.id === presetId)) useFormatStore.setState({ sourceThemeKey: systemPresetThemeKey(presetId) });
      resetChannelMismatchWarnings();
      set((state) => {
        const preset = SYSTEM_PRESETS.find((p) => p.id === presetId);
        if (!preset) {
          console.warn(`[useTrackerStore] Preset not found: ${presetId}`);
          return;
        }

        // Map DivChanType to CHANNEL_COLORS indices
        // null, Red, Orange, Yellow, Green, Teal, Cyan, Blue, Purple, Pink, Gray
        const getColorForType = (type: DivChanType): string | null => {
          switch (type) {
            case DivChanType.FM: return CHANNEL_COLORS[7]; // Blue
            case DivChanType.PULSE: return CHANNEL_COLORS[1]; // Red
            case DivChanType.WAVE: return CHANNEL_COLORS[3]; // Yellow
            case DivChanType.NOISE: return CHANNEL_COLORS[10]; // Gray
            case DivChanType.PCM: return CHANNEL_COLORS[4]; // Green
            case DivChanType.OP: return CHANNEL_COLORS[6]; // Cyan
            default: return null;
          }
        };

        state.patterns.forEach((pattern) => {
          if (preset.id === 'none') {
            // Reset to generic names
            pattern.channels.forEach((ch, i) => {
              ch.name = `Channel ${i + 1}`;
              ch.shortName = `${i + 1}`;
              ch.color = null;
              if (ch.channelMeta) {
                delete ch.channelMeta.furnaceType;
                delete ch.channelMeta.hardwareName;
              }
            });
            return;
          }

          if (preset.channelDefs.length > 0) {
            preset.channelDefs.forEach((chDef, idx) => {
              const chColor = getColorForType(chDef.type);
              if (idx < pattern.channels.length) {
                // Update existing channel
                pattern.channels[idx].name = chDef.name;
                pattern.channels[idx].shortName = chDef.shortName;
                pattern.channels[idx].color = chColor;
                
                // Technical metadata for 1:1 compatibility
                pattern.channels[idx].channelMeta = {
                  ...pattern.channels[idx].channelMeta,
                  importedFromMOD: pattern.channels[idx].channelMeta?.importedFromMOD ?? false,
                  channelType: chDef.type === DivChanType.PCM ? 'sample' : 'synth',
                  furnaceType: chDef.type,
                  hardwareName: chDef.name,
                  shortName: chDef.shortName,
                  systemId: preset.fileID
                };
              } else if (pattern.channels.length < MAX_CHANNELS) {
                // Add missing hardware channels
                const length = pattern.length;
                pattern.channels.push({
                  id: idGenerator.generate('channel'),
                  name: chDef.name,
                  shortName: chDef.shortName,
                  rows: Array.from({ length }, () => ({ ...EMPTY_CELL })),
                  muted: false,
                  solo: false,
                  collapsed: false,
                  volume: 80,
                  pan: 0,
                  instrumentId: null,
                  color: chColor,
                  channelMeta: {
                    importedFromMOD: false,
                    channelType: chDef.type === DivChanType.PCM ? 'sample' : 'synth',
                    furnaceType: chDef.type,
                    hardwareName: chDef.name,
                    shortName: chDef.shortName,
                    systemId: preset.fileID,
                    effectCols: neighbourEffectCols(pattern),
                  }
                });
              }
            });

            // If pattern has more channels than preset, REMOVE them to match hardware constraints
            if (pattern.channels.length > preset.channelDefs.length) {
              pattern.channels.splice(preset.channelDefs.length);
            }
          }
        });

        // Add status message
        if (typeof window !== 'undefined') {
          import('@stores/useUIStore').then(({ useUIStore }) => {
            useUIStore.getState().setStatusMessage(`SYSTEM: ${preset.name.toUpperCase()}`);
          });
        }
      });
    },

    applyAmigaSongSettings: (presetId) => {
      const preset = SYSTEM_PRESETS.find((p) => p.id === presetId);
      if (!preset?.amigaFormat) return;

      // Paula hard-pan: ch0=Left, ch1=Right, ch2=Right, ch3=Left (repeating for >4ch)
      const paulaPan = [-100, 100, 100, -100];
      set((state) => {
        state.patterns.forEach((pattern) => {
          pattern.channels.forEach((ch, i) => {
            ch.pan = paulaPan[i % 4] ?? 0;
          });
        });
      });

      // Apply BPM via transport store (dynamic import to avoid circular deps)
      const bpm = preset.defaultBpm ?? 125;
      import('@stores/useTransportStore').then(({ useTransportStore }) => {
        useTransportStore.getState().setBPM(bpm);
      });
    },

    setChannelRecordGroup: (channelIndex, group) =>
      set((state) => {
        state.patterns.forEach((pattern) => {
          if (channelIndex >= 0 && channelIndex < pattern.channels.length) {
            pattern.channels[channelIndex].recordGroup = group;
          }
        });
      }),

    getChannelsInRecordGroup: (group) => {
      const state = get();
      const pattern = state.patterns[state.currentPatternIndex];
      if (!pattern) return [];
      return pattern.channels
        .map((ch, i) => (ch.recordGroup === group ? i : -1))
        .filter((i) => i >= 0);
    },

    // Import/Export
    loadPatterns: (patterns, order) => {
      if (patterns.length > 0) {
        // Ensure all channels have required properties (color) and length is valid
        const normalizedPatterns = patterns.map((pattern) => ({
          ...pattern,
          length: Math.max(1, pattern.length),
          channels: pattern.channels.map((channel) => ({
            ...channel,
            color: channel.color ?? null,
          })),
        }));
        // A whole-song replacement is a plain object update, not an immer
        // recipe: a recipe makes immer walk and deep-freeze every cell of the
        // new patterns (343 patterns of Music Assembler: 25-30 ms of the
        // main thread per load, more in the browser) to look for drafts that
        // cannot be there. A later edit drafts these objects like any others.
        // Loading a new song is a full replacement - playback must begin at
        // the song's start, so the cursor row and the song-order position
        // reset with it (a stale currentPositionIndex made Play Song start
        // mid-song).
        // Patterns and order go in as one update: subscribers (the OpenMPT
        // structure sync) must never see the new patterns with the previous
        // song's order, or they write that stale order into the new module.
        set({
          patterns: normalizedPatterns,
          ...(order && order.length > 0 ? { patternOrder: order } : {}),
          currentPatternIndex: 0,
          currentPositionIndex: 0,
          upRoughMeta: null,
        });
        useCursorStore.setState({
          cursor: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
          selection: null,
        });
      }
      // Mixer strips AFTER set() completes to avoid nested setState. A subsong switch and a pattern
      // append land here too, so nothing is cleared; applySong resets the mixer for a new song.
      if (patterns.length > 0) {
        // The play-start seek reads the transport row; clear it so a new song
        // begins at row 0 rather than the previous song's leftover row.
        useTransportStore.getState().setCurrentRow(0);
        useMixerStore.getState().fitStrips(Math.max(...patterns.map((p) => p.channels.length)));
        showTd3FlagColumnsFor(patterns);
        showMixColumnsFor(patterns);
        // Auto-name channels after the import chain settles. Fires on
        // every loadPatterns call but is safely idempotent — the helper
        // skips names that are neither placeholders nor role words, so user renames and
        // format-native names (Furnace hardware labels, etc.) are
        // untouched. setTimeout(0) lets loadInstruments() in the same
        // sync chain complete first so instrument signals are available.
        setTimeout(() => {
          try {
            get().autoNameChannels();
          } catch (err) {
            console.warn('[TrackerStore] autoNameChannels failed:', err);
          }
        }, 0);
      }
    },

    upRoughMeta: null,

    exportUpRoughSong: () => {
      const { patterns, upRoughMeta } = get();
      if (!upRoughMeta) throw new Error('No Up Rough song is loaded: import a .uprough-song.json file first.');
      const { bpm, speed } = useTransportStore.getState();
      const tempo = { bpm, speed, name: useProjectStore.getState().metadata.name };
      const doc = songToSongFile({ meta: upRoughMeta, patterns, instruments: useInstrumentStore.getState().instruments, tempo });
      return `${JSON.stringify(doc, null, 2)}\n`;
    },

    setPatternOrder: (order) =>
      get().multiPatternEdit('Edit song order', (state) => {
        console.warn('[TrackerStore] setPatternOrder called, length:', order.length);
        if (order.length > 0) {
          state.patternOrder = order;
          state.currentPositionIndex = 0;
        }
      }),

    importPattern: (pattern) => {
      const newIndex = get().patterns.length;
      set((state) => {
        // Normalize the pattern to ensure all channels have required properties
        const normalizedPattern = {
          ...pattern,
          length: Math.max(1, pattern.length),
          channels: pattern.channels.map((channel) => ({
            ...channel,
            color: channel.color ?? null,
          })),
        };
        state.patterns.push(normalizedPattern);
      });
      return newIndex;
    },

    // Undo/Redo support
    // Undo, redo and collaboration all restore a pattern through here, so the
    // cells that differ reach the playing engine the way a typed edit's do.
    replacePattern: (index, pattern) => {
      if (index < 0 || index >= get().patterns.length) return;
      const beforePattern = get().patterns[index];
      set((state) => {
        // Deep clone the pattern to avoid reference issues
        state.patterns[index] = structuredClone(pattern);
      });
      syncBulkEdit(index, get().patterns[index], beforePattern);
    },

    undoEdit: () => {
      const action = useHistoryStore.getState().undo();
      if (action) applyHistoryStep(action, 'undo');
      return action;
    },

    redoEdit: () => {
      const action = useHistoryStore.getState().redo();
      if (action) applyHistoryStep(action, 'redo');
      return action;
    },

    multiPatternEdit: (label, edit, instruments, coalesceKey) => {
      const before = get().patterns;
      const orderBefore = get().patternOrder;
      const klysBefore = useFormatStore.getState().klysNative;
      set((state) => {
        edit(state);
      });
      before.forEach((b, i) => {
        if (get().patterns[i] !== b) refuseUnstorableCells(i, b);
      });
      const after = get().patterns;
      if (after.length < before.length) throw new Error('multiPatternEdit: an edit may not remove patterns');
      // Immer keeps untouched patterns by reference, so a changed reference is a changed pattern.
      const changes: PatternChange[] = [];
      after.forEach((pattern, i) => {
        if (i >= before.length) changes.push({ patternIndex: i, before: null, after: pattern });
        else if (before[i] !== pattern) changes.push({ patternIndex: i, before: before[i], after: pattern });
      });
      const orderAfter = get().patternOrder;
      const orderChanged = orderAfter.length !== orderBefore.length || orderAfter.some((p, i) => p !== orderBefore[i]);
      if (changes.length === 0 && !orderChanged && !instruments?.length) return;
      useHistoryStore.getState().pushMultiAction('BULK_BLOCK_EDIT', label, changes,
        orderChanged ? { before: orderBefore, after: orderAfter } : undefined, instruments, coalesceKey);
      if (orderChanged) attachKlysOrder(klysBefore);
      if (instruments?.length) applyInstrumentChanges(instruments, 'redo');
      for (const c of changes) if (c.before) syncBulkEdit(c.patternIndex, c.after, c.before);
    },

    // FT2: Pattern Order List management
    addToOrder: (patternIndex, position) => {
      const orderLen = get().patternOrder.length;
      const limits = getActiveFormatLimits();
      if (limits && orderLen >= limits.maxPositions && !isViolationConfirmed('positionCount')) {
        void checkFormatViolation('positionCount',
          `Adding position ${orderLen + 1} exceeds ${limits.name} limit of ${limits.maxPositions} positions.`,
        ).then((ok) => { if (ok) get().addToOrder(patternIndex, position); });
        return;
      }
      get().multiPatternEdit('Add position', (state) => {
        if (patternIndex >= 0 && patternIndex < state.patterns.length) {
          if (position !== undefined && position >= 0 && position <= state.patternOrder.length) {
            state.patternOrder.splice(position, 0, patternIndex);
            shiftOrderRefs(state, position, 1);
          } else {
            state.patternOrder.push(patternIndex);
          }
        }
      });
    },

    removeFromOrder: (positionIndex) =>
      get().multiPatternEdit('Remove position', (state) => {
        if (positionIndex >= 0 && positionIndex < state.patternOrder.length) {
          // Don't allow removing the last position
          if (state.patternOrder.length > 1) {
            state.patternOrder.splice(positionIndex, 1);
            shiftOrderRefs(state, positionIndex, -1);
          }
        }
      }),

    insertInOrder: (patternIndex, positionIndex) =>
      get().multiPatternEdit('Insert position', (state) => {
        if (patternIndex >= 0 && patternIndex < state.patterns.length) {
          if (positionIndex >= 0 && positionIndex <= state.patternOrder.length) {
            state.patternOrder.splice(positionIndex, 0, patternIndex);
            shiftOrderRefs(state, positionIndex, 1);
          }
        }
      }),

    duplicatePosition: (positionIndex) =>
      get().multiPatternEdit('Duplicate position', (state) => {
        if (positionIndex >= 0 && positionIndex < state.patternOrder.length) {
          const patternIndex = state.patternOrder[positionIndex];
          state.patternOrder.splice(positionIndex + 1, 0, patternIndex);
          shiftOrderRefs(state, positionIndex + 1, 1);
        }
      }),

    deepClonePosition: (positionIndex) =>
      get().multiPatternEdit('Clone position', (state) => {
        if (positionIndex < 0 || positionIndex >= state.patternOrder.length || state.patternOrder.length >= 256) return;
        const src = state.patterns[state.patternOrder[positionIndex]];
        if (!src) return;
        const cloned: Pattern = structuredClone(current(src));
        cloned.id = idGenerator.generate('pattern');
        cloned.name = `${src.name} (Copy)`;
        state.patterns.push(cloned);
        state.patternOrder.splice(positionIndex + 1, 0, state.patterns.length - 1);
        shiftOrderRefs(state, positionIndex + 1, 1);
      }),

    placeCopyAtEnd: (positionIndex) =>
      get().multiPatternEdit('Copy position to the end', (state) => {
        if (positionIndex < 0 || positionIndex >= state.patternOrder.length || state.patternOrder.length >= 256) return;
        state.patternOrder.push(state.patternOrder[positionIndex]);
      }),

    setChannelEffectCols: (channelIndex, cols) => {
      // A named channel (Amiga Hybrid) has four commands per cell at most, and never hides one that a cell holds.
      const named = get().patterns[get().currentPatternIndex]?.channels[channelIndex]?.channelMeta?.effectNotation === 'named';
      const used = named ? get().patterns.reduce((most, p) => (p.channels[channelIndex]?.rows ?? []).reduce((m, cell) => Math.max(m, hybridColumnsOfCell(cell)), most), 1) : 1;
      const n = Math.max(used, Math.min(named ? HYBRID_MAX_COLUMNS : 8, Math.round(cols)));
      get().setChannelMeta(channelIndex, { effectCols: n });
    },

    clearOrder: () =>
      get().multiPatternEdit('Clear song order', (state) => {
        state.patternOrder = [0]; // Reset to just first pattern
        state.currentPositionIndex = 0;
      }),

    reorderPositions: (oldIndex, newIndex) =>
      get().multiPatternEdit('Move position', (state) => {
        if (
          oldIndex >= 0 &&
          oldIndex < state.patternOrder.length &&
          newIndex >= 0 &&
          newIndex < state.patternOrder.length
        ) {
          const [movedPattern] = state.patternOrder.splice(oldIndex, 1);
          state.patternOrder.splice(newIndex, 0, movedPattern);

          // Update current position if it was affected
          if (state.currentPositionIndex === oldIndex) {
            state.currentPositionIndex = newIndex;
          } else if (oldIndex < state.currentPositionIndex && newIndex >= state.currentPositionIndex) {
            state.currentPositionIndex--;
          } else if (oldIndex > state.currentPositionIndex && newIndex <= state.currentPositionIndex) {
            state.currentPositionIndex++;
          }
        }
      }),

    setCurrentPosition: (positionIndex, fromReplayer) =>
      set((state) => {
        if (positionIndex >= 0 && positionIndex < state.patternOrder.length) {
          if (state.currentPositionIndex === positionIndex) return;
          state.currentPositionIndex = positionIndex;
          // Also update current pattern to match this position
          const nextPatternIndex = state.patternOrder[positionIndex];
          state.currentPatternIndex = nextPatternIndex;

          // If this update came from the replayer's natural playback advancement,
          // do NOT call seekTo — the replayer already knows where it is.
          // Only seek for user-initiated position changes (clicking pattern order, etc.)
          // This prevents ~100ms cumulative drift per pattern caused by the seekTo
          // resetting the scheduler timeline while the replayer's 100ms lookahead
          // has already scheduled ahead.
          if (fromReplayer) return;

          // GoatTracker plays in its own engine, not TrackerReplayer
          if (gtUltraOwnsTransport(useFormatStore.getState().editorMode) && gtUltraSeek(positionIndex)) return;

          // If playing, tell the replayer to seek to this position
          const replayer = peekTrackerReplayer(); // nothing can be playing without one
          if (replayer?.isPlaying()) {
            // ONLY seek if the replayer isn't already at this position.
            if (replayer.getCurrentPosition() !== positionIndex) {
              // Play Pattern loops the position the user is on: move the loop first, or the loop
              // guard seeks playback straight back and the position snaps back to the old one.
              if (replayer.isPatternLoopActive()) replayer.setPatternLoop(positionIndex, positionIndex);
              // Maintain current row when jumping positions manually
              const currentRow = useTransportStore.getState().currentRow;
              replayer.seekTo(positionIndex, currentRow);
            }
          }
        }
      }),

    toggleSlotMute: (positionIndex, channelIndex) => {
      const key = `${positionIndex}:${channelIndex}`;
      set((state) => {
        // Immer can't handle Set mutation directly — rebuild
        const next = new Set(state.slotMutes);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        state.slotMutes = next;
      });
    },

    setSlotMutes: (keys, muted) => {
      set((state) => {
        const next = new Set(state.slotMutes);
        for (const k of keys) {
          if (muted) next.add(k);
          else next.delete(k);
        }
        state.slotMutes = next;
      });
    },

    isSlotMuted: (positionIndex, channelIndex) => {
      return get().slotMutes.has(`${positionIndex}:${channelIndex}`);
    },

    clearSlotMutes: () => {
      set((state) => { state.slotMutes = new Set(); });
    },

    // UADE live pattern display — uses immer draft for safe mutation, no undo
    setLiveChannelData: (row, channelData) =>
      set((state) => {
        const patIdx = state.patternOrder[state.currentPositionIndex] ?? state.currentPatternIndex;
        const pattern = state.patterns[patIdx];
        if (!pattern) return;

        for (let ch = 0; ch < Math.min(channelData.length, pattern.channels.length); ch++) {
          const cell = pattern.channels[ch]?.rows[row];
          if (!cell) continue;
          const d = channelData[ch];
          if (d.note > 0) {
            cell.note = d.note;
            cell.instrument = d.instrument;
            cell.volume = d.volume;
          }
        }
      }),

    // Reset to initial state (for new project/tab)
    reset: () => {
      useCursorStore.setState({
        cursor: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
        selection: null,
      });
      useEditorStore.getState().reset();
      useFormatStore.getState().reset();
      set((state) => {
        state.patterns = [createEmptyPattern()];
        state.currentPatternIndex = 0;
        // Copy buffers outlive the song (FT2/OpenMPT): copy, clear, paste into the new song.
        state.macroSlots = Array.from({ length: 8 }, () => createEmptyMacroSlot());
        state.patternOrder = [0];
        state.currentPositionIndex = 0;
      });
      // Empty soundlib is created on-demand by TrackerReplayer.play()
      // when libopenmptFileData is null — not here in reset().
    },
  }))
);

// Register with the cross-store access leaf so useCursorStore (and anyone
// else caught in the old cycle) can reach this store without a static
// import cycle at module-init time.
registerTrackerStore(useTrackerStore);

// Structural edits (patterns added, removed, cloned, reordered or resized, a
// channel added or removed, the order list edited) reach the OpenMPT soundlib
// module here, whichever action made them. Cell edits sync per action above;
// these change the module's shape, which libopenmpt must play from the next
// hot-reload or play on.
function songStructureKey(s: Pick<TrackerStore, 'patterns' | 'patternOrder'>): string {
  const ch = s.patterns[0]?.channels.length ?? 0;
  return `${ch}|${s.patterns.map(p => `${p.id}:${p.length}`).join(',')}|${s.patternOrder.join(',')}`;
}
// Order-list subsong starts follow the order list and the patterns' Bxx / Dxx: recomputed on every
// edit from the one walk (orderSubsongsOf), never kept from the load. The selected subsong stays.
useTrackerStore.subscribe((state, prev) => {
  if (state.patterns === prev.patterns && state.patternOrder === prev.patternOrder) return;
  const fmt = useFormatStore.getState();
  const was = fmt.orderSubsongs;
  const next = orderSubsongsOf(state.patterns, state.patternOrder, was?.current ?? 0, fmt.uadePatternLayout);
  if (was === next || (was && next && was.current === next.current && was.starts.join() === next.starts.join())) return;
  useFormatStore.setState({ orderSubsongs: next });
});

useTrackerStore.subscribe((state, prev) => {
  if (state.patterns === prev.patterns && state.patternOrder === prev.patternOrder) return;
  if (!OpenMPTEditBridge.isActive() || songStructureKey(state) === songStructureKey(prev)) return;
  void OpenMPTEditBridge.syncSongStructure({
    numChannels: state.patterns[0]?.channels.length ?? 4,
    patterns: state.patterns,
    songPositions: state.patternOrder.length ? state.patternOrder : state.patterns.map((_, i) => i),
  });
});

// The Amiga Hybrid player takes the song as a file: another shape sends that file again. The mark makes the next Play
// build it too, which an order list alone would not; a load sets the grid's baseline after this and clears it.
useTrackerStore.subscribe((state, prev) => {
  if (state.patterns === prev.patterns && state.patternOrder === prev.patternOrder) return;
  if (isFormatChecksSuppressed() || !useFormatStore.getState().amigaHybridFileData || songStructureKey(state) === songStructureKey(prev)) return;
  markInstrumentEdited();
  debouncedWasmEngineReexport(true);
});

/** Hand the playing whole-song engine the module the export writes, which it plays on from the same position. */
async function sendOrderToEngine(): Promise<void> {
  try {
    const [{ playingDescriptor }, { applyEditedModuleToEngine }, { liveTrackerSong }] = await Promise.all([
      import('@/engine/replayer/liveCellEdits'),
      import('@/engine/replayer/engineModuleSwap'),
      import('@/lib/song/liveSong'),
    ]);
    const live = liveTrackerSong();
    const desc = playingDescriptor(live);
    // An order set back to the file's own leaves no edited module: the loaded bytes are sent then.
    if (desc) await applyEditedModuleToEngine(live, desc, live[desc.fileDataKey] as ArrayBuffer | undefined);
  } catch (err) {
    console.warn('[TrackerStore] Order edit live swap failed:', err);
  }
}

// Layouts of the whole-song formats whose export writes the edited order list; the others write the loaded one
// (measured per format: thoughts/shared/research/order-edits-whole-song-2026-12-24.md).
const ORDER_EXPORTING_LAYOUTS = new Set(['faceTheMusic', 'gameMusicCreator', 'soundfx', 'quadraComposer', 'jamCracker', 'tcbTracker', 'ims', 'amosMusicBank', 'proTrekkr',
  ...Object.keys(ORDER_TABLES)]);

// The mark makes the next Play build the module with the edited order, which an order edit alone would not; a load clears
// it with the grid's baseline. An engine without swapModule plays the edited order from the next Play.
useTrackerStore.subscribe((state, prev) => {
  if (state.patterns === prev.patterns && state.patternOrder === prev.patternOrder) return;
  const fmt = useFormatStore.getState();
  if (isFormatChecksSuppressed() || !(fmt.sawteethFileData || ORDER_EXPORTING_LAYOUTS.has(orderTableId(fmt.uadePatternLayout?.formatId ?? fmt.uadeVariableLayout?.formatId, fmt)))) return;
  if (songStructureKey(state) === songStructureKey(prev)) return;
  const isFtm = !!moduleHeldIn(fmt, 'faceTheMusicFileData');
  const most = isFtm ? ftmMaxMeasures(state.patterns[0]?.length || 1) : Infinity;
  if (state.patternOrder.length > most && state.patternOrder.length > prev.patternOrder.length) {
    notify.warning(refusalNotice(`Face The Music holds at most ${most} positions of this length`));
    useTrackerStore.setState({ patternOrder: prev.patternOrder });
    return;
  }
  markInstrumentEdited();
  if (useTransportStore.getState().isPlaying) void sendOrderToEngine();
});

// Export mask constants for use in other modules. Re-export from the leaf
// editorMasks module — NOT from useEditorStore — to avoid a circular-import
// TDZ. The store group cycle (useTrackerStore → useEditorStore → useCursorStore
// → useTrackerStore) would freeze this namespace object before useEditorStore
// had evaluated its const declarations, throwing "Cannot access before
// initialization" on the minified mask symbols at app load.
export { MASK_NOTE, MASK_INSTRUMENT, MASK_VOLUME, MASK_EFFECT, MASK_EFFECT2, MASK_ALL } from './editorMasks';
export type { MacroSlot };

/**
 * Dev only: carry this store's data over a hot reload.
 *
 * Without it, editing anything the store imports transitively rebuilds the
 * store at its defaults and the loaded song disappears mid-session. See
 * `lib/dev/keepAcrossHmr.ts`.
 */
keepAcrossHmr(import.meta.hot, useTrackerStore, 'tracker');
