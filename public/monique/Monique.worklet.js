/**
 * Monique.worklet.js — AudioWorklet processor for Monique Monosynth
 * Uses WASMSynthBase Embind API (class-based: MoniqueSynth)
 */

// AudioWorkletGlobalScope has no `performance` — polyfill for Emscripten's emscripten_get_now()
if (typeof performance === 'undefined') {
  globalThis.performance = { now: () => currentTime * 1000 };
}

import { TimedEventQueue } from '../shared/timedEventQueue.js';

class MoniqueProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.synth = null;
    this.Module = null;
    this.isInitialized = false;
    this.pendingMessages = [];
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this._wasmMemory = null;
    this._bufferSize = 128;
    // Hand wheel (-1..1, 2 semitones) and tracker slide (semitones) share the engine's one bend
    this.wheel = 0;
    this.slide = 0;
    // The engine's own note-off ignores its sustain pedal, so the keys let go under the pedal wait here
    this.pedalDown = false;
    this.heldKeys = new Set();

    this.port.onmessage = this.handleMessage.bind(this);
  }

  async handleMessage(event) {
    const { type, ...data } = event.data;

    switch (type) {
      case 'init':
        await this.initialize(data);
        break;

      case 'noteOn':
        if (this.synth && this.isInitialized) {
          if (this.noteEvents.push(event.data, currentTime)) this.applyNoteEvent(event.data);
        } else {
          this.pendingMessages.push(event.data);
        }
        break;

      case 'noteOff':
        if (this.synth && this.isInitialized) {
          if (this.noteEvents.push(event.data, currentTime)) this.applyNoteEvent(event.data);
        }
        break;

      case 'allNotesOff':
        if (this.synth && this.isInitialized) {
          // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
          this.noteEvents.cancelFrom(data.time ?? currentTime);
          if (this.noteEvents.push(event.data, currentTime)) this.applyNoteEvent(event.data);
        }
        break;

      case 'setParam':
        if (this.synth && this.isInitialized) {
          this.synth.setParameter(data.index, data.value);
        } else {
          this.pendingMessages.push(event.data);
        }
        break;

      case 'pitchBend':
        this.wheel = data.value;
        this.sendBend();
        break;

      case 'slide':
        this.slide = data.semitones;
        this.sendBend();
        break;

      case 'sustain':
        this.pedalDown = data.down;
        if (!data.down) this.releaseHeldKeys();
        break;

      case 'dispose':
        this.cleanup();
        break;
    }
  }

  sendBend() {
    if (this.synth && this.isInitialized) this.synth.pitchBend(Math.round(8192 + this.wheel * 8192 + this.slide * 4096));
  }

  releaseHeldKeys() {
    if (this.synth) for (const key of this.heldKeys) this.synth.noteOff(key);
    this.heldKeys.clear();
  }

  applyNoteEvent(ev) {
    if (!this.synth) return;
    switch (ev.type) {
      case 'noteOn':
        this.releaseHeldKeys();
        this.synth.noteOn(ev.note, ev.velocity || 100);
        this._audioDetected = false; // Reset to detect audio from this note
        break;
      case 'noteOff':
        if (this.pedalDown) this.heldKeys.add(ev.note);
        else this.synth.noteOff(ev.note);
        break;
      case 'allNotesOff':
        if (ev.sustained !== undefined) {
          this.heldKeys.add(ev.sustained);
          if (!this.pedalDown) this.releaseHeldKeys(); // the pedal came up before this release was due
        } else {
          this.heldKeys.clear();
          this.synth.allNotesOff();
        }
        break;
    }
  }

  cleanup() {
    if (this.Module && this.outputPtrL) {
      this.Module._free(this.outputPtrL);
      this.outputPtrL = 0;
    }
    if (this.Module && this.outputPtrR) {
      this.Module._free(this.outputPtrR);
      this.outputPtrR = 0;
    }
    this.outputBufferL = null;
    this.outputBufferR = null;
    this.synth = null;
    this.isInitialized = false;
  }

  async initialize(data) {
    try {
      const { wasmBinary, jsCode } = data;
      if (!wasmBinary || !jsCode) {
        throw new Error('Missing wasmBinary or jsCode in init message');
      }

      // Evaluate JS to get the module factory
      let createModule;
      try {
        const wrappedCode = `${jsCode}; return typeof createMoniqueModule !== 'undefined' ? createMoniqueModule : null;`;
        createModule = new Function(wrappedCode)();
      } catch (evalErr) {
        console.error('[Monique Worklet] Failed to evaluate JS:', evalErr);
        throw new Error('Could not evaluate Monique module factory');
      }

      if (!createModule) {
        throw new Error('Could not load createMoniqueModule factory');
      }

      // Intercept WebAssembly.instantiate to capture WASM memory
      let capturedMemory = null;
      const origInstantiate = WebAssembly.instantiate;
      WebAssembly.instantiate = async function (...args) {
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

      this.Module = Module;

      // Create synth instance via Embind class
      const SynthClass = Module.MoniqueSynth;
      if (!SynthClass) {
        throw new Error('WASM module does not export MoniqueSynth class');
      }
      this.synth = new SynthClass();
      this.synth.initialize(data.sampleRate || sampleRate);

      // Allocate output buffers (128 = Web Audio standard quantum size)
      this._bufferSize = 128;
      this.outputPtrL = Module._malloc(this._bufferSize * 4);
      this.outputPtrR = Module._malloc(this._bufferSize * 4);

      // Get WASM memory
      const wasmMem = Module.wasmMemory || capturedMemory;
      this._wasmMemory = wasmMem;

      const heapBuffer = Module.HEAPF32
        ? Module.HEAPF32.buffer
        : wasmMem ? wasmMem.buffer : null;

      if (!heapBuffer) {
        throw new Error('Cannot access WASM memory buffer');
      }

      this.outputBufferL = new Float32Array(heapBuffer, this.outputPtrL, this._bufferSize);
      this.outputBufferR = new Float32Array(heapBuffer, this.outputPtrR, this._bufferSize);

      this.isInitialized = true;

      // Replay pending messages
      for (const msg of this.pendingMessages) {
        this.handleMessage({ data: msg });
      }
      this.pendingMessages = [];

      this.port.postMessage({ type: 'ready' });
    } catch (err) {
      console.error('[Monique Worklet] Init failed:', err);
      this.port.postMessage({ type: 'error', error: err.message || String(err) });
    }
  }

  process(inputs, outputs, parameters) {
    if (!this.synth || !this.isInitialized) {
      return true;
    }

    const outputL = outputs[0]?.[0];
    const outputR = outputs[0]?.[1] || outputs[0]?.[0];
    if (!outputL) return true;

    const numSamples = outputL.length;

    try {
      // Render in segments so a queued note event keys the synth at its own frame, not at the block start
      let done = 0;
      while (done < numSamples) {
        const now = currentTime + done / sampleRate;
        this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
        const off = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
        const len = off > 0 ? off : numSamples - done;
        this.synth.process(this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);
        done += len;
      }

      // Refresh views if WASM memory was resized
      const currentBuffer = this._wasmMemory
        ? this._wasmMemory.buffer
        : this.Module.HEAPF32 ? this.Module.HEAPF32.buffer : null;
      if (currentBuffer && this.outputBufferL.buffer !== currentBuffer) {
        this.outputBufferL = new Float32Array(currentBuffer, this.outputPtrL, this._bufferSize);
        this.outputBufferR = new Float32Array(currentBuffer, this.outputPtrR, this._bufferSize);
      }

      outputL.set(this.outputBufferL.subarray(0, numSamples));
      if (outputR !== outputL) {
        outputR.set(this.outputBufferR.subarray(0, numSamples));
      }

      // Audio level monitoring — log once when audio starts/stops
      if (!this._audioDetected) this._audioDetected = false;
      let peak = 0;
      for (let i = 0; i < numSamples; i++) {
        const v = Math.abs(outputL[i]);
        if (v > peak) peak = v;
      }
      if (peak > 0.0001 && !this._audioDetected) {
        this._audioDetected = true;
        this.port.postMessage({ type: 'audioLevel', peak, status: 'producing audio' });
      }
    } catch (error) {
      console.error('[Monique Worklet] process error:', error);
    }

    return true;
  }
}

registerProcessor('monique-processor', MoniqueProcessor);
