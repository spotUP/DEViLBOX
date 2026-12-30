/**
 * AutomationBarEditor - the lane of the automation panel as horizontal bars, rows down as in the pattern: one bar per row.
 *
 * The same drawing and the same tools as the open lane of the pattern view: laneBarData and laneBarRect draw, useLaneEditing
 * writes (Paint, Ramp, Erase, one undo step per drag, right-click menu). The bars are read from the points and never written
 * back: a lane that is only opened keeps its points and its interpolation.
 *
 * Select (owner 2026-12-29: selection, smooth curves and point drag back, on the bars) shows a round handle at the end of
 * every bar that holds a point: useLanePoints.ts. Smooth stores a Bezier lane, the mode the engine plays and exports.
 */
import React, { useMemo, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { useAutomationStore } from '@stores';
import { useHistoryStore } from '@stores/useHistoryStore';
import type { AutomationCurve as AutomationCurveType, AutomationPoint } from '@typedefs/automation';
import { BAR_SET, BAR_SLIDE, laneBarRect } from '@engine/renderer/laneRects';
import { laneBarData } from '@/lib/automation/laneBars';
import { laneColor } from '@/lib/automation/laneColors';
import { laneLabel, laneValueText } from '@/lib/automation/laneNames';
import { handlePositions, isSmoothed, smoothPoints, withoutHandles } from '@/lib/automation/lanePoints';
import { useLaneEditing, type LaneTool } from '@components/tracker/useLaneEditing';
import { useLanePoints } from './useLanePoints';

interface AutomationBarEditorProps {
  curve: AutomationCurveType;
  parameter: string;
  /** The name the parameter list of the channel gives the lane; without it the lane names itself (laneLabel). */
  name?: string;
  patternLength: number;
  onChange: (curve: AutomationCurveType) => void;
}

type PresetShape = 'rampUp' | 'rampDown' | 'triangle' | 'sine' | 'saw' | 'square' | 'random' | 'sine2x' | 'sine4x' | 'staircase4' | 'staircase8' | 'reverseSaw';

type BarEditorTool = LaneTool | 'select';

const TOOLS: { id: BarEditorTool; label: string; title: string }[] = [
  { id: 'paint', label: 'Paint', title: 'Drag to set the value of every row passed' },
  { id: 'ramp', label: 'Ramp', title: 'Drag a straight ramp from press to release (Shift with any tool)' },
  { id: 'erase', label: 'Erase', title: 'Drag to take the points off the rows passed (Alt with any tool)' },
  { id: 'select', label: 'Select', title: 'Drag over rows to select their points, drag a point to move the selection, Shift to add, Delete to remove' },
];
const SHAPES: { id: PresetShape; label: string }[] = [
  { id: 'rampUp', label: 'Ramp Up' }, { id: 'rampDown', label: 'Ramp Down' }, { id: 'triangle', label: 'Triangle' }, { id: 'sine', label: 'Sine' },
  { id: 'random', label: 'Random' }, { id: 'saw', label: 'Saw' }, { id: 'reverseSaw', label: 'Reverse Saw' }, { id: 'square', label: 'Square' },
  { id: 'sine2x', label: 'Sine Twice' }, { id: 'sine4x', label: 'Sine Four Times' }, { id: 'staircase4', label: 'Four Steps' }, { id: 'staircase8', label: 'Eight Steps' },
];
const ROW_H = 14;
/** Room for the row number left of the bars. */
const GUTTER = 36;

/** The points of a shape over the whole lane, one every four rows. */
export function shapePoints(shape: PresetShape, patternLength: number): AutomationPoint[] {
  const newPoints: AutomationPoint[] = [];
    for (let row = 0; row <= patternLength; row += 4) {
      let value = 0;

      switch (shape) {
        case 'rampUp':
          value = row / patternLength;
          break;
        case 'rampDown':
          value = 1 - row / patternLength;
          break;
        case 'triangle':
          value = row < patternLength / 2 ? (row / patternLength) * 2 : 2 - (row / patternLength) * 2;
          break;
        case 'sine':
          value = (Math.sin((row / patternLength) * Math.PI * 2 - Math.PI / 2) + 1) / 2;
          break;
        case 'saw':
          value = (row % (patternLength / 4)) / (patternLength / 4);
          break;
        case 'square':
          value = row < patternLength / 2 ? 1 : 0;
          break;
        case 'random':
          value = Math.random();
          break;
        case 'sine2x':
          value = (Math.sin((row / patternLength) * Math.PI * 4 - Math.PI / 2) + 1) / 2;
          break;
        case 'sine4x':
          value = (Math.sin((row / patternLength) * Math.PI * 8 - Math.PI / 2) + 1) / 2;
          break;
        case 'reverseSaw':
          value = 1 - (row % (patternLength / 4)) / (patternLength / 4);
          break;
        case 'staircase4': {
          const step4 = Math.floor((row / patternLength) * 4);
          value = step4 / 3;
          break;
        }
        case 'staircase8': {
          const step8 = Math.floor((row / patternLength) * 8);
          value = step8 / 7;
          break;
        }
      }

      newPoints.push({ row, value });
  }
  return newPoints;
}

// shortcut: one element per row and bar; the song lane of a long song has thousands, draw only the rows in view when that is slow.
export const AutomationBarEditor: React.FC<AutomationBarEditorProps> = ({ curve, parameter, name, patternLength, onChange }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<BarEditorTool>('paint');
  const [valueSteps, setValueSteps] = useState(0); // 0 = free
  const [hover, setHover] = useState<number | null>(null);
  const snapValue = useMemo(() => (valueSteps ? (v: number) => Math.round(v * valueSteps) / valueSteps : undefined), [valueSteps]);
  const { beginDraw, openMenu, menuElement } = useLaneEditing({ containerRef, rowHeight: ROW_H, patternLength, snapValue });
  const picked = useLanePoints({ containerRef, points: curve.points, rowHeight: ROW_H, gutter: GUTTER, patternLength, snapValue });
  const selecting = tool === 'select';
  const data = useMemo(() => laneBarData(curve.points, curve.mode, patternLength), [curve.points, curve.mode, patternLength]);
  const color = laneColor(parameter);

  /** The lane in the store; a lane with no points yet is put there first, the tools write to the store. */
  const stored = (): AutomationCurveType | undefined => {
    const find = () => useAutomationStore.getState().curves.find((c) => c.patternId === curve.patternId && c.channelIndex === curve.channelIndex && c.parameter === curve.parameter);
    const found = find();
    if (found) return found;
    onChange(curve);
    return find();
  };
  /** One undo step per button press, as a stroke of a tool is one. */
  const act = (description: string, write: () => void) => {
    const before = useAutomationStore.getState().curves;
    write();
    const after = useAutomationStore.getState().curves;
    if (after !== before) useHistoryStore.getState().pushCurvesAction(description, before, after);
  };
  const press = (e: React.PointerEvent<HTMLDivElement>) => {
    const width = containerRef.current?.clientWidth ?? 0;
    const lane = e.button === 0 && width > GUTTER ? stored() : undefined;
    // laneValueAt maps x in [GUTTER + 1, width - 1] to 0..1, the span the bars are drawn in.
    if (lane && selecting) { picked.begin(e, lane); return; }
    if (lane) beginDraw(e, lane, GUTTER, 0, width - GUTTER, e.shiftKey ? 'ramp' : e.altKey ? 'erase' : tool as LaneTool);
  };
  const removePicked = () => act('Delete Automation Points', () => {
    const left = curve.points.filter((p) => !picked.rows.has(p.row));
    onChange({ ...curve, points: curve.mode === 'bezier' && isSmoothed(curve.points) ? smoothPoints(left) : left });
  });
  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (picked.rows.size === 0 || !['Delete', 'Backspace', 'Escape'].includes(e.key)) return;
    // The pattern listens too: there Delete empties a cell, and Escape closes what the editor stands in.
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    if (e.key === 'Escape') picked.clear(); else removePicked();
  };
  const smooth = curve.mode === 'bezier';
  /** The one selected point of a smooth lane: it shows its handles. */
  const bending = selecting && smooth && picked.rows.size === 1 ? curve.points.find((p) => picked.rows.has(p.row)) : undefined;
  const handles = bending ? Object.entries(handlePositions(curve.points, bending.row)) : [];
  /** Straight or exponential between the points; a smooth lane gives its handles back. */
  const between = (kind: 'linear' | 'exponential') => onChange({ ...curve, interpolation: kind, ...(smooth ? { mode: 'curve' as const, points: withoutHandles(curve.points) } : {}) });
  const rowUnder = (e: React.PointerEvent<HTMLDivElement>) => {
    const row = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / ROW_H);
    setHover(row >= 0 && row < patternLength ? row : null);
  };

  return (
    // A finger needs 44 px of width too: "Saw", "Sine" and "Clear" were 38 to 43 px wide in the phone's dialog.
    <div data-bar-editor-frame className="bg-dark-bg p-4 [@media(pointer:coarse)]:[&_button]:min-w-[44px]">
      <div className="mb-3 flex items-baseline gap-3">
        <span className="text-[11px] font-medium text-text-primary">{name ?? laneLabel(parameter)}</span>
        <span data-bar-editor-readout className="font-mono text-[10px] text-text-muted">
          {hover === null ? (selecting && picked.rows.size ? `${picked.rows.size} of ${curve.points.length} points selected` : `${curve.points.length} points`) : `Row ${hover}: ${laneValueText(data.bars[hover], parameter)}${data.kinds[hover] === BAR_SET ? '' : data.kinds[hover] === BAR_SLIDE ? ' (moving)' : ' (held)'}`}
        </span>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {TOOLS.map((t) => (
            <Button key={t.id} size="sm" variant={tool === t.id ? 'primary' : 'default'} title={t.title} aria-pressed={tool === t.id} onClick={() => { setTool(t.id); picked.clear(); }}>{t.label}</Button>
          ))}
        </div>
        <CustomSelect
          value={String(valueSteps)}
          onChange={(v) => setValueSteps(Number(v))}
          className="px-2 py-1 text-[11px] bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary"
          title="Value steps"
          options={[{ value: '0', label: 'Free Values' }, { value: '4', label: '4 Value Steps' }, { value: '8', label: '8 Value Steps' }, { value: '16', label: '16 Value Steps' }]}
        />
        <div className="flex gap-1">
          <Button size="sm" title="Turn every value upside down" disabled={curve.points.length === 0} onClick={() => act('Invert Automation', () => useAutomationStore.getState().flipCurve(curve.id))}>Invert</Button>
          {selecting && <Button size="sm" title="Delete the selected points (Delete)" disabled={picked.rows.size === 0} onClick={removePicked}>Delete Points</Button>}
          {selecting && smooth && (
            <Button size="sm" variant={bending?.corner ? 'primary' : 'default'} aria-pressed={!!bending?.corner} disabled={!bending}
              title="The two handles of the selected point move apart, for a sharp corner"
              onClick={() => bending && act('Corner Automation Point', () => useAutomationStore.getState().setPointHandles(curve.id, bending.row, { corner: !bending.corner }))}>Corner</Button>
          )}
          <Button size="sm" variant="danger" onClick={() => act('Clear Automation', () => onChange({ ...curve, points: [] }))}>Clear</Button>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[10px] text-text-muted">Between points</span>
          {(['linear', 'exponential'] as const).map((kind) => (
            <Button key={kind} size="sm" variant={!smooth && curve.interpolation === kind ? 'primary' : 'default'} aria-pressed={!smooth && curve.interpolation === kind} onClick={() => act(kind === 'linear' ? 'Linear Automation' : 'Exponential Automation', () => between(kind))}>
              {kind === 'linear' ? 'Linear' : 'Exponential'}
            </Button>
          ))}
          <Button size="sm" variant={smooth ? 'primary' : 'default'} aria-pressed={smooth} disabled={!!curve.fromCells || curve.mode === 'steps' || curve.points.length < 2}
            title={curve.fromCells ? 'This lane is effect commands in the cells, which cannot hold a curve' : 'A smooth curve through the points. Press again after drawing to smooth the new points too'}
            onClick={() => act('Smooth Automation', () => onChange({ ...curve, mode: 'bezier', points: smoothPoints(curve.points) }))}>Smooth</Button>
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1">
        <span className="text-[10px] text-text-muted">Shape</span>
        {SHAPES.map((shape) => (
          <Button key={shape.id} size="sm" onClick={() => act(`${shape.label} Automation`, () => onChange({ ...curve, points: shapePoints(shape.id, patternLength) }))}>{shape.label}</Button>
        ))}
      </div>

      <div
        ref={containerRef}
        data-automation-lane
        data-bar-editor={parameter}
        tabIndex={-1}
        onKeyDown={keys}
        className="relative max-w-[720px] select-none rounded border border-dark-border bg-dark-bgTertiary outline-none"
        style={{ height: patternLength * ROW_H, cursor: selecting ? 'default' : 'crosshair', touchAction: 'none' }}
        onPointerDown={press}
        onPointerMove={rowUnder}
        onPointerLeave={() => setHover(null)}
        onContextMenu={(e) => { const lane = stored(); if (lane) openMenu(e, lane.id); else e.preventDefault(); }}
      >
        {Array.from(data.bars, (value, row) => {
          const b = laneBarRect(value, data.kinds[row], 100, ROW_H);
          return (
            <div key={row} className={`pointer-events-none absolute left-0 right-0 ${row % 4 === 0 ? 'bg-dark-bgSecondary' : ''}`} style={{ top: row * ROW_H, height: ROW_H }}>
              <span className="absolute left-0 top-0 pr-1 text-right font-mono text-[9px] text-text-muted" style={{ width: GUTTER - 2, lineHeight: `${ROW_H}px` }}>{row}</span>
              {/* The span of the bars is GUTTER + 1 .. width - 1 (laneValueAt), so a bar's length is a share of it. */}
              <div data-lane-bar={data.kinds[row]} className="absolute" style={{ left: GUTTER + 1, top: b.y, height: b.h, width: `calc((100% - ${GUTTER + 2}px) * ${value})`, minWidth: 1, backgroundColor: color, opacity: b.alpha }} />
            </div>
          );
        })}
        {selecting && picked.band && (
          <div data-lane-band className="pointer-events-none absolute left-0 right-0 border border-accent-highlight bg-accent-highlight/10"
            style={{ top: Math.min(...picked.band) * ROW_H, height: (Math.abs(picked.band[1] - picked.band[0]) + 1) * ROW_H }} />
        )}
        {selecting && curve.points.filter((p) => p.row >= 0 && p.row < patternLength).map((p) => (
          <span key={p.row} data-lane-point={p.row} data-selected={picked.rows.has(p.row) || undefined}
            className={`pointer-events-none absolute h-3 w-3 rounded-full border-2 ${picked.rows.has(p.row) ? 'border-dark-bg bg-accent-warning' : 'border-accent-highlight bg-dark-bg'}`}
            style={{ left: `calc(${GUTTER + 1 - 6}px + (100% - ${GUTTER + 2}px) * ${p.value})`, top: (p.row + 0.5) * ROW_H - 6 }} />
        ))}
        {bending && (
          <svg className="pointer-events-none absolute top-0 overflow-visible" style={{ left: GUTTER + 1, width: `calc(100% - ${GUTTER + 2}px)`, height: patternLength * ROW_H }}>
            {handles.map(([side, h]) => (
              <line key={side} className="stroke-accent-warning" strokeWidth={2} x1={`${bending.value * 100}%`} y1={(bending.row + 0.5) * ROW_H} x2={`${h.value * 100}%`} y2={(h.row + 0.5) * ROW_H} />
            ))}
          </svg>
        )}
        {handles.map(([side, h]) => (
          <span key={side} data-lane-handle={side} className="pointer-events-none absolute h-2.5 w-2.5 border-2 border-accent-warning bg-dark-bg"
            style={{ left: `calc(${GUTTER + 1 - 5}px + (100% - ${GUTTER + 2}px) * ${h.value})`, top: (h.row + 0.5) * ROW_H - 5 }} />
        ))}
        {menuElement}
      </div>
    </div>
  );
};
