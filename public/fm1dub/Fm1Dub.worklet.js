/**
 * DUB-1 AudioWorklet processor (DUB-1 Dub Techno Machine engine, sbegueria/fm1-dub, GPL-3.0-only)
 *
 * AudioWorklets do not support dynamic import(): the Emscripten module JS arrives as a string and runs
 * through the Function constructor. The engine state in Fm1Dub.wasm is static, so every node calls the
 * factory and gets its own module instance (one module per instrument). The instrument plays one voice
 * (setVoice: 0 chord, 1-4 ping loops, 5 bass, 6-10 drum pieces, 11 drum kit).
 *
 * The kick's sidechain duck: in amb.c a kick sets the engine's duck, which pulls the chord, pings and bass down.
 * With one engine per instrument the chord's engine never sees the kick, so a kick keyed here is forwarded to
 * every other DUB-1 engine in this context (the processors share one AudioWorkletGlobalScope). Each instance keeps
 * its own output, so the channel strips still mute and mix every lane on its own.
 */
import { TimedEventQueue } from '../shared/timedEventQueue.js';

const VOICE_KICK = 6;
const VOICE_KIT = 11;
const KIT_KICK_NOTE = 36;
/** Live DUB-1 processors in this AudioWorkletGlobalScope */
const engines = new Set();

class Fm1DubProcessor extends AudioWorkletProcessor {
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
    this.voice = 0;
    this.kicks = 0;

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
        if (this.initialized) this.module._fm1dub_set_param(data.index, data.value);
        break;
      case 'setParams':
        if (this.initialized) {
          // A parameter the instrument does not store is undefined (null in a saved song): the engine keeps its default
          for (let i = 0; i < data.values.length; i++) if (Number.isFinite(data.values[i])) this.module._fm1dub_set_param(i, data.values[i]);
        }
        break;
      case 'commands':
        // The panel's Play, Next, mutes, throws, ...: the words its silent screen module posted (fm1dub_relay.h)
        if (this.initialized) for (const word of data.words) this.module._fm1dub_command(word);
        break;
      case 'setVoice':
        this.voice = data.voice;
        break;
      case 'setPool':
        if (this.initialized) this.module._fm1dub_set_pool(data.pool);
        break;
      case 'dispose':
        this.disposed = true;
        this.cleanup();
        break;
    }
  }

  async initEngine(sr, wasmBinary, jsCode) {
    try {
      this.cleanup();

      if (jsCode && !globalThis.Fm1DubFactory) {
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
        const factory = new Function(jsCode + '\nreturn createFm1Dub;')();
        if (typeof factory !== 'function') {
          this.port.postMessage({ type: 'error', message: 'Failed to load DUB-1 JS module' });
          return;
        }
        globalThis.Fm1DubFactory = factory;
      }

      if (typeof globalThis.Fm1DubFactory !== 'function') {
        this.port.postMessage({ type: 'error', message: 'DUB-1 factory not available' });
        return;
      }

      this.module = await globalThis.Fm1DubFactory(wasmBinary ? { wasmBinary } : {});
      if (this.module._fm1dub_create(sr || sampleRate) !== 0) {
        this.port.postMessage({ type: 'error', message: 'fm1dub_create failed' });
        return;
      }

      this.outputPtrL = this.module._malloc(this.bufferSize * 4);
      this.outputPtrR = this.module._malloc(this.bufferSize * 4);
      this.updateBufferViews();
      // A dispose that arrived while the module compiled must win, or the engine renders forever unheard
      if (this.disposed) { this.cleanup(); return; }
      this.initialized = true;
      engines.add(this);
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      console.error('[DUB-1 Worklet] Init error:', error);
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
    engines.delete(this);
    if (this.module) {
      if (this.initialized) this.module._fm1dub_destroy();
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
        this.module._fm1dub_note_on(this.voice, ev.note, ev.velocity);
        if (this.voice === VOICE_KICK || (this.voice === VOICE_KIT && ev.note === KIT_KICK_NOTE)) this.duckPeers();
        break;
      case 'noteOff': this.module._fm1dub_note_off(this.voice, ev.note); break;
      case 'allNotesOff':
        // The panel follows: its Play light goes out
        if (this.module._fm1dub_playing()) this.port.postMessage({ type: 'stopped' });
        this.module._fm1dub_all_notes_off();
        break;
    }
  }

  // The peers render this quantum before or after this one: the duck lands within 128 frames
  duckPeers() {
    for (const peer of engines) if (peer !== this && peer.initialized) peer.module._fm1dub_duck(1);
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
      this.module._fm1dub_process(this.outputPtrL + done * 4, this.outputPtrR + done * 4, len);
      done += len;
    }
    // A kick of the panel's music ducks the other instances as a keyed one does
    const kicks = this.module._fm1dub_hits(0);
    if (kicks !== this.kicks && this.module._fm1dub_playing()) this.duckPeers();
    this.kicks = kicks;
    // process may grow memory; refresh the views before reading
    this.updateBufferViews();

    outputL.set(this.outputBufferL.subarray(0, numSamples));
    outputR.set(this.outputBufferR.subarray(0, numSamples));
    return true;
  }
}

registerProcessor('fm1dub-processor', Fm1DubProcessor);
