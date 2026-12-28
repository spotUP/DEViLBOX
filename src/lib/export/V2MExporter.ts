/**
 * V2M Exporter
 *
 * Writes the grid into the .v2m it was loaded from. The file is the carrier: event times between rows, controllers, pitch
 * bends, tempo, globals, patches and speech stay as they are, and only the cells that differ from the imported grid
 * change events. An unchanged grid gives the source bytes.
 *
 * Every byte column of an event stream is stored as the difference to the event before, in 8 bits, as the player adds it
 * (third-party/v2redux/src/v2seq.cpp, V2MPlayer::Tick).
 */

import type { Pattern, TrackerCell } from '../../types/tracker';
import type { InstrumentConfig } from '../../types/instrument';
import type { V2InstrumentConfig } from '../../types/v2Instrument';
import { v2ConfigToBytes, v2ConfigToInstrument } from '../../types/v2Instrument';
import { parseV2M, patchBytesToConfig, programAt, v2mSpans, getV2MActiveChannels } from '../import/V2MParser';
import type { V2MChannel, V2MFile, V2MNoteEvent, V2MProgramChange, V2MSpan } from '../import/V2MParser';
import { importV2M, V2_NOTE_OFFSET, V2_ROWS_PER_BEAT } from '../import/V2MToPattern';
import { cellNoteColumns, getColumnField, maxNoteColumns } from '../tracker/noteColumns';
import { instrumentsBySlot } from './instrumentSlots';

const V2_CHANNELS = 16;

type Rows = (TrackerCell | undefined)[];
interface CellNote { note: number; instrument: number; volume: number }

const u32 = (value: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
};

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

/** One event stream: the count, the time difference in three byte columns, then a column of differences per value. */
function encodeStream(times: number[], ...values: number[][]): Uint8Array {
  const n = times.length;
  const out = new Uint8Array(4 + (3 + values.length) * n);
  out.set(u32(n));
  for (let i = 0; i < n; i++) {
    const delta = times[i] - (i ? times[i - 1] : 0);
    if (delta > 0xffffff) throw new Error('V2M cannot store a gap this long between two events');
    for (let b = 0; b < 3; b++) out[4 + b * n + i] = (delta >> (8 * b)) & 0xff;
    values.forEach((v, k) => { out[4 + (3 + k) * n + i] = v[i] - (i ? v[i - 1] : 0); });
  }
  return out;
}

/** The bytes of a channel; its pitch bends and controllers are copied as stored. */
export function encodeV2MChannel(channel: V2MChannel): Uint8Array {
  const { notes, programChanges: pcs } = channel;
  if (notes.length === 0) return u32(0); // the player reads nothing more for a channel without notes
  return concat([
    encodeStream(notes.map((n) => n.time), notes.map((n) => n.note), notes.map((n) => n.velocity)),
    encodeStream(pcs.map((p) => p.time), pcs.map((p) => p.program)),
    channel.controllersAt ? channel.bytes.subarray(channel.controllersAt) : new Uint8Array(8 * 4),
  ]);
}

function cellNote(cell: TrackerCell | undefined, col: number): CellNote {
  const field = (f: 'note' | 'instrument' | 'volume') => (cell && getColumnField(cell, col, f)) || 0;
  return { note: field('note'), instrument: field('instrument'), volume: field('volume') };
}

const isNote = (note: number) => note >= 1 && note <= 96;

/** The first row after `row` that ends a note of this column: another note, or a note off. */
function endRow(rows: Rows, col: number, row: number): number {
  let r = row + 1;
  while (r < rows.length && !cellNote(rows[r], col).note) r++;
  return r;
}

/** The channel with the changed cells of `edited` applied to its events, or the channel itself when no note cell changed. */
function editChannel(channel: V2MChannel, base: Rows, edited: Rows, ticksPerRow: number, maxTime: number, warn: (w: string) => void): V2MChannel {
  const cols = Math.max(maxNoteColumns(base), maxNoteColumns(edited));
  const length = Math.max(base.length, edited.length);
  let changed = false;
  for (let row = 0; row < length && !changed; row++) {
    const n = Math.max(1, ...[base[row], edited[row]].map((c) => (c ? cellNoteColumns(c) : 1)));
    for (let col = 0; col < n && !changed; col++) {
      const a = cellNote(base[row], col), b = cellNote(edited[row], col);
      changed = a.note !== b.note || a.instrument !== b.instrument || a.volume !== b.volume;
    }
  }
  if (!changed) return channel;

  const spans = new Map<string, V2MSpan>(v2mSpans(channel, ticksPerRow).map((s) => [`${s.row}:${s.col}`, s]));
  const kept = new Map<V2MNoteEvent, V2MNoteEvent>(); // source event to the event written in its place
  const newOffs: V2MNoteEvent[] = [], newOns: V2MNoteEvent[] = [];
  const programs: V2MProgramChange[] = [];

  for (let col = 0; col < cols; col++) {
    let lastProgram = 0;
    for (let row = 0; row < edited.length; row++) {
      const b = cellNote(edited[row], col);
      if (!isNote(b.note)) continue;
      const a = cellNote(base[row], col);
      const span = spans.get(`${row}:${col}`);
      // What the cell still shows unchanged keeps its exact value
      const on: V2MNoteEvent = {
        time: span?.on.time ?? Math.ceil(row * ticksPerRow),
        note: span && a.note === b.note ? span.on.note : b.note + V2_NOTE_OFFSET,
        velocity: span && a.volume === b.volume ? span.on.velocity
          : b.volume >= 0x10 && b.volume <= 0x50 ? Math.max(1, Math.round(((b.volume - 0x10) / 0x40) * 127)) : 127,
      };
      lastProgram = b.instrument ? b.instrument - 1 : span && !a.instrument ? programAt(channel, on.time) : lastProgram;
      programs.push({ time: on.time, program: lastProgram });
      if (span) kept.set(span.on, on); else newOns.push(on);

      const end = endRow(edited, col, row);
      const endsInRow = !!span?.off && span.off.time < (row + 1) * ticksPerRow;
      if (span && (endsInRow || endRow(base, col, row) === end)) {
        if (span.off) kept.set(span.off, { ...span.off, note: on.note });
      } else {
        // A source note may start later than its row does
        const next = isNote(cellNote(edited[end], col).note) ? spans.get(`${end}:${col}`)?.on.time : undefined;
        newOffs.push({ time: Math.min(next ?? Math.ceil(end * ticksPerRow), maxTime), note: on.note, velocity: 0 });
      }
    }
  }

  // Events of one tick are played in file order: a note has to end before the next one starts
  const paired = new Set([...spans.values()].flatMap((s) => (s.off ? [s.on, s.off] : [s.on])));
  const source = channel.notes.flatMap((e) => kept.get(e) ?? (paired.has(e) ? [] : [e]));
  const notes = [...newOffs, ...source, ...newOns].sort((x, y) => x.time - y.time);

  programs.sort((x, y) => x.time - y.time);
  let programChanges = channel.programChanges;
  if (programs.some((p) => programAt(channel, p.time) !== p.program)) {
    programChanges = programs.filter((p, i) => i === 0 || (p.program !== programs[i - 1].program && p.time !== programs[i - 1].time));
    if (programs.some((p, i) => i > 0 && p.time === programs[i - 1].time && p.program !== programs[i - 1].program)) {
      warn('A V2 channel plays one instrument at a time: notes that start together all use the first one.');
    }
  }
  return { ...channel, notes, programChanges };
}

/** The patch section with changed instruments written in, or null when every instrument is as it was loaded. */
function editPatches(v2m: V2MFile, instruments: InstrumentConfig[], count: number, warn: (w: string) => void): Uint8Array | null {
  // Files of an older V2 have shorter patches, which patchBytesToConfig does not read right: those are never rewritten
  const current = v2m.patches.every((p) => String(v2ConfigToBytes(patchBytesToConfig(p))) === String(p));
  let changed = count > v2m.patches.length;
  const patches = Array.from({ length: count }, (_, i) => {
    const source = v2m.patches[i];
    const v2 = instruments[i]?.v2 as unknown as V2InstrumentConfig | undefined;
    if (!v2) {
      if (source) return source;
      throw new Error(`Instrument ${i + 1} is not a V2 instrument, a .v2m cannot hold it`);
    }
    if (source && JSON.stringify(v2) === JSON.stringify(patchBytesToConfig(source))) return source;
    if (!current) {
      if (!source) throw new Error('This .v2m is of an older V2 version: new instruments cannot be written into it');
      warn('This .v2m is of an older V2 version: changed instrument settings are not written.');
      return source;
    }
    changed = true;
    return v2ConfigToBytes(typeof v2.osc1?.mode === 'string' ? v2 : v2ConfigToInstrument(v2 as unknown as Parameters<typeof v2ConfigToInstrument>[0]));
  });
  if (!changed) return null;
  let at = 4 * count;
  const table = patches.map((p) => { const offset = u32(at); at += p.length; return offset; });
  return concat([u32(at), ...table, ...patches]);
}

/** Write the grid into `source`, the .v2m it was imported from. */
export function exportV2M(
  patterns: Pattern[],
  patternSequence: number[],
  instruments: InstrumentConfig[],
  source: ArrayBuffer,
): { data: Uint8Array; warnings: string[] } {
  const v2m = parseV2M(source);
  const bytes = new Uint8Array(source);
  const imported = importV2M(source, { createInstruments: false }).patterns;
  const ticksPerRow = v2m.timediv / V2_ROWS_PER_BEAT;
  const warnings = new Set<string>();

  const order = patternSequence.flatMap((p) => patterns[p] ?? []);
  const rowsOf = (list: Pattern[], ch: number): Rows =>
    list.flatMap((p) => Array.from({ length: p.length }, (_, r) => p.channels[ch]?.rows[r]));
  const rowCount = (list: Pattern[]) => list.reduce((sum, p) => sum + p.length, 0);
  const maxTime = rowCount(order) === rowCount(imported) ? v2m.maxTime : Math.ceil(rowCount(order) * ticksPerRow);

  // Grid channels are the file's channels with notes, in order; a channel added to the grid takes the next free one
  const active = getV2MActiveChannels(v2m);
  const slots = [...active, ...Array.from({ length: V2_CHANNELS }, (_, i) => i).filter((i) => !active.includes(i))];
  const gridChannels = Math.max(0, ...order.map((p) => p.channels.length));
  if (gridChannels > V2_CHANNELS) warnings.add(`V2M has ${V2_CHANNELS} channels: the channels after that are left out.`);

  const channels = [...v2m.channels];
  slots.forEach((slot, ch) => {
    const base = rowsOf(imported, ch), edited = rowsOf(order, ch);
    channels[slot] = editChannel(channels[slot], base, edited, ticksPerRow, maxTime, (w) => warnings.add(w));
    if (edited.some((c, r) => (c?.effTyp ?? 0) !== (base[r]?.effTyp ?? 0) || (c?.eff ?? 0) !== (base[r]?.eff ?? 0))) {
      warnings.add('Effect commands are not written to .v2m.');
    }
  });

  const programs = channels.flatMap((c, i) => (c === v2m.channels[i] ? [] : c.programChanges.map((p) => p.program + 1)));
  const patches = editPatches(v2m, instrumentsBySlot(instruments), Math.max(v2m.patches.length, ...programs), (w) => warnings.add(w));
  const globalsEnd = v2m.channelsEnd + 4 + v2m.globals.length;
  const patchesEnd = globalsEnd + 4 + new DataView(source).getUint32(globalsEnd, true);

  const data = concat([
    bytes.subarray(0, 4), u32(maxTime), bytes.subarray(8, v2m.channelsStart),
    ...channels.map((c, i) => (c === v2m.channels[i] ? c.bytes : encodeV2MChannel(c))),
    bytes.subarray(v2m.channelsEnd, globalsEnd),
    patches ?? bytes.subarray(globalsEnd, patchesEnd),
    bytes.subarray(patchesEnd),
  ]);
  return { data, warnings: [...warnings] };
}
