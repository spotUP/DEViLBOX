/**
 * RetroDX7Synth.ts - plays the DX7 of the retromulator project (GPL-3.0, https://github.com/reales/retromulator): its
 * controller written without the firmware, and the two sound chips from VDX7, retrodx7-wasm behind
 * public/retrodx7/RetroDX7.worklet.js. One sixteen-voice unit per instance. Integration pattern: Matrix1000Synth.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';
import { PARAMS, dx7Values } from './machine';

const toMidi = (frequency: number | string): number =>
  typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(12 * Math.log2(frequency / 440) + 69);

export class RetroDX7Synth implements DevilboxSynth {
  readonly name = 'RetroDX7Synth';
  readonly output: GainNode;

  private worklet: AudioWorkletNode | null = null;
  private params: number[];
  private isInitialized = false;
  private isDisposed = false;
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number }> = [];
  private readonly initPromise: Promise<void>;

  constructor(config: Partial<PackageConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.params = dx7Values(config.params);
    this.initPromise = this.initialize();
  }

  async ensureInitialized(): Promise<void> {
    return this.initPromise;
  }

  private async initialize(): Promise<void> {
    const context = getDevilboxAudioContext();
    const base = `${import.meta.env.BASE_URL || '/'}retrodx7/RetroDX7`;
    await addWorkletModuleOnce(context, `${base}.worklet.js`);
    if (this.isDisposed) return;

    const [wasm, js] = await Promise.all([fetch(`${base}.wasm`), fetch(`${base}.js`)]);
    if (!wasm.ok) throw new Error(`Failed to load RetroDX7.wasm: ${wasm.status}`);
    if (!js.ok) throw new Error(`Failed to load RetroDX7.js: ${js.status}`);
    const [wasmBinary, code] = await Promise.all([wasm.arrayBuffer(), js.text()]);
    if (this.isDisposed) return;

    // The worklet scope has no URL; Emscripten only needs it to exist
    const jsCode = `if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n${code}`;
    const worklet = new AudioWorkletNode(context, 'retrodx7-processor', { outputChannelCount: [2], numberOfOutputs: 1 });
    this.worklet = worklet;
    worklet.port.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        this.isInitialized = true;
        worklet.port.postMessage({ type: 'setParams', values: this.params });
        for (const message of this.pendingNotes) worklet.port.postMessage(message);
        this.pendingNotes = [];
      } else if (data.type === 'error') {
        console.error('DX7 error:', data.message);
      }
    };
    worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: context.sampleRate });
    worklet.connect(this.output);
    try { connectKeepalive(worklet, context); } catch { /* keepalive failed */ }
  }

  applyConfig(config: Partial<PackageConfig>): void {
    if (!config.params) return;
    const next = dx7Values(config.params);
    const changed = next.flatMap((value, index) => (value === this.params[index] ? [] : [index]));
    this.params = next;
    if (!this.isInitialized || changed.length === 0) return;
    // One knob is the unit's parameter change; a whole voice is loaded as the unit loads one
    if (changed.length <= 4) for (const index of changed) this.worklet?.port.postMessage({ type: 'setParam', index, value: next[index] });
    else this.worklet?.port.postMessage({ type: 'setParams', values: next });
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

  /** `param` is a table key (e.g. 'feedback'), value in the control's own units */
  set(param: string, value: number): void {
    const index = PARAMS.findIndex((p) => p.key === param);
    if (index >= 0) this.applyConfig({ params: this.params.map((v, i) => (i === index ? value : v)) });
  }

  get(param: string): number | undefined {
    return this.params[PARAMS.findIndex((p) => p.key === param)];
  }

  dispose(): void {
    this.isDisposed = true;
    if (this.worklet) endWorklet(this.worklet);
    this.worklet = null;
    this.isInitialized = false;
  }
}
