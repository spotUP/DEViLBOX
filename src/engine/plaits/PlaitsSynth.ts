/**
 * PlaitsSynth.ts - Mutable Instruments Plaits macro-oscillator (WASM) for DEViLBOX
 *
 * DSP: upstream Plaits 1.2 (plaits-wasm/upstream, MIT, Emilie Gillet), all 24 engines, wrapped in
 * plaits-wasm/src/plaits_synth.cc (4 voices, note-driven TRIG/LEVEL jacks, release fade, volume).
 * Worklet: public/plaits/Plaits.worklet.js. Integration pattern: BraidsSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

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
  frequency: number;     // 0..1: -24..+24 semitones, 0.5 = played note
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
}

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
};

/** Index order = PlaitsParam */
export const PLAITS_CONFIG_KEYS: (keyof PlaitsConfig)[] = [
  'engine', 'harmonics', 'timbre', 'morph', 'frequency', 'fmAmount', 'timbreAmount', 'morphAmount',
  'decay', 'lpgColour', 'triggerPatched', 'levelPatched', 'auxMix', 'volume', 'release',
];

/** Attenuverter knob text: 0..1 shown as -100..+100 percent. */
export const plaitsAmountLabel = (v: number): string => {
  const p = Math.round((v * 2 - 1) * 100);
  return p > 0 ? `+${p}%` : `${p}%`;
};

/** Frequency knob text: semitones around the played note. */
export const plaitsFrequencyLabel = (v: number): string => {
  const st = (v * 2 - 1) * 24;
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
    if (PLAITS_CONFIG_KEYS.includes(param as keyof PlaitsConfig)) {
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
