/**
 * Plain English to the phoneme text of the V2 speech synth (Ronan).
 *
 * The V2 plugin had its own English translator in the editor window; its source is not public, so the
 * words go through the project's Reciter. Names and matching rules: third-party/v2redux/src/ronan.cpp and
 * phonemtab.h. '!' waits for a note, '_' holds until the note ends, a number stretches the next phoneme.
 */
import { textToTokensSmart } from '@engine/speech/Reciter';

/** Reciter vowel: the part that is held, and the glide that is spoken as the note ends (as in "!br4AH_UHn"). */
const VOWELS: Record<string, readonly [hold: string, glide?: string]> = {
  IY: ['iy'], IH: ['ih'], EH: ['eh'], AE: ['ae'], AA: ['aa'], AH: ['ah'], AO: ['ao'], UH: ['uh'],
  AX: ['ax'], IX: ['ix'], ER: ['er'], UX: ['uw'], OH: ['oh'], UW: ['uw'],
  EY: ['eh', 'ih'], AY: ['aa', 'ih'], OY: ['ao', 'ih'], AW: ['aa', 'uh'], OW: ['oh', 'uh'],
};

const CONSONANTS: Record<string, string> = {
  RX: 'r', LX: 'l', WX: 'w', YX: 'y', WH: 'wh', 'R*': 'r', 'L*': 'l', 'W*': 'w', 'Y*': 'y',
  'M*': 'm', 'N*': 'n', NX: 'ng', DX: 'd', 'Q*': 'q', 'S*': 's', SH: 'sh', 'F*': 'f', TH: 'th',
  '/H': 'h', '/X': 'h', 'Z*': 'z', ZH: 'zh', 'V*': 'v', DH: 'dh', CH: 'ch', 'J*': 'j',
  'B*': 'b', 'D*': 'd', 'G*': 'g', GX: 'g', 'P*': 'p', 'T*': 't', 'K*': 'k', KX: 'k',
};

/** Two-letter names that two single letters could be read as, in the order-first match of the synth. */
const TWO_LETTER = new Set(['ng', 'th', 'sh', 'dh', 'zh', 'ch', 'll', 'wh', 'rx']);

/** Consonant groups an English syllable can start with. */
const ONSETS = new Set((
  'p.l p.r p.y b.l b.r b.y t.r t.w d.r d.w k.l k.r k.w k.y g.l g.r g.w f.l f.r f.y v.y th.r th.w sh.r m.y h.y ' +
  's.l s.m s.n s.p s.t s.k s.w s.p.l s.p.r s.t.r s.k.r s.k.w'
).split(' '));

const SONORANT = new Set(['l', 'm', 'n', 'ng', 'r', 'w', 'y']);

/** Phoneme names in a row. A number between two letters stops the synth reading s + h as "sh". */
const join = (names: readonly string[]): string => names.reduce(
  (text, name, i) => text + (i > 0 && names[i - 1].length === 1 && TWO_LETTER.has(names[i - 1] + name[0]) ? '1' : '') + name, '');

interface Syllable { onset: string[]; vowel?: readonly [string, string?]; coda: string[] }

function syllablesOf(codes: readonly string[]): Syllable[] {
  const out: Syllable[] = [];
  let run: string[] = [];
  const startSyllable = (vowel: Syllable['vowel']): void => {
    const last = out[out.length - 1];
    let cut = 0;
    if (last) {
      // The longest group that can start a syllable goes to the new one
      cut = run.length;
      if (cut > 0 && run[cut - 1] !== 'ng') cut--;
      while (cut > 0 && ONSETS.has(run.slice(cut - 1).join('.'))) cut--;
      last.coda = run.slice(0, cut);
    }
    out.push({ onset: run.slice(cut), vowel, coda: [] });
    run = [];
  };
  for (const code of codes) {
    if (VOWELS[code]) { startSyllable(VOWELS[code]); continue; }
    const name = CONSONANTS[code];
    // "little" has two t in the Reciter and one in the mouth
    if (name && name !== run[run.length - 1]) run.push(name);
  }
  const end = run[run.length - 1];
  // "little", "button": the closing l, m or n is a syllable of its own
  if (out.length > 0 && run.length > 1 && (end === 'l' || end === 'm' || end === 'n') && !SONORANT.has(run[run.length - 2])) {
    run.pop();
    startSyllable(end === 'l' ? ['el'] : ['ax']);
    if (end !== 'l') run = [end];
  }
  if (out.length > 0) out[out.length - 1].coda = run;
  else if (run.length > 0) out.push({ onset: run, coda: [] });
  return out;
}

const sung = ({ onset, vowel, coda }: Syllable, lastOfWord: boolean): string => {
  const tail = [...(vowel?.[1] ? [vowel[1]] : []), ...coda];
  // The silence closes a word that ends on a consonant; without it an s would hiss on until the next note
  return `!${join(vowel ? [...onset, vowel[0]] : onset)}_${join(tail)}${lastOfWord && coda.length > 0 ? ' ' : ''}`;
};

/** Phoneme text has a '_', or a '!' in front of a phoneme. "Hello!" is English. */
export const isRonanText = (text: string): boolean => /_|![0-9A-Za-z]/.test(text);

/**
 * One line of the text box as phoneme text. Phoneme text passes through as typed.
 * `sing`: each note sings the next syllable. Otherwise one note speaks the whole line.
 */
function lineToRonan(line: string, sing: boolean): string {
  if (isRonanText(line)) return line;
  const words: string[][] = [[]];
  for (const { code } of textToTokensSmart(line) ?? []) {
    if (code === ' ') words.push([]);
    else words[words.length - 1].push(code);
  }
  const spoken = words.map(syllablesOf).filter((word) => word.length > 0);
  if (spoken.length === 0) return '';
  if (sing) return spoken.map((word) => word.map((s, i) => sung(s, i === word.length - 1)).join('')).join('');
  return `!${spoken.map((word) => join(word.flatMap((s) => [
    ...s.onset, ...(s.vowel ? [s.vowel[0], ...(s.vowel[1] ? [s.vowel[1]] : [])] : []), ...s.coda]))).join(' ')} `;
}

/** The text box as the synth's text list: each line is a text of its own. */
export const textToRonan = (text: string, sing = true): string =>
  text.split('\n').map((line) => lineToRonan(line, sing)).join('\n');

/** A vowel sequence (Reciter codes) as one held vowel a note. */
export const vowelsToRonan = (codes: readonly string[]): string =>
  codes.filter((code) => VOWELS[code]).map((code) => sung({ onset: [], vowel: VOWELS[code], coda: [] }, true)).join('');

/** Every code the converter knows, for the check against the Reciter's own list. */
export const RONAN_KNOWN_CODES: ReadonlySet<string> = new Set([...Object.keys(VOWELS), ...Object.keys(CONSONANTS)]);
