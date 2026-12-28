/**
 * V2Synth.worklet.js
 * AudioWorklet for Farbrausch V2 Synth (WASM)
 * 
 * Real-time synthesizer with note-on/off, CC, and patch control.
 */

import { TimedEventQueue } from './shared/timedEventQueue.js';

const RENDER_FRAMES = 128;
// Idle sleep: with no key held and the output under -180 dBFS for this many
// blocks (2 s at 48 kHz, longer than the engine's delay lines) the engine is
// not run. 13 idle instances cost 47 ms of every audio-thread second.
// shortcut: a sleeping engine's global clock stands still; none of its voices sound then.
const SLEEP_AFTER_BLOCKS = 750;
const SLEEP_BELOW = 1e-9;

class V2SynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.initialized = false;
    this.renderBuffer = null;
    // Notes scheduled ahead wait here until their frame (public/shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.held = new Set();   // channel * 128 + note of every key down
    this.quietBlocks = 0;
    this.asleep = false;
    
    this.port.onmessage = (e) => this.handleMessage(e.data);
  }
  
  async handleMessage(msg) {
    // Any message may change what sounds: wake and count the silence anew.
    this.asleep = false;
    this.quietBlocks = 0;
    switch (msg.type) {
      case 'init':
        console.log('[V2Synth] init received, sampleRate:', msg.sampleRate, 'wasmBinary length:', msg.wasmBinary?.length || msg.wasmBinary?.byteLength);
        await this.initModule(msg.sampleRate, msg.wasmBinary, msg.jsCode);
        break;
      case 'loadPatch':
        this.loadPatch(msg.channel, msg.patchData);
        break;
      case 'setGlobals':
        this.setGlobals(msg.globalsData);
        break;
      case 'noteOn':
        // console.log('[V2Synth] noteOn ch:', msg.channel, 'note:', msg.note, 'vel:', msg.velocity, 'init:', this.initialized);
        if (this.noteEvents.push(msg, currentTime)) this.applyNoteEvent(msg);
        break;
      case 'noteOff':
        if (this.noteEvents.push(msg, currentTime)) this.applyNoteEvent(msg);
        break;
      case 'controlChange':
        this.controlChange(msg.channel, msg.cc, msg.value);
        break;
      case 'pitchBend':
        this.pitchBend(msg.channel, msg.value);
        break;
      case 'programChange':
        this.programChange(msg.channel, msg.program);
        break;
      case 'allNotesOff':
        this.noteEvents.cancelFrom(-Infinity, (e) => e.channel === msg.channel);
        this.allNotesOff(msg.channel);
        break;
      case 'allSoundOff':
        this.noteEvents.cancelFrom(-Infinity, (e) => e.channel === msg.channel);
        this.allNotesOff(msg.channel);
        this.controlChange(msg.channel, 120, 0);
        break;
      case 'setLyrics':
        this.setLyrics(msg.text);
        break;
    }
  }
  
  async initModule(sampleRate, wasmBinary, jsCode) {
    try {
      // Convert Uint8Array back to ArrayBuffer if needed (structured clone from main thread)
      const wasmBuffer = wasmBinary instanceof Uint8Array ? wasmBinary.buffer : wasmBinary;

      // Execute the Emscripten module code - append return statement after the var declaration
      let createFn;
      try {
        createFn = new Function(jsCode + '\nreturn createV2Synth;');
      } catch (syntaxErr) {
        throw new Error('new Function() syntax error: ' + syntaxErr.message + ' | jsCode tail: ' + jsCode.slice(-100));
      }
      let createModule;
      try {
        createModule = createFn();
      } catch (callErr) {
        throw new Error('createFn() call error: ' + callErr.message);
      }

      this.module = await createModule({
        wasmBinary: wasmBuffer,
        print: (text) => console.log('[V2Synth]', text),
        printErr: (text) => console.error('[V2Synth]', text),
      });

      // Initialize the V2 synth
      const result = this.module._v2synth_init(sampleRate);

      if (result === 0 || result === 1) {
        this.initialized = true;
        // Pre-allocate render buffer for 128 stereo samples
        this.renderBuffer = this.module._malloc(RENDER_FRAMES * 2 * 4);
        this.port.postMessage({ type: 'initialized' });
        console.log('[V2Synth] Initialized at', sampleRate, 'Hz');
      } else {
        this.port.postMessage({ type: 'error', error: 'Failed to initialize V2 synth: _v2synth_init returned ' + result });
      }
    } catch (error) {
      console.error('[V2Synth] Init error:', error.message || error);
      this.port.postMessage({ type: 'error', error: error.message || String(error) });
    }
  }
  
  loadPatch(channel, patchData) {
    if (!this.initialized) return;
    
    try {
      // Allocate memory for patch data
      const ptr = this.module._v2synth_alloc(patchData.length);
      this.module.HEAPU8.set(patchData, ptr);
      
      // Load the patch
      const result = this.module._v2synth_load_patch(channel, ptr, patchData.length);
      
      // Free the input buffer
      this.module._v2synth_free(ptr);
      
      if (result === 0) {
        this.port.postMessage({ type: 'patchLoaded', channel });
      } else {
        this.port.postMessage({ type: 'error', error: `Failed to load patch on channel ${channel}` });
      }
    } catch (error) {
      this.port.postMessage({ type: 'error', error: error.message });
    }
  }
  
  setGlobals(globalsData) {
    if (!this.initialized) return;
    
    try {
      const ptr = this.module._v2synth_alloc(globalsData.length);
      this.module.HEAPU8.set(globalsData, ptr);
      this.module._v2synth_set_globals(ptr);
      this.module._v2synth_free(ptr);
    } catch (error) {
      this.port.postMessage({ type: 'error', error: error.message });
    }
  }
  
  /** Speech texts for channel 15, one a line. Phoneme text is plain ASCII. */
  setLyrics(text) {
    if (!this.initialized) return;
    const ptr = this.module._v2synth_alloc(text.length + 1);
    for (let i = 0; i < text.length; i++) this.module.HEAPU8[ptr + i] = text.charCodeAt(i) & 0x7f;
    this.module.HEAPU8[ptr + text.length] = 0;
    this.module._v2synth_set_lyrics(ptr);
    this.module._v2synth_free(ptr);
  }

  applyNoteEvent(ev) {
    if (ev.type === 'noteOn') this.noteOn(ev.channel, ev.note, ev.velocity);
    else this.noteOff(ev.channel, ev.note);
  }

  noteOn(channel, note, velocity) {
    if (!this.initialized) return;
    this.held.add(channel * 128 + note);
    this.quietBlocks = 0;
    this.module._v2synth_note_on(channel, note, velocity);
  }
  
  noteOff(channel, note) {
    if (!this.initialized) return;
    this.held.delete(channel * 128 + note);
    this.module._v2synth_note_off(channel, note);
  }
  
  controlChange(channel, cc, value) {
    if (!this.initialized) return;
    this.module._v2synth_control_change(channel, cc, value);
  }
  
  pitchBend(channel, value) {
    if (!this.initialized) return;
    this.module._v2synth_pitch_bend(channel, value);
  }
  
  programChange(channel, program) {
    if (!this.initialized) return;
    this.module._v2synth_program_change(channel, program);
  }
  
  allNotesOff(channel) {
    if (!this.initialized) return;
    // Send note-off for all 128 notes
    for (let note = 0; note < 128; note++) {
      this.module._v2synth_note_off(channel, note);
    }
  }
  
  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    
    const left = output[0];
    const right = output[1] || output[0];
    const numSamples = left.length;
    
    if (!this.initialized || !this.renderBuffer) {
      // Fill with silence
      left.fill(0);
      right.fill(0);
      return true;
    }
    
    // Render in segments so a queued note keys the synth at its own frame, not at the block start
    if (this.asleep) {
      // Outputs arrive zeroed. A queued note wakes the engine one block early at most.
      if (this.noteEvents.events.length === 0) return true;
      this.asleep = false;
    }

    const heapF32 = this.module.HEAPF32;
    const offset = this.renderBuffer / 4; // F32 offset
    let maxSample = 0;
    let done = 0;
    while (done < numSamples) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const at = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
      const len = Math.min(at > 0 ? at : numSamples - done, RENDER_FRAMES);
      this.module._v2synth_render(this.renderBuffer, len);
      // Copy from WASM buffer to output (interleaved stereo F32)
      for (let i = 0; i < len; i++) {
        left[done + i] = heapF32[offset + i * 2];
        right[done + i] = heapF32[offset + i * 2 + 1];
        const abs = Math.max(Math.abs(left[done + i]), Math.abs(right[done + i]));
        if (abs > maxSample) maxSample = abs;
      }
      done += len;
    }

    // Debug: log first frame that has audio
    this.quietBlocks = maxSample < SLEEP_BELOW && this.held.size === 0 && this.noteEvents.events.length === 0 ? this.quietBlocks + 1 : 0;
    if (this.quietBlocks >= SLEEP_AFTER_BLOCKS) { this.asleep = true; this.quietBlocks = 0; }

    if (!this._dbgLogged && maxSample > 0.0001) {
      this._dbgLogged = true;
      // console.log('[V2Synth process] AUDIO DETECTED maxSample=' + maxSample.toFixed(4));
    }
    if (!this._dbgFrames) this._dbgFrames = 0;
    this._dbgFrames++;
    if (this._dbgFrames === 200 && !this._dbgLogged) {
      // console.log('[V2Synth process] 200 frames, maxSample so far=', maxSample, 'initialized=', this.initialized);
    }

    return true;
  }
}

try { registerProcessor('v2-synth-processor', V2SynthProcessor); } catch { /* already registered — harmless on hot reload */ }
