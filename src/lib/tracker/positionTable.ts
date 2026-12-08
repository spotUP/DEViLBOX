/**
 * Turns a song's read-only PositionTable (text cells) into the channels SongOrderMatrix draws.
 * One matrix channel per voice; each cell value is the row number and the formatter looks the text up.
 */
import type { PositionTable } from '@/types/tracker';
import type { FormatChannel } from '@/components/shared/format-editor-types';
import { headerChars } from './caretGeometry';

/** A position-list number as upper-case hex, `digits` wide. */
export function positionHex(value: number, digits = 2): string {
  return (value & (16 ** digits - 1)).toString(16).toUpperCase().padStart(digits, '0');
}

export function positionTableChannels(table: PositionTable): FormatChannel[] {
  const length = Math.max(1, ...table.voices.map((voice) => voice.rows.length));
  return table.voices.map((voice) => ({
    label: voice.label,
    patternLength: length,
    rows: Array.from({ length }, (_, r) => Object.fromEntries(voice.columns.map((_, c) => [`c${c}`, r]))),
    columns: voice.columns.map((label, c) => {
      const width = Math.max(1, ...voice.rows.map((row) => (row[c] ?? '').length));
      return {
        key: `c${c}`, label, headerChars: headerChars(label), charWidth: width, type: 'hex' as const,
        color: 'var(--color-text)', emptyColor: 'var(--color-border-light)', emptyValue: undefined, // theme tokens, resolved by toColumnSpec as the format adapters do
        formatter: (r: number) => (voice.rows[r]?.[c] ?? '').padEnd(width),
      };
    }),
  }));
}
