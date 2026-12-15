/**
 * The Panels menu for a main view: every panel the user hid (click to show it again), the popout-only
 * windows that have no other opener, and Reset Layout.
 * One builder for every view's menu (tracker hamburger, DJ header), so the entries never drift apart.
 */
import { ExternalLink, Eye, LayoutTemplate } from 'lucide-react';
import type { MenuItemType } from '@components/common/ContextMenu';
import type { MainView } from '@stores/uiViews';
import { setPanelPoppedOut, useDockLayoutStore } from '@stores/useDockLayoutStore';
import { DOCK_PANELS, dockPanelsOfView, type DockPanelId } from '@/lib/layout/dockPanels';
import { resetLayout } from '@engine/keyboard/commands/layout';

/** Popout-only windows (App.tsx renders them) that no button anywhere else opens; sizes as App.tsx draws them. */
const POP_OUT_ONLY: { id: DockPanelId; w: number; h: number }[] = [
  { id: 'visualizer', w: 800, h: 500 },
  { id: 'instrument-effects', w: 1000, h: 800 },
];

export function usePanelsMenuItems(view: MainView): MenuItemType[] {
  const hidden = useDockLayoutStore((s) => s.layouts[view]?.hidden);
  const hiddenIds = dockPanelsOfView(view).filter((id) => hidden?.[id]);
  const show = hiddenIds.map((id): MenuItemType => ({
    id: `show-panel-${id}`,
    label: `Show ${DOCK_PANELS[id].title}`,
    icon: <Eye size={14} />,
    onClick: () => useDockLayoutStore.getState().setPanelHidden(view, id, false),
  }));
  const popOuts = POP_OUT_ONLY.filter((p) => DOCK_PANELS[p.id].view === view).map((p): MenuItemType => ({
    id: `pop-out-${p.id}`,
    label: `Pop Out ${DOCK_PANELS[p.id].title}`,
    icon: <ExternalLink size={14} />,
    onClick: () => setPanelPoppedOut(p.id, true, { w: p.w, h: p.h }),
  }));
  return [
    ...(show.length ? show : [{ id: 'no-hidden-panels', label: 'No hidden panels', disabled: true }]),
    { type: 'divider' },
    ...(popOuts.length ? [...popOuts, { type: 'divider' } as MenuItemType] : []),
    { id: 'reset-layout', label: 'Reset Layout', icon: <LayoutTemplate size={14} />, title: 'Every panel back home and shown', onClick: () => { resetLayout(); } },
  ];
}
