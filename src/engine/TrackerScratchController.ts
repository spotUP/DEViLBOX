/**
 * TrackerScratchController — Vinyl turntable simulation for tracker playback.
 *
 * Uses TurntablePhysics for physically-modeled platter dynamics (Technics SL-1200).
 * Two input modes:
 *   1. **Nudge** (2-finger scroll / mouse wheel) — impulse applied to spinning platter
 *   2. **Grab** (3-finger touch on Mac trackpad / MIDI jog touch) — hand on record,
 *      direct velocity control
 *
 * UNIFIED SCRATCH ENGINE (terminatorX-inspired):
 *   When scratch activates, the live tracker is muted and ALL audio comes from the
 *   ring buffer. The physics engine computes a signed playback rate (+1 = normal
 *   forward, -1 = backward, 0 = stopped). This rate is sent to the worklet which
 *   applies per-sample smoothing and cubic Hermite interpolation. No forward/backward
 *   switching, no dead zones, no clicks.
 *
 * On Mac trackpads: 1 finger = cursor, 2 fingers = scroll (nudge), 3 fingers = grab.
 * These gesture overrides only apply when scratch mode is enabled (transport playing).
 * When the tracker is NOT playing, all touch/scroll events pass through normally.
 *
 * Single shared instance for GL + DOM editors.
 */

import * as Tone from 'tone';
import { getTrackerReplayer, type TrackerReplayer } from './TrackerReplayer';
import { DeckScratchBuffer, TRACKER_SCRATCH_BUFFER_ID } from './dj/DeckScratchBuffer';
import { getToneEngine } from './ToneEngine';
import { setScratchRate } from './PatternScheduler';
import { getNativeAudioNode } from '@/utils/audio-context';
import { useUIStore } from '@/stores/useUIStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useWasmPositionStore } from '@/stores/useWasmPositionStore';
import { resolveWasmPattern } from '@/components/tracker/wasmPatternHold';
import { heardContextTime } from './audioLatency';
import { SCRATCH_PATTERNS, scratchEffectSlot, type ScratchPattern, type ScratchFrame } from './dj/DJScratchEngine';
import { TurntablePhysics } from './turntable/TurntablePhysics';
import { spinbackTrack, type PlatterTrack } from './turntable/platterGestures';
import { globalSingleton } from '@/utils/globalSingleton';

/** The tape read head is back at the needle moving forward at a speed the live song can carry. */
/**
 * Whether a scroll event during an active scratch is an inertia tail to swallow.
 * After IDLE_TIMEOUT_MS without a significant event the motor brings the record
 * back to tempo, and the trackpad's decaying tail must not disturb it. A
 * significant delta after that gap is a new gesture: an inertia stream is
 * continuous, so it cannot come back above the threshold after going quiet.
 * Swallowing every event made the scratch dead for as long as the mode stayed
 * active - seconds while the tape plays back up to the needle after a backward
 * scratch ("it still gets stuck so nothing happens when i try to scratch",
 * owner 2026-12-09; measured: a scroll 400 ms after a backspin moved nothing
 * for 3 s).
 */
export function scratchScrollIsInertiaTail(idleMs: number, absDelta: number): boolean {
  return idleMs > IDLE_TIMEOUT_MS && absDelta < SCROLL_SIGNIFICANT_THRESHOLD;
}

export function scratchTapeReachedNeedle(tapeRows: number, rate: number): boolean {
  return tapeRows >= 0 && rate >= LIVE_MIN_RATE;
}

/**
 * The record's speed at `sec` into a spinback, and whether the gesture is over (back at
 * speed after the reverse, or the model's time is up). Same end rule as DJActions.spinbackDeck.
 */
export function spinbackStep(motion: PlatterTrack, sec: number, wentReverse: boolean): { rate: number; wentReverse: boolean; over: boolean } {
  const rate = motion.rateAt(sec);
  const reversed = wentReverse || rate < -0.05;
  return { rate, wentReverse: reversed, over: (reversed && rate >= 0.97) || sec >= motion.durSec };
}

// ─── Tuning constants ────────────────────────────────────────────────────────

/** How long after last input before checking if we can exit scratch mode (ms) */
const IDLE_TIMEOUT_MS = 300;

/** Below this record speed the live song cannot carry the sound (it plays forward only), so the tape does. */
const LIVE_MIN_RATE = 0.1;
/** Tape-to-song crossfade at the needle: both sides hold the same song time, so it only needs to be click-free. */
const HANDOVER_FADE_SEC = 0.02; // 300ms — responsive exit without being too aggressive
/** A pointer grab with no move for this long is a still hand: the record stops under it. */
const GRAB_STILL_MS = 50;

/** Minimum number of touch points for "grab" mode on trackpad (3 fingers on Mac) */
const GRAB_TOUCH_COUNT = 3;

/** Minimum scroll delta (pixels) to count as intentional input.
 *  Mac trackpad sends inertial scroll events with tiny deltas for 2-3s after
 *  the user lifts their fingers. These must NOT reset the idle timer, otherwise
 *  scratch mode stays active long after the user stopped interacting. */
const SCROLL_IDLE_THRESHOLD = 1;

/** Minimum scroll delta to reset the idle timer (pixels).
 *  Must be higher than inertial decay tail (< 1px), while still capturing
 *  intentional trackpad scrolls (typically 2-8px). */
const SCROLL_SIGNIFICANT_THRESHOLD = 2;

/** How long after the last scroll event before releasing the platter (ms).
 *  Must be longer than the typical gap between trackpad scroll events (~16-32ms)
 *  so a continuous gesture doesn't accidentally drop touch state between events. */
const SCROLL_RELEASE_MS = 150;

/** Grace period after playback starts before scratch can activate (ms).
 *  Prevents stray trackpad inertia from the file-drop gesture from
 *  immediately muting the new song. */
const PLAYBACK_START_GRACE_MS = 800;

// ─── Controller ──────────────────────────────────────────────────────────────

export class TrackerScratchController {
  /** Physics simulation */
  private physics = new TurntablePhysics();

  /** Whether we're actively scratching (user has interacted during playback) */
  private _isActive = false;
  /** The replayer's note suppression before this scratch began (restored on exit). */
  private _priorSuppressNotes = false;
  private _pendingStop = false;  // Set when e-brake/power-cut stop is in progress

  /** Timestamp when playback last started — scratch is suppressed during grace period */
  private _playbackStartTime = 0;

  /** Timestamp of last input event */
  private lastEventTime = 0;

  /** rAF handle for physics loop */
  private rafId: number | null = null;

  /** Last rAF timestamp for dt calculation */
  private lastTickTime = 0;

  /** Ring buffer for scratch audio */
  private scratchBuffer: DeckScratchBuffer | null = null;
  private scratchBufferReady = false;

  /** Whether acceleration smoothing is enabled (setting — affects impulse scaling) */
  private _accelerationEnabled = true;




  /** Previous touch Y position for delta calculation (grab mode) */
  private grabLastY = 0;
  /** Previous touch timestamp for velocity calculation (grab mode) */
  private grabLastTime = 0;
  /** Hand on the record via pointer drag (not MIDI jog, which sends its own velocity). */
  private pointerGrab = false;

  /** Last scroll event timestamp for dt calculation (scroll/wheel mode) */
  private _lastScrollTime = 0;
  /** Timer to release hand from platter after scroll stops (50ms) */
  private _scrollReleaseTimerId: ReturnType<typeof setTimeout> | null = null;

  // ── Scratch display position tracking ──────────────────────────────────
  /** Row when scratch started */
  private scratchStartRow = 0;
  /** Pattern index when scratch started */
  private scratchStartPattern = 0;
  /** Fractional row offset accumulated during scratch (can go negative) */
  private scratchRowOffset = 0;
  /** True while the tape carries the sound: live song gated and paused at the needle. */
  private tapeEngaged = false;
  /** Tape read head relative to the needle, in rows (<= 0: the tape never holds audio past it). */
  private tapeRows = 0;
  /** A spinback in progress: the DJ decks' hand-flick model drives the record, not the motor physics. */
  private spinback: { motion: PlatterTrack; startedAt: number; wentReverse: boolean } | null = null;
  private tapeStopTimerId: ReturnType<typeof setTimeout> | null = null;
  /** Pattern length at scratch start (for wrapping) */
  private scratchPatternLength = 64;

  /** Whether scratch mode is enabled (only true during playback + user interaction) */
  get isActive(): boolean { return this._isActive; }
  get accelerationEnabled(): boolean { return this._accelerationEnabled; }
  set accelerationEnabled(v: boolean) { this._accelerationEnabled = v; }

  /** Expose physics for external queries (e.g., UI visualization) */
  get turntable(): TurntablePhysics { return this.physics; }

  /** Notify the controller that playback just started.
   *  Starts a grace period during which scratch activation is suppressed. */
  notifyPlaybackStarted(): void {
    this._playbackStartTime = performance.now();
  }

  /**
   * Get the current display position during scratch.
   * Returns { row, pattern, smoothOffset } for the pattern editor to render.
   * row = integer row, smoothOffset = fractional pixel offset for smooth scrolling.
   */
  getScratchDisplayState(rowHeight: number): { row: number; pattern: number; smoothOffset: number } | null {
    if (!this._isActive) return null;
    const totalOffset = this.scratchRowOffset;
    const len = this.scratchPatternLength;
    // Compute integer row + fractional remainder
    let intRow = this.scratchStartRow + Math.floor(totalOffset);
    const frac = totalOffset - Math.floor(totalOffset);
    // Wrap within pattern bounds
    intRow = ((intRow % len) + len) % len;
    return {
      row: intRow,
      pattern: this.scratchStartPattern,
      smoothOffset: frac * rowHeight,
    };
  }

  /** Rows the scratch has moved the play head since it began (fractional, signed), null when no scratch runs. */
  getScratchRowOffset(): number | null {
    return this._isActive ? this.scratchRowOffset : null;
  }

  // ── Initialization ───────────────────────────────────────────────────────

  /**
   * Initialize the scratch buffer. Call once after audio context is running.
   * Taps the tracker replayer's output for ring-buffer capture.
   */
  async initScratchBuffer(): Promise<void> {
    if (this.scratchBufferReady) return;

    console.log('[TrackerScratch] Initializing scratch buffer...');
    const ctx = Tone.getContext().rawContext as AudioContext;
    // Its own ring: DJ deck A's capture node lives on after a view switch, and
    // two captures on one ring interleave into one tape.
    this.scratchBuffer = new DeckScratchBuffer(ctx, TRACKER_SCRATCH_BUFFER_ID);
    await this.scratchBuffer.init();

    // Wire: the tape records the whole song at its merge point, and plays back after the
    // live-song gate, so a held record replaces the song instead of sitting on top of it.
    const engine = getToneEngine();

    const songMerge = getNativeAudioNode(engine.masterEffectsInput as unknown as Record<string, unknown>);
    const playbackDest = getNativeAudioNode(engine.getScratchPlaybackInput() as unknown as Record<string, unknown>);

    const captureInput = this.scratchBuffer.captureInput;
    if (songMerge && playbackDest && captureInput) {
      // Tap: masterEffectsInput -> captureNode. Every song source merges there (sequencer,
      // native WASM engines, synth bus, channel strips, channel-routed FX slots, send returns),
      // before the master FX, which then apply once, after the gate.
      songMerge.connect(captureInput);
      // Inject: playbackNode -> playbackGain -> masterChainInput (after the live gate)
      this.scratchBuffer.playbackGain.connect(playbackDest);
      this.scratchBufferReady = true;
      // Reset immediately — no previous song audio should be in the buffer yet
      this.scratchBuffer.resetCapture();
      console.log('[TrackerScratch] Scratch buffer wired successfully');
    } else {
      console.warn('[TrackerScratch] Could not get native audio nodes; scratch disabled',
        { songMerge: !!songMerge, playbackDest: !!playbackDest });
    }
  }

  // ── Scroll/wheel handler (nudge mode) ────────────────────────────────────

  /**
   * Feed a scroll delta into the scratch controller (nudge mode).
   * Call this from wheel handlers when scratch should be active.
   * 2-finger trackpad scroll on Mac, or mouse wheel.
   *
   * Caller is responsible for determining when scratch should be enabled
   * (DJ view, scratch toggle, or during playback).
   *
   * @param deltaY Raw scroll delta (negative = scroll up = forward nudge)
   * @param timestamp Event timestamp (performance.now())
   * @param deltaMode WheelEvent.deltaMode (0=pixel, 1=line, 2=page)
   * @returns true if the event was consumed (scratch active), false if passthrough
   */
  onScrollDelta(deltaY: number, timestamp: number, deltaMode: number = 0): boolean {
    const absDelta = Math.abs(deltaY);

    // Ignore tiny inertial scroll events when scratch is not active.
    // Mac trackpad sends decaying deltas for seconds after lifting fingers —
    // these must not re-enter scratch mode after a clean exit.
    if (!this._isActive && absDelta < SCROLL_IDLE_THRESHOLD) {
      return false; // passthrough — let normal scroll handling take over
    }

    // When active and the idle timer has expired (no significant input for 300ms),
    // consume inertia tails but DON'T apply impulses. This lets the motor bring the
    // rate back to 1.0 without interference from inertial scroll events.
    // A significant delta is a new gesture and goes through.
    if (this._isActive && scratchScrollIsInertiaTail(timestamp - this.lastEventTime, absDelta)) {
      return true; // consume event, no impulse
    }

    const replayer = getTrackerReplayer();

    // Only enter scratch mode when transport is playing
    if (!replayer.isPlaying()) return false;

    // Grace period: suppress scratch activation shortly after playback starts.
    // Prevents stray trackpad inertia from a file-drop gesture from immediately
    // muting the new song.
    if (!this._isActive && (timestamp - this._playbackStartTime) < PLAYBACK_START_GRACE_MS) {
      return false;
    }

    // First significant event — enter scratch mode
    if (!this._isActive) {
      console.warn(`[TrackerScratch] Entering scratch mode, delta=${deltaY.toFixed(1)}`);
      this.enterScratchMode(replayer);
    }

    // Only reset idle timer for clearly intentional deltas.
    // Mac trackpad inertial decay events (5-20px) must NOT reset the timer,
    // otherwise the idle timer never expires and scratch mode stays active forever.
    if (absDelta >= SCROLL_SIGNIFICANT_THRESHOLD) {
      this.lastEventTime = timestamp;
    }

    // Read acceleration preference from store
    this._accelerationEnabled = useUIStore.getState().scratchAcceleration;

    // Velocity control (same as grab mode) — hand on record, motor disengaged.
    // Impulse mode produced ~0.007 rad/s per 5px scroll, far below the 0.15 rad/s
    // slipmat breakaway threshold, so the motor instantly corrected and no audible
    // scratch occurred. Velocity control gives direct, responsive feel.
    const dt = Math.max(0.001, (timestamp - this._lastScrollTime) / 1000);
    this._lastScrollTime = timestamp;

    // Normalize deltaMode (line=12px, page=400px)
    const normalizedDelta = deltaMode === 1 ? deltaY * 12 : deltaMode === 2 ? deltaY * 400 : deltaY;
    const omega = TurntablePhysics.scrollNudgeToAngularVelocity(normalizedDelta, dt);

    this.physics.setTouching(true);
    this.physics.setHandVelocity(omega);

    // Release hand after scroll stops — motor re-engages naturally
    this.clearScrollReleaseTimer();
    this._scrollReleaseTimerId = setTimeout(() => {
      this._scrollReleaseTimerId = null;
      if (this._isActive) {
        this.physics.setTouching(false);
      }
    }, SCROLL_RELEASE_MS);

    return true;
  }

  private clearScrollReleaseTimer(): void {
    if (this._scrollReleaseTimerId !== null) {
      clearTimeout(this._scrollReleaseTimerId);
      this._scrollReleaseTimerId = null;
    }
  }

  // ── Touch handlers (grab mode — 3 fingers on Mac trackpad) ────────────

  /**
   * Check whether a touch event qualifies as a grab (hand on record).
   * On Mac trackpad: 3+ fingers. On touchscreen: 3+ fingers.
   * Only returns true when transport is playing (scratch mode can activate).
   *
   * @param touchCount Number of active touch points (e.touches.length)
   * @returns true if this should be treated as a grab gesture
   */
  isGrabTouch(touchCount: number): boolean {
    // Only override gestures when transport is playing
    try {
      const replayer = getTrackerReplayer();
      if (!replayer.isPlaying()) return false;
    } catch { return false; }

    return touchCount >= GRAB_TOUCH_COUNT;
  }

  /**
   * Begin grab mode — hand on record. Called on touchstart with 3+ fingers.
   * Only activates when playing (scratch mode enabled).
   *
   * @param clientY Initial touch Y position (average of touch points)
   * @param timestamp Event timestamp
   * @returns true if grab was activated, false if passthrough
   */
  onGrabStart(clientY: number, timestamp: number): boolean {
    const replayer = getTrackerReplayer();
    if (!replayer.isPlaying()) {
      return false;
    }


    if (!this._isActive) {
      this.enterScratchMode(replayer);
    }

    this.lastEventTime = timestamp;
    this.grabLastY = clientY;
    this.grabLastTime = timestamp;
    this.pointerGrab = true;

    // Tell physics: hand on platter
    this.physics.setTouching(true);
    // Initial hand velocity = 0 (just placed hand, hasn't moved yet)
    this.physics.setHandVelocity(0);
    return true;
  }

  /**
   * Update grab position — hand moving on record. Called on touchmove with 3+ fingers.
   *
   * @param clientY Current touch Y position (average of touch points)
   * @param timestamp Event timestamp
   */
  onGrabMove(clientY: number, timestamp: number): void {
    if (!this._isActive || !this.physics.touching) return;

    this.lastEventTime = timestamp;

    // Inverted like the wheel: drag up pushes the record forward (owner, 2026-12-09).
    const deltaY = this.grabLastY - clientY;
    const dt = Math.max(0.001, (timestamp - this.grabLastTime) / 1000); // seconds

    this.grabLastY = clientY;
    this.grabLastTime = timestamp;

    // Convert pixel delta to angular velocity
    const omega = TurntablePhysics.deltaToAngularVelocity(deltaY, dt);
    this.physics.setHandVelocity(omega);
  }

  /**
   * End grab mode — hand lifted from record. Called on touchend/touchcancel.
   * The platter will coast on its current velocity, then motor spins back up.
   *
   * @param _timestamp Event timestamp
   */
  onGrabEnd(_timestamp: number): void {
    if (!this.physics.touching) return;

    this.lastEventTime = _timestamp;
    this.pointerGrab = false;
    this.physics.setTouching(false);
    // Motor re-engages automatically via physics (hand release → motor pulls to target ω)
  }

  // ── MIDI jog wheel handlers ──────────────────────────────────────────────

  /**
   * MIDI jog touch — hand on jog platter top surface.
   * Uses controller's touch-sensitive detection (note on/off).
   */
  onMidiJogTouch(touching: boolean): void {
    const replayer = getTrackerReplayer();
    if (!replayer.isPlaying()) return;

    if (!this._isActive && touching) {
      this.enterScratchMode(replayer);
    }

    this.lastEventTime = performance.now();
    this.physics.setTouching(touching);

    if (touching) {
      this.physics.setHandVelocity(0);
    }
  }

  /**
   * MIDI jog spin — relative CC value from jog wheel edge or platter.
   *
   * @param ccValue Raw CC value (0-63 = forward, 65-127 = backward)
   * @param touching Whether hand is on the platter (touch-sensitive jog)
   */
  onMidiJogSpin(ccValue: number, touching: boolean): void {
    const replayer = getTrackerReplayer();
    if (!replayer.isPlaying()) return;

    if (!this._isActive) {
      this.enterScratchMode(replayer);
    }

    this.lastEventTime = performance.now();

    if (touching) {
      // Direct velocity control (hand on record)
      const omega = TurntablePhysics.midiJogToAngularVelocity(ccValue);
      this.physics.setHandVelocity(omega);
    } else {
      // Nudge impulse (outer ring)
      const impulse = TurntablePhysics.midiJogToImpulse(ccValue);
      this.physics.applyImpulse(impulse);
    }
  }

  // ── Spinback ─────────────────────────────────────────────────────────────

  /**
   * Trigger spinback effect. Motor stays ON, backward impulse creates a
   * rubber-band arc: decel → brief reverse → motor pulls back to normal speed.
   * Playback resumes after spinback completes.
   */
  triggerSpinback(): void {
    const replayer = getTrackerReplayer();
    if (!replayer.isPlaying()) return;

    if (!this._isActive) {
      this.enterScratchMode(replayer);
    }

    // The decks' two-body flick (platterGestures.spinbackTrack): about 0.6 s heard backward.
    // The physics impulse was clamped to -1x in its first tick and the slipmat had the
    // record forward again 50 ms later: 17 ms of record went back, then the tape handed
    // over at 0.47x ("spinback heard on tape only ~130 ms", 2026-12-09).
    this.spinback = { motion: spinbackTrack(), startedAt: performance.now(), wentReverse: false };
    this.physics.externallyDriven = true;
    this.lastEventTime = this.spinback.startedAt;
  }

  private endSpinback(): void {
    this.spinback = null;
    this.physics.externallyDriven = false;
  }

  /**
   * Trigger power-cut effect. Motor OFF, platter coasts to a stop on
   * friction alone. No reverse. Takes longer than a spinback because
   * there's less resistance — just passive bearing/stylus drag.
   * Playback stops completely when the platter reaches zero.
   */
  triggerPowerCut(): void {
    const replayer = getTrackerReplayer();
    if (!replayer.isPlaying()) return;

    if (!this._isActive) {
      this.enterScratchMode(replayer);
    }

    this.physics.triggerPowerCut(() => {
      // Platter has stopped — stop the tracker and exit scratch mode
      this.exitScratchModeAndStop();
    });
  }

  /**
   * Electronic brake — stop with turntable physics deceleration (~0.8s).
   * Used for normal stop button (vs power-cut which is shift+stop, ~19s coast).
   * Playback stops completely when the platter reaches zero.
   */
  triggerElectronicBrake(onComplete?: () => void): void {
    const replayer = getTrackerReplayer();
    if (!replayer.isPlaying()) {
      // Nothing for the platter to spin down, but the transport may still be
      // playing: an opaque UADE song plays in UADESynth with the replayer idle.
      // Stop means stop, so stop the transport chain without a spindown.
      this.stopWithoutSpindown();
      onComplete?.();
      return;
    }

    // If scratch buffer isn't ready yet, init it now and wait.
    // The buffer inits eagerly on play start but is async — if the user
    // hits stop quickly, it may not be ready yet.
    if (!this.scratchBufferReady) {
      this._pendingStop = true;
      this.initScratchBuffer().then(() => {
        if (!replayer.isPlaying()) { this._pendingStop = false; this.stopWithoutSpindown(); onComplete?.(); return; }
        if (!this._isActive) this.enterScratchMode(replayer);
        this.physics.triggerElectronicBrake(() => {
          this._pendingStop = false;
          this.exitScratchModeAndStop();
          onComplete?.();
        });
      }).catch(() => {
        // Buffer init failed — stop immediately without spin-down
        this.stopWithoutSpindown();
        onComplete?.();
      });
      return;
    }

    if (!this._isActive) {
      this.enterScratchMode(replayer);
    }

    this._pendingStop = true;
    this.physics.triggerElectronicBrake(() => {
      this._pendingStop = false;
      this.exitScratchModeAndStop();
      onComplete?.();
    });
  }

  /**
   * Exit scratch mode and stop playback entirely.
   * Used when power-cut spindown completes — the record has stopped,
   * no point resuming normal playback.
   */
  /** Stop the replayer and the full transport chain at once, with no platter spindown. */
  private stopWithoutSpindown(): void {
    getTrackerReplayer().stop();
    useTransportStore.getState().stop();
    getToneEngine().stop();
  }

  private exitScratchModeAndStop(): void {
    this._isActive = false;
    this._pendingStop = false;
    this.clearScrollReleaseTimer();
    this.stopPhysicsLoop();

    // Silence the scratch buffer immediately (it's already at/near zero rate)
    if (this.scratchBuffer) {
      this.scratchBuffer.silenceAndStop();
      this.scratchBuffer.unfreezeCapture();
    }

    // Stop the tracker replayer and full transport chain.
    const replayer = getTrackerReplayer();
    replayer.stop();
    useTransportStore.getState().stop();
    getToneEngine().stop();

    // Reopen the live gate AFTER stop so future playback isn't muted
    getToneEngine().setScratchLiveGate(true);

    // Reset physics to normal state
    this.physics.reset();

    useUIStore.getState().setScratchActive(false);

  }

  // ── Internal state machine ───────────────────────────────────────────────

   private enterScratchMode(replayer: TrackerReplayer): void {
    this._isActive = true;
    // Whether the replayer's own notes were suppressed BEFORE the scratch -
    // for songs a WASM engine plays (libopenmpt, UADE, ...), they are, and
    // the replayer's row then feeds the engine position the pattern view
    // follows. Leaving scratch restores this, never a blanket `false`.
    this._priorSuppressNotes = replayer.isSuppressNotes;
    this.lastEventTime = performance.now();

    console.log('[TrackerScratch] Entering scratch mode');

    // Anchor the scratch at the row the pattern view shows now, read from the
    // same clocks PatternEditorCanvas reads: the WASM engine position when one
    // drives (the replayer's state is stale then), else the replayer at the
    // heard time (Tone.now() is lookAhead + output latency ahead of the view).
    const wasmPos = useWasmPositionStore.getState();
    const tracker = useTrackerStore.getState();
    const heardTime = heardContextTime(Tone.getContext().rawContext as AudioContext);
    const audioState = wasmPos.active ? null : replayer.getStateAtTime(heardTime);
    if (wasmPos.active) {
      this.scratchStartRow = wasmPos.row;
      this.scratchStartPattern = resolveWasmPattern({
        songPos: wasmPos.songPos, patternOrder: tracker.patternOrder, held: null, fallback: tracker.currentPatternIndex,
      }).pattern;
    } else if (audioState) {
      this.scratchStartRow = audioState.row;
      this.scratchStartPattern = audioState.pattern;
    } else {
      this.scratchStartRow = useTransportStore.getState().currentRow;
      this.scratchStartPattern = tracker.currentPatternIndex;
    }
    // Start mid-row where the view is: the song resumes from its paused sub-row position, so a whole-row
    // anchor left the display up to one row off the song when the scratch ended.
    this.scratchRowOffset = audioState && audioState.duration > 0
      ? Math.min(Math.max((heardTime - audioState.time) / audioState.duration, 0), 0.999) : 0;
    // With the tape ready the live song keeps playing until the record drops below
    // LIVE_MIN_RATE; the physics loop engages the tape then. Engaging it on every
    // enter parked the tape at the needle (no audio there) with the live gate
    // closed: a 30-60 ms hole at the start of every forward nudge (measured 2026-12-09).
    this.tapeEngaged = !this.scratchBufferReady;
    this.tapeRows = 0;
    const patterns = useTrackerStore.getState().patterns;
    this.scratchPatternLength = (patterns && patterns[this.scratchStartPattern]?.length) || 64;

    // Smooth scrolling during a scratch is a transient override (effectiveSmoothScrolling), never a write to the saved preference
    this.smoothReleaseToken++;
    useUIStore.getState().setScratchActive(true);

    // Sync physics to platter mass setting
    const state = useUIStore.getState();
    const mass = state.platterMass;
    if (typeof mass === 'number') {
      this.physics.setMass(mass);
    }

    // Initialize scratch buffer if needed
    if (!this.scratchBufferReady) {
      // Close the live gate immediately so normal playback doesn't continue during buffer init.
      getToneEngine().setScratchLiveGate(false);
      replayer.pauseNativeEnginesForScratch();
      replayer.setSuppressNotes(true);
      // Hold the song at the needle while the tape loads, so the hand-over finds it there.
      setScratchRate(0.001); // every engine clock holds at the needle, LibOpenMPT too
      replayer.setPitchMultiplier(0.001);

      void this.initScratchBuffer().then(() => {
        // Once buffer is ready and the tape still carries the sound, engage scratch audio
        if (this._isActive && this.tapeEngaged && this.scratchBuffer) {
          console.log('[TrackerScratch] Scratch buffer ready, engaging audio');
          this.engageScratchAudio(replayer);
        }
      }).catch((err) => {
        console.error('[TrackerScratch] Failed to init scratch buffer:', err);
        // Restore audio on failure
        getToneEngine().setScratchLiveGate(true);
        replayer.resumeNativeEnginesAfterScratch();
        replayer.setSuppressNotes(this._priorSuppressNotes);
      });
    }

    // Start the physics rAF loop
    this.startPhysicsLoop();
  }

  /**
   * Engage the unified scratch audio path:
   * - Mute replayer output to ZERO immediately (no ramp - instant silence)
   * - Slow replayer way down (safety - won't generate much audio anyway)
   * - Start ring buffer playback (internally freezes capture and ramps gain up)
   */
  private engageScratchAudio(replayer: TrackerReplayer): void {
    if (!this.scratchBufferReady || !this.scratchBuffer) return;

    // CRITICAL ORDER: freeze capture FIRST, before muting replayer.
    // Otherwise the capture writes silence frames between mute and freeze,
    // and startFromWrite reads from the silence zone → user hears nothing.
    const rate = this.physics.playbackRate;
    this.clearTapeStopTimer();
    // Read from the needle: tape time is song time, so the tape plays back exactly the audio the song
    // played up to the pause, and reaches the needle where the paused song stands. The 'middle'
    // anchor read up to 60 s in the past (or unwritten ring) and the song then resumed elsewhere:
    // "it jumps when it has settled" (owner, 2026-12-09).
    this.scratchBuffer.startScratch(rate, 'write');
    this.tapeEngaged = true;
    this.tapeRows = 0;
    this.scratchBuffer.snapScratchRate(rate);

    // NOW close the live-song gate: everything that merges at masterEffectsInput (sequencer,
    // native WASM engines, synth bus, channel strips, routed FX slots, send returns) goes
    // silent; only the tape, joined after the gate, is heard.
    getToneEngine().setScratchLiveGate(false);

    // Pause ALL native WASM engines (JamCracker, Hively, UADE, FC, SunVox, etc.)
    // These run independently in worklets and keep playing even with gain at zero.
    replayer.pauseNativeEnginesForScratch();

    // Slow replayer to crawl + suppress notes (safety)
    replayer.setSuppressNotes(true);
    setScratchRate(0.001); // every engine clock holds at the needle, LibOpenMPT too
    replayer.setPitchMultiplier(0.001);
  }

  /** Duration of the crossfade when exiting scratch mode (seconds).
   *  Scratch buffer fades out while live tracker fades in simultaneously. */
  private static readonly EXIT_CROSSFADE_SEC = 0.15; // 150ms crossfade — long enough to be click-free

  private exitScratchMode(replayer: TrackerReplayer): void {
    this._isActive = false;
    this.endSpinback();
    this.pointerGrab = false;
    this.clearScrollReleaseTimer();
    this.stopPhysicsLoop();

    // If playback was already stopped (by exitScratchModeAndStop), don't resume.
    if (!replayer.isPlaying()) {
      this.tapeEngaged = false;
      this.clearTapeStopTimer();
      if (this.scratchBuffer) {
        this.scratchBuffer.silenceAndStop();
        this.scratchBuffer.unfreezeCapture();
      }
      // The gate must never stay closed: the next Play would be silent.
      getToneEngine().setScratchLiveGate(true);
      setScratchRate(1); // back to the pitch slider's tempo, not a flat 1.0
      replayer.setPitchMultiplier(1.0);
      replayer.setSuppressNotes(this._priorSuppressNotes);
      return;
    }

    // No seek: the song stands at the needle the tape has just reached (handOverToSong), so it
    // carries on from exactly where the record is. Only a forced exit can still find the tape engaged.
    if (this.tapeEngaged) this.handOverToSong(replayer, 1, TrackerScratchController.EXIT_CROSSFADE_SEC);
    setScratchRate(1); // back to the pitch slider's tempo, not a flat 1.0
    replayer.setPitchMultiplier(1.0);

    // Reset physics to normal state
    this.physics.reset();

    this.releaseSmoothScrollAtRowLine(replayer);
  }

  /** Bumped per scratch start, so a pending release never ends the override of a later scratch. */
  private smoothReleaseToken = 0;

  /**
   * With Smooth Scrolling off, dropping the scratch override mid-row snapped the view to the whole
   * row: a visible jump at settle. Keep the override until the heard song crosses its next row line.
   */
  private releaseSmoothScrollAtRowLine(replayer: TrackerReplayer): void {
    const token = ++this.smoothReleaseToken;
    const ctx = Tone.getContext().rawContext as AudioContext;
    // The row the view shows: a WASM engine's own row when one plays; peek, the canvas owns the display ring.
    const heardRow = (): number | undefined => {
      const wasm = useWasmPositionStore.getState();
      return wasm.active ? wasm.row : replayer.getStateAtTime(heardContextTime(ctx), true)?.row;
    };
    const startRow = heardRow();
    const deadline = performance.now() + 2000;
    const check = (): void => {
      if (token !== this.smoothReleaseToken || this._isActive) return;
      const row = heardRow();
      if (startRow === undefined || row !== startRow || !useTransportStore.getState().isPlaying
        || performance.now() > deadline) {
        useUIStore.getState().setScratchActive(false);
        return;
      }
      requestAnimationFrame(check);
    };
    check();
  }

  /**
   * The tape has come back to the needle moving forward: the live song, paused at the needle,
   * takes over at the record's speed. Same song time on both sides, so there is no seek.
   */
  private handOverToSong(replayer: TrackerReplayer, rate: number, fadeSec: number = HANDOVER_FADE_SEC): void {
    this.tapeEngaged = false;
    this.tapeRows = 0;
    replayer.resyncSchedulerToNow();
    setScratchRate(rate);
    replayer.setPitchMultiplier(rate);
    // Restore, not clear: songs a WASM engine plays keep the replayer's notes suppressed (2026-09-30).
    replayer.setSuppressNotes(this._priorSuppressNotes);
    getToneEngine().setScratchLiveGate(true, fadeSec);
    replayer.resumeNativeEnginesAfterScratch();
    this.fadeOutTape(fadeSec);
  }

  private fadeOutTape(fadeSec: number): void {
    if (!this.scratchBuffer || !this.scratchBufferReady) return;
    const now = this.scratchBuffer['ctx'].currentTime;
    const gain = this.scratchBuffer.playbackGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + fadeSec);
    this.clearTapeStopTimer();
    this.tapeStopTimerId = setTimeout(() => {
      this.tapeStopTimerId = null;
      if (this.scratchBuffer && !this.tapeEngaged) {
        this.scratchBuffer['playbackNode'].port.postMessage({ type: 'stop' });
        this.scratchBuffer.unfreezeCapture();
      }
    }, fadeSec * 1000 + 10);
  }

  private clearTapeStopTimer(): void {
    if (this.tapeStopTimerId !== null) { clearTimeout(this.tapeStopTimerId); this.tapeStopTimerId = null; }
  }

  // ── Physics loop (rAF-driven) ────────────────────────────────────────────

  private startPhysicsLoop(): void {
    if (this.rafId !== null) return;

    this.lastTickTime = performance.now();

    const loop = (now: number) => {
      if (!this._isActive) {
        this.rafId = null;
        return;
      }

      // A stalled frame (tab switch, long task) is not record travel: without the cap the
      // row offset and the tape position jumped by the whole stall.
      const dt = Math.min((now - this.lastTickTime) / 1000, 0.05); // seconds
      this.lastTickTime = now;

      // Pointer events stop when the hand stops, so the last drag speed would persist:
      // a still hand holds the record still (owner, 2026-12-09).
      if (this.pointerGrab && this.physics.touching && now - this.grabLastTime > GRAB_STILL_MS) {
        this.physics.setHandVelocity(0);
      }

      // Tick physics; during a spinback the flick model sets the record's speed. A hand on the record ends it.
      if (this.spinback && this.physics.touching) this.endSpinback();
      let rate: number;
      if (this.spinback) {
        const step = spinbackStep(this.spinback.motion, (now - this.spinback.startedAt) / 1000, this.spinback.wentReverse);
        rate = step.rate;
        this.spinback.wentReverse = step.wentReverse;
        this.physics.followRate(rate);
        if (step.over) this.endSpinback(); // the motor carries on from this speed
      } else {
        rate = this.physics.tick(dt);
      }

      // Accumulate visual row offset: rate × dt × rowsPerSecond
      const ts = useTransportStore.getState();
      const rowDuration = (2.5 * ts.speed) / ts.bpm; // seconds per row
      const rows = rowDuration > 0 ? rate * dt / rowDuration : 0;
      this.scratchRowOffset += rows;

      // The tape holds the song up to the needle; past it only the live song has audio.
      const replayer = getTrackerReplayer();
      if (this.tapeEngaged) {
        // Never ahead of the needle: the read head is held there (worklet holdAtNeedle).
        this.tapeRows = Math.min(0, this.tapeRows + rows);
        if (scratchTapeReachedNeedle(this.tapeRows, rate)) this.handOverToSong(replayer, rate);
        else this.applyPlaybackRate(rate); // worklet smooths per sample
      } else if (rate < LIVE_MIN_RATE) {
        this.engageScratchAudio(replayer); // new needle at the live song's position
      } else {
        // Forward or settling: the live song plays at the record's speed. Through the
        // scheduler, so engines with their own clock (LibOpenMPT, SID, Hively) follow too.
        setScratchRate(rate);
        replayer.setPitchMultiplier(rate);
      }

      // Exit when idle (no recent significant input), not in a special mode, and the
      // motor has brought the record back to tempo: exiting mid-recovery snapped the
      // rate straight to 1.0 ("shoots away instantly" after a backward release, 2026-12-09).
      const idleMs = now - this.lastEventTime;
      if (
        idleMs > IDLE_TIMEOUT_MS &&
        Math.abs(rate - 1) < 0.01 &&
        !this._pendingStop &&
        !this.physics.touching &&
        !this.spinback &&
        !this.physics.powerCutActive &&
        !this.physics.eBrakeActive &&
        !this.tapeEngaged
      ) {
        this.exitScratchMode(replayer);
        return;
      }

      this.rafId = requestAnimationFrame(loop);
    };

    this.rafId = requestAnimationFrame(loop);
  }

  private stopPhysicsLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * Apply the physics-computed playback rate to the scratch buffer.
   * Rate is SIGNED: positive = forward, negative = backward.
   * The worklet handles all smoothing, interpolation, and zero-crossing fades.
   */
  private applyPlaybackRate(rate: number): void {
    if (this.scratchBufferReady && this.scratchBuffer) {
      this.scratchBuffer.setScratchRate(rate);
    }
  }

  // ── Fader cut (mute while held) ────────────────────────────────────────

  /** Whether fader cut is currently active (audio muted) */
  private _faderCutActive = false;
  get faderCutActive(): boolean { return this._faderCutActive; }

  /**
   * Set fader cut state. When active, mutes the masterGain immediately (sub-ms).
   * Call with true on keydown and false on keyup for hold-to-mute behavior.
   */
  setFaderCut(active: boolean): void {
    if (this._faderCutActive === active) return;
    this._faderCutActive = active;

    try {
      const replayer = getTrackerReplayer();
      const ctx = Tone.getContext().rawContext as AudioContext;
      const gainNode = getNativeAudioNode(replayer.getMasterGain() as unknown as Record<string, unknown>);
      if (!gainNode) return;

      const param = (gainNode as AudioNode as GainNode).gain;
      param.cancelScheduledValues(ctx.currentTime);
      param.setValueAtTime(active ? 0 : 1, ctx.currentTime);
    } catch { /* replayer not ready */ }
  }

  /**
   * Set fader gain directly (0.0–1.0). Only applies during active scratch.
   * Used for continuous MIDI CC (joystick crossfader).
   */
  setFaderGain(value: number): void {
    if (!this._isActive) return;
    if (!this.scratchBuffer || !this.scratchBufferReady) return;
    const clamped = Math.max(0, Math.min(1, value));
    const ctx = Tone.getContext().rawContext as AudioContext;
    const gain = this.scratchBuffer.playbackGain.gain;
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setValueAtTime(clamped, ctx.currentTime);
  }

  // ── Scratch patterns (fader chops while held) ────────────────────────────

  /** Currently running fader pattern interval */
  private faderPatternTimerId: ReturnType<typeof setInterval> | null = null;
  /** Active pattern name (null = none) */
  private _activePatternName: string | null = null;
  /** Pattern elapsed time in ms */
  private patternElapsedMs = 0;
  /** Pattern start real time */
  private patternStartTime = 0;

  get activePatternName(): string | null { return this._activePatternName; }

  /**
   * Start a scratch fader pattern by name (e.g., 'Crab', 'Transformer').
   * Uses the fader chop data from SCRATCH_PATTERNS and applies to the
   * tracker replayer's masterGain. Pattern loops indefinitely until stopped.
   */
  startFaderPattern(patternName: string): void {
    // If same pattern running, ignore (stop separately)
    if (this._activePatternName === patternName) return;
    // If different pattern running, stop it first
    if (this._activePatternName !== null) {
      this.stopFaderPattern();
    }

    const pattern = SCRATCH_PATTERNS.find(p => p.name === patternName);
    if (!pattern) return;

    this._activePatternName = patternName;
    this.patternElapsedMs = 0;
    this.patternStartTime = performance.now();

    // Special patterns (Transformer, Crab, 8-Finger Crab) use AudioParam scheduling
    if (patternName === 'Transformer' || patternName === 'Crab' || patternName === '8-Finger Crab') {
      this.scheduleChopPattern(pattern);
      return;
    }

    // Other patterns use a JS interval tick (~10ms) for frame-driven fader
    this.faderPatternTimerId = setInterval(() => {
      this.tickFaderPattern(pattern);
    }, 10);
  }

  /**
   * Stop the current fader pattern and restore gain to 1.
   */
  stopFaderPattern(): void {
    this._activePatternName = null;
    this.patternElapsedMs = 0;

    if (this.faderPatternTimerId !== null) {
      clearInterval(this.faderPatternTimerId);
      this.faderPatternTimerId = null;
    }

    // Restore gain
    try {
      const ctx = Tone.getContext().rawContext as AudioContext;
      const gainNode = getNativeAudioNode(
        getTrackerReplayer().getMasterGain() as unknown as Record<string, unknown>
      );
      if (gainNode) {
        const param = (gainNode as AudioNode as GainNode).gain;
        param.cancelScheduledValues(ctx.currentTime);
        param.setValueAtTime(1, ctx.currentTime);
      }
    } catch { /* replayer not ready */ }
  }

  /**
   * Replay a tracker `Xnn` scratch effect on the song output (SCR-TRACKER P11.1): X00 stops,
   * X01..X0F / X20..X2F start that slot's pattern (same slot numbers as the DJ deck). X1n is a
   * deck fader LFO and has no tracker-view target.
   */
  onScratchEffect(param: number): void {
    const slot = scratchEffectSlot(param);
    if (slot === 'stop') this.stopFaderPattern();
    else if (slot) {
      this.startFaderPattern(slot.name);
      // the DJ deck's platter makes the same gesture, through Auto Scratch's stroke path (only while the DJ engine lives)
      // lazy: DJEngine imports this module (a static import is a cycle)
      let bpm = 125;
      try { bpm = Tone.getTransport().bpm.value || 125; } catch { /* fallback */ }
      void Promise.all([import('./dj/DJEngine'), import('./dj/scratch/scratchVoicePool'), import('./dj/scratch/scratchGestureCatalog')])
        .then(([dj, voices, gestures]) => {
          if (dj.getDJEngineIfActive()) voices.getScratchVoicePool().perform(gestures.getGesture(slot.gestureId), { bpm, visualOnly: true });
        })
        .catch((err) => console.warn('[TrackerScratch] Deck C platter not driven:', err));
    }
  }

  /**
   * Toggle a fader pattern: start if not running this pattern, stop if it is.
   */
  toggleFaderPattern(patternName: string): void {
    if (this._activePatternName === patternName) {
      this.stopFaderPattern();
    } else {
      this.startFaderPattern(patternName);
    }
  }

  /** Tick callback for frame-driven fader patterns (non-Transformer/Crab) */
  private tickFaderPattern(pattern: ScratchPattern): void {
    const now = performance.now();
    this.patternElapsedMs = now - this.patternStartTime;

    // Compute cycle duration
    let cycleDurationMs: number;
    if (pattern.durationMs !== null) {
      cycleDurationMs = pattern.durationMs;
    } else if (pattern.durationBeats !== null) {
      // Approximate BPM from transport — use 125 as fallback
      let bpm = 125;
      try {
        bpm = Tone.getTransport().bpm.value || 125;
      } catch { /* fallback */ }
      cycleDurationMs = (60000 / bpm) * pattern.durationBeats;
    } else {
      cycleDurationMs = 500; // fallback
    }

    const posInCycle = this.patternElapsedMs % cycleDurationMs;
    const fracInCycle = posInCycle / cycleDurationMs;

    // Find surrounding frames for fader gain
    const faderGain = this.interpolateFaderGain(pattern, fracInCycle, posInCycle, cycleDurationMs);

    // Apply fader gain to masterGain
    try {
      const ctx = Tone.getContext().rawContext as AudioContext;
      const gainNode = getNativeAudioNode(
        getTrackerReplayer().getMasterGain() as unknown as Record<string, unknown>
      );
      if (gainNode) {
        const param = (gainNode as AudioNode as GainNode).gain;
        param.cancelScheduledValues(ctx.currentTime);
        param.setValueAtTime(faderGain, ctx.currentTime);
      }
    } catch { /* replayer not ready */ }
  }

  /** Interpolate fader gain from pattern frames at current position */
  private interpolateFaderGain(
    pattern: ScratchPattern,
    fracInCycle: number,
    _posMs: number,
    cycleDurationMs: number
  ): number {
    const frames = pattern.frames;
    if (frames.length === 0) return 1;

    // Find frame positions using fraction or time
    let prevFrame: ScratchFrame = frames[0];
    let nextFrame: ScratchFrame = frames[0];
    let prevPos = 0;
    let nextPos = 1;

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const fPos = f.timeFraction ?? (f.timeMs != null ? f.timeMs / cycleDurationMs : 0);

      if (fPos <= fracInCycle) {
        prevFrame = f;
        prevPos = fPos;
        nextFrame = frames[(i + 1) % frames.length];
        nextPos = nextFrame.timeFraction ?? (nextFrame.timeMs != null ? nextFrame.timeMs / cycleDurationMs : 1);
        if (nextPos <= fPos) nextPos = 1; // wrap
      }
    }

    // Step function for fader (no interpolation — sharp DJ cuts)
    void prevPos; void nextPos; void nextFrame;
    return prevFrame.faderGain;
  }

  /**
   * Schedule Transformer/Crab/8-Finger Crab chop patterns using AudioParam scheduling.
   * These use regular on/off pulses at beat subdivisions for sub-ms accuracy.
   */
  private scheduleChopPattern(pattern: ScratchPattern): void {
    try {
      const ctx = Tone.getContext().rawContext as AudioContext;
      const gainNode = getNativeAudioNode(
        getTrackerReplayer().getMasterGain() as unknown as Record<string, unknown>
      );
      if (!gainNode) return;

      const param = (gainNode as AudioNode as GainNode).gain;
      param.cancelScheduledValues(ctx.currentTime);

      // Determine chops-per-beat and duty cycle
      let chopsPerBeat = 4;  // Transformer default
      let dutyCycle = 0.5;   // 50% on/off

      if (pattern.name === 'Crab') {
        chopsPerBeat = 4;
        dutyCycle = 0.6;  // crab has slightly longer on-time
      } else if (pattern.name === '8-Finger Crab') {
        chopsPerBeat = 8;
        dutyCycle = 0.2;  // very staccato
      }

      let bpm = 125;
      try { bpm = Tone.getTransport().bpm.value || 125; } catch { /* fallback */ }

      const beatDuration = 60 / bpm;
      const chopDuration = beatDuration / chopsPerBeat;
      const onTime = chopDuration * dutyCycle;
      const offTime = chopDuration - onTime;

      // Schedule 128 chops ahead
      const numChops = 128;
      let t = ctx.currentTime;

      for (let i = 0; i < numChops; i++) {
        param.setValueAtTime(1, t);         // on
        param.setValueAtTime(0, t + onTime); // off
        t += onTime + offTime;
      }

      // Auto-reschedule before expiry
      const totalDuration = (numChops * chopDuration) * 1000;
      const rescheduleMs = totalDuration - 300;

      this.faderPatternTimerId = setTimeout(() => {
        if (this._activePatternName === pattern.name) {
          this.scheduleChopPattern(pattern);
        }
      }, rescheduleMs) as unknown as ReturnType<typeof setInterval>;
    } catch { /* replayer not ready */ }
  }

  // ── Cleanup ──────────────────────────────────────────────────────────────

  /** Reset the scratch ring buffer. Call when a new song loads so stale audio
   *  from the previous song is never heard during scratch. */
  resetScratchBuffer(): void {
    if (this.scratchBuffer && this.scratchBufferReady) {
      this.scratchBuffer.resetCapture();
    }
  }

  /** Force-stop scratching (e.g., when playback stops externally) */
  forceStop(): void {
    // Stop any fader pattern
    if (this._activePatternName !== null) {
      this.stopFaderPattern();
    }
    // Stop fader cut
    if (this._faderCutActive) {
      this.setFaderCut(false);
    }

    if (!this._isActive) return;
    const replayer = getTrackerReplayer();
    this.exitScratchMode(replayer);
  }

  dispose(): void {
    this.forceStop();
    if (this.scratchBuffer) {
      this.scratchBuffer.dispose();
      this.scratchBuffer = null;
      this.scratchBufferReady = false;
    }
  }
}

// ── Singleton ────────────────────────────────────────────────────────────────

export function getTrackerScratchController(): TrackerScratchController {
  // Page singleton: an HMR re-evaluation must not build a second controller (second tape, second rAF loop).
  return globalSingleton('trackerScratchController', () => {
    const ctrl = new TrackerScratchController();
    // The tracker view's song replays its Xnn commands here (DJ decks wire their own replayers).
    getTrackerReplayer().onScratchEffect = (param) => ctrl.onScratchEffect(param);
    // Auto-stop scratch when transport stops
    // Lazy import to avoid circular dependency
    import('@/stores/useTransportStore').then(({ useTransportStore }) => {
      useTransportStore.subscribe((state, prev) => {
        if (prev.isPlaying && !state.isPlaying) {
          ctrl.forceStop();
        }
      });
    });
    // A hidden tab gets no animation frames: the record would hang at its last speed with the
    // song held behind the tape until the tab came back. The scratch ends and the song plays on.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => { if (document.hidden) ctrl.forceStop(); });
    }
    return ctrl;
  });
}
