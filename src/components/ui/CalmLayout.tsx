/**
 * The calmer Modern Dark layout (that theme only): labelled groups, and rarely used controls behind a More button.
 * In every other theme both helpers draw their children unchanged.
 */
import React, { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useThemeStore } from '@stores/useThemeStore';
import { Button } from './Button';

/** True in the Modern Dark theme. */
export const useCalmLayout = (): boolean => useThemeStore((s) => s.currentThemeId) === 'modern';

/**
 * A labelled group of controls, one surface step above its bar.
 * `flat`: no box, for a bar that is one surface itself (groups are told apart by the bar's spacing).
 * `hideLabel`: the label is the group's accessible name only.
 */
export const CalmGroup: React.FC<{ label: string; flat?: boolean; hideLabel?: boolean; children: React.ReactNode }> = ({ label, flat, hideLabel, children }) => {
  if (!useCalmLayout()) return <>{children}</>;
  return (
    <div role="group" aria-label={label} data-calm-group={label}
      className={`flex items-center gap-1.5 shrink-0${flat ? '' : ' rounded border border-dark-border bg-dark-bgSecondary px-2 py-0.5'}`}>
      {!hideLabel && <span className="text-[10px] text-text-muted whitespace-nowrap">{label}</span>}
      {children}
    </div>
  );
};

export interface MoreControls {
  /** The More button; null outside the calm layout. */
  button: React.ReactNode;
  /** Wrap rarely used controls: shown in place while More is open. */
  wrap: (children: React.ReactNode) => React.ReactNode;
}

/**
 * One More button for one bar. The wrapped controls stay mounted and stay in their place: More only shows or hides them,
 * so each works exactly as it does in the other themes (same element, same handlers, its own popovers and effects alive).
 */
/** `variant` 'ghost': a More without a fill, for the top bar where only Menu is filled. */
export function useMoreControls(size: 'sm' | 'md' = 'md', variant: 'default' | 'ghost' = 'default'): MoreControls {
  const calm = useCalmLayout();
  const [open, setOpen] = useState(false);
  if (!calm) return { button: null, wrap: (children) => children };
  return {
    button: (
      <Button variant={variant} size={size} aria-expanded={open} className={`${variant === 'ghost' ? 'h-7 px-2 focus-visible:ring-1 focus-visible:ring-accent-primary ' : ''}${open ? 'btn-selected' : ''}`} data-more-button
        icon={<MoreHorizontal size={14} />} iconPosition="left"
        onClick={() => setOpen(!open)} title={open ? 'Hide the rarely used controls' : 'Show the rarely used controls'}>
        More
      </Button>
    ),
    wrap: (children) => <div data-more-content className={open ? 'contents' : 'hidden'}>{children}</div>,
  };
}
