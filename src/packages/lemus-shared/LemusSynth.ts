/**
 * LemusSynth.ts - plays every synth of the lemus project (AGPL-3.0, https://github.com/lemus-dev/lemus); the package of
 * the synth says which machine.
 *
 * DSP: lemus-wasm (upstream cores, copied unchanged) behind lemus-wasm/src/lemus_abi.h.
 * Worklet: public/lemus/Lemus.worklet.js. Integration pattern: ChordismSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { lemusValues, type LemusConfig, type LemusMachine } from './machine';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';

export const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class LemusSynth implements DevilboxSynth {
  readonly name = 'LemusSynth';
  readonly output: GainNode;

  protected _worklet: AudioWorkletNode | null = null;
  protected params: number[];
  protected isInitialized = false;
  protected isDisposed = false;
  protected pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number; mode?: number }> = [];
  protected readonly machine: LemusMachine;
  private state: number[] | undefined;

  /** The machine's lamps, a bit each (Pro-One: bit 0 is GATE); called when one changes */
  onLamps?: (lamps: number) => void;
  /** Its readings that are more than on or off (lemus_levels) */
  onLevels?: (levels: readonly number[]) => void;
  /** The machine's memory changed (a sequence was recorded): the panel stores it in `lemus.state` */
  onState?: (state: number[]) => void;

  private _initPromise: Promise<void>;

  constructor(machine: LemusMachine, config: Partial<LemusConfig> = {}) {
    this.machine = machine;
    this.output = getDevilboxAudioContext().createGain();
    this.params = lemusValues(this.machine, config.params);
    this.state = config.state;
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    await addWorkletModuleOnce(rawContext, `${baseUrl}lemus/Lemus.worklet.js`);

    if (this.isDisposed) return;

    const id = this.machine.module ?? this.machine.id;
    const [wasmResponse, jsResponse] = await Promise.all([
      fetch(`${baseUrl}lemus/${id}.wasm`),
      fetch(`${baseUrl}lemus/${id}.js`),
    ]);
    if (!wasmResponse.ok) throw new Error(`Failed to load ${id}.wasm: ${wasmResponse.status}`);
    if (!jsResponse.ok) throw new Error(`Failed to load ${id}.js: ${jsResponse.status}`);
    const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);
    if (this.isDisposed) return;

    // The worklet scope has no URL; Emscripten only needs it to exist
    const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
    const jsCode = urlPolyfill + jsCodeRaw;

    this._worklet = new AudioWorkletNode(rawContext, 'lemus-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this._worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.isInitialized = true;
        if (this.state) this._worklet?.port.postMessage({ type: 'loadState', state: this.state });
        this._worklet?.port.postMessage({ type: 'setParams', values: this.params });
        this.started();
        for (const message of this.pendingNotes) {
          this._worklet?.port.postMessage(message);
        }
        this.pendingNotes = [];
      } else if (event.data.type === 'lamps') {
        this.onLamps?.(event.data.lamps);
      } else if (event.data.type === 'levels') {
        this.onLevels?.(event.data.levels);
      } else if (event.data.type === 'state') {
        this.state = event.data.state;
        this.onState?.(event.data.state);
      } else if (event.data.type === 'error') {
        console.error(`${id} error:`, event.data.message);
      }
    };

    this._worklet.port.postMessage({ type: 'init', machine: id, wasmBinary, jsCode, sampleRate: rawContext.sampleRate, ...this.initWith() });
    this.engineLoaded({ js: jsCodeRaw, wasm: wasmBinary }, rawContext.sampleRate);
    this._worklet.connect(this.output);

    try {
      connectKeepalive(this._worklet, rawContext);
    } catch { /* keepalive failed */ }
  }

  /** What a kind of machine adds to the worklet's `init` message */
  protected initWith(): object { return {}; }

  /** The files of the engine are here and the worklet has them */
  protected engineLoaded(_files: { js: string; wasm: ArrayBuffer }, _rate: number): void { /* for a machine that uses them elsewhere too */ }

  /** The machine runs and has its settings; the notes that waited follow */
  protected started(): void { /* for a machine that needs more */ }

  applyConfig(config: Partial<LemusConfig>): void {
    if (config.params) {
      const next = lemusValues(this.machine, config.params);
      next.forEach((value, index) => {
        if (value === this.params[index]) return;
        this.params[index] = value;
        if (this.isInitialized) this._worklet?.port.postMessage({ type: 'setParam', index, value });
      });
    }
    // The memory the machine itself reported comes back through the store: loading it again would restart the sequence
    if (config.state && config.state.join() !== this.state?.join()) {
      this.state = config.state;
      if (this.isInitialized) this._worklet?.port.postMessage({ type: 'loadState', state: config.state });
    }
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(frequency: number | string, time?: number, velocity?: number): this {
    const note = toMidi(frequency);
    const vel = Math.round((velocity ?? 0.8) * 127);
    if (!this.isInitialized || !this._worklet) {
      this.pendingNotes.push({ type: 'noteOn', note, velocity: vel });
      return this;
    }
    this._worklet.port.postMessage({ type: 'noteOn', note, velocity: vel, time });
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (!this._worklet || !this.isInitialized) {
      // The release waits behind its attack, so a quick tap while loading still sounds
      if (frequency === undefined) this.pendingNotes = [];
      else this.pendingNotes.push({ type: 'noteOff', note: toMidi(frequency) });
      return this;
    }
    if (frequency !== undefined) {
      this._worklet.port.postMessage({ type: 'noteOff', note: toMidi(frequency), time });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  /** `param` is a table key (e.g. 'cutoff'), value in the control's own units */
  set(param: string, value: number): void {
    const index = this.machine.params.findIndex(d => d.key === param);
    if (index < 0) return;
    const next = [...this.params];
    next[index] = value;
    this.applyConfig({ params: next });
  }

  get(param: string): number | undefined {
    const index = this.machine.params.findIndex(d => d.key === param);
    return index < 0 ? undefined : this.params[index];
  }

  dispose(): void {
    this.isDisposed = true;
    if (this._worklet) {
      endWorklet(this._worklet);
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}
