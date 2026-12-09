/**
 * scratch-buffer.worklet.js — Unified vinyl scratch engine
 *
 * Architecture inspired by terminatorX (Alexander König):
 *   - Single ring buffer continuously captures the master audio
 *   - When scratch is active, a UNIFIED playback processor reads the
 *     ring buffer at a signed rate (positive=forward, negative=backward)
 *   - Fractional-position tracking with CUBIC HERMITE interpolation
 *   - Per-sample rate smoothing with configurable inertia
 *   - Zero-crossing fade (1ms) at direction changes to prevent clicks
 *   - ALL scratch audio comes from the ring buffer (no live/buffer switching)
 *
 * Two processors share module-level ring buffers (one per deck):
 *   ScratchCaptureProcessor: continuously writes audio into ring buffer
 *   ScratchPlaybackProcessor: reads ring buffer at variable rate with interpolation
 *
 * Ring buffer: 120 s × sampleRate × 2 ch interleaved (L/R)
 */

const BUFFER_SECONDS = 120;

/**
 * Rate smoothing time constant in seconds.
 * 5ms balances between responsive feel and click-free transitions.
 * The worklet interpolates per-sample, so even with 60Hz rate updates
 * from the main thread, the audio is smooth.
 */
const RATE_SMOOTH_SEC = 0.005;

/**
 * Zero-crossing fade duration in samples (~1ms at 48kHz).
 * When rate crosses zero (direction change), we apply a short
 * linear crossfade to prevent discontinuities.
 */
const ZERO_FADE_SAMPLES = 48;

// Module-level shared state (one AudioWorkletGlobalScope per context), one
// slot per bufferId: each DeckScratchBuffer owns its id (DJ decks A/B/C = 0/1/2,
// tracker scratch = 3). Two capture nodes on one id interleave their blocks
// into one tape, so ids must never be shared.
const rings         = [];  // Float32Array per bufferId, lazy-initialized
const writePoss     = [];  // Current write position per bufferId (mod bufLen)
const totalWritten  = [];  // Total frames ever written per bufferId (never wraps)
const frozen        = [];  // Per-buffer freeze state (scratch in progress)
const sourceStopped = [];  // Per-buffer: the source is not playing, so its silence is not recorded

function getOrCreateRing(bufferId, sr) {
  if (!rings[bufferId]) {
    const frames = Math.round(sr * BUFFER_SECONDS);
    rings[bufferId] = new Float32Array(frames * 2); // interleaved L/R
    writePoss[bufferId] = 0;
    totalWritten[bufferId] = 0;
    frozen[bufferId] = false;
    sourceStopped[bufferId] = false;
  }
  return rings[bufferId];
}

/**
 * Cubic Hermite interpolation (4-point, 3rd order).
 * Gives smooth, alias-free interpolation for variable-rate playback.
 *
 * @param {number} y0 sample at pos-1
 * @param {number} y1 sample at pos (floor)
 * @param {number} y2 sample at pos+1
 * @param {number} y3 sample at pos+2
 * @param {number} t  fractional position [0..1)
 * @returns {number} interpolated value
 */
function hermite(y0, y1, y2, y3, t) {
  const c0 = y1;
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * t + c2) * t + c1) * t + c0;
}

// ---------------------------------------------------------------------------
// ScratchCaptureProcessor — taps audio and writes to ring buffer
// ---------------------------------------------------------------------------
class ScratchCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.bufferId     = (options.processorOptions && options.processorOptions.bufferId) ?? 0;
    this.bufferFrames = Math.round(sampleRate * BUFFER_SECONDS);
    this.ring         = getOrCreateRing(this.bufferId, sampleRate);

    // Report write position to main thread every ~50ms
    this._reportEvery       = Math.round(sampleRate * 0.05);
    this._framesSinceReport = 0;
    this._debugPeak = 0;

    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'freeze') {
        frozen[this.bufferId] = true;
      } else if (d.type === 'unfreeze') {
        frozen[this.bufferId] = false;
      } else if (d.type === 'sourceRunning') {
        // A stopped deck's capture would otherwise fill the tape with silence
        // and carry the write position (the needle) away from its last audio.
        sourceStopped[this.bufferId] = !d.running;
      } else if (d.type === 'reset') {
        // Clear the ring buffer and reset counters — call when a new song starts
        // so scratch never plays back audio from a previous song.
        const ring = rings[this.bufferId];
        if (ring) ring.fill(0);
        writePoss[this.bufferId]    = 0;
        totalWritten[this.bufferId] = 0;
        frozen[this.bufferId]       = false;
      }
    };
  }

  process(inputs, outputs) {
    const inp    = inputs[0];
    const out    = outputs[0];
    const frames = (out[0] && out[0].length) ? out[0].length : 128;
    const ring   = this.ring;
    const bf     = this.bufferFrames;
    const isFrozen = frozen[this.bufferId] || sourceStopped[this.bufferId];
    let   wp     = writePoss[this.bufferId];

    // Frozen (the deck stopped, or a scratch holds the tape) nothing is
    // written and the needle does not move: pass the input through and do no
    // per-sample work. Idle decks cost 8 ms of every second of the audio thread
    // here before (measured 2026-10-12), and posted a report every 50 ms that
    // nothing reads.
    if (isFrozen) {
      for (let c = 0; c < out.length; c++) {
        if (inp[c]) out[c].set(inp[c]); else out[c].fill(0);
      }
      this._framesSinceReport = 0;
      return true;
    }

    let blockPeak = 0;
    for (let i = 0; i < frames; i++) {
      const L = (inp[0] && inp[0][i] !== undefined) ? inp[0][i] : 0;
      const R = (inp[1] && inp[1][i] !== undefined) ? inp[1][i] : 0;

      const absL = Math.abs(L);
      const absR = Math.abs(R);
      if (absL > blockPeak) blockPeak = absL;
      if (absR > blockPeak) blockPeak = absR;

      if (!isFrozen) {
        ring[wp * 2]     = L;
        ring[wp * 2 + 1] = R;
        wp = (wp + 1) % bf;
      }

      // Pass through to output (capture node output usually not connected)
      if (out[0]) out[0][i] = L;
      if (out[1]) out[1][i] = R;
    }

    if (blockPeak > this._debugPeak) this._debugPeak = blockPeak;

    if (!isFrozen) {
      writePoss[this.bufferId] = wp;
      totalWritten[this.bufferId] += frames;
    }

    this._framesSinceReport += frames;
    if (this._framesSinceReport >= this._reportEvery) {
      this._framesSinceReport = 0;
      this.port.postMessage({
        type: 'writePos',
        pos: writePoss[this.bufferId],
        frozen: isFrozen,
        inputPeak: this._debugPeak,
      });
      this._debugPeak = 0;
    }

    return true;
  }
}

// ---------------------------------------------------------------------------
// ScratchPlaybackProcessor — unified forward+backward scrub engine
//
// Inspired by terminatorX's render_scratch():
//   - Fractional position (double) into the ring buffer
//   - Per-sample: pos += smoothedRate
//   - Cubic Hermite interpolation (4-point)
//   - Zero-crossing fade at direction changes
//   - Rate smoothing via 1-pole exponential filter
//
// Rate is signed: +1.0 = normal forward, -1.0 = normal backward, 0 = stopped
// Rate controlled via postMessage from main thread.
// ---------------------------------------------------------------------------
/** Gain per unit of record speed: full level from a quarter of normal speed up. */
const SLOW_RATE_GAIN = 4;

/** Samples the tape takes to fade when the read head reaches or leaves an end of the record. */
const EDGE_FADE_STEP = 1 / 128;

class ScratchPlaybackProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.bufferId     = (options.processorOptions && options.processorOptions.bufferId) ?? 0;
    this.bufferFrames = Math.round(sampleRate * BUFFER_SECONDS);
    this.ring         = getOrCreateRing(this.bufferId, sampleRate);

    this.active      = false;
    this.readPosF    = 0;     // fractional read position (sub-sample precision)
    this.targetRate  = 0;     // target playback rate from main thread
    this.smoothRate  = 0;     // smoothed rate (used per-sample for position advance)
    this.startPos    = 0;     // position at scratch start (for framesBack calc)
    this.frozenWP    = 0;
    this.edgeGain    = 0;     // 0 at an end of the record (needle, record start), 1 inside it
    this.holdAtNeedle = false; // anchor 'write': never read past the needle (ring there is old audio)
    this.aheadF      = 0;     // frames the read head stands relative to the needle (<= 0)     // write position frozen at scratch start (for loop clamping)
    this.validFrames = 0;     // valid captured frames in buffer at scratch start

    // Rate smoothing coefficient
    this.smoothAlpha = 1 - Math.exp(-1 / (RATE_SMOOTH_SEC * sampleRate));

    // Zero-crossing fade state
    this.fadeCounter = 0;    // countdown for fade (0 = no fade active)
    this.prevSign   = 0;     // sign of rate before zero crossing (-1, 0, +1)

    // Debug reporting
    this._reportEvery       = Math.round(sampleRate * 0.5); // every 500ms
    this._framesSinceReport = 0;

    this.port.onmessage = (e) => {
      const d = e.data;
      this._apply(d);
    };
  }

  /** Apply a message. */
  _apply(d) {
    {
      switch (d.type) {
        case 'start':
          this.ring         = getOrCreateRing(this.bufferId, sampleRate);
          this.bufferFrames = Math.round(sampleRate * BUFFER_SECONDS);
          this.startPos     = d.startPos;
          this.readPosF     = d.startPos;
          this.targetRate   = d.rate ?? 0;
          this.smoothRate   = d.rate ?? 0; // snap on start
          this.prevSign     = Math.sign(this.smoothRate);
          this.fadeCounter  = 0;
          this.frozenWP     = d.startPos;
          this.holdAtNeedle = false;
          this.validFrames  = Math.min(totalWritten[this.bufferId], this.bufferFrames);
          this.active       = true;
          break;

        case 'setRate':
          this.targetRate = d.rate;
          break;

        case 'startFromWrite': {
          // anchor 'write': start AT the write position — the needle. A DJ
          // deck scratches backward from here while its forward motion comes
          // from the deck's own source (DeckEngine._switchToBackward).
          //
          // anchor 'middle' (default): position the read head at the MIDPOINT of all captured valid content.
          // This gives equal forward and backward scratch range:
          //   - Rate +1.0: reads from midpoint → WP (forward through recent audio)
          //   - Rate -1.0: reads from midpoint → history (backward through older audio)
          //   - Rate  0.0: stays at midpoint (correct hold/stopped scratch behavior)
          //
          // With a 120s ring buffer, once the song has played >2 minutes you get
          // a full 60s of forward AND backward range before hitting the buffer edge.
          // At 4× rate you get 15s of scratch in either direction — more than enough
          // for any realistic scratch session.
          this.ring         = getOrCreateRing(this.bufferId, sampleRate);
          this.bufferFrames = Math.round(sampleRate * BUFFER_SECONDS);
          const wp          = writePoss[this.bufferId];
          const bufLen      = this.bufferFrames;
          const captured    = Math.min(totalWritten[this.bufferId], bufLen);
          // Half of valid content — symmetric range in both directions.
          const halfValid   = Math.floor(captured / 2);
          this.startPos     = wp;
          this.readPosF     = d.anchor === 'write' ? wp : (wp - halfValid + bufLen) % bufLen;
          this.targetRate   = d.rate ?? 0;
          this.smoothRate   = d.rate ?? 0;
          this.prevSign     = Math.sign(this.smoothRate);
          this.fadeCounter  = 0;
          this.frozenWP     = wp;
          this.holdAtNeedle = d.anchor === 'write';
          this.aheadF       = 0;
          // Starts at the needle, an end of the record. Moving backward it is inside
          // the record at once (the caller ramps playbackGain); forward it stays silent.
          this.edgeGain     = (d.rate ?? 0) < 0 ? 1 : 0;
          this.validFrames  = captured;
          this.active       = true;
          break;
        }

        case 'stop': {
          this.active = false;
          this.targetRate = 0;
          this.smoothRate = 0;
          const bf = Math.max(1, this.bufferFrames);
          const framesBack = Math.round(
            ((this.startPos - this.readPosF) + bf) % bf
          );
          this.port.postMessage({ type: 'stopped', framesBack });
          break;
        }

        case 'snapRate':
          // Snap rate immediately (no smoothing) — used for initial engage
          this.targetRate = d.rate;
          this.smoothRate = d.rate;
          this.prevSign   = Math.sign(d.rate);
          break;

        case 'setRateAt':
          this.targetRate = d.rate;
          break;

      }
    }
  }

  /**
   * Read a sample from the ring buffer with wrapping.
   * @param {number} idx Integer frame index (may be negative or >= bufferFrames)
   * @param {number} ch  Channel offset (0=L, 1=R)
   * @returns {number} sample value
   */
  getSample(idx, ch) {
    const bf = this.bufferFrames;
    // Modular wrap (handles negative indices)
    let i = idx % bf;
    if (i < 0) i += bf;
    return this.ring[i * 2 + ch];
  }

  process(_inputs, outputs) {
    const out    = outputs[0];
    const frames = (out[0] && out[0].length) ? out[0].length : 128;

    if (!this.active) {
      if (out[0]) out[0].fill(0);
      if (out[1]) out[1].fill(0);
      return true;
    }

    const target = this.targetRate;
    const alpha  = this.smoothAlpha;
    let   rate   = this.smoothRate;
    let   edgeGain    = this.edgeGain;

    for (let i = 0; i < frames; i++) {
      // ── Per-sample rate smoothing ──
      rate += (target - rate) * alpha;

      // ── Gain through a stop or a reversal ──
      // The gain follows the record's speed down to zero, as a cartridge's output
      // does. The rate is smoothed per sample, so the gain is continuous. The old
      // fade cut the output to zero in one sample at each reversal and ramped back:
      // a click on every direction change, the settle after a backward scratch included.
      let fadeGain = Math.min(1, Math.abs(rate) * SLOW_RATE_GAIN);

      // ── Advance fractional position ──
      this.readPosF += rate;
      if (this.holdAtNeedle) {
        // The record has two ends. Ahead of the needle the ring holds old audio,
        // and behind the first captured frame it holds nothing (or, once the ring
        // has wrapped, the needle again). The read head stops at either end and
        // the output is silence there, like a record held at its lead-in: a
        // backward scratch that outruns the recorded history holds silence at the
        // record start and plays again the moment the hand moves forward.
        // The gain ramps over EDGE_FADE_SAMPLES instead of stepping, so reaching
        // or leaving an end never clicks.
        this.aheadF += rate;
        let atEdge = false;
        const minAhead = -Math.max(0, this.validFrames - 4);
        // Moving forward the head stops 3 frames short of the needle: the 4-point
        // interpolation would otherwise read frames ahead of it, which are old audio.
        const maxAhead = rate > 0 ? -3 : 0;
        if (this.aheadF > maxAhead) {
          this.readPosF -= this.aheadF - maxAhead; this.aheadF = maxAhead; atEdge = true;
        } else if (this.aheadF < minAhead) {
          this.readPosF += minAhead - this.aheadF; this.aheadF = minAhead; atEdge = true;
        }
        edgeGain = atEdge ? Math.max(0, edgeGain - EDGE_FADE_STEP) : Math.min(1, edgeGain + EDGE_FADE_STEP);
        fadeGain *= edgeGain;
      }

      // Wrap (ring buffer is circular)
      const bf = this.bufferFrames;
      if (this.readPosF >= bf) this.readPosF -= bf;
      if (this.readPosF < 0)   this.readPosF += bf;

      // ── Cubic Hermite interpolation (4-point) ──
      const posI = Math.floor(this.readPosF);
      const frac = this.readPosF - posI;

      // Get 4 surrounding samples for each channel
      const L0 = this.getSample(posI - 1, 0);
      const L1 = this.getSample(posI,     0);
      const L2 = this.getSample(posI + 1, 0);
      const L3 = this.getSample(posI + 2, 0);

      const R0 = this.getSample(posI - 1, 1);
      const R1 = this.getSample(posI,     1);
      const R2 = this.getSample(posI + 1, 1);
      const R3 = this.getSample(posI + 2, 1);

      let outL = hermite(L0, L1, L2, L3, frac) * fadeGain;
      let outR = hermite(R0, R1, R2, R3, frac) * fadeGain;

      if (out[0]) out[0][i] = outL;
      if (out[1]) out[1][i] = outR;
    }

    this.smoothRate  = rate;
    this.edgeGain    = edgeGain;

    this._framesSinceReport += frames;
    if (this._framesSinceReport >= this._reportEvery) {
      this._framesSinceReport = 0;
      this.port.postMessage({
        type: 'debug-playback',
        readPos: this.readPosF,
        targetRate: this.targetRate,
        smoothRate: this.smoothRate,
        bufferFrames: this.bufferFrames,
      });
    }

    return true;
  }
}

registerProcessor('scratch-capture', ScratchCaptureProcessor);
registerProcessor('scratch-reverse', ScratchPlaybackProcessor);
