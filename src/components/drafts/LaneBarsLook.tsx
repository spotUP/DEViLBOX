/**
 * Look D of the automation lanes draft: one horizontal bar per pattern row, like the bars of the
 * instrument editors (SequenceEditor.tsx). Really editable here: paint down the rows, draw a
 * straight ramp, erase. Draft code: local state only, the real lanes are untouched.
 */
import React, { useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { DraftSection } from './draftParts';
import { CHANNELS, LaneChannel, ROWS, ROW_H, RowNumbers, lane, type DemoChannel, type Lane, type LaneState } from './lanesLookParts';
import { barReadout, barValues, cellsFromPoints, eraseBars, paintBars, rampBars, type BarCell, type BarTool } from './laneBarsDraftState';

const H = ROW_H * ROWS;
/** Row the pointer rests on in the staged hover and editing states (as in the other looks). */
const POINTER_ROW = 44;
const TEXT = 'var(--color-text)';

/** The demo channels, with an invented Pan lane on the Kick to show a two-sided value. */
const BAR_CHANNELS: DemoChannel[] = CHANNELS.map((c) => (c.name === 'Kick'
  ? { ...c, lanes: [lane('Pan', 'var(--color-synth-pan)', [[0, 0.5], [15, 0.5], [16, 0.2], [32, 0.8], [48, 0.5], [63, 0.5]], true)] }
  : c));

const TOOLS: { id: BarTool; label: string; title: string }[] = [
  { id: 'paint', label: 'Paint', title: 'Drag down the rows: every row you pass gets a Set at the pointer' },
  { id: 'ramp', label: 'Ramp', title: 'Press on the first row, let go on the last: Set, Slides, Set. Also: hold Shift with any tool' },
  { id: 'erase', label: 'Erase', title: 'Drag over rows to remove their commands. Also: hold Alt with any tool' },
];

type Width = 'wide' | 'slot';
const WIDTHS: { id: Width; label: string; title: string }[] = [
  { id: 'wide', label: '24 pixels per lane', title: 'Every lane gets its own 24 pixel column' },
  { id: 'slot', label: 'Today\'s 56 pixel slot', title: 'All lanes of a channel share the 56 pixels they have today' },
];

const laneWidth = (width: Width, count: number) => (width === 'wide' ? 24 : count > 1 ? Math.floor(56 / count) : 48);

interface Drag { lane: number; tool: BarTool; startRow: number; startValue: number; row: number; value: number }
interface Spot { lane: number; row: number }

const KIND = (c: BarCell) => (typeof c === 'number' ? 'Set' : c === 'slide' ? 'Slide' : 'No command, value holds');

const BarsChannel: React.FC<{ channel: DemoChannel; first: boolean; tool: BarTool; width: Width; state: LaneState; playRow: number }> = ({ channel, first, tool, width, state, playRow }) => {
  const { lanes, width: W } = channel;
  const [cells, setCells] = useState(() => lanes.map((l) => cellsFromPoints(l.points, ROWS)));
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Spot | null>(null);
  const laneW = laneWidth(width, lanes.length);
  const inner = laneW - 2;

  /** While a ramp is dragged the lane already shows it; it is stored on release. */
  const shown = cells.map((c, i) => (drag && drag.tool === 'ramp' && drag.lane === i ? rampBars(c, drag.startRow, drag.startValue, drag.row, drag.value) : c));
  const staged = first && (state === 'hover' || state === 'edit');
  const spot: Spot | null = drag ?? hover ?? (staged ? { lane: 0, row: POINTER_ROW } : null);
  const editing = drag ? drag.lane : staged && state === 'edit' ? 0 : -1;
  const readRow = spot?.row ?? (state === 'play' ? playRow : 0);
  const focus: Lane | undefined = lanes[spot?.lane ?? 0];
  const focusValue = focus ? barValues(shown[spot?.lane ?? 0])[readRow] : null;

  const locate = (e: React.PointerEvent<SVGSVGElement>, fixedLane?: number) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const index = fixedLane ?? Math.min(lanes.length - 1, Math.max(0, Math.floor(x / laneW)));
    return {
      lane: index,
      row: Math.min(ROWS - 1, Math.max(0, Math.floor((e.clientY - box.top) / ROW_H))),
      value: Math.min(1, Math.max(0, (x - index * laneW - 1) / inner)),
    };
  };
  const edit = (index: number, change: (c: BarCell[]) => BarCell[]) => setCells((all) => all.map((c, i) => (i === index ? change(c) : c)));

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const at = locate(e);
    const used: BarTool = e.shiftKey ? 'ramp' : e.altKey ? 'erase' : tool;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (used === 'paint') edit(at.lane, (c) => paintBars(c, at.row, at.value, at.row, at.value));
    if (used === 'erase') edit(at.lane, (c) => eraseBars(c, at.row, at.row));
    setDrag({ lane: at.lane, tool: used, startRow: at.row, startValue: at.value, row: at.row, value: at.value });
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) { const at = locate(e); setHover({ lane: at.lane, row: at.row }); return; }
    const at = locate(e, drag.lane);
    if (drag.tool === 'paint') edit(drag.lane, (c) => paintBars(c, drag.row, drag.value, at.row, at.value));
    if (drag.tool === 'erase') edit(drag.lane, (c) => eraseBars(c, drag.row, at.row));
    setDrag({ ...drag, row: at.row, value: at.value });
  };
  const onUp = () => {
    if (drag?.tool === 'ramp') edit(drag.lane, (c) => rampBars(c, drag.startRow, drag.startValue, drag.row, drag.value));
    setDrag(null);
  };

  let tag = '';
  if (focus && spot) {
    const read = (v: number) => barReadout(v, focus.twoSided);
    if (drag?.tool === 'ramp') tag = `Ramp, row ${drag.startRow} to ${drag.row}: ${read(drag.startValue)} to ${read(drag.value)}`;
    else if (drag?.tool === 'erase') tag = 'Erase';
    else if (drag || (staged && state === 'edit')) tag = `Set ${focusValue === null ? '' : read(focusValue)}`;
    else tag = `${focusValue === null ? 'No value yet' : read(focusValue)} · ${KIND(shown[spot.lane][spot.row])}`;
  }

  const header = focus && (
    <span className="flex items-center gap-1 text-[10px] text-text-secondary">
      <span className="w-2 h-2 shrink-0 rounded-sm" style={{ background: focus.color }} />
      {editing >= 0 ? `Editing ${focus.name}` : focus.name}
      <span className="font-mono text-text-primary">{focusValue === null ? '' : barReadout(focusValue, focus.twoSided)}</span>
      {lanes.length > 1 && <span className="text-[9px] text-text-muted">{lanes.length} lanes</span>}
    </span>
  );

  return (
    <LaneChannel channel={channel} look="bars" active={first} state={state} playRow={playRow} extraWidth={lanes.length * laneW} header={header}>
      {lanes.length > 0 && (
        <svg
          width={lanes.length * laneW} height={H} className="absolute top-0 cursor-crosshair touch-none" style={{ left: W }}
          role="img" aria-label={`${channel.name} automation bars`} data-testid={`bars-${channel.name}`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setHover(null)}
        >
          {lanes.map((l, i) => {
            const values = barValues(shown[i]);
            const zero = l.twoSided ? 1 + inner / 2 : 1;
            const tip = (r: number) => 1 + (values[r] ?? 0) * inner;
            const dim = editing >= 0 && editing !== i ? 0.35 : 1;
            const ramps: React.ReactNode[] = [];
            return (
              <g key={l.name} transform={`translate(${i * laneW} 0)`} opacity={dim}>
                {i > 0 && <line x1={0.5} x2={0.5} y1={0} y2={H} stroke="var(--color-border)" />}
                {l.twoSided && <line x1={zero} x2={zero} y1={0} y2={H} stroke="var(--color-border-light)" />}
                {shown[i].map((c, r) => {
                  const v = values[r];
                  if (v === null) return null;
                  // Set: a full bar. Slide: a thin bar under the ramp line. No command: a pale bar at the held value.
                  const thin = c === 'slide' ? 4 : 1;
                  if (c === 'slide' && shown[i][r - 1] !== 'slide') {
                    let end = r;
                    while (shown[i][end] === 'slide') end++;
                    ramps.push(<line key={r} x1={tip(r - 1)} y1={(r - 0.5) * ROW_H} x2={tip(end)} y2={(end + 0.5) * ROW_H} stroke={l.color} strokeWidth={1.5} />);
                  }
                  return (
                    <rect
                      key={r} x={Math.min(zero, tip(r))} y={r * ROW_H + thin} width={Math.max(1, Math.abs(tip(r) - zero))} height={ROW_H - 2 * thin}
                      fill={l.color} fillOpacity={state === 'play' && r === playRow ? 1 : c === null ? 0.16 : c === 'slide' ? 0.5 : 0.85}
                    />
                  );
                })}
                {ramps}
                {spot?.lane === i && <rect x={0.5} y={spot.row * ROW_H + 0.5} width={laneW - 1} height={ROW_H - 1} fill="none" stroke={TEXT} />}
              </g>
            );
          })}
        </svg>
      )}
      {tag && spot && focus && (
        <div data-testid="bars-tag" className="absolute z-10 h-4 px-1 flex items-center gap-1 rounded-sm bg-dark-bgTertiary border border-dark-borderLight font-sans text-[10px] text-text-primary whitespace-nowrap pointer-events-none" style={{ left: W + (spot.lane + 1) * laneW + 4, top: spot.row * ROW_H - 1 }}>
          <span className="w-1.5 h-1.5 rounded-sm" style={{ background: focus.color }} />
          {focus.name}
          <span className="font-mono">{tag}</span>
        </div>
      )}
    </LaneChannel>
  );
};

const Sample: React.FC<{ cell: BarCell; text: string }> = ({ cell, text }) => (
  <span className="flex items-center gap-1.5">
    <svg width={24} height={ROW_H} aria-hidden>
      <rect x={1} y={cell === 'slide' ? 4 : 1} width={cell === 'slide' ? 12 : 16} height={cell === 'slide' ? ROW_H - 8 : ROW_H - 2} fill="var(--color-synth-filter)" fillOpacity={cell === null ? 0.16 : cell === 'slide' ? 0.5 : 0.85} />
      {cell === 'slide' && <line x1={16} y1={0} x2={10} y2={ROW_H} stroke="var(--color-synth-filter)" strokeWidth={1.5} />}
    </svg>
    {text}
  </span>
);

export const LaneBarsLook: React.FC<{ state: LaneState; playRow: number }> = ({ state, playRow }) => {
  const [tool, setTool] = useState<BarTool>('paint');
  const [width, setWidth] = useState<Width>('wide');
  return (
    <DraftSection title="D. One bar per row" tradeOff="Editable here: drag in a lane">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-text-secondary">
        <span>Tool</span>
        <TabStrip tabs={TOOLS} active={tool} onChange={setTool} ariaLabel="Bar tool" className="w-48" />
        <span>Lane width</span>
        <TabStrip tabs={WIDTHS} active={width} onChange={setWidth} ariaLabel="Lane width" className="w-80" />
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-secondary">
        <Sample cell={0.7} text="Set: a value on this row" />
        <Sample cell="slide" text="Slide: moves towards the next Set" />
        <Sample cell={null} text="No command: the last value holds" />
      </div>
      <div className="inline-flex rounded border border-dark-border bg-dark-bg font-mono text-[11px] select-none">
        <RowNumbers />
        {BAR_CHANNELS.map((channel, i) => (
          <BarsChannel key={channel.name} channel={channel} first={i === 0} tool={tool} width={width} state={state} playRow={playRow} />
        ))}
      </div>
      <p className="mt-2 w-0 min-w-full text-[11px] text-text-secondary">
        Each row shows the command it would hold once lanes are effect commands: a straight ramp is a Set, Slides and a Set; any other shape is one Set per row.
        The bar grows from the left edge, from the middle for a two-sided value (the Pan lane on the Kick is invented to show it).
        What bars cannot do that lines can: no value between two rows; no curve handles, so a curved shape is painted row by row and changed by painting again;
        lanes cannot lie over each other, so every lane needs its own column (seven lanes take 168 pixels, or 8 pixel bars in today&apos;s slot: try the width switch);
        and a 24 pixel bar gives the mouse about 22 steps, so the exact value is shown while you drag and fine values would need typing.
      </p>
    </DraftSection>
  );
};
