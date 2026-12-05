/**
 * Detect a progression from the song: key + scale over all patterns (MusicAnalysis detectKey /
 * detectScale), chords from the current pattern (detectChordChangeRows). Empty song = C minor.
 */
import {
  detectChordChangeRows, detectKey, detectScale, extractNotes,
} from '@/bridge/analysis/MusicAnalysis';
import { NOTE_NAMES_SHARP } from '@/lib/chordDefinitions';
import type { Pattern } from '@/types/tracker';
import { degreeIntervals, type Progression, type ProgressionSlot } from './theory';

/** detectChord suffix -> CHORD_TYPES name. */
const SUFFIX_TO_TYPE: Record<string, string> = {
  '': 'Major', min: 'Minor', dim: 'Diminished', aug: 'Augmented', sus2: 'Sus2', sus4: 'Sus4',
  '7': 'Dom 7th', maj7: 'Major 7th', min7: 'Minor 7th',
};

export interface DetectedProgression {
  progression: Progression;
  /** detectKey confidence 0-1; 0 = nothing to analyse, C minor default used. */
  confidence: number;
}

export function detectProgression(patterns: Pattern[], currentPattern: Pattern | undefined, rowsPerBeat = 4): DetectedProgression {
  const notes = extractNotes(patterns);
  const key = detectKey(notes);
  if (notes.length === 0 || key.confidence <= 0 || key.mode === 'unknown') {
    return { progression: { keyRoot: 0, scale: 'minor', slots: [] }, confidence: 0 };
  }
  const keyRoot = key.pitchClass;
  const detected = detectScale(notes, keyRoot).name;
  const scale = detected && detected !== 'unknown' && detected !== 'chromatic' ? detected : key.mode;
  const intervals = degreeIntervals(scale);

  const slots: ProgressionSlot[] = [];
  if (currentPattern) {
    const total = currentPattern.channels[0]?.rows.length ?? 0;
    const changes = detectChordChangeRows(currentPattern, rowsPerBeat);
    changes.forEach((change, i) => {
      const m = /^([A-G]#?)(.*)$/.exec(change.chord);
      const chordType = m ? SUFFIX_TO_TYPE[m[2]] : undefined;
      if (!m || !chordType) return;
      const pc = NOTE_NAMES_SHARP.indexOf(m[1]);
      const rel = (pc - keyRoot + 12) % 12;
      const rows = (changes[i + 1]?.row ?? total) - change.row;
      const exact = intervals.indexOf(rel);
      const flatOf = intervals.indexOf((rel + 1) % 12);
      if (exact >= 0) slots.push({ degree: exact + 1, chordType, rows });
      else if (flatOf >= 0) slots.push({ degree: flatOf + 1, accidental: -1, chordType, rows });
      else slots.push({ root: pc, chordType, rows });
    });
  }
  return { progression: { keyRoot, scale, slots }, confidence: key.confidence };
}
