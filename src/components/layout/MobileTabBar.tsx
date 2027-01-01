/**
 * MobileTabBar - the touch navigation: Tracker, DJ, Pads, Browse and Menu, and on a phone Instruments, a view of its
 * own there (the editor of the current instrument; owner 2027-01-01).
 * A bottom bar on a phone in portrait, a 72 px side rail on a tablet, and on a phone in landscape a
 * rail of 48 px with icons only, its entries over the whole height (owner 2026-12-29).
 * Tap to switch view. Long-press for contextual quick actions.
 */

import React, { useCallback, useState, useRef } from 'react';
import { Grid3X3, Disc3, LayoutGrid, FolderOpen, Menu, Music2 } from 'lucide-react';
import { useUIStore } from '@stores/useUIStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { haptics } from '@/utils/haptics';
import { MOBILE_TAB_BAR_VIEWS } from '@/constants/viewOptions';
import type { MainView } from '@stores/uiViews';

export type MobileTab = MainView | 'instruments' | 'browse' | 'menu';

interface MobileTabBarProps {
  /** Opens the song browser. */
  onBrowse?: () => void;
  /** Opens the menu (MobileMenu); `menuOpen` marks the entry while it is open. */
  onShowMenu?: () => void;
  menuOpen?: boolean;
  /** The Instruments view. Phones only: a tablet has the list beside the pattern and the editor as a dialog. */
  instruments?: boolean;
  /** `rail`: a column at the left edge, in the layout flow. Default: the fixed bottom bar. */
  orientation?: 'bar' | 'rail';
  /** The rail of a phone: icons only, 48 px wide. */
  narrow?: boolean;
}

interface TabConfig {
  id: MobileTab;
  label: string;
  icon: React.ReactNode;
}

interface QuickAction {
  label: string;
  action: () => void;
  destructive?: boolean;
}

// Icons for tab bar views (keyed by view value)
const TAB_ICONS: Record<string, React.ReactNode> = {
  tracker: <Grid3X3 size={20} />,
  dj: <Disc3 size={20} />,
  drumpad: <LayoutGrid size={20} />,
};

// The views come from the single source of truth, and Instruments, the phone's own view, after them. Browse and Menu
// open a dialog and are no view.
const tabs: TabConfig[] = [
  ...MOBILE_TAB_BAR_VIEWS.map((v): TabConfig => ({
    id: v.value as MainView,
    label: v.shortLabel,
    icon: TAB_ICONS[v.value] || <Grid3X3 size={20} />,
  })),
  { id: 'instruments', label: 'Instruments', icon: <Music2 size={20} /> },
  { id: 'browse', label: 'Browse', icon: <FolderOpen size={20} /> },
  { id: 'menu', label: 'Menu', icon: <Menu size={20} /> },
];

function getQuickActions(tabId: MobileTab): QuickAction[] {
  switch (tabId) {
    case 'tracker':
      return [
        { label: 'New Pattern', action: () => useTrackerStore.getState().addPattern() },
        { label: 'Duplicate Pattern', action: () => useTrackerStore.getState().duplicatePattern(useTrackerStore.getState().currentPatternIndex) },
        { label: 'Clear Pattern', action: () => useTrackerStore.getState().clearPattern(), destructive: true },
      ];
    default:
      return [];
  }
}

export const MobileTabBar: React.FC<MobileTabBarProps> = ({
  onBrowse,
  onShowMenu,
  menuOpen = false,
  instruments = false,
  orientation = 'bar',
  narrow = false,
}) => {
  const activeView = useUIStore((s) => s.activeView);
  const [quickActions, setQuickActions] = useState<{ actions: QuickAction[]; tabId: MobileTab } | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rail = orientation === 'rail';
  const instrumentsShown = useUIStore((s) => s.instrumentsPage !== null) && instruments;

  const handleTabChange = useCallback((tab: MobileTab) => {
    haptics.selection();
    const ui = useUIStore.getState();
    if (tab === 'browse') onBrowse?.();
    else if (tab === 'menu') onShowMenu?.();
    else if (tab === 'instruments') ui.showInstrumentsPage('sound');
    // Also from Instruments back to the view under it: setActiveView leaves the Instruments page.
    else ui.setActiveView(tab);
  }, [onBrowse, onShowMenu]);

  const handlePointerDown = useCallback((tab: MobileTab) => {
    longPressTimer.current = setTimeout(() => {
      const actions = getQuickActions(tab);
      if (actions.length > 0) {
        haptics.heavy();
        setQuickActions({ actions, tabId: tab });
      }
    }, 500);
  }, []);

  const handlePointerUp = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  const handleQuickAction = useCallback((action: () => void) => {
    haptics.success();
    action();
    setQuickActions(null);
  }, []);

  return (
    <>
      <nav
        aria-label="Views"
        data-orientation={orientation}
        className={rail
          ? `shrink-0 ${narrow ? 'box-content w-12' : 'w-[72px]'} bg-dark-bgSecondary border-r border-dark-border overflow-y-auto safe-area-left`
          : 'fixed bottom-0 left-0 right-0 z-[99990] bg-dark-bgSecondary border-t border-dark-border safe-area-bottom'}
      >
        <div className={rail ? `flex flex-col items-stretch ${narrow ? 'min-h-full' : ''}` : 'flex items-stretch'}>
          {tabs.filter((tab) => tab.id !== 'instruments' || instruments).map((tab) => {
            const opens = tab.id === 'menu' ? menuOpen : undefined;
            const isActive = opens ?? (tab.id === 'instruments' ? instrumentsShown : activeView === tab.id && !instrumentsShown);
            return (
              <button
                key={tab.id}
                onClick={() => handleTabChange(tab.id)}
                onPointerDown={() => handlePointerDown(tab.id)}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className={`
                  flex flex-col items-center justify-center gap-0.5
                  py-1.5 ${narrow ? 'min-h-[44px] flex-1' : 'min-h-[var(--mobile-tab-bar-height)]'} transition-all active:scale-95
                  ${rail ? 'w-full' : 'flex-auto min-w-[44px]' /* as wide as its own label plus an equal share of what is left, never under a finger's width: a fixed share cut "Instruments" in the bitmap fonts */}
                  ${isActive
                    ? 'text-accent-primary bg-accent-primary/10'
                    : 'text-text-muted active:bg-dark-bgTertiary'
                  }
                `}
                aria-current={isActive && opens === undefined ? 'page' : undefined}
                aria-expanded={opens}
                aria-label={narrow ? tab.label : undefined}
              >
                <span className={`transition-transform ${isActive ? 'scale-110' : ''}`}>
                  {tab.icon}
                </span>
                {!narrow && <span className="text-[10px] font-normal whitespace-nowrap">{tab.label}</span>}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quick actions popup — shown on long-press */}
      {quickActions && (
        <div
          className="fixed inset-0 z-[99991]"
          onClick={() => setQuickActions(null)}
        >
          <div
            className={`absolute bottom-[60px] right-2 ${rail ? 'left-20' : 'left-2'} bg-dark-bgTertiary border border-dark-border rounded-xl shadow-2xl overflow-hidden animate-fade-in safe-area-bottom`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 border-b border-dark-border">
              <span className="text-[10px] text-text-muted">
                Quick Actions
              </span>
            </div>
            {quickActions.actions.map((action, i) => (
              <button
                key={i}
                onClick={() => handleQuickAction(action.action)}
                className={`w-full text-left px-4 py-3 text-sm transition-colors active:bg-dark-bgHover ${
                  action.destructive ? 'text-accent-error' : 'text-text-primary'
                }`}
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
};

export default MobileTabBar;
