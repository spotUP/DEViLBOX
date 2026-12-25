/**
 * cmfGrid.ts - Creative Music File (.cmf): the tracker grid is the event stream as the player plays it (cmfStream.ts), and
 * every note of it is a stored event that an edit writes over (cmfLayout).
 *
 * - One grid row is one player update: row k holds what the k-th update does, row 0 is the wait before the first. AdPlug
 *   counts the same updates, so the grid follows the player exactly (adplugTicksPerRow 1). Rows last as long as the delta
 *   time stored between them, so they are not of equal length.
 * - One column is one OPL voice, as the player hands them out; a song with percussion has the five drums in columns 7-11.
 * - Cell: the stored note (MIDI 60 is C-4), the program + 1, and the drum velocity and channel pitch as effects.
 * - Editing: the stream has a fixed length, so an edit changes bytes that are there. A note is written to its note on and to
 *   the event that ends it, an instrument to the program change it comes from (every note of that program change follows),
 *   and a removed note gets velocity 0. The player finds the note to end, and the voice to use, by searching what sounds, so
 *   every such edit is walked again: when any other note would start, end or sound differently, it is refused.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import { JO_NOTE_OFF, JO_ROWS_PER_PATTERN, joEffectEdit, joEffectsOf, joEmptyCell, joInstrumentRefusal, joLayout, joSetEffects, type JoEdit, type JoStoredEffect } from './jesperOlsenCells';
import { CMF_FX } from './cmfEffectGlyphs';
import { CMF_MELODIC_VOICES, CMF_NOTE_COUNT, CMF_PERCUSSION_COLUMNS, readCmfHeader, walkCmf, type CmfHeader, type CmfNote, type CmfStream } from './cmfStream';

export const CMF_FORMAT_ID = 'creativeMusicFile';

interface CmfRow {
  /** The note this cell starts, or null: a note off, or only a change of pitch. */
  note: CmfNote | null;
  off: boolean;
  effects: JoStoredEffect[];
}

export interface CmfGrid {
  header: CmfHeader;
  patterns: Pattern[];
  layout: UADEPatternLayout;
  numChannels: number;
  /** Notes no cell shows: another note took the voice within the same player update. */
  hidden: number;
}

export const CMF_DRUMS = ['Bass Drum', 'Snare Drum', 'Tom-Tom', 'Cymbal', 'Hi-Hat'];
const refuse = (refusal: string): JoEdit => ({ patches: [], refusal });

function cellOf(row: CmfRow): TrackerCell {
  const cell = joEmptyCell();
  if (row.note) {
    cell.note = row.note.note < CMF_NOTE_COUNT ? midiToNoteValue(row.note.note) : 0;
    cell.instrument = row.note.programAt < 0 ? 0 : row.note.program + 1;
  } else if (row.off) cell.note = JO_NOTE_OFF;
  joSetEffects(cell, row.effects.map((e) => [e.fx, e.value]));
  return cell;
}

function rowsOf(stream: CmfStream, numChannels: number): { rows: Array<CmfRow | undefined>; hidden: number } {
  const rows = new Array<CmfRow | undefined>((stream.updates + 1) * numChannels);
  const at = (update: number, column: number): CmfRow => (rows[update * numChannels + column] ??= { note: null, off: false, effects: [] });
  let hidden = 0;
  for (const n of stream.notes) {
    const row = at(n.start, n.column);
    if (row.note) hidden++;
    row.note = n;
  }
  for (const n of stream.notes) {
    if (!n.ended || rows[n.end * numChannels + n.column]?.note) continue;
    at(n.end, n.column).off = true;
  }
  for (const p of stream.pitch) {
    const { effects } = at(p.update, p.column), fx = CMF_FX[p.kind];
    // The last change of a player update is the one heard; tuning up and down set one value.
    const isTune = fx === CMF_FX.tuneUp || fx === CMF_FX.tuneDown;
    const same = effects.findIndex((e) => e.fx === fx || (isTune && (e.fx === CMF_FX.tuneUp || e.fx === CMF_FX.tuneDown)));
    effects.splice(same < 0 ? effects.length : same, 1, { fx, at: p.at, value: p.value });
  }
  for (const row of rows) {
    const n = row?.note;
    if (!row || !n) continue;
    if (n.drum) row.effects.unshift({ fx: CMF_FX.velocity, at: n.at + 1, value: n.velocity, ...(n.fixed && { fixed: 'the song stores a note off here, which the player turns into a note at full level' }) });
    if (n.note >= CMF_NOTE_COUNT) row.effects.push({ fx: CMF_FX.noteByte, at: n.at, value: n.note, fixed: 'this effect only shows the stored note, which is above the notes the chip has' });
    if (n.ended && n.end === n.start) row.effects.push({ fx: CMF_FX.keyOff, at: n.at, value: 0, fixed: 'this effect only shows that the note ends where it starts' });
  }
  return { rows, hidden };
}

/** What the checks below need of a decoded note; `at` is the file offset of its note byte. */
export interface StreamNote { at: number; note: number; start: number; end: number }

/** Why the patched stream does not play every note as before but for the edited note's own change, or null. */
export function streamRefusal(before: { notes: StreamNote[] }, after: { notes: StreamNote[] }, edited: StreamNote, removed: boolean): string | null {
  const now = new Map(after.notes.map((n) => [n.at, n]));
  if (removed && now.has(edited.at)) return 'the player would still start a note here';
  if (now.size !== before.notes.length - (removed ? 1 : 0)) return 'another note of the same MIDI channel has this pitch here, and the player would mix the two up';
  for (const n of before.notes) {
    if (removed && n === edited) continue;
    const m = now.get(n.at);
    if (!m || m.start !== n.start || m.end !== n.end || (n !== edited && m.note !== n.note)) {
      return removed ? 'without this note the player would give another note a different length'
        : 'another note of the same MIDI channel has this pitch here, and the player would mix the two up';
    }
  }
  return null;
}

/** The grid of an AdPlug event stream, one row per player update, cut every 64 rows. */
export function streamPatterns(
  gridRows: number, numChannels: number, cellAt: (gridRow: number, channel: number) => TrackerCell | undefined,
  channelName: (channel: number) => string, sourceFile: string, originalInstrumentCount: number,
): Pattern[] {
  const numPatterns = Math.ceil(gridRows / JO_ROWS_PER_PATTERN);
  return Array.from({ length: numPatterns }, (_, p): Pattern => {
    const first = p * JO_ROWS_PER_PATTERN, length = Math.min(JO_ROWS_PER_PATTERN, gridRows - first);
    return {
      id: `pattern-${p}`, name: `Rows ${first}-${first + length - 1}`, length,
      channels: Array.from({ length: numChannels }, (_, ch) => {
        const lines = Array.from({ length }, (_, r) => cellAt(first + r, ch) ?? joEmptyCell());
        const effectCols = Math.max(2, ...lines.map((c) => joEffectsOf(c).length));
        return {
          id: `channel-${ch}`, name: channelName(ch),
          muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null, rows: lines,
          ...(effectCols > 2 ? { channelMeta: { importedFromMOD: false, effectCols } } : {}),
        };
      }),
      importMetadata: {
        sourceFormat: 'AdPlug', sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: numChannels, originalPatternCount: numPatterns, originalInstrumentCount,
      },
    };
  });
}

export function cmfGrid(data: Uint8Array, filename: string): CmfGrid | null {
  const header = readCmfHeader(data);
  if (!header) return null;
  const stream = walkCmf(data, header.music);
  const numChannels = stream.percussion ? CMF_PERCUSSION_COLUMNS : CMF_MELODIC_VOICES;
  const { rows, hidden } = rowsOf(stream, numChannels);
  const gridRows = stream.updates + 1;
  const numPatterns = Math.ceil(gridRows / JO_ROWS_PER_PATTERN);
  const rowAt = (g: number, ch: number): CmfRow | undefined => rows[g * numChannels + ch];

  const walked = (note: CmfNote, patches: Array<[number, number]>, removed: boolean): JoEdit => {
    const bytes = data.slice();
    for (const [o, v] of patches) bytes[o] = v;
    const refusal = streamRefusal(stream, walkCmf(bytes, header.music), note, removed);
    return refusal ? refuse(refusal) : { patches, refusal: null };
  };

  const edit = (row: CmfRow, cell: TrackerCell): JoEdit => {
    const n = row.note, shown = cellOf(row), effects = joEffectsOf(cell);
    if (n && shown.note && !cell.note) {
      if (n.fixed) return refuse('the song stores a note off here, which the player turns into a note; it cannot be removed');
      const kept = effects.length ? joEffectEdit(row.effects, effects) : null;
      if (kept?.refusal || kept?.patches.length) return refuse('remove the note without changing its effects');
      return walked(n, [[n.at + 1, 0]], true);
    }
    const patches: Array<[number, number]> = [];
    if (cell.note !== shown.note) {
      const midi = noteValueToMidi(cell.note);
      if (!n) return refuse(row.off ? 'the voice stops here; the song stores no note at this place' : 'the song stores only a change of pitch here, no note');
      if (!shown.note) return refuse('the stored note is above the notes the chip has');
      if (midi === null) return refuse('a note ends where its note off is stored; this place holds a note');
      patches.push([n.at, midi]);
      if (n.offAt >= 0) patches.push([n.offAt, midi]);
    }
    const instrument = joInstrumentRefusal(cell.instrument, shown.instrument, (i) => i >= 1 && i <= header.instrumentCount && i <= 0x80);
    if (instrument) return refuse(instrument);
    if (n && cell.instrument !== shown.instrument) patches.push([n.programAt, cell.instrument - 1]);
    const values = joEffectEdit(row.effects, effects);
    if (values.refusal) return refuse(values.refusal);
    if (values.patches.some(([, v]) => v > 0x7f)) return refuse('this value goes from 00 to 7F');
    if (values.patches.some(([o, v]) => n && o === n.at + 1 && v === 0)) return refuse('velocity 0 is a note off; remove the note instead');
    if (n && patches.length) {
      const checked = walked(n, patches, false);
      if (checked.refusal) return checked;
    }
    return { patches: [...patches, ...values.patches], refusal: null };
  };

  const layout = joLayout<CmfRow>({
    formatId: CMF_FORMAT_ID, numChannels, numPatterns, moduleSize: data.length, gridRows, rowAt,
    noteAt: (row) => row.note?.at ?? -1,
    bytesOf: (row) => [...(row.note ? [row.note.at, ...(row.note.programAt < 0 ? [] : [row.note.programAt])] : []), ...row.effects.filter((e) => !e.fixed).map((e) => e.at)],
    withBytes: (row, bytes) => ({
      ...row,
      note: row.note && { ...row.note, note: bytes.get(row.note.at) ?? row.note.note, program: bytes.get(row.note.programAt) ?? row.note.program },
      effects: row.effects.map((e) => (e.fixed ? e : { ...e, value: bytes.get(e.at) ?? e.value })),
    }),
    cell: cellOf, edit,
    transpose: () => 0,
  });

  const patterns = streamPatterns(gridRows, numChannels, (g, ch) => { const row = rowAt(g, ch); return row && cellOf(row); },
    (ch) => (stream.percussion && ch >= 6 ? CMF_DRUMS[ch - 6] : `Voice ${ch + 1}`), filename, header.instrumentCount);
  return { header, patterns, layout, numChannels, hidden };
}

export interface GridPlace { pattern: number; row: number; channel: number }

/**
 * The notes of the edited grid that `edited` (the module with all edits written) does not play as the grid shows: edits
 * are checked one at a time while typing, and two of them together can meet on one pitch of a MIDI channel.
 */
export function cmfNotesNotPlayed(source: Uint8Array, edited: Uint8Array, patterns: readonly Pattern[]): GridPlace[] {
  const header = readCmfHeader(source);
  if (!header) return [];
  const stream = walkCmf(source, header.music);
  const numChannels = stream.percussion ? CMF_PERCUSSION_COLUMNS : CMF_MELODIC_VOICES;
  const shown = rowsOf(stream, numChannels).rows.map((row) => (row?.note && row.note.note < CMF_NOTE_COUNT ? row.note : undefined));
  return notesNotPlayed(shown, numChannels, walkCmf(edited, header.music).notes, midiToNoteValue, patterns);
}

/** `shown`: the note each grid cell was loaded with, by grid row and channel; `played`: the notes of the edited module. */
export function notesNotPlayed(
  shown: ReadonlyArray<StreamNote | undefined>, numChannels: number, played: StreamNote[], noteValue: (stored: number) => number, patterns: readonly Pattern[],
): GridPlace[] {
  const now = new Map(played.map((n) => [n.at, n]));
  const out: GridPlace[] = [];
  shown.forEach((n, i) => {
    if (!n) return;
    const g = Math.floor(i / numChannels), channel = i % numChannels;
    const pattern = Math.floor(g / JO_ROWS_PER_PATTERN), row = g % JO_ROWS_PER_PATTERN;
    const cell = patterns[pattern]?.channels[channel]?.rows[row], m = now.get(n.at);
    const plays = cell?.note ? !!m && m.start === n.start && m.end === n.end && noteValue(m.note) === cell.note : !m;
    if (!plays) out.push({ pattern, row, channel });
  });
  return out;
}
