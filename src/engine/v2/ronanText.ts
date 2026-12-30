/**
 * Plain English to the phoneme text of the V2 speech synth (Ronan).
 *
 * The V2 plugin had its own English translator in the editor window; its source is not public, so the
 * words go through the project's Reciter. Names and matching rules: third-party/v2redux/src/ronan.cpp and
 * phonemtab.h. '!' waits for a note, '_' holds until the note ends, a number stretches the next phoneme,
 * and a 0 cuts its closure.
 */
import { MOVING, startsWithStop, syllablesOf, textSyllables, type Syllable, type TextSyllable } from '@engine/speech/sungSyllables';

/** The name of a held vowel. */
const VOWELS: Record<string, string> = {
  IY: 'iy', IH: 'ih', EH: 'eh', AE: 'ae', AA: 'aa', AH: 'ah', AO: 'ao', UH: 'uh',
  AX: 'ax', IX: 'ix', ER: 'er', UX: 'uw', OH: 'oh', UW: 'uw',
};

const CONSONANTS: Record<string, string> = {
  RX: 'r', LX: 'l', WX: 'w', YX: 'y', WH: 'wh', 'R*': 'r', 'L*': 'l', 'W*': 'w', 'Y*': 'y',
  'M*': 'm', 'N*': 'n', NX: 'ng', DX: 'd', 'Q*': 'q', 'S*': 's', SH: 'sh', 'F*': 'f', TH: 'th',
  '/H': 'h', '/X': 'h', 'Z*': 'z', ZH: 'zh', 'V*': 'v', DH: 'dh', CH: 'ch', 'J*': 'j',
  'B*': 'b', 'D*': 'd', 'G*': 'g', GX: 'g', 'P*': 'p', 'T*': 't', 'K*': 'k', KX: 'k',
};

/** Two-letter names that two single letters could be read as, in the order-first match of the synth. */
const TWO_LETTER = new Set(['ng', 'th', 'sh', 'dh', 'zh', 'ch', 'll', 'wh', 'rx']);

/** Phoneme names in a row. A number between two letters stops the synth reading s + h as "sh". */
const join = (names: readonly string[]): string => names.reduce(
  (text, name, i) => text + (i > 0 && names[i - 1].length === 1 && TWO_LETTER.has(names[i - 1] + name[0]) ? '1' : '') + name, '');

/** A syllable in the names of the synth. The held part, then what is spoken as the note ends. */
function namesOf({ onset, open, glide, coda }: Syllable): { start: string[]; held: string[]; tail: string[] } {
  // The synth has a sound of its own for the weak vowel and l of "little" and "animals"
  const dark = open === 'AX' && coda[0] === 'L*';
  return {
    start: onset.map((code) => CONSONANTS[code]),
    held: open ? [dark ? 'el' : VOWELS[open]] : [],
    tail: [...(glide ? [VOWELS[glide]] : []), ...(dark ? coda.slice(1) : coda).map((code) => CONSONANTS[code])],
  };
}

const sung = (syllable: TextSyllable): string => {
  const { start, held, tail } = namesOf(syllable);
  const { holds } = syllable;
  // The 0 cuts the silent closure of a first stop, which would make the note late
  const cut = startsWithStop(syllable.onset.map((code) => ({ code, stress: 0 }))) ? '0' : '';
  // The silence closes the syllable: without it the last sound, a glide or an s, goes on until the next note
  const end = `_${join(tail)}${tail.length > 0 ? ' ' : ''}`;
  if (holds === 0) return `!${cut}${join([...start, ...held])}${end}`;
  return `!${cut}${join([...start, ...held])}_${`!${join(held)}_`.repeat(holds - 1)}!${join(held)}${end}`;
};

/** Phoneme text has a note that holds: "!haa_". Every other text is words, with the '-', '!' and '_' every speech synth reads. */
export const isRonanText = (text: string): boolean => /![0-9A-Za-z]+_/.test(text);

/**
 * One line of the text box as phoneme text. Phoneme text passes through as typed.
 * `sing`: each note sings the next syllable. Otherwise one note speaks the whole line.
 */
function lineToRonan(line: string, sing: boolean): string {
  if (isRonanText(line)) return line;
  const syllables = textSyllables(line);
  if (sing) return syllables.map(sung).join('');
  if (syllables.length === 0) return '';
  const words: string[][] = [[]];
  for (const syllable of syllables) {
    const { start, held, tail } = namesOf(syllable);
    words[words.length - 1].push(...start, ...held, ...tail);
    if (syllable.lastOfWord) words.push([]);
  }
  return `!${words.filter((word) => word.length > 0).map(join).join(' ')} `;
}

/** The text box as the synth's text list: each line is a text of its own. */
export const textToRonan = (text: string, sing = true): string =>
  text.split('\n').map((line) => lineToRonan(line, sing)).join('\n');

/** A vowel sequence (Reciter codes) as one held vowel a note. */
export const vowelsToRonan = (codes: readonly string[]): string =>
  codes.filter((code) => VOWELS[code] || MOVING[code])
    .flatMap((code) => syllablesOf([code]))
    .map((syllable) => sung({ ...syllable, holds: 0, lastOfWord: true })).join('');

/** Every code the converter knows, for the check against the Reciter's own list. */
export const RONAN_KNOWN_CODES: ReadonlySet<string> = new Set([VOWELS, MOVING, CONSONANTS].flatMap(Object.keys));
