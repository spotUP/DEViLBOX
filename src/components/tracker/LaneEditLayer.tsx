/**
 * The DOM of the automation lanes in the pattern view. The closed lanes are stripes of bars drawn
 * by the pattern grid renderers (engine/renderer/laneRects.ts); here are only
 *  - LaneEditLayer: the one open lane (useAutomationStore.editingLane). A channel's lane opens to
 *    a wider lane of bars over what is to its right, with Paint, Ramp and Erase; the song lane is
 *    the same bars on its own column, and
 *  - LaneHoverTag: the name and value tag at the pointer over a stripe; a press on a stripe opens it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAutomationStore, useTrackerStore } from '@stores';
import { LANE_OPEN_W, LANE_STRIPE_W, laneBarRect } from '@engine/renderer/laneRects';
import { laneBarData, stripeParameters } from '@/lib/automation/laneBars';
import { getAutomatableParamsForChannel } from '@hooks/useChannelAutomationParams';
import { channelLaneInfo } from '@/lib/automation/laneSnapshot';
import { laneColor } from '@/lib/automation/laneColors';
import { laneLabel, laneValueText } from '@/lib/automation/laneNames';
import type { MenuItemType } from '@components/common/ContextMenu';
import { useLaneEditing, type LaneTool } from './useLaneEditing';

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

/** Width the bars are laid out in when the lane stretches over its box (`width` not given): places are then percent of the box. */
const STRETCH_W = 1000;

/** The bars of a lane as DOM, one per row, rows down: the open lane, the channel focus view and the macro lanes draw these. */
export const LaneBars: React.FC<{
  data: { bars: Float32Array; kinds: Uint8Array };
  rowHeight: number;
  color: string;
  /** Width of the lane in pixels; without it the bars stretch over the box. */
  width?: number;
  /** Shift of the bars in pixels (the open lane's border). */
  offset?: number;
}> = ({ data, rowHeight, color, width, offset = 0 }) => (
  <>
    {Array.from(data.bars, (value, row) => {
      const b = laneBarRect(value, data.kinds[row], width ?? STRETCH_W, rowHeight);
      const across = width === undefined ? { left: `${b.x / (STRETCH_W / 100)}%`, width: `${b.w / (STRETCH_W / 100)}%` } : { left: b.x + offset, width: b.w };
      return <div key={row} data-lane-bar={data.kinds[row]} style={{ position: 'absolute', pointerEvents: 'none', ...across, top: row * rowHeight + b.y, height: b.h, backgroundColor: color, opacity: b.alpha }} />;
    })}
  </>
);

/** The tool of a lane of bars: Paint unless the lane menu says otherwise; Shift draws a ramp and Alt erases with any tool. */
export function useLaneTool(): { toolFor: (e: { shiftKey: boolean; altKey: boolean }) => LaneTool; menuStart: MenuItemType[] } {
  const [tool, setTool] = useState<LaneTool>('paint');
  const menuStart = useMemo<MenuItemType[]>(() => [
    { id: 'tool', label: 'Tool', submenu: TOOLS.map((t) => ({ id: `tool-${t.id}`, label: t.label, radio: true, checked: t.id === tool, onClick: () => setTool(t.id) })) },
    { type: 'divider' as const },
  ], [tool]);
  return { toolFor: (e) => (e.shiftKey ? 'ramp' : e.altKey ? 'erase' : tool), menuStart };
}

// shortcut: rows are placed at one height; a column with rows of unequal height (rowTops) has no lanes yet.
export const LaneEditLayer: React.FC<LaneEditLayerProps> = ({ patternId, patternLength, rowHeight, channelIndex, parameter, left, width }) => {
  const curve = useAutomationStore((s) => s.curves.find((c) => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter));
  const containerRef = useRef<HTMLDivElement>(null);
  // A channel's lane lies over its neighbours and closes on a press outside; the song lane has its own column and stays open.
  const overlay = channelIndex >= 0;
  const { toolFor, menuStart } = useLaneTool();
  const { beginDraw, openMenu, menuElement } = useLaneEditing({ containerRef, rowHeight, patternLength, menuStart });
  const gone = !curve || width <= 2;
  const data = useMemo(() => (curve ? laneBarData(curve.points, curve.mode, patternLength) : null), [curve, patternLength]);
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
      if (!overlay || menuOpen || target?.closest('[data-lane-edit], [data-lane-readout]')) return;
      end();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress);
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onPress); };
  }, [gone, overlay, menuOpen]);

  if (gone || !data) return null;
  const color = laneColor(parameter);
  return (
    <div
      ref={containerRef}
      data-automation-lane
      data-lane-edit={parameter}
      className="bg-dark-bgTertiary border-l border-r border-dark-borderLight"
      style={{ position: 'absolute', boxSizing: 'border-box', left, top: 0, width, height: patternLength * rowHeight, cursor: 'crosshair', pointerEvents: 'auto', touchAction: 'none' }}
      // laneValueAt maps x in [1, width - 1] to 0..1, the span the bars are drawn in.
      onPointerDown={(e) => beginDraw(e, curve, 0, 0, width, toolFor(e))}
      onContextMenu={(e) => openMenu(e, curve.id)}
    >
      <LaneBars data={data} rowHeight={rowHeight} color={color} width={width} offset={-1} />
      {menuElement}
    </div>
  );
};

/**
 * The stripe of a channel under x (pixels from the channel's left edge, canvas scale `scale`):
 * its parameter, its value on `row` (null = no points in this pattern) and whether this pattern has that lane at all.
 */
export function laneAtPointer(
  patternId: string, patternLength: number, channelIndex: number, row: number, x: number, channelWidth: number, scale = 1, knobBars = false,
): { parameter: string; value: number | null; curve: boolean } | null {
  // With the knob column as bar columns, the lanes that are a view of cells are no stripes.
  const parameters = stripeParameters(useAutomationStore.getState().curves, channelIndex, knobBars ? false : undefined);
  const index = Math.floor((x - (channelWidth - parameters.length * LANE_STRIPE_W * scale)) / (LANE_STRIPE_W * scale));
  const parameter = parameters[index];
  if (index < 0 || !parameter) return null;
  return laneOnRow(patternId, patternLength, channelIndex, row, parameter);
}

/** A lane of a channel on `row`: its value there (null = no points in this pattern) and whether this pattern has that lane at all. */
function laneOnRow(patternId: string, patternLength: number, channelIndex: number, row: number, parameter: string): { parameter: string; value: number | null; curve: boolean } {
  const a = useAutomationStore.getState();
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
  cellAt: (clientX: number, clientY: number) => { rowIndex: number; channelIndex: number; knobBar?: number } | null;
  /** Amiga Hybrid, bar view: the knob column holds one bar column per knob (`knobBar` of `cellAt`), and those lanes are no stripes. */
  knobBars?: boolean;
  /** What the bar of a knob reads on a row (namedKnobReading): the command of the row that moves it, else its value in the knob's own words. */
  describe?: (channelIndex: number, row: number, parameter: string, value: number | null) => { name: string; value: string } | null;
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
      const knob = cell.knobBar === undefined ? undefined : stripeParameters(useAutomationStore.getState().curves, ch, true)[cell.knobBar];
      if (knob) return { ch, ...laneOnRow(p.patternId, p.patternLength, ch, cell.rowIndex, knob), open: false, knob: true, row: cell.rowIndex };
      const lane = laneAtPointer(p.patternId, p.patternLength, ch, cell.rowIndex,
        e.clientX - host.getBoundingClientRect().left + p.scrollLeft - (p.channelOffsets[ch] ?? 0), p.channelWidths[ch] ?? 0, p.scale, p.knobBars);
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
      // A row with a command of this knob reads as the command does ("Slide Cutoff +1"); a held row reads the value in force ("Vowel O to U 9%").
      const words = 'knob' in lane ? propsRef.current.describe?.(lane.ch, lane.row, lane.parameter, lane.value) : null;
      if (words) return setTag({ x: e.clientX - rect.left + 12, y: e.clientY - rect.top + 14, text: `${words.name} ${words.value}` });
      setTag({ x: e.clientX - rect.left + 12, y: e.clientY - rect.top + 14, text: lane.value === null ? `${name}: ${lane.curve ? 'no points yet' : 'no lane in this pattern'}` : `${name} ${laneValueText(lane.value, lane.parameter)}` });
    };
    // A press on a closed stripe opens that lane and does nothing else: no cursor move, no selection.
    const press = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const lane = laneAt(e);
      if (!lane || lane.open) return;
      // A knob bar column is a column of the grid too: the press also puts the cursor in the knob column.
      if (!('knob' in lane)) { e.stopPropagation(); e.preventDefault(); }
      if (e.type !== 'pointerdown' || !lane.curve) return;
      const open = () => useAutomationStore.getState().setEditingLane({ channelIndex: lane.ch, parameter: lane.parameter });
      // The press on a knob bar goes on to the grid and the document: the lane opens after it, or its own "press outside" would close it at once.
      if ('knob' in lane) setTimeout(open); else open();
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

export interface KnobBarNamesProps {
  /** Bar columns per channel of the pattern (0 = none). */
  channels: number[];
  /** Left edge of a channel's knob column inside the pattern container. */
  leftOf: (channelIndex: number) => number;
  columnWidth: number;
  /** The names stay right of the row numbers. */
  clipLeft: number;
}

/** The name of its knob above each bar column of the knob column, at the top of the pattern. */
export const KnobBarNames: React.FC<KnobBarNamesProps> = ({ channels, leftOf, columnWidth, clipLeft }) => {
  const curves = useAutomationStore((s) => s.curves);
  const patternIndex = useTrackerStore((s) => s.currentPatternIndex);
  return (
    <div data-knob-bar-names className="absolute top-0 right-0 overflow-hidden pointer-events-none" style={{ left: clipLeft, height: 56, zIndex: 7 }}>
      {channels.flatMap((count, ch) => (count === 0 ? [] : stripeParameters(curves, ch, true).map((parameter, i) => {
        const name = getAutomatableParamsForChannel(ch, patternIndex).find((q) => q.key === parameter)?.name ?? laneLabel(parameter);
        return (
          <div
            key={`${ch}/${parameter}`}
            title={name}
            className="absolute top-0 min-h-[24px] overflow-hidden border-b border-dark-border bg-dark-bgSecondary px-0.5 text-center text-[9px] leading-[10px] text-text-secondary [overflow-wrap:anywhere]"
            style={{ left: leftOf(ch) + i * columnWidth - clipLeft, width: columnWidth - 2, borderTop: `2px solid ${laneColor(parameter)}` }}
          >
            {name}
          </div>
        );
      })))}
    </div>
  );
};
