/**
 * Channel focus (owner 2026-12-23): one channel stays at the left edge of the pattern editor and
 * its automation lanes fill the rest as wide columns, on the same rows as the notes, time running
 * down. The other channels are hidden by width only (PatternEditorCanvas): the song's channels and
 * their order are not touched. Escape returns to all channels (useGlobalKeyboardHandler).
 *
 * A lane is horizontal bars, one per row, the same bars as the open lane of the pattern view
 * (LaneEditLayer LaneBars): the width of the column is the value scale.
 *  - press or drag: Paint, a point on every row passed. Shift + drag: Ramp. Alt + drag: Erase.
 *    The lane menu (right-click) also sets the tool.
 *  - double-click a row: its point is removed. Right-click: the lane menu.
 * A lane that is only shown keeps its points, mode and handles; a bar shows the value that plays on
 * its row. The strip at the top puts a preset shape on the selected rows of the chosen lane, or on
 * the whole lane when no rows are selected.
 *
 * The rows follow the grid from its RAF loop through two CSS variables (writeFocusRows); React
 * never writes them, so a re-render cannot snap the rows back to an old place.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { useAutomationStore } from '@stores';
import { useCursorStore } from '@stores/useCursorStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import type { AutomationCurve, AutomationPreset } from '@typedefs/automation';
import { laneBarData, erasePoints } from '@/lib/automation/laneBars';
import { laneColor } from '@/lib/automation/laneColors';
import { laneLabel } from '@/lib/automation/laneNames';
import { Button } from '@components/ui/Button';
import { useLaneEditing } from './useLaneEditing';
import { LaneBars, useLaneTool } from './LaneEditLayer';

/** Narrowest a lane column gets; more lanes than fit scroll sideways. */
export const FOCUS_LANE_MIN_PX = 180;
/** Room left and right of a lane's value range, so a bar at 0 or 1 does not touch the column edge. */
const LANE_PAD_PX = 10;
/** Move the rows and the lit row of the focus view; called by the grid's RAF loop. Writes only on change. */
export function writeFocusRows(el: HTMLElement | null, rowsTop: number, litTop: number): void {
  if (!el) return;
  const key = `${rowsTop}/${litTop}`;
  if (el.dataset.rows === key) return;
  el.dataset.rows = key;
  el.style.setProperty('--focus-rows-top', `${rowsTop}px`);
  el.style.setProperty('--focus-lit-top', `${litTop}px`);
}

/** The rows a preset goes on: the selected rows, or the whole lane when nothing is selected. */
export function presetRows(selection: { startRow: number; endRow: number } | null, patternLength: number): [number, number] {
  if (!selection) return [0, patternLength - 1];
  const last = patternLength - 1;
  return [Math.max(0, Math.min(last, Math.min(selection.startRow, selection.endRow))), Math.max(0, Math.min(last, Math.max(selection.startRow, selection.endRow)))];
}

interface FocusLaneProps {
  curve: AutomationCurve;
  patternLength: number;
  rowHeight: number;
  chosen: boolean;
}

const FocusLane: React.FC<FocusLaneProps> = React.memo(({ curve, patternLength, rowHeight, chosen }) => {
  const areaRef = useRef<HTMLDivElement>(null);
  const { toolFor, menuStart } = useLaneTool();
  const { beginDraw, openMenu, menuElement } = useLaneEditing({ containerRef: areaRef, rowHeight, patternLength, menuStart });
  const choose = () => useAutomationStore.getState().setSelectedCurve(curve.id);

  const removeRow = (e: React.MouseEvent) => {
    const rect = areaRef.current?.getBoundingClientRect();
    if (!rect) return;
    const row = Math.floor((e.clientY - rect.top) / rowHeight);
    const before = useAutomationStore.getState().curves;
    useAutomationStore.getState().updateCurve(curve.id, { points: erasePoints(curve.points, row, row) });
    const after = useAutomationStore.getState().curves;
    if (after !== before) useHistoryStore.getState().pushCurvesAction('Remove automation point', before, after);
  };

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
        onPointerDown={(e) => { choose(); beginDraw(e, curve, 0, 0, areaRef.current?.getBoundingClientRect().width ?? 0, toolFor(e)); }}
        onDoubleClick={removeRow}
      >
        <LaneBars data={laneBarData(curve.points, curve.mode, patternLength)} rowHeight={rowHeight} color={laneColor(curve.parameter)} />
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
