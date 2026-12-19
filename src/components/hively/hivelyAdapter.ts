/**
 * Hively adapter — Maps HivelyNativeData to format-agnostic FormatChannel[].
 */

import type { ColumnDef, FormatCell, FormatChannel, OnCellChange } from '@/components/shared/format-editor-types';
import type { HivelyNativeData } from '@/types/tracker';
import { headerChars } from '@/lib/tracker/caretGeometry';
import { HIVELY_CELL_NOTE_OFFSET, hivelyNoteToCell } from '@/lib/amiga/periodNotes';
import type { HivelyConfig } from '@/types/instrument';

const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

function noteToString(note: number, transpose: number): string {
  if (note === 0) return '---';
  const t = note + transpose;
  if (t < 1 || t > 60) return '???';
  const n = hivelyNoteToCell(t) - 1;
  return `${NOTE_NAMES[n % 12]}${Math.floor(n / 12)}`;
}

function fxToString(fx: number, param: number): string {
  if (fx === 0 && param === 0) return '000';
  return `${fx.toString(16).toUpperCase()}${param.toString(16).toUpperCase().padStart(2, '0')}`;
}

function hex2(val: number): string {
  return val.toString(16).toUpperCase().padStart(2, '0');
}

// Column definitions for Hively: Note | Inst | FX1 | FX2
export const HIVELY_COLUMNS: ColumnDef[] = [
  {
    key: 'note',
    label: 'Note',
    charWidth: 3,
    type: 'note',
    color: 'var(--color-text-secondary)',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    formatter: (val: number) => noteToString(val, 0), // transpose applied during rendering
    noteBase: 1 - HIVELY_CELL_NOTE_OFFSET, // value 1 = C-1
    noteMin: HIVELY_CELL_NOTE_OFFSET,
    noteCount: 60,
  },
  {
    key: 'instrument',
    label: 'Instrument',
    headerChars: headerChars('Instrument'),
    charWidth: 2,
    type: 'hex',
    color: 'var(--color-cell-instrument)',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    hexDigits: 2,
    formatter: hex2,
  },
  {
    key: 'fx1',
    label: 'Command',
    headerChars: headerChars('Command'),
    charWidth: 3,
    type: 'hex',
    color: 'var(--color-cell-effect)',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    hexDigits: 3,
    formatter: (val: number) => fxToString((val >> 8) & 0xF, val & 0xFF),
  },
  {
    key: 'fx2',
    label: 'Command 2',
    headerChars: headerChars('Command 2'),
    charWidth: 3,
    type: 'hex',
    color: 'var(--color-accent-secondary)',
    emptyColor: 'var(--color-border-light)',
    emptyValue: 0,
    hexDigits: 3,
    formatter: (val: number) => fxToString((val >> 8) & 0xF, val & 0xFF),
  },
];

/**
 * Convert HivelyNativeData to FormatChannel[] for pattern editing.
 *
 * Hively stores a pool of reusable tracks. Each position entry references
 * one track per channel with an optional transpose value.
 */
export function hivelyToFormatChannels(
  nativeData: HivelyNativeData,
  currentPosition: number
): FormatChannel[] {
  const result: FormatChannel[] = [];
  const numCh = nativeData.channels || 4;

  // Get current position entry
  const posEntry = nativeData.positions?.[currentPosition];

  for (let ch = 0; ch < Math.min(numCh, 8); ch++) {
    const trackIdx = posEntry?.track?.[ch] ?? -1;
    const transpose = posEntry?.transpose?.[ch] ?? 0;

    // Build rows from track's steps array
    const rows: FormatCell[] = [];
    if (trackIdx >= 0 && trackIdx < nativeData.tracks.length) {
      const track = nativeData.tracks[trackIdx];
      const steps = track?.steps ?? [];
      for (let rowIdx = 0; rowIdx < steps.length; rowIdx++) {
        const step = steps[rowIdx];
        const note = step?.note ?? 0;
        const ins = step?.instrument ?? 0;
        // Pack fx + fxParam into a single value for the 3-digit hex column
        const fx1 = step ? ((step.fx & 0xF) << 8) | (step.fxParam & 0xFF) : 0;
        const fx2 = step ? ((step.fxb & 0xF) << 8) | (step.fxbParam & 0xFF) : 0;
        rows.push({ note, instrument: ins, fx1, fx2 });
      }
    }

    const patternLength = rows.length || 64;
    // Headed by the track number, as the AHX editor does; the transpose stays next to it (the position list shows both).
    const label = trackIdx >= 0
      ? `${trackIdx.toString().padStart(3, '0')}${transpose ? (transpose > 0 ? ` +${transpose}` : ` ${transpose}`) : ''}`
      : '---';

    result.push({ label, patternLength, rows, trackIndex: trackIdx >= 0 ? trackIdx : undefined, isPatternChannel: true });
  }

  return result;
}

// ═══════════════════════════════════════════════════════════════════════════════
// Performance List Adapter
// ═══════════════════════════════════════════════════════════════════════════════

function hex1(val: number): string { return (val & 0xF).toString(16).toUpperCase(); }


/**
 * Column definitions for the Hively performance list editor.
 * Colours come from the theme's tracker-cell variables.
 */
/** Columns a label needs in the AHX theme's 16px pixel font (8px a letter, 10px a grid column); the shared headerChars
 *  assumes the 9px header font and would clip these labels. */
const labelChars = (label: string): number => Math.ceil(label.length * 0.8);

export const HIVELY_PERFLIST_COLUMNS: ColumnDef[] = [
  {
    key: 'note',
    label: 'Note',
    charWidth: 3,
    type: 'note',
    color: 'var(--color-cell-note)',
    emptyColor: 'var(--color-cell-empty)',
    emptyValue: 0,
    formatter: (val: number) => noteToString(val, 0),
    noteBase: 1 - HIVELY_CELL_NOTE_OFFSET, // value 1 = C-1
    noteMin: HIVELY_CELL_NOTE_OFFSET,
    noteCount: 60,
  },
  {
    key: 'fixed',
    label: 'Fixed',
    headerChars: labelChars('Fixed'),
    charWidth: 1,
    type: 'hex',
    color: 'var(--color-cell-accent)',
    emptyColor: 'var(--color-cell-empty)',
    emptyValue: 0,
    hexDigits: 1,
    formatter: (val: number) => val ? '*' : '·',
  },
  {
    key: 'waveform',
    label: 'Waveform',
    headerChars: labelChars('Waveform'),
    // The digit AHX shows (0 hold, 1 triangle, 2 sawtooth, 3 square, 4 noise); the editor's legend names them.
    charWidth: 1,
    type: 'hex',
    color: 'var(--color-cell-instrument)',
    emptyColor: 'var(--color-cell-empty)',
    emptyValue: 0,
    hexDigits: 1,
    formatter: hex1,
  },
  {
    key: 'fx1',
    label: 'Effect 1',
    headerChars: labelChars('Effect 1'),
    charWidth: 1,
    type: 'hex',
    color: 'var(--color-cell-effect)',
    emptyColor: 'var(--color-cell-empty)',
    emptyValue: 0,
    hexDigits: 1,
    formatter: hex1,
  },
  {
    key: 'fxParam1',
    label: 'Parameter 1',
    headerChars: labelChars('Parameter 1'),
    charWidth: 2,
    type: 'hex',
    color: 'var(--color-cell-effect)',
    emptyColor: 'var(--color-cell-empty)',
    emptyValue: 0,
    hexDigits: 2,
    formatter: hex2,
  },
  {
    key: 'fx2',
    label: 'Effect 2',
    headerChars: labelChars('Effect 2'),
    charWidth: 1,
    type: 'hex',
    color: 'var(--color-accent-secondary)',
    emptyColor: 'var(--color-cell-empty)',
    emptyValue: 0,
    hexDigits: 1,
    formatter: hex1,
  },
  {
    key: 'fxParam2',
    label: 'Parameter 2',
    headerChars: labelChars('Parameter 2'),
    charWidth: 2,
    type: 'hex',
    color: 'var(--color-accent-secondary)',
    emptyColor: 'var(--color-cell-empty)',
    emptyValue: 0,
    hexDigits: 2,
    formatter: hex2,
  },
];

/**
 * Convert Hively performance list entries to a FormatChannel for PatternEditorCanvas.
 * Returns a single-channel array (the perf list is one sequence).
 */
export function hivelyPerfListToFormatChannel(config: HivelyConfig): FormatChannel[] {
  const entries = config.performanceList.entries;
  const rows: FormatCell[] = entries.map((e) => ({
    note: e.note,
    fixed: e.fixed ? 1 : 0,
    waveform: e.waveform,
    fx1: e.fx[0],
    fxParam1: e.fxParam[0],
    fx2: e.fx[1],
    fxParam2: e.fxParam[1],
  }));

  return [{
    label: 'Perf List',
    patternLength: entries.length,
    rows,
    isPatternChannel: false,
  }];
}

/**
 * Create an OnCellChange callback that updates the Hively config's performance list.
 */
export function makePerfListCellChange(
  config: HivelyConfig,
  onChange: (updates: Partial<HivelyConfig>) => void,
): OnCellChange {
  return (_channelIdx: number, rowIdx: number, columnKey: string, value: number) => {
    const entries = [...config.performanceList.entries];
    const entry = { ...entries[rowIdx] };

    switch (columnKey) {
      case 'note': entry.note = value; break;
      case 'fixed': entry.fixed = value !== 0; break;
      case 'waveform': entry.waveform = value; break;
      case 'fx1': entry.fx = [value, entry.fx[1]]; break;
      case 'fxParam1': entry.fxParam = [value, entry.fxParam[1]]; break;
      case 'fx2': entry.fx = [entry.fx[0], value]; break;
      case 'fxParam2': entry.fxParam = [entry.fxParam[0], value]; break;
    }

    entries[rowIdx] = entry;
    onChange({ performanceList: { ...config.performanceList, entries } });
  };
}
