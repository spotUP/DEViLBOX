/**
 * MAMEChips AudioWorklet Processor
 * Handles ES5506 (VFX), ES5503 (DOC), Roland SA (D-50), SWP30 (MU-2000), etc.
 */

// Inline init function (self-contained worklet support)
if (!globalThis.initMAMEWasmModule) {
  globalThis.initMAMEWasmModule = async function(wasmBinary, jsCode, factoryName) {
    if (!wasmBinary || !jsCode) throw new Error('Missing wasmBinary or jsCode');
    if (typeof URL === 'undefined') globalThis.URL = class URL { constructor() { this.href = ''; } };
    const processedCode = jsCode.replace(/import\.meta\.url/g, '""').replace(/export\s+default\s+\w+;?/g, '');
    let createModule;
    try {
      const wrappedCode = `${processedCode}; return typeof ${factoryName} !== 'undefined' ? ${factoryName} : (typeof Module !== 'undefined' ? Module : null);`;
      createModule = new Function(wrappedCode)();
    } catch (e) { throw new Error(`Could not evaluate ${factoryName}: ${e.message}`); }
    if (!createModule) throw new Error(`Could not find factory function ${factoryName}`);
    let capturedMemory = null;
    const origInstantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = async function(...args) {
      const result = await origInstantiate.apply(this, args);
      const inst = result.instance || result;
      if (inst.exports) for (const v of Object.values(inst.exports)) if (v instanceof WebAssembly.Memory) { capturedMemory = v; break; }
      return result;
    };
    let Module;
    try { Module = await createModule({ wasmBinary }); } finally { WebAssembly.instantiate = origInstantiate; }
    if (capturedMemory && !Module.wasmMemory) Module.wasmMemory = capturedMemory;
    return Module;
  };
}

// Synth type constants (must match MAMEChips.cpp)
const SynthType = {
  VFX: 0,      // ES5506 (Ensoniq VFX/TS-10)
  DOC: 1,      // ES5503 (Ensoniq DOC/Mirage)
  RSA: 2,      // Roland SA (D-50/D-550)
  SWP30: 3,    // Yamaha SWP30 (MU-2000)
  SEGAPCM: 4,  // Sega PCM
  GA20: 5,     // Irem GA20
  UPD933: 6    // Casio CZ Phase Distortion
};

// ROM_BANK_COUNT in src/engine/chips/mame/mame_stubs.h: mame_set_rom ignores any other bank
const ROM_BANK_COUNT = 5;

class MAMEChipsProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.wasmModule = null;
    this.isInitialized = false;
    this.instances = new Map(); // synthType -> handle

    // Output buffers
    this.leftBuffer = null;
    this.rightBuffer = null;
    this.leftPtr = 0;
    this.rightPtr = 0;

    // ROM in WASM memory per bank: the chips play from it, so it stays until the next one replaces it
    this.romPtrs = new Map();

    // Pending operations
    this.pendingOps = [];

    this.port.onmessage = this.handleMessage.bind(this);

    // Initialize oscilloscope support
    OscilloscopeMixin.init(this);
  }

  async handleMessage(event) {
    const { type, synthType, offset, value, data, romData, ic5, ic6, ic7 } = event.data;

    switch (type) {
      case 'enableOsc':
        this.oscEnabled = event.data.enabled;
        break;

      case 'init':
        await this.initWasm(event.data.wasmBinary, event.data.jsCode);
        break;

      case 'createInstance':
        this.createInstance(synthType, event.data.clock);
        break;

      case 'deleteInstance':
        this.deleteInstance(synthType);
        break;

      case 'write':
        this.pendingOps.push({ type: 'write', synthType, offset, value });
        break;

      case 'write16':
        this.pendingOps.push({ type: 'write16', synthType, offset, value });
        break;

      case 'setRom':
        this.setRom(event.data.bank, romData);
        break;

      case 'loadRSARoms':
        this.loadRSARoms(ic5, ic6, ic7);
        break;

      case 'getStatus':
        this.port.postMessage({
          type: 'status',
          initialized: this.isInitialized,
          instances: Array.from(this.instances.keys())
        });
        break;
    }
  }

  async initWasm(wasmBinary, jsCode) {
    try {
      if (!wasmBinary) {
        // Fetch WASM if not provided
        const response = await fetch('/mame/MAMEChips.wasm');
        wasmBinary = await response.arrayBuffer();
      }

      // Create module from JS code or use minimal instantiation
      let moduleFactory;
      if (jsCode) {
        this.wasmModule = await globalThis.initMAMEWasmModule(wasmBinary, jsCode, 'MAMEChipsEngine');
        this.allocateBuffers(128);
        this.isInitialized = true;
        this.port.postMessage({ type: 'initialized' });
        console.log('[MAMEChips.worklet] WASM initialized');
        return;
      } else {
        // Minimal instantiation
        const wasmModule = await WebAssembly.compile(wasmBinary);
        const memory = new WebAssembly.Memory({ initial: 512, maximum: 2048 });

        this.wasmInstance = await WebAssembly.instantiate(wasmModule, {
          env: {
            memory,
            emscripten_memcpy_js: (dest, src, num) => {
              const heap = new Uint8Array(memory.buffer);
              heap.copyWithin(dest, src, src + num);
            },
            emscripten_resize_heap: () => 0,
            _abort: () => { throw new Error('abort'); },
          },
          wasi_snapshot_preview1: {
            fd_write: () => 0,
            fd_close: () => 0,
            fd_seek: () => 0,
            proc_exit: () => {},
          }
        });

        // Allocate output buffers
        this.allocateBuffers(128);

        this.isInitialized = true;
        this.port.postMessage({ type: 'initialized' });
        console.log('[MAMEChips.worklet] WASM initialized (minimal)');
        return;
      }


    } catch (err) {
      console.error('[MAMEChips.worklet] Init error:', err);
      this.port.postMessage({ type: 'error', message: err.message });
    }
  }

  allocateBuffers(numSamples) {
    if (!this.wasmModule && !this.wasmInstance) return;

    const mod = this.wasmModule || this.wasmInstance.exports;

    // Allocate left and right output buffers
    this.leftPtr = mod._malloc(numSamples * 4);
    this.rightPtr = mod._malloc(numSamples * 4);

    this.bufferSize = numSamples;
  }

  createInstance(synthType, clock) {
    if (!this.isInitialized) return;

    const mod = this.wasmModule || this.wasmInstance.exports;
    const handle = mod._mame_create_instance(synthType, clock);

    if (handle > 0) {
      this.instances.set(synthType, handle);
      console.log(`[MAMEChips.worklet] Created instance type=${synthType} handle=${handle}`);
    }
  }

  deleteInstance(synthType) {
    if (!this.isInitialized) return;

    const handle = this.instances.get(synthType);
    if (handle) {
      const mod = this.wasmModule || this.wasmInstance.exports;
      mod._mame_delete_instance(handle);
      this.instances.delete(synthType);
    }
  }

  /** Copy bytes into WASM memory; the caller frees them. Returns 0 when there is no room. */
  copyIn(mod, data) {
    const bytes = new Uint8Array(data);
    const ptr = mod._malloc(bytes.length);
    if (!ptr) {
      console.error(`[MAMEChips.worklet] No memory for a ROM of ${bytes.length} bytes`);
      return 0;
    }
    new Uint8Array(mod.wasmMemory.buffer).set(bytes, ptr);
    return ptr;
  }

  setRom(bank, romData) {
    if (!this.isInitialized) return;
    if (!Number.isInteger(bank) || bank < 0 || bank >= ROM_BANK_COUNT) {
      console.warn(`[MAMEChips.worklet] No ROM bank ${bank}: ROM not loaded`);
      return;
    }

    const mod = this.wasmModule || this.wasmInstance.exports;
    const ptr = this.copyIn(mod, romData);
    if (!ptr) return;
    mod._mame_set_rom(bank, ptr, romData.byteLength);
    const replaced = this.romPtrs.get(bank);
    if (replaced) mod._free(replaced);
    this.romPtrs.set(bank, ptr);

    console.log(`[MAMEChips.worklet] ROM bank ${bank} loaded: ${romData.byteLength} bytes`);
  }

  loadRSARoms(ic5, ic6, ic7) {
    if (!this.isInitialized) return;

    const handle = this.instances.get(SynthType.RSA);
    if (!handle) return;

    const mod = this.wasmModule || this.wasmInstance.exports;

    const ptrs = [ic5, ic6, ic7].map((rom) => this.copyIn(mod, rom));
    const loaded = ptrs.every(Boolean);
    if (loaded) mod._rsa_load_roms(handle, ptrs[0], ptrs[1], ptrs[2]);
    // load_roms decodes them into the chip's own tables, so nothing points here afterwards
    for (const ptr of ptrs) if (ptr) mod._free(ptr);

    if (loaded) console.log('[MAMEChips.worklet] Roland SA ROMs loaded');
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const left = output[0];
    const right = output[1] || left;
    const numSamples = left.length;

    if (!this.isInitialized) {
      left.fill(0);
      right.fill(0);
      return true;
    }

    const mod = this.wasmModule || this.wasmInstance.exports;

    // Process pending operations
    while (this.pendingOps.length > 0) {
      const op = this.pendingOps.shift();
      const handle = this.instances.get(op.synthType);
      if (!handle) continue;

      if (op.type === 'write') {
        mod._mame_write(handle, op.offset, op.value);
      } else if (op.type === 'write16') {
        mod._mame_write16(handle, op.offset, op.value);
      }
    }

    // Reallocate buffers if size changed
    if (numSamples !== this.bufferSize) {
      if (this.leftPtr) mod._free(this.leftPtr);
      if (this.rightPtr) mod._free(this.rightPtr);
      this.allocateBuffers(numSamples);
    }

    // Clear output
    left.fill(0);
    right.fill(0);

    // Render each active instance and mix
    for (const [synthType, handle] of this.instances) {
      mod._mame_render(handle, this.leftPtr, this.rightPtr, numSamples);

      // Get rendered audio from WASM heap
      const heap = new Float32Array(mod.wasmMemory.buffer);
      const leftOffset = this.leftPtr / 4;
      const rightOffset = this.rightPtr / 4;

      // Mix into output
      for (let i = 0; i < numSamples; i++) {
        left[i] += heap[leftOffset + i];
        right[i] += heap[rightOffset + i];
      }
    }

    // Clamp output
    for (let i = 0; i < numSamples; i++) {
      left[i] = Math.max(-1, Math.min(1, left[i]));
      right[i] = Math.max(-1, Math.min(1, right[i]));
    }

    // Capture oscilloscope data
    OscilloscopeMixin.capture(this, left);

    return true;
  }
}

registerProcessor('mame-chips-processor', MAMEChipsProcessor);
