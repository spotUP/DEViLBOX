/**
 * riffRaffEdits.ts - write the Riff Raff grid's edits back into the module (phase B).
 *
 * A grid note is a pattern byte below 0x80 (period table index = byte + the voice's transposition) followed by a rate
 * byte. An edited note cell is a same-length patch of that one note byte, chosen so the replayer's own period lookup
 * lands on the new note. An edited instrument cell patches the argument byte of the Set Sample command that chose it,
 * and only when the stream holds one (an instrument that is the voice's start state has no byte to patch). A pattern is
 * shared by every place that plays it, so an edit shows wherever the pattern byte plays. Edits the stream cannot hold
 * at its length - a note on a row inside a held event that no sum of the module's rates can split in two or in the start pattern, a duration or rate change,
 * the volume column (not stored per row), a stream command added, removed or retyped - are refused with a warning and nothing is written for them.
 * After patching, the grid is decoded again: every edited cell must read back as edited, and every cell that does not
 * share an edited byte must be unchanged, otherwise the edit is taken out again.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellEffects, effectEditPatches } from './cellEffectSlots';
import { buildRiffRaffGrid, type RiffRaffGrid } from './riffRaffGrid';

const HUNK_BYTES = 0x20;

const NOTE_OFF = 97;
const COMMAND_BASE = 0x80;
const ROWS_PER_PATTERN = 64;
const PREFIX = 'Riff Raff';

export interface RiffRaffEditResult {
  data: Uint8Array;
  /** Bytes changed in the module. */
  patched: number;
  warnings: string[];
}

interface Edit { pattern: number; channel: number; row: number; note: number; instrument: number; noteAt: number; noteByte: number; instrumentAt: number; instrumentByte: number; fxPatches: Array<[number, number]>; fx: Array<[number, number]> }

interface Add { pattern: number; channel: number; row: number; note: number; instrument: number }

const where = (e: { pattern: number; channel: number; row: number }): string => `voice ${e.channel + 1}, pattern ${e.pattern}, row ${e.row}`;

function otherFieldsDiffer(a: TrackerCell, b: TrackerCell): boolean {
  const x = a as unknown as Record<string, number | undefined>;
  const y = b as unknown as Record<string, number | undefined>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (k === 'note' || k === 'instrument' || k.startsWith('eff')) continue; // the effect slots are handled by effectEditPatches
    if ((x[k] ?? 0) !== (y[k] ?? 0)) return true;
  }
  return false;
}

const cellAt = (g: RiffRaffGrid, channel: number, row: number): TrackerCell | undefined =>
  g.patterns[Math.floor(row / ROWS_PER_PATTERN)]?.channels[channel]?.rows[row % ROWS_PER_PATTERN];

/** The edits of `patterns` against the grid decoded from the untouched module, as byte patches in `data`. */
export function applyRiffRaffGridEdits(original: Uint8Array, patterns: readonly Pattern[]): RiffRaffEditResult {
  let data: Uint8Array = new Uint8Array(original);
  const warnings: string[] = [];
  const base = buildRiffRaffGrid(original);
  if (typeof base === 'string') return { data, patched: 0, warnings };
  if (patterns.length !== base.patterns.length) {
    warnings.push(`${PREFIX}: the grid has ${patterns.length} patterns, the module decodes to ${base.patterns.length}; nothing was written.`);
    return { data, patched: 0, warnings };
  }

  const claimed = new Map<number, number>();
  const adds: Add[] = [];
  const accepted: Edit[] = [];

  patterns.forEach((pat, pi) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const was = base.patterns[pi]?.channels[c]?.rows[r];
    if (!was) return;
    const noteChanged = cell.note !== was.note;
    const instChanged = cell.instrument !== was.instrument;
    const otherChanged = otherFieldsDiffer(cell, was);
    const fxChanged = JSON.stringify(cellEffects(cell)) !== JSON.stringify(cellEffects(was));
    if (!noteChanged && !instChanged && !otherChanged && !fxChanged) return;
    const at = { pattern: pi, channel: c, row: r };
    if (otherChanged) {
      warnings.push(`${PREFIX} ${where(at)}: the volume column is not stored per row in this format (volume is the Set Volume command V, written through its effect column when the row has one); that change was not written.`);
      if (!noteChanged && !instChanged && !fxChanged) return;
    }
    let fxPatches: Array<[number, number]> = [];
    if (fxChanged) {
      const fxr = effectEditPatches(cell, was, base.effectSources[c]?.[pi * ROWS_PER_PATTERN + r] ?? []);
      if (fxr.refusal) warnings.push(`${PREFIX} ${where(at)}: ${fxr.refusal}; the effect change was not written.`);
      else fxPatches = fxr.patches;
      if (!noteChanged && !instChanged) {
        if (fxPatches.length === 0) return;
        // an effect-only edit: the effect byte is the whole patch, no note byte is involved
        for (const [offset, value] of fxPatches) {
          const other = claimed.get(offset);
          if (other !== undefined && other !== value) {
            warnings.push(`${PREFIX} ${where(at)}: another edited row shares a stream command byte with this one and wants a different value; this edit was not written.`);
            return;
          }
        }
        for (const [offset, value] of fxPatches) claimed.set(offset, value);
        accepted.push({ ...at, note: cell.note, instrument: cell.instrument, noteAt: -1, noteByte: -1, instrumentAt: -1, instrumentByte: -1, fxPatches, fx: cellEffects(cell) });
        return;
      }
    }
    const src = base.sources[c]?.[pi * ROWS_PER_PATTERN + r];
    if (!src && noteChanged && cell.note > 0 && cell.note <= NOTE_OFF) {
      adds.push({ ...at, note: cell.note, instrument: cell.instrument });
      return;
    }
    // a note off cleared: its Rest Silence command becomes a Rest, same two bytes (the rate argument stays)
    const cov = base.covers[c]?.[pi * ROWS_PER_PATTERN + r];
    if (!src && noteChanged && cell.note === 0 && was.note === NOTE_OFF && cov?.kind === 'silence' && base.restByte(false) >= 0) {
      const restByte = base.restByte(false);
      const other = claimed.get(cov.at);
      if (other !== undefined && other !== restByte) {
        warnings.push(`${PREFIX} ${where(at)}: another edited row shares a pattern byte with this one and wants a different value; this edit was not written.`);
        return;
      }
      claimed.set(cov.at, restByte);
      accepted.push({ ...at, note: 0, instrument: 0, noteAt: cov.at, noteByte: restByte, instrumentAt: -1, instrumentByte: -1, fxPatches: [], fx: cellEffects(cell) });
      return;
    }
    if (!src || was.note < 1 || was.note >= NOTE_OFF) {
      warnings.push(`${PREFIX} ${where(at)}: no note plays on this row, and adding or removing one, or changing a rest or note off, would change the length of the stream; the edit was not written.`);
      return;
    }
    let noteByte = original[src.noteAt];
    if (noteChanged) {
      if (cell.note < 1 || cell.note >= NOTE_OFF) {
        // a removed note or note off becomes a Rest / Rest Silence command: same two bytes (command + the note's rate byte)
        const rest = base.restByte(cell.note >= NOTE_OFF);
        if (rest < 0) { warnings.push(`${PREFIX} ${where(at)}: this driver has no rest command to replace the note with; the edit was not written.`); return; }
        noteByte = rest;
      } else {
        let found = -1;
        for (let b = 0; b < COMMAND_BASE && found < 0; b++) if (base.noteForByte(b, src.transpose) === cell.note) found = b;
        if (found < 0) {
          warnings.push(`${PREFIX} ${where(at)}: note ${cell.note} is not in the module's period table for this voice; the note was not written.`);
          return;
        }
        noteByte = found;
      }
    }
    let instrumentByte = -1;
    if (instChanged) {
      const index = cell.instrument - 1;
      if (src.instrumentAt < 0) {
        warnings.push(`${PREFIX} ${where(at)}: this note's instrument is the voice's start state, the stream has no Set Sample command to change; the instrument was not written.`);
        return;
      }
      if (index < 0 || index > 0xff || (base.samples.length > 0 && index >= base.samples.length)) {
        warnings.push(`${PREFIX} ${where(at)}: instrument ${cell.instrument} is not in the module's sample table; the instrument was not written.`);
        return;
      }
      instrumentByte = index;
    }
    for (const [offset, value] of [[src.noteAt, noteByte], [src.instrumentAt, instrumentByte]] as const) {
      if (offset < 0 || value < 0) continue;
      const other = claimed.get(offset);
      if (other !== undefined && other !== value) {
        warnings.push(`${PREFIX} ${where(at)}: another edited row shares a pattern byte with this one and wants a different value; this edit was not written.`);
        return;
      }
    }
    claimed.set(src.noteAt, noteByte);
    if (instrumentByte >= 0) claimed.set(src.instrumentAt, instrumentByte);
    for (const [offset, value] of fxPatches) {
      const other = claimed.get(offset);
      if (other !== undefined && other !== value) {
        warnings.push(`${PREFIX} ${where(at)}: another edited row shares a stream command byte with this one and wants a different value; this edit was not written.`);
        return;
      }
    }
    for (const [offset, value] of fxPatches) claimed.set(offset, value);
    accepted.push({ ...at, note: cell.note, instrument: cell.note >= 1 && cell.note < NOTE_OFF ? cell.instrument : 0, noteAt: src.noteAt, noteByte, instrumentAt: instChanged ? src.instrumentAt : -1, instrumentByte, fxPatches, fx: cellEffects(cell) });
  })));

  const writeAll = (edits: Edit[]): void => {
    data.set(original);
    for (const e of edits) {
      if (e.noteAt >= 0) data[e.noteAt] = e.noteByte;
      if (e.instrumentAt >= 0) data[e.instrumentAt] = e.instrumentByte;
      for (const [offset, value] of e.fxPatches) data[offset] = value;
    }
  };

  // Source bytes of every cell, to know which cells share an edited byte (they legitimately change with it).
  const shared = new Set<string>();
  const touched = new Set<number>();
  for (const e of accepted) { if (e.noteAt >= 0) touched.add(e.noteAt); if (e.instrumentAt >= 0) touched.add(e.instrumentAt); for (const [offset] of e.fxPatches) touched.add(offset); }
  base.sources.forEach((col, c) => col.forEach((s, row) => {
    if (s && (touched.has(s.noteAt) || touched.has(s.instrumentAt))) shared.add(`${c}:${row}`);
  }));
  base.covers.forEach((col, c) => col.forEach((cv, row) => {
    if (cv && cv.kind !== 'note' && touched.has(cv.at)) shared.add(`${c}:${row}`);
  }));
  base.effectSources.forEach((col, c) => col.forEach((list, row) => {
    if (list.some((s) => touched.has(s.at))) shared.add(`${c}:${row}`);
  }));

  const sameCell = (a: TrackerCell | undefined, b: TrackerCell | undefined): boolean => !!a && !!b && a.note === b.note && a.instrument === b.instrument && JSON.stringify(cellEffects(a)) === JSON.stringify(cellEffects(b));
  const failing = (edits: Edit[]): Edit[] => {
    writeAll(edits);
    const again = buildRiffRaffGrid(data);
    if (typeof again === 'string' || again.rows !== base.rows) return edits;
    const bad = edits.filter((e) => {
      const got = cellAt(again, e.channel, e.pattern * ROWS_PER_PATTERN + e.row);
      return !(got?.note === e.note && got.instrument === e.instrument && (e.fxPatches.length === 0 || JSON.stringify(cellEffects(got)) === JSON.stringify(e.fx)));
    });
    if (bad.length > 0) return bad;
    for (let c = 0; c < base.sources.length; c++) {
      for (let row = 0; row < base.rows; row++) {
        if (shared.has(`${c}:${row}`)) continue;
        if (!sameCell(cellAt(again, c, row), cellAt(base, c, row))) return edits; // something else moved: no edit can be trusted alone
      }
    }
    return [];
  };

  // an edit that alone moves something else, or does not read back, is refused
  let live: Edit[] = [];
  for (const e of accepted) {
    if (failing([e]).length === 0) live.push(e);
    else warnings.push(`${PREFIX} ${where(e)}: the replayer would play this row differently than it is shown after the change, or the change moves other rows; it was not written.`);
  }
  for (let pass = 0; pass < 3 && live.length > 0; pass++) {
    const bad = failing(live);
    if (bad.length === 0) break;
    for (const e of bad) warnings.push(`${PREFIX} ${where(e)}: this edit conflicts with another edit once both are written; it was not written.`);
    live = bad.length === live.length ? [] : live.filter((e) => !bad.includes(e));
  }
  writeAll(live);
  for (const a of adds) data = addNote(data, a, warnings);
  let patched = 0;
  for (let i = 0; i < data.length; i++) if (data[i] !== original[i]) patched++;
  return { data, patched, warnings };
}

const be32 = (d: Uint8Array, o: number): number => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const put32 = (d: Uint8Array, o: number, v: number): void => { d[o] = v >>> 24; d[o + 1] = (v >>> 16) & 0xff; d[o + 2] = (v >>> 8) & 0xff; d[o + 3] = v & 0xff; };

/**
 * The bytes that hold an event for `ticks`: its rate byte, then [hold command, rate] pairs while one rate is not enough.
 * Fewest parts among the rates the module uses; null when no sum of them makes `ticks` (or there is no hold command).
 */
function holdRates(g: RiffRaffGrid, ticks: number, hold: number): number[] | null {
  const exact = g.rateIndexFor(ticks);
  if (exact >= 0) return [exact];
  if (hold < 0 || ticks <= 0) return null;
  const best: Array<number[] | null> = [[]];
  for (let t = 1; t <= ticks; t++) {
    let pick: number[] | null = null;
    for (let d = 1; d <= t; d++) {
      const i = g.rateIndexFor(d);
      const rest = best[t - d];
      if (i >= 0 && rest && (!pick || rest.length + 1 < pick.length)) pick = [...rest, i];
    }
    best[t] = pick;
  }
  return best[ticks]?.flatMap((i, k) => (k === 0 ? [i] : [hold, i])) ?? null;
}

/**
 * A note, or a note off (the Rest Silence command), on a row no note starts on. A rest (or rest silence) starting on the row becomes the note in place (same two
 * bytes). Any other row lies inside a held note or rest: that event is cut in two at the row, the first part keeps its
 * kind, the second is the new note, and each half's rate is found in the rate table among those the module already uses, or
 * as a sum of them joined by Rest (Rest Silence after a silence) commands that hold the event on without a new note
 * (the song keeps its length). The pattern stream grows, so the whole stream moves to the end of the code
 * hunk (hunk size words and the file grow with it) and every address-table long that named it is repointed. The grid is
 * decoded again; unless the cell reads back as the note and the song length is unchanged, nothing is written.
 * A note with another instrument than the one in force also gets a Set Sample command in front of it, and one giving the
 * old instrument back in front of the stream's next note (the stream grows by those bytes too).
 */
function addNote(file: Uint8Array, a: Add, warnings: string[]): Uint8Array {
  const g = buildRiffRaffGrid(file);
  if (typeof g === 'string') return file;
  const row = a.pattern * ROWS_PER_PATTERN + a.row;
  const cov = g.covers[a.channel]?.[row];
  const refuse = (why: string): Uint8Array => { warnings.push(`${PREFIX} ${where(a)}: ${why}; the note was not written.`); return file; };
  if (!cov) return refuse('no event sounds on this row');
  // a note off is the Rest Silence command, which takes one rate argument like a note
  const off = a.note === NOTE_OFF;
  // a different instrument: a Set Sample command in front of the note, and one naming the old instrument again in front
  // of the next note of the stream, so every later note keeps the instrument it had (the read-back below checks that)
  const setSample = !off && a.instrument !== 0 && a.instrument !== cov.instrument + 1;
  if (setSample && (a.instrument - 1 > 0xff || (g.samples.length > 0 && a.instrument - 1 >= g.samples.length))) return refuse(`instrument ${a.instrument} is not in the module's sample table`);
  let byte = off ? g.restByte(true) : -1;
  if (off && byte < 0) return refuse('this driver has no Rest Silence command');
  for (let b = 0; b < COMMAND_BASE && byte < 0; b++) if (g.noteForByte(b, cov.transpose) === a.note) byte = b;
  if (byte < 0) return refuse(`note ${a.note} is not in the module's period table for this voice`);
  const out = new Uint8Array(file);
  const offset = row * g.ticksPerRow - cov.tick;
  if (offset === 0 && (cov.kind === 'note' || (off && cov.kind === 'silence'))) return refuse('an event already starts here');
  if (offset === 0 && !setSample) {
    out[cov.at] = byte; // Rest and Rest Silence carry the same one rate argument a note does
    return verify(out, g, a, byte, warnings, file, where(a));
  }
  const stream = g.streams[cov.stream];
  if (!stream || stream.id < 0) return refuse("the start pattern lives inside the replayer's data and cannot grow");
  const cut = cov.at - stream.offset;
  // splices of the stream: [stream offset, bytes replaced, bytes put there], in stream order
  const splices: Array<[number, number, number[]]> = [];
  const pick = setSample ? [COMMAND_BASE, a.instrument - 1] : []; // Set Sample is command 0 in both drivers' tables
  if (offset === 0) splices.push([cut, 1, [...pick, byte]]); // the rest's command byte becomes the note, its rate stays
  else {
    // a half the rate table has no entry for is held on with Rest commands (Rest Silence after a silence), so it is a sum of rates
    const ra = holdRates(g, offset, g.restByte(cov.kind === 'silence'));
    const rb = holdRates(g, cov.wait - offset, g.restByte(off));
    if (!ra || !rb) return refuse('the rate table has no entry or sum of entries for the two halves of the held event');
    splices.push([cut + 1, 1, [...ra, ...pick, byte, ...rb]]);
  }
  if (setSample) {
    const col = g.covers[a.channel] ?? [];
    let next: (typeof cov) | undefined;
    let nextSetAt = -1;
    for (let r = row + 1; r < col.length && !next; r++) { const e = col[r]; if (e && e.kind === 'note' && e.stream === cov.stream && e.at > cov.at) { next = e; nextSetAt = g.sources[a.channel]?.[r]?.instrumentAt ?? -1; } }
    if (!next) return refuse('no later note in this pattern to give the old instrument back to, a different instrument would leak into the next pattern');
    // a later note that has its own Set Sample after the cut needs nothing put back
    if (!(nextSetAt > cov.at && nextSetAt < next.at)) splices.push([next.at - stream.offset, 0, [COMMAND_BASE, cov.instrument]]);
  }
  const old = file.subarray(stream.offset, stream.offset + stream.size);
  const parts: number[] = [];
  let from = 0;
  for (const [at, cutLen, put] of splices) { parts.push(...old.subarray(from, at), ...put); from = at + cutLen; }
  parts.push(...old.subarray(from));
  const grown = Uint8Array.from(parts);
  const pointers = g.patternPointerAts(stream.offset - HUNK_BYTES);
  if (pointers.length === 0) return refuse('no address table entry names this pattern');
  const hunk = be32(file, 28) * 4;
  const added = Math.ceil(grown.length / 4) * 4;
  const moved = new Uint8Array(file.length + added);
  moved.set(file.subarray(0, HUNK_BYTES + hunk));
  moved.set(grown, HUNK_BYTES + hunk);
  moved.set(file.subarray(HUNK_BYTES + hunk), HUNK_BYTES + hunk + added);
  put32(moved, 28, hunk / 4 + added / 4);
  put32(moved, 20, be32(file, 20) + added / 4); // the hunk table size word keeps its memory flag bits
  for (const at of pointers) put32(moved, at, hunk);
  return verify(moved, g, a, byte, warnings, file, where(a));
}

/** The new cell reads back (note, and the instrument when one was asked for), the song keeps its length, and every note
 * the module played before still plays with its own instrument. */
function verify(candidate: Uint8Array, g: RiffRaffGrid, a: Add, byte: number, warnings: string[], fallback: Uint8Array, at: string): Uint8Array {
  const again = buildRiffRaffGrid(candidate);
  const got = typeof again === 'string' ? undefined : cellAt(again, a.channel, a.pattern * ROWS_PER_PATTERN + a.row);
  const notesKept = (n: RiffRaffGrid): boolean => g.patterns.every((p, pi) => p.channels.every((ch, c) => ch.rows.every((was, r) => {
    if (was.note < 1 || was.note >= NOTE_OFF) return true;
    const now = n.patterns[pi]?.channels[c]?.rows[r];
    return now?.note === was.note && now.instrument === was.instrument;
  })));
  if (typeof again !== 'string' && again.rows === g.rows && got?.note === a.note && (a.instrument === 0 || a.note === NOTE_OFF || got.instrument === a.instrument) && notesKept(again)) return candidate;
  warnings.push(`${PREFIX} ${at}: the replayer would not play the new note (${byte}) on this row; it was not written.`);
  return fallback;
}
