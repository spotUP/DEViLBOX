/**
 * MiniTone303Synth.ts - the Mini-Tone TB-303 engine (eng_tb303.c by Stephane Schmitz, github.com/eldontyrellcorp/
 * Mini-Tone, GPL-3.0) for DEViLBOX: one voice of minitone303-wasm/upstream/eng_tb303.c with the firmware's amp ADSR
 * and glide, run at the AudioContext rate. The firmware sequencer stays unused (the tracker is the sequencer).
 * Mono voice, legato with Legato Slide on = slide, velocity > 110 = accent (eng_tb303.c tb_note).
 * Shim: minitone303-wasm/src/minitone303_shim.c. Worklet: public/minitone303/MiniTone303.worklet.js.
 * Integration pattern: DfdAcidSynth.
 */

import { td3Articulation, Td3Articulation, td3Velocity } from '@engine/td3Step';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToFrequency, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { DEFAULT_MINITONE303, MINITONE303_PARAMS, miniTone303ParamIndex, type MiniTone303Config } from './miniTone303Params';

export { DEFAULT_MINITONE303, type MiniTone303Config };

/** config key -> upstream enum P index */
const INDEX: Record<string, number> = Object.fromEntries(MINITONE303_PARAMS.map((p) => [p.id, miniTone303ParamIndex(p.id)]));
const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export const MINITONE303_ACCENT_VELOCITY = 111;

export class MiniTone303Synth implements DevilboxSynth {
  readonly name = 'MiniTone303Synth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: MiniTone303Config;
  private isInitialized = false;
  /** MIDI note last triggered: setFrequency bends relative to it. */
  private _note = 60;
  private pendingNotes: Array<{ note: number; velocity: number; mode: Td3Articulation }> = [];
  readonly td3StepCommands = true as const;

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: MiniTone303Config = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_MINITONE303, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!MiniTone303Synth.isWorkletLoaded) {
        if (!MiniTone303Synth.workletLoadPromise) {
          MiniTone303Synth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}minitone303/MiniTone303.worklet.js`);
        }
        await MiniTone303Synth.workletLoadPromise;
        MiniTone303Synth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}minitone303/MiniTone303.wasm`),
        fetch(`${baseUrl}minitone303/MiniTone303.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load MiniTone303.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load MiniTone303.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}minitone303/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'minitone303-processor', {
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
          console.error('MiniTone303 error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize MiniTone303Synth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    for (const p of MINITONE303_PARAMS) {
      const value = this.config[p.id];
      if (value !== undefined) this._worklet?.port.postMessage({ type: 'setParam', index: INDEX[p.id], value });
    }
  }

  applyConfig(config: Partial<MiniTone303Config>): void {
    for (const p of MINITONE303_PARAMS) {
      const value = config[p.id];
      if (value === undefined || value === this.config[p.id]) continue;
      this.config[p.id] = value;
      if (this._worklet && this.isInitialized) {
        this._worklet.port.postMessage({ type: 'setParam', index: INDEX[p.id], value });
      }
    }
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame.
  // TD-3 step: mode 0 retrigger, 1 slide, 2 hammer (td3Step.ts); accent maps to velocity >= 111 (eng_tb303.c: > 110).
  triggerAttack(frequency: number | string, time?: number, velocity?: number, accent = false, slide = false, hammer = false): this {
    const note = toMidi(frequency);
    this._note = note;
    const vel = td3Velocity(velocity ?? 0.8, accent, MINITONE303_ACCENT_VELOCITY);
    const mode: Td3Articulation = td3Articulation(slide, hammer);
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
    if (param in INDEX) this.applyConfig({ [param]: value });
  }

  get(param: string): number | undefined {
    return this.config[param];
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
