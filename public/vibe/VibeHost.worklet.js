/**
 * VibeHost.worklet.js - runs one VIBE SDK firmware (built with the VIBE FM SDK) inside an AudioWorklet.
 * All firmware access goes through VibeCore (public/vibe/vibeCore.js), shared with the build script and tests.
 * VibeCore renders at the firmware rate (48 kHz) and resamples to the context rate.
 *
 * Messages in:  init {wasmBinary, sampleRate, files}, noteOn {note, velocity}, noteOff {note}, allNotesOff,
 *               setParam {index, value}, event {eventType, id, down, value}, frame, save, dispose.
 * Messages out: ready {params}, error {message}, frame {screen, leds, labels, changed}, saved {files}, log {text}.
 */
import { VibeCore } from './vibeCore.js';

class VibeHostProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = null;
    this.alive = true;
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
    // shortcut: note messages apply at the next block, not at msg.time; upgrade to TimedEventQueue for tracker timing.
    switch (msg.type) {
      case 'noteOn': core.noteOn(msg.note, msg.velocity); break;
      case 'noteOff': core.noteOff(msg.note); break;
      case 'allNotesOff': core.allNotesOff(); break;
      case 'setParam': core.paramSet(msg.index, msg.value); break;
      case 'event': core.event(msg.eventType, msg.id, msg.down ? 1 : 0, msg.value || 0, 0); break;
      case 'frame': {
        const screen = core.screen();
        this.port.postMessage({
          type: 'frame', screen, leds: core.leds(), labels: core.labels(), changed: core.changed(),
        }, [screen.buffer]);
        break;
      }
      case 'save': {
        const files = await core.save();
        this.port.postMessage({ type: 'saved', files: Object.fromEntries(files) });
        break;
      }
    }
  }

  process(_inputs, outputs) {
    if (!this.alive) return false;
    const out = outputs[0];
    if (!this.core || !out || out.length === 0) return true;
    const l = out[0];
    const r = out[1] || out[0];
    this.core.render(l, r, l.length);
    return true;
  }
}

registerProcessor('vibe-host-processor', VibeHostProcessor);
