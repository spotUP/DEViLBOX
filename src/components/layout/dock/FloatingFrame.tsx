/**
 * The window shell shared by every in-page floating window: a fixed, shadowed box at a rect, optionally resizable
 * from its bottom-right corner (pointer capture). FloatLayer (docked panels) and PeerVideoWindow (video chat) both
 * render through it, so the two kinds of floating window look and resize the same way.
 */
import React, { useRef } from 'react';
import type { FloatRect } from '@stores/useDockLayoutStore';

export interface FloatingFrameProps {
  /** `h` absent = the content decides the height (PeerVideoWindow). */
  rect: { x: number; y: number; w: number; h?: number };
  zIndex: number;
  label: string;
  /** Extra translate while a dnd-kit drag is in flight. */
  offset?: { x: number; y: number } | null;
  /** Present = a resize corner; called live with the new size and once more on release (`done`). */
  onResize?: (size: { w: number; h: number }, done: boolean) => void;
  className?: string;
  style?: React.CSSProperties;
  onPointerDownCapture?: () => void;
  children: React.ReactNode;
  dataAttrs?: Record<string, string>;
}

export const FloatingFrame: React.FC<FloatingFrameProps> = ({
  rect, zIndex, label, offset, onResize, className = '', style, onPointerDownCapture, children, dataAttrs,
}) => {
  const drag = useRef<{ x: number; y: number; start: FloatRect; last: { w: number; h: number } } | null>(null);
  const h = rect.h ?? 0;
  return (
    <div
      role="dialog"
      aria-label={label}
      {...dataAttrs}
      onPointerDownCapture={onPointerDownCapture}
      className={`fixed flex flex-col overflow-hidden bg-dark-bg border border-dark-border rounded shadow-lg ${className}`}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        zIndex,
        transform: offset ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
        ...style,
      }}
    >
      {children}
      {onResize && (
        <div
          role="separator"
          data-ui="resize-handle"
          data-corner=""
          aria-label={`Resize ${label}`}
          title={`Resize ${label}`}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            drag.current = { x: e.clientX, y: e.clientY, start: { x: rect.x, y: rect.y, w: rect.w, h }, last: { w: rect.w, h } };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            d.last = { w: d.start.w + e.clientX - d.x, h: d.start.h + e.clientY - d.y };
            onResize(d.last, false);
          }}
          onPointerUp={() => {
            const d = drag.current;
            drag.current = null;
            if (d) onResize(d.last, true);
          }}
          onPointerCancel={() => { drag.current = null; }}
          className="absolute right-0 bottom-0 w-3 h-3 cursor-nwse-resize touch-none border-r-2 border-b-2 border-dark-borderLight hover:border-accent-primary"
        />
      )}
    </div>
  );
};
