/**
 * RingsSynth.ts - Mutable Instruments Rings resonator (WASM) for DEViLBOX
 *
 * DSP: upstream Rings (rings-wasm/upstream, MIT, Emilie Gillet), wrapped in rings-wasm/src/rings_synth.cc.
 * Used as a synth: notes drive the STRUM and V/OCT inputs, the internal exciter excites the resonator,
 * polyphony 1, 2 or 4 like the module (3 is its hidden long-press setting). The five attenuverters, the CV jacks
 * (fed by internal sources), and the STRUM, V/OCT and EVEN jack normalling are modelled in the bridge.
 * Control inventory: thoughts/shared/research/rings-parameter-audit-2026-12-17.md. 48 kHz DSP resampled to the context rate.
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
  FREQUENCY_AMOUNT: 9,
  STRUCTURE_AMOUNT: 10,
  BRIGHTNESS_AMOUNT: 11,
  DAMPING_AMOUNT: 12,
  POSITION_AMOUNT: 13,
  FREQUENCY_SOURCE: 14,
  STRUCTURE_SOURCE: 15,
  BRIGHTNESS_SOURCE: 16,
  DAMPING_SOURCE: 17,
  POSITION_SOURCE: 18,
  LFO_RATE: 19,
  MODULATION_DEPTH: 20,
  STRUM_PATCHED: 21,
  NOTE_PATCHED: 22,
  EVEN_PATCHED: 23,
} as const;

/**
 * Resonator models in upstream ResonatorModel order (rings/dsp/part.h), then the Disastrous Peace
 * easter egg (StringSynthPart) at index 6.
 */
export const RINGS_MODEL_NAMES = [
  'Modal Resonator', 'Sympathetic Strings', 'Modulated Inharmonic String', 'Two-Operator FM Voice',
  'Sympathetic Strings Quantized', 'String and Reverb', 'Disastrous Peace',
] as const;

/** Polyphony settings (index = config value). The button cycles the first three; 3 voices is the module's long-press setting. */
export const RINGS_POLYPHONY_NAMES = ['1 Voice', '2 Voices', '4 Voices', '3 Voices'] as const;
/** Voice count per polyphony index. */
export const RINGS_POLYPHONY_VOICES = [1, 2, 4, 3] as const;

/** What feeds a CV jack (index = config value); nothing on the module is patched until one is chosen. */
export const RINGS_SOURCE_NAMES = ['Unpatched', 'Velocity', 'Low Frequency Oscillator', 'Random per Note'] as const;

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
  // Attenuverters, 0..1 with 0.5 = zero (cv_scaler.cc laws, gain up to 3.3 either way)
  frequencyAmount: number;
  structureAmount: number;
  brightnessAmount: number;
  dampingAmount: number;
  positionAmount: number;
  // CV jack sources, index into RINGS_SOURCE_NAMES
  frequencySource: number;
  structureSource: number;
  brightnessSource: number;
  dampingSource: number;
  positionSource: number;
  lfoRate: number;         // 0..1: 0.05 Hz .. 51 Hz
  modulationDepth: number; // 0..1: level of every jack source
  strumPatched: number;    // 1: each note strums; 0: the module strums on a note change
  notePatched: number;     // 1: notes set the pitch; 0: the Frequency knob alone, unquantized
  evenPatched: number;     // 1: Odd left, Even right; 0: both outputs summed on Odd
}

export const DEFAULT_RINGS: RingsConfig = {
  structure: 0.25, brightness: 0.5, damping: 0.5, position: 0.3, frequency: 0.5,
  model: 0, polyphony: 0, fx: 0, volume: 0.8,
  frequencyAmount: 0.5, structureAmount: 0.5, brightnessAmount: 0.5, dampingAmount: 0.5, positionAmount: 0.5,
  frequencySource: 0, structureSource: 0, brightnessSource: 0, dampingSource: 0, positionSource: 0,
  lfoRate: 0.4, modulationDepth: 1,
  strumPatched: 1, notePatched: 1, evenPatched: 1,
};

/** Index order = RingsParam */
export const RINGS_CONFIG_KEYS: (keyof RingsConfig)[] = [
  'structure', 'brightness', 'damping', 'position', 'frequency', 'model', 'polyphony', 'fx', 'volume',
  'frequencyAmount', 'structureAmount', 'brightnessAmount', 'dampingAmount', 'positionAmount',
  'frequencySource', 'structureSource', 'brightnessSource', 'dampingSource', 'positionSource',
  'lfoRate', 'modulationDepth', 'strumPatched', 'notePatched', 'evenPatched',
];

export type RingsParamKey = keyof RingsConfig;

/** Stepped keys and their highest index; every other key is a 0..1 knob. Single source for the MIDI route. */
export const RINGS_STEPPED_MAX: Partial<Record<RingsParamKey, number>> = {
  model: RINGS_MODEL_NAMES.length - 1, polyphony: RINGS_POLYPHONY_NAMES.length - 1, fx: RINGS_FX_NAMES.length - 1,
  frequencySource: 3, structureSource: 3, brightnessSource: 3, dampingSource: 3, positionSource: 3,
  strumPatched: 1, notePatched: 1, evenPatched: 1,
};

/** cv_scaler.cc attenuverter law: pot 0..1 to a signed gain of up to 3.3 (quartic for Frequency, quadratic for the rest). */
export const ringsAttenuverterGain = (pot: number, quartic = false): number => {
  const v = pot - 0.5;
  const v2 = v * v * 4;
  return Math.sign(v) * (quartic ? v2 * v2 : v2) * 3.3;
};
export const ringsAmountLabel = (v: number): string => `${ringsAttenuverterGain(v) >= 0 ? '+' : ''}${ringsAttenuverterGain(v).toFixed(2)}x`;
export const ringsFrequencyAmountLabel = (v: number): string => {
  const st = ringsAttenuverterGain(v, true) * 48;
  return `${st >= 0 ? '+' : ''}${st.toFixed(1)} st`;
};
/** Low frequency oscillator rate in Hz, as rings_synth.cc: 0.05 * 2^(10 v). */
export const ringsLfoRateHz = (v: number): number => 0.05 * 2 ** (10 * v);
export const ringsLfoRateLabel = (v: number): string => {
  const hz = ringsLfoRateHz(v);
  return hz < 10 ? `${hz.toFixed(2)} Hz` : `${hz.toFixed(1)} Hz`;
};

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
