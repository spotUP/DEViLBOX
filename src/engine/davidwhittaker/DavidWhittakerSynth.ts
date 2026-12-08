/**
 * DavidWhittakerSynth.ts - the keyboard voice of a David Whittaker instrument.
 *
 * A key plays one note of the instrument's sample through the replayer's OWN track
 * reader and frame code (davidwhittaker.c: dw_preview_note), on a second copy of the
 * module held by the engine's worklet, so it sounds as the song plays that sample
 * (the envelope and arpeggio the song pairs with it, the replayer's period maths and
 * mixer level) and never starts the song.
 */
import type { DevilboxSynth } from '@/types/synth';
import type { DavidWhittakerConfig } from '@/types/instrument';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { DavidWhittakerEngine } from './DavidWhittakerEngine';
import { dwPeriodForKey } from './dwKeyNote';
import { releaseAfterAttack } from '@/engine/wasm/afterVoiceSetup';

// Real DW module used as the sample bank when no David Whittaker song is loaded
const TEMPLATE_URL = '/data/songs/david-whittaker/apb.dw';
let standaloneImage: ArrayBuffer | null = null;
let templateLoad: Promise<ArrayBuffer | null> | null = null;

function templateImage(): Promise<ArrayBuffer | null> {
  templateLoad ??= fetch(TEMPLATE_URL)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
    .then((b) => (standaloneImage = b))
    .catch((err) => { templateLoad = null; console.error('[DavidWhittakerSynth] template load failed:', err); return null; });
  return templateLoad;
}

export class DavidWhittakerSynth implements DevilboxSynth {
  private engine: DavidWhittakerEngine;
  readonly output: GainNode;
  readonly name = 'DavidWhittakerSynth';
  private sampleIndex = -1;
  private loadedFor: ArrayBuffer | null = null;
  private config: DavidWhittakerConfig | null = null;

  // The engine is a singleton shared by every instrument's synth: only the first one
  // takes its output (as HippelCoSoSynth does), or each key would sound once per instrument.
  private static _engineConnectedToSynth = false;
  private _ownsEngineConnection = false;

  constructor(_audioContext?: AudioContext) {
    this.engine = DavidWhittakerEngine.getInstance();
    this.output = getDevilboxAudioContext().createGain();
    if (!DavidWhittakerSynth._engineConnectedToSynth) {
      this.engine.output.connect(this.output);
      DavidWhittakerSynth._engineConnectedToSynth = true;
      this._ownsEngineConnection = true;
    }
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  async ensureInitialized(): Promise<void> { await this.engine.ready(); }
  getEngine(): DavidWhittakerEngine { return this.engine; }
  set(_param: string, _value: number): void {}

  async setInstrument(config: DavidWhittakerConfig): Promise<void> {
    // A song instrument names its sample; a standalone one plays sample 0 of the template
    this.sampleIndex = config.sampleIndex ?? 0;
    this.config = config;
    await this.engine.ready();
    await this.loadModule();
  }

  /** Live edit (store push): taken on the next key. */
  updateConfig(config: DavidWhittakerConfig): void { this.config = config; }

  /** The template is shared by every standalone DW instrument: each key sets its own sample volume first.
   *  The replayer uses sample volume only in modules without envelopes (davidwhittaker.c ~2013). */
  private applyConfig(): void {
    if (this.config?.defaultVolume !== undefined && this.loadedFor === standaloneImage) this.engine.setInstrumentParam(this.sampleIndex, 'volume', this.config.defaultVolume);
  }

  /** The loaded song's bytes, else the template, become the engine's keyboard copy (once per image). */
  private async loadModule(): Promise<void> {
    const song = useFormatStore.getState().davidWhittakerFileData;
    const data = song ?? await templateImage();
    if (!data || data === this.loadedFor) return;
    this.engine.previewLoad(data.slice(0));
    this.loadedFor = data;
  }

  /** The pending attack; a release waits for it, so a quick key never posts note-off before note-on. */
  private _attack: Promise<void> | null = null;

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (this.sampleIndex < 0 || note === undefined) return;
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    this._attack = this.loadModule().then(() => { this.applyConfig(); this.engine.noteOn(this.sampleIndex, dwPeriodForKey(midi), time); });
  }
  triggerRelease(_note?: string | number, time?: number): void { releaseAfterAttack(this._attack, () => this.engine.noteOff(time)); }
  releaseAll(): void { this.engine.noteOff(); }
  dispose(): void {
    if (!this._ownsEngineConnection) return;
    try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
    DavidWhittakerSynth._engineConnectedToSynth = false;
    this._ownsEngineConnection = false;
  }
}
