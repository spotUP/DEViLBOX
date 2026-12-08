/**
 * ActionamicsSynth.ts — an Actionamics instrument on the keyboard.
 *
 * With an .ast song loaded the key only notifies (the whole-song player owns the engine).
 * Without one (a bank preset in an empty song) the key loads the template module with one note of
 * instrument 0, writes this instrument's parameters into it, and plays it in the WASM replayer.
 */
import type { DevilboxSynth } from '@/types/synth';
import type { InstrumentConfig } from '@/types/instrument';
import { noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { keyOnWholeSongPlayer } from '../wholeSongKeyboard';
import { ActionamicsEngine } from './ActionamicsEngine';
import { applyPresetToPreview } from '../wholeSongKeyboard/presetBankParams';
import { buildActionamicsPreviewModule, loadActionamicsTemplate } from './actionamicsTemplate';

// Loaded lazily: the store imports the engine graph that creates this synth.
let instrumentStore: typeof import('@/stores/useInstrumentStore').useInstrumentStore | null = null;
void import('@/stores/useInstrumentStore').then((m) => { instrumentStore = m.useInstrumentStore; });

export class ActionamicsSynth implements DevilboxSynth {
  private engine: ActionamicsEngine;
  readonly output: GainNode;
  readonly name = 'ActionamicsSynth';
  private id: number | undefined;
  private params: Record<string, unknown> | undefined;
  private keyId = 0;
  private _disposed = false;

  constructor(config?: InstrumentConfig) {
    this.engine = ActionamicsEngine.getInstance();
    this.output = this.engine.output;
    this.id = config?.id;
    this.params = config?.parameters as Record<string, unknown> | undefined;
  }

  async ready(): Promise<void> { return this.engine.ready(); }
  getEngine(): ActionamicsEngine { return this.engine; }

  /** Editor live path: the next key plays the edited parameters. */
  updateConfig(config: InstrumentConfig): void {
    this.params = config.parameters as Record<string, unknown> | undefined;
  }

  set(_param: string, _value: number): void {}

  /** The store copy wins, so an editor write is heard on the next key without re-creating the voice. */
  private currentParams(): Record<string, unknown> | undefined {
    const inst = this.id == null ? undefined : instrumentStore?.getState().instruments.find((i) => i.id === this.id);
    return (inst?.parameters as Record<string, unknown> | undefined) ?? this.params;
  }

  triggerAttack(note?: string | number, _time?: number, _velocity?: number): void {
    if (this._disposed) return;
    if (useFormatStore.getState().actionamicsFileData) {
      keyOnWholeSongPlayer('Actionamics');
      return;
    }
    const midi = noteToMidi(note ?? 'C4');
    const key = ++this.keyId;
    void (async () => {
      const template = await loadActionamicsTemplate();
      await this.engine.ready();
      if (this._disposed || key !== this.keyId) return;
      const bytes = buildActionamicsPreviewModule(template, midi - 11);
      await this.engine.loadTune(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      if (this._disposed || key !== this.keyId) return;
      applyPresetToPreview({ previewSetInstrumentParam: (i, p, v) => this.engine.setInstrumentParam(i, p, v) }, 0, this.currentParams() ?? null);
      this.engine.play();
    })().catch((err) => console.error('[ActionamicsSynth] template preview failed:', err));
  }

  /** Key-up ends the preview; a loaded song is never stopped by a key. */
  triggerRelease(_note?: string | number, _time?: number): void {
    if (this._disposed || useFormatStore.getState().actionamicsFileData) return;
    this.keyId++;
    if (ActionamicsEngine.hasInstance()) this.engine.stop();
  }

  dispose(): void {
    this._disposed = true;
    this.keyId++;
  }
}
