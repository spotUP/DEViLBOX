/**
 * The shared parts of the tracker's bottom panels (Mixer, Dub Deck, knob bank).
 * One of them is open at a time (useUIStore.bottomPanel); each draws this title
 * and this close button, so the three read as one system.
 */
import React from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { useUIStore, type BottomPanelId } from '@stores/useUIStore';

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
