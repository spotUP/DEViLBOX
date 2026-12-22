/**
 * Editing an automation lane: press or drag to write points, double-click to
 * remove one, right-click for presets / clear / remove.
 *
 * Used by LaneEditLayer for a channel's lane and for the song lane alike.
 * Positions are measured against `containerRef`; the lane passes its
 * left edge, width and vertical offset within that container.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useAutomationStore } from '@stores';
import type { AutomationCurve, AutomationPreset } from '@typedefs/automation';
import { ContextMenu, type MenuItemType } from '@components/common/ContextMenu';
import { LANE_BLENDS, canBlendLane, setLaneBlend } from '@/lib/automation/laneBlend';
import { Trash2, Eraser } from 'lucide-react';

/** Row and 0..1 value under a pointer, for a lane at laneLeft/laneWidth. */
export function laneValueAt(
  clientX: number, clientY: number, container: DOMRect,
  laneLeft: number, laneWidth: number, yOffset: number, rowHeight: number,
): { row: number; value: number } {
  const row = Math.floor((clientY - container.top - yOffset) / rowHeight);
  const value = Math.max(0, Math.min(1, (clientX - container.left - laneLeft - 1) / (laneWidth - 2)));
  return { row, value };
}

/**
 * Write every row swept from `from` to `to` (inclusive of `to`, exclusive of
 * `from`, which was written last time), the value interpolated linearly so a
 * fast move or a scrolled pattern leaves no row behind.
 */
export function strokeRows(
  from: { row: number; value: number }, to: { row: number; value: number },
  patternLength: number, write: (row: number, value: number) => void,
): void {
  const span = to.row - from.row;
  if (span === 0) { if (to.row >= 0 && to.row < patternLength) write(to.row, to.value); return; }
  const dir = Math.sign(span);
  for (let r = from.row + dir; dir > 0 ? r <= to.row : r >= to.row; r += dir) {
    if (r < 0 || r >= patternLength) continue;
    write(r, from.value + (to.value - from.value) * ((r - from.row) / span));
  }
}

/**
 * Write one drawn row and drop every point inside that row's cell (row, row + 1).
 * Rides and trigger spikes record between rows; a stroke that wrote only the
 * whole row left those points beside the new one, so a sweep over a recorded
 * lane drew a zigzag between new and stale values (2026-12-06).
 */
export function writeLaneRow(curveId: string, row: number, value: number): void {
  const store = useAutomationStore.getState();
  const stale = store.curves.find((c) => c.id === curveId)?.points
    .filter((p) => p.row > row && p.row < row + 1) ?? [];
  for (const p of stale) store.removePoint(curveId, p.row);
  store.addPoint(curveId, row, value);
}

interface DragState { curveId: string; laneLeft: number; laneWidth: number; yOffset: number }

export function useLaneEditing(opts: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  rowHeight: number;
  patternLength: number;
}) {
  const { containerRef, rowHeight, patternLength } = opts;
  const removePoint = useAutomationStore((s) => s.removePoint);
  const presets = useAutomationStore((s) => s.presets);
  const applyPreset = useAutomationStore((s) => s.applyPreset);
  const clearPoints = useAutomationStore((s) => s.clearPoints);
  const removeCurve = useAutomationStore((s) => s.removeCurve);

  const [drag, setDrag] = useState<DragState | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; curveId: string } | null>(null);

  // Current-state mirror for the drag loop (docs/CONTROL_PATTERNS.md): the
  // listeners and the rAF tick read these, never a captured render value.
  const geomRef = useRef({ rowHeight, patternLength });
  geomRef.current = { rowHeight, patternLength };
  /** Last pointer position and the row/value written for it. */
  const strokeRef = useRef<{ x: number; y: number; row: number; value: number } | null>(null);

  /** Pointer down on a lane: write the point under it and start a drag. */
  const beginDraw = useCallback((
    e: React.PointerEvent, curve: AutomationCurve, laneLeft: number, yOffset: number, laneWidth: number,
  ) => {
    if (e.button !== 0) return; // primary contact only
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const { row, value } = laneValueAt(e.clientX, e.clientY, rect, laneLeft, laneWidth, yOffset, rowHeight);
    if (row < 0 || row >= patternLength) return;
    writeLaneRow(curve.id, row, value);
    strokeRef.current = { x: e.clientX, y: e.clientY, row, value };
    setDrag({ curveId: curve.id, laneLeft, laneWidth, yOffset });
  }, [containerRef, rowHeight, patternLength]);

  // Document-level move/up so a drag continues when the pointer strays
  // outside the lane and back in. `pointercancel` counts as a release: a
  // finger sends it when the browser takes the pointer away, and a lane left
  // in drag state would keep writing points.
  // A held pointer is a pen on moving paper: while playback scrolls the
  // pattern under a still pointer, every frame re-reads the row under it and
  // writes the rows that passed, not only on pointermove.
  React.useEffect(() => {
    if (!drag) return;
    const stroke = (x: number, y: number, fromScroll: boolean) => {
      const last = strokeRef.current;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!last || !rect) return;
      const { rowHeight: rh, patternLength: len } = geomRef.current;
      const at = laneValueAt(x, y, rect, drag.laneLeft, drag.laneWidth, drag.yOffset, rh);
      if (at.row === last.row && (fromScroll || at.value === last.value)) return;
      // Playback only scrolls forward; a backward jump under a still pointer
      // is a pattern switch, whose rows belong to another curve: end the stroke.
      if (fromScroll && at.row < last.row) { strokeRef.current = null; setDrag(null); return; }
      strokeRows(last, at, len, (r, v) => writeLaneRow(drag.curveId, r, v));
      strokeRef.current = { x, y, ...at };
    };
    const move = (e: PointerEvent) => stroke(e.clientX, e.clientY, false);
    let raf = requestAnimationFrame(function tick() {
      const last = strokeRef.current;
      if (last) stroke(last.x, last.y, true);
      raf = requestAnimationFrame(tick);
    });
    const up = () => { strokeRef.current = null; setDrag(null); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
    };
  }, [drag, containerRef]);

  /** Double-click: remove the point on that row, if there is one. */
  const removePointAt = useCallback((e: React.MouseEvent, curve: AutomationCurve, yOffset: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const row = Math.floor((e.clientY - rect.top - yOffset) / rowHeight);
    if (row < 0 || row >= patternLength) return;
    if (curve.points.some((p) => p.row === row)) removePoint(curve.id, row);
  }, [containerRef, rowHeight, patternLength, removePoint]);

  /** Right-click: the lane menu. */
  const openMenu = useCallback((e: React.MouseEvent, curveId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, curveId });
  }, []);

  // Presets are authored against a 64-row pattern; rescale rows to this one.
  const applyPresetScaled = useCallback((curveId: string, preset: AutomationPreset) => {
    const scale = (patternLength - 1) / 63;
    applyPreset(curveId, { ...preset, points: preset.points.map((p) => ({ ...p, row: Math.round(p.row * scale) })) });
  }, [patternLength, applyPreset]);

  const menuItems = useMemo<MenuItemType[]>(() => {
    if (!menu) return [];
    const curveId = menu.curveId;
    const curve = useAutomationStore.getState().curves.find((c) => c.id === curveId);
    return [
      {
        id: 'apply-preset',
        label: 'Apply Preset',
        submenu: presets.map((preset) => ({
          id: `preset-${preset.id}`,
          label: preset.name,
          onClick: () => applyPresetScaled(curveId, preset),
        })),
      },
      {
        id: 'blend',
        label: 'Mode',
        submenu: LANE_BLENDS.map((mode) => ({
          id: `blend-${mode.id}`,
          label: `${mode.label}${mode.id === (curve?.blend ?? 'replace') ? ' (now)' : ''}`,
          disabled: mode.id !== 'replace' && !(curve && canBlendLane(curve)),
          onClick: () => setLaneBlend(curveId, mode.id),
        })),
      },
      { type: 'divider' as const },
      { id: 'clear-points', label: 'Clear Points', icon: <Eraser size={14} />, onClick: () => clearPoints(curveId) },
      { id: 'remove-curve', label: 'Remove Lane', icon: <Trash2 size={14} />, danger: true, onClick: () => removeCurve(curveId) },
    ];
  }, [menu, presets, applyPresetScaled, clearPoints, removeCurve]);

  const menuElement = menu ? (
    <ContextMenu items={menuItems} position={{ x: menu.x, y: menu.y }} onClose={() => setMenu(null)} />
  ) : null;

  return { beginDraw, removePointAt, openMenu, menuElement };
}
