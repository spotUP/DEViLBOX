/**
 * SongPositionTable — the original editor's read-only position lists (Future Composer, Fred Editor,
 * Music Assembler) above the pattern grid. Thin data adapter over SongOrderMatrix; draws nothing
 * when the loaded song has no position table.
 */
import React from 'react';
import { useUIStore } from '@stores/useUIStore';
import { useFormatStore, useTrackerStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { positionTableChannels } from '@/lib/tracker/positionTable';
import { SongOrderMatrix, MATRIX_COLLAPSED_HEIGHT } from './SongOrderMatrix';

const POSITION_TABLE_HEIGHT = 200;

export const SongPositionTable: React.FC = () => {
  const table = useFormatStore((s) => s.positionTable);
  const position = useTrackerStore((s) => s.currentPositionIndex);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const collapsed = useUIStore((s) => s.orderMatrixCollapsed);
  const toggleCollapsed = useUIStore((s) => s.toggleOrderMatrixCollapsed);
  if (!table) return null;
  const channels = positionTableChannels(table);
  return (
    <SongOrderMatrix
      label={table.title ?? 'POSITIONS'}
      height={collapsed ? MATRIX_COLLAPSED_HEIGHT : POSITION_TABLE_HEIGHT}
      formatColumns={channels[0]?.columns ?? []}
      formatChannels={channels}
      currentRow={table.followsSongPosition ? position : 0}
      isPlaying={table.followsSongPosition ? isPlaying : false}
      collapsed={collapsed}
      onToggleCollapse={toggleCollapsed}
    />
  );
};
