/**
 * Moves dockable panels between their home, a dock zone, a floating frame and a
 * popout WITHOUT remounting them.
 *
 * Plan: thoughts/shared/plans/2026-12-15-panel-docking.md, section 4 "Keeping
 * state while moving". React remounts a portal's children when the portal target
 * changes, which would reset canvases, worker renderers and scroll positions. So
 * each panel gets one detached `div` for the life of the view; its children
 * always portal into that same `div`, and a move re-parents the `div`
 * (`appendChild`) into the new slot. React never sees the target change.
 *
 * `DockHost` wraps one main view and renders no DOM of its own. Slots register
 * themselves by key: `home:<id>` (where the panel is mounted in the code),
 * `zone:<zone>` (DockZone, phase 2), `float:<id>` (FloatingPanelFrame, phase 3),
 * `popout:<id>` (PopOutWindow, phase 4). A placement whose slot is not mounted
 * falls back to home, so a layout can never make a panel vanish.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DndContext, KeyboardSensor, MeasuringStrategy, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import type { MainView } from '@stores/uiViews';
import { FloatLayer } from './FloatLayer';
import { setPanelPoppedOut, useDockLayoutStore } from '@stores/useDockLayoutStore';
import { DOCK_PANELS, homeButtons, type DockPanelId } from '@/lib/layout/dockPanels';
import { PopOutWindow } from '@components/ui/PopOutWindow';
import { DockHostContext, PanelControlsContext, dockSlotKey, useDockHost, type DockHostApi, type PanelControls } from './dockHostContext';
import { applyDockDrop, dockCollision, dockKeyboardCoordinates } from './dockDrag';
import { HomeDropTarget, PanelHeader } from './PanelHeader';

// Drop targets mount when a drag starts, so measure droppables continuously while dragging.
const DOCK_MEASURING = { droppable: { strategy: MeasuringStrategy.Always } };

export interface DockHostProps {
  view: MainView;
  children: React.ReactNode;
}

export const DockHost: React.FC<DockHostProps> = ({ view, children }) => {
  const nodes = useRef(new Map<DockPanelId, HTMLDivElement>());
  const slots = useRef(new Map<string, HTMLElement>());
  const [slotsVersion, setSlotsVersion] = useState(0);

  const nodeFor = useCallback((id: DockPanelId) => {
    let node = nodes.current.get(id);
    if (!node) {
      node = document.createElement('div');
      // No box of its own: the panel's root stays the flex item it is today.
      node.className = 'contents';
      node.dataset.dockPanel = id;
      nodes.current.set(id, node);
    }
    return node;
  }, []);

  const registerSlot = useCallback((key: string, el: HTMLElement | null) => {
    if (el) slots.current.set(key, el);
    else slots.current.delete(key);
    setSlotsVersion((v) => v + 1);
  }, []);

  const slotFor = useCallback((key: string) => slots.current.get(key), []);

  // Memoised: the context value must stay the same object unless a slot changed, or every panel re-renders.
  const api = useMemo<DockHostApi>(
    () => ({ view, nodeFor, slotFor, registerSlot, slotsVersion }),
    [view, nodeFor, slotFor, registerSlot, slotsVersion],
  );

  // 4 px before a pointer drag starts, so a click on the grip stays a click.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: dockKeyboardCoordinates }),
  );
  // A float opens at the size the panel has now (its node is `contents`, so measure the children's box).
  const onDragEnd = useCallback((e: DragEndEvent) => applyDockDrop(view, e, (id) => {
    const kids = Array.from(nodes.current.get(id)?.children ?? []).map((k) => k.getBoundingClientRect());
    if (!kids.length) return null;
    const w = Math.max(...kids.map((r) => r.right)) - Math.min(...kids.map((r) => r.left));
    const h = Math.max(...kids.map((r) => r.bottom)) - Math.min(...kids.map((r) => r.top));
    return w > 0 && h > 0 ? { w, h } : null;
  }), [view]);

  return (
    <DockHostContext.Provider value={api}>
      <DndContext sensors={sensors} collisionDetection={dockCollision} measuring={DOCK_MEASURING} onDragEnd={onDragEnd}>
        {children}
        <FloatLayer view={view} />
      </DndContext>
    </DockHostContext.Provider>
  );
};

export interface DockSlotProps {
  /** `zone:<zone>`, `float:<id>` or `popout:<id>`. */
  slot: string;
  className?: string;
}

/** An element panels can be moved into. It has no React children: the host fills it. */
export const DockSlot: React.FC<DockSlotProps> = ({ slot, className }) => {
  const registerSlot = useDockHost()?.registerSlot;
  const ref = useCallback((el: HTMLDivElement | null) => registerSlot?.(slot, el), [registerSlot, slot]);
  return <div ref={ref} className={className} data-dock-slot={slot} />;
};

/** Insert `node` into `slot` ordered by `data-dock-index` (stable for equal indexes). */
function placeNode(node: HTMLDivElement, slot: HTMLElement, index: number): void {
  node.dataset.dockIndex = String(index);
  if (node.parentElement === slot) return;
  const after = Array.from(slot.children).find(
    (c) => c instanceof HTMLElement && c !== node && Number(c.dataset.dockIndex ?? 0) > index,
  );
  slot.insertBefore(node, after ?? null);
}

export interface DockedPanelProps {
  id: DockPanelId;
  host: DockHostApi;
  /** Shows a Close button while the panel is away from home; the panel's own close handler. */
  onClose?: () => void;
  /**
   * A `DockSlot` key that is the panel's home instead of the place the code mounts it (a popover or modal
   * body). Lets the panel mount once outside that container, so moving it in and out never remounts it.
   */
  homeSlot?: string;
  children: React.ReactNode;
}

/** A panel inside a DockHost: an empty home marker where the code mounts it, the content in the panel's node. */
export const DockedPanel: React.FC<DockedPanelProps> = ({ id, host, onClose, homeSlot, children }) => {
  const placement = useDockLayoutStore((s) => s.layouts[host.view]?.panels[id]);
  const homeRef = useRef<HTMLDivElement>(null);
  const node = host.nodeFor(id);
  const { slotFor, slotsVersion } = host;

  const place = useCallback(() => {
    const target = (placement && slotFor(dockSlotKey(id, placement))) || (homeSlot && slotFor(homeSlot)) || homeRef.current;
    if (target) placeNode(node, target, placement?.kind === 'dock' ? placement.index : 0);
  }, [id, node, placement, slotFor, homeSlot]);

  // First placement happens in the home marker's ref, which React attaches before the portal's children run
  // their layout effects: a panel that measures itself on mount is already in the document.
  const homeRefCallback = useCallback((el: HTMLDivElement | null) => {
    homeRef.current = el;
    if (el) place();
  }, [place]);

  useLayoutEffect(place, [place, slotsVersion]);

  // The panel unmounted (view switched, panel hidden): take its node out of whichever slot holds it.
  useEffect(() => () => node.remove(), [node]);

  const moved = placement !== undefined;
  const goHome = useCallback(() => useDockLayoutStore.getState().movePanel(host.view, id, null), [host.view, id]);
  const hide = useCallback(() => useDockLayoutStore.getState().setPanelHidden(host.view, id, true), [host.view, id]);

  // Pop out remembers where the panel was (placement.from); closing the popup puts it back (home when that is gone).
  const popOut = useCallback(() => {
    // Largest child: the first child is the window buttons, not the panel.
    const rects = Array.from(node.children).map((k) => k.getBoundingClientRect());
    const w = Math.max(0, ...rects.map((r) => r.width));
    const h = Math.max(0, ...rects.map((r) => r.height));
    setPanelPoppedOut(id, true, { w: w || 640, h: h || 480 });
  }, [id, node]);
  const popBack = useCallback(() => setPanelPoppedOut(id, false), [id]);

  // A panel whose own title bar draws the window buttons (PanelBarButtons) claims them: no second group at home.
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims((n) => n + 1);
    return () => setClaims((n) => n - 1);
  }, []);
  const onPopOut = placement?.kind !== 'popout' ? popOut : undefined;
  const onHide = onClose ? undefined : hide;
  // Memoised: a context value, a new object would re-render every consumer in the panel.
  const controls = useMemo<PanelControls>(() => ({ id, moved, onPopOut, onHide, claim }), [id, moved, onPopOut, onHide, claim]);

  // A strip at home is a row (buttons at its left edge, then the panel); everywhere else the node has no box.
  const leftGroup = !moved && homeButtons(id) === 'left';
  useLayoutEffect(() => {
    // The instrument panel scrolls inside, so it alone gives way when the window is too short for the column.
    const shrink = id === 'instrument-knobs' ? 'min-h-0 shrink-[999]' : 'shrink-0';
    node.className = leftGroup ? `flex ${shrink} min-w-0 [&>:last-child]:flex-1 [&>:last-child]:min-w-0` : 'contents';
  }, [node, leftGroup, id]);

  return (
    <>
      {placement?.kind === 'popout' && (
        <PopOutWindow isOpen onClose={popBack} title={DOCK_PANELS[id].title} width={placement.w} height={placement.h}>
          <DockSlot slot={`popout:${id}`} className="flex flex-col h-full min-h-0 bg-dark-bg" />
        </PopOutWindow>
      )}
      <div ref={homeRefCallback} className="contents" data-dock-home={id} />
      <HomeDropTarget id={id} moved={moved} />
      {/* Header first, children second: the children keep their position, so switching header kind never remounts them. */}
      {createPortal(
        <PanelControlsContext.Provider value={controls}>
          <PanelHeader id={id} moved={moved} claimed={claims > 0} onHome={goHome} onPopOut={onPopOut} onClose={moved ? onClose : undefined} onHide={onHide} />
          {children}
        </PanelControlsContext.Provider>,
        node,
      )}
    </>
  );
};
