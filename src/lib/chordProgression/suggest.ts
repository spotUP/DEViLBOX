/**
 * Rule-based next-chord suggestions from functional harmony. No model: one transition table per
 * mode, keyed by the scale step of the last chord ('1'..'7', flats as 'b7' etc.).
 */
import { isMajorScale, parseRoman, slotRoman, type Progression, type ProgressionSlot } from './theory';

export interface ChordSuggestion {
  slot: Omit<ProgressionSlot, 'rows'>;
  /** Roman numeral, e.g. "V7". */
  roman: string;
  /** One line why this chord fits next. */
  reason: string;
}

type Table = Record<string, Array<[string, string]>>;

const MAJOR: Table = {
  start: [['I', 'Start on the tonic: sets the key'], ['vi', 'Start on the relative minor for a darker opening'], ['IV', 'Start on the subdominant: the tonic arrives later as a release']],
  '1': [['IV', 'Tonic to subdominant: opens the phrase'], ['V', 'Tonic to dominant: builds tension'], ['vi', 'Tonic to relative minor: same notes, darker colour'], ['ii', 'Tonic to supertonic: prepares the dominant'], ['bVII', 'Borrowed flat seven: rock and Mixolydian colour']],
  '2': [['V', 'Supertonic to dominant: the ii-V move'], ['V7', 'ii-V with a seventh: strong pull home'], ['IV', 'Supertonic to subdominant: soft step'], ['vii°', 'Supertonic to leading-tone chord: extra tension']],
  '3': [['vi', 'Mediant to submediant: falling fifths'], ['IV', 'Mediant to subdominant: step down'], ['ii', 'Mediant to supertonic: continues the falling line']],
  '4': [['V', 'Subdominant to dominant: classic pre-cadence'], ['I', 'Plagal cadence: soft "amen" return'], ['ii', 'Subdominant to supertonic: shared notes'], ['iv', 'Borrowed minor four: bittersweet turn']],
  '5': [['I', 'Authentic cadence: resolves home'], ['vi', 'Deceptive cadence: avoids the tonic'], ['IV', 'Dominant back to subdominant: rock retrogression']],
  '6': [['IV', 'Submediant to subdominant: pop staple'], ['ii', 'Submediant to supertonic: falling fifths'], ['V', 'Submediant to dominant: builds tension'], ['iii', 'Submediant to mediant: descending line']],
  '7': [['I', 'Leading-tone chord resolves to the tonic'], ['iii', 'Leading-tone chord to mediant: falling fifth']],
  b7: [['I', 'Flat seven back to tonic: Mixolydian cadence'], ['IV', 'Flat seven to subdominant: rock fourths']],
  b6: [['bVII', 'Flat six to flat seven: rising game-music cadence'], ['V', 'Flat six to dominant: dramatic approach'], ['I', 'Flat six straight home: borrowed resolution']],
  b3: [['IV', 'Flat three to subdominant: blues-rock move'], ['bVII', 'Flat three to flat seven: rock fourths']],
};

const MINOR: Table = {
  start: [['i', 'Start on the tonic: sets the key'], ['VI', 'Start on the flat six for an epic opening'], ['iv', 'Start on the subdominant: the tonic arrives later as a release']],
  '1': [['VI', 'Tonic to flat six: epic minor move'], ['VII', 'Tonic to flat seven: Aeolian step'], ['iv', 'Tonic to subdominant: opens the phrase'], ['V', 'Tonic to major dominant: harmonic-minor tension'], ['III', 'Tonic to relative major: lifts the mood'], ['bII', 'Tonic to flat two: Phrygian darkness']],
  '2': [['V', 'Half-diminished two to dominant: minor ii-V'], ['V7', 'Minor ii-V with a seventh: strong pull home']],
  '3': [['VII', 'Relative major to flat seven: falling fifth'], ['VI', 'Relative major to flat six: step down'], ['iv', 'Relative major to subdominant']],
  '4': [['V', 'Subdominant to major dominant: harmonic-minor cadence'], ['i', 'Minor plagal cadence'], ['VII', 'Subdominant to flat seven: modal step'], ['v', 'Subdominant to minor dominant: soft modal cadence']],
  '5': [['i', 'Authentic cadence: resolves home'], ['VI', 'Deceptive cadence: avoids the tonic'], ['iv', 'Dominant back to subdominant']],
  '6': [['VII', 'Flat six to flat seven: rising epic cadence'], ['iv', 'Flat six to subdominant: falling line'], ['V', 'Flat six to dominant: Andalusian descent'], ['III', 'Flat six to relative major']],
  '7': [['i', 'Flat seven back to tonic: Aeolian cadence'], ['III', 'Flat seven to relative major: falling fifth'], ['VI', 'Flat seven to flat six: back-and-forth vamp']],
  b2: [['i', 'Flat two back to tonic: Phrygian cadence'], ['V', 'Neapolitan to dominant']],
};

function stepKey(slot: Pick<ProgressionSlot, 'degree' | 'accidental'>): string {
  const acc = slot.accidental ?? 0;
  return `${acc < 0 ? 'b' : acc > 0 ? '#' : ''}${slot.degree}`;
}

/** Ranked candidates for the chord after the last slot (or the first chord when empty). */
export function suggestNextChords(p: Progression): ChordSuggestion[] {
  const table = isMajorScale(p.scale) ? MAJOR : MINOR;
  const last = p.slots[p.slots.length - 1];
  const rows = !last ? table.start : last.degree !== undefined && last.root === undefined ? table[stepKey(last)] ?? table['1'] : table['1'];
  const lastRoman = last ? slotRoman(last) : '';
  return rows
    .filter(([roman]) => roman !== lastRoman)
    .map(([roman, reason]) => ({ slot: parseRoman(roman), roman, reason }));
}
