/**
 * dynamicSynthesizerEdits.ts - write the Dynamic Synthesizer grid's edits back into the module (phase B).
 *
 * A pattern word is `note << 8 | sample` (0 = nothing, 0x8000 = note off). The grid shows the note looked up as
 * (high byte + the position's note add + 1) in the 64 entry period table, and the instrument as (low nibble + the
 * position's sample add + 1, so sample 0 is instrument 1). An edited cell is a same-length patch of that one 16-bit word:
 *   - note: the high byte, chosen so the lookup lands on a table entry that reads as the new note;
 *   - instrument: the low nibble (1 and the sample add are subtracted; the result must fit a nibble).
 * A pattern is shared by every position that plays it, so an edit shows wherever the pattern plays. A note on an empty row
 * overwrites that step's zero word in place. A note removed or turned into a note off writes 0 or 0x8000 into that word. Edits the pattern cannot hold - a volume or effect
 * (the format has none) - are refused with a warning and nothing is written for them. After patching, the grid is
 * decoded again and every edited cell must read back as edited, otherwise its patch is taken out again.
 */
import type { Pattern, TrackerCell } from '@/types';
import { buildDnsGrid, dnsShownCell, type DnsGrid } from './dynamicSynthesizerGrid';

const NOTE_OFF = 97;
const NOTE_OFF_WORD = 0x8000;

export interface DnsEditResult {
  data: Uint8Array;
  /** Words changed in the module. */
  patched: number;
  warnings: string[];
}

interface Edit { pattern: number; channel: number; row: number; note: number; instrument: number; offset: number; word: number }

const getWord = (b: Uint8Array, o: number): number => ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
const setWord = (b: Uint8Array, o: number, w: number): void => { b[o] = (w >> 8) & 0xff; b[o + 1] = w & 0xff; };
const where = (e: { pattern: number; channel: number; row: number }): string => `voice ${e.channel + 1}, position ${e.pattern}, row ${e.row}`;

function otherFieldsDiffer(a: TrackerCell, b: TrackerCell): boolean {
  const x = a as unknown as Record<string, number | undefined>;
  const y = b as unknown as Record<string, number | undefined>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (k === 'note' || k === 'instrument') continue;
    if ((x[k] ?? 0) !== (y[k] ?? 0)) return true;
  }
  return false;
}

/** The edits of `patterns` against the grid decoded from the untouched module, as byte patches in `data`. */
export function applyDnsGridEdits(original: Uint8Array, patterns: readonly Pattern[], subsong = 0): DnsEditResult {
  const data = new Uint8Array(original);
  const warnings: string[] = [];
  const base = buildDnsGrid(original, subsong);
  if (typeof base === 'string') return { data, patched: 0, warnings };
  if (patterns.length !== base.patterns.length) {
    warnings.push(`Dynamic Synthesizer: the grid has ${patterns.length} positions, the module decodes to ${base.patterns.length}; nothing was written.`);
    return { data, patched: 0, warnings };
  }

  const claimed = new Map<number, number>();
  const accepted: Edit[] = [];

  patterns.forEach((pat, pi) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const was = base.patterns[pi]?.channels[c]?.rows[r];
    if (!was) return;
    const noteChanged = cell.note !== was.note;
    const instChanged = cell.instrument !== was.instrument;
    const otherChanged = otherFieldsDiffer(cell, was);
    if (!noteChanged && !instChanged && !otherChanged) return;
    const at = { pattern: pi, channel: c, row: r };
    if (otherChanged) {
      warnings.push(`Dynamic Synthesizer ${where(at)}: volume and effect columns are not stored in this format; that change was not written.`);
      if (!noteChanged && !instChanged) return;
    }
    const src = base.rowSources[pi]?.[c]?.[r];
    // a pattern is fixed size, one word per step: a note on an empty step (word 0) overwrites that word in place, no stream grows
    const empty = was.note === 0 && cell.note >= 1 && cell.note < NOTE_OFF;
    // a note removed or turned into a note off is the same one-word patch: 0 (nothing) or 0x8000 (note off)
    const clears = (cell.note === 0 || cell.note === NOTE_OFF) && was.note >= 1 && was.note <= NOTE_OFF && cell.note !== was.note;
    if (clears && src) {
      const w = cell.note === 0 ? 0 : NOTE_OFF_WORD;
      const other = claimed.get(src.wordAt);
      if (other !== undefined && other !== w) {
        warnings.push(`Dynamic Synthesizer ${where(at)}: another edited row shares this pattern word with a different value; this edit was not written.`);
        return;
      }
      claimed.set(src.wordAt, w);
      accepted.push({ ...at, note: cell.note, instrument: 0, offset: src.wordAt, word: w });
      return;
    }
    if (!src || (!empty && (was.note < 1 || was.note >= NOTE_OFF))) {
      warnings.push(`Dynamic Synthesizer ${where(at)}: this change would alter what the fixed-size pattern holds; the edit was not written.`);
      return;
    }
    let word = getWord(original, src.wordAt);
    if (noteChanged) {
      const idx = cell.note >= 1 && cell.note < NOTE_OFF ? base.tableNotes.indexOf(cell.note) : -1;
      if (idx < 0) {
        warnings.push(`Dynamic Synthesizer ${where(at)}: note ${cell.note} is not in the module's period table; the note was not written.`);
        return;
      }
      word = (word & 0x00ff) | (((idx - src.noteAdd - 1) & 0xff) << 8);
    }
    // an empty step keeps the instrument the position's sample add gives it when the cell names none
    const shownInstrument = empty && cell.instrument === 0 ? src.sampleAdd + 1 : cell.instrument;
    if (instChanged && !(empty && cell.instrument === 0)) {
      const nibble = (cell.instrument - 1 - src.sampleAdd) & 0xff;
      if (nibble > 0xf) {
        warnings.push(`Dynamic Synthesizer ${where(at)}: instrument ${cell.instrument} is out of reach of this position's sample add; the instrument was not written.`);
        return;
      }
      word = (word & 0xfff0) | nibble;
    }
    if (word === 0 || word === NOTE_OFF_WORD || dnsShownCell(word, src.noteAdd, src.sampleAdd, base.tableNotes).note !== (noteChanged ? cell.note : was.note)) {
      warnings.push(`Dynamic Synthesizer ${where(at)}: the replayer cannot play this note here; the edit was not written.`);
      return;
    }
    const other = claimed.get(src.wordAt);
    if (other !== undefined && other !== word) {
      warnings.push(`Dynamic Synthesizer ${where(at)}: another edited row shares this pattern word with a different value; this edit was not written.`);
      return;
    }
    claimed.set(src.wordAt, word);
    accepted.push({ ...at, note: cell.note, instrument: shownInstrument, offset: src.wordAt, word });
  })));

  const writeAll = (edits: Edit[]): void => {
    data.set(original);
    for (const e of edits) setWord(data, e.offset, e.word);
  };

  let live = accepted;
  for (let pass = 0; pass < 3 && live.length > 0; pass++) {
    writeAll(live);
    const again: DnsGrid | string = buildDnsGrid(data, subsong);
    const failed = live.filter((e) => {
      const got = typeof again === 'string' ? undefined : again.patterns[e.pattern]?.channels[e.channel]?.rows[e.row];
      return !(got?.note === e.note && got.instrument === e.instrument);
    });
    if (failed.length === 0) break;
    for (const e of failed) warnings.push(`Dynamic Synthesizer ${where(e)}: the replayer would play this row differently than it is shown after the change; it was not written.`);
    live = live.filter((e) => !failed.includes(e));
  }
  writeAll(live);
  return { data, patched: new Set(live.map((e) => e.offset)).size, warnings };
}
