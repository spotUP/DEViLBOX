/**
 * AmComposerParser.ts - AM-Composer 1.2 (Thomas Porschen) modules as an editable step grid over UADE playback.
 *
 * File (big-endian; reference third-party/nuade/players/amcomposer/amcomposer.c):
 *   0x00 "AMC V1.2 REPLAY!"   0x10 word: steps in the song
 *   0x18 8 longs: the note stream of each voice, then the effect stream of each voice
 *   0x48 instruments, 16 bytes each: sample offset (long), length in words, loop offset (long), loop length in words,
 *        4 unused bytes. The instrument table ends where the first note stream starts.
 *   Note stream entry: {step word, instrument byte, volume byte, period word}, sorted by step, closed by
 *   {steps, $FFFF}. Effect stream entry: {step word, command byte, arguments}, sorted and closed the same way:
 *   1 set period {unused byte, period word}, 2 slide {rate byte, delta word, ticks word, start period word},
 *   3 set volume {unused byte, volume word}, 4 arpeggio {ticks byte, 8 period words}, 7 filter {byte}; any other
 *   command has no arguments. The effect streams follow the note streams.
 *
 * Grid: one row per step (the player advances a step every fourth tick), 64 rows per pattern. A cell shows the entry
 * of its step: the note of the period, the instrument byte, the volume byte. AM-Composer stores periods, not notes,
 * and has no play-time transpose, so the typed-note rule (docs/FORMAT_TYPED_NOTE_GRID.md) holds with the constant
 * period mapping of periodNotes.ts. The effect of a step shows in the first effect column (amcEffectCell):
 * set period 3xx (xx = grid note of the period), slide 1xx up / 2xx down (xx = period delta per rate ticks),
 * set volume Cxx, arpeggio 0xy (semitones of the second and third periods over the first; J00 when its periods are
 * not whole semitones 0..15 up, e.g. period 0), filter E0x. Arguments the
 * cell cannot show (slide rate, ticks, start period, the arpeggio's other periods) stay in the loaded entry.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { amComposerEncoder } from '@/engine/uade/encoders/AmComposerEncoder';
import { createSamplerInstrument } from './AmigaUtils';
import { AMC_FX } from './commandStreamEffectGlyphs';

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
/** An effect stream entry; `args` are the bytes after the command byte. */
export interface AmcEffect { step: number; command: number; args: Uint8Array; }

export const AMC_EFFECT_SET_PERIOD = 1;
export const AMC_EFFECT_SLIDE = 2;
export const AMC_EFFECT_SET_VOLUME = 3;
export const AMC_EFFECT_ARPEGGIO = 4;
export const AMC_EFFECT_FILTER = 7;
/** Argument bytes per command (amcomposer.c run_effect); any other command has none. */
export const AMC_EFFECT_ARGS: Record<number, number> = { 1: 3, 2: 7, 3: 3, 4: 17, 7: 1 };

export interface AmcModule {
  steps: number;
  /** File offset of each voice's note stream. */
  noteOffsets: number[];
  /** Byte length of each note stream, terminator included. */
  noteSizes: number[];
  notes: AmcNote[][];
  /** File offset and byte length (terminator included) of each voice's effect stream. */
  effectOffsets: number[];
  effectSizes: number[];
  effects: AmcEffect[][];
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
 * back to back in voice order with the effect streams behind them (the exporter rewrites them as one region).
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
  const effectOffsets = Array.from({ length: AMC_VOICES }, (_, v) => u32(b, AMC_STREAMS_OFFSET + 4 * (AMC_VOICES + v)));
  const effects: AmcEffect[][] = [];
  const effectSizes: number[] = [];
  let end = noteOffsets[AMC_VOICES - 1] + noteSizes[AMC_VOICES - 1];
  for (let v = 0; v < AMC_VOICES; v++) {
    let at = effectOffsets[v];
    if (at !== end) return null;
    const list: AmcEffect[] = [];
    let last = -1;
    for (;;) {
      if (at + 4 > b.length) return null;
      const step = u16(b, at);
      if (step === steps && u16(b, at + 2) === 0xffff) { at += 4; break; }
      const n = AMC_EFFECT_ARGS[b[at + 2]] ?? 0;
      if (step <= last || step >= steps || at + 3 + n > b.length) return null;
      list.push({ step, command: b[at + 2], args: b.slice(at + 3, at + 3 + n) });
      last = step;
      at += 3 + n;
    }
    effects.push(list);
    effectSizes.push(at - effectOffsets[v]);
    end = at;
  }
  return { steps, noteOffsets, noteSizes, notes, effectOffsets, effectSizes, effects, numInstruments: tableBytes / AMC_INSTRUMENT_SIZE };
}

/** What the grid shows for a note entry; the exporter keeps an entry whose cell still reads like this. */
export function amcCell(n: AmcNote): Pick<TrackerCell, 'note' | 'instrument' | 'volume'> {
  return { note: periodToGridNote(n.period), instrument: n.instrument, volume: AMC_VOLUME_BASE + Math.min(64, n.volume) };
}

/** Semitones from period `from` up to period `to`, 0..15. */
export const amcSemitones = (from: number, to: number): number =>
  from > 0 && to > 0 ? Math.max(0, Math.min(15, Math.round(12 * Math.log2(from / to)))) : 0;

/** Grid effect type of an arpeggio the 0xy form cannot hold (its own command-stream id, so help and tooltip name it); the cell reads J00. */
export const AMC_RAW_ARPEGGIO_EFFTYP = AMC_FX.arpeggio;

/**
 * The 0xy of an arpeggio, or null when 0xy would misstate it: the eight periods must cycle base, second, third, the
 * base must be a period and the other two whole semitones (within 0.2) 0..15 above it, not all zero. Otherwise
 * (krymini title voice 3: periods 0 and $41F9, which map to no note) the cell shows J00 and the entry stays as loaded.
 */
function arpeggioXY(a: Uint8Array): number | null {
  const p = Array.from({ length: 8 }, (_, i) => u16(a, 1 + 2 * i));
  if (!p[0] || p.some((x, i) => x !== p[i % 3])) return null;
  const steps = [p[1], p[2]].map((x) => (x > 0 ? 12 * Math.log2(p[0] / x) : -1));
  if (steps.some((n) => n < -0.2 || n > 15.2 || Math.abs(n - Math.round(n)) > 0.2)) return null;
  const xy = (Math.round(steps[0]) << 4) | Math.round(steps[1]);
  return xy || null;
}

/** What the grid's first effect column shows for an effect entry; the exporter keeps an entry whose cell still reads like this. */
export function amcEffectCell(e: AmcEffect): Pick<TrackerCell, 'effTyp' | 'eff'> {
  const a = e.args;
  switch (e.command) {
    case AMC_EFFECT_SET_PERIOD: return { effTyp: 0x03, eff: Math.min(0xff, periodToGridNote(u16(a, 1))) };
    case AMC_EFFECT_SLIDE: {
      const delta = (u16(a, 1) << 16) >> 16; // the player subtracts it from the period: positive slides up
      return { effTyp: delta >= 0 ? 0x01 : 0x02, eff: Math.min(0xff, Math.abs(delta)) };
    }
    case AMC_EFFECT_SET_VOLUME: return { effTyp: 0x0c, eff: Math.min(64, u16(a, 1)) };
    case AMC_EFFECT_ARPEGGIO: {
      const xy = arpeggioXY(a);
      return xy === null ? { effTyp: AMC_RAW_ARPEGGIO_EFFTYP, eff: 0 } : { effTyp: 0x00, eff: xy };
    }
    case AMC_EFFECT_FILTER: return { effTyp: 0x0e, eff: a[0] & 0x0f };
    default: return { effTyp: 0, eff: 0 };
  }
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
  m.effects.forEach((list, ch) => {
    for (const e of list) {
      Object.assign(patterns[Math.floor(e.step / AMC_ROWS_PER_PATTERN)].channels[ch].rows[e.step % AMC_ROWS_PER_PATTERN], amcEffectCell(e));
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
    return createSamplerInstrument(i + 1, '', pcm, 64, 8287, loops ? loopStart : 0, loops ? loopStart + loopBytes : 0);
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
