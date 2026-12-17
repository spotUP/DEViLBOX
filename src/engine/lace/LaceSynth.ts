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
/** synth.c LFO types (pump not ported: it ducks on other tracks' hits, there is no track bus here) */
export const LACE_LFO_TYPE_NAMES = ['Off', 'Wave', 'Wobble', 'Drift'] as const;
/** LFO target modules; the free ones run without retriggering at note-on */
export const LACE_LFO_TARGET_NAMES = [
  'Synth', 'Envelope', 'Filter', 'Voice', 'Synth Free', 'Envelope Free', 'Filter Free', 'Voice Free',
] as const;
/** The controls of each module (index = lfoTarget & 3), padded to 7: lace_synth.c LFO_TGT */
export const LACE_LFO_CONTROL_NAMES: readonly (readonly string[])[] = [
  ['Material', 'Brightness', 'Damping', 'Position', 'Stretch', 'Spread', 'Hardness'],
  ['Attack', 'Decay', 'Sustain', 'Release', 'None', 'None', 'None'],
  ['Cutoff', 'Resonance', 'Filter Envelope', 'Key Tracking', 'Low Cut', 'None', 'None'],
  ['Volume', 'Pitch', 'Pan', 'Character Amount', 'None', 'None', 'None'],
];
/** Shapes: wave and drift (synth.c lfo_wave_value), wobble (lfo_wave_trem) */
export const LACE_LFO_SHAPE_NAMES = ['Square', 'Sine', 'Ramp Up', 'Ramp Down', 'Random'] as const;
export const LACE_WOBBLE_SHAPE_NAMES = ['Sine', 'Saw', 'Exponential', 'Square', 'Blip'] as const;
export const LACE_MENV_TARGET_NAMES = [
  'Off', 'Pitch', 'Brightness', 'Damping', 'Position', 'Stretch', 'Spread', 'Hardness', 'Cutoff', 'Resonance',
  'Filter Envelope', 'Key Tracking', 'Pan', 'Low Cut',
] as const;
export const LACE_CHAR_TYPE_NAMES = ['Off', 'Drive', 'Fold', 'Crush', 'Ring', 'Tilt', 'Tape', 'Sampler'] as const;
/** Pitch-bend range in semitones; the top step is an octave */
export const LACE_BEND_NAMES = ['0', '1', '2', '3', '4', '5', '6', '7', '12'] as const;
export const LACE_LOOP_NAMES = ['Off', 'On'] as const;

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
  glide: number;      // 0..1, every mode (a new voice glides from the last key)
  lfoType: number;    // index into LACE_LFO_TYPE_NAMES
  lfoRate: number;    // 0..1, rate byte / 127 (efx_lfo_hz)
  lfoAmount: number;  // 0..1, 64/127 none for wave and wobble
  lfoTarget: number;  // index into LACE_LFO_TARGET_NAMES
  lfoControl: number; // 0..6, index into LACE_LFO_CONTROL_NAMES[lfoTarget & 3]
  lfoShape: number;   // 0..4
  lfoFade: number;    // 0..1, 64/127 none, below fades in, above fades out (wobble, drift)
  lfoVolume: number;  // 0..1, wobble's tremolo, 64/127 none
  menv1Target: number; // index into LACE_MENV_TARGET_NAMES
  menv1Attack: number;
  menv1Decay: number;
  menv1Sustain: number;
  menv1Release: number;
  menv1Amount: number; // 0..1, 64/127 none (bipolar)
  menv1Loop: number;   // 0 or 1
  menv2Target: number;
  menv2Attack: number;
  menv2Decay: number;
  menv2Sustain: number;
  menv2Release: number;
  menv2Amount: number;
  menv2Loop: number;
  charType: number;   // index into LACE_CHAR_TYPE_NAMES
  charAmount: number;
  charTone: number;
  charMix: number;
  bendRange: number;  // index into LACE_BEND_NAMES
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
  // synth.c NOLFO, NOMENV, the character defaults and bend 2
  lfoType: 0, lfoRate: 3 / 127, lfoAmount: 64 / 127, lfoTarget: 2, lfoControl: 0, lfoShape: 1,
  lfoFade: 64 / 127, lfoVolume: 64 / 127,
  menv1Target: 0, menv1Attack: 0, menv1Decay: 64 / 127, menv1Sustain: 0, menv1Release: 64 / 127, menv1Amount: 64 / 127, menv1Loop: 0,
  menv2Target: 0, menv2Attack: 0, menv2Decay: 64 / 127, menv2Sustain: 0, menv2Release: 64 / 127, menv2Amount: 64 / 127, menv2Loop: 0,
  charType: 0, charAmount: 64 / 127, charTone: 64 / 127, charMix: 1,
  bendRange: 2,
};

/** Index order = LP_* in lace_synth.c */
export const LACE_CONFIG_KEYS: (keyof LaceConfig)[] = [
  'material', 'bright', 'damp', 'position', 'exciter', 'stretch', 'spread', 'hardness',
  'attack', 'decay', 'sustain', 'release', 'volume', 'cutoff', 'resonance', 'delaySend', 'reverbSend',
  'filterType', 'filterEnv', 'filterAttack', 'filterDecay', 'filterSustain', 'filterRelease', 'keytrack', 'pan',
  'octave', 'lowCut', 'mode', 'glide',
  'lfoType', 'lfoRate', 'lfoAmount', 'lfoTarget', 'lfoControl', 'lfoShape', 'lfoFade', 'lfoVolume',
  'menv1Target', 'menv1Attack', 'menv1Decay', 'menv1Sustain', 'menv1Release', 'menv1Amount', 'menv1Loop',
  'menv2Target', 'menv2Attack', 'menv2Decay', 'menv2Sustain', 'menv2Release', 'menv2Amount', 'menv2Loop',
  'charType', 'charAmount', 'charTone', 'charMix', 'bendRange',
];
const CONFIG_KEYS = LACE_CONFIG_KEYS;

/** The stepped keys and their top index (MIDI maps 0..1 onto 0..max) */
export const LACE_STEPPED_MAX: Partial<Record<keyof LaceConfig, number>> = {
  material: LACE_MATERIAL_NAMES.length - 1,
  exciter: LACE_EXCITER_NAMES.length - 1,
  filterType: LACE_FILTER_TYPE_NAMES.length - 1,
  octave: LACE_OCTAVE_NAMES.length - 1,
  mode: LACE_MODE_NAMES.length - 1,
  lfoType: LACE_LFO_TYPE_NAMES.length - 1,
  lfoTarget: LACE_LFO_TARGET_NAMES.length - 1,
  lfoControl: 6,
  lfoShape: LACE_LFO_SHAPE_NAMES.length - 1,
  menv1Target: LACE_MENV_TARGET_NAMES.length - 1,
  menv1Loop: 1,
  menv2Target: LACE_MENV_TARGET_NAMES.length - 1,
  menv2Loop: 1,
  charType: LACE_CHAR_TYPE_NAMES.length - 1,
  bendRange: LACE_BEND_NAMES.length - 1,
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

  /** Pitch wheel, -1..1 (pitchWheel.ts default form); lace_set_bend scales it by bendRange */
  pitchBend(value: number): void {
    this._worklet?.port.postMessage({ type: 'bend', value: Math.max(-1, Math.min(1, value)) });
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
