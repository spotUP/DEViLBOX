/**
 * The Select tool of the bar editor: drag over rows to select their points, drag a point to move it with the rest of the
 * selection, Shift to add or take away, Delete to remove. In a smooth lane one selected point has two handles that bend the
 * curve. One undo step per drag. Arithmetic: lib/automation/lanePoints.ts.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAutomationStore } from '@stores';
import { useHistoryStore } from '@stores/useHistoryStore';
import type { AutomationCurve, AutomationPoint } from '@typedefs/automation';
import { bendPoint, handlePositions, isSmoothed, movePoints, pointRowsBetween, smoothPoints, type HandleSide } from '@/lib/automation/lanePoints';

/** How far from a point a press still takes hold of it: a mouse, a finger. */
const REACH = { mouse: 10, touch: 22 };

interface Drag {
  curveId: string;
  /** Where the press was; for a move the value of the point under it, so that value steps apply to the point. */
  row: number; value: number; x: number;
  grabbed: AutomationPoint | null;
  /** Set when the press took a handle of `grabbed`, not the point itself. */
  handle: HandleSide | null;
  rows: Set<number>;
  points: AutomationPoint[];
  smooth: boolean;
  before: AutomationCurve[];
}

export function useLanePoints(opts: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  points: readonly AutomationPoint[];
  rowHeight: number; gutter: number; patternLength: number;
  snapValue?: (value: number) => number;
}) {
  const latest = useRef(opts);
  useEffect(() => { latest.current = opts; });
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [band, setBand] = useState<[number, number] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Rows another tool, an undo or a shape took the point from are no longer selected.
  const rows = useMemo(() => new Set(opts.points.filter((p) => selected.has(p.row)).map((p) => p.row)), [opts.points, selected]);

  /** Row (with its fraction), value and width of the bars under a pointer. The bars span gutter + 1 .. width - 1. */
  const under = useCallback((e: { clientX: number; clientY: number }) => {
    const { containerRef, rowHeight, gutter } = latest.current;
    const rect = containerRef.current!.getBoundingClientRect();
    const span = Math.max(1, rect.width - gutter - 2);
    return { row: (e.clientY - rect.top) / rowHeight, value: (e.clientX - rect.left - gutter - 1) / span, span };
  }, []);

  const begin = useCallback((e: React.PointerEvent, curve: AutomationCurve) => {
    if (!latest.current.containerRef.current) return;
    e.preventDefault();
    latest.current.containerRef.current.focus({ preventScroll: true });
    const { rowHeight } = latest.current;
    const at = under(e);
    const reach = e.pointerType === 'touch' ? REACH.touch : REACH.mouse;
    const away = (p: { row: number; value: number }) => Math.hypot((p.value - at.value) * at.span, (p.row + 0.5 - at.row) * rowHeight);
    const grabbed = curve.points.reduce<AutomationPoint | null>((best, p) => (away(p) <= reach && (!best || away(p) < away(best)) ? p : best), null);
    const only = curve.mode === 'bezier' && rows.size === 1 && !e.shiftKey ? curve.points.find((p) => rows.has(p.row)) : undefined;
    if (only) {
      // The nearest thing under the press wins; a handle on top of its point is taken first, so it can be pulled out.
      const [side, handle] = (Object.entries(handlePositions(curve.points, only.row)) as [HandleSide, { row: number; value: number }][])
        .sort((a, b) => away(a[1]) - away(b[1]))[0] ?? [];
      if (side && handle && away(handle) <= reach && (!grabbed || away(handle) <= away(grabbed))) {
        setDrag({
          curveId: curve.id, row: Math.floor(at.row), value: at.value, x: e.clientX, grabbed: only, handle: side, rows: new Set(rows),
          points: curve.points, smooth: false, before: useAutomationStore.getState().curves,
        });
        return;
      }
    }
    const adding = e.shiftKey;
    let next = new Set(adding ? rows : []);
    if (grabbed) {
      if (adding && rows.has(grabbed.row)) { next.delete(grabbed.row); setSelected(next); return; }
      next = rows.has(grabbed.row) ? new Set(rows) : next.add(grabbed.row);
    }
    setSelected(next);
    const row = Math.floor(at.row);
    if (!grabbed) setBand([row, row]);
    setDrag({
      curveId: curve.id, row, value: at.value, x: e.clientX, grabbed, handle: null, rows: next, points: curve.points,
      smooth: curve.mode === 'bezier' && isSmoothed(curve.points), before: useAutomationStore.getState().curves,
    });
  }, [rows, under]);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      if (!latest.current.containerRef.current) return;
      const at = under(e);
      const row = Math.floor(at.row);
      if (!drag.grabbed) {
        setBand([drag.row, row]);
        // A press that has not left its spot selects nothing; a drag takes every point of the rows passed.
        if (row !== drag.row || Math.abs(e.clientX - drag.x) > 3) setSelected(new Set([...drag.rows, ...pointRowsBetween(drag.points, drag.row, row)]));
        return;
      }
      if (drag.handle) {
        const bent = bendPoint(drag.points, drag.grabbed.row, drag.handle, { row: at.row - 0.5, value: at.value });
        useAutomationStore.getState().setPointHandles(drag.curveId, drag.grabbed.row, bent);
        return;
      }
      const { patternLength, snapValue } = latest.current;
      const raw = drag.grabbed.value + (at.value - drag.value);
      const by = (e.clientX === drag.x ? drag.grabbed.value : snapValue?.(Math.min(1, Math.max(0, raw))) ?? raw) - drag.grabbed.value;
      const moved = movePoints(drag.points, drag.rows, row - drag.row, by, patternLength);
      useAutomationStore.getState().updateCurve(drag.curveId, { points: drag.smooth ? smoothPoints(moved.points) : moved.points });
      setSelected(moved.rows);
    };
    const up = () => {
      setDrag(null);
      setBand(null);
      const after = useAutomationStore.getState().curves;
      if (after !== drag.before) useHistoryStore.getState().pushCurvesAction(drag.handle ? 'Bend Automation' : 'Move Automation Points', drag.before, after);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
    };
  }, [drag, under]);

  const clear = useCallback(() => setSelected(new Set()), []);
  return { rows, band, begin, clear };
}
