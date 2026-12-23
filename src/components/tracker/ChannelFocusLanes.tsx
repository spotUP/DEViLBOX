/**
 * Channel focus (owner 2026-12-23): one channel stays at the left edge of the pattern editor and
 * its automation lanes fill the rest as wide columns, on the same rows as the notes, time running
 * down. The other channels are hidden by width only (PatternEditorCanvas): the song's channels and
 * their order are not touched. Escape returns to all channels (useGlobalKeyboardHandler).
 *
 * Editing a lane here:
 *  - click an empty place: a point. Keep the button down and drag: the point's two handles come out.
 *  - drag a point: it moves. Alt + drag a point: its two handles are pulled out again, in one line.
 *  - drag a handle: the curve bends, the other handle follows in one line. With Alt the handles
 *    break into a corner and stay broken.
 *  - double-click a point or a handle: it is removed. Right-click: the lane menu.
 * A lane with handles is a Bezier lane (types/automation.ts): what is drawn here is the value that
 * plays and exports. The strip at the top puts a preset shape on the selected rows of the chosen
 * lane, or on the whole lane when no rows are selected.
 *
 * The rows follow the grid from its RAF loop through two CSS variables (writeFocusRows); React
 * never writes them, so a re-render cannot snap the rows back to an old place.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { useAutomationStore } from '@stores';
import { useCursorStore } from '@stores/useCursorStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import type { PointHandles } from '@stores/useAutomationStore';
import { bezierControls, type AutomationCurve, type AutomationPoint, type AutomationPreset } from '@typedefs/automation';
import { makeLaneEvaluator, laneSampleRows, lanePathD } from '@/lib/automation/lanePath';
import { laneColor } from '@/lib/automation/laneColors';
import { laneLabel } from '@/lib/automation/laneNames';
import { laneSteps } from '@/lib/automation/laneSteps';
import { Button } from '@components/ui/Button';
import { useLaneEditing, writeLaneRow } from './useLaneEditing';

/** Narrowest a lane column gets; more lanes than fit scroll sideways. */
export const FOCUS_LANE_MIN_PX = 180;
/** Room left and right of a lane's value range, so a point at 0 or 1 is not cut by the column edge. */
const LANE_PAD_PX = 10;
/** Width of the lane drawing in its own units; the drawing is stretched over the column. */
const VIEW_W = 1000;
/** A press that moves less than this is a click, not a drag (pixels). */
const DRAG_START_PX = 3;
const POINT_PX = 9;
const HANDLE_PX = 7;

/** Move the rows and the lit row of the focus view; called by the grid's RAF loop. Writes only on change. */
export function writeFocusRows(el: HTMLElement | null, rowsTop: number, litTop: number): void {
  if (!el) return;
  const key = `${rowsTop}/${litTop}`;
  if (el.dataset.rows === key) return;
  el.dataset.rows = key;
  el.style.setProperty('--focus-rows-top', `${rowsTop}px`);
  el.style.setProperty('--focus-lit-top', `${litTop}px`);
}

/**
 * What is under a pointer in a lane `rect` whose row 0 starts at rect.top: the row of the cell,
 * the exact place between rows (a row's value sits at the middle of its cell) and the 0..1 value.
 */
export function focusPointer(
  clientX: number, clientY: number, rect: { left: number; top: number; width: number }, rowHeight: number,
): { row: number; rowAt: number; value: number } {
  const y = (clientY - rect.top) / rowHeight;
  return { row: Math.floor(y), rowAt: y - 0.5, value: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) };
}

/** Both handles of `point` pulled out in one line towards a pointer at (rowAt, value). */
export function pulledHandles(point: AutomationPoint, rowAt: number, value: number): PointHandles {
  const d = { row: rowAt - point.row, value: value - point.value };
  const back = { row: -d.row, value: -d.value };
  // The handle that points down the pattern is the outgoing one, whichever way the pointer went.
  return d.row >= 0 ? { handleOut: d, handleIn: back, corner: false } : { handleIn: d, handleOut: back, corner: false };
}

/**
 * One handle of `point` dragged to (rowAt, value). It never points back in time. The other handle
 * follows in one line, unless the point is a corner or `breakCorner` (Alt) makes it one.
 */
export function draggedHandle(
  point: AutomationPoint, side: 'in' | 'out', rowAt: number, value: number, breakCorner: boolean,
): PointHandles {
  const row = side === 'out' ? Math.max(0, rowAt - point.row) : Math.min(0, rowAt - point.row);
  const moved = { row, value: value - point.value };
  const own: PointHandles = side === 'out' ? { handleOut: moved } : { handleIn: moved };
  if (breakCorner) return { ...own, corner: true };
  if (point.corner) return own;
  const other = { row: -moved.row || 0, value: -moved.value };
  return side === 'out' ? { ...own, handleIn: other } : { ...own, handleOut: other };
}

/** The rows a preset goes on: the selected rows, or the whole lane when nothing is selected. */
export function presetRows(selection: { startRow: number; endRow: number } | null, patternLength: number): [number, number] {
  if (!selection) return [0, patternLength - 1];
  const last = patternLength - 1;
  return [Math.max(0, Math.min(last, Math.min(selection.startRow, selection.endRow))), Math.max(0, Math.min(last, Math.max(selection.startRow, selection.endRow)))];
}

const curveOf = (id: string): AutomationCurve | undefined => useAutomationStore.getState().curves.find((c) => c.id === id);

/** Run `onMove` while the pointer is down; one undo step for the whole gesture, from `before`, when it changed a curve. */
function dragGesture(e: React.PointerEvent, onMove: (ev: PointerEvent) => void, before = useAutomationStore.getState().curves): void {
  const end = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
    const after = useAutomationStore.getState().curves;
    if (after !== before) useHistoryStore.getState().pushCurvesAction('Edit automation curve', before, after);
  };
  e.preventDefault();
  e.stopPropagation();
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
}

interface FocusLaneProps {
  curve: AutomationCurve;
  patternLength: number;
  rowHeight: number;
  chosen: boolean;
}

const FocusLane: React.FC<FocusLaneProps> = React.memo(({ curve, patternLength, rowHeight, chosen }) => {
  const areaRef = useRef<HTMLDivElement>(null);
  const { openMenu, menuElement } = useLaneEditing({ containerRef: areaRef, rowHeight, patternLength });
  const height = patternLength * rowHeight;
  const color = laneColor(curve.parameter);
  const stepped = !!laneSteps(curve.parameter);
  const points = curve.points;

  const at = makeLaneEvaluator(points, curve.mode);
  const rows = laneSampleRows(points, patternLength, curve.mode);
  const path = lanePathD(rows, rows.map((r) => (at(r) ?? 0) * VIEW_W), rowHeight, height);
  const yOf = (row: number) => (row + 0.5) * rowHeight;

  const pointerAt = (ev: { clientX: number; clientY: number }) => {
    const rect = areaRef.current?.getBoundingClientRect();
    return rect ? focusPointer(ev.clientX, ev.clientY, rect, rowHeight) : null;
  };
  const choose = () => useAutomationStore.getState().setSelectedCurve(curve.id);

  /** Pull both handles of the point on `row` out to the pointer, once the pointer has left the press place. */
  const pullFrom = (e: React.PointerEvent, row: number, before = useAutomationStore.getState().curves) => {
    const x0 = e.clientX;
    const y0 = e.clientY;
    let pulling = false;
    dragGesture(e, (ev) => {
      if (stepped) return;
      if (!pulling && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_START_PX) return;
      pulling = true;
      const p = pointerAt(ev);
      const point = curveOf(curve.id)?.points.find((q) => q.row === row);
      if (p && point) useAutomationStore.getState().setPointHandles(curve.id, row, pulledHandles(point, p.rowAt, p.value));
    }, before);
  };

  const onAreaDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    choose();
    const p = pointerAt(e);
    if (!p || p.row < 0 || p.row >= patternLength) return;
    const before = useAutomationStore.getState().curves;
    writeLaneRow(curve.id, p.row, p.value);
    pullFrom(e, p.row, before);
  };

  const onPointDown = (e: React.PointerEvent, row: number) => {
    if (e.button !== 0) return;
    choose();
    if (e.altKey) { pullFrom(e, row); return; }
    let held = row;
    dragGesture(e, (ev) => {
      const p = pointerAt(ev);
      if (!p) return;
      const to = Math.max(0, Math.min(patternLength - 1, p.row));
      useAutomationStore.getState().movePoint(curve.id, held, to, p.value);
      if (curveOf(curve.id)?.points.some((q) => q.row === to)) held = to;
    });
  };

  const onHandleDown = (e: React.PointerEvent, row: number, side: 'in' | 'out') => {
    if (e.button !== 0) return;
    choose();
    dragGesture(e, (ev) => {
      const p = pointerAt(ev);
      const point = curveOf(curve.id)?.points.find((q) => q.row === row);
      if (p && point) useAutomationStore.getState().setPointHandles(curve.id, row, draggedHandle(point, side, p.rowAt, p.value, ev.altKey));
    });
  };

  const removeWithUndo = (description: string, edit: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    const before = useAutomationStore.getState().curves;
    edit();
    const after = useAutomationStore.getState().curves;
    if (after !== before) useHistoryStore.getState().pushCurvesAction(description, before, after);
  };

  // Handles as drawn: held inside their segment, the same places the played curve uses (bezierControls).
  const handles: { key: string; row: number; side: 'in' | 'out'; from: AutomationPoint; x: number; y: number }[] = [];
  if (curve.mode === 'bezier') {
    for (let i = 0; i < points.length - 1; i++) {
      const c = bezierControls(points[i], points[i + 1]);
      if (points[i].handleOut) handles.push({ key: `${points[i].row}o`, row: points[i].row, side: 'out', from: points[i], x: c.out.value, y: yOf(c.out.row) });
      if (points[i + 1].handleIn) handles.push({ key: `${points[i + 1].row}i`, row: points[i + 1].row, side: 'in', from: points[i + 1], x: c.in.value, y: yOf(c.in.row) });
    }
  }

  return (
    <div
      data-focus-lane={curve.parameter}
      title={laneLabel(curve.parameter)}
      className={`relative h-full flex-1 border-r border-dark-border ${chosen ? 'bg-dark-bgSecondary' : ''}`}
      style={{ minWidth: FOCUS_LANE_MIN_PX }}
      onContextMenu={(e) => { choose(); openMenu(e, curve.id); }}
    >
      <div
        ref={areaRef}
        className="absolute top-0 bottom-0"
        style={{ left: LANE_PAD_PX, right: LANE_PAD_PX, cursor: 'crosshair', touchAction: 'none' }}
        onPointerDown={onAreaDown}
      >
        <svg width="100%" height={height} viewBox={`0 0 ${VIEW_W} ${height}`} preserveAspectRatio="none" className="absolute inset-0 overflow-visible pointer-events-none">
          <path d={path.fill} fill={color} fillOpacity={0.13} />
          <path d={path.line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          {handles.map((h) => (
            <line key={h.key} x1={h.from.value * VIEW_W} y1={yOf(h.from.row)} x2={h.x * VIEW_W} y2={h.y} stroke={color} strokeWidth={1} strokeOpacity={0.7} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {handles.map((h) => (
          <div
            key={h.key}
            data-focus-handle={h.side}
            className="absolute rounded-full bg-dark-bg"
            style={{ left: `${h.x * 100}%`, top: h.y, width: HANDLE_PX, height: HANDLE_PX, marginLeft: -HANDLE_PX / 2, marginTop: -HANDLE_PX / 2, border: `1px solid ${color}`, cursor: 'grab' }}
            onPointerDown={(e) => onHandleDown(e, h.row, h.side)}
            onDoubleClick={removeWithUndo('Remove curve handle', () => useAutomationStore.getState().setPointHandles(curve.id, h.row, h.side === 'in' ? { handleIn: null } : { handleOut: null }))}
          />
        ))}
        {points.map((p) => (p.row < 0 || p.row >= patternLength ? null : (
          <div
            key={p.row}
            data-focus-point={p.row}
            className="absolute"
            style={{ left: `${p.value * 100}%`, top: yOf(p.row), width: POINT_PX, height: POINT_PX, marginLeft: -POINT_PX / 2, marginTop: -POINT_PX / 2, backgroundColor: color, cursor: 'move' }}
            onPointerDown={(e) => onPointDown(e, p.row)}
            onDoubleClick={removeWithUndo('Remove automation point', () => useAutomationStore.getState().removePoint(curve.id, p.row))}
          />
        )))}
      </div>
      {menuElement}
    </div>
  );
});
FocusLane.displayName = 'FocusLane';

/** A preset as a small drawing: its points over the 64 rows it was drawn for, time running to the right. */
const PresetDrawing: React.FC<{ preset: AutomationPreset }> = ({ preset }) => (
  <svg width={26} height={14} viewBox="0 0 63 1" preserveAspectRatio="none" aria-hidden="true">
    <polyline
      points={preset.points.map((p) => `${p.row},${(1 - p.value).toFixed(3)}`).join(' ')}
      fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
    />
  </svg>
);

export interface ChannelFocusLanesProps {
  patternId: string;
  patternLength: number;
  rowHeight: number;
  /** The focused channel, as the automation store numbers channels. */
  channelIndex: number;
  /** Right edge of the focused channel in the pattern container (px). */
  left: number;
  /** Where row 0 and the lit row are now (container px); from then on the grid's RAF loop moves them. */
  rowsTop: number;
  litTop: number;
  /** The grid's RAF loop writes the row position to this element (writeFocusRows). */
  rowsRef: React.RefObject<HTMLDivElement | null>;
}

export const ChannelFocusLanes: React.FC<ChannelFocusLanesProps> = ({ patternId, patternLength, rowHeight, channelIndex, left, rowsTop, litTop, rowsRef }) => {
  const curves = useAutomationStore((s) => s.curves);
  const selectedCurveId = useAutomationStore((s) => s.selectedCurveId);
  const presets = useAutomationStore((s) => s.presets);
  const lanes = curves.filter((c) => c.patternId === patternId && c.channelIndex === channelIndex);
  const chosen = lanes.find((c) => c.id === selectedCurveId) ?? lanes[0];

  useLayoutEffect(() => { writeFocusRows(rowsRef.current, rowsTop, litTop); }, [rowsRef, rowsTop, litTop]);

  const putPreset = (preset: AutomationPreset) => {
    if (!chosen) return;
    const store = useAutomationStore.getState();
    const before = store.curves;
    const [from, to] = presetRows(useCursorStore.getState().selection, patternLength);
    store.applyPresetToRows(chosen.id, preset, from, to);
    useHistoryStore.getState().pushCurvesAction(`Preset curve: ${preset.name}`, before, useAutomationStore.getState().curves);
  };

  return (
    <div
      ref={rowsRef}
      data-channel-focus={channelIndex}
      data-automation-lane
      className="absolute top-0 right-0 bottom-0 overflow-hidden bg-dark-bg border-l border-dark-border"
      style={{ left, zIndex: 6 }}
    >
      <div className="absolute inset-0 overflow-x-auto overflow-y-hidden">
        <div className="relative h-full" style={{ minWidth: lanes.length * FOCUS_LANE_MIN_PX }}>
          <div className="absolute left-0 right-0 pointer-events-none bg-accent-primary/15" style={{ top: 'var(--focus-lit-top)', height: rowHeight }} />
          <div className="absolute left-0 right-0 flex" style={{ top: 'var(--focus-rows-top)', height: patternLength * rowHeight }}>
            {lanes.map((c) => (
              <FocusLane key={c.id} curve={c} patternLength={patternLength} rowHeight={rowHeight} chosen={lanes.length > 1 && c.id === chosen?.id} />
            ))}
          </div>
        </div>
      </div>
      {lanes.length > 0 && (
        <div data-focus-presets className="absolute top-0 left-0 right-0 flex items-center gap-1 overflow-x-auto bg-dark-bgSecondary border-b border-dark-border px-1 py-0.5">
          {presets.map((preset) => (
            <Button key={preset.id} variant="ghost" size="icon" className="flex-shrink-0 px-1 py-0.5 text-text-secondary" title={preset.name} aria-label={preset.name} onClick={() => putPreset(preset)}>
              <PresetDrawing preset={preset} />
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
