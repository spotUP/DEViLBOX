/**
 * DeltaMusic2Synth.ts - the keyboard voice of a Delta Music 2 instrument.
 *
 * A key plays the instrument through the replayer's OWN note handling, envelope, vibrato, arpeggio and
 * sound table (deltamusic2.c: dm2_preview_note), on a second copy of the module held by the engine's
 * worklet, so it sounds as the song plays it and never starts the song.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { DeltaMusic2Engine } from './DeltaMusic2Engine';
import { dm2NoteForKey } from './dm2KeyNote';
import { applyPresetToPreview } from '@/engine/wholeSongKeyboard/presetBankParams';

export class DeltaMusic2Synth implements DevilboxSynth {
  private engine: DeltaMusic2Engine;
  readonly output: GainNode;
  readonly name = 'DeltaMusic2Synth';
  private instrumentIndex = -1;
  private loadedFor: ArrayBuffer | null = null;

  // One engine for every instrument's synth: only the first takes its output (as HippelCoSoSynth).
  private static _engineConnectedToSynth = false;
  private _ownsEngineConnection = false;

  constructor(_audioContext?: AudioContext) {
    this.engine = DeltaMusic2Engine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    if (!DeltaMusic2Synth._engineConnectedToSynth) {
      this.engine.output.connect(this.output);
      DeltaMusic2Synth._engineConnectedToSynth = true;
      this._ownsEngineConnection = true;
    }
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  getEngine(): DeltaMusic2Engine { return this.engine; }
  set(_param: string, _value: number): void {}
  /** The grid's instrument number (1-based); the replayer's index is one less. */
  setInstrumentNumber(n: number): void { this.instrumentIndex = n - 1; }

  /** The loaded song's bytes become the engine's keyboard copy (once per song). */
  private loadModule(): void {
    const data = useFormatStore.getState().deltaMusic2FileData;
    if (!data || data === this.loadedFor) return;
    this.engine.previewLoad(data.slice(0));
    this.loadedFor = data;
  }

  private presetParams: Record<string, unknown> | null = null;
  /** A preset-bank instrument: its bank keys go onto the keyboard copy before each key. */
  setPresetParams(params: Record<string, unknown> | undefined): void { this.presetParams = params ?? null; }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (this.instrumentIndex < 0 || note === undefined) return;
    this.loadModule();
    applyPresetToPreview(this.engine, this.instrumentIndex, this.presetParams);
    this.engine.noteOn(this.instrumentIndex, dm2NoteForKey(typeof note === 'string' ? noteToMidi(note) : note), time);
  }
  triggerRelease(_note?: string | number, time?: number): void { this.engine.noteOff(time); }
  releaseAll(): void { this.engine.noteOff(); }
  dispose(): void {
    if (!this._ownsEngineConnection) return;
    try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
    DeltaMusic2Synth._engineConnectedToSynth = false;
    this._ownsEngineConnection = false;
  }
}
