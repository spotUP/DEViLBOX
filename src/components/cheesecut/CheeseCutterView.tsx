/**
 * CheeseCutterView — CheeseCutter pattern editor view (DOM mode).
 *
 * Layout (matches the original editor and GTUltraView):
 * +----------------------------------------------+
 * | Toolbar (CheeseCutter info, transport, HW)    |  36px
 * +----------------------------------------------+
 * | Track lists (V1 | V2 | V3, column-aligned)    |  useUIStore.orderMatrixHeight
 * +----------------------------------------------+
 * | PatternEditorCanvas (3 voices' sequences)     |
 * +----------------------------------------------+
 *
 * CheeseCutter (src/seq/tracktable.d, sequencer.d) draws each voice's track value
 * (transpose + sequence) inside that voice's own column, above its sequence rows;
 * there is no side panel, so the track lists sit above their voices here.
 *
 * Uses the shared PatternEditorCanvas with FormatChannel[] from
 * useCheeseCutterFormatData, same approach as SF2View / GTUltraView.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { CC_COLUMNS } from './cheeseCutterAdapter';
import { useCheeseCutterFormatData } from './useCheeseCutterFormatData';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { useCheeseCutterKeyboardHandler } from './CheeseCutterKeyboardHandler';
import { useCheeseCutterEngine, useCheeseCutterLiveSync } from '@/hooks/useCheeseCutterEngine';
import { SIDHardwareToggle } from '@/components/common/SIDHardwareToggle';
import { CCOrderMatrix } from './CCOrderMatrix';
import { MATRIX_COLLAPSED_HEIGHT } from '@/components/shared/SongOrderMatrix';
import { useUIStore } from '@/stores/useUIStore';

const TOOLBAR_H = 36;

export const CheeseCutterView: React.FC = () => {
  const { channels, ghostChannels, currentRow, currentOrderPos, isPlaying, handleCellChange } = useCheeseCutterFormatData();
  const handleCursorChange = useCallback((cursor: { channelIndex: number; rowIndex: number; columnIndex: number }) => {
    useCheeseCutterStore.getState().setCursor({
      channel: cursor.channelIndex,
      row: cursor.rowIndex,
      column: cursor.columnIndex,
    });
  }, []);

  const loaded = useCheeseCutterStore((s) => s.loaded);
  const version = useCheeseCutterStore((s) => s.version);
  const title = useCheeseCutterStore((s) => s.title);
  const sidModel = useCheeseCutterStore((s) => s.sidModel);
  const clock = useCheeseCutterStore((s) => s.clock);
  const subtuneCount = useCheeseCutterStore((s) => s.subtuneCount);
  const currentSubtune = useCheeseCutterStore((s) => s.currentSubtune);
  const trackLists = useCheeseCutterStore((s) => s.trackLists);
  const orderCursor = useCheeseCutterStore((s) => s.orderCursor);
  const ordersCollapsed = useUIStore((s) => s.orderMatrixCollapsed);
  const toggleOrderMatrixCollapsed = useUIStore((s) => s.toggleOrderMatrixCollapsed);
  const orderMatrixHeight = useUIStore((s) => s.orderMatrixHeight);

  useCheeseCutterKeyboardHandler(loaded);
  useCheeseCutterLiveSync();

  // Hardware SID output bridge
  const { engine: ccEngine } = useCheeseCutterEngine();
  const [hwBridgeEnabled, setHwBridgeEnabled] = useState(false);
  const [hwWriteCount, setHwWriteCount] = useState(0);

  useEffect(() => {
    if (!ccEngine) return;
    const unsub = ccEngine.onHardwareChange(setHwBridgeEnabled);
    setHwBridgeEnabled(ccEngine.isHardwareOutputEnabled);
    return unsub;
  }, [ccEngine]);

  useEffect(() => {
    if (!hwBridgeEnabled) { setHwWriteCount(0); return; }
    const interval = setInterval(async () => {
      const { getSIDHardwareManager } = await import('@/lib/sid/SIDHardwareManager');
      setHwWriteCount(getSIDHardwareManager().writeCount);
    }, 500);
    return () => clearInterval(interval);
  }, [hwBridgeEnabled]);

  const handleHwEnable = useCallback(() => { ccEngine?.enableHardwareOutput(); }, [ccEngine]);
  const handleHwDisable = useCallback(() => { ccEngine?.disableHardwareOutput(); }, [ccEngine]);

  const maxOlLen = Math.max(1, ...trackLists.map(tl => tl.length));

  const handlePrevPos = useCallback(() => {
    useCheeseCutterStore.getState().setOrderCursor(Math.max(0, orderCursor - 1));
  }, [orderCursor]);

  const handleNextPos = useCallback(() => {
    useCheeseCutterStore.getState().setOrderCursor(Math.min(maxOlLen - 1, orderCursor + 1));
  }, [orderCursor, maxOlLen]);

  const handlePosClick = useCallback((pos: number) => {
    useCheeseCutterStore.getState().setOrderCursor(pos);
  }, []);

  const sidModelStr = sidModel === 0 ? '6581' : '8580';
  const clockStr = clock === 0 ? 'PAL' : 'NTSC';

  return (
    <div className="flex flex-col w-full h-full bg-dark-bg font-mono text-xs text-text-secondary">
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 px-3 border-b border-dark-border bg-dark-bgTertiary flex-shrink-0"
        style={{ height: TOOLBAR_H }}
      >
        <span className="text-accent-primary font-bold text-sm tracking-wide">CheeseCutter</span>
        <span className="text-text-muted text-[10px]">v{version}</span>
        <span className="text-dark-border">|</span>
        <span className="text-text-secondary text-[11px] truncate flex-1">{title || 'Untitled'}</span>
        <span className="text-dark-border">|</span>
        <span className="text-text-muted text-[10px]">3ch</span>
        <span className="text-text-muted text-[10px]">{sidModelStr}</span>
        <span className="text-text-muted text-[10px]">{clockStr}</span>
        {subtuneCount > 1 && (
          <>
            <span className="text-dark-border">|</span>
            <span className="text-accent-primary text-[10px] font-bold">
              Subtune {currentSubtune + 1}/{subtuneCount}
            </span>
          </>
        )}
        <SIDHardwareToggle
          bridgeEnabled={hwBridgeEnabled}
          onEnable={handleHwEnable}
          onDisable={handleHwDisable}
          writeCount={hwWriteCount}
        />
        <span className="text-dark-border">|</span>
        <button data-ui="button"
          className="px-2 py-0.5 text-[10px] bg-dark-bgSecondary hover:bg-dark-bgTertiary text-text-secondary rounded border border-dark-border disabled:opacity-30"
          onClick={handlePrevPos}
          disabled={orderCursor <= 0}
        >
          Prev
        </button>
        <span className="text-accent-primary font-bold text-[11px] min-w-[50px] text-center">
          {orderCursor + 1}/{maxOlLen}
        </span>
        <button data-ui="button"
          className="px-2 py-0.5 text-[10px] bg-dark-bgSecondary hover:bg-dark-bgTertiary text-text-secondary rounded border border-dark-border disabled:opacity-30"
          onClick={handleNextPos}
          disabled={orderCursor >= maxOlLen - 1}
        >
          Next
        </button>
      </div>

      {/* Main content: Track lists above the Pattern Editor */}
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        {loaded && trackLists.length > 0 && (
          <div className="flex-shrink-0 overflow-hidden border-b border-dark-border"
            style={{ height: ordersCollapsed ? MATRIX_COLLAPSED_HEIGHT : orderMatrixHeight }}>
            <CCOrderMatrix
              trackLists={trackLists}
              currentPosition={currentOrderPos}
              isPlaying={isPlaying}
              onPositionClick={handlePosClick}
              height={orderMatrixHeight}
              collapsed={ordersCollapsed}
              onToggleCollapse={toggleOrderMatrixCollapsed}
            />
          </div>
        )}

        {/* Pattern Editor */}
        <div className="flex-1 min-w-0 min-h-0 overflow-hidden">
          {loaded && channels.length > 0 ? (
            <PatternEditorCanvas
              formatColumns={CC_COLUMNS}
              formatChannels={channels}
              formatGhostChannels={ghostChannels}
              formatCurrentRow={currentRow}
              formatIsPlaying={isPlaying}
              onFormatCellChange={handleCellChange}
              onFormatCursorChange={handleCursorChange}
            />
          ) : (
            <div className="flex items-center justify-center h-full text-text-muted text-sm">
              {loaded ? 'Loading pattern data...' : 'Drop a .ct file to start editing'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
