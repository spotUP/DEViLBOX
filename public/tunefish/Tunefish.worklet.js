// Tunefish 4 Synth AudioWorklet
// Wraps Tunefish synth from WASM

// Polyfill performance.now() for AudioWorklet context
if (typeof performance === 'undefined') {
  globalThis.performance = {
    now: () => Date.now()
  };
}

import { TimedEventQueue } from '../shared/timedEventQueue.js';

const BUFFER_SIZE = 128;

// Live voice report for the editor curves (src/engine/voiceStatus/wasmVoiceStatus.ts): 12 floats per voice
const VOICE_STRIDE = 12;
const MAX_VOICES = 16;

class TunefishProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // One engine per node: every node of a context shares this file's variables
    this.Module = null;
    this.synth = null;
    this.ready = false;
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.watchVoices = false;
    this.voiceCounter = 0;
    this.voicePtr = 0;
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();

    this.port.onmessage = (e) => {
      const { type, data } = e.data;
      
      switch (type) {
        case 'watchVoices':
          this.watchVoices = !!e.data.on;
          break;
        case 'init':
          this.initWasm(data.wasmBytes);
          break;
        case 'noteOn':
          if (this.ready && this.tunefish_note_on && this.noteEvents.push({ type, ...data }, currentTime)) {
            this.tunefish_note_on(this.synth, data.note, data.velocity);
          }
          break;
        case 'noteOff':
          if (this.ready && this.tunefish_note_off && this.noteEvents.push({ type, ...data }, currentTime)) {
            this.tunefish_note_off(this.synth, data.note);
          }
          break;
        case 'allNotesOff':
          if (this.ready && this.tunefish_all_notes_off) {
            // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
            this.noteEvents.cancelFrom(data.time ?? currentTime);
            if (this.noteEvents.push({ type, ...data }, currentTime)) this.tunefish_all_notes_off(this.synth);
          }
          break;
        case 'setParameter':
          if (this.ready && this.tunefish_set_param) {
            this.tunefish_set_param(this.synth, data.index, data.value);
          }
          break;
        case 'setParameters':
          if (this.ready && this.tunefish_set_param && data.params) {
            for (const [index, value] of Object.entries(data.params)) {
              this.tunefish_set_param(this.synth, parseInt(index), value);
            }
          }
          break;
        case 'pitchBend':
          if (this.ready && this.tunefish_pitch_bend) {
            this.tunefish_pitch_bend(this.synth, data.semitones || 0, data.cents || 0);
          }
          break;
        case 'modWheel':
          if (this.ready && this.tunefish_mod_wheel) {
            this.tunefish_mod_wheel(this.synth, data.amount || 0);
          }
          break;
        case 'getNumParams':
          if (this.ready && this.tunefish_get_num_params) {
            const numParams = this.tunefish_get_num_params();
            this.port.postMessage({ type: 'numParams', count: numParams });
          }
          break;
      }
    };
  }

  async initWasm(wasmBytes) {
    try {
      // Load module using Emscripten factory pattern
      // jsCode is already a string (decoded in main thread since worklet doesn't have TextDecoder)
      // The Emscripten JS defines: var createTunefishSynth = (()=>...)();
      // We wrap it in a function that returns the factory
      const moduleFactory = new Function(wasmBytes.jsCode + '\nreturn createTunefishSynth;')();
      
      this.Module = await moduleFactory({
        wasmBinary: wasmBytes.wasmBinary
      });
      
      // Wrap functions
      this.tunefish_create = this.Module.cwrap('tunefish_create', 'number', ['number']);
      this.tunefish_destroy = this.Module.cwrap('tunefish_destroy', null, ['number']);
      this.tunefish_set_sample_rate = this.Module.cwrap('tunefish_set_sample_rate', null, ['number', 'number']);
      this.tunefish_set_param = this.Module.cwrap('tunefish_set_param', null, ['number', 'number', 'number']);
      this.tunefish_get_param = this.Module.cwrap('tunefish_get_param', 'number', ['number', 'number']);
      this.tunefish_note_on = this.Module.cwrap('tunefish_note_on', null, ['number', 'number', 'number']);
      this.tunefish_note_off = this.Module.cwrap('tunefish_note_off', null, ['number', 'number']);
      this.tunefish_all_notes_off = this.Module.cwrap('tunefish_all_notes_off', null, ['number']);
      this.tunefish_pitch_bend = this.Module.cwrap('tunefish_pitch_bend', null, ['number', 'number', 'number']);
      this.tunefish_mod_wheel = this.Module.cwrap('tunefish_mod_wheel', null, ['number', 'number']);
      this.tunefish_render = this.Module.cwrap('tunefish_render', null, ['number', 'number', 'number', 'number']);
      this.tunefish_get_num_params = this.Module.cwrap('tunefish_get_num_params', 'number', []);
      this.tunefish_get_voices = this.Module.cwrap('tunefish_get_voices', 'number', ['number', 'number', 'number']);
      
      // Create synth instance
      this.synth = this.tunefish_create(sampleRate);
      
      // Allocate output buffers in WASM memory
      this.outputPtrL = this.Module._malloc(BUFFER_SIZE * 4);
      this.outputPtrR = this.Module._malloc(BUFFER_SIZE * 4);
      
      this.ready = true;
      
      // Report ready with parameter count
      const numParams = this.tunefish_get_num_params();
      this.port.postMessage({ type: 'ready', numParams: numParams });
    } catch (err) {
      this.port.postMessage({ type: 'error', error: err.message });
    }
  }

  process(inputs, outputs, parameters) {
    if (!this.ready || !this.synth) {
      return true;
    }

    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const left = output[0];
    const right = output[1] || left;
    const blockSize = left.length;

    // Render in segments so a queued note event keys the synth at its own frame, not at the block start
    let done = 0;
    while (done < blockSize) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => {
        if (ev.type === 'noteOn') this.tunefish_note_on(this.synth, ev.note, ev.velocity);
        else if (ev.type === 'allNotesOff') this.tunefish_all_notes_off(this.synth);
        else this.tunefish_note_off(this.synth, ev.note);
      });
      const off = this.noteEvents.nextOffset(now, blockSize - done, sampleRate);
      const len = off > 0 ? off : blockSize - done;
      this.tunefish_render(this.synth, this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);

      // Copy from WASM memory to output (heap view re-read: render may grow memory)
      const heapF32 = this.Module.HEAPF32;
      const offsetL = (this.outputPtrL + done * 4) / 4;
      const offsetR = (this.outputPtrR + done * 4) / 4;
      for (let i = 0; i < len; i++) {
        left[done + i] = heapF32[offsetL + i];
        right[done + i] = heapF32[offsetR + i];
      }
      done += len;
    }

    if (this.watchVoices && this.tunefish_get_voices && ++this.voiceCounter >= 6) {
      this.voiceCounter = 0;
      if (!this.voicePtr) this.voicePtr = this.Module._malloc(MAX_VOICES * VOICE_STRIDE * 4);
      const n = this.tunefish_get_voices(this.synth, this.voicePtr, MAX_VOICES);
      const at = this.voicePtr >> 2;
      this.port.postMessage({ type: 'voiceStatus', stride: VOICE_STRIDE, voices: this.Module.HEAPF32.slice(at, at + n * VOICE_STRIDE) });
    }

    return true;
  }
}

registerProcessor('tunefish-processor', TunefishProcessor);
