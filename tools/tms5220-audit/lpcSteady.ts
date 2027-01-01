/**
 * lpcSteady.ts — analysed frames (lpcEncoder.ts) to chip frames that hold still the way the
 * chip's own words do. The first trial wrote every 25 ms frame as it was measured; the result
 * moved all the time. Here, for a whole word and with the same few constants for every word:
 *
 *   voicing  a frame is voiced when it is clearly periodic and not hissy, or joins such a
 *            frame with a fitting pitch; one-frame islands are joined to what is around them
 *   pitch    a measured period at twice or half its neighbours' is put back; then the pitch
 *            index only moves when the period has really left the held table value
 *   shape    K1 to K10 are written once for a stretch of frames and repeated (the ROM's
 *            repeat frame), as long as that costs less error than a new set of values
 *   energy   follows the measured level with the same hold as pitch
 *   level    frames that make the chip's output stage cut samples are turned down one energy
 *            step at a time until none is cut (limitToCeiling)
 *
 * No constant is set per word. The constants are in STEADY.
 */
import type { TMS5220Frame } from '../../src/engine/speech/tms5220PhonemeMap';
import { excitationRms, trimFrames, type ChipTables, type EncoderSettings, type RawFrame } from './lpcEncoder';

export interface SteadySettings {
  /** Periodicity from which a frame starts a voiced stretch, and from which a neighbour may join it. */
  strongPeriodicity: number;
  weakPeriodicity: number;
  /** K1 of the plain analysis above which a frame is hiss, never voiced (K1 is near -1 for a dull sound). */
  hissK1: number;
  /** A neighbour joins a voiced stretch when its period is within this share of the stretch's. */
  periodTolerance: number;
  /** A period counts as twice or three times its neighbours' when it is within this share of that. */
  miscount: number;
  /** How far past the half-way point to the next table value a period or level must be before the index moves, in steps. */
  pitchHold: number;
  energyHold: number;
  /** Error, in squared table steps summed over the ten K, that a new set of K values must save to be written. */
  shapeCost: number;
  /** Take the middle of three frames of each K before the split. */
  shapeMiddle: boolean;
}

/**
 * shapeCost was scanned over all 20 trial words at once (12, 14, 16, 20, 30) and set where the share of repeated
 * voiced frames meets the ROM's recorded 50 %. The others were set once from the frame dumps and not scanned,
 * except pitchHold (0, 0.1, 0.25 all land between the ROM's and the first trial's numbers).
 */
export const STEADY: SteadySettings = {
  strongPeriodicity: 0.7, weakPeriodicity: 0.45, hissK1: -0.5, periodTolerance: 0.25, miscount: 0.15,
  pitchHold: 0.25, energyHold: 0.25, shapeCost: 14, shapeMiddle: true,
};

const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const nearest = (table: number[], value: number, from = 0, to = table.length): number => {
  let bi = from;
  for (let i = from; i < to; i++) if (Math.abs(table[i] - value) < Math.abs(table[bi] - value)) bi = i;
  return bi;
};
/** Position of a value in a rising table, with a fraction between two entries. */
function position(table: number[], value: number): number {
  if (value <= table[0]) return 0;
  for (let i = 0; i + 1 < table.length; i++) if (value < table[i + 1]) return i + (value - table[i]) / (table[i + 1] - table[i]);
  return table.length - 1;
}

/** Index that follows the values but stays on the held entry until a value has clearly left it. */
function follow(table: number[], values: number[], from: number, to: number, hold: number): number[] {
  let h = -1;
  return values.map((v) => {
    const near = nearest(table, v, from, to);
    if (h < 0 || near === h) return (h = near);
    const dir = Math.sign(near - h);
    const step = Math.abs(table[h + dir] - table[h]);
    if ((v - (table[h] + table[h + dir]) / 2) * dir >= hold * step) h = near;
    return h;
  });
}

/** Stretches of neighbouring frames for which `key` gives the same value (undefined ends a stretch). */
function stretches<T>(n: number, key: (i: number) => T | undefined): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n;) {
    const k = key(i);
    let j = i + 1;
    while (j < n && key(j) === k) j++;
    if (k !== undefined) out.push([i, j]);
    i = j;
  }
  return out;
}

export function steadyFrames(raw: RawFrame[], s: EncoderSettings, t: ChipTables, level: number, st: SteadySettings = STEADY): TMS5220Frame[] {
  const n = raw.length;
  const value = (i: number, voiced: boolean, pitch: number): number => {
    const f = raw[i];
    return (voiced ? f.voiced.residual * s.gainVoiced : f.unvoiced.residual * s.gainUnvoiced) * level / excitationRms(t, voiced ? pitch : 0);
  };

  // Voicing. Periods first: one that is twice or three times what the clearly voiced frames around it agree on
  // (the middle value of up to three on each side) is a miscount of the same pitch, and is put back. Only ever
  // down: the analysis already tries the shorter periods, so its miscounts are the long ones.
  const dull = raw.map(f => f.unvoiced.k[0] < st.hissK1);
  const strong = raw.map((f, i) => dull[i] && f.periodicity >= st.strongPeriodicity && f.lag > 0);
  const period = raw.map(f => f.lag);
  for (let pass = 0; pass < 4; pass++) {
    const before = period.slice();
    for (let i = 0; i < n; i++) {
      const near: number[] = [];
      for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) if (j !== i && strong[j]) near.push(before[j]);
      if (near.length < 2 || raw[i].lag <= 0) continue;
      const ref = median(near);
      for (const times of [2, 3]) if (Math.abs(Math.log(before[i] / (ref * times))) <= Math.log(1 + st.miscount)) period[i] = before[i] / times;
    }
  }
  const voiced = strong.slice();
  const fits = (i: number, j: number) => Math.abs(Math.log(period[i] / period[j])) <= Math.log(1 + st.periodTolerance);
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < n; i++) {
      if (voiced[i] || !dull[i] || raw[i].periodicity < st.weakPeriodicity || raw[i].lag <= 0) continue;
      if ((i > 0 && voiced[i - 1] && fits(i, i - 1)) || (i + 1 < n && voiced[i + 1] && fits(i, i + 1))) { voiced[i] = true; changed = true; }
    }
  }
  const sounding = (i: number, v: boolean) => value(i, v, nearest(t.pitch, period[i], 1)) >= 0.5;
  // A word's voice starts and ends inside a frame, and such a half-filled frame measures as not periodic.
  // One or two dull frames between silence and a voiced stretch belong to that stretch, at its period.
  const quiet = (i: number) => i < 0 || i >= n || !sounding(i, voiced[i]);
  for (const [a, b] of stretches(n, i => (!voiced[i] && dull[i] && sounding(i, false)) || undefined)) {
    if (b - a > 2) continue;
    if (quiet(a - 1) && b < n && voiced[b]) for (let i = b - 1; i >= a; i--) { voiced[i] = true; period[i] = period[b]; }
    else if (quiet(b) && a > 0 && voiced[a - 1]) for (let i = a; i < b; i++) { voiced[i] = true; period[i] = period[a - 1]; }
  }
  // One dull frame between two voiced ones is voiced, at the period between them; one voiced frame alone is not.
  for (let i = 1; i + 1 < n; i++) {
    if (!voiced[i] && voiced[i - 1] && voiced[i + 1] && dull[i] && sounding(i, false)) { voiced[i] = true; period[i] = Math.sqrt(period[i - 1] * period[i + 1]); }
  }
  for (const [a, b] of stretches(n, i => (voiced[i] && sounding(i, true)) || undefined)) if (b - a === 1) voiced[a] = false;
  // The first and last frame of a voiced stretch have one neighbour only: a period that does not fit it takes its value.
  for (const [a, b] of stretches(n, i => voiced[i] || undefined)) {
    if (b - a < 2) continue;
    if (!fits(a, a + 1)) period[a] = period[a + 1];
    if (!fits(b - 1, b - 2)) period[b - 1] = period[b - 2];
  }

  // Pitch: the middle of three periods, then an index that holds.
  const pitch = new Array<number>(n).fill(0);
  for (const [a, b] of stretches(n, i => voiced[i] || undefined)) {
    const smooth: number[] = [];
    for (let i = a; i < b; i++) smooth.push(i > a && i + 1 < b ? median([period[i - 1], period[i], period[i + 1]]) : period[i]);
    follow(t.pitch, smooth, 1, t.pitch.length, st.pitchHold).forEach((p, i) => { pitch[a + i] = p; });
  }

  // Energy: silence below the lowest sounding value; else an index that holds. Index 0 is silence,
  // 1 has table value 0, 15 is the stop code: sounding frames use 2 to 14.
  const levelOf = raw.map((_, i) => value(i, voiced[i], pitch[i]));
  const energy = new Array<number>(n).fill(0);
  for (const [a, b] of stretches(n, i => levelOf[i] >= 0.5 || undefined)) {
    follow(t.energy, levelOf.slice(a, b), 2, 15, st.energyHold).forEach((e, i) => { energy[a + i] = e; });
  }

  // Shape: within a stretch of sounding frames of one kind, the split into held sets of K values with the least
  // error plus shapeCost for each new set. A voiced frame has ten K, an unvoiced one four (the chip reads no more).
  const at = raw.map((f, i) => (voiced[i] ? f.voiced.k : f.unvoiced.k).map((k, j) => position(t.k[j], k * 512)));
  const shape: number[][] = raw.map(() => []);
  for (const [a, b] of stretches(n, i => energy[i] > 0 ? voiced[i] : undefined)) {
    // A K that leaves its line for one frame and comes back is a measuring error: the middle of three frames removes it.
    if (st.shapeMiddle) {
      const before = at.slice(a, b).map(k => k.slice());
      for (let i = a + 1; i + 1 < b; i++) at[i] = before[i - a].map((_, j) => median([before[i - a - 1][j], before[i - a][j], before[i - a + 1][j]]));
    }
    const used = voiced[a] ? 10 : 4;
    const held = (from: number, to: number): { k: number[]; error: number } => {
      const k = Array.from({ length: 10 }, (_, j) => { let m = 0; for (let i = from; i < to; i++) m += at[i][j]; return Math.round(m / (to - from)); });
      let error = 0;
      for (let i = from; i < to; i++) for (let j = 0; j < used; j++) error += (at[i][j] - k[j]) ** 2;
      return { k, error };
    };
    const best = new Array<number>(b - a + 1).fill(Infinity), cut = new Array<number>(b - a + 1).fill(0);
    best[0] = 0;
    for (let e = 1; e <= b - a; e++) {
      for (let f = 0; f < e; f++) {
        const c = best[f] + held(a + f, a + e).error + st.shapeCost * used / 10;
        if (c < best[e]) { best[e] = c; cut[e] = f; }
      }
    }
    for (let e = b - a; e > 0; e = cut[e]) { const { k } = held(a + cut[e], a + e); for (let i = a + cut[e]; i < a + e; i++) shape[i] = k; }
  }

  return trimFrames(raw.map((_, i) => ({
    k: energy[i] > 0 ? shape[i] : at[i].map(Math.round), energy: energy[i], pitch: energy[i] > 0 && voiced[i] ? pitch[i] : 0,
    unvoiced: !voiced[i], durationMs: 25,
  })));
}

/**
 * Turn down the frames that make the chip cut samples. `cutFrames` renders the frames through the chip and
 * returns the frame number of every cut sample. The chip glides from the frame before, so of that frame and
 * the cut one the louder is turned down one step; repeated until nothing is cut.
 */
export async function limitToCeiling(frames: TMS5220Frame[], cutFrames: (f: TMS5220Frame[]) => Promise<number[]>): Promise<{ frames: TMS5220Frame[]; stepsDown: number }> {
  const out = frames.map(f => ({ ...f }));
  let stepsDown = 0;
  for (let round = 0; round < 60; round++) {
    const cut = [...new Set(await cutFrames(out))].filter(i => i < out.length);
    if (!cut.length) break;
    const lower = new Set<number>();
    for (const i of cut) lower.add(i > 0 && out[i - 1].energy > out[i].energy ? i - 1 : i);
    let moved = false;
    for (const i of lower) if (out[i].energy > 2) { out[i].energy--; stepsDown++; moved = true; }
    if (!moved) break;
  }
  return { frames: out, stepsDown };
}
