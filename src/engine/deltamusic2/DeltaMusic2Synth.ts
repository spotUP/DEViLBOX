/**
 * DeltaMusic2Synth.ts - the keyboard voice of a Delta Music 2 instrument.
 *
 * A key plays the instrument through the replayer's OWN note handling, envelope, vibrato, arpeggio and
 * sound table (deltamusic2.c: dm2_preview_note), on a second copy of the module held by the engine's
 * worklet, so it sounds as the song plays it and never starts the song.
 */
import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_DELTAMUSIC2 } from '@/types/instrument/defaults';
import { DeltaMusic2Engine } from './DeltaMusic2Engine';
import { dm2NoteForKey } from './dm2KeyNote';
import { dm2WaveShift } from '@/engine/uade/encoders/DeltaMusic2Encoder';
import { applyPresetToPreview, livePresetParams } from '@/engine/wholeSongKeyboard/presetBankParams';
import { deltaMusic2DrawnWave, deltaMusic2Params } from './deltaMusic2Params';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';

export class DeltaMusic2Synth implements DevilboxSynth {
  private engine: DeltaMusic2Engine;
  readonly output: GainNode;
  readonly name = 'DeltaMusic2Synth';
  private instrumentIndex = -1;
  /** The instrument store id, for the config copy played when no Delta Music 2 song is loaded. */
  instrumentId = 0;

  constructor(_audioContext?: AudioContext) {
    this.engine = DeltaMusic2Engine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  getEngine(): DeltaMusic2Engine { return this.engine; }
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
      engine: this.engine, songData: useFormatStore.getState().deltaMusic2FileData,
      instrumentId: this.instrumentId, synthType: 'DeltaMusic2Synth',
      withConfig: (inst) => ({ ...inst, deltaMusic2: { ...DEFAULT_DELTAMUSIC2, ...inst.deltaMusic2 } }),
      exporter: () => import('@/lib/export/DeltaMusic2Exporter').then((m) => m.exportDeltaMusic2),
    }, (fromConfig, inst) => {
      const n = fromConfig ? 0 : this.instrumentIndex;
      if (n < 0) return;
      // The song's copy holds the file's values: the instrument's edits go onto it.
      if (!fromConfig) {
        // The instruments share the waves: one drawn in another instrument sounds here too, as in the song.
        const shared = Object.assign({}, ...(getInstrumentStoreRefOrNull()?.getState().instruments ?? []).map((i) => deltaMusic2DrawnWave(i.deltaMusic2))) as Record<string, number>;
        applyPresetToPreview(this.engine, n, { ...shared, ...deltaMusic2Params(inst?.deltaMusic2) });
      }
      applyPresetToPreview(this.engine, n, livePresetParams(this.presetParams, inst));
      this.engine.noteOn(n, dm2NoteForKey(midi, dm2WaveShift(inst?.deltaMusic2)), fromConfig ? undefined : time, this.instrumentId);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time, this.instrumentId); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    releaseEngineOutput(this.engine.output, this.output);
  }
}
