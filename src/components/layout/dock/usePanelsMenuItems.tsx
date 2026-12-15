/**
 * The Panels menu for a main view: every panel the user hid (click to show it again) and Reset Layout.
 * One builder for every view's menu (tracker hamburger, DJ header), so the entries never drift apart.
 */
import { Eye, LayoutTemplate } from 'lucide-react';
import type { MenuItemType } from '@components/common/ContextMenu';
import type { MainView } from '@stores/uiViews';
import { useDockLayoutStore } from '@stores/useDockLayoutStore';
import { DOCK_PANELS, dockPanelsOfView } from '@/lib/layout/dockPanels';
import { resetLayout } from '@engine/keyboard/commands/layout';

export function usePanelsMenuItems(view: MainView): MenuItemType[] {
  const hidden = useDockLayoutStore((s) => s.layouts[view]?.hidden);
  const hiddenIds = dockPanelsOfView(view).filter((id) => hidden?.[id]);
  const show = hiddenIds.map((id): MenuItemType => ({
    id: `show-panel-${id}`,
    label: `Show ${DOCK_PANELS[id].title}`,
    icon: <Eye size={14} />,
    onClick: () => useDockLayoutStore.getState().setPanelHidden(view, id, false),
  }));
  return [
    ...(show.length ? show : [{ id: 'no-hidden-panels', label: 'No hidden panels', disabled: true }]),
    { type: 'divider' },
    { id: 'reset-layout', label: 'Reset Layout', icon: <LayoutTemplate size={14} />, title: 'Every panel back home and shown', onClick: () => { resetLayout(); } },
  ];
}
