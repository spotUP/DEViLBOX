/**
 * RingsSynth.ts - Mutable Instruments Rings resonator (WASM) for DEViLBOX
 *
 * DSP: upstream Rings (rings-wasm/upstream, MIT, Emilie Gillet), wrapped in rings-wasm/src/rings_synth.cc.
 * Used as a synth: notes drive the STRUM and V/OCT inputs, the internal exciter excites the resonator,
 * polyphony 1, 2 or 4 like the module. 48 kHz DSP resampled to the context rate.
 * Worklet: public/rings/Rings.worklet.js. Integration pattern: PlaitsSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

/** Parameter indices, matching P_* in rings_synth.cc */
export const RingsParam = {
  STRUCTURE: 0,
  BRIGHTNESS: 1,
  DAMPING: 2,
  POSITION: 3,
  FREQUENCY: 4,
  MODEL: 5,
  POLYPHONY: 6,
  FX: 7,
  VOLUME: 8,
} as const;

/**
 * Resonator models in upstream ResonatorModel order (rings/dsp/part.h), then the Disastrous Peace
 * easter egg (StringSynthPart) at index 6.
 */
export const RINGS_MODEL_NAMES = [
  'Modal Resonator', 'Sympathetic Strings', 'Modulated Inharmonic String', 'Two-Operator FM Voice',
  'Sympathetic Strings Quantized', 'String and Reverb', 'Disastrous Peace',
] as const;

/** Polyphony button settings (index = config value). */
export const RINGS_POLYPHONY_NAMES = ['1 Voice', '2 Voices', '4 Voices'] as const;

/** Disastrous Peace effects in upstream FxType order (rings/dsp/string_synth_part.h). */
export const RINGS_FX_NAMES = ['Formant', 'Chorus', 'Reverb', 'Formant 2', 'Ensemble', 'Reverb 2'] as const;

export interface RingsConfig {
  structure: number;     // 0..1
  brightness: number;    // 0..1
  damping: number;       // 0..1
  position: number;      // 0..1
  frequency: number;     // 0..1: tonic, -30..+30 semitones, 0.5 = played note
  model: number;         // 0..6, index into RINGS_MODEL_NAMES
  polyphony: number;     // 0..2, index into RINGS_POLYPHONY_NAMES
  fx: number;            // 0..5, Disastrous Peace effect
  volume: number;        // 0..1
}

export const DEFAULT_RINGS: RingsConfig = {
  structure: 0.25, brightness: 0.5, damping: 0.5, position: 0.3, frequency: 0.5,
  model: 0, polyphony: 0, fx: 0, volume: 0.8,
};

/** Index order = RingsParam */
export const RINGS_CONFIG_KEYS: (keyof RingsConfig)[] = [
  'structure', 'brightness', 'damping', 'position', 'frequency', 'model', 'polyphony', 'fx', 'volume',
];

/** Frequency knob text: semitones around the played note. */
export const ringsFrequencyLabel = (v: number): string => {
  const s = Math.round(v * 60) - 30;
  return s > 0 ? `+${s} st` : `${s} st`;
};


const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class RingsSynth implements DevilboxSynth {
  readonly name = 'RingsSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: RingsConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<RingsConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_RINGS, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!RingsSynth.isWorkletLoaded) {
        if (!RingsSynth.workletLoadPromise) {
          RingsSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}rings/Rings.worklet.js`);
        }
        await RingsSynth.workletLoadPromise;
        RingsSynth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}rings/Rings.wasm`),
        fetch(`${baseUrl}rings/Rings.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Rings.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Rings.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}rings/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'rings-processor', {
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
          console.error('Rings error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize RingsSynth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    RINGS_CONFIG_KEYS.forEach((key, index) => {
      this._worklet?.port.postMessage({ type: 'setParam', index, value: this.config[key] });
    });
  }

  applyConfig(config: Partial<RingsConfig>): void {
    for (let i = 0; i < RINGS_CONFIG_KEYS.length; i++) {
      const key = RINGS_CONFIG_KEYS[i];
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
    if (RINGS_CONFIG_KEYS.includes(param as keyof RingsConfig)) {
      this.applyConfig({ [param]: value } as Partial<RingsConfig>);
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
