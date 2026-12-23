/**
 * DeltaMusic1Notes.ts - Delta Music 1.0 period table and its note naming.
 *
 * The replayer plays a note row as Periods[note + transpose] (DeltaMusic10
 * CalculateFrequency; the arpeggio adds its step to the same index). The
 * table is not one semitone per index: 1016 is missing between 1076 and 960,
 * so indices 1..33 sit one semitone lower than their neighbours above 34
 * would suggest, and 72..83 all hold 113.
 *
 * Names follow the one Amiga naming (src/lib/amiga/periodNotes.ts, period
 * 428 = C-2). A sample is named by the period it plays: index 25 (1712) is
 * C-0 = note 1, index 36 (856) is C-1 = 13. A synth instrument loops a
 * 32-byte wave and is named by the pitch heard, dm1WaveShift semitones
 * higher: its index 36 is C-3. Indices 13..24 of a sample are the octave
 * below C-0 (c_1..b_1), 1..12 lie below the grid's lowest name and read as
 * c_1. Indices 72..83 read as 71, what they play. An unedited cell keeps its
 * exact note byte (encodeDeltaMusic1Cell).
 */
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { NOTE_LOWEST, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import type { DeltaMusic1Config } from '@/types/instrument';

/** Source: NostalgicPlayer DeltaMusic10/Tables.cs (84 entries, index 0 = no note). */
export const DM1_PERIODS: readonly number[] = [
     0, 6848, 6464, 6096, 5760, 5424, 5120, 4832, 4560, 4304, 4064, 3840,
  3616, 3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920,
  1808, 1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076,  960,  904,
   856,  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  452,
   428,  404,  381,  360,  339,  320,  302,  285,  269,  254,  240,  226,
   214,  202,  190,  180,  170,  160,  151,  143,  135,  127,  120,  113,
   113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,
];

/** Last index with its own period (71 = 113); 72..83 repeat it. */
const DM1_LAST_DISTINCT = 71;

/** Bytes of one wave in a synth instrument's pool; the sound table counts in these. */
export const DM1_WAVE_BYTES = 32;

/** Semitones between the name of the period a synth instrument plays at and the pitch heard; 0 for a sample. */
export function dm1WaveShift(config?: Pick<DeltaMusic1Config, 'isSample' | 'waveLength'>): number {
  const length = config && !config.isSample ? config.waveLength ?? DM1_WAVE_BYTES : 0;
  // shortcut: a wave is taken as one cycle, and under 8 bytes keeps the period's name (as dm2WaveShift);
  // count the cycles when a song uses waves that hold several.
  return length < 8 ? 0 : audibleShift(Math.min(length, 256));
}

/**
 * The note a DM1 period index sounds (note byte + track transpose), in
 * periodNotes naming; 0 for no note. The player adds note and transpose as
 * bytes, so the index wraps at 256; past the table's end it is clamped to
 * the last entry. `wave` = dm1WaveShift of the instrument that plays it.
 */
export function dm1IndexToNote(index: number, wave = 0): number {
  const i = index & 0xff;
  if (i === 0) return 0;
  const pitch = periodToPitch(DM1_PERIODS[Math.min(i, DM1_PERIODS.length - 1)]) + wave;
  return pitchToNoteValue(Math.min(96, pitch)) || (pitch < 0 ? NOTE_LOWEST : 0);
}

/**
 * The DM1 period index that sounds a note (periodNotes naming), for writing a
 * grid note back as a note byte; 0 for no note. A note the table lacks takes
 * the nearest index: A-0 of a sample (between 1076 and 960) the one above it,
 * notes outside the table its ends.
 */
export function noteToDM1Index(note: number, wave = 0): number {
  const target = noteValueToPitch(note);
  if (target === null) return 0;
  let best = 0, bestDiff = Infinity;
  for (let i = 1; i <= DM1_LAST_DISTINCT; i++) {
    const diff = Math.abs(periodToPitch(DM1_PERIODS[i]) + wave - target);
    if (diff <= bestDiff) { bestDiff = diff; best = i; }
  }
  return best;
}

/** The grid's XM view of a DM1 effect. One place: the parser shows it, effectPatches and the exporter invert it. */
export function dm1EffectToGrid(effect: number, arg: number): { effTyp: number; eff: number } {
  switch (effect) {
    case 0x01: return arg !== 0 ? { effTyp: 0x0f, eff: arg } : { effTyp: 0, eff: 0 }; // SetSpeed
    case 0x02: return { effTyp: 0x01, eff: arg }; // SlideUp
    case 0x03: return { effTyp: 0x02, eff: arg }; // SlideDown
    case 0x09: return { effTyp: 0x03, eff: arg }; // SetPortamento
    case 0x0a: return { effTyp: 0x0c, eff: Math.min(64, arg) }; // SetVolume
    default: return { effTyp: 0, eff: 0 }; // the rest has no XM equivalent
  }
}

/** Inverse of dm1EffectToGrid; null when DM1 has no such effect (a grid effect edit of it is skipped: limit). */
export function gridEffectToDm1(effTyp: number, eff: number): [number, number] | null {
  switch (effTyp) {
    case 0x00: return eff === 0 ? [0x00, 0x00] : null;
    case 0x0f: return [0x01, eff];
    case 0x01: return [0x02, eff];
    case 0x02: return [0x03, eff];
    case 0x03: return [0x09, eff];
    case 0x0c: return [0x0a, Math.min(64, eff)];
    default: return null;
  }
}
