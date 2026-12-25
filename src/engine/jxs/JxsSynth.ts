/**
 * JxsSynth.ts - the keyboard voice of a JayTrax instrument.
 *
 * A key plays the instrument through the replayer's OWN strike, instrument update and effects
 * (jxs_engine.cpp: jxs_preview_note), on a second copy of the module held by the engine's worklet,
 * so it sounds as the song plays it and never starts the song.
 */
import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { ensureJxsRecord, loadJxsStandaloneModule } from './jxsModuleEdits';
import { JxsEngine } from './JxsEngine';
import { jxsGridNoteToRaw } from '@lib/import/formats/jxsGrid';

/** The raw replayer note a MIDI key plays: the grid note (MIDI - 11, as every format) through the one offset. */
export function jxsNoteForKey(midi: number): number {
  return Math.max(1, Math.min(127, jxsGridNoteToRaw(Math.max(1, midi - 11))));
}

export class JxsSynth implements DevilboxSynth {
  private engine: JxsEngine;
  readonly output: GainNode;
  readonly name = 'JxsSynth';
  private instrumentNumber: number;
  private disposed = false;
  /** The module this instrument's record was looked up in. */
  private checked: ArrayBuffer | null = null;

  /** `instrumentNumber`: the 1-based JayTrax instrument (the number the grid cells carry). */
  constructor(instrumentNumber: number) {
    this.instrumentNumber = instrumentNumber;
    this.engine = JxsEngine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> {
    await this.engine.ready();
    if (!useFormatStore.getState().jxsFileData) await loadJxsStandaloneModule();
    if (this.disposed) return; // a song load replaced this instrument: its number means nothing in the new module
    await ensureJxsRecord(this.instrumentNumber);
    this.loadModule();
  }
  getEngine(): JxsEngine { return this.engine; }
  set(_param: string, _value: number): void {}

  /** The loaded song's bytes become the engine's keyboard copy (once per song). */
  private loadModule(): void {
    const data = useFormatStore.getState().jxsFileData;
    if (!data) return;
    this.engine.previewLoad(data);
    // A saved song's instruments start through one of them (ensureWASMSynthsReady), so the others ask for their record here.
    if (data !== this.checked) { this.checked = data; void ensureJxsRecord(this.instrumentNumber); }
  }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (this.instrumentNumber <= 0 || note === undefined) return;
    this.loadModule();
    this.engine.noteOn(this.instrumentNumber, jxsNoteForKey(typeof note === 'string' ? noteToMidi(note) : note), time);
  }
  triggerRelease(_note?: string | number, time?: number): void { this.engine.noteOff(time, this.instrumentNumber); }
  releaseAll(): void { this.engine.noteOff(); }
  dispose(): void {
    this.disposed = true;
    releaseEngineOutput(this.engine.output, this.output);
  }
}
