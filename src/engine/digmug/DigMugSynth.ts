/**
 * DigMugSynth.ts - the keyboard voice of a Digital Mugician instrument.
 *
 * A key plays the instrument through the replayer's OWN note-on, volume and pitch envelopes,
 * arpeggio and instrument effects (digmug.c: dm_preview_note), on a second copy of the module held
 * by the engine's worklet, so it sounds as the song plays it and never starts the song.
 */
import { applyPresetToPreview } from '@/engine/wholeSongKeyboard/presetBankParams';
import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import type { DigMugConfig } from '@/types/instrument';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { DigMugEngine } from './DigMugEngine';
import { dmNoteForKey } from './dmKeyNote';
import { digMugOwnArpeggio, digMugOwnCopyParams, digMugParams } from './digMugParams';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_DIGMUG } from '@/types/instrument/defaults';

export class DigMugSynth implements DevilboxSynth {
  private engine: DigMugEngine;
  readonly output: GainNode;
  readonly name = 'DigMugSynth';
  private sampleIndex = 0;
  /** The instrument store id, for the config copy played when no Digital Mugician song is loaded. */
  instrumentId = 0;

  constructor(_audioContext?: AudioContext) {
    this.engine = DigMugEngine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  getEngine(): DigMugEngine { return this.engine; }
  set(_param: string, _value: number): void {}

  async setInstrument(config: DigMugConfig): Promise<void> {
    this.sampleIndex = config.sampleIndex ?? 0;
    await this.engine.ready();
  }

  /** A drawn wave went to the keyboard copy: from then on its bytes go with every key, so undoing the drawing is heard too. */
  private waveSent = false;
  private presetParams: Record<string, unknown> | null = null;
  /** A preset-bank instrument: its bank keys go onto the keyboard copy before each key. */
  setPresetParams(params: Record<string, unknown> | undefined): void { this.presetParams = params ?? null; }
  /** The grid's instrument number (1-based), as the replayer's preview takes it. */
  setInstrumentNumber(n: number): void { this.sampleIndex = n; }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (note === undefined) return;
    const key = dmNoteForKey(typeof note === 'string' ? noteToMidi(note) : note);
    playOnKeyboardCopy({
      engine: this.engine, songData: () => useFormatStore.getState().digMugFileData,
      songInstrument: this.sampleIndex - 1,
      instrumentId: this.instrumentId, synthType: 'DigMugSynth',
      withConfig: (inst) => ({ ...inst, digMug: { ...DEFAULT_DIGMUG, ...inst.digMug } }),
      exporter: () => import('@/lib/export/DigitalMugicianExporter').then((m) => m.exportDigitalMugician),
      params: (inst, _all, own) => {
        const params = (own ? digMugOwnCopyParams : digMugParams)(inst?.digMug, this.waveSent);
        this.waveSent ||= Object.keys(params).some((name) => name.includes('Sample'));
        return params;
      },
      presetParams: this.presetParams,
    }, (index, inst, fromConfig) => {
      if (fromConfig && !this.presetParams) applyPresetToPreview(this.engine, index, digMugOwnArpeggio({ ...DEFAULT_DIGMUG, ...inst?.digMug }));
      this.engine.noteOn(index + 1, key, fromConfig ? undefined : time, this.instrumentId);
    });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseOnKeyboardCopy(this.engine, time, this.instrumentId); }
  releaseAll(): void { releaseOnKeyboardCopy(this.engine); }
  dispose(): void {
    releaseEngineOutput(this.engine.output, this.output);
  }
}
