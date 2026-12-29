/**
 * AutomationBarEditor - the lane of the automation panel as horizontal bars, rows down as in the pattern: one bar per row.
 *
 * The same drawing and the same tools as the open lane of the pattern view: laneBarData and laneBarRect draw, useLaneEditing
 * writes (Paint, Ramp, Erase, one undo step per drag, right-click menu). The bars are read from the points and never written
 * back: a lane that is only opened keeps its points and its interpolation.
 *
 * Gone with the curve drawing, 2026-12-29: lasso and shift selection, group move, dragging one point and right-click on a
 * point. A bar has no handle: Erase takes points off rows, Ramp and Paint move them. Row snap is gone because a row is a bar.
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
import { useLaneEditing, type LaneTool } from '@components/tracker/useLaneEditing';

interface AutomationBarEditorProps {
  curve: AutomationCurveType;
  parameter: string;
  /** The name the parameter list of the channel gives the lane; without it the lane names itself (laneLabel). */
  name?: string;
  patternLength: number;
  onChange: (curve: AutomationCurveType) => void;
}

type PresetShape = 'rampUp' | 'rampDown' | 'triangle' | 'sine' | 'saw' | 'square' | 'random' | 'sine2x' | 'sine4x' | 'staircase4' | 'staircase8' | 'reverseSaw';

const TOOLS: { id: LaneTool; label: string; title: string }[] = [
  { id: 'paint', label: 'Paint', title: 'Drag to set the value of every row passed' },
  { id: 'ramp', label: 'Ramp', title: 'Drag a straight ramp from press to release (Shift with any tool)' },
  { id: 'erase', label: 'Erase', title: 'Drag to take the points off the rows passed (Alt with any tool)' },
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
  const [tool, setTool] = useState<LaneTool>('paint');
  const [valueSteps, setValueSteps] = useState(0); // 0 = free
  const [hover, setHover] = useState<number | null>(null);
  const snapValue = useMemo(() => (valueSteps ? (v: number) => Math.round(v * valueSteps) / valueSteps : undefined), [valueSteps]);
  const { beginDraw, openMenu, menuElement } = useLaneEditing({ containerRef, rowHeight: ROW_H, patternLength, snapValue });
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
    if (lane) beginDraw(e, lane, GUTTER, 0, width - GUTTER, e.shiftKey ? 'ramp' : e.altKey ? 'erase' : tool);
  };
  const rowUnder = (e: React.PointerEvent<HTMLDivElement>) => {
    const row = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / ROW_H);
    setHover(row >= 0 && row < patternLength ? row : null);
  };

  return (
    <div className="bg-dark-bg p-4">
      <div className="mb-3 flex items-baseline gap-3">
        <span className="text-[11px] font-medium text-text-primary">{name ?? laneLabel(parameter)}</span>
        <span data-bar-editor-readout className="font-mono text-[10px] text-text-muted">
          {hover === null ? `${curve.points.length} points` : `Row ${hover}: ${laneValueText(data.bars[hover], parameter)}${data.kinds[hover] === BAR_SET ? '' : data.kinds[hover] === BAR_SLIDE ? ' (moving)' : ' (held)'}`}
        </span>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {TOOLS.map((t) => (
            <Button key={t.id} size="sm" variant={tool === t.id ? 'primary' : 'default'} title={t.title} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>{t.label}</Button>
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
          <Button size="sm" variant="danger" onClick={() => act('Clear Automation', () => onChange({ ...curve, points: [] }))}>Clear</Button>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[10px] text-text-muted">Between points</span>
          {(['linear', 'exponential'] as const).map((kind) => (
            <Button key={kind} size="sm" variant={curve.interpolation === kind ? 'primary' : 'default'} aria-pressed={curve.interpolation === kind} onClick={() => act(kind === 'linear' ? 'Linear Automation' : 'Exponential Automation', () => onChange({ ...curve, interpolation: kind }))}>
              {kind === 'linear' ? 'Linear' : 'Exponential'}
            </Button>
          ))}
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
        className="relative max-w-[720px] select-none rounded border border-dark-border bg-dark-bgTertiary"
        style={{ height: patternLength * ROW_H, cursor: 'crosshair', touchAction: 'none' }}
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
        {menuElement}
      </div>
    </div>
  );
};
