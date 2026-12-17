/**
 * Typed text for the Plaits Speech model's word bank.
 *
 * Text -> phonemes (Reciter) -> TMS5220 LPC frames (tms5220PhonemeMap) -> 15-byte
 * records for plaits_set_speech_frames (plaits-wasm/src/plaits_synth.cc), which packs
 * them into the bitstream the module's word banks use. The whole text is one word of the bank
 * (owner 2026-12-17: a comma must not cut the note off); each phrase (split at , . ; : ! ?)
 * keeps its own intonation and is followed by a silent pause frame.
 */
import { isQuestion, textToTokensSmart } from '@engine/speech/Reciter';
import { phonemesToTMS5220Frames } from '@engine/speech/tms5220PhonemeMap';

export const PLAITS_SPEECH_RECORD_SIZE = 15;

/** Phrases of the text, each keeping its closing punctuation (a trailing ? makes it a question). */
export const plaitsSpeechPhrases = (text: string): string[] =>
  (text.match(/[^,.;:!?]+[,.;:!?]*/g) ?? []).filter((p) => /[A-Za-z\]]/.test(p));

const PAUSE_MS = { comma: 150, sentence: 350 };

/** Records: flags (bit 0 word start, bit 1 unvoiced), energy, pitch, K1..K10, duration ms (16-bit LE). */
export function plaitsSpeechRecords(text: string): Uint8Array {
  const records: number[] = [];
  let pauseMs = 0;
  for (const phrase of plaitsSpeechPhrases(text)) {
    if (records.length && pauseMs) {
      // silent frame (energy 0) after the previous phrase; the packer writes it as a zero-energy frame
      records.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, pauseMs & 255, pauseMs >> 8);
    }
    pauseMs = /[.!?]/.test(phrase) ? PAUSE_MS.sentence : PAUSE_MS.comma;
    const tokens = textToTokensSmart(phrase.replace(/[,.;:!?]+$/, ''));
    if (!tokens) continue;
    const frames = phonemesToTMS5220Frames(tokens, isQuestion(phrase));
    frames.forEach((f) => {
      const ms = Math.max(0, Math.min(65535, Math.round(f.durationMs)));
      records.push((records.length === 0 ? 1 : 0) | (f.unvoiced ? 2 : 0), f.energy, f.pitch, ...f.k.slice(0, 10), ms & 255, ms >> 8);
    });
  }
  return Uint8Array.from(records);
}
