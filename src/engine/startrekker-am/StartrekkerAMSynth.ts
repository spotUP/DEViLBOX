/**
 * StartrekkerAMSynth.ts - the keyboard voice of a StarTrekker AM instrument.
 *
 * A key plays the instrument through the replayer's OWN note-on, AM envelope and Paula mixer
 * (a second copy of the replayer in the engine's worklet plays the song's module cut down to one
 * row), so it sounds as the song plays that instrument and never starts the song.
 *
 * An AM instrument plays from its own `startrekkerAM` config (built into a one-instrument module),
 * so it sounds and takes edits with or without a StarTrekker song loaded; only a song's PCM
 * instruments need the loaded song's module.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { StartrekkerAMEngine } from './StartrekkerAMEngine';
import { stPeriodForKey } from './stKeyNote';
import { buildAMPreviewModule } from './stamNtBlock';
import { DEFAULT_STARTREKKER_AM } from '@/types/instrument/defaults';
import type { StartrekkerAMConfig } from '@/types/instrument/exotic';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';

/** What each engine's worklet keyboard copy holds now, shared by every synth on that engine. Per engine: a new
 *  engine (context swap, dispose) starts with an empty copy, so the same config must be sent to it again. */
const previewSource = new WeakMap<StartrekkerAMEngine, unknown>();

export class StartrekkerAMSynth implements DevilboxSynth {
  readonly name = 'StartrekkerAMSynth';
  readonly output: GainNode;
  private engine: StartrekkerAMEngine;
  private instrument = 0;

  // One engine for every instrument's synth: only the first takes its output (as HippelCoSoSynth).
  private static _engineConnectedToSynth = false;
  private _ownsEngineConnection = false;

  constructor() {
    this.engine = StartrekkerAMEngine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    if (!StartrekkerAMSynth._engineConnectedToSynth) {
      this.engine.output.connect(this.output);
      StartrekkerAMSynth._engineConnectedToSynth = true;
      this._ownsEngineConnection = true;
    }
  }

  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  /** MOD instrument number (1-based) this synth plays. */
  setInstrumentNumber(n: number): void { this.instrument = n; }
  getEngine(): StartrekkerAMEngine { return this.engine; }

  /** The instrument's AM parameters now (an edit replaces the config object, so it is re-sent). */
  private amConfig(): StartrekkerAMConfig | null {
    const inst = getInstrumentStoreRefOrNull()?.getState().instruments.find((i) => i.id === this.instrument);
    if (!inst || inst.synthType !== 'StartrekkerAMSynth') return null;
    return inst.startrekkerAM ?? DEFAULT_STARTREKKER_AM;
  }

  /** Loads the keyboard copy and returns the MOD instrument number to play, or 0 when there is nothing. */
  private loadPreview(): number {
    const config = this.amConfig();
    if (config) {
      if (previewSource.get(this.engine) !== config) {
        const { mod, nt } = buildAMPreviewModule({ ...DEFAULT_STARTREKKER_AM, ...config });
        this.engine.previewLoad(mod.buffer as ArrayBuffer, nt.buffer as ArrayBuffer);
        previewSource.set(this.engine, config);
      }
      return 1;
    }
    // shortcut: a song PCM instrument previews from the loaded song's module (instrument store not ready, or not AM)
    const { startrekkerAMFileData: mod, startrekkerAMNtData: nt } = useFormatStore.getState();
    if (!mod || !nt) return 0;
    if (previewSource.get(this.engine) !== mod) {
      this.engine.previewLoad(mod.slice(0), nt.slice(0));
      previewSource.set(this.engine, mod);
    }
    return this.instrument;
  }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (this.instrument <= 0 || note === undefined) return;
    if (!this.engine.getWorkletNode()) {
      // The engine's worklet is still loading (first key after the synth is made): the key plays once it is ready
      this.whenReady(() => this.triggerAttack(note));
      return;
    }
    const instr = this.loadPreview();
    const period = stPeriodForKey(typeof note === 'string' ? noteToMidi(note) : note);
    if (instr > 0 && period > 0) this.engine.noteOn(instr, period, time);
  }
  triggerRelease(_note?: string | number, time?: number): void {
    if (this.engine.getWorkletNode()) this.engine.noteOff(time);
    else this.whenReady(() => this.engine.noteOff(time)); // behind the attack that waits
  }
  releaseAll(): void { this.triggerRelease(); }
  private whenReady(action: () => void): void {
    afterVoiceSetup(this.engine.ready(), () => !!this.engine.getWorkletNode(), action);
  }
  set(_param: string, _value: number): void {}
  dispose(): void {
    if (!this._ownsEngineConnection) return;
    try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
    StartrekkerAMSynth._engineConnectedToSynth = false;
    this._ownsEngineConnection = false;
  }
}
