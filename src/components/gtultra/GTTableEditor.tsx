/**
 * GTTableEditor — Wave/Pulse/Filter/Speed table editor for GoatTracker Ultra.
 *
 * GoatTracker tables are 255 entries each with left+right column (ltable/rtable).
 * The user switches between 4 table types via tabs.
 *
 * Keyboard:
 *   Up/Down — navigate rows
 *   Left/Right — switch between left/right columns
 *   0-9, A-F — hex entry
 *   Tab — cycle table tabs
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { resolveColor } from '@components/ui/controlColor';
import { useHiDpiCanvas, prepareHiDpiCanvas } from '@/hooks/useHiDpiCanvas';
import { useGTUltraStore } from '../../stores/useGTUltraStore';
import { GTUltraTableStudioModal } from './GTUltraTableStudioModal';

type TableType = 'wave' | 'pulse' | 'filter' | 'speed';
const TABLE_TYPES: TableType[] = ['wave', 'pulse', 'filter', 'speed'];
const TABLE_TYPE_INDEX: Record<TableType, number> = { wave: 0, pulse: 1, filter: 2, speed: 3 };

const TABLE_COLORS: Record<TableType, string> = {
  wave: '#60e060',
  pulse: '#ff8866',
  filter: '#ffcc00',
  speed: '#6699ff',
};

// Wave table left-column special value annotations
const WAVE_LEFT_ANNOTATIONS: Record<number, string> = {
  0x00: 'no change', 0x01: 'set waveform', 0x10: 'delay, gate off', 0x11: 'delay, gate on',
  0xE0: 'inaudible', 0xE1: 'noise plus', 0xFE: 'restart', 0xFF: 'end',
};

// Column meaning depends on the table (GoatTracker table format)
const TABLE_COLUMNS: Record<TableType, [string, string]> = {
  wave: ['Waveform', 'Note'],
  pulse: ['Duration', 'Step Size'],
  filter: ['Duration', 'Step Size'],
  speed: ['Vibrato Speed', 'Depth'],
};

const TABLE_HELP: Record<TableType, string> = {
  wave: 'Wave table: waveform and note steps the instrument plays through',
  pulse: 'Pulse table: pulse width modulation (Duration ticks of Step Size each, or set width)',
  filter: 'Filter table: cutoff modulation, set cutoff, or set filter type and resonance',
  speed: 'Speed table: vibrato and portamento speed and depth values',
};

// Column x positions: each header word ends before the next column at 11px mono ("Vibrato Speed" ~86px).
const COL_X = { index: 4, left: 48, right: 144, info: 208 } as const;

const hex2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
const signed = (v: number) => (v > 127 ? v - 256 : v);

// Plain-language reading of one table row (GoatTracker table format); '' when none applies
function annotateEntry(t: TableType, left: number, right: number): string {
  if (t === 'wave') return WAVE_LEFT_ANNOTATIONS[left] ?? '';
  if (t === 'speed' || (t === 'pulse' && left === 0)) return '';
  if (left === 0xFF) return right === 0 ? 'end of table' : `jump to ${hex2(right)}`;
  if (t === 'pulse') {
    if (left >= 0x80) return `set width ${(((left & 0x0F) << 8) | right).toString(16).toUpperCase().padStart(3, '0')}`;
    return `${left} ticks, ${signed(right)} per tick`;
  }
  if (left === 0) return `set cutoff ${hex2(right)}`;
  if (left >= 0x80) {
    const types = [left & 0x10 && 'low', left & 0x20 && 'band', left & 0x40 && 'high'].filter(Boolean).join('+');
    return `${types || 'no'} pass, resonance ${right >> 4}`;
  }
  return `${left} ticks, ${signed(right)} per tick`;
}

const ROW_H = 14;

export const GTTableEditor: React.FC<{ width: number; height: number }> = ({ width, height }) => {
  const [activeTable, setActiveTable] = useState<TableType>('wave');
  const [activeCol, setActiveCol] = useState<0 | 1>(0); // 0=left, 1=right
  const [hexDigit, setHexDigit] = useState<number | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{ idx: number; x: number; y: number } | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tableData = useGTUltraStore((s) => s.tableData);
  const tableCursor = useGTUltraStore((s) => s.tableCursor);
  const setTableCursor = useGTUltraStore((s) => s.setTableCursor);
  const engine = useGTUltraStore((s) => s.engine);

  const tabHeight = 22;
  const headerHeight = 16;
  const contentHeight = height - tabHeight - headerHeight;
  const visibleRows = Math.floor(contentHeight / ROW_H);
  const size = useHiDpiCanvas(canvasRef, width, contentHeight);

  const table = tableData[activeTable] ?? { left: new Uint8Array(255), right: new Uint8Array(255) };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareHiDpiCanvas(canvas, size);
    if (!ctx) return;

    ctx.fillStyle = resolveColor('var(--color-bg)');
    ctx.fillRect(0, 0, width, contentHeight);

    ctx.font = `11px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'top';

    // Header
    ctx.fillStyle = resolveColor('var(--color-bg-tertiary)');
    ctx.fillRect(0, 0, width, headerHeight);
    ctx.fillStyle = resolveColor('var(--color-text-secondary)');
    ctx.fillText('Index', COL_X.index, 2);
    ctx.fillStyle = activeCol === 0 ? resolveColor('var(--color-text)') : resolveColor('var(--color-text-muted)');
    ctx.fillText(TABLE_COLUMNS[activeTable][0], COL_X.left, 2);
    ctx.fillStyle = activeCol === 1 ? resolveColor('var(--color-text)') : resolveColor('var(--color-text-muted)');
    ctx.fillText(TABLE_COLUMNS[activeTable][1], COL_X.right, 2);
    if (activeTable === 'wave') {
      ctx.fillStyle = resolveColor('var(--color-border-light)');
      ctx.fillText('Info', COL_X.info, 2);
    }

    const scrollTop = Math.max(0, tableCursor - Math.floor(visibleRows / 2));
    const color = TABLE_COLORS[activeTable];

    for (let vi = 0; vi < visibleRows; vi++) {
      const idx = scrollTop + vi;
      if (idx >= 255) break;
      const y = headerHeight + vi * ROW_H;
      const isCursor = idx === tableCursor;

      if (isCursor) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(0, y, width, ROW_H);
        // Highlight active column
        const colX = (activeCol === 0 ? COL_X.left : COL_X.right) - 4;
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        ctx.fillRect(colX, y, 32, ROW_H);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(0.5, y + 0.5, width - 1, ROW_H - 1);
      }

      // Index
      ctx.fillStyle = resolveColor('var(--color-text-muted)');
      ctx.fillText(idx.toString(16).toUpperCase().padStart(2, '0'), COL_X.index + 4, y + 1);

      // Left value
      const left = table.left[idx];
      ctx.fillStyle = left === 0 ? 'var(--color-border-light)' : color;
      ctx.fillText(left.toString(16).toUpperCase().padStart(2, '0'), COL_X.left, y + 1);

      // Right value
      const right = table.right[idx];
      ctx.fillStyle = right === 0 ? 'var(--color-border-light)' : color;
      ctx.fillText(right.toString(16).toUpperCase().padStart(2, '0'), COL_X.right, y + 1);

      // Plain-language annotation per row
      const anno = (activeTable !== 'wave' || left !== 0) ? annotateEntry(activeTable, left, right) : '';
      if (anno) {
        ctx.fillStyle = resolveColor('var(--color-text-muted)');
        ctx.fillText(anno, COL_X.info, y + 1);
      }

      // Visual bar for pulse/filter right value
      if (right > 0 && (activeTable === 'pulse' || activeTable === 'filter')) {
        const barW = (right / 255) * (width - COL_X.info - 10);
        ctx.fillStyle = color + '22';
        ctx.fillRect(COL_X.info, y + 2, barW, ROW_H - 4);
      }
    }
  }, [size, width, contentHeight, activeTable, table, tableCursor, visibleRows, headerHeight, activeCol]);

  // Convert pointer position to table index
  const pointerToIdx = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const y = e.clientY - rect.top;
    if (y < headerHeight) return -1;
    const scrollTop = Math.max(0, tableCursor - Math.floor(visibleRows / 2));
    return Math.min(254, Math.max(0, scrollTop + Math.floor((y - headerHeight) / ROW_H)));
  }, [tableCursor, visibleRows, headerHeight]);

  // Draw mode: paint value based on X position within the bar area
  const applyDrawValue = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!engine) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const idx = pointerToIdx(e);
    if (idx < 0) return;

    // If clicking in the bar area (right side), use X position to set value
    const barAreaStart = COL_X.info;
    const barAreaEnd = width - 10;
    if (x >= barAreaStart && (activeTable === 'pulse' || activeTable === 'filter' || activeTable === 'speed')) {
      const frac = Math.max(0, Math.min(1, (x - barAreaStart) / (barAreaEnd - barAreaStart)));
      const value = Math.round(frac * 255);
      const typeIdx = TABLE_TYPE_INDEX[activeTable];
      engine.setTableEntry(typeIdx, 1, idx, value); // write to right column
      useGTUltraStore.getState().refreshAllTables();
    }
  }, [engine, activeTable, width, pointerToIdx]);

  const handleCanvasClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (y < headerHeight) return;
    const scrollTop = Math.max(0, tableCursor - Math.floor(visibleRows / 2));
    const idx = scrollTop + Math.floor((y - headerHeight) / ROW_H);
    if (idx < 255) setTableCursor(idx);
    // Detect column click
    setActiveCol(x >= COL_X.right - 8 && x < COL_X.info ? 1 : 0);
    setHexDigit(null);
    canvasRef.current?.focus();
  }, [tableCursor, visibleRows, headerHeight, setTableCursor]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    setDrawing(true);
    applyDrawValue(e as unknown as React.MouseEvent<HTMLCanvasElement>);
  }, [applyDrawValue]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    // Hover tooltip
    const idx = pointerToIdx(e as unknown as React.MouseEvent<HTMLCanvasElement>);
    if (idx >= 0) {
      const rect = canvasRef.current!.getBoundingClientRect();
      setHoverInfo({ idx, x: e.clientX - rect.left, y: e.clientY - rect.top });
    } else {
      setHoverInfo(null);
    }

    // Draw mode
    if (drawing) {
      applyDrawValue(e as unknown as React.MouseEvent<HTMLCanvasElement>);
    }
  }, [drawing, pointerToIdx, applyDrawValue]);

  const handlePointerUp = useCallback(() => {
    setDrawing(false);
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const { key } = e;
    e.stopPropagation();

    // Navigation
    if (key === 'ArrowUp') { e.preventDefault(); setTableCursor(Math.max(0, tableCursor - 1)); setHexDigit(null); return; }
    if (key === 'ArrowDown') { e.preventDefault(); setTableCursor(Math.min(254, tableCursor + 1)); setHexDigit(null); return; }
    if (key === 'ArrowLeft') { e.preventDefault(); setActiveCol(0); setHexDigit(null); return; }
    if (key === 'ArrowRight') { e.preventDefault(); setActiveCol(1); setHexDigit(null); return; }

    // Tab — cycle table type
    if (key === 'Tab') {
      e.preventDefault();
      const curIdx = TABLE_TYPES.indexOf(activeTable);
      const next = e.shiftKey
        ? TABLE_TYPES[(curIdx - 1 + 4) % 4]
        : TABLE_TYPES[(curIdx + 1) % 4];
      setActiveTable(next);
      setHexDigit(null);
      return;
    }

    // Page up/down
    if (key === 'PageUp') { e.preventDefault(); setTableCursor(Math.max(0, tableCursor - visibleRows)); setHexDigit(null); return; }
    if (key === 'PageDown') { e.preventDefault(); setTableCursor(Math.min(254, tableCursor + visibleRows)); setHexDigit(null); return; }
    if (key === 'Home') { e.preventDefault(); setTableCursor(0); setHexDigit(null); return; }
    if (key === 'End') { e.preventDefault(); setTableCursor(254); setHexDigit(null); return; }

    // Hex entry (0-9, A-F)
    const hexChar = key.toUpperCase();
    if (/^[0-9A-F]$/.test(hexChar)) {
      e.preventDefault();
      const nibble = parseInt(hexChar, 16);
      if (hexDigit === null) {
        setHexDigit(nibble);
      } else {
        const value = (hexDigit << 4) | nibble;
        if (engine) {
          const typeIdx = TABLE_TYPE_INDEX[activeTable];
          engine.setTableEntry(typeIdx, activeCol, tableCursor, value);
          useGTUltraStore.getState().refreshAllTables();
        }
        setHexDigit(null);
        setTableCursor(Math.min(254, tableCursor + 1));
      }
      return;
    }

    // Delete — clear current cell
    if (key === 'Delete') {
      e.preventDefault();
      if (engine) {
        const typeIdx = TABLE_TYPE_INDEX[activeTable];
        engine.setTableEntry(typeIdx, activeCol, tableCursor, 0);
        useGTUltraStore.getState().refreshAllTables();
      }
      return;
    }

    // Escape — clear hex entry
    if (key === 'Escape') {
      setHexDigit(null);
      return;
    }
  }, [tableCursor, activeTable, activeCol, hexDigit, engine, visibleRows, setTableCursor]);

  return (
    <div style={{ width, height, display: 'flex', flexDirection: 'column' }}>
      {/* Tab bar */}
      <div style={{ display: 'flex', height: tabHeight, background: 'var(--color-bg-tertiary)' }}>
        {TABLE_TYPES.map((t) => (
          <button
            key={t}
            title={TABLE_HELP[t]}
            onClick={() => { setActiveTable(t); setHexDigit(null); }}
            style={{
              flex: 1,
              background: activeTable === t ? resolveColor('var(--color-bg)') : 'transparent',
              color: activeTable === t ? TABLE_COLORS[t] : resolveColor('var(--color-text-muted)'),
              border: 'none',
              borderBottom: activeTable === t ? `2px solid ${TABLE_COLORS[t]}` : '2px solid transparent',
              cursor: 'pointer',
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: 10,
              fontWeight: 'bold',
              textTransform: 'uppercase',
            }}
          >
            {t}
          </button>
        ))}
        <button
          onClick={() => setStudioOpen(true)}
          title="Open Waveform Studio (draw, harmonic, math, presets)"
          style={{
            padding: '0 10px',
            background: 'transparent',
            color: '#22d3ee',
            border: 'none',
            borderLeft: '1px solid var(--color-border)',
            cursor: 'pointer',
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 10,
            fontWeight: 'bold',
            textTransform: 'uppercase',
          }}
        >
          Studio
        </button>
      </div>

      {/* Table content */}
      <div style={{ position: 'relative', width, height: contentHeight }}>
        <canvas
          ref={canvasRef}
          style={{ width, height: contentHeight, outline: 'none', cursor: drawing ? 'crosshair' : 'default' }}
          tabIndex={0}
          onClick={handleCanvasClick}
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => { setDrawing(false); setHoverInfo(null); }}
        />
        {/* Hover tooltip */}
        {hoverInfo && hoverInfo.idx >= 0 && (
          <div style={{
            position: 'absolute',
            left: Math.min(hoverInfo.x + 12, width - 90),
            top: Math.max(0, hoverInfo.y - 24),
            background: resolveColor('var(--color-bg-secondary)'),
            border: '1px solid var(--color-border)',
            borderRadius: 3,
            padding: '2px 6px',
            fontSize: 9,
            fontFamily: '"JetBrains Mono", monospace',
            color: TABLE_COLORS[activeTable],
            pointerEvents: 'none',
            zIndex: 10,
            whiteSpace: 'nowrap',
          }}>
            [{hoverInfo.idx.toString(16).toUpperCase().padStart(2, '0')}] L:{table.left[hoverInfo.idx].toString(16).toUpperCase().padStart(2, '0')} R:{table.right[hoverInfo.idx].toString(16).toUpperCase().padStart(2, '0')}
            {annotateEntry(activeTable, table.left[hoverInfo.idx], table.right[hoverInfo.idx]) ? ` (${annotateEntry(activeTable, table.left[hoverInfo.idx], table.right[hoverInfo.idx])})` : ''}
          </div>
        )}
      </div>

      {/* Waveform Studio modal */}
      <GTUltraTableStudioModal
        isOpen={studioOpen}
        onClose={() => setStudioOpen(false)}
        tableType={activeTable}
        column={activeCol}
      />
    </div>
  );
};
