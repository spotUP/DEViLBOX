/**
 * How one panel degrades on a phone.
 *
 * Phase 3 of thoughts/shared/plans/2026-09-22-responsive-mobile.md. Before it,
 * "mobile" was a SECOND COMPONENT TREE: below the phone threshold
 * `TrackerView` returned `MobileTrackerView` and never reached its own return,
 * so twelve panels — the Dub Deck among them — were not narrow on a phone,
 * they were not mounted. Nothing you can write in CSS fixes an unmounted
 * component.
 *
 * One tree now, and each panel says what happens to it when the screen is a
 * phone:
 *
 *   keep      render as-is (it already fits, or it collapses itself)
 *   hide      not worth the space; the information is available elsewhere
 *   collapse  a disclosure header the user can open in place
 *   sheet     moved into a BottomSheet, reachable from `MobilePanelBar`
 *
 * Off a phone the component renders its children and nothing else — no
 * wrapper element — so the desktop tree is byte-for-byte the layout it was.
 * The one exception is a panel listed in the dock table
 * (src/lib/layout/dockPanels.ts) inside a `DockHost`: it renders through
 * `DockedPanel`, an empty `display: contents` home marker plus a portal into
 * the panel's persistent node, so it can move without remounting. With no
 * placement in useDockLayoutStore it sits at home, where it always was.
 */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { isTouchTablet } from '@hooks/useBreakpoint';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { BottomSheet } from '@components/ui/BottomSheet';
import { DockedPanel } from '@components/layout/dock/DockHost';
import { useDockHost, type DockHostApi } from '@components/layout/dock/dockHostContext';
import { DOCK_PANELS, isDockPanelId } from '@/lib/layout/dockPanels';
import { useDockLayoutStore } from '@stores/useDockLayoutStore';

export type PhoneBehaviour = 'keep' | 'hide' | 'collapse' | 'sheet';

export interface ResponsivePanelProps {
  /** Stable id — also the sheet's identity in the panel registry. */
  id: string;
  /** Full English words: the disclosure label, button label and sheet title. */
  title: string;
  phone: PhoneBehaviour;
  /** The same choice on a touch tablet. Left out: the tablet gets the desktop panel. */
  tablet?: PhoneBehaviour;
  /** `collapse` only: start expanded. Default closed, which is the point. */
  defaultExpanded?: boolean;
  /** `sheet` only: position in the panel bar. */
  order?: number;
  /** `sheet` on a phone held upright: as high as its content (default), or `tall` for a list or an editor that fills what it is given. */
  phoneHeight?: 'content' | 'tall';
  /**
   * `sheet` on a phone held sideways: `side` opens it as a panel at the right, about as wide as the phone held
   * upright, under the row of tools. Nothing dims: the pattern at the left stays in sight and in use.
   */
  phoneSideways?: 'sheet' | 'side';
  /** Docked panels: close handler for the Close button shown while the panel is away from home. */
  onClose?: () => void;
  /** Docked panels: a `DockSlot` key that is home instead of the mount point (see DockedPanel). */
  homeSlot?: string;
  children: React.ReactNode;
}

/** The panel inside its home slot. The host is a new object whenever a slot comes or goes, so this follows the slot. */
const InHomeSlot: React.FC<{ host: DockHostApi; slot: string; children: React.ReactNode }> = ({ host, slot, children }) => {
  const home = host.slotFor(slot);
  return home ? createPortal(children, home) : null;
};

/** Where the panel at the right may stand: under the row of tools, and over the buttons that take its place in play. */
function measurePhoneSidePanelEdges(): { top: number; bottom: number } {
  const bar = document.querySelector('[data-sideways-bar]');
  const play = document.querySelector('[data-sideways-play]');
  const top = bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0;
  // 8 px of air over Mute, Knobs, Keys and Stop, which sit at the bottom right while the song plays.
  const bottom = play ? Math.max(0, Math.round(window.innerHeight - play.getBoundingClientRect().top) + 8) : 0;
  return { top, bottom };
}

/**
 * The panel's edges follow the row of tools. The row folds away when the song starts, and four buttons come up at
 * the bottom right instead: the panel then reaches the top and ends over those buttons, so Stop stays in reach.
 * Measured once at opening, it kept an empty band on top and lay over Stop.
 */
function usePhoneSidePanelEdges(): { top: number; bottom: number } {
  const [edges, setEdges] = useState(measurePhoneSidePanelEdges);
  useEffect(() => {
    const measure = () => setEdges((old) => {
      const now = measurePhoneSidePanelEdges();
      return now.top === old.top && now.bottom === old.bottom ? old : now;
    });
    // The row and the buttons come and go as elements; their size follows the screen.
    const seen = new MutationObserver(measure);
    seen.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', measure);
    measure();
    return () => { seen.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  return edges;
}

/**
 * A sheet's content as a panel at the right of a phone held sideways. It starts under the row of tools, so the
 * button that opened it stays in reach and closes it again; it has no backdrop, so the pattern beside it scrolls,
 * takes the cursor and takes notes as before; and its right edge keeps clear of the notch (width and insets:
 * `.phone-side-panel` in index.css).
 */
const PhoneSidePanel: React.FC<{ id: string; title: string; onClose: () => void; children: React.ReactNode }> = ({ id, title, onClose, children }) => {
  const edges = usePhoneSidePanelEdges();
  return createPortal(
    <aside
      data-phone-side-panel={id}
      aria-label={title}
      className="phone-side-panel fixed right-0 z-[99990] flex flex-col border-l border-t border-dark-borderLight bg-dark-bgSecondary shadow-xl"
      style={edges}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-dark-border pl-3">
        <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-text-primary">{title}</h2>
        <Button variant="ghost" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label={`Close ${title}`} onClick={onClose}>
          <X size={18} />
        </Button>
      </div>
      <div data-phone-side-panel-body="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </aside>,
    document.body,
  );
};

export const ResponsivePanel: React.FC<ResponsivePanelProps> = ({
  id,
  title,
  phone,
  tablet,
  defaultExpanded = false,
  order = 0,
  phoneHeight = 'content',
  phoneSideways = 'sheet',
  onClose,
  homeSlot,
  children,
}) => {
  const responsive = useResponsiveSafe();
  // undefined = the desktop panel, docking included.
  const touch = responsive.isPhone ? phone : isTouchTablet(responsive) ? tablet : undefined;
  const dockHost = useDockHost();
  const dockHidden = useDockLayoutStore((s) => (dockHost && isDockPanelId(id) ? s.layouts[dockHost.view]?.hidden[id] === true : false));
  const [expanded, setExpanded] = useState(defaultExpanded);

  const openPanelId = useMobilePanelStore((s) => s.openPanelId);
  const closePanel = useMobilePanelStore((s) => s.closePanel);

  // Register only while this really is a sheet, so the bar never offers a
  // button for a panel that is currently rendered inline.
  const isSheet = touch === 'sheet';
  // Held upright a sheet opens at the height of what is in it; sideways and on a tablet at its snap points.
  const upright = responsive.isPhone && responsive.width <= responsive.height;
  useEffect(() => {
    if (!isSheet) return;
    const { registerPanel, unregisterPanel } = useMobilePanelStore.getState();
    registerPanel({ id, title, order });
    return () => unregisterPanel(id);
  }, [isSheet, id, title, order]);

  // Desktop docking: a phone ignores placements (plan section 3, "Phone").
  if (touch === undefined && dockHost && isDockPanelId(id) && DOCK_PANELS[id].view === dockHost.view) {
    if (dockHidden) return null;
    return <DockedPanel id={id} host={dockHost} onClose={onClose} homeSlot={homeSlot}>{children}</DockedPanel>;
  }

  // A phone does not dock, but a panel whose home is a dialog or popover body still belongs in that body. Drawn in
  // place it stood under the view while its dialog was empty: the Automation Editor was a title and two buttons.
  if (touch === 'keep' && homeSlot && dockHost) return <InHomeSlot host={dockHost} slot={homeSlot}>{children}</InHomeSlot>;

  if (touch === undefined || touch === 'keep') return <>{children}</>;

  if (touch === 'hide') return null;

  if (touch === 'collapse') {
    return (
      <div className="flex-shrink-0 border-b border-dark-border">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full min-h-[44px] flex items-center gap-1 px-2 py-1.5 bg-dark-bgSecondary text-text-secondary hover:bg-dark-bgHover"
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span className="text-[11px]">{title}</span>
        </button>
        {expanded && <div className="max-h-[40vh] overflow-auto">{children}</div>}
      </div>
    );
  }

  if (responsive.isPhone && !upright && phoneSideways === 'side') {
    return openPanelId === id ? <PhoneSidePanel id={id} title={title} onClose={closePanel}>{children}</PhoneSidePanel> : null;
  }

  // sheet
  return (
    <BottomSheet isOpen={openPanelId === id} onClose={closePanel} title={title}
      {...(upright ? (phoneHeight === 'tall' ? { snapPoints: [0.9] } : { fitContent: true }) : {})}>
      {children}
    </BottomSheet>
  );
};

export default ResponsivePanel;
