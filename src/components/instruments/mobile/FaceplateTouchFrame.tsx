/**
 * A drawn faceplate on a phone or tablet: the whole panel scaled to the width, zoom buttons, and panning by
 * dragging inside the frame (the page itself never scrolls sideways). No redesign of the panel. Off a touch
 * screen it renders the children and nothing else.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { faceplateZoom, instrumentTouchLayout } from './instrumentTouchLayout';

const Frame: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState(0);
  const [frame, setFrame] = useState(0);
  const [userZoom, setUserZoom] = useState(1);

  useLayoutEffect(() => {
    const frameEl = frameRef.current;
    const panelEl = panelRef.current;
    if (!frameEl || !panelEl) return;
    const measure = () => {
      // `zoom` scales the panel's box; the drawn width is read with it taken off.
      const prev = panelEl.style.zoom;
      panelEl.style.zoom = '1';
      setNatural(panelEl.scrollWidth);
      panelEl.style.zoom = prev;
      setFrame(frameEl.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frameEl);
    observer.observe(panelEl);
    return () => observer.disconnect();
  }, []);

  const zoom = faceplateZoom(natural, frame, userZoom);
  return (
    <div data-faceplate-touch className="min-w-0 min-h-0 max-h-full flex flex-col">
      <div className="shrink-0 flex items-center gap-2 px-2 py-1">
        <Button variant="default" size="sm" className="min-h-[44px] font-normal" onClick={() => setUserZoom((z) => Math.max(1, z / 1.5))} disabled={userZoom <= 1}>Zoom out</Button>
        <Button variant="default" size="sm" className="min-h-[44px] font-normal" onClick={() => setUserZoom((z) => Math.min(8, z * 1.5))}>Zoom in</Button>
        <Button variant="default" size="sm" className="min-h-[44px] font-normal" onClick={() => setUserZoom(1)} disabled={userZoom === 1}>Fit width</Button>
      </div>
      <div ref={frameRef} data-faceplate-frame className="flex-1 min-h-0 max-w-full overflow-auto overscroll-contain">
        <div ref={panelRef} className="w-max min-w-full" style={{ zoom }}>{children}</div>
      </div>
    </div>
  );
};

export const FaceplateTouchFrame: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  instrumentTouchLayout(useResponsiveSafe()).touch ? <Frame>{children}</Frame> : <>{children}</>;
