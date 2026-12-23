/**
 * The dock panel table: every panel of every main view that can leave the place
 * the code mounts it ("home"), the zones it may dock in, and its minimum size.
 *
 * Single source for thoughts/shared/plans/2026-12-15-panel-docking.md. The store
 * (useDockLayoutStore) validates persisted placements against this table, and
 * `ResponsivePanel` only hosts a panel for docking when its id is listed here.
 * A panel listed here but not yet wrapped in a `ResponsivePanel` with this id is
 * inert: it stays home whatever the store says (the later phases wire them).
 */
import type { MainView } from '@stores/uiViews';
import {
  DAW_BOTTOM_PANEL_MIN_HEIGHT,
  DUB_DECK_MIN_HEIGHT,
  GT_STUDIO_TABLE_MIN_HEIGHT,
  ORDER_MATRIX_MIN_HEIGHT,
  SIDE_PANEL_MIN_WIDTH,
} from '@/lib/tracker/orderMatrixHeight';

export const DOCK_ZONES = ['left', 'right', 'top', 'bottom'] as const;
export type DockZone = typeof DOCK_ZONES[number];

export interface DockPanelSpec {
  view: MainView;
  /** Full English words: header and drop-target label. */
  title: string;
  /** Zones it may dock in; empty = float/popout only. */
  zones: readonly DockZone[];
  minWidth: number;
  minHeight: number;
}

const SIDE: readonly DockZone[] = ['left', 'right'];
const STRIP: readonly DockZone[] = ['top', 'bottom'];
const NONE: readonly DockZone[] = [];
/** Smallest box a panel without its own minimum may shrink to. */
const MIN_W = 120;
const MIN_H = 32;

export const DOCK_PANELS = {
  // Tracker view (plan 1a)
  'instrument-knobs': { view: 'tracker', title: 'Instrument', zones: STRIP, minWidth: MIN_W, minHeight: MIN_H },
  scopes: { view: 'tracker', title: 'Scopes', zones: STRIP, minWidth: MIN_W, minHeight: MIN_H },
  'pattern-order': { view: 'tracker', title: 'Order', zones: SIDE, minWidth: MIN_W, minHeight: MIN_H },
  chop: { view: 'tracker', title: 'Chop', zones: STRIP, minWidth: MIN_W, minHeight: MIN_H },
  'dub-deck': { view: 'tracker', title: 'Dub Deck', zones: STRIP, minWidth: MIN_W, minHeight: DUB_DECK_MIN_HEIGHT },
  minimap: { view: 'tracker', title: 'Minimap', zones: SIDE, minWidth: 40, minHeight: MIN_H },
  pitch: { view: 'tracker', title: 'Pitch', zones: SIDE, minWidth: 24, minHeight: MIN_H },
  'instrument-list': { view: 'tracker', title: 'Instruments', zones: SIDE, minWidth: SIDE_PANEL_MIN_WIDTH.instrumentList, minHeight: MIN_H },
  // Tracker view, float only (plan 1b)
  'automation-editor': { view: 'tracker', title: 'Automation Editor', zones: NONE, minWidth: 320, minHeight: 200 },
  'undo-history': { view: 'tracker', title: 'Undo History', zones: NONE, minWidth: 200, minHeight: 160 },
  // Tracker view, format panels (plan 1c)
  'order-matrix': { view: 'tracker', title: 'Order Matrix', zones: STRIP, minWidth: MIN_W, minHeight: ORDER_MATRIX_MIN_HEIGHT },
  'sf2-order-matrix': { view: 'tracker', title: 'Order Lists', zones: SIDE, minWidth: SIDE_PANEL_MIN_WIDTH.sf2OrderMatrix, minHeight: MIN_H },
  'maxtrax-controls': { view: 'tracker', title: 'MaxTrax Controls', zones: SIDE, minWidth: SIDE_PANEL_MIN_WIDTH.maxTraxControls, minHeight: MIN_H },
  'gt-daw-bottom': { view: 'tracker', title: 'DAW Panel', zones: STRIP, minWidth: MIN_W, minHeight: DAW_BOTTOM_PANEL_MIN_HEIGHT },
  'gt-studio-table': { view: 'tracker', title: 'Studio Table', zones: STRIP, minWidth: MIN_W, minHeight: GT_STUDIO_TABLE_MIN_HEIGHT },
  // Popout-only windows (were the useUIStore *PoppedOut flags): never docked or floated, only popped out
  // through setPanelPoppedOut. App.tsx renders the app-wide ones whatever view is showing.
  'instrument-editor': { view: 'tracker', title: 'Instrument Editor', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  'hardware-ui': { view: 'tracker', title: 'Hardware UI', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  'master-effects': { view: 'tracker', title: 'Master Effects', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  'instrument-effects': { view: 'tracker', title: 'Instrument Effects', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  visualizer: { view: 'tracker', title: 'Visualizer', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  'pattern-editor': { view: 'tracker', title: 'Pattern Editor', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  'vj-output': { view: 'vj', title: 'VJ', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  // Clip launcher view (ClipLauncherView.tsx): one fixed surface, no movable panel yet
  'launcher-clips': { view: 'launcher', title: 'Clips', zones: NONE, minWidth: MIN_W, minHeight: MIN_H },
  // DJ view (DJView.tsx: waveform row :590, crate overlay :556, Auto DJ popover :543)
  'dj-waveforms': { view: 'dj', title: 'Waveforms', zones: STRIP, minWidth: 240, minHeight: MIN_H },
  'dj-crate': { view: 'dj', title: 'Crate', zones: ['bottom'], minWidth: 240, minHeight: 120 },
  'dj-auto-dj': { view: 'dj', title: 'Auto DJ', zones: NONE, minWidth: 240, minHeight: 160 },
  // Drum pad view (DrumPadManager.tsx: sample browser :353, pad editor :364)
  'drumpad-sample-browser': { view: 'drumpad', title: 'Sample Browser', zones: SIDE, minWidth: 200, minHeight: 160 },
  'drumpad-pad-editor': { view: 'drumpad', title: 'Pad Editor', zones: NONE, minWidth: 320, minHeight: 240 },
  // VJ view (VJView.tsx: preset browser :910)
  'vj-preset-browser': { view: 'vj', title: 'Preset Browser', zones: SIDE, minWidth: SIDE_PANEL_MIN_WIDTH.vjPresetCategories, minHeight: 160 },
} as const satisfies Record<string, DockPanelSpec>;

export type DockPanelId = keyof typeof DOCK_PANELS;

export function isDockPanelId(id: string): id is DockPanelId {
  return Object.prototype.hasOwnProperty.call(DOCK_PANELS, id);
}

export function dockPanelSpec(id: DockPanelId): DockPanelSpec {
  return DOCK_PANELS[id];
}

/** Panel ids of one main view, in table order. */
export function dockPanelsOfView(view: MainView): DockPanelId[] {
  return (Object.keys(DOCK_PANELS) as DockPanelId[]).filter((id) => DOCK_PANELS[id].view === view);
}

/**
 * Where the move, pop out and hide buttons of a panel at home sit (PanelHeader). Always in flow, never over content.
 *   left    a fixed-width group at the strip's left edge: costs no height, lines up across strips
 *   column  stacked icons, 20 px wide, at the side panel's left edge: costs no height
 *   row     a 20 px row above the panel
 * `left` wraps the panel in a row box, so only strips with ONE root element that sizes itself are listed. The order
 * matrices draw a canvas at the width their view measured and the GoatTracker panels are a resize handle plus a
 * panel, so those keep the row. Side panels are several flex items of their row (resize handle, reveal), which no
 * box can wrap without taking over their width: they get the column.
 */
export type HomeButtons = 'left' | 'column' | 'row';
const LEFT_GROUP: ReadonlySet<string> = new Set<DockPanelId>(['instrument-knobs', 'scopes', 'chop', 'dub-deck', 'dj-waveforms']);

export function homeButtons(id: DockPanelId): HomeButtons {
  if (LEFT_GROUP.has(id)) return 'left';
  return isZoneAllowed(id, 'left') ? 'column' : 'row';
}

export function isZoneAllowed(id: DockPanelId, zone: DockZone): boolean {
  return (DOCK_PANELS[id].zones as readonly DockZone[]).includes(zone);
}
