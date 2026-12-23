/**
 * ResonanceTamer.worklet.js — AudioWorklet host for the master-bus resonance
 * suppressor. Receives blocks of 128 samples from Web Audio, hands them to
 * the WASM effect which runs an internal STFT (2048 / hop 1024) pipeline.
 *
 * Message contract:
 *   { type: 'init', wasmBinary, jsCode }
 *   { type: 'parameter', paramId, value }
 *   { type: 'dispose' }
 * Sends back:
 *   { type: 'ready' } | { type: 'error', error }
 *
 * Shares a single WASM module across processors (pattern matches the
 * DattorroPlate / SoundTouch worklets already in public/).
 */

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
    let createModule;
    try {
      const wrappedCode = `${jsCode}; return createResonanceTamerModule;`;
      createModule = new Function(wrappedCode)();
    } catch (evalErr) {
      console.error('Failed to evaluate ResonanceTamer JS:', evalErr);
      sharedModulePromise = null;
      throw new Error('Could not evaluate ResonanceTamer module factory');
    }
    if (!createModule) {
      sharedModulePromise = null;
      throw new Error('Could not load ResonanceTamer module factory');
    }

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
    if (capturedMemory && !Module.wasmMemory) Module.wasmMemory = capturedMemory;
    sharedModule = Module;
    return Module;
  })();

  return sharedModulePromise;
}

class ResonanceTamerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.effect = null;
    this.isInitialized = false;
    this.pendingMessages = [];
    this.Module = null;
    this.inputPtrL = 0;
    this.inputPtrR = 0;
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.inputBufferL = null;
    this.inputBufferR = null;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this._wasmMemory = null;
    this.port.onmessage = this.handleMessage.bind(this);
  }

  async handleMessage(event) {
    const { type, ...data } = event.data;
    switch (type) {
      case 'init':
        await this.initialize(data);
        break;
      case 'parameter':
        if (this.effect && this.isInitialized) {
          this.effect.setParameter(data.paramId, data.value);
        } else {
          this.pendingMessages.push(event.data);
        }
        break;
      case 'dispose':
        this.cleanup();
        break;
    }
  }

  cleanup() {
    this.disposed = true;
    if (this.Module) {
      if (this.inputPtrL) this.Module._free(this.inputPtrL);
      if (this.inputPtrR) this.Module._free(this.inputPtrR);
      if (this.outputPtrL) this.Module._free(this.outputPtrL);
      if (this.outputPtrR) this.Module._free(this.outputPtrR);
    }
    this.inputPtrL = 0; this.inputPtrR = 0;
    this.outputPtrL = 0; this.outputPtrR = 0;
    this.inputBufferL = this.inputBufferR = null;
    this.outputBufferL = this.outputBufferR = null;
    if (this.effect) { try { this.effect.delete(); } catch(_) {} }
    this.effect = null;
    this.isInitialized = false;
  }

  async initialize(data) {
    try {
      const { wasmBinary, jsCode } = data;
      if (!wasmBinary || !jsCode) throw new Error('Missing wasmBinary or jsCode');

      const Module = await getOrCreateModule(wasmBinary, jsCode);
      if (this.disposed) return; // removed while loading: an instance made now is never freed
      this.effect = new Module.ResonanceTamerEffect();
      this.effect.initialize(sampleRate);

      const bufferSize = 128 * 4;
      this.inputPtrL = Module._malloc(bufferSize);
      this.inputPtrR = Module._malloc(bufferSize);
      this.outputPtrL = Module._malloc(bufferSize);
      this.outputPtrR = Module._malloc(bufferSize);

      const wasmMem = Module.wasmMemory;
      const heapBuffer = Module.HEAPF32 ? Module.HEAPF32.buffer : (wasmMem ? wasmMem.buffer : null);
      if (!heapBuffer) throw new Error('Cannot access WASM memory buffer');
      this._wasmMemory = wasmMem;

      this.inputBufferL  = new Float32Array(heapBuffer, this.inputPtrL, 128);
      this.inputBufferR  = new Float32Array(heapBuffer, this.inputPtrR, 128);
      this.outputBufferL = new Float32Array(heapBuffer, this.outputPtrL, 128);
      this.outputBufferR = new Float32Array(heapBuffer, this.outputPtrR, 128);

      this.Module = Module;
      this.isInitialized = true;

      for (const msg of this.pendingMessages) this.handleMessage({ data: msg });
      this.pendingMessages = [];
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      console.error('ResonanceTamer initialization error:', error);
      this.port.postMessage({ type: 'error', error: error.message || String(error) });
    }
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    const outputL = output[0];
    const outputR = output[1] || output[0];

    if (!input || !input[0] || !input[0].length) {
      if (outputL) outputL.fill(0);
      if (outputR) outputR.fill(0);
      return true;
    }

    const inputL = input[0];
    const inputR = input[1] || input[0];
    const numSamples = inputL.length;

    if (!this.effect || !this.isInitialized) {
      outputL.set(inputL);
      outputR.set(inputR);
      return true;
    }

    try {
      // Recreate views if WASM memory was resized (grew).
      const currentBuffer = this._wasmMemory
        ? this._wasmMemory.buffer
        : (this.Module.HEAPF32 ? this.Module.HEAPF32.buffer : null);
      if (currentBuffer && this.inputBufferL.buffer !== currentBuffer) {
        this.inputBufferL  = new Float32Array(currentBuffer, this.inputPtrL, 128);
        this.inputBufferR  = new Float32Array(currentBuffer, this.inputPtrR, 128);
        this.outputBufferL = new Float32Array(currentBuffer, this.outputPtrL, 128);
        this.outputBufferR = new Float32Array(currentBuffer, this.outputPtrR, 128);
      }

      this.inputBufferL.set(inputL.subarray(0, numSamples));
      this.inputBufferR.set(inputR.subarray(0, numSamples));

      this.effect.process(
        this.inputPtrL, this.inputPtrR,
        this.outputPtrL, this.outputPtrR,
        numSamples
      );

      outputL.set(this.outputBufferL.subarray(0, numSamples));
      outputR.set(this.outputBufferR.subarray(0, numSamples));
    } catch (_) {
      outputL.set(inputL);
      outputR.set(inputR);
    }
    return true;
  }
}

if (!processorRegistered) {
  registerProcessor('resonance-tamer-processor', ResonanceTamerProcessor);
  processorRegistered = true;
}
