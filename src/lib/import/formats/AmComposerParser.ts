/**
 * AmComposerParser.ts - AM-Composer 1.2 (Thomas Porschen) modules as an editable step grid over UADE playback.
 *
 * File (big-endian; reference third-party/nuade/players/amcomposer/amcomposer.c):
 *   0x00 "AMC V1.2 REPLAY!"   0x10 word: steps in the song
 *   0x18 8 longs: the note stream of each voice, then the effect stream of each voice
 *   0x48 instruments, 16 bytes each: sample offset (long), length in words, loop offset (long), loop length in words,
 *        4 unused bytes. The instrument table ends where the first note stream starts.
 *   Note stream entry: {step word, instrument byte, volume byte, period word}, sorted by step, closed by
 *   {steps, $FFFF}.
 *
 * Grid: one row per step (the player advances a step every fourth tick), 64 rows per pattern. A cell shows the entry
 * of its step: the note of the period, the instrument byte, the volume byte. AM-Composer stores periods, not notes,
 * and has no play-time transpose, so the typed-note rule (docs/FORMAT_TYPED_NOTE_GRID.md) holds with the constant
 * period mapping of periodNotes.ts. Effect streams are not shown; the exporter passes them through.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { amComposerEncoder } from '@/engine/uade/encoders/AmComposerEncoder';
import { createSamplerInstrument } from './AmigaUtils';

const MAGIC = 'AMC V1.2 REPLAY!';
export const AMC_STEPS_OFFSET = 0x10;
export const AMC_STREAMS_OFFSET = 0x18;
export const AMC_INSTRUMENTS_OFFSET = 0x48;
export const AMC_INSTRUMENT_SIZE = 16;
export const AMC_NOTE_ENTRY_SIZE = 6;
export const AMC_ROWS_PER_PATTERN = 64;
export const AMC_VOICES = 4;
/** Volume column: XM set-volume, $10 + level 0..64. */
export const AMC_VOLUME_BASE = 0x10;

export interface AmcNote { step: number; instrument: number; volume: number; period: number; }

export interface AmcModule {
  steps: number;
  /** File offset of each voice's note stream. */
  noteOffsets: number[];
  /** Byte length of each note stream, terminator included. */
  noteSizes: number[];
  notes: AmcNote[][];
  numInstruments: number;
}

const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

export function isAmComposerFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (b.length < AMC_INSTRUMENTS_OFFSET) return false;
  for (let i = 0; i < MAGIC.length; i++) if (b[i] !== MAGIC.charCodeAt(i)) return false;
  return true;
}

/**
 * Read the note streams. Null when the module is not one the grid can hold losslessly: a stream that is not
 * strictly rising by step (the grid has one cell per step), has no terminator, or note streams that are not laid out
 * back to back in voice order (the exporter rewrites them as one region).
 */
export function readAmComposer(b: Uint8Array): AmcModule | null {
  if (!isAmComposerFormat(b)) return null;
  const steps = u16(b, AMC_STEPS_OFFSET);
  const noteOffsets = Array.from({ length: AMC_VOICES }, (_, v) => u32(b, AMC_STREAMS_OFFSET + 4 * v));
  const tableBytes = noteOffsets[0] - AMC_INSTRUMENTS_OFFSET;
  if (steps === 0 || tableBytes < 0 || tableBytes % AMC_INSTRUMENT_SIZE !== 0) return null;
  const notes: AmcNote[][] = [];
  const noteSizes: number[] = [];
  for (let v = 0; v < AMC_VOICES; v++) {
    let at = noteOffsets[v];
    if (v > 0 && at !== noteOffsets[v - 1] + noteSizes[v - 1]) return null;
    const list: AmcNote[] = [];
    let last = -1;
    for (;;) {
      if (at + 4 > b.length) return null;
      const step = u16(b, at);
      if (step === steps && u16(b, at + 2) === 0xffff) { at += 4; break; }
      if (step <= last || step >= steps || at + AMC_NOTE_ENTRY_SIZE > b.length) return null;
      list.push({ step, instrument: b[at + 2], volume: b[at + 3], period: u16(b, at + 4) });
      last = step;
      at += AMC_NOTE_ENTRY_SIZE;
    }
    notes.push(list);
    noteSizes.push(at - noteOffsets[v]);
  }
  return { steps, noteOffsets, noteSizes, notes, numInstruments: tableBytes / AMC_INSTRUMENT_SIZE };
}

/** What the grid shows for a note entry; the exporter keeps an entry whose cell still reads like this. */
export function amcCell(n: AmcNote): Pick<TrackerCell, 'note' | 'instrument' | 'volume'> {
  return { note: periodToGridNote(n.period), instrument: n.instrument, volume: AMC_VOLUME_BASE + Math.min(64, n.volume) };
}

/** Load an AM-Composer module as an editable step grid over UADE playback. Null when the grid cannot hold it. */
export function parseAmComposerFile(buffer: ArrayBuffer, filename: string): TrackerSong | null {
  const b = new Uint8Array(buffer);
  const m = readAmComposer(b);
  if (!m) return null;
  const numPatterns = Math.ceil(m.steps / AMC_ROWS_PER_PATTERN);
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, pi) => {
    const length = Math.min(AMC_ROWS_PER_PATTERN, m.steps - pi * AMC_ROWS_PER_PATTERN);
    return {
      id: `pattern-${pi}`,
      name: `Pattern ${pi}`,
      length,
      channels: Array.from({ length: AMC_VOICES }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false, solo: false, collapsed: false, volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null, color: null,
        rows: Array.from({ length }, (): TrackerCell => ({
          note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
        })),
      })),
    };
  });
  m.notes.forEach((list, ch) => {
    for (const n of list) {
      Object.assign(patterns[Math.floor(n.step / AMC_ROWS_PER_PATTERN)].channels[ch].rows[n.step % AMC_ROWS_PER_PATTERN], amcCell(n));
    }
  });

  const layout: UADEVariablePatternLayout = {
    formatId: 'amComposer',
    numChannels: AMC_VOICES,
    numFilePatterns: AMC_VOICES,
    rowsPerPattern: AMC_ROWS_PER_PATTERN,
    moduleSize: b.length,
    encoder: amComposerEncoder,
    filePatternAddrs: m.noteOffsets,
    filePatternSizes: m.noteSizes,
    // The display is a step grid, not the note streams: no display pattern maps to a file pattern.
    trackMap: patterns.map(() => Array.from({ length: AMC_VOICES }, () => -1)),
    blockRows: m.noteOffsets.map((addr, v) => Array.from(b.subarray(addr, addr + m.noteSizes[v]), (x) => ({
      note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, cutoff: 1, period: x, pan: 0, resonance: 0,
    } as TrackerCell))),
  };

  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, m.numInstruments) }, (_, i) => {
    const rec = AMC_INSTRUMENTS_OFFSET + i * AMC_INSTRUMENT_SIZE;
    const start = i < m.numInstruments ? u32(b, rec) : 0;
    const bytes = i < m.numInstruments ? 2 * u16(b, rec + 4) : 0;
    const pcm = start > 0 && start + bytes <= b.length ? b.subarray(start, start + bytes) : new Uint8Array(0);
    const loopStart = i < m.numInstruments ? u32(b, rec + 6) - start : 0;
    const loopBytes = i < m.numInstruments ? 2 * u16(b, rec + 10) : 0;
    // A loop of one word or less is the player's "no loop".
    const loops = loopBytes > 2 && loopStart >= 0 && loopStart + loopBytes <= pcm.length;
    return createSamplerInstrument(i + 1, `Sample ${i + 1}`, pcm, 64, 8287, loops ? loopStart : 0, loops ? loopStart + loopBytes : 0);
  });

  const moduleName = (filename.split('/').pop() ?? filename).replace(/^amc\./i, '').replace(/\.amc$/i, '');
  const songPositions = patterns.map((_, i) => i);
  return {
    name: `${moduleName} [AM-Composer]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels: AMC_VOICES,
    initialSpeed: 4,
    initialBPM: 125,
    linearPeriods: false,
    uadePlayerTickGrid: true,
    uadeVariableLayout: layout,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
  } as TrackerSong;
}
