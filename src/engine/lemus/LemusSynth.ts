/**
 * LemusSynth.ts - plays every synth of the lemus project (AGPL-3.0, https://github.com/lemus-dev/lemus); the machine follows from the
 * synth type (lemusMachines.ts).
 *
 * DSP: lemus-wasm (upstream cores, copied unchanged) behind lemus-wasm/src/lemus_abi.h.
 * Worklet: public/lemus/Lemus.worklet.js. Integration pattern: ChordismSynth.
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { LEMUS_MACHINES, lemusValues, type LemusConfig, type LemusMachine, type LemusSynthType } from './lemusMachines';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';
import { td3Articulation, td3Velocity } from '@engine/td3Step';
import { loadROM } from '@engine/mame/MAMEROMStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { lemusRomKey } from './lemusRom';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

/** Every voice in use: a ROM the user loads goes to all of its machine */
const live = new Set<LemusSynth>();

export class LemusSynth implements DevilboxSynth {
  readonly name = 'LemusSynth';
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private params: number[];
  private isInitialized = false;
  private isDisposed = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number; mode?: number }> = [];
  /** A machine that takes the 303 steps gets accent, slide and hammer from the tracker (td3Step.ts isTd3Voice) */
  readonly td3StepCommands: boolean;
  private rom: Uint8Array | null = null;
  private note = 60;
  private unsubscribe?: () => void;
  private readonly machine: LemusMachine;
  private state: number[] | undefined;

  /** The machine's lamps, a bit each (Pro-One: bit 0 is GATE); called when one changes */
  onLamps?: (lamps: number) => void;
  /** The machine's memory changed (a sequence was recorded): the panel stores it in `lemus.state` */
  onState?: (state: number[]) => void;

  private _initPromise: Promise<void>;

  constructor(config: Partial<LemusConfig> = {}, synthType: LemusSynthType = 'LemusProOne') {
    this.machine = LEMUS_MACHINES[synthType];
    this.output = getDevilboxAudioContext().createGain();
    this.params = lemusValues(this.machine, config.params);
    this.state = config.state;
    this.td3StepCommands = this.machine.steps === true;
    live.add(this);
    if (this.machine.rom) {
      // Nobody waits for it: without the ROM the machine plays its voice
      void loadROM(lemusRomKey(this.machine)).then((data) => { if (data) this.takeRom(data); }).catch(() => { /* no store, no ROM */ });
      this.unsubscribe = useTransportStore.subscribe((now, before) => {
        if (now.isPlaying !== before.isPlaying || now.bpm !== before.bpm) this.sendTransport();
      });
    }
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    const rawContext = getDevilboxAudioContext();
    const baseUrl = import.meta.env.BASE_URL || '/';

    await addWorkletModuleOnce(rawContext, `${baseUrl}lemus/Lemus.worklet.js`);

    if (this.isDisposed) return;

    const { id } = this.machine;
    const [wasmResponse, jsResponse] = await Promise.all([
      fetch(`${baseUrl}lemus/${id}.wasm`),
      fetch(`${baseUrl}lemus/${id}.js`),
    ]);
    if (!wasmResponse.ok) throw new Error(`Failed to load ${id}.wasm: ${wasmResponse.status}`);
    if (!jsResponse.ok) throw new Error(`Failed to load ${id}.js: ${jsResponse.status}`);
    const [wasmBinary, jsCodeRaw] = await Promise.all([wasmResponse.arrayBuffer(), jsResponse.text()]);
    if (this.isDisposed) return;

    // The worklet scope has no URL; Emscripten only needs it to exist
    const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
    const jsCode = urlPolyfill + jsCodeRaw;

    this._worklet = new AudioWorkletNode(rawContext, 'lemus-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this._worklet.port.onmessage = (event) => {
      if (event.data.type === 'ready') {
        this.isInitialized = true;
        if (this.state) this._worklet?.port.postMessage({ type: 'loadState', state: this.state });
        this._worklet?.port.postMessage({ type: 'setParams', values: this.params });
        if (this.rom) this.takeRom(this.rom);
        if (this.machine.rom) this.sendTransport();
        for (const message of this.pendingNotes) {
          this._worklet?.port.postMessage(message);
        }
        this.pendingNotes = [];
      } else if (event.data.type === 'lamps') {
        this.onLamps?.(event.data.lamps);
      } else if (event.data.type === 'state') {
        this.state = event.data.state;
        this.onState?.(event.data.state);
      } else if (event.data.type === 'error') {
        console.error(`${id} error:`, event.data.message);
      }
    };

    this._worklet.port.postMessage({ type: 'init', machine: id, wasmBinary, jsCode, sampleRate: rawContext.sampleRate });
    this._worklet.connect(this.output);

    try {
      connectKeepalive(this._worklet, rawContext);
    } catch { /* keepalive failed */ }
  }

  applyConfig(config: Partial<LemusConfig>): void {
    if (config.params) {
      const next = lemusValues(this.machine, config.params);
      next.forEach((value, index) => {
        if (value === this.params[index]) return;
        this.params[index] = value;
        if (this.isInitialized) this._worklet?.port.postMessage({ type: 'setParam', index, value });
      });
    }
    // The memory the machine itself reported comes back through the store: loading it again would restart the sequence
    if (config.state && config.state.join() !== this.state?.join()) {
      this.state = config.state;
      if (this.isInitialized) this._worklet?.port.postMessage({ type: 'loadState', state: config.state });
    }
  }

  private takeRom(data: Uint8Array): void {
    this.rom = data;
    if (this.isInitialized) this._worklet?.port.postMessage({ type: 'rom', index: 0, data });
  }

  /** A ROM from the upload dialog: every voice of this machine takes it */
  loadROM(_bank: number, data: Uint8Array): void {
    for (const synth of live) if (synth.machine.id === this.machine.id) synth.takeRom(data);
  }

  /** The machine's own sequencer runs from the song when it is synced */
  private sendTransport(): void {
    const { bpm, isPlaying } = useTransportStore.getState();
    if (this.isInitialized) this._worklet?.port.postMessage({ type: 'transport', bpm, playing: isPlaying });
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(frequency: number | string, time?: number, velocity?: number, accent = false, slide = false, hammer = false): this {
    const note = toMidi(frequency);
    this.note = note;
    const { accentVelocity } = this.machine;
    const vel = accentVelocity === undefined ? Math.round((velocity ?? 0.8) * 127) : td3Velocity(velocity ?? 0.8, accent, accentVelocity);
    const message = { type: 'noteOn' as const, note, velocity: vel, ...(this.machine.steps && { mode: td3Articulation(slide, hammer) }) };
    if (!this.isInitialized || !this._worklet) this.pendingNotes.push(message);
    else this._worklet.port.postMessage({ ...message, time });
    return this;
  }

  /** Tracker pitch effects: the pitch over that of the note, no new attack. The processor sends the note's own pitch at a new note. */
  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (!this.machine.steps || !this.isInitialized || !(hz > 0)) return;
    this._worklet?.port.postMessage({ type: 'bend', semitones: 12 * Math.log2(hz / (noteHz ?? 440 * 2 ** ((this.note - 69) / 12))) });
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (!this._worklet || !this.isInitialized) {
      // The release waits behind its attack, so a quick tap while loading still sounds
      if (frequency === undefined) this.pendingNotes = [];
      else this.pendingNotes.push({ type: 'noteOff', note: toMidi(frequency) });
      return this;
    }
    if (frequency !== undefined) {
      this._worklet.port.postMessage({ type: 'noteOff', note: toMidi(frequency), time });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  /** `param` is a table key (e.g. 'cutoff'), value in the control's own units */
  set(param: string, value: number): void {
    const index = this.machine.params.findIndex(d => d.key === param);
    if (index < 0) return;
    const next = [...this.params];
    next[index] = value;
    this.applyConfig({ params: next });
  }

  get(param: string): number | undefined {
    const index = this.machine.params.findIndex(d => d.key === param);
    return index < 0 ? undefined : this.params[index];
  }

  dispose(): void {
    this.isDisposed = true;
    live.delete(this);
    this.unsubscribe?.();
    if (this._worklet) {
      endWorklet(this._worklet);
      this._worklet = null;
    }
    this.isInitialized = false;
  }
}
