/**
 * Click-free sample loops: move a loop's start/end to the best seam near where the user put them
 * (fitLoop), or blend the audio before the loop start into the loop's tail (crossfadeLoop).
 *
 * A loop plays x[start .. end-1] and wraps to x[start]. The wrap is inaudible when the audio around
 * `end` looks like the audio around `start`: x[end+k] ~ x[start+k] for small k either side.
 * Pure functions over Float32Array frames; the Sample Editor is the glue.
 */

export interface SeamError {
  /** |x[end] - x[start]|: the level step the wrap adds. */
  jump: number;
  /** Difference between the slope going into `end` and the slope going into `start`. */
  slope: number;
}

/** The value the wave would have at `end` had it not wrapped (extrapolated when the loop runs to the last frame). */
function valueAtEnd(x: Float32Array, end: number): number {
  if (end < x.length) return x[end];
  return end >= 2 ? 2 * x[end - 1] - x[end - 2] : (x[end - 1] ?? 0);
}

/** The discontinuity a loop [start, end) has at its wrap; 0/0 is a perfect seam. */
export function seamError(x: Float32Array, start: number, end: number): SeamError {
  const xe = valueAtEnd(x, end);
  const slopeEnd = xe - (x[end - 1] ?? xe);
  const slopeStart = start > 0 ? x[start] - x[start - 1] : (x[start + 1] ?? x[start]) - x[start];
  return { jump: Math.abs(xe - x[start]), slope: Math.abs(slopeEnd - slopeStart) };
}

/**
 * 1 - normalised cross-correlation of the `w` frames either side of `start` against those either side of
 * `end` (0 = identical), frames past the buffer skipped; Infinity when nothing overlaps.
 */
function mismatch(x: Float32Array, start: number, end: number, w: number): number {
  let diff = 0, power = 0, n = 0;
  for (let k = -w; k < w; k++) {
    const a = start + k, b = end + k;
    if (a < 0 || b >= x.length) continue;
    const d = x[a] - x[b];
    diff += d * d;
    power += x[a] * x[a] + x[b] * x[b];
    n++;
  }
  return n ? diff / (power + 1e-6 * n) : Infinity;
}

/** Period in frames (fractional) of the audio ending at `end`, or 0 when it is not tonal. */
export function estimatePeriod(x: Float32Array, start: number, end: number): number {
  const from = Math.max(start, end - 4096);
  const n = end - from;
  const maxLag = Math.min(2048, n >> 1);
  if (maxLag < 4) return 0;
  const r = new Float32Array(maxLag + 2);
  let best = 0;
  for (let lag = 2; lag <= maxLag + 1 && lag < n; lag++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = from; i + lag < end; i++) { ab += x[i] * x[i + lag]; aa += x[i] * x[i]; bb += x[i + lag] * x[i + lag]; }
    r[lag] = ab / (Math.sqrt(aa * bb) + 1e-9);
    if (lag <= maxLag && r[lag] > best) best = r[lag];
  }
  if (best < 0.8) return 0;
  // The first peak near the best one is the fundamental; later peaks are its multiples.
  for (let lag = 3; lag <= maxLag; lag++) {
    if (r[lag] >= 0.95 * best && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) {
      const curve = r[lag - 1] - 2 * r[lag] + r[lag + 1];
      return lag + (curve < 0 ? (0.5 * (r[lag - 1] - r[lag + 1])) / curve : 0);
    }
  }
  return 0;
}

export interface LoopFitOptions {
  /** How far each point may move, in frames. Default: a quarter of the loop, 8 to 512. */
  search?: number;
  /** Frames compared either side of the seam. Default 32, at most half the loop. */
  window?: number;
  /** Keep start and end on even frames (Amiga word offsets and lengths). */
  even?: boolean;
}

/** A seam's step plus `mismatch`: 0 = the waveform either side of the wrap is identical, 1 = unrelated. */
export type SeamReport = SeamError & { mismatch: number };

export interface LoopFitResult {
  start: number;
  end: number;
  before: SeamReport;
  after: SeamReport;
  /** Detected period in frames; 0 = not tonal. */
  period: number;
}

/**
 * The best seam near the loop [start, end): every start/end pair within the search window is scored by
 * waveform match across the wrap, the seam's own level and slope step, and (as a tie-break) how close the
 * seam is to a zero crossing and to where the user put it. Tonal audio also tries whole-period lengths.
 */
export function fitLoop(x: Float32Array, start: number, end: number, opts: LoopFitOptions = {}): LoopFitResult {
  const len = x.length;
  const step = opts.even ? 2 : 1;
  const snap = (v: number) => (opts.even ? v & ~1 : v);
  const s0 = Math.max(0, Math.min(snap(start), len - 2));
  const e0 = Math.max(s0 + 2, Math.min(snap(end), snap(len)));
  const loopLen = e0 - s0;
  const search = snap(opts.search ?? Math.max(8, Math.min(512, loopLen >> 2)));
  const w = Math.max(1, Math.min(opts.window ?? 32, loopLen >> 1));
  const minLen = Math.max(2, loopLen >> 1);
  const period = estimatePeriod(x, s0, e0);

  let peak = 1e-9;
  for (let i = Math.max(0, s0 - search); i < Math.min(len, e0 + search); i++) peak = Math.max(peak, Math.abs(x[i]));

  let best = { start: s0, end: e0, score: Infinity };
  const consider = (s: number, e: number) => {
    if (e > snap(len) || e - s < minLen) return;
    const seam = seamError(x, s, e);
    const score = mismatch(x, s, e, w)
      + (seam.jump + seam.slope) / peak
      + 0.02 * Math.abs(x[s]) / peak
      + 1e-4 * (Math.abs(s - s0) + Math.abs(e - e0)) / (search || 1);
    if (score < best.score) best = { start: s, end: e, score };
  };

  consider(s0, e0);
  for (let s = Math.max(0, s0 - search); s <= Math.min(len - 2, s0 + search); s += step) {
    for (let e = Math.max(s + minLen, e0 - search); e <= e0 + search; e += step) consider(s, e);
    if (period > 0) {
      const cycles = Math.max(1, Math.round(loopLen / period));
      for (let k = cycles - 1; k <= cycles + 1; k++) if (k > 0) consider(s, s + snap(Math.round(k * period)));
    }
  }
  const report = (s: number, e: number): SeamReport => ({ ...seamError(x, s, e), mismatch: mismatch(x, s, e, w) });
  return { start: best.start, end: best.end, before: report(s0, e0), after: report(best.start, best.end), period };
}

/** True when every frame sits on the 8-bit grid (n/128), as an imported Amiga/MOD sample does. */
export function is8BitData(x: Float32Array): boolean {
  for (let i = 0; i < x.length; i++) if (!Number.isInteger(x[i] * 128)) return false;
  return true;
}

/** The fade length crossfadeLoop will use: no longer than the audio before the loop start, or the loop. */
export function crossfadeFrames(start: number, end: number, frames: number): number {
  return Math.max(0, Math.min(Math.floor(frames), start, end - start));
}

/**
 * Default crossfade length in ms for a loop: a quarter of the loop, no longer than the audio before
 * the loop start, kept in 1..250 ms. A chip-length loop gets a short fade, a long sustain a long one.
 */
export function autoCrossfadeMs(start: number, end: number, sampleRate: number): number {
  const frames = Math.min((end - start) / 4, start);
  return Math.max(1, Math.min(250, Math.round((frames / sampleRate) * 1000)));
}

/**
 * A copy of `x` whose loop tail [end-n, end) fades out (equal power) while the audio before the loop
 * start [start-n, start) fades in, so the last loop frame leads into x[start] the way x[start-1] does.
 * Frames outside the fade are untouched; 8-bit data stays on the 8-bit grid.
 */
export function crossfadeLoop(x: Float32Array, start: number, end: number, frames: number): Float32Array {
  const out = new Float32Array(x);
  const n = crossfadeFrames(start, end, frames);
  const eightBit = n > 0 && is8BitData(x);
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * (Math.PI / 2);
    const v = x[end - n + i] * Math.cos(t) + x[start - n + i] * Math.sin(t);
    out[end - n + i] = eightBit ? Math.max(-128, Math.min(127, Math.round(v * 128))) / 128 : v;
  }
  return out;
}

/**
 * Auto loop for a whole sample: the longest loop in the sustain whose two ends match. Both points sit on
 * rising zero crossings (level and slope agree across the wrap), the end in the last 40% of the sample,
 * the start past the attack, the loop at least a quarter of the sample. Only pairs whose loudness
 * (RMS over 50 ms each side of the wrap) matches within 0.5 dB of the closest match count. Of those whose waveform
 * match is within `tolerance` of the best one, the longest wins, so one matching period is never
 * preferred over a long sustain. A chip-length sample (under 0.1 s) loops whole.
 */
export function findSustainLoop(x: Float32Array, sampleRate: number, tolerance = 0.05): { start: number; end: number } {
  const len = x.length;
  if (len < 4 || len / sampleRate < 0.1) return { start: 0, end: len };
  const crossings: number[] = [];
  for (let i = 1; i < len; i++) if (x[i - 1] < 0 && x[i] >= 0) crossings.push(i);
  // At most `cap` points, spread evenly, so a long sample costs the same as a short one.
  const pick = (from: number, to: number, cap: number) => {
    const inRange = crossings.filter((c) => c >= from && c <= to);
    const stride = Math.ceil(inRange.length / cap) || 1;
    return inRange.filter((_, i) => i % stride === 0 || i === inRange.length - 1);
  };
  const minLoop = Math.floor(len * 0.25);
  const ends = pick(Math.floor(len * 0.6), len - 1, 64);
  const starts = pick(Math.floor(len * 0.15), len - minLoop, 256);
  const w = Math.max(16, Math.round(sampleRate * 0.01));
  // The waveform score is normalised, so it barely sees loudness: also match the level heard just
  // before the wrap against the level just after it (RMS over 50 ms, from a prefix sum of squares).
  const sq = new Float64Array(len + 1);
  for (let i = 0; i < len; i++) sq[i + 1] = sq[i] + x[i] * x[i];
  const lw = Math.max(w, Math.round(sampleRate * 0.05));
  const rms = (a: number, b: number) => Math.sqrt((sq[b] - sq[a]) / Math.max(1, b - a)) + 1e-9;
  const scored: { start: number; end: number; score: number; level: number }[] = [];
  for (const end of ends) for (const start of starts) {
    if (end - start < minLoop) break;
    const span = Math.min(lw, end - start);
    const level = Math.abs(Math.log(rms(start, start + span) / rms(end - span, end)));
    scored.push({ start, end, score: mismatch(x, start, end, w), level });
  }
  if (!scored.length) return { start: minLoop, end: len }; // no zero crossings to match (noise floor, DC offset)
  // Level within 0.5 dB (ln 1.06) of the closest level match the sample allows.
  const bestLevel = scored.reduce((m, c) => Math.min(m, c.level), Infinity);
  const levelled = scored.filter((c) => c.level <= bestLevel + 0.058);
  const best = levelled.reduce((m, c) => Math.min(m, c.score), Infinity);
  return levelled
    .filter((c) => c.score <= best + tolerance)
    .reduce((a, c) => (c.end - c.start > a.end - a.start || (c.end - c.start === a.end - a.start && c.score < a.score) ? c : a));
}
