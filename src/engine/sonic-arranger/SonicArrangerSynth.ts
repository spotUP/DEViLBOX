/**
 * SonicArrangerSynth.ts — Sonic Arranger synth interface with automation param routing
 * Routes params via SonicArrangerEngine.setInstrumentParam() → WASM _sa_set_instrument_param()
 */

import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_SONIC_ARRANGER } from '@/types/instrument/defaults';
import { SonicArrangerEngine } from './SonicArrangerEngine';
import { saNoteForKey } from './saKeyNote';

export class SonicArrangerSynth {
  private engine: SonicArrangerEngine;
  readonly output: GainNode;
  readonly name = 'SonicArrangerSynth';

  private instrumentNumber = 0;
  /** The instrument store id, for the config copy played when no Sonic Arranger song is loaded. */
  instrumentId = 0;

  constructor(_audioContext?: AudioContext) {
    this.engine = SonicArrangerEngine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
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
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'volume', Math.round(value * 64));
        break;
      case 'vibratoSpeed':
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'vibratoSpeed', Math.round(value * 255));
        break;
      case 'vibratoLevel':
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'vibratoLevel', Math.round(value * 255));
        break;
      case 'vibratoDelay':
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'vibratoDelay', Math.round(value * 255));
        break;
      case 'portamentoSpeed':
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'portamentoSpeed', Math.round(value * 255));
        break;
      case 'fineTuning':
        // -1..1 → -128..128
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'fineTuning', Math.round(value * 128));
        break;
      case 'effect':
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'effect', Math.round(value));
        break;
      case 'effectArg1':
        this.engine.setInstrumentParam(this.instrumentNumber - 1, 'effectArg1', Math.round(value * 255));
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
      engine: this.engine, songData: () => useFormatStore.getState().sonicArrangerFileData,
      songInstrument: this.instrumentNumber - 1,
      instrumentId: this.instrumentId, synthType: 'SonicArrangerSynth',
      withConfig: (inst) => ({ ...inst, sonicArranger: { ...DEFAULT_SONIC_ARRANGER, ...inst.sonicArranger } }),
      exporter: () => import('@/lib/export/SonicArrangerExporter').then((m) => m.exportSonicArranger),
      params: (inst, _all, own) => {
        const params: Record<string, unknown> = { ...inst?.sonicArranger };
        // The own copy numbers its tables anew, and the replayer does not check a table number.
        if (own) for (const table of ['waveformNumber', 'amfNumber', 'adsrNumber', 'effectArg1']) delete params[table];
        return params;
      },
      presetParams: this.presetParams,
    }, (index, _inst, fromConfig) => {
      this.engine.noteOn(index + 1, key, fromConfig ? undefined : time);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    releaseEngineOutput(this.engine.output, this.output);
  }
}
