/**
 * Golden SID register-write logs (tools/sid-golden.ts, from JSIDPlay2) read back as a
 * SidTrace, so every score that takes our own 6502 trace can take the golden log instead.
 * Node only (zlib, fs): tests and tools.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { SidTrace, VoiceFrame } from './SIDParser';

export interface SidGoldenLog {
  source: string;
  /** Repo-relative path of the .sid. */
  file: string;
  /** 0-based song number (song sub + 1; never the header's start song, as our trace inits with A = sub). */
  sub: number;
  ntsc: boolean;
  clock: number;
  /** CPU cycles per frame = per play call (a video frame for VBI tunes, the CIA timer period for CIA tunes); boundaries sit in the widest write-free stretch. */
  frameCycles: number;
  chips: number;
  chipBases: number[];
  frames: number;
  writeCount: number;
  /** Register snapshots from frame start + length on repeat those from start: song length = start + length. Null: no repeat in `frames`. */
  loop: { start: number; length: number } | null;
  /** base64(gzip(records)), record = u16le frame, u8 register (chip * 32 + reg), u8 value; writes of an unchanged value dropped. */
  writes: string;
}

export const SID_GOLDEN_DIR = 'test-data/sid-golden';

export function readSidGolden(file: string, sub = 0, root = process.cwd()): SidGoldenLog {
  return JSON.parse(readFileSync(join(root, SID_GOLDEN_DIR, `${file.replace(/\.sid$/, '')}-${sub}.json`), 'utf8')) as SidGoldenLog;
}

/** Register state at the end of each frame (chips * 32 bytes), what `SidTrace.chipRegs` holds. */
export function sidGoldenSnapshots(log: SidGoldenLog): Uint8Array[] {
  const bin = gunzipSync(Buffer.from(log.writes, 'base64'));
  const regs = new Uint8Array(log.chips * 32);
  const out: Uint8Array[] = [];
  let i = 0;
  for (let f = 0; f < log.frames; f++) {
    for (; i < bin.length && (bin[i] | (bin[i + 1] << 8)) === f; i += 4) regs[bin[i + 2]] = bin[i + 3];
    out.push(regs.slice());
  }
  return out;
}

export function sidGoldenTrace(log: SidGoldenLog): SidTrace {
  const chipRegs = sidGoldenSnapshots(log);
  const voices: VoiceFrame[][] = Array.from({ length: log.chips * 3 }, (_, v) => {
    const b = (v / 3 | 0) * 32, o = b + (v % 3) * 7;
    return chipRegs.map((r) => ({
      freq: r[o] | (r[o + 1] << 8), pulse: r[o + 2] | ((r[o + 3] & 0x0f) << 8), control: r[o + 4], ad: r[o + 5], sr: r[o + 6],
      cutoff: r[b + 0x16], resRoute: r[b + 0x17], modeVol: r[b + 0x18],
    }));
  });
  return {
    voices, chipRegs, frameRate: log.ntsc ? 60 : 50, chips: log.chips, chipBases: log.chipBases,
    chipModels: Array.from({ length: log.chips }, () => 'Unknown'), clock: log.clock, frames: log.frames,
  };
}

/**
 * Song length by loop detection: the earliest frame `start + length` from which the
 * snapshots repeat those `length` frames earlier to the end of the log, with at least
 * one whole repeat seen. Silence at the end reads as a short loop (the song ended).
 */
export function sidGoldenLoop(log: SidGoldenLog, minLength = 16): { start: number; length: number } | null {
  const snaps = sidGoldenSnapshots(log).map((r) => r.join(','));
  const n = snaps.length;
  let best: { start: number; length: number } | null = null;
  for (let p = minLength; p <= n / 2; p++) {
    let s = n - p;
    while (s > 0 && snaps[s - 1] === snaps[s - 1 + p]) s--;
    // Frames s.. repeat with period p to the end; need one full period repeated.
    if (n - (s + p) >= p && (!best || s + p < best.start + best.length)) best = { start: s, length: p };
  }
  return best;
}

/** The same trace with frame f holding `t`'s frame f - shift (edges held). */
export function shiftSidTrace(t: SidTrace, shift: number): SidTrace {
  const at = (f: number) => Math.min(t.frames - 1, Math.max(0, f - shift));
  return {
    ...t,
    chipRegs: t.chipRegs.map((_, f) => t.chipRegs[at(f)]),
    voices: t.voices.map((v) => v.map((_, f) => v[at(f)])),
  };
}

/**
 * The shift that lines the golden log up with our trace: `shiftSidTrace(golden, shift)`
 * frame f then matches `ours` frame f. Matched on voice frequency and control bytes, the
 * registers every player writes each note; the share of matching frames comes back too.
 */
export function alignSidGolden(golden: Pick<SidTrace, 'frames' | 'chips' | 'chipRegs'>, ours: Pick<SidTrace, 'frames' | 'chips' | 'chipRegs'>, range = 100): { shift: number; match: number } {
  const n = Math.min(golden.frames, ours.frames);
  const bytes: number[] = [];
  for (let c = 0; c < Math.min(golden.chips, ours.chips); c++) for (let v = 0; v < 3; v++) bytes.push(c * 32 + v * 7, c * 32 + v * 7 + 1, c * 32 + v * 7 + 4);
  let best = { shift: 0, match: -1 };
  for (let shift = -range; shift <= range; shift++) {
    let same = 0, total = 0;
    for (let f = Math.max(0, shift); f < Math.min(n, n + shift); f++, total++) {
      const g = golden.chipRegs[f - shift], o = ours.chipRegs[f];
      if (bytes.every((b) => g[b] === o[b])) same++;
    }
    if (total && same / total > best.match) best = { shift, match: same / total };
  }
  return best;
}
