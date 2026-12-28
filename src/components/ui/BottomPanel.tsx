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
 * The most height a bottom panel takes: the tracker editor column (the size container, TrackerView) less 17rem.
 * Those 17rem are what the column holds beside the panel: the channel header (40px), the options bar under the
 * pattern (27px, 53px where it wraps) and about eight pattern rows. Measured in the page 2026-12-28 with Duty
 * Cycle, 16 channels. Never under 14rem, so a short window still gets a panel, which then scrolls inside.
 */
export const BOTTOM_PANEL_MAX_HEIGHT = 'max-h-[max(14rem,calc(100cqh-17rem))]';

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
