/**
 * Fm1AmbSynth.ts - AMB-1 Ambient Machine (WASM) for DEViLBOX
 *
 * DSP: fm1amb-wasm (charlesvestal/fm1-amb, MPL-2.0), wrapped by fm1amb-wasm/src/fm1amb_shim.c. A generator
 * instrument: each instrument owns a whole engine; a note-on sets Root to the note's pitch class and starts the
 * piece, the release of the last held note rests it (tails ring on). Velocity scales the output gain. The Tempo
 * follows the song BPM at each note-on (clamped to the engine's 30..120) unless followBpm is off.
 * Worklet: public/fm1amb/Fm1Amb.worklet.js. Integration pattern: Fm1AmbSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { useTransportStore } from '@/stores/useTransportStore';
import { DEFAULT_FM1AMB, FM1AMB_P, fm1ambTempoFromBpm, type Fm1AmbConfig, type Fm1AmbTransport } from './fm1ambParams';
import { endWorklet } from '@engine/audio/endWorklet';
import { holdMasterAwake, wakeMaster } from '@engine/audio/masterIdle';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class Fm1AmbSynth implements DevilboxSynth {
  readonly name = 'Fm1AmbSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: Fm1AmbConfig;
  private isInitialized = false;
  private disposed = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number }> = [];


  private _initPromise: Promise<void>;

  constructor(config: Partial<Fm1AmbConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_FM1AMB, ...config, params: [...(config.params ?? [])] };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    await addWorkletModuleOnce(rawContext, `${baseUrl}fm1amb/Fm1Amb.worklet.js`);

    const [wasmResponse, jsResponse] = await Promise.all([
      fetch(`${baseUrl}fm1amb/Fm1Amb.wasm`),
      fetch(`${baseUrl}fm1amb/Fm1Amb.js`),
    ]);
    if (!wasmResponse.ok) throw new Error(`Failed to load Fm1Amb.wasm: ${wasmResponse.status}`);
    if (!jsResponse.ok) throw new Error(`Failed to load Fm1Amb.js: ${jsResponse.status}`);
    const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

    // The worklet scope has no URL; Emscripten only needs it to exist
    const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
    const jsCode = urlPolyfill + jsCodeRaw;

    // Disposed while the module and the WASM loaded: an engine made now has no owner, and the keepalive
    // would make it render forever (27 engines for 9 synths measured)
    if (this.disposed) return;

    this._worklet = new AudioWorkletNode(rawContext, 'fm1amb-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this._worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.isInitialized = true;
        const port = this._worklet?.port;
        if (this.config.params.length) port?.postMessage({ type: 'setParams', values: this.config.params });
        for (const { type, note, velocity = 0 } of this.pendingNotes) {
          if (type === 'noteOn') this.noteOn(note, velocity);
          else port?.postMessage({ type, note });
        }
        this.pendingNotes = [];
      } else if (event.data.type === 'error') {
        console.error('AMB-1 error:', event.data.message);
      }
    };

    // The worklet resamples the engine's fixed 44.1 kHz to the context rate (Hermite, in the shim)
    this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
    this._worklet.connect(this.output);

    try {
      connectKeepalive(this._worklet, rawContext);
    } catch { /* keepalive failed */ }
  }

  applyConfig(config: Partial<Fm1AmbConfig>): void {
    const live = this._worklet && this.isInitialized ? this._worklet.port : null;
    if (config.followBpm !== undefined) this.config.followBpm = config.followBpm;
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
      this.pendingNotes.push({ type: 'noteOn', note, velocity: vel });
      return this;
    }
    this.noteOn(note, vel, time);
    return this;
  }

  /** Tempo is pushed before the note so the piece starts at the song's BPM */
  private noteOn(note: number, velocity: number, time?: number): void {
    const port = this._worklet?.port;
    if (!port) return;
    if (this.config.followBpm) {
      const tempo = fm1ambTempoFromBpm(useTransportStore.getState().bpm);
      if (tempo !== this.config.params[FM1AMB_P.tempo]) {
        this.config.params[FM1AMB_P.tempo] = tempo;
        port.postMessage({ type: 'setParam', index: FM1AMB_P.tempo, value: tempo });
      }
    }
    port.postMessage({ type: 'noteOn', note, velocity, time });
  }

  /** The panel's transport buttons; `on` for play and freeze */
  transport(action: Fm1AmbTransport, on = true): void {
    if (!this._worklet || !this.isInitialized) return;
    // no tracker note: in a silent app the master is out of the graph, and a rest in the piece would take it out again
    wakeMaster();
    if (action === 'play') holdMasterAwake(this, on);
    else if (action === 'panic') holdMasterAwake(this, false);
    this._worklet.port.postMessage({ type: 'transport', action, value: on ? 1 : 0 });
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (!this._worklet || !this.isInitialized) {
      if (frequency === undefined) this.pendingNotes = [];
      else this.pendingNotes.push({ type: 'noteOff', note: toMidi(frequency) });
      return this;
    }
    if (frequency !== undefined) {
      this._worklet.port.postMessage({ type: 'noteOff', note: toMidi(frequency), time });
    } else {
      holdMasterAwake(this, false);
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  /** `param` is the engine parameter index as a string; `value` is normalized 0..1 (an automation lane), scaled to
   * the parameter's integer range as the knob path (parameterRouter routeParamTableKnob) does */
  set(param: string, value: number): void {
    const index = Number(param);
    if (!Number.isInteger(index) || index < 0) return;
    void import('./fm1ambWasm').then((m) => m.loadFm1AmbWasmData()).then((d) => {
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
    holdMasterAwake(this, false);
    if (this._worklet) {
      endWorklet(this._worklet);
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}
