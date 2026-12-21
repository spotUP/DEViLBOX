/**
 * VerticalResizeHandle — a thin horizontal bar between two stacked panels; dragging it up or down
 * resizes the panel above (or, with `growsUpward`, the panel below). Double-click resets to the default.
 * Arrow keys nudge it when focused. The owner of the height clamps it; this component only reports the
 * requested height. Drags and nudges start from the panel's rendered height (a short column may hold it
 * below the stored one), so the first move never jumps. With `axis="x"` it is a thin vertical bar between two
 * side-by-side panels and resizes the panel's width instead (left of the handle, or right with `growsUpward`).
 */

import React, { useRef } from 'react';
import { resizeStartHeight } from '@/lib/tracker/orderMatrixHeight';

const KEY_STEP_PX = 16;

export interface VerticalResizeHandleProps {
  /** Stored height (px) of the resized panel; its width with `axis="x"`. */
  height: number;
  /** 'y' (default): stacked panels, the handle is a horizontal bar. 'x': side-by-side panels, a vertical bar. */
  axis?: 'x' | 'y';
  /** The resized panel, measured when a drag or nudge starts. */
  panelRef: React.RefObject<HTMLElement | null>;
  /** The panel sits below (x axis: right of) the handle, so dragging up (left) makes it bigger. */
  growsUpward?: boolean;
  /** Requested new height; `handle` lets the owner measure the surrounding layout for its clamp. */
  onResize: (height: number, handle: HTMLElement) => void;
  /** Double-click: back to the default height. */
  onReset: () => void;
  /** Accessible name, e.g. "Resize the order matrix". */
  label: string;
}

export const VerticalResizeHandle: React.FC<VerticalResizeHandleProps> = ({ height, axis = 'y', panelRef, growsUpward = false, onResize, onReset, label }) => {
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const isX = axis === 'x';
  const startHeight = () => resizeStartHeight(height, isX ? panelRef.current?.offsetWidth : panelRef.current?.offsetHeight);
  const sign = growsUpward ? -1 : 1;
  const [keyLess, keyMore] = isX ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];

  return (
    <div
      role="separator"
      aria-orientation={isX ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={height}
      tabIndex={0}
      data-ui="resize-handle"
      title={`${label} (drag; double-click resets)`}
      className={`${isX ? 'w-1.5 self-stretch cursor-col-resize' : 'h-1.5 cursor-row-resize'} shrink-0 touch-none bg-dark-border hover:bg-accent-primary/40 active:bg-accent-primary/60 focus:outline-none focus:bg-accent-primary/40`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { startY: isX ? e.clientX : e.clientY, startHeight: startHeight() };
      }}
      onPointerMove={(e) => {
        const drag = dragRef.current;
        if (drag) onResize(drag.startHeight + sign * ((isX ? e.clientX : e.clientY) - drag.startY), e.currentTarget);
      }}
      onPointerUp={() => { dragRef.current = null; }}
      onPointerCancel={() => { dragRef.current = null; }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key !== keyLess && e.key !== keyMore) return;
        e.preventDefault();
        onResize(startHeight() + sign * (e.key === keyMore ? KEY_STEP_PX : -KEY_STEP_PX), e.currentTarget);
      }}
    />
  );
};
