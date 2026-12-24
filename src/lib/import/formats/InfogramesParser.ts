/**
 * InfogramesParser.ts — Infogrames (RobHubbard2) Amiga music format native parser
 *
 * The Infogrames music format (also called "RobHubbard2") was used in Amiga games
 * published by Infogrames, including Gobliins, Ween, and Horror Zombies.
 * The format requires an external sample file (e.g. "Gobliins.dum.set").
 *
 * Detection (from UADE Infogrames.asm, CheckFormat routine):
 *   1. u16BE(0) != 0, even (bit 0 == 0)
 *   2. fileSize > u16BE(0)  (the word at 0 is an offset that must be within file)
 *   3. Let off = u16BE(0). At that offset: let rel = u16BE(off + 2).
 *   4. buf[off + rel] == 0  (null terminator at offset+2-relative)
 *   5. buf[off + rel + 1] == 15 (0x0F) — version or tag byte
 *
 * File extension: .dum
 *
 * Two-file format: song data (.dum) + external sample data (.dum.set).
 * Actual audio playback is delegated to UADE.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/infogrames/Infogrames.asm
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeInfogramesCell, decodeInfogramesCell, INFOGRAMES_PERIODS } from '@/engine/uade/encoders/InfogramesEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { samplerInstrumentsOf, type NuadeSongSample } from '@/engine/nuade/nuadeSongSamples';

// ── Binary helpers ─────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is an Infogrames DUM module.
 *
 * Detection mirrors the CheckFormat routine from Infogrames.asm.
 */
export function isInfogramesFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < 4) return false;

  // u16BE(0): non-zero, even (bit 0 clear)
  const headerOff = u16BE(buf, 0);
  if (headerOff === 0) return false;
  if (headerOff & 0x0001) return false; // must be even

  // fileSize must be strictly greater than headerOff
  if (buf.length <= headerOff) return false;

  // Need at least 4 bytes at headerOff for the relative offset read
  if (headerOff + 3 >= buf.length) return false;

  // rel = u16BE(headerOff + 2)
  const rel = u16BE(buf, headerOff + 2);

  // buf[headerOff + rel] must be 0 (null terminator)
  const nullPos = headerOff + rel;
  if (nullPos + 1 >= buf.length) return false;
  if (buf[nullPos] !== 0) return false;

  // buf[headerOff + rel + 1] must be 15 (0x0F) — version tag
  if (buf[nullPos + 1] !== 0x0f) return false;

  return true;
}

// ── Main parser ─────────────────────────────────────────────────────────────

const NUM_CH = 4;
const END_MARK = 0xff;

function s16BE(buf: Uint8Array, off: number): number {
  const v = u16BE(buf, off);
  return v & 0x8000 ? v - 0x10000 : v;
}

/** Ticks per step of the commands 0x80-0x8F (infogrames.c step_counts; 12-15 read past the original table). */
const STEP_COUNTS = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 8, 0, 0, 0];
/** Steps one voice may run before the walk gives up (a track list with no end mark). */
const MAX_STEPS = 1 << 16;
const ROWS_PER_PATTERN = 64;
const CIA_HZ = 709379;
/** ig_module.c: the eagleplayer's timer for known songs (sum of the longs, size), DEFAULT_TIMER for any other. */
const KNOWN_TIMERS: [number, number, number][] = [
  [0x752ab846, 2850, 0x24ff], [0xc0691337, 3634, 0x24ff], [0xe19fe7a1, 4211, 0x24ff], [0x0b0f2eba, 3305, 0x24ff],
  [0xabdff091, 3433, 0x24ff], [0xc55b87e3, 2605, 0x24ff], [0xf8ac972a, 2180, 0x24ff], [0xbff9c6c1, 3234, 0x1b66],
  [0xcd059f22, 3160, 0x24ff], [0x0990733e, 2614, 0x24ff], [0xeb38a5f3, 2183, 0x24ff], [0xb3e5589e, 2179, 0x24ff],
];

function songTimer(buf: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i += 4) {
    sum = (sum + (((buf[i] << 24) | ((buf[i + 1] ?? 0) << 16) | ((buf[i + 2] ?? 0) << 8) | (buf[i + 3] ?? 0)) >>> 0)) >>> 0;
  }
  return KNOWN_TIMERS.find(([c, size]) => c === sum && size === buf.length)?.[2] ?? 0x1a00;
}

/** A note of one voice: its file offset, the step it starts on, the semitones the player adds to it and its instrument (sample + 1, 0 = none yet). */
interface VoiceNote { off: number; step: number; transpose: number; instrument: number }

/**
 * One voice as the replayer walks it (infogrames.c fetch_note/run_command): pattern bytes below 0x80 start a note that
 * lasts the step count in force (0 counts as 256: the uint8 counter wraps); 0x80-0x8F set the step count; 0xA0-0xBF
 * change the voice to sample (byte & 0x1f), which starts with the note read next and stays; 0xE0-0xFE
 * run extended command (byte & 7): 0-2 take an argument byte (0 is the voice's transpose, signed, not added to note
 * byte 0), 3 does nothing, 4-7 stop the voice. 0xFF ends the
 * pattern and the track list moves on; its 0xFF stops the voice (no loop). Returns the notes and the end step.
 */
function walkVoice(buf: Uint8Array, base: number, trackStart: number): { notes: VoiceNote[]; end: number } {
  const notes: VoiceNote[] = [];
  let track = trackStart;
  let at = -1;
  let fromTrack = true;
  let reload = 0;
  let step = 0;
  let transpose = 0;
  let instrument = 0;
  const u8 = (o: number) => (o >= 0 && o < buf.length ? buf[o] : 0);
  for (let guard = 0; guard < MAX_STEPS * 4 && step < MAX_STEPS; guard++) {
    if (fromTrack) {
      fromTrack = false;
      const entry = u8(track++);
      if (entry === END_MARK) break;
      at = base + s16BE(buf, base + 16 + 2 * entry);
      continue;
    }
    const b = u8(at++);
    if (b === END_MARK) { fromTrack = true; continue; }
    if (b < 0x80) { notes.push({ off: at - 1, step, transpose: b ? transpose : 0, instrument }); step += reload || 256; continue; }
    if ((b & 0x40) === 0) { if (b & 0x20) instrument = (b & 0x1f) + 1; else reload = STEP_COUNTS[b & 0x0f]; continue; }
    if ((b & 0x20) === 0) continue;
    const ext = b & 7;
    if (ext >= 4) break;
    if (ext === 0) transpose = (u8(at) << 24) >> 24;
    if (ext <= 2) at++;
  }
  return { notes, end: step };
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * Parse an Infogrames DUM module (layout: third-party/nuade/players/infogrames/ig_module.c). The grid is the replayer's
 * time line: each voice walks its own track list, a note sits on the row of the step it starts on, and one row is the
 * greatest common divisor of every note's step count, `tempo` ticks a step. The replayer reads the first note at tick 0
 * and every later one on the last tick of a step, so audio leads the grid by one tick from the second note on. Only note
 * bytes have a cell: commands take no time. `samples` are the sounds of the external .ins file (nuadeSongSamples); the
 * cell's instrument is the sample the voice is on, shown only, because it comes from an earlier command of the stream.
 */
export function parseInfogramesFile(buffer: ArrayBuffer, filename: string, samples?: (NuadeSongSample | null)[] | null): TrackerSong {
  const buf = new Uint8Array(buffer);
  if (!isInfogramesFormat(buf)) throw new Error('Not an Infogrames module');

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/\.dum$/i, '') || baseName;

  const songCount = Math.max(1, u16BE(buf, 0) >> 1);
  const base = s16BE(buf, (songCount - 1) * 2);
  const tempo = buf[base + 1] || 256;
  const voices = Array.from({ length: NUM_CH }, (_, v) => walkVoice(buf, base, base + s16BE(buf, base + 6 + 2 * v)));
  let unit = 0;
  for (const { notes, end } of voices) notes.forEach((n, i) => { unit = gcd(unit, (notes[i + 1]?.step ?? end) - n.step); });
  unit ||= 1;
  const totalRows = Math.max(1, ...voices.map((v) => Math.ceil(v.end / unit)));
  const positions = Math.ceil(totalRows / ROWS_PER_PATTERN);
  /** File offset of the note byte on each grid row of a voice, -1 for none. */
  const rowOffset = voices.map(({ notes }) => {
    const line = new Int32Array(positions * ROWS_PER_PATTERN).fill(-1);
    for (const n of notes) line[n.step / unit] = n.off;
    return line;
  });
  /** Semitones between the typed and the played note on each grid row of a voice: measured on the period table, which is
   *  no scale past its 96 notes (ranx.dum plays byte 96 with transpose -3). */
  const shift = (n: VoiceNote) => {
    const typed = INFOGRAMES_PERIODS[buf[n.off]], played = INFOGRAMES_PERIODS[(buf[n.off] + n.transpose) & 0xff];
    return typed && played ? periodToGridNote(played) - periodToGridNote(typed) : n.transpose;
  };
  const rowTranspose = voices.map(({ notes }) => new Map(notes.map((n) => [n.step / unit, shift(n)])));

  const rowInstrument = voices.map(({ notes }) => new Map(notes.map((n) => [n.step / unit, n.instrument])));

  const instruments: InstrumentConfig[] = samples?.length ? samplerInstrumentsOf(samples) : [{
    id: 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
  } as InstrumentConfig];

  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const patterns: Pattern[] = Array.from({ length: positions }, (_, k) => ({
    id: `pattern-${k}`,
    name: `Pattern ${k}`,
    length: Math.min(ROWS_PER_PATTERN, totalRows - k * ROWS_PER_PATTERN),
    channels: rowOffset.map((line, c) => ({
      id: `channel-${c}`, name: `Voice ${c + 1}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
      instrumentId: null, color: null,
      rows: Array.from({ length: Math.min(ROWS_PER_PATTERN, totalRows - k * ROWS_PER_PATTERN) }, (_, r) => {
        const off = line[k * ROWS_PER_PATTERN + r];
        return off >= 0
          ? { ...decodeInfogramesCell(buf.subarray(off, off + 1), 0), instrument: rowInstrument[c].get(k * ROWS_PER_PATTERN + r) ?? 0 }
          : { ...empty };
      }),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
      originalChannelCount: NUM_CH, originalPatternCount: positions, originalInstrumentCount: 0,
    },
  }));

  return {
    name: `${moduleName} [Infogrames]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, k) => k),
    songLength: positions,
    restartPosition: 0,
    numChannels: NUM_CH,
    initialSpeed: unit * tempo,
    // A tracker BPM is 2.5 ticks a second; the player ticks at the eagleplayer's CIA timer.
    initialBPM: Math.round((2.5 * CIA_HZ) / songTimer(buf)),
    linearPeriods: false,
    // The player runs on its own interrupt (CIA-A Timer B); Timer A stays 0, so the playhead follows the player's ticks.
    uadePlayerTickGrid: true,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'infogrames',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: ROWS_PER_PATTERN,
      numChannels: NUM_CH,
      numPatterns: positions,
      moduleSize: buffer.byteLength,
      encodeCell: encodeInfogramesCell,
      encodeOverStored: true,
      decodeCell: (b) => decodeInfogramesCell(b, 0),
      getCellFileOffset: (p, r, c) => (r >= 0 && r < ROWS_PER_PATTERN ? rowOffset[c]?.[p * ROWS_PER_PATTERN + r] ?? -1 : -1),
      playTranspose: (p, r, c) => rowTranspose[c]?.get(p * ROWS_PER_PATTERN + r) ?? 0,
      propagateSharedCells: true,
      // The sample belongs to the voice when it plays the byte, not to the byte.
      positionBoundFields: () => ['instrument'],
    } satisfies UADEPatternLayout,
  };
}
