/**
 * MaxTraxSynth.ts - DevilboxSynth wrapper for MaxTrax engine
 *
 * Whole-song playback only — MaxTrax is a full-song replayer, no per-note preview.
 * The engine auto-starts after loadTune(), so triggerAttack is effectively a no-op.
 */

import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { keyOnWholeSongPlayer } from '../wholeSongKeyboard';
import { MaxTraxEngine } from './MaxTraxEngine';

export class MaxTraxSynth implements DevilboxSynth {
  readonly name = 'MaxTraxSynth';
  readonly output: GainNode;

  private engine: MaxTraxEngine;
  private audioContext: AudioContext;
  private _disposed = false;

  constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();

    this.engine = MaxTraxEngine.getInstance();

    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  /** A key plays nothing: the whole-song player has no single-instrument voice, and must not start the song. */
  triggerAttack(_note?: string | number, _time?: number, _velocity?: number): void {
    if (this._disposed) return;
    keyOnWholeSongPlayer('MaxTrax');
  }

  triggerRelease(_note?: string | number, _time?: number): void {
    // A key-up never stops the song.
  }

  /** Panic / song stop: this one does stop the player. */
  releaseAll(): void {
    if (this._disposed) return;
    this.engine.stop();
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

  getEngine(): MaxTraxEngine {
    return this.engine;
  }

  dispose(): void {
    this._disposed = true;
    releaseEngineOutput(this.engine.output, this.output);
  }
}
