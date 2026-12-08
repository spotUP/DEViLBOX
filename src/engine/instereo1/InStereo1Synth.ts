/**
 * InStereo1Synth.ts - the keyboard voice of a InStereo! 1.0 instrument.
 *
 * A key plays the instrument through the replayer's OWN note handling, ADSR, EGC, vibrato, portamento and
 * arpeggio (instereo1.c: is1_preview_note), on a second copy of the module held by the engine's
 * worklet, so it sounds as the song plays it and never starts the song.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_INSTEREO1 } from '@/types/instrument/defaults';
import { InStereo1Engine } from './InStereo1Engine';
import { saNoteForKey } from '@/engine/sonic-arranger/saKeyNote';

export class InStereo1Synth implements DevilboxSynth {
  private engine: InStereo1Engine;
  readonly output: GainNode;
  readonly name = 'InStereo1Synth';
  private instrumentNumber = 0;
  /** The instrument store id, for the config copy played when no InStereo! 1 song is loaded. */
  instrumentId = 0;

  // One engine for every instrument's synth: only the first takes its output (as HippelCoSoSynth).
  private static _engineConnectedToSynth = false;
  private _ownsEngineConnection = false;

  constructor(_audioContext?: AudioContext) {
    this.engine = InStereo1Engine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    if (!InStereo1Synth._engineConnectedToSynth) {
      this.engine.output.connect(this.output);
      InStereo1Synth._engineConnectedToSynth = true;
      this._ownsEngineConnection = true;
    }
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  getEngine(): InStereo1Engine { return this.engine; }
  set(_param: string, _value: number): void {}
  /** The grid's instrument number: the replayer's own (1-based). */
  setInstrumentNumber(n: number): void { this.instrumentNumber = n; }


  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (note === undefined) return;
    const key = saNoteForKey(typeof note === 'string' ? noteToMidi(note) : note);
    playOnKeyboardCopy({
      engine: this.engine, songData: useFormatStore.getState().inStereo1FileData,
      instrumentId: this.instrumentId, synthType: 'InStereo1Synth',
      withConfig: (inst) => ({ ...inst, inStereo1: { ...DEFAULT_INSTEREO1, ...inst.inStereo1 } }),
      exporter: () => import('@/lib/export/InStereo1Exporter').then((m) => m.exportInStereo1),
    }, (fromConfig) => {
      const n = fromConfig ? 1 : this.instrumentNumber;
      if (n <= 0) return;
      this.engine.noteOn(n, key, fromConfig ? undefined : time);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    if (!this._ownsEngineConnection) return;
    try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
    InStereo1Synth._engineConnectedToSynth = false;
    this._ownsEngineConnection = false;
  }
}
