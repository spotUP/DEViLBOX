/**
 * The DOM of the automation lanes in the pattern view. The closed lanes are stripes of bars drawn
 * by the pattern grid renderers (engine/renderer/laneRects.ts); here are only
 *  - LaneEditLayer: the one open lane (useAutomationStore.editingLane). A channel's lane opens to
 *    a wider lane of bars over what is to its right, with Paint, Ramp and Erase; the song lane is
 *    its curve with point handles, on the renderer's value scale (the column inside LANE_INSET), and
 *  - LaneHoverTag: the name and value tag at the pointer over a stripe; a press on a stripe opens it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAutomationStore, useTrackerStore } from '@stores';
import { LANE_INSET, LANE_OPEN_W, LANE_STRIPE_W, laneBarRect } from '@engine/renderer/laneRects';
import { laneBarData, stripeParameters } from '@/lib/automation/laneBars';
import { getAutomatableParamsForChannel } from '@hooks/useChannelAutomationParams';
import { channelLaneInfo } from '@/lib/automation/laneSnapshot';
import { laneColor } from '@/lib/automation/laneColors';
import { laneLabel, laneValueText } from '@/lib/automation/laneNames';
import { useLaneEditing, type LaneTool } from './useLaneEditing';

const HANDLE = 5;

export interface LaneEditLayerProps {
  patternId: string;
  patternLength: number;
  rowHeight: number;
  /** Channel index in the automation store; -1 = the song lane. */
  channelIndex: number;
  parameter: string;
  /** The song lane: its column inside the overlay, the same x and width the renderer draws it at. A channel's lane: the box of the open lane (openLaneBox). */
  left: number;
  width: number;
}

const TOOLS: { id: LaneTool; label: string }[] = [{ id: 'paint', label: 'Paint' }, { id: 'ramp', label: 'Ramp' }, { id: 'erase', label: 'Erase' }];

/**
 * Where the open lane of a channel lies, from the channel's left edge: on its own stripe, growing
 * to the right over the next stripes or the next channel. The channel's width never depends on it.
 */
export function openLaneBox(channelWidth: number, stripes: number, index: number, scale: number): { left: number; width: number } {
  return { left: channelWidth - (stripes - index) * LANE_STRIPE_W * scale, width: Math.round(LANE_OPEN_W * scale) };
}

// shortcut: rows are placed at one height; a column with rows of unequal height (rowTops) has no lanes yet.
export const LaneEditLayer: React.FC<LaneEditLayerProps> = ({ patternId, patternLength, rowHeight, channelIndex, parameter, left, width }) => {
  const curve = useAutomationStore((s) => s.curves.find((c) => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter));
  const containerRef = useRef<HTMLDivElement>(null);
  // A channel's lane is edited as bars, one per row; the song lane keeps its curve and point handles.
  const bars = channelIndex >= 0;
  // Paint unless the menu says otherwise; Shift draws a ramp and Alt erases with any tool.
  const [tool, setTool] = useState<LaneTool>('paint');
  const menuStart = useMemo(() => (bars ? [
    { id: 'tool', label: 'Tool', submenu: TOOLS.map((t) => ({ id: `tool-${t.id}`, label: t.label, radio: true, checked: t.id === tool, onClick: () => setTool(t.id) })) },
    { type: 'divider' as const },
  ] : undefined), [bars, tool]);
  const { beginDraw, removePointAt, openMenu, menuElement } = useLaneEditing({ containerRef, rowHeight, patternLength, menuStart });
  const span = bars ? width - 2 : width - 2 * LANE_INSET - 1;
  const gone = !curve || span <= 0;
  const data = useMemo(() => (bars && curve ? laneBarData(curve.points, curve.mode, patternLength) : null), [bars, curve, patternLength]);
  const menuOpen = menuElement !== null;

  useEffect(() => {
    const end = () => useAutomationStore.getState().setEditingLane(null);
    // The lane was removed (its menu) or its channel has no room: editing ends with it.
    if (gone) { end(); return; }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      end();
    };
    // A press outside the open lane closes it. A press on another stripe changes lane (LaneHoverTag stops that press before it gets here).
    const onPress = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!bars || menuOpen || target?.closest('[data-lane-edit], [data-lane-readout]')) return;
      end();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress);
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onPress); };
  }, [gone, bars, menuOpen]);

  if (gone) return null;
  const color = laneColor(parameter);
  if (data) {
    return (
      <div
        ref={containerRef}
        data-automation-lane
        data-lane-edit={parameter}
        className="bg-dark-bgTertiary border-l border-r border-dark-borderLight"
        style={{ position: 'absolute', boxSizing: 'border-box', left, top: 0, width, height: patternLength * rowHeight, cursor: 'crosshair', pointerEvents: 'auto', touchAction: 'none' }}
        // laneValueAt maps x in [1, width - 1] to 0..1, the span the bars are drawn in.
        onPointerDown={(e) => beginDraw(e, curve, 0, 0, width, e.shiftKey ? 'ramp' : e.altKey ? 'erase' : tool)}
        onContextMenu={(e) => openMenu(e, curve.id)}
      >
        {Array.from(data.bars, (value, row) => {
          const b = laneBarRect(value, data.kinds[row], width, rowHeight);
          return <div key={row} data-lane-bar={data.kinds[row]} style={{ position: 'absolute', pointerEvents: 'none', left: b.x - 1, top: row * rowHeight + b.y, width: b.w, height: b.h, backgroundColor: color, opacity: b.alpha }} />;
        })}
        {menuElement}
      </div>
    );
  }
  return (
    <div
      ref={containerRef}
      data-automation-lane
      data-lane-edit={parameter}
      style={{ position: 'absolute', left, top: 0, width, height: patternLength * rowHeight, cursor: 'crosshair', pointerEvents: 'auto', touchAction: 'none' }}
      // laneValueAt maps x in [laneLeft + 1, laneLeft + laneWidth - 1] to 0..1: the renderer's LANE_INSET .. LANE_INSET + span.
      onPointerDown={(e) => beginDraw(e, curve, LANE_INSET - 1, 0, span + 2)}
      onDoubleClick={(e) => removePointAt(e, curve, 0)}
      onContextMenu={(e) => openMenu(e, curve.id)}
    >
      {curve.points.map((p) => (
        <div
          key={p.row}
          data-lane-handle
          style={{
            position: 'absolute', pointerEvents: 'none', width: HANDLE, height: HANDLE, backgroundColor: color,
            left: LANE_INSET + p.value * span - (HANDLE - 1) / 2,
            // A row's value sits at the middle of its cell (lanePath.ts sampleLane).
            top: (p.row + 0.5) * rowHeight - HANDLE / 2,
          }}
        />
      ))}
      {menuElement}
    </div>
  );
};

/**
 * The stripe of a channel under x (pixels from the channel's left edge, canvas scale `scale`):
 * its parameter, its value on `row` (null = no points in this pattern) and whether this pattern has that lane at all.
 */
export function laneAtPointer(
  patternId: string, patternLength: number, channelIndex: number, row: number, x: number, channelWidth: number, scale = 1,
): { parameter: string; value: number | null; curve: boolean } | null {
  const a = useAutomationStore.getState();
  const parameters = stripeParameters(a.curves, channelIndex);
  const index = Math.floor((x - (channelWidth - parameters.length * LANE_STRIPE_W * scale)) / (LANE_STRIPE_W * scale));
  const parameter = parameters[index];
  if (index < 0 || !parameter) return null;
  const lane = channelLaneInfo(a.curves, a.channelLanes, patternId, channelIndex, patternLength).lanes.find((l) => l.parameter === parameter);
  return {
    parameter, value: lane && row >= 0 && row < lane.bars.length ? lane.bars[row] : null,
    curve: a.curves.some((c) => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter),
  };
}

export interface LaneHoverTagProps {
  patternId: string;
  patternLength: number;
  /** Row and channel under a pointer (PatternEditorCanvas getCellFromCoords). */
  cellAt: (clientX: number, clientY: number) => { rowIndex: number; channelIndex: number } | null;
  channelOffsets: number[];
  channelWidths: number[];
  /** Channels that hold stripes (laneRects.ts stripedChannel); the others have no lane to point at. */
  striped: (channelIndex: number) => boolean;
  /** Pattern scale: a stripe is LANE_STRIPE_W times this wide on screen. */
  scale: number;
  scrollLeft: number;
  /** The lane under the pointer changed (null = none): the renderer draws it at full strength. */
  onHover: (lane: { channelIndex: number; parameter: string } | null) => void;
}

/** Listens on its parent (the pattern container): shows "Decay 43" at the pointer over a stripe, and a press on a stripe opens that lane. */
export const LaneHoverTag: React.FC<LaneHoverTagProps> = (props) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [tag, setTag] = useState<{ x: number; y: number; text: string } | null>(null);
  // Current-state mirror (docs/CONTROL_PATTERNS.md): the listener reads this, never a captured render value.
  const propsRef = useRef(props);
  propsRef.current = props;
  const hoverRef = useRef<string | null>(null);

  useEffect(() => {
    const host = anchorRef.current?.parentElement;
    if (!host) return;
    const clear = () => {
      if (hoverRef.current !== null) { hoverRef.current = null; propsRef.current.onHover(null); }
      setTag((t) => (t ? null : t));
    };
    /** The stripe under the pointer, or the open lane when the pointer is in it. */
    const laneAt = (e: MouseEvent) => {
      const p = propsRef.current;
      const cell = p.cellAt(e.clientX, e.clientY);
      if (!cell) return null;
      const editing = useAutomationStore.getState().editingLane;
      if (editing && e.target instanceof Element && e.target.closest('[data-lane-edit]')) {
        const lane = channelLaneInfo(useAutomationStore.getState().curves, useAutomationStore.getState().channelLanes, p.patternId, editing.channelIndex, p.patternLength)
          .lanes.find((l) => l.parameter === editing.parameter);
        return { ch: editing.channelIndex, parameter: editing.parameter, value: lane?.bars[cell.rowIndex] ?? null, curve: true, open: true };
      }
      const ch = cell.channelIndex;
      if (!p.striped(ch)) return null;
      const lane = laneAtPointer(p.patternId, p.patternLength, ch, cell.rowIndex,
        e.clientX - host.getBoundingClientRect().left + p.scrollLeft - (p.channelOffsets[ch] ?? 0), p.channelWidths[ch] ?? 0, p.scale);
      return lane && { ch, ...lane, open: false };
    };
    const move = (e: PointerEvent) => {
      // A drag (selection, lane stroke) and a finger get no tag.
      if (e.pointerType !== 'mouse' || e.buttons !== 0) return clear();
      const lane = laneAt(e);
      if (!lane) return clear();
      const rect = host.getBoundingClientRect();
      const key = `${lane.ch}/${lane.parameter}`;
      if (hoverRef.current !== key) { hoverRef.current = key; propsRef.current.onHover({ channelIndex: lane.ch, parameter: lane.parameter }); }
      const t = useTrackerStore.getState();
      const name = getAutomatableParamsForChannel(lane.ch, t.currentPatternIndex).find((q) => q.key === lane.parameter)?.name ?? laneLabel(lane.parameter);
      setTag({ x: e.clientX - rect.left + 12, y: e.clientY - rect.top + 14, text: lane.value === null ? `${name}: ${lane.curve ? 'no points yet' : 'no lane in this pattern'}` : `${name} ${laneValueText(lane.value, lane.parameter)}` });
    };
    // A press on a closed stripe opens that lane and does nothing else: no cursor move, no selection.
    const press = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const lane = laneAt(e);
      if (!lane || lane.open) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.type === 'pointerdown' && lane.curve) useAutomationStore.getState().setEditingLane({ channelIndex: lane.ch, parameter: lane.parameter });
    };
    host.addEventListener('pointerdown', press, true);
    host.addEventListener('mousedown', press, true);
    host.addEventListener('click', press, true);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', clear);
    return () => {
      host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', clear);
      host.removeEventListener('pointerdown', press, true); host.removeEventListener('mousedown', press, true); host.removeEventListener('click', press, true);
      clear();
    };
  }, []);

  return (
    <>
      <span ref={anchorRef} hidden />
      {tag && (
        <div
          data-lane-hover-tag
          className="absolute pointer-events-none whitespace-nowrap rounded border border-dark-border bg-dark-bgSecondary px-1 py-0.5 text-[10px] leading-none text-text-primary"
          style={{ left: tag.x, top: tag.y, zIndex: 6 }}
        >
          {tag.text}
        </div>
      )}
    </>
  );
};
