/**
 * SymphonieSynth.ts — DevilboxSynth wrapper for Symphonie Pro engine
 *
 * Implements the DevilboxSynth interface for Symphonie Pro song playback.
 * Delegates to SymphonieEngine, which manages the AudioWorklet singleton.
 *
 * Unlike instrument-based synths (TFMX, SoundMon), SymphonieSynth plays
 * a full song — it loads SymphoniePlaybackData and controls play/stop/volume.
 */

import type { DevilboxSynth } from '@/types/synth';
import type { InstrumentConfig } from '@/types/instrument';
import type { SymphonieConfig } from '@/types/instrument/exotic';
import type { SymphoniePlaybackData } from './SymphoniePlaybackData';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { keyOnWholeSongPlayer } from '../wholeSongKeyboard';
import { SymphonieEngine } from './SymphonieEngine';
import { useFormatStore } from '@/stores/useFormatStore';
import { buildSymphoniePreviewSong, loadSymphonieTemplateInstrument } from './symphonieTemplate';

export interface SymphonieLoadConfig {
  symphonie: SymphoniePlaybackData;
}

export class SymphonieSynth implements DevilboxSynth {
  readonly name = 'SymphonieSynth';
  readonly output: GainNode;

  private engine: SymphonieEngine;
  private audioContext: AudioContext;
  private _disposed = false;

  private _ownsEngineConnection = false;
  /** Instrument slot in the song (instrument id - 1): where a loaded song holds this instrument. */
  private index: number;
  private cfg: SymphonieConfig | undefined;
  private keyId = 0;

  constructor(config?: InstrumentConfig) {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this.index = Math.max(0, (config?.id ?? 1) - 1);
    this.cfg = config?.symphonie;

    this.engine = SymphonieEngine.getInstance();
  }

  /** Editor live path (updateNativeSynthConfig): the next key plays the edited fields. */
  updateConfig(config: InstrumentConfig | SymphonieConfig): void {
    this.cfg = 'synthType' in config ? config.symphonie : config;
  }

  async load(config: SymphonieLoadConfig): Promise<void> {
    await this.engine.loadSong(this.audioContext, config.symphonie);

    // Connect engine node to our output after load (node is (re-)created by loadSong)
    const node = this.engine.getNode();
    if (node) {
      if (this._ownsEngineConnection) {
        // Disconnect old node — it may have been replaced
        try { node.disconnect(this.output); } catch { /* ignore */ }
      }
      node.connect(this.output);
      this._ownsEngineConnection = true;
    }
  }

  play(): void {
    if (this._disposed) return;
    this.engine.play();
  }

  stop(): void {
    if (this._disposed) return;
    this.engine.stop();
  }

  /**
   * With a Symphonie song loaded the key must not replace that song in the engine (notice only).
   * Without one, the key loads a one-note song of the template instrument, with this instrument's
   * edited fields over it, into the same WASM replayer and plays it.
   */
  triggerAttack(note?: string | number, _time?: number, _velocity?: number): void {
    if (this._disposed) return;
    if (useFormatStore.getState().symphonieFileData) {
      keyOnWholeSongPlayer('Symphonie');
      return;
    }
    const midi = noteToMidi(note ?? 'C4');
    const key = ++this.keyId;
    void loadSymphonieTemplateInstrument().then(async (inst) => {
      if (this._disposed || key !== this.keyId) return;
      this.engine = SymphonieEngine.getInstance();
      await this.load({ symphonie: buildSymphoniePreviewSong({ ...inst, ...this.cfg }, this.index, midi - 36) });
      if (!this._disposed && key === this.keyId) this.engine.play();
    }).catch((err) => console.error('[SymphonieSynth] template preview failed:', err));
  }

  /** Key-up ends the preview; a loaded song is never stopped by a key. */
  triggerRelease(_note?: string | number, _time?: number): void {
    if (this._disposed || useFormatStore.getState().symphonieFileData) return;
    this.keyId++;
    if (SymphonieEngine.hasInstance()) this.engine.stop();
  }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.value = Math.max(0, Math.min(1, value));
        this.engine.setVolume(Math.max(0, Math.min(1, value)));
        break;
    }
  }

  get(param: string): number | undefined {
    if (param === 'volume') return this.output.gain.value;
    return undefined;
  }

  getEngine(): SymphonieEngine {
    return this.engine;
  }

  dispose(): void {
    this._disposed = true;
    this.engine.stop();

    if (this._ownsEngineConnection) {
      const node = this.engine.getNode();
      if (node) {
        try { node.disconnect(this.output); } catch { /* may already be disconnected */ }
      }
      this._ownsEngineConnection = false;
    }

    this.engine.dispose();
  }
}
