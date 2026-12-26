/**
 * loudness-relay.worklet — sample-contiguous frame relay for the loudness meter.
 *
 * Deliberately does NO DSP: it posts copies of every 128-frame render quantum
 * to the main thread, where the tested BS.1770-4 LoudnessMeter core
 * (src/lib/audio/loudnessMeter.ts) does the measurement. This keeps a single
 * source of truth for the standards-critical math while guaranteeing the
 * contiguity that gated Integrated/LRA measurement requires (an AnalyserNode
 * cannot provide that).
 *
 * Batches ~8 quanta (1024 frames) per postMessage to keep message rate ~43/s.
 * Each batch carries the context frame of its first sample, so a recorder
 * (src/lib/export/renderRowsToSample.ts) can cut on the audio clock.
 */
class LoudnessRelayProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._bufL = new Float32Array(1024);
    this._bufR = new Float32Array(1024);
    this._fill = 0;
  }

  process(inputs) {
    const input = inputs[0];
    // A silent input posts what it held: the next batch then starts on its own frame.
    if (!input || input.length === 0 || !input[0]) { this._flush(); return true; }
    const l = input[0];
    const r = input[1] ?? input[0];
    const n = l.length;

    if (this._fill + n > 1024) this._flush();
    if (this._fill === 0) this._frame = currentFrame;
    this._bufL.set(l, this._fill);
    this._bufR.set(r, this._fill);
    this._fill += n;
    if (this._fill >= 1024) this._flush();
    return true;
  }

  _flush() {
    if (this._fill === 0) return;
    const outL = this._bufL.slice(0, this._fill);
    const outR = this._bufR.slice(0, this._fill);
    this.port.postMessage({ l: outL, r: outR, frame: this._frame }, [outL.buffer, outR.buffer]);
    this._fill = 0;
  }
}

registerProcessor('loudness-relay', LoudnessRelayProcessor);
