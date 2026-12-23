/**
 * The period a typed key plays on an Amiga-period Sampler instrument.
 *
 * In an Amiga-mode song the replayer plays a sample at AMIGA_PAL_HALF / period
 * Hz whatever rate the sample buffer was stored at (TrackerReplayer passes the
 * cell's period to ToneEngine). A key carries no period, so ToneEngine fell back
 * to the sample's base note: C3 at its stored rate, which is an octave under
 * the song for the grid note the key stands for (grid note n = MIDI n + 11; the
 * Amiga naming is 25 = C-2 = period 428 = 8287 Hz) and off by the rate ratio for
 * every format that stores a different rate. The key now takes the same period
 * the grid note has, from the one table every Amiga cell uses.
 */
import { noteToPeriod } from '@/lib/amiga/periodNotes';

/** Grid note of a Tone note name ("C2" -> 25), the inverse of xmNoteToToneJS. */
export function gridNoteOfName(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d+)$/.exec(name.replace('-', ''));
  if (!m) return 0;
  const semis: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const midi = 12 * (parseInt(m[3], 10) + 1) + semis[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return midi - 11;
}

/**
 * Period for a key, or `given` when the caller already has one (the replayer),
 * or undefined when the instrument does not play by period or the song is an
 * XM-style one (note numbers, not periods).
 */
export function keyboardPeriod(
  modPlayback: { usePeriodPlayback?: boolean; relativeNote?: number; fixedPeriod?: number } | undefined,
  note: string,
  amigaMode: boolean,
  given?: number,
  detune = 0,
): number | undefined {
  if (given) return given;
  // detune: the sample's cents off its grid note (a format whose base period is off ProTracker's, Mark Cooksey), so the
  // key plays the song's real period, not the table's.
  if (detune) { const p = keyboardPeriod(modPlayback, note, amigaMode); return p && p * 2 ** (-detune / 1200); }
  if (!modPlayback?.usePeriodPlayback || !amigaMode) return undefined;
  if (modPlayback.fixedPeriod) return modPlayback.fixedPeriod;
  const n = gridNoteOfName(note);
  // relativeNote: the instrument's own note offset (e.g. the PumaTracker pitch script D0). The replayer reads the period
  // table at note + offset, so the key does too: a scaled period missed the table's rounding by up to 8 cents.
  const shift = modPlayback.relativeNote ?? 0;
  // shortcut: below the table's first note the scaled period stands in; fine while no offset instrument is keyed that low.
  return noteToPeriod(n + shift) || noteToPeriod(n) * 2 ** (-shift / 12) || undefined;
}

/**
 * The velocity of a key on an Amiga-period Sampler: the sample's default volume. The song plays a note of the
 * instrument at that channel volume (the module's sample volume, or the volume the player started the
 * sample at), a key carries only a velocity of 1, so a key was as loud as the loudest possible note and
 * louder than the song's own (uadeSamplerKeys.test.ts: +8.8 dB on a volume-38 sample). `given` is the
 * period the replayer passed: its cell carries its own volume, so only a key (no period given) is scaled.
 */
export function keyboardVelocity(
  modPlayback: { usePeriodPlayback?: boolean; defaultVolume?: number } | undefined,
  velocity: number,
  amigaMode: boolean,
  given?: number,
): number {
  if (given || !amigaMode || !modPlayback?.usePeriodPlayback) return velocity;
  const v = modPlayback.defaultVolume;
  return v !== undefined && v >= 0 && v < 64 ? velocity * (v / 64) : velocity;
}

/**
 * The period that plays an Amiga Sampler at the rate it is stored at: the instrument-list audition. It used to name
 * the sample's base note (C3) and let the engine take the ratio to the base note, which was natural pitch until a
 * key took the grid note's period (C3 = grid C-3 = period 214 = twice the stored 8287 Hz, one octave too high).
 * Undefined when the instrument does not play by period; the caller then names the base note as before.
 */
export function naturalPeriod(config: {
  sample?: { sampleRate?: number };
  metadata?: { modPlayback?: { usePeriodPlayback?: boolean; periodMultiplier?: number } };
}): number | undefined {
  const mp = config.metadata?.modPlayback;
  const rate = config.sample?.sampleRate;
  if (!mp?.usePeriodPlayback || !mp.periodMultiplier || !rate) return undefined;
  return mp.periodMultiplier / rate;
}
