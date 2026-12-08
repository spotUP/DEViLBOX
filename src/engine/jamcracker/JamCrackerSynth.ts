/**
 * JamCrackerSynth.ts - DevilboxSynth wrapper for JamCracker Pro engine
 *
 * Supports both whole-song playback and per-note instrument preview.
 * triggerAttack with a note → per-instrument preview via jc_note_on
 * triggerAttack without note → whole-song playback via jc_render
 *
 * With no JamCracker song loaded, a key plays the instrument's own `jamCracker` config: it is
 * written into a one-instrument .jam (buildJamBytes) that the engine loads, and the replayer's
 * jc_note_on plays it, so the synth sounds and takes edits without a song.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { JamCrackerEngine } from './JamCrackerEngine';
import { useFormatStore } from '@/stores/useFormatStore';
import { buildJamBytes } from '@/lib/export/jamExport';
import { deepMerge } from '@/lib/migration';
import { DEFAULT_JAMCRACKER } from '@/types/instrument/defaults';
import type { useInstrumentStore as InstrumentStore } from '@/stores/useInstrumentStore';

// Loaded lazily: the store module imports the engine, which creates this synth.
let instrumentStore: typeof InstrumentStore | null = null;
void import('@/stores/useInstrumentStore').then((m) => { instrumentStore = m.useInstrumentStore; });

/** The preview module load in flight or done, shared by every synth on the one engine. */
let previewReady: Promise<unknown> | null = null;

export class JamCrackerSynth implements DevilboxSynth {
  readonly name = 'JamCrackerSynth';
  readonly output: GainNode;

  private engine: JamCrackerEngine;
  private audioContext: AudioContext;
  private _disposed = false;
  private _instrumentIndex = 0;  // 0-based instrument for preview

  private static _engineConnectedToSynth = false;
  private _ownsEngineConnection = false;

  constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();

    this.engine = JamCrackerEngine.getInstance();

    if (!JamCrackerSynth._engineConnectedToSynth) {
      this.engine.output.connect(this.output);
      JamCrackerSynth._engineConnectedToSynth = true;
      this._ownsEngineConnection = true;
    }
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    if (this._disposed) return;

    if (note !== undefined) {
      // Per-note instrument preview
      let midiNote: number;
      if (typeof note === 'string') {
        midiNote = noteToMidi(note);
      } else {
        midiNote = note;
      }
      // Convert MIDI note to JamCracker note (1-36): JC note 1 = C-1 = MIDI 24
      const jcNote = Math.max(1, Math.min(36, midiNote - 23));
      // The .jam instrument table has no volume, so the editor's Volume (0-64) scales the key here.
      const instVolume = this.instrument()?.jamCracker?.volume ?? DEFAULT_JAMCRACKER.volume;
      const vol = Math.round((velocity ?? 0.8) * instVolume);
      const preview = this.loadPreview();
      if (preview) {
        preview.then(() => this.engine.noteOn(0, jcNote, vol))
          .catch((err: unknown) => console.warn('[JamCrackerSynth] preview module failed to load:', err));
      }
      // shortcut: with a JamCracker song loaded, a key plays the song's instrument of this index (an instrument added after load is silent until the song is re-exported)
      else this.engine.noteOn(this._instrumentIndex, jcNote, vol, time);
    } else {
      // Whole-song playback
      this.engine.play();
    }
  }

  /** With no song loaded: loads the config's one-instrument module (once per config object) and resolves when it is ready. */
  private loadPreview(): Promise<unknown> | null {
    if (useFormatStore.getState().jamCrackerFileData) return null;
    const inst = this.instrument();
    if (!inst) return null;
    const config = inst.jamCracker ?? DEFAULT_JAMCRACKER;
    if (this.engine.previewConfig === config && previewReady) return previewReady;
    const { bytes } = buildJamBytes({
      instruments: [{ ...inst, jamCracker: deepMerge(DEFAULT_JAMCRACKER, config) }],
      patterns: [],
      songPositions: [],
    });
    previewReady = this.engine.loadTune(bytes.buffer);
    this.engine.previewConfig = config;
    return previewReady;
  }

  private instrument() {
    const inst = instrumentStore?.getState().instruments.find((i) => i.id === this._instrumentIndex + 1);
    return inst?.synthType === 'JamCrackerSynth' ? inst : undefined;
  }

  triggerRelease(_note?: string | number, time?: number): void {
    if (this._disposed) return;
    this.engine.noteOff(time);
  }

  releaseAll(): void {
    this.triggerRelease();
  }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.value = Math.max(0, Math.min(1, value));
        break;
      case 'instrumentIndex':
        this._instrumentIndex = Math.max(0, Math.round(value));
        break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'volume':
        return this.output.gain.value;
    }
    return undefined;
  }

  getEngine(): JamCrackerEngine {
    return this.engine;
  }

  dispose(): void {
    this._disposed = true;
    if (this._ownsEngineConnection) {
      try {
        this.engine.output.disconnect(this.output);
      } catch { /* may already be disconnected */ }
      JamCrackerSynth._engineConnectedToSynth = false;
      this._ownsEngineConnection = false;
    }
  }
}
