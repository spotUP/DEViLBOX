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

/** The 303 tone a MIDI key plays: grid pitch (MIDI - 11) is TD3 C-2 (XM 25) at tone -12 (protrekkr303Projection.ts). */
export function ptk303ToneForKey(midi: number): number {
  return Math.max(-12, Math.min(24, midi - 48));
}

export class ProTrekkrSynth implements DevilboxSynth {
  private engine: ProTrekkrEngine;
  readonly output: GainNode;
  readonly name = 'ProTrekkrSynth';
  private loadedFor: ArrayBuffer | null = null;
  private instrumentNumber: number;
  private unit303: 0 | 1 | undefined;

  /** `instrumentNumber`: the 1-based ProTrekkr instrument (the number the grid cells carry).
   *  `unit303`: the slot is a 303 unit (protrekkr303Projection.ts), so a key plays that unit. */
  constructor(instrumentNumber: number, unit303?: 0 | 1) {
    this.instrumentNumber = instrumentNumber;
    this.unit303 = unit303;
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
    // Song fields edited since (303 knobs), keyed "name:index".
    for (const [key, value] of Object.entries(useFormatStore.getState().protrekkrFieldEdits ?? {})) {
      const at = key.lastIndexOf(':');
      this.engine.setField(key.slice(0, at), Number(key.slice(at + 1)), value);
    }
  }

  triggerAttack(note?: string | number, time?: number, velocity = 1): void {
    if (this.instrumentNumber <= 0 || note === undefined) return;
    this.loadModule();
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    if (this.unit303 !== undefined) this.engine.noteOn(this.instrumentNumber, ptk303ToneForKey(midi), velocity, time, this.unit303);
    else this.engine.noteOn(this.instrumentNumber, protrekkrNoteForKey(midi), velocity, time);
  }
  triggerRelease(_note?: string | number, time?: number): void { this.engine.noteOff(time); }
  releaseAll(): void { this.engine.noteOff(); }
  dispose(): void {
    releaseEngineOutput(this.engine.output, this.output);
  }
}
