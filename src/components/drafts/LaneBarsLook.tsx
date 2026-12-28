/**
 * Look D of the automation lanes draft: one horizontal bar per pattern row, like the bars of the
 * instrument editors (SequenceEditor.tsx). Really editable here: paint down the rows, draw a
 * straight ramp, erase. Look E (`fold`) is the same lanes folded to narrow stripes of bars; a click
 * opens one to the wide lane of D, over what lies to its right, so nothing in the pattern moves.
 * Bars only, no line over them (owner 2026-12-28): a Slide is a thinner, paler bar.
 * Draft code: local state only, the real lanes are untouched.
 */
import React, { useEffect, useRef, useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { DraftSection } from './draftParts';
import { CHANNELS, LaneChannel, ROWS, ROW_H, RowNumbers, lane, type DemoChannel, type Lane, type LaneState } from './lanesLookParts';
import { barReadout, barValues, cellsFromPoints, eraseBars, paintBars, rampBars, type BarCell, type BarTool } from '@/lib/automation/laneBars';
import { BAR_HELD, BAR_SET, BAR_SLIDE, laneBarRect } from '@engine/renderer/laneRects';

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
/** Look E: a closed stripe (seven fill today's 56 pixel slot) and the open lane (the wide lane of D). */
const CLOSED_W = 8;
const OPEN_W = 24;

interface Drag { lane: number; tool: BarTool; startRow: number; startValue: number; row: number; value: number }
interface Spot { lane: number; row: number }

const KIND = (c: BarCell) => (typeof c === 'number' ? 'Set' : c === 'slide' ? 'Slide' : 'No command, value holds');

const BarsChannel: React.FC<{ channel: DemoChannel; first: boolean; tool: BarTool; width: Width; fold?: boolean; state: LaneState; playRow: number }> = ({ channel, first, tool, width, fold, state, playRow }) => {
  const { lanes, width: W } = channel;
  const [cells, setCells] = useState(() => lanes.map((l) => cellsFromPoints(l.points, ROWS)));
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Spot | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const laneW = fold ? CLOSED_W : laneWidth(width, lanes.length);

  // The open lane closes on Escape or a press anywhere outside the lanes of this channel.
  useEffect(() => {
    if (opened === null) return;
    const onPress = (e: PointerEvent) => { if (!svgRef.current?.contains(e.target as Node)) setOpened(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpened(null); };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPress); document.removeEventListener('keydown', onKey); };
  }, [opened]);

  /** While a ramp is dragged the lane already shows it; it is stored on release. */
  const shown = cells.map((c, i) => (drag && drag.tool === 'ramp' && drag.lane === i ? rampBars(c, drag.startRow, drag.startValue, drag.row, drag.value) : c));
  const staged = first && (state === 'hover' || state === 'edit');
  const spot: Spot | null = drag ?? hover ?? (staged ? { lane: 0, row: POINTER_ROW } : null);
  const editing = drag ? drag.lane : staged && state === 'edit' ? 0 : -1;
  /** Look E: the one lane drawn wide. It lies over what is to its right; the reserved width never changes. */
  const open = fold ? opened ?? editing : -1;
  const widthOf = (i: number) => (i === open ? OPEN_W : laneW);
  const closedWidth = lanes.length * laneW;
  const svgWidth = open >= 0 ? Math.max(closedWidth, open * laneW + OPEN_W) : closedWidth;
  const readRow = spot?.row ?? (state === 'play' ? playRow : 0);
  const focusLane = spot?.lane ?? Math.max(0, open);
  const focus: Lane | undefined = lanes[focusLane];
  const focusValue = focus ? barValues(shown[focusLane])[readRow] : null;

  const locate = (e: React.PointerEvent<SVGSVGElement>, fixedLane?: number) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const onOpen = open >= 0 && x >= open * laneW && x < open * laneW + OPEN_W;
    const index = fixedLane ?? (onOpen ? open : Math.min(lanes.length - 1, Math.max(0, Math.floor(x / laneW))));
    return {
      lane: index,
      row: Math.min(ROWS - 1, Math.max(0, Math.floor((e.clientY - box.top) / ROW_H))),
      value: Math.min(1, Math.max(0, (x - index * laneW - 1) / (widthOf(index) - 2))),
    };
  };
  const edit = (index: number, change: (c: BarCell[]) => BarCell[]) => setCells((all) => all.map((c, i) => (i === index ? change(c) : c)));

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const at = locate(e);
    // Look E: a press on a closed stripe only opens it, it never changes a value.
    if (fold && at.lane !== open) { setOpened(at.lane); return; }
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
    else tag = `${focusValue === null ? 'No value yet' : read(focusValue)} · ${fold && spot.lane !== open ? 'Click to open' : KIND(shown[spot.lane][spot.row])}`;
  }

  const header = focus && (
    <span className="flex items-center gap-1 text-[10px] text-text-secondary">
      <span className="w-2 h-2 shrink-0 rounded-sm" style={{ background: focus.color }} />
      {editing >= 0 || (open >= 0 && (spot?.lane ?? open) === open) ? `Editing ${focus.name}` : focus.name}
      <span className="font-mono text-text-primary">{focusValue === null ? '' : barReadout(focusValue, focus.twoSided)}</span>
      {lanes.length > 1 && <span className="text-[9px] text-text-muted">{lanes.length} lanes</span>}
    </span>
  );

  return (
    <LaneChannel channel={channel} look="bars" active={first} state={state} playRow={playRow} extraWidth={closedWidth} header={header}>
      {lanes.length > 0 && (
        <svg
          ref={svgRef} width={svgWidth} height={H} className={`absolute top-0 touch-none ${open >= 0 ? 'z-10' : ''}`} style={{ left: W }}
          role="img" aria-label={`${channel.name} automation bars`} data-testid={`${fold ? 'stripes' : 'bars'}-${channel.name}`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setHover(null)}
        >
          {lanes.map((_, i) => i).sort((a, b) => Number(a === open) - Number(b === open)).map((i) => {
            const l = lanes[i];
            const inner = widthOf(i) - 2;
            const values = barValues(shown[i]);
            const zero = l.twoSided ? 1 + inner / 2 : 1;
            const tip = (r: number) => 1 + (values[r] ?? 0) * inner;
            const dim = editing >= 0 && editing !== i ? 0.35 : 1;
            return (
              <g key={l.name} transform={`translate(${i * laneW} 0)`} opacity={dim} style={{ cursor: fold && i !== open ? 'pointer' : 'crosshair' }}>
                {fold && <rect width={widthOf(i)} height={H} fill={i === open ? 'var(--color-bg-tertiary)' : 'transparent'} stroke={i === open ? 'var(--color-border-light)' : 'none'} />}
                {i > 0 && <line x1={0.5} x2={0.5} y1={0} y2={H} stroke="var(--color-border)" />}
                {l.twoSided && <line x1={zero} x2={zero} y1={0} y2={H} stroke="var(--color-border-light)" />}
                {shown[i].map((c, r) => {
                  const v = values[r];
                  if (v === null) return null;
                  // Set: a full bar. Slide: a thin, paler bar. No command: a pale bar at the held value (laneBarRect, shared with the tracker).
                  const b = laneBarRect(v, c === null ? BAR_HELD : c === 'slide' ? BAR_SLIDE : BAR_SET, widthOf(i), ROW_H);
                  return (
                    <rect
                      key={r} x={Math.min(zero, tip(r))} y={r * ROW_H + b.y} width={Math.max(1, Math.abs(tip(r) - zero))} height={b.h}
                      fill={l.color} fillOpacity={state === 'play' && r === playRow ? 1 : b.alpha}
                    />
                  );
                })}
                {spot?.lane === i && <rect x={0.5} y={spot.row * ROW_H + 0.5} width={widthOf(i) - 1} height={ROW_H - 1} fill="none" stroke={TEXT} />}
              </g>
            );
          })}
        </svg>
      )}
      {tag && spot && focus && (
        <div data-testid="bars-tag" className="absolute z-10 h-4 px-1 flex items-center gap-1 rounded-sm bg-dark-bgTertiary border border-dark-borderLight font-sans text-[10px] text-text-primary whitespace-nowrap pointer-events-none" style={{ left: W + spot.lane * laneW + widthOf(spot.lane) + 4, top: spot.row * ROW_H - 1 }}>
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
    </svg>
    {text}
  </span>
);

export const LaneBarsLook: React.FC<{ state: LaneState; playRow: number; fold?: boolean }> = ({ state, playRow, fold }) => {
  const [tool, setTool] = useState<BarTool>('paint');
  const [width, setWidth] = useState<Width>('wide');
  return (
    <DraftSection title={fold ? 'E. Stripes of bars that open' : 'D. One bar per row'} tradeOff={fold ? 'Editable here: click a stripe, then drag in it' : 'Editable here: drag in a lane'}>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-text-secondary">
        <span>Tool</span>
        <TabStrip tabs={TOOLS} active={tool} onChange={setTool} ariaLabel="Bar tool" className="w-48" />
        {fold ? <span>Closed {CLOSED_W} pixels per lane, open {OPEN_W} pixels</span> : (
          <>
            <span>Lane width</span>
            <TabStrip tabs={WIDTHS} active={width} onChange={setWidth} ariaLabel="Lane width" className="w-80" />
          </>
        )}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-secondary">
        <Sample cell={0.7} text="Set: a value on this row" />
        <Sample cell="slide" text="Slide: moves towards the next Set" />
        <Sample cell={null} text="No command: the last value holds" />
      </div>
      <div className="inline-flex rounded border border-dark-border bg-dark-bg font-mono text-[11px] select-none">
        <RowNumbers />
        {BAR_CHANNELS.map((channel, i) => (
          <BarsChannel key={channel.name} channel={channel} first={i === 0} tool={tool} width={width} fold={fold} state={state} playRow={playRow} />
        ))}
      </div>
      {fold ? (
        <p className="mt-2 w-0 min-w-full text-[11px] text-text-secondary">
          C and D joined. At rest every lane is an {CLOSED_W} pixel stripe of one small bar per row, so the shape reads without the pointer;
          the seven TB-303 lanes take {7 * CLOSED_W} pixels, exactly today&apos;s slot, a channel with one lane takes {CLOSED_W}.
          Pointer over a stripe: its name and value at that row, in the tag and in the channel header; nothing opens, nothing changes.
          Click a stripe: that one lane opens to the {OPEN_W} pixel bar lane of D with Paint, Ramp and Erase; the others stay stripes.
          Click another stripe to change lane. Escape or a click outside closes it.
          The open lane lies over what is to its right ({OPEN_W - CLOSED_W} pixels over the next stripes or the next channel), as the curve of C does,
          so no channel gets wider or narrower and the notes under the pointer never move.
          Playing: the stripes stay, the bar on the play row is drawn at full strength and the header shows the value there; an open lane stays open.
          Limits: a {CLOSED_W} pixel stripe shows about 6 steps of value, so it gives the shape, not the number; the open lane hides the stripes right of it while it is open.
        </p>
      ) : (
      <p className="mt-2 w-0 min-w-full text-[11px] text-text-secondary">
        Each row shows the command it would hold once lanes are effect commands: a straight ramp is a Set, Slides and a Set; any other shape is one Set per row.
        The bar grows from the left edge, from the middle for a two-sided value (the Pan lane on the Kick is invented to show it).
        What bars cannot do that lines can: no value between two rows; no curve handles, so a curved shape is painted row by row and changed by painting again;
        lanes cannot lie over each other, so every lane needs its own column (seven lanes take 168 pixels, or 8 pixel bars in today&apos;s slot: try the width switch);
        and a 24 pixel bar gives the mouse about 22 steps, so the exact value is shown while you drag and fine values would need typing.
      </p>
      )}
    </DraftSection>
  );
};
