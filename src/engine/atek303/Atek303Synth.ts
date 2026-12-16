/**
 * Atek303Synth.ts - the fm1-dock ATEK303 module (Javier / Animatek, github.com/joakimeriksson/fm1-dock, an Open303
 * port by Robin Schmidt, GPL-3.0-or-later) for DEViLBOX: the voice of atek303-wasm/upstream/atek_voice.c and the
 * effect chain of fx.c, run at the AudioContext rate. The firmware sequencer stays unused (the tracker is the
 * sequencer). Mono voice: gate, accent (velocity >= 100, app.c ACCENT_VEL) and slide as the module's inputs.
 * Shim: atek303-wasm/src/atek303_shim.c. Worklet: public/atek303/Atek303.worklet.js.
 * Integration pattern: MiniTone303Synth.
 */

import { td3Articulation, Td3Articulation, td3Velocity } from '@engine/td3Step';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { DEFAULT_ATEK303, ATEK303_PARAMS, atek303ParamIndex, type Atek303Config } from './atek303Params';

export { DEFAULT_ATEK303, type Atek303Config };

/** config key -> shim param id */
const INDEX: Record<string, number> = Object.fromEntries(ATEK303_PARAMS.map((p) => [p.id, atek303ParamIndex(p.id)]));
const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export const ATEK303_ACCENT_VELOCITY = 100;

export class Atek303Synth implements DevilboxSynth {
  readonly name = 'Atek303Synth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private config: Atek303Config;
  private isInitialized = false;
  private pendingNotes: Array<{ note: number; velocity: number; mode: Td3Articulation }> = [];
  readonly td3StepCommands = true as const;

  private static isWorkletLoaded = false;
  private static workletLoadPromise: Promise<void> | null = null;

  private _initPromise: Promise<void>;

  constructor(config: Atek303Config = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.config = { ...DEFAULT_ATEK303, ...config };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';

      if (!Atek303Synth.isWorkletLoaded) {
        if (!Atek303Synth.workletLoadPromise) {
          Atek303Synth.workletLoadPromise = rawContext.audioWorklet.addModule(`${baseUrl}atek303/Atek303.worklet.js`);
        }
        await Atek303Synth.workletLoadPromise;
        Atek303Synth.isWorkletLoaded = true;
      }

      const [wasmResponse, jsResponse] = await Promise.all([
        fetch(`${baseUrl}atek303/Atek303.wasm`),
        fetch(`${baseUrl}atek303/Atek303.js`),
      ]);
      if (!wasmResponse.ok) throw new Error(`Failed to load Atek303.wasm: ${wasmResponse.status}`);
      if (!jsResponse.ok) throw new Error(`Failed to load Atek303.js: ${jsResponse.status}`);

      const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);

      const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
      const jsCode = urlPolyfill + jsCodeRaw
        .replace(/import\.meta\.url/g, `"${baseUrl}atek303/"`)
        .replace(/export\s+default\s+\w+;?\s*$/, '')
        .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
        .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
        .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');

      this._worklet = new AudioWorkletNode(rawContext, 'atek303-processor', {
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
          console.error('Atek303 error:', event.data.error ?? event.data.message);
        }
      };

      this._worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
      this._worklet.connect(this.output);

      try {
        connectKeepalive(this._worklet, rawContext);
      } catch { /* keepalive failed */ }
    } catch (error) {
      console.error('Failed to initialize Atek303Synth:', error);
      throw error;
    }
  }

  private sendAllParams(): void {
    for (const p of ATEK303_PARAMS) {
      const value = this.config[p.id];
      if (value !== undefined) this._worklet?.port.postMessage({ type: 'setParam', index: INDEX[p.id], value });
    }
  }

  applyConfig(config: Partial<Atek303Config>): void {
    for (const p of ATEK303_PARAMS) {
      const value = config[p.id];
      if (value === undefined || value === this.config[p.id]) continue;
      this.config[p.id] = value;
      if (this._worklet && this.isInitialized) {
        this._worklet.port.postMessage({ type: 'setParam', index: INDEX[p.id], value });
      }
    }
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame.
  // TD-3 step: mode 0 retrigger, 1 slide, 2 hammer (td3Step.ts); accent maps to velocity >= 100 (app.c ACCENT_VEL).
  triggerAttack(frequency: number | string, time?: number, velocity?: number, accent = false, slide = false, hammer = false): this {
    const note = toMidi(frequency);
    const vel = td3Velocity(velocity ?? 0.8, accent, ATEK303_ACCENT_VELOCITY);
    const mode: Td3Articulation = td3Articulation(slide, hammer);
    if (!this.isInitialized || !this._worklet) {
      this.pendingNotes.push({ note, velocity: vel, mode });
      return this;
    }
    this._worklet.port.postMessage({ type: 'noteOn', note, velocity: vel, mode, time });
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
