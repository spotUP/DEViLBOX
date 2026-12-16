/**
 * The grip a dockable panel is dragged by (plan thoughts/shared/plans/2026-12-15-panel-docking.md, section 3).
 *
 * Home placement: a zero-size anchor before the panel with the grip on the panel's top-left corner, shown only
 * while the pointer is over the panel or the grip (or the grip has keyboard focus), so the default layout stays
 * as dense as today. Moved placement: a slim header row (grip, title, "Return to its home place") that is always
 * shown (owner decision 6).
 *
 * Keyboard: focus the grip, Space picks the panel up, arrow keys cycle the drop targets, Space drops, Escape cancels.
 */
import React from 'react';
import { useDndContext, useDraggable, useDroppable } from '@dnd-kit/core';
import { EyeOff, ExternalLink, GripVertical, House, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import type { DockPanelId } from '@/lib/layout/dockPanels';
import { DOCK_PANELS } from '@/lib/layout/dockPanels';
import { draggedPanel, gripId, homeTargetId, type DockDragData } from './dockDrag';

const Grip: React.FC<{ id: DockPanelId; className: string }> = ({ id, className }) => {
  const data: DockDragData = { panelId: id };
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: gripId(id), data });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-label={`Move ${DOCK_PANELS[id].title}`}
      title={`Move ${DOCK_PANELS[id].title} (drag, or Space then arrow keys)`}
      className={`${className} flex items-center justify-center touch-none cursor-grab text-text-muted hover:text-text-primary focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary ${isDragging ? 'cursor-grabbing text-accent-primary' : ''}`}
    >
      <GripVertical size={12} />
    </button>
  );
};

export interface PanelHeaderProps {
  id: DockPanelId;
  /** The panel has a placement (it is not home). */
  moved: boolean;
  onHome: () => void;
  /** Opens the panel in its own browser window. */
  onPopOut?: () => void;
  /** Closes the panel (a panel that is only open on demand: crate, preset browser). */
  onClose?: () => void;
  /** Hides the panel (shown again from the Panels menu). Panels with `onClose` close instead. */
  onHide?: () => void;
}

const HideButton: React.FC<{ id: DockPanelId; onHide: () => void; className: string }> = ({ id, onHide, className }) => (
  <Button variant="ghost" size="sm" onClick={onHide} title="Hide (show it again from the Panels menu)"
    aria-label={`Hide ${DOCK_PANELS[id].title}`} className={`!p-0 w-4 h-4 flex items-center justify-center ${className}`}>
    <EyeOff size={11} />
  </Button>
);

const PopOutButton: React.FC<{ id: DockPanelId; onPopOut: () => void; className: string }> = ({ id, onPopOut, className }) => (
  <Button variant="ghost" size="sm" onClick={onPopOut} title="Pop out into its own window"
    aria-label={`Pop ${DOCK_PANELS[id].title} out into its own window`} className={`!p-0 w-4 h-4 flex items-center justify-center ${className}`}>
    <ExternalLink size={11} />
  </Button>
);

export const PanelHeader: React.FC<PanelHeaderProps> = ({ id, moved, onHome, onPopOut, onClose, onHide }) => {
  if (!moved) {
    // Zero-size flex item; the grip hangs over the next sibling (the panel root) and shows while that is hovered.
    return (
      <div className="relative w-0 h-0 shrink-0 self-start z-30 [&:has(+*:hover)>button]:opacity-100" data-dock-grip-anchor={id}>
        <Grip id={id} className="absolute left-0 top-0 w-4 h-4 rounded-sm bg-dark-bgSecondary border border-dark-border opacity-0 hover:opacity-100 focus-visible:opacity-100" />
        {onPopOut && <PopOutButton id={id} onPopOut={onPopOut} className="!absolute left-4 top-0 rounded-sm !bg-dark-bgSecondary border border-dark-border opacity-0 hover:opacity-100 focus-visible:opacity-100" />}
        {onHide && <HideButton id={id} onHide={onHide} className={`!absolute ${onPopOut ? 'left-8' : 'left-4'} top-0 rounded-sm !bg-dark-bgSecondary border border-dark-border opacity-0 hover:opacity-100 focus-visible:opacity-100`} />}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1 h-5 px-1 shrink-0 bg-dark-bgSecondary border-b border-dark-border text-text-secondary">
      <Grip id={id} className="w-4 h-4" />
      <span className="flex-1 min-w-0 truncate text-[10px] font-mono">{DOCK_PANELS[id].title}</span>
      <Button variant="ghost" size="sm" onClick={onHome} title="Return to its home place"
        aria-label={`Return ${DOCK_PANELS[id].title} to its home place`} className="!p-0 w-4 h-4 flex items-center justify-center">
        <House size={11} />
      </Button>
      {onPopOut && <PopOutButton id={id} onPopOut={onPopOut} className="" />}
      {onHide && <HideButton id={id} onHide={onHide} className="" />}
      {onClose && (
        <Button variant="ghost" size="sm" onClick={onClose} title="Close"
          aria-label={`Close ${DOCK_PANELS[id].title}`} className="!p-0 w-4 h-4 flex items-center justify-center">
          <X size={11} />
        </Button>
      )}
    </div>
  );
};

/** While this panel is dragged away from home, its home place is a drop target. */
export const HomeDropTarget: React.FC<{ id: DockPanelId; moved: boolean }> = ({ id, moved }) => {
  const { active } = useDndContext();
  const show = moved && draggedPanel(active?.data.current) === id;
  return show ? <HomeTarget id={id} /> : null;
};

const HomeTarget: React.FC<{ id: DockPanelId }> = ({ id }) => {
  const { setNodeRef, isOver } = useDroppable({ id: homeTargetId(id) });
  return (
    <div ref={setNodeRef} data-dock-target={homeTargetId(id)}
      className={`shrink-0 min-w-[24px] min-h-[24px] px-1 self-stretch flex items-center justify-center border border-accent-primary/50 ${isOver ? 'bg-accent-primary/20' : 'bg-accent-primary/10'}`}>
      <span className="text-[9px] font-mono text-accent-primary">Home</span>
    </div>
  );
};
