/**
 * SunVoxSynth.ts — DevilboxSynth wrapper for SunVox WASM engine
 *
 * Supports two modes of use:
 * 1. Synth mode: load a .sunsynth patch, trigger notes per-instrument.
 * 2. Song mode: load a full .sunvox song, play/stop via triggerAttack/Release.
 *
 * All SunVoxSynth instances share the same physical audio output: engine.output.
 * The SunVoxEngine singleton mixes all active handles into its single GainNode,
 * so there is no per-instance output to manage. This avoids the routing break
 * that occurred when ToneEngine's routeNativeEngineOutput saw a different GainNode
 * for each instance and disconnected the previous synth from synthBus.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { SunVoxEngine } from './SunVoxEngine';
import type { SunVoxControl } from './SunVoxEngine';
import { sunVoxNoteForKey } from '@/lib/song/sunvoxTimeline';
import { afterVoiceSetup } from '../wasm/afterVoiceSetup';

export class SunVoxSynth implements DevilboxSynth {
  readonly name = 'SunVoxSynth';
  readonly output: GainNode;

  private engine: SunVoxEngine;
  private audioContext: AudioContext;
  private _disposed = false;
  private _handle = -1;
  private _moduleId = -1;
  private _loadPromise: Promise<void> | null = null;
  /** setModule under way: the handle exists before the module, and a key then is not song mode's play. */
  private _loadingModule = false;

  // Cached control values from the last setControl call, keyed by ctlId string.
  private _controlValues: Map<string, number> = new Map();

  constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.engine = SunVoxEngine.getInstance();
    // All instances share the engine's single output GainNode. The worklet mixes
    // all active handles into it, so routing through a per-instance node is wrong.
    this.output = this.engine.output;
  }

  // ── Module / song loading ─────────────────────────────────────────────────

  /**
   * Load a .sunsynth patch (ArrayBuffer) into this synth.
   * Creates an engine handle on first call.
   */
  async setModule(data: ArrayBuffer): Promise<void> {
    this._loadingModule = true;
    const p = (async () => {
      await this.engine.ready();
      if (this._handle < 0) {
        this._handle = await this.engine.createHandle(this.audioContext.sampleRate);
      }
      this._moduleId = await this.engine.loadSynth(this._handle, data);
      this._loadingModule = false;
    })();
    this._loadPromise = p;
    await p;
  }

  /**
   * Load a full .sunvox song (ArrayBuffer) for pattern playback.
   * Creates an engine handle on first call.
   */
  async setSong(data: ArrayBuffer): Promise<void> {
    const p = (async () => {
      await this.engine.ready();
      if (this._handle < 0) {
        this._handle = await this.engine.createHandle(this.audioContext.sampleRate);
      }
      await this.engine.loadSong(this._handle, data);
    })();
    this._loadPromise = p;
    await p;
  }

  /**
   * Called by ToneEngine.ensureWASMSynthsReady — waits for the patch/song to finish
   * loading before TrackerReplayer attempts to trigger playback.
   */
  async ensureInitialized(): Promise<void> {
    if (this._loadPromise) await this._loadPromise;
  }

  // ── Parameter access ──────────────────────────────────────────────────────

  /** Get the parameter descriptions for the currently loaded module. */
  async getControls(): Promise<SunVoxControl[]> {
    if (this._handle < 0 || this._moduleId < 0) return [];
    return this.engine.getControls(this._handle, this._moduleId);
  }

  /** Save the current module as a .sunsynth ArrayBuffer. */
  async saveSynth(): Promise<ArrayBuffer> {
    if (this._handle < 0 || this._moduleId < 0) {
      throw new Error('[SunVoxSynth] No module loaded');
    }
    return this.engine.saveSynth(this._handle, this._moduleId);
  }

  /** Save the current song as a .sunvox ArrayBuffer. */
  async saveSong(): Promise<ArrayBuffer> {
    if (this._handle < 0) {
      throw new Error('[SunVoxSynth] No song loaded');
    }
    return this.engine.saveSong(this._handle);
  }

  // ── DevilboxSynth interface ───────────────────────────────────────────────

  private _noVoiceYet(): boolean {
    return this._handle < 0 || (this._moduleId < 0 && this._loadingModule);
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    if (this._disposed) return;
    if (this._noVoiceYet()) {
      afterVoiceSetup(this._loadPromise, () => !this._noVoiceYet(), () => this.triggerAttack(note, time, velocity));
      return;
    }

    // Song mode (no module loaded)
    if (this._moduleId < 0) {
      this.engine.play(this._handle);
      return;
    }

    // Synth mode — send a note-on to the module
    let midiNote: number;
    if (typeof note === 'string') {
      midiNote = noteToMidi(note);
    } else if (typeof note === 'number') {
      midiNote = note;
    } else {
      midiNote = 60; // default C4
    }

    // SunVox velocity range: 1-128 (0 = previous value)
    const vel = Math.max(1, Math.min(128, Math.round((velocity ?? 1) * 127) + 1));

    this.engine.sendMessage({
      type: 'noteOn',
      handle: this._handle,
      moduleId: this._moduleId,
      note: sunVoxNoteForKey(midiNote),
      vel,
      time,
    });
  }

  triggerRelease(_note?: string | number, time?: number): void {
    if (this._disposed) return;
    if (this._noVoiceYet()) {
      afterVoiceSetup(this._loadPromise, () => !this._noVoiceYet(), () => this.triggerRelease(_note, time));
      return;
    }

    if (this._moduleId < 0) {
      // Song mode
      this.engine.stop(this._handle);
      return;
    }

    this.engine.sendMessage({
      type: 'noteOff',
      handle: this._handle,
      moduleId: this._moduleId,
      time,
    });
  }

  releaseNote(note: string | number, time?: number): void {
    if (this._disposed) return;
    if (this._noVoiceYet()) {
      afterVoiceSetup(this._loadPromise, () => !this._noVoiceYet(), () => this.releaseNote(note, time));
    } else if (this._moduleId < 0) {
      this.triggerRelease(note, time);
    } else {
      const key = sunVoxNoteForKey(typeof note === 'string' ? noteToMidi(note) : note);
      this.engine.sendMessage({ type: 'noteOff', handle: this._handle, moduleId: this._moduleId, note: key, time });
    }
  }

  releaseAll(): void {
    // Rows already sent ahead for this module must not key after the panic
    if (!this._disposed && this._handle >= 0 && this._moduleId >= 0) {
      this.engine.sendMessage({ type: 'cancelNotes', handle: this._handle, moduleId: this._moduleId });
    }
    this.triggerRelease();
  }

  /**
   * Set a module control parameter.
   * @param param - The control ID as a string (e.g. "0", "1", "2")
   * @param value - The raw control value
   */
  set(param: string, value: number): void {
    if (this._disposed) return;
    if (this._handle < 0 || this._moduleId < 0) return;

    const ctlId = parseInt(param, 10);
    if (isNaN(ctlId)) return;

    this._controlValues.set(param, value);
    this.engine.sendMessage({
      type: 'setControl',
      handle: this._handle,
      moduleId: this._moduleId,
      ctlId,
      value,
    });
  }

  /**
   * Get the last-set value for a control parameter.
   * Returns undefined if the parameter has never been set.
   */
  get(param: string): number | undefined {
    return this._controlValues.get(param);
  }

  /** Expose the underlying engine for advanced use. */
  getEngine(): SunVoxEngine {
    return this.engine;
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;

    if (this._handle >= 0) {
      this.engine.destroyHandle(this._handle);
      this._handle = -1;
      this._moduleId = -1;
    }
  }
}
