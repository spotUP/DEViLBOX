/**
 * AudioWorklet processor for every lemus machine (lemus-wasm/src/lemus_abi.h; lemus: AGPL-3.0, https://github.com/lemus-dev/lemus)
 *
 * AudioWorklets do not support dynamic import(): the Emscripten module JS arrives as a string and runs
 * through the Function constructor. A module holds one machine in static state, so every node calls the
 * factory of its machine and gets its own module instance.
 */

import { TimedEventQueue } from '../shared/timedEventQueue.js';
import { hitKitOf } from '../shared/hitKit.js';

// The largest memory of a machine (the TR-909's battery RAM)
const STATE_BYTES = 12288;
// Room for the lamps of a machine that reports brightnesses (the 3630 has 52)
const MAX_LEVELS = 128;
// Compare the memory every 64 blocks, about 6 times a second
const STATE_BLOCKS = 64;
// Strikes of one block of a machine with rendered hits
const MAX_STRIKES = 64;

class LemusProcessor extends AudioWorkletProcessor {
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
    this.statePtr = 0;
    this.state = [];
    this.lamps = 0;
    this.levelsPtr = 0;
    this.levels = [];
    this.blocks = 0;

    // A drum machine whose hits are rendered ahead of time: the kit it shares with the other channels of its instrument
    this.kit = null;
    this.roms = new Map();
    this.transport = null;
    this.strikesPtr = 0;
    this.gainOf = (voice) => this.module._lemus_hit_gain(voice);

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    switch (data.type) {
      case 'init':
        if (data.kit && !this.kit) {
          this.kit = hitKitOf(data.kit.id, data.kit.plan);
          this.kit.join(this);
        }
        await this.initEngine(data);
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
        if (this.initialized) this.module._lemus_set_param(data.index, data.value);
        break;
      case 'setParams':
        if (this.initialized) {
          // A parameter the instrument does not store is undefined (null in a saved song): the engine keeps its default
          for (let i = 0; i < data.values.length; i++) if (Number.isFinite(data.values[i])) this.module._lemus_set_param(i, data.values[i]);
        }
        break;
      case 'loadState':
        if (this.initialized) this.loadState(data.state);
        break;
      case 'rom':
        this.roms.set(data.index, data.data);
        if (this.initialized && this.leads()) this.loadRom(data.index, data.data);
        break;
      case 'hit':
        this.kit?.store(data);
        break;
      case 'bend':
        if (this.initialized) this.module._lemus_bend(data.semitones);
        break;
      case 'transport':
        if (this.initialized) this.module._lemus_transport(data.bpm, data.playing ? 1 : 0);
        break;
      case 'dispose':
        this.leaveKit();
        this.cleanup();
        break;
    }
  }

  /** One of a kit's processors runs the machine's own sequencer, or its pattern would sound once per channel */
  leads() {
    return !this.kit || this.kit.leader === this;
  }

  leaveKit() {
    if (this.kit?.leave(this)) {
      const next = this.kit.leader;
      if (next.initialized) next.takeLead(this.state);
    }
    this.kit = null;
  }

  takeLead(state) {
    if (state?.length) this.loadState(state);
    for (const [index, data] of this.roms) this.loadRom(index, data);
  }

  /** To the panel, whichever channel's synth it listens to */
  tell(message) {
    for (const member of this.kit?.members ?? [this]) member.port.postMessage(message);
  }

  async initEngine({ machine, sampleRate: sr, wasmBinary, jsCode, seed }) {
    try {
      this.cleanup();

      const factories = (globalThis.LemusFactories ??= {});
      if (jsCode && !factories[machine]) {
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
        const factory = new Function(jsCode + '\nreturn createLemus;')();
        if (typeof factory !== 'function') {
          this.port.postMessage({ type: 'error', message: `Failed to load the ${machine} JS module` });
          return;
        }
        factories[machine] = factory;
      }

      if (typeof factories[machine] !== 'function') {
        this.port.postMessage({ type: 'error', message: `${machine} factory not available` });
        return;
      }

      this.module = await factories[machine](wasmBinary ? { wasmBinary } : {});
      if (this.module._lemus_create(sr || sampleRate, seed ?? ((Math.random() * 0x100000000) >>> 0 || 1)) !== 0) {
        this.port.postMessage({ type: 'error', message: 'lemus_create failed' });
        return;
      }
      if (this.kit) {
        this.module._lemus_play_hits(1);
        this.strikesPtr = this.module._malloc(MAX_STRIKES * 4);
      }

      this.outputPtrL = this.module._malloc(this.bufferSize * 4);
      this.outputPtrR = this.module._malloc(this.bufferSize * 4);
      this.inputPtr = this.module._malloc(this.bufferSize * 16); // left, right, side chain left, side chain right
      this.statePtr = this.module._malloc(STATE_BYTES);
      this.state = this.readState();
      this.lamps = 0;
      this.levels = [];
      if (this.module._lemus_levels) this.levelsPtr = this.module._malloc(MAX_LEVELS * 4);
      this.updateBufferViews();
      this.initialized = true;
      if (this.leads()) this.takeLead();
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      console.error('[Lemus Worklet] Init error:', error);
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
      if (this.initialized) this.module._lemus_destroy();
      if (this.outputPtrL) this.module._free(this.outputPtrL);
      if (this.outputPtrR) this.module._free(this.outputPtrR);
      if (this.inputPtr) this.module._free(this.inputPtr);
      if (this.statePtr) this.module._free(this.statePtr);
      if (this.levelsPtr) this.module._free(this.levelsPtr);
      if (this.strikesPtr) this.module._free(this.strikesPtr);
    }
    this.outputPtrL = 0;
    this.outputPtrR = 0;
    this.inputPtr = 0;
    this.statePtr = 0;
    this.levelsPtr = 0;
    this.strikesPtr = 0;
    this.outputBufferL = null;
    this.outputBufferR = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  /** The machine's battery-backed memory (a recorded sequence) */
  readState() {
    const size = Math.min(this.module._lemus_save_state(this.statePtr, STATE_BYTES), STATE_BYTES);
    return Array.from(this.module.HEAPU8.subarray(this.statePtr, this.statePtr + size));
  }

  loadState(state) {
    if (state.length > STATE_BYTES) return;
    this.module.HEAPU8.set(state, this.statePtr);
    this.module._lemus_load_state(this.statePtr, state.length);
    this.state = this.readState();
  }

  loadRom(index, bytes) {
    const at = this.module._malloc(bytes.length);
    this.module.HEAPU8.set(bytes, at);
    if (this.module._lemus_set_rom(index, at, bytes.length) !== 0) this.port.postMessage({ type: 'error', message: `the machine does not take ROM ${index}` });
    this.module._free(at);
  }

  /** Lamps and memory go to the panel only when they change */
  report() {
    const lamps = this.module._lemus_lamps();
    if (lamps !== this.lamps) {
      this.lamps = lamps;
      this.tell({ type: 'lamps', lamps: this.kit ? this.kit.members.reduce((all, m) => all | m.lamps, 0) : lamps });
    }
    // 47 times a second is enough for a panel's lamps, and each change redraws it
    if (this.levelsPtr && (!this.kit || this.blocks % 8 === 0)) {
      const count = Math.min(this.module._lemus_levels(this.levelsPtr, MAX_LEVELS), MAX_LEVELS);
      const now = this.module.HEAPF32.subarray(this.levelsPtr >> 2, (this.levelsPtr >> 2) + count);
      if (count !== this.levels.length || now.some((v, i) => v !== this.levels[i])) {
        this.levels = Array.from(now);
        if (this.leads()) this.tell({ type: 'levels', levels: this.levels });
      }
    }
    if (this.blocks++ % STATE_BLOCKS !== 0 || !this.leads()) return;
    // Compared where it is: the TR-909's is 8 KB, and a copy six times a second is garbage in the audio thread
    const size = Math.min(this.module._lemus_save_state(this.statePtr, STATE_BYTES), STATE_BYTES);
    const heap = this.module.HEAPU8;
    let same = size === this.state.length;
    for (let i = 0; same && i < size; i++) same = heap[this.statePtr + i] === this.state[i];
    if (same) return;
    this.state = this.readState();
    this.tell({ type: 'state', state: this.state });
  }

  applyNoteEvent(ev) {
    switch (ev.type) {
      case 'noteOn':
        // `mode` (td3Step.ts Td3Articulation) only for a machine that takes the tracker's 303 steps
        if (ev.mode === undefined) this.module._lemus_note_on(ev.note, ev.velocity);
        else this.module._lemus_note_step(ev.note, ev.velocity, ev.mode);
        break;
      case 'noteOff': this.module._lemus_note_off(ev.note); break;
      case 'allNotesOff': this.module._lemus_all_notes_off(); break;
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

    // Nothing connected is an empty jack, not silence: a plug in AUDIO IN changes the circuit
    const input = inputs[0]?.[0];
    if (input) {
      this.module.HEAPF32.set(input.subarray(0, numSamples), this.inputPtr >> 2);
      this.module.HEAPF32.set((inputs[0][1] ?? input).subarray(0, numSamples), (this.inputPtr >> 2) + this.bufferSize);
    }
    // The side chain: silence where nothing plays, and a mono key goes to both channels
    if (inputs.length > 1) {
      if (!input) this.module.HEAPF32.fill(0, this.inputPtr >> 2, (this.inputPtr >> 2) + 2 * this.bufferSize);
      const key = inputs[1];
      for (let ch = 0; ch < 2; ch++) {
        const at = (this.inputPtr >> 2) + (2 + ch) * this.bufferSize;
        const samples = key[ch] ?? key[0];
        if (samples) this.module.HEAPF32.set(samples.subarray(0, numSamples), at);
        else this.module.HEAPF32.fill(0, at, at + this.bufferSize);
      }
    }
    const plugged = input !== undefined || inputs.length > 1;

    // Render in segments so a queued note event keys the engine at its own frame, not at the block start
    let done = 0;
    while (done < numSamples) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
      const len = off > 0 ? off : numSamples - done;
      this.module._lemus_process(plugged ? this.inputPtr + done * 4 : 0, this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);
      if (this.kit) {
        const count = this.module._lemus_strikes(this.strikesPtr, MAX_STRIKES);
        const strikes = new Uint32Array(this.module.HEAPF32.buffer, this.strikesPtr, count);
        for (const strike of strikes) this.kit.strike(strike & 0xffff, done + ((strike >>> 16) & 0xff), this, this.gainOf, strike >>> 24);
      }
      done += len;
    }
    // process may grow memory; refresh the views before reading
    this.updateBufferViews();
    if (this.kit) {
      this.kit.mix(this, [this.outputBufferL, this.outputBufferR], numSamples, this.gainOf);
      this.module._lemus_stage(this.outputPtrL, this.outputPtrR, numSamples);
    }

    outputL.set(this.outputBufferL.subarray(0, numSamples));
    outputR.set(this.outputBufferR.subarray(0, numSamples));
    this.report();
    return true;
  }
}

registerProcessor('lemus-processor', LemusProcessor);
