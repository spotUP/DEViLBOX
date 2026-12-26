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
import { useTransportStore } from '@/stores/useTransportStore';
import { DEFAULT_KWASUB, type KWasubConfig } from './kwasubParams';
import { endWorklet } from '@engine/audio/endWorklet';
import { wakeMaster } from '@engine/audio/masterIdle';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class KWasubSynth implements DevilboxSynth {
  readonly name = 'KWasubSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: KWasubConfig;
  private isInitialized = false;
  private disposed = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number } | { type: 'commands'; words: number[] }> = [];
  /** The panel's sequencer was stopped from outside the panel (the tracker's Stop, dispose) */
  onPanelStopped: (() => void) | null = null;
  private currentNote = 60;
  /** A tracker effect left the pitch away from its note. */
  private _slid = false;
  private unsubBpm: (() => void) | null = null;


  private _initPromise: Promise<void>;

  constructor(config: Partial<KWasubConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_KWASUB, ...config, params: [...(config.params ?? [])] };
    // Host tempo drives the firmware's synced LFOs and delay: follow live changes, as DubBus/PatternScheduler do
    this.unsubBpm = useTransportStore.subscribe((state, prev) => {
      if (state.bpm !== prev.bpm) this.sendBpm(state.bpm);
    });
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    await addWorkletModuleOnce(rawContext, `${baseUrl}kwasub/KWasub.worklet.js`);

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
        this.sendBpm(useTransportStore.getState().bpm);
        if (this.config.params.length) port?.postMessage({ type: 'setParams', values: this.config.params });
        for (const message of this.pendingNotes) port?.postMessage(message);
        this.pendingNotes = [];
      } else if (event.data.type === 'stopped') {
        this.onPanelStopped?.();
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

  /** What the hardware panel did, as the words KWasubUi.commands() hands out */
  panelCommands(words: number[]): void {
    if (!words.length || this.disposed) return;
    wakeMaster(); // the panel's PLAY keys no note: in a silent app the master is out of the graph
    if (this._worklet && this.isInitialized) this._worklet.port.postMessage({ type: 'commands', words });
    else this.pendingNotes.push({ type: 'commands', words });
  }

  private sendBpm(bpm: number): void {
    if (this._worklet && this.isInitialized) this._worklet.port.postMessage({ type: 'setBpm', bpm });
  }

  /** value -1..1 over the firmware's 14-bit bend word (centre 8192) */
  pitchBend(value: number): void {
    const v14 = Math.round(8192 + Math.max(-1, Math.min(1, value)) * 8191);
    if (this._worklet && this.isInitialized) this._worklet.port.postMessage({ type: 'pitchBend', value: v14 });
  }

  /** Tracker slides and arpeggio, counted from the note of their own channel; the hand wheel stays where it is. */
  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (hz <= 0) return;
    this.sendSlide(12 * Math.log2(hz / (noteHz ?? 440 * Math.pow(2, (this.currentNote - 69) / 12))));
  }

  private sendSlide(semitones: number): void {
    if (!this._worklet || !this.isInitialized) return;
    this._slid = semitones !== 0;
    this._worklet.port.postMessage({ type: 'slide', semitones });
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
    this.currentNote = note;
    // One bend for every channel: a slide left behind must not detune this note
    if (this._slid) this.sendSlide(0);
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
    this.onPanelStopped?.();
    this.onPanelStopped = null;
    this.unsubBpm?.();
    this.unsubBpm = null;
    if (this._worklet) {
      endWorklet(this._worklet);
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}
