/**
 * Behringer TD-3 pattern codec: the SynthTribe .seq file and the pattern SysEx share one 110-byte record.
 *
 * Sources, cited per field below:
 *  [303p]   https://303patterns.com/td3-midi.html (SysEx 0x78 payload, byte by byte)
 *  [s2m]    synthtribe2midi docs/TD3_SEQ_FORMAT.md (.seq header and record)
 *  [AI]     Acid-Injector script.js (how the TD-3 sequencer walks the pitch list)
 *  [sheet]  the published step sheet of "Armando - Downfall" against public/data/songs/behringer-td-3/Armando - Downfall.seq
 *  [corpus] all 50 .seq files in public/data/songs/behringer-td-3 (TD3PatternLoader.test.ts locks each claim)
 *
 * .seq file [s2m][corpus]: 32-byte header (magic 23 98 54 76, then "TD-3" and "1.3.7" as length-prefixed
 * UTF-16BE; identical in all 50 files), then per pattern a 4-byte word 00 70 00 00 and the record.
 * SysEx [303p]: F0 00 20 32 00 01 0A 78, group, pattern, 00 00, the record, F7.
 *
 * Record (every value is one byte split into two nibble bytes, high nibble first) [303p]:
 *   +0   16 pitches     +32  16 accents (00/01)     +64  16 slides (00/01)
 *   +96  triplet (00/01)     +98  step count 1-16     +100 reserved, always 00 00
 *   +102 tie mask     +106 rest mask
 * Masks [303p]: four nibble bytes holding steps 8-5, 4-1, 16-13, 12-9; bit set in the rest mask = rest; the tie
 * mask is inverted, bit set = the step starts a note, clear = it sustains the note before it. Mask bits past the
 * step count are clear [corpus].
 * Pitch, accent and slide are lists per played note, not per step: "the sequencer ... looks for the next note
 * every time there's a non-rest step (and stops looking for notes if there's a tie)" [AI]. A rest and a sustain
 * take no slot [sheet: the rest on step 10, then D# from slot 10][corpus: 12 files only fit this reading].
 * Unused slots hold pitch 0x18 with no accent or slide [303p][corpus].
 * Pitch [303p]: semitones, 12-23 = transposed down, 24-35 = normal, 36-47 = transposed up, 48 = C hi; the C hi
 * key also sets bit 7 (0xB0), which the sequencer masks off [303p][sheet: steps 2 and 6].
 * Slide on a note glides into the next note [sheet]. The .sqs format has no published layout and no sample
 * file here, so it is refused instead of guessed.
 */

import type { TD3Note, TD3PatternData, TD3Step } from '@/midi/types';

export interface TD3Pattern {
  index: number;
  name: string;
  steps: TD3Step[];
  length: number;    // Active steps (1-16)
  tempo: number;     // BPM
  triplet: boolean;
}

export interface TD3File {
  name: string;
  version: string;
  patterns: TD3Pattern[];
}

/**
 * Check if a file is a TD-3 .sqs or .seq pattern file
 */
export function isTD3File(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.endsWith('.sqs') || lower.endsWith('.seq');
}

/**
 * Tracker octave of the TD-3 DOWN octave (TD3Note.octave 0): down C = C-1, normal C = C-2, up C = C-3, up C hi = C-4.
 * "Pitch is one octave lower than MIDI standard" [303p]: the sounding MIDI note is the pitch value + 12, so normal
 * C (24) is MIDI 36 = 65.4 Hz. DB303 plays a tracker note at noteToMidi(note) = (octave + 1) * 12 + semitone, so
 * tracker C-2 is MIDI 36 (TD3PatternLoader.test.ts asserts grid MIDI = pitch + 12 for every note of the corpus).
 */
export const TD3_FILE_BASE_OCTAVE = 1;

/** Pitch byte: bits 0-6 = semitones above C0 (12 = down C .. 48 = up C hi), bit 7 = entered with the C hi key. */
export function decodeTD3Pitch(byte: number): TD3Note {
  const pitch = byte & 0x7F;
  const upperC = (byte & 0x80) !== 0 && pitch % 12 === 0;
  return { value: pitch % 12, octave: Math.max(0, Math.floor(pitch / 12) - 1 - (upperC ? 1 : 0)), upperC };
}

/** Inverse of decodeTD3Pitch. */
export function encodeTD3Pitch(note: TD3Note): number {
  return (12 + note.value + note.octave * 12 + (note.upperC ? 12 : 0)) | (note.upperC ? 0x80 : 0);
}

const REST: TD3Step = { note: null, accent: false, slide: false, tie: false };
const byteAt = (b: Uint8Array, o: number) => ((b[o] & 0x0F) << 4) | (b[o + 1] & 0x0F);
const maskAt = (b: Uint8Array, o: number) => byteAt(b, o) | (byteAt(b, o + 2) << 8);
const putByte = (b: Uint8Array, o: number, v: number) => { b[o] = (v >> 4) & 0x0F; b[o + 1] = v & 0x0F; };

export const TD3_RECORD_SIZE = 110;

/** Read the 110-byte pattern record at `o` (layout and sources: file header). A sustained step is its note with tie set. */
export function decodeTD3Record(b: Uint8Array, o: number): Pick<TD3PatternData, 'steps' | 'triplet' | 'activeSteps'> {
  const count = byteAt(b, o + 98);
  const activeSteps = count >= 1 && count <= 16 ? count : 16;
  const starts = maskAt(b, o + 102);
  const rests = maskAt(b, o + 106);
  const steps: TD3Step[] = [];
  let slot = 0;
  let last: TD3Step = REST;
  for (let i = 0; i < 16; i++) {
    if (i >= activeSteps || (rests >> i) & 1) last = { ...REST };
    else if ((starts >> i) & 1) {
      last = { note: decodeTD3Pitch(byteAt(b, o + slot * 2)), accent: byteAt(b, o + 32 + slot * 2) !== 0, slide: byteAt(b, o + 64 + slot * 2) !== 0, tie: false };
      slot++;
    } else last = { ...last, tie: true };
    steps.push(last);
  }
  return { steps, triplet: byteAt(b, o + 96) !== 0, activeSteps };
}

/** Write the 110-byte pattern record at `o`: the inverse of decodeTD3Record. */
export function encodeTD3Record(data: Pick<TD3PatternData, 'steps' | 'triplet' | 'activeSteps'>, b: Uint8Array, o: number): void {
  const activeSteps = Math.max(1, Math.min(16, data.activeSteps));
  b.fill(0, o, o + TD3_RECORD_SIZE);
  let slot = 0, starts = 0, rests = 0;
  for (let i = 0; i < activeSteps; i++) {
    const step = data.steps[i] ?? REST;
    if (i > 0 && step.tie) continue;
    starts |= 1 << i;
    if (!step.note) { rests |= 1 << i; continue; }
    putByte(b, o + slot * 2, encodeTD3Pitch(step.note));
    putByte(b, o + 32 + slot * 2, step.accent ? 1 : 0);
    putByte(b, o + 64 + slot * 2, step.slide ? 1 : 0);
    slot++;
  }
  for (; slot < 16; slot++) putByte(b, o + slot * 2, 0x18);
  putByte(b, o + 96, data.triplet ? 1 : 0);
  putByte(b, o + 98, activeSteps);
  putByte(b, o + 102, starts & 0xFF); putByte(b, o + 104, starts >> 8);
  putByte(b, o + 106, rests & 0xFF); putByte(b, o + 108, rests >> 8);
}

/** Parse a TD-3 .seq file: the 32-byte header, then one 4-byte word + 110-byte record per pattern. */
export async function parseTD3File(buffer: ArrayBuffer): Promise<TD3File> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const magic = buffer.byteLength >= 32 ? view.getUint32(0, false) : 0;
  if (magic === 0x87439102) throw new Error('TD-3 .sqs files are not supported: the format has no published layout. Export the pattern from SynthTribe as .seq.');
  if (magic !== 0x23985476) throw new Error(`Invalid TD-3 file: bad magic bytes (0x${magic.toString(16).toUpperCase()})`);

  const text = (from: number, to: number) => {
    let out = '';
    for (let i = from; i < to; i += 2) { const c = view.getUint16(i, false); if (c === 0) break; out += String.fromCharCode(c); }
    return out;
  };
  const patterns: TD3Pattern[] = [];
  for (let offset = 32; offset + 114 <= buffer.byteLength; offset += 114) {
    const { steps, triplet, activeSteps } = decodeTD3Record(bytes, offset + 4);
    // A .seq holds no tempo [s2m]; 120 is the app default.
    patterns.push({ index: patterns.length, name: `Pattern ${patterns.length + 1}`, steps, length: activeSteps, tempo: 120, triplet });
  }
  return { name: text(8, 20), version: text(20, 32), patterns };
}
