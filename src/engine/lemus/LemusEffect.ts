/**
 * An effect of the lemus project (AGPL-3.0, https://github.com/lemus-dev/lemus): the original C++ in WASM, run by the worklet the
 * lemus synths share. Passthrough until the worklet is ready. Integration pattern: CloudsWarpsEffect.
 */
import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce, fetchFile, loadOnce } from '@engine/audio/loadOnce';
import type { MutableParam } from '@constants/cloudsWarps';
import { LEMUS_EFFECTS, type LemusEffectType } from './lemusEffects';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const fit = (p: MutableParam, v: number) => (p.step ? Math.round(clamp(v, p.min, p.max)) : clamp(v, p.min, p.max));

interface MachineFiles { wasmBinary: ArrayBuffer; jsCode: string }
const files = new Map<string, Promise<MachineFiles>>();

const loadMachine = (base: string, id: string) => loadOnce(files, id, async () => {
  const [wasm, js] = await Promise.all([fetchFile(`${base}${id}.wasm`), fetchFile(`${base}${id}.js`)]);
  // The worklet scope has no URL; Emscripten only needs it to exist
  const urlPolyfill = 'if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n';
  return { wasmBinary: await wasm.arrayBuffer(), jsCode: urlPolyfill + (await js.text()) };
});

export class LemusEffect extends Tone.ToneAudioNode {
  readonly name: string;
  readonly input = new Tone.Gain(1);
  readonly output = new Tone.Gain(1);

  private readonly dryGain: Tone.Gain;
  private readonly wetGain: Tone.Gain;
  private readonly passthroughGain = new Tone.Gain(1);
  private readonly machine: (typeof LEMUS_EFFECTS)[LemusEffectType];
  private readonly values: number[];
  private node: AudioWorkletNode | null = null;
  /** 2 in a machine with a side chain */
  protected readonly inputs: number = 1;
  private ready = false;
  private ended = false;
  private lampBits = 0;
  private readonly lampWatchers = new Set<(lamps: number) => void>();
  private levels: readonly number[] = [];
  private readonly levelWatchers = new Set<(levels: readonly number[]) => void>();
  private _wet: number;
  private _wetPathGain = 1;

  constructor(type: LemusEffectType, options: Readonly<Record<string, number>> = {}) {
    super();
    this.name = type;
    this.machine = LEMUS_EFFECTS[type];
    this.values = this.machine.machine.map((p) => fit(p, p.fixed ? p.def : options[p.key] ?? p.def));
    this._wet = clamp(options.wet ?? 1, 0, 1);
    this.dryGain = new Tone.Gain(1 - this._wet);
    this.wetGain = new Tone.Gain(this._wet);
    this.input.chain(this.dryGain, this.output);
    this.input.chain(this.passthroughGain, this.wetGain, this.output);
    void this.start();
  }

  getParam(key: string): number | undefined { return this.values[this.machine.machine.findIndex((p) => p.key === key)]; }

  /** Set one parameter by key; unknown keys and the machine's fixed switch are ignored ('wet' sets the outer dry/wet). */
  setParam(key: string, value: number): void {
    if (!Number.isFinite(value)) return;
    if (key === 'wet') { this.wet = value; return; }
    const index = this.machine.machine.findIndex((p) => p.key === key);
    if (index < 0 || this.machine.machine[index].fixed) return;
    this.values[index] = fit(this.machine.machine[index], value);
    if (this.ready) this.node?.port.postMessage({ type: 'setParam', index, value: this.values[index] });
  }

  /**
   * Hear the machine's lamps (the bits are in lemusEffects.ts): once now, then at each change. The worklet reports changes
   * only, so a panel opened later gets the lamps as they stand from here. Returns the end of the watch.
   */
  watchLamps(watcher: (lamps: number) => void): () => void {
    this.lampWatchers.add(watcher);
    watcher(this.lampBits);
    return () => { this.lampWatchers.delete(watcher); };
  }

  /** As watchLamps, for a machine whose lamps are brightnesses (0-1 each, in the machine's order; none until it reports). */
  watchLevels(watcher: (levels: readonly number[]) => void): () => void {
    this.levelWatchers.add(watcher);
    watcher(this.levels);
    return () => { this.levelWatchers.delete(watcher); };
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

  /** The files of this machine. The effect factory joins this load, to tell the user when it fails (effectLoadNotice.ts). */
  async ensureLoaded(context: BaseAudioContext): Promise<MachineFiles> {
    const base = `${import.meta.env.BASE_URL || '/'}lemus/`;
    return (await Promise.all([loadMachine(base, this.machine.id), addWorkletModuleOnce(context, `${base}Lemus.worklet.js`)]))[0];
  }

  private async start(): Promise<void> {
    try {
      const context = Tone.getContext().rawContext as AudioContext;
      const { wasmBinary, jsCode } = await this.ensureLoaded(context);
      if (this.ended) return;
      const node = new AudioWorkletNode(context, 'lemus-processor', { numberOfInputs: this.inputs, outputChannelCount: [2] });
      this.node = node;
      node.port.onmessage = ({ data }) => {
        if (data.type === 'lamps') {
          this.lampBits = data.lamps;
          this.lampWatchers.forEach((watcher) => watcher(data.lamps));
        } else if (data.type === 'levels') {
          this.levels = data.levels;
          this.levelWatchers.forEach((watcher) => watcher(data.levels));
        } else if (data.type === 'error') console.error(`[${this.name}] worklet error:`, data.message);
        else if (data.type === 'ready') {
          this.ready = true;
          node.port.postMessage({ type: 'setParams', values: this.values });
          getNativeAudioNode(this.input)!.connect(node);
          this.connectMore(node);
          node.connect(getNativeAudioNode(this.wetGain)!);
          this.passthroughGain.gain.value = 0;
          connectKeepalive(node, context);
        }
      };
      node.port.postMessage({ type: 'init', machine: this.machine.id, wasmBinary, jsCode, sampleRate: context.sampleRate });
    } catch (err) {
      console.error(`[${this.name}] worklet did not start:`, err);
    }
  }

  /** The machine runs: connect what goes beside its input. */
  protected connectMore(_node: AudioWorkletNode): void {}

  dispose(): this {
    this.ended = true;
    this.lampWatchers.clear();
    this.levelWatchers.clear();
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

/**
 * A lemus effect with a side chain, keyed like SidechainGateEffect: the app connects the key to getSidechainInput(), and with
 * "Own input" the effect feeds itself. A class of its own, because the app asks a node for the key by that method.
 */
export class LemusSideChainEffect extends LemusEffect {
  protected override readonly inputs = 2;
  private readonly sideChain = new Tone.Gain(1);
  private readonly ownInput = new Tone.Gain(1);

  constructor(type: LemusEffectType, options?: Readonly<Record<string, number>>) {
    super(type, options);
    this.input.chain(this.ownInput, this.sideChain);
  }

  getSidechainInput(): Tone.Gain { return this.sideChain; }
  /** Called by wireMasterSidechain. */
  setSelfSidechain(enabled: boolean): void { this.ownInput.gain.value = enabled ? 1 : 0; }

  protected override connectMore(node: AudioWorkletNode): void { getNativeAudioNode(this.sideChain)!.connect(node, 0, 1); }

  override dispose(): this {
    super.dispose();
    this.ownInput.dispose();
    this.sideChain.dispose();
    return this;
  }
}
