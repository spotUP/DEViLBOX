/**
 * CloudsWarps.worklet.js - Mutable Instruments Clouds and Warps effect processor.
 * One WASM build for both; the init message says which module this node runs (module: 0 Clouds, 1 Warps).
 * All processors share one WASM instance. WASM binary and JS code are received via postMessage.
 */

// Polyfill URL for AudioWorklet scope — Emscripten's findWasmBinary() calls
// new URL('file.wasm', base) even when wasmBinary is provided directly.
if (typeof URL === 'undefined') {
  globalThis.URL = class URL {
    constructor(path, base) {
      this.href = base ? (base + '/' + path) : path;
      this.pathname = path;
    }
    toString() { return this.href; }
  };
}

let processorRegistered = false;

// Shared WASM module (single instance for all processors)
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
  // Return cached module if already initialized
  if (sharedModule) return sharedModule;

  // If initialization is in progress, wait for it
  if (sharedModulePromise) return sharedModulePromise;

  sharedModulePromise = (async () => {
    // Evaluate the JS code to get the module factory
    let createModule;
    try {
      const wrappedCode = `${jsCode}; return createCloudsWarps;`;
      createModule = new Function(wrappedCode)();
    } catch (evalErr) {
      console.error('Failed to evaluate CloudsWarps JS:', evalErr);
      sharedModulePromise = null;
      throw new Error('Could not evaluate CloudsWarps module factory');
    }

    if (!createModule) {
      sharedModulePromise = null;
      throw new Error('Could not load CloudsWarps module factory');
    }

    // Intercept WebAssembly.instantiate to capture WASM memory
    let capturedMemory = null;
    const origInstantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = async function(...args) {
      const result = await origInstantiate.apply(this, args);
      const instance = result.instance || result;
      if (instance.exports) {
        for (const value of Object.values(instance.exports)) {
          if (value instanceof WebAssembly.Memory) {
            capturedMemory = value;
            break;
          }
        }
      }
      return result;
    };

    let Module;
    try {
      Module = await createModule({ wasmBinary });
    } finally {
      WebAssembly.instantiate = origInstantiate;
    }

    // Store captured memory on Module for later use
    if (capturedMemory && !Module.wasmMemory) {
      Module.wasmMemory = capturedMemory;
    }

    sharedModule = Module;
    return Module;
  })();

  return sharedModulePromise;
}

const BLOCK = 128;

class CloudsWarpsProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.Module = null;
    this.handle = 0;
    this.buffers = 0; // four blocks: in left, in right, out left, out right
    this.heap = null;
    this.disposed = false;
    this.pendingMessages = [];
    this.port.onmessage = this.handleMessage.bind(this);
  }

  async handleMessage(event) {
    const data = event.data;
    if (data.type === 'init') await this.initialize(data);
    else if (data.type === 'parameter') {
      if (this.handle) this.Module._mi_set_param(this.handle, data.paramId, data.value);
      else if (!this.disposed) this.pendingMessages.push(data);
    } else if (data.type === 'dispose') this.cleanup();
  }

  cleanup() {
    this.disposed = true;
    if (this.handle) {
      this.Module._mi_destroy(this.handle);
      this.Module._free(this.buffers);
    }
    this.handle = 0;
    this.buffers = 0;
    this.heap = null;
  }

  async initialize({ wasmBinary, jsCode, module }) {
    try {
      const Module = await getOrCreateModule(wasmBinary, jsCode);
      if (this.disposed) return;
      this.Module = Module;
      this.buffers = Module._malloc(BLOCK * 4 * 4);
      this.handle = Module._mi_create(module, sampleRate);
      for (const m of this.pendingMessages) Module._mi_set_param(this.handle, m.paramId, m.value);
      this.pendingMessages = [];
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      this.port.postMessage({ type: 'error', error: String(error && error.message || error) });
    }
  }

  process(inputs, outputs) {
    if (this.disposed) return false;
    const input = inputs[0];
    const output = outputs[0];
    const left = input && input[0];
    const right = (input && input[1]) || left;
    if (!this.handle) {
      if (left) {
        output[0].set(left);
        if (output[1]) output[1].set(right);
      }
      return true;
    }
    const memory = this.Module.wasmMemory.buffer; // a new buffer after the memory has grown
    if (!this.heap || this.heap.buffer !== memory) this.heap = new Float32Array(memory);
    const at = this.buffers >> 2;
    // No input is silence, not a stop: a frozen cloud or a tail goes on sounding.
    if (left) {
      this.heap.set(left, at);
      this.heap.set(right, at + BLOCK);
    } else this.heap.fill(0, at, at + BLOCK * 2);
    const p = this.buffers;
    this.Module._mi_process(this.handle, p, p + BLOCK * 4, p + BLOCK * 8, p + BLOCK * 12, output[0].length);
    output[0].set(this.heap.subarray(at + BLOCK * 2, at + BLOCK * 2 + output[0].length));
    if (output[1]) output[1].set(this.heap.subarray(at + BLOCK * 3, at + BLOCK * 3 + output[1].length));
    return true;
  }
}

if (!processorRegistered) {
  registerProcessor('clouds-warps-processor', CloudsWarpsProcessor);
  processorRegistered = true;
}
