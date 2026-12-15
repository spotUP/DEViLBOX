/**
 * One dock zone around a view's centre (plan thoughts/shared/plans/2026-12-15-panel-docking.md, section 3, phase 2).
 *
 * Holds one `zone:<zone>:<id>` DockSlot cell per panel docked here (stacked in a column by index, top to bottom;
 * a VerticalResizeHandle between two cells sizes `stackSizes[id]` of the upper one, the last cell takes the rest),
 * plus one VerticalResizeHandle on the edge facing the centre that sizes `zoneSizes[zone]`. An empty
 * zone renders nothing, except a drop target while a panel allowed here is dragged.
 *
 * The view marks its frame with `data-dock-frame` and its centre with `data-dock-center`; the resize clamp keeps
 * the centre at EDITOR_MIN_WIDTH (240 px) in both directions, as the side-panel resize does.
 */
import React, { useRef } from 'react';
import type { MainView } from '@stores/uiViews';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { useDockLayoutStore } from '@stores/useDockLayoutStore';
import { VerticalResizeHandle } from '@components/ui/VerticalResizeHandle';
import { EDITOR_MIN_WIDTH } from '@/lib/tracker/orderMatrixHeight';
import { isDockPanelId, isZoneAllowed, type DockPanelId, type DockZone as DockZoneName } from '@/lib/layout/dockPanels';
import { DockSlot } from './DockHost';
import { useDockHost } from './dockHostContext';
import { draggedPanel, zoneTargetId } from './dockDrag';

const ZONE_LABEL: Record<DockZoneName, string> = { left: 'Dock left', right: 'Dock right', top: 'Dock top', bottom: 'Dock bottom' };

export const DockZone: React.FC<{ zone: DockZoneName }> = ({ zone }) => {
  const view = useDockHost()?.view;
  // The zone's panel ids by stack index, as one string: a stable primitive for the selector.
  const ids = useDockLayoutStore((s) => {
    const panels = view ? s.layouts[view]?.panels ?? {} : {};
    return Object.entries(panels)
      .flatMap(([id, p]) => (p?.kind === 'dock' && p.zone === zone ? [[id, p.index] as const] : []))
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => id)
      .join(',');
  });
  const hasPanels = ids !== '';
  const size = useDockLayoutStore((s) => (view ? s.layouts[view]?.zoneSizes[zone] : undefined));
  const { active } = useDndContext();
  const dragged = draggedPanel(active?.data.current);
  const showTarget = dragged !== null && isZoneAllowed(dragged, zone);
  const boxRef = useRef<HTMLDivElement>(null);

  if (!view || (!hasPanels && !showTarget)) return null;

  const side = zone === 'left' || zone === 'right';
  const target = <ZoneTarget zone={zone} overlay={hasPanels} side={side} />;
  if (!hasPanels) return target;

  const handle = (
    <VerticalResizeHandle
      axis={side ? 'x' : 'y'}
      height={size ?? 0}
      panelRef={boxRef}
      growsUpward={zone === 'right' || zone === 'bottom'}
      label={`Resize the ${zone} dock`}
      onResize={(px, el) => {
        const box = boxRef.current;
        const centre = el.closest('[data-dock-frame]')?.querySelector<HTMLElement>('[data-dock-center]');
        const own = side ? box?.offsetWidth : box?.offsetHeight;
        const free = side ? centre?.offsetWidth : centre?.offsetHeight;
        // Measured layout only (a zero box means no layout yet): the centre keeps EDITOR_MIN_WIDTH.
        const max = own && free ? own + free - EDITOR_MIN_WIDTH : Infinity;
        useDockLayoutStore.getState().setZoneSize(view, zone, Math.min(px, Math.max(own ?? 0, max)));
      }}
      onReset={() => useDockLayoutStore.getState().setZoneSize(view, zone, null)}
    />
  );
  const before = zone === 'right' || zone === 'bottom';

  return (
    <div className={`relative flex shrink-0 ${side ? 'flex-row min-h-0' : 'flex-col min-w-0'}`} data-dock-zone={zone}>
      {before && handle}
      <div ref={boxRef} style={side ? { width: size } : { height: size }}
        className={`flex flex-col overflow-hidden bg-dark-bg ${side ? 'min-h-0' : 'min-w-0'}`}>
        {ids.split(',').filter(isDockPanelId).map((id, i, all) => (
          <StackCell key={id} view={view} zone={zone} id={id} last={i === all.length - 1} />
        ))}
      </div>
      {!before && handle}
      {showTarget && target}
    </div>
  );
};

const StackCell: React.FC<{ view: MainView; zone: DockZoneName; id: DockPanelId; last: boolean }> = ({ view, zone, id, last }) => {
  const size = useDockLayoutStore((s) => s.layouts[view]?.stackSizes[id]);
  const cellRef = useRef<HTMLDivElement>(null);
  const slot = <DockSlot slot={`zone:${zone}:${id}`} className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden" />;
  if (last) return <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">{slot}</div>;
  return (
    <>
      <div ref={cellRef} style={size !== undefined ? { height: size } : undefined}
        className={`${size !== undefined ? 'shrink-0' : 'flex-1'} min-h-0 min-w-0 flex flex-col overflow-hidden`}>
        {slot}
      </div>
      <VerticalResizeHandle
        axis="y"
        height={size ?? 0}
        panelRef={cellRef}
        label="Resize the stacked panels"
        onResize={(px) => useDockLayoutStore.getState().setStackSize(view, id, px)}
        onReset={() => useDockLayoutStore.getState().setStackSize(view, id, null)}
      />
    </>
  );
};

const ZoneTarget: React.FC<{ zone: DockZoneName; overlay: boolean; side: boolean }> = ({ zone, overlay, side }) => {
  const { setNodeRef, isOver } = useDroppable({ id: zoneTargetId(zone) });
  const box = overlay ? 'absolute inset-0 z-40' : side ? 'shrink-0 w-8 self-stretch' : 'shrink-0 h-8';
  return (
    <div ref={setNodeRef} data-dock-target={zoneTargetId(zone)}
      className={`${box} flex items-center justify-center border border-accent-primary/50 ${isOver ? 'bg-accent-primary/20' : 'bg-accent-primary/10'}`}>
      <span className={`text-[9px] font-mono text-accent-primary ${side ? '[writing-mode:vertical-rl]' : ''}`}>{ZONE_LABEL[zone]}</span>
    </div>
  );
};
