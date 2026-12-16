/**
 * KWasubSynth.ts - K-WASUB Bass (WASM) for DEViLBOX
 *
 * DSP: kwasub-wasm (guizmoh/k-wasub_firmware_for_fm1, GPL-3.0-only), the firmware's sound engine compiled whole
 * through kwasub-wasm/src/kwasub_shim.c. Each instrument owns one engine with its own effects (saturation, crusher,
 * chorus, phaser, delay, reverb, compressor, OTT, EQ). Worklet: public/kwasub/KWasub.worklet.js.
 * Integration pattern: KWasubSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { DEFAULT_KWASUB, type KWasubConfig } from './kwasubParams';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class KWasubSynth implements DevilboxSynth {
  readonly name = 'KWasubSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: KWasubConfig;
  private isInitialized = false;
  private disposed = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<KWasubConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_KWASUB, ...config, params: [...(config.params ?? [])] };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    if (!KWasubSynth.isWorkletLoaded) {
      if (!KWasubSynth.workletLoadPromise) {
        KWasubSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}kwasub/KWasub.worklet.js`);
      }
      await KWasubSynth.workletLoadPromise;
      KWasubSynth.isWorkletLoaded = true;
    }

    const [wasmResponse, jsResponse] = await Promise.all([
      fetch(`${baseUrl}kwasub/KWasub.wasm`),
      fetch(`${baseUrl}kwasub/KWasub.js`),
    ]);
    if (!wasmResponse.ok) throw new Error(`Failed to load KWasub.wasm: ${wasmResponse.status}`);
    if (!jsResponse.ok) throw new Error(`Failed to load KWasub.js: ${jsResponse.status}`);
    const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

    // The worklet scope has no URL; Emscripten only needs it to exist
    const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
    const jsCode = urlPolyfill + jsCodeRaw;

    // Disposed while the module and the WASM loaded: an engine made now has no owner, and the keepalive
    // would make it render forever (measured for DUBPLATE: 27 engines for 9 synths)
    if (this.disposed) return;

    this._worklet = new AudioWorkletNode(rawContext, 'kwasub-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this._worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.isInitialized = true;
        const port = this._worklet?.port;
        port?.postMessage({ type: 'loadPreset', preset: this.config.preset });
        if (this.config.params.length) port?.postMessage({ type: 'setParams', values: this.config.params });
        for (const { note, velocity } of this.pendingNotes) port?.postMessage({ type: 'noteOn', note, velocity });
        this.pendingNotes = [];
      } else if (event.data.type === 'error') {
        console.error('K-WASUB error:', event.data.message);
      }
    };

    // The worklet resamples the engine's fixed 44.1 kHz to the context rate (Hermite, in the shim)
    this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
    this._worklet.connect(this.output);

    try {
      connectKeepalive(this._worklet, rawContext);
    } catch { /* keepalive failed */ }
  }

  applyConfig(config: Partial<KWasubConfig>): void {
    const live = this._worklet && this.isInitialized ? this._worklet.port : null;
    // The firmware's own preset load first (flushes the echoes, sets the macros); the vector then lands on top
    if (config.preset !== undefined && config.preset !== this.config.preset) {
      this.config.preset = config.preset;
      live?.postMessage({ type: 'loadPreset', preset: config.preset });
    }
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
    void import('./kwasubWasm').then((m) => m.loadKWasubWasmData()).then((d) => {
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
