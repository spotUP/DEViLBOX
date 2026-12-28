/**
 * The shared parts of the tracker's bottom panels (Mixer, Dub Deck, knob bank).
 * One of them is open at a time (useUIStore.bottomPanel); each draws this title
 * and this close button, so the three read as one system.
 */
import React from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { useUIStore, type BottomPanelId } from '@stores/useUIStore';

/**
 * The most height a bottom panel takes: the tracker editor column (the size container, TrackerView) less 21rem.
 * Those 21rem are the bars above the pattern (190px measured at 1800 x 1004, 2026-12-28) and about seven pattern
 * rows, so a tall panel never pushes the pattern out. 75% of the column (the old Dub Deck cap) left the pattern
 * 36px there. Never under 14rem, so a short window still gets a panel, which then scrolls inside.
 */
export const BOTTOM_PANEL_MAX_HEIGHT = 'max-h-[max(14rem,calc(100cqh-21rem))]';

export const BottomPanelTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="text-[11px] font-medium text-text-primary whitespace-nowrap">{children}</span>
);

export const BottomPanelClose: React.FC<{ panel: BottomPanelId; title: string; className?: string }> = ({ panel, title, className = '' }) => (
  <Button
    size="sm"
    variant="ghost"
    className={`ml-auto ${className}`}
    aria-label={`Close ${title}`}
    title={`Close ${title}`}
    onClick={() => useUIStore.getState().setBottomPanelOpen(panel, false)}
  >
    <X size={12} />
  </Button>
);
