/**
 * Quartet ST (qts.* / modland *.4v): the tracker grid is the song's four voice streams as the player reads them, every
 * cell one stored record that an edit writes over (quartetStLayout), plus real sampler instruments from the companion
 * SMP.<song> / SMP.set file.
 *
 * Every byte meaning below is read from the UADE player
 * third-party/uade-3.05/amigasrc/players/wanted_team/QuartetST/Quartet ST_v1.asm:
 *
 * - Song header, 16 bytes. Word +4 is the row step (all durations are multiples of it, same as Quartet PSG).
 *   Word +14 is the player speed (`move.w 14(A0)` in InitSound): non-zero = interrupt rate in Hz,
 *   zero = 200 Hz. Play (lbC00DB86 dispatcher) runs one tick per interrupt.
 * - Four voice streams back to back: voice 0 at +16, each next one right after the previous voice's 'F'
 *   record (lbC00DDB8 / lbC00DE0A).
 * - 12-byte records, command word first:
 *     'P' +2 duration, +4 frequency long: note with retrigger, plays the current sample.
 *     'R' +2 duration: rest.
 *     'S' +2 duration, +4 target long, +8 rate long: slide to target, no retrigger (lbC00DB44).
 *     'V' +8 long: byte offset into the 20-long sample table (sample = value / 4), no time (lbC00DD72).
 *     'l' loop start; 'L' +8 word count, body runs count + 1 times (lbC00DC52); 'F' back to stream start. The loop
 *     stack is not reset at 'F'; an 'L' that jumps through an empty stack entry, like any other command word, stops the voice.
 * - Pitch: Paula period = 3579545 / (freq >> 3) (lbC00DE66), so the grid note is periodToGridNote(period).
 *
 * Grid cell: 'P' = note and the instrument its 'V' selected; 'S' = the target note, that instrument and the slide speed as
 * two effects (high and low byte, signed); 'R' = note off. The other rows hold the record above and store nothing.
 * - No per-note volume: only the global left/right volume.
 *
 * SMP file (lbC00DD72 / sample init): byte 1 - 1 = sample count; names are 7-byte entries from offset 2;
 * 20 offset longs at 0x8E (relative to the SMP start, 0 = none). Each sample has an 8-byte header at that
 * offset: word +0 loop length in bytes (negative = no loop, loop start = length - loop length),
 * word +4 length in bytes, word +6 'WT' once converted. PCM follows, unsigned (the player subtracts 0x80).
 */
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { createSamplerInstrument } from './AmigaUtils';
import { JO_NOTE_OFF, JO_ROWS_PER_PATTERN, joEffectsOf, joEmptyCell, joInstrumentRefusal, joLayout, joPatterns, joSetEffects, type JoEdit } from './jesperOlsenCells';
import { QST_FX } from './quartetStEffectGlyphs';

export const QUARTET_ST_ROWS_PER_PATTERN = JO_ROWS_PER_PATTERN;
export const QUARTET_ST_VOICES = 4;
const REC = 12;
const MAX_ROWS = 200000;
const MAX_STEPS = 2000000;
const SAMPLE_SLOTS = 20;
/** Paula clock the player divides by (0x369E99, lbC00DE66). */
const PAULA_CLOCK = 0x369e99;
/** Sample rate that makes the grid's C-2 (period 428) play a sample at its stored pitch. */
const GRID_SAMPLE_RATE = 8363;

const CMD = { P: 0x50, R: 0x52, S: 0x53, V: 0x56, LOOP_START: 0x6c, LOOP_END: 0x4c, F: 0x46 } as const;

const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const s16 = (b: Uint8Array, o: number): number => { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; };
const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];

/** Player frequency long to grid note (period = 3579545 / (freq >> 3)). */
export function quartetStFreqToNote(freq: number): number {
  const div = freq >>> 3;
  if (div <= 0 || div > 0xffff) return 0;
  return periodToGridNote(Math.floor(PAULA_CLOCK / div));
}

/** Grid note of frequency $10000. */
const NOTE_AT_64K = 25;
/**
 * The editor's frequency longs: 65536 * 2^(k / 12) rounded down, but for these k. Read from all P and S records of the
 * 563 songs of public/data/songs/quartet-st, which hold these values and no others (k = -21..28).
 */
const EDITOR_FREQ: Readonly<Record<number, number>> = {
  8: 0x1965e, 15: 0x260de, 18: 0x2d412, 20: 0x32cbc, 21: 0x35d12, 22: 0x39046, 25: 0x43ce2, 27: 0x4c1bc,
};

/** The frequency long the editor stores k semitones above $10000 (Quartet PSG songs hold the same values). */
export const quartetEditorFreq = (k: number): number => EDITOR_FREQ[k] ?? Math.floor(65536 * 2 ** (k / 12));

/** The frequency long the editor stores for a grid note, or null when the player has no pitch for it. */
export function quartetStNoteToFreq(note: number): number | null {
  const freq = quartetEditorFreq(note - NOTE_AT_64K);
  return quartetStFreqToNote(freq) === note ? freq : null;
}

/** Voice stream spans: voice 0 at +16, each next voice right after the previous 'F'. */
export function quartetStVoiceSpans(buf: Uint8Array): Array<{ start: number; end: number }> | null {
  const spans: Array<{ start: number; end: number }> = [];
  let p = 16;
  for (let v = 0; v < QUARTET_ST_VOICES; v++) {
    const start = p;
    while (p + REC <= buf.length && u16(buf, p) !== CMD.F) p += REC;
    if (p + REC > buf.length) return null;
    p += REC;
    spans.push({ start, end: p });
  }
  return spans;
}

/** The 'P' / 'S' / 'R' record a grid row reads and the 'V' record in force there; `bytes`: what an edit puts over the file's. */
export interface QuartetStRead { offset: number; vOffset: number | null; bytes?: ReadonlyMap<number, number> }

export interface QuartetStGrid {
  patterns: Pattern[];
  /** ticks per row (song header word +4) */
  step: number;
  /** player interrupt rate in Hz (header word +14, 0 = 200) */
  tickHz: number;
  rows: number;
  /** ticks of the longest voice pass */
  ticks: number;
  /** sample slots (0-based) the song selects with V */
  usedSamples: number[];
  /** per voice and row: the record that starts there; undefined where the voice holds the one above */
  reads: Array<Array<QuartetStRead | undefined>>;
}

/** 0-based sample slot of a 'V' record's offset long, or null outside the player's table. */
const slotOf = (offsetLong: number): number | null => (offsetLong < SAMPLE_SLOTS * 4 ? offsetLong >>> 2 : null);

function quartetStCell(buf: Uint8Array, read: QuartetStRead): TrackerCell {
  const byte = (o: number): number => read.bytes?.get(o) ?? buf[o];
  const long = (o: number): number => u32(Uint8Array.of(byte(o), byte(o + 1), byte(o + 2), byte(o + 3)), 0);
  const cell = joEmptyCell();
  const cmd = byte(read.offset + 1);
  if (cmd === CMD.R) { cell.note = JO_NOTE_OFF; return cell; }
  const slot = read.vOffset === null ? null : slotOf(long(read.vOffset + 8));
  cell.note = quartetStFreqToNote(long(read.offset + 4));
  cell.instrument = slot === null ? 0 : slot + 1;
  if (cmd === CMD.S) joSetEffects(cell, [[QST_FX.slideHigh, byte(read.offset + 10)], [QST_FX.slideLow, byte(read.offset + 11)]]);
  return cell;
}

export function buildQuartetStGrid(buf: Uint8Array, sourceFile: string): QuartetStGrid | null {
  if (buf.length < 16 + REC * QUARTET_ST_VOICES) return null;
  const spans = quartetStVoiceSpans(buf);
  if (!spans) return null;
  const step = Math.max(1, u16(buf, 4));
  const speed = u16(buf, 14);
  const tickHz = speed > 0 ? speed : 200;
  const reads: QuartetStGrid['reads'] = spans.map(() => []);
  // The 'V' in force and the loop stack (entry: the record after 'l' and the passes left) outlive 'F', as in the player.
  const voices = spans.map(() => ({ vOffset: null as number | null, depth: 0, stack: new Map<number, { at: number; left: number }>(), stopped: false }));

  // One pass of a voice stream from tick t0, up to 'F' or tick `until`; returns the tick it ends on.
  const runPass = (v: number, t0: number, until: number): number => {
    const voice = voices[v];
    let t = t0, p = spans[v].start, steps = 0;
    while (steps++ < MAX_STEPS && t < until) {
      const cmd = u16(buf, p);
      if (cmd === CMD.F) return t;
      if (cmd === CMD.LOOP_START) { voice.stack.set(++voice.depth, { at: p + REC, left: 0 }); p += REC; continue; }
      if (cmd === CMD.LOOP_END) {
        const top = voice.stack.get(voice.depth);
        const left = (top?.left || u16(buf, p + 8) + 1) - 1;
        if (left === 0) { voice.depth--; p += REC; continue; }
        if (!top) break;
        top.left = left; p = top.at; continue;
      }
      if (cmd === CMD.V) { voice.vOffset = p; p += REC; continue; }
      if (cmd !== CMD.P && cmd !== CMD.S && cmd !== CMD.R) break;
      // shortcut: a second record inside one row has no cell (2 of 563 songs), upgrade with a finer row step if one matters
      reads[v][Math.floor(t / step)] ??= { offset: p, vOffset: voice.vOffset };
      t += u16(buf, p + 2);
      p += REC;
    }
    voice.stopped = t < until;
    return t;
  };

  const limit = MAX_ROWS * step;
  const passLen = spans.map((_, v) => runPass(v, 0, limit));
  // A voice without any 'P' is replaced by the player's built-in silent stream (lbC00D97C): it never sets the length.
  const sounding = passLen.filter((_, v) => {
    for (let p = spans[v].start; p < spans[v].end; p += REC) if (u16(buf, p) === CMD.P) return true;
    return false;
  });
  const ticks = Math.max(step, ...(sounding.length > 0 ? sounding : passLen));
  // 'F' restarts the voice's own stream, so shorter voices repeat until the longest pass is full
  passLen.forEach((len, v) => {
    let t = len;
    while (!voices[v].stopped && t < ticks) { const e = runPass(v, t, ticks); if (e <= t) break; t = e; }
  });

  const rows = Math.min(MAX_ROWS, Math.ceil(ticks / step));
  const used = new Set<number>();
  const cellAt = (row: number, v: number): TrackerCell => {
    const read = reads[v][row];
    if (!read) return joEmptyCell();
    const cell = quartetStCell(buf, read);
    if (cell.instrument) used.add(cell.instrument - 1);
    return cell;
  };
  const patterns = joPatterns(rows, cellAt, {
    sourceFormat: 'MOD', sourceFile, importedAt: new Date().toISOString(),
    originalChannelCount: QUARTET_ST_VOICES, originalPatternCount: Math.ceil(rows / QUARTET_ST_ROWS_PER_PATTERN),
    originalInstrumentCount: SAMPLE_SLOTS,
  });
  return { patterns, step, tickHz, rows, ticks, usedSamples: [...used].sort((a, b) => a - b), reads };
}

/**
 * What a cell writes over its record: the command word's low byte, the frequency long, the slide speed long and the sample
 * offset of the 'V' in force (one 'V' serves every note under it). A record is never moved, so the timing stays.
 */
function quartetStEdit(buf: Uint8Array, read: QuartetStRead, cell: TrackerCell, playable: (instrument: number) => boolean): JoEdit {
  const { offset, vOffset } = read;
  const was = quartetStCell(buf, read);
  const patches: Array<[number, number]> = [];
  const refuse = (refusal: string): JoEdit => ({ patches: [], refusal });
  const write = (at: number, ...bytes: number[]): void => bytes.forEach((b, i) => { if (buf[at + i] !== b) patches.push([at + i, b]); });
  const long = (at: number, value: number): void => write(at, (value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);

  const effects = joEffectsOf(cell);
  const types = effects.map(([t]) => t);
  if (types.some((t) => t !== QST_FX.slideHigh && t !== QST_FX.slideLow) || new Set(types).size !== types.length) return refuse('the format has no effect but the slide speed (I and J)');
  if (effects.some(([, v]) => v < 0 || v > 0xff)) return refuse('an effect value is one byte');
  const slot = vOffset === null ? null : slotOf(u32(buf, vOffset + 8));
  const governing = slot === null ? 0 : slot + 1;

  if (cell.note !== was.note && cell.note && cell.note !== JO_NOTE_OFF && !isPitchedNote(cell.note)) return refuse('the format has notes and note off only');
  if (cell.note !== was.note ? !isPitchedNote(cell.note) : was.note === JO_NOTE_OFF) {
    // The instrument and slide of the note that stood here may stay in the cell: Delete and note off leave them.
    if (cell.instrument && cell.instrument !== governing) return refuse('a rest has no instrument');
    const old = joEffectsOf(was);
    if (effects.some(([t, v]) => !old.some(([ot, ov]) => ot === t && ov === v))) return refuse('a rest cannot slide; type a note first');
    write(offset + 1, CMD.R);
    return { patches, refusal: null };
  }
  if (cell.note !== was.note) {
    const freq = quartetStNoteToFreq(cell.note);
    if (freq === null) return refuse('the player has no pitch for this note');
    long(offset + 4, freq);
  }
  if (cell.instrument || was.instrument) {
    if (governing === 0) return refuse('the song selects no instrument before this note and has no room for one');
    const refusal = joInstrumentRefusal(cell.instrument, governing, playable);
    if (refusal) return refuse(refusal);
    if (cell.instrument !== governing) long(vOffset! + 8, (cell.instrument - 1) * 4);
  }
  if (effects.length === 0) { write(offset + 1, CMD.P); return { patches, refusal: null }; }
  const part = (type: number): number => effects.find(([t]) => t === type)?.[1] ?? 0;
  const rate = (part(QST_FX.slideHigh) << 8) | part(QST_FX.slideLow);
  if (buf[offset + 1] !== CMD.S || rate !== u16(buf, offset + 10)) long(offset + 8, (rate << 16) >> 16);
  write(offset + 1, CMD.S);
  return { patches, refusal: null };
}

/** The grid as a layout: each cell is written over its stored record. `samples`: the slots the sample file fills, null when it is missing. */
export function quartetStLayout(buf: Uint8Array, grid: QuartetStGrid, samples: ReadonlySet<number> | null): UADEPatternLayout {
  const playable = (instrument: number): boolean => instrument >= 1 && instrument <= SAMPLE_SLOTS && (samples?.has(instrument - 1) ?? true);
  const long = (o: number): number[] => [o, o + 1, o + 2, o + 3];
  return joLayout<QuartetStRead>({
    formatId: 'quartetSt',
    numPatterns: grid.patterns.length,
    moduleSize: buf.length,
    gridRows: grid.rows,
    rowAt: (row, ch) => (row < grid.rows ? grid.reads[ch]?.[row] : undefined),
    noteAt: (read) => read.offset,
    bytesOf: ({ offset, vOffset }) => [offset + 1, ...long(offset + 4), ...long(offset + 8), ...(vOffset === null ? [] : long(vOffset + 8))],
    withBytes: (read, bytes) => ({ ...read, bytes }),
    cell: (read) => quartetStCell(buf, read),
    edit: (read, cell) => quartetStEdit(buf, read, cell, playable),
    transpose: () => 0,
  });
}

export interface QuartetStSample {
  slot: number;
  name: string;
  /** signed 8-bit PCM */
  pcm: Uint8Array;
  loopStart: number;
  loopEnd: number;
}

/** Samples of an SMP file (slots 0 .. byte1 - 2); slots without data are left out. */
export function readQuartetStSamples(smp: Uint8Array): QuartetStSample[] {
  if (smp.length < 0x8e + SAMPLE_SLOTS * 4) return [];
  const count = Math.min(SAMPLE_SLOTS, Math.max(0, smp[1] - 1));
  const out: QuartetStSample[] = [];
  for (let slot = 0; slot < count; slot++) {
    const off = u32(smp, 0x8e + slot * 4);
    if (off === 0 || off & 1 || off >= 0x80000000 || off + 8 > smp.length) continue;
    const len = Math.min(u16(smp, off + 4) & ~1, smp.length - off - 8);
    if (len <= 0) continue;
    const converted = smp[off + 6] === 0x57 && smp[off + 7] === 0x54; // 'WT': already signed
    const pcm = smp.slice(off + 8, off + 8 + len);
    if (!converted) for (let i = 0; i < pcm.length; i++) pcm[i] ^= 0x80;
    const loopLen = s16(smp, off);
    const loopStart = loopLen > 0 && loopLen <= len ? len - loopLen : 0;
    const loopEnd = loopLen > 0 && loopLen <= len ? len : 0;
    const raw = String.fromCharCode(...smp.subarray(2 + slot * 7, 2 + slot * 7 + 7));
    const name = raw.replace(/[^\x20-\x7e]/g, '').trim();
    out.push({ slot, name, pcm, loopStart, loopEnd });
  }
  return out;
}

/**
 * Instruments for the grid: instrument number = sample slot + 1. Real samples when the SMP file is
 * given; otherwise empty named placeholders so the grid's instrument numbers still resolve.
 */
export function buildQuartetStInstruments(grid: QuartetStGrid, smp: Uint8Array | null): InstrumentConfig[] {
  const samples = smp ? readQuartetStSamples(smp) : [];
  const bySlot = new Map(samples.map(s => [s.slot, s]));
  const slots = new Set<number>([...samples.map(s => s.slot), ...grid.usedSamples]);
  return [...slots].sort((a, b) => a - b).map(slot => {
    const s = bySlot.get(slot);
    return s
      ? createSamplerInstrument(slot + 1, s.name, s.pcm, 64, GRID_SAMPLE_RATE, s.loopStart, s.loopEnd)
      : createSamplerInstrument(slot + 1, '', new Uint8Array(2), 64, GRID_SAMPLE_RATE, 0, 0);
  });
}
