/**
 * SonicArrangerSynth.ts — Sonic Arranger synth interface with automation param routing
 * Routes params via SonicArrangerEngine.setInstrumentParam() → WASM _sa_set_instrument_param()
 */

import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_SONIC_ARRANGER } from '@/types/instrument/defaults';
import { SonicArrangerEngine } from './SonicArrangerEngine';
import { saNoteForKey } from './saKeyNote';
import { applyPresetToPreview, livePresetParams } from '@/engine/wholeSongKeyboard/presetBankParams';

export class SonicArrangerSynth {
  private engine: SonicArrangerEngine;
  readonly output: GainNode;
  readonly name = 'SonicArrangerSynth';

  private instrumentNumber = 0;
  /** The instrument store id, for the config copy played when no Sonic Arranger song is loaded. */
  instrumentId = 0;

  // One engine for every instrument's synth: only the first takes its output (as HippelCoSoSynth).
  private static _engineConnectedToSynth = false;
  private _ownsEngineConnection = false;

  constructor(_audioContext?: AudioContext) {
    this.engine = SonicArrangerEngine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    if (!SonicArrangerSynth._engineConnectedToSynth) {
      this.engine.output.connect(this.output);
      SonicArrangerSynth._engineConnectedToSynth = true;
      this._ownsEngineConnection = true;
    }
  }

  /** The 1-based instrument number this synth plays (the grid's instrument). */
  setInstrumentNumber(n: number): void { this.instrumentNumber = n; }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }


  async ready(): Promise<void> {
    return this.engine.ready();
  }

  getEngine(): SonicArrangerEngine {
    return this.engine;
  }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.value = Math.max(0, Math.min(1, value));
        this.engine.setInstrumentParam(0, 'volume', Math.round(value * 64));
        break;
      case 'vibratoSpeed':
        this.engine.setInstrumentParam(0, 'vibratoSpeed', Math.round(value * 255));
        break;
      case 'vibratoLevel':
        this.engine.setInstrumentParam(0, 'vibratoLevel', Math.round(value * 255));
        break;
      case 'vibratoDelay':
        this.engine.setInstrumentParam(0, 'vibratoDelay', Math.round(value * 255));
        break;
      case 'portamentoSpeed':
        this.engine.setInstrumentParam(0, 'portamentoSpeed', Math.round(value * 255));
        break;
      case 'fineTuning':
        // -1..1 → -128..128
        this.engine.setInstrumentParam(0, 'fineTuning', Math.round(value * 128));
        break;
      case 'effect':
        this.engine.setInstrumentParam(0, 'effect', Math.round(value));
        break;
      case 'effectArg1':
        this.engine.setInstrumentParam(0, 'effectArg1', Math.round(value * 255));
        break;
    }
  }

  async setInstrument(_instrumentData: unknown): Promise<void> {
    await this.engine.ready();
  }

  /**
   * A key plays the instrument through the replayer's OWN note-on, ADSR, AMF, vibrato and synth
   * effects (sonic_arranger.c: sa_preview_note), on a second copy of the module held by the
   * engine's worklet, so it sounds as the song plays it and never starts the song.
   */
  private presetParams: Record<string, unknown> | null = null;
  /** A preset-bank instrument: its bank keys go onto the keyboard copy before each key. */
  setPresetParams(params: Record<string, unknown> | undefined): void { this.presetParams = params ?? null; }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (note === undefined) return;
    const key = saNoteForKey(typeof note === 'string' ? noteToMidi(note) : note);
    playOnKeyboardCopy({
      engine: this.engine, songData: useFormatStore.getState().sonicArrangerFileData,
      instrumentId: this.instrumentId, synthType: 'SonicArrangerSynth',
      withConfig: (inst) => ({ ...inst, sonicArranger: { ...DEFAULT_SONIC_ARRANGER, ...inst.sonicArranger } }),
      exporter: () => import('@/lib/export/SonicArrangerExporter').then((m) => m.exportSonicArranger),
    }, (fromConfig, inst) => {
      const n = fromConfig ? 1 : this.instrumentNumber;
      if (n <= 0) return;
      applyPresetToPreview(this.engine, n - 1, livePresetParams(this.presetParams, inst));
      this.engine.noteOn(n, key, fromConfig ? undefined : time);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    if (!this._ownsEngineConnection) return;
    try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
    SonicArrangerSynth._engineConnectedToSynth = false;
    this._ownsEngineConnection = false;
  }
}
