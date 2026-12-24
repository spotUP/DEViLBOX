/**
 * MaximumEffectParser.ts - Maximum Effect (MAX.<name>, Wanted Team eagleplayer "MaximumEffect") detection and grid.
 *
 * The file is read as the replayer port reads it (third-party/nuade/players/maximumeffect/mxe_module.c, maximumeffect.c):
 *   word 0        subsong count - 1
 *   offset 2      one 18-byte record per subsong: word {priority, voice mask}, 4 longs = position list per voice
 *   position list 6-byte entries {long pattern offset, word event count}; pattern 0 ends the list and its word is the
 *                 byte offset in the list to loop to (mask bit 0x10: the song stops there instead)
 *   event         optional note word (first word only, bit 15 set), any number of commands {byte command, byte param,
 *                 2 more bytes for 4, 5, 7 and 8}, then the duration word (bit 15 set, low 15 bits + 1 = ticks)
 * Samples are in a companion file (SMP.<name> or the shared SMP.set); no file holds instrument names.
 *
 * A row is the greatest common divisor of all event durations. The effect columns show the replayer's own commands by
 * number: 1 filter off, 2 filter on, 3 volume, 4 vibrato restart, 5 vibrato, 6 volume slide, 7 portamento, 8 arpeggio;
 * the 2 extra bytes of 4, 5, 7 and 8 follow in the next columns under the same number. Command 0 does nothing.
 * A file the replayer refuses gets `gridUnmatchedReason` and an empty grid, never cells.
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { decodeMaximumEffectCell, encodeMaximumEffectCell, MXE_PERIODS } from '@/engine/uade/encoders/MaximumEffectEncoder';
import { samplerInstrumentsOf, type NuadeSongSample } from '@/engine/nuade/nuadeSongSamples';
import { addCellEffect, effectEditPatches } from './cellEffectSlots';

const MAGIC_MXTX = 0x4D585458; // 'MXTX'
const VOICES = 4;
const RECORD = 18;
const ENTRY = 6;
const ROWS = 64;
const MAX_ROWS = 0x10000;
const CMD_PORTAMENTO = 7;
const CMD_ARPEGGIO = 8;

const u16 = (b: Uint8Array, o: number): number => (o + 2 <= b.length ? (b[o] << 8) | b[o + 1] : 0);
const u32 = (b: Uint8Array, o: number): number =>
  (o + 4 <= b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0);
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const hasExtra = (cmd: number): boolean => cmd === 4 || cmd === 5 || cmd === CMD_PORTAMENTO || cmd === CMD_ARPEGGIO;
/** A byte offset into the period table: even and inside it. */
const periodOffsetOk = (o: number): boolean => (o & 1) === 0 && o < MXE_PERIODS.length * 2;

/** mxe_module_parse: the header checks of the replayer. 0 when it refuses the file, else the number of subsongs. */
function subsongCount(b: Uint8Array): number {
  if (b.length < 2 + RECORD || u32(b, 0) < 15) return 0;
  const first = u32(b, 4);
  if ((first & 1) !== 0 || first > b.length || first <= 2 || (first - 2) % RECORD !== 0) return 0;
  const count = (first - 2) / RECORD;
  if (count > 0xffff || u16(b, 0) + 1 !== count) return 0;
  for (const at of [8, 12, 16]) {
    const list = u32(b, at);
    if (list !== 0 && ((list & 1) !== 0 || list < ENTRY || list > b.length || u32(b, list - ENTRY) !== 0)) return 0;
  }
  return count;
}

/** True for a song file the replayer's header check accepts, and for MaxTrax files ('MXTX'). */
export function isMaximumEffectFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return u32(b, 0) === MAGIC_MXTX || subsongCount(b) > 0;
}

/** A command byte shown in an effect slot: the command's number, the byte's file offset, and whether it indexes the period table. */
interface MxeFx { typ: number; at: number; note: boolean }
/** One event: file offset of its first word, of its note word (-1: none), and its shown command bytes. */
interface MxeEvent { start: number; note: number; ticks: number; fx: MxeFx[] }
interface MxePass { events: MxeEvent[]; loop: number; ticks: number; loopTick: number }
interface MxeWalk { events: (MxeEvent | null)[][]; grid: number; maxInstrument: number; loopRow: number }

/**
 * Walk the song as the replayer reads it: mxe_module_validate over every subsong, then the timeline of subsong 0.
 * mxe_start hands a record's used voices the hardware voices in order and runs only those with 4 - used <= hw < used.
 * A voice whose list ends before the longest one loops as the replayer loops it. Null when the replayer refuses the file.
 */
function walkMaximumEffect(b: Uint8Array): MxeWalk | null {
  const count = subsongCount(b);
  if (count === 0) return null;
  const relocated = new Uint8Array(b.length);
  let grid = 0;
  let maxInstrument = 0;
  let budget = 0x400000;

  const readEvent = (start: number): { event: MxeEvent; next: number } | null => {
    const event: MxeEvent = { start, note: -1, ticks: 0, fx: [] };
    for (let pos = start; ;) {
      if (budget-- <= 0 || pos + 2 > b.length) return null;
      const at = pos;
      const word = u16(b, at);
      pos += 2;
      if ((word & 0x8000) !== 0 && at !== start) {
        event.ticks = (word & 0x7fff) + 1;
        grid = gcd(grid, event.ticks);
        return { event, next: pos };
      }
      if ((word & 0x8000) !== 0) {
        if (!periodOffsetOk(word & 0xfe)) return null;
        event.note = at;
        maxInstrument = Math.max(maxInstrument, (word >> 8) & 0x7f);
        continue;
      }
      const cmd = word >> 8;
      if (cmd > CMD_ARPEGGIO) return null; // outside the replayer's command table
      const bytes = hasExtra(cmd) ? [at + 1, at + 2, at + 3] : [at + 1];
      if (hasExtra(cmd)) pos += 2;
      if (pos > b.length) return null;
      const fx = bytes.map((o, i) => ({ typ: cmd, at: o, note: cmd === CMD_ARPEGGIO || (cmd === CMD_PORTAMENTO && i === 0) }));
      if (fx.some((f) => f.note && !periodOffsetOk(b[f.at]))) return null;
      if (cmd !== 0) event.fx.push(...fx);
    }
  };

  const readList = (list: number, played: boolean, oneShot: boolean): MxePass | null => {
    const pass: MxePass = { events: [], loop: -1, ticks: 0, loopTick: 0 };
    if (list === 0) return played ? null : pass;
    if ((list & 1) !== 0) return null;
    const entryStart: { event: number; tick: number }[] = [];
    for (let at = list; ; at += ENTRY) {
      if (at - list >= 0x8000 - ENTRY || at + ENTRY > b.length) return null;
      const pattern = u32(b, at);
      const value = u16(b, at + 4);
      if (pattern === 0) {
        if (!played || oneShot) return pass;
        const target = entryStart[value / ENTRY];
        return target ? { ...pass, loop: target.event, loopTick: target.tick } : null;
      }
      if (relocated.subarray(at, at + 4).some((v) => v !== 0)) return null; // the replayer would relocate it twice
      relocated.fill(1, at, at + 4);
      if (!played) continue;
      if ((pattern & 1) !== 0 || value === 0) return null;
      entryStart.push({ event: pass.events.length, tick: pass.ticks });
      for (let e = 0, pos = pattern; e < value; e++) {
        const read = readEvent(pos);
        if (!read) return null;
        pass.events.push(read.event);
        pass.ticks += read.event.ticks;
        pos = read.next;
      }
    }
  };

  const voices: MxePass[] = []; // the used voices of subsong 0, in hardware voice order
  for (let s = 0; s < count; s++) {
    const record = 2 + s * RECORD;
    const mask = b[record + 1];
    for (let v = 0; v < VOICES; v++) {
      const used = ((mask >> v) & 1) !== 0;
      const pass = readList(u32(b, record + 2 + 4 * v), used, (mask & 0x10) !== 0);
      if (!pass) return null;
      if (s === 0 && used) voices.push(pass);
    }
  }
  if (grid === 0) return null;

  const running = voices.map((pass, hw) => (hw >= VOICES - voices.length ? pass : null));
  const heard = running.filter((p): p is MxePass => p !== null);
  const length = Math.max(grid, ...heard.map((p) => p.ticks));
  if (length / grid > MAX_ROWS) return null;
  const events = Array.from({ length: length / grid }, () => new Array<MxeEvent | null>(VOICES).fill(null));
  running.forEach((pass, hw) => {
    if (!pass) return;
    for (let tick = 0, e = 0; tick < length && e >= 0;) {
      events[tick / grid][hw] = pass.events[e];
      tick += pass.events[e].ticks;
      e = e + 1 < pass.events.length ? e + 1 : pass.loop;
    }
  });
  // Voices that loop together repeat from one row. Voices of unequal length have no common loop row: the grid is the
  // first pass of the longest one.
  const loopTick = heard.length > 0 && heard.every((p) => p.ticks === length && p.loopTick === heard[0].loopTick) ? heard[0].loopTick : 0;
  return { events, grid, maxInstrument, loopRow: loopTick / grid };
}

const EMPTY: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

function eventCell(b: Uint8Array, event: MxeEvent | null): TrackerCell {
  const cell = event && event.note >= 0 ? decodeMaximumEffectCell(b.subarray(event.note, event.note + 2)) : { ...EMPTY };
  for (const { typ, at } of event?.fx ?? []) addCellEffect(cell, typ, b[at]);
  return cell;
}

/** The command bytes an edited cell writes. An edit the stream, or the replayer's own file check, cannot take is refused. */
function commandPatches(b: Uint8Array, event: MxeEvent | null, cell: TrackerCell): { patches: Array<[number, number]>; refusal: string | null } {
  const was = eventCell(b, event);
  const sources = event?.fx ?? [];
  const edit = effectEditPatches(cell, was, sources);
  if (edit.refusal) return edit;
  const values = new Map(edit.patches);
  // Every byte, not only the changed ones, so setting a value back restores the running replayer's copy too.
  const patches = sources.map(({ at }): [number, number] => [at, values.get(at) ?? b[at]]);
  if (patches.some(([, value], i) => sources[i].note && !periodOffsetOk(value))) {
    return { patches: [], refusal: 'a portamento target or arpeggio note is an even period table offset from 00 to 46' };
  }
  return { patches, refusal: null };
}

/** `samples`: the sounds of the companion file SMP.<name> or SMP.set (nuadeSongSamples); without them the instruments are empty. */
export function parseMaximumEffectFile(buffer: ArrayBuffer, filename: string, samples?: (NuadeSongSample | null)[] | null): TrackerSong {
  const b = new Uint8Array(buffer);
  const walk = walkMaximumEffect(b);
  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^max\./i, '') || baseName;

  const events = walk?.events ?? Array.from({ length: ROWS }, () => new Array<MxeEvent | null>(VOICES).fill(null));
  // 64-row patterns; a pattern also starts at the loop row, so the song repeats exactly where the replayer does.
  const starts: number[] = [];
  const loopRow = walk?.loopRow ?? 0;
  for (let row = 0; row < events.length;) {
    starts.push(row);
    row = row < loopRow ? Math.min(row + ROWS, loopRow) : row + ROWS;
  }
  const eventAt = (p: number, r: number, c: number): MxeEvent | null => events[starts[p] + r]?.[c] ?? null;

  const instrumentCount = Math.max((walk?.maxInstrument ?? 0) + 1, samples?.length ?? 0);
  const instruments = samplerInstrumentsOf(Array.from({ length: instrumentCount }, (_, i) => samples?.[i] ?? null));
  const patterns = starts.map((start, p) => {
    const rows = events.slice(start, starts[p + 1] ?? events.length);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length: rows.length,
      channels: Array.from({ length: VOICES }, (_, c) => ({
        id: `channel-${c}`, name: `Channel ${c + 1}`, muted: false,
        solo: false, collapsed: false, volume: 100,
        pan: c === 0 || c === 3 ? -50 : 50,
        instrumentId: null, color: null,
        rows: rows.map((row) => eventCell(b, row[c])),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: VOICES, originalPatternCount: starts.length, originalInstrumentCount: instruments.length,
      },
    };
  });

  return {
    name: `${moduleName} [Maximum Effect]`, format: 'MOD' as TrackerFormat,
    patterns, instruments, songPositions: patterns.map((_, p) => p),
    songLength: patterns.length, restartPosition: starts.indexOf(loopRow), numChannels: VOICES,
    initialSpeed: walk?.grid ?? 6, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    ...(walk ? {
      uadePatternLayout: {
        formatId: 'maximumEffect',
        patternDataFileOffset: 0,
        bytesPerCell: 2,
        rowsPerPattern: ROWS,
        numChannels: VOICES,
        numPatterns: patterns.length,
        moduleSize: buffer.byteLength,
        encodeCell: encodeMaximumEffectCell,
        encodeOverStored: true,
        decodeCell: decodeMaximumEffectCell,
        getCellFileOffset: (p, r, c) => eventAt(p, r, c)?.note ?? -1,
        // A row with commands but no note word is a stored event too; a row without an event shares with no other.
        sharedCellKey: (p, r, c) => `${eventAt(p, r, c)?.start ?? `none ${p}:${r}:${c}`}`,
        propagateSharedCells: true,
        effectPatches: (p, r, c, cell) => {
          const event = eventAt(p, r, c);
          return { ...commandPatches(b, event, cell), noteUnchanged: (event?.note ?? -1) < 0 && !cell.note };
        },
      } satisfies UADEPatternLayout,
    } : {
      gridUnmatchedReason: 'The Maximum Effect player cannot read this file (its header or position lists are damaged), so no notes are shown.',
    }),
  };
}
