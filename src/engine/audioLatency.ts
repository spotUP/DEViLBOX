/**
 * Output latency, the one source for latency-compensated visuals.
 *
 * The audio context reports how long a sample takes from the graph to the
 * ear (`outputLatency`; `baseLatency` when the browser hides the rest). Every
 * visual that follows playback - the tracker's display ring, the DJ decks'
 * positions, rows, waveform playheads and lights - reads the position the
 * listener HEARS now, which is the position the engine has played minus that
 * latency at the current playback rate. No component keeps its own offset.
 */

export interface LatencySource {
  outputLatency?: number;
  baseLatency?: number;
}

/** Seconds from the audio graph to the ear; 0 when no context is wired. */
export function outputLatencySec(ctx: LatencySource | null | undefined): number {
  if (!ctx) return 0;
  const v = ctx.outputLatency ?? ctx.baseLatency ?? 0;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Output latency in whole sample frames, for a worklet that holds its position report back until it is heard. */
export function outputLatencyFrames(ctx: (LatencySource & { sampleRate: number }) | null | undefined): number {
  return ctx ? Math.round(outputLatencySec(ctx) * ctx.sampleRate) : 0;
}

/**
 * The position (seconds into the material) the listener hears now, given the
 * position the player has rendered up to, its playback rate and the output
 * latency. Never negative: before the first latency window the listener
 * hears the start.
 */
export function heardPositionSec(playedSec: number, playbackRate: number, latencySec: number): number {
  const rate = Number.isFinite(playbackRate) ? Math.abs(playbackRate) : 1;
  return Math.max(0, playedSec - latencySec * rate);
}

/**
 * A playback clock anchor: the heard position at one instant and how fast it
 * moves. Published once per position update; every per-frame consumer (rAF
 * loops, render workers) extrapolates it to its own frame time with
 * positionAtFrame, so a frame never draws a position held from an earlier
 * update.
 *
 * `anchorMs` is on the shared wall clock of clockNowMs() (timeOrigin-based),
 * which a worker and the main thread read alike.
 */
export interface ClockAnchor {
  /** Heard position (seconds into the material) at anchorMs. */
  positionSec: number;
  /** Seconds of material per second of time; 0 while paused or stopped. */
  rate: number;
  /** clockNowMs() time at which positionSec is heard. */
  anchorMs: number;
}

/** Now on the clock anchors use: comparable between the main thread and workers. */
export function clockNowMs(): number {
  const origin = typeof performance.timeOrigin === 'number' ? performance.timeOrigin : 0;
  return origin + performance.now();
}

/**
 * The heard position at a frame's time, from an anchor: the anchored
 * position advanced by the time since the anchor at the anchor's rate.
 * A paused anchor (rate 0) does not move. Clamped to [0, maxSec].
 */
export function positionAtFrame(anchor: ClockAnchor, frameMs: number, maxSec = Infinity): number {
  const rate = Number.isFinite(anchor.rate) ? anchor.rate : 0;
  const pos = rate === 0 ? anchor.positionSec : anchor.positionSec + ((frameMs - anchor.anchorMs) / 1000) * rate;
  return Math.min(Math.max(0, pos), maxSec);
}

export interface OutputClockSource extends LatencySource {
  currentTime: number;
  getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
}

/**
 * The clockNowMs() time at which heardPositionSec(...), computed now from the
 * context's currentTime, reaches the ear. The context renders ahead in
 * quanta, so currentTime read at performance.now() is not the sample being
 * played: getOutputTimestamp maps a context time to the performance time it
 * is output, and the heard position belongs to currentTime minus the output
 * latency. Without a usable timestamp the heard position is taken as heard now.
 */
export function heardAnchorMs(ctx: OutputClockSource | null | undefined): number {
  const now = clockNowMs();
  if (!ctx || typeof ctx.getOutputTimestamp !== 'function') return now;
  let ts: { contextTime?: number; performanceTime?: number };
  try { ts = ctx.getOutputTimestamp(); } catch { return now; }
  const { contextTime, performanceTime } = ts;
  if (!Number.isFinite(contextTime) || !Number.isFinite(performanceTime) || !performanceTime) return now;
  const origin = typeof performance.timeOrigin === 'number' ? performance.timeOrigin : 0;
  const heardCtxTime = ctx.currentTime - outputLatencySec(ctx);
  const t = origin + (performanceTime as number) + (heardCtxTime - (contextTime as number)) * 1000;
  // A timestamp more than a second off is a stalled or suspended clock, not a mapping.
  return Number.isFinite(t) && Math.abs(t - now) < 1000 ? t : now;
}

/** A deck's heard position at a frame time: its clock anchor extrapolated, inside the track. */
export function deckPositionAt(deck: { positionAnchor: ClockAnchor; durationMs: number }, frameMs: number): number {
  return positionAtFrame(deck.positionAnchor, frameMs, deck.durationMs > 0 ? deck.durationMs / 1000 : Infinity);
}

/** A continuous shown position: where a slewed visual (the platter) stands and when. */
export interface SlewedPosition { posSec: number; atMs: number }

/** Re-anchor corrections close with this time constant; a gap past SLEW_SNAP_SEC is a real seek or cue. */
const SLEW_TAU_MS = 120;
const SLEW_SNAP_SEC = 0.25;

/**
 * The platter position at `frameMs`, continuous across clock re-anchors: the
 * shown position runs on at `rate` and closes the gap to the anchor's
 * `targetSec` exponentially, so a 20 Hz re-anchor that disagrees with the
 * previous extrapolation by a few ms bends the platter instead of snapping
 * it. A gap past SLEW_SNAP_SEC (seek, cue, load) snaps at once.
 */
export function slewPosition(shown: SlewedPosition | undefined, targetSec: number, rate: number, frameMs: number): SlewedPosition {
  if (!shown || frameMs < shown.atMs) return { posSec: targetSec, atMs: frameMs };
  const dtMs = frameMs - shown.atMs;
  const runOn = shown.posSec + (dtMs / 1000) * (Number.isFinite(rate) ? rate : 0);
  const gap = targetSec - runOn;
  if (Math.abs(gap) > SLEW_SNAP_SEC) return { posSec: targetSec, atMs: frameMs };
  return { posSec: runOn + gap * (1 - Math.exp(-dtMs / SLEW_TAU_MS)), atMs: frameMs };
}

/** Farthest the smoothed display time may run ahead of currentTime: one late audio callback burst (1024 frames at 48 kHz). */
const DISPLAY_MAX_LEAD_SEC = 0.03;
interface DisplayClock { anchorCtx: number; anchorMs: number; lastCtx: number; last: number }
const displayClocks = new WeakMap<object, DisplayClock>();

/**
 * The time to read a DisplayStateRing (TrackerReplayer.getStateAtTime) at now: the context's currentTime, made
 * continuous. Every ring writer stamps the HEARD time (render time + output latency, the clock ChannelMeterFeed
 * note times use), so the latency is already in the stamp. Subtracting it again on read drew the grid one output
 * latency behind the sound (measure_av_sync: -28 ms on every format).
 *
 * currentTime moves in render quanta (128 frames, 2.67 ms at 48 kHz), so read raw on an 8.3 ms frame it stepped
 * 5.3 / 8.0 / 10.7 ms and the smooth scroll ran +/-45 % uneven. Instead the time runs on performance.now() at rate
 * 1 from an anchor, kept inside [currentTime, currentTime + DISPLAY_MAX_LEAD_SEC]: the floor re-anchors whenever
 * the audio clock is ahead (it rides the upper edge of currentTime, so there is no drift behind the audio), the
 * ceiling re-anchors when audio stalls or runs slow. Monotonic per context; a currentTime that goes back resets.
 */
export function displayRingTime(ctx: { currentTime: number }, nowMs: number = performance.now()): number {
  const ct = Math.max(0, ctx.currentTime);
  let c = displayClocks.get(ctx);
  if (!c || ct < c.lastCtx) {
    c = { anchorCtx: ct, anchorMs: nowMs, lastCtx: ct, last: ct };
    displayClocks.set(ctx, c);
    return ct;
  }
  c.lastCtx = ct;
  let t = c.anchorCtx + (nowMs - c.anchorMs) / 1000;
  if (t < ct || t > ct + DISPLAY_MAX_LEAD_SEC) {
    t = Math.min(Math.max(t, ct), ct + DISPLAY_MAX_LEAD_SEC);
    c.anchorCtx = t;
    c.anchorMs = nowMs;
  }
  c.last = Math.max(c.last, t);
  return c.last;
}

/**
 * Lookahead of a hybrid song (a WASM engine sequences it, synth instruments take some of its notes), seconds.
 * The engine reports a row only after rendering it, so its synth notes reach the synths late by the main-thread
 * hop plus any jitter (40-112 ms measured during a knob drag). The engine holds its output back this long and
 * stamps each row that far ahead: synth notes, the display ring and the meters all follow that stamp, so the
 * synths get this much lookahead and picture and sound stay together. Songs without synth notes run with 0.
 * Must stay above the worst main-thread delay seen during a drag.
 */
export const HYBRID_LOOKAHEAD_SEC = 0.15;

/**
 * Hybrid lead on a DJ deck: short, because a deck's scratch, cue and nudge must answer at once. It only keeps the
 * first synth note's attack (the main-thread hop plus voice build, 6-10 ms); knob-drag jitter is not covered.
 */
export const DJ_HYBRID_LOOKAHEAD_SEC = 0.03;

/** Longest output latency a heard-signal delay covers, seconds. */
export const HEARD_DELAY_MAX_SEC = 1;

/**
 * A delay line that feeds a meter or analyser the signal the listener hears
 * now: the graph's signal delayed by the output latency. An analyser tapped
 * straight off the graph shows what was just rendered - outputLatency ahead
 * of the ear - so meters and scopes led the audio. Create it with
 * ctx.createDelay(HEARD_DELAY_MAX_SEC); call this whenever the visual reads
 * (the latency is known only once the context runs, and it can change).
 */
export function syncHeardDelay(delay: { delayTime: { value: number } }, ctx: LatencySource | null | undefined): void {
  const want = Math.min(outputLatencySec(ctx), HEARD_DELAY_MAX_SEC);
  if (Math.abs(delay.delayTime.value - want) > 0.0005) delay.delayTime.value = want;
}
