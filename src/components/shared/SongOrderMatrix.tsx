/**
 * SongOrderMatrix — Unified collapsible song position/order editor.
 *
 * Used by all format-specific views (TFMX, Hively, MusicLine, etc.) to show
 * which patterns/tracks play on which channels at each song position.
 *
 * Layout:
 *   Collapsed: 28px bar with format label + expand button
 *   Expanded:  PatternEditorCanvas in format mode at specified height
 *
 * Optional block selection: Ctrl/Cmd+C/X/V/A, Escape for rectangular
 * copy/cut/paste/select-all/deselect on the matrix grid.
 */

import React, { useState, useCallback, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { VerticalResizeHandle } from '@components/ui/VerticalResizeHandle';
import { useUIStore } from '@stores/useUIStore';
import { ORDER_MATRIX_DEFAULT_HEIGHT } from '@/lib/tracker/orderMatrixHeight';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import type { ColumnDef, FormatChannel, OnCellChange } from '@/components/shared/format-editor-types';

export const MATRIX_COLLAPSED_HEIGHT = 28;

// ── Block selection types ────────────────────────────────────────────────────

interface MatrixSelection {
  startCh: number;
  startPos: number;
  endCh: number;
  endPos: number;
}

interface MatrixClipboard {
  entries: number[][];
  numChannels: number;
  numPositions: number;
}

function normalizeSelection(sel: MatrixSelection) {
  return {
    chLo: Math.min(sel.startCh, sel.endCh),
    chHi: Math.max(sel.startCh, sel.endCh),
    posLo: Math.min(sel.startPos, sel.endPos),
    posHi: Math.max(sel.startPos, sel.endPos),
  };
}

// Module-level clipboard persists across re-renders
let matrixClipboard: MatrixClipboard | null = null;

// ── Props ────────────────────────────────────────────────────────────────────

interface SongOrderMatrixProps {
  /** Format label shown in the collapsed bar (e.g. "POSITIONS", "TRACKSTEPS") */
  label: string;
  /** Container width in pixels */
  width?: number;
  /** Container height in pixels (expanded state); omitted, the matrix fills its parent */
  height?: number;
  /** Hide the automation lanes under the matrix (GoatTracker) */
  hideAutomationLanes?: boolean;
  /** Extra controls at the right of the collapse bar (shown only with onToggleCollapse) */
  headerActions?: React.ReactNode;
  /** Column definitions for the matrix grid */
  formatColumns: ColumnDef[];
  /** Channel data: one FormatChannel per voice/channel */
  formatChannels: FormatChannel[];
  /** Current playback/cursor row to highlight */
  currentRow?: number;
  /** The song is playing: the matrix rides `currentRow` (the playing POSITION), one step per pattern */
  isPlaying?: boolean;
  /** Cell edit callback */
  onCellChange?: OnCellChange;
  /** The user pressed on a position row of this matrix (seek there); `channel` is the voice pressed */
  onPositionClick?: (position: number, channel: number) => void;
  /** Collapsed state */
  collapsed?: boolean;
  /** Toggle collapse */
  onToggleCollapse?: () => void;

  // ── Block selection (opt-in) ─────────────────────────────────────────────
  /** Enable Ctrl/Cmd+C/X/V/A block selection operations */
  enableBlockSelection?: boolean;
  /** Read cell value at (channel, position) for clipboard copy */
  getCellValue?: (channel: number, position: number) => number;
  /** Write cell value at (channel, position) for clipboard paste */
  setCellValue?: (channel: number, position: number, value: number) => void;
  /** Clear cell value at (channel, position) for clipboard cut */
  clearCellValue?: (channel: number, position: number) => void;
  /** Current edit cursor position (for paste target) */
  editPosition?: number;
  /** Total number of channels */
  numChannels?: number;
  /** Total number of positions/rows */
  numPositions?: number;
}

// ── Component ────────────────────────────────────────────────────────────────

export const SongOrderMatrix: React.FC<SongOrderMatrixProps> = ({
  label,
  width,
  height,
  hideAutomationLanes = false,
  headerActions,
  formatColumns,
  formatChannels,
  currentRow,
  isPlaying = false,
  onCellChange,
  onPositionClick,
  collapsed = false,
  onToggleCollapse,
  enableBlockSelection = false,
  getCellValue,
  setCellValue,
  clearCellValue,
  editPosition = 0,
  numChannels = 0,
  numPositions = 0,
}) => {
  const [selection, setSelection] = useState<MatrixSelection | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // ── Block operations ───────────────────────────────────────────────────────

  const copySelection = useCallback(() => {
    if (!selection || !getCellValue) return;
    const { chLo, chHi, posLo, posHi } = normalizeSelection(selection);
    const entries: number[][] = [];
    for (let ch = chLo; ch <= chHi; ch++) {
      const chEntries: number[] = [];
      for (let pos = posLo; pos <= posHi; pos++) {
        chEntries.push(getCellValue(ch, pos));
      }
      entries.push(chEntries);
    }
    matrixClipboard = { entries, numChannels: chHi - chLo + 1, numPositions: posHi - posLo + 1 };
  }, [selection, getCellValue]);

  const cutSelection = useCallback(() => {
    if (!selection || !clearCellValue) return;
    copySelection();
    const { chLo, chHi, posLo, posHi } = normalizeSelection(selection);
    for (let ch = chLo; ch <= chHi; ch++) {
      for (let pos = posLo; pos <= posHi; pos++) {
        clearCellValue(ch, pos);
      }
    }
    setSelection(null);
  }, [selection, copySelection, clearCellValue]);

  const pasteAtPosition = useCallback(() => {
    if (!matrixClipboard || !setCellValue) return;
    const { entries, numChannels: clipCh, numPositions: clipPos } = matrixClipboard;
    for (let ch = 0; ch < clipCh; ch++) {
      if (ch >= numChannels) break;
      for (let pos = 0; pos < clipPos; pos++) {
        const targetPos = editPosition + pos;
        if (targetPos >= numPositions) break;
        setCellValue(ch, targetPos, entries[ch][pos]);
      }
    }
  }, [setCellValue, numChannels, numPositions, editPosition]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!enableBlockSelection) return;
    const isMeta = e.metaKey || e.ctrlKey;

    if (isMeta && e.key === 'c') { e.preventDefault(); copySelection(); return; }
    if (isMeta && e.key === 'x') { e.preventDefault(); cutSelection(); return; }
    if (isMeta && e.key === 'v') { e.preventDefault(); pasteAtPosition(); return; }
    if (isMeta && e.key === 'a') {
      e.preventDefault();
      if (numChannels > 0 && numPositions > 0) {
        setSelection({ startCh: 0, startPos: 0, endCh: numChannels - 1, endPos: numPositions - 1 });
      }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setSelection(null); return; }
  }, [enableBlockSelection, copySelection, cutSelection, pasteAtPosition, numChannels, numPositions]);

  // ── Collapse handle ────────────────────────────────────────────────────────
  // Owner 2026-12-08: collapsible like the dub deck, folding UPWARD — the handle sits on the bottom edge,
  // so collapsing removes the matrix above it and the pattern editor below takes the height.

  const handle = onToggleCollapse ? (
    <div
      className="flex items-center px-2 bg-dark-bgSecondary border-b border-dark-border"
      style={{ height: `${MATRIX_COLLAPSED_HEIGHT}px`, flexShrink: 0 }}
    >
      <Button
        variant="ghost"
        size="sm"
        icon={collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        onClick={onToggleCollapse}
        title={collapsed ? `Expand ${label}` : `Collapse ${label} to give the pattern editor more room`}
      >
        {collapsed ? label : 'Collapse'}
      </Button>
      {headerActions && <div className="ml-auto">{headerActions}</div>}
    </div>
  ) : null;

  // Owner 2026-12-13: drag the matrix's bottom edge to share the column with the pattern editor below.
  // The height is useUIStore.orderMatrixHeight, which every collapsible caller passes back as `height`
  // (less any strip the caller keeps under the matrix inside that height).
  const resizeHandle = onToggleCollapse && height !== undefined ? (
    <VerticalResizeHandle
      height={height}
      panelRef={wrapperRef}
      label={`Resize ${label}`}
      onResize={(h, el) => {
        // A caller may pass less than the stored height (TFMX keeps a strip below the matrix); keep that offset.
        const ui = useUIStore.getState();
        ui.setOrderMatrixHeight(h + ui.orderMatrixHeight - height, el.closest('[data-tracker-editor]')?.clientHeight);
      }}
      onReset={() => useUIStore.getState().setOrderMatrixHeight(ORDER_MATRIX_DEFAULT_HEIGHT)}
    />
  ) : null;

  if (collapsed) {
    return <div style={{ width: width ?? '100%' }}>{handle}</div>;
  }

  // ── Expanded state ─────────────────────────────────────────────────────────

  return (
    <div
      ref={wrapperRef}
      tabIndex={enableBlockSelection ? 0 : undefined}
      onKeyDown={enableBlockSelection ? handleKeyDown : undefined}
      style={{
        width: width ?? '100%',
        height: height === undefined ? '100%' : `${height}px`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        outline: 'none',
      }}
    >
      <div style={{ flex: '1 1 0', minHeight: 0, position: 'relative', overflow: 'hidden' }}>
        <PatternEditorCanvas
          formatColumns={formatColumns}
          formatChannels={formatChannels}
          formatCurrentRow={currentRow}
          formatIsPlaying={isPlaying}
          formatRowsArePositions
          onFormatCellChange={onCellChange}
          onFormatRowClick={onPositionClick}
          hideVUMeters
          alignToMainLayout
          hideAutomationLanes={hideAutomationLanes}
        />
      </div>
      {handle}
      {resizeHandle}
    </div>
  );
};
