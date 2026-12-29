/**
 * AudioWorklet processor for the DMX (dmx-wasm/src/dmx_bridge.cpp, a port of MAME's driver).
 *
 * AudioWorklets do not support dynamic import(): the Emscripten module JS arrives as a string and runs
 * through the Function constructor. A module holds one machine, so every node makes its own module instance.
 */

import { TimedEventQueue } from '../shared/timedEventQueue.js';

const BLOCK = 128;
const RAM_SIZE = 0x2000;
/** Rows of the 48 front buttons, the footswitches and the trigger inputs (dmx_machine.h Row): what they do ends up in the RAM */
const FIRST_BUTTON = 24;
/** Seconds after the last button before the RAM is sent to the page for the song */
const SETTLE = 1;

class OberheimDMXProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.module = null;
    this.outputPtr = 0;
    this.outputs = null;
    this.initialized = false;
    this.firmware = false;
    this.saveIn = 0;       // frames until the RAM is sent; 0: nothing to send
    this.savedRam = null;

    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  async handleMessage(data) {
    if (data.type === 'init') return this.initEngine(data);
    if (data.type === 'dispose') return this.cleanup();
    if (!this.initialized) return undefined;
    switch (data.type) {
      case 'noteOn':
      case 'level':
        if (this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        break;
      case 'allNotesOff':
        // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows. A struck drum rings out.
        this.noteEvents.cancelFrom(data.time ?? currentTime);
        break;
      case 'setParam':
        this.module._dmx_set_param(data.index, data.value);
        if (data.index >= FIRST_BUTTON && this.firmware) this.saveIn = SETTLE * sampleRate;
        break;
      case 'setParams':
        data.values.forEach((value, index) => this.module._dmx_set_param(index, value));
        break;
      case 'transport':
        this.module._dmx_transport(data.bpm, data.playing ? 1 : 0);
        break;
      case 'rom':
        this.module.HEAPU8.set(data.data.subarray(0, this.module._dmx_rom_size()), this.module._dmx_rom());
        this.firmware = data.firmware;
        this.module._dmx_roms_changed(1, data.firmware ? 1 : 0);
        break;
      case 'loadRam':
        this.module.HEAPU8.set(data.data.subarray(0, RAM_SIZE), this.module._dmx_ram());
        this.savedRam = data.data;
        this.module._dmx_reset();
        break;
    }
    return undefined;
  }

  async initEngine({ sampleRate: rate, wasmBinary, jsCode }) {
    try {
      this.cleanup();
      if (jsCode && !globalThis.createOberheimDMX) {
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
        globalThis.createOberheimDMX = new Function(jsCode + '\nreturn createOberheimDMX;')();
      }
      this.module = await globalThis.createOberheimDMX({ wasmBinary });
      this.module._dmx_create(rate || sampleRate);
      this.outputPtr = this.module._malloc(2 * BLOCK * 4);
      this.initialized = true;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      console.error('[OberheimDMX Worklet] Init error:', error);
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  cleanup() {
    if (this.initialized) {
      this.module._dmx_destroy();
      this.module._free(this.outputPtr);
    }
    this.module = null;
    this.outputPtr = 0;
    this.outputs = null;
    this.initialized = false;
  }

  applyNoteEvent(ev) {
    if (ev.type === 'noteOn') this.module._dmx_note(ev.card, ev.variation, ev.level);
    else this.module._dmx_note_level(ev.card, ev.level);
  }

  process(_inputs, outputs) {
    if (!this.initialized) return true;
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const numSamples = Math.min(output[0].length, BLOCK);
    const left = this.outputPtr, right = left + BLOCK * 4;

    // Render in segments so a queued note strikes at its own frame, not at the block start
    let done = 0;
    while (done < numSamples) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
      const len = off > 0 ? off : numSamples - done;
      this.module._dmx_process(left + done * 4, right + done * 4, len);
      done += len;
    }
    // read through a view of the memory as it is now
    if (this.outputs?.[0].buffer !== this.module.HEAPF32.buffer) {
      this.outputs = [left, right].map((at) => new Float32Array(this.module.HEAPF32.buffer, at, BLOCK));
    }
    output.forEach((channel, i) => channel.set(numSamples === BLOCK ? this.outputs[i & 1] : this.outputs[i & 1].subarray(0, numSamples)));

    if (this.module._dmx_display_changed()) {
      const at = this.module._dmx_display();
      this.port.postMessage({ type: 'display', text: this.module.HEAPU8.slice(at, at + 16) });
    }
    if (this.saveIn > 0 && (this.saveIn -= numSamples) <= 0) {
      this.saveIn = 0;
      this.saveRam();
    }
    return true;
  }

  saveRam() {
    const at = this.module._dmx_ram();
    const ram = this.module.HEAPU8.slice(at, at + RAM_SIZE);
    if (this.savedRam && ram.every((byte, i) => byte === this.savedRam[i])) return;
    this.savedRam = ram;
    this.port.postMessage({ type: 'ram', data: ram });
  }
}

registerProcessor('oberheim-dmx-processor', OberheimDMXProcessor);
