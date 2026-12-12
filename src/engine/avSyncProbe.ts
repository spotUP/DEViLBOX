/**
 * measure_av_sync: how far the row the grid shows is from the notes the listener hears, for any engine.
 *
 * Two shared choke points feed it while a recording runs:
 * - notes: ChannelMeterFeed.reportAt, which every worklet engine with channel meters calls with its per-channel
 *   note-start counts (or levels) and the audio-clock time that block is heard (render time + output latency);
 * - rows: DisplayStateRing.queue, the ring every engine and the TS scheduler fill and the pattern editor reads.
 *
 * Both are kept in their own clock domain; the caller says how a ring time maps to the audio-clock time the grid
 * shows it (rowShownLagSec), so this module does not assume how the reader queries the ring.
 */
import { isLevelOnset } from './tone/channelMeterFeed';

/** A note start heard at `at` (seconds, AudioContext.currentTime clock). */
export interface AvNote { ch: number; at: number }
/** A display ring entry: the grid changes to (position,row) at ring time `at`. */
export interface AvRow { at: number; row: number; position: number }

export interface AvOffsetStats { count: number; medianMs: number; maxAbsMs: number; minMs: number; maxMs: number }
export interface AvSyncResult {
  overall: AvOffsetStats | null;
  perChannel: Record<number, AvOffsetStats>;
  /** Slope of offset over note time: a growing offset is drift, not latency. */
  driftMsPerMin: number | null;
  notes: number;
  rows: number;
  meaning: string;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function stats(ms: readonly number[]): AvOffsetStats | null {
  if (ms.length === 0) return null;
  const s = [...ms].sort((a, b) => a - b);
  return { count: s.length, medianMs: r1(s[s.length >> 1]), minMs: r1(s[0]), maxMs: r1(s[s.length - 1]), maxAbsMs: r1(Math.max(-s[0], s[s.length - 1])) };
}

/**
 * Offset of every note from the nearest row change, in ms. Positive = the row showed before the note sounded
 * (display ahead of audio), negative = display behind. A note that starts mid-row (note delay) counts against
 * its nearest row change, so the median, not the max, is the number to trust.
 * `rowShownLagSec` = how much later on the audio clock a ring time is shown (0 when the reader asks currentTime).
 */
export function avSyncStats(notes: readonly AvNote[], rows: readonly AvRow[], rowShownLagSec = 0): AvSyncResult {
  const changes: number[] = [];
  let last = '';
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    const k = `${r.position}:${r.row}`;
    if (k !== last) { changes.push(r.at + rowShownLagSec); last = k; }
  }
  const all: number[] = [];
  const perCh = new Map<number, number[]>();
  const xs: number[] = [];
  if (changes.length > 0) {
    for (const n of notes) {
      let lo = 0, hi = changes.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (changes[m] < n.at) lo = m + 1; else hi = m; }
      const near = lo > 0 && Math.abs(changes[lo - 1] - n.at) < Math.abs(changes[lo] - n.at) ? changes[lo - 1] : changes[lo];
      const off = (n.at - near) * 1000;
      all.push(off); xs.push(n.at);
      if (!perCh.has(n.ch)) perCh.set(n.ch, []);
      perCh.get(n.ch)!.push(off);
    }
  }
  let drift: number | null = null;
  if (all.length >= 8) {
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = all.reduce((a, b) => a + b, 0) / all.length;
    let num = 0, den = 0;
    for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (all[i] - my); den += (xs[i] - mx) ** 2; }
    drift = den > 0 ? r1((num / den) * 60) : null;
  }
  const perChannel: Record<number, AvOffsetStats> = {};
  for (const [ch, v] of [...perCh].sort((a, b) => a[0] - b[0])) perChannel[ch] = stats(v)!;
  return {
    overall: stats(all), perChannel, driftMsPerMin: drift, notes: notes.length, rows: changes.length,
    meaning: 'note heard time minus nearest grid row change: positive = display ahead of audio, negative = display behind',
  };
}

// ── Live recorder (fed by ChannelMeterFeed.reportAt and DisplayStateRing.queue) ──

let rec: { notes: AvNote[]; rows: AvRow[]; prevCounts: number[]; prevLevels: number[] } | null = null;

export function startAvSyncRecording(): void { rec = { notes: [], rows: [], prevCounts: [], prevLevels: [] }; }

export function stopAvSyncRecording(): { notes: AvNote[]; rows: AvRow[] } {
  const out = rec ?? { notes: [], rows: [] };
  rec = null;
  return { notes: out.notes, rows: out.rows };
}

/** A meter report heard at `at`: a rise in a channel's note-start count is a note; without counts, a level jump. */
export function probeMeterReport(levels: ArrayLike<number>, noteStarts: ArrayLike<number> | null, at: number): void {
  if (!rec) return;
  for (let ch = 0; ch < levels.length; ch++) {
    const level = levels[ch] || 0;
    if (noteStarts) {
      const c = noteStarts[ch] || 0;
      if (ch in rec.prevCounts && c > rec.prevCounts[ch]) rec.notes.push({ ch, at });
      rec.prevCounts[ch] = c;
    } else if (isLevelOnset(level, rec.prevLevels[ch] || 0)) rec.notes.push({ ch, at });
    rec.prevLevels[ch] = level;
  }
}

export function probeRowQueued(at: number, row: number, position: number): void {
  if (rec) rec.rows.push({ at, row, position });
}
