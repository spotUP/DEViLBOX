/**
 * AMB-1 AudioWorklet processor (AMB-1 Ambient Machine engine, charlesvestal/fm1-amb, MPL-2.0)
 *
 * AudioWorklets do not support dynamic import(): the Emscripten module JS arrives as a string and runs
 * through the Function constructor. The engine state in Fm1Amb.wasm is static, so every node calls the
 * factory and gets its own module instance (one module per instrument).
 *
 * AMB-1 is a generator: a note-on sets Root to the note's pitch class and starts the piece; the piece rests
 * (tails ring on) when the last held note is released. The panel's transport buttons arrive as 'transport'.
 */
import { TimedEventQueue } from '../shared/timedEventQueue.js';

class Fm1AmbProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.module = null;
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    /** Notes held: the piece rests when the last one is released */
    this.held = new Set();

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    switch (data.type) {
      case 'init':
        await this.initEngine(data.sampleRate, data.wasmBinary, data.jsCode);
        break;
      case 'noteOn':
      case 'noteOff':
        if (this.initialized && this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        break;
      case 'allNotesOff':
        // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
        if (this.initialized) {
          this.noteEvents.cancelFrom(data.time ?? currentTime);
          if (this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        }
        break;
      case 'setParam':
        if (this.initialized) this.module._fm1amb_set_param(data.index, data.value);
        break;
      case 'setParams':
        if (this.initialized) {
          // A parameter the instrument does not store is undefined (null in a saved song): the engine keeps its default
          for (let i = 0; i < data.values.length; i++) if (Number.isFinite(data.values[i])) this.module._fm1amb_set_param(i, data.values[i]);
        }
        break;
      case 'transport':
        if (this.initialized) this.applyTransport(data.action, data.value);
        break;
      case 'dispose':
        this.disposed = true;
        this.cleanup();
        break;
    }
  }

  async initEngine(sr, wasmBinary, jsCode) {
    try {
      this.cleanup();

      if (jsCode && !globalThis.Fm1AmbFactory) {
        // Emscripten probes a few DOM globals while it starts
        if (typeof globalThis.document === 'undefined') {
          globalThis.document = {
            createElement: () => ({ relList: { supports: () => false }, tagName: 'DIV', rel: '', addEventListener: () => {}, removeEventListener: () => {} }),
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
            getElementsByTagName: () => [],
            head: { appendChild: () => {} },
            addEventListener: () => {},
            removeEventListener: () => {}
          };
        }
        if (typeof globalThis.window === 'undefined') {
          globalThis.window = {
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => {},
            location: { href: '', pathname: '' }
          };
        }
        const factory = new Function(jsCode + '\nreturn createFm1Amb;')();
        if (typeof factory !== 'function') {
          this.port.postMessage({ type: 'error', message: 'Failed to load AMB-1 JS module' });
          return;
        }
        globalThis.Fm1AmbFactory = factory;
      }

      if (typeof globalThis.Fm1AmbFactory !== 'function') {
        this.port.postMessage({ type: 'error', message: 'AMB-1 factory not available' });
        return;
      }

      this.module = await globalThis.Fm1AmbFactory(wasmBinary ? { wasmBinary } : {});
      if (this.module._fm1amb_create(sr || sampleRate) !== 0) {
        this.port.postMessage({ type: 'error', message: 'fm1amb_create failed' });
        return;
      }

      this.outputPtrL = this.module._malloc(this.bufferSize * 4);
      this.outputPtrR = this.module._malloc(this.bufferSize * 4);
      this.updateBufferViews();
      // A dispose that arrived while the module compiled must win, or the engine renders forever unheard
      if (this.disposed) { this.cleanup(); return; }
      this.initialized = true;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      console.error('[AMB-1 Worklet] Init error:', error);
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  updateBufferViews() {
    if (!this.module || !this.outputPtrL) return;
    const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
    if (!heapF32) return;
    if (this.lastHeapBuffer !== heapF32.buffer) {
      this.outputBufferL = new Float32Array(heapF32.buffer, this.outputPtrL, this.bufferSize);
      this.outputBufferR = new Float32Array(heapF32.buffer, this.outputPtrR, this.bufferSize);
      this.lastHeapBuffer = heapF32.buffer;
    }
  }

  cleanup() {
    if (this.module) {
      if (this.initialized) this.module._fm1amb_destroy();
      if (this.outputPtrL) this.module._free(this.outputPtrL);
      if (this.outputPtrR) this.module._free(this.outputPtrR);
    }
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  applyNoteEvent(ev) {
    switch (ev.type) {
      case 'noteOn':
        this.held.add(ev.note);
        this.module._fm1amb_note_on(ev.note, ev.velocity);
        break;
      case 'noteOff':
        this.held.delete(ev.note);
        if (this.held.size === 0) this.module._fm1amb_note_off();
        break;
      case 'allNotesOff':
        this.held.clear();
        this.module._fm1amb_note_off();
        break;
    }
  }

  applyTransport(action, value) {
    const m = this.module;
    switch (action) {
      case 'play': m._fm1amb_play(value ? 1 : 0); break;
      case 'next': m._fm1amb_next(); break;
      case 'freeze': m._fm1amb_freeze(value ? 1 : 0); break;
      case 'seed': m._fm1amb_seed((Math.random() * 65536) | 0); break;
      case 'regrow': m._fm1amb_regrow(); break;
      case 'panic': this.held.clear(); m._fm1amb_play(0); m._fm1amb_panic(); break;
    }
  }

  process(inputs, outputs) {
    // false lets the browser drop the node; a disposed engine must stop costing audio-thread time
    if (this.disposed) return false;
    if (!this.initialized) return true;
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outputL = output[0];
    const outputR = output[1] || output[0];
    const numSamples = Math.min(outputL.length, this.bufferSize);

    this.updateBufferViews();
    if (!this.outputBufferL || !this.outputBufferR) return true;

    // Render in segments so a queued note event keys the engine at its own frame, not at the block start
    let done = 0;
    while (done < numSamples) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
      const len = off > 0 ? off : numSamples - done;
      this.module._fm1amb_process(this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);
      done += len;
    }
    // process may grow memory; refresh the views before reading
    this.updateBufferViews();

    outputL.set(this.outputBufferL.subarray(0, numSamples));
    outputR.set(this.outputBufferR.subarray(0, numSamples));
    return true;
  }
}

registerProcessor('fm1amb-processor', Fm1AmbProcessor);
