/**
 * Typed words as syllables to sing, one a note, for every speech synth. The rule, in one place:
 *  - a space, '-' or '!' starts the next syllable, and a word without them is split by its sounds;
 *  - '_' keeps the syllable for one more note, which only changes the pitch;
 *  - the open vowel is held while the key is down; its glide and the closing consonants follow at the key up;
 *  - after the last syllable the text starts again, and Stop goes back to the first.
 */
import { isPhonemeNotation, textToTokensSmart } from './Reciter';

/** A Reciter sound. Sung sounds carry no stress: the melody has the accents. */
export interface SungToken { code: string; stress: number }

/** Vowels that move: the part that is held, and the glide that is sung as the note ends. */
export const MOVING: Record<string, readonly [open: string, glide: string]> = {
  EY: ['EH', 'IH'], AY: ['AA', 'IH'], OY: ['AO', 'IH'], AW: ['AA', 'UH'], OW: ['OH', 'UH'],
};

/** Codes that are another consonant at the other end of a syllable. */
const PLAIN: Record<string, string> = {
  RX: 'R*', LX: 'L*', WX: 'W*', YX: 'Y*', '/X': '/H', GX: 'G*', KX: 'K*', DX: 'D*',
};
const plain = (code: string): string => PLAIN[code] ?? code;
const isVowel = (code: string): boolean => /^[AEIOU]/.test(code);

/** Consonant groups an English syllable can start with. */
const ONSETS = new Set((
  'P*.L* P*.R* P*.Y* B*.L* B*.R* B*.Y* T*.R* T*.W* D*.R* D*.W* K*.L* K*.R* K*.W* K*.Y* G*.L* G*.R* G*.W* F*.L* F*.R* F*.Y* ' +
  'V*.Y* TH.R* TH.W* SH.R* M*.Y* /H.Y* S*.L* S*.M* S*.N* S*.P* S*.T* S*.K* S*.W* S*.P*.L* S*.P*.R* S*.T*.R* S*.K*.R* S*.K*.W*'
).split(' '));
const SONORANT = new Set(['L*', 'M*', 'N*', 'NX', 'R*', 'W*', 'Y*']);

export interface Syllable {
  onset: string[];
  /** The held vowel. A word like "hmm" has none. */
  open?: string;
  glide?: string;
  coda: string[];
  /** The closing l, m or n of "little" and "button". */
  consonantal?: boolean;
}

/** The syllables of one word, from its Reciter codes. */
export function syllablesOf(codes: readonly string[]): Syllable[] {
  const out: Syllable[] = [];
  let run: string[] = [];
  const startSyllable = (vowel: Pick<Syllable, 'open' | 'glide' | 'consonantal'>): void => {
    const last = out[out.length - 1];
    let cut = 0;
    if (last) {
      // The longest group that can start a syllable goes to the new one
      cut = run.length;
      if (cut > 0 && run[cut - 1] !== 'NX') cut--;
      while (cut > 0 && ONSETS.has(run.slice(cut - 1).map(plain).join('.'))) cut--;
      last.coda = run.slice(0, cut);
    }
    out.push({ onset: run.slice(cut), ...vowel, coda: [] });
    run = [];
  };
  for (const code of codes) {
    if (isVowel(code)) {
      const [open, glide] = MOVING[code] ?? [code];
      startSyllable({ open, glide });
    } else if (/^[A-Z/]/.test(code) && (run.length === 0 || plain(code) !== plain(run[run.length - 1]))) {
      // "little" has two t in the Reciter and one in the mouth
      run.push(code);
    }
  }
  const end = plain(run[run.length - 1] ?? '');
  if (out.length > 0 && run.length > 1 && /^[LMN]\*$/.test(end) && !SONORANT.has(plain(run[run.length - 2]))) {
    run.pop();
    startSyllable({ open: 'AX', consonantal: true });
    run = [end];
  }
  if (out.length > 0) out[out.length - 1].coda = run;
  else if (run.length > 0) out.push({ onset: run, coda: [] });
  return out;
}

/** A syllable of a text: the notes it is held on after its first, and whether its word ends with it. */
export interface TextSyllable extends Syllable { holds: number; lastOfWord: boolean }

/** The words of plain text, each as its syllables. */
const wordsOf = (text: string): Syllable[][] => {
  const words: string[][] = [[]];
  for (const { code } of textToTokensSmart(text) ?? []) {
    if (code === ' ') words.push([]);
    else words[words.length - 1].push(code);
  }
  return words.map(syllablesOf).filter((word) => word.length > 0);
};

/** Every syllable of a text in the order it is sung. */
export function textSyllables(text: string): TextSyllable[] {
  const out: TextSyllable[] = [];
  const add = (word: Syllable[]): void => {
    word.forEach((s, i) => out.push({ ...s, holds: 0, lastOfWord: i === word.length - 1 }));
  };
  if (isPhonemeNotation(text) || !/[-_!]/.test(text)) {
    wordsOf(text).forEach(add);
    return out;
  }
  for (const typed of text.split(/[\s!]+/)) {
    const parts: Array<{ text: string; holds: number }> = [];
    for (const piece of typed.match(/[^-_]+|_+/g) ?? []) {
      if (piece[0] !== '_') parts.push({ text: piece, holds: 0 });
      else if (parts.length > 0) parts[parts.length - 1].holds += piece.length;
      else if (out.length > 0) out[out.length - 1].holds += piece.length;
    }
    // "DAI-SY" is said as "daisy" when that has as many syllables as were typed, else each part as it is spelled
    const whole = wordsOf(parts.map((p) => p.text).join('')).flat();
    const sung = whole.length === parts.length ? whole.map((s) => [s]) : parts.map((p) => wordsOf(p.text).flat());
    const from = out.length;
    add(sung.flat());
    let at = from - 1;
    sung.forEach((syllables, i) => {
      at += syllables.length;
      if (at >= from) out[at].holds += parts[i].holds;
    });
  }
  return out;
}

const token = (code: string): SungToken => ({ code, stress: 0 });

/** What is sung after the held vowel. */
const closing = ({ glide, coda }: Syllable): SungToken[] => [...(glide ? [glide] : []), ...coda].map(token);

/** The closing sounds of a syllable are over this long after the key up, so that they do not run into the next note. */
export const CLOSE_MS = 100;
/** How much shorter closing sounds of this length must be sung. */
export const closeScale = (ms: number): number => Math.min(1, CLOSE_MS / ms);

/** A stop is silent until the mouth opens: at its spoken length the note would start late. */
export const STOP_MS = 15;
export const startsWithStop = (tokens: readonly SungToken[]): boolean => /^(?:[BDGPTK][*X]|CH|J\*)$/.test(tokens[0]?.code ?? '');

/** A key struck this soon after the last key up joins it: the tracker sends both for one moment. */
const SAME_MOMENT_SEC = 0.01;
/** A syllable that goes on ("DO _") waits this long for its next key, as the words do on every speech synth. */
const HOLD_GAP_SEC = 0.08;

export interface Strike {
  /** What to sing. The last sound is the one to hold. */
  tokens: SungToken[];
  /** What follows at the key up, null when the syllable goes on with the next note. */
  close: SungToken[] | null;
  /** The voice still sounds from the last note. */
  joined: boolean;
  /** The syllable that sounds goes on: only the pitch changes. */
  carry: boolean;
}

/** The place in the text: every key down takes the next note's part of it. */
export class SungLine {
  private text = '';
  private syllables: TextSyllable[] = [];
  private index = 0;
  private hold = 0;
  private last: Strike | null = null;
  private releasedAt = Infinity;

  /** The next key down, at its time in seconds. Null when the text has nothing to sing. */
  strike(text: string, time: number): Strike | null {
    if (text !== this.text) {
      this.text = text;
      this.syllables = textSyllables(text);
      this.index = this.hold = 0;
    }
    const syllable = this.syllables[this.index];
    if (!syllable) return null;
    const { last } = this;
    const joined = last !== null && time - this.releasedAt < (last.close ? SAME_MOMENT_SEC : HOLD_GAP_SEC);
    const goesOn = this.hold < syllable.holds;
    const held = syllable.open ? [token(syllable.open)] : [];
    // Without a key up between two notes the closing consonants are sung first, as V2 Speech does
    const lead = joined && last.close ? last.close : [];
    const onset = this.hold > 0 && syllable.open ? [] : syllable.onset.map(token);
    const strike: Strike = {
      tokens: [...lead, ...onset, ...held],
      close: goesOn ? null : closing(syllable),
      joined,
      carry: joined && this.hold > 0,
    };
    if (goesOn) this.hold++;
    else { this.hold = 0; this.index = (this.index + 1) % this.syllables.length; }
    this.last = strike;
    this.releasedAt = Infinity;
    return strike;
  }

  /** The key up of the newest key: what closes the syllable, null when it waits for its next note. */
  release(time: number): SungToken[] | null {
    this.releasedAt = Math.min(this.releasedAt, time);
    return this.last?.close ?? null;
  }

  /** Stop: the next key sings the first syllable. */
  rewind(): void {
    this.index = this.hold = 0;
    this.last = null;
  }
}
