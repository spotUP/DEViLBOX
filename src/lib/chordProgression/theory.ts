/**
 * Chord progression model, roman-numeral resolution and voice leading.
 *
 * Chord shapes come from CHORD_TYPES (chordDefinitions.ts) and scales from
 * MusicAnalysis SCALES: this file only places them in a key and an octave.
 * Notes are XM note numbers (1 = C-0, 49 = C-4, 96 = B-7).
 */
import { SCALES } from '@/bridge/analysis/MusicAnalysis';
import {
  CHORD_TYPES, NOTE_NAMES_SHARP, chordNotes, invertChord, type ChordDefinition,
} from '@/lib/chordDefinitions';

/** One chord of a progression. Give `degree` (in the progression's scale) or `root` (absolute). */
export interface ProgressionSlot {
  /** Scale degree 1-7 of the progression's scale. */
  degree?: number;
  /** Semitone shift of the degree root: -1 = flat (bVII), +1 = sharp. */
  accidental?: number;
  /** Absolute root pitch class 0-11 (0 = C). Wins over `degree`. */
  root?: number;
  /** `name` of an entry in CHORD_TYPES, e.g. 'Minor', 'Dom 7th'. */
  chordType: string;
  /** Inversion override (0 = root position). Unset = smooth voice leading picks it. */
  inversion?: number;
  /** Octave override for the chord root (4 = C-4 is XM note 49). Unset = voice leading picks it. */
  octave?: number;
  /** Length of this chord in rows. */
  rows: number;
}

export interface Progression {
  /** Key root pitch class 0-11. */
  keyRoot: number;
  /** A key of SCALES in MusicAnalysis ('major', 'minor', 'dorian', ...). */
  scale: string;
  slots: ProgressionSlot[];
  /** Base octave the first chord sits in (default 4). */
  octave?: number;
}

export type Rhythm =
  | { kind: 'sustained' }
  | { kind: 'retrigger'; everyRows: number }
  /** One note per step, cycling the voiced chord. `presetId` (arpeggioPresets.ts) gives the step offsets instead. */
  | { kind: 'arpeggio'; direction: 'up' | 'down'; stepRows: number; presetId?: string };

export interface VoicedChord {
  slotIndex: number;
  rootPc: number;
  /** XM note of the chord root in the chosen octave (before inversion). */
  rootNote: number;
  chord: ChordDefinition;
  /** Sounding notes, ascending XM numbers. */
  notes: number[];
  /** Short name, e.g. "Am", "G7", "Cmaj7". */
  label: string;
}

export const DEFAULT_OCTAVE = 4;
const mod12 = (n: number) => ((n % 12) + 12) % 12;

export function findChordType(name: string): ChordDefinition {
  const def = CHORD_TYPES.find((c) => c.name === name);
  if (!def) throw new Error(`Unknown chord type "${name}"`);
  return def;
}

/** Seven intervals used to place degrees: the scale itself, or major/minor for 5/6/12-note scales. */
export function degreeIntervals(scale: string): readonly number[] {
  const iv = SCALES[scale];
  if (iv && iv.length === 7) return iv;
  return iv && iv.includes(4) && !iv.includes(3) ? SCALES.major : SCALES.minor;
}

/** True when the scale's third is major (tables for suggestion pick by this). */
export function isMajorScale(scale: string): boolean {
  return degreeIntervals(scale)[2] === 4;
}

export function slotRootPc(p: Pick<Progression, 'keyRoot' | 'scale'>, slot: ProgressionSlot): number {
  if (slot.root !== undefined) return mod12(slot.root);
  if (slot.degree === undefined || slot.degree < 1 || slot.degree > 7) {
    throw new Error('A chord slot needs a scale degree 1-7 or an absolute root');
  }
  return mod12(p.keyRoot + degreeIntervals(p.scale)[slot.degree - 1] + (slot.accidental ?? 0));
}

export function slotLabel(p: Pick<Progression, 'keyRoot' | 'scale'>, slot: ProgressionSlot): string {
  return `${NOTE_NAMES_SHARP[slotRootPc(p, slot)]}${findChordType(slot.chordType).short}`;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** Roman numeral of a degree slot, e.g. "bVII", "ii", "V7"; absolute-root slots give the note name. */
export function slotRoman(slot: ProgressionSlot): string {
  const def = findChordType(slot.chordType);
  if (slot.degree === undefined || slot.root !== undefined) return `${slot.root !== undefined ? NOTE_NAMES_SHARP[mod12(slot.root)] : '?'}${def.short}`;
  const acc = (slot.accidental ?? 0) < 0 ? 'b' : (slot.accidental ?? 0) > 0 ? '#' : '';
  const lower = def.intervals[1] === 3; // minor third: minor, diminished, minor 7th, dim 7th
  const num = ROMAN[slot.degree - 1];
  const suffix: Record<string, string> = {
    Major: '', Minor: '', Diminished: '°', Augmented: '+', Sus2: 'sus2', Sus4: 'sus4', Power: '5',
    'Major 7th': 'maj7', 'Minor 7th': '7', 'Dom 7th': '7', 'Dim 7th': '°7',
  };
  return `${acc}${lower ? num.toLowerCase() : num}${suffix[def.name] ?? def.short}`;
}

/**
 * Parse one roman numeral chord: optional b/#, numeral (upper case = major, lower = minor),
 * suffix '' | '7' | 'maj7' | '°' / 'dim' | '°7' / 'dim7' | '+' / 'aug' | 'sus2' | 'sus4' | '5'.
 * Upper case + '7' = dominant 7th, lower case + '7' = minor 7th.
 */
export function parseRoman(text: string): Omit<ProgressionSlot, 'rows'> {
  const m = /^([b#]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/.exec(text.trim());
  if (!m) throw new Error(`Not a roman numeral chord: "${text}"`);
  const [, acc, numeral, suffix] = m;
  const upper = numeral === numeral.toUpperCase();
  const bySuffix: Record<string, string> = {
    '': upper ? 'Major' : 'Minor', '7': upper ? 'Dom 7th' : 'Minor 7th', maj7: 'Major 7th',
    '°': 'Diminished', dim: 'Diminished', '°7': 'Dim 7th', dim7: 'Dim 7th',
    '+': 'Augmented', aug: 'Augmented', sus2: 'Sus2', sus4: 'Sus4', '5': 'Power',
  };
  const chordType = bySuffix[suffix];
  if (!chordType) throw new Error(`Unknown chord suffix "${suffix}" in "${text}"`);
  return {
    degree: ROMAN.indexOf(numeral.toUpperCase()) + 1,
    accidental: acc === 'b' ? -1 : acc === '#' ? 1 : 0,
    chordType,
  };
}

function rootNoteIn(octave: number, pc: number): number {
  return octave * 12 + 1 + pc;
}

/** Semitones moved going from `prev` to `next`: pairwise when sizes match, else each new note to its nearest old note. */
export function voiceMovement(prev: readonly number[], next: readonly number[]): number {
  if (prev.length === next.length) return next.reduce((sum, n, i) => sum + Math.abs(n - prev[i]), 0);
  return next.reduce((sum, n) => sum + Math.min(...prev.map((p) => Math.abs(n - p))), 0);
}

/**
 * Voice every slot. Slots with an inversion or octave override use it as given; the rest take the
 * inversion and octave (base -1..+1) with the least total semitone movement from the previous chord.
 * Ties go to the voicing whose lowest note sits closest to the base octave's root position.
 */
export function voiceProgression(p: Progression): VoicedChord[] {
  const base = p.octave ?? DEFAULT_OCTAVE;
  const out: VoicedChord[] = [];
  let prev: number[] | null = null;
  p.slots.forEach((slot, slotIndex) => {
    const chord = findChordType(slot.chordType);
    const rootPc = slotRootPc(p, slot);
    const label = `${NOTE_NAMES_SHARP[rootPc]}${chord.short}`;
    const centre = rootNoteIn(base, rootPc);
    let best: { notes: number[]; rootNote: number } | null = null;
    if (slot.inversion !== undefined || slot.octave !== undefined || prev === null) {
      const rootNote = rootNoteIn(slot.octave ?? base, rootPc);
      const notes = chordNotes(rootNote, chord.intervals);
      best = { notes: slot.inversion ? invertChord(notes, slot.inversion) : notes, rootNote };
    } else {
      let bestCost = Infinity;
      let bestDrift = Infinity;
      for (const oct of [base - 1, base, base + 1]) {
        const rootNote = rootNoteIn(oct, rootPc);
        const plain = chordNotes(rootNote, chord.intervals);
        if (plain.length !== chord.intervals.length) continue; // out of the 1-96 range
        for (let inv = 0; inv < plain.length; inv++) {
          const notes = invertChord(plain, inv);
          const cost = voiceMovement(prev, notes);
          const drift = Math.abs(notes[0] - centre);
          if (cost < bestCost || (cost === bestCost && drift < bestDrift)) {
            bestCost = cost; bestDrift = drift; best = { notes, rootNote };
          }
        }
      }
      if (!best) {
        const rootNote = rootNoteIn(base, rootPc);
        best = { notes: chordNotes(rootNote, chord.intervals), rootNote };
      }
    }
    out.push({ slotIndex, rootPc, rootNote: best.rootNote, chord, notes: best.notes, label });
    prev = best.notes;
  });
  return out;
}

export function progressionRows(p: Progression): number {
  return p.slots.reduce((sum, s) => sum + s.rows, 0);
}
