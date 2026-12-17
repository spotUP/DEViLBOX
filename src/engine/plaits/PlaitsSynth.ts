/**
 * PlaitsSynth.ts - Mutable Instruments Plaits macro-oscillator (WASM) for DEViLBOX
 *
 * DSP: upstream Plaits 1.2 (plaits-wasm/upstream, MIT, Emilie Gillet), all 24 engines, wrapped in
 * plaits-wasm/src/plaits_synth.cc (4 voices, note-driven TRIG/LEVEL jacks, release fade, volume).
 * The Frequency knob follows the module's octave range setting (ui.cc). The MODEL, FM, HARMONICS, TIMBRE and
 * MORPH jacks take an internal source each (velocity, low frequency oscillator, random per note).
 * Audit of module against DEViLBOX: thoughts/shared/research/plaits-parameter-audit-2026-12-17.md.
 * Worklet: public/plaits/Plaits.worklet.js. Integration pattern: BraidsSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { plaitsSpeechRecords } from './plaitsSpeechText';

/** Parameter indices, matching PP_* in plaits_synth.cc */
export const PlaitsParam = {
  ENGINE: 0,
  HARMONICS: 1,
  TIMBRE: 2,
  MORPH: 3,
  FREQUENCY: 4,
  FM_AMOUNT: 5,
  TIMBRE_AMOUNT: 6,
  MORPH_AMOUNT: 7,
  DECAY: 8,
  LPG_COLOUR: 9,
  TRIGGER_PATCHED: 10,
  LEVEL_PATCHED: 11,
  AUX_MIX: 12,
  VOLUME: 13,
  RELEASE: 14,
  OCTAVE: 15,
  MODEL_SOURCE: 16,
  FM_SOURCE: 17,
  HARMONICS_SOURCE: 18,
  TIMBRE_SOURCE: 19,
  MORPH_SOURCE: 20,
  LFO_RATE: 21,
  MODULATION_DEPTH: 22,
} as const;

/**
 * Engine names in upstream voice.cc RegisterInstance order (the stored index). On the module the engine
 * index is bank * 8 + row: bank 0 = the Plaits 1.2 engines (orange LEDs), 1 = original green bank, 2 = red bank.
 */
export const PLAITS_ENGINE_NAMES = [
  'Classic Waveshapes with Filter', 'Phase Distortion', 'Six-Op FM 1', 'Six-Op FM 2', 'Six-Op FM 3',
  'Wave Terrain', 'String Machine', 'Chiptune',
  'Virtual Analog', 'Waveshaping', 'Two-Operator FM', 'Granular Formant', 'Harmonic', 'Wavetable', 'Chords', 'Speech',
  'Granular Cloud', 'Filtered Noise', 'Particle Noise', 'Inharmonic String', 'Modal Resonator',
  'Analog Bass Drum', 'Analog Snare Drum', 'Analog Hi-Hat',
] as const;

/** Bank names in engine-index order (index / 8). */
export const PLAITS_BANK_NAMES = ['Plaits 1.2 Bank', 'Pitched Bank', 'Noise and Percussion Bank'] as const;

/** What HARMONICS, TIMBRE and MORPH do per engine (Plaits manual). */
export const PLAITS_ENGINE_CONTROLS: readonly (readonly [string, string, string])[] = [
  ['Resonance and Filter Mode', 'Filter Cutoff', 'Waveshape and Sub Oscillator'],
  ['Distortion Frequency', 'Distortion Amount', 'Distortion Asymmetry'],
  ['Patch Select', 'Modulation Index', 'Envelope and Filter Time'],
  ['Patch Select', 'Modulation Index', 'Envelope and Filter Time'],
  ['Patch Select', 'Modulation Index', 'Envelope and Filter Time'],
  ['Terrain', 'Path Radius', 'Path Offset'],
  ['Chord', 'Chorus and Filter', 'Waveform'],
  ['Chord', 'Arpeggio or Chord Inversion', 'Pulse Width and Envelope'],
  ['Detuning', 'Square Shape', 'Saw Shape'],
  ['Waveshaper Waveform', 'Wavefolder Amount', 'Waveform Asymmetry'],
  ['Frequency Ratio', 'Modulation Index', 'Feedback'],
  ['Formant Ratio', 'Formant Frequency', 'Formant Width'],
  ['Harmonic Bump Width', 'Bump Frequency', 'Peaky to Flat'],
  ['Wavetable Bank', 'Row Index', 'Column Index'],
  ['Chord Type', 'Chord Inversion', 'Waveform'],
  ['Synthesis Type', 'Species', 'Phoneme or Word'],
  ['Pitch Randomization', 'Grain Density', 'Grain Duration and Overlap'],
  ['Filter Response', 'Clock Frequency', 'Filter Resonance'],
  ['Frequency Randomization', 'Particle Density', 'Filter Type'],
  ['Inharmonicity', 'Excitation Brightness', 'Decay Time'],
  ['Material', 'Excitation Brightness', 'Decay Time'],
  ['Attack Sharpness', 'Brightness', 'Decay Time'],
  ['Tone and Noise Balance', 'Mid Frequency Resonance', 'Decay Time'],
  ['Metallic and Noise Balance', 'High Pass Cutoff', 'Decay Time'],
];

export interface PlaitsConfig {
  engine: number;        // 0..23, index into PLAITS_ENGINE_NAMES
  harmonics: number;     // 0..1
  timbre: number;        // 0..1
  morph: number;         // 0..1
  frequency: number;     // 0..1 over the range `octave` selects, 0.5 = centre
  fmAmount: number;      // attenuverters 0..1 = -1..+1 (0.5 = off)
  timbreAmount: number;
  morphAmount: number;
  decay: number;         // 0..1: internal envelope / LPG decay (hidden parameter of the Morph pot)
  lpgColour: number;     // 0..1: LPG response, VCA to VCF (hidden parameter of the Timbre pot)
  triggerPatched: number;// 0/1: notes drive the TRIG jack
  levelPatched: number;  // 0/1: notes drive the LEVEL jack (velocity while held)
  auxMix: number;        // 0..1: OUT to AUX output
  volume: number;        // 0..1
  release: number;       // 0..1: fade after note-off
  octave: number;        // 0..9: Frequency knob range, index into PLAITS_OCTAVE_NAMES (hidden parameter of the Harmonics pot)
  modelSource: number;   // 0..3: what feeds the MODEL jack, index into PLAITS_SOURCE_NAMES
  fmSource: number;      // 0..3: FM jack; patched also takes the FM attenuverter off the internal envelope
  harmonicsSource: number; // 0..3: HARMONICS jack
  timbreSource: number;  // 0..3: TIMBRE jack
  morphSource: number;   // 0..3: MORPH jack
  lfoRate: number;       // 0..1: 0.05 Hz .. 51 Hz, the internal low frequency oscillator
  modulationDepth: number; // 0..1: level of every patched source
  /** Speech model: typed text that replaces the factory word banks (empty or absent = factory banks). */
  speechText?: string;
}

/** Engine index of the Speech model, the one that plays `speechText`. */
export const PLAITS_SPEECH_ENGINE = 15;

/** The numeric keys, one per plaits_synth.cc parameter. */
export type PlaitsParamKey = Exclude<keyof PlaitsConfig, 'speechText'>;

export const DEFAULT_PLAITS: PlaitsConfig = {
  engine: 8,
  harmonics: 0.5,
  timbre: 0.5,
  morph: 0.5,
  frequency: 0.5,
  fmAmount: 0.5,
  timbreAmount: 0.5,
  morphAmount: 0.5,
  decay: 0.5,
  lpgColour: 0.5,
  triggerPatched: 1,
  levelPatched: 0,
  auxMix: 0,
  volume: 0.8,
  release: 0.2,
  octave: 9,
  modelSource: 0,
  fmSource: 0,
  harmonicsSource: 0,
  timbreSource: 0,
  morphSource: 0,
  lfoRate: 0.5,
  modulationDepth: 0.5,
};

/** Index order = PlaitsParam */
export const PLAITS_CONFIG_KEYS: PlaitsParamKey[] = [
  'engine', 'harmonics', 'timbre', 'morph', 'frequency', 'fmAmount', 'timbreAmount', 'morphAmount',
  'decay', 'lpgColour', 'triggerPatched', 'levelPatched', 'auxMix', 'volume', 'release',
  'octave', 'modelSource', 'fmSource', 'harmonicsSource', 'timbreSource', 'morphSource', 'lfoRate', 'modulationDepth',
];

/** Frequency knob ranges in `octave` order (ui.cc): the module's eight LEDs plus the two ends. */
export const PLAITS_OCTAVE_NAMES = [
  'Low Frequency Range', 'Octave 1 (C0)', 'Octave 2 (C1)', 'Octave 3 (C2)', 'Octave 4 (C3)', 'Octave 5 (C4)',
  'Octave 6 (C5)', 'Octave 7 (C6)', 'Octave 8 (C7)', 'Full Range (8 Octaves)',
] as const;

/** What can feed a CV jack, in source-index order. */
export const PLAITS_SOURCE_NAMES = ['Unpatched', 'Velocity', 'Low Frequency Oscillator', 'Random per Note'] as const;

/** The five CV jacks with a selectable source, and the largest value of every stepped key. */
export const PLAITS_SOURCE_KEYS = ['modelSource', 'fmSource', 'harmonicsSource', 'timbreSource', 'morphSource'] as const;
export const PLAITS_STEPPED_MAX: Partial<Record<PlaitsParamKey, number>> = {
  engine: 23, triggerPatched: 1, levelPatched: 1, octave: 9,
  modelSource: 3, fmSource: 3, harmonicsSource: 3, timbreSource: 3, morphSource: 3,
};

/** Internal low frequency oscillator rate text (plaits_synth.cc: 0.05 Hz * 2^(10 * v)). */
export const plaitsLfoRateLabel = (v: number): string => {
  const hz = 0.05 * 2 ** (v * 10);
  return `${hz < 10 ? hz.toFixed(2) : hz.toFixed(1)} Hz`;
};

/** Attenuverter knob text: 0..1 shown as -100..+100 percent. */
export const plaitsAmountLabel = (v: number): string => {
  const p = Math.round((v * 2 - 1) * 100);
  return p > 0 ? `+${p}%` : `${p}%`;
};

/**
 * Semitones the Frequency knob adds to the played note (ui.cc; plaits_synth.cc sends note - 60 on V/OCT).
 * Octave 0 is the low frequency range, 9 the full eight octaves, 1..8 one octave each with a +-7 semitone knob.
 */
export const plaitsFrequencySemitones = (v: number, octave: number): number => {
  const t = v * 2 - 1;
  if (octave <= 0) return -48.37 + t * 60 - 60;
  if (octave >= 9) return t * 48;
  return t * 7 + octave * 12 - 60;
};

/** Frequency knob text: semitones from the played note. */
export const plaitsFrequencyLabel = (v: number, octave: number = DEFAULT_PLAITS.octave): string => {
  const st = plaitsFrequencySemitones(v, octave);
  return `${st >= 0 ? '+' : ''}${st.toFixed(1)} st`;
};

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class PlaitsSynth implements DevilboxSynth {
  readonly name = 'PlaitsSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: PlaitsConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<PlaitsConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_PLAITS, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!PlaitsSynth.isWorkletLoaded) {
        if (!PlaitsSynth.workletLoadPromise) {
          PlaitsSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}plaits/Plaits.worklet.js`);
        }
        await PlaitsSynth.workletLoadPromise;
        PlaitsSynth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}plaits/Plaits.wasm`),
        fetch(`${baseUrl}plaits/Plaits.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Plaits.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Plaits.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}plaits/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'plaits-processor', {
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
          console.error('Plaits error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize PlaitsSynth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    PLAITS_CONFIG_KEYS.forEach((key, index) => {
      this._worklet?.port.postMessage({ type: 'setParam', index, value: this.config[key] });
    });
    if (this.config.speechText) this.sendSpeechText();
  }

  /** Converts the typed text and hands it to the engine, which packs it into a word bank. */
  private sendSpeechText(): void {
    this._worklet?.port.postMessage({ type: 'setSpeechFrames', records: plaitsSpeechRecords(this.config.speechText ?? '') });
  }

  applyConfig(config: Partial<PlaitsConfig>): void {
    for (let i = 0; i < PLAITS_CONFIG_KEYS.length; i++) {
      const key = PLAITS_CONFIG_KEYS[i];
      const value = config[key];
      if (value === undefined || value === this.config[key]) continue;
      this.config[key] = value;
      if (this._worklet && this.isInitialized) {
        this._worklet.port.postMessage({ type: 'setParam', index: i, value });
      }
    }
    if (config.speechText !== undefined && config.speechText !== (this.config.speechText ?? '')) {
      this.config.speechText = config.speechText;
      if (this._worklet && this.isInitialized) this.sendSpeechText();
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
    if (PLAITS_CONFIG_KEYS.includes(param as PlaitsParamKey)) {
      this.applyConfig({ [param]: value } as Partial<PlaitsConfig>);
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
