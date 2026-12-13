/**
 * DirkBialluchParser.ts - Dirk Bialluch ("tpu.<name>" song + "smp.<name>" samples) as an editable grid over UADE
 * playback. Reference: third-party/nuade/players/dirkbialluch (db_module.c: layout, dirkbialluch.c: sequencer).
 *
 * Song file: "MSNG" + subsong start positions, "MSEQ" + 8 bytes per sequence step (pattern, transpose for each of the
 * four voices), "MPTN" + word count n + n+2 word offsets + pattern data, "MPRG" programs, "MGRV" grooves, "MARP"
 * arpeggios. A pattern is a stream of 3-byte events {code, first, second}; a voice reads events until one ends its
 * sequencer turn and may then skip `wait` further turns.
 *
 * Grid: one pattern per sequence step, one row per sequencer turn, read by running the player's event rules
 * (readDirkBialluch). A cell shows the note the composer typed (12 + note code, so code 1 = C-1, period 856); the
 * step's transpose is layout.playTranspose, never part of the cell (docs/FORMAT_TYPED_NOTE_GRID.md). The instrument
 * column is the program number. The volume column is the volume of a note event that carries one (code $01..$30);
 * a note with a wait (code $41..$70) always plays at 64 and shows none.
 *
 * Every row a voice spends in an event is recorded with that event's file offset (DbCellRef), so the exporter
 * (DirkBialluchExporter.ts) rewrites exactly the events whose cells changed.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { dirkBialluchEncoder } from '@/engine/uade/encoders/DirkBialluchEncoder';
import { createSamplerInstrument } from './AmigaUtils';

export const DB_VOICES = 4;
export const DB_EVENT_BYTES = 3;
/** Grid note of note code 0: code 1 is period 856 = C-1 = grid note 13 (periodNotes.ts). */
export const DB_NOTE_BASE = 12;
export const DB_MAX_NOTE_CODE = 0x30;
/** Volume column: XM set-volume, $10 + level 0..64. */
export const DB_VOLUME_BASE = 0x10;
/** A step that never reaches a next-step, goto or stop event is cut here. */
const MAX_TURNS = 1024;
const MAX_EVENTS_PER_TURN = 2048;
const LAST_SEQUENCE_TAG_OFFSET = 0x204;

export interface DbLayout {
  /** First sequence step (after "MSEQ"). */
  sequence: number;
  steps: number;
  /** The n+2 word offsets of the pattern table, and where they count from. */
  patternTable: number;
  patternEntries: number;
  patternData: number;
  /** Offset of the "MPRG" tag: the end of the pattern data. */
  patternsEnd: number;
  programTable: number;
  programData: number;
  programCount: number;
}

/** Which event a grid cell stands for. */
export type DbCellRef =
  /** The note event (code $01..$30 or $41..$70) at `at` shows in this row. */
  | { kind: 'note'; at: number }
  /** Turn `k` of the event at `at` that carries a wait (k = 0: the turn that read it); `program`: the voice's last one. */
  | { kind: 'hold'; at: number; k: number; program: number }
  /** The voice rests on the idle event at `at`, for the `k`th turn (from 0). The player reads that event again every turn. */
  | { kind: 'idle'; at: number; k: number; program: number };

export interface DbStep {
  rows: number;
  /** False: no voice reaches an end event, so `rows` is where the last event ends. */
  ended: boolean;
  transpose: number[];
  /** [row][voice] */
  cells: Array<Array<Pick<TrackerCell, 'note' | 'instrument' | 'volume'>>>;
  refs: Array<Array<DbCellRef | undefined>>;
}

export interface DbModule {
  layout: DbLayout;
  steps: DbStep[];
  /** Loop event offset -> start of the pattern its target index counts from (-1: more than one). */
  loops: Map<number, number>;
  /** Offsets of the jump-pattern events the song reaches. */
  jumps: Set<number>;
  /** Pattern start -> highest position a voice reached in it (after its last event). */
  extents: Map<number, number>;
}

const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const tagAt = (b: Uint8Array, o: number, tag: string): boolean =>
  o + 4 <= b.length && b[o] === tag.charCodeAt(0) && b[o + 1] === tag.charCodeAt(1) && b[o + 2] === tag.charCodeAt(2) && b[o + 3] === tag.charCodeAt(3);

/** Tags sit at even offsets. 0 when there is none. */
function findTag(b: Uint8Array, from: number, tag: string): number {
  for (let o = from; o + 4 <= b.length; o += 2) if (tagAt(b, o, tag)) return o;
  return 0;
}

export function locateDirkBialluch(b: Uint8Array): DbLayout | null {
  if (!tagAt(b, 0, 'MSNG')) return null;
  let sequenceTag = 0;
  for (let o = 4; o <= LAST_SEQUENCE_TAG_OFFSET && o + 4 <= b.length; o += 2) {
    if (tagAt(b, o, 'MSEQ')) { sequenceTag = o; break; }
    if ((u16(b, o) & 0xf000) !== 0) return null;
  }
  if (sequenceTag < 6) return null;
  const patternsTag = findTag(b, sequenceTag, 'MPTN');
  const programsTag = patternsTag ? findTag(b, patternsTag, 'MPRG') : 0;
  const grooveTag = programsTag ? findTag(b, programsTag, 'MGRV') : 0;
  if (!grooveTag || !findTag(b, grooveTag, 'MARP')) return null;
  const patternEntries = u16(b, patternsTag + 4) + 2;
  const programCount = u16(b, programsTag + 4) + 2;
  return {
    sequence: sequenceTag + 4,
    steps: Math.floor((patternsTag - sequenceTag - 4) / 8),
    patternTable: patternsTag + 6,
    patternEntries,
    patternData: patternsTag + 6 + ((patternEntries * 2) & 0xffff),
    patternsEnd: programsTag,
    programTable: programsTag + 6,
    programData: programsTag + 6 + ((programCount * 2) & 0xffff),
    programCount,
  };
}

export function isDirkBialluchFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  return locateDirkBialluch(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)) !== null;
}

export const dbPatternAddress = (b: Uint8Array, l: DbLayout, pattern: number): number => l.patternData + u16(b, l.patternTable + pattern * 2);

/** True for the events whose turn lasts `wait` + 1 rows; the wait byte is `second` for $80, else `first`. */
export const dbCarriesWait = (code: number): boolean =>
  (code >= 0x41 && code <= 0x70) || code === 0x80 || (code >= 0xa1 && code <= 0xa3) || code === 0xb1;

/** Run every sequence step the way the player does (dirkbialluch.c run_voice_events) and record what each row shows. */
export function readDirkBialluch(b: Uint8Array): DbModule | null {
  const l = locateDirkBialluch(b);
  if (!l || l.steps === 0) return null;
  const loops = new Map<number, number>();
  const jumps = new Set<number>();
  const extents = new Map<number, number>();
  const steps: DbStep[] = [];
  for (let step = 0; step < l.steps; step++) {
    const at0 = l.sequence + step * 8;
    const voices = Array.from({ length: DB_VOICES }, (_, v) => ({
      base: dbPatternAddress(b, l, b[at0 + v * 2]), pos: 0, wait: 0, loop: 0, program: 0,
      held: undefined as { at: number; k: number } | undefined, idle: 0,
    }));
    const out: DbStep = {
      rows: 0, ended: false, cells: [], refs: [],
      transpose: Array.from({ length: DB_VOICES }, (_, v) => (b[at0 + v * 2 + 1] << 24) >> 24),
    };
    let ended = false;
    let lastBusy = 0;
    for (let turn = 0; turn < MAX_TURNS && !ended; turn++) {
      const cells = Array.from({ length: DB_VOICES }, () => ({ note: 0, instrument: 0, volume: 0 }));
      const refs: Array<DbCellRef | undefined> = Array.from({ length: DB_VOICES }, () => undefined);
      for (let v = DB_VOICES - 1; v >= 0; v--) {
        const s = voices[v];
        if (s.wait !== 0) {
          s.wait--;
          if (s.held) { s.held.k++; refs[v] = { kind: 'hold', at: s.held.at, k: s.held.k, program: s.program }; }
          lastBusy = turn;
          continue;
        }
        s.held = undefined;
        let pos = s.pos;
        for (let guard = 0; guard < MAX_EVENTS_PER_TURN; guard++) {
          const at = s.base + pos;
          if (at + DB_EVENT_BYTES > b.length) break;
          const code = b[at], first = b[at + 1], second = b[at + 2];
          const isNote = code >= 0x01 && code <= 0x30;
          const isNoteWait = code >= 0x41 && code <= 0x70;
          const known = isNote || isNoteWait || [0x80, 0x81, 0x82, 0x83, 0x90, 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xb0, 0xb1, 0xb2, 0xc0, 0xd0, 0xf0, 0xf1, 0xfc, 0xfd, 0xfe].includes(code);
          if (!known) { // idle: the voice stays on this event
            // events read before it in this turn run again every turn, so a note put in between would too
            if (pos === s.pos && at < l.patternsEnd) {
              refs[v] = { kind: 'idle', at, k: s.idle++, program: s.program };
              extents.set(s.base, Math.max(extents.get(s.base) ?? 0, pos + 1));
            }
            break;
          }
          lastBusy = turn;
          if (code === 0xfc || code === 0xfd || code === 0xfe) { ended = true; break; }
          let store = false;
          if (code === 0xf0) {
            // -1: reached from two pattern starts, so its target index has no single meaning
            loops.set(at, loops.has(at) && loops.get(at) !== s.base ? -1 : s.base);
            if (s.loop !== 0 && --s.loop === 0) pos += DB_EVENT_BYTES;
            else {
              if (s.loop === 0) s.loop = first;
              pos = (pos & 0xff00) | ((second * DB_EVENT_BYTES) & 0xff);
            }
            store = true;
          } else if (code === 0xf1) {
            jumps.add(at);
            s.base = dbPatternAddress(b, l, second);
            pos = (pos & 0xff00) | ((first * DB_EVENT_BYTES) & 0xff);
            store = true;
          } else {
            pos += DB_EVENT_BYTES;
            extents.set(s.base, Math.max(extents.get(s.base) ?? 0, pos));
            if (isNote || isNoteWait) {
              s.program = second || s.program;
              cells[v] = isNote
                ? { note: DB_NOTE_BASE + code, instrument: second, volume: DB_VOLUME_BASE + Math.min(64, first) }
                : { note: DB_NOTE_BASE + code - 0x40, instrument: second, volume: 0 };
              refs[v] = { kind: 'note', at };
            }
            if (dbCarriesWait(code)) {
              s.wait = code === 0x80 ? second : first;
              s.held = { at, k: 0 };
              refs[v] ??= { kind: 'hold', at, k: 0, program: s.program };
              store = true;
            }
          }
          if (store) { s.pos = pos & 0xff; break; }
        }
      }
      out.cells.push(cells);
      out.refs.push(refs);
    }
    // a step with no end event: keep the rows something happened in
    out.ended = ended;
    out.rows = ended ? out.cells.length : Math.max(1, Math.min(out.cells.length, lastBusy + 1));
    out.cells.length = out.rows;
    out.refs.length = out.rows;
    steps.push(out);
  }
  return { layout: l, steps, loops, jumps, extents };
}

/** The sample a program starts, from the "smp." file (db_module.c db_module_program_pcm). Empty when it has none. */
function programPcm(b: Uint8Array, l: DbLayout, smp: Uint8Array | null, program: number): Uint8Array {
  const none = new Uint8Array(0);
  if (!smp || !tagAt(smp, 0, 'MSMP') || smp.length < 6) return none;
  const sampleCount = u16(smp, 4) + 2;
  const sampleData = 6 + ((sampleCount * 4) & 0xffff);
  const sampleStart = (i: number): number => sampleData + (((smp[6 + i * 4] << 24) | (smp[7 + i * 4] << 16) | (smp[8 + i * 4] << 8) | smp[9 + i * 4]) >>> 0);
  const address = l.programData + u16(b, l.programTable + program * 2) + 4;
  let hasSample = false, hasLength = false, start = 0, bytes = 0;
  for (let i = 0; i < 64 && !hasLength; i++) {
    const at = address + i * 4;
    if (at + 4 > b.length) break;
    const code = b[at], first = b[at + 1], second = b[at + 2], third = b[at + 3];
    const word = (second << 8) | third;
    const known = [0x01, 0x02, 0x03, 0x04, 0x05, 0x10, 0x11, 0x12, 0x20, 0x21, 0x22, 0x30, 0x31, 0x40, 0x41, 0x50, 0x80, 0xb0, 0xc0, 0xf0].includes(code);
    if (!known) break; // end, idle or a request for another program
    if (code === 0x01 || code === 0x04) { hasSample = third < sampleCount; start = hasSample ? sampleStart(third) : 0; }
    else if (code === 0x02) start += word;
    else if (code === 0x05) start -= word;
    else if (code === 0x03) { bytes = (first << 16) | word; hasLength = hasSample && bytes !== 0; }
  }
  if (!hasSample || start < 0 || start >= smp.length) return none;
  if (!hasLength) {
    bytes = smp.length - start;
    for (let n = 0; n < sampleCount; n++) { const other = sampleStart(n); if (other > start && other - start < bytes) bytes = other - start; }
  }
  return smp.subarray(start, Math.min(smp.length, start + bytes));
}

/** The "smp." file of a "tpu." song among the companions, by name (any case). */
function findSamples(filename: string, companionFiles?: Map<string, ArrayBuffer>): Uint8Array | null {
  const base = (filename.split('/').pop() ?? filename).toLowerCase();
  const wanted = base.startsWith('tpu.') ? `smp.${base.slice(4)}` : base.replace(/\.tpu$/, '.smp');
  for (const [key, val] of companionFiles ?? []) {
    if ((key.split('/').pop() ?? key).toLowerCase() === wanted) return new Uint8Array(val);
  }
  return null;
}

/** Load a Dirk Bialluch song as an editable grid over UADE playback. Null when the file is not one. */
export function parseDirkBialluchFile(buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>): TrackerSong | null {
  const b = new Uint8Array(buffer);
  const m = readDirkBialluch(b);
  if (!m) return null;
  const l = m.layout;
  const patterns: Pattern[] = m.steps.map((step, pi) => ({
    id: `pattern-${pi}`,
    name: `Step ${pi}`,
    length: step.rows,
    channels: Array.from({ length: DB_VOICES }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false, solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null, color: null,
      rows: step.cells.map((row): TrackerCell => ({ ...row[ch], effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })),
    })),
  }));

  const layout: UADEVariablePatternLayout = {
    formatId: 'dirkBialluch',
    numChannels: DB_VOICES,
    numFilePatterns: 1,
    rowsPerPattern: m.steps.map((s) => s.rows),
    moduleSize: b.length,
    encoder: dirkBialluchEncoder,
    filePatternAddrs: [l.patternData],
    filePatternSizes: [l.patternsEnd - l.patternData],
    trackMap: patterns.map(() => Array.from({ length: DB_VOICES }, () => -1)),
    blockRows: [Array.from(b.subarray(l.patternData, l.patternsEnd), (x) => ({
      note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, cutoff: 1, period: x, pan: 0, resonance: 0,
    } as TrackerCell))],
    playTranspose: (pattern, _row, channel) => m.steps[pattern]?.transpose[channel] ?? 0,
  };

  const smp = findSamples(filename, companionFiles);
  // instrument number = program number; program 0 is "no program"
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, l.programCount - 1) }, (_, i) =>
    createSamplerInstrument(i + 1, `Program ${i + 1}`, i + 1 < l.programCount ? programPcm(b, l, smp, i + 1) : new Uint8Array(0), 64, 8287, 0, 0));

  const moduleName = (filename.split('/').pop() ?? filename).replace(/^tpu\./i, '').replace(/\.tpu$/i, '');
  const songPositions = patterns.map((_, i) => i);
  return {
    name: `${moduleName} [Dirk Bialluch]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels: DB_VOICES,
    initialSpeed: 6,
    initialBPM: 125,
    linearPeriods: false,
    uadePlayerTickGrid: true,
    uadeVariableLayout: layout,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
  } as TrackerSong;
}
