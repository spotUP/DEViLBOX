/**
 * Mutable Instruments Clouds and Warps (Emilie Gillet, MIT): the original C++ in WASM, run in an AudioWorklet.
 * One build and one processor for both modules; the subclass says which. Passthrough until the worklet is ready.
 */
import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import {
  CLOUDS_PARAMS, WARPS_PARAMS, type CloudsParamKey, type MutableParam, type WarpsParamKey,
} from '@constants/cloudsWarps';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

type Options<K extends string> = Partial<Record<K, number>> & { /** 0-1, dry/wet around the whole module */ wet?: number };

abstract class MutableModuleEffect<K extends string> extends Tone.ToneAudioNode {
  readonly input = new Tone.Gain(1);
  readonly output = new Tone.Gain(1);

  private readonly dryGain: Tone.Gain;
  private readonly wetGain: Tone.Gain;
  private readonly passthroughGain = new Tone.Gain(1);
  private workletNode: AudioWorkletNode | null = null;
  private ended = false;
  private ready = false;
  private _wet: number;
  private _wetPathGain = 1;
  private readonly values: number[];
  private readonly params: readonly MutableParam<K>[];
  private readonly module: 0 | 1;

  private static wasmBinary: ArrayBuffer;
  private static jsCode: string;
  private static readonly loads = new Map<BaseAudioContext, Promise<void>>();

  constructor(params: readonly MutableParam<K>[], module: 0 | 1, options: Options<K>) {
    super();
    this.params = params;
    this.module = module;
    this.values = params.map((p) => clamp(options[p.key] ?? p.def, p.min, p.max));
    this._wet = clamp(options.wet ?? 1, 0, 1);
    this.dryGain = new Tone.Gain(1 - this._wet);
    this.wetGain = new Tone.Gain(this._wet);
    this.input.chain(this.dryGain, this.output);
    this.input.chain(this.passthroughGain, this.wetGain, this.output);
    void this.start();
  }

  getParam(key: K): number { return this.values[this.params.findIndex((p) => p.key === key)]; }

  /** Set one parameter by key; unknown keys are ignored ('wet' sets the outer dry/wet). */
  setParam(key: string, value: number): void {
    if (!Number.isFinite(value)) return;
    if (key === 'wet') { this.wet = value; return; }
    const id = this.params.findIndex((p) => p.key === key);
    if (id < 0) return;
    this.values[id] = clamp(value, this.params[id].min, this.params[id].max);
    if (this.ready) this.send(id);
  }

  get wet(): number { return this._wet; }
  set wet(value: number) {
    this._wet = clamp(value, 0, 1);
    this.wetGain.gain.value = this._wet * this._wetPathGain;
    this.dryGain.gain.value = 1 - this._wet;
  }

  /** Level calibration of the wet signal (effect factory). */
  setWetPathGain(gain: number): void {
    this._wetPathGain = gain;
    this.wet = this._wet;
  }

  private send(id: number): void {
    this.workletNode?.port.postMessage({ type: 'parameter', paramId: id, value: this.values[id] });
  }

  private async start(): Promise<void> {
    try {
      const ctx = Tone.getContext().rawContext as AudioContext;
      await MutableModuleEffect.load(ctx);
      if (this.ended) return;
      const node = new AudioWorkletNode(ctx, 'clouds-warps-processor', { outputChannelCount: [2] });
      this.workletNode = node;
      node.port.onmessage = (event) => {
        if (!this.workletNode) return; // a message after dispose()
        if (event.data.type === 'error') {
          console.error(`[${this.name}] WASM worklet error:`, event.data.error);
          return;
        }
        if (event.data.type !== 'ready') return;
        this.ready = true;
        this.values.forEach((_, id) => this.send(id));
        getNativeAudioNode(this.input)!.connect(node);
        node.connect(getNativeAudioNode(this.wetGain)!);
        this.passthroughGain.gain.value = 0;
        connectKeepalive(node, ctx);
      };
      node.port.postMessage({
        type: 'init', module: this.module,
        wasmBinary: MutableModuleEffect.wasmBinary, jsCode: MutableModuleEffect.jsCode,
      });
    } catch (err) {
      console.error(`[${this.name}] Worklet init failed:`, err);
    }
  }

  private static load(ctx: AudioContext): Promise<void> {
    let load = this.loads.get(ctx);
    if (!load) {
      load = (async () => {
        const base = `${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'}clouds-warps/CloudsWarps`;
        const [wasm, js] = await Promise.all([fetch(`${base}.wasm`), fetch(`${base}.js`)]);
        if (!wasm.ok || !js.ok) throw new Error(`HTTP ${wasm.status} / ${js.status}`);
        this.wasmBinary = await wasm.arrayBuffer();
        this.jsCode = (await js.text()).replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '');
        await ctx.audioWorklet.addModule(`${base}.worklet.js`);
      })();
      this.loads.set(ctx, load);
      load.catch(() => this.loads.delete(ctx)); // the next effect tries again
    }
    return load;
  }

  dispose(): this {
    this.ended = true;
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.passthroughGain.dispose();
    this.dryGain.dispose();
    this.wetGain.dispose();
    this.input.dispose();
    this.output.dispose();
    super.dispose();
    return this;
  }
}

export class CloudsEffect extends MutableModuleEffect<CloudsParamKey> {
  readonly name = 'Clouds';
  constructor(options: Options<CloudsParamKey> = {}) { super(CLOUDS_PARAMS, 0, options); }
}

export class WarpsEffect extends MutableModuleEffect<WarpsParamKey> {
  readonly name = 'Warps';
  constructor(options: Options<WarpsParamKey> = {}) { super(WARPS_PARAMS, 1, options); }
}
