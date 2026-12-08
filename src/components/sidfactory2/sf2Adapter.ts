/**
 * sf2Adapter.ts — Maps SF2 store data to format-agnostic FormatChannel[].
 *
 * Follows the same pattern as gtuAdapter.ts — converts SF2-specific
 * sequence/order data into the shared PatternEditorCanvas format.
 */

import type { ColumnDef, FormatCell, FormatChannel } from '@/components/shared/format-editor-types';
import type { SF2SeqEvent, SF2OrderList, SF2NotationMode } from '@/stores/useSF2Store';
import { headerChars } from '@/lib/tracker/caretGeometry';

const NOTE_NAMES_SHARP = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const NOTE_NAMES_FLAT  = ['C-', 'Db', 'D-', 'Eb', 'E-', 'F-', 'Gb', 'G-', 'Ab', 'A-', 'Bb', 'B-'];

export function sf2NoteToString(note: number, transpose = 0, notation: SF2NotationMode = 'sharp'): string {
  if (note === 0) return '---';      // rest (matches original)
  if (note === 0x7E) return '+++';   // tie/hold (matches original)
  if (note >= 0x70) return '---';    // reserved

  // Apply transposition for display (matches original component_track.cpp)
  const transposed = note + transpose;
  if (transposed < 0x01 || transposed >= 0x60) return '???'; // out of range after transpose

  const n = transposed - 1;
  const octave = Math.floor(n / 12);
  const names = notation === 'flat' ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  const name = names[n % 12];
  return `${name}${octave}`;
}

function sf2InstToString(val: number): string {
  if (val === 0 || val === 0x80) return '--'; // no change / empty
  if (val === 0x90) return '**';              // tie instrument (matches original)
  if (val > 0x1F && val < 0x80) return '??';  // invalid instrument value
  return (val & 0x1F).toString(16).toUpperCase().padStart(2, '0');
}

function sf2CmdToString(val: number): string {
  if (val === 0 || val === 0x80) return '--'; // no command / empty
  if (val > 0x3F && val < 0x80) return '??';  // invalid command value
  return (val & 0x3F).toString(16).toUpperCase().padStart(2, '0');
}

// Column definitions: Instrument | Command | Note
// Matches original SF2 editor column order (left to right)
export const SF2_COLUMNS: ColumnDef[] = [
  {
    key: 'instrument',
    label: 'Instrument', headerChars: headerChars('Instrument'),
    charWidth: 2,
    type: 'hex',
    color: '#60e060',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    hexDigits: 2,
    formatter: sf2InstToString,
  },
  {
    key: 'command',
    label: 'Command', headerChars: headerChars('Command'),
    charWidth: 2,
    type: 'hex',
    color: '#ffcc00',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    hexDigits: 2,
    formatter: sf2CmdToString,
  },
  {
    key: 'note',
    label: 'Note',
    charWidth: 3,
    type: 'note',
    color: '#ff6666',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    formatter: sf2NoteToString,
    noteBase: 1,
    noteCount: 95,
  },
];

/**
 * Convert SF2 sequences + order lists to FormatChannel[] for the shared pattern editor.
 *
 * At a given order position, each track plays a specific sequence.
 * We look up each track's sequence and build a FormatChannel per track.
 */
export function sf2ToFormatChannels(
  trackCount: number,
  orderLists: SF2OrderList[],
  sequences: Map<number, SF2SeqEvent[]>,
  currentOrderPos: number,
  notation: SF2NotationMode = 'sharp',
): FormatChannel[] {
  const result: FormatChannel[] = [];
  let maxRows = 0;

  // First pass: find max sequence length at this position
  for (let t = 0; t < trackCount; t++) {
    const ol = orderLists[t];
    if (!ol || currentOrderPos >= ol.entries.length) continue;
    const seqIdx = ol.entries[currentOrderPos].seqIdx;
    const seq = sequences.get(seqIdx);
    if (seq && seq.length > maxRows) maxRows = seq.length;
  }
  if (maxRows === 0) maxRows = 64;

  for (let t = 0; t < trackCount; t++) {
    const ol = orderLists[t];
    const entry = ol && currentOrderPos < ol.entries.length ? ol.entries[currentOrderPos] : null;
    const seqIdx = entry?.seqIdx ?? 0;
    const seq = sequences.get(seqIdx);
    const rows: FormatCell[] = [];

    // Transposition: original stores notes as absolute, displays with transpose applied
    // transpose = rawByte - 0xA0 (0xA0 = no transposition)
    const transpose = entry ? (entry.transpose - 0xA0) : 0;

    for (let r = 0; r < maxRows; r++) {
      if (seq && r < seq.length) {
        const ev = seq[r];
        rows.push({
          note: ev.note,
          instrument: ev.instrument,
          command: ev.command,
        });
      } else {
        rows.push({ note: 0, instrument: 0, command: 0 });
      }
    }

    // Build per-channel columns with transpose-aware note formatter
    const channelColumns: ColumnDef[] = [
      SF2_COLUMNS[0],
      SF2_COLUMNS[1],
      {
        ...SF2_COLUMNS[2],
        formatter: (val: number) => sf2NoteToString(val, transpose, notation),
      },
    ];

    const transLabel = transpose !== 0 ? ` T${transpose > 0 ? '+' : ''}${transpose}` : '';
    result.push({
      label: `CH${t + 1} S${String(seqIdx).padStart(2, '0')}${transLabel}`,
      patternLength: maxRows,
      rows,
      isPatternChannel: true,
      columns: channelColumns,
    });
  }

  return result;
}
