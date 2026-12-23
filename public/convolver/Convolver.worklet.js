/**
 * Convolver.worklet.js: the whole reverb effect in one node.
 *
 * Convolution (convolver-wasm/src/convolver.c) plus the dry/wet mix that
 * Tone.Reverb builds from a crossfade of eight nodes. One WASM instance serves
 * every reverb of the context. Owner: src/engine/effects/leanReverb.ts.
 *
 * processorOptions: { wasm: ArrayBuffer, left, right: Float32Array (the response,
 * already at its playing level), wetGain: number }.
 * Messages: { type: 'response', left, right }, { type: 'wetGain', gain }, { type: 'dispose' }.
 */
const QUANTUM = 128;
const HALF_PI = Math.PI / 2;
// -140 dBFS. An echo or a filter in front of the reverb fades towards zero for the better part of a minute; exact zero as
// the test kept the reverb convolving that nothing for as long.
const SILENT = 1e-7;
let kernel = null;
let nextId = 0;

function loadKernel(bytes) {
  if (kernel) return kernel;
  const module = new WebAssembly.Module(bytes);
  // A standalone build asks for at most a few host calls it never makes here.
  const imports = {};
  for (const { module: from, name, kind } of WebAssembly.Module.imports(module)) {
    if (kind === 'function') (imports[from] ??= {})[name] = () => 0;
  }
  const { exports } = new WebAssembly.Instance(module, imports);
  exports._initialize?.();
  kernel = { exports, io: exports.malloc(4 * QUANTUM * 4) };
  return kernel;
}

class ConvolutionReverbProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'wet', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' }];
  }

  constructor(options) {
    super();
    const o = options.processorOptions;
    this.kernel = loadKernel(o.wasm);
    this.id = nextId++;
    this.wetGain = o.wetGain ?? 1;
    this.handle = 0;
    this.pending = null;
    this.fadeIn = false;
    this.quiet = 0;
    this.disposed = false;
    this.load(o.left, o.right);
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'response') this.pending = d;
      else if (d.type === 'wetGain') this.wetGain = d.gain;
      else if (d.type === 'dispose') { this.disposed = true; this.free(); }
    };
  }

  load(left, right) {
    const x = this.kernel.exports;
    this.free();
    this.handle = x.conv_create(left.length, this.id);
    new Float32Array(x.memory.buffer, x.conv_response(this.handle, 0), left.length).set(left);
    new Float32Array(x.memory.buffer, x.conv_response(this.handle, 1), right.length).set(right);
    x.conv_start(this.handle);
    // Blocks of silence after which nothing of the response is left in the kernel.
    this.tail = Math.ceil(left.length / QUANTUM) + 160;
  }

  free() {
    if (this.handle) this.kernel.exports.conv_destroy(this.handle);
    this.handle = 0;
  }

  process(inputs, outputs, parameters) {
    if (this.disposed) return false;
    const input = inputs[0];
    const output = outputs[0];
    const left = input[0];
    const right = input[1] ?? left;

    let sounding = false;
    if (left) {
      for (let i = 0; i < QUANTUM; i++) {
        if (Math.abs(left[i]) > SILENT || Math.abs(right[i]) > SILENT) { sounding = true; break; }
      }
    }
    if (sounding) this.quiet = 0;
    else if (++this.quiet > this.tail) {
      // Nothing in, nothing left to ring: the node rests until its input sounds again.
      if (this.pending) { this.load(this.pending.left, this.pending.right); this.pending = null; }
      return false;
    }

    const x = this.kernel.exports;
    const heap = new Float32Array(x.memory.buffer, this.kernel.io, 4 * QUANTUM);
    if (left) { heap.set(left, 0); heap.set(right, QUANTUM); } else heap.fill(0, 0, 2 * QUANTUM);
    x.conv_process(this.handle, this.kernel.io, this.kernel.io + 2 * QUANTUM * 4);
    // The memory may have grown, and its old view died with it.
    const wet = heap.buffer.byteLength ? heap : new Float32Array(x.memory.buffer, this.kernel.io, 4 * QUANTUM);

    // A new response replaces the old one between a fade out and a fade in of one block each.
    const fadeOut = this.pending !== null;
    const fadeIn = this.fadeIn;
    const mix = parameters.wet;
    const steady = mix.length === 1 || mix[0] === mix[QUANTUM - 1];
    let dryGain = Math.cos(mix[0] * HALF_PI);
    let wetGain = Math.sin(mix[0] * HALF_PI) * this.wetGain;
    for (let ch = 0; ch < output.length; ch++) {
      const out = output[ch];
      const dry = ch === 0 ? left : right;
      const base = (2 + Math.min(ch, 1)) * QUANTUM;
      for (let i = 0; i < QUANTUM; i++) {
        if (!steady) {
          dryGain = Math.cos(mix[i] * HALF_PI);
          wetGain = Math.sin(mix[i] * HALF_PI) * this.wetGain;
        }
        let w = wet[base + i] * wetGain;
        if (fadeOut) w *= 1 - (i + 1) / QUANTUM;
        else if (fadeIn) w *= (i + 1) / QUANTUM;
        out[i] = (dry ? dry[i] * dryGain : 0) + w;
      }
    }
    this.fadeIn = false;
    if (fadeOut) {
      this.load(this.pending.left, this.pending.right);
      this.pending = null;
      this.fadeIn = true;
    }
    return true;
  }
}

registerProcessor('convolution-reverb', ConvolutionReverbProcessor);
