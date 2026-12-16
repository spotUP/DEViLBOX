/**
 * DfdAcidSynth.ts - the DFD ACID ENGINE (drophlex, github.com/drophlex/DFD-ACID-ENGINE-VIBE, GPL-3.0) for DEViLBOX:
 * the voice and the FX chain of dfd-acid-wasm/upstream/dfd_acid.h, run at the AudioContext rate. The step sequencer
 * and the pattern generator stay unused (the tracker is the sequencer). Mono voice, legato = slide,
 * velocity >= 112 = accent (Engine::liveNote). Shim: dfd-acid-wasm/src/dfd_acid_shim.cpp.
 * Worklet: public/dfd-acid/DfdAcid.worklet.js. Integration pattern: Bass303Synth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToFrequency, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { DEFAULT_DFD_ACID, DFD_ACID_LIVE_PARAMS, dfdAcidParamIndex, type DfdAcidConfig } from './dfdAcidParams';
import { td3Articulation, Td3Articulation, td3Velocity } from '@engine/td3Step';

/** Engine::liveNote accents from this MIDI velocity up (dfd_acid.h) */
export const DFD_ACID_ACCENT_VELOCITY = 112;

export { DEFAULT_DFD_ACID, type DfdAcidConfig };

/** config key -> upstream enum P index */
const INDEX: Record<string, number> = Object.fromEntries(DFD_ACID_LIVE_PARAMS.map((p) => [p.id, dfdAcidParamIndex(p.id)]));
const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class DfdAcidSynth implements DevilboxSynth {
  readonly name = 'DfdAcidSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: DfdAcidConfig;
  private isInitialized = false;
  /** MIDI note last triggered: setFrequency bends relative to it. */
  private _note = 60;
  private pendingNotes: Array<{ note: number; velocity: number }> = [];

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: DfdAcidConfig = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_DFD_ACID, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!DfdAcidSynth.isWorkletLoaded) {
        if (!DfdAcidSynth.workletLoadPromise) {
          DfdAcidSynth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}dfd-acid/DfdAcid.worklet.js`);
        }
        await DfdAcidSynth.workletLoadPromise;
        DfdAcidSynth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}dfd-acid/DfdAcid.wasm`),
        fetch(`${baseUrl}dfd-acid/DfdAcid.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load DfdAcid.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load DfdAcid.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}dfd-acid/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'dfd-acid-processor', {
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
          console.error('DfdAcid error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize DfdAcidSynth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    for (const p of DFD_ACID_LIVE_PARAMS) {
      const value = this.config[p.id];
      if (value !== undefined) this._worklet?.port.postMessage({ type: 'setParam', index: INDEX[p.id], value });
    }
  }

  applyConfig(config: Partial<DfdAcidConfig>): void {
    for (const p of DFD_ACID_LIVE_PARAMS) {
      const value = config[p.id];
      if (value === undefined || value === this.config[p.id]) continue;
      this.config[p.id] = value;
      if (this._worklet && this.isInitialized) {
        this._worklet.port.postMessage({ type: 'setParam', index: INDEX[p.id], value });
      }
    }
  }

  /** Takes TD-3 accent/slide/hammer on its attack (td3Step.ts isTd3Voice) */
  readonly td3StepCommands = true as const;

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(frequency: number | string, time?: number, velocity?: number, accent = false, slide = false, hammer = false): this {
    const note = toMidi(frequency);
    this._note = note;
    const vel = td3Velocity(velocity ?? 0.8, accent, DFD_ACID_ACCENT_VELOCITY);
    if (!this.isInitialized || !this._worklet) {
      this.pendingNotes.push({ note, velocity: vel });
      return this;
    }
    // Engine::liveNote slides whenever the gate is still up, so a retrigger gates the old note off first.
    // A hammer note stays legato but lands on its pitch at once (dfd_acid.h noteOn hammer path).
    const articulation = td3Articulation(slide, hammer);
    if (articulation === Td3Articulation.Retrigger) {
      this._worklet.port.postMessage({ type: 'noteOff', note: -1, time });
    }
    this._worklet.port.postMessage({ type: 'noteOn', note, velocity: vel, time, hammer: articulation === Td3Articulation.Hammer });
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
