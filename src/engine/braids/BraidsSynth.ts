/**
 * BraidsSynth.ts - Braids macro-oscillator (WASM) for DEViLBOX
 *
 * DSP: braids-wasm/src/braids.h, LOOM-8's MIT port of Mutable Instruments Braids' physical models (cane) and
 * voices (voile), wrapped in braids-wasm/src/braids_synth.c (5 voices, amp envelope, volume).
 * Worklet: public/braids/Braids.worklet.js. Integration pattern: MdaDX10Synth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

/** Parameter indices, matching BP_* in braids_synth.c */
export const BraidsParam = {
  MODEL: 0,
  TIMBRE: 1,
  COLOR: 2,
  DAMP: 3,
  ATTACK: 4,
  DECAY: 5,
  SUSTAIN: 6,
  RELEASE: 7,
  VOLUME: 8,
  BITS: 9,
  RATE: 10,
  AD_ATTACK: 11,
  AD_DECAY: 12,
  AD_FM: 13,
  AD_TIMBRE: 14,
  AD_COLOR: 15,
  AD_VCA: 16,
  PITCH_RANGE: 17,
  OCTAVE: 18,
  SCALE: 19,
  ROOT: 20,
  FLATTEN: 21,
  DRIFT: 22,
  SIGNATURE: 23,
  TRIG_DELAY: 24,
  COARSE: 25,
  FINE: 26,
  FM_AMOUNT: 27,
  TIMBRE_AMOUNT: 28,
  FM_SOURCE: 29,
  TIMBRE_SOURCE: 30,
  COLOR_SOURCE: 31,
  LFO_RATE: 32,
  MODULATION_DEPTH: 33,
  META: 34,
} as const;

/**
 * Model index order. 0..9: braids.h (6 cane, enum CN_*, then 4 voile, enum VO_*). 10..49: upstream Braids
 * MacroOscillator shapes in kShapes order (braids-wasm/src/braids_macro.cc). Append only: saved songs store the index.
 */
export const BRAIDS_MODEL_NAMES = [
  'Pluck', 'Bow', 'Reed', 'Flute', 'Bell', 'Drum',
  'Vosim', 'Vowel', 'Choir', 'Whisper',
  'Classic Saw', 'Morph', 'Saw Square', 'Sine Triangle', 'Buzz', 'Square Sub', 'Saw Sub',
  'Square Sync', 'Saw Sync', 'Triple Saw', 'Triple Square', 'Triple Triangle', 'Triple Sine',
  'Triple Ring Modulation', 'Saw Swarm', 'Saw Comb', 'Toy',
  'Digital Filter Low Pass', 'Digital Filter Peak', 'Digital Filter Band Pass', 'Digital Filter High Pass',
  'Vowel Formant', 'Harmonics', 'FM', 'Feedback FM', 'Chaotic Feedback FM',
  'Kick', 'Cymbal', 'Snare', 'Wavetables', 'Wave Map', 'Wave Line', 'Wave Paraphonic',
  'Filtered Noise', 'Twin Peaks Noise', 'Clocked Noise', 'Granular Cloud', 'Particle Noise',
  'Digital Modulation', 'Question Mark',
] as const;

/** Models 0..5 are physical models (damping), 6..9 voices (breath), 10+ have no third parameter. */
export const BRAIDS_NUM_CANE = 6;
export const BRAIDS_NUM_LOOM = 10;

export interface BraidsConfig {
  model: number;    // index into BRAIDS_MODEL_NAMES
  timbre: number;   // 0..1
  color: number;    // 0..1
  damp: number;     // 0..1: damping (physical models), breath (voices)
  attack: number;   // 0..1
  decay: number;    // 0..1
  sustain: number;  // 0..1
  release: number;  // 0..1
  volume: number;   // 0..1
  // Upstream Braids settings (settings.h). Each is 0..1; the WASM rounds value * (steps - 1) to the setting value.
  bits: number;       // BITS: 2..16 bit
  rate: number;       // RATE: 4K..96K sample rate
  adAttack: number;   // internal AD envelope attack
  adDecay: number;    // internal AD envelope decay
  adFm: number;       // AD envelope to pitch
  adTimbre: number;   // AD envelope to timbre
  adColor: number;    // AD envelope to color
  adVca: number;      // AD envelope as VCA, off/on
  pitchRange: number; // RANG: External, Free, Extended, 440 Hz
  octave: number;     // OCTV: -2..+2
  scale: number;      // QNTZ: quantizer scale
  root: number;       // ROOT: quantizer root note
  flatten: number;    // FLAT: off/on
  drift: number;      // DRFT: oscillator drift
  signature: number;  // SIGN: waveshaper imperfection
  trigDelay: number;  // TDLY: trigger delay
  // Front panel pots and CV jacks (braids_synth.c BP_COARSE..BP_META)
  coarse: number;          // 0..1, 0.5 = 0: COARSE pot, +/-24 semitones
  fine: number;            // 0..1, 0.5 = 0: FINE pot, +/-1 semitone
  fmAmount: number;        // 0..1, 0.5 = 0: FM attenuverter
  timbreAmount: number;    // 0..1, 0.5 = 0: MODULATION attenuverter on the TIMBRE jack
  fmSource: number;        // index into BRAIDS_SOURCE_NAMES: what is patched into the FM jack
  timbreSource: number;    // TIMBRE jack source
  colorSource: number;     // COLOR jack source
  lfoRate: number;         // 0..1: shared LFO source, 0.05 Hz * 2^(rate * 10)
  modulationDepth: number; // 0..1: depth of every jack source
  meta: number;            // META 0/1: FM jack selects the model
}

/** What a CV jack carries (same sources as Elements). */
export { ELEMENTS_SOURCE_NAMES as BRAIDS_SOURCE_NAMES } from '@/engine/elements/ElementsSynth';

type SettingKey = Exclude<keyof BraidsConfig, 'model' | 'timbre' | 'color' | 'damp' | 'attack' | 'decay' | 'sustain' | 'release' | 'volume'
  | 'coarse' | 'fine' | 'fmAmount' | 'timbreAmount' | 'fmSource' | 'timbreSource' | 'colorSource' | 'lfoRate' | 'modulationDepth' | 'meta'>;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const OFF_ON = ['Off', 'On'];
const AMOUNT_16 = Array.from({ length: 16 }, (_, i) => String(i));
const LEVEL_5 = ['Off', '1', '2', '3', '4'];
/** Quantizer scales in upstream quantizer_scales.h order (braids-wasm/upstream/braids). */
const SCALE_NAMES = [
  'Off', 'Semitones', 'Ionian', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian', 'Locrian',
  'Blues Major', 'Blues Minor', 'Pentatonic Major', 'Pentatonic Minor', 'Folk', 'Japanese', 'Gamelan', 'Gypsy',
  'Arabian', 'Flamenco', 'Whole Tone', 'Pythagorean', 'Quarter Tone E Flat', 'Quarter Tone E',
  'Quarter Tone E A', 'Bhairav', 'Gunakri', 'Marwa', 'Shree', 'Purvi', 'Bilawal', 'Yaman', 'Kafi',
  'Bhimpalasree', 'Darbari', 'Rageshree', 'Khamaj', 'Mimal', 'Parameshwari', 'Rangeshwari', 'Gangeshwari',
  'Kameshwari', 'Pa Kafi', 'Natbhairav', 'Malkauns', 'Bairagi', 'Bhairavi Todi', 'Chandradeep',
  'Kaushik Todi', 'Jogeshwari',
];

/**
 * Upstream Braids settings with their value names (settings.cc). Single source for the knobs and the NKS map;
 * a setting with n names has n steps over 0..1. META is the `meta` panel key; TSRC, BRIG, CAL and MARQ have no
 * DEViLBOX counterpart (see thoughts/shared/research/braids-parameter-audit-2026-12-17.md).
 */
export const BRAIDS_SETTINGS: { key: SettingKey; label: string; values: string[] }[] = [
  { key: 'bits', label: 'Bit Depth', values: ['2 bit', '3 bit', '4 bit', '6 bit', '8 bit', '12 bit', '16 bit'] },
  { key: 'rate', label: 'Sample Rate', values: ['4 kHz', '8 kHz', '16 kHz', '24 kHz', '32 kHz', '48 kHz', '96 kHz'] },
  { key: 'adAttack', label: 'AD Attack', values: AMOUNT_16 },
  { key: 'adDecay', label: 'AD Decay', values: AMOUNT_16 },
  { key: 'adFm', label: 'AD to FM', values: AMOUNT_16 },
  { key: 'adTimbre', label: 'AD to Timbre', values: AMOUNT_16 },
  { key: 'adColor', label: 'AD to Color', values: AMOUNT_16 },
  { key: 'adVca', label: 'AD to VCA', values: OFF_ON },
  { key: 'pitchRange', label: 'Pitch Range', values: ['External', 'Free', 'Extended', '440 Hz'] },
  { key: 'octave', label: 'Octave', values: ['-2', '-1', '0', '+1', '+2'] },
  { key: 'scale', label: 'Scale', values: SCALE_NAMES },
  { key: 'root', label: 'Root', values: NOTE_NAMES },
  { key: 'flatten', label: 'Flatten', values: OFF_ON },
  { key: 'drift', label: 'Drift', values: LEVEL_5 },
  { key: 'signature', label: 'Signature', values: LEVEL_5 },
  { key: 'trigDelay', label: 'Trigger Delay', values: ['None', '125 us', '250 us', '500 us', '1 ms', '2 ms', '4 ms'] },
];

/** Name of a setting's value for a 0..1 knob position. */
export function braidsSettingLabel(values: string[], v: number): string {
  return values[Math.max(0, Math.min(values.length - 1, Math.round(v * (values.length - 1))))];
}

export const DEFAULT_BRAIDS: BraidsConfig = {
  model: 0,
  timbre: 0.5,
  color: 0.5,
  damp: 0.5,
  attack: 0,
  decay: 0.5,
  sustain: 1,
  release: 0.3,
  volume: 0.8,
  // upstream settings.cc defaults
  bits: 1,
  rate: 1,
  adAttack: 0,
  adDecay: 5 / 15,
  adFm: 0,
  adTimbre: 0,
  adColor: 0,
  adVca: 0,
  pitchRange: 0,
  octave: 0.5,
  scale: 0,
  root: 0,
  flatten: 0,
  drift: 0,
  signature: 0,
  trigDelay: 1 / 6,
  coarse: 0.5,
  fine: 0.5,
  fmAmount: 0.5,
  timbreAmount: 0.5,
  fmSource: 0,
  timbreSource: 0,
  colorSource: 0,
  lfoRate: 0.5,
  modulationDepth: 0.5,
  meta: 0,
};

/** Index order = BraidsParam */
export const BRAIDS_CONFIG_KEYS: (keyof BraidsConfig)[] = [
  'model', 'timbre', 'color', 'damp', 'attack', 'decay', 'sustain', 'release', 'volume',
  'bits', 'rate', 'adAttack', 'adDecay', 'adFm', 'adTimbre', 'adColor', 'adVca',
  'pitchRange', 'octave', 'scale', 'root', 'flatten', 'drift', 'signature', 'trigDelay',
  'coarse', 'fine', 'fmAmount', 'timbreAmount', 'fmSource', 'timbreSource', 'colorSource', 'lfoRate', 'modulationDepth', 'meta',
];

/** The keys that hold an index, with their highest value; every other key is 0..1. */
export const BRAIDS_STEPPED_MAX: Partial<Record<keyof BraidsConfig, number>> = {
  model: BRAIDS_MODEL_NAMES.length - 1,
  fmSource: 3,
  timbreSource: 3,
  colorSource: 3,
  meta: 1,
};

/** Upstream 4-character display code per model (braids/settings.cc algo_values), BRAIDS_MODEL_NAMES order. */
export const BRAIDS_MODEL_CODES = [
  'PLUK', 'BOWD', 'BLOW', 'FLUT', 'BELL', 'DRUM', 'VOSM', 'VOWL', 'CHOR', 'WHSP',
  'CSAW', '/\\-_', '//-_', 'FOLD', 'uuuu', 'SUB-', 'SUB/', 'SYN-', 'SYN/', '//x3', '-_x3', '/\\x3', 'SIx3', 'RING',
  '////', '//uu', 'TOY*', 'ZLPF', 'ZPKF', 'ZBPF', 'ZHPF', 'VFOF', 'HARM', 'FM', 'FBFM', 'WTFM', 'KICK', 'CYMB', 'SNAR',
  'WTBL', 'WMAP', 'WLIN', 'WTx4', 'NOIS', 'TWNQ', 'CLKN', 'CLOU', 'PRTC', 'QPSK', '????',
];

/** Coarse knob text: semitones from the played note. */
export const braidsCoarseLabel = (v: number): string => {
  const st = Math.round((v - 0.5) * 48);
  return st > 0 ? `+${st} st` : `${st} st`;
};

/** Fine knob text: cents. */
export const braidsFineLabel = (v: number): string => {
  const ct = Math.round((v - 0.5) * 200);
  return ct > 0 ? `+${ct} ct` : `${ct} ct`;
};

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class BraidsSynth implements DevilboxSynth {
  readonly name = 'BraidsSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: BraidsConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<BraidsConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_BRAIDS, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!BraidsSynth.isWorkletLoaded) {
        if (!BraidsSynth.workletLoadPromise) {
          BraidsSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}braids/Braids.worklet.js`);
        }
        await BraidsSynth.workletLoadPromise;
        BraidsSynth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}braids/Braids.wasm`),
        fetch(`${baseUrl}braids/Braids.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Braids.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Braids.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}braids/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'braids-processor', {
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
          console.error('Braids error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize BraidsSynth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    BRAIDS_CONFIG_KEYS.forEach((key, index) => {
      this._worklet?.port.postMessage({ type: 'setParam', index, value: this.config[key] });
    });
  }

  applyConfig(config: Partial<BraidsConfig>): void {
    for (let i = 0; i < BRAIDS_CONFIG_KEYS.length; i++) {
      const key = BRAIDS_CONFIG_KEYS[i];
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
    if (BRAIDS_CONFIG_KEYS.includes(param as keyof BraidsConfig)) {
      this.applyConfig({ [param]: value } as Partial<BraidsConfig>);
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
