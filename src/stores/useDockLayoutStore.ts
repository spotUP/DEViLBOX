/**
 * Where each dockable panel lives, one layout per main view.
 *
 * Plan: thoughts/shared/plans/2026-12-15-panel-docking.md, section 2. An absent
 * panel id means "home" (where the code mounts it today), so the default layout
 * needs no data and an empty store is today's app. Every placement is validated
 * against the panel table (src/lib/layout/dockPanels.ts): unknown ids, panels of
 * another view and zones a panel may not use fall back to home.
 */
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { persist } from 'zustand/middleware';
import { MAIN_VIEWS, type MainView } from './uiViews';
import {
  DOCK_PANELS,
  DOCK_ZONES,
  dockPanelsOfView,
  isDockPanelId,
  isZoneAllowed,
  type DockPanelId,
  type DockZone,
} from '@/lib/layout/dockPanels';

export type { DockPanelId, DockZone } from '@/lib/layout/dockPanels';

export interface FloatRect { x: number; y: number; w: number; h: number }

/** A placement inside the main window. */
export type InPagePlacement =
  | { kind: 'dock'; zone: DockZone; index: number }
  | ({ kind: 'float'; z: number } & FloatRect);

/** `from` = where the panel was before it popped out; closing the popup (or a reload) puts it back there. */
export type PanelPlacement =
  | InPagePlacement
  | { kind: 'popout'; w: number; h: number; from?: InPagePlacement };

export interface ViewLayout {
  panels: Partial<Record<DockPanelId, PanelPlacement>>;
  /** Width (left/right) or height (top/bottom) of a zone, px. Absent = the zone's default. */
  zoneSizes: Partial<Record<DockZone, number>>;
  /** A panel's share inside a multi-panel zone, px. */
  stackSizes: Partial<Record<DockPanelId, number>>;
  /** Panels the user hid. Independent of `panels`: showing one again puts it back where it was. */
  hidden: Partial<Record<DockPanelId, true>>;
}

export interface Viewport { width: number; height: number }

interface DockLayoutState {
  layouts: Partial<Record<MainView, ViewLayout>>;
  /** `null` sends the panel home. A placement the table does not allow also sends it home. */
  movePanel: (view: MainView, id: DockPanelId, to: PanelPlacement | null) => void;
  /** `null` = the zone's default size. */
  setZoneSize: (view: MainView, zone: DockZone, px: number | null) => void;
  /** Everything home and shown again (Reset Layout). */
  resetView: (view: MainView) => void;
  /** Hide or show a panel of the view. */
  setPanelHidden: (view: MainView, id: DockPanelId, hidden: boolean) => void;
  /** Replace the view's whole layout (layout presets). Validated like persisted data; `null` = reset. */
  setViewLayout: (view: MainView, layout: ViewLayout | null) => void;
  /** Bring a floating panel to the front. */
  raise: (view: MainView, id: DockPanelId) => void;
  /** Height of a panel stacked in a zone with others, px. `null` = share the zone evenly. */
  setStackSize: (view: MainView, id: DockPanelId, px: number | null) => void;
  /** Fit every floating panel of the view into the viewport again (the window got smaller). */
  reclampFloats: (view: MainView, vp?: Viewport) => void;
}

const ZONE_MAX_SIZE = 4000;

function currentViewport(): Viewport {
  if (typeof window === 'undefined') return { width: 1920, height: 1080 };
  return { width: window.innerWidth, height: window.innerHeight };
}

/** Fit a float rect inside the viewport, never below the panel's minimum size. */
export function clampFloatRect(id: DockPanelId, r: FloatRect, vp: Viewport = currentViewport()): FloatRect {
  const { minWidth, minHeight } = DOCK_PANELS[id];
  const w = Math.round(Math.max(minWidth, Math.min(r.w, vp.width)));
  const h = Math.round(Math.max(minHeight, Math.min(r.h, vp.height)));
  const x = Math.round(Math.max(0, Math.min(r.x, vp.width - w)));
  const y = Math.round(Math.max(0, Math.min(r.y, vp.height - h)));
  return { x, y, w, h };
}

/** Distance (px) within which a floating window's edge snaps to the viewport edge or a neighbour's edge. */
export const FLOAT_SNAP_PX = 12;

/**
 * Snap a float rect's edges to the viewport and to other floats. `move` shifts the rect (left/right/top/bottom
 * edges all candidates); `size` only moves the right and bottom edge (a resize keeps x, y).
 */
export function snapFloatRect(
  r: FloatRect,
  others: readonly FloatRect[],
  mode: 'move' | 'size',
  vp: Viewport = currentViewport(),
  px: number = FLOAT_SNAP_PX,
): FloatRect {
  const xs = [0, vp.width, ...others.flatMap((o) => [o.x, o.x + o.w])];
  const ys = [0, vp.height, ...others.flatMap((o) => [o.y, o.y + o.h])];
  const near = (edge: number, targets: number[]) => {
    let best: number | null = null;
    for (const t of targets) if (Math.abs(t - edge) <= px && (best === null || Math.abs(t - edge) < Math.abs(best - edge))) best = t;
    return best;
  };
  let { x, y, w, h } = r;
  const right = near(x + w, xs);
  const bottom = near(y + h, ys);
  if (mode === 'size') {
    if (right !== null) w = right - x;
    if (bottom !== null) h = bottom - y;
    return { x, y, w, h };
  }
  const left = near(x, xs);
  if (left !== null) x = left;
  else if (right !== null) x = right - w;
  const top = near(y, ys);
  if (top !== null) y = top;
  else if (bottom !== null) y = bottom - h;
  return { x, y, w, h };
}

/** Rects of the view's floating panels other than `id` (snap targets). */
export function floatRectsExcept(view: MainView, id: DockPanelId): FloatRect[] {
  const panels = useDockLayoutStore.getState().layouts[view]?.panels ?? {};
  return Object.entries(panels).flatMap(([k, p]) => (k !== id && p?.kind === 'float' ? [{ x: p.x, y: p.y, w: p.w, h: p.h }] : []));
}

/** Largest minimum (width for side zones, height for strips) among a view's panels allowed in the zone. */
function zoneMinSize(view: MainView, zone: DockZone): number {
  const side = zone === 'left' || zone === 'right';
  let min = 0;
  for (const id of dockPanelsOfView(view)) {
    if (!isZoneAllowed(id, zone)) continue;
    min = Math.max(min, side ? DOCK_PANELS[id].minWidth : DOCK_PANELS[id].minHeight);
  }
  return min;
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** A valid placement for this panel in this view, or null (= home). */
export function validatePlacement(view: MainView, id: string, p: unknown, vp?: Viewport): PanelPlacement | null {
  if (!isDockPanelId(id) || DOCK_PANELS[id].view !== view) return null;
  if (typeof p !== 'object' || p === null) return null;
  const o = p as Record<string, unknown>;
  if (o.kind === 'dock') {
    const zone = o.zone;
    if (typeof zone !== 'string' || !(DOCK_ZONES as readonly string[]).includes(zone)) return null;
    if (!isZoneAllowed(id, zone as DockZone)) return null;
    return { kind: 'dock', zone: zone as DockZone, index: finite(o.index) ? Math.max(0, Math.round(o.index)) : 0 };
  }
  if (o.kind === 'float') {
    if (!finite(o.x) || !finite(o.y) || !finite(o.w) || !finite(o.h)) return null;
    return { kind: 'float', ...clampFloatRect(id, { x: o.x, y: o.y, w: o.w, h: o.h }, vp), z: finite(o.z) ? o.z : 0 };
  }
  if (o.kind === 'popout') {
    if (!finite(o.w) || !finite(o.h)) return null;
    const from = o.from === undefined ? null : validatePlacement(view, id, o.from, vp);
    return {
      kind: 'popout', w: Math.max(DOCK_PANELS[id].minWidth, Math.round(o.w)), h: Math.max(DOCK_PANELS[id].minHeight, Math.round(o.h)),
      ...(from && from.kind !== 'popout' ? { from } : {}),
    };
  }
  return null;
}

/** Validate a persisted `layouts` object: unknown views, ids and zones are dropped (= home). */
export function validateLayouts(raw: unknown, vp?: Viewport): Partial<Record<MainView, ViewLayout>> {
  const out: Partial<Record<MainView, ViewLayout>> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const view of MAIN_VIEWS) {
    const src = (raw as Record<string, unknown>)[view];
    if (typeof src !== 'object' || src === null) continue;
    const s = src as Record<string, unknown>;
    const layout: ViewLayout = emptyLayout();
    if (typeof s.panels === 'object' && s.panels !== null) {
      for (const [id, p] of Object.entries(s.panels)) {
        const v = validatePlacement(view, id, p, vp);
        if (v && isDockPanelId(id)) layout.panels[id] = v;
      }
    }
    if (typeof s.zoneSizes === 'object' && s.zoneSizes !== null) {
      for (const zone of DOCK_ZONES) {
        const px = (s.zoneSizes as Record<string, unknown>)[zone];
        if (finite(px)) layout.zoneSizes[zone] = Math.round(Math.max(zoneMinSize(view, zone), Math.min(px, ZONE_MAX_SIZE)));
      }
    }
    if (typeof s.stackSizes === 'object' && s.stackSizes !== null) {
      for (const [id, px] of Object.entries(s.stackSizes)) {
        if (isDockPanelId(id) && DOCK_PANELS[id].view === view && finite(px) && px > 0) layout.stackSizes[id] = Math.round(px);
      }
    }
    if (typeof s.hidden === 'object' && s.hidden !== null) {
      for (const [id, v] of Object.entries(s.hidden)) {
        if (v === true && isDockPanelId(id) && DOCK_PANELS[id].view === view) layout.hidden[id] = true;
      }
    }
    out[view] = layout;
  }
  return out;
}

/**
 * A popup window cannot reopen without a user click (the browser blocks `window.open` at load), so on load a
 * popped-out panel goes back to where it was before it popped out (home when it was home).
 */
export function settlePopouts(layouts: Partial<Record<MainView, ViewLayout>>): Partial<Record<MainView, ViewLayout>> {
  for (const layout of Object.values(layouts)) {
    if (!layout) continue;
    for (const [id, p] of Object.entries(layout.panels)) {
      if (p?.kind !== 'popout' || !isDockPanelId(id)) continue;
      if (p.from) layout.panels[id] = p.from;
      else delete layout.panels[id];
    }
  }
  return layouts;
}

function emptyLayout(): ViewLayout {
  return { panels: {}, zoneSizes: {}, stackSizes: {}, hidden: {} };
}

/** True while the panel is away from home (docked elsewhere, floating or popped out). */
export function usePanelMoved(view: MainView, id: DockPanelId): boolean {
  return useDockLayoutStore((s) => s.layouts[view]?.panels[id] !== undefined);
}

/** True while the panel sits in its own browser window. */
export function usePanelPoppedOut(id: DockPanelId): boolean {
  return useDockLayoutStore((s) => s.layouts[DOCK_PANELS[id].view]?.panels[id]?.kind === 'popout');
}

export function isPanelPoppedOut(id: DockPanelId): boolean {
  return useDockLayoutStore.getState().layouts[DOCK_PANELS[id].view]?.panels[id]?.kind === 'popout';
}

/**
 * Pop a panel out into its own browser window, or close that window and put the panel back where it was.
 * The one popout path: dock panel headers and the popout-only panels (instrument editor, master effects, ...).
 */
export function setPanelPoppedOut(id: DockPanelId, on: boolean, size: { w: number; h: number } = { w: 640, h: 480 }): void {
  const view = DOCK_PANELS[id].view;
  const store = useDockLayoutStore.getState();
  const cur = store.layouts[view]?.panels[id];
  if (on) {
    if (cur?.kind === 'popout') return;
    store.movePanel(view, id, { kind: 'popout', w: Math.round(size.w), h: Math.round(size.h), ...(cur ? { from: cur } : {}) });
  } else if (cur?.kind === 'popout') {
    store.movePanel(view, id, cur.from ?? null);
  }
}

/** True while the user has hidden the panel. */
export function usePanelHidden(view: MainView, id: DockPanelId): boolean {
  return useDockLayoutStore((s) => s.layouts[view]?.hidden[id] === true);
}

function ensureLayout(layouts: Partial<Record<MainView, ViewLayout>>, view: MainView): ViewLayout {
  return (layouts[view] ??= emptyLayout());
}

export const useDockLayoutStore = create<DockLayoutState>()(
  persist(
    immer((set) => ({
      layouts: {},

      movePanel: (view, id, to) =>
        set((state) => {
          const placement = to === null ? null : validatePlacement(view, id, to);
          const layout = ensureLayout(state.layouts, view);
          if (placement) layout.panels[id] = placement;
          else delete layout.panels[id];
        }),

      setZoneSize: (view, zone, px) =>
        set((state) => {
          const layout = ensureLayout(state.layouts, view);
          if (px === null || !finite(px)) delete layout.zoneSizes[zone];
          else layout.zoneSizes[zone] = Math.round(Math.max(zoneMinSize(view, zone), Math.min(px, ZONE_MAX_SIZE)));
        }),

      resetView: (view) =>
        set((state) => { delete state.layouts[view]; }),

      setPanelHidden: (view, id, hidden) =>
        set((state) => {
          if (DOCK_PANELS[id].view !== view) return;
          const layout = ensureLayout(state.layouts, view);
          if (hidden) layout.hidden[id] = true;
          else delete layout.hidden[id];
        }),

      setViewLayout: (view, layout) =>
        set((state) => {
          const v = layout ? validateLayouts({ [view]: layout })[view] : undefined;
          if (v) state.layouts[view] = v;
          else delete state.layouts[view];
        }),

      raise: (view, id) =>
        set((state) => {
          const layout = state.layouts[view];
          const p = layout?.panels[id];
          if (!layout || !p || p.kind !== 'float') return;
          let top = 0;
          for (const q of Object.values(layout.panels)) if (q?.kind === 'float') top = Math.max(top, q.z);
          if (p.z < top || top === 0) p.z = top + 1;
        }),

      setStackSize: (view, id, px) =>
        set((state) => {
          const layout = ensureLayout(state.layouts, view);
          if (px === null || !finite(px)) delete layout.stackSizes[id];
          else layout.stackSizes[id] = Math.round(Math.max(DOCK_PANELS[id].minHeight, Math.min(px, ZONE_MAX_SIZE)));
        }),

      reclampFloats: (view, vp) =>
        set((state) => {
          const panels = state.layouts[view]?.panels ?? {};
          for (const [id, p] of Object.entries(panels)) {
            if (p?.kind !== 'float' || !isDockPanelId(id)) continue;
            Object.assign(p, clampFloatRect(id, p, vp));
          }
        }),
    })),
    {
      name: 'devilbox-dock-layout',
      version: 1,
      // v1 is the first shape (popout `from` is optional, so v1 data still validates); a breaking change to PanelPlacement bumps the version and adds a step here.
      migrate: (persisted) => (persisted ?? {}) as Record<string, unknown>,
      merge: (persisted, current) => ({
        ...current,
        layouts: settlePopouts(validateLayouts((persisted as Record<string, unknown> | undefined)?.layouts)),
      }),
      partialize: (state) => ({ layouts: state.layouts }),
    },
  ),
);
