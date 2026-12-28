/**
 * The window buttons of a dockable panel: move (the grip it is dragged by), pop out, hide
 * (plan thoughts/shared/plans/2026-12-15-panel-docking.md, section 3).
 *
 * Always shown and always in flow, never over the panel's content and never on hover (owner 2026-12-23: the
 * floating hover version did not work). Home placement: one group whose shape follows `homeButtons` in the dock
 * table; a panel with its own title bar renders `PanelBarButtons` in that bar and then gets no second group.
 * Moved placement: a slim header row (grip, title, "Return to its home place").
 *
 * Keyboard: focus the grip, Space picks the panel up, arrow keys cycle the drop targets, Space drops, Escape cancels.
 */
import React, { useContext, useLayoutEffect } from 'react';
import { useDndContext, useDraggable, useDroppable } from '@dnd-kit/core';
import { EyeOff, ExternalLink, GripVertical, House, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import type { DockPanelId } from '@/lib/layout/dockPanels';
import { DOCK_PANELS, homeButtons, type HomeButtons } from '@/lib/layout/dockPanels';
import { PanelControlsContext } from './dockHostContext';
import { draggedPanel, gripId, homeTargetId, type DockDragData } from './dockDrag';

export interface PanelHeaderProps {
  id: DockPanelId;
  /** The panel has a placement (it is not home). */
  moved: boolean;
  /** The panel's own bar draws the buttons (PanelBarButtons): none here while at home. */
  claimed?: boolean;
  onHome: () => void;
  /** Opens the panel in its own browser window. */
  onPopOut?: () => void;
  /** Closes the panel (a panel that is only open on demand: crate, preset browser). */
  onClose?: () => void;
  /** Hides the panel (shown again from the Panels menu). Panels with `onClose` close instead. */
  onHide?: () => void;
}

/** 20 px targets, muted on the panel's surface, primary text on hover (the Button adds the focus ring). */
const BUTTON = '!p-0 w-5 h-5 shrink-0 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary';

const Grip: React.FC<{ id: DockPanelId; className: string }> = ({ id, className }) => {
  const data: DockDragData = { panelId: id };
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: gripId(id), data });
  return (
    <Button
      variant="ghost"
      size="sm"
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-label={`Move ${DOCK_PANELS[id].title}`}
      title={`Move ${DOCK_PANELS[id].title} (drag, or Space then arrow keys)`}
      className={`${BUTTON} ${className} touch-none cursor-grab ${isDragging ? 'cursor-grabbing text-accent-primary' : ''}`}
    >
      <GripVertical size={12} />
    </Button>
  );
};

const HideButton: React.FC<{ id: DockPanelId; onHide: () => void; className: string }> = ({ id, onHide, className }) => (
  <Button variant="ghost" size="sm" onClick={onHide} title="Hide (show it again from the Panels menu)"
    aria-label={`Hide ${DOCK_PANELS[id].title}`} className={`${BUTTON} ${className}`}>
    <EyeOff size={11} />
  </Button>
);

const PopOutButton: React.FC<{ id: DockPanelId; onPopOut: () => void; className: string }> = ({ id, onPopOut, className }) => (
  <Button variant="ghost" size="sm" onClick={onPopOut} title="Pop out into its own window"
    aria-label={`Pop ${DOCK_PANELS[id].title} out into its own window`} className={`${BUTTON} ${className}`}>
    <ExternalLink size={11} />
  </Button>
);

/** Move, pop out and hide as one group in flow. */
const WindowButtons: React.FC<Pick<PanelHeaderProps, 'id' | 'onPopOut' | 'onHide'> & { className: string }> = ({ id, onPopOut, onHide, className }) => (
  <div role="group" aria-label={`${DOCK_PANELS[id].title} panel`} data-dock-buttons={id} className={`shrink-0 flex ${className}`}>
    <Grip id={id} className="w-5 h-5 shrink-0 rounded-sm" />
    {onPopOut && <PopOutButton id={id} onPopOut={onPopOut} className="" />}
    {onHide && <HideButton id={id} onHide={onHide} className="" />}
  </div>
);

/**
 * 20 px buttons plus the edge. `box-content`: the edge is added to the button room, so a look with a thicker
 * edge (pixel looks: 2 px) never pushes the last button over it; `min-h`: pixel looks make the buttons 24 px high.
 * `last:hidden`: a panel that renders nothing shows no buttons.
 */
const HOME_SHAPE: Record<HomeButtons, string> = {
  left: 'box-content w-[60px] items-start bg-dark-bgSecondary border-r border-dark-border last:hidden',
  // A side panel that is slid shut (HorizontalReveal, data-open=false) shows none either.
  column: 'box-content w-5 flex-col items-center bg-dark-bgSecondary border-r border-dark-border last:hidden [&:has(+[data-open=false])]:hidden',
  row: 'box-content min-h-5 items-center bg-dark-bgSecondary border-b border-dark-border last:hidden',
};

/**
 * The window buttons inside a panel's own title bar. Renders nothing outside a dock host and while the panel is
 * away from home (the moved header row has them).
 */
export const PanelBarButtons: React.FC = () => {
  const controls = useContext(PanelControlsContext);
  const claim = controls?.claim;
  useLayoutEffect(() => claim?.(), [claim]);
  if (!controls || controls.moved) return null;
  return <WindowButtons id={controls.id} onPopOut={controls.onPopOut} onHide={controls.onHide} className="items-center" />;
};

/**
 * Claims the window buttons and draws none: for a panel that is closed but stays mounted (the Dub Deck owns the bus
 * wiring). Without it the closed deck kept a 27px row of three buttons under the pattern, and over the open Mixer.
 */
export const ClaimPanelButtons: React.FC = () => {
  const claim = useContext(PanelControlsContext)?.claim;
  useLayoutEffect(() => claim?.(), [claim]);
  return null;
};

export const PanelHeader: React.FC<PanelHeaderProps> = ({ id, moved, claimed, onHome, onPopOut, onClose, onHide }) => {
  if (!moved) {
    if (claimed) return null;
    return <WindowButtons id={id} onPopOut={onPopOut} onHide={onHide} className={HOME_SHAPE[homeButtons(id)]} />;
  }
  return (
    <div className="flex items-center gap-1 h-5 px-1 shrink-0 bg-dark-bgSecondary border-b border-dark-border text-text-secondary">
      <Grip id={id} className="w-5 h-5 shrink-0 rounded-sm" />
      <span className="flex-1 min-w-0 truncate text-[10px] font-mono">{DOCK_PANELS[id].title}</span>
      <Button variant="ghost" size="sm" onClick={onHome} title="Return to its home place"
        aria-label={`Return ${DOCK_PANELS[id].title} to its home place`} className={BUTTON}>
        <House size={11} />
      </Button>
      {onPopOut && <PopOutButton id={id} onPopOut={onPopOut} className="" />}
      {onHide && <HideButton id={id} onHide={onHide} className="" />}
      {onClose && (
        <Button variant="ghost" size="sm" onClick={onClose} title="Close"
          aria-label={`Close ${DOCK_PANELS[id].title}`} className={BUTTON}>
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
