/**
 * VerticalResizeHandle — a thin horizontal bar between two stacked panels; dragging it up or down
 * resizes the panel above. Double-click resets to the default. Arrow keys nudge it when focused.
 * The owner of the height clamps it; this component only reports the requested height.
 */

import React, { useRef } from 'react';

const KEY_STEP_PX = 16;

export interface VerticalResizeHandleProps {
  /** Current height (px) of the panel above the handle. */
  height: number;
  /** Requested new height; `handle` lets the owner measure the surrounding layout for its clamp. */
  onResize: (height: number, handle: HTMLElement) => void;
  /** Double-click: back to the default height. */
  onReset: () => void;
  /** Accessible name, e.g. "Resize the order matrix". */
  label: string;
}

export const VerticalResizeHandle: React.FC<VerticalResizeHandleProps> = ({ height, onResize, onReset, label }) => {
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={height}
      tabIndex={0}
      title={`${label} (drag; double-click resets)`}
      className="h-1.5 shrink-0 cursor-row-resize touch-none bg-dark-border hover:bg-accent-primary/40 active:bg-accent-primary/60 focus:outline-none focus:bg-accent-primary/40"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { startY: e.clientY, startHeight: height };
      }}
      onPointerMove={(e) => {
        const drag = dragRef.current;
        if (drag) onResize(drag.startHeight + (e.clientY - drag.startY), e.currentTarget);
      }}
      onPointerUp={() => { dragRef.current = null; }}
      onPointerCancel={() => { dragRef.current = null; }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        onResize(height + (e.key === 'ArrowDown' ? KEY_STEP_PX : -KEY_STEP_PX), e.currentTarget);
      }}
    />
  );
};
