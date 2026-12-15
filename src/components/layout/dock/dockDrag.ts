/**
 * Drag wiring for docking (plan thoughts/shared/plans/2026-12-15-panel-docking.md, section 3, phase 2).
 * Pure helpers, split from DockHost.tsx so that file exports components only (fast refresh).
 *
 * Droppable ids: `zone:<zone>` (a DockZone edge target) and `home:<panelId>` (where the code mounts the panel).
 * Draggable data: `{ panelId }` on each panel's grip.
 */
import {
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import type { MainView } from '@stores/uiViews';
import { useDockLayoutStore, floatRectsExcept, snapFloatRect } from '@stores/useDockLayoutStore';
import { DOCK_PANELS, DOCK_ZONES, isDockPanelId, isZoneAllowed, type DockPanelId, type DockZone } from '@/lib/layout/dockPanels';
import type { FloatRect, PanelPlacement } from '@stores/useDockLayoutStore';

export interface DockDragData { panelId: DockPanelId }

export const gripId = (id: DockPanelId) => `grip:${id}`;
export const homeTargetId = (id: DockPanelId) => `home:${id}`;
export const zoneTargetId = (zone: DockZone) => `zone:${zone}`;

/** The panel a drag carries, or null when the drag is not a dock drag (another DndContext's item never gets here). */
export function draggedPanel(data: unknown): DockPanelId | null {
  const id = (data as Partial<DockDragData> | undefined)?.panelId;
  return typeof id === 'string' && isDockPanelId(id) ? id : null;
}

/** Pointer: the target under the pointer, none over open space. Keyboard (no pointer): the nearest target centre. */
export const dockCollision: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCenter(args);
  return pointerWithin(args);
};

/** Arrow keys cycle through the drop targets that are showing; the dragged box jumps onto the next one's centre. */
export const dockKeyboardCoordinates: KeyboardCoordinateGetter = (event, { context }) => {
  const step = event.code === 'ArrowRight' || event.code === 'ArrowDown' ? 1
    : event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 0;
  const { droppableContainers, droppableRects, collisionRect, over } = context;
  if (!step || !collisionRect) return undefined;
  event.preventDefault();
  const targets = droppableContainers.getEnabled().filter((c) => droppableRects.has(c.id));
  if (targets.length === 0) return undefined;
  const at = targets.findIndex((c) => c.id === over?.id);
  const next = targets[at < 0 ? (step > 0 ? 0 : targets.length - 1) : (at + step + targets.length) % targets.length];
  const r = droppableRects.get(next.id);
  if (!r) return undefined;
  return { x: r.left + r.width / 2 - collisionRect.width / 2, y: r.top + r.height / 2 - collisionRect.height / 2 };
};

/** Size a panel gets when it first floats and its box could not be measured. */
export function defaultFloatSize(id: DockPanelId): { w: number; h: number } {
  return { w: Math.max(DOCK_PANELS[id].minWidth, 320), h: Math.max(DOCK_PANELS[id].minHeight, 200) };
}

/**
 * Where a panel dropped over open space floats. A floating panel moves by the drag distance and keeps its size;
 * any other panel opens at the drop point (the grip's final top-left) with its measured size.
 */
export function floatRectForDrop(
  current: PanelPlacement | undefined,
  e: Pick<DragEndEvent, 'delta' | 'active'>,
  size: { w: number; h: number },
): FloatRect {
  if (current?.kind === 'float') return { x: current.x + e.delta.x, y: current.y + e.delta.y, w: current.w, h: current.h };
  const r = e.active.rect.current.translated ?? e.active.rect.current.initial;
  return { x: r?.left ?? 0, y: r?.top ?? 0, w: size.w, h: size.h };
}

/**
 * Apply a finished drag to the view's layout: a drop target docks or sends home, open space floats the panel.
 * `measure` gives the panel's current box (px) for its first float size; null falls back to defaultFloatSize.
 */
export function applyDockDrop(view: MainView, e: DragEndEvent, measure?: (id: DockPanelId) => { w: number; h: number } | null): void {
  const id = draggedPanel(e.active.data.current);
  if (!id) return;
  const store = useDockLayoutStore.getState();
  const panels = store.layouts[view]?.panels ?? {};
  const current = panels[id];
  const over = e.over ? String(e.over.id) : null;
  if (!over) {
    // A click-sized wiggle on a panel at home is not a request to float it.
    if (!current && Math.hypot(e.delta.x, e.delta.y) < 8) return;
    const rect = snapFloatRect(floatRectForDrop(current, e, measure?.(id) ?? defaultFloatSize(id)), floatRectsExcept(view, id), 'move');
    let z = 0;
    for (const p of Object.values(panels)) if (p?.kind === 'float') z = Math.max(z, p.z);
    store.movePanel(view, id, { kind: 'float', ...rect, z: current?.kind === 'float' ? current.z : z + 1 });
    return;
  }
  if (over === homeTargetId(id)) {
    store.movePanel(view, id, null);
    return;
  }
  const zone = over.startsWith('zone:') ? over.slice(5) as DockZone : null;
  if (!zone || !(DOCK_ZONES as readonly string[]).includes(zone) || !isZoneAllowed(id, zone)) return;
  if (current?.kind === 'dock' && current.zone === zone) return;
  // Append: after every panel already in the zone.
  let index = 0;
  for (const p of Object.values(panels)) if (p?.kind === 'dock' && p.zone === zone) index = Math.max(index, p.index + 1);
  store.movePanel(view, id, { kind: 'dock', zone, index });
}
