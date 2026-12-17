/**
 * LaceSynth.ts - Lace modal resonator (WASM) for DEViLBOX
 *
 * DSP: lace-wasm/upstream/lace.h, LOOM-8's modal resonator (github.com/charlesvestal/fm1-loom, MPL-2.0,
 * Copyright (c) 2026 Charles Vestal), wrapped in lace-wasm/src/lace_synth.c (5 voices, amp envelope, lp24 filter,
 * volume, delay and reverb sends).
 * Worklet: public/lace/Lace.worklet.js. Integration pattern: BraidsSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

/** Material order = lace.h LC_LRATIO rows. Saved songs store the index. */
export const LACE_MATERIAL_NAMES = [
  'Bar', 'Marimba', 'Church Bell', 'Glass', 'Plate', 'String', 'Wood', 'Gong', 'Singing Bowl',
] as const;

/** Exciter order = lace.h LX_* */
export const LACE_EXCITER_NAMES = ['Mallet', 'Noise', 'Bow'] as const;

/** Filter type order = synth.c FT_* (TP_FTYPE) */
export const LACE_FILTER_TYPE_NAMES = ['Low Pass 24', 'Ladder', 'Low Pass 12', 'High Pass 12', 'Band Pass 12', 'Off'] as const;

/** Voice mode order = synth.c TP_MODE */
export const LACE_MODE_NAMES = ['Poly', 'Mono', 'Legato', 'Retrigger'] as const;

/** Octave index 0..4 = -2..+2 (synth.c TP_OCT) */
export const LACE_OCTAVE_NAMES = ['-2', '-1', '0', '+1', '+2'] as const;

export interface LaceConfig {
  material: number;  // index into LACE_MATERIAL_NAMES
  bright: number;    // 0..1
  damp: number;      // 0..1
  position: number;  // 0..1
  exciter: number;   // index into LACE_EXCITER_NAMES
  stretch: number;   // 0..1, 0.5 = the material's own spacing
  spread: number;    // 0..1
  hardness: number;  // 0..1
  attack: number;    // 0..1
  decay: number;     // 0..1
  sustain: number;   // 0..1
  release: number;   // 0..1
  volume: number;    // 0..1
  cutoff: number;    // 0..1: lp24 filter cutoff, 50 Hz..20 kHz, tracks the key
  resonance: number; // 0..1
  delaySend: number; // 0..1: send to the delay (upstream FX I)
  reverbSend: number; // 0..1: send to the reverb (upstream FX II)
  filterType: number; // index into LACE_FILTER_TYPE_NAMES
  filterEnv: number;  // 0..1, 0.5 (64/127) = none, bipolar +-6 octaves
  filterAttack: number;  // 0..1
  filterDecay: number;   // 0..1
  filterSustain: number; // 0..1
  filterRelease: number; // 0..1
  keytrack: number;   // 0..1
  pan: number;        // 0..1, 64/127 = centre
  octave: number;     // index into LACE_OCTAVE_NAMES, 2 = no shift
  lowCut: number;     // 0..1, 0 = off
  mode: number;       // index into LACE_MODE_NAMES
  glide: number;      // 0..1, mono modes only
}

/** Upstream lace.py "lace" preset, its 0..127 values scaled to 0..1 (lace_synth.c DEFAULTS) */
export const DEFAULT_LACE: LaceConfig = {
  material: 0,
  bright: 64 / 127,
  damp: 50 / 127,
  position: 30 / 127,
  exciter: 0,
  stretch: 64 / 127,
  spread: 64 / 127,
  hardness: 80 / 127,
  attack: 0,
  decay: 64 / 127,
  sustain: 1,
  release: 90 / 127,
  volume: 110 / 127,
  cutoff: 1,
  resonance: 0,
  delaySend: 0,
  reverbSend: 30 / 127,
  filterType: 0,
  filterEnv: 64 / 127,
  filterAttack: 0,
  filterDecay: 60 / 127,
  filterSustain: 0,
  filterRelease: 40 / 127,
  keytrack: 64 / 127,
  pan: 64 / 127,
  octave: 2,
  lowCut: 0,
  mode: 0,
  glide: 0,
};

/** Index order = LP_* in lace_synth.c */
export const LACE_CONFIG_KEYS: (keyof LaceConfig)[] = [
  'material', 'bright', 'damp', 'position', 'exciter', 'stretch', 'spread', 'hardness',
  'attack', 'decay', 'sustain', 'release', 'volume', 'cutoff', 'resonance', 'delaySend', 'reverbSend',
  'filterType', 'filterEnv', 'filterAttack', 'filterDecay', 'filterSustain', 'filterRelease', 'keytrack', 'pan',
  'octave', 'lowCut', 'mode', 'glide',
];
const CONFIG_KEYS = LACE_CONFIG_KEYS;

/** The stepped keys and their top index (MIDI maps 0..1 onto 0..max) */
export const LACE_STEPPED_MAX: Partial<Record<keyof LaceConfig, number>> = {
  material: LACE_MATERIAL_NAMES.length - 1,
  exciter: LACE_EXCITER_NAMES.length - 1,
  filterType: LACE_FILTER_TYPE_NAMES.length - 1,
  octave: LACE_OCTAVE_NAMES.length - 1,
  mode: LACE_MODE_NAMES.length - 1,
};

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class LaceSynth implements DevilboxSynth {
  readonly name = 'LaceSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: LaceConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<LaceConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_LACE, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!LaceSynth.isWorkletLoaded) {
        if (!LaceSynth.workletLoadPromise) {
          LaceSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}lace/Lace.worklet.js`);
        }
        await LaceSynth.workletLoadPromise;
        LaceSynth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}lace/Lace.wasm`),
        fetch(`${baseUrl}lace/Lace.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Lace.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Lace.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}lace/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'lace-processor', {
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
          console.error('Lace error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize LaceSynth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    CONFIG_KEYS.forEach((key, index) => {
      this._worklet?.port.postMessage({ type: 'setParam', index, value: this.config[key] });
    });
  }

  applyConfig(config: Partial<LaceConfig>): void {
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
    if (CONFIG_KEYS.includes(param as keyof LaceConfig)) {
      this.applyConfig({ [param]: value } as Partial<LaceConfig>);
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
