/**
 * aProSysInstrument.ts - one AProSys instrument as the bytes of the file plus one table of what each byte means.
 *
 * The meaning comes from the player (nuade players/aprosys: aprosys_module.c aps_instrument and aps_sample_record,
 * aprosys.c advance_envelope, aprosys_wave.c). The bytes are kept as they are, so an edit changes the edited field only
 * and a byte of unknown meaning survives.
 */
import type { AProSysConfig } from '@/types/instrument';

export const INSTRUMENT_SIZE = 26;
export const SAMPLE_RECORD_SIZE = 6;

/** A value inside a record: its first bit counted from the record's start (most significant bit first) and its width. */
export interface AProSysField {
  label: string;
  bit: number;
  width: number;
  signed?: boolean;
  /** The lowest value to set, when 0 would take no time at all */
  min?: number;
  /** The value's names, for a value that is a choice */
  names?: Record<number, string>;
  /** What the value counts, when that limits it: pairs of the envelope table, or words of the sample data */
  counts?: 'envelopePairs' | 'sampleWords' | 'trackEntries';
}

export function readField(bytes: readonly number[], base: number, f: AProSysField): number {
  let v = 0;
  for (let n = 0; n < f.width; n++) {
    const at = f.bit + n;
    v = v * 2 + (((bytes[base + (at >> 3)] ?? 0) >> (7 - (at & 7))) & 1);
  }
  return f.signed && v >= 2 ** (f.width - 1) ? v - 2 ** f.width : v;
}

/** A copy of the bytes with the field set; every other bit keeps its value. */
export function writeField(bytes: readonly number[], base: number, f: AProSysField, value: number): number[] {
  const out = [...bytes];
  for (let n = 0; n < f.width; n++) {
    const at = f.bit + f.width - 1 - n;
    const i = base + (at >> 3);
    const mask = 1 << (7 - (at & 7));
    out[i] = (value >> n) & 1 ? out[i]! | mask : out[i]! & ~mask;
  }
  return out;
}

const u8 = (label: string, at: number, more: Partial<AProSysField> = {}): AProSysField => ({ label, bit: at * 8, width: 8, ...more });
const i8 = (label: string, at: number): AProSysField => u8(label, at, { signed: true });
const start = (label: string, at: number): AProSysField => ({ label, bit: at * 8, width: 16, counts: 'envelopePairs' });

/** The instrument record: all of its 26 bytes but byte 2, which the player does not read. */
export const INSTRUMENT_FIELDS = {
  sound: [u8('Note Record', 0), u8('Release Record', 1)],
  envelopes: [
    { title: 'Envelope 0', speed: u8('Speed', 3), start: start('First Point', 6), more: [] },
    { title: 'Envelope 0 After Release', speed: u8('Speed', 3), start: start('First Point', 8), more: [] },
    { title: 'Envelope 1', speed: u8('Speed', 0x10), start: start('First Point', 0xa), more: [u8('Slowed by Envelope 2', 0x11)] },
    { title: 'Envelope 2', speed: u8('Speed', 4), start: start('First Point', 0xc), more: [] },
    { title: 'Envelope 3', speed: u8('Speed', 5), start: start('First Point', 0xe), more: [] },
  ],
  pitch: [
    i8('Period Offset', 0x12),
    i8('Amount A', 0x13),
    { label: 'Envelope A', bit: 0x18 * 8, width: 4 },
    { label: 'Scaled by Envelope', bit: 0x18 * 8 + 4, width: 2 },
    i8('Amount B', 0x14),
    { label: 'Envelope B', bit: 0x18 * 8 + 6, width: 2 },
  ],
  volume: [
    i8('Base', 0x15),
    i8('Amount A', 0x16),
    { label: 'Envelope A', bit: 0x19 * 8, width: 6 },
    i8('Amount B', 0x17),
    { label: 'Envelope B', bit: 0x19 * 8 + 6, width: 2 },
  ],
} satisfies Record<string, unknown>;

/** Bytes of the instrument record that the player does not read. */
export const UNREAD_BYTES = [2];

// Tables of the song (aprosys.c load_step, play_row and start_note; aprosys_voice.c arpeggio_period)

export const STEP_SIZE = 26;
export const TRACK_ENTRY_SIZE = 4;

export const STEP_FIELDS = [u8('Row Length', 0, { min: 1 }), u8('Rows', 1, { min: 1 })];
/** One voice's part of a step. Bit 6 of its first byte is not read. */
export const STEP_VOICE_FIELDS: AProSysField[][] = [0, 1, 2, 3].map((voice) => {
  const at = 2 + voice * 6;
  return [
    { label: 'Note (63: silent)', bit: at * 8 + 2, width: 6 },
    u8('Instrument', at + 1),
    { label: 'Volume', bit: (at + 2) * 8 + 2, width: 6 },
    { label: 'Volume Slide', bit: (at + 2) * 8, width: 2 },
    u8('Arpeggio Offset', at + 3),
    { label: 'First Track Entry', bit: (at + 4) * 8, width: 16, counts: 'trackEntries' },
    { label: 'Restart Envelope 3', bit: at * 8, width: 1 },
  ];
});
export const TRACK_FIELDS: AProSysField[] = [
  { label: 'Note (63: none)', bit: 2, width: 6 },
  u8('Instrument', 1),
  { label: 'Volume or Row Length', bit: 18, width: 6 },
  u8('Slide or Arpeggio Offset', 3),
  { label: 'Key', bit: 0, width: 1 },
  { label: 'Arpeggio', bit: 1, width: 1 },
  { label: 'Instrument Moves the Sample Record', bit: 16, width: 1 },
  { label: 'Sets Row Length', bit: 17, width: 1 },
];
export const ARPEGGIO_JUMP: AProSysField = { label: 'Jump', bit: 0, width: 1 };
/** The rest of an arpeggio byte: a jump is signed and 7 bits, a note offset 6 bits (its bit 6 is not read). */
export const arpeggioValueField = (jump: boolean): AProSysField =>
  jump ? { label: 'Entries', bit: 1, width: 7, signed: true } : { label: 'Semitones', bit: 2, width: 6 };

// Sample record

const KIND_CHAIN = 2;
const KIND_SYNTH = 3;
const MODE_COPY = 1;
const MODE_COMBINE = 2;

const KIND: AProSysField = {
  label: 'Sound', bit: 0, width: 4,
  names: {
    0: 'Looped sample', 1: 'Sample played once', 2: 'Chained sample', 3: 'Generated wave',
    4: 'Moving window (two envelopes)', 5: 'Moving window (one envelope)', 0xd: 'Silence',
  },
};
const ENVELOPE_A: AProSysField = { label: 'Envelope A', bit: 4, width: 2 };
const ENVELOPE_B: AProSysField = { label: 'Envelope B', bit: 6, width: 2 };
const FILTER_INVERSE: AProSysField = { label: 'High Pass', bit: 8, width: 1 };
const FILTER_RESET: AProSysField = { label: 'Reset on Note', bit: 9, width: 1 };
const MODE: AProSysField = { label: 'Method', bit: 10, width: 2, names: { 0: 'Shape', 1: 'Copy of one sound', 2: 'Two sounds combined' } };
const OP: AProSysField = { label: 'Operation', bit: 12, width: 4 };
const OP_NAMES: Record<number, Record<number, string>> = {
  0: { 0: 'Pulse', 1: 'Eight segments', 2: 'Ramp' },
  1: { 0: 'Copy', 1: 'Mix half', 2: 'Feedback, lag 1', 3: 'Feedback, lag 2', 4: 'Decimate' },
  2: {
    1: 'Average', 2: 'Multiply', 3: 'Bitwise AND', 4: 'Bitwise OR', 5: 'Bitwise XOR', 6: 'Lookup',
    7: 'Running sum lookup', 9: 'Add to previous wave',
  },
};
const LEAKY_COUNT: AProSysField = { label: 'Leaky Filter Record (+)', bit: 16, width: 4 };
const COMB_COUNT: AProSysField = { label: 'Comb Filter Record (+)', bit: 20, width: 4 };
const WAVE_WORDS: AProSysField = { label: 'Wave Length (words)', bit: 24, width: 8 };
const OFFSET_A: AProSysField = { label: 'Offset A', bit: 16, width: 8 };
const OFFSET_B: AProSysField = { label: 'Offset B', bit: 24, width: 8 };
const ADDRESS: AProSysField = { label: 'Sample Start (words)', bit: 8, width: 24, counts: 'sampleWords' };
const LENGTH: AProSysField = { label: 'Length (words)', bit: 32, width: 16, counts: 'sampleWords' };
const AMOUNT_A: AProSysField = { label: 'Amount A', bit: 32, width: 8 };
/** Kinds 4 and 5 take it as the window's length in words too. */
const AMOUNT_B: AProSysField = { label: 'Amount B or Window Length (words)', bit: 40, width: 8 };
const LEAKY_AMOUNT_A: AProSysField = { label: 'Leaky Filter Amount A', bit: 32, width: 8, signed: true };
const LEAKY_AMOUNT_B: AProSysField = { label: 'Leaky Filter Amount B', bit: 40, width: 8, signed: true };
const COMB_GAIN: AProSysField = { label: 'Comb Filter Gain', bit: 32, width: 4 };
const UNKNOWN_OP_NAMES: Record<number, string> = {};

export type AProSysRecordRole = 'sound' | 'comb' | 'leaky';

const operation = (mode: number): AProSysField => ({ ...OP, names: OP_NAMES[mode] ?? UNKNOWN_OP_NAMES });

/** Every field any use of a sample record reads. The same list for each record, so no edit adds or removes one. */
export function sampleRecordControls(samples: readonly number[], record: number): AProSysField[] {
  return [
    KIND, ADDRESS, LENGTH,
    MODE, operation(readField(samples, record * SAMPLE_RECORD_SIZE, MODE)), WAVE_WORDS, COMB_COUNT, LEAKY_COUNT,
    ENVELOPE_A, AMOUNT_A, OFFSET_A, ENVELOPE_B, AMOUNT_B, OFFSET_B,
    FILTER_INVERSE, FILTER_RESET, LEAKY_AMOUNT_A, LEAKY_AMOUNT_B, COMB_GAIN,
  ];
}

/** The fields the player reads of a sample record, for what the record is used as. */
export function sampleRecordFields(samples: readonly number[], record: number, role: AProSysRecordRole): AProSysField[] {
  const base = record * SAMPLE_RECORD_SIZE;
  if (role === 'comb') return [ENVELOPE_A, COMB_GAIN, OFFSET_A, ENVELOPE_B, AMOUNT_B, OFFSET_B];
  if (role === 'leaky') return [FILTER_INVERSE, FILTER_RESET, ENVELOPE_A, LEAKY_AMOUNT_A, OFFSET_A, ENVELOPE_B, LEAKY_AMOUNT_B, OFFSET_B];
  switch (readField(samples, base, KIND)) {
    case 0: case 1: case KIND_CHAIN: return [KIND, ADDRESS, LENGTH];
    case 4: return [KIND, ADDRESS, ENVELOPE_A, AMOUNT_A, ENVELOPE_B, AMOUNT_B];
    case 5: return [KIND, ADDRESS, ENVELOPE_A, AMOUNT_A, AMOUNT_B];
    case KIND_SYNTH: {
      const mode = readField(samples, base, MODE);
      const shape = mode === 0 ? [ENVELOPE_A, AMOUNT_A, ENVELOPE_B, AMOUNT_B] : [];
      return [KIND, MODE, operation(mode), WAVE_WORDS, ...shape, COMB_COUNT, LEAKY_COUNT];
    }
    default: return [KIND];
  }
}

/** The sample records an instrument reaches, in the order the player reads them, each once per use. */
export function reachableSampleRecords(config: AProSysConfig): { record: number; role: AProSysRecordRole }[] {
  const { samples } = config;
  const out: { record: number; role: AProSysRecordRole }[] = [];
  const visit = (record: number, role: AProSysRecordRole): void => {
    const base = record * SAMPLE_RECORD_SIZE;
    if (base + SAMPLE_RECORD_SIZE > samples.length || out.some((r) => r.record === record && r.role === role)) return;
    out.push({ record, role });
    if (role !== 'sound') return;
    const kind = readField(samples, base, KIND);
    if (kind === KIND_CHAIN) visit(record + 1, 'sound');
    if (kind !== KIND_SYNTH) return;
    const mode = readField(samples, base, MODE);
    if (mode === MODE_COPY || mode === MODE_COMBINE) visit(record + 1, 'sound');
    if (mode === MODE_COMBINE) visit(record + 2, 'sound');
    const comb = readField(samples, base, COMB_COUNT);
    const leaky = readField(samples, base, LEAKY_COUNT);
    if (comb) visit(record + comb, 'comb');
    if (leaky) visit(record + leaky, 'leaky');
  };
  visit(config.record[0]!, 'sound');
  visit(config.record[1]!, 'sound');
  return out;
}

// Envelope table: pairs of a duration and a signed target; a pair with duration 0 jumps by its target.

export const envelopeTicksField = (pair: number): AProSysField => ({ label: 'Ticks', bit: pair * 16, width: 8 });
export const envelopeLevelField = (pair: number): AProSysField => ({ label: 'Level', bit: pair * 16 + 8, width: 8, signed: true });

/** The pairs an envelope reads from its first one, up to and with the jump that ends it. */
export function envelopePairs(envelopes: readonly number[], first: number): number[] {
  const out: number[] = [];
  for (let pair = first; pair * 2 + 1 < envelopes.length; pair++) {
    out.push(pair);
    if (envelopes[pair * 2] === 0) break;
  }
  return out;
}
