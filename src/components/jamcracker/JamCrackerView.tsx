/**
 * JamCrackerView — Pattern viewer for JamCracker Pro (.jam) files.
 *
 * Layout (via GenericFormatView):
 * ┌──────────────────────────────────────────────────┐
 * │ Toolbar (format, speed, song position)           │
 * ├──────────────────────────────────────────────────┤
 * │ Song Order List (positionEditor slot)            │
 * ├──────────────────────────────────────────────────┤
 * │ Pattern Editor (4 channels, fills remaining)     │
 * └──────────────────────────────────────────────────┘
 */

import React, { useCallback } from 'react';
import { useTransportStore } from '@stores/useTransportStore';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { JAMCRACKER_COLUMNS } from './jamcrackerAdapter';
import { JamCrackerEngine } from '@engine/jamcracker/JamCrackerEngine';
import { useJamCrackerData } from '@/hooks/useJamCrackerData';

const TOOLBAR_H = 36;

export const JamCrackerView: React.FC = () => {
  const speed = useTransportStore(s => s.speed);
  const {
    songInfo, channels, activePos,
    currentRow, isPlaying, patIdx, numRows, refreshPatternData,
  } = useJamCrackerData();


  const handleCellChange = useCallback((channelIdx: number, rowIdx: number, columnKey: string, value: number) => {
    if (!JamCrackerEngine.hasInstance() || patIdx < 0) return;
    const fieldMap: Record<string, number> = {
      period: 0, instrument: 1, speed: 2, arpeggio: 3, vibrato: 4, volume: 5, porta: 6,
    };
    const fieldIdx = fieldMap[columnKey] ?? 0;
    JamCrackerEngine.getInstance().setPatternCell(patIdx, rowIdx, channelIdx, fieldIdx, value);
    refreshPatternData();
  }, [patIdx, refreshPatternData]);

  const toolbarInfo = [
    `Speed: ${speed ?? 6}`,
    `Patterns: ${songInfo?.numPats ?? '?'}`,
    `Instruments: ${songInfo?.numInst ?? '?'}`,
    `Pos: ${activePos}/${songInfo?.songLen ?? '?'}`,
    patIdx >= 0 ? `Pat: ${patIdx}` : '',
    numRows > 0 ? `Rows: ${numRows}` : '',
  ].filter(Boolean).join('  |  ');

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      width: '100%', height: '100%',
      backgroundColor: 'var(--color-bg)',
      fontFamily: '"JetBrains Mono", "Fira Code", monospace',
      fontSize: '12px',
      color: 'var(--color-text-secondary)',
    }}>
      {/* Toolbar */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: '12px',
        height: `${TOOLBAR_H}px`, padding: '0 12px',
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-bg-tertiary)',
      }}>
        <div style={{ fontWeight: 'bold', minWidth: '40px' }}>JAM</div>
        <div style={{ flex: 1, fontSize: '11px', color: 'var(--color-text-muted)' }}>{toolbarInfo}</div>
      </div>

      {/* Pattern Editor — only mount once pattern data is loaded so the worker
           initialises with valid channel/cell data (not an empty snapshot) */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {channels.length > 0 ? (
          <PatternEditorCanvas
            formatColumns={JAMCRACKER_COLUMNS}
            formatChannels={channels}
            formatCurrentRow={currentRow}
            formatIsPlaying={isPlaying}
            onFormatCellChange={handleCellChange}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-text-secondary text-sm font-mono">
            Loading pattern data…
          </div>
        )}
      </div>
    </div>
  );
};
