/**
 * CheeseCutterView — CheeseCutter editor view (DOM mode).
 *
 * Layout matches the original screen (third-party/cheesecutter-src ui.d:350-385):
 * +-----------------------------------------------------------+
 * | Toolbar (CheeseCutter info, transport, HW)                 |  36px
 * +-----------------------------+-----------------------------+
 * | Sequencer (left half):      | Instrument table (right):   |
 * | one view at a time, voices  | CheeseCutterControls, with  |
 * | V1 | V2 | V3 side by side   | the wave/pulse/filter tables|
 * |  - Sequence (F6): canvas    | tabbed in the same editor   |
 * |  - Track list (F5/F7)       |                             |
 * +-----------------------------+-----------------------------+
 *
 * Mapping: thoughts/spot/cc-layout-original-2026-12-13.md
 */

import React, { useCallback, useEffect, useState } from 'react';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { CC_COLUMNS } from './cheeseCutterAdapter';
import { useCheeseCutterFormatData } from './useCheeseCutterFormatData';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { showFormatStoreCursor } from '@/components/tracker/formatKeyboard';
import { useCheeseCutterKeyboardHandler } from './CheeseCutterKeyboardHandler';
import { useCheeseCutterEngine, useCheeseCutterLiveSync } from '@/hooks/useCheeseCutterEngine';
import { SIDHardwareToggle } from '@/components/common/SIDHardwareToggle';
import { CCOrderMatrix } from './CCOrderMatrix';
import { CheeseCutterControls } from '@/components/instruments/controls/CheeseCutterControls';
import { Button } from '@/components/ui/Button';
import type { CCSeqView } from '@/stores/useCheeseCutterStore';

const TOOLBAR_H = 36;
const SEQ_VIEWS: [CCSeqView, string, string][] = [
  ['sequence', 'Sequences', 'Sequence view (F6)'],
  ['tracklist', 'Track List', 'Track list view (F5)'],
];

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
  const seqView = useCheeseCutterStore((s) => s.seqView);
  const setSeqView = useCheeseCutterStore((s) => s.setSeqView);

  useCheeseCutterKeyboardHandler(loaded);
  // The key listener moves the store cursor; the canvas shows it.
  useEffect(() => useCheeseCutterStore.subscribe((s, prev) => { if (s.cursor !== prev.cursor) showFormatStoreCursor(s.cursor); }), []);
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
        <Button variant="default" size="sm"
          onClick={handlePrevPos}
          disabled={orderCursor <= 0}
        >
          Prev
        </Button>
        <span className="text-accent-primary font-bold text-[11px] min-w-[50px] text-center">
          {orderCursor + 1}/{maxOlLen}
        </span>
        <Button variant="default" size="sm"
          onClick={handleNextPos}
          disabled={orderCursor >= maxOlLen - 1}
        >
          Next
        </Button>
      </div>

      {/* Main content: sequencer left, instrument + tables right (ui.d zone1 / zone2) */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex flex-col flex-[3] min-w-0 min-h-0 border-r border-dark-border">
          <div role="tablist" aria-label="Sequencer view"
            className="flex gap-1 px-2 py-1 border-b border-dark-border bg-dark-bgSecondary flex-shrink-0">
            {SEQ_VIEWS.map(([id, label, tip]) => (
              <Button variant="ghost" size="sm" key={id} role="tab" aria-selected={seqView === id} title={tip}
                onClick={() => setSeqView(id)}
                className={seqView === id ? 'text-accent-primary bg-dark-bgActive' : 'text-text-muted'}>
                {label}
              </Button>
            ))}
          </div>
          <div className="flex-1 min-w-0 min-h-0 overflow-hidden">
            {!loaded || channels.length === 0 ? (
              <div className="flex items-center justify-center h-full text-text-muted text-sm">
                {loaded ? 'Loading pattern data...' : 'Drop a .ct file to start editing'}
              </div>
            ) : seqView === 'tracklist' ? (
              <CCOrderMatrix
                trackLists={trackLists}
                currentPosition={currentOrderPos}
                isPlaying={isPlaying}
                onPositionClick={handlePosClick}
              />
            ) : (
              <PatternEditorCanvas
                formatColumns={CC_COLUMNS}
                formatChannels={channels}
                formatGhostChannels={ghostChannels}
                formatCurrentRow={currentRow}
                formatIsPlaying={isPlaying}
                onFormatCellChange={handleCellChange}
                onFormatCursorChange={handleCursorChange}
              />
            )}
          </div>
        </div>
        {loaded && (
          <div className="flex-[2] min-w-0 min-h-0 overflow-auto bg-dark-bgSecondary">
            <CheeseCutterControls />
          </div>
        )}
      </div>
    </div>
  );
};
