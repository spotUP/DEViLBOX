/** The context `DockHost` provides; split from DockHost.tsx so that file exports components only (fast refresh). */
import { createContext, useContext } from 'react';
import type { MainView } from '@stores/uiViews';
import type { PanelPlacement } from '@stores/useDockLayoutStore';
import type { DockPanelId } from '@/lib/layout/dockPanels';

export interface DockHostApi {
  view: MainView;
  /** The panel's persistent node, created on first use. */
  nodeFor: (id: DockPanelId) => HTMLDivElement;
  slotFor: (key: string) => HTMLElement | undefined;
  registerSlot: (key: string, el: HTMLElement | null) => void;
  /** Bumps when a slot mounts or unmounts, so panels re-resolve their target. */
  slotsVersion: number;
}

export const DockHostContext = createContext<DockHostApi | null>(null);

export function useDockHost(): DockHostApi | null {
  return useContext(DockHostContext);
}

/** What a docked panel's window buttons need; DockedPanel provides it to the panel's own tree. */
export interface PanelControls {
  id: DockPanelId;
  /** The panel has a placement (it is not home). */
  moved: boolean;
  onPopOut?: () => void;
  onHide?: () => void;
  /** A panel bar that draws the buttons itself calls this; the returned function gives the claim back. */
  claim: () => () => void;
}

export const PanelControlsContext = createContext<PanelControls | null>(null);

/** The slot a placement renders into. A zone gives each of its panels a cell, so stacked panels resize apart. */
export function dockSlotKey(id: DockPanelId, p: PanelPlacement): string {
  return p.kind === 'dock' ? `zone:${p.zone}:${id}` : `${p.kind}:${id}`;
}

