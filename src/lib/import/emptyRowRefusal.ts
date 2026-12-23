/**
 * Formats whose stream has one stored event per sounding row and whose writer cannot insert another (ADD_ON_EMPTY_ROW
 * 'fail' or 'some'): a note typed on a row without a stored note has no byte. The export would drop it, so the grid refuses it.
 */
import type { UADEPatternLayout, UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { ADD_ON_EMPTY_ROW } from './gridProvenance';

const refuses = (formatId: string): boolean => ['fail', 'some'].includes(ADD_ON_EMPTY_ROW[formatId]);

/** The cells with a stored byte that takes a note: the variable layout's noteBytes and its one-byte rests (holds of span 0). Built once per loaded song. */
const noteCells = new WeakMap<UADEVariablePatternLayout, Set<string>>();

/** Why `note`, typed over `was`, has no byte in the module at this cell, or null when it has one (or nothing changed). */
export function emptyRowRefusal(
  layout: UADEPatternLayout | null | undefined, variable: UADEVariablePatternLayout | null | undefined,
  pattern: number, channel: number, row: number, note: number, was: number,
): string | null {
  if (note === 0 || note === was) return null;
  const reason = 'The module has no note stored on this row';
  if (variable?.noteBytes && refuses(variable.formatId)) {
    let cells = noteCells.get(variable);
    if (!cells) noteCells.set(variable, cells = new Set([...variable.noteBytes, ...(variable.holds ?? []).filter((h) => h.span === 0)].map((n) => `${n.pattern}:${n.channel}:${n.row}`)));
    return cells.has(`${pattern}:${channel}:${row}`) ? null : reason;
  }
  if (layout?.getCellFileOffset && refuses(layout.formatId)) {
    return layout.getCellFileOffset(pattern, row, channel) < 0 ? reason : null;
  }
  return null;
}
