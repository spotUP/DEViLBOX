/**
 * Some modules store a pattern once and play it at several song positions, while the grid holds one pattern per position.
 * An edit at one position is then an edit of the stored cell, so the other positions showing that cell must change too -
 * otherwise they keep the old value on screen and the exporter can save only one of the two.
 *
 * The share information is the layout's own getCellFileOffset: grid cells with the same file offset are one stored cell.
 * A layout opts in with propagateSharedCells (Composer 669). Works at any granularity (whole pattern, one channel, a row range)
 * because it is decided per cell.
 */
import type { UADEPatternLayout, UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { getCellFileOffset, playedNoteOf, storedNoteFields, transposesNotes } from '@/engine/uade/UADEPatternEncoder';
import type { TrackerCell } from '@/types/tracker';
import { columnPatch, getColumnField, setColumnField } from '@/lib/tracker/noteColumns';

type GridPattern = { channels: Array<{ rows: TrackerCell[] }> };
export interface SharedCellEdit { pattern: number; row: number; channel: number; values: Partial<TrackerCell> }

/**
 * The cells of the other grid patterns that are the same stored cell as a cell `after` changed in pattern `patternIndex`,
 * with the changed fields. Cells that already show the value are not returned.
 */
export function sharedCellEdits(
  layout: UADEPatternLayout | UADEVariablePatternLayout,
  patternIndex: number,
  before: GridPattern,
  after: GridPattern,
  patterns: readonly GridPattern[],
): SharedCellEdit[] {
  if (!layout.propagateSharedCells) return [];
  if ('numFilePatterns' in layout) return sharedNoteEdits(layout, patternIndex, before, after, patterns);
  const out: SharedCellEdit[] = [];
  after.channels.forEach((ch, channel) => ch.rows.forEach((cell, row) => {
    const old = before.channels[channel]?.rows[row];
    if (!old) return;
    if (layout.sharedCells) { if (old !== cell) out.push(...layout.sharedCells(patternIndex, row, channel, old, cell, patterns)); return; }
    const bound = layout.positionBoundFields?.(row, channel) ?? [];
    const keys = ([...new Set([...Object.keys(old), ...Object.keys(cell)])] as Array<keyof TrackerCell>).filter((k) => !bound.includes(k) && JSON.stringify(old[k]) !== JSON.stringify(cell[k]));
    if (keys.length === 0) return;
    const keyOf = (pattern: number, ch: number): string | number => layout.sharedCellKey?.(pattern, row, ch) ?? getCellFileOffset(layout, pattern, row, ch);
    const at = keyOf(patternIndex, channel);
    if (at === -1) return;
    // Any channel: one stored track can play on several voices (StoneTracker); equal keys are one stored cell wherever they are.
    patterns.forEach((p, pattern) => p.channels.forEach((_, ch) => {
      if ((pattern === patternIndex && ch === channel) || keyOf(pattern, ch) !== at) return;
      const there = p.channels[ch]?.rows[row];
      if (!there) return;
      const values: Partial<TrackerCell> = {};
      for (const k of keys) {
        const want = k === 'note' ? sharedNote(layout, cell, [patternIndex, row, channel], [pattern, row, ch]) : cell[k];
        if (want === undefined) continue;
        if (JSON.stringify(there[k]) !== JSON.stringify(want)) (values as Record<string, unknown>)[k] = structuredClone(want);
      }
      if (Object.keys(values).length > 0) out.push({ pattern, row, channel: ch, values });
    }));
  }));
  return out;
}

/**
 * The grid note a sharing position shows for a note written at another: the same stored note, played at that
 * position (noteOffset / storeNote of the layout: a transposed sequence). Undefined when either position cannot hold it.
 */
function sharedNote(layout: UADEPatternLayout, { note, instrument }: Partial<TrackerCell>, from: [number, number, number], to: [number, number, number]): number | undefined {
  if (!transposesNotes(layout) || note === undefined || note < 1 || note > 96) return note;
  const stored = storedNoteFields(layout, ...from, note, instrument || undefined);
  const moved = stored ? playedNoteOf(layout, ...to, stored, instrument || undefined) : null;
  return moved !== null && moved >= 1 && moved <= 96 ? moved : undefined;
}

/** Stored note of each grid note cell of a variable layout: the file offset and the base (table index = byte + base) of its command. */
const groupsOf = new WeakMap<object, Map<string, Array<{ pattern: number; channel: number; row: number; col: number; transpose: number; instrument?: number }>>>();
function noteGroups(layout: UADEVariablePatternLayout) {
  let groups = groupsOf.get(layout);
  if (!groups) {
    groups = new Map();
    for (const n of layout.noteBytes ?? []) {
      const key = `${n.offset}:${n.base ?? 0}`;
      const list = groups.get(key) ?? [];
      list.push({ pattern: n.pattern, channel: n.channel, row: n.row, col: n.col ?? 0, transpose: n.transpose ?? 0, instrument: n.instrument });
      groups.set(key, list);
    }
    groupsOf.set(layout, groups);
  }
  return groups;
}

/**
 * Variable layouts (the grid is a reading of the player): the cells of noteBytes with one offset and base are one stored note, in
 * any pattern, row, channel or note column, each shown under its own `transpose`. Only the note is stored; a cell with no noteBytes entry has no stored bytes and is
 * never aliased. Aliases already showing the note are not returned.
 */
function sharedNoteEdits(layout: UADEVariablePatternLayout, patternIndex: number, before: GridPattern, after: GridPattern, patterns: readonly GridPattern[]): SharedCellEdit[] {
  const groups = noteGroups(layout);
  const keyOf = new Map<string, { key: string; transpose: number }>();
  groups.forEach((list, key) => list.forEach((c) => keyOf.set(`${c.pattern}:${c.channel}:${c.row}:${c.col}`, { key, transpose: c.transpose })));
  const work = new Map<string, { pattern: number; row: number; channel: number; cell: TrackerCell }>();
  let showInstrument = false;
  after.channels.forEach((ch, channel) => ch.rows.forEach((cell, row) => {
    const old = before.channels[channel]?.rows[row];
    if (!old) return;
    const cols = Math.max(cell.extraNotes?.length ?? 0, old.extraNotes?.length ?? 0);
    for (let col = 0; col <= cols; col++) {
      const note = getColumnField(cell, col, 'note') ?? 0;
      if (note === (getColumnField(old, col, 'note') ?? 0)) continue;
      const from = keyOf.get(`${patternIndex}:${channel}:${row}:${col}`);
      if (from === undefined) {
        // No stored note: a note typed inside a hold (EMS v6, Sean Connolly) splits one stored command, so it shows at every play of it
        // (a play under another transpose shows another note or instrument, SidMon II: left alone).
        const rpp = layout.rowsPerPattern;
        if (typeof rpp !== 'number') continue;
        const abs = (p: number, r: number): number => p * rpp + r;
        const k = (h: { pattern: number; row: number }): number => abs(patternIndex, row) - abs(h.pattern, h.row);
        // a typed note taken away again (0) goes at every play too
        const hold = col === 0 && (note > 0 || (note === 0 && !!old.note)) ? layout.holds?.find((h) => h.channel === channel && k(h) <= h.span && (h.standalone ? k(h) >= 0 : k(h) > 0)) : undefined;
        for (const a of hold ? layout.holds!.filter((h) => h.at === hold.at && h !== hold && h.transpose === hold.transpose && h.soundTranspose === hold.soundTranspose) : []) {
          const to = abs(a.pattern, a.row) + k(hold!);
          const tp = Math.floor(to / rpp), tr = to % rpp;
          const src = patterns[tp]?.channels[a.channel]?.rows[tr];
          if (!src) continue;
          const key = `${tp}:${a.channel}:${tr}`;
          const w = work.get(key) ?? { pattern: tp, row: tr, channel: a.channel, cell: structuredClone(src) };
          work.set(key, w);
          w.cell.note = note;
          w.cell.instrument = cell.instrument;
          showInstrument = true;
        }
        continue;
      }
      for (const a of groups.get(from.key) ?? []) {
        if (a.pattern === patternIndex && a.channel === channel && a.row === row && a.col === col) continue;
        // The same stored byte under the alias's transpose; an alias that cannot show it keeps its cell (as sharedNote).
        const moved = note >= 1 && note <= 96 ? note - from.transpose + a.transpose : note;
        if (note >= 1 && note <= 96 && (moved < 1 || moved > 96)) continue;
        const k = `${a.pattern}:${a.channel}:${a.row}`;
        let w = work.get(k);
        if (!w) {
          const src = patterns[a.pattern]?.channels[a.channel]?.rows[a.row];
          if (!src) continue;
          w = { pattern: a.pattern, row: a.row, channel: a.channel, cell: structuredClone(src) };
          work.set(k, w);
        }
        setColumnField(w.cell, a.col, 'note', moved);
        // The instrument in force at the repeat shows with its note, as a reload shows it.
        if (a.instrument !== undefined) {
          if (moved < 1 || moved > 96) w.cell.instrument = 0;
          else w.cell.instrument ||= a.instrument;
          showInstrument = true;
        }
      }
    }
  }));
  // Other columns: cells sharing a stored argument byte (columnBytes) carry the changed fields to each other.
  const colGroups = new Map<string, Array<{ pattern: number; channel: number; row: number }>>();
  const colKey = new Map<string, string>();
  for (const c of layout.columnBytes ?? []) {
    const key = `${c.offset}:${c.fields.join()}`;
    const list = colGroups.get(key) ?? [];
    list.push(c);
    colGroups.set(key, list);
    colKey.set(`${c.pattern}:${c.channel}:${c.row}:${c.fields.join()}`, key);
  }
  const changed = new Set<keyof TrackerCell>();
  const columnsHere = (layout.columnBytes ?? []).filter((c) => c.pattern === patternIndex);
  after.channels.forEach((ch, channel) => ch.rows.forEach((cell, row) => {
    const old = before.channels[channel]?.rows[row];
    if (!old) return;
    for (const c of columnsHere) {
      if (c.channel !== channel || c.row !== row) continue;
      if (c.fields.every((f) => cell[f] === old[f])) continue;
      for (const a of colGroups.get(colKey.get(`${patternIndex}:${channel}:${row}:${c.fields.join()}`) ?? '') ?? []) {
        if (a.pattern === patternIndex && a.channel === channel && a.row === row) continue;
        const k = `${a.pattern}:${a.channel}:${a.row}`;
        let w = work.get(k);
        if (!w) {
          const src = patterns[a.pattern]?.channels[a.channel]?.rows[a.row];
          if (!src) continue;
          w = { pattern: a.pattern, row: a.row, channel: a.channel, cell: structuredClone(src) };
          work.set(k, w);
        }
        for (const f of c.fields) { (w.cell as unknown as Record<string, unknown>)[f] = cell[f]; changed.add(f); }
      }
    }
  }));
  if (showInstrument) changed.add('instrument');
  const out: SharedCellEdit[] = [];
  for (const w of work.values()) {
    const src = patterns[w.pattern].channels[w.channel].rows[w.row];
    const values: Partial<TrackerCell> = {};
    for (const f of changed) if (w.cell[f] !== src[f]) (values as Record<string, unknown>)[f] = w.cell[f];
    if (w.cell.note !== src.note) values.note = w.cell.note;
    if (JSON.stringify(w.cell.extraNotes) !== JSON.stringify(src.extraNotes)) Object.assign(values, columnPatch(w.cell, 1, {}));
    if (Object.keys(values).length > 0) out.push({ pattern: w.pattern, row: w.row, channel: w.channel, values });
  }
  return out;
}
