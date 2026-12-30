/**
 * The shared parts of the tracker's bottom panels (Mixer, Dub Deck, knob bank).
 * One of them is open at a time (useUIStore.bottomPanel); each draws this title
 * bar, this title and this close button, so the three read as one system.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Button } from './Button';
import { useUIStore, type BottomPanelId } from '@stores/useUIStore';

/**
 * The most height a bottom panel takes: the tracker editor column (the size container, TrackerView) less 17rem.
 * Those 17rem are what the column holds beside the panel: the channel header (40px), the options bar under the
 * pattern (27px, 53px where it wraps) and about eight pattern rows. Measured in the page 2026-12-28 with Duty
 * Cycle, 16 channels. Never under 10rem, so a short window still gets a panel, which then scrolls inside
 * (BottomPanelMoreBelow shows that). The floor was 14rem: in a 1280 x 720 window (column 432px, options bar on
 * three lines) that left the pattern 91px, four rows; 10rem leaves it seven.
 */
export const BOTTOM_PANEL_MAX_HEIGHT = 'max-h-[max(10rem,calc(100cqh-17rem))]';

/**
 * The title bar of a bottom panel: one height, one surface and one edge for all of them. It wraps on a narrow
 * column; the right padding keeps wrapped controls clear of the close button, which stays in the top corner.
 */
export const BOTTOM_PANEL_BAR = 'relative shrink-0 min-h-8 pl-2 pr-9 py-1 flex flex-wrap items-center gap-x-2 gap-y-1 bg-dark-bgSecondary border-b border-dark-border text-[11px] text-text-secondary';

export const BottomPanelTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="text-[11px] font-medium text-text-primary whitespace-nowrap">{children}</span>
);

/** `corner` pins the button to the top right corner of a BOTTOM_PANEL_BAR, so a bar that wraps never moves it. */
export const BottomPanelClose: React.FC<{ panel: BottomPanelId; title: string; className?: string; corner?: boolean }> = ({ panel, title, className = '', corner = false }) => (
  <Button
    size="sm"
    variant="ghost"
    className={`${corner ? 'absolute top-1 right-1' : 'ml-auto'} ${className}`}
    aria-label={`Close ${title}`}
    title={`Close ${title}`}
    onClick={() => useUIStore.getState().setBottomPanelOpen(panel, false)}
  >
    <X size={12} />
  </Button>
);

/**
 * On a phone the buttons of a panel are 44 px rows, and the shade with the sign lay over the row that was half in
 * sight (Dub Deck: over "Reverse" and "Backward"). There the sign is a row of its own at the bottom edge, solid,
 * and the buttons end above it.
 */
const PHONE_MORE_ROW = '[html[data-phone]_&]:h-6';
const PHONE_MORE_FACE = '[html[data-phone]_&]:h-6 [html[data-phone]_&]:bg-none [html[data-phone]_&]:bg-dark-bgSecondary [html[data-phone]_&]:border-t [html[data-phone]_&]:border-dark-border';

/**
 * The sign that a panel goes on below its bottom edge: a soft shade and an arrow, drawn only while there is more
 * to scroll to. Scrollbars are hidden until used on macOS, so a panel cut by its height cap looked finished.
 * Put it as the last child of the box that scrolls, or with `after` right behind that box in a column (a box
 * whose children stand side by side has no place for it inside). It takes no room and no pointer.
 */
export const BottomPanelMoreBelow: React.FC<{ className?: string; after?: boolean }> = ({ className = '', after = false }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const scroller = after ? ref.current?.previousElementSibling : ref.current?.parentElement;
    if (!scroller) return;
    const check = () => setMore(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > 4);
    const sizes = new ResizeObserver(check);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(scroller);
      for (const child of scroller.children) sizes.observe(child);
      check();
    };
    const children = new MutationObserver(watch);
    children.observe(scroller, { childList: true });
    scroller.addEventListener('scroll', check, { passive: true });
    watch();
    return () => {
      sizes.disconnect();
      children.disconnect();
      scroller.removeEventListener('scroll', check);
    };
  }, [after]);
  return (
    <div ref={ref} data-testid="panel-more-below" data-more={more} aria-hidden className={`${after ? 'relative' : 'sticky bottom-0 left-0'} z-10 h-0 shrink-0 pointer-events-none ${more ? PHONE_MORE_ROW : ''} ${className}`}>
      <div className={`absolute inset-x-0 bottom-0 h-8 flex items-end justify-center pb-1 bg-gradient-to-t from-dark-bg to-transparent transition-opacity duration-150 ${PHONE_MORE_FACE} ${more ? 'opacity-100' : 'opacity-0'}`}>
        <span className="h-4 px-2 flex items-center gap-1 rounded-full bg-dark-bgActive border border-dark-borderLight text-[9px] text-text-primary">
          More <ChevronDown size={10} />
        </span>
      </div>
    </div>
  );
};
