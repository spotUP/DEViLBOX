/**
 * ChordismSynth.ts - Chordism chord synth (WASM) for DEViLBOX
 *
 * DSP: chordism-wasm (Charles Vestal's fm1-chordism, MPL-2.0), wrapped by chordism-wasm/src/chordism_shim.c.
 * Worklet: public/chordism/Chordism.worklet.js. Integration pattern: BraidsSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { CHORDISM_PARAMS, DEFAULT_CHORDISM, clampChordismParam, type ChordismConfig } from './chordismParams';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

/** Full vector, defaults filling any index an older save lacks */
const normalizeParams = (params: readonly number[] | undefined): number[] =>
  CHORDISM_PARAMS.map((d, i) => (params && Number.isFinite(params[i]) ? clampChordismParam(i, params[i]) : d.def));

export class ChordismSynth implements DevilboxSynth {
  readonly name = 'ChordismSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private params: number[];
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<ChordismConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.params = normalizeParams(config.params ?? DEFAULT_CHORDISM.params);
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    if (!ChordismSynth.isWorkletLoaded) {
      if (!ChordismSynth.workletLoadPromise) {
        ChordismSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}chordism/Chordism.worklet.js`);
      }
      await ChordismSynth.workletLoadPromise;
      ChordismSynth.isWorkletLoaded = true;
    }

    const [wasmResponse, jsResponse] = await Promise.all([
      fetch(`${baseUrl}chordism/Chordism.wasm`),
      fetch(`${baseUrl}chordism/Chordism.js`),
    ]);
    if (!wasmResponse.ok) throw new Error(`Failed to load Chordism.wasm: ${wasmResponse.status}`);
    if (!jsResponse.ok) throw new Error(`Failed to load Chordism.js: ${jsResponse.status}`);
    const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

    // The worklet scope has no URL; Emscripten only needs it to exist
    const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
    const jsCode = urlPolyfill + jsCodeRaw;

    this._worklet = new AudioWorkletNode(rawContext, 'chordism-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this._worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.isInitialized = true;
        this._worklet?.port.postMessage({ type: 'setParams', values: this.params });
        for (const { note, velocity } of this.pendingNotes) {
          this._worklet?.port.postMessage({ type: 'noteOn', note, velocity });
        }
        this.pendingNotes = [];
      } else if (event.data.type === 'error') {
        console.error('Chordism error:', event.data.message);
      }
    };

    this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
    this._worklet.connect(this.output);

    try {
      connectKeepalive(this._worklet, rawContext);
    } catch { /* keepalive failed */ }
  }

  applyConfig(config: Partial<ChordismConfig>): void {
    if (!config.params) return;
    const next = normalizeParams(config.params);
    for (let i = 0; i < next.length; i++) {
      if (next[i] === this.params[i]) continue;
      this.params[i] = next[i];
      if (this._worklet && this.isInitialized) {
        this._worklet.port.postMessage({ type: 'setParam', index: i, value: next[i] });
      }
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
      // Drop pending notes so a noteOff before init leaves no stuck note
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

  /** Polyphonic pressure (aftertouch) 0..127 for a sounding note; dropped before init (nothing sounds yet) */
  pressure(frequency: number | string, value: number): this {
    if (this._worklet && this.isInitialized) {
      this._worklet.port.postMessage({ type: 'pressure', note: toMidi(frequency), value: Math.max(0, Math.min(127, Math.round(value))) });
    }
    return this;
  }

  /** `param` is a table key (e.g. 'filter_cutoff'), value in engine integers */
  set(param: string, value: number): void {
    const index = CHORDISM_PARAMS.findIndex(d => d.key === param);
    if (index < 0) return;
    const next = [...this.params];
    next[index] = value;
    this.applyConfig({ params: next });
  }

  get(param: string): number | undefined {
    const index = CHORDISM_PARAMS.findIndex(d => d.key === param);
    return index < 0 ? undefined : this.params[index];
  }

  dispose(): void {
    if (this._worklet) {
      this._worklet.port.postMessage({ type: 'dispose' });
      this._worklet.disconnect();
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}
