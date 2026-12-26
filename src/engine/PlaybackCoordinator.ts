/**
 * PlaybackCoordinator — Engine-agnostic playback infrastructure.
 *
 * Owns the pieces of the playback system that have nothing to do with any
 * particular replayer or chip emulation: position tracking, the audio-synced
 * display state ring buffer, hybrid note dispatch, mute/solo, capture sync.
 *
 * TrackerReplayer instantiates one of these and forwards the load-bearing
 * methods to it. Format-specific engines (Furnace, libopenmpt, UADE, Hively,
 * MusicLine, etc.) push position updates into the coordinator, and the UI
 * pulls visual state out of it via getStateAtTime().
 *
 * This file is being filled out incrementally as part of the TrackerReplayer
 * refactor (see thoughts/shared/research/2026-04-07_tracker-replayer-audit.md).
 * The first slice is the display state ring buffer.
 */

/**
 * Display state for audio-synced UI updates (BassoonTracker pattern).
 * One entry per row dispatch, scheduled at the audio time the row becomes audible.
 */
import { outputLatencySec } from './audioLatency';
import { probeRowQueued } from './avSyncProbe';

/** A row reported less than this ahead of its audio (no lookahead: plain engine songs) reaches the row listeners at once. */
const ROW_CHANGE_HOLD_MIN_SEC = 0.005;

export interface DisplayState {
  time: number;      // Web Audio time when this state becomes active
  row: number;       // Pattern row
  pattern: number;   // Pattern number
  position: number;  // Song position index
  tick: number;      // Current tick within row
  duration: number;  // Expected duration of this row in seconds
}

/**
 * Ring-buffer queue for DisplayState entries.
 *
 * - O(1) enqueue, reuses pre-allocated DisplayState objects (no GC churn).
 * - Capacity is 256 entries (~5 seconds at 50Hz). When full, the oldest entry
 *   is overwritten.
 * - getStateAtTime() drains entries up to the requested audio time and returns
 *   the most recent one — this is what the UI render loop calls each frame.
 */
export class DisplayStateRing {
  static readonly CAPACITY = 256;

  private readonly ring: DisplayState[] = Array.from(
    { length: DisplayStateRing.CAPACITY },
    () => ({ time: 0, row: 0, pattern: 0, position: 0, tick: 0, duration: 0 }),
  );
  private head = 0;   // Next write index
  private tail = 0;   // Next read index
  private count = 0;  // Number of items currently in the ring
  private lastDequeued: DisplayState | null = null;

  /**
   * Whether playback is currently active.
   * When false, getStateAtTime() returns the last dequeued state (so the UI
   * keeps showing the last played row instead of jumping to the cursor).
   */
  playing = false;

  /** Queue a display state. O(1). */
  queue(time: number, row: number, pattern: number, position: number, tick: number, duration: number = 0): void {
    probeRowQueued(time, row, position);
    const s = this.ring[this.head];
    s.time = time;
    s.row = row;
    s.pattern = pattern;
    s.position = position;
    s.tick = tick;
    s.duration = duration;
    this.head = (this.head + 1) % DisplayStateRing.CAPACITY;
    if (this.count < DisplayStateRing.CAPACITY) {
      this.count++;
    } else {
      // Ring full — overwrite oldest by advancing the tail.
      this.tail = (this.tail + 1) % DisplayStateRing.CAPACITY;
    }
  }

  /**
   * Get display state for audio-synced UI rendering.
   * Call this in the render loop with audioContext.currentTime + lookahead.
   * Returns the most recent state that should be displayed at the given time.
   *
   * @param time Web Audio time
   * @param peek If true, just look at the state at that time without dequeuing older states
   */
  getStateAtTime(time: number, peek: boolean = false): DisplayState | null {
    if (!this.playing) {
      return this.lastDequeued;
    }

    if (peek) {
      // Just find the latest state with time <= requested
      let best = this.lastDequeued;
      let idx = this.tail;
      for (let i = 0; i < this.count; i++) {
        const state = this.ring[idx];
        if (state.time <= time) best = state;
        else break;
        idx = (idx + 1) % DisplayStateRing.CAPACITY;
      }
      return best;
    }

    // Drain entries up to the requested time, returning the most recent one.
    let result = this.lastDequeued;
    while (this.count > 0) {
      const state = this.ring[this.tail];
      if (state.time <= time) {
        result = state;
        this.lastDequeued = result;
        this.tail = (this.tail + 1) % DisplayStateRing.CAPACITY;
        this.count--;
      } else {
        break;
      }
    }
    return result;
  }

  /** Most recently dequeued state (what the UI last showed). */
  getLastDequeued(): DisplayState | null {
    return this.lastDequeued;
  }

  /** Forget the last dequeued state. Used on hard reset (loadSong). */
  clearLastDequeued(): void {
    this.lastDequeued = null;
  }

  /**
   * Empty the ring buffer (called on stop/reset).
   * Keeps lastDequeuedState — the pattern editor reads it after stop to show
   * where playback was. Nulling it causes the editor to fall back to
   * cursor.rowIndex (usually 0), jumping the view to the top.
   */
  clear(): void {
    this.head = 0;
    this.tail = 0;
    this.count = 0;
  }
}

/**
 * UI position callbacks fired by the active playback engine.
 *
 * - onRowChange:        new row reached (drives the pattern editor cursor)
 * - onChannelRowChange: per-channel row updates (for engines with independent
 *                       channel sequencing like MusicLine Editor)
 * - onSongEnd:          song looped or finished (debounced once per loop)
 * - onTickProcess:      every tick, for diagnostics / metering
 */
export type RowChangeCallback = (row: number, pattern: number, position: number) => void;
export type ChannelRowChangeCallback = (channelRows: number[]) => void;
export type SongEndCallback = () => void;
export type TickProcessCallback = (tick: number, row: number) => void;

/**
 * PlaybackCoordinator — engine-agnostic playback infrastructure.
 *
 * Currently owns:
 *   - DisplayStateRing (audio-synced row scheduling for UI scrolling)
 *   - UI position callbacks (onRowChange / onChannelRowChange / onSongEnd / onTickProcess)
 *   - Capture sync timer (drives automation capture → store conversion)
 *
 * Subsequent refactor phases will move in: hybrid note dispatch, mute/solo
 * masks, position tracking. See thoughts/shared/research/2026-04-07_tracker-replayer-audit.md.
 */
/**
 * Per-frame context the coordinator needs to dispatch a position update.
 * Owned by TrackerReplayer (or whatever else drives playback) and read by
 * dispatchEnginePosition() each call.
 */
export interface PlaybackContext {
  /** songPositions[] from the active TrackerSong, indexed by song order. */
  songPositions: number[];
  /** Current beats-per-minute. Used to compute the row duration hint. */
  bpm: number;
  /** Current ticks-per-row. */
  speed: number;
  /**
   * Optional hook to fire ToneEngine notes for replaced instruments on the
   * current row. Called from dispatchEnginePosition() when the dispatching
   * engine wants hybrid playback. Signature: (audioTime) => void.
   */
  fireHybridNotes: ((time: number) => void) | null;
  /**
   * Optional hook to trigger per-channel VU meters from the current row's
   * pattern data. Called from dispatchEnginePosition() so WASM-backed
   * formats get VU updates without needing the TS scheduler running.
   */
  triggerVUMeters: ((time: number) => void) | null;
  /**
   * Optional hook to drive the automation player for the current row.
   * Called from dispatchEnginePosition() so WASM-backed formats apply
   * automation curves at row boundaries without the TS scheduler running.
   * Sub-row interpolation is still handled by processTick for non-WASM
   * formats — WASM engines only report row changes, not sub-row positions.
   */
  applyAutomation: ((timing: { time: number; duration: number }) => void) | null;
  /**
   * Audio context, used to read outputLatency for latency-compensated visuals.
   * If null, no latency compensation is applied.
   */
  audioContext: AudioContext | null;
  /**
   * Optional hook that enforces the Play Pattern loop on a self-sequencing
   * engine. Engine-driven formats ignore the replayer's loop range, so the
   * range is enforced by seeking the engine back when it leaves it.
   *
   * Returns true when it seeked — the coordinator then drops that position
   * update rather than showing the out-of-range row for a frame. Engines that
   * cannot be seeked must leave this null: pinning the display while the audio
   * keeps moving is worse than following it.
   */
  enforceLoop: ((position: number) => boolean) | null;
}

/** One row that starts: the audio time (seconds) its sound enters the graph and its nominal length. */
export interface RowStart {
  row: number;
  position: number;
  audioTime: number;
  durationSec: number;
  /** False when the engine names no render time: audioTime is then when its report arrived. */
  onAudioClock: boolean;
}

export class PlaybackCoordinator {
  readonly stateRing = new DisplayStateRing();

  // ── Position state ───────────────────────────────────────────────────────
  // Mirrored from TrackerReplayer via setters so the coordinator can dispatch
  // engine position updates without calling back into the replayer.
  songPos = 0;
  pattPos = 0;

  /**
   * Set to true by an engine when it wires a position-update subscription
   * via dispatchEnginePosition(). Used by TrackerReplayer to decide whether
   * the TS scheduler can be skipped: if no engine is dispatching positions,
   * the scheduler must run for VU/automation/display state to update.
   * Reset to false on every play() before any subscription is wired.
   */
  hasActiveDispatch = false;

  /**
   * Per-frame playback context. The replayer sets this once per play() and
   * mutates `bpm`/`speed` as the song progresses. dispatchEnginePosition()
   * reads from it on every position update.
   */
  context: PlaybackContext = {
    songPositions: [],
    bpm: 125,
    speed: 6,
    fireHybridNotes: null,
    triggerVUMeters: null,
    applyAutomation: null,
    audioContext: null,
    enforceLoop: null,
  };

  /**
   * Last pattern index that `context.songPositions` actually resolved. Held so
   * an unresolvable engine position never silently reports pattern 0 — that
   * pointed the pattern editor and the pos/pattern counters at the wrong
   * pattern for the rest of playback.
   */
  private lastResolvedPattern = 0;
  /** One warning per desync, not one per row. */
  private warnedUnresolvedPosition = false;

  // ── UI position callbacks ────────────────────────────────────────────────
  onRowChange: RowChangeCallback | null = null;
  /** Every row that starts, with the audio time (seconds) its sound enters the graph; may come ahead of that time. */
  onRowAudio: ((row: number, audioTime: number) => void) | null = null;
  /** As onRowAudio, with position and length, for a recorder that cuts on rows; play() and clearCallbacks leave it alone. */
  onRowStart: ((row: RowStart) => void) | null = null;
  onChannelRowChange: ChannelRowChangeCallback | null = null;
  onSongEnd: SongEndCallback | null = null;
  onTickProcess: TickProcessCallback | null = null;

  /** Drop all callbacks (called on dispose). */
  clearCallbacks(): void {
    this.onRowChange = null;
    this.onRowAudio = null;
    this.onChannelRowChange = null;
    this.onSongEnd = null;
    this.onTickProcess = null;
  }

  /**
   * Canonical position-update dispatch shared by every WASM engine subscription
   * (Hively, MusicLine, libopenmpt, UADE, TFMX, ...). Each engine has its own
   * throttling + per-format math; once it has computed `(row, position)` it
   * calls into here to update song position state, queue a display state for
   * smooth UI scrolling, fire onRowChange, and fire hybrid notes.
   *
   * Returns silently if the ring isn't playing — the engine kept ticking past
   * a stop, but we don't want to update visuals or fire notes.
   *
   * @param row        Row within the current pattern
   * @param position   Index into context.songPositions
   * @param audioTime  Optional audio-context timestamp from the engine's worklet.
   *                   When provided, output latency is added to keep visuals
   *                   in sync with audio. When omitted, the coordinator reads
   *                   `currentTime` from its own audio context.
   * @param fireHybrid Whether to fire hybrid notes via context.fireHybridNotes.
   *                   Default true. TFMX opts out because its sister UADE
   *                   subscription already handles hybrid playback.
   */
  /**
   * Engines call this from their subscribeToCoordinator/startWithCoordinator
   * method right after wiring a position-update subscription, so the
   * replayer knows it can skip the TS scheduler. The flag must be set
   * synchronously from inside play(), before play() decides whether to
   * call startScheduler.
   */
  markDispatchActive(): void {
    this.hasActiveDispatch = true;
  }

  /**
   * Map an engine-reported song position onto the pattern the editor shows.
   *
   * When the order the replayer was loaded with disagrees with the order the
   * engine is actually sequencing, the lookup misses. Returning 0 there is
   * wrong and invisible: the editor renders pattern 0 for every row of the
   * song while a different pattern plays, which reads as "the pattern lost its
   * notes". Hold the last pattern that did resolve and warn once instead.
   */
  private resolvePatternForPosition(position: number): number {
    const mapped = this.context.songPositions[position];
    if (mapped != null) {
      this.lastResolvedPattern = mapped;
      this.warnedUnresolvedPosition = false;
      return mapped;
    }
    if (!this.warnedUnresolvedPosition) {
      this.warnedUnresolvedPosition = true;
      console.warn(
        `[PlaybackCoordinator] engine reported song position ${position}, outside the ` +
        `loaded order (length ${this.context.songPositions.length}). Holding display ` +
        `pattern ${this.lastResolvedPattern} — the order given to the replayer disagrees ` +
        `with the one the engine is sequencing.`,
      );
    }
    return this.lastResolvedPattern;
  }

  dispatchEnginePosition(
    row: number,
    position: number,
    audioTime?: number,
    fireHybrid: boolean = true,
  ): void {
    if (!this.stateRing.playing) return;
    const ctx = this.context;
    // Play Pattern on a self-sequencing engine: if it has wandered out of the
    // loop range, seek it back and drop this update rather than flashing the
    // out-of-range row.
    if (ctx.enforceLoop && ctx.enforceLoop(position)) return;
    this.songPos = position;
    this.pattPos = row;
    const patternNum = this.resolvePatternForPosition(position);
    // `audioTime` is when this row's audio leaves the engine into the graph; hybrid synths are
    // scheduled there too, so both pass the same output latency. Only the display ring and the
    // meters want the heard time (audioTime + output latency).
    let noteTime: number | undefined;
    let time: number;
    if (audioTime != null && ctx.audioContext) {
      noteTime = audioTime;
      time = audioTime + outputLatencySec(ctx.audioContext);
    } else if (ctx.audioContext) {
      // No render time: the report arrives about when its audio is rendered, so it is heard one output latency on.
      noteTime = ctx.audioContext.currentTime;
      time = noteTime + outputLatencySec(ctx.audioContext);
    } else {
      // No audio context wired — fall back to performance.now() in seconds.
      // Should never happen in production; only during tests with no engine.
      time = performance.now() / 1000;
    }
    const rowDuration = (2.5 / ctx.bpm) * ctx.speed;
    this.stateRing.queue(time, row, patternNum, position, 0, rowDuration);
    this.onRowAudio?.(row, noteTime ?? time);
    this.onRowStart?.({ row, position, audioTime: noteTime ?? time, durationSec: rowDuration, onAudioClock: audioTime != null });
    if (this.onRowChange) {
      // A hybrid engine reports a row its lookahead (HYBRID_LOOKAHEAD_SEC) before the row leaves it. The
      // row listeners (the pattern editor's position store) show the row on arrival, so hold the call
      // until the row's audio leaves the engine; otherwise the grid runs one lead ahead of the sound.
      const leadSec = noteTime != null && ctx.audioContext ? noteTime - ctx.audioContext.currentTime : 0;
      if (leadSec > ROW_CHANGE_HOLD_MIN_SEC) {
        setTimeout(() => {
          if (this.stateRing.playing) this.onRowChange?.(row, patternNum, position);
        }, leadSec * 1000);
      } else {
        this.onRowChange(row, patternNum, position);
      }
    }
    if (fireHybrid && ctx.fireHybridNotes) {
      ctx.fireHybridNotes(noteTime ?? time);
    }
    // VU meters: WASM-backed formats can't use processTick's per-row VU
    // dispatch (the TS scheduler doesn't run for them). Fire it from here so
    // the meters animate during playback regardless of which engine drives.
    if (ctx.triggerVUMeters) {
      ctx.triggerVUMeters(time);
    }
    // Automation: same reason — apply curve-based automation at row
    // boundaries from here so WASM-backed formats get curve playback
    // without depending on processTick.
    if (ctx.applyAutomation) {
      // Audio (not heard) time: the ramp runs in the graph next to the engine's output.
      const now = ctx.audioContext?.currentTime ?? 0;
      ctx.applyAutomation({ time: Math.max(now, noteTime ?? now), duration: rowDuration });
    }
  }

  // ── Display state ring pass-throughs ─────────────────────────────────────
  queueDisplayState(time: number, row: number, pattern: number, position: number, tick: number, duration: number = 0): void {
    this.stateRing.queue(time, row, pattern, position, tick, duration);
  }

  getStateAtTime(time: number, peek: boolean = false): DisplayState | null {
    return this.stateRing.getStateAtTime(time, peek);
  }

  // ── Capture sync timer ───────────────────────────────────────────────────
  // Drives the automation-capture → store-sync polling loop. The replayer
  // hands us a function that knows how to read the current pattern context
  // and call syncCaptureToStore(); we just own the interval lifecycle.
  private _captureSyncInterval: number | null = null;

  /**
   * Start the capture sync polling loop. Calls `tick` every `intervalMs`
   * (default 100ms) until stopCaptureSync() is called. Replaces any existing
   * timer so it's safe to call repeatedly.
   */
  startCaptureSync(tick: () => void, intervalMs: number = 100): void {
    if (this._captureSyncInterval != null) {
      clearInterval(this._captureSyncInterval);
    }
    this._captureSyncInterval = window.setInterval(tick, intervalMs);
  }

  /** Stop the capture sync polling loop. No-op if not running. */
  stopCaptureSync(): void {
    if (this._captureSyncInterval != null) {
      clearInterval(this._captureSyncInterval);
      this._captureSyncInterval = null;
    }
  }
}
