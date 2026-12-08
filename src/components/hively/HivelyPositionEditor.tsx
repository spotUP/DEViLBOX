/**
 * HivelyPositionEditor — Editable position matrix for HivelyTracker/AHX.
 * Uses the shared SongOrderMatrix for rendering.
 *
 * Each channel has: track (2 hex digits) + transpose (signed 2 hex digits).
 */

import React, { useMemo } from 'react';
import type { HivelyNativeData } from '@/types/tracker';
import { editHivelyPosition } from './hivelyEdit';
import { SongOrderMatrix, MATRIX_COLLAPSED_HEIGHT } from '@/components/shared/SongOrderMatrix';
import type { ColumnDef, FormatChannel, OnCellChange } from '@/components/shared/format-editor-types';
import { headerChars } from '@/lib/tracker/caretGeometry';

export const HIVELY_MATRIX_HEIGHT = 200;
export const HIVELY_MATRIX_COLLAPSED_HEIGHT = MATRIX_COLLAPSED_HEIGHT;

function makeTrackColumn(): ColumnDef {
  return {
    key: 'track', label: 'Track', headerChars: headerChars('Track'), charWidth: 2, type: 'hex', hexDigits: 2,
    color: 'var(--color-text)', emptyColor: 'var(--color-border-light)', emptyValue: undefined,
    formatter: (v: number) => v.toString(16).toUpperCase().padStart(2, '0'),
  };
}

function makeTransposeColumn(): ColumnDef {
  return {
    key: 'transpose', label: 'Transpose', headerChars: headerChars('Transpose'), charWidth: 3, type: 'hex', hexDigits: 2,
    color: 'var(--color-success)', emptyColor: 'var(--color-text-muted)', emptyValue: undefined,
    formatter: (v: number) => {
      const sign = v >= 0 ? '+' : '-';
      return `${sign}${Math.abs(v).toString(16).toUpperCase().padStart(2, '0')}`;
    },
  };
}

interface Props {
  width: number;
  height: number;
  nativeData: HivelyNativeData;
  currentPosition: number;
  /** The song is playing: the matrix follows currentPosition, one step per pattern played. */
  isPlaying: boolean;
  onPositionChange: (pos: number) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

/** A matrix cell edit goes through the Hively write path, which projects it into the grid the next play exports. */
const handleCellChange: OnCellChange = (channelIdx, rowIdx, columnKey, value) => {
  if (columnKey === 'track' || columnKey === 'transpose') editHivelyPosition(rowIdx, channelIdx, columnKey, value);
};

export const HivelyPositionEditor: React.FC<Props> = ({
  width, height, nativeData, currentPosition, isPlaying, onPositionChange: _onPositionChange,
  collapsed, onToggleCollapse,
}) => {
  const numPos = nativeData.positions.length;
  const numCh = nativeData.channels;

  const formatColumns = useMemo<ColumnDef[]>(() => [makeTrackColumn(), makeTransposeColumn()], []);

  const formatChannels = useMemo<FormatChannel[]>(() => {
    const channels: FormatChannel[] = [];
    for (let ch = 0; ch < numCh; ch++) {
      const rows = [];
      for (let pos = 0; pos < numPos; pos++) {
        const p = nativeData.positions[pos];
        rows.push({ track: p.track[ch] ?? 0, transpose: p.transpose[ch] ?? 0 });
      }
      channels.push({ label: `CH${ch + 1}`, patternLength: numPos, rows });
    }
    return channels;
  }, [nativeData, numPos, numCh]);

  return (
    <SongOrderMatrix
      label="POSITIONS"
      width={width}
      height={height}
      formatColumns={formatColumns}
      formatChannels={formatChannels}
      currentRow={currentPosition}
      isPlaying={isPlaying}
      onCellChange={handleCellChange}
      collapsed={collapsed}
      onToggleCollapse={onToggleCollapse}
    />
  );
};
