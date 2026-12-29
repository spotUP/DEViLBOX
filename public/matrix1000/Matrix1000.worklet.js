/**
 * AudioWorklet processor for the Matrix-1000 (matrix1000-wasm/src/matrix1000_bridge.cpp; core: retromulator, GPL-3.0)
 *
 * AudioWorklets do not support dynamic import(): the Emscripten module JS arrives as a string and runs
 * through the Function constructor. A module holds one unit, so every node makes its own module instance.
 */

import { TimedEventQueue } from '../shared/timedEventQueue.js';

const BLOCK = 128;

class Matrix1000Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.module = null;
    this.outputPtr = 0;
    this.output = null;
    this.initialized = false;
    this.voices = 0;

    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  async handleMessage(data) {
    if (data.type === 'init') return this.initEngine(data);
    if (data.type === 'dispose') return this.cleanup();
    if (!this.initialized) return undefined;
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
      case 'setParam':
        this.module._m1000_set_param(data.index, data.value);
        break;
      case 'setParams': {
        const at = this.module._malloc(data.values.length * 4);
        // A row the instrument does not store is undefined (null in a saved song): NaN, and the unit keeps its value
        this.module.HEAPF32.set(data.values.map((v) => v ?? NaN), at >> 2);
        this.module._m1000_set_all(at, data.values.length);
        this.module._free(at);
        break;
      }
      case 'tempo':
        this.module._m1000_tempo(data.bpm);
        break;
    }
    return undefined;
  }

  async initEngine({ sampleRate: rate, wasmBinary, jsCode }) {
    try {
      this.cleanup();
      if (jsCode && !globalThis.createMatrix1000) {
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
        globalThis.createMatrix1000 = new Function(jsCode + '\nreturn createMatrix1000;')();
      }
      this.module = await globalThis.createMatrix1000({ wasmBinary });
      this.module._m1000_create(rate || sampleRate);
      this.outputPtr = this.module._malloc(BLOCK * 4);
      this.voices = 0;
      this.initialized = true;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      console.error('[Matrix1000 Worklet] Init error:', error);
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  cleanup() {
    if (this.initialized) {
      this.module._m1000_destroy();
      this.module._free(this.outputPtr);
    }
    this.module = null;
    this.outputPtr = 0;
    this.output = null;
    this.initialized = false;
  }

  applyNoteEvent(ev) {
    switch (ev.type) {
      case 'noteOn': this.module._m1000_note_on(ev.note, ev.velocity); break;
      case 'noteOff': this.module._m1000_note_off(ev.note); break;
      case 'allNotesOff': this.module._m1000_all_notes_off(); break;
    }
  }

  process(_inputs, outputs) {
    if (!this.initialized) return true;
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const numSamples = Math.min(output[0].length, BLOCK);

    // Render in segments so a queued note event keys the unit at its own frame, not at the block start
    let done = 0;
    while (done < numSamples) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
      const len = off > 0 ? off : numSamples - done;
      this.module._m1000_process(this.outputPtr + done * 4, len);
      done += len;
    }
    // process may grow memory; read through a view of the memory as it is now
    if (this.output?.buffer !== this.module.HEAPF32.buffer) this.output = new Float32Array(this.module.HEAPF32.buffer, this.outputPtr, BLOCK);
    const samples = numSamples === BLOCK ? this.output : this.output.subarray(0, numSamples);
    // The unit is mono
    for (const channel of output) channel.set(samples);

    const voices = this.module._m1000_voices();
    if (voices !== this.voices) {
      this.voices = voices;
      this.port.postMessage({ type: 'voices', voices });
    }
    return true;
  }
}

registerProcessor('matrix1000-processor', Matrix1000Processor);
