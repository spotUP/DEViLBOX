/**
 * Sung syllables in DECtalk's own notation: `[:phoneme on][d<15,13>eh<1500,13>]` says each sound for so many
 * milliseconds on a note of its scale, 1 (C-2) to 37 (C-5). Every name below, the note scale and the timing were
 * measured on public/dectalk/dectalk_mini.wasm, the build we ship: `y`, `h` and the like are not known to it.
 */
import { CLOSE_MS, STOP_MS, closeScale, startsWithStop, type SungToken } from '@engine/speech/sungSyllables';

const LOWEST_MIDI = 36, NOTES = 37;
const hzOf = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
/** The rate the voice renders at. */
export const DECTALK_RATE = 11025;
/** The held vowel is rendered this long, and loops inside it. */
export const HELD_MS = 1000;
/** The engine is silent this long before the first sound. */
export const LEAD_SEC = 0.02;
/** The vowel in front of the closing sounds, and how early the change into them starts. */
const CLOSE_VOWEL_MS = 160, CHANGE_MS = 20;
/**
 * DECtalk's `ow` starts near its `uh` and reaches the o after 0.3 s: a sixteenth of "your" was sung as "yuh". A short
 * `ow` in front takes the mouth to the o at once (second formant after a y, 0.1 s in: 980 Hz, without it 1400 Hz).
 */
const OPEN_O_MS = 40;
export const CLOSE_FROM_SEC = LEAD_SEC + (CLOSE_VOWEL_MS - CHANGE_MS) / 1000;

/** Reciter sound to DECtalk sound. */
const SOUNDS: Record<string, string> = {
  IY: 'iy', IH: 'ih', EH: 'eh', AE: 'ae', AA: 'aa', AH: 'ah', AO: 'ao', UH: 'uh', AX: 'ax', IX: 'ix', ER: 'rr', UX: 'uw',
  OH: 'ow', EY: 'ey', AY: 'ay', OY: 'oy', AW: 'aw', OW: 'ow', UW: 'uw',
  // The four of the vowel grid that are no Reciter vowels
  RR: 'rr', LL: 'll', WW: 'w', YY: 'yx',
  'R*': 'r', RX: 'rx', 'L*': 'll', LX: 'lx', 'W*': 'w', WX: 'w', WH: 'w', 'Y*': 'yx', YX: 'yx', 'M*': 'm', 'N*': 'n', NX: 'nx',
  'S*': 's', SH: 'sh', 'F*': 'f', TH: 'th', '/H': 'hx', '/X': 'hx', 'Z*': 'z', ZH: 'zh', 'V*': 'v', DH: 'dh', CH: 'ch', 'J*': 'jh',
  'B*': 'b', 'D*': 'd', DX: 'dx', 'G*': 'g', GX: 'g', 'P*': 'p', 'T*': 't', 'K*': 'k', KX: 'k',
};
const VOWEL_MS = 80, STOP_IN_WORD_MS = 50, HISS_MS = 70, VOICED_MS = 60;
const isVowel = (code: string): boolean => /^[AEIOU]/.test(code);
/** A sound that can be held: a vowel, or l, m, n, ng and r. */
const canHold = (code: string): boolean => isVowel(code) || /^(?:[LMNR]\*|[LNR]X|RR|LL|WW|YY)$/.test(code);
const msOf = (code: string): number => {
  if (isVowel(code)) return VOWEL_MS;
  if (startsWithStop([{ code, stress: 0 }])) return /^(?:CH|J\*)$/.test(code) ? HISS_MS : STOP_IN_WORD_MS;
  return /^(?:S\*|SH|F\*|TH|CH)$/.test(code) ? HISS_MS : VOICED_MS;
};

interface Sound { name: string; ms: number }
/** `r` is only there in front of a vowel: at the end of "your" it is silent (30 dB down), DECtalk's `rx` is heard. */
const nameOf = (code: string, next: SungToken | undefined): string | undefined =>
  (code === 'R*' && !(next && isVowel(next.code)) ? SOUNDS.RX : SOUNDS[code]);
/** `vowelScale`: how much longer the vowels are than the end of a sung one. */
const soundsOf = (tokens: readonly SungToken[], scale: number, vowelScale = 1): Sound[] =>
  tokens.flatMap(({ code }, i) => {
    const name = nameOf(code, tokens[i + 1]);
    return name ? [{ name, ms: msOf(code) * scale * (isVowel(code) ? vowelScale : 1) }] : [];
  });
const lengthOf = (sounds: readonly Sound[]): number => sounds.reduce((sum, { ms }) => sum + ms, 0);
const write = (sounds: readonly Sound[], note: number): string =>
  `[:phoneme on][${sounds.map(({ name, ms }) => `${name}<${Math.max(1, Math.round(ms))},${note}>`).join('')}]`;
/** The Rate knob is the speed of the consonants: a note has its own length. */
const paceOf = (rate: number): number => Math.min(2, Math.max(0.5, 200 / rate));

/** The note DECtalk sings for a key, and the playback rate that puts it on the key's pitch. */
export function sungNote(midi: number, size: number): { note: number; rate: number } {
  // `size` is how much faster than rendered the voice should run (the Pitch knob): the note goes the other way
  const note = Math.min(NOTES, Math.max(1, Math.round(midi - 12 * Math.log2(size)) - LOWEST_MIDI + 1));
  // The engine counts a period in whole samples and rounds down: half a sample too short on average
  const period = DECTALK_RATE / hzOf(note + LOWEST_MIDI - 1);
  return { note, rate: hzOf(midi) * (period - 0.5) / DECTALK_RATE };
}

export interface SungText {
  text: string;
  /** Seconds in the render from which the last sound is held; null when it cannot be held. */
  heldFrom: number | null;
}

/** A syllable up to its held sound. Without one, `close` follows at once. */
export function syllableText(tokens: readonly SungToken[], close: readonly SungToken[], note: number, rate: number): SungText {
  const last = tokens[tokens.length - 1];
  const holds = last !== undefined && canHold(last.code);
  const sounds = soundsOf(holds ? tokens : [...tokens, ...close], paceOf(rate));
  if (startsWithStop(tokens) && !/^(?:CH|J\*)$/.test(tokens[0].code) && sounds.length > 1) sounds[0].ms = STOP_MS;
  if (!holds) return { text: write(sounds, note), heldFrom: null };
  const held = sounds[sounds.length - 1];
  const heldFrom = LEAD_SEC + (lengthOf(sounds) - held.ms) / 1000;
  held.ms = HELD_MS;
  if (held.name === 'ow') {
    held.ms -= OPEN_O_MS;
    sounds.push({ ...held });
    held.ms = OPEN_O_MS;
  }
  return { text: write(sounds, note), heldFrom };
}

/** The held sound and what closes the syllable, which starts at CLOSE_FROM_SEC. Null when nothing follows. */
export function closeText(held: SungToken, close: readonly SungToken[], note: number, rate: number): string | null {
  let sounds = soundsOf(close, paceOf(rate));
  if (sounds.length === 0) return null;
  const scale = closeScale(lengthOf(sounds) * CLOSE_MS / (CLOSE_MS - CHANGE_MS));
  sounds = sounds.map(({ name, ms }) => ({ name, ms: ms * scale }));
  return write([{ name: SOUNDS[held.code], ms: CLOSE_VOWEL_MS }, ...sounds], note);
}

/** All the words on one note, for Sing without One Syllable a Note. */
export function wordsText(tokens: readonly SungToken[], note: number, rate: number): string {
  // A spoken vowel is twice as long as the end of a sung one
  return write(soundsOf(tokens, paceOf(rate), 2), note);
}
