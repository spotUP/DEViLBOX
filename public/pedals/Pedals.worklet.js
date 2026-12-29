/**
 * Pedals.worklet.js — AudioWorklet processor of the four pedals (pedals-wasm/PedalsWASM.cpp).
 */

if (typeof URL === 'undefined') {
  globalThis.URL = class URL {
    constructor(path, base) { this.href = base ? (base + '/' + path) : path; this.pathname = path; }
    toString() { return this.href; }
  };
}

// AudioWorkletGlobalScope lacks WorkerGlobalScope and self, causing Emscripten
// to detect "shell" environment and abort. Shim them for ENVIRONMENT_IS_WORKER.
if (typeof globalThis.WorkerGlobalScope === 'undefined') {
  globalThis.WorkerGlobalScope = globalThis.constructor;
}
if (typeof self === 'undefined') {
  globalThis.self = globalThis;
  if (!self.location) self.location = { href: '' };
}

let sharedModule = null;
let sharedModulePromise = null;

async function getOrCreateModule(wasmBinary, jsCode) {
  if (sharedModule) return sharedModule;
  if (sharedModulePromise) return sharedModulePromise;
  sharedModulePromise = (async () => {
    const wrappedCode = `${jsCode}; return createPedals;`;
    const createModule = new Function(wrappedCode)();
    if (!createModule) throw new Error('No createPedals factory');
    let capturedMemory = null;
    const orig = WebAssembly.instantiate;
    WebAssembly.instantiate = async function (...args) {
      const r = await orig.apply(this, args);
      const inst = r.instance || r;
      if (inst.exports) for (const v of Object.values(inst.exports)) { if (v instanceof WebAssembly.Memory) { capturedMemory = v; break; } }
      return r;
    };
    let M;
    try { M = await createModule({ wasmBinary }); } finally { WebAssembly.instantiate = orig; }
    if (capturedMemory && !M.wasmMemory) M.wasmMemory = capturedMemory;
    sharedModule = M;
    return M;
  })();
  return sharedModulePromise;
}

const FRAMES = 128;

class PedalsProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.handle = -1;
    this.module = null;
    this.disposed = false;
    /** Byte offsets of input left, input right, output left, output right. */
    this.buffers = [];
    this.port.onmessage = ({ data }) => void this.handleMessage(data);
  }

  async handleMessage(data) {
    if (data.type === 'init') await this.start(data);
    else if (data.type === 'parameter' && this.handle >= 0) this.module._pedals_set(this.handle, data.index, data.value);
    else if (data.type === 'dispose') this.cleanup();
  }

  async start({ kind, wasmBinary, jsCode }) {
    try {
      const module = await getOrCreateModule(wasmBinary, jsCode);
      if (this.disposed) return; // removed while loading: an instance made now is never freed
      this.module = module;
      this.buffers = [0, 1, 2, 3].map(() => module._malloc(FRAMES * 4));
      this.handle = module._pedals_create(kind, sampleRate);
      if (this.handle < 0) throw new Error('no free pedal');
      this.port.postMessage({ type: 'ready' });
    } catch (e) {
      this.port.postMessage({ type: 'error', message: e.message });
    }
  }

  cleanup() {
    this.disposed = true;
    if (!this.module) return;
    if (this.handle >= 0) this.module._pedals_destroy(this.handle);
    this.buffers.forEach((p) => this.module._free(p));
    this.handle = -1;
    this.module = null;
  }

  process(inputs, outputs) {
    if (this.disposed) return false;
    const [left, right = left] = inputs[0];
    const [outLeft, outRight] = outputs[0];
    if (this.handle < 0 || !outRight) return true;
    let heap = new Float32Array(this.module.wasmMemory.buffer);
    const [inL, inR, outL, outR] = this.buffers.map((p) => p / 4);
    // Without an input the filters ring out in silence.
    if (left) { heap.set(left, inL); heap.set(right, inR); } else { heap.fill(0, inL, inL + FRAMES); heap.fill(0, inR, inR + FRAMES); }
    this.module._pedals_process(this.handle, ...this.buffers, FRAMES);
    heap = new Float32Array(this.module.wasmMemory.buffer);
    outLeft.set(heap.subarray(outL, outL + FRAMES));
    outRight.set(heap.subarray(outR, outR + FRAMES));
    return true;
  }
}

registerProcessor('pedals-processor', PedalsProcessor);
