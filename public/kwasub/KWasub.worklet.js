/**
 * K-WASUB AudioWorklet processor (K-WASUB bass engine by guizmoh, guizmoh/k-wasub_firmware_for_fm1, GPL-3.0-only)
 *
 * AudioWorklets do not support dynamic import(): the Emscripten module JS arrives as a string and runs
 * through the Function constructor. The engine state in KWasub.wasm is static, so every node calls the
 * factory and gets its own module instance (one module per instrument).
 */
import { TimedEventQueue } from '../shared/timedEventQueue.js';

/** The firmware's BEND RANGE parameter (V_BEND in ksub_data.c), in semitones */
const BEND_RANGE_PARAM = 101;

class KWasubProcessor extends AudioWorkletProcessor {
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
    // Hand wheel (-8192..8191) and tracker slide (semitones) share the firmware's one bend word
    this.wheel = 0;
    this.slide = 0;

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
        if (this.initialized) {
          this.module._kwasub_set_param(data.index, data.value);
          if (data.index === BEND_RANGE_PARAM) this.sendBend();
        }
        break;
      case 'setParams':
        if (this.initialized) {
          // A parameter the instrument does not store is undefined (null in a saved song): the engine keeps its default
          for (let i = 0; i < data.values.length; i++) if (Number.isFinite(data.values[i])) this.module._kwasub_set_param(i, data.values[i]);
          this.sendBend();
        }
        break;
      case 'loadPreset':
        if (this.initialized) {
          this.module._kwasub_load_preset(data.preset);
          this.sendBend();
        }
        break;
      case 'setBpm':
        if (this.initialized) this.module._kwasub_set_bpm(data.bpm);
        break;
      case 'commands':
        // What the hardware panel did: its sequencer, drums, ARP and FX LIVE (kwasub-wasm/src/kwasub_relay.h)
        if (this.initialized) for (const word of data.words) this.module._kwasub_command(word);
        break;
      case 'pitchBend':
        this.wheel = data.value - 8192;
        this.sendBend();
        break;
      case 'slide':
        this.slide = data.semitones;
        this.sendBend();
        break;
      case 'dispose':
        this.disposed = true;
        this.cleanup();
        break;
    }
  }

  /** The firmware multiplies the bend word by the patch's range, and takes words past the wheel's own ends. */
  sendBend() {
    if (!this.initialized) return;
    // shortcut: a patch with bend range 0 cannot slide; needs a second bend input in kwasub_shim.c
    const range = this.module._kwasub_get_param(BEND_RANGE_PARAM);
    this.module._kwasub_pitch_bend(Math.round(8192 + this.wheel + (range > 0 ? (this.slide / range) * 8192 : 0)));
  }

  async initEngine(sr, wasmBinary, jsCode) {
    try {
      this.cleanup();

      if (jsCode && !globalThis.KWasubFactory) {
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
        const factory = new Function(jsCode + '\nreturn createKWasub;')();
        if (typeof factory !== 'function') {
          this.port.postMessage({ type: 'error', message: 'Failed to load K-WASUB JS module' });
          return;
        }
        globalThis.KWasubFactory = factory;
      }

      if (typeof globalThis.KWasubFactory !== 'function') {
        this.port.postMessage({ type: 'error', message: 'K-WASUB factory not available' });
        return;
      }

      this.module = await globalThis.KWasubFactory(wasmBinary ? { wasmBinary } : {});
      if (this.module._kwasub_create(sr || sampleRate) !== 0) {
        this.port.postMessage({ type: 'error', message: 'kwasub_create failed' });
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
      console.error('[K-WASUB Worklet] Init error:', error);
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
      if (this.initialized) this.module._kwasub_destroy();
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
        this.module._kwasub_note_on(ev.note, ev.velocity ?? 100);
        break;
      case 'noteOff': this.module._kwasub_note_off(ev.note); break;
      case 'allNotesOff':
        // The panel's sequencer stops with the song: its Play light must follow
        if (this.module._kwasub_playing()) this.port.postMessage({ type: 'stopped' });
        this.module._kwasub_all_notes_off();
        break;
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
      this.module._kwasub_process(this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);
      done += len;
    }
    // process may grow memory; refresh the views before reading
    this.updateBufferViews();

    outputL.set(this.outputBufferL.subarray(0, numSamples));
    outputR.set(this.outputBufferR.subarray(0, numSamples));
    return true;
  }
}

registerProcessor('kwasub-processor', KWasubProcessor);
