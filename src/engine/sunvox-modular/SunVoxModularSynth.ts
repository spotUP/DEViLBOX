/**
 * SunVoxModularSynth — DevilboxSynth bridging ModularPatchConfig to SunVox WASM.
 *
 * For song mode (.sunvox files): multiple instances share a single WASM handle.
 * Each instance targets a different generator module for note events.
 */

import type { DevilboxSynth } from '@/types/synth';
import type { ModularPatchConfig } from '@/types/modular';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { SunVoxEngine } from '@/engine/sunvox/SunVoxEngine';
import type { SunVoxModuleGraphEntry } from '@/engine/sunvox/SunVoxEngine';
import { SV_ID_TO_TYPE_STRING } from './SunVoxModuleDescriptors';
import { SUNVOX_MODULE_TYPE_MAP } from './SunVoxModuleTypes';
import { registerSunVoxMuteBridge, unregisterSunVoxMuteBridge, useMixerStore } from '@/stores/useMixerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { DEFAULT_SUNVOX } from '@/types/instrument/defaults';
import { markSelfSavedSunVoxPatch } from './selfSavedPatches';
import { setSunVoxSongGraph } from './songNoteRoutes';
import { sunVoxNoteForKey } from '@/lib/song/sunvoxTimeline';
import { afterVoiceSetup } from '../wasm/afterVoiceSetup';

/** Shared song-mode handle: all SunVoxModularSynth instances for the same song reuse this */
let _sharedSongHandle = -1;
let _sharedSongRefCount = 0;
let _sharedSongInitPromise: Promise<void> | null = null;
/** Epoch counter — incremented on each resetSharedSunVoxHandle. Old instances with stale
 *  epochs won't touch the new shared handle during async disposal. */
let _sharedEpoch = 0;
/** Set while the shared song's mute bridge is registered. */
let _unwatchSwaps: (() => void) | null = null;

/** The song generators whose instrument is no longer a SunVox one: hybrid playback sounds their notes instead. */
function swappedSongModules(): number[] {
  return useInstrumentStore.getState().instruments.flatMap((i) =>
    i.sunvox?.isSong && i.sunvox.noteTargetModuleId !== undefined && !i.synthType.startsWith('SunVox')
      ? [i.sunvox.noteTargetModuleId] : []);
}

/**
 * Wait for any in-flight shared song load to finish before starting new work.
 * The worklet processes messages sequentially — if a loadSong is still running,
 * new createHandle calls queue behind it and can timeout during extraction.
 */
export async function awaitPendingSharedSongLoad(): Promise<void> {
  if (_sharedSongInitPromise) {
    try { await _sharedSongInitPromise; } catch { /* ignore errors */ }
  }
}

/** Force-reset shared state (call before loading a new song to prevent WASM crashes) */
export function resetSharedSunVoxHandle(): void {
  _unwatchSwaps?.();
  _unwatchSwaps = null;
  unregisterSunVoxMuteBridge();
  _sharedEpoch++; // Invalidate all existing instances
  setSunVoxSongGraph([]);
  if (_sharedSongHandle >= 0) {
    try {
      SunVoxEngine.getInstance().destroyHandle(_sharedSongHandle);
    } catch { /* already destroyed */ }
  }
  _sharedSongHandle = -1;
  _sharedSongRefCount = 0;
  _sharedSongInitPromise = null;
}

/** Read the song's module graph again, for the notes a MultiSynth passes on to a swapped generator. */
async function refreshSongNoteRoutes(): Promise<void> {
  const epoch = _sharedEpoch;
  try {
    const graph = await SunVoxEngine.getInstance().getModuleGraph(_sharedSongHandle);
    if (epoch === _sharedEpoch) setSunVoxSongGraph(graph);
  } catch (err) {
    console.error('[SunVoxModularSynth] Module graph read failed, notes through a MultiSynth reach no swapped synth:', err);
  }
}

/**
 * Donate a pre-loaded handle to be used as the shared song handle.
 * Avoids the double create/destroy/create cycle which corrupts WASM state.
 * The handle must already have a song loaded via engine.loadSong().
 */
/** Get the shared song handle slot number (-1 if none) */
export function getSharedSunVoxHandle(): number {
  return _sharedSongHandle;
}

export function donatePreloadedHandle(handle: number): void {
  _sharedSongHandle = handle;
  _sharedSongRefCount = 1; // prevent _loadSongShared cleanup from destroying it
  _sharedSongInitPromise = Promise.resolve(); // already loaded
  registerSongMuteBridge();
}

function registerSongMuteBridge(): void {
  // Register mute bridge so the mixer store can mute SunVox modules. The two
  // getters below used to reach their stores through CommonJS calls, which
  // throw in the browser bundle — so the bridge reported no instruments and no
  // pattern, every time.
  void refreshSongNoteRoutes();
  const engine = SunVoxEngine.getInstance();
  registerSunVoxMuteBridge({
    engine,
    getHandle: () => _sharedSongHandle,
    getInstruments: () => {
      try {
        // Module ids of an instrument with its own handle mean nothing in the song handle.
        return useInstrumentStore.getState().instruments.filter(i => i.synthType === 'SunVoxModular' && i.sunvox?.isSong);
      } catch { return []; }
    },
    getSwappedModules: swappedSongModules,
    getPattern: () => {
      try {
        const s = useTrackerStore.getState();
        return s.patterns[s.currentPatternIndex] ?? null;
      } catch { return null; }
    },
  });
  // A swap (or a swap back) while the song plays is heard at once.
  _unwatchSwaps?.();
  let known = swappedSongModules().join();
  _unwatchSwaps = useInstrumentStore.subscribe((state, before) => {
    if (state.instruments === before.instruments) return;
    const now = swappedSongModules().join();
    if (now === known) return;
    known = now;
    useMixerStore.getState().reapplyAllMutes();
  });
}

/**
 * A SunVox instrument that owns its handle and stores its graph as
 * `config.sunvox.patchData` (sv_save_to_memory bytes, isSong true).
 * - patchData + isSong: the saved graph is loaded back into the handle.
 * - patchData, not isSong: a .sunsynth file, loaded and wired to Output.
 * - no patchData: the recipe (default Generator -> Output) is built.
 * After init and after every graph edit the handle is saved back to the store.
 */
export interface SunVoxInstrumentBinding {
  instrumentId: number;
  patchData: ArrayBuffer | null;
  isSong: boolean;
  /** No saved bytes and no migrated recipe: start from this bundled .sunsynth (a new instrument). */
  defaultPatchUrl?: string;
}

/** Debounce for writing graph edits back into config.sunvox.patchData. */
export const SUNVOX_PATCH_SAVE_DEBOUNCE_MS = 300;

export class SunVoxModularSynth implements DevilboxSynth {
  readonly name = 'SunVoxModularSynth';
  readonly output: GainNode;

  private engine: SunVoxEngine;
  private audioContext: AudioContext;
  private _disposed = false;
  private _handle = -1;
  private _initPromise: Promise<void>;
  /** The handle and note target exist before the graph is built: keys wait for all of it, in order. */
  private _settingUp = true;
  private _epoch = 0; // epoch at creation — stale instances won't touch shared handle
  private _usesSharedHandle = false;

  private uiToSv = new Map<string, number>();
  private svToUi = new Map<number, string>();
  private _noteTargetSvId = -1;
  private _songData: ArrayBuffer | null = null;
  private _instrumentId: number | null = null;
  private _saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    patchConfig: ModularPatchConfig,
    songData?: ArrayBuffer | null,
    noteTargetModuleId?: number,
    binding?: SunVoxInstrumentBinding,
  ) {
    this.audioContext = getDevilboxAudioContext();
    this.engine = SunVoxEngine.getInstance();
    this.output = this.engine.output;
    this._songData = songData ?? null;

    if (noteTargetModuleId !== undefined && noteTargetModuleId >= 0) {
      this._noteTargetSvId = noteTargetModuleId;
    }

    if (binding) {
      this._instrumentId = binding.instrumentId;
      this._initPromise = this._initInstrument(patchConfig, binding);
    } else if (this._songData) {
      this._initPromise = this._loadSongShared(this._songData, patchConfig);
    } else {
      this._initPromise = this._buildGraph(patchConfig);
    }
    const ready = (): void => { this._settingUp = false; };
    void this._initPromise.then(ready, ready);
  }

  /** Song mode: share a single WASM handle across all instances */
  private async _loadSongShared(data: ArrayBuffer, config: ModularPatchConfig): Promise<void> {
    await this.engine.ready();

    // If a previous shared handle exists from a different song, destroy it first
    if (_sharedSongHandle >= 0 && _sharedSongRefCount <= 0) {
      this.engine.destroyHandle(_sharedSongHandle);
      _sharedSongHandle = -1;
      _sharedSongInitPromise = null;
    }

    // First instance creates the shared handle; others wait for it.
    // If donatePreloadedHandle() was called, the handle is already set and
    // _sharedSongInitPromise is resolved — skip creation entirely.
    if (_sharedSongHandle < 0 && !_sharedSongInitPromise) {
      _sharedSongInitPromise = (async () => {
        _sharedSongHandle = await this.engine.createHandle(this.audioContext.sampleRate);
        await this.engine.loadSong(_sharedSongHandle, data);
      })();
    }
    await _sharedSongInitPromise;
    // A project restored from disk loads its song here, without donatePreloadedHandle.
    if (!_unwatchSwaps) registerSongMuteBridge();

    this._handle = _sharedSongHandle;
    this._usesSharedHandle = true;
    this._epoch = _sharedEpoch;
    _sharedSongRefCount++;

    // Build ID mappings from config modules
    for (const mod of config.modules) {
      const match = mod.id.match(/^sv_m(\d+)$/);
      if (match) {
        const svId = parseInt(match[1], 10);
        this.uiToSv.set(mod.id, svId);
        this.svToUi.set(svId, mod.id);
      }
    }

    // If no explicit target was set, find the first generator in this config
    if (this._noteTargetSvId < 0) {
      for (const mod of config.modules) {
        const match = mod.id.match(/^sv_m(\d+)$/);
        if (match) {
          const svId = parseInt(match[1], 10);
          if (svId > 0) {
            this._noteTargetSvId = svId;
            break;
          }
        }
      }
    }
  }

  /** Take an engine slot. False when the synth was disposed meanwhile: the slot is given back. */
  private async _openHandle(): Promise<boolean> {
    await this.engine.ready();
    if (this._disposed) return false;
    const handle = await this.engine.createHandle(this.audioContext.sampleRate);
    if (this._disposed) {
      this.engine.destroyHandle(handle);
      return false;
    }
    this._handle = handle;
    return true;
  }

  private async _initInstrument(recipe: ModularPatchConfig, binding: SunVoxInstrumentBinding): Promise<void> {
    if (!binding.patchData && binding.defaultPatchUrl) {
      try {
        const res = await fetch(binding.defaultPatchUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        binding = { ...binding, patchData: await res.arrayBuffer(), isSong: false };
      } catch (err) {
        // Offline or missing file: the Generator -> Output recipe still gives a playable instrument.
        console.error('[SunVoxModularSynth] Default patch fetch failed:', binding.defaultPatchUrl, err);
      }
    }
    if (binding.patchData && binding.isSong) {
      if (!await this._openHandle()) return;
      await this.engine.loadSong(this._handle, binding.patchData);
      await this._mapGraphIds();
      return;
    }
    if (binding.patchData) {
      if (!await this._openHandle()) return;
      const modId = await this.engine.loadSynth(this._handle, binding.patchData);
      if (modId > 0 && !this._disposed) {
        await this.engine.connectModules(this._handle, modId, 0);
        // The loaded .sunsynth module is the instrument, whatever its type.
        this._noteTargetSvId = modId;
      }
    } else {
      await this._buildGraph(recipe);
    }
    // First save turns the recipe / .sunsynth into the one stored format.
    await this._mapGraphIds();
    await this._persistPatch();
  }

  /** Key the graph by SunVox ids (sv_m{id}), the ids sunvoxGraphToConfig gives the editor. */
  private async _mapGraphIds(): Promise<void> {
    if (this._disposed) return;
    const graph = await this.engine.getModuleGraph(this._handle);
    this.uiToSv.clear();
    this.svToUi.clear();
    for (const entry of graph) {
      this.uiToSv.set(`sv_m${entry.id}`, entry.id);
      this.svToUi.set(entry.id, `sv_m${entry.id}`);
    }
    if (this._noteTargetSvId < 0 || !graph.some(e => e.id === this._noteTargetSvId)) {
      this._noteTargetSvId = graph.find(e => e.id > 0 && this._isGenerator(e.typeName))?.id ?? -1;
    }
  }

  /** Save the handle and write the bytes to config.sunvox.patchData. */
  private async _persistPatch(): Promise<void> {
    if (this._instrumentId === null || this._disposed || this._handle < 0) return;
    const bytes = await this.engine.saveSong(this._handle);
    if (this._disposed) return;
    markSelfSavedSunVoxPatch(bytes);
    const store = useInstrumentStore.getState();
    const inst = store.instruments.find(i => i.id === this._instrumentId);
    if (!inst) return;
    store.updateInstrument(this._instrumentId, {
      sunvox: {
        ...(inst.sunvox ?? DEFAULT_SUNVOX),
        patchData: bytes,
        isSong: true,
        noteTargetModuleId: this._noteTargetSvId,
      },
      sunvoxModular: undefined,
    });
  }

  private _scheduleSave(): void {
    if (this._instrumentId === null && !this._usesSharedHandle) return;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      if (this._usesSharedHandle) { void refreshSongNoteRoutes(); return; }
      void this._persistPatch().catch(err => console.error('[SunVoxModularSynth] Patch save failed:', err));
    }, SUNVOX_PATCH_SAVE_DEBOUNCE_MS);
  }

  private async _buildGraph(config: ModularPatchConfig): Promise<void> {
    if (!await this._openHandle()) return;

    for (const mod of config.modules) {
      if (this._disposed) return;
      const typeString = SV_ID_TO_TYPE_STRING.get(mod.descriptorId);
      if (!typeString) continue;

      if (typeString === 'Output') {
        this.uiToSv.set(mod.id, 0);
        this.svToUi.set(0, mod.id);
        continue;
      }

      const svModId = await this.engine.newModule(this._handle, typeString);
      if (svModId < 0) continue;

      this.uiToSv.set(mod.id, svModId);
      this.svToUi.set(svModId, mod.id);

      if (this._noteTargetSvId < 0 && this._isGenerator(typeString)) {
        this._noteTargetSvId = svModId;
      }
    }

    for (const conn of config.connections) {
      if (this._disposed) return;
      const srcSvId = this.uiToSv.get(conn.source.moduleId);
      const dstSvId = this.uiToSv.get(conn.target.moduleId);
      if (srcSvId !== undefined && dstSvId !== undefined) {
        await this.engine.connectModules(this._handle, srcSvId, dstSvId);
      }
    }
  }

  private _isGenerator(typeString: string): boolean {
    return SUNVOX_MODULE_TYPE_MAP.get(typeString)?.isGenerator ?? false;
  }

  async ensureInitialized(): Promise<void> {
    await this._initPromise;
  }

  // ── Incremental updates ─────────────────────────────────────────────────

  async addModule(uiId: string, descriptorId: string): Promise<number> {
    await this._initPromise;
    const typeString = SV_ID_TO_TYPE_STRING.get(descriptorId);
    if (!typeString) throw new Error(`Unknown SunVox descriptor: ${descriptorId}`);

    if (typeString === 'Output') {
      this.uiToSv.set(uiId, 0);
      this.svToUi.set(0, uiId);
      return 0;
    }

    const svModId = await this.engine.newModule(this._handle, typeString);
    this.uiToSv.set(uiId, svModId);
    this.svToUi.set(svModId, uiId);

    if (this._noteTargetSvId < 0 && this._isGenerator(typeString)) {
      this._noteTargetSvId = svModId;
    }
    this._scheduleSave();
    return svModId;
  }

  async removeModule(uiId: string): Promise<void> {
    await this._initPromise;
    const svModId = this.uiToSv.get(uiId);
    if (svModId === undefined || svModId === 0) return;
    await this.engine.removeModule(this._handle, svModId);
    this.uiToSv.delete(uiId);
    this.svToUi.delete(svModId);
    if (this._noteTargetSvId === svModId) this._noteTargetSvId = -1;
    this._scheduleSave();
  }

  async addConnection(sourceUiId: string, targetUiId: string): Promise<void> {
    await this._initPromise;
    const srcSvId = this.uiToSv.get(sourceUiId);
    const dstSvId = this.uiToSv.get(targetUiId);
    if (srcSvId === undefined || dstSvId === undefined) return;
    await this.engine.connectModules(this._handle, srcSvId, dstSvId);
    this._scheduleSave();
  }

  async removeConnection(sourceUiId: string, targetUiId: string): Promise<void> {
    await this._initPromise;
    const srcSvId = this.uiToSv.get(sourceUiId);
    const dstSvId = this.uiToSv.get(targetUiId);
    if (srcSvId === undefined || dstSvId === undefined) return;
    await this.engine.disconnectModules(this._handle, srcSvId, dstSvId);
    this._scheduleSave();
  }

  async updatePatch(oldConfig: ModularPatchConfig, newConfig: ModularPatchConfig): Promise<void> {
    await this._initPromise;
    if (this._handle < 0) return;

    const oldModuleIds = new Set(oldConfig.modules.map(m => m.id));
    const newModuleIds = new Set(newConfig.modules.map(m => m.id));

    for (const mod of oldConfig.modules) {
      if (!newModuleIds.has(mod.id)) await this.removeModule(mod.id);
    }
    for (const mod of newConfig.modules) {
      if (!oldModuleIds.has(mod.id) && !this.uiToSv.has(mod.id)) {
        await this.addModule(mod.id, mod.descriptorId);
      }
    }

    const connKey = (c: { source: { moduleId: string }; target: { moduleId: string } }) =>
      `${c.source.moduleId}→${c.target.moduleId}`;
    const oldConnSet = new Set(oldConfig.connections.map(connKey));
    const newConnSet = new Set(newConfig.connections.map(connKey));

    for (const conn of oldConfig.connections) {
      if (!newConnSet.has(connKey(conn))) await this.removeConnection(conn.source.moduleId, conn.target.moduleId);
    }
    for (const conn of newConfig.connections) {
      if (!oldConnSet.has(connKey(conn))) await this.addConnection(conn.source.moduleId, conn.target.moduleId);
    }
  }

  // ── Query ───────────────────────────────────────────────────────────────

  async getModuleGraph(): Promise<SunVoxModuleGraphEntry[]> {
    await this._initPromise;
    if (this._handle < 0) return [];
    return this.engine.getModuleGraph(this._handle);
  }

  getSvModuleId(uiId: string): number | undefined {
    return this.uiToSv.get(uiId);
  }

  /** Get oscilloscope waveform data for a module (float32, -1..1). */
  async getModuleScope(svModuleId: number, channel = 0): Promise<Float32Array> {
    await this._initPromise;
    if (this._disposed || this._handle < 0) return new Float32Array(0);
    return this.engine.getModuleScope(this._handle, svModuleId, channel);
  }

  /** Load a .sunsynth module into this SunVox instance. Returns the new SunVox module ID. */
  async loadSunsynthModule(buffer: ArrayBuffer): Promise<number> {
    await this._initPromise;
    if (this._disposed || this._handle < 0) throw new Error('[SunVoxModularSynth] No slot');
    const moduleId = await this.engine.loadSynth(this._handle, buffer);
    if (moduleId > 0 && this._instrumentId !== null) {
      this.uiToSv.set(`sv_m${moduleId}`, moduleId);
      this.svToUi.set(moduleId, `sv_m${moduleId}`);
      await this.engine.connectModules(this._handle, moduleId, 0);
      if (this._noteTargetSvId < 0) this._noteTargetSvId = moduleId;
      this._scheduleSave();
    }
    return moduleId;
  }

  // ── Save/Load ───────────────────────────────────────────────────────────

  async save(): Promise<ArrayBuffer> {
    await this._initPromise;
    if (this._handle < 0) throw new Error('[SunVoxModularSynth] No slot');
    return this.engine.saveSong(this._handle);
  }

  // ── Sequencer control (used by NativeEngineRouting for song-mode playback) ──

  /** Play the song from `line`, which also makes the engine report its line; without it, from where it stopped. */
  async startSequencer(line?: number): Promise<void> {
    await this._initPromise;
    if (this._disposed || this._handle < 0) {
      console.warn('[SunVoxModularSynth] startSequencer: disposed or no handle', this._disposed, this._handle);
      return;
    }
    console.log('[SunVoxModularSynth] startSequencer: playing handle', this._handle, 'line:', line);
    this.engine.play(this._handle, false, line);
  }

  stopSequencer(): void {
    if (this._handle >= 0) this.engine.stop(this._handle);
  }

  // ── DevilboxSynth interface ─────────────────────────────────────────────

  /** Run a key once the graph is built. True when it waits. */
  private _keyWaits(key: () => void): boolean {
    if (this._settingUp) afterVoiceSetup(this._initPromise, () => true, key);
    return this._settingUp;
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    if (this._keyWaits(() => this.triggerAttack(note, time, velocity))) return;
    if (this._disposed || this._handle < 0 || this._noteTargetSvId < 0) return;

    let midiNote: number;
    if (typeof note === 'string') midiNote = noteToMidi(note);
    else if (typeof note === 'number') midiNote = note;
    else midiNote = 60;

    const vel = Math.max(1, Math.min(128, Math.round((velocity ?? 1) * 127) + 1));
    this.engine.noteOn(this._handle, this._noteTargetSvId, sunVoxNoteForKey(midiNote), vel, time);
  }

  triggerRelease(_note?: string | number, time?: number): void {
    if (this._keyWaits(() => this.triggerRelease(_note, time))) return;
    if (this._disposed || this._handle < 0 || this._noteTargetSvId < 0) return;
    this.engine.noteOff(this._handle, this._noteTargetSvId, time);
  }

  releaseNote(note: string | number, time?: number): void {
    if (this._keyWaits(() => this.releaseNote(note, time))) return;
    if (this._disposed || this._handle < 0 || this._noteTargetSvId < 0) return;
    this.engine.noteOff(this._handle, this._noteTargetSvId, time, sunVoxNoteForKey(typeof note === 'string' ? noteToMidi(note) : note));
  }

  /** Stop: a note-off, after the rows sent ahead for this module are dropped (they would key after it). */
  releaseAll(time?: number): void {
    if (!this._settingUp && !this._disposed && this._handle >= 0 && this._noteTargetSvId >= 0) {
      this.engine.sendMessage({ type: 'cancelNotes', handle: this._handle, moduleId: this._noteTargetSvId });
    }
    this.triggerRelease(undefined, time);
  }

  set(param: string, value: number): void {
    if (this._disposed || this._handle < 0) return;
    const dotIdx = param.indexOf('.');
    if (dotIdx < 0) return;
    const uiModId = param.slice(0, dotIdx);
    const ctlId = parseInt(param.slice(dotIdx + 1), 10);
    if (isNaN(ctlId)) return;
    const svModId = this.uiToSv.get(uiModId);
    if (svModId === undefined) return;
    this.engine.setModuleControl(this._handle, svModId, ctlId, value);
    this._scheduleSave();
  }

  get(_param: string): number | undefined {
    return undefined;
  }

  /** Sync a tracker cell edit to the SunVox WASM pattern data.
   *  Pass -1 for any field to leave it unchanged. */
  setPatternEvent(pat: number, track: number, line: number,
    nn: number, vv: number, mm: number, ccee: number, xxyy: number): void {
    if (this._disposed || this._handle < 0) return;
    this.engine.setPatternEvent(this._handle, pat, track, line, nn, vv, mm, ccee, xxyy);
  }

  /** Get the WASM handle (for direct engine calls) */
  getHandle(): number { return this._handle; }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = null;

    if (this._usesSharedHandle) {
      // Only touch the shared handle if this instance belongs to the CURRENT epoch.
      // Old instances from a previous song (stale epoch) must not destroy the new handle.
      if (this._epoch === _sharedEpoch) {
        _sharedSongRefCount--;
        if (_sharedSongRefCount <= 0 && _sharedSongHandle >= 0) {
          this.engine.destroyHandle(_sharedSongHandle);
          _sharedSongHandle = -1;
          _sharedSongRefCount = 0;
          _sharedSongInitPromise = null;
        }
      }
      // Stale epoch instances: do nothing — handle already managed by reset
    } else if (this._handle >= 0) {
      this.engine.destroyHandle(this._handle);
    }
    this._handle = -1;
    this.uiToSv.clear();
    this.svToUi.clear();
  }
}
