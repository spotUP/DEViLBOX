/**
 * TFMXView — Main TFMX editor layout (DOM mode).
 *
 * Two-pane layout:
 * ┌──────────────────────────────────────────────────┐
 * │ Toolbar (song name, tempo, info; subsong = FT2) │
 * ├──────────────────────────────────────────────────┤
 * │ Arrangement on the time axis, or the raw trackstep table (second view, collapsible) │
 * ├──────────────────────────────────────────────────┤
 * │ Pattern Editor (selected pattern from pool)      │ Pattern Pool (TFMXPatternPool, right column, folded to a strip by default)
 * └──────────────────────────────────────────────────┘
 *
 * Clicking a voice cell in the matrix → pattern editor shows that TFMX pattern.
 * All data flows from useFormatStore.tfmxNative through tfmxAdapter (single source of truth).
 */

import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useFormatStore, useUIStore } from '@stores';
import { useTrackerStore } from '@stores';
import { useCursorStore } from '@stores/useCursorStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useWasmPositionStore } from '@stores/useWasmPositionStore';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
// tfmxAdapter used for format-mode single-pattern view (reserved for future per-pattern editing)
import { TFMXTrackstepMatrix, TFMX_MATRIX_COLLAPSED_HEIGHT } from './TFMXTrackstepMatrix';
import { TFMXPatternPool, TFMX_POOL_WIDTH, TFMX_POOL_STRIP_WIDTH } from './TFMXPatternPool';
import { TFMXArrangement } from './TFMXArrangement';
import { CollapsedPanelStrip } from '@components/ui/CollapsedPanelStrip';
import { TabStrip } from '@components/ui/TabStrip';
import { Button } from '@components/ui/Button';

const SONG_VIEWS = [{ id: 'time', label: 'Arrangement' }, { id: 'table', label: 'Trackstep table' }] as const;
type SongView = (typeof SONG_VIEWS)[number]['id'];
// Fits the dense tab strip (28px with its border) plus the strip border-b.
const SONG_VIEW_H = 30;
// The matrix panel draws a 1px bottom border inside its height.
const MATRIX_BORDER = 1;

const TOOLBAR_H = 36;

export const TFMXView: React.FC<{ width?: number; height?: number }> = () => {
  const native = useFormatStore(s => s.tfmxNative);
  const selectedPattern = useFormatStore(s => s.tfmxSelectedPattern);
  const setSelectedPattern = useFormatStore(s => s.setTFMXSelectedPattern);
  const transportPlaying = useTransportStore(s => s.isPlaying);
  const currentPositionIndex = useTrackerStore(s => s.currentPositionIndex);
  const wasmActive = useWasmPositionStore(s => s.active);
  const wasmSongPos = useWasmPositionStore(s => s.songPos);
  const wasmRow = useWasmPositionStore(s => s.row);
  // Stopped, the arrangement stands at the cursor's row, not at the start of its trackstep line.
  const cursorRow = useCursorStore(s => s.cursor.rowIndex);
  const fileData = useFormatStore(s => s.tfmxFileData);
  const [songView, setSongView] = useState<SongView>('time');

  // Use WASM position when available (TFMXModule engine), fall back to transport store
  const isPlaying = transportPlaying || wasmActive;
  const editorFullscreen = useUIStore(s => s.editorFullscreen);

  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const matrixCollapsed = useUIStore(s => s.orderMatrixCollapsed);
  const toggleOrderMatrixCollapsed = useUIStore(s => s.toggleOrderMatrixCollapsed);
  const orderMatrixHeight = useUIStore(s => s.orderMatrixHeight);
  const poolCollapsed = useUIStore(s => s.tfmxPoolCollapsed);
  const togglePool = useUIStore(s => s.toggleTfmxPoolCollapsed);
  const poolWidth = editorFullscreen ? 0 : poolCollapsed ? TFMX_POOL_STRIP_WIDTH : TFMX_POOL_WIDTH;

  const matrixH = matrixCollapsed ? TFMX_MATRIX_COLLAPSED_HEIGHT : orderMatrixHeight;


  // Auto-follow playback: map position → trackstep → voice pattern
  const effectivePosition = wasmActive ? wasmSongPos : currentPositionIndex;
  useEffect(() => {
    if (!isPlaying || !native) return;
    // One song position for every view: the grid position names its trackstep (gridSteps), the matrix shows that line.
    const idx = native.tracksteps.findIndex((s) => s.stepIndex === native.gridSteps[effectivePosition]);
    const step = native.tracksteps[idx];
    if (!step) return;

    setActiveStepIdx(idx);
    if (!step.isEFFE) {
      for (const voice of step.voices) {
        if (voice.patternNum >= 0 && !voice.isHold && !voice.isStop) {
          setSelectedPattern(voice.patternNum);
          break;
        }
      }
    }
  }, [isPlaying, effectivePosition, native, setSelectedPattern]);

  // Measure container width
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
    setContainerWidth(el.clientWidth || 800);
    return () => ro.disconnect();
  }, []);

  const handleSelectPattern = useCallback((patIdx: number) => {
    setSelectedPattern(patIdx);
  }, [setSelectedPattern]);

  /** A block of the arrangement was pressed: the cursor goes to where it starts; a playing song follows the cursor. */
  const handleSeek = useCallback((position: number, row: number) => {
    useTrackerStore.getState().setCurrentPosition(position);
    useCursorStore.getState().moveCursorToRow(row);
  }, []);

  const handleStepChange = useCallback((idx: number) => {
    setActiveStepIdx(idx);
  }, []);

  const handlePoolSelect = useCallback((patIdx: number, firstStep: number) => {
    setSelectedPattern(patIdx);
    if (firstStep >= 0) setActiveStepIdx(firstStep);
  }, [setSelectedPattern]);

  // Pattern cell editing is handled by the standard PatternEditorCanvas
  // via useTrackerStore's setCell, which patches tfmxFileData directly.

  if (!native) {
    return (
      <div className="flex flex-col flex-1 min-h-0 bg-dark-bg text-ft2-text font-mono items-center justify-center">
        <span className="text-ft2-textDim">No TFMX module loaded</span>
      </div>
    );
  }

  const toolbarInfo = [
    `Tempo: ${native.songTempos[native.activeSubsong]}`,
    `Patterns: ${native.patterns.filter(p => p.length > 0).length}`,
    `Steps: ${native.tracksteps.length}`,
    `Voices: ${native.numVoices}`,
    `Pat: ${selectedPattern.toString().padStart(3, '0')}`,
  ].join('  |  ');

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
        borderBottom: `${MATRIX_BORDER}px solid var(--color-border)`,
        backgroundColor: 'var(--color-bg-tertiary)',
        flexShrink: 0,
      }}>
        <span style={{ fontWeight: 'bold', color: 'var(--color-accent-highlight)', fontSize: '12px' }}>TFMX</span>
        <span style={{ color: 'var(--color-text-muted)' }}>|</span>
        <span style={{ fontWeight: 'bold', color: 'var(--color-text)', fontSize: '11px' }}>{native.songName}</span>
        <span style={{ color: 'var(--color-text-muted)' }}>|</span>
        <span style={{ fontSize: '11px', color: 'var(--color-text-muted)', flex: 1 }}>{toolbarInfo}</span>
      </div>
      )}

      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
      {/* Trackstep Matrix */}
      {!editorFullscreen && (
      <ResponsivePanel id="order-matrix" title="Order Matrix" phone="keep">
      <div style={{
        height: `${matrixH}px`,
        borderBottom: '1px solid var(--color-border)',
        flexShrink: 0,
        overflow: 'hidden',
      }}>
        {!matrixCollapsed && fileData && (
          <div className="flex items-center bg-dark-bgSecondary border-b border-dark-border px-1" style={{ height: SONG_VIEW_H }}>
            <TabStrip tabs={SONG_VIEWS} active={songView} onChange={setSongView} ariaLabel="Song view" className="w-64" dense />
            {songView === 'time' && <Button variant="compact" size="sm" className="ml-auto" onClick={toggleOrderMatrixCollapsed}>Collapse</Button>}
          </div>
        )}
        {!matrixCollapsed && fileData && songView === 'time' ? (
        <TFMXArrangement
          width={containerWidth - poolWidth}
          height={matrixH - MATRIX_BORDER - SONG_VIEW_H}
          native={native}
          fileData={fileData}
          position={effectivePosition}
          row={wasmActive ? wasmRow : cursorRow}
          playing={wasmActive}
          selectedPattern={selectedPattern}
          onSelectPattern={handleSelectPattern}
          onSeek={handleSeek}
        />
        ) : (
        <TFMXTrackstepMatrix
          width={containerWidth - poolWidth}
          height={(matrixCollapsed || !fileData ? matrixH : matrixH - SONG_VIEW_H) - MATRIX_BORDER}
          native={native}
          activeStep={activeStepIdx}
          isPlaying={isPlaying}
          selectedPattern={selectedPattern}
          onSelectPattern={handleSelectPattern}
          onStepChange={handleStepChange}
          collapsed={matrixCollapsed}
          onToggleCollapse={toggleOrderMatrixCollapsed}
        />
        )}
      </div>
      </ResponsivePanel>
      )}

      {/* Pattern Editor — standard multi-channel view from tracker store */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <PatternEditorCanvas />
      </div>
      </div>

      {/* Pattern Pool */}
      {!editorFullscreen && (
        <div style={{ width: poolWidth, flexShrink: 0, minHeight: 0 }}>
          {poolCollapsed ? (
            <CollapsedPanelStrip side="right" label="Pattern Pool" title="Show Pattern Pool" aria-label="Show Pattern Pool" aria-expanded={false}
              className="bg-dark-bgSecondary border-l border-dark-border" onClick={togglePool} />
          ) : (
            <TFMXPatternPool native={native} selectedPattern={selectedPattern} onSelect={handlePoolSelect} onCollapse={togglePool} />
          )}
        </div>
      )}
      </div>
    </div>
  );
};
