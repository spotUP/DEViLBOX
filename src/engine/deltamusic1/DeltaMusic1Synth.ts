/**
 * DeltaMusic1Synth.ts - the keyboard voice of a Delta Music 1 instrument.
 *
 * A key plays the instrument through the replayer's OWN note handling, envelope, vibrato, arpeggio and
 * sound table (deltamusic1.c: dm1_preview_note), on a second copy of the module held by the engine's
 * worklet, so it sounds as the song plays it and never starts the song.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_DELTAMUSIC1 } from '@/types/instrument/defaults';
import { DeltaMusic1Engine } from './DeltaMusic1Engine';
import { dm1NoteForKey } from './dm1KeyNote';
import { applyPresetToPreview, livePresetParams } from '@/engine/wholeSongKeyboard/presetBankParams';

export class DeltaMusic1Synth implements DevilboxSynth {
  private engine: DeltaMusic1Engine;
  readonly output: GainNode;
  readonly name = 'DeltaMusic1Synth';
  private instrumentIndex = -1;
  /** The instrument store id, for the config copy played when no Delta Music song is loaded. */
  instrumentId = 0;

  // One engine for every instrument's synth: only the first takes its output (as HippelCoSoSynth).
  private static _engineConnectedToSynth = false;
  private _ownsEngineConnection = false;

  constructor(_audioContext?: AudioContext) {
    this.engine = DeltaMusic1Engine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    if (!DeltaMusic1Synth._engineConnectedToSynth) {
      this.engine.output.connect(this.output);
      DeltaMusic1Synth._engineConnectedToSynth = true;
      this._ownsEngineConnection = true;
    }
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  getEngine(): DeltaMusic1Engine { return this.engine; }
  set(_param: string, _value: number): void {}
  /** The grid's instrument number (1-based); the replayer's index is one less. */
  setInstrumentNumber(n: number): void { this.instrumentIndex = n - 1; }


  private presetParams: Record<string, unknown> | null = null;
  /** A preset-bank instrument: its bank keys go onto the keyboard copy before each key. */
  setPresetParams(params: Record<string, unknown> | undefined): void { this.presetParams = params ?? null; }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (note === undefined) return;
    const key = dm1NoteForKey(typeof note === 'string' ? noteToMidi(note) : note);
    playOnKeyboardCopy({
      engine: this.engine, songData: useFormatStore.getState().deltaMusic1FileData,
      instrumentId: this.instrumentId, synthType: 'DeltaMusic1Synth',
      withConfig: (inst) => ({ ...inst, deltaMusic1: { ...DEFAULT_DELTAMUSIC1, ...inst.deltaMusic1 } }),
      exporter: () => import('@/lib/export/DeltaMusic1Exporter').then((m) => m.exportDeltaMusic1),
    }, (fromConfig, inst) => {
      const n = fromConfig ? 0 : this.instrumentIndex;
      if (n < 0) return;
      applyPresetToPreview(this.engine, n, livePresetParams(this.presetParams, inst));
      this.engine.noteOn(n, key, fromConfig ? undefined : time);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    if (!this._ownsEngineConnection) return;
    try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
    DeltaMusic1Synth._engineConnectedToSynth = false;
    this._ownsEngineConnection = false;
  }
}
