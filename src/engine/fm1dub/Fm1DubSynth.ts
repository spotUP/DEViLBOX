/**
 * Fm1DubSynth.ts - DUB-1 Dub Techno Machine voice (WASM) for DEViLBOX
 *
 * DSP: fm1dub-wasm (sbegueria/fm1-dub, a fork of Charles Vestal's AMB-1, GPL-3.0-only), wrapped by
 * fm1dub-wasm/src/fm1dub_shim.c. Each instrument owns a whole engine and plays one of its voices (chord stab,
 * ping, bass or a drum piece); that engine's echo, plate, cloud and duck are the instrument's effect section.
 * Worklet: public/fm1dub/Fm1Dub.worklet.js. Integration pattern: ChordismSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { DEFAULT_FM1DUB, type Fm1DubConfig } from './fm1dubParams';
import { endWorklet } from '@engine/audio/endWorklet';
import { wakeMaster } from '@engine/audio/masterIdle';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class Fm1DubSynth implements DevilboxSynth {
  readonly name = 'Fm1DubSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: Fm1DubConfig;
  private isInitialized = false;
  private disposed = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number } | { type: 'commands'; words: number[] }> = [];
  /** the engine's music was stopped by something other than the panel: the tracker's Stop, a panic, a disposal */
  onPanelStopped: (() => void) | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<Fm1DubConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_FM1DUB, ...config, params: [...(config.params ?? [])] };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    await addWorkletModuleOnce(rawContext, `${baseUrl}fm1dub/Fm1Dub.worklet.js`);

    const [wasmResponse, jsResponse] = await Promise.all([
      fetch(`${baseUrl}fm1dub/Fm1Dub.wasm`),
      fetch(`${baseUrl}fm1dub/Fm1Dub.js`),
    ]);
    if (!wasmResponse.ok) throw new Error(`Failed to load Fm1Dub.wasm: ${wasmResponse.status}`);
    if (!jsResponse.ok) throw new Error(`Failed to load Fm1Dub.js: ${jsResponse.status}`);
    const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

    // The worklet scope has no URL; Emscripten only needs it to exist
    const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
    const jsCode = urlPolyfill + jsCodeRaw;

    // Disposed while the module and the WASM loaded: an engine made now has no owner, and the keepalive
    // would make it render forever (27 engines for 9 synths measured)
    if (this.disposed) return;

    this._worklet = new AudioWorkletNode(rawContext, 'fm1dub-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this._worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.isInitialized = true;
        const port = this._worklet?.port;
        port?.postMessage({ type: 'setVoice', voice: this.config.voice });
        if (this.config.params.length) port?.postMessage({ type: 'setParams', values: this.config.params });
        if (this.config.pool) port?.postMessage({ type: 'setPool', pool: this.config.pool });
        for (const message of this.pendingNotes) port?.postMessage(message);
        this.pendingNotes = [];
      } else if (event.data.type === 'stopped') {
        this.onPanelStopped?.();
      } else if (event.data.type === 'error') {
        console.error('DUB-1 error:', event.data.message);
      }
    };

    // The worklet resamples the engine's fixed 44.1 kHz to the context rate (Hermite, in the shim)
    this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
    this._worklet.connect(this.output);

    try {
      connectKeepalive(this._worklet, rawContext);
    } catch { /* keepalive failed */ }
  }

  applyConfig(config: Partial<Fm1DubConfig>): void {
    const live = this._worklet && this.isInitialized ? this._worklet.port : null;
    if (config.voice !== undefined && config.voice !== this.config.voice) {
      this.config.voice = config.voice;
      live?.postMessage({ type: 'setVoice', voice: config.voice });
    }
    if (config.params) {
      config.params.forEach((v, i) => {
        if (v === this.config.params[i] || !Number.isFinite(v)) return;
        this.config.params[i] = v;
        live?.postMessage({ type: 'setParam', index: i, value: v });
      });
    }
    if (config.pool !== undefined && config.pool !== this.config.pool) {
      this.config.pool = config.pool;
      if (config.pool) live?.postMessage({ type: 'setPool', pool: config.pool });
    }
  }

  /** the hardware panel's commands (Play, Next, mutes, throws, sirens, ...): the words Fm1DubUi.commands() read from
   * the silent screen module, for this sounding engine; before it is ready they wait, as notes do */
  panelCommands(words: number[]): void {
    if (!words.length || this.disposed) return;
    wakeMaster(); // the panel's PLAY keys no note: in a silent app the master is out of the graph
    if (this._worklet && this.isInitialized) this._worklet.port.postMessage({ type: 'commands', words });
    else this.pendingNotes.push({ type: 'commands', words });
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
      if (frequency === undefined) {
        const played = this.pendingNotes.some(m => m.type === 'commands');
        this.pendingNotes = [];
        if (played) this.onPanelStopped?.();
      } else this.pendingNotes.push({ type: 'noteOff', note: toMidi(frequency) });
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
    void import('./fm1dubWasm').then((m) => m.loadFm1DubWasmData()).then((d) => {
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
    this.onPanelStopped?.();
    this.onPanelStopped = null;
    if (this._worklet) {
      endWorklet(this._worklet);
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}
