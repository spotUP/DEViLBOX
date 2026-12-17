/**
 * ElementsSynth.ts - Mutable Instruments Elements modal synthesis voice (WASM) for DEViLBOX
 *
 * DSP: upstream Elements (elements-wasm/upstream, MIT, Emilie Gillet), wrapped in
 * elements-wasm/src/elements_synth.cc (one voice like the module, notes drive GATE, NOTE and STRENGTH,
 * 32 kHz DSP resampled to the context rate). Worklet: public/elements/Elements.worklet.js.
 * Integration pattern: PlaitsSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

/** Parameter indices, matching P_* in elements_synth.cc */
export const ElementsParam = {
  CONTOUR: 0,
  BOW: 1,
  BLOW: 2,
  STRIKE: 3,
  BOW_TIMBRE: 4,
  FLOW: 5,
  BLOW_TIMBRE: 6,
  MALLET: 7,
  STRIKE_TIMBRE: 8,
  COARSE: 9,
  FINE: 10,
  GEOMETRY: 11,
  BRIGHTNESS: 12,
  DAMPING: 13,
  POSITION: 14,
  SPACE: 15,
  MODEL: 16,
  VOLUME: 17,
  BOW_TIMBRE_AMOUNT: 18,
  FLOW_AMOUNT: 19,
  BLOW_TIMBRE_AMOUNT: 20,
  MALLET_AMOUNT: 21,
  STRIKE_TIMBRE_AMOUNT: 22,
  FM_AMOUNT: 23,
  GEOMETRY_AMOUNT: 24,
  BRIGHTNESS_AMOUNT: 25,
  DAMPING_AMOUNT: 26,
  POSITION_AMOUNT: 27,
  SPACE_AMOUNT: 28,
  FM_SOURCE: 29,
  STRENGTH_SOURCE: 30,
  BOW_TIMBRE_SOURCE: 31,
  FLOW_SOURCE: 32,
  BLOW_TIMBRE_SOURCE: 33,
  MALLET_SOURCE: 34,
  STRIKE_TIMBRE_SOURCE: 35,
  GEOMETRY_SOURCE: 36,
  BRIGHTNESS_SOURCE: 37,
  DAMPING_SOURCE: 38,
  POSITION_SOURCE: 39,
  SPACE_SOURCE: 40,
  LFO_RATE: 41,
  MODULATION_DEPTH: 42,
  EASTER_EGG: 43,
} as const;

/** Resonator models in upstream ResonatorModel order (elements/dsp/voice.h). */
export const ELEMENTS_MODEL_NAMES = ['Modal Resonator', 'String', 'Strings'] as const;

/** What feeds a CV jack (index = source), the same four as the Plaits bridge. */
export const ELEMENTS_SOURCE_NAMES = ['Unpatched', 'Velocity', 'Low Frequency Oscillator', 'Random per Note'] as const;

export interface ElementsConfig {
  contour: number;       // 0..1: envelope shape, AD to AR (Contour pot)
  bow: number;           // 0..1: bow exciter level
  blow: number;          // 0..1: blow exciter level
  strike: number;        // 0..1: strike exciter level
  bowTimbre: number;     // 0..1
  flow: number;          // 0..1: blow air flow (meta parameter)
  blowTimbre: number;    // 0..1
  mallet: number;        // 0..1: strike mallet / sample (meta parameter)
  strikeTimbre: number;  // 0..1
  coarse: number;        // 0..1: -30..+30 semitones, 0.5 = played note
  fine: number;          // 0..1: -2..+2 semitones, quadratic around noon (cv_scaler.cc)
  geometry: number;      // 0..1: resonator structure
  brightness: number;    // 0..1
  damping: number;       // 0..1
  position: number;      // 0..1: excitation position
  space: number;         // 0..1: stereo width, reverb above half
  model: number;         // 0..2, index into ELEMENTS_MODEL_NAMES
  volume: number;        // 0..1
  // The 11 attenuverters: 0..1, 0.5 = zero, quadratic (FM quartic) either way
  bowTimbreAmount: number;
  flowAmount: number;
  blowTimbreAmount: number;
  malletAmount: number;
  strikeTimbreAmount: number;
  fmAmount: number;
  geometryAmount: number;
  brightnessAmount: number;
  dampingAmount: number;
  positionAmount: number;
  spaceAmount: number;
  // What is patched into each CV jack: index into ELEMENTS_SOURCE_NAMES
  fmSource: number;
  strengthSource: number;   // unpatched = full strength, as on the module
  bowTimbreSource: number;
  flowSource: number;
  blowTimbreSource: number;
  malletSource: number;
  strikeTimbreSource: number;
  geometrySource: number;
  brightnessSource: number;
  dampingSource: number;
  positionSource: number;
  spaceSource: number;
  lfoRate: number;          // 0..1: 0.05 Hz * 2^(rate * 10)
  modulationDepth: number;  // 0..1: level of every jack source
  easterEgg: number;        // 0 or 1: the hidden Ominous Voice mode (ui.cc)
}

export type ElementsParamKey = keyof ElementsConfig;

export const DEFAULT_ELEMENTS: ElementsConfig = {
  contour: 0.5, bow: 0, blow: 0, strike: 0.8, bowTimbre: 0.5, flow: 0.5, blowTimbre: 0.5, mallet: 0.5,
  strikeTimbre: 0.5, coarse: 0.5, fine: 0.5, geometry: 0.4, brightness: 0.5, damping: 0.6, position: 0.3,
  space: 0.3, model: 0, volume: 0.8,
  bowTimbreAmount: 0.5, flowAmount: 0.5, blowTimbreAmount: 0.5, malletAmount: 0.5, strikeTimbreAmount: 0.5,
  fmAmount: 0.5, geometryAmount: 0.5, brightnessAmount: 0.5, dampingAmount: 0.5, positionAmount: 0.5, spaceAmount: 0.5,
  fmSource: 0, strengthSource: 1, bowTimbreSource: 0, flowSource: 0, blowTimbreSource: 0, malletSource: 0,
  strikeTimbreSource: 0, geometrySource: 0, brightnessSource: 0, dampingSource: 0, positionSource: 0, spaceSource: 0,
  lfoRate: 0.5, modulationDepth: 0.5, easterEgg: 0,
};

/** Index order = ElementsParam */
export const ELEMENTS_CONFIG_KEYS: (keyof ElementsConfig)[] = [
  'contour', 'bow', 'blow', 'strike', 'bowTimbre', 'flow', 'blowTimbre', 'mallet', 'strikeTimbre',
  'coarse', 'fine', 'geometry', 'brightness', 'damping', 'position', 'space', 'model', 'volume',
  'bowTimbreAmount', 'flowAmount', 'blowTimbreAmount', 'malletAmount', 'strikeTimbreAmount',
  'fmAmount', 'geometryAmount', 'brightnessAmount', 'dampingAmount', 'positionAmount', 'spaceAmount',
  'fmSource', 'strengthSource', 'bowTimbreSource', 'flowSource', 'blowTimbreSource', 'malletSource',
  'strikeTimbreSource', 'geometrySource', 'brightnessSource', 'dampingSource', 'positionSource', 'spaceSource',
  'lfoRate', 'modulationDepth', 'easterEgg',
];

/** The keys that hold an index, with their highest value; every other key is 0..1. */
export const ELEMENTS_STEPPED_MAX: Partial<Record<ElementsParamKey, number>> = {
  model: ELEMENTS_MODEL_NAMES.length - 1,
  easterEgg: 1,
  ...Object.fromEntries(ELEMENTS_CONFIG_KEYS.filter(k => k.endsWith('Source')).map(k => [k, ELEMENTS_SOURCE_NAMES.length - 1])),
};

/** Fine knob text (cv_scaler.cc: quadratic, +/-2 semitones). */
export const elementsFineLabel = (v: number): string => {
  const x = v * 2 - 1;
  const cents = Math.round(Math.sign(x) * x * x * 200);
  return cents > 0 ? `+${cents} ct` : `${cents} ct`;
};

/** Attenuverter text: quadratic around noon (cv_scaler.cc), the FM one quartic. */
export const elementsAmountLabel = (v: number, power = 2): string => {
  const x = v * 2 - 1;
  const pct = Math.round(Math.sign(x) * Math.abs(x) ** power * 100);
  return pct > 0 ? `+${pct}%` : `${pct}%`;
};

/** Low frequency oscillator rate text (bridge law: 0.05 Hz * 2^(rate * 10)). */
export const elementsLfoRateLabel = (v: number): string => {
  const hz = 0.05 * 2 ** (v * 10);
  return hz < 10 ? `${hz.toFixed(2)} Hz` : `${hz.toFixed(1)} Hz`;
};

/** The three panel lights, 0..1 (ui.cc: gate in the PLAY button, exciter level, resonator level). */
export interface ElementsLeds { gate: number; exciter: number; resonator: number }

/** Coarse knob text: semitones around the played note. */
export const elementsCoarseLabel = (v: number): string => {
  const s = Math.round(v * 60) - 30;
  return s > 0 ? `+${s} st` : `${s} st`;
};


const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class ElementsSynth implements DevilboxSynth {
  readonly name = 'ElementsSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: ElementsConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];
  /** Set by the faceplate to light its LEDs; the worklet reports changes about 20 times a second. */
  onLeds: ((leds: ElementsLeds) => void) | null = null;

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<ElementsConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_ELEMENTS, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!ElementsSynth.isWorkletLoaded) {
        if (!ElementsSynth.workletLoadPromise) {
          ElementsSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}elements/Elements.worklet.js`);
        }
        await ElementsSynth.workletLoadPromise;
        ElementsSynth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}elements/Elements.wasm`),
        fetch(`${baseUrl}elements/Elements.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Elements.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Elements.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}elements/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'elements-processor', {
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
        } else if (event.data.type === 'leds') {
          this.onLeds?.(event.data as ElementsLeds);
        } else if (event.data.type === 'error') {
          console.error('Elements error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize ElementsSynth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    ELEMENTS_CONFIG_KEYS.forEach((key, index) => {
      this._worklet?.port.postMessage({ type: 'setParam', index, value: this.config[key] });
    });
  }

  applyConfig(config: Partial<ElementsConfig>): void {
    for (let i = 0; i < ELEMENTS_CONFIG_KEYS.length; i++) {
      const key = ELEMENTS_CONFIG_KEYS[i];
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
    if (ELEMENTS_CONFIG_KEYS.includes(param as keyof ElementsConfig)) {
      this.applyConfig({ [param]: value } as Partial<ElementsConfig>);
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
