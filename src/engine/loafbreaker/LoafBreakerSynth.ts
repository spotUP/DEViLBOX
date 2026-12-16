/**
 * LoafBreakerSynth.ts - LOAF BREAKER break chopper (WASM) for DEViLBOX
 *
 * DSP: loafbreaker-wasm (FLEXOR-R/loaf-breaker by FLEXOR-R, based on CHOPPAH by profikid; MPL-2.0), wrapped by
 * loafbreaker-wasm/src/loafbreaker_shim.c with the royalty-free Cyberworm Amen bank. Each instrument owns a whole
 * engine: held C-3 plays the loop, higher keys play slices, lower keys hold the performance pads.
 * Worklet: public/loafbreaker/LoafBreaker.worklet.js. Integration pattern: LoafBreakerSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { DEFAULT_LOAFBREAKER, type LoafBreakerConfig } from './loafbreakerParams';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class LoafBreakerSynth implements DevilboxSynth {
  readonly name = 'LoafBreakerSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: LoafBreakerConfig;
  private isInitialized = false;
  private disposed = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<LoafBreakerConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_LOAFBREAKER, ...config, params: [...(config.params ?? [])] };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    if (!LoafBreakerSynth.isWorkletLoaded) {
      if (!LoafBreakerSynth.workletLoadPromise) {
        LoafBreakerSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}loafbreaker/LoafBreaker.worklet.js`);
      }
      await LoafBreakerSynth.workletLoadPromise;
      LoafBreakerSynth.isWorkletLoaded = true;
    }

    const [wasmResponse, jsResponse] = await Promise.all([
      fetch(`${baseUrl}loafbreaker/LoafBreaker.wasm`),
      fetch(`${baseUrl}loafbreaker/LoafBreaker.js`),
    ]);
    if (!wasmResponse.ok) throw new Error(`Failed to load LoafBreaker.wasm: ${wasmResponse.status}`);
    if (!jsResponse.ok) throw new Error(`Failed to load LoafBreaker.js: ${jsResponse.status}`);
    const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

    // The worklet scope has no URL; Emscripten only needs it to exist
    const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
    const jsCode = urlPolyfill + jsCodeRaw;

    // Disposed while the module and the WASM loaded: an engine made now has no owner, and the keepalive
    // would make it render forever (27 engines for 9 synths measured)
    if (this.disposed) return;

    this._worklet = new AudioWorkletNode(rawContext, 'loafbreaker-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this._worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.isInitialized = true;
        const port = this._worklet?.port;
        if (this.config.params.length) port?.postMessage({ type: 'setParams', values: this.config.params });
        for (const { note, velocity } of this.pendingNotes) port?.postMessage({ type: 'noteOn', note, velocity });
        this.pendingNotes = [];
      } else if (event.data.type === 'error') {
        console.error('LOAF BREAKER error:', event.data.message);
      }
    };

    // The worklet resamples the engine's fixed 44.1 kHz to the context rate (Hermite, in the shim)
    this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
    this._worklet.connect(this.output);

    try {
      connectKeepalive(this._worklet, rawContext);
    } catch { /* keepalive failed */ }
  }

  applyConfig(config: Partial<LoafBreakerConfig>): void {
    const live = this._worklet && this.isInitialized ? this._worklet.port : null;
    if (config.params) {
      config.params.forEach((v, i) => {
        if (v === this.config.params[i] || !Number.isFinite(v)) return;
        this.config.params[i] = v;
        live?.postMessage({ type: 'setParam', index: i, value: v });
      });
    }
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(frequency: number | string, time?: number, velocity?: number): this {
    const note = toMidi(frequency);
    const vel = Math.round((velocity ?? 0.8) * 127);
    if (!this.isInitialized || !this._worklet) {
      this.pendingNotes.push({ note, velocity: vel });
      return this;
    }
    this._worklet.port.postMessage({ type: 'noteOn', note, velocity: vel, time });
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (!this._worklet || !this.isInitialized) {
      this.pendingNotes = frequency === undefined ? [] : this.pendingNotes.filter(p => p.note !== toMidi(frequency));
      return this;
    }
    if (frequency !== undefined) {
      this._worklet.port.postMessage({ type: 'noteOff', note: toMidi(frequency), time });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  /** `param` is the engine parameter index as a string; `value` is normalized 0..1 (an automation lane), scaled to
   * the parameter's integer range as the knob path (parameterRouter routeParamTableKnob) does */
  set(param: string, value: number): void {
    const index = Number(param);
    if (!Number.isInteger(index) || index < 0) return;
    void import('./loafbreakerWasm').then((m) => m.loadLoafBreakerWasmData()).then((d) => {
      const def = d.params[index];
      if (!def) return;
      const n = Math.max(0, Math.min(1, value));
      const next = [...this.config.params];
      next[index] = Math.round(def.min + n * (def.max - def.min));
      this.applyConfig({ params: next });
    });
  }

  get(param: string): number | undefined {
    return this.config.params[Number(param)];
  }

  dispose(): void {
    this.disposed = true;
    if (this._worklet) {
      this._worklet.port.postMessage({ type: 'dispose' });
      this._worklet.disconnect();
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}
