/**
 * RichardJosephParser.ts — Richard Joseph Player (.rjp / .sng + .ins) native parser
 *
 * Richard Joseph Player is a 4-channel Amiga music format created by Richard Joseph
 * and Andi Smithers (1992–93). It is a two-file format:
 *   - Song data:   `RJP.name`  or  `name.SNG`
 *   - Sample data: `SMP.name`  or  `name.INS`  or  `SMP.set` (James Pond 2 AGA)
 *
 * Binary layout of song data file (interleaved [size][data] chunks):
 *   [0..2]   "RJP" magic bytes (0x52, 0x4A, 0x50)
 *   [3]      version byte
 *   [4..7]   "SMOD" tag (0x53, 0x4D, 0x4F, 0x44) — present in pre-patched files
 *   [8..]    7 interleaved chunks: [u32BE size][size bytes data]
 *            Chunk 0: Sample descriptors (32 bytes each)
 *            Chunk 1: Instrument envelope/wavetable data
 *            Chunk 2: Subsong table (4 bytes each: 1 byte per channel = step-index)
 *            Chunk 3: Channel/step pointer table (longword offsets into chunk 5)
 *            Chunk 4: Pattern pointer table (longword offsets into chunk 6)
 *            Chunk 5: Step/position data (byte sequences of pattern indices)
 *            Chunk 6: Pattern/track data (variable-length note+command byte stream)
 *
 * Pattern byte stream (third-party/nuade/players/richardjoseph/richardjoseph.c, command = byte & $7F):
 *   $00..$7F  Note: period entry = byte/2 (odd bytes play no period); ends the row
 *   $80       Next pattern in the step list (row length resets to 1)
 *   $81 / $88 Release; ends the row
 *   $82       Speed (1 byte)      $83  Row length (1 byte)   $84  Instrument (1 byte)
 *   $85       Volume (2 bytes)    $86  Slide (5 bytes)       $87  End of row (no note)
 *   above $88 stops the voice
 *
 * A row lasts rowLength x speed ticks (0 counts as 256), per voice. Voices step through their
 * lists independently, so the grid is one shared tick timeline: a grid row is one speed count
 * (the gcd of all row tick counts when that is coarser) and every voice is placed by its tick
 * (docs/FORMAT_COMMAND_STREAM_GRID.md, stepRowClock.ts: 1 grid row = speed ticks).
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/RichardJosephPlayer/
 *   src/Richard Joseph Player_v2.asm
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, InstrumentConfig } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { createSamplerInstrument } from './AmigaUtils';

// ── Constants ───────────────────────────────────────────────────────────────

const NUM_CHANNELS = 4;
// ── Binary helpers ─────────────────────────────────────────────────────────

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

/** A blank row inside a held row: the byte that ends the held row, the row length in force, and the counts before the blank row. */
export interface RJPHoldSlot { endAt: number; rowLength: number; counts: number }

/** The layout plus where a typed note is inserted (richardJosephEdits.ts): after a voice's list stops, or inside a held row. */
export interface RJPLayout extends UADEPatternLayout {
  holdSlot: (pattern: number, row: number, channel: number) => RJPHoldSlot | undefined;
  appendSlot: (pattern: number, row: number, channel: number) => { eopAt: number; patOffset: number } | undefined;
}

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Richard Joseph Player song data file.
 *
 * Checks: bytes[0..2] = "RJP", bytes[4..7] = "SMOD"
 */
export function isRJPFormat(buf: Uint8Array): boolean {
  if (buf.length < 16) return false;
  if (buf[0] !== 0x52 || buf[1] !== 0x4a || buf[2] !== 0x50) return false;
  if (buf[4] !== 0x53 || buf[5] !== 0x4d || buf[6] !== 0x4f || buf[7] !== 0x44) return false;
  return true;
}

// ── Chunk parsing ──────────────────────────────────────────────────────────

interface RJPChunks {
  sampleDescs: { offset: number; size: number };    // chunk 0
  envelopes: { offset: number; size: number };       // chunk 1
  subsongs: { offset: number; size: number };        // chunk 2
  stepPtrs: { offset: number; size: number };        // chunk 3
  patternPtrs: { offset: number; size: number };     // chunk 4
  stepData: { offset: number; size: number };        // chunk 5
  patternData: { offset: number; size: number };     // chunk 6
}

export function parseChunks(buf: Uint8Array): RJPChunks | null {
  if (buf.length < 36) return null;

  let off = 8;
  const chunks: { offset: number; size: number }[] = [];

  for (let i = 0; i < 7; i++) {
    if (off + 4 > buf.length) return null;
    const size = u32BE(buf, off);
    const dataOff = off + 4;
    if (dataOff + size > buf.length) return null;
    chunks.push({ offset: dataOff, size });
    off = dataOff + size;
  }

  return {
    sampleDescs: chunks[0],
    envelopes: chunks[1],
    subsongs: chunks[2],
    stepPtrs: chunks[3],
    patternPtrs: chunks[4],
    stepData: chunks[5],
    patternData: chunks[6],
  };
}

// ── Notes and row decoding (third-party/nuade/players/richardjoseph/richardjoseph.c) ─────────────────────────────

/** The period table's entries: three octaves, each from its B down to its C; the first octave's C is C-1 (856). */
const PERIOD_ENTRIES = 36;
const NOTE_OFF = 97;
const CMD_RELEASE = 0x81; // the envelope releases; ends the row
const CMD_END_ROW = 0x87; // ends the row
const START_SPEED = 6;
const ROWS_PER_PATTERN = 64;
const MAX_GRID_ROWS = 256 * ROWS_PER_PATTERN;
const MAX_ROW_STEPS = 65536; // commands one row may take (the replayer's bound)

/** XM note of an RJP note byte, or 0: the byte indexes the period table in bytes, odd bytes play no period (note_to_semitone + 1). */
function rjpNoteToXM(byte: number): number {
  const entry = byte >> 1;
  if ((byte & 1) !== 0 || entry >= PERIOD_ENTRIES) return 0;
  return (1 + Math.floor(entry / 12)) * 12 + (11 - (entry % 12)) + 1;
}

/** The RJP note byte that plays an XM note, or -1 (the inverse of rjpNoteToXM). */
export function rjpNoteByte(xmNote: number): number {
  const semitone = xmNote - 1;
  const octave = Math.floor(semitone / 12) - 1;
  if (semitone < 0 || octave < 0 || octave > 2) return -1;
  return (octave * 12 + 11 - (semitone % 12)) * 2;
}

/** One sequencer row of a voice: where it starts and how long it holds, in ticks, and the byte that ends it (-1 none). */
interface RJPRow { tick: number; ticks: number; speed: number; rowLength: number; cell: TrackerCell; offset: number }
interface RJPVoice {
  rows: RJPRow[];
  /** Ticks to the first time the voice's pattern list wraps or stops. */
  passTicks: number;
  /** The voice's list stops: the tick it falls silent, and the end-of-pattern byte a new last note goes before. */
  end?: { tick: number; eopAt: number; patOffset: number };
}

/**
 * Walk one voice as the replayer runs it (read_row / run_command / next_pattern): a row is the commands up to a note,
 * a release or an end-of-row, and holds row_length counts of `speed` ticks (both per voice; row_length goes back to 1
 * at each pattern, 0 counts as 256). Stops at `limit` ticks, when the list stops, or with `toWrap` at its first wrap.
 */
function walkVoice(buf: Uint8Array, c: RJPChunks, sequence: number, limit: number, toWrap: boolean): RJPVoice {
  const at8 = (o: number): number => buf[o] ?? 0;
  const sequenceStart = (s: number): number => c.stepData.offset + u32BE(buf, c.stepPtrs.offset + s * 4);
  const patternPtr = (p: number): number => u32BE(buf, c.patternPtrs.offset + p * 4);
  const rows: RJPRow[] = [];
  let list = sequenceStart(sequence);
  let patOffset = patternPtr(at8(list++));
  let pos = c.patternData.offset + patOffset;
  let speed = START_SPEED, rowLength = 1, tick = 0;
  let end: RJPVoice['end'];
  while (tick < limit && rows.length < MAX_GRID_ROWS) {
    const cell: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    let offset = -1, stop = false, slide = false;
    for (let step = 0; step < MAX_ROW_STEPS; step++) {
      if (pos >= buf.length) { stop = true; break; }
      const at = pos, b = buf[pos++];
      if (b < 0x80) { cell.note = rjpNoteToXM(b); offset = at; break; }
      const cmd = b & 0x7f;
      if (cmd === 1 || cmd === 8) { cell.note = NOTE_OFF; offset = at; break; } // 8: the jump table is one short, it lands on release
      if (cmd === 7) { offset = at; break; }
      if (cmd === 2) { speed = at8(pos++); cell.effTyp = 0x0f; cell.eff = speed; }
      else if (cmd === 3) rowLength = at8(pos++);
      else if (cmd === 4) { const n = at8(pos++); if (n !== 0) cell.instrument = n; }
      else if (cmd === 5) pos += 2;
      else if (cmd === 6) { pos += 5; slide = true; }
      else if (cmd === 0) {
        // The pattern ends: the list's next entry; a 0 entry is its end (then 0 stop, a distance back, or a jump).
        rowLength = 1;
        const eopAt = at, fromPat = patOffset;
        let found = false;
        for (let k = 0; k < MAX_ROW_STEPS && !found && !stop; k++) {
          const p = at8(list++);
          if (p !== 0) { patOffset = patternPtr(p); pos = c.patternData.offset + patOffset; found = true; break; }
          if (toWrap) return { rows, passTicks: tick };
          const next = at8(list);
          if (next === 0) { stop = true; end = { tick, eopAt, patOffset: fromPat }; }
          else if (next < 0x80) list -= next;
          else list = sequenceStart(at8(list + 1));
        }
        if (!found) { stop = true; break; }
      } else { stop = true; break; } // a command above 8 stops the voice
    }
    if (stop || offset < 0) break;
    if (slide && cell.effTyp === 0) { cell.effTyp = 0x03; cell.eff = 0x20; }
    const ticks = (rowLength || 256) * (speed || 256);
    rows.push({ tick, ticks, speed: speed || 256, rowLength: rowLength || 256, cell, offset });
    tick += ticks;
  }
  return { rows, passTicks: tick, end };
}

// ── Main parser ────────────────────────────────────────────────────────────

export async function parseRJPFile(
  buffer: ArrayBuffer,
  filename: string,
  companionFiles?: Map<string, ArrayBuffer>,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);

  if (!isRJPFormat(buf)) {
    throw new Error('Not a Richard Joseph Player module');
  }

  const version = buf[3];

  const chunks = parseChunks(buf);
  if (!chunks) {
    throw new Error('Failed to parse RJP chunk structure');
  }

  // ── Module name ──────────────────────────────────────────────────────────

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName =
    baseName.replace(/^rjp\./i, '').replace(/\.(sng|rjp)$/i, '') || baseName;

  // ── Sample descriptors (chunk 0) ─────────────────────────────────────────

  const numSamples = Math.min(chunks.sampleDescs.size >>> 5, 256);

  // ── Sample extraction from companion SMP/INS file ────────────────────────

  let smpBuf: Uint8Array | null = null;
  if (companionFiles) {
    // Try to find companion: SMP.name, name.ins, SMP.set
    const songBase = baseName.replace(/^rjp\./i, '').replace(/\.(sng|rjp)$/i, '');
    const candidates = [
      `SMP.${songBase}`,
      `smp.${songBase}`,
      `${songBase}.ins`,
      `${songBase}.INS`,
      'SMP.set',
      'smp.set',
    ];
    for (const cand of candidates) {
      for (const [key, val] of companionFiles) {
        const keyBase = key.split('/').pop() ?? key;
        if (keyBase.toLowerCase() === cand.toLowerCase()) {
          smpBuf = new Uint8Array(val);
          break;
        }
      }
      if (smpBuf) break;
    }
  }

  // ── Instruments ──────────────────────────────────────────────────────────

  const instruments: InstrumentConfig[] = [];

  for (let i = 0; i < numSamples; i++) {
    const descBase = chunks.sampleDescs.offset + i * 32;
    if (descBase + 32 > buf.length) break;

    const smpOffset = u32BE(buf, descBase);         // +0: sample data offset in SMP file
    // Layout as the replayer reads it (third-party/nuade/players/richardjoseph/rjp_module.c rjp_read_instrument):
    // Paula plays the attack once, then repeats the loop; a loop of 1 word or less is the driver's silence.
    const attackOffW = u16BE(buf, descBase + 16);   // +16: attack offset in words
    const attackW = u16BE(buf, descBase + 18);      // +18: attack length in words
    const loopOffW = u16BE(buf, descBase + 20);     // +20: loop offset in words (from the sample start, not the attack)
    const loopLenW = u16BE(buf, descBase + 22);     // +22: loop length in words (1 = no loop)

    const hasLoop = loopLenW > 1;
    const attackBytes = attackW * 2;
    const loopBytes = hasLoop ? loopLenW * 2 : 0;
    // The instrument PCM is attack then loop, the order Paula plays them (the loop may lie before or inside the attack).
    const loopStart = hasLoop ? attackBytes : 0;
    const loopEnd = loopStart + loopBytes;
    const lengthBytes = attackBytes + loopBytes;

    // The sample file's first long is not sample data; all sample offsets count from after it (RJP_SAMPLE_BASE).
    const SAMPLE_HEADER_BYTES = 4;
    const attackAt = smpOffset + SAMPLE_HEADER_BYTES + attackOffW * 2;
    const loopAt = smpOffset + SAMPLE_HEADER_BYTES + loopOffW * 2;
    if (smpBuf && attackAt + attackBytes <= smpBuf.length && loopAt + loopBytes <= smpBuf.length && lengthBytes > 2) {
      const pcm = new Uint8Array(lengthBytes);
      pcm.set(smpBuf.subarray(attackAt, attackAt + attackBytes), 0);
      pcm.set(smpBuf.subarray(loopAt, loopAt + loopBytes), attackBytes);
      instruments.push(
        createSamplerInstrument(
          i + 1,
          '',
          pcm,
          64, // full volume
          8287, // Amiga C-3 rate
          loopStart,
          loopEnd,
        ),
      );
    } else {
      // Placeholder instrument
      instruments.push({
        id: i + 1,
        name: '',
        type: 'synth' as const,
        synthType: 'Synth' as const,
        effects: [],
        volume: 0,
        pan: 0,
        metadata: {
          rjpSample: {
            loopStart,
            loopSize: loopBytes,
            hasLoop,
            lengthBytes,
          },
        },
      } as InstrumentConfig);
    }
  }

  if (instruments.length === 0) {
    instruments.push({
      id: 1,
      name: '',
      type: 'synth' as const,
      synthType: 'Synth' as const,
      effects: [],
      volume: 0,
      pan: 0,
    } as InstrumentConfig);
  }

  // ── Subsong table (chunk 2) ──────────────────────────────────────────────

  const numSubsongs = Math.min(chunks.subsongs.size >>> 2, 256);

  // ── Parse subsong 0 (default) ────────────────────────────────────────────

  const patterns: Pattern[] = [];
  const songPositions: number[] = [];

  // File offset map for editing: patternIndex → row → channel → { fileOffset, byteLen }
  let gridTicks = START_SPEED;
  const cellOffsetMap = new Map<string, { fileOffset: number; byteLen: number }>();
  // The first silent row after a voice's list stops: where a new note goes (the end-of-pattern byte it is inserted before).
  const appendMap = new Map<string, { eopAt: number; patOffset: number }>();
  // The blank rows a held row covers, where the hold can be cut for a new note.
  const holdMap = new Map<string, RJPHoldSlot>();

  if (numSubsongs > 0 && chunks.stepPtrs.size >= 4 && chunks.patternPtrs.size >= 4) {
    // Find first non-empty subsong (sequence 0 = voice inactive)
    let selectedSubsong = 0;
    for (let s = 0; s < numSubsongs; s++) {
      const off = chunks.subsongs.offset + s * 4;
      if (buf[off] !== 0 || buf[off + 1] !== 0 || buf[off + 2] !== 0 || buf[off + 3] !== 0) {
        selectedSubsong = s;
        break;
      }
    }
    const numStepPtrs = chunks.stepPtrs.size >>> 2;
    const sequences = Array.from({ length: NUM_CHANNELS }, (_, ch) => buf[chunks.subsongs.offset + selectedSubsong * 4 + ch]);
    const live = (s: number): boolean => s !== 0 && s < numStepPtrs;

    // One shared tick timeline (docs/FORMAT_COMMAND_STREAM_GRID.md section 4): every voice walks its own list, the
    // grid is as long as the longest single pass, shorter voices go round their lists to fill it. A grid row is one
    // count of the smallest speed in force (stepRowClock.ts: 1 grid row = speed ticks), or the
    // gcd of all row tick counts when that is coarser. Every row holds at least its own speed, so no voice starts two
    // rows in one grid row (one byte-exact cell each); a row that starts inside a grid row (the replayer's first rows
    // run at speed 6 before the song's speed command, or a second speed) shows its tick offset as a note delay (EDx).
    // The gcd alone collapsed to 1 tick on those songs (ingame 1: 1 tick/row against speed 5).
    const total = Math.max(1, ...sequences.map((s) => (live(s) ? walkVoice(buf, chunks, s, Infinity, true).passTicks : 0)));
    // One tick past the end: the longest voice reads its stop there (a row starting at `total` falls outside the grid)
    const voices = sequences.map((s) => (live(s) ? walkVoice(buf, chunks, s, total + 1, false) : { rows: [], passTicks: 0 } as RJPVoice));
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const counted = voices.flatMap((v) => v.rows.filter((r) => r.tick < total));
    const exact = counted.reduce((g, r) => gcd(g, r.ticks), 0);
    gridTicks = Math.max(exact, counted.reduce((m, r) => Math.min(m, r.speed), counted.length ? 256 : 0)) || START_SPEED;
    // A voice that stops gets one silent row after its last, where a new note can go (appendMap)
    const gridRows = Math.min(MAX_GRID_ROWS, Math.ceil(total / gridTicks) + (voices.some((v) => v.end) ? 1 : 0));
    const numPatterns = Math.max(1, Math.ceil(gridRows / ROWS_PER_PATTERN));
    const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    // The last pattern ends with the song: rows added to fill it to 64 would be shown as playing time.
    const grid: TrackerCell[][][] = Array.from({ length: numPatterns }, (_, p) =>
      Array.from({ length: NUM_CHANNELS }, () =>
        Array.from({ length: Math.max(1, Math.min(ROWS_PER_PATTERN, gridRows - p * ROWS_PER_PATTERN)) }, emptyCell)));
    const slot = (tick: number): { p: number; row: number } | null => {
      const g = Math.floor(tick / gridTicks);
      return g < gridRows ? { p: Math.floor(g / ROWS_PER_PATTERN), row: g % ROWS_PER_PATTERN } : null;
    };

    voices.forEach((voice, ch) => {
      for (const r of voice.rows) {
        const at = slot(r.tick);
        if (!at || r.tick >= total) break;
        const delay = r.tick % gridTicks;
        // shortcut: EDx holds 15 ticks; a later onset only happens with a speed above 16
        grid[at.p][ch][at.row] = delay > 0 && r.cell.note > 0 ? { ...r.cell, effTyp2: 0x0e, eff2: 0xd0 | Math.min(delay, 15) } : r.cell;
        // The byte that ends the row (note, release or end-of-row) is the cell's one-byte slot for editing
        cellOffsetMap.set(`${at.p}:${at.row}:${ch}`, { fileOffset: r.offset, byteLen: 1 });
        for (let counts = 1; counts < r.rowLength; counts++) {
          const held = slot(r.tick + counts * r.speed);
          if (!held || r.tick + counts * r.speed >= total) break;
          const key = `${held.p}:${held.row}:${ch}`;
          if (!cellOffsetMap.has(key) && !holdMap.has(key)) holdMap.set(key, { endAt: r.offset, rowLength: r.rowLength, counts });
        }
      }
      // A voice whose list stops falls silent: a note on its first silent row goes before its last end-of-pattern byte
      const at = voice.end ? slot(voice.end.tick) : null;
      if (at && voice.end) appendMap.set(`${at.p}:${at.row}:${ch}`, { eopAt: voice.end.eopAt, patOffset: voice.end.patOffset });
    });

    grid.forEach((cells, p) => {
      patterns.push({
        id: `pattern-${p}`,
        name: `Pattern ${p}`,
        length: cells[0].length,
        channels: cells.map((rows, ch) => ({
          id: `channel-${ch}`,
          name: `Channel ${ch + 1}`,
          muted: false,
          solo: false,
          collapsed: false,
          volume: 100,
          pan: ch === 0 || ch === 3 ? -50 : 50,
          instrumentId: null,
          color: null,
          rows,
        })),
        importMetadata: {
          sourceFormat: 'MOD' as const,
          sourceFile: filename,
          importedAt: new Date().toISOString(),
          originalChannelCount: NUM_CHANNELS,
          originalPatternCount: numPatterns,
          originalInstrumentCount: numSamples,
        },
      });
      songPositions.push(p);
    });
  }

  // ── Fallback if no patterns decoded ──────────────────────────────────────

  if (patterns.length === 0) {
    const emptyRows: TrackerCell[] = Array.from({ length: 64 }, () => ({
      note: 0, instrument: 0, volume: 0,
      effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
    }));

    patterns.push({
      id: 'pattern-0',
      name: 'Pattern 0',
      length: 64,
      channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null,
        color: null,
        rows: emptyRows,
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const,
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CHANNELS,
        originalPatternCount: 1,
        originalInstrumentCount: numSamples,
      },
    });
    songPositions.push(0);
  }

  // ── UADE pattern layout for chip RAM editing ─────────────────────────────
  //
  // RJP uses variable-length events, so we use getCellFileOffset with the
  // pre-built offset map rather than a fixed formula.

  const uadePatternLayout: RJPLayout = {
    formatId: 'richardJoseph',
    holdSlot: (pattern, row, channel) => holdMap.get(`${pattern}:${row}:${channel}`),
    appendSlot: (pattern, row, channel) => appendMap.get(`${pattern}:${row}:${channel}`),
    patternDataFileOffset: chunks.patternData.offset,
    bytesPerCell: 1, // the byte that ends the row (commands before it are a prefix)
    rowsPerPattern: patterns[0]?.length ?? 64,
    numChannels: NUM_CHANNELS,
    numPatterns: patterns.length,
    moduleSize: buf.length,
    encodeCell: (cell: TrackerCell): Uint8Array => {
      // One byte ends every row, so an edit keeps the row's length: a note, a release (note-off) or an end-of-row
      // (no note, and a note outside the period table, as before).
      if (cell.note === NOTE_OFF) return new Uint8Array([CMD_RELEASE]);
      const byte = cell.note > 0 ? rjpNoteByte(cell.note) : -1;
      return new Uint8Array([byte < 0 ? CMD_END_ROW : byte]);
    },
    decodeCell: (raw: Uint8Array): TrackerCell => {
      const b = raw[0];
      const note = b < 0x80 ? rjpNoteToXM(b) : (b & 0x7f) === 1 || (b & 0x7f) === 8 ? NOTE_OFF : 0;
      return { note, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    },
    getCellFileOffset: (pattern: number, row: number, channel: number): number => {
      const key = `${pattern}:${row}:${channel}`;
      const entry = cellOffsetMap.get(key);
      return entry?.fileOffset ?? -1;
    },
  };

  return {
    name: `${moduleName} [Richard Joseph v${version}] (${numSamples} smp, ${numSubsongs} sub)`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels: NUM_CHANNELS,
    // The follow maps the player's tick count to grid rows of this many ticks (tickGridFollow songTickGrid)
    initialSpeed: gridTicks,
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout,
  };
}
