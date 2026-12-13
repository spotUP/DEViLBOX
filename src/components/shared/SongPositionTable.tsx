/**
 * SongPositionTable — the original editor's position lists (Future Composer, Fred Editor,
 * Music Assembler: read-only; ProTrekkr TRACK STATE: a press toggles the cell) above the pattern grid. Thin data adapter over SongOrderMatrix; draws nothing
 * when the loaded song has no position table.
 */
import React from 'react';
import { useUIStore } from '@stores/useUIStore';
import { useFormatStore, useTrackerStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { positionTableChannels } from '@/lib/tracker/positionTable';
import { SongOrderMatrix, MATRIX_COLLAPSED_HEIGHT } from './SongOrderMatrix';
import { toggleProTrekkrTrackState } from '@/engine/protrekkr/protrekkrLiveEdits';

export const SongPositionTable: React.FC = () => {
  const table = useFormatStore((s) => s.positionTable);
  const position = useTrackerStore((s) => s.currentPositionIndex);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const collapsed = useUIStore((s) => s.orderMatrixCollapsed);
  const toggleCollapsed = useUIStore((s) => s.toggleOrderMatrixCollapsed);
  const height = useUIStore((s) => s.orderMatrixHeight);
  // ProTrekkr's TRACK STATE is editable: a press toggles the track at that position. Other formats stay read-only.
  const isProTrekkr = useFormatStore((s) => s.protrekkrFileData !== null);
  if (!table) return null;
  const channels = positionTableChannels(table);
  return (
    <SongOrderMatrix
      label={table.title ?? 'POSITIONS'}
      height={collapsed ? MATRIX_COLLAPSED_HEIGHT : height}
      formatColumns={channels[0]?.columns ?? []}
      formatChannels={channels}
      currentRow={table.followsSongPosition ? position : 0}
      isPlaying={table.followsSongPosition ? isPlaying : false}
      collapsed={collapsed}
      onToggleCollapse={toggleCollapsed}
      onPositionClick={isProTrekkr ? toggleProTrekkrTrackState : undefined}
    />
  );
};
