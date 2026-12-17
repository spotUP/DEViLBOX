/**
 * VibeHost.worklet.js - runs one VIBE SDK firmware (built with the VIBE FM SDK) inside an AudioWorklet.
 * All firmware access goes through VibeCore (public/vibe/vibeCore.js), shared with the build script and tests.
 * VibeCore renders at the firmware rate (48 kHz) and resamples to the context rate.
 *
 * Messages in:  init {wasmBinary, sampleRate, files, noteInput, armPlay}, noteOn {note, velocity}, noteOff {note}, allNotesOff,
 *               (note messages may carry `time`, AudioContext seconds: held in a TimedEventQueue until their frame)
 *               setParam {index, value}, event {eventType, id, down, value}, midi {bytes: [status, d1, d2]}, transport {playing, bpm, fromTop}, cvin {volts}, frame, save, dispose,
 *               media {files: {name, bytes}[]} (files for the firmware's media source).
 * Messages out: ready {params}, error {message}, frame {screen, leds, labels, changed}, saved {files}, log {text},
 *               request {what} (vibe_host_request id, or 'media' / 'media-add': the firmware wants files).
 * Input 0 feeds the firmware's IN 1 / IN 2 once it asked for audio input (VIBE_REQ_AUDIO_INPUT).
 */
import { VibeCore } from './vibeCore.js';
import { TimedEventQueue } from '../shared/timedEventQueue.js';

class VibeHostProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = null;
    this.alive = true;
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  async onMessage(msg) {
    if (msg.type === 'init') {
      try {
        const files = new Map(Object.entries(msg.files || {}));
        this.core = await VibeCore.create(msg.wasmBinary, {
          files,
          outRate: msg.sampleRate,
          log: (text) => this.port.postMessage({ type: 'log', text }),
          onRequest: (what) => this.port.postMessage({ type: 'request', what }),
          noteInput: msg.noteInput,
          armPlay: msg.armPlay,
        });
        this.port.postMessage({ type: 'ready', params: this.core.params() });
      } catch (err) {
        this.port.postMessage({ type: 'error', message: String(err && err.message || err) });
      }
      return;
    }
    if (msg.type === 'dispose') { this.alive = false; this.core = null; return; }
    const core = this.core;
    if (!core) return;
    // A throw here would vanish with the async handler and leave the caller's promise hanging: report it
    try { await this.handle(core, msg); } catch (err) {
      this.port.postMessage({ type: 'error', message: `${msg.type}: ${String(err && err.message || err)}` });
    }
  }

  async handle(core, msg) {
    switch (msg.type) {
      case 'noteOn':
      case 'noteOff':
        if (this.noteEvents.push(msg, currentTime)) this.applyNoteEvent(msg);
        break;
      case 'allNotesOff':
        this.noteEvents.cancelFrom(msg.time ?? currentTime);
        if (this.noteEvents.push(msg, currentTime)) this.applyNoteEvent(msg);
        break;
      case 'setParam': core.paramSet(msg.index, msg.value); break;
      case 'event': core.event(msg.eventType, msg.id, msg.down ? 1 : 0, msg.value || 0, 0); break;
      case 'frame': {
        const screen = core.screen();
        this.port.postMessage({
          type: 'frame', screen, leds: core.leds(), labels: core.labels(), link: core.link(), rear: core.rear(), changed: core.changed(),
        }, [screen.buffer]);
        break;
      }
      case 'cvin': core.cvIn(msg.volts); break;
      case 'midi': core.midi(msg.bytes[0], msg.bytes[1], msg.bytes[2]); break;
      case 'transport': core.transport(msg.playing, msg.bpm, msg.fromTop); break;
      case 'media': for (const f of msg.files) core.addMedia(f.name, f.bytes); break;
      case 'save': {
        const files = await core.save();
        this.port.postMessage({ type: 'saved', files: Object.fromEntries(files) });
        break;
      }
    }
  }

  applyNoteEvent(ev) {
    const core = this.core;
    if (!core) return;
    if (ev.type === 'noteOn') core.noteOn(ev.note, ev.velocity);
    else if (ev.type === 'noteOff') core.noteOff(ev.note);
    else if (ev.type === 'allNotesOff') core.allNotesOff();
  }

  process(inputs, outputs) {
    if (!this.alive) return false;
    const out = outputs[0];
    if (!this.core || !out || out.length === 0) return true;
    const l = out[0];
    const r = out[1] || out[0];
    // Render in segments so a queued note keys the firmware at its own frame, not at the block start
    const n = l.length;
    const inp = inputs[0];
    if (this.core.inputOn && inp && inp.length) this.core.feedInput(inp[0], inp[1], n);
    for (let done = 0; done < n;) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
      const off = this.noteEvents.nextOffset(now, n - done, sampleRate);
      const len = off > 0 ? off : n - done;
      this.core.render(l.subarray(done, done + len), r === l ? l.subarray(done, done + len) : r.subarray(done, done + len), len);
      done += len;
    }
    return true;
  }
}

registerProcessor('vibe-host-processor', VibeHostProcessor);
