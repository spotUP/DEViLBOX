/**
 * HivelyView — Main HivelyTracker/AHX editor layout (DOM mode).
 *
 * Layout:
 * ┌──────────────────────────────────────────────────┐
 * │ Toolbar (format, tempo, speed, tracks, positions)│
 * ├──────────────────────────────────────────────────┤
 * │ Position Editor (~160px tall)                    │
 * ├──────────────────────────────────────────────────┤
 * │ Track Editor (fills remaining space)             │
 * └──────────────────────────────────────────────────┘
 */

import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useTrackerStore, useFormatStore, useUIStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { HIVELY_COLUMNS, hivelyToFormatChannels } from './hivelyAdapter';
import { adjacentFormatPositions } from '@/components/shared/format-editor-types';
import { hivelyCellChangeFor } from './hivelyEdit';
import { HivelyPositionEditor, HIVELY_MATRIX_COLLAPSED_HEIGHT } from './HivelyPositionEditor';

const TOOLBAR_H = 36;

export const HivelyView: React.FC<{ width?: number; height?: number }> = () => {
  const nativeData = useFormatStore(s => s.hivelyNative);
  const currentPositionIndex = useTrackerStore(s => s.currentPositionIndex);
  const setCurrentPosition = useTrackerStore(s => s.setCurrentPosition);
  const isPlaying = useTransportStore(s => s.isPlaying);
  const currentRow = useTransportStore(s => s.currentRow);
  const editorFullscreen = useUIStore(s => s.editorFullscreen);

  const [editPosition, setEditPosition] = useState(0);
  const matrixCollapsed = useUIStore(s => s.orderMatrixCollapsed);
  const toggleOrderMatrixCollapsed = useUIStore(s => s.toggleOrderMatrixCollapsed);
  const orderMatrixHeight = useUIStore(s => s.orderMatrixHeight);

  const positionH = matrixCollapsed ? HIVELY_MATRIX_COLLAPSED_HEIGHT : orderMatrixHeight;

  // Measure container width for HivelyPositionEditor (canvas-based, needs numeric width)
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(800);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      if (width > 0) setContainerWidth(width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activePosition = isPlaying ? currentPositionIndex : editPosition;

  const handlePositionChange = useCallback((pos: number) => {
    setEditPosition(pos);
    if (!isPlaying) setCurrentPosition(pos);
  }, [isPlaying, setCurrentPosition]);

  if (!nativeData) {
    return (
      <div className="flex flex-col flex-1 min-h-0 bg-dark-bg text-ft2-text font-mono items-center justify-center">
        <span className="text-ft2-textDim">No HivelyTracker module loaded</span>
      </div>
    );
  }

  const formatLabel = nativeData.channels <= 4 ? 'AHX' : 'HVL';
  const toolbarInfo = [
    `Tempo: ${nativeData.tempo}`,
    `Speed: ${nativeData.speedMultiplier}x`,
    `Tracks: ${nativeData.tracks.length}`,
    `Pos: ${nativeData.positions.length}`,
    `CH: ${nativeData.channels}`,
    `${activePosition.toString().padStart(3, '0')}/${nativeData.positions.length.toString().padStart(3, '0')}`,
  ].join('  |  ');

  const channels = hivelyToFormatChannels(nativeData, activePosition);
  const ghostChannels = adjacentFormatPositions(activePosition, nativeData.positions.length, (p) => hivelyToFormatChannels(nativeData, p));

  return (
    <div
      ref={containerRef}
      style={{
        display: 'flex', flexDirection: 'column',
        width: '100%', height: '100%',
        backgroundColor: 'var(--color-bg)',
        fontFamily: '"JetBrains Mono", "Fira Code", monospace',
        fontSize: '12px',
        color: 'var(--color-text-secondary)',
      }}
    >
      {/* Toolbar */}
      {!editorFullscreen && (
      <div style={{
        display: 'flex', alignItems: 'center', gap: '8px',
        height: `${TOOLBAR_H}px`, padding: '0 12px',
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-bg-tertiary)',
        flexShrink: 0,
      }}>
        <span style={{ fontWeight: 'bold', color: 'var(--color-accent)', fontSize: '12px' }}>{formatLabel}</span>
        <span style={{ color: 'var(--color-text-muted)' }}>|</span>
        <span style={{ fontSize: '11px', color: 'var(--color-text-muted)', flex: 1 }}>{toolbarInfo}</span>
      </div>
      )}

      {/* Position editor */}
      {!editorFullscreen && (
      <ResponsivePanel id="order-matrix" title="Order Matrix" phone="keep">
      <div style={{
        height: `${positionH}px`,
        borderBottom: '1px solid var(--color-border)',
        flexShrink: 0,
      }}>
        <HivelyPositionEditor
          width={containerWidth}
          height={positionH}
          nativeData={nativeData}
          currentPosition={activePosition}
          isPlaying={isPlaying}
          onPositionChange={handlePositionChange}
          collapsed={matrixCollapsed}
          onToggleCollapse={toggleOrderMatrixCollapsed}
        />
      </div>
      </ResponsivePanel>
      )}

      {/* Pattern Editor */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <PatternEditorCanvas
          formatColumns={HIVELY_COLUMNS}
          formatChannels={channels}
          formatGhostChannels={ghostChannels}
          formatCurrentRow={currentRow}
          formatIsPlaying={isPlaying}
          onFormatCellChange={hivelyCellChangeFor(activePosition)}
        />
      </div>
    </div>
  );
};
