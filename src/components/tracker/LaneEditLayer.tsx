/**
 * The DOM that is left of the automation lanes in the pattern view. The lanes themselves are drawn
 * behind the notes by the pattern grid renderers (engine/renderer/laneRects.ts); here are only
 *  - LaneEditLayer: the surface and point handles of the one lane being edited (started from its
 *    name in the channel header, useAutomationStore.editingLane), and
 *  - LaneHoverTag: the name and value tag at the pointer over a lane.
 * Both use the renderer's value scale: the channel width inside LANE_INSET.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useAutomationStore, useTrackerStore } from '@stores';
import { LANE_INSET } from '@engine/renderer/laneRects';
import { getAutomatableParamsForChannel } from '@hooks/useChannelAutomationParams';
import { channelLaneInfo, laneValueAtRow } from '@/lib/automation/laneSnapshot';
import { laneColor } from '@/lib/automation/laneColors';
import { laneLabel, laneValueText } from '@/lib/automation/laneNames';
import { useLaneEditing } from './useLaneEditing';

const HANDLE = 5;
/** The pointer names a lane this close to its line (canvas pixels). */
const HOVER_REACH = 6;

export interface LaneEditLayerProps {
  patternId: string;
  patternLength: number;
  rowHeight: number;
  /** Channel index in the automation store; -1 = the song lane. */
  channelIndex: number;
  parameter: string;
  /** The channel's column inside the overlay, the same x and width the renderer draws it at. */
  left: number;
  width: number;
}

// shortcut: rows are placed at one height; a column with rows of unequal height (rowTops) has no lanes yet.
export const LaneEditLayer: React.FC<LaneEditLayerProps> = ({ patternId, patternLength, rowHeight, channelIndex, parameter, left, width }) => {
  const curve = useAutomationStore((s) => s.curves.find((c) => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter));
  const containerRef = useRef<HTMLDivElement>(null);
  const { beginDraw, removePointAt, openMenu, menuElement } = useLaneEditing({ containerRef, rowHeight, patternLength });
  const span = width - 2 * LANE_INSET - 1;
  const gone = !curve || span <= 0;

  useEffect(() => {
    const end = () => useAutomationStore.getState().setEditingLane(null);
    // The lane was removed (its menu) or its channel has no room: editing ends with it.
    if (gone) { end(); return; }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      end();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [gone]);

  if (gone) return null;
  const color = laneColor(parameter);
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

/** The drawn lane of a channel whose line is nearest to x (pixels from the channel's left edge) on `row`, within reach. */
export function laneAtPointer(
  patternId: string, patternLength: number, channelIndex: number, row: number, x: number, channelWidth: number,
): { parameter: string; value: number } | null {
  const a = useAutomationStore.getState();
  const span = channelWidth - 2 * LANE_INSET - 1;
  if (span <= 0) return null;
  let best: { parameter: string; value: number } | null = null;
  let bestDx = HOVER_REACH + 1;
  for (const l of channelLaneInfo(a.curves, a.channelLanes, patternId, channelIndex, patternLength).lanes) {
    if (!l.drawn) continue;
    const value = laneValueAtRow(l, row);
    const dx = Math.abs(LANE_INSET + value * span - x);
    if (dx < bestDx) { bestDx = dx; best = { parameter: l.parameter, value }; }
  }
  return best;
}

export interface LaneHoverTagProps {
  patternId: string;
  patternLength: number;
  /** Row and channel under a pointer (PatternEditorCanvas getCellFromCoords). */
  cellAt: (clientX: number, clientY: number) => { rowIndex: number; channelIndex: number } | null;
  channelOffsets: number[];
  channelWidths: number[];
  scrollLeft: number;
  /** The lane under the pointer changed (null = none): the renderer draws it at full strength. */
  onHover: (lane: { channelIndex: number; parameter: string } | null) => void;
}

/** Listens on its parent (the pattern container) and shows "Decay 43" at the pointer over a lane. */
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
    const move = (e: PointerEvent) => {
      const p = propsRef.current;
      // A drag (selection, lane stroke) and a finger get no tag.
      if (e.pointerType !== 'mouse' || e.buttons !== 0 || useAutomationStore.getState().editingLane) return clear();
      const cell = p.cellAt(e.clientX, e.clientY);
      const rect = host.getBoundingClientRect();
      const ch = cell?.channelIndex ?? -1;
      const lane = cell && laneAtPointer(p.patternId, p.patternLength, ch, cell.rowIndex,
        e.clientX - rect.left + p.scrollLeft - (p.channelOffsets[ch] ?? 0), p.channelWidths[ch] ?? 0);
      if (!lane) return clear();
      const key = `${ch}/${lane.parameter}`;
      if (hoverRef.current !== key) { hoverRef.current = key; p.onHover({ channelIndex: ch, parameter: lane.parameter }); }
      const t = useTrackerStore.getState();
      const name = getAutomatableParamsForChannel(ch, t.currentPatternIndex).find((q) => q.key === lane.parameter)?.name ?? laneLabel(lane.parameter);
      setTag({ x: e.clientX - rect.left + 12, y: e.clientY - rect.top + 14, text: `${name} ${laneValueText(lane.value, lane.parameter)}` });
    };
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', clear);
    return () => { host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', clear); clear(); };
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
