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
import React, { useCallback, useEffect, useState } from 'react';
import { useDndMonitor } from '@dnd-kit/core';
import { useDockLayoutStore, clampFloatRect, floatRectsExcept, snapFloatRect, type FloatRect } from '@stores/useDockLayoutStore';
import { DOCK_PANELS, isDockPanelId, type DockPanelId } from '@/lib/layout/dockPanels';
import type { MainView } from '@stores/uiViews';
import { DockSlot } from './DockHost';
import { draggedPanel } from './dockDrag';
import { FloatingFrame } from './FloatingFrame';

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

  const raise = useCallback(() => useDockLayoutStore.getState().raise(view, id), [view, id]);

  if (placement?.kind !== 'float') return null;
  const r = live ?? placement;

  const onResize = (size: { w: number; h: number }, done: boolean) => {
    const next = clampFloatRect(id, { x: placement.x, y: placement.y, w: size.w, h: size.h });
    if (!done) { setLive(next); return; }
    const others = floatRectsExcept(view, id);
    useDockLayoutStore.getState().movePanel(view, id, { kind: 'float', ...snapFloatRect(next, others, 'size'), z: placement.z });
    setLive(null);
  };

  return (
    <FloatingFrame
      rect={r}
      zIndex={40}
      label={DOCK_PANELS[id].title}
      offset={offset}
      onResize={onResize}
      onPointerDownCapture={raise}
      dataAttrs={{ 'data-dock-float': id }}
    >
      <DockSlot slot={`float:${id}`} className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden" />
    </FloatingFrame>
  );
};
