/**
 * AProSysParser.ts - AProSys (Petter A. Urkedal, 1989-90). Layout from nuade players/aprosys (aprosys_module.c, aprosys.c).
 *
 * File: "ADRVPACK" then 9 sections, each a u32 BE length and its data (not packed despite the name):
 * order, steps, tracks, arpeggios, instruments, envelopes, sample records, sample data, one unused.
 *   order: 2-byte commands, b0&0xe0 = command, b0&0x1f = count, b1 = param. 0x20 = play `count` steps from step `param`,
 *          0x60 = jump order_pos += (signed) param, 0x80 = octave (period base), 0xa0 = speed, 0x00 = end.
 *   steps: 26 bytes: duration, rows, then 4 voice cells of 6 bytes [note, instrument, volume, arpeggio, track u16 BE].
 *          Voice note 0x3f = voice silent for the step. Voice v reads tracks + (track + row) * 4 on each row.
 *   tracks: 4-byte entries, the grid cells (AProSysEncoder.ts).
 * Grid: one pattern per step (step.rows rows, 4 channels); song positions walk the order list. Each cell is the track
 * entry its voice reads at that row, so a track shared by several steps or voices is one stored cell (propagateSharedCells).
 * Grid note = stored note + the step cell's note + the octave in force when the step plays (noteOffset).
 * Playback stays UADE; edits reach the module in place through getCellFileOffset (fixed 4-byte cells, byte-exact).
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { decodeAProSysCell, encodeAProSysCell } from '@/engine/uade/encoders/AProSysEncoder';
import type { InstrumentParameterGroup } from './instrumentParameters';

const MAGIC = 'ADRVPACK';
const STEP_SIZE = 26;
const INSTRUMENT_SIZE = 26;
const NUM_CH = 4;
const NO_NOTE = 0x3f;
const SAMPLE_RECORD_SIZE = 6;
// Sample record kinds (aprosys_internal.h ApsSampleKind); the others generate a wave or move a window over a sample.
const KIND_LOOP = 0;
const KIND_ONCE = 1;
const KIND_CHAIN = 2;
const KIND_SILENCE = 0xd;

export function isAProSysFormat(_buffer: ArrayBuffer | Uint8Array, filename?: string): boolean {
  if (filename) {
    const base = (filename.split('/').pop() ?? '').toLowerCase();
    if (base.startsWith('aps.') || base.endsWith('.aps')) return true;
  }
  return false;
}

/** True when the bytes themselves are an AProSys module. */
export function isAProSysModule(buf: Uint8Array): boolean { return readSections(buf) !== null; }

interface Section { at: number; len: number }

function readSections(buf: Uint8Array): Section[] | null {
  if (buf.length < 8 || String.fromCharCode(...buf.subarray(0, 8)) !== MAGIC) return null;
  const out: Section[] = [];
  let p = 8;
  for (let i = 0; i < 9; i++) {
    if (p + 4 > buf.length) return null;
    const len = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0;
    if (p + 4 + len > buf.length) return null;
    out.push({ at: p + 4, len });
    p += 4 + len;
  }
  return out;
}

/**
 * The sample an instrument starts, as the player chains its records (aprosys.c aps_sample_pcm): parts that follow each
 * other in the sample data, the last one looped or not. Null for an instrument that has no plain sample.
 */
function readSample(buf: Uint8Array, first: number, records: Section, data: Section): { pcm: Uint8Array; loopStart: number; loopEnd: number } | null {
  const u16 = (at: number) => (buf[at] << 8) | buf[at + 1];
  const count = Math.floor(records.len / SAMPLE_RECORD_SIZE);
  let start = -1;
  let end = -1;
  let loopStart = 0;
  let loopEnd = 0;
  for (let r = first; r < count; r++) {
    const rec = records.at + r * SAMPLE_RECORD_SIZE;
    const kind = buf[rec] >> 4;
    if (start >= 0 && kind === KIND_SILENCE) break;
    if (kind !== KIND_LOOP && kind !== KIND_ONCE && kind !== KIND_CHAIN) return null;
    const at = data.at + ((buf[rec + 1] << 16) | u16(rec + 2)) * 2;
    const words = u16(rec + 4);
    if (words === 0 || at + words * 2 > buf.length || (start >= 0 && at !== end)) return null;
    if (start < 0) start = at;
    end = at + words * 2;
    if (kind === KIND_LOOP && words > 1) {
      loopStart = at - start;
      loopEnd = end - start;
    }
    if (kind !== KIND_CHAIN) break;
  }
  return start < 0 ? null : { pcm: buf.subarray(start, end), loopStart, loopEnd };
}

const SAMPLE_KIND_NAMES: Record<number, string> = {
  0: 'Looped sample', 1: 'Sample played once', 2: 'Chained sample', 3: 'Generated wave', 4: 'Moving window over a sample (two factors)',
  5: 'Moving window over a sample (one factor)', 0xd: 'Silence',
};

/**
 * The parameters of one instrument (0-based), read as the player reads them (aprosys_module.c aps_instrument and
 * aps_sample_record). Null when the file is no AProSys module or has no such instrument.
 */
export function readAProSysInstrument(buf: Uint8Array, index: number): InstrumentParameterGroup[] | null {
  const sections = readSections(buf);
  if (!sections) return null;
  const [, , , , instr, , records] = sections;
  if (index < 0 || index >= Math.floor(instr.len / INSTRUMENT_SIZE)) return null;
  const at = instr.at + index * INSTRUMENT_SIZE;
  const u8 = (o: number) => buf[at + o];
  const i8 = (o: number) => (u8(o) << 24) >> 24;
  const u16 = (o: number) => (u8(o) << 8) | u8(o + 1);
  const kind = (record: number) => {
    const offset = record * SAMPLE_RECORD_SIZE;
    if (offset + SAMPLE_RECORD_SIZE > records.len) return 'Outside the file\'s records';
    const k = buf[records.at + offset] >> 4;
    return SAMPLE_KIND_NAMES[k] ?? `Unknown kind ${k}`;
  };
  return [
    { label: 'Sound', rows: [
      ['Note record', u8(0)], ['Note sound', kind(u8(0))],
      ['Release record', u8(1)], ['Release sound', kind(u8(1))],
    ] },
    { label: 'Envelopes', rows: [
      ['Envelope 0 speed', u8(3)], ['Envelope 0 start', u16(6)], ['Envelope 0 release start', u16(8)],
      ['Envelope 1 speed', u8(0x10)], ['Envelope 1 start', u16(0xa)], ['Envelope 1 length scaling by envelope 2', u8(0x11)],
      ['Envelope 2 speed', u8(4)], ['Envelope 2 start', u16(0xc)],
      ['Envelope 3 speed', u8(5)], ['Envelope 3 start', u16(0xe)],
    ] },
    { label: 'Pitch', rows: [
      ['Period offset', i8(0x12)],
      ['Amount A', i8(0x13)], ['Amount A envelope', u8(0x18) >> 4], ['Amount A scaling envelope', (u8(0x18) >> 2) & 3],
      ['Amount B', i8(0x14)], ['Amount B envelope', u8(0x18) & 3],
    ] },
    { label: 'Volume', rows: [
      ['Base', i8(0x15)],
      ['Amount A', i8(0x16)], ['Amount A envelope', u8(0x19) >> 2],
      ['Amount B', i8(0x17)], ['Amount B envelope', u8(0x19) & 3],
    ] },
  ];
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

export function parseAProSysFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  const sections = readSections(buf);
  if (!sections) throw new Error('AProSys: not an ADRVPACK module');
  const [order, steps, tracks, , instr, , sampleRecords, sampleData] = sections;
  const numSteps = Math.floor(steps.len / STEP_SIZE);
  if (numSteps === 0) throw new Error('AProSys: module has no steps');

  const stepAt = (s: number) => steps.at + s * STEP_SIZE;
  const voiceCell = (s: number, v: number) => stepAt(s) + 2 + v * 6;
  const rowsOf = (s: number) => Math.max(1, buf[stepAt(s) + 1]);

  // Walk the order list as fetch_order does: a Repeat plays its part again, a Jump to an entry already read loops the song.
  // A step played under a second octave gets a pattern of its own (after the steps' own), so every note shows as it sounds.
  const positions: number[] = [];
  const played: { step: number; octave: number | null }[] = Array.from({ length: numSteps }, (_, step) => ({ step, octave: null }));
  const patternFor = (step: number, octave: number): number => {
    const own = played[step]!;
    own.octave ??= octave;
    if (own.octave === octave) return step;
    const at = played.findIndex((x, i) => i >= numSteps && x.step === step && x.octave === octave);
    return at >= 0 ? at : played.push({ step, octave }) - 1;
  };
  const firstPosition = new Map<number, number>();
  let restartPosition = 0;
  let octave = 0;
  let speed = 0;
  let initialSpeed = 0;
  const speeds: number[] = []; // the order list's speed at each song position
  let repeatLeft = -1;
  const orderEntries = order.len >> 1;
  for (let pos = 0, guard = 0; pos < orderEntries && guard < 4096; guard++) {
    const b0 = buf[order.at + pos * 2];
    const b1 = buf[order.at + pos * 2 + 1];
    const cmd = b0 & 0xe0;
    if (!firstPosition.has(pos)) firstPosition.set(pos, positions.length);
    if (cmd === 0x00) break;
    if (cmd === 0x20) {
      for (let i = 0; i < (b0 & 0x1f); i++) {
        const s = b1 + i;
        if (s >= numSteps) continue;
        if (positions.length === 0) initialSpeed = speed;
        positions.push(patternFor(s, octave));
        speeds.push(speed);
      }
    } else if (cmd === 0x40) {
      if (repeatLeft < 0) repeatLeft = b0 & 0x1f;
      repeatLeft = (repeatLeft - 1) & 0xff;
      if (repeatLeft !== 0) {
        pos = (pos + b1) & 0xff;
        continue;
      }
      repeatLeft = -1;
    } else if (cmd === 0x60) {
      pos = (pos + b1) & 0xff;
      const target = firstPosition.get(pos);
      if (target === undefined) continue;
      restartPosition = target;
      break;
    } else if (cmd === 0x80) octave = b1 & 0x3f;
    else if (cmd === 0xa0) speed = b1;
    pos++;
  }
  const numPatterns = played.length;
  const stepOf = (p: number): number => played[p]?.step ?? -1;

  const cellOffset = (p: number, r: number, ch: number): number => {
    const step = stepOf(p);
    if (step < 0 || ch < 0 || ch >= NUM_CH || r < 0 || r >= rowsOf(step)) return -1;
    const vc = voiceCell(step, ch);
    if ((buf[vc] & 0x3f) === NO_NOTE) return -1; // voice silent for this step: it reads no track
    const off = tracks.at + (((buf[vc + 4] << 8) | buf[vc + 5]) + r) * 4;
    return off + 4 <= tracks.at + tracks.len ? off : -1;
  };
  const noteOffset = (p: number, _r: number, ch: number): number | null => {
    const step = stepOf(p);
    if (step < 0) return null;
    const n = buf[voiceCell(step, ch)] & 0x3f;
    return n === NO_NOTE ? null : n + (played[p]!.octave ?? 0);
  };

  // The player adds the step cell's instrument to the entry's; an instrument-direct entry plays the step cell's own
  // instrument and its byte 1 moves the sample record (aprosys.c select_sound).
  const playInstrumentTranspose = (p: number, r: number, ch: number): number => {
    const off = cellOffset(p, r, ch);
    if (off < 0) return 0;
    const base = buf[voiceCell(stepOf(p), ch) + 1];
    return buf[off + 2] & 0x80 ? base - buf[off + 1] : base;
  };

  // A row lasts the step's duration times the speed, in a byte; a started note's tempo entry replaces the duration from
  // its row to the end of the step (aprosys.c load_step, start_note).
  const rowTicks = positions.map((p, i) => {
    const step = stepOf(p);
    let ticks = (buf[stepAt(step)] * speeds[i]!) & 0xff;
    return Array.from({ length: rowsOf(step) }, (_, r) => {
      for (let ch = 0; ch < NUM_CH; ch++) {
        const off = cellOffset(p, r, ch);
        if (off >= 0 && (buf[off] & 0x3f) !== NO_NOTE && buf[off + 2] & 0x40) ticks = ((buf[off + 2] & 0x3f) * speeds[i]!) & 0xff;
      }
      return ticks;
    });
  });

  const patterns: Pattern[] = played.map(({ step, octave: base }, p) => ({
    id: `pattern-${p}`,
    name: p < numSteps ? `Step ${step}` : `Step ${step}, octave base ${base}`,
    length: rowsOf(step),
    channels: Array.from({ length: NUM_CH }, (_, ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
      rows: Array.from({ length: rowsOf(step) }, (_, r) => {
        const off = cellOffset(p, r, ch);
        if (off < 0) return emptyCell();
        const cell = decodeAProSysCell(buf.subarray(off, off + 4));
        const shift = noteOffset(p, r, ch);
        if (cell.note > 0 && shift !== null) cell.note += shift;
        return cell;
      }),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
      originalChannelCount: NUM_CH, originalPatternCount: numPatterns, originalInstrumentCount: 0,
    },
  }));

  const numInstruments = Math.floor(instr.len / INSTRUMENT_SIZE);
  // The format stores no names. An instrument that generates its wave or moves a window over a sample has no plain
  // sample: its key plays on the player itself (AProSysSynth). One that starts with silence has no sound of its own.
  const instruments: InstrumentConfig[] = Array.from({ length: numInstruments }, (_, i) => {
    const first = buf[instr.at + i * INSTRUMENT_SIZE];
    const s = readSample(buf, first, sampleRecords, sampleData);
    if (s) return createSamplerInstrument(i + 1, '', s.pcm, 64, AMIGA_RATE_AT_C2, s.loopStart, s.loopEnd);
    const record = first * SAMPLE_RECORD_SIZE;
    const silent = record >= sampleRecords.len || buf[sampleRecords.at + record] >> 4 === KIND_SILENCE;
    return {
      id: i + 1, name: '', type: 'synth', synthType: silent ? 'Synth' : 'AProSysSynth', effects: [], volume: 0, pan: 0,
    } as InstrumentConfig;
  });

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^aps\./i, '').replace(/\.aps$/i, '') || baseName;
  return {
    name: `${moduleName} [AProSys]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: positions.length ? positions : [0],
    songLength: positions.length || 1,
    restartPosition,
    numChannels: NUM_CH,
    initialSpeed: initialSpeed || 6,
    initialBPM: 125,
    linearPeriods: false,
    uadePlayerTickGrid: true,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'aProSys',
      patternDataFileOffset: tracks.at,
      bytesPerCell: 4,
      rowsPerPattern: rowsOf(0),
      numChannels: NUM_CH,
      numPatterns,
      moduleSize: buffer.byteLength,
      encodeCell: encodeAProSysCell,
      encodeOverStored: true,
      decodeCell: decodeAProSysCell,
      getCellFileOffset: cellOffset,
      propagateSharedCells: true,
      noteOffset,
      playInstrumentTranspose,
      rowTicks,
    } satisfies UADEPatternLayout,
  };
}
