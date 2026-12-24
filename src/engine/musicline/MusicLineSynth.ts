/**
 * MusicLineSynth.ts - DevilboxSynth wrapper for MusicLine Editor engine
 *
 * Two modes of operation:
 * 1. Song playback: if inst.metadata.mlSongData is a Uint8Array, triggerAttack
 *    loads and plays the full .ml song. triggerRelease stops playback.
 * 2. Instrument preview: triggerAttack sends a note-on to the WASM preview engine
 *    using inst.metadata.mlInstIdx as the instrument index. triggerRelease sends
 *    note-off for that instrument.
 *
 * Mode is determined at triggerAttack time based on the instrument metadata
 * passed via loadInstrument().
 */

import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import type { InstrumentConfig } from '@/types/instrument';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { MusicLineEngine } from './MusicLineEngine';
import { releaseAfterAttack } from '@/engine/wasm/afterVoiceSetup';

export class MusicLineSynth implements DevilboxSynth {
  readonly name = 'MusicLineSynth';
  readonly output: GainNode;

  private engine: MusicLineEngine;
  private audioContext: AudioContext;
  private _disposed = false;
  /** The last attack, still waiting for its song or preview load: its release goes after it. */
  private _attack: Promise<void> | null = null;

  /** Last instrument passed to loadInstrument() */
  private _instrument: InstrumentConfig | null = null;

  /**
   * Track whether the singleton engine output is already connected to a
   * MusicLineSynth output. Only the FIRST instance bridges the engine audio
   * into the Tone.js graph — additional instances share the same routing
   * and avoid duplicate connections that would multiply the volume.
   */

  constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();

    this.engine = MusicLineEngine.getInstance();

    // Only the first live MusicLineSynth bridges engine → synth output.
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  /**
   * Attach an instrument config so triggerAttack knows which mode to use.
   * Call this before triggering notes.
   */
  loadInstrument(inst: InstrumentConfig): void {
    this._instrument = inst;
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    if (this._disposed) return;

    const inst = this._instrument;
    const mlSongData = inst?.metadata?.mlSongData;

    if (mlSongData instanceof Uint8Array) {
      // Song playback mode: load and play the full .ml file
      this._attack = this.engine
        .loadSong(mlSongData)
        .then(() => this.engine.play())
        .catch((err) => console.error('[MusicLineSynth] loadSong failed:', err));
    } else {
      // Instrument preview mode: trigger a single note on the WASM preview engine
      const instIdx: number = inst?.metadata?.mlInstIdx ?? 0;

      let midiNote: number;
      if (typeof note === 'string') {
        midiNote = noteToMidi(note);
      } else if (typeof note === 'number') {
        midiNote = note;
      } else {
        midiNote = 60; // default middle C
      }

      const vel = Math.round((velocity ?? 1) * 127);
      this._attack = this.engine.ensurePreview().then(() => this.engine.previewNoteOn(instIdx, midiNote, vel, time));
    }
  }

  triggerRelease(_note?: string | number, time?: number): void {
    if (this._disposed) return;

    const inst = this._instrument;
    const mlSongData = inst?.metadata?.mlSongData;

    if (mlSongData instanceof Uint8Array) {
      // Song playback mode
      releaseAfterAttack(this._attack, () => this.engine.stop());
    } else {
      // Instrument preview mode
      const instIdx: number = inst?.metadata?.mlInstIdx ?? 0;
      releaseAfterAttack(this._attack, () => this.engine.previewNoteOff(instIdx, time));
    }
  }

  /**
   * Release all voices / stop all playback (panic button).
   */
  releaseAll(): void {
    if (this._disposed) return;
    releaseAfterAttack(this._attack, () => {
      this.engine.stop();
      this.engine.previewStop();
    });
  }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.value = Math.max(0, Math.min(1, value));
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

  getEngine(): MusicLineEngine {
    return this.engine;
  }

  dispose(): void {
    this._disposed = true;

    // Stop everything on the engine
    this.engine.stop();
    this.engine.previewStop();

    // Only disconnect THIS synth's output from the engine — never call
    // engine.output.disconnect() which would sever the singleton's
    // connection to all other destinations.
    releaseEngineOutput(this.engine.output, this.output);
  }
}
