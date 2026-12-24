import { endWorklet } from './endWorklet';
import { addWorkletModule } from './loadOnce';

/** ConvolverNode's own normalisation, from the Web Audio specification. */
export function normalizationScale(response: AudioBuffer): number {
  let sum = 0;
  for (let c = 0; c < response.numberOfChannels; c++) for (const v of response.getChannelData(c)) sum += v * v;
  const power = Math.max(Math.sqrt(sum / (response.numberOfChannels * response.length)), 0.000125);
  return (0.00125 / power) * (44100 / response.sampleRate);
}

/** The first `seconds` of a response, left and right, at the level a ConvolverNode plays the whole one. */
export function playedResponse(whole: AudioBuffer, seconds = whole.duration): [Float32Array, Float32Array] {
  const length = Math.min(whole.length, Math.ceil(seconds * whole.sampleRate));
  const scale = normalizationScale(whole);
  const channel = (c: number) => whole.getChannelData(Math.min(c, whole.numberOfChannels - 1)).slice(0, length).map((v) => v * scale);
  return [channel(0), channel(1)];
}

let kernelBytes: Promise<ArrayBuffer> | null = null;
const kernels = new WeakMap<object, Promise<ArrayBuffer | null>>();
const loadedKernels = new WeakMap<object, ArrayBuffer>();

/** The convolution kernel, with its processor registered on `raw`; null where a context cannot run it (the native graph plays then). */
export function loadKernel(raw: BaseAudioContext): Promise<ArrayBuffer | null> {
  let kernel = kernels.get(raw);
  if (!kernel) {
    kernel = (async () => {
      if (!raw.audioWorklet || typeof AudioWorkletNode === 'undefined') return null;
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      kernelBytes ??= fetch(`${base}convolver/Convolver.wasm`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`Convolver.wasm ${r.status}`))));
      const [bytes] = await Promise.all([kernelBytes, addWorkletModule(raw, `${base}convolver/Convolver.worklet.js`)]);
      loadedKernels.set(raw, bytes);
      return bytes;
    })().catch(() => { kernelBytes = null; kernels.delete(raw); return null; }); // the next reverb loads it again
    kernels.set(raw, kernel);
  }
  return kernel;
}

/** A node of the convolution processor. Throws where the context cannot hold it (a wrapped offline context). */
export function createConvolutionNode(raw: BaseAudioContext, wasm: ArrayBuffer, [left, right]: [Float32Array, Float32Array], wetGain: number): AudioWorkletNode {
  return new AudioWorkletNode(raw, 'convolution-reverb', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: { wasm, left, right, wetGain },
  });
}

export interface Convolution {
  readonly input: GainNode;
  readonly output: GainNode;
  setResponse(response: AudioBuffer): void;
  dispose(): void;
}

/**
 * A normalising ConvolverNode's sound (wet only) from the convolution worklet, for about a tenth of its cost. It plays
 * from the moment it is made: until the kernel has loaded, where it cannot run, or if it dies, a ConvolverNode does the
 * work.
 */
export function createConvolution(raw: BaseAudioContext, response: AudioBuffer): Convolution {
  const input = raw.createGain();
  const output = raw.createGain();
  let current = response;
  let worklet: AudioWorkletNode | null = null;
  let native: ConvolverNode | null = null;
  let disposed = false;

  const playNatively = () => {
    native = raw.createConvolver();
    native.buffer = current;
    input.connect(native);
    native.connect(output);
  };

  const playInWorklet = (wasm: ArrayBuffer) => {
    try {
      const node = createConvolutionNode(raw, wasm, playedResponse(current), 1);
      node.parameters.get('wet')!.value = 1;
      node.onprocessorerror = () => {
        if (worklet !== node) return;
        input.disconnect();
        endWorklet(node);
        worklet = null;
        playNatively();
      };
      input.connect(node);
      node.connect(output);
      worklet = node;
    } catch { /* the ConvolverNode plays */ }
  };

  const loaded = loadedKernels.get(raw);
  if (loaded) playInWorklet(loaded);
  if (!worklet) playNatively();
  // Made before the kernel was there (a DJ deck builds its bus at once): the worklet takes over the input when it comes.
  // The ConvolverNode stays on the output, so what it already heard rings out.
  if (!loaded) void loadKernel(raw).then((wasm) => {
    if (!wasm || disposed) return;
    playInWorklet(wasm);
    if (!worklet || !native) return;
    input.disconnect(native);
    native = null;
  });

  return {
    input,
    output,
    setResponse(next) {
      current = next;
      if (worklet) {
        const [left, right] = playedResponse(next);
        worklet.port.postMessage({ type: 'response', left, right });
      } else if (native) native.buffer = next;
    },
    dispose() {
      disposed = true;
      input.disconnect();
      endWorklet(worklet);
      worklet = null;
      native?.disconnect();
      native = null;
      output.disconnect();
    },
  };
}
