/**
 * FaustFlute.ts - the voice of the package: Faust's flute model, 16 voices in one worklet (public/faust-flute/).
 * Built from faust-flute-wasm/. Integration pattern: LemusSynth.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce, fetchFile } from '@engine/audio/loadOnce';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { FLUTE_PARAMS, fluteValues } from './table';

type NoteMessage = { type: 'noteOn' | 'noteOff'; note: number; velocity?: number; time?: number };
const toMidi = (note: number | string): number => (typeof note === 'string' ? noteToMidi(note) : Math.round(12 * Math.log2(note / 440) + 69));

export class FaustFlute implements DevilboxSynth {
  readonly name = 'FaustFlute';
  readonly output: GainNode;

  private worklet: AudioWorkletNode | null = null;
  private isReady = false;
  private isDisposed = false;
  private params: (number | null | undefined)[];
  private waiting: NoteMessage[] = [];
  private readonly started: Promise<void>;

  constructor(config: Partial<PackageConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.params = config.params ?? [];
    this.started = this.start();
  }

  ensureInitialized(): Promise<void> { return this.started; }

  private async start(): Promise<void> {
    const context = getDevilboxAudioContext();
    const folder = `${import.meta.env.BASE_URL || '/'}faust-flute/`;
    const [wasmBinary] = await Promise.all([
      fetchFile(`${folder}FaustFlute.wasm`).then((r) => r.arrayBuffer()),
      addWorkletModuleOnce(context, `${folder}FaustFlute.worklet.js`),
    ]);
    if (this.isDisposed) return;
    const worklet = new AudioWorkletNode(context, 'faust-flute-processor', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.worklet = worklet;
    worklet.port.onmessage = ({ data }) => {
      if (data.type === 'error') console.error('[FaustFlute] the engine did not start:', data.message);
      if (data.type !== 'ready' || this.isDisposed) return;
      this.isReady = true;
      this.sendParams();
      for (const note of this.waiting) worklet.port.postMessage(note);
      this.waiting = [];
    };
    worklet.port.postMessage({ type: 'init', wasmBinary });
    worklet.connect(this.output);
    connectKeepalive(worklet, context);
  }

  private sendParams(): void {
    if (this.isReady) this.worklet?.port.postMessage({ type: 'setParams', values: fluteValues(this.params) });
  }

  /** While the engine loads, notes wait in order and then sound at once: a quick tap is heard */
  private play(note: NoteMessage): void {
    if (this.isReady) this.worklet?.port.postMessage(note);
    else if (!this.isDisposed) this.waiting.push({ ...note, time: undefined });
  }

  applyConfig(config: Partial<PackageConfig>): void {
    if (!config.params) return;
    this.params = config.params;
    this.sendParams();
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(note: number | string, time?: number, velocity = 0.8): this {
    this.play({ type: 'noteOn', note: toMidi(note), velocity: Math.round(velocity * 127), time });
    return this;
  }

  triggerRelease(note?: number | string, time?: number): this {
    if (note !== undefined) this.play({ type: 'noteOff', note: toMidi(note), time });
    else if (this.isReady) this.worklet?.port.postMessage({ type: 'allNotesOff', time });
    else this.waiting = [];
    return this;
  }

  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (noteHz && hz > 0 && this.isReady) this.worklet?.port.postMessage({ type: 'slide', ratio: hz / noteHz });
  }

  /** `param` is a key of the table, the value in its own units */
  set(param: string, value: number): void {
    const index = FLUTE_PARAMS.findIndex((p) => p.key === param);
    if (index < 0) return;
    const params = FLUTE_PARAMS.map((p, i) => this.params[i] ?? p.def);
    params[index] = value;
    this.applyConfig({ params });
  }

  get(param: string): number | undefined {
    const index = FLUTE_PARAMS.findIndex((p) => p.key === param);
    return index < 0 ? undefined : this.params[index] ?? FLUTE_PARAMS[index].def;
  }

  dispose(): void {
    this.isDisposed = true;
    this.isReady = false;
    this.waiting = [];
    if (this.worklet) {
      endWorklet(this.worklet);
      this.worklet = null;
    }
    this.output.disconnect();
  }
}
