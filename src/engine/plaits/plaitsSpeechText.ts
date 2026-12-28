/**
 * Typed text for the Plaits Speech model's word bank.
 *
 * Text -> phonemes (Reciter) -> LPC frames from the Speak & Spell recordings (the same phoneme
 * library and builder as TMS5220Synth) -> 15-byte records for plaits_set_speech_frames
 * (plaits-wasm/src/plaits_synth.cc), which translates the toy's coefficient and pitch indices
 * to the module's own tables and packs them into the bitstream its word banks use. The whole text is one word of the bank
 * (owner 2026-12-17: a comma must not cut the note off); each phrase (split at , . ; : ! ?)
 * keeps its own intonation and is followed by a silent pause frame.
 */
import { isQuestion, textToTokensSmart } from '@engine/speech/Reciter';
import { buildFramesFromROMLibrary } from '@engine/speech/ROMPhonemeExtractor';
import { applyPitchContour, VOICE_BASELINE_PITCH } from '@engine/speech/sentenceProsody';
import { samToTMS5220, type TMS5220Frame } from '@engine/speech/tms5220PhonemeMap';
import { AUTHENTIC_PHONEMES } from '@generated/tms5220Phonemes';

export const PLAITS_SPEECH_RECORD_SIZE = 15;

/** Phrases of the text, each keeping its closing punctuation (a trailing ? makes it a question). */
export const plaitsSpeechPhrases = (text: string): string[] =>
  (text.match(/[^,.;:!?]+[,.;:!?]*/g) ?? []).filter((p) => /[A-Za-z\]]/.test(p));

/** Closed mouth before a T, P or K. The factory words hold it 1 to 4 frames of 25 ms (EIGHT: 3), the library only 1. */
const CLOSURE_MS = 50;

const PAUSE_MS = { comma: 150, sentence: 350 };

/**
 * The recorded phonemes, with two gaps closed. AH and IH were mined as one frame each, which the
 * builder skips for the static table, and those two static vowels are 10 to 15 dB below the
 * recorded ones: AH holds its recorded frame, IH takes the part of the recorded EY nearest to a
 * spoken IH (first two resonances 420 and 2157 Hz; Peterson and Barney 390 and 1990) at the energy
 * of the other vowels.
 * The open sounds go one energy step (3 dB) down: they are the loudest through this engine, clip
 * its output and cover the IH beside them.
 * A space gets length 0: it still tells the builder where words end, but words run on.
 */
const hold = (frame: TMS5220Frame): TMS5220Frame[] => Array.from({ length: 6 }, () => frame);
const IH = hold({ ...AUTHENTIC_PHONEMES.EY[8], energy: 14 });
const softer = (frames: TMS5220Frame[]): TMS5220Frame[] =>
  frames.map((f) => ({ ...f, energy: f.energy > 1 ? f.energy - 1 : f.energy }));
const LIBRARY = new Map(Object.entries({
  ...AUTHENTIC_PHONEMES,
  ...Object.fromEntries((['W*', 'AA', 'AX', 'ER', 'OW'] as const).map((code) => [code, softer(AUTHENTIC_PHONEMES[code])])),
  AH: softer(hold(AUTHENTIC_PHONEMES.AH[0])),
  IH,
  IX: IH,
  ' ': AUTHENTIC_PHONEMES[' '].map((f) => ({ ...f, durationMs: 0 })),
}));

const silentRecord = (ms: number): number[] => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ms & 255, ms >> 8];

/** Records: flags (bit 0 word start, bit 1 unvoiced), energy, pitch, K1..K10, duration ms (16-bit LE). */
export function plaitsSpeechRecords(text: string): Uint8Array {
  const records: number[] = [];
  let pauseMs = 0;
  for (const phrase of plaitsSpeechPhrases(text)) {
    if (records.length && pauseMs) {
      // silent frame (energy 0) after the previous phrase; the packer writes it as a zero-energy frame
      records.push(...silentRecord(pauseMs));
    }
    pauseMs = /[.!?]/.test(phrase) ? PAUSE_MS.sentence : PAUSE_MS.comma;
    const tokens = textToTokensSmart(phrase.replace(/[,.;:!?]+$/, ''));
    if (!tokens?.length) continue;
    const spoken = buildFramesFromROMLibrary(tokens, LIBRARY, samToTMS5220).filter((f) => f.durationMs > 0);
    const frames = applyPitchContour(spoken, {
      baseOffset: 0, declination: 2, finalAdjust: isQuestion(phrase) ? 4 : -2, baseline: VOICE_BASELINE_PITCH,
    });
    frames.forEach((f) => {
      const ms = Math.max(0, Math.min(65535, Math.round(f.energy ? f.durationMs : CLOSURE_MS)));
      records.push((records.length === 0 ? 1 : 0) | (f.unvoiced ? 2 : 0), f.energy, f.pitch, ...f.k.slice(0, 10), ms & 255, ms >> 8);
    });
  }
  // The engine holds a word's last frame until the note ends; the factory words end in a silent one
  if (records.length) records.push(...silentRecord(25));
  return Uint8Array.from(records);
}
