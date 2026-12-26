/**
 * Up Rough Ting AudioWorklet processor: the kit of up-rough-ting/core over the Amiga Hybrid's 68k core
 *
 * AudioWorklets do not support dynamic import(): the Emscripten module JS arrives as a string and runs
 * through the Function constructor. The kit in UpRoughTing.wasm is static, so every node calls the
 * factory and gets its own module instance (one module per instrument).
 */

import { TimedEventQueue } from '../shared/timedEventQueue.js';

/** MIDI note of pad 1 (UR_FIRST_NOTE in up-rough-ting/core/ur_core.h) */
const FIRST_NOTE = 36;

class UpRoughTingProcessor extends AudioWorkletProcessor {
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

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    if (data.type === 'init') return this.initEngine(data.sampleRate, data.wasmBinary, data.jsCode);
    if (!this.initialized) return;
    switch (data.type) {
      case 'noteOn':
      case 'noteOff':
        if (this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        break;
      case 'allNotesOff':
        // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
        this.noteEvents.cancelFrom(data.time ?? currentTime);
        if (this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        break;
      case 'set': // [block, index, number of the control, value] each
        for (const [block, index, id, value] of data.values) this.module._ur_wasm_set(block, index, id, value);
        break;
      case 'sounds': // the whole set: { number, rate, channels, pcm: Int16Array }
        this.loadSounds(data.sounds);
        break;
      case 'dispose':
        this.cleanup();
        break;
    }
  }

  loadSounds(sounds) {
    const m = this.module;
    m._ur_wasm_clear();
    const missing = [];
    for (const { number, rate, channels, pcm } of sounds) {
      const at = m._malloc(pcm.length * 2);
      if (at) new Int16Array(m.HEAPU8.buffer, at, pcm.length).set(pcm);
      if (!at || !m._ur_wasm_load(number, at, Math.floor(pcm.length / channels), channels, rate)) missing.push(number);
      if (at) m._free(at);
    }
    if (missing.length) this.port.postMessage({ type: 'soundsMissing', numbers: missing });
  }

  async initEngine(sr, wasmBinary, jsCode) {
    try {
      this.cleanup();

      if (jsCode && !globalThis.UpRoughTingFactory) {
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
        const factory = new Function(jsCode + '\nreturn createUpRoughTing;')();
        if (typeof factory !== 'function') {
          this.port.postMessage({ type: 'error', message: 'Failed to load UpRoughTing JS module' });
          return;
        }
        globalThis.UpRoughTingFactory = factory;
      }

      if (typeof globalThis.UpRoughTingFactory !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Up Rough Ting factory not available' });
        return;
      }

      this.module = await globalThis.UpRoughTingFactory(wasmBinary ? { wasmBinary } : {});
      if (!this.module._ur_wasm_start(sr || sampleRate)) {
        this.port.postMessage({ type: 'error', message: 'the 68k core did not start' });
        return;
      }

      this.outputPtrL = this.module._malloc(this.bufferSize * 4);
      this.outputPtrR = this.module._malloc(this.bufferSize * 4);
      this.updateBufferViews();
      this.initialized = true;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      console.error('[Up Rough Ting Worklet] Init error:', error);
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
      if (this.outputPtrL) this.module._free(this.outputPtrL);
      if (this.outputPtrR) this.module._free(this.outputPtrR);
    }
    this.module = null;
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  applyNoteEvent(ev) {
    switch (ev.type) {
      // a note of the song starts a loop pad from its beginning every time; a note from the hand switches it off and on
      case 'noteOn': (ev.song ? this.module._ur_wasm_song_on : this.module._ur_wasm_note_on)(ev.note - FIRST_NOTE, ev.velocity); break;
      case 'noteOff': this.module._ur_wasm_note_off(ev.note - FIRST_NOTE); break;
      case 'allNotesOff': this.module._ur_wasm_all_off(); break;
    }
  }

  process(inputs, outputs) {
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
      this.module._ur_wasm_render(this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);
      done += len;
    }
    // the lights of the front: which pads sound, 12 bits a group
    const sounding = [0, 12, 24, 36].map((first) => this.module._ur_wasm_sounding(first));
    if (sounding.join() !== this.sounding) {
      this.sounding = sounding.join();
      this.port.postMessage({ type: 'sounding', groups: sounding });
    }
    // process may grow memory; refresh the views before reading
    this.updateBufferViews();

    outputL.set(this.outputBufferL.subarray(0, numSamples));
    outputR.set(this.outputBufferR.subarray(0, numSamples));
    return true;
  }
}

registerProcessor('up-rough-ting-processor', UpRoughTingProcessor);
