/**
 * The note an OctaMED (MMD0-3, and MMDC through MEDParser) cell sounds, from the note the composer typed.
 *
 * Rule, from the vendored OpenMPT MED loader (third-party/openmpt-master/soundlib/Load_med.cpp):
 * - playtransp is added to every pattern note (:1617 transpose = NOTE_MIN + 47 + playTranspose);
 * - the instrument's strans (MMD0Sample byte 7) is added (:1047 read, :1144 RelativeTone = sampleTranspose);
 * - a plain sample at or above middle C + 24 (hardware mixing) or + 36 (MIX flag) folds down whole octaves
 *   (:1130-1135 note -= align_down(realNote - offset + 12, 12)). In grid numbers that fold point is 49 or 61.
 * Proven against UADE's Paula periods in mmdcGridMatchesPlayer.test.ts.
 */
export interface MEDNotePitch {
  /** Song playtransp (signed). */
  playTranspose: number;
  /** Instrument strans (signed); 0 with no instrument. */
  strans: number;
  /** Plain one-octave sample (type 0): the only kind that folds. */
  folds: boolean;
  /** Grid note at which folding starts: 49 hardware mixing, 61 with the MIX flag. */
  foldAt: number;
}

/** Sounded grid note for a typed grid note (typed = stored note + the format's note base). */
export function medSoundedNote(typed: number, p: MEDNotePitch): number {
  let n = typed + p.playTranspose + p.strans;
  if (p.folds && n >= p.foldAt) n -= Math.floor((n - p.foldAt + 12) / 12) * 12;
  return Math.max(1, n);
}
