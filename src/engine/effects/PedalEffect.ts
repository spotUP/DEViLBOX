/** One of the four pedals (pedals.ts), run by the worklet they share. The signal passes unchanged until it is ready. */
import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModule, fetchFile, loadOnce } from '@engine/audio/loadOnce';
import { PEDALS, type Pedal, type PedalType } from './pedals';

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export class PedalEffect extends Tone.ToneAudioNode {
  readonly name: string;
  readonly input = new Tone.Gain(1);
  readonly output = new Tone.Gain(1);

  private static files: { wasmBinary: ArrayBuffer; jsCode: string } | null = null;
  private static initPromises = new Map<BaseAudioContext, Promise<void>>();

  private readonly dryGain: Tone.Gain;
  private readonly wetGain: Tone.Gain;
  private readonly passthroughGain = new Tone.Gain(1);
  private readonly pedal: Pedal;
  private readonly values: number[];
  private node: AudioWorkletNode | null = null;
  private ready = false;
  private ended = false;
  private _wet: number;
  private _wetPathGain = 1;

  constructor(type: PedalType, options: Readonly<Record<string, number>> = {}) {
    super();
    this.name = type;
    this.pedal = PEDALS[type];
    this.values = this.pedal.params.map((p) => clamp(options[p.key] ?? p.def, p.min, p.max));
    this._wet = clamp(options.wet ?? 1, 0, 1);
    this.dryGain = new Tone.Gain(1 - this._wet);
    this.wetGain = new Tone.Gain(this._wet);
    this.input.chain(this.dryGain, this.output);
    this.input.chain(this.passthroughGain, this.wetGain, this.output);
    void this.start();
  }

  getParam(key: string): number | undefined { return this.values[this.pedal.params.findIndex((p) => p.key === key)]; }

  /** Set one parameter by key; unknown keys are ignored ('wet' sets the dry/wet mix). */
  setParam(key: string, value: number): void {
    if (!Number.isFinite(value)) return;
    if (key === 'wet') { this.wet = value; return; }
    const index = this.pedal.params.findIndex((p) => p.key === key);
    if (index < 0) return;
    this.values[index] = clamp(value, this.pedal.params[index].min, this.pedal.params[index].max);
    if (this.ready) this.node?.port.postMessage({ type: 'parameter', index, value: this.values[index] });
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

  /** The effect factory joins this load, to tell the user when it fails (effectLoadNotice.ts). */
  static ensureInitialized(context: BaseAudioContext): Promise<void> {
    return loadOnce(this.initPromises, context, async () => {
      const base = `${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'}pedals/`;
      const [wasm, js] = await Promise.all([fetchFile(`${base}Pedals.wasm`), fetchFile(`${base}Pedals.js`)]);
      this.files = { wasmBinary: await wasm.arrayBuffer(), jsCode: (await js.text()).replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '') };
      await addWorkletModule(context, `${base}Pedals.worklet.js`);
    });
  }

  private async start(): Promise<void> {
    try {
      const context = Tone.getContext().rawContext as AudioContext;
      await PedalEffect.ensureInitialized(context);
      if (this.ended) return;
      const node = new AudioWorkletNode(context, 'pedals-processor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      this.node = node;
      node.port.onmessage = ({ data }) => {
        if (data.type === 'error') console.error(`[${this.name}] worklet error:`, data.message);
        if (data.type !== 'ready' || this.ended) return;
        this.ready = true;
        this.values.forEach((value, index) => node.port.postMessage({ type: 'parameter', index, value }));
        getNativeAudioNode(this.input)!.connect(node);
        node.connect(getNativeAudioNode(this.wetGain)!);
        this.passthroughGain.gain.value = 0;
        connectKeepalive(node, context);
      };
      node.port.postMessage({ type: 'init', kind: this.pedal.kind, ...PedalEffect.files! });
    } catch (err) {
      console.error(`[${this.name}] worklet did not start:`, err);
    }
  }

  dispose(): this {
    this.ended = true;
    if (this.node) {
      endWorklet(this.node);
      this.node = null;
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
