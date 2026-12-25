/**
 * DeltaMusic1Synth.ts - the keyboard voice of a Delta Music 1 instrument.
 *
 * A key plays the instrument through the replayer's OWN note handling, envelope, vibrato, arpeggio and
 * sound table (deltamusic1.c: dm1_preview_note), on a second copy of the module held by the engine's
 * worklet, so it sounds as the song plays it and never starts the song.
 */
import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_DELTAMUSIC1 } from '@/types/instrument/defaults';
import { DeltaMusic1Engine } from './DeltaMusic1Engine';
import { deltaMusic1Params } from './deltaMusic1Params';
import { dm1NoteForKey } from './dm1KeyNote';
import { dm1WaveShift } from '@/lib/import/formats/DeltaMusic1Notes';
import { applyPresetToPreview, livePresetParams } from '@/engine/wholeSongKeyboard/presetBankParams';

export class DeltaMusic1Synth implements DevilboxSynth {
  private engine: DeltaMusic1Engine;
  readonly output: GainNode;
  readonly name = 'DeltaMusic1Synth';
  private instrumentIndex = -1;
  /** The instrument store id, for the config copy played when no Delta Music song is loaded. */
  instrumentId = 0;

  constructor(_audioContext?: AudioContext) {
    this.engine = DeltaMusic1Engine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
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
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    playOnKeyboardCopy({
      engine: this.engine, songData: useFormatStore.getState().deltaMusic1FileData,
      instrumentId: this.instrumentId, synthType: 'DeltaMusic1Synth',
      withConfig: (inst) => ({ ...inst, deltaMusic1: { ...DEFAULT_DELTAMUSIC1, ...inst.deltaMusic1 } }),
      exporter: () => import('@/lib/export/DeltaMusic1Exporter').then((m) => m.exportDeltaMusic1),
    }, (fromConfig, inst) => {
      const n = fromConfig ? 0 : this.instrumentIndex;
      if (n < 0) return;
      // The song's copy holds the file's values: the instrument's edits go onto it.
      if (!fromConfig) applyPresetToPreview(this.engine, n, deltaMusic1Params(inst?.deltaMusic1));
      applyPresetToPreview(this.engine, n, livePresetParams(this.presetParams, inst));
      this.engine.noteOn(n, dm1NoteForKey(midi, dm1WaveShift(inst?.deltaMusic1)), fromConfig ? undefined : time, this.instrumentId);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time, this.instrumentId); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    releaseEngineOutput(this.engine.output, this.output);
  }
}
