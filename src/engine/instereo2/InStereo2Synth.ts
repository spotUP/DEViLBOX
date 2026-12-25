/**
 * InStereo2Synth.ts - the keyboard voice of a InStereo! 2.0 instrument.
 *
 * A key plays the instrument through the replayer's OWN note handling, ADSR, EG, LFO, vibrato, portamento and
 * arpeggio (instereo2.c: is2_preview_note), on a second copy of the module held by the engine's
 * worklet, so it sounds as the song plays it and never starts the song.
 */
import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_INSTEREO2 } from '@/types/instrument/defaults';
import { InStereo2Engine } from './InStereo2Engine';
import { saNoteForKey } from '@/engine/sonic-arranger/saKeyNote';
import { applyPresetToPreview, livePresetParams } from '@/engine/wholeSongKeyboard/presetBankParams';
import { inStereo2Params } from './inStereo2Params';

export class InStereo2Synth implements DevilboxSynth {
  private engine: InStereo2Engine;
  readonly output: GainNode;
  readonly name = 'InStereo2Synth';
  private instrumentNumber = 0;
  /** The instrument store id, for the config copy played when no InStereo! 2 song is loaded. */
  instrumentId = 0;

  constructor(_audioContext?: AudioContext) {
    this.engine = InStereo2Engine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  getEngine(): InStereo2Engine { return this.engine; }
  set(_param: string, _value: number): void {}
  /** The replayer's own number for this synth instrument (1-63), from its config. */
  setInstrumentNumber(n: number): void { this.instrumentNumber = n; }


  private presetParams: Record<string, unknown> | null = null;
  /** A preset-bank instrument: its bank keys go onto the keyboard copy before each key. */
  setPresetParams(params: Record<string, unknown> | undefined): void { this.presetParams = params ?? null; }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (note === undefined) return;
    const key = saNoteForKey(typeof note === 'string' ? noteToMidi(note) : note);
    playOnKeyboardCopy({
      engine: this.engine, songData: useFormatStore.getState().inStereo2FileData,
      instrumentId: this.instrumentId, synthType: 'InStereo2Synth',
      withConfig: (inst) => ({ ...inst, inStereo2: { ...DEFAULT_INSTEREO2, ...inst.inStereo2 } }),
      exporter: () => import('@/lib/export/InStereo2Exporter').then((m) => m.exportInStereo2),
    }, (fromConfig, inst) => {
      const n = fromConfig ? 1 : this.instrumentNumber;
      if (n <= 0) return;
      // The song's copy holds the file's values: the instrument's edits go onto it.
      if (!fromConfig) applyPresetToPreview(this.engine, n - 1, inStereo2Params(inst?.inStereo2));
      applyPresetToPreview(this.engine, n - 1, livePresetParams(this.presetParams, inst));
      this.engine.noteOn(n, key, fromConfig ? undefined : time, this.instrumentId);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time, this.instrumentId); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    releaseEngineOutput(this.engine.output, this.output);
  }
}
