/**
 * idle-gate.js — effect processors stop computing silence.
 *
 * An AudioWorkletProcessor whose process() returns true runs every audio
 * quantum for as long as its node exists, whether anything reaches it. The
 * dub bus's effects are built at boot and live for the session, so with the
 * bus off and the song stopped they processed silence continuously: the
 * RE-201 alone took 35-43 ms of every second of the audio thread (measured
 * 2026-09-28, MCP get_audio_worklet_profile).
 *
 * Loaded before any other module (src/engine/audio/idleGate.ts). It wraps
 * registerProcessor for the effect processors named below: once a
 * processor's input AND its own output have been silent for a second, it
 * writes silence and skips its DSP. It resumes on the first input sample, or
 * on any message to its port (a parameter change can make a generator such
 * as vinyl noise sound without input). Requiring the output to be silent too
 * keeps a ringing reverb or a self-oscillating echo running.
 *
 * Instruments are gated too, under stricter rules (`Instrument` below), but
 * only those whose output after a pause is the output without it. A synth with
 * a free-running oscillator, LFO or noise source would come back at another
 * phase; which ones do is measured in
 * thoughts/shared/research/idle-worklet-cost-2026-12-23.md. The two 303s are
 * the exception: their oscillator stops while they rest (owner, 2026-12-24).
 */
if (!globalThis.__dbxIdleGate) {
  const GATED = new Set([
    're201-processor', 'fil4-processor', 'aelapse-processor', 'tonearm-processor',
    'calf-phaser-processor', 'dattorro-plate-processor', 'ring-mod-processor',
    'bitta-processor', 'vinyl-noise-processor',
    // Measured 2026-10-12 with nothing playing: the master reverb and delay,
    // the DJ decks' Key Lock stretchers and the synth-bus pitch resampler ran
    // 46 ms of every second of the audio thread between them.
    'mverb-processor', 'another-delay-processor', 'signalsmith-stretch',
    'clouds-warps-processor',
    // The drum pad's vocoder and freeze: built with the pad, unheard most of the time.
    'vocoder-processor', 'granular-freeze-processor',
  ]);
  // -80 dBFS. Not lower: the dub bus's external feedback loop keeps a floor
  // near -91 dBFS circulating with nothing playing (measured), which would
  // hold every effect awake. Nothing at -80 dBFS is audible in a mix.
  const SILENT = 1e-4;
  const QUIET_QUANTA = 375;     // ~1 s at 48 kHz
  // Clouds records up to 7.4 s (118784 samples at 16 kHz). Resting sooner would keep old sound and play it at the next wake.
  // The freeze records up to 2 s, and its grains can start a second apart. The vocoder's own noise gate closes over a few seconds.
  const LONG_QUIET_QUANTA = { 'clouds-warps-processor': 3750, 'granular-freeze-processor': 3750, 'vocoder-processor': 3750 };

  // By processor name; the VSTBridge synths share one processor, so those go by synth class.
  const GATED_INSTRUMENTS = new Set(['amsynth-processor', 'HelmSynth', 'db303-processor', 'atek303-processor']);
  // -120 dBFS for 4 s: a tail rings out fully, and a long echo may pause between repeats.
  const INSTRUMENT_SILENT = 1e-6;
  const INSTRUMENT_QUIET_QUANTA = 1500;

  const silent = (ports, limit = SILENT) => {
    for (const port of ports) {
      if (!port) continue;
      for (const ch of port) {
        for (let i = 0; i < ch.length; i++) {
          const v = ch[i];
          if (v > limit || v < -limit) return false;
        }
      }
    }
    return true;
  };

  const zero = (outputs) => {
    for (const port of outputs) for (const ch of port) ch.fill(0);
  };

  /**
   * Every processor stops for good once its node is disposed. Most processors
   * free their WASM on { type: 'dispose' } but keep returning true from
   * process(), and the browser calls a processor that returns true every
   * quantum for as long as it lives, connected or not: each master-chain
   * rebuild left its old EQ8 bands running (14 -> 50 eq8-processor instances
   * after six effect toggles, measured 2026-12-16). Returning false lets the
   * browser drop the node once nothing references it.
   */
  const stopOnDispose = (cls) => {
    const process = cls.prototype.process;
    class Disposable extends cls {
      constructor(...args) {
        super(...args);
        this.port.addEventListener('message', (e) => {
          const d = e.data;
          if (!d || (d.type !== 'dispose' && d.cmd !== 'dispose')) return;
          this.__disposed = true;
          // An open port keeps its handlers, and with them this processor and its wasm memory, for the life of the page.
          // The processor's own handler still gets this message: close() stops later ones only.
          this.port.close?.();
        });
        // Setting onmessage starts a port; a processor that listens to nothing must be started here.
        if (!this.port.onmessage) this.port.start?.();
      }
    }
    Disposable.prototype.process = function (inputs, outputs, parameters) {
      if (this.__disposed) return false;
      return process.call(this, inputs, outputs, parameters);
    };
    return Disposable;
  };

  /**
   * An instrument idles only with no key down (a slow attack is silent too) and no scheduled event still to come.
   * A monophonic synth whose releases do not name every key answers for itself with canRest().
   */
  const gateInstrument = (name, cls) => {
    const process = cls.prototype.process;
    class Instrument extends cls {
      constructor(options) {
        super(options);
        this.__gated = GATED_INSTRUMENTS.has(options?.processorOptions?.synthClassName ?? name);
        this.__quiet = 0;
        this.__held = new Set();
        this.__lastEvent = 0;
        const port = this.port;
        const handler = port.onmessage;
        port.onmessage = (e) => {
          const d = e.data;
          this.__quiet = 0;
          if (d?.time > this.__lastEvent) this.__lastEvent = d.time;
          if (d?.type === 'noteOn') this.__held.add(d.note);
          else if (d?.type === 'allNotesOff' || (d?.type === 'noteOff' && d.note === undefined)) this.__held.clear();
          else if (d?.type === 'noteOff') this.__held.delete(d.note);
          if (handler) handler.call(port, e);
        };
      }
    }
    Instrument.prototype.process = function (inputs, outputs, parameters) {
      if (this.__quiet >= INSTRUMENT_QUIET_QUANTA && currentTime > this.__lastEvent) { zero(outputs); return true; }
      const keep = process.call(this, inputs, outputs, parameters);
      if (this.__gated && (this.canRest ? this.canRest() : this.__held.size === 0) && silent(outputs, INSTRUMENT_SILENT)) this.__quiet++;
      else this.__quiet = 0;
      return keep;
    };
    return Instrument;
  };

  const originalRegister = globalThis.registerProcessor;
  globalThis.registerProcessor = function (name, rawCls) {
    if (typeof rawCls?.prototype?.process !== 'function') return originalRegister.call(this, name, rawCls);
    const cls = stopOnDispose(rawCls);
    if (name === 'vstbridge-processor' || GATED_INSTRUMENTS.has(name)) return originalRegister.call(this, name, gateInstrument(name, cls));
    if (!GATED.has(name)) return originalRegister.call(this, name, cls);
    const process = cls.prototype.process;
    const quietQuanta = LONG_QUIET_QUANTA[name] ?? QUIET_QUANTA;
    class Gated extends cls {
      constructor(...args) {
        super(...args);
        this.__quiet = 0;
        this.__idle = false;
        const port = this.port;
        const handler = port.onmessage;
        port.onmessage = (e) => {
          this.__idle = false;
          this.__quiet = 0;
          if (handler) handler.call(port, e);
        };
      }
    }
    Gated.prototype.process = function (inputs, outputs, parameters) {
      const quietIn = silent(inputs);
      if (this.__idle) {
        if (quietIn) { zero(outputs); return true; }
        this.__idle = false;
        this.__quiet = 0;
      }
      const keep = process.call(this, inputs, outputs, parameters);
      if (quietIn && silent(outputs)) {
        if (++this.__quiet >= quietQuanta) this.__idle = true;
      } else {
        this.__quiet = 0;
      }
      return keep;
    };
    return originalRegister.call(this, name, Gated);
  };
  /**
   * signal-presence: the main thread's view of the same idle state. One node
   * listens to the context's output; it posts { sounding: true } on the first
   * quantum above the threshold and { sounding: false } once the output has
   * stayed under it for HANGOVER_QUANTA, so a reverb or echo tail rings out,
   * and a meter's fall-off is drawn, before anything stops drawing.
   * src/engine/audio/signalPresence.ts creates it.
   */
  const HANGOVER_QUANTA = 750;  // ~2 s at 48 kHz
  class SignalPresence extends AudioWorkletProcessor {
    constructor() {
      super();
      this.sounding = false;
      this.quiet = 0;
    }
    process(inputs) {
      if (!silent(inputs)) {
        this.quiet = 0;
        if (!this.sounding) { this.sounding = true; this.port.postMessage({ sounding: true }); }
      } else if (this.sounding && ++this.quiet >= HANGOVER_QUANTA) {
        this.sounding = false;
        this.port.postMessage({ sounding: false });
      }
      return true;
    }
  }
  originalRegister.call(globalThis, 'signal-presence', SignalPresence);
  globalThis.__dbxIdleGate = true;
}
