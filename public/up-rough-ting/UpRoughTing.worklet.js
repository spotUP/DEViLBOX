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
    this.inputPtr = 0;
    this.inputBuffer = null;
    this.voiceGain = 1;
    this.voiceLevel = 1;
    this.voiceSend = 0;
    this.voicePlaying = 0;
    this.live = 0;
    this.notes = new Map(); // id of the attack: { pad, key, keys } of the note whose voice it still has; keys: a key of Keys
    this.voiceSettings = []; // [mode, loop, duck] of each voice slot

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
      case 'clock': // the song's place: { time, beat in the bar, sure, bpm, beatsPerBar }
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
      case 'sounds': // the whole set, or with `added` more sounds beside it: { number, rate, channels, pcm: Int16Array }
        this.loadSounds(data.sounds, data.added);
        break;
      case 'voice': // { table: Int32Array of ur_wasm_voice_table, rows, gain, level, send }
        this.voiceGain = data.gain;
        this.voiceLevel = data.level;
        this.voiceSend = data.send;
        new Int32Array(this.module.HEAPU8.buffer, this.module._ur_wasm_voice_table(), data.table.length).set(data.table);
        if (!this.module._ur_wasm_voice_apply(data.rows)) this.port.postMessage({ type: 'voiceShort' });
        break;
      case 'voiceSlots': // [{ slot, rate, channels, mode, loop, duck, pcm: Int16Array, or none to keep the sound, or empty to take it away }]
        this.loadVoiceSlots(data.slots);
        break;
      case 'live': // { state 0 let go, 1 catch the last bar, 2 let go on the next bar line }
        if (this.module) this.module._ur_wasm_live(data.state);
        this.live = -1; // the state is told after each command, also when it stays
        break;
      case 'liveWindow': // { size 0 the bar to 4 a sixteenth, start 0 to 255 of the bar }
        if (this.module) this.module._ur_wasm_live_window(data.size, data.start);
        break;
      case 'punch': // { punch 0 to 9, pressure 0 to 255; 0 lets go }
        this.module._ur_wasm_punch(data.punch, data.pressure);
        break;
      case 'pressure': // { pad 0 to 47, none = all; value 0 to 255 }
        this.module._ur_wasm_pressure(data.pad ?? -1, data.value);
        break;
      case 'modulation': // { value 0 to 255 }: all groups
        this.module._ur_wasm_modulation(-1, data.value);
        break;
      case 'pitchBend': // { value -8192 to 8191 }
        this.module._ur_wasm_bend(data.value);
        break;
      case 'sustain': // { on }
        this.module._ur_wasm_sustain(data.on ? 1 : 0);
        break;
      case 'voicePlay':
        this.module._ur_wasm_voice_trigger(data.slot, data.on ? 1 : 0);
        break;
      case 'dispose':
        this.cleanup();
        break;
    }
  }

  /** Clearing ends every voice, so a sound that is only `added` leaves the running loops alone. */
  loadSounds(sounds, added = false) {
    const m = this.module;
    if (!added) m._ur_wasm_clear();
    const missing = [];
    for (const { number, rate, channels, pcm } of sounds) {
      const at = m._malloc(pcm.length * 2);
      if (at) new Int16Array(m.HEAPU8.buffer, at, pcm.length).set(pcm);
      if (!at || !m._ur_wasm_load(number, at, Math.floor(pcm.length / channels), channels, rate)) missing.push(number);
      if (at) m._free(at);
    }
    if (missing.length) this.port.postMessage({ type: 'soundsMissing', numbers: missing, added });
  }

  loadVoiceSlots(slots) {
    const m = this.module;
    for (const { slot, rate, channels, mode, loop, duck, pcm } of slots) {
      this.voiceSettings[slot] = [mode, loop, duck];
      if (!pcm) { m._ur_wasm_voice_sample(slot, 0, 1, channels, rate, mode, loop, duck); continue; }
      const at = pcm.length ? m._malloc(pcm.length * 2) : 0;
      if (at) new Int16Array(m.HEAPU8.buffer, at, pcm.length).set(pcm);
      const done = m._ur_wasm_voice_sample(slot, at, at ? Math.floor(pcm.length / channels) : 0, channels, rate, mode, loop, duck);
      if (pcm.length && !done) this.port.postMessage({ type: 'soundsMissing', numbers: [`voice slot ${slot + 1}`] });
      if (at) m._free(at);
    }
  }

  /** Ends the sample of a voice slot in every play mode: the core stops a slot that takes its settings again, and keeps its sound. */
  stopVoiceSample() {
    const slot = this.module._ur_wasm_voice_playing() - 1;
    if (slot >= 0) this.module._ur_wasm_voice_sample(slot, 0, 1, 1, 0, ...this.voiceSettings[slot]);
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

      if (!this.module._ur_wasm_voice_start(sr || sampleRate)) this.port.postMessage({ type: 'voiceShort' });
      // one block: left and right out, then left and right in (the microphone)
      this.outputPtrL = this.module._malloc(this.bufferSize * 16);
      this.outputPtrR = this.outputPtrL + this.bufferSize * 4;
      this.inputPtr = this.outputPtrL + this.bufferSize * 8;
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
      this.inputBuffer = new Float32Array(heapF32.buffer, this.inputPtr, this.bufferSize * 2);
      this.lastHeapBuffer = heapF32.buffer;
    }
  }

  cleanup() {
    if (this.module) {
      if (this.outputPtrL) this.module._free(this.outputPtrL);
    }
    this.module = null;
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  applyNoteEvent(ev, now = currentTime) {
    switch (ev.type) {
      // a note of the song starts a loop pad from its beginning every time; a note from the hand switches it off and on
      // `pitch` is the key it plays at; without one the pad sounds at its own pitch
      case 'noteOn':
        // The note takes the voice of another one at its key, or at any key of a pad with one voice: that note's release ends nothing now
        if (ev.id !== undefined) {
          const pad = ev.note - FIRST_NOTE;
          // A pad press leaves a key of Keys its release: on a Loop pad both sound. Where it took the voice, the core ends nothing with it
          for (const [id, n] of this.notes) if (n.pad === pad && (ev.single || n.key === ev.key) && (ev.song || !n.keys)) this.notes.delete(id);
          this.notes.set(ev.id, { pad, key: ev.key, keys: ev.keys });
        }
        if (ev.keys) this.module._ur_wasm_keys_on(ev.note - FIRST_NOTE, ev.pitch, ev.velocity);
        else if (ev.pitch !== undefined) (ev.song ? this.module._ur_wasm_song_key_on : this.module._ur_wasm_key_on)(ev.note - FIRST_NOTE, ev.pitch, ev.velocity);
        else (ev.song ? this.module._ur_wasm_song_on : this.module._ur_wasm_note_on)(ev.note - FIRST_NOTE, ev.velocity);
        break;
      case 'noteOff':
        if (ev.id !== undefined) {
          const n = this.notes.get(ev.id);
          this.notes.delete(ev.id);
          if (n) (n.keys ? this.module._ur_wasm_keys_off : this.module._ur_wasm_key_off)(n.pad, n.key);
        } else if (ev.pitch !== undefined) this.module._ur_wasm_key_off(ev.note - FIRST_NOTE, ev.pitch);
        else this.module._ur_wasm_note_off(ev.note - FIRST_NOTE);
        break;
      case 'clock': {
        const late = Number.isFinite(ev.time) ? Math.max(0, now - ev.time) : 0;
        this.module._ur_wasm_clock(ev.beat, ev.bpm, ev.beatsPerBar, ev.sure ? 1 : 0, late);
        break;
      }
      // `loops`: the song stopped, and the loops started by hand go on
      case 'allNotesOff': this.notes.clear(); (ev.loops ? this.module._ur_wasm_song_stop : this.module._ur_wasm_all_off)(); this.stopVoiceSample(); break;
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

    // the microphone, when one is connected: the voice section plays it and its sample slot
    const input = inputs[0], micL = input && input[0], micR = input && (input[1] || input[0]);
    if (micL) {
      this.inputBuffer.set(micL.subarray(0, numSamples));
      this.inputBuffer.set(micR.subarray(0, numSamples), this.bufferSize);
    }
    const inL = micL ? this.inputPtr : 0, inR = micL ? this.inputPtr + this.bufferSize * 4 : 0;

    // Render in segments so a queued note event keys the engine at its own frame, not at the block start
    let done = 0;
    while (done < numSamples) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev, now));
      const off = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
      const len = off > 0 ? off : numSamples - done;
      this.module._ur_wasm_render(this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);
      this.module._ur_wasm_voice_render(inL && inL + done * 4, inR && inR + done * 4, this.outputPtrL + done * 4, this.outputPtrR + done * 4, len, this.voiceGain, this.voiceLevel, this.voiceSend);
      done += len;
    }
    // the lights of the front: which pads sound, 12 bits a group
    const sounding = [0, 12, 24, 36].map((first) => this.module._ur_wasm_sounding(first));
    if (sounding.join() !== this.sounding) {
      this.sounding = sounding.join();
      this.port.postMessage({ type: 'sounding', groups: sounding });
    }
    // the pads that blink: loops that wait for the bar
    const waiting = [0, 12, 24, 36].map((first) => this.module._ur_wasm_waiting(first));
    if (waiting.join() !== this.waiting) {
      this.waiting = waiting.join();
      this.port.postMessage({ type: 'waiting', groups: waiting });
    }
    const live = this.module._ur_wasm_live_state();
    if (live !== this.live) {
      this.live = live;
      this.port.postMessage({ type: 'live', state: live });
    }
    const playing = this.module._ur_wasm_voice_playing();
    if (playing !== this.voicePlaying) {
      this.voicePlaying = playing;
      this.port.postMessage({ type: 'voicePlaying', slot: playing });
    }
    // process may grow memory; refresh the views before reading
    this.updateBufferViews();

    outputL.set(this.outputBufferL.subarray(0, numSamples));
    outputR.set(this.outputBufferR.subarray(0, numSamples));
    return true;
  }
}

registerProcessor('up-rough-ting-processor', UpRoughTingProcessor);
