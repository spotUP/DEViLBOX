/**
 * TulleSynth.ts - Tulle grain synth (WASM) for DEViLBOX
 *
 * DSP: tulle-wasm/upstream/tulle.h, LOOM-8's grain engine, and its factory sample bank (sample.c, samples.h)
 * (github.com/charlesvestal/fm1-loom, MPL-2.0, Copyright (c) 2026 Charles Vestal), wrapped in
 * tulle-wasm/src/tulle_synth.c (5 voices, amp envelope, volume). Worklet: public/tulle/Tulle.worklet.js.
 * Integration pattern: LaceSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

/** Sample order = the upstream factory bank rows (sample.c, samples.h). Saved songs store the index. */
export const TULLE_SAMPLE_NAMES = [
  'Kick', 'Snare', 'Hi-Hat', 'Clap', 'Sweep', 'Piano', 'Upright', 'Strings', 'Brass', 'Flute', 'Orchestra Hit',
  'Vinyl', 'Classic Break', 'Heat Break', 'Choke Break', 'Ecstasy Break', 'Singing Bowl',
] as const;

export interface TulleConfig {
  sample: number;    // index into TULLE_SAMPLE_NAMES
  position: number;  // 0..1: where in the sample the grains read
  spray: number;     // 0..1: grain position and timing jitter
  scan: number;      // 0..1: the playhead moving on its own
  size: number;      // 0..1: grain length, 10..500 ms
  density: number;   // 0..1: grains a second, 2..60
  pitch: number;     // 0..1: random detune per grain, up to an octave
  width: number;     // 0..1: stereo spread
  shape: number;     // 0..1: grain window peak
  reverse: number;   // 0..1: share of grains played backwards
  attack: number;    // 0..1
  decay: number;     // 0..1
  sustain: number;   // 0..1
  release: number;   // 0..1
  volume: number;    // 0..1
  cutoff: number;    // 0..1: lp24 filter cutoff, 50 Hz..20 kHz, tracks the key
  resonance: number; // 0..1
  delaySend: number; // 0..1: send to the delay (upstream FX I)
  reverbSend: number; // 0..1: send to the reverb (upstream FX II)
}

/** Upstream tulle.py "tulle" preset, its 0..127 values scaled to 0..1 (tulle_synth.c DEFAULTS) */
export const DEFAULT_TULLE: TulleConfig = {
  sample: 16,
  position: 40 / 127,
  spray: 30 / 127,
  scan: 12 / 127,
  size: 80 / 127,
  density: 70 / 127,
  pitch: 0,
  width: 90 / 127,
  shape: 0,
  reverse: 0,
  attack: 60 / 127,
  decay: 90 / 127,
  sustain: 118 / 127,
  release: 90 / 127,
  volume: 100 / 127,
  cutoff: 110 / 127,
  resonance: 0,
  delaySend: 0,
  reverbSend: 40 / 127,
};

/** Index order = TP_* in tulle_synth.c */
export const TULLE_CONFIG_KEYS: (keyof TulleConfig)[] = [
  'sample', 'position', 'spray', 'scan', 'size', 'density', 'pitch', 'width', 'shape', 'reverse',
  'attack', 'decay', 'sustain', 'release', 'volume', 'cutoff', 'resonance', 'delaySend', 'reverbSend',
];
const CONFIG_KEYS = TULLE_CONFIG_KEYS;

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class TulleSynth implements DevilboxSynth {
  readonly name = 'TulleSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: TulleConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<TulleConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_TULLE, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!TulleSynth.isWorkletLoaded) {
        if (!TulleSynth.workletLoadPromise) {
          TulleSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}tulle/Tulle.worklet.js`);
        }
        await TulleSynth.workletLoadPromise;
        TulleSynth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}tulle/Tulle.wasm`),
        fetch(`${baseUrl}tulle/Tulle.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Tulle.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Tulle.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}tulle/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'tulle-processor', {
        outputChannelCount: [2],
        numberOfOutputs: 1,
      });

      this._worklet.port.onmessage = (event) => {
        if (event.data.type === 'ready') {
          this.isInitialized = true;
          this.sendAllParams();
          for (const { note, velocity } of this.pendingNotes) {
            this._worklet!.port.postMessage({ type: 'noteOn', note, velocity });
          }
          this.pendingNotes = [];
        } else if (event.data.type === 'error') {
          console.error('Tulle error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize TulleSynth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    CONFIG_KEYS.forEach((key, index) => {
      this._worklet?.port.postMessage({ type: 'setParam', index, value: this.config[key] });
    });
  }

  applyConfig(config: Partial<TulleConfig>): void {
    for (let i = 0; i < CONFIG_KEYS.length; i++) {
      const key = CONFIG_KEYS[i];
      const value = config[key];
      if (value === undefined || value === this.config[key]) continue;
      this.config[key] = value;
      if (this._worklet && this.isInitialized) {
        this._worklet.port.postMessage({ type: 'setParam', index: i, value });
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
      if (frequency !== undefined) {
        const note = toMidi(frequency);
        this.pendingNotes = this.pendingNotes.filter(p => p.note !== note);
      } else {
        this.pendingNotes = [];
      }
      return this;
    }
    if (frequency !== undefined) {
      this._worklet.port.postMessage({ type: 'noteOff', note: toMidi(frequency), time });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  set(param: string, value: number): void {
    if (CONFIG_KEYS.includes(param as keyof TulleConfig)) {
      this.applyConfig({ [param]: value } as Partial<TulleConfig>);
    }
  }

  get(param: string): number | undefined {
    return (this.config as unknown as Record<string, number | undefined>)[param];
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
