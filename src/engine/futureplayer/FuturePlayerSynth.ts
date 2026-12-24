/**
 * FuturePlayerSynth.ts - DevilboxSynth wrapper for Future Player engine
 *
 * Supports both whole-song playback and per-note instrument preview.
 * triggerAttack with a note → per-instrument preview via fp_note_on
 * triggerAttack without note → whole-song playback via fp_render
 */

import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { FuturePlayerEngine } from './FuturePlayerEngine';
import { fpKeyIndexForMidi } from '@/lib/import/formats/fpGrid';
import { useFormatStore } from '@/stores/useFormatStore';
import { fpDetailBytes } from '@/lib/futureplayer/detailOffsets';
import type { FuturePlayerConfig } from '@/types/instrument/exotic';
import { FP_TEMPLATE_URL, fpTemplateInstrument, type FpTemplateInstrument } from './fpTemplate';

// Shipped module whose first instrument is the voice of a standalone Future Player instrument
let templateLoad: Promise<{ image: ArrayBuffer; inst: FpTemplateInstrument } | null> | null = null;

function template(): Promise<{ image: ArrayBuffer; inst: FpTemplateInstrument } | null> {
  templateLoad ??= fetch(FP_TEMPLATE_URL)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
    .then((image) => { const inst = fpTemplateInstrument(image); return inst ? { image, inst } : null; })
    .catch((err) => { templateLoad = null; console.error('[FuturePlayerSynth] template load failed:', err); return null; });
  return templateLoad;
}
let standaloneCopy: ArrayBuffer | null = null;

export class FuturePlayerSynth implements DevilboxSynth {
  readonly name = 'FuturePlayerSynth';
  readonly output: GainNode;

  private engine: FuturePlayerEngine;
  private audioContext: AudioContext;
  private _disposed = false;
  private _instrumentPtr = 0;  // raw binary offset for this instrument
  private _standalone: FuturePlayerConfig | null = null;
  /** The attack still on its way to the engine: a release waits for it (null = sent at once). */
  private _attack: Promise<unknown> | null = null;

  constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();

    this.engine = FuturePlayerEngine.getInstance();

    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    if (this._disposed) return;
    this._attack = null;

    if (note !== undefined && this._instrumentPtr === 0 && this._standalone) {
      const midi = typeof note === 'string' ? noteToMidi(note) : note;
      this._attack = this.standaloneKey(midi, Math.round((velocity ?? 0.8) * 127), time);
    } else if (note !== undefined && this._instrumentPtr > 0) {
      // Per-note instrument preview
      let midiNote: number;
      if (typeof note === 'string') {
        midiNote = noteToMidi(note);
      } else {
        midiNote = note;
      }
      // The key stands for the pitch MIDI - 11 (C-0 = 12; MIDI 0..11 = the octave below C-0); the grid shows the
      // pitch the player plays, so the key plays the period table entry of that pitch
      const vol = Math.round((velocity ?? 0.8) * 127);
      this.engine.noteOn(this._instrumentPtr, fpKeyIndexForMidi(midiNote), vol, time);
    } else if (note === undefined) {
      // Whole-song playback: only an explicit play with no note. A typed key
      // on an instrument without a pointer must stay silent, never start the
      // song (owner: "when I play it it plays the song").
      this.engine.play();
    }
  }

  /** Standalone instrument (no song pointer): play the template's instrument with this config's detail bytes. */
  setStandaloneConfig(config: FuturePlayerConfig): void { this._standalone = config; }
  updateConfig(config: FuturePlayerConfig): void { if (this._standalone) this._standalone = config; }

  private async standaloneKey(midi: number, vol: number, time?: number): Promise<void> {
    // A loaded Future Player song owns the engine; without a pointer into it the key stays silent
    if (useFormatStore.getState().futurePlayerFileData) return;
    const t = await template();
    if (!t || !this._standalone || this._disposed) return;
    if (!standaloneCopy || this.engine.loadedImage !== standaloneCopy) {
      standaloneCopy = t.image.slice(0);
      await this.engine.loadTune(standaloneCopy, 0); // the worklet loads without playing
    }
    // The template is shared by every standalone instrument: each key writes its own detail bytes first
    for (const [addr, v] of fpDetailBytes(t.inst.detailPtr, this._standalone)) this.engine.writeByte(addr, v);
    this.engine.noteOn(t.inst.instrPtr, fpKeyIndexForMidi(midi), vol, time);
  }

  triggerRelease(_note?: string | number, time?: number): void {
    if (this._disposed) return;
    releaseAfterAttack(this._attack, () => this.engine.noteOff(time));
  }

  releaseAll(): void {
    this.triggerRelease();
  }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.value = Math.max(0, Math.min(1, value));
        break;
      case 'subsong':
        this.engine.setSubsong(Math.floor(value));
        break;
      case 'instrumentPtr':
        this._instrumentPtr = Math.max(0, Math.round(value));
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

  getEngine(): FuturePlayerEngine {
    return this.engine;
  }

  dispose(): void {
    this._disposed = true;
    releaseEngineOutput(this.engine.output, this.output);
  }
}
