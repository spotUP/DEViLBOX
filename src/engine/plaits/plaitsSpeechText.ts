/**
 * Typed text for the Plaits Speech model's word bank.
 *
 * Text -> phonemes (Reciter) -> TMS5220 LPC frames (tms5220PhonemeMap) -> 15-byte
 * records for plaits_set_speech_frames (plaits-wasm/src/plaits_synth.cc), which packs
 * them into the bitstream the module's word banks use. Each phrase (split at , . ; : ! ?)
 * becomes one word of the bank, so Morph picks the phrase as it picks a factory word.
 */
import { isQuestion, textToTokensSmart } from '@engine/speech/Reciter';
import { phonemesToTMS5220Frames } from '@engine/speech/tms5220PhonemeMap';

export const PLAITS_SPEECH_RECORD_SIZE = 15;

/** Phrases of the text, each keeping its closing punctuation (a trailing ? makes it a question). */
export const plaitsSpeechPhrases = (text: string): string[] =>
  (text.match(/[^,.;:!?]+[,.;:!?]*/g) ?? []).filter((p) => /[A-Za-z\]]/.test(p));

/** Records: flags (bit 0 phrase start, bit 1 unvoiced), energy, pitch, K1..K10, duration ms (16-bit LE). */
export function plaitsSpeechRecords(text: string): Uint8Array {
  const records: number[] = [];
  for (const phrase of plaitsSpeechPhrases(text)) {
    const tokens = textToTokensSmart(phrase.replace(/[,.;:!?]+$/, ''));
    if (!tokens) continue;
    const frames = phonemesToTMS5220Frames(tokens, isQuestion(phrase));
    frames.forEach((f, i) => {
      const ms = Math.max(0, Math.min(65535, Math.round(f.durationMs)));
      records.push((i === 0 ? 1 : 0) | (f.unvoiced ? 2 : 0), f.energy, f.pitch, ...f.k.slice(0, 10), ms & 255, ms >> 8);
    });
  }
  return Uint8Array.from(records);
}
