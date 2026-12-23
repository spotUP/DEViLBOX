import * as Tone from 'tone';
import { endWorklet } from '@engine/audio/endWorklet';
import { renderResponse } from '../tone/keptReverb';

/** The response ends here, below its start: 100 dB down nobody hears it under any music, 16 bits hold 96. */
const INAUDIBLE_DB = 100;

/** ConvolverNode's own normalisation, from the Web Audio specification. */
function normalizationScale(response: AudioBuffer): number {
  let sum = 0;
  for (let c = 0; c < response.numberOfChannels; c++) for (const v of response.getChannelData(c)) sum += v * v;
  const power = Math.max(Math.sqrt(sum / (response.numberOfChannels * response.length)), 0.000125);
  return (0.00125 / power) * (44100 / response.sampleRate);
}

/** Seconds of the response that can be heard. Tone.Reverb decays with this time constant (Param.exponentialApproachValueAtTime). */
export function audibleReverbSeconds(decay: number, preDelay: number): number {
  const timeConstant = Math.log(decay + 1) / Math.log(200);
  return preDelay + Math.min(decay, timeConstant * Math.log(10 ** (INAUDIBLE_DB / 20)));
}

/** The part of a whole response that can be heard, at the level ConvolverNode would play the whole one; null when all of it can. */
export function audibleResponse(whole: AudioBuffer, seconds: number, create: (channels: number, length: number, rate: number) => AudioBuffer): AudioBuffer | null {
  const length = Math.ceil(seconds * whole.sampleRate);
  if (length >= whole.length) return null;
  const scale = normalizationScale(whole);
  const cut = create(whole.numberOfChannels, length, whole.sampleRate);
  for (let c = 0; c < whole.numberOfChannels; c++) {
    cut.getChannelData(c).set(whole.getChannelData(c).subarray(0, length).map((v) => v * scale));
  }
  return cut;
}

type ReverbOptions = Extract<ConstructorParameters<typeof Tone.Reverb>[0], object>;

/** What a reverb holds besides Tone.Reverb's own fields. Kept outside the instance: Tone.Reverb generates in its constructor, before a subclass field exists. */
interface Convolution {
  /** The one node that convolves and mixes; null while the native graph is in use. */
  node: AudioWorkletNode | null;
  /** The audible response, left and right, at its playing level. */
  response: [Float32Array, Float32Array] | null;
  wetPathGain: number;
  disposed: boolean;
}
const convolutions = new WeakMap<Tone.Reverb, Convolution>();
function convolutionOf(reverb: Tone.Reverb): Convolution {
  let held = convolutions.get(reverb);
  if (!held) convolutions.set(reverb, held = { node: null, response: null, wetPathGain: 1, disposed: false });
  return held;
}

let kernelBytes: Promise<ArrayBuffer> | null = null;
const kernels = new WeakMap<object, Promise<ArrayBuffer | null>>();

/** The convolution kernel, with its processor registered on `raw`; null where a context cannot run it (the native graph plays then). */
function loadKernel(raw: BaseAudioContext): Promise<ArrayBuffer | null> {
  let kernel = kernels.get(raw);
  if (!kernel) {
    kernel = (async () => {
      if (!raw.audioWorklet || typeof AudioWorkletNode === 'undefined') return null;
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      kernelBytes ??= fetch(`${base}convolver/Convolver.wasm`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`Convolver.wasm ${r.status}`))));
      const [bytes] = await Promise.all([kernelBytes, raw.audioWorklet.addModule(`${base}convolver/Convolver.worklet.js`)]);
      return bytes;
    })().catch(() => { kernelBytes = null; return null; });
    kernels.set(raw, kernel);
  }
  return kernel;
}

/** The part of a rendered response that can be heard, at the level a ConvolverNode plays the whole one. */
function playedResponse(whole: AudioBuffer, seconds: number): [Float32Array, Float32Array] {
  const length = Math.min(whole.length, Math.ceil(seconds * whole.sampleRate));
  const scale = normalizationScale(whole);
  const channel = (c: number) => whole.getChannelData(Math.min(c, whole.numberOfChannels - 1)).slice(0, length).map((v) => v * scale);
  return [channel(0), channel(1)];
}

let LeanReverb: typeof Tone.Reverb | null = null;

/**
 * Tone.Reverb's sound from one node. Tone.Reverb is a ConvolverNode inside a
 * crossfade of eight more nodes, and Chrome's convolver transforms every stage
 * of the response on its own: about 3 % of the audio thread per reverb of 2 s,
 * growing with the decay. Here one AudioWorklet (public/convolver) convolves
 * with the same response and mixes dry and wet itself, for about a tenth of
 * that, and rests when its input and its tail are silent.
 *
 * The response is Tone.Reverb's, without the part nobody can hear: a 7 s reverb
 * is 155 dB down at its end. Where the worklet cannot load, the native
 * convolver plays the same response in Tone.Reverb's own graph.
 */
export function createReverb(options: ReverbOptions): Tone.Reverb {
  LeanReverb ??= class extends Tone.Reverb {
    override async generate(): Promise<this> {
      const held = convolutionOf(this);
      const previous = this.ready;
      const decay = this.decay as number;
      const preDelay = this.preDelay as number;
      const raw = this.context.rawContext as unknown as BaseAudioContext;
      const rendered = Promise.all([renderResponse(decay, raw.sampleRate, preDelay), loadKernel(raw)]);
      this.ready = rendered.then(async ([whole, kernel]) => {
        await previous;
        if (held.disposed) return;
        held.response = playedResponse(whole.get() as AudioBuffer, audibleReverbSeconds(decay, preDelay));
        if (!kernel || !this.convolveInWorklet(held, raw, kernel)) this.convolveNatively(held);
      });
      await this.ready;
      return this;
    }

    /** The wet-path calibration (EffectFactory.applyWetGain): on the wet signal only. */
    setWetPathGain(gain: number): void {
      const held = convolutionOf(this);
      held.wetPathGain = gain;
      if (held.node) held.node.port.postMessage({ type: 'wetGain', gain });
      else if (held.response) this.convolveNatively(held);
    }

    /** False where the context cannot hold the node (a wrapped offline context). */
    convolveInWorklet(held: Convolution, raw: BaseAudioContext, kernel: ArrayBuffer): boolean {
      const [left, right] = held.response!;
      if (held.node) {
        held.node.port.postMessage({ type: 'response', left, right });
        return true;
      }
      let node: AudioWorkletNode;
      try {
        node = new AudioWorkletNode(raw, 'convolution-reverb', {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
          channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
          processorOptions: { wasm: kernel, left, right, wetGain: held.wetPathGain },
        });
      } catch {
        return false;
      }
      held.node = node;
      // The node takes the place of Tone.Reverb's whole graph; `wet` stays the same signal and now drives the node's mix.
      // The crossfade's own output gain stays: it is this effect's output, and what follows is connected to it.
      const dryWet = (this as unknown as { _dryWet: Tone.CrossFade })._dryWet;
      this.input.disconnect();
      dryWet.a.disconnect();
      dryWet.b.disconnect();
      this.wet.disconnect();
      this.wet.connect(node.parameters.get('wet') as unknown as Tone.InputNode);
      Tone.connect(this.input, node);
      Tone.connect(node, dryWet.output);
      return true;
    }

    convolveNatively(held: Convolution): void {
      const [left, right] = held.response!;
      const buffer = this.context.createBuffer(2, left.length, this.context.sampleRate);
      buffer.getChannelData(0).set(left.map((v) => v * held.wetPathGain));
      buffer.getChannelData(1).set(right.map((v) => v * held.wetPathGain));
      const convolver = (this as unknown as { _convolver: ConvolverNode })._convolver;
      // Read only when a buffer is set: the response already carries its level.
      convolver.normalize = false;
      convolver.buffer = buffer;
    }

    override dispose(): this {
      const held = convolutionOf(this);
      held.disposed = true;
      endWorklet(held.node);
      held.node = null;
      return super.dispose();
    }
  };
  return new LeanReverb(options);
}
