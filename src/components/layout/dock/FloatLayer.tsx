/**
 * In-page floating windows for docked panels (plan thoughts/shared/plans/2026-12-15-panel-docking.md, section 3
 * "Float window", phase 3).
 *
 * One FloatingPanelFrame per `float` placement of the host's view, in z order. The panel itself is re-parented
 * into the frame's `float:<id>` DockSlot by DockHost, so floating never remounts it. The frame moves with the
 * panel's grip (the same dnd-kit drag that docks it; applyDockDrop stores the new spot on drop over open space),
 * resizes from its bottom-right corner (pointer capture, the PeerVideoWindow drag pattern), comes to the front on
 * click, and is fitted into the window again when the browser window gets smaller.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDndMonitor } from '@dnd-kit/core';
import { useDockLayoutStore, clampFloatRect, type FloatRect } from '@stores/useDockLayoutStore';
import { DOCK_PANELS, isDockPanelId, type DockPanelId } from '@/lib/layout/dockPanels';
import type { MainView } from '@stores/uiViews';
import { DockSlot } from './DockHost';
import { draggedPanel } from './dockDrag';

export const FloatLayer: React.FC<{ view: MainView }> = ({ view }) => {
  // "id:z" pairs as one string: a stable primitive for the selector, re-rendering only when the set or order changes.
  const key = useDockLayoutStore((s) => {
    const panels = s.layouts[view]?.panels ?? {};
    return Object.entries(panels)
      .flatMap(([id, p]) => (p?.kind === 'float' ? [[id, p.z] as const] : []))
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => id)
      .join(',');
  });
  const [moving, setMoving] = useState<{ id: DockPanelId; x: number; y: number } | null>(null);

  useDndMonitor({
    onDragMove: (e) => {
      const id = draggedPanel(e.active.data.current);
      setMoving(id ? { id, x: e.delta.x, y: e.delta.y } : null);
    },
    onDragEnd: () => setMoving(null),
    onDragCancel: () => setMoving(null),
  });

  useEffect(() => {
    if (!key) return;
    const onResize = () => useDockLayoutStore.getState().reclampFloats(view);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [key, view]);

  if (!key) return null;
  return (
    <>
      {key.split(',').filter(isDockPanelId).map((id) => (
        <FloatingPanelFrame key={id} view={view} id={id} offset={moving?.id === id ? moving : null} />
      ))}
    </>
  );
};

const FloatingPanelFrame: React.FC<{ view: MainView; id: DockPanelId; offset: { x: number; y: number } | null }> = ({ view, id, offset }) => {
  const placement = useDockLayoutStore((s) => s.layouts[view]?.panels[id]);
  const [live, setLive] = useState<FloatRect | null>(null);
  const resizeRef = useRef<{ x: number; y: number; start: FloatRect } | null>(null);

  const raise = useCallback(() => useDockLayoutStore.getState().raise(view, id), [view, id]);

  if (placement?.kind !== 'float') return null;
  const r = live ?? placement;

  const onResizeDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { x: e.clientX, y: e.clientY, start: { x: placement.x, y: placement.y, w: placement.w, h: placement.h } };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onResizeMove = (e: React.PointerEvent) => {
    const d = resizeRef.current;
    if (!d) return;
    setLive(clampFloatRect(id, { ...d.start, w: d.start.w + e.clientX - d.x, h: d.start.h + e.clientY - d.y }));
  };
  const onResizeUp = () => {
    resizeRef.current = null;
    if (live) useDockLayoutStore.getState().movePanel(view, id, { kind: 'float', ...live, z: placement.z });
    setLive(null);
  };

  return (
    <div
      role="dialog"
      aria-label={DOCK_PANELS[id].title}
      data-dock-float={id}
      onPointerDownCapture={raise}
      className="fixed z-40 flex flex-col overflow-hidden bg-dark-bg border border-dark-border rounded shadow-lg"
      style={{
        left: r.x,
        top: r.y,
        width: r.w,
        height: r.h,
        transform: offset ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
      }}
    >
      <DockSlot slot={`float:${id}`} className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden" />
      <div
        role="separator"
        aria-label={`Resize ${DOCK_PANELS[id].title}`}
        title={`Resize ${DOCK_PANELS[id].title}`}
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
        className="absolute right-0 bottom-0 w-3 h-3 cursor-nwse-resize touch-none border-r-2 border-b-2 border-dark-borderLight hover:border-accent-primary"
      />
    </div>
  );
};
