// WaveSabre Synth AudioWorklet
// Wraps Falcon and Slaughter synths from WaveSabre

import { TimedEventQueue } from '../shared/timedEventQueue.js';

// Polyfill performance.now() for AudioWorklet context
if (typeof performance === 'undefined') {
  globalThis.performance = {
    now: () => Date.now()
  };
}

// Synth types
const SYNTH_FALCON = 0;
const SYNTH_SLAUGHTER = 1;
const SYNTH_ADULTERY = 2;

const BUFFER_SIZE = 128;

// Live voice report for the editor curves (src/engine/voiceStatus/wasmVoiceStatus.ts): 8 floats per sounding voice
const MAX_REPORTED_VOICES = 64;

class WaveSabreProcessor extends AudioWorkletProcessor {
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
    this.synthType = SYNTH_FALCON; // Default
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.held = new Set(); // keyed notes: the WASM has no all-notes-off
    
    this.port.onmessage = (e) => {
      const { type, data } = e.data;
      
      switch (type) {
        case 'watchVoices':
          this.watchVoices = !!e.data.on;
          break;
        case 'init':
          console.log('[WaveSabre] init received, synthType:', data.synthType || 'falcon');
          this.initWasm(data.wasmBytes, data.synthType || 'falcon');
          break;
        case 'loadGmDls':
          this.loadGmDls(data.dlsData);
          break;
        case 'noteOn':
          console.log('[WaveSabre] noteOn:', data.note, 'vel:', data.velocity, 'ready:', this.ready);
          if (this.ready && this.wavesabre_note_on && this.noteEvents.push({ type, ...data }, currentTime)) {
            this.applyNoteEvent({ type, ...data });
          }
          break;
        case 'noteOff':
          if (this.ready && this.wavesabre_note_off && this.noteEvents.push({ type, ...data }, currentTime)) {
            this.applyNoteEvent({ type, ...data });
          }
          break;
        case 'allNotesOff':
          if (this.ready) {
            // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
            this.noteEvents.cancelFrom(data.time ?? currentTime);
            if (this.noteEvents.push({ type, ...data }, currentTime)) this.applyNoteEvent({ type, ...data });
          }
          break;
        case 'setParameter':
          if (this.ready && this.wavesabre_set_param) {
            console.log('[WaveSabre] setParameter:', data.index, '=', data.value);
            this.wavesabre_set_param(this.synth, data.index, data.value);
          }
          break;
        case 'setParameters':
          if (this.ready && this.wavesabre_set_param && data.params) {
            console.log('[WaveSabre] setParameters:', Object.keys(data.params).length, 'params');
            for (const [index, value] of Object.entries(data.params)) {
              this.wavesabre_set_param(this.synth, parseInt(index), value);
            }
          }
          break;
        case 'setChunk':
          // Load binary preset chunk (VST state from XRNS)
          if (this.ready && this.wavesabre_set_chunk && data.chunk) {
            const chunkBytes = new Uint8Array(data.chunk);
            console.log('[WaveSabre] setChunk:', chunkBytes.length, 'bytes');
            const chunkPtr = this.Module._malloc(chunkBytes.length);
            this.Module.HEAPU8.set(chunkBytes, chunkPtr);
            this.wavesabre_set_chunk(this.synth, chunkPtr, chunkBytes.length);
            this.Module._free(chunkPtr);
            // Verify key params after chunk load (Osc volumes at indices 2, 7, 12)
            if (this.wavesabre_get_param) {
              const osc1Vol = this.wavesabre_get_param(this.synth, 2);
              const osc2Vol = this.wavesabre_get_param(this.synth, 7);
              const osc3Vol = this.wavesabre_get_param(this.synth, 12);
              const masterVol = this.wavesabre_get_param(this.synth, 28);
              console.log('[WaveSabre] After chunk: Osc1Vol=' + osc1Vol.toFixed(3) + 
                          ' Osc2Vol=' + osc2Vol.toFixed(3) + 
                          ' Osc3Vol=' + osc3Vol.toFixed(3) +
                          ' Master=' + masterVol.toFixed(3));
              if (osc1Vol === 0 && osc2Vol === 0 && osc3Vol === 0) {
                console.warn('[WaveSabre] ⚠️ All oscillator volumes are 0 - preset may be silent!');
              }
            }
            console.log('[WaveSabre] Chunk loaded successfully');
          }
          break;
      }
    };
  }

  async initWasm(wasmBytes, synthTypeName) {
    try {
      // Determine synth type
      if (synthTypeName === 'slaughter') {
        this.synthType = SYNTH_SLAUGHTER;
      } else if (synthTypeName === 'adultery') {
        this.synthType = SYNTH_ADULTERY;
      } else {
        this.synthType = SYNTH_FALCON;
      }
      
      // Load module using Emscripten factory pattern
      const moduleFactory = new Function(wasmBytes.jsCode + '\nreturn createWaveSabreSynth;')();
      
      this.Module = await moduleFactory({
        wasmBinary: wasmBytes.wasmBinary
      });
      
      // Wrap functions
      this.wavesabre_set_sample_rate = this.Module.cwrap('wavesabre_set_sample_rate', null, ['number']);
      this.wavesabre_create_falcon = this.Module.cwrap('wavesabre_create_falcon', 'number', []);
      this.wavesabre_create_slaughter = this.Module.cwrap('wavesabre_create_slaughter', 'number', []);
      this.wavesabre_create_adultery = this.Module.cwrap('wavesabre_create_adultery', 'number', []);
      this.wavesabre_set_gmdls_data = this.Module.cwrap('wavesabre_set_gmdls_data', null, ['number', 'number']);
      this.wavesabre_has_gmdls = this.Module.cwrap('wavesabre_has_gmdls', 'number', []);
      this.wavesabre_destroy = this.Module.cwrap('wavesabre_destroy', null, ['number']);
      this.wavesabre_set_param = this.Module.cwrap('wavesabre_set_param', null, ['number', 'number', 'number']);
      this.wavesabre_get_param = this.Module.cwrap('wavesabre_get_param', 'number', ['number', 'number']);
      this.wavesabre_set_chunk = this.Module.cwrap('wavesabre_set_chunk', null, ['number', 'number', 'number']);
      this.wavesabre_note_on = this.Module.cwrap('wavesabre_note_on', null, ['number', 'number', 'number', 'number']);
      this.wavesabre_note_off = this.Module.cwrap('wavesabre_note_off', null, ['number', 'number']);
      this.wavesabre_get_voices = this.Module.cwrap('wavesabre_get_voices', 'number', ['number', 'number', 'number']);
      this.wavesabre_render = this.Module.cwrap('wavesabre_render', null, ['number', 'number', 'number', 'number']);
      
      // Set sample rate
      this.wavesabre_set_sample_rate(sampleRate);
      
      // Create synth
      if (this.synthType === SYNTH_SLAUGHTER) {
        this.synth = this.wavesabre_create_slaughter();
        console.log('[WaveSabre] Created Slaughter synth, ptr:', this.synth);
      } else if (this.synthType === SYNTH_ADULTERY) {
        this.synth = this.wavesabre_create_adultery();
        console.log('[WaveSabre] Created Adultery synth, ptr:', this.synth);
      } else {
        this.synth = this.wavesabre_create_falcon();
        console.log('[WaveSabre] Created Falcon synth, ptr:', this.synth);
      }
      
      // Allocate output buffers in WASM memory
      this.outputPtrL = this.Module._malloc(BUFFER_SIZE * 4);
      this.outputPtrR = this.Module._malloc(BUFFER_SIZE * 4);
      console.log('[WaveSabre] Allocated output buffers, L:', this.outputPtrL, 'R:', this.outputPtrR);
      
      this.ready = true;
      this.port.postMessage({ type: 'ready', synthType: synthTypeName });
    } catch (err) {
      this.port.postMessage({ type: 'error', error: err.message });
    }
  }

  loadGmDls(dlsData) {
    if (!this.Module || !this.wavesabre_set_gmdls_data) {
      this.port.postMessage({ type: 'error', error: 'WASM not ready for GmDls' });
      return;
    }
    try {
      const dataBytes = new Uint8Array(dlsData);
      const ptr = this.Module._malloc(dataBytes.length);
      this.Module.HEAPU8.set(dataBytes, ptr);
      this.wavesabre_set_gmdls_data(ptr, dataBytes.length);
      this.Module._free(ptr);
      this.port.postMessage({ type: 'gmdlsLoaded' });
    } catch (err) {
      this.port.postMessage({ type: 'error', error: 'Failed to load GmDls: ' + err.message });
    }
  }

  applyNoteEvent(ev) {
    if (ev.type === 'allNotesOff') {
      for (const note of [...this.held]) this.applyNoteEvent({ type: 'noteOff', note });
    } else if (ev.type === 'noteOn') {
      this.held.add(ev.note);
      this.wavesabre_note_on(this.synth, ev.note, ev.velocity, 0);
    } else {
      this.held.delete(ev.note);
      this.wavesabre_note_off(this.synth, ev.note);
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
    const heapF32 = this.Module.HEAPF32;
    let maxSample = 0;
    let done = 0;
    while (done < blockSize) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, blockSize - done, sampleRate);
      const len = off > 0 ? off : blockSize - done;
      this.wavesabre_render(this.synth, this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);

      // Copy from WASM memory to output
      const offsetL = (this.outputPtrL + done * 4) / 4;
      const offsetR = (this.outputPtrR + done * 4) / 4;
      for (let i = 0; i < len; i++) {
        left[done + i] = heapF32[offsetL + i];
        right[done + i] = heapF32[offsetR + i];
        const absL = Math.abs(left[done + i]);
        if (absL > maxSample) maxSample = absL;
      }
      done += len;
    }

    if (this.watchVoices && this.wavesabre_get_voices && ++this.voiceCounter >= 6) {
      this.voiceCounter = 0;
      if (!this.voicePtr) this.voicePtr = this.Module._malloc(MAX_REPORTED_VOICES * 8 * 4);
      const n = this.wavesabre_get_voices(this.synth, this.voicePtr, MAX_REPORTED_VOICES);
      const at = this.voicePtr >> 2;
      this.port.postMessage({ type: 'voiceStatus', voices: heapF32.slice(at, at + n * 8) });
    }

    // Log once per second if we have audio
    if (!this._lastLog || currentTime - this._lastLog > 1) {
      if (maxSample > 0.0001) {
        console.log('[WaveSabre] Audio output detected, max:', maxSample.toFixed(4));
      }
      this._lastLog = currentTime;
    }

    return true;
  }
}

registerProcessor('wavesabre-processor', WaveSabreProcessor);
