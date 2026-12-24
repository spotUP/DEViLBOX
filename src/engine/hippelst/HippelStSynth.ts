/**
 * HippelStSynth.ts - the keyboard voice of a Jochen Hippel Atari ST instrument.
 *
 * An instrument of an ST song is a volume sequence (with the sound sequence it names). A key
 * starts it on the keyboard player of HippelStEngine: a second copy of the song's player with its
 * sequencer parked, started by the player's own note-start code on the pattern note the key stands for.
 */
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { HippelStEngine } from './HippelStEngine';
import { hippelStNoteForKey } from './hippelStKeyNote';
import { writeHstInstrument, type HippelStInstrumentConfig } from '@/lib/import/formats/JochenHippelSTInstrument';

// Real Hippel ST module used as the instrument bank when no Hippel ST song is loaded.
const STANDALONE_MODULE_URL = '/data/songs/hippel-st/crown%20england.hst';
let standaloneLoad: Promise<ArrayBuffer | null> | null = null;

/** The loaded song's image, else the standalone template (fetched once). */
export function keyboardImage(): Promise<ArrayBuffer | null> {
  const song = useFormatStore.getState().hippelStFileData;
  if (song) return Promise.resolve(song);
  standaloneLoad ??= fetch(STANDALONE_MODULE_URL)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
    .catch((err) => { standaloneLoad = null; console.error('[HippelStSynth] standalone module load failed:', err); return null; });
  return standaloneLoad;
}

/** Volume sequence (0-based) an instrument plays: the importer's, else instrument N plays sequence N-1 (standalone). */
export function hippelStInstrumentIndex(config: { id: number; metadata?: unknown }): number {
  const idx = (config.metadata as { hippelStInstrument?: number } | undefined)?.hippelStInstrument;
  return typeof idx === 'number' ? idx : Math.max(0, config.id - 1);
}

export class HippelStSynth implements DevilboxSynth {
  readonly name = 'HippelStSynth';
  readonly output: GainNode;

  private engine: HippelStEngine;
  private _disposed = false;
  private _instrument = 0;
  /** The attack still on its way to the engine: a release waits for it (null = sent at once). */
  private _attack: Promise<unknown> | null = null;
  private static _engineConnected = false;
  private _ownsConnection = false;
  /** The image with this instrument's edits (instrument.hippelSt) written in; null = play the image unedited. */
  private _edited: { base: ArrayBuffer; config: HippelStInstrumentConfig; image: ArrayBuffer | null } | null = null;

  constructor() {
    this.output = getDevilboxAudioContext().createGain();
    this.engine = HippelStEngine.getInstance();
    if (!HippelStSynth._engineConnected) {
      this.engine.output.connect(this.output);
      HippelStSynth._engineConnected = true;
      this._ownsConnection = true;
    }
  }

  /** The instrument's index in the song's volume sequence table (0-based). */
  setInstrumentIndex(index: number): void { this._instrument = index; }

  async ensureInitialized(): Promise<void> { await this.engine.ready(); }

  async setInstrument(config?: HippelStInstrumentConfig): Promise<void> {
    if (config) this.updateConfig(config);
    await this.engine.ready();
    const image = await this.image();
    if (image) await this.engine.keyLoad(image);
  }

  /** The instrument editor's edit (instrument.hippelSt): the next key plays the image with it written in. */
  updateConfig(config: HippelStInstrumentConfig): void {
    this._edited = { base: new ArrayBuffer(0), config, image: null };
  }

  /** The keyboard image with this instrument's edits; rebuilt only when the base image or the edit changes, so keyLoad sees the same buffer. */
  private async image(): Promise<ArrayBuffer | null> {
    const base = await keyboardImage();
    const e = this._edited;
    if (!base || !e) return base;
    if (e.base !== base || !e.image) {
      e.base = base;
      e.image = writeHstInstrument(base, this._instrument, e.config) ?? base;
    }
    return e.image;
  }

  triggerAttack(note?: string | number, time?: number, _velocity?: number): void {
    if (this._disposed) return;
    const midi = typeof note === 'string' ? noteToMidi(note) : (note ?? 48);
    // keyLoad is a no-op for an image the keyboard player already holds
    this._attack = this.image().then(async (image) => {
      if (!image || this._disposed) return;
      await this.engine.keyLoad(image);
      if (!this._disposed) this.engine.keyNote(this._instrument, hippelStNoteForKey(midi), time);
    });
  }

  triggerRelease(_note?: string | number, time?: number): void {
    if (!this._disposed) releaseAfterAttack(this._attack, () => this.engine.keyOff(time));
  }

  releaseAll(): void { this.triggerRelease(); }

  set(param: string, value: number): void {
    if (param === 'volume') this.output.gain.value = Math.max(0, Math.min(1, value));
  }

  get(param: string): number | undefined {
    return param === 'volume' ? this.output.gain.value : undefined;
  }

  dispose(): void {
    this._disposed = true;
    if (this._ownsConnection) {
      try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
      HippelStSynth._engineConnected = false;
      this._ownsConnection = false;
    }
  }
}
