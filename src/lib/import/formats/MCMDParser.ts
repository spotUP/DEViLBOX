/**
 * MCMDParser.ts - the MCMD module ("MCMD player module V1.0") as an editable grid.
 *
 * Layout (nuade players/mcmd/mcmd.c): "MCMD", seven big-endian counts (frequency sequences, volume sequences, patterns,
 * track rows, pattern size in bytes, subsongs, samples), then the tables in that order: frequency sequences and volume
 * sequences (64 bytes each), patterns (one fixed size, rows of two bytes: note, info), track rows (12 bytes: pattern,
 * note transpose, command for each of the four voices), subsongs (8 bytes) and samples (28 bytes).
 *
 * The grid is the first subsong: one grid pattern per track row, four channels, one grid row per pattern row. The cell
 * of a row is the two bytes it holds, so an edit lands in the pattern pool where the replayer reads it. A pattern that
 * several voices or track rows share shows once per use; an edit to one use is saved into the shared bytes.
 *
 * Cell: note byte bits 0-6 = note index (0 none, 1 pattern end, 2.. a note), shown under the name mcmdNoteNames gives it:
 * the pitch heard for a wave, index + 1 (the period's name, index 12 = C-1) for a recorded sample. Bit 7 = keep the running instrument. Info byte bits 0-5 = instrument (volume
 * sequence number, shown + 1), bit 6 = portamento, bit 7 = alternative frequency sequence; both flags and the
 * parameter an info byte carries on a row without a note are kept from the stored bytes.
 *
 * Effects (mcmd.c step_voice, apply_portamento, start_instrument): a note row whose info has bit 6 or 7 takes its parameter
 * from the INFO byte of the row before it (the last row of the pattern for row 0). Bit 6 = portamento, the parameter is the
 * speed (a value with bit 7 set slides the other way); bit 7 = the parameter replaces the instrument's frequency sequence
 * number. Both are shown with the Hippel CoSo ids (HC_FX), the same two note parameters of the same player family:
 * portamento in the first effect column, the frequency sequence in the first free one. Editing the shown value writes the
 * parameter byte (effectPatches); the flags themselves stay as stored.
 *
 * Transposes (mcmd.c read_track_row): the player adds the track row's note transpose to every note, and its command byte
 * (0-7F) to every instrument; a command of 80 and up keeps the instrument transpose of the row before. The cells show the
 * typed values, the layout reports both as playTranspose / playInstrumentTranspose.
 *
 * Song end (mcmd.c read_track_row, k_song_end_row): after the last track row the player takes one track entry from its own
 * code (pattern 2F, note transpose 8, instrument transpose 41, all voices) in place of the loop row, then goes on at the row
 * after the loop row. That entry is the last grid position, "Song end". When the module has fewer patterns, the player reads
 * the module bytes behind the table: the position then shows them and has no place to save an edit.
 */
import type { TrackerCell, Pattern, InstrumentConfig } from '@/types';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { HC_FX } from './commandStreamEffectGlyphs';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { noteValueName, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

const HEADER_SIZE = 0x12;
const SEQUENCE_SIZE = 64;
const TRACK_ROW_SIZE = 12;
const SUBSONG_SIZE = 8;
const SAMPLE_SIZE = 28;
const ROW_SIZE = 2;
const VOICES = 4;
const NOTE_MASK = 0x7F;
const NOTE_PATTERN_END = 1;
const NOTE_NO_INSTRUMENT = 0x80;
const INFO_PORTAMENTO = 0x40;
const INFO_ALT_FSEQ = 0x80;
const INFO_INSTRUMENT = 0x3F;
const MAX_TABLE_SIZE = 0x7FFF;
/** hip_note_period: the notes above this one play no table period, the last 12 up to it are the octave below note 0. */
const LAST_TABLE_NOTE = 71;
const LOW_OCTAVE_NOTE = 60;
const TABLE_NOTES = 72;
/** The track entry the player takes at the end of the song, from its own code (mcmd.c k_song_end_row). */
const SONG_END = { pattern: 0x2F, noteTranspose: 0x08, instrumentTranspose: 0x41 };

interface McmdTables {
  fseqCount: number;
  vseqs: number;
  samples: number;
  sampleCount: number;
  sampleData: number;
  patterns: number;
  patternCount: number;
  patternSize: number;
  tracks: number;
  trackRows: number;
  subsongs: number;
  vseqCount: number;
  first: number;
  last: number;
  loop: number;
  speed: number;
}

function be16(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
}

/** The table offsets, or null when the module is not one the nuade port takes. */
export function layoutTables(b: Uint8Array): McmdTables | null {
  if (b.length < HEADER_SIZE || b[0] !== 0x4D || b[1] !== 0x43 || b[2] !== 0x4D || b[3] !== 0x44) return null;
  const fseqCount = be16(b, 4), vseqCount = be16(b, 6), patternCount = be16(b, 8), trackRows = be16(b, 10);
  const patternSize = be16(b, 12), subsongCount = be16(b, 14), sampleCount = be16(b, 16);
  const sizes = [fseqCount * SEQUENCE_SIZE, vseqCount * SEQUENCE_SIZE, patternCount * patternSize,
    trackRows * TRACK_ROW_SIZE, subsongCount * SUBSONG_SIZE, sampleCount * SAMPLE_SIZE];
  if (sizes.some((s) => s > MAX_TABLE_SIZE)) return null;
  if (patternSize === 0 || patternSize % ROW_SIZE !== 0 || subsongCount === 0) return null;
  const vseqs = HEADER_SIZE + sizes[0];
  const patterns = vseqs + sizes[1];
  const tracks = patterns + sizes[2];
  const subsongs = tracks + sizes[3];
  const samples = subsongs + sizes[4];
  const sampleData = samples + sizes[5];
  if (sampleData > b.length) return null;
  const first = be16(b, subsongs), last = be16(b, subsongs + 2), loop = be16(b, subsongs + 6);
  if (!(first <= loop && loop <= last && last < trackRows)) return null;
  return { fseqCount, vseqs, samples, sampleCount, sampleData, patterns, patternCount, patternSize, tracks, trackRows, subsongs, vseqCount, first, last, loop, speed: be16(b, subsongs + 4) };
}

/** The bytes the player plays at the song end, up to its pattern end: they lie in whatever the file holds at pattern $2F. */
export function songEndBytes(b: Uint8Array, t: McmdTables): Uint8Array {
  const at = t.patterns + SONG_END.pattern * t.patternSize, most = t.patternSize / ROW_SIZE;
  let rows = 1;
  while (rows < most && ((b[at + rows * ROW_SIZE] ?? 0) & NOTE_MASK) !== NOTE_PATTERN_END) rows++;
  return b.subarray(at, at + rows * ROW_SIZE);
}

export function isMcmdFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  return layoutTables(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)) !== null;
}

/** The effects a note row's info byte asks for: [effTyp, eff] pairs, portamento first. `param` is the info byte of the row before. */
function mcmdEffects(info: number, param: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (info & INFO_PORTAMENTO) out.push([HC_FX.portamento, param]);
  if (info & INFO_ALT_FSEQ) out.push([HC_FX.altSequence, param]);
  return out;
}

/**
 * Decode a row's two bytes. `name` gives the grid note of the note index; 0 shows empty and the encoder keeps the bytes.
 * `param` (the info byte of the row before) adds the portamento / frequency-sequence effects; without it none is shown.
 */
function decodeMcmdCell(bytes: Uint8Array, name: (index: number) => number, param?: number): TrackerCell {
  const index = (bytes[0] ?? 0) & NOTE_MASK;
  const note = index > NOTE_PATTERN_END ? name(index) : 0;
  const hasNote = note !== 0;
  const cell: TrackerCell = {
    note,
    instrument: hasNote ? ((bytes[1] ?? 0) & INFO_INSTRUMENT) + 1 : 0,
    volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  };
  if (hasNote && param !== undefined) {
    const [first, second] = mcmdEffects(bytes[1] ?? 0, param);
    if (first) { cell.effTyp = first[0]; cell.eff = first[1]; }
    if (second) { cell.effTyp2 = second[0]; cell.eff2 = second[1]; }
  }
  return cell;
}

/** Ticks of a frequency sequence that count for the instrument it stands for. */
const SEQUENCE_TICKS = 256;

/**
 * The sample a frequency sequence plays and the pitch value it plays it at: the pair heard on most ticks, the first one of
 * equals (a sequence may start with one tick of another sample, or step through chord notes). Commands as run_fseq of
 * third-party/nuade/players/mcmd/mcmd.c runs them. Null when no sample is started.
 */
function sequenceSound(b: Uint8Array, t: McmdTables, fseq: number): { sample: number; value: number } | null {
  const heard = new Map<number, number>();
  let at = HEADER_SIZE + fseq * SEQUENCE_SIZE;
  let sample = -1, value = 0;
  if (fseq >= t.fseqCount) return null;
  for (let tick = 0, steps = 0; tick < SEQUENCE_TICKS && steps < 4 * SEQUENCE_TICKS; steps++) {
    const c = b[at] ?? 0xe1, arg = b[at + 1] ?? 0;
    let ticks = 0;
    if (c < 0xe0) { value = c; at++; ticks = 1; }
    else if (c === 0xe0) at = HEADER_SIZE + fseq * SEQUENCE_SIZE + arg;
    else if (c === 0xe1) ticks = SEQUENCE_TICKS - tick;
    else if (c === 0xe2 || c === 0xe4 || c === 0xe5) { sample = arg; at += 2; }
    else if (c === 0xe3) at += 3;
    else if (c === 0xe6) at++;
    else if (c === 0xe7) { if (arg >= t.fseqCount) break; fseq = arg; at = HEADER_SIZE + fseq * SEQUENCE_SIZE; }
    else if (c === 0xe8) { at += 2; ticks = arg; }
    else break;
    if (ticks > 0 && sample >= 0) heard.set((sample << 8) | value, (heard.get((sample << 8) | value) ?? 0) + ticks);
    tick += ticks;
  }
  const most = [...heard].reduce<[number, number] | null>((best, e) => (best && best[1] >= e[1] ? best : e), null);
  return most && { sample: most[0] >> 8, value: most[0] & 0xff };
}

/** The period table (hip_note_period) holds 113, the period of note 47, for 48..59; from 60 the octave below note 0 follows. */
const periodOctaveNote = (note: number): number => (note < 48 ? note : note < LOW_OCTAVE_NOTE ? 47 : note - TABLE_NOTES);

/**
 * Semitones the grid names the notes of a sound above their period (audibleShift): a sample that loops as a whole is one
 * cycle of a wave. 0 for a recorded sample, also one with a loop at its end (BASS_AMI, WBASS3), whose period names it.
 */
function waveShift(b: Uint8Array, t: McmdTables, sample: number): number {
  const record = t.samples + sample * SAMPLE_SIZE;
  const bytes = be16(b, record + 22) * 2, loopBytes = be16(b, record + 26) * 2;
  return sample < t.sampleCount && loopBytes > 2 && be16(b, record + 24) === 0 && loopBytes === bytes ? audibleShift(loopBytes) : 0;
}

/** What names the notes of a cell: the pitch value and wave shift of the sound it plays, null when its period names them. */
type McmdNaming = { value: number; shift: number } | null;

function sequenceNaming(b: Uint8Array, t: McmdTables, fseq: number): McmdNaming {
  const sound = sequenceSound(b, t, fseq);
  if (!sound || sound.value & 0x80) return null;
  const shift = waveShift(b, t, sound.sample);
  return shift === 0 ? null : { value: sound.value, shift };
}

/**
 * The grid note of a note index at a cell, or the reverse. A wave is named by the pitch heard, less the track transpose
 * (that is the layout's playTranspose): the player reads the period at index + sequence value + transpose (note_period).
 */
function noteOfIndex(index: number, naming: McmdNaming, transpose: number): number {
  if (!naming) return index + 1 <= 96 ? index + 1 : 0;
  const played = (index + naming.value + transpose) & NOTE_MASK;
  if (played > LAST_TABLE_NOTE) return index + 1 <= 96 ? index + 1 : 0;
  return pitchToNoteValue((played < LOW_OCTAVE_NOTE ? played : played - TABLE_NOTES) + 1 + naming.shift - transpose);
}

/** Null when no note index plays that note there. */
function indexOfNote(note: number, naming: McmdNaming, transpose: number): number | null {
  if (!naming) return note > 0 ? (note - 1) & NOTE_MASK : null;
  const pitch = noteValueToPitch(note);
  if (pitch === null) return null;
  const played = pitch - 1 - naming.shift + transpose;
  if (played < LOW_OCTAVE_NOTE - TABLE_NOTES || played >= LOW_OCTAVE_NOTE) return null;
  const index = ((played < 0 ? played + TABLE_NOTES : played) - naming.value - transpose) & NOTE_MASK;
  return index > NOTE_PATTERN_END ? index : null;
}

/** The instrument of a volume sequence: the sample its frequency sequence plays, under the name the file stores for it. */
function mcmdInstrument(b: Uint8Array, t: McmdTables, vseq: number): InstrumentConfig {
  const sound = vseq < t.vseqCount ? sequenceSound(b, t, b[t.vseqs + vseq * SEQUENCE_SIZE + 1] ?? 0) : null;
  const record = t.samples + (sound?.sample ?? 0) * SAMPLE_SIZE;
  const start = t.sampleData + ((be16(b, record + 18) << 16) | be16(b, record + 20));
  const bytes = be16(b, record + 22) * 2;
  if (!sound || sound.sample >= t.sampleCount || bytes === 0 || start < t.sampleData || start + bytes > b.length) {
    return { id: vseq + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig;
  }
  const name = String.fromCharCode(...b.subarray(record, record + 18)).split('\0')[0];
  const loopStart = be16(b, record + 24), loopBytes = be16(b, record + 26) * 2;
  const loops = loopBytes > 2 && loopStart + loopBytes <= bytes;
  const wave = waveShift(b, t, sound.sample);
  // The value is added to the note. With its top bit set it is the note itself (drums), whatever note the cell holds.
  const note = sound.value & NOTE_MASK, pitch = periodOctaveNote(note) + 1;
  const fixed = sound.value & 0x80 && note <= LAST_TABLE_NOTE ? noteToPeriod(pitch) || noteToPeriod(pitch + 12) * 2 : 0;
  // The names of a wave hold the value already, so the wave itself is not tuned by it.
  const tuning = sound.value & 0x80 || wave !== 0 ? 1 : 2 ** (sound.value / 12);
  const inst = createSamplerInstrument(vseq + 1, name, b.slice(start, start + bytes), 64,
    Math.round(fixed ? (AMIGA_RATE_AT_C2 * noteToPeriod(25)) / fixed : AMIGA_RATE_AT_C2 * tuning), loops ? loopStart : 0, loops ? loopStart + loopBytes : 0);
  const play = inst.metadata?.modPlayback;
  if (!play) return inst;
  if (fixed) play.fixedPeriod = fixed;
  if (wave !== 0 && !fixed) play.relativeNote = -wave;
  // A period-played Sampler takes its pitch from periodMultiplier; the sample rate alone does not move it.
  play.periodMultiplier *= tuning;
  return inst;
}

export function parseMcmdFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const b = new Uint8Array(buffer);
  const t = layoutTables(b);
  if (!t) throw new Error('Not an MCMD module');
  const rowsPerPattern = t.patternSize / ROW_SIZE;
  const trackRowCount = t.last - t.first + 1;
  /** The grid positions: the track rows, then the entry the player takes at the song end. */
  const positionCount = trackRowCount + 1;
  const patternAt = (position: number, voice: number): number =>
    position === trackRowCount ? SONG_END.pattern : b[t.tracks + (t.first + position) * TRACK_ROW_SIZE + voice * 3] ?? 0;
  const songEnd = t.patterns + SONG_END.pattern * t.patternSize;
  /** The player reads row 0 without a look at it, and leaves the pattern before a later row that holds the end mark. */
  const songEndRows = songEndBytes(b, t).length / ROW_SIZE;
  const rowsOf = (position: number): number => (position === trackRowCount ? songEndRows : rowsPerPattern);
  /** Per voice and track row, the instrument transpose in force. The first row's byte is taken as it is (mcmd_start). */
  const instrumentTransposes = Array.from({ length: VOICES }, (_, voice) => {
    let current = 0;
    return Array.from({ length: trackRowCount }, (_, trackRow) => {
      const command = b[t.tracks + (t.first + trackRow) * TRACK_ROW_SIZE + voice * 3 + 2] ?? 0;
      if (trackRow === 0 || command <= NOTE_MASK) current = command;
      return current;
    });
  });
  const cellOffset = (pattern: number, row: number, channel: number): number => {
    if (pattern < 0 || pattern >= positionCount || row < 0 || row >= rowsOf(pattern) || channel < 0 || channel >= VOICES) return -1;
    const pool = patternAt(pattern, channel);
    return pool >= t.patternCount ? -1 : t.patterns + pool * t.patternSize + row * ROW_SIZE;
  };

  /** The parameter of the note row at `off`: the info byte of the row before it, the pattern's last row for row 0 (mcmd.c step_voice). */
  const paramAt = (off: number, row: number): number => b[off + 1 - ROW_SIZE + (row === 0 ? t.patternSize : 0)] ?? 0;

  const playTranspose = (position: number, voice: number): number => position === trackRowCount ? SONG_END.noteTranspose :
    ((b[t.tracks + (t.first + position) * TRACK_ROW_SIZE + voice * 3 + 1] ?? 0) << 24) >> 24;
  const playInstrumentTranspose = (position: number, voice: number): number =>
    position === trackRowCount ? SONG_END.instrumentTranspose : instrumentTransposes[voice]?.[position] ?? 0;

  const namings = new Map<number, McmdNaming>();
  const namingOf = (fseq: number): McmdNaming => {
    let n = namings.get(fseq);
    if (n === undefined) namings.set(fseq, n = sequenceNaming(b, t, fseq));
    return n;
  };
  /** The naming a row starts its note with (start_instrument): the parameter's sequence, or that of the played instrument. */
  const startedNaming = (position: number, voice: number, info: number, param: number): McmdNaming => {
    if (info & INFO_ALT_FSEQ) return namingOf(param);
    const vseq = ((info & INFO_INSTRUMENT) + playInstrumentTranspose(position, voice)) & 0xff;
    return vseq < t.vseqCount ? namingOf(b[t.vseqs + vseq * SEQUENCE_SIZE + 1] ?? 0) : null;
  };
  /** The naming of the instrument that runs when a row is reached, for the notes that keep it. In song order, as loaded. */
  const running = Array.from({ length: VOICES }, (_, voice) => {
    let now: McmdNaming = null;
    return Array.from({ length: trackRowCount }, (_, p) => Array.from({ length: rowsPerPattern }, (_, r) => {
      const before = now;
      const off = cellOffset(p, r, voice);
      const byte = off < 0 ? 0 : b[off];
      if ((byte & NOTE_MASK) > NOTE_PATTERN_END && !(byte & NOTE_NO_INSTRUMENT)) now = startedNaming(p, voice, b[off + 1], paramAt(off, r));
      return before;
    }));
  });
  /** The naming of a cell over its stored bytes, with its own instrument number (grid number, from 1) when it has one. */
  const namingAt = (p: number, r: number, voice: number, s0: number, s1: number, param: number, instrument = 0): McmdNaming => {
    if (s0 & NOTE_NO_INSTRUMENT && (s0 & NOTE_MASK) !== NOTE_PATTERN_END) return running[voice]?.[p]?.[r] ?? null;
    return startedNaming(p, voice, instrument > 0 ? (s1 & INFO_ALT_FSEQ) | ((instrument - 1) & INFO_INSTRUMENT) : s1, param);
  };
  const paramOf = (p: number, r: number, voice: number): number => { const off = cellOffset(p, r, voice); return off < 0 ? 0 : paramAt(off, r); };
  const decodeAt = (p: number, r: number, voice: number, bytes: Uint8Array, param: number): TrackerCell => {
    const naming = namingAt(p, r, voice, bytes[0] ?? 0, bytes[1] ?? 0, param);
    return decodeMcmdCell(bytes, (index) => noteOfIndex(index, naming, playTranspose(p, voice)), param);
  };
  /** The note index a typed note is stored as, null when the player has none for it there. */
  const typedIndex = (p: number, r: number, voice: number, cell: TrackerCell, s0: number, s1: number): number | null =>
    indexOfNote(cell.note, namingAt(p, r, voice, s0, s1, paramOf(p, r, voice), cell.instrument), playTranspose(p, voice));
  /** Encode a cell over the row's stored bytes; fields the grid does not show (flags, parameter, no-instrument bit) are kept. */
  const encodeCell = (cell: TrackerCell, stored?: Uint8Array, voice = 0, p = 0, r = 0): Uint8Array => {
    const s0 = stored?.[0] ?? 0, s1 = stored?.[1] ?? 0;
    const shown = decodeAt(p, r, voice, new Uint8Array([s0, s1]), paramOf(p, r, voice));
    if (cell.note === shown.note && cell.instrument === shown.instrument) return new Uint8Array([s0, s1]);
    // Cleared note: the note byte goes, the info byte stays (it may be the parameter of a portamento row).
    if (!cell.note) return new Uint8Array([0, s1]);
    // The same note under a new instrument number keeps the pitch of its name, not its byte.
    const index = typedIndex(p, r, voice, cell, s0, s1);
    if (index === null) return new Uint8Array([s0, s1]); // effectPatches gives the reason
    const keepsInstrument = (s0 & NOTE_PATTERN_END) !== 0 ? 0 : s0 & NOTE_NO_INSTRUMENT;
    const instrument = Math.max(1, cell.instrument || 1) - 1;
    return new Uint8Array([index | keepsInstrument, (s1 & ~INFO_INSTRUMENT & 0xFF) | (instrument & INFO_INSTRUMENT)]);
  };

  const baseName = filename.split('/').pop() ?? filename;
  const patterns: Pattern[] = Array.from({ length: positionCount }, (_, p) => ({
    id: `pattern-${p}`,
    name: p === trackRowCount ? 'Song end' : `Track row ${t.first + p}`,
    length: rowsOf(p),
    channels: Array.from({ length: VOICES }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Voice ${ch + 1}`,
      muted: false, solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null, color: null,
      rows: Array.from({ length: rowsOf(p) }, (_, r) => {
        const off = p === trackRowCount ? songEnd + r * ROW_SIZE : cellOffset(p, r, ch);
        return off < 0 ? decodeAt(p, r, ch, new Uint8Array(ROW_SIZE), 0) : decodeAt(p, r, ch, b.subarray(off, off + ROW_SIZE), paramAt(off, r));
      }),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: VOICES,
      originalPatternCount: positionCount,
      originalInstrumentCount: t.vseqCount,
    },
  }));

  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, t.vseqCount) }, (_, i) => mcmdInstrument(b, t, i));

  const layout: UADEPatternLayout = {
    formatId: 'mcmd',
    patternDataFileOffset: t.patterns,
    bytesPerCell: ROW_SIZE,
    rowsPerPattern,
    numChannels: VOICES,
    numPatterns: positionCount,
    moduleSize: buffer.byteLength,
    encodeCell,
    encodeOverStored: true,
    getCellFileOffset: cellOffset,
    playTranspose: (pattern, _row, channel) => playTranspose(pattern, channel),
    playInstrumentTranspose: (pattern, _row, channel) => playInstrumentTranspose(pattern, channel),
    effectPatches: (pattern, row, channel, cell) => {
      // An edited portamento / frequency-sequence value goes to the parameter byte (the info byte of the row before). The flags stay.
      const off = cellOffset(pattern, row, channel);
      if (off < 0) return { patches: [], noteUnchanged: false };
      const stored = b.subarray(off, off + ROW_SIZE);
      const param = paramAt(off, row);
      const shown = decodeAt(pattern, row, channel, stored, param);
      const wanted = [[cell.effTyp, cell.eff], [cell.effTyp2, cell.eff2]];
      const was = [[shown.effTyp, shown.eff], [shown.effTyp2, shown.eff2]];
      for (let i = 0; i < 2; i++) {
        if (was[i][0] !== 0 && wanted[i][0] === was[i][0] && wanted[i][1] !== was[i][1]) {
          return { patches: [[off + 1 - ROW_SIZE + (row === 0 ? t.patternSize : 0), wanted[i][1] & 0xFF]], noteUnchanged: false };
        }
      }
      const unplayable = cell.note !== 0 && (cell.note !== shown.note || cell.instrument !== shown.instrument)
        && typedIndex(pattern, row, channel, cell, stored[0], stored[1]) === null;
      return { patches: [], noteUnchanged: false, refusal: unplayable ? `the MCMD player has no ${noteValueName(cell.note) ?? 'note off'} for this instrument here` : null };
    },
  };

  return {
    name: `${baseName.replace(/\.[^/.]+$/, '')} [MCMD]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: positionCount,
    restartPosition: t.loop - t.first + 1,
    numChannels: VOICES,
    initialSpeed: Math.max(1, t.speed),
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0),
    uadeEditableFileName: filename,
    uadePatternLayout: layout,
  };
}
