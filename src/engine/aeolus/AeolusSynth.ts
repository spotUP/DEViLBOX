/**
 * AeolusSynth.ts - Aeolus pipe organ WASM engine for DEViLBOX
 *
 * Features:
 * - 3 divisions: Great (7 stops), Swell (4 stops), Pedal (3 stops), named in aeolusStops.ts
 * - Tremulant (speed, depth, on/off)
 * - Reverb (amount, size)
 * - Wind pressure, tuning, expression pedals
 * - 4 couplers (swell-great, great-pedal, swell-pedal, swell-octave)
 *   Wind pressure and the couplers are stored, but the wasm has no parameter for them.
 */

import { controlNumber } from '@/utils/controlNumber';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';

/**
 * Songs saved before 2026-12-24 can also hold greatStop7, swellStop4-7 and pedalStop3-4. The wasm never had those
 * stops: they stay in the song, unread and silent, as they always were.
 */
export interface AeolusConfig {
  greatStop0?: number; greatStop1?: number; greatStop2?: number; greatStop3?: number;
  greatStop4?: number; greatStop5?: number; greatStop6?: number;
  swellStop0?: number; swellStop1?: number; swellStop2?: number; swellStop3?: number;
  pedalStop0?: number; pedalStop1?: number; pedalStop2?: number;
  tremulantSpeed?: number;
  tremulantDepth?: number;
  tremulantOn?: number;
  reverbAmount?: number;
  reverbSize?: number;
  volume?: number;
  tuning?: number;
  windPressure?: number;
  swellExpression?: number;
  greatExpression?: number;
  pedalExpression?: number;
  /** Reverb: 0-1 over 10-150 ms, 1-15 s (below 250 Hz) and 0.5-5 s (above 4 kHz); reverbSize is the middle time, 1-10 s. */
  reverbDelay?: number;
  reverbBassTime?: number;
  reverbTrebleTime?: number;
  /** Number of the temperament, 0-10 (AEOLUS_TEMPERAMENTS). */
  temperament?: number;
  /** Audio section: position 0-1 (0.5 = centre), stereo width, direct sound and early reflections. */
  azimuth?: number;
  stereoWidth?: number;
  directLevel?: number;
  reflectLevel?: number;
  couplerSwellGreat?: number;
  couplerGreatPedal?: number;
  couplerSwellPedal?: number;
  couplerSwellOctave?: number;
}

export const DEFAULT_AEOLUS: AeolusConfig = {
  greatStop0: 1, greatStop1: 0, greatStop2: 0, greatStop3: 0,
  greatStop4: 1, greatStop5: 0, greatStop6: 0,
  swellStop0: 1, swellStop1: 1, swellStop2: 0, swellStop3: 0,
  pedalStop0: 1, pedalStop1: 0, pedalStop2: 0,
  tremulantSpeed: 0.5, tremulantDepth: 0.5, tremulantOn: 0,
  reverbAmount: 0.3, reverbSize: 0.5,
  volume: 0.8, tuning: 440, windPressure: 0.5,
  swellExpression: 0.7, greatExpression: 1.0,
  couplerSwellGreat: 0, couplerGreatPedal: 0, couplerSwellPedal: 0, couplerSwellOctave: 0,
  // the engine's own start values (aeolus_create, Asection and Reverb::init), so older songs sound as before
  pedalExpression: 1, reverbDelay: 0.04 / 0.14, reverbBassTime: 4 / 14, reverbTrebleTime: 1.5 / 4.5,
  temperament: 5, azimuth: 0.5, stereoWidth: 0.8, directLevel: 0.56, reflectLevel: 0.25,
};

export const AEOLUS_PRESETS: Record<string, AeolusConfig> = {
  'Full Organ': {
    ...DEFAULT_AEOLUS,
    greatStop0: 1, greatStop1: 1, greatStop2: 1, greatStop3: 1,
    greatStop4: 1, greatStop5: 1, greatStop6: 1,
    swellStop0: 1, swellStop1: 1, swellStop2: 1, swellStop3: 1,
    pedalStop0: 1, pedalStop1: 1, pedalStop2: 1,
    tremulantOn: 0, couplerSwellGreat: 1, couplerGreatPedal: 1,
    swellExpression: 1.0, greatExpression: 1.0,
  },
  'Soft Registration': {
    ...DEFAULT_AEOLUS,
    greatStop0: 1, greatStop1: 0, greatStop2: 0, greatStop3: 0,
    greatStop4: 1, greatStop5: 0, greatStop6: 0,
    swellStop0: 1, swellStop1: 0, swellStop2: 0, swellStop3: 0,
    pedalStop0: 1, pedalStop1: 0, pedalStop2: 0,
    swellExpression: 0.3, greatExpression: 0.5,
  },
  'Baroque': {
    ...DEFAULT_AEOLUS,
    greatStop0: 1, greatStop1: 1, greatStop2: 1, greatStop3: 1,
    greatStop4: 0, greatStop5: 0, greatStop6: 0,
    swellStop0: 0, swellStop1: 0, swellStop2: 0, swellStop3: 1,
    pedalStop0: 1, pedalStop1: 1, pedalStop2: 0,
    tremulantOn: 0, couplerSwellGreat: 1,
  },
  'Romantic': {
    ...DEFAULT_AEOLUS,
    greatStop0: 1, greatStop1: 0, greatStop2: 0, greatStop3: 0,
    greatStop4: 1, greatStop5: 1, greatStop6: 0,
    swellStop0: 1, swellStop1: 1, swellStop2: 1, swellStop3: 0,
    tremulantOn: 1, tremulantSpeed: 0.6, tremulantDepth: 0.4,
    reverbAmount: 0.5, reverbSize: 0.7,
    couplerSwellGreat: 1,
  },
  'Pedal Solo': {
    ...DEFAULT_AEOLUS,
    greatStop0: 0, greatStop1: 0, greatStop2: 0, greatStop3: 0,
    greatStop4: 0, greatStop5: 0, greatStop6: 0,
    swellStop0: 0, swellStop1: 0, swellStop2: 0, swellStop3: 0,
    pedalStop0: 1, pedalStop1: 1, pedalStop2: 1,
    volume: 0.9, reverbAmount: 0.4,
  },
  'Flute Choir': {
    ...DEFAULT_AEOLUS,
    // Great: Flute 8' + Bourdon 16'
    greatStop0: 0, greatStop1: 0, greatStop2: 0, greatStop3: 0,
    greatStop4: 1, greatStop5: 1, greatStop6: 0,
    // Swell: Gedackt 8' + tremulant
    swellStop0: 1, swellStop1: 0, swellStop2: 0, swellStop3: 0,
    pedalStop0: 1, pedalStop1: 0, pedalStop2: 1,
    tremulantOn: 1, tremulantSpeed: 0.5, tremulantDepth: 0.35,
    couplerSwellGreat: 1, couplerGreatPedal: 1,
    reverbAmount: 0.4, reverbSize: 0.55,
    swellExpression: 0.7, greatExpression: 0.7,
  },
  'Reed Ensemble': {
    ...DEFAULT_AEOLUS,
    // Great: Principal 8' + Trumpet 8'
    greatStop0: 1, greatStop1: 0, greatStop2: 0, greatStop3: 0,
    greatStop4: 0, greatStop5: 0, greatStop6: 1,
    // Swell: Salicional 8'
    swellStop0: 0, swellStop1: 1, swellStop2: 0, swellStop3: 0,
    // Pedal: Subbass 16' + Principalbass 8'
    pedalStop0: 1, pedalStop1: 1, pedalStop2: 0,
    couplerSwellGreat: 1, couplerGreatPedal: 1,
    swellExpression: 0.85, greatExpression: 0.9,
    reverbAmount: 0.35, reverbSize: 0.5,
  },
  'Principal Chorus': {
    ...DEFAULT_AEOLUS,
    // Great: Principal 8' + Octave 4' + Fifteenth 2' + Mixture III
    greatStop0: 1, greatStop1: 1, greatStop2: 1, greatStop3: 1,
    greatStop4: 0, greatStop5: 0, greatStop6: 0,
    // Swell: Oboe 8' only
    swellStop0: 0, swellStop1: 0, swellStop2: 0, swellStop3: 1,
    // Pedal: Subbass 16' + Principalbass 8'
    pedalStop0: 1, pedalStop1: 1, pedalStop2: 0,
    tremulantOn: 0, couplerSwellGreat: 1, couplerGreatPedal: 1,
    swellExpression: 0.8, greatExpression: 0.9,
  },
  'Swell Solo': {
    ...DEFAULT_AEOLUS,
    // Great off
    greatStop0: 0, greatStop1: 0, greatStop2: 0, greatStop3: 0,
    greatStop4: 0, greatStop5: 0, greatStop6: 0,
    // Swell: Salicional 8' + Voix Celeste 8' + tremulant
    swellStop0: 0, swellStop1: 1, swellStop2: 1, swellStop3: 0,
    pedalStop0: 1, pedalStop1: 0, pedalStop2: 1,
    tremulantOn: 1, tremulantSpeed: 0.55, tremulantDepth: 0.4,
    couplerSwellGreat: 1, couplerGreatPedal: 1,
    swellExpression: 0.6, greatExpression: 0.5,
    reverbAmount: 0.45, reverbSize: 0.65,
  },
  'Meditation': {
    ...DEFAULT_AEOLUS,
    // Great: Flute 8' only — very quiet
    greatStop0: 0, greatStop1: 0, greatStop2: 0, greatStop3: 0,
    greatStop4: 1, greatStop5: 0, greatStop6: 0,
    // Swell: Gedackt 8' + Voix Celeste 8' + tremulant
    swellStop0: 1, swellStop1: 0, swellStop2: 1, swellStop3: 0,
    pedalStop0: 1, pedalStop1: 0, pedalStop2: 0,
    tremulantOn: 1, tremulantSpeed: 0.4, tremulantDepth: 0.3,
    couplerSwellGreat: 1, couplerGreatPedal: 1,
    swellExpression: 0.35, greatExpression: 0.4,
    volume: 0.6, reverbAmount: 0.6, reverbSize: 0.8,
  },
};

/**
 * Config key -> number of aeolus_set_param (enum in aeolus-wasm/src/aeolus_bridge.cpp): all 32 engine parameters.
 * windPressure and the four couplers have no engine parameter: the engine has one keyboard that plays all three
 * divisions, and no wind model. They stay stored, as before.
 */
export const AEOLUS_ENGINE_PARAM = {
  greatStop0: 0, greatStop1: 1, greatStop2: 2, greatStop3: 3, greatStop4: 4, greatStop5: 5, greatStop6: 6,
  swellStop0: 7, swellStop1: 8, swellStop2: 9, swellStop3: 10,
  pedalStop0: 11, pedalStop1: 12, pedalStop2: 13,
  greatExpression: 14, swellExpression: 15, pedalExpression: 16,
  tremulantSpeed: 17, tremulantDepth: 18, tremulantOn: 19,
  reverbAmount: 20, reverbDelay: 21, reverbSize: 22, reverbBassTime: 23, reverbTrebleTime: 24,
  volume: 25,
  // tuning before temperament: a new temperament rebuilds the pipes at the tuning the engine then holds
  tuning: 26, temperament: 27,
  azimuth: 28, stereoWidth: 29, directLevel: 30, reflectLevel: 31,
} as const satisfies Partial<Record<keyof AeolusConfig, number>>;

/**
 * What the worklet gets for a stored value. The engine reads the tuning as 0-1 over 392-494 Hz and the temperament
 * as its number / 10; the song stores Hz and the number. (Until 2026-12-27 the Hz value went out raw.)
 */
export function aeolusEngineMessage(key: string, value: number): { index: number; value: number } | undefined {
  const index = (AEOLUS_ENGINE_PARAM as Record<string, number | undefined>)[key];
  if (index === undefined) return undefined;
  return { index, value: key === 'tuning' ? (value - 392) / 102 : key === 'temperament' ? Math.round(value) / 10 : value };
}

export class AeolusSynthEngine implements DevilboxSynth {
  readonly name = 'AeolusSynthEngine';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: AeolusConfig;
  private isInitialized = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number }> = [];

  private _initPromise: Promise<void>;

  constructor(config: Partial<AeolusConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_AEOLUS, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      await addWorkletModuleOnce(rawContext, `${baseUrl}aeolus/Aeolus.worklet.js`);

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}aeolus/Aeolus.wasm`),
        fetch(`${baseUrl}aeolus/Aeolus.js`)
      ]);

      if (!wasmResponse.ok) throw new Error(`Failed to load Aeolus.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Aeolus.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([
        wasmResponse.arrayBuffer(),
        jsResponse.text()
      ]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}aeolus/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'aeolus-processor', {
        outputChannelCount: [2],
        numberOfOutputs: 1,
      });

      this._worklet.port.onmessage = (event) => {
        if (event.data.type === 'ready') {
          this.isInitialized = true;
          this.sendAllParams();
          for (const message of this.pendingNotes) {
            this._worklet!.port.postMessage(message);
          }
          this.pendingNotes = [];
        } else if (event.data.type === 'error') {
          console.error('Aeolus error:', event.data.error);
        }
      };

      this._worklet.port.postMessage({
        type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate,
      });

      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }

    } catch (error) {
      console.error('Failed to initialize Aeolus:', error);
      throw error;
    }
  }

  /** Every value to the worklet, whether or not it changed. */
  private sendAllParams(): void {
    if (!this._worklet || !this.isInitialized) return;
    for (const key of Object.keys(AEOLUS_ENGINE_PARAM) as (keyof AeolusConfig)[]) {
      const value = this.config[key];
      const message = value === undefined ? undefined : aeolusEngineMessage(key, value);
      if (message) this._worklet.port.postMessage({ type: 'setParam', ...message });
    }
  }

  triggerAttack(frequency: number | string, time?: number, velocity?: number): this {
    const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);
    const vel = Math.round((velocity ?? 0.8) * 127);
    if (!this.isInitialized || !this._worklet) {
      this.pendingNotes.push({ type: 'noteOn', note, velocity: vel });
      return this;
    }
    this._worklet.port.postMessage({ type: 'noteOn', note, velocity: vel, time });
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (!this._worklet || !this.isInitialized) {
      // Clear pending notes to prevent stuck notes when noteOff arrives before init
      if (frequency !== undefined) {
        const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);
        this.pendingNotes.push({ type: 'noteOff', note });
      } else {
        this.pendingNotes = [];
      }
      return this;
    }
    if (frequency !== undefined) {
      const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);
      this._worklet.port.postMessage({ type: 'noteOff', note, time });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  set(param: string, value: number): void {
    if (!(param in DEFAULT_AEOLUS)) return;
    (this.config as Record<string, number>)[param] = value;
    const message = aeolusEngineMessage(param, value);
    if (message && this._worklet && this.isInitialized) this._worklet.port.postMessage({ type: 'setParam', ...message });
  }

  get(param: string): number | undefined {
    return (this.config as Record<string, number | undefined>)[param];
  }

  setPreset(name: string): void {
    const preset = AEOLUS_PRESETS[name];
    if (preset) {
      this.config = { ...preset };
      this.sendAllParams();
    }
  }

  dispose(): void {
    if (this._worklet) {
      endWorklet(this._worklet);
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}

export class AeolusSynthImpl extends AeolusSynthEngine {
  async init(): Promise<void> {
    return this.ensureInitialized();
  }

  applyConfig(config: Partial<AeolusConfig>): void {
    const prev = (this as any).config as Record<string, number | undefined>;
    for (const [key, raw] of Object.entries(config)) {
      const value = controlNumber(raw);
      if (value !== undefined && value !== prev[key]) {
        this.set(key, value);
      }
    }
  }
}
