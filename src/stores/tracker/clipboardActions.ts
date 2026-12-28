/**
 * Clipboard Actions — pure helper functions for copy / cut / paste operations.
 *
 * All functions that modify pattern data expect to run on immer drafts.
 */

import { MIX_COLUMNS } from '@/lib/tracker/mixColumns';
import { cloneExtraNotes, clearExtraField, copyExtraField, mergeExtraField } from '@/lib/tracker/noteColumns';
import type {
  Pattern,
  TrackerCell,
  ClipboardData,
  BlockSelection,
  CursorPosition,
} from '@typedefs';
import { EMPTY_CELL } from '@typedefs';

// Mask constants come from the shared leaf module. Re-exported so the store
// doesn't need two imports for paste logic.
import {
  MASK_NOTE,
  MASK_INSTRUMENT,
  MASK_VOLUME,
  MASK_EFFECT,
  MASK_EFFECT2,
} from '../editorMasks';
export { MASK_NOTE, MASK_INSTRUMENT, MASK_VOLUME, MASK_EFFECT, MASK_EFFECT2 };

import { isFullCellSelection, isSparseColumnSelection } from '@/lib/tracker/clipboardSelectionScope';
import { EFFECT_FIELDS, effectTypeAt, effectValueAt } from '@/lib/tracker/shownEffectColumns';
import { HYBRID_FIRST_COLUMN_ONLY, HYBRID_GRID_COLUMNS, HYBRID_MAX_COLUMNS, hybridColumnBytes, hybridColumnFields, hybridFreeColumn, hybridGridSlot, hybridPlacedCommand } from '@/engine/amigahybrid/amigaHybridCommands';

const hasMaskBit = (mask: number, bit: number): boolean => (mask & bit) !== 0;

/**
 * A channel written by name (Amiga Hybrid, effectNotation 'named') has commands of three fields, up to four per cell.
 * They are carried as whole commands; the pairs of the other formats would tear them apart.
 *
 * A whole cell is carried by command place (ALL_COMMANDS), so the file order of its commands stays. A selection of single
 * columns names grid columns (GRID_COLUMNS: the knob column, then the effect columns), and each row gives the place of its
 * own (hybridGridSlot). The clipboard cell of such a copy holds every command of its row, so its columns read as in the grid.
 */
const ALL_COMMANDS: readonly number[] = Array.from({ length: HYBRID_MAX_COLUMNS }, (_, column) => column);
const GRID_COLUMNS: readonly number[] = Array.from({ length: HYBRID_GRID_COLUMNS }, (_, column) => column);
const isNamedChannel = (channel: { channelMeta?: { effectNotation?: string } | null } | undefined): boolean => channel?.channelMeta?.effectNotation === 'named';
const isEffectColumn = (t: string): boolean => t === 'effTyp' || t === 'effParam' || t === 'effParam2';

/** The command columns between the two ends of a selection; undefined when an end is in no command column. */
function commandRange(sel: BlockSelection): [first: number, last: number] | undefined {
  const { startEffectColumn: a, endEffectColumn: b } = sel;
  return a === undefined || b === undefined ? undefined : [Math.min(a, b), Math.max(a, b)];
}

/** The command columns a selection of single columns takes from a named channel. */
function selectedCommands(sel: BlockSelection): readonly number[] {
  if (isFullCellSelection(sel.columnTypes) || !sel.columnTypes.some(isEffectColumn)) return [];
  const range = commandRange(sel);
  return range ? GRID_COLUMNS.slice(range[0], range[1] + 1) : ALL_COMMANDS;
}

/**
 * Where a paste puts the commands of the clipboard in a named channel, as [from, to] columns. Columns that were copied
 * apart go to the command column of the cursor, or to their own when the cursor is in no command column.
 */
function pastedCommands(clipboard: ClipboardData, cursor: CursorPosition): Array<[from: number, to: number]> {
  const { columnTypes, effectColumns } = clipboard;
  if (isSparseColumnSelection(columnTypes) && !columnTypes.some(isEffectColumn)) return [];
  if (!effectColumns) return ALL_COMMANDS.map((column) => [column, column]);
  const [first, last] = effectColumns;
  const shift = isEffectColumn(cursor.columnType) ? (cursor.noteColumnIndex ?? 0) - first : 0;
  return GRID_COLUMNS.slice(first, last + 1).map((from): [number, number] => [from, from + shift]);
}

/**
 * Copy one whole command, an empty one too; `mix` writes only a command, and only into an empty column.
 * A command the player reads from the first column only goes there when that is empty. True: the command had no place.
 */
function copyCommand(target: TrackerCell, source: TrackerCell, from: number, to = from, mix = false): boolean {
  const bytes = hybridColumnBytes(source, from);
  if (mix && (!bytes.some(Boolean) || hybridColumnBytes(target, to).some(Boolean))) return false;
  if (to > 0 && HYBRID_FIRST_COLUMN_ONLY.has(bytes[0])) {
    const placed = hybridPlacedCommand(target, to, bytes);
    if (placed) { Object.assign(target, placed); return false; }
    if (hybridColumnBytes(target, 0).some(Boolean)) return true;
    clearCommand(target, to);
    to = 0;
  }
  hybridColumnFields(to)?.forEach((f, i) => { if (bytes[i] || target[f]) target[f] = bytes[i]; });
  return false;
}

function clearCommand(cell: TrackerCell, column: number): void {
  for (const f of hybridColumnFields(column) ?? []) if (cell[f]) cell[f] = 0;
}

/**
 * copyCommand of a paste: between grid columns when the clipboard holds single columns (`grid`), else between command places.
 * A command for a column the row does not have takes the first free place. True: the row has none.
 */
function pasteCommand(target: TrackerCell, source: TrackerCell, from: number, to: number, grid: boolean, mix = false): boolean {
  if (!grid) return copyCommand(target, source, from, to, mix);
  const taken = hybridGridSlot(source, from), place = hybridGridSlot(target, to);
  if (!hybridColumnBytes(source, taken).some(Boolean)) { if (!mix && place >= 0) clearCommand(target, place); return false; }
  // An empty place is free only while the accent and slide marks keep one.
  const adds = place < 0 || !hybridColumnBytes(target, place).some(Boolean), free = hybridFreeColumn(target);
  if (adds && free < 0) return true;
  return copyCommand(target, source, taken, place < 0 ? free : place, mix);
}

const FLAGS = ['flag1', 'flag2', 'flag3', 'flag4'] as const;

/** Empty the selected commands of a cell: the places of its grid columns, read before the first one goes. */
function clearCommands(cell: TrackerCell, columns: readonly number[], grid: boolean): void {
  for (const place of grid ? columns.map((column) => hybridGridSlot(cell, column)) : columns) if (place >= 0) clearCommand(cell, place);
}

/**
 * Effect columns 3 to 8 of a whole-cell paste (they follow the second effect column's mask bit). They can be out
 * of sight, so an empty source column never erases a command of the target; `keepTarget` keeps every target command.
 */
function copyFurtherEffects(target: TrackerCell, source: TrackerCell, keepTarget = false): void {
  for (let col = 2; col < EFFECT_FIELDS.length; col++) {
    const typ = effectTypeAt(source, col), val = effectValueAt(source, col);
    if (typ === 0 && val === 0) continue;
    if (keepTarget && (effectTypeAt(target, col) !== 0 || effectValueAt(target, col) !== 0)) continue;
    const [typKey, valKey] = EFFECT_FIELDS[col];
    target[typKey] = typ;
    target[valKey] = val;
  }
}

// ---------------------------------------------------------------------------
// Resolve selection (fallback to single cell at cursor)
// ---------------------------------------------------------------------------

function resolveSel(
  sel: BlockSelection | null,
  cursor: CursorPosition,
): BlockSelection {
  if (sel) return sel;
  return {
    startChannel: cursor.channelIndex,
    endChannel: cursor.channelIndex,
    startRow: cursor.rowIndex,
    endRow: cursor.rowIndex,
    startColumn: cursor.columnType,
    endColumn: cursor.columnType,
    columnTypes: [cursor.columnType],
    ...(isEffectColumn(cursor.columnType) ? { startEffectColumn: cursor.noteColumnIndex ?? 0, endEffectColumn: cursor.noteColumnIndex ?? 0 } : {}),
  };
}

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

export function copySelectionHelper(
  pattern: Pattern,
  sel: BlockSelection | null,
  cursor: CursorPosition,
): ClipboardData {
  const resolved = resolveSel(sel, cursor);
  const { startChannel, endChannel, startRow, endRow, columnTypes } = resolved;
  const minChannel = Math.min(startChannel, endChannel);
  const maxChannel = Math.max(startChannel, endChannel);
  const minRow = Math.min(startRow, endRow);
  const maxRow = Math.max(startRow, endRow);

  const copiedData: TrackerCell[][] = [];
  const isFullCell = isFullCellSelection(columnTypes);
  const commands = selectedCommands(resolved);

  for (let ch = minChannel; ch <= maxChannel; ch++) {
    const channelData: TrackerCell[] = [];
    const named = isNamedChannel(pattern.channels[ch]);
    for (let row = minRow; row <= maxRow; row++) {
      const sourceCell = pattern.channels[ch].rows[row];
      if (isFullCell) {
        channelData.push({ ...sourceCell, extraNotes: cloneExtraNotes(sourceCell) });
      } else {
        const sparseCell: TrackerCell = { ...EMPTY_CELL };
        if (columnTypes.includes('note')) {
          sparseCell.note = sourceCell.note;
          sparseCell.instrument = sourceCell.instrument;
          copyExtraField(sparseCell, sourceCell, 'note');
          copyExtraField(sparseCell, sourceCell, 'instrument');
        }
        if (columnTypes.includes('instrument')) {
          sparseCell.instrument = sourceCell.instrument;
          copyExtraField(sparseCell, sourceCell, 'instrument');
        }
        if (columnTypes.includes('volume')) {
          sparseCell.volume = sourceCell.volume;
          copyExtraField(sparseCell, sourceCell, 'volume');
        }
        if (!named && (columnTypes.includes('effTyp') || columnTypes.includes('effParam'))) {
          sparseCell.effTyp = sourceCell.effTyp;
          sparseCell.eff = sourceCell.eff;
        }
        if (!named && (columnTypes.includes('effTyp2') || columnTypes.includes('effParam2'))) {
          sparseCell.effTyp2 = sourceCell.effTyp2;
          sparseCell.eff2 = sourceCell.eff2;
        }
        if (named && commands.length) for (const place of ALL_COMMANDS) copyCommand(sparseCell, sourceCell, place);
        if (columnTypes.includes('flag1')) sparseCell.flag1 = sourceCell.flag1;
        if (columnTypes.includes('flag2')) sparseCell.flag2 = sourceCell.flag2;
        if (columnTypes.includes('flag3')) sparseCell.flag3 = sourceCell.flag3;
        if (columnTypes.includes('flag4')) sparseCell.flag4 = sourceCell.flag4;
        if (columnTypes.includes('probability')) sparseCell.probability = sourceCell.probability;
        for (const c of MIX_COLUMNS) if (columnTypes.includes(c)) sparseCell[c] = sourceCell[c];
        channelData.push(sparseCell);
      }
    }
    copiedData.push(channelData);
  }

  return {
    channels: maxChannel - minChannel + 1,
    rows: maxRow - minRow + 1,
    data: copiedData,
    columnTypes,
    ...(!isFullCell && commands.length && isNamedChannel(pattern.channels[minChannel]) ? { effectColumns: commandRange(resolved) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Cut  (copy + clear source cells)
// ---------------------------------------------------------------------------

export function cutSelectionHelper(
  pattern: Pattern,
  sel: BlockSelection | null,
  cursor: CursorPosition,
): ClipboardData {
  const resolved = resolveSel(sel, cursor);
  const { startChannel, endChannel, startRow, endRow, columnTypes } = resolved;
  const minChannel = Math.min(startChannel, endChannel);
  const maxChannel = Math.max(startChannel, endChannel);
  const minRow = Math.min(startRow, endRow);
  const maxRow = Math.max(startRow, endRow);

  const copiedData: TrackerCell[][] = [];
  const isFullCell = isFullCellSelection(columnTypes);
  const commands = selectedCommands(resolved);

  for (let ch = minChannel; ch <= maxChannel; ch++) {
    const channelData: TrackerCell[] = [];
    const named = isNamedChannel(pattern.channels[ch]);
    for (let row = minRow; row <= maxRow; row++) {
      const cell = pattern.channels[ch].rows[row];

      if (isFullCell) {
        channelData.push({ ...cell });
        pattern.channels[ch].rows[row] = { ...EMPTY_CELL };
      } else {
        const sparseCell: TrackerCell = { ...EMPTY_CELL };
        if (columnTypes.includes('note')) {
          sparseCell.note = cell.note; sparseCell.instrument = cell.instrument;
          copyExtraField(sparseCell, cell, 'note');
          copyExtraField(sparseCell, cell, 'instrument');
          cell.note = 0; cell.instrument = 0;
          clearExtraField(cell, 'note');
          clearExtraField(cell, 'instrument');
        }
        if (columnTypes.includes('instrument')) {
          sparseCell.instrument = cell.instrument;
          copyExtraField(sparseCell, cell, 'instrument');
          cell.instrument = 0;
          clearExtraField(cell, 'instrument');
        }
        if (columnTypes.includes('volume')) {
          sparseCell.volume = cell.volume;
          copyExtraField(sparseCell, cell, 'volume');
          cell.volume = 0;
          clearExtraField(cell, 'volume');
        }
        if (!named && (columnTypes.includes('effTyp') || columnTypes.includes('effParam'))) {
          sparseCell.effTyp = cell.effTyp;
          sparseCell.eff = cell.eff;
          cell.effTyp = 0;
          cell.eff = 0;
        }
        if (!named && (columnTypes.includes('effTyp2') || columnTypes.includes('effParam2'))) {
          sparseCell.effTyp2 = cell.effTyp2;
          sparseCell.eff2 = cell.eff2;
          cell.effTyp2 = 0;
          cell.eff2 = 0;
        }
        if (named && commands.length) { for (const place of ALL_COMMANDS) copyCommand(sparseCell, cell, place); clearCommands(cell, commands, commandRange(resolved) !== undefined); }
        if (columnTypes.includes('flag1')) {
          sparseCell.flag1 = cell.flag1;
          cell.flag1 = undefined;
        }
        if (columnTypes.includes('flag2')) {
          sparseCell.flag2 = cell.flag2;
          cell.flag2 = undefined;
        }
        if (columnTypes.includes('flag3')) {
          sparseCell.flag3 = cell.flag3;
          cell.flag3 = undefined;
        }
        if (columnTypes.includes('flag4')) {
          sparseCell.flag4 = cell.flag4;
          cell.flag4 = undefined;
        }
        if (columnTypes.includes('probability')) {
          sparseCell.probability = cell.probability;
          cell.probability = undefined;
        }
        for (const c of MIX_COLUMNS) if (columnTypes.includes(c)) { sparseCell[c] = cell[c]; cell[c] = undefined; }
        channelData.push(sparseCell);
      }
    }
    copiedData.push(channelData);
  }

  return {
    channels: maxChannel - minChannel + 1,
    rows: maxRow - minRow + 1,
    data: copiedData,
    columnTypes,
    ...(!isFullCell && commands.length && isNamedChannel(pattern.channels[minChannel]) ? { effectColumns: commandRange(resolved) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Paste
// ---------------------------------------------------------------------------

/** Returns how many commands of a named channel (Amiga Hybrid) found no place in their row, as every paste below does. */
export function pasteHelper(
  pattern: Pattern,
  cursor: CursorPosition,
  clipboard: ClipboardData,
  pasteMask: number,
): number {
  const { channelIndex, rowIndex } = cursor;
  const { data, columnTypes } = clipboard;
  const isSparse = isSparseColumnSelection(columnTypes);
  const commands = pastedCommands(clipboard, cursor);
  let lost = 0;

  for (let ch = 0; ch < data.length; ch++) {
    const targetChannel = channelIndex + ch;
    if (targetChannel >= pattern.channels.length) break;
    const named = isNamedChannel(pattern.channels[targetChannel]);

    for (let row = 0; row < data[ch].length; row++) {
      const targetRow = rowIndex + row;
      if (targetRow >= pattern.length) break;

      const sourceCell = data[ch][row];
      const targetCell = pattern.channels[targetChannel].rows[targetRow];

      if (hasMaskBit(pasteMask, MASK_NOTE) && (!isSparse || columnTypes!.includes('note'))) {
        targetCell.note = sourceCell.note;
        if (sourceCell.instrument !== 0) {
          targetCell.instrument = sourceCell.instrument;
        }
        copyExtraField(targetCell, sourceCell, 'note');
        copyExtraField(targetCell, sourceCell, 'instrument');
      }
      if (hasMaskBit(pasteMask, MASK_INSTRUMENT) && (!isSparse || columnTypes!.includes('instrument'))) {
        targetCell.instrument = sourceCell.instrument;
        copyExtraField(targetCell, sourceCell, 'instrument');
      }
      if (hasMaskBit(pasteMask, MASK_VOLUME) && (!isSparse || columnTypes!.includes('volume'))) {
        targetCell.volume = sourceCell.volume;
        copyExtraField(targetCell, sourceCell, 'volume');
      }
      if (!named && hasMaskBit(pasteMask, MASK_EFFECT) && (!isSparse || columnTypes!.includes('effTyp') || columnTypes!.includes('effParam'))) {
        targetCell.effTyp = sourceCell.effTyp;
        targetCell.eff = sourceCell.eff;
      }
      if (!named && hasMaskBit(pasteMask, MASK_EFFECT2) && (!isSparse || columnTypes!.includes('effTyp2') || columnTypes!.includes('effParam2'))) {
        targetCell.effTyp2 = sourceCell.effTyp2;
        targetCell.eff2 = sourceCell.eff2;
        if (!isSparse) copyFurtherEffects(targetCell, sourceCell);
      }
      if (named && hasMaskBit(pasteMask, MASK_EFFECT)) for (const [from, to] of commands) if (pasteCommand(targetCell, sourceCell, from, to, !!clipboard.effectColumns)) lost++;

      // Flags and prob
      if (isSparse) {
        if (columnTypes!.includes('flag1')) targetCell.flag1 = sourceCell.flag1;
        if (columnTypes!.includes('flag2')) targetCell.flag2 = sourceCell.flag2;
        if (columnTypes!.includes('flag3')) targetCell.flag3 = sourceCell.flag3;
        if (columnTypes!.includes('flag4')) targetCell.flag4 = sourceCell.flag4;
        if (columnTypes!.includes('probability')) targetCell.probability = sourceCell.probability;
        for (const c of MIX_COLUMNS) if (columnTypes!.includes(c)) targetCell[c] = sourceCell[c];
      } else {
        if (sourceCell.flag1 !== undefined) targetCell.flag1 = sourceCell.flag1;
        if (sourceCell.flag2 !== undefined) targetCell.flag2 = sourceCell.flag2;
        if (sourceCell.flag3 !== undefined) targetCell.flag3 = sourceCell.flag3;
        if (sourceCell.flag4 !== undefined) targetCell.flag4 = sourceCell.flag4;
        if (sourceCell.probability !== undefined) targetCell.probability = sourceCell.probability;
        for (const c of MIX_COLUMNS) if (sourceCell[c] !== undefined) targetCell[c] = sourceCell[c];
      }
    }
  }
  return lost;
}

// ---------------------------------------------------------------------------
// Swap — paste clipboard into selection (the caller copied the selection, its new clipboard, before)
// ---------------------------------------------------------------------------

export function swapSelectionHelper(
  pattern: Pattern,
  sel: BlockSelection | null,
  cursor: CursorPosition,
  existingClipboard: ClipboardData,
  pasteMask: number,
): number {
  const resolved = sel
    ? {
        channelIndex: Math.min(sel.startChannel, sel.endChannel),
        rowIndex: Math.min(sel.startRow, sel.endRow),
        columnType: cursor.columnType,
        noteColumnIndex: commandRange(sel)?.[0] ?? cursor.noteColumnIndex,
      } as CursorPosition
    : cursor;
  return pasteHelper(pattern, resolved, existingClipboard, pasteMask);
}

/** Copy of the clipboard whose notes all use `instrumentId` (Furnace "paste with instrument"). */
export function clipboardWithInstrument(clipboard: ClipboardData, instrumentId: number): ClipboardData {
  return {
    ...clipboard,
    data: clipboard.data.map((ch) => ch.map((c) => (c.note !== 0 ? { ...c, instrument: instrumentId } : c))),
  };
}

// ---------------------------------------------------------------------------
// Paste Mix — only fill empty cells
// ---------------------------------------------------------------------------

export function pasteMixHelper(
  pattern: Pattern,
  cursor: CursorPosition,
  clipboard: ClipboardData,
  pasteMask: number,
): number {
  const { channelIndex, rowIndex } = cursor;
  const { data } = clipboard;
  const commands = pastedCommands(clipboard, cursor);
  let lost = 0;

  for (let ch = 0; ch < data.length; ch++) {
    const targetChannel = channelIndex + ch;
    if (targetChannel >= pattern.channels.length) break;
    const named = isNamedChannel(pattern.channels[targetChannel]);

    for (let row = 0; row < data[ch].length; row++) {
      const targetRow = rowIndex + row;
      if (targetRow >= pattern.length) break;

      const sourceCell = data[ch][row];
      const targetCell = pattern.channels[targetChannel].rows[targetRow];

      if (hasMaskBit(pasteMask, MASK_NOTE) && sourceCell.note !== 0 && targetCell.note === 0) {
        targetCell.note = sourceCell.note;
        mergeExtraField(targetCell, sourceCell, 'note');
      }
      if (hasMaskBit(pasteMask, MASK_INSTRUMENT) && sourceCell.instrument !== 0 && targetCell.instrument === 0) {
        targetCell.instrument = sourceCell.instrument;
        mergeExtraField(targetCell, sourceCell, 'instrument');
      }
      if (hasMaskBit(pasteMask, MASK_VOLUME) && sourceCell.volume !== 0 && targetCell.volume === 0) {
        targetCell.volume = sourceCell.volume;
        mergeExtraField(targetCell, sourceCell, 'volume');
      }
      if (!named && hasMaskBit(pasteMask, MASK_EFFECT) && (sourceCell.effTyp !== 0 || sourceCell.eff !== 0) && targetCell.effTyp === 0 && targetCell.eff === 0) {
        targetCell.effTyp = sourceCell.effTyp;
        targetCell.eff = sourceCell.eff;
      }
      if (!named && hasMaskBit(pasteMask, MASK_EFFECT2) && (sourceCell.effTyp2 !== 0 || sourceCell.eff2 !== 0) && targetCell.effTyp2 === 0 && targetCell.eff2 === 0) {
        targetCell.effTyp2 = sourceCell.effTyp2;
        targetCell.eff2 = sourceCell.eff2;
      }
      if (!named && hasMaskBit(pasteMask, MASK_EFFECT2)) copyFurtherEffects(targetCell, sourceCell, true);
      if (named && hasMaskBit(pasteMask, MASK_EFFECT)) for (const [from, to] of commands) if (pasteCommand(targetCell, sourceCell, from, to, !!clipboard.effectColumns, true)) lost++;
      for (const f of FLAGS) if (sourceCell[f] && !targetCell[f]) targetCell[f] = sourceCell[f];
      for (const c of MIX_COLUMNS) targetCell[c] ??= sourceCell[c];
    }
  }
  return lost;
}

// ---------------------------------------------------------------------------
// Paste Flood — paste repeatedly until pattern end
// ---------------------------------------------------------------------------

export function pasteFloodHelper(
  pattern: Pattern,
  cursor: CursorPosition,
  clipboard: ClipboardData,
  pasteMask: number,
): number {
  const { channelIndex, rowIndex } = cursor;
  const { data } = clipboard;
  const commands = pastedCommands(clipboard, cursor);
  let lost = 0;
  const clipboardRows = data[0]?.length || 0;
  if (clipboardRows === 0) return 0;

  for (let ch = 0; ch < data.length; ch++) {
    const targetChannel = channelIndex + ch;
    if (targetChannel >= pattern.channels.length) break;
    const named = isNamedChannel(pattern.channels[targetChannel]);

    let currentRow = rowIndex;
    while (currentRow < pattern.length) {
      for (let row = 0; row < data[ch].length; row++) {
        const targetRow = currentRow + row;
        if (targetRow >= pattern.length) break;

        const sourceCell = data[ch][row];
        const targetCell = pattern.channels[targetChannel].rows[targetRow];

        if (hasMaskBit(pasteMask, MASK_NOTE)) {
          targetCell.note = sourceCell.note;
          copyExtraField(targetCell, sourceCell, 'note');
        }
        if (hasMaskBit(pasteMask, MASK_INSTRUMENT)) {
          targetCell.instrument = sourceCell.instrument;
          copyExtraField(targetCell, sourceCell, 'instrument');
        }
        if (hasMaskBit(pasteMask, MASK_VOLUME)) {
          targetCell.volume = sourceCell.volume;
          copyExtraField(targetCell, sourceCell, 'volume');
        }
        if (named && hasMaskBit(pasteMask, MASK_EFFECT)) for (const [from, to] of commands) if (pasteCommand(targetCell, sourceCell, from, to, !!clipboard.effectColumns)) lost++;
        if (!named && hasMaskBit(pasteMask, MASK_EFFECT)) {
          targetCell.effTyp = sourceCell.effTyp;
          targetCell.eff = sourceCell.eff;
        }
        if (!named && hasMaskBit(pasteMask, MASK_EFFECT2)) {
          targetCell.effTyp2 = sourceCell.effTyp2;
          targetCell.eff2 = sourceCell.eff2;
          copyFurtherEffects(targetCell, sourceCell);
        }
        for (const f of FLAGS) if (sourceCell[f] !== undefined) targetCell[f] = sourceCell[f];
        for (const c of MIX_COLUMNS) if (sourceCell[c] !== undefined) targetCell[c] = sourceCell[c];
      }
      currentRow += clipboardRows;
    }
  }
  return lost;
}

// ---------------------------------------------------------------------------
// Paste Push-Forward — insert clipboard data and shift existing content down
// ---------------------------------------------------------------------------

export function pastePushForwardHelper(
  pattern: Pattern,
  cursor: CursorPosition,
  clipboard: ClipboardData,
  pasteMask: number,
): number {
  const { channelIndex, rowIndex } = cursor;
  const { data } = clipboard;
  const commands = pastedCommands(clipboard, cursor);
  let lost = 0;
  const clipboardRows = data[0]?.length || 0;
  if (clipboardRows === 0) return 0;

  for (let ch = 0; ch < data.length; ch++) {
    const targetChannel = channelIndex + ch;
    if (targetChannel >= pattern.channels.length) break;
    const named = isNamedChannel(pattern.channels[targetChannel]);

    const channel = pattern.channels[targetChannel];

    // Shift existing rows down
    for (let row = pattern.length - 1; row >= rowIndex + clipboardRows; row--) {
      const sourceRow = row - clipboardRows;
      if (sourceRow >= rowIndex) {
        channel.rows[row] = { ...channel.rows[sourceRow] };
      }
    }

    // Insert clipboard data
    for (let row = 0; row < data[ch].length; row++) {
      const targetRow = rowIndex + row;
      if (targetRow >= pattern.length) break;

      const sourceCell = data[ch][row];
      const targetCell = channel.rows[targetRow];

      // Clear first (including extra columns)
      targetCell.note = 0;
      targetCell.instrument = 0;
      targetCell.volume = 0;
      clearExtraField(targetCell, 'note');
      clearExtraField(targetCell, 'instrument');
      clearExtraField(targetCell, 'volume');
      targetCell.effTyp = 0;
      targetCell.eff = 0;
      targetCell.effTyp2 = 0;
      targetCell.eff2 = 0;
      for (const [typKey, valKey] of EFFECT_FIELDS.slice(2)) if (targetCell[typKey] || targetCell[valKey]) { targetCell[typKey] = 0; targetCell[valKey] = 0; }
      targetCell.flag1 = 0;
      targetCell.flag2 = 0;
      targetCell.flag3 = 0;
      targetCell.flag4 = 0;
      targetCell.probability = 0;
      for (const c of MIX_COLUMNS) targetCell[c] = sourceCell[c];

      if (hasMaskBit(pasteMask, MASK_NOTE)) {
        targetCell.note = sourceCell.note;
        copyExtraField(targetCell, sourceCell, 'note');
        targetCell.flag1 = sourceCell.flag1 ?? 0;
        targetCell.flag2 = sourceCell.flag2 ?? 0;
        targetCell.flag3 = sourceCell.flag3 ?? 0;
        targetCell.flag4 = sourceCell.flag4 ?? 0;
        targetCell.probability = sourceCell.probability ?? 0;
      }
      if (hasMaskBit(pasteMask, MASK_INSTRUMENT)) {
        targetCell.instrument = sourceCell.instrument;
        copyExtraField(targetCell, sourceCell, 'instrument');
      }
      if (hasMaskBit(pasteMask, MASK_VOLUME)) {
        targetCell.volume = sourceCell.volume;
        copyExtraField(targetCell, sourceCell, 'volume');
      }
      if (named && hasMaskBit(pasteMask, MASK_EFFECT)) for (const [from, to] of commands) if (pasteCommand(targetCell, sourceCell, from, to, !!clipboard.effectColumns)) lost++;
      if (!named && hasMaskBit(pasteMask, MASK_EFFECT)) {
        targetCell.effTyp = sourceCell.effTyp;
        targetCell.eff = sourceCell.eff;
      }
      if (!named && hasMaskBit(pasteMask, MASK_EFFECT2)) {
        targetCell.effTyp2 = sourceCell.effTyp2;
        targetCell.eff2 = sourceCell.eff2;
        copyFurtherEffects(targetCell, sourceCell);
      }
    }
  }
  return lost;
}

// ---------------------------------------------------------------------------
// Track operations (single-channel)
// ---------------------------------------------------------------------------

export function copyTrackHelper(pattern: Pattern, channelIndex: number): TrackerCell[] | null {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return null;
  return pattern.channels[channelIndex].rows.map((row) => ({ ...row, extraNotes: cloneExtraNotes(row) }));
}

export function cutTrackHelper(pattern: Pattern, channelIndex: number): TrackerCell[] | null {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return null;
  const channel = pattern.channels[channelIndex];
  const copied = channel.rows.map((row) => ({ ...row, extraNotes: cloneExtraNotes(row) }));
  channel.rows = channel.rows.map(() => ({ ...EMPTY_CELL }));
  return copied;
}

export function pasteTrackHelper(
  pattern: Pattern,
  channelIndex: number,
  trackClipboard: TrackerCell[],
  pasteMask: number,
): void {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return;
  const channel = pattern.channels[channelIndex];
  const named = isNamedChannel(channel);
  const maxRows = Math.min(trackClipboard.length, pattern.length);

  for (let row = 0; row < maxRows; row++) {
    const sourceCell = trackClipboard[row];
    const targetCell = channel.rows[row];

    for (const c of MIX_COLUMNS) targetCell[c] = sourceCell[c];
    if (hasMaskBit(pasteMask, MASK_NOTE)) {
      targetCell.note = sourceCell.note;
      copyExtraField(targetCell, sourceCell, 'note');
      for (const f of FLAGS) if (sourceCell[f] || targetCell[f]) targetCell[f] = sourceCell[f];
    }
    if (hasMaskBit(pasteMask, MASK_INSTRUMENT)) {
      targetCell.instrument = sourceCell.instrument;
      copyExtraField(targetCell, sourceCell, 'instrument');
    }
    if (hasMaskBit(pasteMask, MASK_VOLUME)) {
      targetCell.volume = sourceCell.volume;
      copyExtraField(targetCell, sourceCell, 'volume');
    }
    if (named && hasMaskBit(pasteMask, MASK_EFFECT)) for (const column of ALL_COMMANDS) copyCommand(targetCell, sourceCell, column);
    if (!named && hasMaskBit(pasteMask, MASK_EFFECT)) {
      targetCell.effTyp = sourceCell.effTyp;
      targetCell.eff = sourceCell.eff;
    }
    if (!named && hasMaskBit(pasteMask, MASK_EFFECT2)) {
      targetCell.effTyp2 = sourceCell.effTyp2;
      targetCell.eff2 = sourceCell.eff2;
      copyFurtherEffects(targetCell, sourceCell);
    }
  }
}

// ---------------------------------------------------------------------------
// PT Commands-only buffer (copies/pastes only effect columns)
// ---------------------------------------------------------------------------

/** Copies the commands of a cell of this channel, and nothing else. */
function commandsCopier(channel: Pattern['channels'][number]): (row: TrackerCell) => TrackerCell {
  const named = isNamedChannel(channel);
  return (row) => {
    if (!named) return { ...EMPTY_CELL, effTyp: row.effTyp ?? 0, eff: row.eff ?? 0, effTyp2: row.effTyp2 ?? 0, eff2: row.eff2 ?? 0 };
    const copy: TrackerCell = { ...EMPTY_CELL };
    for (const column of ALL_COMMANDS) copyCommand(copy, row, column);
    return copy;
  };
}

export function copyCommandsHelper(pattern: Pattern, channelIndex: number): TrackerCell[] | null {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return null;
  return pattern.channels[channelIndex].rows.map(commandsCopier(pattern.channels[channelIndex]));
}

export function cutCommandsHelper(pattern: Pattern, channelIndex: number): TrackerCell[] | null {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return null;
  const channel = pattern.channels[channelIndex];
  const copied = channel.rows.map(commandsCopier(channel));
  if (isNamedChannel(channel)) {
    for (const row of channel.rows) for (const column of ALL_COMMANDS) clearCommand(row, column);
    return copied;
  }
  for (const row of channel.rows) {
    row.effTyp = 0;
    row.eff = 0;
    row.effTyp2 = 0;
    row.eff2 = 0;
  }
  return copied;
}

export function pasteCommandsHelper(
  pattern: Pattern,
  channelIndex: number,
  cmdsClipboard: TrackerCell[],
): void {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return;
  const channel = pattern.channels[channelIndex];
  const maxRows = Math.min(cmdsClipboard.length, pattern.length);
  const named = isNamedChannel(channel);
  for (let row = 0; row < maxRows; row++) {
    if (named) {
      for (const column of ALL_COMMANDS) copyCommand(channel.rows[row], cmdsClipboard[row], column);
      continue;
    }
    channel.rows[row].effTyp = cmdsClipboard[row].effTyp;
    channel.rows[row].eff = cmdsClipboard[row].eff;
    channel.rows[row].effTyp2 = cmdsClipboard[row].effTyp2;
    channel.rows[row].eff2 = cmdsClipboard[row].eff2;
  }
}

// ---------------------------------------------------------------------------
// Kill to end / Kill to start
// ---------------------------------------------------------------------------

export function killToEndHelper(pattern: Pattern, channelIndex: number, fromRow: number): void {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return;
  const channel = pattern.channels[channelIndex];
  for (let r = fromRow; r < pattern.length; r++) {
    channel.rows[r] = { ...EMPTY_CELL };
  }
}

export function killToStartHelper(pattern: Pattern, channelIndex: number, toRow: number): void {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return;
  const channel = pattern.channels[channelIndex];
  for (let r = 0; r <= toRow; r++) {
    channel.rows[r] = { ...EMPTY_CELL };
  }
}

// ---------------------------------------------------------------------------
// Reverse rows in a channel (within range)
// ---------------------------------------------------------------------------

export function reverseBlockHelper(
  pattern: Pattern,
  channelIndex: number,
  startRow: number,
  endRow: number,
): void {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return;
  const channel = pattern.channels[channelIndex];
  let lo = Math.max(0, startRow);
  let hi = Math.min(pattern.length - 1, endRow);
  while (lo < hi) {
    const tmp = channel.rows[lo];
    channel.rows[lo] = channel.rows[hi];
    channel.rows[hi] = tmp;
    lo++;
    hi--;
  }
}

// ---------------------------------------------------------------------------
// Double / Halve block rows (IT Alt+F / Alt+G)
// ---------------------------------------------------------------------------

export function doubleBlockHelper(
  pattern: Pattern,
  channelIndex: number,
  startRow: number,
  endRow: number,
): void {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return;
  const channel = pattern.channels[channelIndex];
  // Double: insert empty rows between each existing row
  const expanded: TrackerCell[] = [];
  for (let r = startRow; r <= endRow && r < pattern.length; r++) {
    expanded.push({ ...channel.rows[r] });
    expanded.push({ ...EMPTY_CELL });
  }
  // Write back, capped to pattern length
  for (let i = 0; i < expanded.length && startRow + i < pattern.length; i++) {
    channel.rows[startRow + i] = expanded[i];
  }
}

export function halveBlockHelper(
  pattern: Pattern,
  channelIndex: number,
  startRow: number,
  endRow: number,
): void {
  if (channelIndex < 0 || channelIndex >= pattern.channels.length) return;
  const channel = pattern.channels[channelIndex];
  // Halve: keep every other row, shift remaining up
  const kept: TrackerCell[] = [];
  for (let r = startRow; r <= endRow && r < pattern.length; r += 2) {
    kept.push({ ...channel.rows[r] });
  }
  // Write back kept rows, fill remainder with empty
  for (let i = 0; i < kept.length; i++) {
    channel.rows[startRow + i] = kept[i];
  }
  for (let r = startRow + kept.length; r <= endRow && r < pattern.length; r++) {
    channel.rows[r] = { ...EMPTY_CELL };
  }
}

/** Paste whose rows past the pattern end continue at row 0 of the next patterns in song order (Furnace paste overflow). `patterns` are the drafts to edit, `order` the song order. Returns the pattern indices touched and the commands without a place. */
export function pasteOverflowHelper(
  patterns: Pattern[],
  order: number[],
  position: number,
  cursor: CursorPosition,
  clipboard: ClipboardData,
  pasteMask: number,
): { touched: number[]; lost: number } {
  const touched: number[] = [];
  let lost = 0;
  let pos = position;
  let rowIndex = cursor.rowIndex;
  let offset = 0;
  const total = clipboard.data[0]?.length ?? 0;
  while (offset < total && pos < order.length) {
    const idx = order[pos];
    const pattern = patterns[idx];
    if (!pattern) break;
    const fit = Math.min(total - offset, pattern.length - rowIndex);
    if (fit <= 0) break;
    const part: ClipboardData = { ...clipboard, rows: fit, data: clipboard.data.map((ch) => ch.slice(offset, offset + fit)) };
    lost += pasteHelper(pattern, { ...cursor, rowIndex }, part, pasteMask);
    touched.push(idx);
    offset += fit;
    rowIndex = 0;
    pos++;
  }
  return { touched, lost };
}
