/**
 * SynTrackerParser.ts — SynTracker (Twice/RAVE, 1993)
 *
 * Layout as the player reads it (third-party/nuade/players/syntracker/syntracker.c, from the
 * Wanted Team "Syntracker V1.70 Replayer-StkModule"), big-endian:
 *   0x0000  "SYNTRACKER-SONG:" magic (16 bytes)
 *   0x0010  u16 song length (positions played; the song loops to position 0)
 *   0x0012  u16 pattern count - 1
 *   0x0014  32 instrument names, 32 bytes each
 *   0x0414  32 instrument records, 16 bytes each
 *   0x0614  per voice 128 pattern numbers (voice * 128 + position)
 *   0x0814  per voice 128 transposes (signed, added to the note at play time)
 *   0x0A14  patterns: 32 rows x 4 bytes (note, instrument, command letter, parameter)
 *
 * Note byte n (1..72) plays period k_periods[n + transpose - 1]; the grid cell holds the typed
 * note (the pitch n sounds: the name of its period, 24 semitones higher for a synth slot's 32-byte wave), the
 * position's transpose goes in the layout's playTranspose.
 * The instrument byte and parameter are kept as the file has them; the command letter sits in its own
 * effTyp block (synTrackerEffectGlyphs.ts).
 *
 * UADE eagleplayer.conf: SynTracker  prefixes=st,synmod
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, TrackerCell } from '@/types';
import type { SynTrackerConfig, SynTrackerPhase } from '@/types/instrument';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { isPitchedNote, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { STK_FX_BASE } from './synTrackerEffectGlyphs';

const SYNTRACKER_MAGIC = 'SYNTRACKER-SONG:';
const PATTERN_BASE = 0x0A14;
const ROWS_PER_PATTERN = 32;
const BYTES_PER_CELL = 4;
const BYTES_PER_PATTERN = ROWS_PER_PATTERN * BYTES_PER_CELL; // 128
const POSITION_LIST_BASE = 0x0614;
const POSITION_LIST_SIZE = 128; // bytes per channel
const TRANSPOSE_BASE = 0x0814;
const NAME_BASE = 0x0014;
const NAME_SIZE = 32;
const NUM_INSTRUMENTS = 32;
const INSTRUMENT_BASE = 0x0414;
const INSTRUMENT_SIZE = 16;
export const NUM_SYNTHS = 16; // instruments 1-16 play a 32-byte wave, 17-32 a sample
const SYNTH_WAVE_BYTES = 32;
const SYNTH_BLOCK_BYTES = 64; // the wave, then the parameters
const MAX_PATTERN_OFFSET = 0x12;
const NUM_CHANNELS = 4;

/** The player's period table (syntracker.c k_periods): note byte n plays K_PERIODS[n - 1]. */
const K_PERIODS = [
  6832, 6464, 6096, 5744, 5424, 5120, 4832, 4560, 4304, 4064, 3840, 3616, 3416, 3232, 3048, 2872, 2712, 2560,
  2416, 2280, 2152, 2032, 1920, 1808, 1708, 1616, 1524, 1436, 1356, 1280, 1208, 1140, 1076, 1016, 960, 904,
  854, 808, 762, 718, 678, 640, 604, 570, 538, 508, 480, 452, 427, 404, 381, 359, 339, 320,
  302, 285, 269, 254, 240, 226, 214, 202, 190, 180, 169, 160, 151, 143, 134, 127, 120, 113,
];

/** Semitones a synth slot (instruments 1-16) sounds above the name of its period: Paula loops its 32-byte wave as one cycle. */
export function synTrackerWaveShift(instrument: number | undefined): number {
  return instrument && instrument <= NUM_SYNTHS ? audibleShift(SYNTH_WAVE_BYTES) : 0;
}

/** Grid note a note byte plays, `waveShift` semitones above its period's name; 0 where the grid has no such note. */
export function synTrackerByteToNote(byte: number, waveShift = 0): number {
  return byte >= 1 && byte <= K_PERIODS.length ? pitchToNoteValue(periodToPitch(K_PERIODS[byte - 1]) + waveShift) : 0;
}

/** The note byte a grid note writes (0 when the player has no such note). */
export function synTrackerNoteByte(note: number, waveShift = 0): number {
  if (!isPitchedNote(note)) return 0;
  return K_PERIODS.findIndex((_, i) => synTrackerByteToNote(i + 1, waveShift) === note) + 1;
}

function readString(data: Uint8Array, offset: number, maxLen: number): string {
  let end = offset;
  const limit = Math.min(offset + maxLen, data.length);
  while (end < limit && data[end] !== 0) end++;
  return String.fromCharCode(...data.slice(offset, end).filter((c) => c >= 0x20)).trim();
}

/** The 4 file bytes of a stored cell (`note` = the note byte, see storeNote): note, instrument, command letter (ASCII), parameter. */
export function encodeSynTrackerCell(cell: TrackerCell): Uint8Array {
  const typ = cell.effTyp ?? 0;
  // The effect column types letters as 10..35 (A..Z): the module stores them in ASCII.
  const command = typ >= 10 && typ <= 35 ? typ + 0x37 : typ & 0xff;
  const note = cell.note ?? 0;
  return Uint8Array.of(note >= 1 && note <= K_PERIODS.length ? note : 0, (cell.instrument ?? 0) & 0xff, command, (cell.eff ?? 0) & 0xff);
}

/** The stored cell of 4 file bytes; its `note` is the note byte, which the layout's playedNote names. */
export function decodeSynTrackerCell(raw: Uint8Array): TrackerCell {
  return { note: raw[0] <= K_PERIODS.length ? raw[0] : 0, instrument: raw[1], volume: 0, effTyp: raw[2] ? STK_FX_BASE + raw[2] : 0, eff: raw[3], effTyp2: 0, eff2: 0 } as TrackerCell;
}

/** File offset of an instrument's data (syntracker.c: sample_base + the record's data offset). */
function instrumentDataOffset(view: DataView, i: number): number {
  return PATTERN_BASE + (view.getUint16(MAX_PATTERN_OFFSET) + 1) * BYTES_PER_PATTERN + view.getUint32(INSTRUMENT_BASE + i * INSTRUMENT_SIZE);
}

/** Block offsets of the bytes the player never reads (19, 23 and 25-31 after the wave). */
const UNREAD_BYTES = [19, 23, 25, 26, 27, 28, 29, 30, 31].map((b) => SYNTH_WAVE_BYTES + b);

/** A synth slot's record and 64-byte block as the player reads them; null for a sample slot or a block the file does not hold. */
export function decodeSynTrackerSynth(data: Uint8Array, i: number): SynTrackerConfig | null {
  const rec = INSTRUMENT_BASE + i * INSTRUMENT_SIZE;
  if (i < 0 || i >= NUM_SYNTHS || rec + INSTRUMENT_SIZE > data.length) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const at = instrumentDataOffset(view, i);
  if (view.getUint16(rec + 4) === 0 || at + SYNTH_BLOCK_BYTES > data.length) return null;
  const p = data.subarray(at + SYNTH_WAVE_BYTES, at + SYNTH_BLOCK_BYTES);
  const phases = (first: number) => [0, 1, 2, 3].map((n) => ({ duration: p[first + n * 2], amount: p[first + n * 2 + 1] }));
  return {
    block: at,
    volume: view.getUint16(rec + 6),
    wave: Array.from({ length: SYNTH_WAVE_BYTES }, (_, n) => view.getInt8(at + n)),
    envelope: phases(0),
    filter: phases(8),
    vibratoSpeed: p[16] >> 4,
    vibratoDepth: p[16] & 15,
    morphSpeed: p[17],
    vibratoWave: p[18],
    morphStart: p[20],
    morphEnd: p[21],
    morphJump: (p[22] << 24) >> 24,
    morphWave: p[24],
    unread: UNREAD_BYTES.map((b) => data[at + b]),
  };
}

/** The envelope level (0-63) of every tick until the last phase ends (syntracker.c envelope_volume, 8-bit arithmetic included). */
export function synTrackerEnvelopeLevels(envelope: readonly SynTrackerPhase[]): number[] {
  let level = 0;
  return envelope.flatMap((phase, n) => Array.from({ length: phase.duration }, () => {
    const next = (n % 2 === 1 ? level - phase.amount : level + phase.amount) & 0xff;
    if (n % 2 === 1) level = next & 0x80 ? 0 : next;
    else level = next < 0x80 && next > 63 ? 63 : next;
    return level & 63;
  }));
}

/** The 64 block bytes of a synth (decodeSynTrackerSynth reversed). */
function encodeSynthBlock(c: SynTrackerConfig): Uint8Array {
  const out = new Uint8Array(SYNTH_BLOCK_BYTES);
  out.set(c.wave.map((v) => v & 0xff));
  const phases = [...c.envelope, ...c.filter].flatMap((s) => [s.duration, s.amount]);
  out.set([
    ...phases, (c.vibratoSpeed << 4) | (c.vibratoDepth & 15), c.morphSpeed, c.vibratoWave, 0,
    c.morphStart, c.morphEnd, c.morphJump & 0xff, 0, c.morphWave,
  ], SYNTH_WAVE_BYTES);
  UNREAD_BYTES.forEach((b, n) => { out[b] = c.unread[n]; });
  return out;
}

/**
 * Write the edited synths of `instruments` into a module. Only bytes that differ from the module's own are written:
 * two slots can share one block, and the slot that was not edited must not undo the other's edit.
 */
export function writeSynTrackerSynths(original: Uint8Array, out: Uint8Array, instruments: readonly InstrumentConfig[]): void {
  const from = new DataView(original.buffer, original.byteOffset, original.byteLength);
  const to = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (const inst of instruments) {
    const edited = inst.synTracker;
    const loaded = edited && decodeSynTrackerSynth(original, inst.id - 1);
    if (!edited || !loaded) continue;
    if (edited.volume !== loaded.volume) to.setUint16(INSTRUMENT_BASE + (inst.id - 1) * INSTRUMENT_SIZE + 6, edited.volume);
    const at = instrumentDataOffset(from, inst.id - 1);
    encodeSynthBlock(edited).forEach((b, n) => { if (b !== original[at + n]) out[at + n] = b; });
  }
}

/**
 * One instrument as the player reads it (syntracker.c stk_instrument_pcm). A synth instrument gives its start wave,
 * looped; the player morphs and filters that wave while a note sounds. An instrument without data in the file keeps
 * its slot only when the file names it, because composers write messages there.
 */
function readInstrument(data: Uint8Array, view: DataView, i: number, waveNames: boolean): InstrumentConfig | null {
  const name = readString(data, NAME_BASE + i * NAME_SIZE, NAME_SIZE);
  const rec = INSTRUMENT_BASE + i * INSTRUMENT_SIZE;
  const base = instrumentDataOffset(view, i);
  const lengthWords = view.getUint16(rec + 4);
  const volume = Math.min(view.getUint16(rec + 6), 64);
  const isSynth = i < NUM_SYNTHS;
  const bank = isSynth ? 'synth' as const : 'sample' as const;
  const startOffset = isSynth ? 0 : view.getUint16(rec + 8);
  const start = base + startOffset;
  let end = start + (isSynth ? SYNTH_WAVE_BYTES : lengthWords * 2);
  if (lengthWords === 0 || end > data.length) {
    return name.trim() === '' ? null : { id: i + 1, name, type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0, metadata: { bank } } as InstrumentConfig;
  }
  let loopStart = 0;
  let loopEnd = isSynth ? SYNTH_WAVE_BYTES : 0;
  const repeatStart = view.getUint16(rec + 10);
  const repeatWords = view.getUint16(rec + 12);
  const repeatEnd = base + repeatStart + repeatWords * 2;
  if (!isSynth && repeatWords > 1 && repeatStart >= startOffset && repeatEnd <= data.length) {
    loopStart = repeatStart - startOffset;
    loopEnd = repeatEnd - start;
    end = Math.max(end, repeatEnd);
  }
  const inst = createSamplerInstrument(i + 1, name, data.subarray(start, end), volume, AMIGA_RATE_AT_C2, loopStart, loopEnd);
  // The grid names the pitch a wave sounds, so its sampler plays that much lower.
  const shift = waveNames ? synTrackerWaveShift(i + 1) : 0;
  if (shift && inst.metadata?.modPlayback) inst.metadata.modPlayback.relativeNote = -shift;
  // The record opens the synth editor and gives a key the player's own voice (keyVoiceConfig); the start wave stays as
  // the sample that the list and a sample-only export (MOD, XM) read.
  const synTracker = decodeSynTrackerSynth(data, i);
  return { ...inst, metadata: { ...inst.metadata, bank }, ...(synTracker && { synTracker }) };
}

export function isSynTrackerFormat(buffer: ArrayBuffer | Uint8Array, filename?: string): boolean {
  // Check magic first
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (data.length >= 16) {
    const magic = String.fromCharCode(...data.slice(0, 16));
    if (magic === SYNTRACKER_MAGIC) return true;
  }
  // Fallback to filename prefix
  if (filename) {
    const base = (filename.split('/').pop() ?? '').toLowerCase();
    if (base.startsWith('synmod.') || base.startsWith('st.')) return true;
  }
  return false;
}

/** `waveNames` false: the names of songs saved before 2026-12-24, which left the wave length out (moduleNoteNames.ts). */
export function parseSynTrackerFile(buffer: ArrayBuffer, filename: string, waveNames = true): TrackerSong {
  const data = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^(st|synmod)\./i, '') || baseName;

  if (data.length < PATTERN_BASE + BYTES_PER_PATTERN) {
    // Too small for valid SynTracker file — return minimal song
    return buildMinimalSong(moduleName, filename, buffer);
  }

  // Header (syntracker.c stk_module_parse)
  const songLength = Math.max(1, Math.min(view.getUint16(0x10), POSITION_LIST_SIZE));

  // Per-voice pattern numbers and transposes, one per position
  const positionLists: number[][] = [];
  const transposes: number[][] = [];
  for (let ch = 0; ch < NUM_CHANNELS; ch++) {
    const off = POSITION_LIST_BASE + ch * POSITION_LIST_SIZE;
    positionLists.push(Array.from(data.slice(off, off + POSITION_LIST_SIZE)));
    const toff = TRANSPOSE_BASE + ch * POSITION_LIST_SIZE;
    transposes.push(Array.from(data.slice(toff, toff + POSITION_LIST_SIZE), (t) => (t << 24) >> 24));
  }

  // The instrument each voice plays at each row: a cell with column 0 or 255 keeps it (syntracker.c play_voice_row).
  // shortcut: walked once in position order, without position jumps and later edits; follow them when a song keeps an instrument over one.
  const playing = positionLists.map((list) => {
    let instrument = 0;
    return Array.from({ length: songLength * ROWS_PER_PATTERN }, (_, i) => {
      const off = PATTERN_BASE + list[Math.floor(i / ROWS_PER_PATTERN)] * BYTES_PER_PATTERN + (i % ROWS_PER_PATTERN) * BYTES_PER_CELL;
      const column = data[off + 1] ?? 0;
      if (data[off] && column >= 1 && column <= NUM_INSTRUMENTS) instrument = column;
      return instrument;
    });
  });
  const shiftAt = (pattern: number, row: number, channel: number, instrument?: number): number => {
    if (!waveNames) return 0;
    const own = instrument && instrument <= NUM_INSTRUMENTS ? instrument : playing[channel]?.[pattern * ROWS_PER_PATTERN + row];
    return synTrackerWaveShift(own);
  };

  // Build combined multi-channel patterns from per-channel pattern data.
  // Each song position combines one per-channel pattern from each of the 4 channels.
  const patterns: TrackerSong['patterns'] = [];
  for (let pos = 0; pos < songLength; pos++) {
    const channels = [];
    for (let ch = 0; ch < NUM_CHANNELS; ch++) {
      const patIdx = positionLists[ch][pos];
      const patOff = PATTERN_BASE + patIdx * BYTES_PER_PATTERN;
      const rows = [];

      for (let row = 0; row < ROWS_PER_PATTERN; row++) {
        const cellOff = patOff + row * BYTES_PER_CELL;

        // Bounds check — if pattern data extends past file, emit empty row
        if (cellOff + BYTES_PER_CELL > data.length) {
          rows.push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
          continue;
        }

        const cell = decodeSynTrackerCell(data.subarray(cellOff, cellOff + BYTES_PER_CELL));
        rows.push({ ...cell, note: synTrackerByteToNote(cell.note, shiftAt(pos, row, ch, cell.instrument)) });
      }

      channels.push({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false, solo: false, collapsed: false,
        volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null, color: null,
        rows,
      });
    }

    patterns.push({
      id: `pattern-${pos}`,
      name: `Position ${pos}`,
      length: ROWS_PER_PATTERN,
      channels,
    });
  }

  // A played note byte the grid cannot name (a sample's bytes 1 to 12, all above 72) would show as an empty cell where a note plays.
  const unnamed = patterns.some((p) => p.channels.some((c) => c.rows.some((r, row) => {
    const off = PATTERN_BASE + positionLists[Number(c.id.slice(8))][patterns.indexOf(p)] * BYTES_PER_PATTERN + row * BYTES_PER_CELL;
    return off < data.length && data[off] !== 0 && r.note === 0 && !(data[off + 1] >= 0x40 && data[off + 1] <= 0x4f);
  })));

  const instruments = Array.from({ length: NUM_INSTRUMENTS }, (_, i) => readInstrument(data, view, i, waveNames))
    .filter((inst): inst is InstrumentConfig => inst !== null);

  return {
    name: `${moduleName} [SynTracker]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: Array.from({ length: songLength }, (_, i) => i),
    songLength,
    restartPosition: 0,
    numChannels: NUM_CHANNELS,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    ...(unnamed ? { gridUnmatchedReason: 'This song plays notes below the lowest note the grid can name, so its grid is not shown.' } : {}),
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'synTracker',
      patternDataFileOffset: PATTERN_BASE,
      bytesPerCell: BYTES_PER_CELL,
      rowsPerPattern: ROWS_PER_PATTERN,
      numChannels: NUM_CHANNELS,
      numPatterns: songLength,
      moduleSize: buffer.byteLength,
      encodeCell: encodeSynTrackerCell,
      decodeCell: decodeSynTrackerCell,
      // The stored note is the note byte; its grid name depends on the instrument that plays it. Null: no such note.
      storeNote: (pattern: number, row: number, channel: number, gridNote: number, instrument?: number) => {
        const note = synTrackerNoteByte(gridNote, shiftAt(pattern, row, channel, instrument));
        return note ? { note } : null;
      },
      playedNote: (pattern: number, row: number, channel: number, stored: Partial<TrackerCell>, instrument?: number) =>
        synTrackerByteToNote(stored.note ?? 0, shiftAt(pattern, row, channel, instrument)) || null,
      // Song position `pattern` plays, on channel `channel`, the pattern block its position list names.
      getCellFileOffset: (pattern: number, row: number, channel: number): number => {
        const patIdx = positionLists[channel]?.[pattern];
        if (patIdx === undefined || row < 0 || row >= ROWS_PER_PATTERN) return -1;
        const off = PATTERN_BASE + patIdx * BYTES_PER_PATTERN + row * BYTES_PER_CELL;
        return off + BYTES_PER_CELL <= buffer.byteLength ? off : -1;
      },
      // A channel's pattern block plays at every position naming it: a typed cell shows at all of them.
      propagateSharedCells: true,
      // The position's voice transpose is added to the note byte at play time (syntracker.c play_row).
      playTranspose: (pattern: number, _row: number, channel: number): number => transposes[channel]?.[pattern] ?? 0,
    } as UADEPatternLayout,
  };
}

function buildMinimalSong(name: string, filename: string, buffer: ArrayBuffer): TrackerSong {
  return {
    name: `${name} [SynTracker]`,
    format: 'MOD' as TrackerFormat,
    patterns: [{
      id: 'pattern-0', name: 'Pattern 0', length: ROWS_PER_PATTERN,
      channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`,
        muted: false, solo: false, collapsed: false,
        volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null, color: null,
        rows: Array.from({ length: ROWS_PER_PATTERN }, () => (
          { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }
        )),
      })),
    }],
    instruments: [{ id: 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig],
    songPositions: [0], songLength: 1, restartPosition: 0,
    numChannels: NUM_CHANNELS, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer, uadeEditableFileName: filename,
  };
}
