// Oidos Synth AudioWorklet
// Wraps the WASM Oidos additive synth for real-time audio

import { TimedEventQueue } from '../shared/timedEventQueue.js';

// wasm-bindgen 0.2.88 ABI (oidos-wasm is built with the Rust of the day, which refuses the older 0.2.83 that this glue was
// first written for): a `&mut [f32]` argument is (ptr, len, heapIndex); the wasm copies the result back into the JS array
// through the imports below and frees its own copy.
const heap = new Array(128).fill(undefined);
heap.push(undefined, null, true, false);
let heapNext = heap.length;

function addHeapObject(obj) {
  if (heapNext === heap.length) heap.push(heap.length + 1);
  const idx = heapNext;
  heapNext = heap[idx];
  heap[idx] = obj;
  return idx;
}

function takeObject(idx) {
  const ret = heap[idx];
  if (idx >= 132) {
    heap[idx] = heapNext;
    heapNext = idx;
  }
  return ret;
}

// OidosSynth wrapper class for worklet
class OidosSynthWrapper {
  constructor(wasm, sampleRate) {
    this.wasm = wasm; // each node has its own instance, so its pointers mean nothing in another node's
    this.memory = new Float32Array(wasm.memory.buffer);
    this.ptr = wasm.oidossynth_new(sampleRate);
    this.voiceReport = new Float32Array(16 * 8);
  }

  passArray(arg) {
    const ptr = this.wasm.__wbindgen_malloc(arg.length * 4, 4) >>> 0;
    if (this.memory.byteLength === 0) this.memory = new Float32Array(this.wasm.memory.buffer); // the malloc grew the memory
    this.memory.set(arg, ptr / 4);
    return ptr;
  }

  setParameter(index, value) {
    this.wasm.oidossynth_set_parameter(this.ptr, index, value);
  }

  noteOn(note, velocity) {
    this.wasm.oidossynth_note_on(this.ptr, note, velocity);
  }

  noteOff(note) {
    this.wasm.oidossynth_note_off(this.ptr, note);
  }

  process(output) {
    const ptr0 = this.passArray(output);
    this.wasm.oidossynth_process(this.ptr, ptr0, output.length, addHeapObject(output));
  }

  // Live voice report for the editor curves (src/engine/voiceStatus/wasmVoiceStatus.ts): 8 floats per sounding voice.
  getVoices() {
    if (typeof this.wasm.oidossynth_get_voices !== 'function') return null;
    const ptr0 = this.passArray(this.voiceReport);
    const n = this.wasm.oidossynth_get_voices(this.ptr, ptr0, this.voiceReport.length, addHeapObject(this.voiceReport)) >>> 0;
    return this.voiceReport.slice(0, n * 8);
  }

  getActiveVoices() {
    return this.wasm.oidossynth_get_active_voices(this.ptr) >>> 0;
  }

  free() {
    this.wasm.__wbg_oidossynth_free(this.ptr);
    this.ptr = 0;
  }
}

class OidosProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.synth = null;
    this.ready = false;
    this.outputBuffer = new Float32Array(128);
    this.watchVoices = false;
    this.voiceCounter = 0;
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.held = new Set(); // keyed notes: the WASM has no all-notes-off
    
    this.port.onmessage = (e) => {
      const { type, data } = e.data;
      
      switch (type) {
        case 'init':
          console.log('[Oidos] init received, wasmBytes length:', data.wasmBytes?.byteLength);
          this.initWasm(data.wasmBytes);
          break;
        case 'noteOn':
          if (this.synth && this.noteEvents.push({ type, ...data }, currentTime)) this.applyNoteEvent({ type, ...data });
          break;
        case 'noteOff':
          if (this.synth && this.noteEvents.push({ type, ...data }, currentTime)) this.applyNoteEvent({ type, ...data });
          break;
        case 'allNotesOff':
          if (this.synth) {
            // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
            this.noteEvents.cancelFrom(data.time ?? currentTime);
            if (this.noteEvents.push({ type, ...data }, currentTime)) this.applyNoteEvent({ type, ...data });
          }
          break;
        case 'watchVoices':
          this.watchVoices = !!e.data.on;
          break;
        case 'setParameter':
          if (this.synth) this.synth.setParameter(data.index, data.value);
          break;
        case 'setParameters':
          if (this.synth && data.params) {
            for (const [index, value] of Object.entries(data.params)) {
              this.synth.setParameter(parseInt(index), value);
            }
          }
          break;
      }
    };
  }

  async initWasm(wasmBytes) {
    try {
      const imports = {
        wbg: {
          __wbindgen_copy_to_typed_array: (arg0, arg1, arg2) => {
            const target = heap[arg2];
            new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(new Uint8Array(instance.exports.memory.buffer).subarray(arg0 >>> 0, (arg0 >>> 0) + arg1));
          },
          __wbindgen_object_drop_ref: (arg0) => { takeObject(arg0); },
          __wbindgen_throw: (arg0, arg1) => {
            // TextDecoder may not be available in worklet - use fallback
            let message;
            try {
              const decoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
              message = decoder.decode(new Uint8Array(instance.exports.memory.buffer).subarray(arg0, arg0 + arg1));
            } catch (e) {
              // Fallback: just report the error without decoding
              message = 'WASM error (TextDecoder unavailable)';
            }
            throw new Error(message);
          }
        }
      };

      const module = new WebAssembly.Module(wasmBytes);
      const instance = new WebAssembly.Instance(module, imports);
      this.synth = new OidosSynthWrapper(instance.exports, sampleRate);
      this.ready = true;
      
      this.port.postMessage({ type: 'ready' });
    } catch (err) {
      this.port.postMessage({ type: 'error', error: err.message });
    }
  }

  /** Render output frames [from, from + len) into outputBuffer */
  renderSegment(from, len) {
    this.synth.process(this.outputBuffer.subarray(from, from + len));
  }

  applyNoteEvent(ev) {
    if (ev.type === 'allNotesOff') {
      for (const note of [...this.held]) this.applyNoteEvent({ type: 'noteOff', note });
    } else if (ev.type === 'noteOn') {
      this.held.add(ev.note);
      this.synth.noteOn(ev.note, ev.velocity);
    } else {
      this.held.delete(ev.note);
      this.synth.noteOff(ev.note);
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

    // Ensure output buffer is correct size
    if (this.outputBuffer.length !== blockSize) {
      this.outputBuffer = new Float32Array(blockSize);
    }

    // Generate mono audio in segments so a queued note event keys the synth at its own frame, not at the block start
    let done = 0;
    while (done < blockSize) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, blockSize - done, sampleRate);
      const len = off > 0 ? off : blockSize - done;
      this.renderSegment(done, len);
      done += len;
    }

    // Copy to stereo output
    for (let i = 0; i < blockSize; i++) {
      left[i] = this.outputBuffer[i];
      right[i] = this.outputBuffer[i];
    }

    // about 60 reports a second while an editor curve watches
    if (this.watchVoices && ++this.voiceCounter >= 6) {
      this.voiceCounter = 0;
      const voices = this.synth.getVoices();
      if (voices) this.port.postMessage({ type: 'voiceStatus', voices });
    }

    return true;
  }
}

registerProcessor('oidos-processor', OidosProcessor);
