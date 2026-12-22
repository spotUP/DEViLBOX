/**
 * dubGrid — where are we on the musical grid, and when is the next boundary?
 *
 * Two things live here that were previously private to DubRouter or duplicated
 * in DubActions:
 *
 *   1. Resolving the current fractional row across every playback engine.
 *   2. Snapping a moment to the next beat subdivision.
 *
 * Why this matters for dub: a throw has a short capture window — the default
 * is half a beat, 250 ms at 120 BPM. Hand-timing that against offbeat stabs is
 * luck, so a press that lands slightly early or late captures silence and the
 * gesture appears to do nothing. `throwQuantize` exists to fix exactly that,
 * but it was only ever consumed by the DJ deck path in DubActions; tracker
 * channel throws fired immediately regardless of the setting.
 *
 * The deck path snaps against a deck's analysed beat grid. Tracker playback
 * has something more direct — the row counter — so the two resolve position
 * differently and agree on the answer.
 */

import { useTransportStore } from '@/stores/useTransportStore';
import { useWasmPositionStore } from '@/stores/useWasmPositionStore';
import { getTrackerReplayer } from '@/engine/TrackerReplayer';
import { useTrackerStore } from '@/stores/useTrackerStore';
import type { DubBusSettings } from '@/types/dub';
import * as Tone from 'tone';
import { rowsPerBeat, DEFAULT_MUSICAL_CLOCK_SETTINGS } from '@/lib/dub/musicalClock';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { songPartsOf, partChannelsAt, nextPartNote, songHasPart, type PartTarget, type SongParts } from '@/bridge/analysis/songParts';
import type { InstrumentConfig } from '@/types/instrument/defaults';
import { useMixerStore } from '@/stores/useMixerStore';
import { isChannelSilenced } from '@/lib/tracker/channelDim';
import { withGroupMutes } from '@/lib/mixer/mixerRouting';

/**
 * Rows per beat at the DEFAULT speed of 6 ticks/row. Kept for callers that
 * genuinely mean the convention; the grid maths below no longer uses it.
 *
 * The comment that used to sit here said rows-per-beat is really
 * `24 / ticksPerRow` and that deriving it from live speed was "tracked
 * separately (the MusicalClock work)". That work landed — `rowsPerBeat()` in
 * `lib/dub/musicalClock` — and this file was never moved onto it. At speed 12
 * a beat is 2 rows, not 4, so every boundary here was computed against a beat
 * twice as long as the real one and moves landed up to a full beat from where
 * they were aimed. Reported 2026-09-19: "it didnt feel very nicely synced",
 * "i disrupted the song more than add to it it felt off".
 */
export const ROWS_PER_BEAT = 4;

/**
 * Rows per beat for the speed the transport is ACTUALLY running at.
 *
 * Read live rather than passed in, because every caller of
 * `msToNextGridBoundary` would otherwise have to remember to thread it, and
 * the one that forgot is what produced the bug above.
 */
function liveRowsPerBeat(ticksPerRow?: number): number {
  if (typeof ticksPerRow === 'number' && ticksPerRow > 0) {
    return rowsPerBeat(ticksPerRow, DEFAULT_MUSICAL_CLOCK_SETTINGS.meter.beatUnit);
  }
  try {
    const speed = useTransportStore.getState().speed;
    if (typeof speed === 'number' && speed > 0) {
      return rowsPerBeat(speed, DEFAULT_MUSICAL_CLOCK_SETTINGS.meter.beatUnit);
    }
  } catch { /* store unavailable — fall back to the convention */ }
  return ROWS_PER_BEAT;
}

/**
 * Current fractional row position, tried in order of authority:
 *
 *   1. The active replayer's audio-synced state — correct for libopenmpt,
 *      UADE, Hively and Furnace, where the transport store is not driven.
 *      Interpolates within the row so the result is fractional, not stepped.
 *   2. `useWasmPositionStore` — WASM engines (Hively/AHX, JamCracker,
 *      PreTracker) push position from their worklet and never touch the
 *      transport store. Without this every fire reports row 0.
 *   3. `useTransportStore` — Tone.js-only sessions.
 */
export function getCurrentRow(): number {
  try {
    const replayer = getTrackerReplayer();
    if (replayer) {
      const state = replayer.getStateAtTime(Tone.now(), true /* peek */);
      if (state && typeof state.row === 'number') {
        const duration = state.duration;
        if (duration > 0) {
          const progress = Math.min(Math.max((Tone.now() - state.time) / duration, 0), 1);
          return state.row + progress;
        }
        return state.row;
      }
    }
  } catch { /* replayer not ready */ }

  try {
    const wasm = useWasmPositionStore.getState();
    if (wasm.active && typeof wasm.row === 'number') return wasm.row;
  } catch { /* store not ready */ }

  return useTransportStore.getState().currentRow ?? 0;
}

/**
 * Milliseconds until the next `quantize` boundary, measured from the live row
 * position. Returns 0 when quantization is off, when the grid cannot be
 * resolved, or when we are already close enough that waiting would feel like
 * a dropped press — the caller then fires immediately rather than eating it.
 *
 * Boundaries, expressed as a position within the beat:
 *   '1/16'    every quarter-beat  — tight grid
 *   '1/8'     the next half-beat
 *   'offbeat' the next "&" between beats (the King Tubby placement: the hit
 *             lands off the beat so its echoes fill the onbeats)
 *   'bar'     the next downbeat only, for the largest gestures
 *   'beat'    the next beat - for switches (the master FX channel buttons)
 *
 * `strictNext` waits for the NEXT boundary even when the one just passed is
 * nearer. A throw wants the nearest (a late press still lands in its capture
 * window); a routing switch has no window, and firing it half a beat after the
 * grid would be audibly off it.
 */
export function msToNextGridBoundary(
  quantize: DubBusSettings['throwQuantize'] | 'beat',
  bpm: number,
  rowNow: number = getCurrentRow(),
  ticksPerRow?: number,
  strictNext = false,
): number {
  if (quantize === 'off') return 0;
  if (!Number.isFinite(rowNow) || !Number.isFinite(bpm)) return 0;

  const beatMs = 60000 / Math.max(30, Math.min(300, bpm || 120));
  const beatPos = rowNow / liveRowsPerBeat(ticksPerRow);

  let beatsAway: number;
  if (quantize === 'bar') {
    const barPos = beatPos / 4;              // 4/4 until MusicalClock lands
    beatsAway = (Math.floor(barPos) + 1 - barPos) * 4;
  } else if (quantize === 'beat') {
    const phase = beatPos - Math.floor(beatPos);
    beatsAway = phase < 1e-6 ? 0 : 1 - phase;
  } else {
    const phase = beatPos - Math.floor(beatPos);
    const targets =
      quantize === '1/16' ? [0.25, 0.5, 0.75, 1]
      : quantize === '1/8' ? [0.5, 1]
      : /* 'offbeat' */      [0.5, 1];
    const next = targets.find((t) => t > phase + 1e-6) ?? 1;
    beatsAway = next - phase;
  }

  // Interval between boundaries, so "how late am I" can be judged against it.
  const intervalBeats =
    quantize === 'bar' ? 4
    : quantize === 'beat' ? 1
    : quantize === '1/16' ? 0.25
    : 0.5;

  // Snap to the NEAREST boundary, not the next one.
  //
  // Forward-only snapping makes the control feel broken: press a few
  // milliseconds AFTER a boundary and you wait almost a full interval for the
  // following one. At 'offbeat' that is most of a beat of apparent input lag,
  // and it is worst precisely when the player was closest to in time.
  //
  // So if the boundary we just passed is nearer than the one ahead, fire now —
  // the press was late, and a late hit played immediately still lands inside
  // the capture window. Only genuinely early presses wait.
  const beatsSincePrev = intervalBeats - beatsAway;
  if (!strictNext && beatsSincePrev < beatsAway) return 0;

  const ms = beatsAway * beatMs;
  return ms < 4 ? 0 : ms;
}

/**
 * Milliseconds until the next note onset on tracker channel `ch`, read from
 * the playing pattern, or null when there is none within `maxBeats` (or no
 * pattern / position). A throw that opens its send at fire time catches
 * whatever happens to be sounding then; a skank chop is a short offbeat hit,
 * so the capture has to start on the chop, not on the AutoDub tick (250 ms
 * of jitter) or the bar line (where the skank is silent).
 *
 * An onset up to a quarter row behind counts as "now": the chop has only just
 * started and opening the send immediately still catches its body.
 * shortcut: scans the current pattern only (no look past its end), like
 * channelHasNoteInWindow; upgrade if throws near pattern ends miss.
 */
export function msToNextChannelOnset(ch: number, bpm: number, maxBeats = 2): number | null {
  try {
    const tracker = useTrackerStore.getState();
    const rows = tracker.patterns[tracker.currentPatternIndex]?.channels?.[ch]?.rows;
    if (!rows) return null;
    const rowNow = getCurrentRow();
    if (!Number.isFinite(rowNow)) return null;
    const rpb = liveRowsPerBeat();
    const rowMs = 60000 / Math.max(30, Math.min(300, bpm || 120)) / rpb;
    const last = Math.min(rows.length - 1, Math.floor(rowNow + maxBeats * rpb));
    for (let r = Math.max(0, Math.ceil(rowNow - 0.25)); r <= last; r++) {
      const note = rows[r]?.note ?? 0;
      if (note >= 1 && note <= 96) return Math.max(0, (r - rowNow) * rowMs);
    }
  } catch { /* store not ready */ }
  return null;
}

// ── Parts: aim at the instrument's notes, not at the channel ────────────────
// A tracker channel is a lane several parts share (rumors riddim.mod channel 1
// is snare AND skank), so "the channel's next note" is as likely the snare as
// the chop. These read the song's parts (bridge/analysis/songParts) at the
// playing position. Plan: thoughts/shared/plans/2026-12-05_part-detection-for-dub.md

let _instRef: unknown = null;
let _instMap = new Map<number, InstrumentConfig>();

/** The playing song's parts and the order position being played, or null with no song. */
function liveParts(): { parts: SongParts; position: number } | null {
  const tracker = useTrackerStore.getState();
  const patterns = tracker.patterns;
  const order: number[] = tracker.patternOrder ?? [];
  if (!Array.isArray(patterns) || patterns.length === 0) return null;
  const insts = useInstrumentStore.getState().instruments;
  if (insts !== _instRef) {
    // One map per instrument array, so analyzeSong's cache keeps hitting.
    _instRef = insts;
    _instMap = new Map();
    for (const inst of insts) if (inst && typeof inst.id === 'number') _instMap.set(inst.id, inst);
  }
  // Engines that never drive currentPositionIndex still report the pattern.
  const position = order[tracker.currentPositionIndex] === tracker.currentPatternIndex
    ? tracker.currentPositionIndex
    : order.indexOf(tracker.currentPatternIndex);
  if (position < 0) return null;
  return { parts: songPartsOf(patterns, order, _instMap), position };
}

/** Muted (or soloed out) channels: an echo lane stands in for its source only then (songParts aimable). */
function silencedNow(): (ch: number) => boolean {
  const mixer = useMixerStore.getState();
  return (ch) => { const c = withGroupMutes(mixer.channels, mixer.groups)[ch]; return !!c && isChannelSilenced(c.muted, c.soloed, mixer.isSoloing); };
}

/** Channels carrying `want` in the playing position, most notes first; an echo lane only while its source is muted or resting. */
export function partChannelsNow(want: PartTarget): number[] {
  try {
    const live = liveParts();
    if (!live) return [];
    return partChannelsAt(live.parts, want, live.position, silencedNow());
  } catch { return []; }
}

/** Does the playing song have `want` at all (in any position)? */
export function partInSong(want: PartTarget): boolean {
  try {
    const live = liveParts();
    return live ? songHasPart(live.parts, want) : false;
  } catch { return false; }
}

export interface PartOnset {
  channel: number;
  instrument: number;
  /** Until the note starts. */
  onsetMs: number;
  /** How long the note owns its channel: to the channel's next note or the pattern end. */
  lengthMs: number;
}

/**
 * The next note of part `want` (on `channel` only when given), or null when
 * the part has none within `maxBeats`. msToNextChannelOnset's part-aware
 * sibling: same quarter-row grace, same current-position-only scan. A throw
 * that opens at `onsetMs` and holds at most `lengthMs` sends that one note
 * and not the channel's next instrument.
 */
export function nextPartOnset(want: PartTarget, bpm: number, channel?: number, maxBeats = 2): PartOnset | null {
  try {
    const live = liveParts();
    if (!live) return null;
    const rowNow = getCurrentRow();
    if (!Number.isFinite(rowNow)) return null;
    const rpb = liveRowsPerBeat();
    const rowMs = 60000 / Math.max(30, Math.min(300, bpm || 120)) / rpb;
    const note = nextPartNote(live.parts, want, live.position, Math.ceil(rowNow - 0.25), maxBeats * rpb, channel, silencedNow());
    if (!note) return null;
    return { channel: note.channel, instrument: note.instrument, onsetMs: Math.max(0, (note.row - rowNow) * rowMs), lengthMs: note.lengthRows * rowMs };
  } catch { return null; }
}
