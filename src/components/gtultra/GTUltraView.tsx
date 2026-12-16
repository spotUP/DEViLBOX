/**
 * GTUltraView — Main GoatTracker Ultra editor layout (DOM mode).
 *
 * AHX-style layout:
 * ┌──────────────────────────────────────────────┐
 * │ GTToolbar (Save/PRG/SID/REC/JAM/SID config)  │  ~36px
 * ├──────────────────────────────────────────────┤
 * │ PatternEditorCanvas (pattern + order + table  │  flex
 * │ channels side by side)                        │
 * └──────────────────────────────────────────────┘
 *
 * Orders and tables (Wave/Pulse/Filter/Speed) are integrated as
 * special channels on the right side of the pattern editor.
 */

import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import React, { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { GTU_COLUMNS } from './gtuAdapter';
import { GTToolbar } from './GTToolbar';
import { GTOrderMatrix, GT_ORDER_MATRIX_COLLAPSED_HEIGHT } from './GTOrderMatrix';
import { useGTKeyboardHandler } from './GTKeyboardHandler';
import { useGTDAWKeyboardHandler } from '../../hooks/useGTDAWKeyboardHandler';
import { useGTUltraEngineInit } from '../../engine/gtultra/useGTUltraEngineInit';
import { useGTUltraFormatData } from './useGTUltraFormatData';
import { GTKeyHelp } from './GTKeyHelp';
import { GTSoundDesigner } from './GTSoundDesigner';
import { GTTableEditor } from './GTTableEditor';
import { useGTUltraStore } from '../../stores/useGTUltraStore';
import { useUIStore } from '../../stores/useUIStore';
import { VerticalResizeHandle } from '@components/ui/VerticalResizeHandle';
import { gtStudioTableRenderHeight } from '@/lib/tracker/orderMatrixHeight';

const GTDAWView = lazy(() => import('./daw/GTDAWView').then(m => ({ default: m.GTDAWView })));

const TOOLBAR_H = 36;
const HANDLE_H = 6;

export const GTUltraView: React.FC<{ width?: number; height?: number }> = () => {
  const viewMode = useGTUltraStore((s) => s.viewMode);
  const { channels, currentRow, isPlaying, handleCellChange } = useGTUltraFormatData();
  const editorFullscreen = useUIStore(s => s.editorFullscreen);
  const recordMode = useGTUltraStore((s) => s.recordMode);

  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(800);
  const [containerHeight, setContainerHeight] = useState(600);
  const ordersCollapsed = useUIStore(s => s.orderMatrixCollapsed);
  const toggleOrderMatrixCollapsed = useUIStore(s => s.toggleOrderMatrixCollapsed);
  const orderMatrixHeight = useUIStore(s => s.orderMatrixHeight);
  const studioTableStored = useUIStore(s => s.gtStudioTableHeight);
  const studioTableRef = useRef<HTMLDivElement>(null);
  // The toolbar wraps onto more rows when narrow; the Studio table clamp uses its real height.
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(TOOLBAR_H);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0) setContainerWidth(width);
      if (height > 0) setContainerHeight(height);
    });
    ro.observe(el);
    const tb = toolbarRef.current;
    const tro = tb ? new ResizeObserver(() => setToolbarHeight(tb.offsetHeight)) : null;
    if (tb) tro?.observe(tb);
    return () => { ro.disconnect(); tro?.disconnect(); };
  }, [viewMode, editorFullscreen]); // each view mode mounts its own container div

  // Pattern keys only where the pattern is visible, so Studio never writes unseen notes.
  useGTKeyboardHandler(viewMode === 'pro');
  useGTDAWKeyboardHandler(viewMode === 'daw');
  useGTUltraEngineInit();


  // DAW mode renders the modern visual editor
  if (viewMode === 'daw') {
    return (
      <Suspense fallback={<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', background: 'var(--color-bg-secondary)', color: 'var(--color-text-muted)', fontFamily: 'monospace' }}>Loading DAW mode...</div>}>
        <GTDAWView />
      </Suspense>
    );
  }

  // Studio mode: visual sound designer plus the table editor (its Studio button opens the Waveform Studio)
  if (viewMode === 'studio') {
    const studioColumnH = containerHeight - toolbarHeight - HANDLE_H;
    const studioTableH = gtStudioTableRenderHeight(studioTableStored, studioColumnH);
    return (
      <div ref={containerRef} className="flex flex-col w-full h-full bg-dark-bg text-text-primary">
        <div ref={toolbarRef} style={{ minHeight: `${TOOLBAR_H}px`, flexShrink: 0 }}>
          <GTToolbar />
        </div>
        <div className="flex-1 min-h-0 overflow-auto">
          <GTSoundDesigner />
        </div>
        {/* Table editor below the designer: its top edge drags; until dragged it takes the default share. */}
        <ResponsivePanel id="gt-studio-table" title="Studio Table" phone="keep">
        <VerticalResizeHandle
          height={studioTableH}
          panelRef={studioTableRef}
          growsUpward
          label="Resize the table editor"
          onResize={(h) => useUIStore.getState().setGtStudioTableHeight(h, studioColumnH)}
          onReset={() => useUIStore.getState().setGtStudioTableHeight(null)}
        />
        <div ref={studioTableRef} className="flex-shrink-0">
          <GTTableEditor width={containerWidth} height={studioTableH} />
        </div>
        </ResponsivePanel>
      </div>
    );
  }

  return (
    <div ref={containerRef} style={{
      display: 'flex', flexDirection: 'column',
      width: '100%', height: '100%',
      background: 'var(--color-tracker-row-even)', color: 'var(--color-text)',
      fontFamily: 'monospace',
    }}>
      {!editorFullscreen && (
        <>
          <div ref={toolbarRef} style={{ minHeight: `${TOOLBAR_H}px`, flexShrink: 0 }}>
            <GTToolbar />
          </div>

          {/* Height dragged from the matrix's bottom edge (useUIStore.orderMatrixHeight),
              clipped so the matrix never draws over the scopes strip below it. */}
          <ResponsivePanel id="order-matrix" title="Order Matrix" phone="keep">
          <div style={ordersCollapsed
            ? { height: GT_ORDER_MATRIX_COLLAPSED_HEIGHT, flexShrink: 0, overflow: 'hidden' }
            : { height: orderMatrixHeight, flexShrink: 0, overflow: 'hidden' }} data-tutorial-target="gt-orders">
            <GTOrderMatrix
              width={containerWidth}
              height={orderMatrixHeight}
              collapsed={ordersCollapsed}
              onToggleCollapse={toggleOrderMatrixCollapsed}
            />
          </div>
          </ResponsivePanel>
        </>
      )}

      <GTKeyHelp />
      <div
        className={`flex-shrink-0 px-2 text-[10px] font-mono border-b ${recordMode
          ? 'bg-accent-error/20 text-accent-error border-accent-error/50'
          : 'bg-dark-bgSecondary text-text-muted border-dark-border'}`}
        data-testid="gt-mode-banner"
      >
        {recordMode
          ? 'Recording: keys write into the pattern. Esc stops recording.'
          : 'Jam only: keys Z to M play notes but do not edit. Esc starts recording.'}
      </div>
      <div style={{ flex: '2 1 0', minHeight: 0, overflow: 'hidden' }} data-tutorial-target="gt-pattern">
        <PatternEditorCanvas
          formatColumns={GTU_COLUMNS}
          formatChannels={channels}
          formatCurrentRow={currentRow}
          formatIsPlaying={isPlaying}
          onFormatCellChange={handleCellChange}
        />
      </div>

    </div>
  );
};
