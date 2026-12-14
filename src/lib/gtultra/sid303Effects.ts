/**
 * SID 303 effects made by the SID chip alone: echo, reverb-like reflections, stacked "drive" voices,
 * ring modulation, oscillator sync and noise grit, on the two voices the SID 303 leaves free.
 *
 * Like sid303.ts this is a compiler, not a player: it turns the 303 line into GoatTracker instruments
 * and pattern cells for channels 2 and 3. The vendored GoatTracker playroutine plays them, so they
 * are in the saved .sng and the exported .sid, and no audio is processed anywhere.
 * Spec and hardware notes: thoughts/shared/research/2026-12-14-sid303-sid-effects.md.
 *
 * One mechanism for every effect: a TAP is one extra SID note derived from a 303 note.
 *   - echo           = taps whole rows later, each quieter (optionally transposed);
 *   - reverb         = taps a few frames later at uneven distances, alternating between the two voices;
 *   - drive / stack  = taps on the same frame (second saw, octave, fifth) into the shared filter;
 *   - ring / sync    = a tap on channel 2 whose oscillator is ring-modulated / hard-synced by voice 1,
 *                      the 303 itself (SID wiring: voice 2 takes its modulator from voice 1);
 *   - noise grit     = a short noise tap on the note onset.
 * The SID has no per-note volume: a tap's level is the sustain nibble of its instrument (15 linear steps).
 */
import type { Sid303Config, SidDrumVoice } from './sid303';

export type Sid303FxWave = 'saw' | 'pulse' | 'triangle' | 'noise' | 'ring' | 'sync';

export interface Sid303Tap {
  /** Delay in pattern rows (tempo-synced) plus player frames (20 ms at 50 Hz). */
  rows?: number;
  frames?: number;
  /** 0..1 of the 303's own level (its sustain is 14 of 15). Quantised to the sustain nibble; below half a step the tap is dropped. */
  level: number;
  /** 2 or 3: the GoatTracker channel that plays it. Ring and sync follow the 303 only on channel 2 with the 303 on channel 1. */
  channel: 2 | 3;
  semitones?: number;
  wave?: Sid303FxWave;
  /** Frames the tap sounds with the gate up (a same-frame tap has the 303's one silent test-bit frame before them). Default: delayed taps tempo - 2; same-frame taps hold until the next note's hard restart, like a 303 with gate length 1. */
  gateFrames?: number;
  /** Release nibble after the gate falls (0 = 6 ms .. 15 = 24 s). Default 4, the 303's. */
  release?: number;
}

export interface Sid303FxStep { note: number; accent?: boolean; slide?: boolean }
export interface Sid303FxCell { row: number; channel: 2 | 3; note: number; /** index into `instruments` */ instrument: number; /** 0 = new note; else tone portamento (command 3) at the 303's slide speed times this (the tap's pitch ratio) */ slideScale: number }
export interface Sid303FxResult {
  instruments: SidDrumVoice[];
  cells: Sid303FxCell[];
  /** Taps that lost their voice to a louder tap or a busy cell, or fell below the quietest sustain step. */
  dropped: number;
}

const WAVE: Record<Sid303FxWave, number> = { saw: 0x21, pulse: 0x41, triangle: 0x11, noise: 0x81, ring: 0x15, sync: 0x23 };
const MAIN_SUSTAIN = 14;
/** Most taps one 303 note may spawn (spec: no runaway scheduling). */
export const SID303_MAX_TAPS = 8;
const NOISE_PITCH = 0x80 + 94; // wave-table absolute note A#7, LMan's noise pitch (sid303.ts kit)
/** Sync slave pitch per frame, semitones above the tap's note: the falling sweep is the sync "scream". */
const SYNC_SWEEP = [12, 7, 3]; // short: at tempo 6 the hard restart leaves a note 4 gated frames

/** One tap as a GoatTracker instrument. Onset and gate length are frame-exact (sid303Effects.test.ts traces them). */
function tapInstrument(delay: number, sustain: number, wave: Sid303FxWave, gate: number | undefined, release: number): SidDrumVoice {
  const w = WAVE[wave];
  const left: number[] = [], right: number[] = [];
  const row = (l: number, r = 0x80) => { left.push(l); right.push(r); };
  // Delayed: the note starts silent (first wave $08: test bit, gate off) for one frame. Measured: an $E8 row
  // ("inaudible waveform $08") holds that one more frame, a delay row of N holds it N + 1 frames.
  if (delay >= 2) row(0xe8);
  if (delay === 3) row(0xe8); else if (delay > 3) row(Math.min(15, delay - 3));
  if (wave === 'sync' && gate === undefined) SYNC_SWEEP.forEach(s => row(w, s));
  row(w, wave === 'noise' ? NOISE_PITCH : wave === 'sync' ? 0 : 0x80);
  if (gate !== undefined) {
    // sid303.ts measured: wave row + delay row N + gate-off row keeps the gate up N + 2 frames.
    if (gate === 2) row(w); else if (gate > 2) row(Math.min(15, gate - 2));
    row(w & 0xfe);
  }
  row(0xff, 0x00);
  return {
    name: `303FX ${wave.slice(0, 4)} d${delay} s${sustain.toString(16).toUpperCase()}`,
    ad: 0x00, sr: (sustain << 4) | (release & 15), firstwave: delay ? 0x08 : 0x09,
    wave: { left, right }, filter: null,
    pulse: wave === 'pulse' ? { left: [0x88, 0xff], right: [0x00, 0x00] } : null,
  };
}

/**
 * Schedule the taps over a 303 line (one entry per pattern row, null = no new note).
 * The 303's own channel is never written. Two taps on one cell: the louder one plays, the other is
 * dropped (echoes outrank reflections just by being louder); `busy` marks cells that already hold
 * something else (drums). With `wrap` the tail of the line lands at its start, for a looping pattern.
 */
export function scheduleSid303Fx(
  line: ReadonlyArray<Sid303FxStep | null>, taps: readonly Sid303Tap[], tempo = 6,
  opts: { wrap?: boolean; busy?: (channel: 2 | 3, row: number) => boolean } = {},
): Sid303FxResult {
  const instruments: SidDrumVoice[] = [];
  const byKey = new Map<string, number>();
  const won = new Map<string, Sid303FxCell & { level: number }>();
  let dropped = 0;
  line.forEach((step, r) => {
    if (!step) return;
    taps.slice(0, SID303_MAX_TAPS).forEach(tap => {
      const total = Math.max(0, Math.round((tap.rows ?? 0) * tempo + (tap.frames ?? 0)));
      const delay = total % tempo;
      let row = r + Math.floor(total / tempo);
      const sustain = Math.min(15, Math.round(Math.max(0, tap.level) * MAIN_SUSTAIN));
      const note = step.note + (tap.semitones ?? 0);
      if (row >= line.length && opts.wrap) row %= line.length;
      if (!sustain || row >= line.length || note < 0 || note > 92 || opts.busy?.(tap.channel, row)) { dropped++; return; }
      const wave = tap.wave ?? 'saw';
      const gate = tap.gateFrames ?? (total ? Math.max(1, tempo - 2) : undefined);
      const key = [delay, sustain, wave, gate, tap.release ?? 4].join();
      let instrument = byKey.get(key);
      if (instrument === undefined) {
        instrument = instruments.push(tapInstrument(delay, sustain, wave, gate, tap.release ?? 4)) - 1;
        byKey.set(key, instrument);
      }
      const at = `${tap.channel}:${row}`;
      const prev = won.get(at);
      if (prev) dropped++;
      // A same-frame layer glides with the 303 (tone portamento keeps its gate); a delayed tap is a new note.
      if (!prev || tap.level > prev.level) won.set(at, { row, channel: tap.channel, note, instrument, slideScale: step.slide && !total ? Math.pow(2, (tap.semitones ?? 0) / 12) : 0, level: tap.level });
    });
  });
  // Instruments only a losing tap asked for are not shipped.
  const used = [...new Set([...won.values()].map(c => c.instrument))].sort((a, b) => a - b);
  const cells = [...won.values()].map(({ level, ...c }) => (void level, { ...c, instrument: used.indexOf(c.instrument) }));
  cells.sort((a, b) => a.channel - b.channel || a.row - b.row);
  return { instruments: used.map(i => instruments[i]), cells, dropped };
}

/**
 * Echo: `repeats` copies, `delayRows` apart (3 rows = dotted eighth at 16th rows), each `feedback` times
 * the level of the one before, alternating channels 2 and 3 so neighbours do not cut each other.
 * This is a scheduled series of notes, not a feedback delay line: the SID has no delay memory.
 */
export function sid303Echo(o: { delayRows?: number; repeats?: number; level?: number; feedback?: number; pitch?: number[]; wave?: Sid303FxWave; release?: number } = {}): Sid303Tap[] {
  const { delayRows = 3, repeats = 3, level = 0.45, feedback = 0.5 } = o;
  return Array.from({ length: Math.min(SID303_MAX_TAPS, repeats) }, (_, k): Sid303Tap => ({
    rows: delayRows * (k + 1), level: level * Math.pow(feedback, k), channel: k % 2 ? 3 : 2,
    semitones: o.pitch?.[k] ?? 0, wave: o.wave ?? 'saw', release: o.release,
  }));
}

/**
 * Reverb-like reflections: short taps at uneven frame distances (so it is not a slapback), alternating
 * the two voices, falling by `decay` per reflection. `size` 0..1 stretches the times (40 ms .. 1.3 s for
 * the last of six), `density` is the number of reflections. Triangle by default: soft, and it needs no filter.
 */
export function sid303Reverb(o: { size?: number; density?: number; level?: number; decay?: number; wave?: Sid303FxWave } = {}): Sid303Tap[] {
  const { size = 0.4, density = 4, level = 0.3, decay = 0.55 } = o;
  const scale = 0.5 + 2 * Math.max(0, Math.min(1, size));
  return [2, 5, 9, 14, 20, 27].slice(0, Math.max(0, density)).map((f, k): Sid303Tap => ({
    frames: Math.max(k + 1, Math.round(f * scale)), level: level * Math.pow(decay, k), channel: k % 2 ? 3 : 2,
    wave: o.wave ?? 'triangle', gateFrames: 2, release: 6,
  }));
}

export interface Sid303FxPreset {
  taps: Sid303Tap[];
  /** Route channels 2 and 3 through the shared filter (the 303's filter program then carries voice mask 7). */
  filtered: boolean;
  /** 303 knobs this mode starts from. */
  cfg?: Partial<Sid303Config>;
}

/** The spec's acid modes as starting points; tune by ear. 303 on channel 1 for all of them. */
export const SID303_FX_PRESETS: Record<'classic' | 'space' | 'dub' | 'distorted' | 'metallic' | 'screaming' | 'industrial', Sid303FxPreset> = {
  classic: { taps: [], filtered: false },
  space: { taps: sid303Reverb(), filtered: false },
  dub: { taps: sid303Echo({ delayRows: 3, repeats: 4, level: 0.5, feedback: 0.55 }), filtered: true, cfg: { gateLength: 0.4 } },
  // Three saws (unison octave and fifth) into the one filter: the 8580 filter input is driven harder and the resonance rings on more partials.
  distorted: { taps: [{ level: 1, channel: 2, semitones: 12 }, { level: 0.7, channel: 3, semitones: 7, wave: 'pulse' }], filtered: true },
  metallic: { taps: [{ level: 0.8, channel: 2, semitones: 19, wave: 'ring' }], filtered: true },
  screaming: { taps: [{ level: 0.9, channel: 2, semitones: 12, wave: 'sync' }], filtered: true, cfg: { envMod: 1, accent: 1 } },
  industrial: {
    taps: [{ level: 0.8, channel: 2, semitones: 7, wave: 'sync' }, { level: 0.6, channel: 3, wave: 'noise', gateFrames: 1, release: 2 }],
    filtered: true, cfg: { envMod: 1 },
  },
};
