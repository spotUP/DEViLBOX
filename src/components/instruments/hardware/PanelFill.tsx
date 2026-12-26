/**
 * PanelFill.tsx - a hardware panel laid out in HTML at a fixed size, grown to the full width of its editor.
 * The whole panel scales up until its height fills the room; its sections then spread over the width that is left.
 * Scaling alone would make a near-square panel two screens tall. In a smaller host the whole panel shrinks to fit, down to half its size.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { usePanelRoomWidth } from './usePanelRoom';

interface PanelFillProps {
  /** the size the panel is drawn at, in CSS pixels */
  width: number;
  height: number;
  children: React.ReactNode;
}

export const PanelFill: React.FC<PanelFillProps> = ({ width, height, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState(0);
  const fitsHeight = usePanelRoomWidth(ref, width / height);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setHost(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const zoom = host > 0 ? Math.min(host, Math.max(width / 2, fitsHeight ?? host)) / width : 1;
  return (
    // inline-size containment: the host's width never depends on the scaled panel inside it
    <div ref={ref} data-panel-fill className="[column-span:all] w-full [contain:inline-size]">
      <div style={{ zoom, width: host > 0 ? Math.floor(host / zoom) : '100%' }}>{children}</div>
    </div>
  );
};
