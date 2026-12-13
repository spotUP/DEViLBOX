/**
 * ProTrekkrSynth.ts - the keyboard voice of a ProTrekkr instrument.
 *
 * A key plays the instrument through the replayer's own note start (ptk_shim.cpp: ptk_key_on), in a
 * second instance of the WASM module held by the engine's worklet, so it sounds as the song plays it
 * and never starts the song.
 */
import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { ProTrekkrEngine } from './ProTrekkrEngine';
import { PROTREKKR_PITCH_OFFSET } from '@lib/import/formats/ProTrekkrParser';

/** The replayer's raw note a MIDI key plays: the grid pitch (MIDI - 11, as every format) back through the parser's offset. */
export function protrekkrNoteForKey(midi: number): number {
  return Math.max(0, Math.min(119, midi - 11 + PROTREKKR_PITCH_OFFSET));
}

export class ProTrekkrSynth implements DevilboxSynth {
  private engine: ProTrekkrEngine;
  readonly output: GainNode;
  readonly name = 'ProTrekkrSynth';
  private loadedFor: ArrayBuffer | null = null;
  private instrumentNumber: number;

  /** `instrumentNumber`: the 1-based ProTrekkr instrument (the number the grid cells carry). */
  constructor(instrumentNumber: number) {
    this.instrumentNumber = instrumentNumber;
    this.engine = ProTrekkrEngine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> {
    await this.engine.ready();
    this.loadModule();
  }
  getEngine(): ProTrekkrEngine { return this.engine; }
  set(_param: string, _value: number): void {}

  /** The loaded song's bytes become the engine's keyboard copy (once per song). */
  private loadModule(): void {
    const data = useFormatStore.getState().protrekkrFileData;
    if (!data || data === this.loadedFor) return;
    this.engine.previewLoad(data.slice(0));
    this.loadedFor = data;
    // The voice opens the original file; the store holds the edits made since, the same push as an edit.
    // Loaded on demand to keep this synth out of the store import cycle (songPersistenceImportCycle.test.ts);
    // the synth is built at song load, so the push lands long before the first key.
    void import('@/stores/useInstrumentStore').then(({ useInstrumentStore }) => {
      for (const inst of useInstrumentStore.getState().instruments) {
        if (inst.synthType === 'ProTrekkrSynth' && inst.parameters) this.engine.setInstrumentParams(inst.id - 1, inst.parameters);
      }
    });
  }

  triggerAttack(note?: string | number, time?: number, velocity = 1): void {
    if (this.instrumentNumber <= 0 || note === undefined) return;
    this.loadModule();
    this.engine.noteOn(this.instrumentNumber, protrekkrNoteForKey(typeof note === 'string' ? noteToMidi(note) : note), velocity, time);
  }
  triggerRelease(_note?: string | number, time?: number): void { this.engine.noteOff(time); }
  releaseAll(): void { this.engine.noteOff(); }
  dispose(): void {
    releaseEngineOutput(this.engine.output, this.output);
  }
}
