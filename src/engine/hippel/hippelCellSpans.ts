/**
 * Where each tracker-grid cell of a Jochen Hippel module lives in its file.
 *
 * Hippel songs play from their own bytes in libtfmxaudiodecoder, so a grid edit
 * is heard only once it is written back into those bytes and the module is
 * reloaded. The grid is not a plain view of the bytes: each track step adds a
 * note transpose (and in 7V an instrument transpose) on the way to the grid,
 * and a 7V pattern or CoSo block is shared by every step that references it.
 *
 * Each parser's decode loop records, for every cell it decodes, the byte span
 * it came from, the cell as decoded, and how to encode a new cell into that
 * span with the step's transpose undone. The patcher then writes only cells
 * that differ from what was decoded, so an unedited cell never rewrites its
 * bytes (which would lose bits the grid does not show, and would overwrite an
 * edit made through another step sharing the same pattern).
 */
import type { TrackerCell } from '@/types';
import { noteValueToPitch } from '@/lib/tracker/noteValue';

export interface HippelCellSpan {
  /** File offset of the cell's bytes. */
  offset: number;
  /** Byte length of the span; an encoding of another length cannot be written. */
  length: number;
  /** The cell as the parser decoded it from these bytes. */
  baseline: TrackerCell;
  /**
   * The cell as the file decodes it, when that depends on the cell itself: a
   * Hippel note shows the pitch the sound sequence plays, which the cell
   * carries (`hippelSeq`) because only the decoder knows it. Absent: `baseline`.
   */
  baselineFor?(cell: TrackerCell): TrackerCell;
  /**
   * Bytes for `cell` in this span, or null when it cannot be written in place.
   * `file` is the module being patched, for bits the grid does not carry.
   */
  encode(cell: TrackerCell, file: Uint8Array): Uint8Array | null;
  /**
   * Bytes outside the cell's span that the cell's volume column shows: in 7V
   * the step's voice-volume command in the track table, drawn on row 0.
   * Absent when the cell shows no volume; a volume edit on such a cell is
   * refused.
   */
  aux?: HippelAuxSpan;
  /**
   * The step's note transpose (semitones) and instrument transpose the cell is
   * shown under. A block shared by several steps holds one byte that each copy
   * shows plus its own transpose, so a value typed onto an empty field lands in
   * the block as (typed - this transpose). Absent: 0.
   */
  transpose?: { note: number; instrument: number };
}

/** A byte run elsewhere in the file that one cell's volume column edits. */
export interface HippelAuxSpan {
  offset: number;
  length: number;
  encode(cell: TrackerCell, file: Uint8Array): Uint8Array | null;
}

/** Spans by [pattern][channel][row]; null where a row has no bytes behind it. */
export type HippelCellSpans = (HippelCellSpan | null)[][][];

export interface HippelPatchResult {
  bytes: Uint8Array;
  /** Cells written. */
  written: number;
  /** Edited cells that could not be written in place, as `pattern:channel:row`. */
  refused: string[];
}

interface GridPattern { channels: Array<{ rows: TrackerCell[] }> }

/** The fields the cell's own bytes carry; anything else is not in the file. */
function differs(a: TrackerCell, b: TrackerCell): boolean {
  return (a.note ?? 0) !== (b.note ?? 0) || (a.instrument ?? 0) !== (b.instrument ?? 0)
    // The effect columns: CoSo shows its row speed (FE n / FD n) and the note's Portamento / Frequency Sequence parameter there.
    || (a.effTyp ?? 0) !== (b.effTyp ?? 0) || (a.eff ?? 0) !== (b.eff ?? 0)
    || (a.effTyp2 ?? 0) !== (b.effTyp2 ?? 0) || (a.eff2 ?? 0) !== (b.eff2 ?? 0);
}

/** The volume column, which lives in other bytes (see `HippelCellSpan.aux`). */
function volumeDiffers(a: TrackerCell, b: TrackerCell): boolean {
  return (a.volume ?? 0) !== (b.volume ?? 0);
}

function isEmpty(c: TrackerCell): boolean {
  return (c.note ?? 0) === 0 && (c.instrument ?? 0) === 0;
}

/** Write every edited cell of `patterns` into a copy of `original`. */
export function patchEditedCells(
  original: Uint8Array,
  spans: HippelCellSpans,
  patterns: readonly GridPattern[],
  /**
   * The sound-sequence transpose a note of this instrument plays under (instrument.metadata.hippelKeySeq: what a typed key
   * subtracts). A note put on a blank row carries none of its own, so it takes the instrument's, or the typed pitch would
   * come out that far higher once the module is played (G5).
   */
  keySeq: (instrument: number) => number = () => 0,
): HippelPatchResult {
  const bytes = original.slice();
  const refused: string[] = [];
  let written = 0;
  // A block the module reuses (one CoSo / 7V pattern behind several steps or voices) has one set of bytes for every grid
  // cell it shows up as. Writing it in place changes all of them, so it is written only when those cells agree; otherwise
  // the edit is refused, never written over the cells that still show the old value.
  const sharers = new Map<number, Array<{ cell: TrackerCell; base: TrackerCell; span: HippelCellSpan }>>();
  // The volume column lives in other bytes (aux: in 7V the step's voice-volume command), shared by the cells that show
  // the same aux bytes, not by the cells that share the block.
  const volumeSharers = new Map<number, TrackerCell[]>();
  for (let p = 0; p < patterns.length; p++) {
    const channels = patterns[p]?.channels ?? [];
    for (let ch = 0; ch < channels.length; ch++) {
      const rows = channels[ch]?.rows ?? [];
      for (let r = 0; r < rows.length; r++) {
        const span = spans[p]?.[ch]?.[r];
        const cell = rows[r];
        if (!span || !cell) continue;
        const list = sharers.get(span.offset);
        const entry = { cell, base: span.baselineFor?.(cell) ?? span.baseline, span };
        if (list) list.push(entry); else sharers.set(span.offset, [entry]);
        if (span.aux) {
          const vol = volumeSharers.get(span.aux.offset);
          if (vol) vol.push(cell); else volumeSharers.set(span.aux.offset, [cell]);
        }
      }
    }
  }
  // Each step has its own note transpose, so copies show one block as different pitches: they agree when they moved by the
  // same interval from what each decoded as (the linked edit keeps them so), not when they show the same pitch.
  // A cleared field has no interval: every copy of a cleared field agrees. A value typed onto an empty field has no
  // interval either: copies agree when they put the same stored value in the block (shown value less their own transpose).
  // A note interval is counted in pitch (the octave below C-0 is stored -12..-1, so stored values skip 0).
  const instStep = (v: number | undefined, b: number | undefined, t: number) =>
    ((v ?? 0) === 0 ? 'clear' : (b ?? 0) === 0 ? `stored ${(v ?? 0) - t}` : (v ?? 0) - (b ?? 0));
  const noteStep = (v: number | undefined, b: number | undefined, t: number) => {
    const pv = noteValueToPitch(v ?? 0);
    const pb = noteValueToPitch(b ?? 0);
    if (pv !== null && pb !== null) return pv - pb;
    if (pv !== null && (b ?? 0) === 0) return `stored ${pv - t}`;
    return (v ?? 0) === 0 ? 'clear' : (v ?? 0) - (b ?? 0);
  };
  const agreeNote = (span: HippelCellSpan, cell: TrackerCell, base: TrackerCell): boolean =>
    (sharers.get(span.offset) ?? []).every((o) =>
      instStep(o.cell.instrument, o.base.instrument, o.span.transpose?.instrument ?? 0) === instStep(cell.instrument, base.instrument, span.transpose?.instrument ?? 0)
      && noteStep(o.cell.note, o.base.note, o.span.transpose?.note ?? 0) === noteStep(cell.note, base.note, span.transpose?.note ?? 0));
  const agreeVolume = (auxOffset: number, cell: TrackerCell): boolean =>
    (volumeSharers.get(auxOffset) ?? []).every((o) => !volumeDiffers(cell, o));
  for (let p = 0; p < patterns.length; p++) {
    const channels = patterns[p]?.channels ?? [];
    for (let ch = 0; ch < channels.length; ch++) {
      const rows = channels[ch]?.rows ?? [];
      for (let r = 0; r < rows.length; r++) {
        const cell = rows[r];
        if (!cell) continue;
        const span = spans[p]?.[ch]?.[r] ?? null;
        if (!span) {
          if (!isEmpty(cell) || (cell.volume ?? 0) !== 0) refused.push(`${p}:${ch}:${r}`);
          continue;
        }
        if (differs(cell, span.baselineFor?.(cell) ?? span.baseline)) {
          if (!agreeNote(span, cell, span.baselineFor?.(cell) ?? span.baseline)) { refused.push(`${p}:${ch}:${r}`); continue; }
          const seq = cell.hippelSeq === undefined && (span.baseline.note ?? 0) === 0 ? keySeq(cell.instrument ?? 0) : 0;
          const enc = span.encode(seq !== 0 ? { ...cell, hippelSeq: seq } : cell, bytes);
          if (!enc || enc.length !== span.length) { refused.push(`${p}:${ch}:${r}`); continue; }
          bytes.set(enc, span.offset);
          written++;
        }
        if (volumeDiffers(cell, span.baseline)) {
          const aux = span.aux;
          if (aux && !agreeVolume(aux.offset, cell)) { refused.push(`${p}:${ch}:${r}`); continue; }
          const enc = aux ? aux.encode(cell, bytes) : null;
          if (!aux || !enc || enc.length !== aux.length) { refused.push(`${p}:${ch}:${r}`); continue; }
          bytes.set(enc, aux.offset);
          written++;
        }
      }
    }
  }
  return { bytes, written, refused };
}

/**
 * The grid row a voice is on, from where it reads: the last cell whose bytes
 * start before `offset`, the file offset of the voice's next pattern byte.
 * Row 0 when the step has no cells before it. A CoSo event lasts several steps
 * and the grid lays it out over them (its cell, then empty rows up to the next
 * cell); `wait` is the steps of the event still to come after the playing one
 * (the decoder's pattCompressCount), so the row moves one step at a time inside
 * the event. wait < 0 (other Hippel formats: one row per step): the cell's row.
 */
export function hippelRowAt(spans: HippelCellSpans, step: number, offset: number, channel = 0, wait = -1): number {
  const cells = spans[step]?.[channel];
  if (!cells) return 0;
  let row = 0;
  for (let r = 0; r < cells.length; r++) {
    const c = cells[r];
    if (c && c.offset < offset) row = r;
  }
  if (wait < 0) return row;
  let end = row + 1; // the event's rows end at the next cell or the step's end
  while (end < cells.length && !cells[end]) end++;
  return Math.max(row, end - 1 - wait);
}
