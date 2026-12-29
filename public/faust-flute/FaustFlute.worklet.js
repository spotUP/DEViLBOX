/**
 * AudioWorklet processor of the Faust Flute: the voices of one wasm module compiled from fluteMIDI.dsp
 * (faust-flute-wasm/README.md). The module is stateless: every voice is a block of its memory, all played by the same code.
 * The order in which a new note takes a voice is that of Faust's own polyphonic processor.
 */
import { TimedEventQueue } from '../shared/timedEventQueue.js';

const BLOCK = 128;
const VOICES = 16;
/** Bytes of one voice, and where its controls are, as the JSON inside the module says (the engine test compares them) */
const VOICE_BYTES = 295152;
const CONTROLS = {
  freq: 270484, gain: 262212, envAttack: 262192, sustain: 262200, gate: 262196,
  mouthPosition: 270500, vibratoFreq: 262180, vibratoGain: 262164, outGain: 262144,
};
const FREE = -1;
const RELEASED = -2;
/**
 * Seconds after the key: the tone is gone after 0.2, but the model's vibrato goes on for ever as a 5 Hz wobble at -42 dB,
 * so the plugin's voices never came to rest. Here a voice fades out from REST on and then costs nothing.
 */
const REST = 0.4, FADE = 0.1;
/**
 * The model plays out of tune (its author: "this model is out of tune and we're not really sure why"): high notes far too
 * low, low notes too high. Measured on the module from 130 to 1300 Hz at 44.1 and 48 kHz, its period is, to a cent,
 *   (0.7605 - 0.142 * mouth position) * (1 / freq + 0.27 / 340) + 7.82 samples
 * for a mouth position of 0.45 to 0.85 (0.27 m and 340 m/s are the model's own). This is that turned round.
 */
const inTune = (hz, mouth) => 1 / ((1 / hz - 7.82 / sampleRate) / (0.7605 - 0.142 * mouth) - 0.27 / 340 || 1e-9);
/** The bend and the slides glide by this much of the way in a block, the smoothing of the model's own bend (0.999 a sample) */
const GLIDE = 1 - 0.999 ** BLOCK;
// Two pointers, then the two output buffers, then the voices
const OUTPUTS = 16;
const LEFT = 32;
const RIGHT = LEFT + BLOCK * 4;
const FIRST_VOICE = RIGHT + BLOCK * 4;

class FaustFluteProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Notes sent ahead with a `time` wait here for their frame (see shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();
    this.dsp = null;
    this.running = true;
    this.date = 0;
    this.voices = [];
    /** Set by the page: whether to correct the pitch, the mouth position that depends on, the bend in semitones, the slide of the song */
    this.tune = { inTune: 0, mouthPosition: 0.5, bend: 0 };
    this.pedal = false;
    this.slide = 1;
    this.ratio = 1;
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  async handleMessage(data) {
    switch (data.type) {
      case 'init':
        await this.start(data);
        break;
      case 'noteOn':
      case 'noteOff':
        if (this.dsp && this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        break;
      case 'allNotesOff':
        // Cancels the notes scheduled at or after it: on Stop the replayer has already sent the coming rows
        if (this.dsp) {
          this.noteEvents.cancelFrom(data.time ?? currentTime);
          if (this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        }
        break;
      case 'setParams':
        if (this.dsp) for (const [name, value] of Object.entries(data.values)) this.setAll(name, value);
        break;
      case 'slide':
        this.slide = data.ratio;
        break;
      case 'dispose':
        this.running = false;
        this.dsp = null;
        this.voices = [];
        break;
    }
  }

  async start({ wasmBinary }) {
    try {
      const pages = Math.ceil((FIRST_VOICE + VOICES * VOICE_BYTES) / 65536);
      const memory = new WebAssembly.Memory({ initial: pages, maximum: pages });
      const { instance } = await WebAssembly.instantiate(wasmBinary, {
        env: { memory, _expf: Math.exp, _powf: Math.pow, _sinf: Math.sin, _tanf: Math.tan },
      });
      if (!this.running) return;
      const dsp = instance.exports;
      new Int32Array(memory.buffer).set([LEFT, RIGHT], OUTPUTS / 4);
      this.left = new Float32Array(memory.buffer, LEFT, BLOCK);
      this.right = new Float32Array(memory.buffer, RIGHT, BLOCK);
      // One voice computes its sine table, the others are copies of it
      dsp.init(FIRST_VOICE, sampleRate);
      const bytes = new Uint8Array(memory.buffer);
      this.voices = Array.from({ length: VOICES }, (_, i) => {
        const at = FIRST_VOICE + i * VOICE_BYTES;
        if (i > 0) bytes.copyWithin(at, FIRST_VOICE, FIRST_VOICE + VOICE_BYTES);
        return { at, state: FREE, date: 0, hz: 440, rest: 0 };
      });
      this.dsp = dsp;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  setAll(name, value) {
    if (!Number.isFinite(value)) return;
    if (name in CONTROLS) for (const { at } of this.voices) this.dsp.setParamValue(at, CONTROLS[name], value);
    if (name === 'sustain') this.pedal = value > 0;
    if (name in this.tune) {
      this.tune[name] = value;
      for (const voice of this.voices) if (voice.state !== FREE) this.setPitch(voice);
    }
  }

  setPitch(voice) {
    const hz = voice.hz * this.ratio;
    this.dsp.setParamValue(voice.at, CONTROLS.freq, this.tune.inTune ? inTune(hz, this.tune.mouthPosition) : hz);
  }

  bendRatio() { return this.slide * 2 ** (this.tune.bend / 12); }

  /** A free voice, else the oldest released one, else the oldest */
  takeVoice() {
    const oldest = (list) => list.reduce((a, b) => (b.date < a.date ? b : a));
    const free = this.voices.find((v) => v.state === FREE);
    if (free) return free;
    const released = this.voices.filter((v) => v.state === RELEASED);
    return oldest(released.length > 0 ? released : this.voices);
  }

  applyNoteEvent(event) {
    const { dsp } = this;
    if (event.type === 'noteOn') {
      const voice = this.takeVoice();
      dsp.instanceClear(voice.at);
      voice.date = this.date++;
      voice.state = event.note;
      voice.rest = 0;
      voice.hz = 440 * 2 ** ((event.note - 69) / 12);
      // A new note starts without the slide of the last one, and at once at the bend
      this.slide = 1;
      this.ratio = this.bendRatio();
      this.setPitch(voice);
      dsp.setParamValue(voice.at, CONTROLS.gate, 1);
      dsp.setParamValue(voice.at, CONTROLS.gain, event.velocity / 127);
      return;
    }
    if (event.type === 'noteOff') {
      const playing = this.voices.filter((v) => v.state === event.note);
      if (playing.length > 0) this.release(playing.reduce((a, b) => (b.date < a.date ? b : a)));
      return;
    }
    for (const voice of this.voices) if (voice.state !== FREE) this.release(voice);
  }

  release(voice) {
    this.dsp.setParamValue(voice.at, CONTROLS.gate, 0);
    voice.state = RELEASED;
  }

  process(_inputs, outputs) {
    const [left, right] = outputs[0];
    if (!this.dsp || !left) return this.running;
    const target = this.bendRatio();
    if (this.ratio !== target) {
      this.ratio = Math.abs(this.ratio - target) < 1e-5 ? target : this.ratio + (target - this.ratio) * GLIDE;
      for (const voice of this.voices) if (voice.state !== FREE) this.setPitch(voice);
    }
    for (let done = 0; done < left.length;) {
      const now = currentTime + done / sampleRate;
      this.noteEvents.drain(now, (event) => this.applyNoteEvent(event));
      const next = this.noteEvents.nextOffset(now, left.length - done, sampleRate);
      const frames = Math.min(BLOCK, next > 0 ? next : left.length - done);
      for (const voice of this.voices) {
        if (voice.state === FREE) continue;
        this.dsp.compute(voice.at, frames, 0, OUTPUTS);
        const resting = voice.state === RELEASED && !this.pedal;
        for (let i = 0; i < frames; i++) {
          const gain = resting ? Math.max(0, Math.min(1, (REST + FADE - (voice.rest + i) / sampleRate) / FADE)) : 1;
          left[done + i] += this.left[i] * gain;
          if (right) right[done + i] += this.right[i] * gain;
        }
        voice.rest = resting ? voice.rest + frames : 0;
        if (voice.rest >= (REST + FADE) * sampleRate) voice.state = FREE;
      }
      done += frames;
    }
    return this.running;
  }
}

// For the engine test
FaustFluteProcessor.layout = { VOICE_BYTES, CONTROLS };
registerProcessor('faust-flute-processor', FaustFluteProcessor);
