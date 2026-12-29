/**
 * One button per panel that `ResponsivePanel` moved into a sheet.
 *
 * This is what makes "the Dub Deck exists on a phone" a consequence of the
 * architecture rather than a task someone has to remember: a panel declares
 * `phone="sheet"`, registers itself, and appears here. Phase 3 of
 * thoughts/shared/plans/2026-09-22-responsive-mobile.md.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';

/**
 * Panels that stand first whatever their own order says: in sight at 320 px without a swipe. The mixer was last of ten
 * and needed a swipe of the strip first (owner 2026-12-28: "Second in that row").
 */
const FRONT = ['master-effects', 'mixer'];
const front = (id: string) => { const at = FRONT.indexOf(id); return at < 0 ? FRONT.length : at; };
/** The store keeps the panels in their own order; the sort is stable, so that order holds behind the front ones. */
export const panelBarOrder = <T extends { id: string }>(panels: readonly T[]): T[] => [...panels].sort((a, b) => front(a.id) - front(b.id));

export const MobilePanelBar: React.FC = () => {
  const registered = useMobilePanelStore((s) => s.panels);
  const panels = useMemo(() => panelBarOrder(registered), [registered]);
  const openPanelId = useMobilePanelStore((s) => s.openPanelId);
  const togglePanel = useMobilePanelStore((s) => s.togglePanel);

  // A panel registers only while it is a sheet (ResponsivePanel), so an empty list is every desktop.
  // The strip scrolls with its scroll bar hidden, so a button cut at the edge gave no sign of more:
  // while buttons remain to the right, a fixed arrow button says so and brings them in.
  const stripRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const el = stripRef.current;
    setMore(!!el && el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, panels]);

  if (panels.length === 0) return null;

  return (
    <div className="flex-shrink-0 flex items-stretch bg-dark-bgSecondary border-b border-dark-border">
    <div ref={stripRef} onScroll={measure} data-panel-strip className="flex-1 min-w-0 flex items-stretch gap-1 px-1 overflow-x-auto scrollbar-hidden">
      {panels.map((panel) => (
        <button data-ui="button"
          key={panel.id}
          type="button"
          onClick={() => (panel.onPress ? panel.onPress() : togglePanel(panel.id))}
          aria-pressed={openPanelId === panel.id}
          className={`flex-shrink-0 px-2 min-h-[44px] min-w-[44px] rounded text-[11px] border transition-colors ${
            openPanelId === panel.id
              ? 'bg-dark-bgActive border-dark-borderLight text-text-primary'
              : 'bg-dark-bgTertiary border-dark-borderLight text-text-secondary'
          }`}
        >
          {panel.title}
        </button>
      ))}
    </div>
      {more && (
        <button data-ui="button"
          type="button"
          aria-label="More panels"
          onClick={() => stripRef.current?.scrollBy({ left: stripRef.current.clientWidth * 0.75, behavior: 'smooth' })}
          className="flex-shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center border-l border-dark-border bg-dark-bgSecondary text-text-secondary"
        >
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
};

export default MobilePanelBar;
