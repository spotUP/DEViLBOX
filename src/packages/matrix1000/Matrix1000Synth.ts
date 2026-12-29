/**
 * Matrix1000Synth.ts - plays the Matrix-1000 of the retromulator project (GPL-3.0, https://github.com/reales/retromulator):
 * its firmware-free controller and its voice board, matrix1000-wasm behind public/matrix1000/Matrix1000.worklet.js.
 * One six-voice unit per instance. Integration pattern: LemusSynth.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';
import { PARAMS, matrixValues } from './machine';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class Matrix1000Synth implements DevilboxSynth {
  readonly name = 'Matrix1000Synth';
  readonly output: GainNode;

  /** Which of the six voices sound, a bit each; called when one starts or comes to rest */
  onVoices?: (voices: number) => void;

  private worklet: AudioWorkletNode | null = null;
  private params: number[];
  private isInitialized = false;
  private isDisposed = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number }> = [];
  private unsubscribe: () => void = () => {};
  /** The song's tempo, for LFO Tempo Sync */
  private bpm = 125;
  private readonly initPromise: Promise<void>;

  constructor(config: Partial<PackageConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.params = matrixValues(config.params);
    this.initPromise = this.initialize();
  }

  async ensureInitialized(): Promise<void> {
    return this.initPromise;
  }

  private async initialize(): Promise<void> {
    const context = getDevilboxAudioContext();
    const base = `${import.meta.env.BASE_URL || '/'}matrix1000/Matrix1000`;
    await addWorkletModuleOnce(context, `${base}.worklet.js`);
    if (this.isDisposed) return;

    // On use: the registry loads this file at start, and the store would bring Tone.js with it
    const { useTransportStore } = await import('@stores/useTransportStore');
    if (this.isDisposed) return;
    this.bpm = useTransportStore.getState().bpm;
    this.unsubscribe = useTransportStore.subscribe(({ bpm }) => {
      if (bpm === this.bpm) return;
      this.bpm = bpm;
      this.sendTempo();
    });

    const [wasm, js] = await Promise.all([fetch(`${base}.wasm`), fetch(`${base}.js`)]);
    if (!wasm.ok) throw new Error(`Failed to load Matrix1000.wasm: ${wasm.status}`);
    if (!js.ok) throw new Error(`Failed to load Matrix1000.js: ${js.status}`);
    const [wasmBinary, code] = await Promise.all([wasm.arrayBuffer(), js.text()]);
    if (this.isDisposed) return;

    // The worklet scope has no URL; Emscripten only needs it to exist
    const jsCode = `if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n${code}`;
    const worklet = new AudioWorkletNode(context, 'matrix1000-processor', { outputChannelCount: [2], numberOfOutputs: 1 });
    this.worklet = worklet;
    worklet.port.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        this.isInitialized = true;
        this.sendTempo();
        worklet.port.postMessage({ type: 'setParams', values: this.params });
        for (const message of this.pendingNotes) worklet.port.postMessage(message);
        this.pendingNotes = [];
      } else if (data.type === 'voices') {
        this.onVoices?.(data.voices);
      } else if (data.type === 'error') {
        console.error('Matrix-1000 error:', data.message);
      }
    };
    worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: context.sampleRate });
    worklet.connect(this.output);
    try { connectKeepalive(worklet, context); } catch { /* keepalive failed */ }
  }

  private sendTempo(): void {
    if (this.isInitialized) this.worklet?.port.postMessage({ type: 'tempo', bpm: this.bpm });
  }

  applyConfig(config: Partial<PackageConfig>): void {
    if (!config.params) return;
    matrixValues(config.params).forEach((value, index) => {
      if (value === this.params[index]) return;
      this.params[index] = value;
      if (this.isInitialized) this.worklet?.port.postMessage({ type: 'setParam', index, value });
    });
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(frequency: number | string, time?: number, velocity = 0.8): this {
    const message = { type: 'noteOn' as const, note: toMidi(frequency), velocity: Math.round(velocity * 127) };
    if (this.isInitialized) this.worklet?.port.postMessage({ ...message, time });
    else this.pendingNotes.push(message);
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (!this.isInitialized) {
      // The release waits behind its attack, so a quick tap while loading still sounds
      if (frequency === undefined) this.pendingNotes = [];
      else this.pendingNotes.push({ type: 'noteOff', note: toMidi(frequency) });
    } else if (frequency === undefined) {
      this.worklet?.port.postMessage({ type: 'allNotesOff', time });
    } else {
      this.worklet?.port.postMessage({ type: 'noteOff', note: toMidi(frequency), time });
    }
    return this;
  }

  /** `param` is a table key (e.g. 'cutoff'), value in the control's own units */
  set(param: string, value: number): void {
    const index = PARAMS.findIndex((p) => p.key === param);
    if (index >= 0) this.applyConfig({ params: this.params.map((v, i) => (i === index ? value : v)) });
  }

  get(param: string): number | undefined {
    return this.params[PARAMS.findIndex((p) => p.key === param)];
  }

  dispose(): void {
    this.isDisposed = true;
    this.unsubscribe();
    if (this.worklet) endWorklet(this.worklet);
    this.worklet = null;
    this.isInitialized = false;
  }
}
