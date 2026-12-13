/**
 * MusicLineTrackTableEditor — Editable per-channel track table matrix view.
 * Uses the shared SongOrderMatrix with block selection enabled.
 *
 * Shown instead of the standard pattern order list when the loaded song uses
 * per-channel independent track tables (MusicLine Editor and similar formats).
 *
 * Layout:
 *   Rows    = song positions (0..N)
 *   Columns = channels (Ch 1..numChannels)
 *   Cells   = pattern index at that channel x position (hex, 2 nibbles), then the position's
 *             transpose in semitones (signed decimal, typed as -16..15; +00 = none)
 *
 * Block operations (via SongOrderMatrix):
 *   Ctrl/Cmd+C — copy selected rectangular region of track entries
 *   Ctrl/Cmd+X — cut (copy + clear) selected region
 *   Ctrl/Cmd+V — paste at current position
 *   Ctrl/Cmd+A — select all entries
 *   Escape     — clear selection
 */

import React, { useMemo, useCallback } from 'react';
import { useTrackerStore, useFormatStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { useWasmPositionStore } from '@/stores/useWasmPositionStore';
import { SongOrderMatrix } from '@/components/shared/SongOrderMatrix';
import { useUIStore } from '@stores/useUIStore';
import type { ColumnDef, FormatChannel, OnCellChange } from '@/components/shared/format-editor-types';
import { headerChars } from '@/lib/tracker/caretGeometry';
import { ML_TRACK_CMD_FLAG, ML_TRACK_CMD_END, ML_TRACK_CMD_JUMP, ML_TRACK_CMD_WAIT } from '@/lib/import/formats/MusicLineParser';

/**
 * Format a track table entry for display (3 chars wide).
 */
function formatTrackEntry(val: number): string {
  if (val === 0xFFFF) return '...';
  if (val & ML_TRACK_CMD_FLAG) {
    const cmdType = val & 0xFF00;
    const param = val & 0xFF;
    if (cmdType === ML_TRACK_CMD_END) return 'END';
    if (cmdType === (ML_TRACK_CMD_JUMP & 0xFF00)) return 'J' + param.toString(16).toUpperCase().padStart(2, '0');
    if (cmdType === (ML_TRACK_CMD_WAIT & 0xFF00)) return 'W' + param.toString(16).toUpperCase().padStart(2, '0');
    return '???';
  }
  return val.toString(16).toUpperCase().padStart(2, '0') + ' ';
}

const EMPTY_SENTINEL = 0xFFFF;

/** A position's transpose as the track table shows it: sign and two decimal digits. */
function formatTranspose(semitones: number): string {
  return (semitones < 0 ? '-' : '+') + Math.abs(semitones).toString().padStart(2, '0');
}

/** Typed transpose text ("-7", "12") to semitones; null outside the -16..15 the file holds. */
function parseTranspose(text: string): number | null {
  const m = /^([+-]?)(\d{1,2})$/.exec(text.trim());
  if (!m) return null;
  const v = (m[1] === '-' ? -1 : 1) * parseInt(m[2], 10);
  return v >= -16 && v <= 15 ? v : null;
}

// Block copy carries the transpose with its entry: bit 21 marks it, bits 16-20 hold transpose + 16.
const packEntry = (entry: number, transpose: number): number => (entry & 0xFFFF) | ((transpose + 16) << 16) | (1 << 21);

interface MusicLineTrackTableEditorProps {
  onSeek?: (position: number) => void;
  /** Height in pixels; omitted, the matrix fills its parent */
  height?: number;
}

export const MusicLineTrackTableEditor: React.FC<MusicLineTrackTableEditorProps> = ({ onSeek, height }) => {
  const matrixCollapsed = useUIStore((s) => s.orderMatrixCollapsed);
  const toggleOrderMatrixCollapsed = useUIStore((s) => s.toggleOrderMatrixCollapsed);
  const channelTrackTables = useFormatStore((state) => state.channelTrackTables);
  const setTrackEntry = useFormatStore((state) => state.setMusicLineTrackEntry);
  const channelTrackTransposes = useFormatStore((state) => state.channelTrackTransposes);
  const setTrackTranspose = useFormatStore((state) => state.setMusicLineTrackTranspose);
  const clearTrackEntry = useFormatStore((state) => state.clearMusicLineTrackEntry);
  const editPos = useTrackerStore((state) => state.currentPositionIndex);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const wasmSongPos = useWasmPositionStore((s) => s.songPos);
  const wasmActive = useWasmPositionStore((s) => s.active);

  const numChannels = channelTrackTables?.length ?? 0;
  const maxPositions = numChannels > 0
    ? Math.max(0, ...channelTrackTables!.map(t => t.length))
    : 0;

  const formatColumns = useMemo<ColumnDef[]>(() => [{
    key: 'track', label: 'Track', headerChars: headerChars('Track'), charWidth: 3, type: 'hex' as const, hexDigits: 3,
    color: 'var(--color-text)', emptyColor: 'var(--color-text-muted)', emptyValue: EMPTY_SENTINEL,
    formatter: formatTrackEntry,
  }], []);

  const formatChannels = useMemo<FormatChannel[]>(() => {
    if (!channelTrackTables || numChannels === 0) return [];
    const channels: FormatChannel[] = [];
    for (let ch = 0; ch < numChannels; ch++) {
      const rows = [];
      for (let pos = 0; pos < maxPositions; pos++) {
        const patIdx = channelTrackTables[ch]?.[pos];
        rows.push({
          track: patIdx === undefined ? EMPTY_SENTINEL : patIdx,
          transpose: channelTrackTransposes?.[ch]?.[pos] ?? 0,
        });
      }
      channels.push({
        label: `C${ch + 1}`,
        patternLength: maxPositions,
        rows,
        columns: [{
          key: 'track', label: `C${ch + 1}`, charWidth: 3, type: 'hex' as const, hexDigits: 3,
          color: 'var(--color-text)', emptyColor: 'var(--color-text-muted)', emptyValue: EMPTY_SENTINEL,
          formatter: formatTrackEntry,
        }, {
          key: 'transpose', label: 'Transpose', charWidth: 3, type: 'hex' as const, hexDigits: 2,
          color: 'var(--color-accent-highlight)', emptyColor: 'var(--color-text-muted)', emptyValue: 0,
          formatter: formatTranspose, parseTyped: parseTranspose,
        }],
      });
    }
    return channels;
  }, [channelTrackTables, channelTrackTransposes, numChannels, maxPositions]);

  const handleCellChange = useCallback<OnCellChange>((channelIdx, rowIdx, columnKey, value) => {
    if (columnKey === 'transpose') setTrackTranspose(channelIdx, rowIdx, value);
    else setTrackEntry(channelIdx, rowIdx, value & 0xFFFF);
    onSeek?.(rowIdx);
  }, [setTrackEntry, setTrackTranspose, onSeek]);

  const getCellValue = useCallback((ch: number, pos: number) => {
    return packEntry(channelTrackTables?.[ch]?.[pos] ?? 0, channelTrackTransposes?.[ch]?.[pos] ?? 0);
  }, [channelTrackTables, channelTrackTransposes]);

  const setCellValue = useCallback((ch: number, pos: number, value: number) => {
    setTrackEntry(ch, pos, value & 0xFFFF);
    if (value & (1 << 21)) setTrackTranspose(ch, pos, ((value >> 16) & 0x1F) - 16);
  }, [setTrackEntry, setTrackTranspose]);

  const clearCellValueCb = useCallback((ch: number, pos: number) => {
    clearTrackEntry(ch, pos);
  }, [clearTrackEntry]);

  if (!channelTrackTables || channelTrackTables.length === 0) return null;

  return (
    <SongOrderMatrix
      label="TRACK TABLE"
      height={height}
      collapsed={matrixCollapsed}
      onToggleCollapse={toggleOrderMatrixCollapsed}
      formatColumns={formatColumns}
      formatChannels={formatChannels}
      currentRow={(isPlaying && wasmActive) ? Math.min(wasmSongPos, maxPositions - 1) : editPos}
      isPlaying={isPlaying && wasmActive}
      onCellChange={handleCellChange}
      enableBlockSelection
      getCellValue={getCellValue}
      setCellValue={setCellValue}
      clearCellValue={clearCellValueCb}
      editPosition={editPos}
      numChannels={numChannels}
      numPositions={maxPositions}
    />
  );
};
