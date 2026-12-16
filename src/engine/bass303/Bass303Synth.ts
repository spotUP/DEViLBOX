/**
 * Bass303Synth.ts - the fm1-loom acid voice (WASM) for DEViLBOX
 *
 * DSP: bass303-wasm/upstream/bass303.c, LOOM-8's acid engine (github.com/charlesvestal/fm1-loom, GPL-3.0-only,
 * Copyright (c) 2026 Charles Vestal): X0X's C port of Robin Schmidt's Open303 (MIT) with Optimist render passes.
 * Wrapped in bass303-wasm/src/bass303_synth.c (mono, legato = slide, velocity >= 112 = accent).
 * Worklet: public/bass303/Bass303.worklet.js. Integration pattern: TulleSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToFrequency, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { td3Articulation, td3Velocity } from '@engine/td3Step';

export const BASS303_WAVE_NAMES = ['Saw', 'Square'] as const;
export const BASS303_DRIVE_TYPE_NAMES = ['Off', 'Soft', 'RAT'] as const;

/** Every value 0..1, scaled by the engine to the pot range (0..127; wave 0..1; driveType 0..2) */
export interface Bass303Config {
  cutoff: number;
  resonance: number;
  envMod: number;
  decay: number;       // filter envelope decay
  accent: number;
  wave: number;        // 0 = saw, 1 = square
  tune: number;        // 0.5 = A4 440 Hz
  volume: number;
  drive: number;
  driveType: number;   // 0 = off, 0.5 = soft, 1 = RAT
  slide: number;       // slide time
  accentDecay: number;
  softAttack: number;
  ampDecay: number;    // note length
  lowCut: number;      // feedback high-pass
  shaper: number;
}

/** Upstream acid.py "acid line" preset, its 0..127 values scaled to 0..1 (bass303_synth.c DEFAULTS) */
export const DEFAULT_BASS303: Bass303Config = {
  cutoff: 55 / 127, resonance: 96 / 127, envMod: 70 / 127, decay: 50 / 127, accent: 80 / 127, wave: 0,
  tune: 64 / 127, volume: 118 / 127, drive: 30 / 127, driveType: 0.5, slide: 21 / 127, accentDecay: 7 / 127,
  softAttack: 32 / 127, ampDecay: 51 / 127, lowCut: 86 / 127, shaper: 27 / 127,
};

/** Index order = BASS303_* in bass303.h */
export const BASS303_CONFIG_KEYS: (keyof Bass303Config)[] = [
  'cutoff', 'resonance', 'envMod', 'decay', 'accent', 'wave', 'tune', 'volume', 'drive', 'driveType',
  'slide', 'accentDecay', 'softAttack', 'ampDecay', 'lowCut', 'shaper',
];
const CONFIG_KEYS = BASS303_CONFIG_KEYS;
const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class Bass303Synth implements DevilboxSynth {
  readonly name = 'Bass303Synth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: Bass303Config;
  private isInitialized = false;
  /** MIDI note last triggered: setFrequency bends relative to it. */
  private _note = 60;
  /** Takes TD-3 accent/slide/hammer on its attack (td3Step.ts isTd3Voice) */
  readonly td3StepCommands = true as const;
  private pendingNotes: Array<{ note: number; velocity: number; mode: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Partial<Bass303Config> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_BASS303, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!Bass303Synth.isWorkletLoaded) {
        if (!Bass303Synth.workletLoadPromise) {
          Bass303Synth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}bass303/Bass303.worklet.js`);
        }
        await Bass303Synth.workletLoadPromise;
        Bass303Synth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}bass303/Bass303.wasm`),
        fetch(`${baseUrl}bass303/Bass303.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Bass303.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Bass303.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}bass303/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'bass303-processor', {
        outputChannelCount: [2],
        numberOfOutputs: 1,
      });

      this._worklet.port.onmessage = (event) => {
        if (event.data.type === 'ready') {
          this.isInitialized = true;
          this.sendAllParams();
          for (const { note, velocity, mode } of this.pendingNotes) {
            this._worklet!.port.postMessage({ type: 'noteOn', note, velocity, mode });
          }
          this.pendingNotes = [];
        } else if (event.data.type === 'error') {
          console.error('Bass303 error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize Bass303Synth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    CONFIG_KEYS.forEach((key, index) => {
      this._worklet?.port.postMessage({ type: 'setParam', index, value: this.config[key] });
    });
  }

  applyConfig(config: Partial<Bass303Config>): void {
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
  // TD-3 step commands as DB303 maps them (td3Step.ts): accent sets the velocity across the engine's accent
  // threshold (ACID_ACCENT 112), slide = legato with glide, hammer = legato without glide, else a retrigger.
  triggerAttack(frequency: number | string, time?: number, velocity?: number, accent = false, slide = false, hammer = false): this {
    const note = toMidi(frequency);
    this._note = note;
    const vel = td3Velocity(velocity ?? 0.8, accent, 112);
    const mode = td3Articulation(slide, hammer);
    if (!this.isInitialized || !this._worklet) {
      this.pendingNotes.push({ note, velocity: vel, mode });
      return this;
    }
    this._worklet.port.postMessage({ type: 'noteOn', note, velocity: vel, mode, time });
    return this;
  }

  /** Tracker pitch effects (0xy/1xx/2xx/3xx/4xy, SynthEffectProcessor via ToneEngine.applySynthFrequency): the oscillator
   *  at `hz` as a multiple of the last note's pitch, no retrigger. The processor sends the note's own pitch back at a new note. */
  setFrequency(hz: number): void {
    if (!this._worklet || !this.isInitialized || !(hz > 0)) return;
    this._worklet.port.postMessage({ type: 'setPitch', mul: hz / noteToFrequency(this._note) });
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
    if (CONFIG_KEYS.includes(param as keyof Bass303Config)) {
      this.applyConfig({ [param]: value } as Partial<Bass303Config>);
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
